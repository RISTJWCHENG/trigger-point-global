use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Comment {
    pub id: String,
    pub slug: String,
    pub author: String,
    pub body: String,
    pub parent: String,
    pub at: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Note {
    pub id: String,
    pub user: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub href: String,
    pub read: bool,
    pub at: u64,
}

#[derive(Clone, Debug, Default)]
pub struct SocialBook {
    pub comments: Vec<Comment>,
    pub votes: BTreeMap<(String, String), String>,
    pub follows: BTreeSet<(String, String)>,
    pub notes: Vec<Note>,
    pub bookmarks: BTreeSet<(String, String)>,
    pub flags: BTreeMap<(String, String), String>,
    pub disputes: BTreeMap<(String, String), String>,
    pub seq: u64,
}

impl SocialBook {
    pub fn add_comment(&mut self, slug: &str, author: &str, body: &str, parent: &str, at: u64) -> Result<Comment, String> {
        let body = body.trim();
        if body.is_empty() || body.len() > 2_000 {
            return Err("comment must be 1 to 2000 characters".into());
        }
        if !parent.is_empty() && !self.comments.iter().any(|row| row.id == parent && row.slug == slug) {
            return Err("that reply target is not on this market".into());
        }
        self.seq += 1;
        let comment = Comment {
            id: format!("c{}", self.seq),
            slug: slug.into(),
            author: author.into(),
            body: body.into(),
            parent: parent.into(),
            at,
        };
        if let Some(parent_row) = self.comments.iter().find(|row| row.id == parent).cloned() {
            if parent_row.author != author {
                self.push_note(&parent_row.author, "REPLY", "New reply", body, &format!("/market/{slug}"), at);
            }
        }
        self.comments.push(comment.clone());
        let count = self.comments.iter().filter(|row| row.slug == slug).count();
        if count > 100 {
            if let Some(index) = self.comments.iter().position(|row| row.slug == slug) {
                self.comments.remove(index);
            }
        }
        Ok(comment)
    }

    pub fn comments_for(&self, slug: &str) -> Vec<&Comment> {
        self.comments.iter().filter(|row| row.slug == slug).rev().take(20).collect()
    }

    /// One vote per user. A second vote replaces the first.
    pub fn cast_vote(&mut self, slug: &str, user: &str, answer: &str) {
        self.votes.insert((slug.into(), user.into()), answer.into());
    }

    pub fn tally(&self, slug: &str, answers: &[String]) -> Vec<(String, u32)> {
        answers
            .iter()
            .map(|answer| {
                let votes = self
                    .votes
                    .iter()
                    .filter(|((market, _), choice)| market.as_str() == slug && choice.as_str() == answer.as_str())
                    .count() as u32;
                (answer.clone(), votes)
            })
            .collect()
    }

    pub fn set_follow(&mut self, user: &str, target: &str, on: bool) -> bool {
        let key = (user.to_string(), target.to_string());
        if on {
            self.follows.insert(key.clone());
        } else {
            self.follows.remove(&key);
        }
        self.follows.contains(&key)
    }

    pub fn following(&self, user: &str) -> Vec<String> {
        self.follows.iter().filter(|(owner, _)| owner == user).map(|(_, target)| target.clone()).collect()
    }

    pub fn toggle_bookmark(&mut self, user: &str, slug: &str) -> bool {
        let key = (user.into(), slug.into());
        if self.bookmarks.contains(&key) {
            self.bookmarks.remove(&key);
            false
        } else {
            self.bookmarks.insert(key);
            true
        }
    }

    pub fn bookmarks(&self, user: &str) -> Vec<String> {
        self.bookmarks.iter().filter(|(owner, _)| owner == user).map(|(_, slug)| slug.clone()).collect()
    }

    pub fn push_note(&mut self, user: &str, kind: &str, title: &str, body: &str, href: &str, at: u64) -> Note {
        self.seq += 1;
        let note = Note {
            id: format!("n{}", self.seq),
            user: user.into(),
            kind: kind.into(),
            title: title.into(),
            body: body.into(),
            href: href.into(),
            read: false,
            at,
        };
        self.notes.push(note.clone());
        let count = self.notes.iter().filter(|row| row.user == user).count();
        if count > 50 {
            if let Some(index) = self.notes.iter().position(|row| row.user == user) {
                self.notes.remove(index);
            }
        }
        note
    }

    pub fn notes_for(&self, user: &str) -> Vec<&Note> {
        self.notes.iter().filter(|row| row.user == user).rev().take(20).collect()
    }

    pub fn mark_read(&mut self, user: &str, id: &str) -> usize {
        let mut count = 0;
        for note in &mut self.notes {
            if note.user == user && (id.is_empty() || note.id == id) && !note.read {
                note.read = true;
                count += 1;
            }
        }
        count
    }

    pub fn unread(&self, user: &str) -> usize {
        self.notes.iter().filter(|row| row.user == user && !row.read).count()
    }

    /// One open flag per user per market. A second file is refused.
    pub fn file_flag(&mut self, user: &str, slug: &str, reason: &str) -> Result<(), String> {
        if reason.trim().is_empty() {
            return Err("a flag needs a reason".into());
        }
        let key = (user.into(), slug.into());
        if self.flags.contains_key(&key) {
            return Err("you already flagged this market".into());
        }
        self.flags.insert(key, reason.trim().into());
        Ok(())
    }

    pub fn file_dispute(&mut self, user: &str, slug: &str, body: &str) -> Result<(), String> {
        let body = body.trim();
        if body.len() < 10 {
            return Err("a dispute needs at least 10 characters".into());
        }
        let key = (user.into(), slug.into());
        if self.disputes.contains_key(&key) {
            return Err("you already filed a dispute".into());
        }
        self.disputes.insert(key, body.into());
        Ok(())
    }
}
