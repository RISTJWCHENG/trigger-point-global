use candid::{CandidType, Principal};
use ic_cdk::{caller, query, update};
use ic_stable_structures::memory_manager::{MemoryId, MemoryManager, VirtualMemory};
use ic_stable_structures::storable::Bound;
use ic_stable_structures::{DefaultMemoryImpl, StableBTreeMap, StableCell, Storable};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::cell::RefCell;
use tpg_engine::route::{check_cycles, principal_bucket, route_market, Route, ShardLoad, SpawnLock};
use tpg_engine::search::{page, Query, Summary};

type Memory = VirtualMemory<DefaultMemoryImpl>;

#[derive(CandidType, Deserialize, Clone)]
struct Limits {
    max_markets: u32,
    max_users: u32,
    max_stable_bytes: u64,
    cycles_floor: u128,
    spawn_cost: u128,
    topup: u128,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            max_markets: 500,
            max_users: 5_000,
            max_stable_bytes: 200_000_000,
            cycles_floor: 500_000_000_000,
            spawn_cost: 1_000_000_000_000,
            topup: 500_000_000_000,
        }
    }
}

#[derive(CandidType, Deserialize, Clone)]
struct SummaryRow {
    slug: String,
    question: String,
    topic: String,
    probability: f64,
    volume: f64,
    close_at_ms: u64,
    resolution: String,
    creator: String,
    shard: String,
}

impl Storable for SummaryRow {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(candid::encode_one(self).expect("summary"))
    }
    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        candid::decode_one(&bytes).expect("summary")
    }
    const BOUND: Bound = Bound::Unbounded;
}

#[derive(CandidType, Deserialize, Clone)]
struct LimitsStore(Limits);

impl Storable for LimitsStore {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(candid::encode_one(&self.0).expect("limits"))
    }
    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        LimitsStore(candid::decode_one(&bytes).expect("limits"))
    }
    const BOUND: Bound = Bound::Unbounded;
}

#[derive(CandidType, Deserialize, Clone, Default)]
struct WasmBlob(Vec<u8>);

impl Storable for WasmBlob {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(candid::encode_one(&self.0).expect("wasm"))
    }
    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        WasmBlob(candid::decode_one(&bytes).unwrap_or_default())
    }
    const BOUND: Bound = Bound::Unbounded;
}

thread_local! {
    static MEMORY: RefCell<MemoryManager<DefaultMemoryImpl>> =
        RefCell::new(MemoryManager::init(DefaultMemoryImpl::default()));
    static MARKETS: RefCell<StableBTreeMap<String, SummaryRow, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(0))),
    ));
    static MARKET_SHARDS: RefCell<StableBTreeMap<String, u32, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(1))),
    ));
    static LEDGER_SHARDS: RefCell<StableBTreeMap<String, u32, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(2))),
    ));
    static LIMITS: RefCell<StableCell<LimitsStore, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(3))),
        LimitsStore(Limits::default()),
    ).expect("limits"));
    static ALERT: RefCell<StableCell<String, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(4))),
        String::new(),
    ).expect("alert"));
    static MARKET_WASM: RefCell<StableCell<WasmBlob, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(5))),
        WasmBlob(vec![]),
    ).expect("wasm"));
    static COUNTS: RefCell<StableBTreeMap<String, u32, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(6))),
    ));
    static SPAWN_UNTIL: RefCell<StableCell<u64, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(7))),
        0,
    ).expect("spawn lease"));
    // Operators who may see the cycles warning. Controllers already can.
    // A new map, so the registry on memory 0-8 is not rewritten.
    static OPERATORS: RefCell<StableBTreeMap<String, u8, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(9))),
    ));
    static META: RefCell<StableBTreeMap<String, Meta, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(8))),
    ));
}

#[derive(CandidType, Deserialize, Clone)]
struct Meta {
    kind: String,
    liquidity: f64,
}

impl Storable for Meta {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(candid::encode_one(self).expect("meta"))
    }
    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        candid::decode_one(&bytes).unwrap_or(Meta { kind: "BINARY".into(), liquidity: 0.0 })
    }
    const BOUND: Bound = Bound::Unbounded;
}

fn controller() -> bool {
    ic_cdk::api::is_controller(&caller())
}

fn limits() -> Limits {
    LIMITS.with(|cell| cell.borrow().get().0.clone())
}

fn set_alert(text: String) {
    ALERT.with(|cell| cell.borrow_mut().set(text).expect("alert"));
}

#[derive(CandidType)]
struct Registry {
    market_shards: Vec<Principal>,
    ledger_shards: Vec<Principal>,
    markets: u32,
    alert: String,
    cycles: u128,
}

#[query]
fn registry() -> Registry {
    Registry {
        market_shards: MARKET_SHARDS.with(|map| map.borrow().iter().map(|(id, _)| Principal::from_text(id).unwrap_or(Principal::anonymous())).collect()),
        ledger_shards: LEDGER_SHARDS.with(|map| map.borrow().iter().map(|(id, _)| Principal::from_text(id).unwrap_or(Principal::anonymous())).collect()),
        markets: MARKETS.with(|map| map.borrow().len() as u32),
        alert: ALERT.with(|cell| cell.borrow().get().clone()),
        cycles: ic_cdk::api::canister_balance128(),
    }
}

#[query]
fn cycles_alert() -> String {
    ALERT.with(|cell| cell.borrow().get().clone())
}

#[query]
fn am_operator() -> bool {
    controller() || OPERATORS.with(|map| map.borrow().contains_key(&caller().to_text()))
}

#[update]
fn allow_operator(user: Principal) -> Result<(), String> {
    if !controller() {
        return Err("only a controller can allow an operator".into());
    }
    OPERATORS.with(|map| map.borrow_mut().insert(user.to_text(), 1));
    Ok(())
}

#[query]
fn ledger_for(user: Principal) -> Result<Principal, String> {
    let shards: Vec<String> = LEDGER_SHARDS.with(|map| map.borrow().iter().map(|(id, _)| id).collect());
    if shards.is_empty() {
        return Err("no ledger shard".into());
    }
    let index = principal_bucket(&user.to_text(), shards.len() as u32) as usize;
    Principal::from_text(&shards[index]).map_err(|error| error.to_string())
}

#[update]
fn register_genesis(market: Principal, ledger: Principal) -> Result<(), String> {
    if !controller() {
        return Err("only a controller can register the genesis shards".into());
    }
    MARKET_SHARDS.with(|map| map.borrow_mut().insert(market.to_text(), 0));
    LEDGER_SHARDS.with(|map| map.borrow_mut().insert(ledger.to_text(), 0));
    COUNTS.with(|map| map.borrow_mut().insert(market.to_text(), 0));
    Ok(())
}

#[update]
fn set_limits(max_markets: u32, max_users: u32, max_stable_bytes: u64, cycles_floor: u128, spawn_cost: u128, topup: u128) -> Result<(), String> {
    if !controller() {
        return Err("only a controller can set limits".into());
    }
    LIMITS.with(|cell| {
        cell.borrow_mut()
            .set(LimitsStore(Limits { max_markets, max_users, max_stable_bytes, cycles_floor, spawn_cost, topup }))
            .expect("limits")
    });
    Ok(())
}

#[update]
fn append_market_wasm(chunk: Vec<u8>) -> Result<u32, String> {
    if !controller() {
        return Err("only a controller can upload wasm".into());
    }
    if chunk.len() > 1_000_000 {
        return Err("chunk exceeds 1MB".into());
    }
    MARKET_WASM.with(|cell| {
        let mut blob = cell.borrow().get().0.clone();
        blob.extend_from_slice(&chunk);
        cell.borrow_mut().set(WasmBlob(blob)).expect("wasm");
        Ok(cell.borrow().get().0.len() as u32)
    })
}

#[query]
fn market_wasm_hash() -> String {
    let bytes = MARKET_WASM.with(|cell| cell.borrow().get().0.clone());
    hex_hash(&bytes)
}

fn hex_hash(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[derive(CandidType)]
struct SearchHit {
    slug: String,
    question: String,
    topic: String,
    probability: f64,
    volume: f64,
    close_at_ms: u64,
    shard: Principal,
}

#[query]
fn search(text: String, topic: String, status: String, cursor: u32, limit: u32) -> Vec<SearchHit> {
    let rows: Vec<Summary> = MARKETS.with(|map| {
        map.borrow()
            .iter()
            .map(|(_, row)| {
                let meta = META.with(|map| map.borrow().get(&row.slug).unwrap_or(Meta { kind: "BINARY".into(), liquidity: 0.0 }));
                Summary {
                slug: row.slug,
                question: row.question,
                topic: row.topic,
                kind: meta.kind,
                probability: row.probability,
                volume: row.volume,
                liquidity: meta.liquidity,
                close_at_ms: row.close_at_ms,
                resolution: if row.resolution.is_empty() { None } else { Some(row.resolution) },
                creator: row.creator,
                shard: row.shard,
            }})
            .collect()
    });
    let query = Query {
        text,
        topic,
        status,
        now_ms: ic_cdk::api::time() / 1_000_000,
        ..Query::default()
    };
    let (hits, _) = page(&rows, &query, cursor as usize, limit as usize);
    hits.into_iter()
        .filter_map(|row| {
            Some(SearchHit {
                slug: row.slug.clone(),
                question: row.question.clone(),
                topic: row.topic.clone(),
                probability: row.probability,
                volume: row.volume,
                close_at_ms: row.close_at_ms,
                shard: Principal::from_text(&row.shard).ok()?,
            })
        })
        .collect()
}

fn opt_bound(value: f64) -> Option<f64> {
    if value < 0.0 { None } else { Some(value) }
}

#[derive(CandidType, Clone)]
struct FeedHit {
    slug: String,
    question: String,
    topic: String,
    kind: String,
    probability: f64,
    volume: f64,
    liquidity: f64,
    close_at_ms: u64,
    resolution: String,
    creator: String,
    shard: Principal,
}

#[query]
fn search_feed(
    text: String,
    topics: String,
    statuses: String,
    kinds: String,
    creator: String,
    prob_min: f64,
    prob_max: f64,
    volume_min: f64,
    liquidity_min: f64,
    closing_ms: u64,
    close_before_ms: u64,
    cursor: u32,
    limit: u32,
) -> Vec<FeedHit> {
    let rows = indexed_rows();
    let query = Query {
        text,
        topics,
        statuses,
        kinds,
        creator,
        prob_min: opt_bound(prob_min),
        prob_max: opt_bound(prob_max),
        volume_min: opt_bound(volume_min),
        liquidity_min: opt_bound(liquidity_min),
        closing_ms: if closing_ms == 0 { None } else { Some(closing_ms) },
        close_before_ms: if close_before_ms == 0 { None } else { Some(close_before_ms) },
        now_ms: ic_cdk::api::time() / 1_000_000,
        ..Query::default()
    };
    let (hits, _) = page(&rows, &query, cursor as usize, limit as usize);
    hits.into_iter()
        .filter_map(|row| {
            Some(FeedHit {
                slug: row.slug.clone(),
                question: row.question.clone(),
                topic: row.topic.clone(),
                kind: row.kind.clone(),
                probability: row.probability,
                volume: row.volume,
                liquidity: row.liquidity,
                close_at_ms: row.close_at_ms,
                resolution: row.resolution.clone().unwrap_or_default(),
                creator: row.creator.clone(),
                shard: Principal::from_text(&row.shard).ok()?,
            })
        })
        .collect()
}

fn indexed_rows() -> Vec<Summary> {
    MARKETS.with(|map| {
        map.borrow()
            .iter()
            .map(|(_, row)| {
                let meta = META.with(|meta| meta.borrow().get(&row.slug).unwrap_or(Meta { kind: "BINARY".into(), liquidity: 0.0 }));
                Summary {
                    slug: row.slug,
                    question: row.question,
                    topic: row.topic,
                    kind: meta.kind,
                    probability: row.probability,
                    volume: row.volume,
                    liquidity: meta.liquidity,
                    close_at_ms: row.close_at_ms,
                    resolution: if row.resolution.is_empty() { None } else { Some(row.resolution) },
                    creator: row.creator,
                    shard: row.shard,
                }
            })
            .collect()
    })
}

#[update]
fn note_meta(slug: String, kind: String, liquidity: f64) -> Result<(), String> {
    if !MARKET_SHARDS.with(|map| map.borrow().contains_key(&caller().to_text())) {
        return Err("only a market shard can update the index".into());
    }
    META.with(|map| map.borrow_mut().insert(slug, Meta { kind, liquidity }));
    Ok(())
}

#[update]
fn note_summary(row: SummaryRow) -> Result<(), String> {
    if !MARKET_SHARDS.with(|map| map.borrow().contains_key(&caller().to_text())) {
        return Err("only a market shard can update the index".into());
    }
    MARKETS.with(|map| map.borrow_mut().insert(row.slug.clone(), row));
    Ok(())
}

#[update]
fn note_count(count: u32) -> Result<(), String> {
    let id = caller().to_text();
    if !MARKET_SHARDS.with(|map| map.borrow().contains_key(&id)) {
        return Err("unknown shard".into());
    }
    COUNTS.with(|map| map.borrow_mut().insert(id, count));
    Ok(())
}

fn loads() -> Vec<ShardLoad> {
    MARKET_SHARDS.with(|map| {
        map.borrow()
            .iter()
            .map(|(id, _)| {
                let markets = COUNTS.with(|counts| counts.borrow().get(&id).unwrap_or(0));
                ShardLoad { id, markets, pending: 0, stable_bytes: 0, users: 0 }
            })
            .collect()
    })
}

#[update]
async fn route_new_market() -> Result<Principal, String> {
    let limits = limits();
    match route_market(&loads(), limits.max_markets, limits.max_stable_bytes) {
        Route::Use(id) => Principal::from_text(id).map_err(|error| error.to_string()),
        Route::Spawn => spawn_market_shard().await,
    }
}

async fn spawn_market_shard() -> Result<Principal, String> {
    let now = ic_cdk::api::time();
    let mut lock = SpawnLock { busy_until_ns: SPAWN_UNTIL.with(|cell| *cell.borrow().get()) };
    lock.try_begin(now, 60_000_000_000)?;
    SPAWN_UNTIL.with(|cell| cell.borrow_mut().set(lock.busy_until_ns).expect("lease"));
    let result = spawn_market_shard_locked().await;
    SPAWN_UNTIL.with(|cell| cell.borrow_mut().set(0).expect("clear lease"));
    result
}

async fn spawn_market_shard_locked() -> Result<Principal, String> {
    let limits = limits();
    let balance = ic_cdk::api::canister_balance128();
    if let Err(error) = check_cycles(balance, limits.cycles_floor, limits.spawn_cost) {
        set_alert(error.clone());
        return Err(error);
    }
    set_alert(String::new());
    let wasm = MARKET_WASM.with(|cell| cell.borrow().get().0.clone());
    if wasm.len() < 1000 {
        let error = "market shard wasm is not loaded; refusing to spawn an empty canister".to_string();
        set_alert(error.clone());
        return Err(error);
    }
    #[derive(CandidType)]
    struct Settings {
        controllers: Option<Vec<Principal>>,
    }
    #[derive(CandidType)]
    struct CreateArg {
        settings: Option<Settings>,
    }
    #[derive(CandidType, Deserialize)]
    struct Created {
        canister_id: Principal,
    }
    let arg = CreateArg { settings: Some(Settings { controllers: Some(vec![ic_cdk::id()]) }) };
    let created: (Created,) = ic_cdk::api::call::call_with_payment128(Principal::management_canister(), "create_canister", (arg,), limits.spawn_cost)
        .await
        .map_err(|(code, message)| format!("create_canister {code:?}: {message}"))?;
    let id = created.0.canister_id;
    #[derive(CandidType)]
    enum Mode {
        install,
    }
    #[derive(CandidType)]
    struct InstallArg {
        mode: Mode,
        canister_id: Principal,
        wasm_module: Vec<u8>,
        arg: Vec<u8>,
    }
    let install = InstallArg { mode: Mode::install, canister_id: id, wasm_module: wasm, arg: vec![] };
    ic_cdk::call::<_, ()>(Principal::management_canister(), "install_code", (install,))
        .await
        .map_err(|(code, message)| format!("install_code {code:?}: {message}"))?;
    MARKET_SHARDS.with(|map| map.borrow_mut().insert(id.to_text(), 0));
    COUNTS.with(|map| map.borrow_mut().insert(id.to_text(), 0));
    if let Some(ledger) = LEDGER_SHARDS.with(|map| map.borrow().iter().next().map(|(id, _)| id)) {
        if let Ok(ledger) = Principal::from_text(&ledger) {
            let _: Result<(), String> = ic_cdk::call(ledger, "authorize_market", (id,))
                .await
                .map(|(result,): (Result<(), String>,)| result)
                .unwrap_or(Err("authorize failed".into()));
            let _: Result<(), String> = ic_cdk::call(id, "set_ledger", (ledger,))
                .await
                .map(|(result,): (Result<(), String>,)| result)
                .unwrap_or(Err("set_ledger failed".into()));
        }
    }
    let _ = ic_cdk::call::<_, ()>(id, "set_router", (ic_cdk::id(),)).await;
    Ok(id)
}

#[update]
async fn maintain() -> String {
    let limits = limits();
    let balance = ic_cdk::api::canister_balance128();
    if balance < limits.cycles_floor {
        let alert = format!("low cycles: have {balance} floor {}", limits.cycles_floor);
        set_alert(alert.clone());
        return alert;
    }
    let mut notes = Vec::new();
    let shards: Vec<Principal> = MARKET_SHARDS.with(|map| {
        map.borrow().iter().filter_map(|(id, _)| Principal::from_text(&id).ok()).collect()
    });
    for shard in shards {
        if let Ok((usage,)) = ic_cdk::call::<_, (Usage,)>(shard, "usage", ()).await {
            COUNTS.with(|map| map.borrow_mut().insert(shard.to_text(), usage.markets));
            notes.push(format!("{} markets {}", shard, usage.markets));
            if usage.cycles < limits.topup && balance > limits.cycles_floor + limits.topup {
                let top = top_up(shard, limits.topup).await;
                notes.push(top);
            }
        }
    }
    match route_market(&loads(), limits.max_markets, limits.max_stable_bytes) {
        Route::Spawn => match spawn_market_shard().await {
            Ok(id) => notes.push(format!("spawned {id}")),
            Err(error) => notes.push(error),
        },
        Route::Use(id) => {
            let current = ALERT.with(|cell| cell.borrow().get().clone());
            if !current.is_empty() {
                set_alert(String::new());
            }
            notes.push(format!("room on {id}"));
        }
    }
    notes.join("; ")
}

#[derive(CandidType, Deserialize)]
struct Usage {
    markets: u32,
    stable_bytes: u64,
    cycles: u128,
    schema: u32,
}

async fn top_up(canister_id: Principal, amount: u128) -> String {
    #[derive(CandidType)]
    struct Arg {
        canister_id: Principal,
    }
    match ic_cdk::api::call::call_with_payment128::<_, ()>(Principal::management_canister(), "deposit_cycles", (Arg { canister_id },), amount).await {
        Ok(_) => format!("topped up {canister_id}"),
        Err((code, message)) => format!("top up failed {code:?}: {message}"),
    }
}

#[update]
async fn top_up_shard(shard: Principal) -> Result<String, String> {
    if !controller() {
        return Err("only a controller can top up a shard".into());
    }
    let amount = limits().topup;
    let balance = ic_cdk::api::canister_balance128();
    check_cycles(balance, limits().cycles_floor, amount)?;
    Ok(top_up(shard, amount).await)
}

#[update]
async fn upgrade_next_shard() -> Result<String, String> {
    if !controller() {
        return Err("only a controller can upgrade shards".into());
    }
    let wasm = MARKET_WASM.with(|cell| cell.borrow().get().0.clone());
    if wasm.len() < 1000 {
        return Err("market shard wasm is not loaded".into());
    }
    let Some(target) = MARKET_SHARDS.with(|map| map.borrow().iter().next().map(|(id, _)| id)) else {
        return Err("no shard".into());
    };
    let canister_id = Principal::from_text(&target).map_err(|error| error.to_string())?;
    #[derive(CandidType)]
    enum Mode {
        upgrade,
    }
    #[derive(CandidType)]
    struct InstallArg {
        mode: Mode,
        canister_id: Principal,
        wasm_module: Vec<u8>,
        arg: Vec<u8>,
    }
    ic_cdk::call::<_, ()>(
        Principal::management_canister(),
        "install_code",
        (InstallArg { mode: Mode::upgrade, canister_id, wasm_module: wasm, arg: vec![] },),
    )
    .await
    .map_err(|(code, message)| format!("upgrade {code:?}: {message}"))?;
    Ok(format!("upgraded {canister_id}"))
}

#[ic_cdk::init]
fn init() {
    // Six hours, not 30 seconds. Each tick calls every market shard and used to
    // rewrite stable memory even when nothing changed. Upgrades clear timers,
    // and post_upgrade does not start a new one.
    let _ = ic_cdk_timers::set_timer_interval(std::time::Duration::from_secs(6 * 60 * 60), || {
        ic_cdk::spawn(async {
            let _ = maintain().await;
        });
    });
}

ic_cdk::export_candid!();
