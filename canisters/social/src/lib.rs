use candid::{CandidType, Principal};
use ic_cdk::{caller, query, update};
use ic_stable_structures::memory_manager::{MemoryId, MemoryManager, VirtualMemory};
use ic_stable_structures::{DefaultMemoryImpl, StableCell, Storable};
use serde::Deserialize;
use std::borrow::Cow;
use std::cell::RefCell;
use tpg_engine::social::{Comment, Note, SocialBook};

type Memory = VirtualMemory<DefaultMemoryImpl>;

#[derive(CandidType, Deserialize, Clone)]
struct Stored {
    seq: u64,
    comments: Vec<StoredComment>,
    votes: Vec<(String, String, String)>,
    follows: Vec<(String, String)>,
    notes: Vec<StoredNote>,
    bookmarks: Vec<(String, String)>,
    flags: Vec<(String, String, String)>,
    disputes: Vec<(String, String, String)>,
}

#[derive(CandidType, Deserialize, Clone)]
struct StoredComment {
    id: String,
    slug: String,
    author: String,
    body: String,
    parent: String,
    at: u64,
}

#[derive(CandidType, Deserialize, Clone)]
struct StoredNote {
    id: String,
    user: String,
    kind: String,
    title: String,
    body: String,
    href: String,
    read: bool,
    at: u64,
}

impl Default for Stored {
    fn default() -> Self {
        Self { seq: 0, comments: vec![], votes: vec![], follows: vec![], notes: vec![], bookmarks: vec![], flags: vec![], disputes: vec![] }
    }
}

impl Storable for Stored {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(candid::encode_one(self).expect("social"))
    }
    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        candid::decode_one(&bytes).unwrap_or_default()
    }
    const BOUND: ic_stable_structures::storable::Bound = ic_stable_structures::storable::Bound::Unbounded;
}

thread_local! {
    static MEMORY: RefCell<MemoryManager<DefaultMemoryImpl>> =
        RefCell::new(MemoryManager::init(DefaultMemoryImpl::default()));
    static BOOK: RefCell<StableCell<Stored, Memory>> = RefCell::new(
        StableCell::init(MEMORY.with(|memory| memory.borrow().get(MemoryId::new(0))), Stored::default()).expect("social")
    );
}

fn load() -> SocialBook {
    let stored = BOOK.with(|cell| cell.borrow().get().clone());
    let mut book = SocialBook::default();
    book.seq = stored.seq;
    book.comments = stored.comments.into_iter().map(|row| Comment { id: row.id, slug: row.slug, author: row.author, body: row.body, parent: row.parent, at: row.at }).collect();
    for (slug, user, answer) in stored.votes {
        book.votes.insert((slug, user), answer);
    }
    for (user, target) in stored.follows {
        book.follows.insert((user, target));
    }
    book.notes = stored.notes.into_iter().map(|row| Note { id: row.id, user: row.user, kind: row.kind, title: row.title, body: row.body, href: row.href, read: row.read, at: row.at }).collect();
    for (user, slug) in stored.bookmarks {
        book.bookmarks.insert((user, slug));
    }
    for (user, slug, reason) in stored.flags {
        book.flags.insert((user, slug), reason);
    }
    for (user, slug, body) in stored.disputes {
        book.disputes.insert((user, slug), body);
    }
    book
}

fn save(book: &SocialBook) {
    let stored = Stored {
        seq: book.seq,
        comments: book.comments.iter().map(|row| StoredComment { id: row.id.clone(), slug: row.slug.clone(), author: row.author.clone(), body: row.body.clone(), parent: row.parent.clone(), at: row.at }).collect(),
        votes: book.votes.iter().map(|((slug, user), answer)| (slug.clone(), user.clone(), answer.clone())).collect(),
        follows: book.follows.iter().map(|(user, target)| (user.clone(), target.clone())).collect(),
        notes: book.notes.iter().map(|row| StoredNote { id: row.id.clone(), user: row.user.clone(), kind: row.kind.clone(), title: row.title.clone(), body: row.body.clone(), href: row.href.clone(), read: row.read, at: row.at }).collect(),
        bookmarks: book.bookmarks.iter().map(|(user, slug)| (user.clone(), slug.clone())).collect(),
        flags: book.flags.iter().map(|((user, slug), reason)| (user.clone(), slug.clone(), reason.clone())).collect(),
        disputes: book.disputes.iter().map(|((user, slug), body)| (user.clone(), slug.clone(), body.clone())).collect(),
    };
    BOOK.with(|cell| cell.borrow_mut().set(stored).expect("save social"));
}

fn me() -> String {
    caller().to_text()
}

#[derive(CandidType)]
struct CommentOut {
    id: String,
    slug: String,
    author: String,
    body: String,
    parent: String,
    at: u64,
}

#[update]
fn add_comment(slug: String, body: String, parent: String) -> Result<CommentOut, String> {
    let mut book = load();
    let row = book.add_comment(&slug, &me(), &body, &parent, ic_cdk::api::time() / 1_000_000)?;
    save(&book);
    Ok(CommentOut { id: row.id, slug: row.slug, author: row.author, body: row.body, parent: row.parent, at: row.at })
}

#[query]
fn list_comments(slug: String) -> Vec<CommentOut> {
    load().comments_for(&slug).into_iter().map(|row| CommentOut { id: row.id.clone(), slug: row.slug.clone(), author: row.author.clone(), body: row.body.clone(), parent: row.parent.clone(), at: row.at }).collect()
}

#[update]
fn cast_vote(slug: String, answer: String) -> u32 {
    let mut book = load();
    book.cast_vote(&slug, &me(), &answer);
    let total = book.tally(&slug, &[answer]).into_iter().map(|(_, votes)| votes).sum();
    save(&book);
    total
}

#[query]
fn poll_tally(slug: String, answers: Vec<String>) -> Vec<(String, u32)> {
    load().tally(&slug, &answers)
}

#[update]
fn follow(target: String, on: bool) -> bool {
    let mut book = load();
    let saved = book.set_follow(&me(), &target, on);
    save(&book);
    saved
}

#[query]
fn list_following() -> Vec<String> {
    load().following(&me())
}

#[update]
fn bookmark(slug: String) -> bool {
    let mut book = load();
    let saved = book.toggle_bookmark(&me(), &slug);
    save(&book);
    saved
}

#[query]
fn list_bookmarks() -> Vec<String> {
    load().bookmarks(&me())
}

#[derive(CandidType)]
struct NoteOut {
    id: String,
    kind: String,
    title: String,
    body: String,
    href: String,
    read: bool,
    at: u64,
}

#[query]
fn my_notifications() -> Vec<NoteOut> {
    load().notes_for(&me()).into_iter().map(|row| NoteOut { id: row.id.clone(), kind: row.kind.clone(), title: row.title.clone(), body: row.body.clone(), href: row.href.clone(), read: row.read, at: row.at }).collect()
}

#[update]
fn mark_read(id: String) -> u32 {
    let mut book = load();
    let count = book.mark_read(&me(), &id) as u32;
    save(&book);
    count
}

#[query]
fn unread() -> u32 {
    load().unread(&me()) as u32
}

#[update]
fn file_flag(slug: String, reason: String) -> Result<(), String> {
    let mut book = load();
    book.file_flag(&me(), &slug, &reason)?;
    save(&book);
    Ok(())
}

#[update]
fn file_dispute(slug: String, body: String) -> Result<(), String> {
    let mut book = load();
    book.file_dispute(&me(), &slug, &body)?;
    save(&book);
    Ok(())
}

#[query]
fn version() -> u32 {
    3
}

#[query]
fn status() -> String {
    "comments, polls, follows, notifications, bookmarks, flags, and disputes".into()
}

#[allow(dead_code)]
fn _principal(user: Principal) -> String {
    user.to_text()
}

ic_cdk::export_candid!();
