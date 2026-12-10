use candid::{CandidType, Principal};
use ic_cdk::{caller, query, update};
use ic_stable_structures::memory_manager::{MemoryId, MemoryManager, VirtualMemory};
use ic_stable_structures::storable::Bound;
use ic_stable_structures::{DefaultMemoryImpl, StableBTreeMap, StableCell, Storable};
use serde::Deserialize;
use std::borrow::Cow;
use std::cell::RefCell;
use tpg_engine::cpmm::{buy_binary, initial_binary_pool, payout_rates, sell_binary, Pool};
use tpg_engine::gate::MarketGate;
use tpg_engine::SCHEMA_VERSION;

type Memory = VirtualMemory<DefaultMemoryImpl>;

#[derive(CandidType, Deserialize, Clone)]
struct Market {
    slug: String,
    question: String,
    description: String,
    topic: String,
    yes: f64,
    no: f64,
    p: f64,
    probability: f64,
    volume: f64,
    pot: f64,
    ante: f64,
    traders: u32,
    close_at_ms: u64,
    created_at_ms: u64,
    resolution: Option<String>,
    creator: Principal,
    creator_name: String,
    version: u64,
    shares_yes: Vec<Share>,
    shares_no: Vec<Share>,
}

#[derive(CandidType, Deserialize, Clone)]
struct Share {
    user: Principal,
    amount: f64,
}

impl Storable for Market {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(candid::encode_one(self).expect("encode market"))
    }
    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        candid::decode_one(&bytes).expect("decode market")
    }
    const BOUND: Bound = Bound::Unbounded;
}

thread_local! {
    static MEMORY: RefCell<MemoryManager<DefaultMemoryImpl>> =
        RefCell::new(MemoryManager::init(DefaultMemoryImpl::default()));
    static MARKETS: RefCell<StableBTreeMap<String, Market, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(0))),
    ));
    static LEDGER: RefCell<StableCell<String, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(1))),
        String::new(),
    ).expect("ledger"));
    static ROUTER: RefCell<StableCell<String, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(2))),
        String::new(),
    ).expect("router"));
    static APPLIED: RefCell<StableBTreeMap<String, String, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(3))),
    ));
    static GATE: RefCell<MarketGate> = RefCell::new(MarketGate::default());
}

fn pool_of(market: &Market) -> Pool {
    Pool { yes: market.yes, no: market.no, p: market.p }
}

fn ledger_id() -> Result<Principal, String> {
    let text = LEDGER.with(|cell| cell.borrow().get().clone());
    if text.is_empty() {
        Err("ledger shard is not configured".into())
    } else {
        Principal::from_text(text).map_err(|error| error.to_string())
    }
}

async fn ledger_call<T: for<'a> serde::Deserialize<'a> + CandidType>(method: &str, args: impl candid::utils::ArgumentEncoder) -> Result<T, String> {
    let ledger = ledger_id()?;
    let (value,): (T,) = ic_cdk::call(ledger, method, args).await.map_err(|error| format!("{error:?}"))?;
    Ok(value)
}

#[update]
fn set_ledger(ledger: Principal) -> Result<(), String> {
    if !ic_cdk::api::is_controller(&caller()) && caller().to_text() != ROUTER.with(|cell| cell.borrow().get().clone()) {
        return Err("only the controller or the router can set the ledger".into());
    }
    LEDGER.with(|cell| cell.borrow_mut().set(ledger.to_text()).expect("set"));
    Ok(())
}

#[update]
fn set_router(router: Principal) -> Result<(), String> {
    if !ic_cdk::api::is_controller(&caller()) {
        return Err("only a controller can set the router".into());
    }
    ROUTER.with(|cell| cell.borrow_mut().set(router.to_text()).expect("set"));
    Ok(())
}

#[derive(CandidType)]
struct Usage {
    markets: u32,
    stable_bytes: u64,
    cycles: u128,
    schema: u32,
}

#[query]
fn usage() -> Usage {
    Usage {
        markets: MARKETS.with(|map| map.borrow().len() as u32),
        stable_bytes: ic_cdk::api::stable::stable_size() as u64 * 65_536,
        cycles: ic_cdk::api::canister_balance128(),
        schema: SCHEMA_VERSION,
    }
}

#[query]
fn get_market(slug: String) -> Option<Market> {
    MARKETS.with(|map| map.borrow().get(&slug))
}

#[query]
fn list_markets(cursor: u32, limit: u32) -> Vec<Market> {
    let limit = limit.clamp(1, 20) as usize;
    MARKETS.with(|map| map.borrow().iter().skip(cursor as usize).take(limit).map(|(_, market)| market).collect())
}

#[update]
fn create_binary(slug: String, question: String, description: String, topic: String, ante: f64, probability: f64, close_at_ms: u64) -> Result<String, String> {
    if question.len() < 10 || description.len() < 20 {
        return Err("question or criteria are too short".into());
    }
    if ante < 50.0 || ante > tpg_engine::MAX_STAKE {
        return Err("ante is out of range".into());
    }
    if MARKETS.with(|map| map.borrow().contains_key(&slug)) {
        return Err("slug already exists".into());
    }
    let pool = initial_binary_pool(ante, probability)?;
    let market = Market {
        slug: slug.clone(),
        question,
        description,
        topic,
        yes: pool.yes,
        no: pool.no,
        p: pool.p,
        probability: tpg_engine::cpmm::binary_probability(pool),
        volume: 0.0,
        pot: ante,
        ante,
        traders: 0,
        close_at_ms,
        created_at_ms: ic_cdk::api::time() / 1_000_000,
        resolution: None,
        creator: caller(),
        creator_name: caller().to_text(),
        version: 1,
        shares_yes: vec![],
        shares_no: vec![],
    };
    MARKETS.with(|map| map.borrow_mut().insert(slug.clone(), market));
    Ok(slug)
}

fn holder_count(market: &Market) -> u32 {
    let mut ids = Vec::new();
    for row in market.shares_yes.iter().chain(market.shares_no.iter()) {
        if row.amount.abs() > 1e-9 && !ids.contains(&row.user) {
            ids.push(row.user);
        }
    }
    ids.len() as u32
}

fn bump_shares(rows: &mut Vec<Share>, user: Principal, delta: f64) {
    if let Some(found) = rows.iter_mut().find(|row| row.user == user) {
        found.amount += delta;
    } else if delta.abs() > 1e-12 {
        rows.push(Share { user, amount: delta });
    }
}

#[update]
async fn buy(slug: String, outcome: String, amount: f64, idem: String) -> Result<String, String> {
    if !(amount >= 1.0) || amount > tpg_engine::MAX_STAKE {
        return Err("amount is out of range".into());
    }
    let yes = outcome == "YES";
    if outcome != "YES" && outcome != "NO" {
        return Err("Choose YES or NO".into());
    }
    let user = caller();
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    let seen = MARKETS.with(|map| map.borrow().get(&slug).map(|market| market.version)).ok_or("market not found")?;
    let key = format!("{idem}:{slug}");
    let reserved: Result<(), String> = ledger_call("reserve", (key.clone(), user, slug.clone(), amount, 30_000_000_000u64)).await?;
    if let Err(error) = reserved {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Err(error);
    }
    let committed: Result<(), String> = ledger_call("commit", (key.clone(),)).await?;
    if let Err(error) = committed {
        let _ = ledger_call::<Result<(), String>>("release", (key,)).await;
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Err(error);
    }
    if let Some(receipt) = APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Ok(receipt);
    }
    let applied = MARKETS.with(|map| {
        let mut map = map.borrow_mut();
        let Some(mut market) = map.get(&slug) else {
            return Err("market not found".into());
        };
        if let Err(error) = MarketGate::claim_version(market.version, seen) {
            return Err(error);
        }
        if market.resolution.is_some() {
            return Err("market is resolved".into());
        }
        let trade = buy_binary(pool_of(&market), yes, amount)?;
        market.yes = trade.pool.yes;
        market.no = trade.pool.no;
        market.probability = trade.after;
        market.volume += amount;
        market.pot += amount;
        if yes {
            bump_shares(&mut market.shares_yes, user, trade.shares);
        } else {
            bump_shares(&mut market.shares_no, user, trade.shares);
        }
        market.traders = holder_count(&market);
        market.version += 1;
        let after = trade.after;
        let shares = trade.shares;
        map.insert(slug.clone(), market);
        Ok(format!("{shares}|{after}"))
    });
    let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
    match applied {
        Ok(text) => {
            APPLIED.with(|map| map.borrow_mut().insert(key, text.clone()));
            Ok(text)
        }
        Err(error) => {
            let _ = ledger_call::<Result<(), String>>("refund_commit", (key,)).await;
            Err(error)
        }
    }
}

#[update]
async fn sell(slug: String, outcome: String, shares: f64, idem: String) -> Result<String, String> {
    let yes = outcome == "YES";
    if outcome != "YES" && outcome != "NO" {
        return Err("Choose YES or NO".into());
    }
    let user = caller();
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    let quote = MARKETS.with(|map| {
        let market = map.borrow().get(&slug).ok_or("market not found")?;
        if market.resolution.is_some() {
            return Err("market is resolved".into());
        }
        let held = if yes {
            market.shares_yes.iter().find(|row| row.user == user).map(|row| row.amount).unwrap_or(0.0)
        } else {
            market.shares_no.iter().find(|row| row.user == user).map(|row| row.amount).unwrap_or(0.0)
        };
        if held + 1e-9 < shares {
            return Err("You don't have those shares".into());
        }
        let trade = sell_binary(pool_of(&market), yes, shares)?;
        Ok((market.version, trade.proceeds, trade))
    });
    let (seen, proceeds, trade) = match quote {
        Ok(value) => value,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
    let key = format!("sell:{idem}:{slug}");
    let paid: Result<(), String> = ledger_call("pay_from_pot", (key.clone(), slug.clone(), user, proceeds)).await?;
    if let Err(error) = paid {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Err(error);
    }
    if let Some(receipt) = APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Ok(receipt);
    }
    let applied = MARKETS.with(|map| {
        let mut map = map.borrow_mut();
        let mut market = map.get(&slug).ok_or("market not found")?;
        MarketGate::claim_version(market.version, seen)?;
        market.yes = trade.pool.yes;
        market.no = trade.pool.no;
        market.probability = trade.after;
        market.volume += proceeds;
        market.pot = (market.pot - proceeds).max(0.0);
        if yes {
            bump_shares(&mut market.shares_yes, user, -shares);
        } else {
            bump_shares(&mut market.shares_no, user, -shares);
        }
        market.traders = holder_count(&market);
        market.version += 1;
        let after = trade.after;
        map.insert(slug.clone(), market);
        Ok(format!("{proceeds}|{after}"))
    });
    let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
    if let Ok(text) = &applied {
        APPLIED.with(|map| map.borrow_mut().insert(key, text.clone()));
    }
    applied
}

#[update]
fn resolve_market(slug: String, resolution: String) -> Result<String, String> {
    let user = caller();
    MARKETS.with(|map| {
        let mut map = map.borrow_mut();
        let mut market = map.get(&slug).ok_or("market not found")?;
        if market.creator != user {
            return Err("only the creator can resolve".into());
        }
        if market.resolution.is_some() {
            return Err("already resolved".into());
        }
        if resolution != "YES" && resolution != "NO" && resolution != "CANCEL" {
            return Err("resolution must be YES, NO, or CANCEL".into());
        }
        let (yes_rate, no_rate) = if resolution == "CANCEL" { (0.0, 0.0) } else { payout_rates(&resolution, market.probability) };
        let _ = (yes_rate, no_rate);
        market.resolution = Some(resolution.clone());
        market.probability = if resolution == "YES" { 1.0 } else if resolution == "NO" { 0.0 } else { market.probability };
        map.insert(slug, market);
        Ok(resolution)
    })
}

#[update]
async fn seed_demo() -> String {
    if !ic_cdk::api::is_controller(&caller()) {
        return "only a controller can seed".into();
    }
    let slug = "gta-vi-october-2027".to_string();
    if MARKETS.with(|map| map.borrow().contains_key(&slug)) {
        return slug;
    }
    let pool = initial_binary_pool(200.0, 0.46).unwrap_or(Pool { yes: 200.0, no: 200.0, p: 0.46 });
    let market = Market {
        slug: slug.clone(),
        question: "Will Grand Theft Auto VI be on sale to the public before 1 October 2027?".into(),
        description: "Resolves YES if Rockstar offers GTA VI for public digital purchase before 1 October 2027. This seeded market is play money on the local replica.".into(),
        topic: "Culture".into(),
        yes: pool.yes,
        no: pool.no,
        p: pool.p,
        probability: tpg_engine::cpmm::binary_probability(pool),
        volume: 0.0,
        pot: 200.0,
        ante: 200.0,
        traders: 0,
        close_at_ms: 1_822_348_800_000,
        created_at_ms: ic_cdk::api::time() / 1_000_000,
        resolution: None,
        creator: caller(),
        creator_name: "Desk".into(),
        version: 1,
        shares_yes: vec![],
        shares_no: vec![],
    };
    MARKETS.with(|map| map.borrow_mut().insert(slug.clone(), market.clone()));
    if let Ok(router) = Principal::from_text(ROUTER.with(|cell| cell.borrow().get().clone())) {
        let row = crate::SummaryNote {
            slug: market.slug,
            question: market.question,
            topic: market.topic,
            probability: market.probability,
            volume: market.volume,
            close_at_ms: market.close_at_ms,
            resolution: String::new(),
            creator: market.creator_name,
            shard: ic_cdk::id().to_text(),
        };
        let _ = ic_cdk::call::<_, (Result<(), String>,)>(router, "note_summary", (row,)).await;
    }
    slug
}

#[derive(CandidType)]
struct SummaryNote {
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

#[query]
fn version() -> u32 {
    SCHEMA_VERSION
}

ic_cdk::export_candid!();
