use candid::{CandidType, Principal};
use ic_cdk::{caller, query, update};
use ic_stable_structures::memory_manager::{MemoryId, MemoryManager, VirtualMemory};
use ic_stable_structures::storable::Bound;
use ic_stable_structures::{DefaultMemoryImpl, StableBTreeMap, StableCell, Storable};
use serde::Deserialize;
use std::borrow::Cow;
use std::cell::RefCell;
use sha2::{Digest, Sha256};
use tpg_engine::keys::{acceptable_key, mask_key, KeyBook};
use tpg_engine::ledger::{LedgerBook, ReserveState};
use tpg_engine::migrate::migrate;
use tpg_engine::{SCHEMA_VERSION, STARTING_TP};

type Memory = VirtualMemory<DefaultMemoryImpl>;

#[derive(CandidType, Deserialize, Clone, Debug)]
struct StoredBook {
    schema: u32,
    available: Vec<(String, f64)>,
    pots: Vec<(String, f64)>,
    reserves: Vec<StoredReserve>,
}

#[derive(CandidType, Deserialize, Clone, Debug)]
struct StoredReserve {
    key: String,
    user: String,
    market: String,
    amount: f64,
    state: u8,
    expires_at: u64,
}

impl Storable for StoredBook {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(candid::encode_one(self).expect("encode book"))
    }
    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        candid::decode_one(&bytes).expect("decode book")
    }
    const BOUND: Bound = Bound::Unbounded;
}

thread_local! {
    static MEMORY: RefCell<MemoryManager<DefaultMemoryImpl>> =
        RefCell::new(MemoryManager::init(DefaultMemoryImpl::default()));
    static BOOK: RefCell<StableCell<StoredBook, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(0))),
        StoredBook { schema: SCHEMA_VERSION, available: vec![], pots: vec![], reserves: vec![] },
    ).expect("book"));
    static ALLOWED: RefCell<StableBTreeMap<String, u8, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(1))),
    ));
    static ROUTER: RefCell<StableCell<String, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(2))),
        String::new(),
    ).expect("router"));
    static BONUS: RefCell<StableBTreeMap<String, u64, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(3))),
    ));
    static NAMES: RefCell<StableBTreeMap<String, String, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(4))),
    ));
    // New map. Existing balance books stay on memory 0 and are not rewritten.
    static HANDLES: RefCell<StableBTreeMap<String, String, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(5))),
    ));
    // Read API keys. Hash -> principal. The token itself is not stored.
    static KEY_HASH: RefCell<StableBTreeMap<String, String, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(6))),
    ));
    // Principal -> hash and masked tail. Memory 0 is not rewritten.
    static KEY_USER: RefCell<StableBTreeMap<String, String, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(7))),
    ));
}

fn load_keys() -> KeyBook {
    let mut book = KeyBook::default();
    KEY_HASH.with(|map| {
        for (hash, user) in map.borrow().iter() {
            book.by_hash.insert(hash, user);
        }
    });
    KEY_USER.with(|map| {
        for (user, packed) in map.borrow().iter() {
            if let Some((hash, tail)) = packed.split_once('\n') {
                book.by_user.insert(user, (hash.into(), tail.into()));
            }
        }
    });
    book
}

fn save_keys(book: &KeyBook) {
    KEY_HASH.with(|map| {
        let mut map = map.borrow_mut();
        let stale: Vec<String> = map.iter().map(|(hash, _)| hash).collect();
        for hash in stale {
            map.remove(&hash);
        }
        for (hash, user) in &book.by_hash {
            map.insert(hash.clone(), user.clone());
        }
    });
    KEY_USER.with(|map| {
        let mut map = map.borrow_mut();
        let stale: Vec<String> = map.iter().map(|(user, _)| user).collect();
        for user in stale {
            map.remove(&user);
        }
        for (user, (hash, tail)) in &book.by_user {
            map.insert(user.clone(), format!("{hash}\n{tail}"));
        }
    });
}

fn digest(token: &str) -> String {
    Sha256::digest(token.as_bytes()).iter().map(|byte| format!("{byte:02x}")).collect()
}

fn token_from_bytes(bytes: &[u8]) -> String {
    let mut token = String::from("tpg_");
    for byte in bytes.iter().take(18) {
        token.push_str(&format!("{byte:02x}"));
    }
    token
}

fn load() -> LedgerBook {
    let stored = BOOK.with(|cell| cell.borrow().get().clone());
    let mut book = LedgerBook::default();
    for (user, amount) in stored.available {
        book.available.insert(user, amount);
    }
    for (market, amount) in stored.pots {
        book.pots.insert(market, amount);
    }
    for row in stored.reserves {
        book.reserves.insert(
            row.key,
            tpg_engine::ledger::Reserve {
                user: row.user,
                market: row.market,
                amount: row.amount,
                state: match row.state {
                    1 => ReserveState::Committed,
                    2 => ReserveState::Released,
                    _ => ReserveState::Reserved,
                },
                expires_at: row.expires_at,
            },
        );
    }
    book
}

fn save(book: &LedgerBook) {
    let stored = StoredBook {
        schema: SCHEMA_VERSION,
        available: book.available.iter().map(|(k, v)| (k.clone(), *v)).collect(),
        pots: book.pots.iter().map(|(k, v)| (k.clone(), *v)).collect(),
        reserves: book
            .reserves
            .iter()
            .map(|(key, row)| StoredReserve {
                key: key.clone(),
                user: row.user.clone(),
                market: row.market.clone(),
                amount: row.amount,
                state: match row.state {
                    ReserveState::Reserved => 0,
                    ReserveState::Committed => 1,
                    ReserveState::Released => 2,
                },
                expires_at: row.expires_at,
            })
            .collect(),
    };
    BOOK.with(|cell| cell.borrow_mut().set(stored).expect("save book"));
}

fn is_controller() -> bool {
    ic_cdk::api::is_controller(&caller())
}

fn assert_market_caller() -> Result<(), String> {
    let id = caller().to_text();
    if ALLOWED.with(|map| map.borrow().contains_key(&id)) {
        Ok(())
    } else {
        Err("only an authorized market shard can move balances".into())
    }
}

#[update]
fn set_router(router: Principal) -> Result<(), String> {
    if !is_controller() {
        return Err("only a controller can name the router".into());
    }
    ROUTER.with(|cell| cell.borrow_mut().set(router.to_text()).expect("router"));
    Ok(())
}

#[update]
fn authorize_market(shard: Principal) -> Result<(), String> {
    let router = ROUTER.with(|cell| cell.borrow().get().clone());
    if !is_controller() && caller().to_text() != router {
        return Err("only the controller or the router can authorize a market shard".into());
    }
    ALLOWED.with(|map| map.borrow_mut().insert(shard.to_text(), 1));
    Ok(())
}

#[update]
fn mint_pot(market: String, amount: f64) -> Result<(), String> {
    if !is_controller() {
        return Err("only a controller can mint genesis liquidity".into());
    }
    let mut book = load();
    *book.pots.entry(market).or_insert(0.0) += amount;
    save(&book);
    Ok(())
}

#[update]
fn open_account() -> f64 {
    let user = caller().to_text();
    let mut book = load();
    let balance = book.open_account(&user, STARTING_TP);
    save(&book);
    balance
}

#[query]
fn my_balance() -> f64 {
    load().balance(&caller().to_text())
}

#[update]
fn set_name(name: String) -> Result<(), String> {
    if !tpg_engine::name::valid_public_name(&name) {
        return Err("name must be 2-32 letters, numbers, spaces, or underscore".into());
    }
    let user = caller().to_text();
    let taken = NAMES.with(|map| map.borrow().iter().any(|(owner, stored)| stored == name && owner != user));
    if taken {
        return Err("that name is taken".into());
    }
    NAMES.with(|map| map.borrow_mut().insert(user, name));
    Ok(())
}

#[query]
fn name_of(user: Principal) -> String {
    let stored = NAMES.with(|map| map.borrow().get(&user.to_text()));
    tpg_engine::name::display_name(stored.as_deref(), &user.to_text())
}

#[update]
fn set_handle(handle: String) -> Result<(), String> {
    if !tpg_engine::name::valid_display_name(&handle) {
        return Err("handle must be 2-20 letters, numbers, or underscore".into());
    }
    let user = caller().to_text();
    let taken = HANDLES.with(|map| map.borrow().iter().any(|(owner, stored)| stored == handle && owner != user));
    if taken {
        return Err("that handle is taken".into());
    }
    HANDLES.with(|map| map.borrow_mut().insert(user, handle));
    Ok(())
}

#[update]
async fn rotate_api_key() -> Result<String, String> {
    let (bytes,): (Vec<u8>,) = ic_cdk::api::management_canister::main::raw_rand()
        .await
        .map_err(|error| format!("randomness unavailable: {error:?}"))?;
    let token = token_from_bytes(&bytes);
    if !acceptable_key(&token) {
        return Err("could not create a key".into());
    }
    let mut book = load_keys();
    book.rotate(&caller().to_text(), &digest(&token), &mask_key(&token));
    save_keys(&book);
    Ok(token)
}

#[update]
fn revoke_api_key() {
    let mut book = load_keys();
    book.revoke(&caller().to_text());
    save_keys(&book);
}

#[query]
fn api_key_tail() -> String {
    load_keys().tail(&caller().to_text()).unwrap_or_default().to_string()
}

/// Anonymous reads stay open. A presented key must match one we issued.
#[query]
fn principal_for_key(token: String) -> Option<Principal> {
    if !acceptable_key(&token) {
        return None;
    }
    let book = load_keys();
    let user = book.lookup(&digest(&token))?.to_string();
    Principal::from_text(user).ok()
}

#[query]
fn handle_of(user: Principal) -> String {
    let stored = HANDLES.with(|map| map.borrow().get(&user.to_text()));
    if let Some(handle) = stored.filter(|value| tpg_engine::name::valid_display_name(value)) {
        return handle;
    }
    let display = NAMES.with(|map| map.borrow().get(&user.to_text()));
    if let Some(name) = display.filter(|value| tpg_engine::name::valid_display_name(value)) {
        return name;
    }
    tpg_engine::name::short_principal(&user.to_text())
}

#[update]
fn peel(parent: String, child: String, amount: f64) -> Result<(), String> {
    assert_market_caller()?;
    let mut book = load();
    book.peel(&parent, &child, amount)?;
    save(&book);
    Ok(())
}

#[query]
fn usage() -> Usage {
    Usage {
        users: load().available.len() as u32,
        stable_bytes: ic_cdk::api::stable::stable_size() as u64 * 65_536,
        cycles: ic_cdk::api::canister_balance128(),
        schema: SCHEMA_VERSION,
    }
}

#[derive(CandidType)]
struct Usage {
    users: u32,
    stable_bytes: u64,
    cycles: u128,
    schema: u32,
}

#[update]
fn reserve(key: String, user: Principal, market: String, amount: f64, ttl_ns: u64) -> Result<(), String> {
    assert_market_caller()?;
    let mut book = load();
    book.reserve(&key, &user.to_text(), &market, amount, ic_cdk::api::time(), ttl_ns)?;
    save(&book);
    Ok(())
}

#[update]
fn commit(key: String) -> Result<(), String> {
    assert_market_caller()?;
    let mut book = load();
    book.commit(&key)?;
    save(&book);
    Ok(())
}

#[update]
fn release(key: String) -> Result<(), String> {
    assert_market_caller()?;
    let mut book = load();
    book.release(&key)?;
    save(&book);
    Ok(())
}

#[update]
fn refund_commit(key: String) -> Result<(), String> {
    assert_market_caller()?;
    let mut book = load();
    let Some(row) = book.reserves.get(&key).cloned() else {
        return Err("unknown reserve".into());
    };
    if row.state != ReserveState::Committed {
        return Err("reserve is not committed".into());
    }
    let pot = book.pot(&row.market);
    if pot + 1e-6 < row.amount {
        return Err("pot is short".into());
    }
    book.pots.insert(row.market.clone(), pot - row.amount);
    *book.available.entry(row.user.clone()).or_insert(0.0) += row.amount;
    if let Some(stored) = book.reserves.get_mut(&key) {
        stored.state = ReserveState::Released;
    }
    save(&book);
    Ok(())
}

#[update]
fn pay_from_pot(key: String, market: String, user: Principal, amount: f64) -> Result<(), String> {
    assert_market_caller()?;
    let mut book = load();
    if let Some(existing) = book.reserves.get(&key) {
        if existing.state == ReserveState::Committed && (existing.amount - amount).abs() < 1e-6 {
            return Ok(());
        }
        return Err("payout key reused".into());
    }
    book.credit_from_pot(&market, &user.to_text(), amount)?;
    book.reserves.insert(
        key,
        tpg_engine::ledger::Reserve {
            user: user.to_text(),
            market,
            amount,
            state: ReserveState::Committed,
            expires_at: u64::MAX,
        },
    );
    save(&book);
    Ok(())
}

#[update]
fn expire() -> u32 {
    if assert_market_caller().is_err() && !is_controller() {
        return 0;
    }
    let mut book = load();
    let count = book.expire(ic_cdk::api::time());
    save(&book);
    count as u32
}

#[update]
fn claim_bonus() -> Result<f64, String> {
    let user = caller().to_text();
    let mut book = load();
    let day = ic_cdk::api::time() / 86_400_000_000_000;
    if BONUS.with(|map| map.borrow().get(&user)) == Some(day) {
        return Ok(book.balance(&user));
    }
    book.open_account(&user, STARTING_TP);
    *book.available.entry(user.clone()).or_insert(0.0) += tpg_engine::DAILY_BONUS_TP;
    BONUS.with(|map| map.borrow_mut().insert(user, day));
    let balance = book.balance(&caller().to_text());
    save(&book);
    Ok(balance)
}

#[query]
fn version() -> u32 {
    let stored = BOOK.with(|cell| cell.borrow().get().schema);
    migrate(stored).0
}

#[ic_cdk::init]
fn init() {
    let _ = migrate(0);
}

#[ic_cdk::post_upgrade]
fn post_upgrade() {
    let schema = BOOK.with(|cell| cell.borrow().get().schema);
    let (next, _) = migrate(schema);
    if next != schema {
        BOOK.with(|cell| {
            let mut stored = cell.borrow().get().clone();
            stored.schema = next;
            cell.borrow_mut().set(stored).expect("migrate");
        });
    }
}

ic_cdk::export_candid!();
