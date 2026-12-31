use candid::{CandidType, Principal};
use ic_cdk::{caller, query, update};
use ic_stable_structures::memory_manager::{MemoryId, MemoryManager, VirtualMemory};
use ic_stable_structures::storable::Bound;
use ic_stable_structures::{DefaultMemoryImpl, StableBTreeMap, StableCell, Storable};
use serde::Deserialize;
use std::borrow::Cow;
use std::cell::RefCell;
use tpg_engine::cpmm::{initial_binary_pool, sell_binary, Pool};
use tpg_engine::gate::MarketGate;
use tpg_engine::SCHEMA_VERSION;

pub(crate) type Memory = VirtualMemory<DefaultMemoryImpl>;

#[derive(CandidType, Deserialize, Clone)]
pub(crate) struct Market {
    pub(crate) slug: String,
    pub(crate) question: String,
    pub(crate) description: String,
    pub(crate) topic: String,
    pub(crate) yes: f64,
    pub(crate) no: f64,
    pub(crate) p: f64,
    pub(crate) probability: f64,
    pub(crate) volume: f64,
    pub(crate) pot: f64,
    pub(crate) ante: f64,
    pub(crate) traders: u32,
    pub(crate) close_at_ms: u64,
    pub(crate) created_at_ms: u64,
    pub(crate) resolution: Option<String>,
    pub(crate) creator: Principal,
    pub(crate) creator_name: String,
    pub(crate) version: u64,
    pub(crate) shares_yes: Vec<Share>,
    pub(crate) shares_no: Vec<Share>,
}

#[derive(CandidType, Deserialize, Clone)]
pub(crate) struct Share {
    pub(crate) user: Principal,
    pub(crate) amount: f64,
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
    pub(crate) static MEMORY: RefCell<MemoryManager<DefaultMemoryImpl>> =
        RefCell::new(MemoryManager::init(DefaultMemoryImpl::default()));
    pub(crate) static MARKETS: RefCell<StableBTreeMap<String, Market, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(0))),
    ));
    pub(crate) static LEDGER: RefCell<StableCell<String, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(1))),
        String::new(),
    ).expect("ledger"));
    pub(crate) static ROUTER: RefCell<StableCell<String, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(2))),
        String::new(),
    ).expect("router"));
    pub(crate) static APPLIED: RefCell<StableBTreeMap<String, String, Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(3))),
    ));
    pub(crate) static GATE: RefCell<MarketGate> = RefCell::new(MarketGate::default());
}

mod extra;
mod trading;

pub(crate) fn pool_of(market: &Market) -> Pool {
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

pub(crate) async fn ledger_call<T: for<'a> serde::Deserialize<'a> + CandidType>(method: &str, args: impl candid::utils::ArgumentEncoder) -> Result<T, String> {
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
async fn create_binary(slug: String, question: String, description: String, topic: String, ante: f64, probability: f64, close_at_ms: u64) -> Result<String, String> {
    extra::open_market(slug, question, description, topic, "BINARY".into(), vec![], vec![probability], ante, close_at_ms).await
}

fn holder_count(market: &Market) -> u32 {
    tpg_engine::holders::count_holders(market.shares_yes.iter().chain(market.shares_no.iter()).map(|row| (row.user, row.amount)))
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
    match extra::kind_of(&slug).as_str() {
        "MULTIPLE" | "NUMERIC" => return extra::buy_choice(slug, outcome, amount, idem).await,
        "INDEPENDENT" => return extra::buy_independent(slug, outcome, amount, idem).await,
        "SCALAR" => extra::prepare_scalar(&slug)?,
        _ => {}
    }
    if outcome != "YES" && outcome != "NO" {
        return Err("Choose YES or NO".into());
    }
    let user = caller();
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    let seen = match MARKETS.with(|map| map.borrow().get(&slug).map(|market| market.version)) {
        Some(version) => version,
        None => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err("market not found".into());
        }
    };
    let key = format!("{idem}:{slug}");
    if let Some(receipt) = APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        extra::schedule_refresh(&slug);
        extra::schedule_fill(&slug);
        return Ok(receipt);
    }
    if let Some((_snapshot, trading_balance)) = trading::take_buy(&user.to_text(), &slug, amount)? {
        if let Err(error) = extra::claim_seen(&slug, seen) {
            let _ = trading::refund_buy(&user.to_text(), &slug, amount);
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
        let taken = extra::take_charged(&slug, user, &outcome, amount, None).await;
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return match taken {
            Ok(fill) => {
                let unspent = (amount - fill.spent).max(0.0);
                let trading_balance = if unspent > 1e-8 {
                    trading::refund_buy(&user.to_text(), &slug, unspent).unwrap_or(trading_balance)
                } else {
                    trading_balance
                };
                let text = format!("{}|{}", fill.shares, fill.after);
                let receipt = extra::stamp_receipt(&text, None, trading_balance);
                APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
                extra::schedule_fill(&slug);
                extra::schedule_refresh(&slug);
                Ok(receipt)
            }
            Err(error) => {
                let spent = extra::taker_spent_since(&slug, &user, &outcome, seen);
                let unspent = (amount - spent).max(0.0);
                if unspent > 1e-8 {
                    let _ = trading::refund_buy(&user.to_text(), &slug, unspent);
                }
                if spent > 1e-8 {
                    let fill_shares = extra::taker_shares_since(&slug, &user, &outcome);
                    let after = MARKETS.with(|map| map.borrow().get(&slug).map(|market| market.probability).unwrap_or(0.0));
                    let text = format!("{fill_shares}|{after}");
                    let receipt = extra::stamp_receipt(&text, None, trading::balance_of(&user.to_text()));
                    APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
                    extra::schedule_fill(&slug);
                    extra::schedule_refresh(&slug);
                    return Ok(receipt);
                }
                Err(error)
            }
        };
    }
    let balance = match extra::charge_user(key.clone(), user, slug.clone(), amount).await {
        Ok(balance) => balance,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
    if let Some(receipt) = APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        extra::schedule_refresh(&slug);
        extra::schedule_fill(&slug);
        return Ok(receipt);
    }
    if let Err(error) = extra::claim_seen(&slug, seen) {
        let _ = ledger_call::<Result<(), String>>("refund_commit", (key,)).await;
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Err(error);
    }
    let taken = extra::take_charged(&slug, user, &outcome, amount, None).await;
    let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
    match taken {
        Ok(fill) => {
            let unspent = (amount - fill.spent).max(0.0);
            if unspent > 1e-8 {
                let refunded: Result<(), String> = ledger_call("refund_commit_amount", (key.clone(), unspent)).await?;
                refunded?;
            }
            let trading_balance = trading::balance_of(&user.to_text());
            let text = format!("{}|{}", fill.shares, fill.after);
            let receipt = extra::stamp_receipt(&text, Some(balance), trading_balance);
            APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
            extra::schedule_fill(&slug);
            extra::schedule_refresh(&slug);
            Ok(receipt)
        }
        Err(error) => {
            let spent = extra::taker_spent_since(&slug, &user, &outcome, seen);
            let unspent = (amount - spent).max(0.0);
            if spent <= 1e-8 {
                let _ = ledger_call::<Result<(), String>>("refund_commit", (key,)).await;
                return Err(error);
            }
            if unspent > 1e-8 {
                let refunded: Result<(), String> = ledger_call("refund_commit_amount", (key.clone(), unspent)).await?;
                refunded?;
            }
            let fill_shares = extra::taker_shares_since(&slug, &user, &outcome);
            let after = MARKETS.with(|map| map.borrow().get(&slug).map(|market| market.probability).unwrap_or(0.0));
            let text = format!("{fill_shares}|{after}");
            let receipt = extra::stamp_receipt(&text, Some(balance), trading::balance_of(&user.to_text()));
            APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
            extra::schedule_fill(&slug);
            extra::schedule_refresh(&slug);
            Ok(receipt)
        }
    }
}

#[update]
async fn sell(slug: String, outcome: String, shares: f64, idem: String) -> Result<String, String> {
    match extra::kind_of(&slug).as_str() {
        "MULTIPLE" | "NUMERIC" => return extra::sell_choice(slug, outcome, shares, idem).await,
        "INDEPENDENT" => return extra::sell_independent(slug, outcome, shares, idem).await,
        "SCALAR" => extra::prepare_scalar(&slug)?,
        _ => {}
    }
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
    if let Some(receipt) = APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        extra::schedule_fill(&slug);
        extra::schedule_refresh(&slug);
        return Ok(receipt);
    }
    let (snapshot, trading_balance) = match trading::take_sale(&user.to_text(), &slug, proceeds) {
        Ok(value) => value,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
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
    match applied {
        Ok(text) => {
            let receipt = extra::stamp_receipt(&text, None, trading_balance);
            APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
            let proceeds = text.split('|').next().and_then(|part| part.parse().ok()).unwrap_or(0.0);
            extra::remember_binary(&slug, &user, &outcome, proceeds, &text, false, shares);
            extra::sync_scalar_estimate(&slug);
            extra::schedule_fill(&slug);
            extra::schedule_refresh(&slug);
            Ok(receipt)
        }
        Err(error) => {
            trading::restore(snapshot);
            Err(error)
        }
    }
}

#[update]
async fn resolve_market(slug: String, resolution: String) -> Result<String, String> {
    extra::resolve_market(slug, resolution).await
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

#[ic_cdk::init]
fn init() {
    extra::arm_limit_reconcile();
}

#[ic_cdk::post_upgrade]
fn post_upgrade() {
    // Fills traders on choice markets from the books already stored in the tail.
    // Pools, pots, and the ledger book are left as they are. Memory id 7 is a new expiry map.
    extra::recount_choice_traders();
    extra::arm_limit_reconcile();
}

use extra::{PositionOut, Tail};
ic_cdk::export_candid!();
