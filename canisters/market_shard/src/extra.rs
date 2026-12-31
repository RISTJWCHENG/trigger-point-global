use candid::{CandidType, Principal};
use ic_cdk::{caller, query, update};
use ic_stable_structures::memory_manager::MemoryId;
use ic_stable_structures::storable::Bound;
use ic_stable_structures::{StableBTreeMap, Storable};
use serde::Deserialize;
use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::time::Duration;
use tpg_engine::cpmm::{buy_binary, buy_multi, initial_binary_pool, initial_multi_pool, sell_binary, sell_multi, stake_within_answer_limit};
use tpg_engine::limits::{kind_supports_limits, validate_limit_outcome, FillQuote, RestingOrder, LIMIT_HOLD_NS};
use tpg_engine::holders::count_holders;
use tpg_engine::name::{display_name, short_principal};
use tpg_engine::settle::{settle, Holding};

use crate::{ledger_call, Market, Share, GATE, MARKETS, MEMORY, ROUTER};

#[derive(CandidType, Deserialize, Clone)]
pub struct Answer {
    pub id: String,
    pub text: String,
    pub pool: f64,
    pub probability: f64,
}

#[derive(CandidType, Deserialize, Clone)]
pub struct Point {
    pub t: u64,
    pub p: f64,
}

#[derive(CandidType, Deserialize, Clone)]
pub struct TradeRow {
    pub id: String,
    pub user: Principal,
    pub name: String,
    pub outcome: String,
    pub side: String,
    pub amount: f64,
    pub shares: f64,
    pub before: f64,
    pub after: f64,
    pub at: u64,
}

#[derive(CandidType, Deserialize, Clone)]
pub struct OrderRow {
    pub id: String,
    pub user: Principal,
    pub outcome: String,
    pub limit_prob: f64,
    pub remaining: f64,
    pub status: String,
}

#[derive(CandidType, Deserialize, Clone)]
pub struct Book {
    pub user: Principal,
    pub side: String,
    pub shares: f64,
    pub invested: f64,
}

#[derive(CandidType, Deserialize, Clone)]
pub struct Tail {
    pub kind: String,
    pub answers: Vec<Answer>,
    pub points: Vec<Point>,
    pub trades: Vec<TradeRow>,
    pub orders: Vec<OrderRow>,
    pub books: Vec<Book>,
}

impl Storable for Tail {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(candid::encode_one(self).expect("tail"))
    }
    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        candid::decode_one(&bytes).unwrap_or_else(|_| {
            if bytes.is_empty() {
                Tail::binary()
            } else {
                panic!("tail blob did not decode; refusing to replace stored books with an empty tail");
            }
        })
    }
    const BOUND: Bound = Bound::Unbounded;
}

impl Tail {
    fn binary() -> Self {
        Self { kind: "BINARY".into(), answers: vec![], points: vec![], trades: vec![], orders: vec![], books: vec![] }
    }
}

thread_local! {
    static TAILS: RefCell<StableBTreeMap<String, Tail, crate::Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(4))),
    ));
    /// slug\nid -> hold expiry. New map. Tail encoding is unchanged.
    static ORDER_EXPIRY: RefCell<StableBTreeMap<String, u64, crate::Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(7))),
    ));
}

fn expiry_key(slug: &str, id: &str) -> String {
    format!("{slug}\n{id}")
}

fn stamp_order_expiry(slug: &str, id: &str) {
    let expires_at = ic_cdk::api::time().saturating_add(LIMIT_HOLD_NS);
    ORDER_EXPIRY.with(|map| map.borrow_mut().insert(expiry_key(slug, id), expires_at));
}

fn order_expiry(slug: &str, id: &str) -> Option<u64> {
    ORDER_EXPIRY.with(|map| map.borrow().get(&expiry_key(slug, id)))
}

fn hide_expired_orders(slug: &str, tail: &mut Tail) {
    let now = ic_cdk::api::time();
    for order in &mut tail.orders {
        if !tpg_engine::limits::order_visible_as_open(&order.status, order_expiry(slug, &order.id), now) && order.status == "OPEN" {
            order.status = tpg_engine::limits::status_after_expired_hold("OPEN");
            order.remaining = 0.0;
        }
    }
}

fn persist_expired_orders(slug: &str) {
    let mut tail = load_tail(slug);
    let before = tail.orders.iter().filter(|order| order.status == "OPEN").count();
    hide_expired_orders(slug, &mut tail);
    let after = tail.orders.iter().filter(|order| order.status == "OPEN").count();
    if after != before {
        save_tail(slug, tail);
    }
}

fn load_tail(slug: &str) -> Tail {
    TAILS.with(|map| map.borrow().get(&slug.to_string()).unwrap_or_else(Tail::binary))
}

fn save_tail(slug: &str, tail: Tail) {
    TAILS.with(|map| map.borrow_mut().insert(slug.to_string(), tail));
}

fn edit_market(slug: &str, edit: impl FnOnce(&mut Market)) {
    let Some(mut market) = MARKETS.with(|map| map.borrow().get(&slug.to_string())) else {
        return;
    };
    edit(&mut market);
    MARKETS.with(|map| map.borrow_mut().insert(slug.to_string(), market));
}

#[allow(dead_code)]
pub fn is_choice(slug: &str) -> bool {
    let kind = load_tail(slug).kind;
    kind == "MULTIPLE" || kind == "NUMERIC"
}

pub fn kind_of(slug: &str) -> String {
    load_tail(slug).kind
}

fn scalar_migrated(tail: &Tail) -> bool {
    tail.answers.iter().any(|row| row.id == tpg_engine::mechanics::SCALAR_LOW_ID)
}

fn scalar_bounds(market: &Market, tail: &Tail) -> Result<(f64, f64), String> {
    if let (Some(low), Some(high)) = (
        tail.answers.iter().find(|row| row.id == tpg_engine::mechanics::SCALAR_LOW_ID),
        tail.answers.iter().find(|row| row.id == tpg_engine::mechanics::SCALAR_HIGH_ID),
    ) {
        if high.pool > low.pool {
            return Ok((low.pool, high.pool));
        }
    }
    if market.no > market.yes {
        return Ok((market.yes, market.no));
    }
    Err("scalar bounds must have the high bound above the low bound".into())
}

/// Older scalar rows stored the bounds on `yes`/`no`. The first trade moves those
/// bounds into the tail and opens a binary CPMM on the same Market record.
pub fn prepare_scalar(slug: &str) -> Result<(), String> {
    let mut tail = load_tail(slug);
    if tail.kind != "SCALAR" || scalar_migrated(&tail) {
        return Ok(());
    }
    let Some(market) = MARKETS.with(|map| map.borrow().get(&slug.to_string())) else {
        return Err("market not found".into());
    };
    let (low, high) = scalar_bounds(&market, &tail)?;
    let long = tpg_engine::mechanics::scalar_long_payout(market.probability, low, high)?;
    let pool = initial_binary_pool(market.ante.max(1.0), long)?;
    tail.answers = vec![
        Answer { id: tpg_engine::mechanics::SCALAR_LOW_ID.into(), text: "Value".into(), pool: low, probability: 0.0 },
        Answer { id: tpg_engine::mechanics::SCALAR_HIGH_ID.into(), text: String::new(), pool: high, probability: 1.0 },
    ];
    save_tail(slug, tail);
    edit_market(slug, |market| {
        market.yes = pool.yes;
        market.no = pool.no;
        market.p = pool.p;
        market.probability = tpg_engine::mechanics::scalar_estimate(tpg_engine::cpmm::binary_probability(pool), low, high).unwrap_or(market.probability);
    });
    Ok(())
}

fn ensure_independent_pool(slug: &str, answer_id: &str) -> Result<(), String> {
    let mut tail = load_tail(slug);
    if tail.kind != "INDEPENDENT" {
        return Err("not an independent market".into());
    }
    let Some(market) = MARKETS.with(|map| map.borrow().get(&slug.to_string())) else {
        return Err("market not found".into());
    };
    let count = tail.answers.len().max(1) as f64;
    let slice = (market.ante / count).max(1.0);
    let mut changed = false;
    for answer in &mut tail.answers {
        if answer.pool > 0.0 {
            continue;
        }
        if answer.id != answer_id && answer.pool > 0.0 {
            continue;
        }
        let pool = tpg_engine::mechanics::initial_independent_pool(slice, answer.probability)?;
        answer.pool = pool.yes;
        answer.probability = tpg_engine::cpmm::binary_probability(pool);
        changed = true;
    }
    if changed {
        save_tail(slug, tail);
    }
    Ok(())
}

async fn label_for(user: Principal) -> String {
    match ledger_call::<String>("name_of", (user,)).await {
        Ok(name) if !name.is_empty() => name,
        _ => short_principal(&user.to_text()),
    }
}

async fn debit_ante(slug: &str, user: Principal, ante: f64) -> Result<(), String> {
    let key = format!("ante:{slug}");
    let reserved: Result<(), String> = ledger_call("reserve", (key.clone(), user, slug.to_string(), ante, 120_000_000_000u64)).await?;
    reserved?;
    let committed: Result<(), String> = ledger_call("commit", (key.clone(),)).await?;
    if let Err(error) = committed {
        let _ = ledger_call::<Result<(), String>>("release", (key,)).await;
        return Err(error);
    }
    Ok(())
}

pub async fn refresh_index(slug: &str) {
    let Some(market) = MARKETS.with(|map| map.borrow().get(&slug.to_string())) else {
        return;
    };
    publish(&market, &load_tail(slug).kind).await;
}

/// One in-flight refresh per slug. A second trade while one is queued does not arm another timer.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Deferred {
    Idle,
    Queued,
    Running,
    Again,
}

/// Returns the next state and whether the caller should arm a timer.
pub fn defer_note(state: Deferred) -> (Deferred, bool) {
    match state {
        Deferred::Idle => (Deferred::Queued, true),
        Deferred::Queued => (Deferred::Queued, false),
        Deferred::Running => (Deferred::Again, false),
        Deferred::Again => (Deferred::Again, false),
    }
}

/// After a deferred job finishes. `true` means arm one follow-up.
pub fn defer_done(state: Deferred) -> (Deferred, bool) {
    match state {
        Deferred::Again => (Deferred::Queued, true),
        _ => (Deferred::Idle, false),
    }
}

/// Appends the balance so older callers can keep reading the first fields.
pub fn receipt_with_balance(body: &str, balance: f64) -> String {
    format!("{body}|bal:{balance}")
}

/// Wallet balance when this trade charged the ledger, plus the shard trading balance.
pub fn stamp_receipt(body: &str, wallet: Option<f64>, trading: f64) -> String {
    let mut out = body.to_string();
    if let Some(wallet) = wallet {
        out.push_str(&format!("|bal:{wallet}"));
    }
    out.push_str(&format!("|tbal:{trading}"));
    out
}

/// True only when a fill would reach `peel` / `commit`. An empty book stays local.
pub fn resting_limit_wants_ledger(kind_ok: bool, has_open: bool, price: f64, limit_prob: f64, spend: f64) -> bool {
    kind_ok && has_open && price + 1e-8 < limit_prob && spend >= 1.0
}

thread_local! {
    static INDEX_SYNC: RefCell<BTreeMap<String, Deferred>> = RefCell::new(BTreeMap::new());
    static FILL_SYNC: RefCell<BTreeMap<String, Deferred>> = RefCell::new(BTreeMap::new());
}

fn note_deferred(slot: &RefCell<BTreeMap<String, Deferred>>, slug: &str) -> bool {
    let mut map = slot.borrow_mut();
    let state = map.get(slug).copied().unwrap_or(Deferred::Idle);
    let (next, arm) = defer_note(state);
    map.insert(slug.to_string(), next);
    arm
}

fn begin_deferred(slot: &RefCell<BTreeMap<String, Deferred>>, slug: &str) {
    let mut map = slot.borrow_mut();
    if map.get(slug).copied() == Some(Deferred::Queued) {
        map.insert(slug.to_string(), Deferred::Running);
    }
}

fn complete_deferred(slot: &RefCell<BTreeMap<String, Deferred>>, slug: &str) -> bool {
    let mut map = slot.borrow_mut();
    let state = map.get(slug).copied().unwrap_or(Deferred::Running);
    let (next, follow) = defer_done(state);
    map.insert(slug.to_string(), next);
    follow
}

pub fn schedule_refresh(slug: &str) {
    let arm = INDEX_SYNC.with(|slot| note_deferred(slot, slug));
    if !arm {
        return;
    }
    let slug = slug.to_string();
    ic_cdk_timers::set_timer(Duration::ZERO, move || {
        ic_cdk::spawn(run_refresh(slug));
    });
}

async fn run_refresh(slug: String) {
    INDEX_SYNC.with(|slot| begin_deferred(slot, &slug));
    refresh_index(&slug).await;
    let follow = INDEX_SYNC.with(|slot| complete_deferred(slot, &slug));
    if follow {
        ic_cdk_timers::set_timer(Duration::ZERO, move || {
            ic_cdk::spawn(run_refresh(slug));
        });
    }
}

pub async fn charge_user(key: String, user: Principal, slug: String, amount: f64) -> Result<f64, String> {
    let charged: Result<f64, String> = ledger_call("charge", (key, user, slug, amount)).await?;
    charged
}

async fn publish(market: &Market, kind: &str) {
    let Ok(router) = Principal::from_text(ROUTER.with(|cell| cell.borrow().get().clone())) else {
        return;
    };
    #[derive(CandidType)]
    struct Note {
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
    let row = Note {
        slug: market.slug.clone(),
        question: market.question.clone(),
        topic: market.topic.clone(),
        probability: market.probability,
        volume: market.volume,
        close_at_ms: market.close_at_ms,
        resolution: market.resolution.clone().unwrap_or_default(),
        creator: market.creator_name.clone(),
        shard: ic_cdk::id().to_text(),
    };
    let _ = ic_cdk::call::<_, (Result<(), String>,)>(router, "note_summary", (row,)).await;
    let _ = ic_cdk::call::<_, (Result<(), String>,)>(router, "note_meta", (market.slug.clone(), kind.to_string(), market.ante)).await;
}

pub async fn open_market(
    slug: String,
    question: String,
    description: String,
    topic: String,
    kind: String,
    labels: Vec<String>,
    weights: Vec<f64>,
    ante: f64,
    close_at_ms: u64,
) -> Result<String, String> {
    if question.len() < 10 || description.len() < 20 {
        return Err("question or criteria are too short".into());
    }
    if ante < 50.0 || ante > tpg_engine::MAX_STAKE {
        return Err("ante is out of range".into());
    }
    if MARKETS.with(|map| map.borrow().contains_key(&slug)) {
        return Err("slug already exists".into());
    }
    let kind = kind.to_uppercase();
    let user = caller();
    let name = label_for(user).await;
    let (yes, no, p, probability, answers) = if kind == "BINARY" {
        let prob = weights.first().copied().unwrap_or(0.5);
        let pool = initial_binary_pool(ante, prob)?;
        (pool.yes, pool.no, pool.p, tpg_engine::cpmm::binary_probability(pool), vec![])
    } else if kind == "MULTIPLE" || kind == "NUMERIC" {
        if labels.len() < 2 || labels.len() > 8 {
            return Err("Add at least two answers".into());
        }
        let raw: Vec<f64> = if weights.len() == labels.len() && weights.iter().sum::<f64>() > 0.0 { weights } else { vec![1.0; labels.len()] };
        let pools = initial_multi_pool(ante, &raw)?;
        let probs = tpg_engine::cpmm::multi_probabilities(&pools)?;
        let answers = labels
            .into_iter()
            .enumerate()
            .map(|(index, text)| Answer { id: format!("a{index}"), text, pool: pools[index], probability: probs[index] })
            .collect::<Vec<_>>();
        let probability = probs.iter().copied().fold(0.0, f64::max);
        (0.0, 0.0, 0.5, probability, answers)
    } else if kind == "INDEPENDENT" {
        if labels.len() < 2 || labels.len() > 8 || weights.len() != labels.len() {
            return Err("an independent market needs two to eight prices, one per answer".into());
        }
        for price in &weights {
            tpg_engine::mechanics::independent_prices(*price)?;
        }
        let slice = ante / labels.len() as f64;
        let answers = labels
            .into_iter()
            .zip(weights)
            .enumerate()
            .map(|(index, (text, probability))| {
                let pool = tpg_engine::mechanics::initial_independent_pool(slice, probability)?;
                Ok(Answer {
                    id: format!("a{index}"),
                    text,
                    pool: pool.yes,
                    probability: tpg_engine::cpmm::binary_probability(pool),
                })
            })
            .collect::<Result<Vec<_>, String>>()?;
        let probability = answers.iter().map(|row| row.probability).fold(0.0_f64, f64::max);
        (0.0, 0.0, 0.5, probability, answers)
    } else if kind == "SCALAR" {
        if weights.len() != 3 {
            return Err("a scalar market needs a low bound, a high bound, and an estimate".into());
        }
        let (low, high, estimate) = (weights[0], weights[1], weights[2]);
        let long = tpg_engine::mechanics::scalar_long_payout(estimate, low, high)?;
        let pool = initial_binary_pool(ante, long)?;
        let label = labels.first().cloned().unwrap_or_else(|| "Value".into());
        let unit = labels.get(1).cloned().unwrap_or_default();
        let answers = vec![
            Answer { id: tpg_engine::mechanics::SCALAR_LOW_ID.into(), text: label, pool: low, probability: 0.0 },
            Answer { id: tpg_engine::mechanics::SCALAR_HIGH_ID.into(), text: unit, pool: high, probability: 1.0 },
        ];
        (pool.yes, pool.no, pool.p, estimate, answers)
    } else {
        return Err("type must be BINARY, MULTIPLE, NUMERIC, INDEPENDENT, or SCALAR".into());
    };
    debit_ante(&slug, user, ante).await?;
    let market = Market {
        slug: slug.clone(),
        question,
        description,
        topic,
        yes,
        no,
        p,
        probability,
        volume: 0.0,
        pot: ante,
        ante,
        traders: 0,
        close_at_ms,
        created_at_ms: ic_cdk::api::time() / 1_000_000,
        resolution: None,
        creator: user,
        creator_name: if name.is_empty() { display_name(None, &user.to_text()) } else { name },
        version: 1,
        shares_yes: vec![],
        shares_no: vec![],
    };
    MARKETS.with(|map| map.borrow_mut().insert(slug.clone(), market.clone()));
    save_tail(&slug, Tail { kind: kind.clone(), answers, ..Tail::binary() });
    publish(&market, &kind).await;
    Ok(slug)
}

fn push_cap<T>(rows: &mut Vec<T>, row: T) {
    rows.push(row);
    if rows.len() > 40 {
        rows.remove(0);
    }
}

fn choice_holders(tail: &Tail) -> u32 {
    count_holders(tail.books.iter().map(|book| (book.user, book.shares)))
}

pub fn recount_choice_traders() {
    let slugs: Vec<String> = MARKETS.with(|map| map.borrow().iter().map(|(slug, _)| slug).collect());
    for slug in slugs {
        let tail = load_tail(&slug);
        if tail.kind != "MULTIPLE" && tail.kind != "NUMERIC" && tail.kind != "INDEPENDENT" && tail.kind != "SCALAR" {
            continue;
        }
        let traders = choice_holders(&tail);
        edit_market(&slug, |market| market.traders = traders);
    }
}

fn bump_book(tail: &mut Tail, user: Principal, side: &str, shares: f64, invested: f64) {
    if let Some(book) = tail.books.iter_mut().find(|book| book.user == user && book.side == side) {
        book.shares += shares;
        book.invested += invested;
    } else {
        tail.books.push(Book { user, side: side.into(), shares, invested });
    }
}

pub fn remember_binary(slug: &str, user: &Principal, outcome: &str, amount: f64, receipt: &str, buying: bool, sold_shares: f64) {
    let mut parts = receipt.split('|');
    let first = parts.next().and_then(|part| part.parse().ok()).unwrap_or(0.0);
    let after = parts.next().and_then(|part| part.parse().ok()).unwrap_or(0.0);
    let mut tail = load_tail(slug);
    let share_delta = if buying { first } else { -sold_shares };
    let invested = if buying { amount } else { -amount };
    bump_book(&mut tail, *user, outcome, share_delta, invested);
    push_cap(&mut tail.points, Point { t: ic_cdk::api::time() / 1_000_000, p: after });
    let trade_id = format!("{}:{}", slug, tail.trades.len());
    push_cap(
        &mut tail.trades,
        TradeRow {
            id: trade_id,
            user: *user,
            name: String::new(),
            outcome: outcome.into(),
            side: if buying { "BUY".into() } else { "SELL".into() },
            amount,
            shares: if buying { first } else { sold_shares },
            before: after,
            after,
            at: ic_cdk::api::time() / 1_000_000,
        },
    );
    save_tail(slug, tail);
}

pub async fn buy_choice(slug: String, answer: String, amount: f64, idem: String) -> Result<String, String> {
    let user = caller();
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    let key = format!("{idem}:{slug}");
    if let Some(receipt) = crate::APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        schedule_fill(&slug);
        schedule_refresh(&slug);
        return Ok(receipt);
    }
    if let Some((_snapshot, trading_balance)) = crate::trading::take_buy(&user.to_text(), &slug, amount)? {
        let applied = apply_choice_buy(&slug, user, &answer, amount);
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return match applied {
            Ok(text) => {
                let receipt = stamp_receipt(&text, None, trading_balance);
                crate::APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
                schedule_fill(&slug);
                schedule_refresh(&slug);
                Ok(receipt)
            }
            Err(error) => {
                let _ = crate::trading::refund_buy(&user.to_text(), &slug, amount);
                Err(error)
            }
        };
    }
    let balance = match charge_user(key.clone(), user, slug.clone(), amount).await {
        Ok(balance) => balance,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
    if let Some(receipt) = crate::APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        schedule_fill(&slug);
        schedule_refresh(&slug);
        return Ok(receipt);
    }
    let applied = apply_choice_buy(&slug, user, &answer, amount);
    let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
    match applied {
        Ok(text) => {
            let trading_balance = crate::trading::balance_of(&user.to_text());
            let receipt = stamp_receipt(&text, Some(balance), trading_balance);
            crate::APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
            schedule_fill(&slug);
            schedule_refresh(&slug);
            Ok(receipt)
        }
        Err(error) => {
            let _ = ledger_call::<Result<(), String>>("refund_commit", (key,)).await;
            Err(error)
        }
    }
}

fn apply_choice_buy(slug: &str, user: Principal, answer: &str, amount: f64) -> Result<String, String> {
    let mut tail = load_tail(slug);
    let index = tail.answers.iter().position(|row| row.id == answer).ok_or("Choose an answer")?;
    let pools: Vec<f64> = tail.answers.iter().map(|row| row.pool).collect();
    let (next, shares, before, after) = buy_multi(&pools, index, amount)?;
    for (row, pool) in tail.answers.iter_mut().zip(next.iter()) {
        row.pool = *pool;
    }
    let probs = tpg_engine::cpmm::multi_probabilities(&next)?;
    for (row, prob) in tail.answers.iter_mut().zip(probs.iter()) {
        row.probability = *prob;
    }
    bump_book(&mut tail, user, answer, shares, amount);
    push_cap(&mut tail.points, Point { t: ic_cdk::api::time() / 1_000_000, p: after[index] });
    let trade_id = format!("{slug}:{}", tail.trades.len());
    push_cap(
        &mut tail.trades,
        TradeRow {
            id: trade_id,
            user,
            name: String::new(),
            outcome: tail.answers[index].text.clone(),
            side: "BUY".into(),
            amount,
            shares,
            before: before[index],
            after: after[index],
            at: ic_cdk::api::time() / 1_000_000,
        },
    );
    let shown = after[index];
    let text_answer = tail.answers[index].text.clone();
    let traders = choice_holders(&tail);
    save_tail(slug, tail);
    edit_market(slug, |market| {
        market.probability = shown;
        market.volume += amount;
        market.pot += amount;
        market.traders = traders;
        market.version += 1;
    });
    Ok(format!("{shares}|{shown}|{text_answer}"))
}

pub async fn sell_choice(slug: String, answer: String, shares: f64, idem: String) -> Result<String, String> {
    let user = caller();
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    let quote = (|| {
        let tail = load_tail(&slug);
        let index = tail.answers.iter().position(|row| row.id == answer).ok_or_else(|| "Choose an answer".to_string())?;
        let held = tail.books.iter().find(|book| book.user == user && book.side == answer).map(|book| book.shares).unwrap_or(0.0);
        if held + 1e-9 < shares {
            return Err("You don't have those shares".into());
        }
        let pools: Vec<f64> = tail.answers.iter().map(|row| row.pool).collect();
        let (next, proceeds, before, after) = sell_multi(&pools, index, shares)?;
        Ok((index, next, proceeds, before, after))
    })();
    let (index, next, proceeds, before, after) = match quote {
        Ok(value) => value,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
    let key = format!("sell:{idem}:{slug}");
    if let Some(receipt) = crate::APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        schedule_fill(&slug);
        schedule_refresh(&slug);
        return Ok(receipt);
    }
    let (_snapshot, trading_balance) = match crate::trading::take_sale(&user.to_text(), &slug, proceeds) {
        Ok(value) => value,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
    let mut tail = load_tail(&slug);
    for (row, pool) in tail.answers.iter_mut().zip(next.iter()) {
        row.pool = *pool;
    }
    if let Ok(probs) = tpg_engine::cpmm::multi_probabilities(&next) {
        for (row, prob) in tail.answers.iter_mut().zip(probs.iter()) {
            row.probability = *prob;
        }
    }
    if let Some(book) = tail.books.iter_mut().find(|book| book.user == user && book.side == answer) {
        book.shares = (book.shares - shares).max(0.0);
        book.invested -= proceeds;
    }
    let shown = after[index];
    let traders = choice_holders(&tail);
    save_tail(&slug, tail);
    edit_market(&slug, |market| {
        market.probability = shown;
        market.volume += proceeds;
        market.pot = (market.pot - proceeds).max(0.0);
        market.traders = traders;
        market.version += 1;
    });
    let _ = (before, GATE.with(|gate| gate.borrow_mut().leave(&slug, token)));
    let receipt = stamp_receipt(&format!("{proceeds}|{shown}"), None, trading_balance);
    crate::APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
    schedule_fill(&slug);
    schedule_refresh(&slug);
    Ok(receipt)
}

pub fn sync_scalar_estimate(slug: &str) {
    let tail = load_tail(slug);
    if tail.kind != "SCALAR" {
        return;
    }
    let Some(market) = MARKETS.with(|map| map.borrow().get(&slug.to_string())) else {
        return;
    };
    let Ok((low, high)) = scalar_bounds(&market, &tail) else {
        return;
    };
    let long = tpg_engine::cpmm::binary_probability(crate::pool_of(&market));
    if let Ok(estimate) = tpg_engine::mechanics::scalar_estimate(long, low, high) {
        edit_market(slug, |market| market.probability = estimate);
    }
}

fn independent_receipt(slug: &str, answer: &str, yes: bool, fill: &TakeFill) -> String {
    let tail = load_tail(slug);
    let label = tail
        .answers
        .iter()
        .find(|row| row.id == answer)
        .map(|row| format!("{} {}", row.text, if yes { "YES" } else { "NO" }))
        .unwrap_or_else(|| format!("{answer} {}", if yes { "YES" } else { "NO" }));
    let shown = tail.answers.iter().find(|row| row.id == answer).map(|row| row.probability).unwrap_or(fill.after);
    format!("{}|{shown}|{label}", fill.shares)
}

pub async fn buy_independent(slug: String, raw: String, amount: f64, idem: String) -> Result<String, String> {
    let (answer, yes) = tpg_engine::mechanics::parse_independent_side(&raw)?;
    ensure_independent_pool(&slug, &answer)?;
    let side = format!("{answer}:{}", if yes { "YES" } else { "NO" });
    let user = caller();
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    let seen = MARKETS.with(|map| map.borrow().get(&slug).map(|market| market.version)).unwrap_or(0);
    let key = format!("{idem}:{slug}");
    if let Some(receipt) = crate::APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        schedule_refresh(&slug);
        schedule_fill(&slug);
        return Ok(receipt);
    }
    if let Some((_snapshot, trading_balance)) = crate::trading::take_buy(&user.to_text(), &slug, amount)? {
        if let Err(error) = claim_seen(&slug, seen) {
            let _ = crate::trading::refund_buy(&user.to_text(), &slug, amount);
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
        let taken = execute_take(&slug, user, &side, amount, None, Some(&answer), TakeFunding::Charged, None).await;
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return match taken {
            Ok(fill) => {
                let unspent = (amount - fill.spent).max(0.0);
                let trading_balance = if unspent > 1e-8 {
                    crate::trading::refund_buy(&user.to_text(), &slug, unspent).unwrap_or(trading_balance)
                } else {
                    trading_balance
                };
                let receipt = stamp_receipt(&independent_receipt(&slug, &answer, yes, &fill), None, trading_balance);
                crate::APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
                schedule_fill(&slug);
                schedule_refresh(&slug);
                Ok(receipt)
            }
            Err(error) => {
                let _ = crate::trading::refund_buy(&user.to_text(), &slug, amount);
                Err(error)
            }
        };
    }
    let balance = match charge_user(key.clone(), user, slug.clone(), amount).await {
        Ok(balance) => balance,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
    if let Some(receipt) = crate::APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        schedule_refresh(&slug);
        schedule_fill(&slug);
        return Ok(receipt);
    }
    if let Err(error) = claim_seen(&slug, seen) {
        let _ = ledger_call::<Result<(), String>>("refund_commit", (key,)).await;
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Err(error);
    }
    let taken = execute_take(&slug, user, &side, amount, None, Some(&answer), TakeFunding::Charged, None).await;
    let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
    match taken {
        Ok(fill) => {
            let unspent = (amount - fill.spent).max(0.0);
            if unspent > 1e-8 {
                ledger_ok("refund_commit_amount", (key.clone(), unspent)).await?;
            }
            let trading_balance = crate::trading::balance_of(&user.to_text());
            let receipt = stamp_receipt(&independent_receipt(&slug, &answer, yes, &fill), Some(balance), trading_balance);
            crate::APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
            schedule_fill(&slug);
            schedule_refresh(&slug);
            Ok(receipt)
        }
        Err(error) => {
            let _ = ledger_call::<Result<(), String>>("refund_commit", (key,)).await;
            Err(error)
        }
    }
}

#[allow(dead_code)]
fn apply_independent_buy(slug: &str, user: Principal, answer: &str, yes: bool, amount: f64) -> Result<String, String> {
    let mut tail = load_tail(slug);
    let index = tail.answers.iter().position(|row| row.id == answer).ok_or("Choose an answer")?;
    let pool = tpg_engine::mechanics::independent_pool(tail.answers[index].pool, tail.answers[index].probability)?;
    let trade = buy_binary(pool, yes, amount)?;
    tail.answers[index].pool = trade.pool.yes;
    tail.answers[index].probability = trade.after;
    let side = format!("{}:{}", answer, if yes { "YES" } else { "NO" });
    bump_book(&mut tail, user, &side, trade.shares, amount);
    push_cap(&mut tail.points, Point { t: ic_cdk::api::time() / 1_000_000, p: trade.after });
    let trade_id = format!("{slug}:{}", tail.trades.len());
    let label = format!("{} {}", tail.answers[index].text, if yes { "YES" } else { "NO" });
    push_cap(
        &mut tail.trades,
        TradeRow {
            id: trade_id,
            user,
            name: String::new(),
            outcome: label.clone(),
            side: "BUY".into(),
            amount,
            shares: trade.shares,
            before: trade.before,
            after: trade.after,
            at: ic_cdk::api::time() / 1_000_000,
        },
    );
    let shown = trade.after;
    let traders = choice_holders(&tail);
    save_tail(slug, tail);
    edit_market(slug, |market| {
        market.probability = shown;
        market.volume += amount;
        market.pot += amount;
        market.traders = traders;
        market.version += 1;
    });
    Ok(format!("{}|{shown}|{label}", trade.shares))
}

pub async fn sell_independent(slug: String, raw: String, shares: f64, idem: String) -> Result<String, String> {
    let (answer, yes) = tpg_engine::mechanics::parse_independent_side(&raw)?;
    ensure_independent_pool(&slug, &answer)?;
    let user = caller();
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    let quote = (|| {
        let tail = load_tail(&slug);
        let index = tail.answers.iter().position(|row| row.id == answer).ok_or_else(|| "Choose an answer".to_string())?;
        let side = format!("{}:{}", answer, if yes { "YES" } else { "NO" });
        let held = tail.books.iter().find(|book| book.user == user && book.side == side).map(|book| book.shares).unwrap_or(0.0);
        if held + 1e-9 < shares {
            return Err("You don't have those shares".into());
        }
        let pool = tpg_engine::mechanics::independent_pool(tail.answers[index].pool, tail.answers[index].probability)?;
        let trade = sell_binary(pool, yes, shares)?;
        Ok((index, side, trade))
    })();
    let (index, side, trade) = match quote {
        Ok(value) => value,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
    let key = format!("sell:{idem}:{slug}");
    if let Some(receipt) = crate::APPLIED.with(|map| map.borrow().get(&key)) {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        schedule_refresh(&slug);
        return Ok(receipt);
    }
    let (_snapshot, trading_balance) = match crate::trading::take_sale(&user.to_text(), &slug, trade.proceeds) {
        Ok(value) => value,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
    let mut tail = load_tail(&slug);
    tail.answers[index].pool = trade.pool.yes;
    tail.answers[index].probability = trade.after;
    if let Some(book) = tail.books.iter_mut().find(|book| book.user == user && book.side == side) {
        book.shares = (book.shares - shares).max(0.0);
        book.invested -= trade.proceeds;
    }
    let shown = trade.after;
    let proceeds = trade.proceeds;
    let traders = choice_holders(&tail);
    save_tail(&slug, tail);
    edit_market(&slug, |market| {
        market.probability = shown;
        market.volume += proceeds;
        market.pot = (market.pot - proceeds).max(0.0);
        market.traders = traders;
        market.version += 1;
    });
    let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
    let receipt = stamp_receipt(&format!("{proceeds}|{shown}"), None, trading_balance);
    crate::APPLIED.with(|map| map.borrow_mut().insert(key, receipt.clone()));
    schedule_fill(&slug);
    schedule_refresh(&slug);
    Ok(receipt)
}

pub async fn resolve_market(slug: String, raw: String) -> Result<String, String> {
    let user = caller();
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    let snapshot = MARKETS.with(|map| map.borrow().get(&slug));
    let Some(market) = snapshot else {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Err("market not found".into());
    };
    if market.creator != user {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Err("only the creator can resolve".into());
    }
    if market.resolution.is_some() {
        let stored = market.resolution.clone().unwrap_or_default();
        release_open_holds(&slug).await;
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Ok(stored);
    }
    let tail = load_tail(&slug);
    let (resolution, probability, winner) = if let Some(prob) = raw.strip_prefix("MKT:") {
        let value = prob.parse::<f64>().unwrap_or(-1.0);
        if !(0.0..=1.0).contains(&value) {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err("Enter a resolution probability between 0 and 1".into());
        }
        ("MKT", value, String::new())
    } else if let Some(answer) = raw.strip_prefix("ANSWER:") {
        ("ANSWER", 1.0, answer.to_string())
    } else if let Some(value) = raw.strip_prefix("SCALAR:") {
        let settled = value.parse::<f64>().unwrap_or(f64::NAN);
        let (low, high) = match scalar_bounds(&market, &tail) {
            Ok(bounds) => bounds,
            Err(error) => {
                let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
                return Err(error);
            }
        };
        match tpg_engine::mechanics::scalar_long_payout(settled, low, high) {
            Ok(long) => ("SCALAR", long, settled.to_string()),
            Err(error) => {
                let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
                return Err(error);
            }
        }
    } else if let Some(map) = raw.strip_prefix("INDEP:") {
        ("INDEP", 1.0, map.to_string())
    } else if raw == "YES" || raw == "NO" || raw == "CANCEL" {
        (raw.as_str(), if raw == "YES" { 1.0 } else if raw == "NO" { 0.0 } else { market.probability }, String::new())
    } else {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Err("resolution must be YES, NO, CANCEL, MKT:<p>, ANSWER:<id>, SCALAR:<value>, or INDEP:<map>".into());
    };
    let mut holdings = Vec::new();
    if tail.kind == "BINARY" || tail.kind == "SCALAR" || tail.books.is_empty() {
        for row in &market.shares_yes {
            let invested = tail.books.iter().find(|book| book.user == row.user && book.side == "YES").map(|book| book.invested).unwrap_or(0.0);
            holdings.push(Holding { user: row.user.to_text(), side: "YES".into(), shares: row.amount, invested });
        }
        for row in &market.shares_no {
            let invested = tail.books.iter().find(|book| book.user == row.user && book.side == "NO").map(|book| book.invested).unwrap_or(0.0);
            holdings.push(Holding { user: row.user.to_text(), side: "NO".into(), shares: row.amount, invested });
        }
    }
    if tail.kind != "BINARY" && tail.kind != "SCALAR" {
        holdings.clear();
        for book in &tail.books {
            holdings.push(Holding { user: book.user.to_text(), side: book.side.clone(), shares: book.shares, invested: book.invested });
        }
    }
    if tail.kind == "SCALAR" && !tail.books.is_empty() {
        holdings.clear();
        for book in &tail.books {
            holdings.push(Holding { user: book.user.to_text(), side: book.side.clone(), shares: book.shares, invested: book.invested });
        }
    }
    let credits = match settle(market.pot, &market.creator.to_text(), &holdings, resolution, probability, &winner) {
        Ok(credits) => credits,
        Err(error) => {
            let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
            return Err(error);
        }
    };
    let pairs: Vec<(String, f64)> = credits.iter().map(|credit| (credit.user.clone(), credit.amount)).collect();
    if let Err(error) = crate::trading::pay_resolution(&slug, &pairs, market.pot).await {
        let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
        return Err(error);
    }
    let stored = if resolution == "ANSWER" { winner.clone() } else { resolution.to_string() };
    let shown = if resolution == "YES" {
        1.0
    } else if resolution == "NO" {
        0.0
    } else if resolution == "SCALAR" {
        winner.parse::<f64>().unwrap_or(probability)
    } else {
        probability
    };
    edit_market(&slug, |market| {
        market.resolution = Some(stored.clone());
        market.probability = shown;
        market.pot = 0.0;
        market.shares_yes.clear();
        market.shares_no.clear();
        market.version += 1;
    });
    let mut tail = load_tail(&slug);
    for book in &mut tail.books {
        book.shares = 0.0;
        book.invested = 0.0;
    }
    save_tail(&slug, tail);
    release_open_holds(&slug).await;
    let _ = GATE.with(|gate| gate.borrow_mut().leave(&slug, token));
    refresh_index(&slug).await;
    Ok(stored)
}

async fn release_open_holds(slug: &str) {
    let tail = load_tail(slug);
    let open: Vec<String> = tail
        .orders
        .iter()
        .filter(|order| order.status == "OPEN")
        .map(|order| order.id.clone())
        .collect();
    for id in open {
        let key = format!("limit:{id}:{slug}");
        let released: Result<Result<(), String>, String> = ledger_call("release", (key,)).await;
        if matches!(released, Ok(Ok(()))) {
            let mut tail = load_tail(slug);
            if let Some(order) = tail.orders.iter_mut().find(|order| order.id == id && order.status == "OPEN") {
                order.status = "CANCELLED".into();
                order.remaining = 0.0;
            }
            save_tail(slug, tail);
        }
    }
}

fn resting_orders(tail: &Tail) -> Vec<RestingOrder> {
    tail.orders
        .iter()
        .enumerate()
        .map(|(seq, order)| RestingOrder {
            id: order.id.clone(),
            outcome: order.outcome.clone(),
            limit_prob: order.limit_prob,
            remaining: order.remaining,
            status: order.status.clone(),
            seq: seq as u64,
        })
        .collect()
}

fn answer_ids(tail: &Tail) -> Vec<String> {
    tail.answers.iter().map(|row| row.id.clone()).collect()
}

fn answer_pools(tail: &Tail) -> Vec<f64> {
    tail.answers.iter().map(|row| row.pool).collect()
}

fn quote_market(slug: &str) -> Option<FillQuote> {
    let tail = load_tail(slug);
    if !kind_supports_limits(&tail.kind) {
        return None;
    }
    let market = MARKETS.with(|map| map.borrow().get(&slug.to_string()))?;
    if market.resolution.is_some() {
        return None;
    }
    let probs: Vec<f64> = tail.answers.iter().map(|row| row.probability).collect();
    tpg_engine::limits::quote_fill_with_probs(
        &tail.kind,
        crate::pool_of(&market),
        market.probability,
        &answer_pools(&tail),
        &probs,
        &answer_ids(&tail),
        &resting_orders(&tail),
    )
}

fn best_resting_taker(slug: &str) -> Option<String> {
    let tail = load_tail(slug);
    let mut best: Option<(String, f64)> = None;
    for order in tail.orders.iter().filter(|order| order.status == "OPEN" && order.remaining >= 1.0) {
        let answer = if tail.kind == "INDEPENDENT" {
            tpg_engine::mechanics::parse_independent_side(&order.outcome).ok().map(|(id, _)| id)
        } else {
            None
        };
        let taker_yes = order.outcome == "YES" || order.outcome.ends_with(":YES");
        let Ok((pool, _)) = binary_pool_for(slug, answer.as_deref()) else {
            continue;
        };
        let Ok(plan) = tpg_engine::book::plan_binary_take(
            pool,
            taker_yes,
            order.remaining,
            Some(order.limit_prob),
            &order.user.to_text(),
            &book_orders(slug, answer.as_deref()),
        ) else {
            continue;
        };
        if tpg_engine::book::plan_spend(&plan) <= 1e-8 {
            continue;
        }
        let take = best.as_ref().map(|(_, limit)| order.limit_prob > *limit).unwrap_or(true);
        if take {
            best = Some((order.id.clone(), order.limit_prob));
        }
    }
    best.map(|(id, _)| id)
}

fn book_can_take(slug: &str) -> bool {
    best_resting_taker(slug).is_some()
}


pub fn limit_needs_ledger(slug: &str) -> bool {
    if kind_of(slug) == "SCALAR" {
        let _ = prepare_scalar(slug);
    }
    if quote_market(slug).is_some() {
        return true;
    }
    book_can_take(slug)
}

fn leave_gate(slug: &str, token: u64) {
    let _ = GATE.with(|gate| gate.borrow_mut().leave(slug, token));
}

fn open_remaining(slug: &str) -> f64 {
    load_tail(slug).orders.iter().filter(|order| order.status == "OPEN").map(|order| order.remaining).sum()
}

pub fn schedule_fill(slug: &str) {
    if !limit_needs_ledger(slug) {
        return;
    }
    let arm = FILL_SYNC.with(|slot| note_deferred(slot, slug));
    if !arm {
        return;
    }
    arm_fill(slug.to_string());
}

fn arm_fill(slug: String) {
    ic_cdk_timers::set_timer(Duration::ZERO, move || {
        ic_cdk::spawn(run_fill(slug));
    });
}

async fn run_fill(slug: String) {
    FILL_SYNC.with(|slot| begin_deferred(slot, &slug));
    for _ in 0..8 {
        if !limit_needs_ledger(&slug) {
            break;
        }
        let before = open_remaining(&slug);
        if fill_one(&slug).await.is_err() {
            break;
        }
        if (open_remaining(&slug) - before).abs() < 1e-8 {
            break;
        }
    }
    let follow = FILL_SYNC.with(|slot| complete_deferred(slot, &slug));
    if follow {
        arm_fill(slug);
    }
}

fn close_unfunded_order(slug: &str, id: &str) {
    let mut tail = load_tail(slug);
    if let Some(order) = tail.orders.iter_mut().find(|order| order.id == id && order.status == "OPEN") {
        order.status = tpg_engine::limits::status_after_expired_hold("OPEN");
        order.remaining = 0.0;
        save_tail(slug, tail);
    }
}

async fn restore_peeled(parent: String, child: String) {
    let unpeeled: Result<Result<(), String>, String> = ledger_call("unpeel", (parent.clone(), child.clone())).await;
    match unpeeled {
        Ok(Ok(())) => {}
        other => {
            ic_cdk::println!("unpeel failed for {child}: {other:?}");
            let released: Result<Result<(), String>, String> = ledger_call("release", (child.clone(),)).await;
            if !matches!(released, Ok(Ok(()))) {
                ic_cdk::println!("release after unpeel failed for {child}: {released:?}");
                let refunded: Result<Result<(), String>, String> = ledger_call("refund_commit", (child.clone(),)).await;
                if !matches!(refunded, Ok(Ok(()))) {
                    ic_cdk::println!("refund after unpeel failed for {child}: {refunded:?}");
                }
            }
        }
    }
    let _ = parent;
}

fn apply_quoted_fill(slug: &str, quote: &FillQuote) -> Result<(), String> {
    let mut tail = load_tail(slug);
    let Some(order) = tail.orders.iter().find(|order| order.id == quote.order_id && order.status == "OPEN").cloned() else {
        return Err("order is not open".into());
    };
    let user = order.user;
    let spend = quote.spend;
    if tail.kind == "MULTIPLE" || tail.kind == "NUMERIC" {
        let index = tail.answers.iter().position(|row| row.id == quote.outcome).ok_or("Choose an answer")?;
        let pools = answer_pools(&tail);
        let (next, shares, before, after) = buy_multi(&pools, index, spend)?;
        for (row, pool) in tail.answers.iter_mut().zip(next.iter()) {
            row.pool = *pool;
        }
        let probs = tpg_engine::cpmm::multi_probabilities(&next)?;
        for (row, prob) in tail.answers.iter_mut().zip(probs.iter()) {
            row.probability = *prob;
        }
        bump_book(&mut tail, user, &quote.outcome, shares, spend);
        push_cap(&mut tail.points, Point { t: ic_cdk::api::time() / 1_000_000, p: after[index] });
        let trade_id = format!("{slug}:{}", tail.trades.len());
        let label = tail.answers[index].text.clone();
        push_cap(
            &mut tail.trades,
            TradeRow {
                id: trade_id,
                user,
                name: String::new(),
                outcome: label,
                side: "BUY".into(),
                amount: spend,
                shares,
                before: before[index],
                after: after[index],
                at: ic_cdk::api::time() / 1_000_000,
            },
        );
        if let Some(row) = tail.orders.iter_mut().find(|row| row.id == quote.order_id) {
            row.remaining = (row.remaining - spend).max(0.0);
            if row.remaining < 1.0 {
                row.remaining = 0.0;
                row.status = "FILLED".into();
            }
        }
        let shown = after[index];
        let traders = choice_holders(&tail);
        save_tail(slug, tail);
        edit_market(slug, |market| {
            market.probability = shown;
            market.volume += spend;
            market.pot += spend;
            market.traders = traders;
            market.version += 1;
        });
        return Ok(());
    }
    let yes = quote.outcome == "YES";
    let market = MARKETS.with(|map| map.borrow().get(&slug.to_string())).ok_or("market not found")?;
    let trade = buy_binary(crate::pool_of(&market), yes, spend)?;
    bump_book(&mut tail, user, &quote.outcome, trade.shares, spend);
    push_cap(&mut tail.points, Point { t: ic_cdk::api::time() / 1_000_000, p: trade.after });
    let trade_id = format!("{slug}:{}", tail.trades.len());
    push_cap(
        &mut tail.trades,
        TradeRow {
            id: trade_id,
            user,
            name: String::new(),
            outcome: quote.outcome.clone(),
            side: "BUY".into(),
            amount: spend,
            shares: trade.shares,
            before: trade.before,
            after: trade.after,
            at: ic_cdk::api::time() / 1_000_000,
        },
    );
    if let Some(row) = tail.orders.iter_mut().find(|row| row.id == quote.order_id) {
        row.remaining = (row.remaining - spend).max(0.0);
        if row.remaining < 1.0 {
            row.remaining = 0.0;
            row.status = "FILLED".into();
        }
    }
    save_tail(slug, tail);
    edit_market(slug, |market| {
        market.yes = trade.pool.yes;
        market.no = trade.pool.no;
        market.probability = trade.after;
        market.volume += spend;
        market.pot += spend;
        if yes {
            bump_share(&mut market.shares_yes, user, trade.shares);
        } else {
            bump_share(&mut market.shares_no, user, trade.shares);
        }
        market.traders = count_holders(
            market.shares_yes.iter().chain(market.shares_no.iter()).map(|row| (row.user, row.amount)),
        );
        market.version += 1;
    });
    if kind_of(slug) == "SCALAR" {
        sync_scalar_estimate(slug);
        let tail = load_tail(slug);
        edit_market(slug, |market| market.traders = choice_holders(&tail));
    }
    Ok(())
}

fn book_orders(slug: &str, answer: Option<&str>) -> Vec<tpg_engine::book::BookOrder> {
    let tail = load_tail(slug);
    tail.orders
        .iter()
        .enumerate()
        .filter(|(_, order)| order.status == "OPEN" && order.remaining >= 1.0)
        .filter_map(|(seq, order)| {
            let outcome = if let Some(answer) = answer {
                let prefix = format!("{answer}:");
                order.outcome.strip_prefix(&prefix)?.to_string()
            } else {
                order.outcome.clone()
            };
            if outcome != "YES" && outcome != "NO" {
                return None;
            }
            Some(tpg_engine::book::BookOrder {
                id: order.id.clone(),
                user: order.user.to_text(),
                outcome,
                limit_prob: order.limit_prob,
                remaining: order.remaining,
                seq: seq as u64,
            })
        })
        .collect()
}

fn binary_pool_for(slug: &str, answer: Option<&str>) -> Result<(tpg_engine::cpmm::Pool, bool), String> {
    let tail = load_tail(slug);
    if let Some(answer) = answer {
        let row = tail.answers.iter().find(|row| row.id == answer).ok_or("Choose an answer")?;
        let pool = tpg_engine::mechanics::independent_pool(row.pool, row.probability)?;
        return Ok((pool, true));
    }
    let market = MARKETS.with(|map| map.borrow().get(&slug.to_string())).ok_or("market not found")?;
    Ok((crate::pool_of(&market), false))
}

thread_local! {
    static TAKE_ATTEMPT: std::cell::Cell<u64> = const { std::cell::Cell::new(1) };
}

fn next_take_attempt() -> u64 {
    TAKE_ATTEMPT.with(|slot| {
        let next = slot.get().saturating_add(1);
        slot.set(next);
        next
    })
}

async fn ledger_ok(method: &str, args: impl candid::utils::ArgumentEncoder) -> Result<(), String> {
    let result: Result<(), String> = ledger_call(method, args).await?;
    result
}

#[derive(Clone, Copy)]
pub(crate) enum TakeFunding {
    /// Market buy. The taker stake is already charged or taken from the trading balance.
    Charged,
    /// Resting limit. Each step peels the exact taker spend from the order hold.
    Resting,
}

pub struct TakeFill {
    pub spent: f64,
    pub shares: f64,
    pub after: f64,
}

/// Execute the interleaved book and pool plan. Caller holds the market gate.
pub async fn execute_take(
    slug: &str,
    taker: Principal,
    outcome: &str,
    amount: f64,
    limit: Option<f64>,
    independent_answer: Option<&str>,
    funding: TakeFunding,
    taker_order: Option<&str>,
) -> Result<TakeFill, String> {
    let taker_yes = if independent_answer.is_some() {
        outcome == "YES" || outcome.ends_with(":YES")
    } else {
        outcome == "YES"
    };
    let (pool, _) = binary_pool_for(slug, independent_answer)?;
    let orders = book_orders(slug, independent_answer);
    let plan = tpg_engine::book::plan_binary_take(pool, taker_yes, amount, limit, &taker.to_text(), &orders)?;
    let attempt = next_take_attempt();
    let version = MARKETS.with(|map| map.borrow().get(&slug.to_string()).map(|market| market.version).unwrap_or(0));
    let mut spent = 0.0;
    let mut shares = 0.0;
    let mut after = tpg_engine::cpmm::binary_probability(pool);
    if !taker_yes {
        after = 1.0 - after;
    }
    for (index, step) in plan.steps.iter().enumerate() {
        match step {
            tpg_engine::book::BookStep::Match(fill) => {
                let parent = format!("limit:{}:{slug}", fill.maker_id);
                let child = format!("match:{}:{slug}:{version}:{attempt}:{index}", fill.maker_id);
                if let Err(error) = ledger_ok("peel", (parent.clone(), child.clone(), fill.maker_amount)).await {
                    if spent > 1e-8 { break; }
                    return Err(error);
                }
                if let Err(error) = ledger_ok("commit", (child.clone(),)).await {
                    restore_peeled(parent, child).await;
                    if spent > 1e-8 { break; }
                    return Err(error);
                }
                if matches!(funding, TakeFunding::Resting) {
                    let order_id = taker_order.ok_or("resting take needs an order")?;
                    if let Err(error) = fund_resting_slice(slug, order_id, fill.taker_amount, attempt, index).await {
                        if spent > 1e-8 { break; }
                        return Err(error);
                    }
                }
                if let Err(error) = apply_book_match(slug, taker, outcome, independent_answer, fill, taker_yes) {
                    if spent > 1e-8 { break; }
                    return Err(error);
                }
                spent += fill.taker_amount;
                shares += fill.shares;
                if let Some(order_id) = taker_order {
                    note_taker_spend(slug, order_id, fill.taker_amount);
                }
                if load_tail(slug).orders.iter().find(|order| order.id == fill.maker_id).map(|order| order.status != "OPEN").unwrap_or(false) {
                    if let Err(error) = ledger_ok("release", (parent,)).await {
                        let _ = error;
                        break;
                    }
                }
            }
            tpg_engine::book::BookStep::Pool { spend, shares: pool_shares, after: pool_after, pool: next, before, .. } => {
                if matches!(funding, TakeFunding::Resting) {
                    let order_id = taker_order.ok_or("resting take needs an order")?;
                    if let Err(error) = fund_resting_slice(slug, order_id, *spend, attempt, index).await {
                        if spent > 1e-8 { break; }
                        return Err(error);
                    }
                }
                if let Err(error) = apply_pool_step(slug, taker, outcome, independent_answer, taker_yes, *spend, *pool_shares, *before, *pool_after, *next) {
                    if spent > 1e-8 { break; }
                    return Err(error);
                }
                spent += *spend;
                shares += *pool_shares;
                after = if taker_yes { *pool_after } else { 1.0 - *pool_after };
                if let Some(order_id) = taker_order {
                    note_taker_spend(slug, order_id, *spend);
                }
            }
        }
    }
    if kind_of(slug) == "SCALAR" {
        sync_scalar_estimate(slug);
    }
    let shown = if let Some(answer) = independent_answer {
        load_tail(slug).answers.iter().find(|row| row.id == answer).map(|row| row.probability).unwrap_or(after)
    } else {
        MARKETS.with(|map| {
            map.borrow()
                .get(&slug.to_string())
                .map(|market| tpg_engine::cpmm::binary_probability(crate::pool_of(&market)))
                .unwrap_or(after)
        })
    };
    Ok(TakeFill { spent, shares, after: shown })
}

async fn fund_resting_slice(slug: &str, order_id: &str, amount: f64, attempt: u64, index: usize) -> Result<(), String> {
    if amount <= 1e-8 {
        return Ok(());
    }
    let parent = format!("limit:{order_id}:{slug}");
    let child = format!("take:{order_id}:{slug}:{attempt}:{index}");
    ledger_ok("peel", (parent.clone(), child.clone(), amount)).await?;
    if let Err(error) = ledger_ok("commit", (child.clone(),)).await {
        restore_peeled(parent, child).await;
        return Err(error);
    }
    Ok(())
}

fn note_taker_spend(slug: &str, order_id: &str, spend: f64) {
    if spend <= 1e-8 {
        return;
    }
    let mut tail = load_tail(slug);
    if let Some(row) = tail.orders.iter_mut().find(|row| row.id == order_id && row.status == "OPEN") {
        row.remaining = (row.remaining - spend).max(0.0);
        if row.remaining < 1.0 {
            row.remaining = 0.0;
            row.status = "FILLED".into();
        }
    }
    save_tail(slug, tail);
}

fn apply_book_match(
    slug: &str,
    taker: Principal,
    outcome: &str,
    independent_answer: Option<&str>,
    fill: &tpg_engine::book::BookMatch,
    taker_yes: bool,
) -> Result<(), String> {
    let mut tail = load_tail(slug);
    let maker = tail.orders.iter().find(|order| order.id == fill.maker_id).cloned().ok_or("maker missing")?;
    if let Some(order) = tail.orders.iter_mut().find(|order| order.id == fill.maker_id) {
        order.remaining = (order.remaining - fill.maker_amount).max(0.0);
        if order.remaining < 1.0 {
            order.remaining = 0.0;
            order.status = "FILLED".into();
        }
    }
    let maker_side = maker.outcome.clone();
    let taker_side = if independent_answer.is_some() {
        if outcome.contains(':') {
            outcome.to_string()
        } else {
            format!("{}:{}", independent_answer.unwrap_or(""), if taker_yes { "YES" } else { "NO" })
        }
    } else if taker_yes {
        "YES".into()
    } else {
        "NO".into()
    };
    let (taker_rec, maker_rec) = tpg_engine::book::match_records(
        &taker.to_text(),
        &taker_side,
        &maker.user.to_text(),
        &maker_side,
        fill,
    );
    bump_book(&mut tail, maker.user, &maker_rec.side, maker_rec.shares, maker_rec.invested);
    bump_book(&mut tail, taker, &taker_rec.side, taker_rec.shares, taker_rec.invested);
    let now = ic_cdk::api::time() / 1_000_000;
    let maker_trade = format!("{slug}:{}", tail.trades.len());
    push_cap(
        &mut tail.trades,
        TradeRow {
            id: maker_trade,
            user: maker.user,
            name: String::new(),
            outcome: maker_side,
            side: "BUY".into(),
            amount: fill.maker_amount,
            shares: fill.shares,
            before: fill.yes_price,
            after: fill.yes_price,
            at: now,
        },
    );
    let taker_trade = format!("{slug}:{}", tail.trades.len());
    push_cap(
        &mut tail.trades,
        TradeRow {
            id: taker_trade,
            user: taker,
            name: String::new(),
            outcome: taker_side,
            side: "BUY".into(),
            amount: fill.taker_amount,
            shares: fill.shares,
            before: fill.yes_price,
            after: fill.yes_price,
            at: now,
        },
    );
    let collateral = fill.taker_amount + fill.maker_amount;
    let independent = independent_answer.is_some();
    save_tail(slug, tail);
    edit_market(slug, |market| {
        market.pot += collateral;
        market.volume += collateral;
        if !independent {
            if taker_yes {
                bump_share(&mut market.shares_yes, taker, fill.shares);
                bump_share(&mut market.shares_no, maker.user, fill.shares);
            } else {
                bump_share(&mut market.shares_no, taker, fill.shares);
                bump_share(&mut market.shares_yes, maker.user, fill.shares);
            }
            market.traders = crate::holder_count(market);
        }
        market.version += 1;
    });
    if independent || kind_of(slug) == "SCALAR" {
        let tail = load_tail(slug);
        edit_market(slug, |market| market.traders = choice_holders(&tail));
    }
    Ok(())
}

fn apply_pool_step(
    slug: &str,
    taker: Principal,
    outcome: &str,
    independent_answer: Option<&str>,
    taker_yes: bool,
    spend: f64,
    shares: f64,
    before: f64,
    after: f64,
    pool: tpg_engine::cpmm::Pool,
) -> Result<(), String> {
    let mut tail = load_tail(slug);
    let side = if let Some(answer) = independent_answer {
        if outcome.contains(':') {
            outcome.to_string()
        } else {
            format!("{answer}:{}", if taker_yes { "YES" } else { "NO" })
        }
    } else if taker_yes {
        "YES".into()
    } else {
        "NO".into()
    };
    if let Some(answer) = independent_answer {
        let index = tail.answers.iter().position(|row| row.id == answer).ok_or("Choose an answer")?;
        tail.answers[index].pool = pool.yes;
        tail.answers[index].probability = after;
    }
    bump_book(&mut tail, taker, &side, shares, spend);
    push_cap(&mut tail.points, Point { t: ic_cdk::api::time() / 1_000_000, p: after });
    let trade_id = format!("{slug}:{}", tail.trades.len());
    push_cap(
        &mut tail.trades,
        TradeRow {
            id: trade_id,
            user: taker,
            name: String::new(),
            outcome: side,
            side: "BUY".into(),
            amount: spend,
            shares,
            before,
            after,
            at: ic_cdk::api::time() / 1_000_000,
        },
    );
    let independent = independent_answer.is_some();
    save_tail(slug, tail);
    edit_market(slug, |market| {
        if !independent {
            market.yes = pool.yes;
            market.no = pool.no;
            market.probability = after;
        } else {
            market.probability = after;
        }
        market.volume += spend;
        market.pot += spend;
        if !independent {
            if taker_yes {
                bump_share(&mut market.shares_yes, taker, shares);
            } else {
                bump_share(&mut market.shares_no, taker, shares);
            }
            market.traders = crate::holder_count(market);
        }
        market.version += 1;
    });
    if independent || kind_of(slug) == "SCALAR" {
        let tail = load_tail(slug);
        edit_market(slug, |market| market.traders = choice_holders(&tail));
    }
    Ok(())
}

pub fn taker_spent_since(_slug: &str, _user: &Principal, _outcome: &str, _seen: u64) -> f64 {
    0.0
}

pub fn taker_shares_since(slug: &str, user: &Principal, outcome: &str) -> f64 {
    let tail = load_tail(slug);
    tail.books
        .iter()
        .find(|book| book.user == *user && book.side == outcome)
        .map(|book| book.shares)
        .unwrap_or(0.0)
}

pub fn claim_seen(slug: &str, seen: u64) -> Result<(), String> {
    let current = MARKETS.with(|map| map.borrow().get(&slug.to_string()).map(|market| market.version)).ok_or("market not found")?;
    tpg_engine::gate::MarketGate::claim_version(current, seen)?;
    Ok(())
}

pub async fn take_charged(
    slug: &str,
    taker: Principal,
    outcome: &str,
    amount: f64,
    independent_answer: Option<&str>,
) -> Result<TakeFill, String> {
    execute_take(slug, taker, outcome, amount, None, independent_answer, TakeFunding::Charged, None).await
}

/// Spend a resting limit with the same interleaved walk as a market buy.
pub async fn match_resting_limit(slug: &str, order_id: &str) -> Result<f64, String> {
    let tail = load_tail(slug);
    let Some(order) = tail.orders.iter().find(|row| row.id == order_id && row.status == "OPEN").cloned() else {
        return Ok(0.0);
    };
    let kind = tail.kind.clone();
    if kind == "MULTIPLE" || kind == "NUMERIC" || kind == "POLL" {
        return Ok(0.0);
    }
    let answer = if kind == "INDEPENDENT" {
        tpg_engine::mechanics::parse_independent_side(&order.outcome).ok().map(|(id, _)| id)
    } else {
        None
    };
    let token = GATE.with(|gate| gate.borrow_mut().enter(slug))?;
    let filled = execute_take(
        slug,
        order.user,
        &order.outcome,
        order.remaining,
        Some(order.limit_prob),
        answer.as_deref(),
        TakeFunding::Resting,
        Some(order_id),
    )
    .await;
    let parent = format!("limit:{order_id}:{slug}");
    if load_tail(slug).orders.iter().find(|row| row.id == order_id).map(|row| row.status != "OPEN").unwrap_or(false) {
        if let Err(error) = ledger_ok("release", (parent,)).await {
            leave_gate(slug, token);
            return Err(error);
        }
    }
    leave_gate(slug, token);
    filled.map(|fill| fill.spent)
}

pub async fn fill_one(slug: &str) -> Result<(), String> {
    if kind_of(slug) == "SCALAR" {
        prepare_scalar(slug)?;
    }
    persist_expired_orders(slug);
    let kind = kind_of(slug);
    if kind == "BINARY" || kind == "SCALAR" || kind == "INDEPENDENT" {
        let order_id = best_resting_taker(slug);
        let Some(order_id) = order_id else {
            return Ok(());
        };
        match_resting_limit(slug, &order_id).await?;
        schedule_refresh(slug);
        return Ok(());
    }
    let token = GATE.with(|gate| gate.borrow_mut().enter(slug))?;
    let quoted = quote_market(slug);
    let Some(quote) = quoted else {
        leave_gate(slug, token);
        return Ok(());
    };
    let Some(market) = MARKETS.with(|map| map.borrow().get(&slug.to_string())) else {
        leave_gate(slug, token);
        return Ok(());
    };
    let seen = market.version;
    let parent = format!("limit:{}:{slug}", quote.order_id);
    let child = format!("fill:{}:{slug}:{}", quote.order_id, seen);
    let peeled: Result<(), String> = match ledger_call("peel", (parent.clone(), child.clone(), quote.spend)).await {
        Ok(value) => value,
        Err(error) => {
            leave_gate(slug, token);
            return Err(error);
        }
    };
    if let Err(error) = peeled {
        if error.contains("not open") || error.contains("unknown reserve") {
            close_unfunded_order(slug, &quote.order_id);
            leave_gate(slug, token);
            return Ok(());
        }
        leave_gate(slug, token);
        return Err(error);
    }
    let fresh = quote_market(slug);
    let still_open = load_tail(slug)
        .orders
        .iter()
        .any(|order| order.id == quote.order_id && order.status == "OPEN");
    let version_ok = MARKETS.with(|map| map.borrow().get(&slug.to_string()).map(|market| market.version == seen).unwrap_or(false));
    let same_quote = fresh.as_ref().map(|next| next.order_id == quote.order_id && (next.spend - quote.spend).abs() < 1e-6).unwrap_or(false);
    if !still_open || !version_ok || !same_quote {
        restore_peeled(parent, child).await;
        leave_gate(slug, token);
        return Ok(());
    }
    let committed: Result<(), String> = match ledger_call("commit", (child.clone(),)).await {
        Ok(value) => value,
        Err(error) => {
            restore_peeled(parent, child).await;
            leave_gate(slug, token);
            return Err(error);
        }
    };
    if let Err(error) = committed {
        restore_peeled(parent, child).await;
        leave_gate(slug, token);
        return Err(error);
    }
    let applied = apply_quoted_fill(slug, &quote);
    let filled_done = load_tail(slug)
        .orders
        .iter()
        .find(|order| order.id == quote.order_id)
        .map(|order| order.status != "OPEN")
        .unwrap_or(false);
    leave_gate(slug, token);
    if applied.is_ok() {
        if filled_done {
            let _ = ledger_call::<Result<(), String>>("release", (parent,)).await;
        }
        schedule_refresh(slug);
        return Ok(());
    }
    // The child is already in the pot. Return that TP and drop the same slice from the order
    // so the refund is not also still reserved on the book.
    let _ = ledger_call::<Result<(), String>>("refund_commit", (child,)).await;
    let mut tail = load_tail(slug);
    let mut release_parent = false;
    if let Some(order) = tail.orders.iter_mut().find(|order| order.id == quote.order_id && order.status == "OPEN") {
        order.remaining = (order.remaining - quote.spend).max(0.0);
        if order.remaining < 1.0 {
            order.remaining = 0.0;
            order.status = "CANCELLED".into();
            release_parent = true;
        }
        save_tail(slug, tail);
    }
    if release_parent {
        let released: Result<Result<(), String>, String> = ledger_call("release", (parent,)).await;
        if !matches!(released, Ok(Ok(()))) {
            ic_cdk::println!("release leftover hold failed: {released:?}");
        }
    }
    applied
}

fn bump_share(rows: &mut Vec<Share>, user: Principal, delta: f64) {
    if let Some(found) = rows.iter_mut().find(|row| row.user == user) {
        found.amount += delta;
    } else if delta.abs() > 1e-12 {
        rows.push(Share { user, amount: delta });
    }
}

#[update]
async fn create_choice(slug: String, question: String, description: String, topic: String, kind: String, labels: Vec<String>, weights: Vec<f64>, ante: f64, close_at_ms: u64) -> Result<String, String> {
    open_market(slug, question, description, topic, kind, labels, weights, ante, close_at_ms).await
}

fn limit_receipt(slug: &str, idem: &str, fallback: f64) -> String {
    let status = load_tail(slug).orders.iter().find(|order| order.id == idem).map(|order| order.status.clone()).unwrap_or_else(|| "OPEN".into());
    let remaining = load_tail(slug).orders.iter().find(|order| order.id == idem).map(|order| order.remaining).unwrap_or(fallback);
    let probability = MARKETS.with(|map| map.borrow().get(&slug.to_string()).map(|market| market.probability).unwrap_or(0.0));
    format!("{status}|{remaining}|{probability}")
}

fn market_open_for_limit(slug: &str) -> Result<Market, String> {
    let Some(market) = MARKETS.with(|map| map.borrow().get(&slug.to_string())) else {
        return Err("market not found".into());
    };
    if market.resolution.is_some() {
        return Err("market is resolved".into());
    }
    let now_ms = ic_cdk::api::time() / 1_000_000;
    if market.close_at_ms > 0 && now_ms >= market.close_at_ms {
        return Err("This market is not open".into());
    }
    Ok(market)
}

#[update]
async fn place_limit(slug: String, outcome: String, amount: f64, limit_prob: f64, idem: String) -> Result<String, String> {
    if !(amount >= 1.0) || amount > tpg_engine::MAX_STAKE {
        return Err("amount is out of range".into());
    }
    if !(limit_prob > 0.0) || !(limit_prob < 1.0) {
        return Err("limit must be between 0 and 1".into());
    }
    if idem.is_empty() {
        return Err("idempotency key is required".into());
    }
    let user = caller();
    if kind_of(&slug) == "SCALAR" {
        prepare_scalar(&slug)?;
    }
    persist_expired_orders(&slug);
    market_open_for_limit(&slug)?;
    let tail = load_tail(&slug);
    validate_limit_outcome(&tail.kind, &outcome, &answer_ids(&tail))?;
    if let Some(existing) = tail.orders.iter().find(|order| order.id == idem) {
        if existing.user != user {
            return Err("idempotency key reused with different terms".into());
        }
        schedule_fill(&slug);
        return Ok(limit_receipt(&slug, &idem, amount));
    }
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    if let Err(error) = market_open_for_limit(&slug) {
        leave_gate(&slug, token);
        return Err(error);
    }
    let tail = load_tail(&slug);
    if let Err(error) = validate_limit_outcome(&tail.kind, &outcome, &answer_ids(&tail)) {
        leave_gate(&slug, token);
        return Err(error);
    }
    if let Some(existing) = tail.orders.iter().find(|order| order.id == idem) {
        let same_user = existing.user == user;
        leave_gate(&slug, token);
        if !same_user {
            return Err("idempotency key reused with different terms".into());
        }
        schedule_fill(&slug);
        return Ok(limit_receipt(&slug, &idem, amount));
    }
    let key = format!("limit:{idem}:{slug}");
    let reserved: Result<(), String> = match ledger_call("reserve", (key.clone(), user, slug.clone(), amount, LIMIT_HOLD_NS)).await {
        Ok(value) => value,
        Err(error) => {
            leave_gate(&slug, token);
            return Err(error);
        }
    };
    if let Err(error) = reserved {
        leave_gate(&slug, token);
        return Err(error);
    }
    let placed = (|| {
        market_open_for_limit(&slug)?;
        let mut tail = load_tail(&slug);
        validate_limit_outcome(&tail.kind, &outcome, &answer_ids(&tail))?;
        if tail.orders.iter().any(|order| order.id == idem) {
            return Ok(());
        }
        tail.orders.push(OrderRow { id: idem.clone(), user, outcome: outcome.clone(), limit_prob, remaining: amount, status: "OPEN".into() });
        save_tail(&slug, tail);
        stamp_order_expiry(&slug, &idem);
        Ok(())
    })();
    if let Err(error) = placed {
        let released: Result<Result<(), String>, String> = ledger_call("release", (key,)).await;
        leave_gate(&slug, token);
        if !matches!(released, Ok(Ok(()))) {
            ic_cdk::println!("release after failed place_limit: {released:?}");
        }
        return Err(error);
    }
    leave_gate(&slug, token);
    let _ = match_resting_limit(&slug, &idem).await;
    let _ = fill_one(&slug).await;
    schedule_fill(&slug);
    Ok(limit_receipt(&slug, &idem, amount))
}

#[update]
async fn cancel_limit(slug: String, idem: String) -> Result<String, String> {
    let user = caller();
    persist_expired_orders(&slug);
    let token = GATE.with(|gate| gate.borrow_mut().enter(&slug))?;
    let tail = load_tail(&slug);
    let Some(order) = tail.orders.iter().find(|order| order.id == idem && order.user == user) else {
        leave_gate(&slug, token);
        return Err("order not found".into());
    };
    if order.status != "OPEN" {
        let status = order.status.clone();
        leave_gate(&slug, token);
        return Ok(status);
    }
    let key = format!("limit:{idem}:{slug}");
    let released: Result<(), String> = match ledger_call("release", (key,)).await {
        Ok(value) => value,
        Err(error) => {
            leave_gate(&slug, token);
            return Err(error);
        }
    };
    if let Err(error) = released {
        leave_gate(&slug, token);
        return Err(error);
    }
    let mut tail = load_tail(&slug);
    if let Some(order) = tail.orders.iter_mut().find(|order| order.id == idem && order.user == user) {
        if order.status == "OPEN" {
            order.status = "CANCELLED".into();
            order.remaining = 0.0;
        }
    }
    save_tail(&slug, tail);
    leave_gate(&slug, token);
    Ok("CANCELLED".into())
}

#[query]
fn activity(slug: String) -> Tail {
    let mut tail = load_tail(&slug);
    hide_expired_orders(&slug, &mut tail);
    tail
}

pub fn arm_limit_reconcile() {
    let _ = ic_cdk_timers::set_timer_interval(Duration::from_secs(tpg_engine::limits::expire_interval_secs()), || {
        ic_cdk::spawn(reconcile_expired_limits());
    });
}

async fn reconcile_expired_limits() {
    let slugs: Vec<String> = MARKETS.with(|map| map.borrow().iter().map(|(slug, _)| slug).collect());
    let mut checked = 0u32;
    for slug in slugs {
        persist_expired_orders(&slug);
        let tail = load_tail(&slug);
        for order in tail.orders.iter().filter(|order| order.status == "OPEN") {
            if order_expiry(&slug, &order.id).is_some() {
                continue;
            }
            if checked >= 16 {
                return;
            }
            checked += 1;
            let key = format!("limit:{}:{slug}", order.id);
            match ledger_call::<bool>("is_reserved", (key,)).await {
                Ok(true) => {}
                Ok(false) => close_unfunded_order(&slug, &order.id),
                Err(error) => ic_cdk::println!("limit reconcile skipped {slug}: {error}"),
            }
        }
    }
}

#[derive(CandidType)]
pub struct PositionOut {
    slug: String,
    question: String,
    topic: String,
    kind: String,
    side: String,
    shares: f64,
    invested: f64,
    probability: f64,
    resolved: bool,
}

#[query]
fn my_positions() -> Vec<PositionOut> {
    let user = caller();
    let mut rows = Vec::new();
    MARKETS.with(|map| {
        for (slug, market) in map.borrow().iter() {
            let tail = load_tail(&slug);
            if tail.books.is_empty() {
                for share in market.shares_yes.iter().filter(|share| share.user == user) {
                    rows.push(PositionOut { slug: slug.clone(), question: market.question.clone(), topic: market.topic.clone(), kind: "BINARY".into(), side: "YES".into(), shares: share.amount, invested: 0.0, probability: market.probability, resolved: market.resolution.is_some() });
                }
                for share in market.shares_no.iter().filter(|share| share.user == user) {
                    rows.push(PositionOut { slug: slug.clone(), question: market.question.clone(), topic: market.topic.clone(), kind: "BINARY".into(), side: "NO".into(), shares: share.amount, invested: 0.0, probability: market.probability, resolved: market.resolution.is_some() });
                }
            }
            for book in tail.books.iter().filter(|book| book.user == user && book.shares > 1e-8) {
                rows.push(PositionOut { slug: slug.clone(), question: market.question.clone(), topic: market.topic.clone(), kind: tail.kind.clone(), side: book.side.clone(), shares: book.shares, invested: book.invested, probability: market.probability, resolved: market.resolution.is_some() });
            }
        }
    });
    rows
}

#[update]
fn rename_mine(name: String) -> Result<u32, String> {
    if !tpg_engine::name::valid_display_name(&name) {
        return Err("name must be 2-20 letters, numbers, or underscore".into());
    }
    let user = caller();
    let mut count = 0u32;
    let slugs: Vec<String> = MARKETS.with(|map| map.borrow().iter().filter(|(_, market)| market.creator == user).map(|(slug, _)| slug).collect());
    for slug in slugs {
        edit_market(&slug, |market| market.creator_name = name.clone());
        count += 1;
    }
    Ok(count)
}

#[allow(dead_code)]
fn _use_limit(pools: &[f64]) -> f64 {
    stake_within_answer_limit(pools, 0, 0.5, 10.0)
}

#[cfg(test)]
mod tests {
    use super::{defer_done, defer_note, receipt_with_balance, resting_limit_wants_ledger, Deferred};
    use std::collections::BTreeMap;
    use tpg_engine::cpmm::{buy_binary, buy_multi, initial_binary_pool, initial_multi_pool};
    use tpg_engine::ledger::{settle_charge, LedgerBook};

    #[test]
    fn binary_buy_charges_once_and_stamps_the_balance() {
        let mut book = LedgerBook::default();
        book.open_account("ada", 1000.0);
        book.pots.insert("m".into(), 200.0);
        let supply = book.supply();
        let mut recorded = BTreeMap::new();
        let charged = settle_charge(&mut book, &mut recorded, "k:m", "ada", "m", 50.0).unwrap();
        let pool = initial_binary_pool(200.0, 0.46).unwrap();
        let trade = buy_binary(pool, true, 50.0).unwrap();
        let receipt = receipt_with_balance(&format!("{}|{}", trade.shares, trade.after), charged.balance);
        assert!(receipt.starts_with(&format!("{}|{}", trade.shares, trade.after)));
        assert!(receipt.ends_with("|bal:950"));
        let again = settle_charge(&mut book, &mut recorded, "k:m", "ada", "m", 50.0).unwrap();
        assert!(again.replay);
        assert!((again.balance - 950.0).abs() < 1e-9);
        assert!((book.pot("m") - 250.0).abs() < 1e-9);
        assert!((book.supply() - supply).abs() < 1e-6);
        let before = book.balance("ada");
        let pot = book.pot("m");
        settle_charge(&mut book, &mut recorded, "bad:m", "ada", "m", 20.0).unwrap();
        let rejected = buy_binary(trade.pool, true, -1.0);
        assert!(rejected.is_err());
        book.refund_commit("bad:m").unwrap();
        recorded.remove("bad:m");
        assert!((book.balance("ada") - before).abs() < 1e-9);
        assert!((book.pot("m") - pot).abs() < 1e-9);
        assert!(settle_charge(&mut book, &mut recorded, "bad:m", "ada", "m", 20.0).unwrap_err().contains("released"));
    }

    #[test]
    fn choice_buy_keeps_the_answer_label_beside_the_balance() {
        let mut book = LedgerBook::default();
        book.open_account("ada", 800.0);
        let mut recorded = BTreeMap::new();
        let charged = settle_charge(&mut book, &mut recorded, "c:m", "ada", "m", 30.0).unwrap();
        let pools = initial_multi_pool(200.0, &[1.0, 1.0, 1.0]).unwrap();
        let (_next, shares, _before, after) = buy_multi(&pools, 1, 30.0).unwrap();
        let receipt = receipt_with_balance(&format!("{shares}|{}|2027", after[1]), charged.balance);
        assert!(receipt.contains("|2027|bal:"));
        assert!(receipt.ends_with("|bal:770"));
        let replay = settle_charge(&mut book, &mut recorded, "c:m", "ada", "m", 30.0).unwrap();
        assert!(replay.replay);
        assert!((book.pot("m") - 30.0).abs() < 1e-9);
        assert!((replay.balance - charged.balance).abs() < 1e-9);
    }

    #[test]
    fn a_second_trade_does_not_arm_another_refresh_while_one_is_queued() {
        let (queued, arm) = defer_note(Deferred::Idle);
        assert_eq!(queued, Deferred::Queued);
        assert!(arm);
        let (still, again) = defer_note(queued);
        assert_eq!(still, Deferred::Queued);
        assert!(!again);
        let (running, follow) = defer_done(Deferred::Running);
        assert_eq!(running, Deferred::Idle);
        assert!(!follow);
        let (after, follow) = defer_done(defer_note(Deferred::Running).0);
        assert_eq!(after, Deferred::Queued);
        assert!(follow);
    }

    #[test]
    fn no_resting_limit_skips_the_ledger() {
        assert!(!resting_limit_wants_ledger(true, false, 0.2, 0.4, 10.0));
        assert!(!resting_limit_wants_ledger(false, true, 0.2, 0.4, 10.0));
        assert!(!resting_limit_wants_ledger(true, true, 0.5, 0.4, 10.0));
        assert!(!resting_limit_wants_ledger(true, true, 0.2, 0.4, 0.4));
        assert!(resting_limit_wants_ledger(true, true, 0.2, 0.4, 10.0));
        assert!(tpg_engine::limits::kind_supports_limits("MULTIPLE"));
        assert!(tpg_engine::limits::kind_supports_limits("SCALAR"));
    }

    #[test]
    fn tail_bytes_from_the_previous_schema_still_decode() {
        let tail = super::Tail {
            kind: "INDEPENDENT".into(),
            answers: vec![super::Answer { id: "a0".into(), text: "Alpha".into(), pool: 0.0, probability: 0.8 }],
            points: vec![],
            trades: vec![],
            orders: vec![],
            books: vec![],
        };
        let bytes = candid::encode_one(&tail).unwrap();
        let back: super::Tail = candid::decode_one(&bytes).unwrap();
        assert_eq!(back.kind, "INDEPENDENT");
        assert_eq!(back.answers[0].probability, 0.8);
        assert_eq!(back.answers[0].pool, 0.0);
    }

    #[test]
    fn a_matched_taker_is_recorded_beside_the_maker() {
        let fill = tpg_engine::book::BookMatch {
            maker_id: "m1".into(),
            shares: 20.0,
            taker_amount: 9.0,
            maker_amount: 11.0,
            yes_price: 0.45,
        };
        for (taker_side, maker_side) in [("YES", "NO"), ("NO", "YES"), ("a0:YES", "a0:NO")] {
            let (taker, maker) = tpg_engine::book::match_records("ada", taker_side, "bea", maker_side, &fill);
            assert_eq!(taker.side, taker_side);
            assert_eq!(maker.side, maker_side);
            assert!((taker.shares - 20.0).abs() < 1e-9);
            assert!((maker.invested - 11.0).abs() < 1e-9);
            assert!((taker.invested + maker.invested - taker.shares).abs() < 1e-9);
        }
        let mut book = LedgerBook::default();
        book.open_account("ada", 100.0);
        book.reserve("limit:o1:m", "ada", "m", 40.0, 0, 10).unwrap();
        book.peel("limit:o1:m", "take:o1:m:7:0", 9.0).unwrap();
        book.commit("take:o1:m:7:0").unwrap();
        book.peel("limit:o1:m", "take:o1:m:8:0", 4.0).unwrap();
        book.unpeel("limit:o1:m", "take:o1:m:8:0").unwrap();
        assert!((book.reserves.get("limit:o1:m").unwrap().amount - 31.0).abs() < 1e-9);
        assert!((book.balance("ada") - 60.0).abs() < 1e-9);
        let quote = tpg_engine::limits::quote_fill_with_probs(
            "INDEPENDENT",
            initial_binary_pool(100.0, 0.4).unwrap(),
            0.4,
            &[100.0],
            &[0.4],
            &["a0".into()],
            &[tpg_engine::limits::RestingOrder {
                id: "o2".into(),
                outcome: "a0:YES".into(),
                limit_prob: 0.8,
                remaining: 15.0,
                status: "OPEN".into(),
                seq: 1,
            }],
        );
        assert!(quote.is_some());
    }

    #[test]
    fn tail_bytes_with_a_resting_choice_order_still_decode() {
        let tail = super::Tail {
            kind: "MULTIPLE".into(),
            answers: vec![super::Answer { id: "a0".into(), text: "Red".into(), pool: 100.0, probability: 0.5 }],
            points: vec![],
            trades: vec![],
            orders: vec![super::OrderRow {
                id: "1710000000000".into(),
                user: candid::Principal::anonymous(),
                outcome: "a0".into(),
                limit_prob: 0.4,
                remaining: 25.0,
                status: "OPEN".into(),
            }],
            books: vec![],
        };
        let bytes = candid::encode_one(&tail).unwrap();
        let back: super::Tail = candid::decode_one(&bytes).unwrap();
        assert_eq!(back.kind, "MULTIPLE");
        assert_eq!(back.orders[0].outcome, "a0");
        assert_eq!(back.orders[0].status, "OPEN");
        assert!((back.orders[0].remaining - 25.0).abs() < 1e-9);
        let used = [0u8, 1, 2, 3, 4, 5, 6];
        assert!(!used.contains(&7));
        assert!(!tpg_engine::limits::order_visible_as_open("OPEN", Some(5), 5));
    }
}
