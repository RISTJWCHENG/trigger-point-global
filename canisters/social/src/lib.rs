use candid::CandidType;
use ic_cdk::query;
use ic_stable_structures::memory_manager::{MemoryId, MemoryManager, VirtualMemory};
use ic_stable_structures::{DefaultMemoryImpl, StableCell};
use std::cell::RefCell;

type Memory = VirtualMemory<DefaultMemoryImpl>;

thread_local! {
    static MEMORY: RefCell<MemoryManager<DefaultMemoryImpl>> =
        RefCell::new(MemoryManager::init(DefaultMemoryImpl::default()));
    static VERSION: RefCell<StableCell<u32, Memory>> = RefCell::new(
        StableCell::init(MEMORY.with(|memory| memory.borrow().get(MemoryId::new(0))), 1).expect("version")
    );
}

#[derive(CandidType)]
struct Comment {
    id: String,
    body: String,
}

#[query]
fn list_comments(_slug: String) -> Vec<Comment> {
    Vec::new()
}

#[query]
fn version() -> u32 {
    VERSION.with(|cell| *cell.borrow().get())
}

#[query]
fn status() -> String {
    "deferred: comments, notifications, flags, and follows stay empty until a later round".into()
}

ic_cdk::export_candid!();
