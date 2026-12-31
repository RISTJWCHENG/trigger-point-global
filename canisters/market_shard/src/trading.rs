//! Shard trading balances. Memory 5 is the book. Memory 6 is deposit and withdraw keys.
//! Markets stay on memory 0 and tails on memory 4.

use candid::{CandidType, Principal};
use ic_cdk::{caller, query, update};
use ic_stable_structures::memory_manager::MemoryId;
use ic_stable_structures::storable::Bound;
use ic_stable_structures::{StableBTreeMap, StableCell, Storable};
use serde::Deserialize;
use std::borrow::Cow;
use std::cell::RefCell;
use tpg_engine::trading::{PotSlice, TradingBook};

use crate::{ledger_call, MEMORY};

pub const TRADING_MEMORY_ID: u8 = 5;
pub const TRADING_IDEM_MEMORY_ID: u8 = 6;

#[derive(CandidType, Deserialize, Clone, Debug)]
struct StoredTrading {
    schema: u32,
    balances: Vec<(String, f64)>,
    escrow: Vec<(String, f64)>,
    iou: Vec<(String, f64)>,
    custody: f64,
}

impl Storable for StoredTrading {
    fn to_bytes(&self) -> Cow<[u8]> {
        Cow::Owned(candid::encode_one(self).expect("trading"))
    }
    fn from_bytes(bytes: Cow<[u8]>) -> Self {
        if bytes.is_empty() {
            return StoredTrading::empty();
        }
        candid::decode_one(&bytes).expect("trading book did not decode")
    }
    const BOUND: Bound = Bound::Unbounded;
}

impl StoredTrading {
    fn empty() -> Self {
        Self { schema: 1, balances: vec![], escrow: vec![], iou: vec![], custody: 0.0 }
    }
}

thread_local! {
    static BOOK: RefCell<StableCell<StoredTrading, crate::Memory>> = RefCell::new(StableCell::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(TRADING_MEMORY_ID))),
        StoredTrading::empty(),
    ).expect("trading book"));
    static IDEM: RefCell<StableBTreeMap<String, String, crate::Memory>> = RefCell::new(StableBTreeMap::init(
        MEMORY.with(|memory| memory.borrow().get(MemoryId::new(TRADING_IDEM_MEMORY_ID))),
    ));
}

pub fn custody_pot() -> String {
    format!("tbal:{}", ic_cdk::id().to_text())
}

pub fn load() -> TradingBook {
    let stored = BOOK.with(|cell| cell.borrow().get().clone());
    let mut book = TradingBook::default();
    for (user, amount) in stored.balances {
        book.balances.insert(user, amount);
    }
    for (slug, amount) in stored.escrow {
        book.escrow.insert(slug, amount);
    }
    for (slug, amount) in stored.iou {
        book.iou.insert(slug, amount);
    }
    book.custody = stored.custody;
    book
}

pub fn save(book: &TradingBook) {
    let stored = StoredTrading {
        schema: 1,
        balances: book.balances.iter().map(|(k, v)| (k.clone(), *v)).collect(),
        escrow: book.escrow.iter().map(|(k, v)| (k.clone(), *v)).collect(),
        iou: book.iou.iter().map(|(k, v)| (k.clone(), *v)).collect(),
        custody: book.custody,
    };
    BOOK.with(|cell| cell.borrow_mut().set(stored).expect("save trading"));
}

pub fn balance_of(user: &str) -> f64 {
    load().balance(user)
}

/// `Some((snapshot, new balance))` when the stake fits in the trading balance.
pub fn take_buy(user: &str, slug: &str, amount: f64) -> Result<Option<(TradingBook, f64)>, String> {
    let mut book = load();
    if book.balance(user) + 1e-9 < amount {
        return Ok(None);
    }
    let snapshot = book.clone();
    let next = book.fund_buy(user, slug, amount)?;
    save(&book);
    Ok(Some((snapshot, next)))
}

pub fn take_sale(user: &str, slug: &str, proceeds: f64) -> Result<(TradingBook, f64), String> {
    let mut book = load();
    let snapshot = book.clone();
    let next = book.fund_sell(user, slug, proceeds)?;
    save(&book);
    Ok((snapshot, next))
}

pub fn restore(snapshot: TradingBook) {
    save(&snapshot);
}

/// Credit `amount` back to this user and drop the same slice from this market's escrow.
pub fn refund_buy(user: &str, slug: &str, amount: f64) -> Result<f64, String> {
    let mut book = load();
    let next = book.refund_buy(user, slug, amount)?;
    save(&book);
    Ok(next)
}

fn idem_get(key: &str) -> Option<String> {
    IDEM.with(|map| map.borrow().get(&key.to_string()))
}

fn idem_put(key: &str, value: String) {
    IDEM.with(|map| map.borrow_mut().insert(key.to_string(), value));
}

fn user_text() -> String {
    caller().to_text()
}

#[query]
fn my_trading_balance() -> f64 {
    balance_of(&caller().to_text())
}

#[update]
async fn deposit_trading_balance(amount: f64, key: String) -> Result<f64, String> {
    if !(amount >= 1.0) || amount > tpg_engine::MAX_STAKE {
        return Err("amount is out of range".into());
    }
    let user = user_text();
    let idem_key = format!("dep:{user}:{key}");
    if let Some(stored) = idem_get(&idem_key) {
        return stored.parse::<f64>().map_err(|_| "stored deposit is not a balance".to_string());
    }
    let charge_key = format!("dep:{user}:{key}");
    let charged: Result<f64, String> = ledger_call("charge", (charge_key, caller(), custody_pot(), amount)).await?;
    charged?;
    if let Some(stored) = idem_get(&idem_key) {
        return stored.parse::<f64>().map_err(|_| "stored deposit is not a balance".to_string());
    }
    let mut book = load();
    let balance = book.deposit(&user, amount)?;
    save(&book);
    idem_put(&idem_key, balance.to_string());
    Ok(balance)
}

#[update]
async fn withdraw_trading_balance(amount: f64, key: String) -> Result<f64, String> {
    if !(amount >= 1.0) || amount > tpg_engine::MAX_STAKE {
        return Err("amount is out of range".into());
    }
    let user = user_text();
    let idem_key = format!("wd:{user}:{key}");
    if let Some(stored) = idem_get(&idem_key) {
        if let Some(balance) = stored.strip_prefix("done|") {
            return balance.parse::<f64>().map_err(|_| "stored withdraw is not a balance".to_string());
        }
    }
    let (slices, balance) = if let Some(stored) = idem_get(&idem_key) {
        decode_pending(&stored).ok_or_else(|| "withdraw is already recorded".to_string())?
    } else {
        let mut book = load();
        let balance = book.begin_withdraw(&user, amount).map_err(|error| {
            error
        })?;
        let slices = match book.allocate_withdraw(amount) {
            Ok(slices) => slices,
            Err(error) => {
                book.abort_withdraw(&user, amount);
                save(&book);
                return Err(error);
            }
        };
        save(&book);
        idem_put(&idem_key, encode_pending(balance, &slices));
        (slices, balance)
    };
    let custody = custody_pot();
    for (index, slice) in slices.iter().enumerate() {
        let pot = if slice.pot == "custody" { custody.clone() } else { slice.pot.clone() };
        let pay_key = format!("{idem_key}:{index}");
        match ledger_call::<Result<(), String>>("pay_from_pot", (pay_key, pot, caller(), slice.amount)).await {
            Err(transport) => return Err(transport),
            Ok(Err(error)) => {
                let unpaid: f64 = slices[index..].iter().map(|slice| slice.amount).sum();
                let mut book = load();
                for slice in &slices[index..] {
                    restore_slice(&mut book, slice);
                }
                let left = book.abort_withdraw(&user, unpaid);
                save(&book);
                idem_put(&idem_key, format!("done|{left}"));
                return Err(error);
            }
            Ok(Ok(())) => {}
        }
    }
    idem_put(&idem_key, format!("done|{balance}"));
    Ok(balance)
}

fn encode_pending(balance: f64, slices: &[PotSlice]) -> String {
    let body = slices.iter().map(|slice| format!("{}={}", slice.pot, slice.amount)).collect::<Vec<_>>().join(";");
    format!("pending|{balance}|{body}")
}

fn decode_pending(stored: &str) -> Option<(Vec<PotSlice>, f64)> {
    let rest = stored.strip_prefix("pending|")?;
    let (balance, body) = rest.split_once('|')?;
    let balance = balance.parse::<f64>().ok()?;
    let mut slices = Vec::new();
    if !body.is_empty() {
        for part in body.split(';') {
            let (pot, amount) = part.split_once('=')?;
            slices.push(PotSlice { pot: pot.to_string(), amount: amount.parse().ok()? });
        }
    }
    Some((slices, balance))
}

fn restore_slice(book: &mut TradingBook, slice: &PotSlice) {
    if slice.pot == "custody" {
        book.custody += slice.amount;
    } else {
        *book.iou.entry(slice.pot.clone()).or_insert(0.0) += slice.amount;
    }
}

/// Pays resolution credits from the market ledger pot, then from custody for the escrow.
/// Escrow is removed from the trading book before the first ledger call so a withdraw
/// cannot spend the same TP. A retry reads that hold and does not draw twice.
pub async fn pay_resolution(slug: &str, credits: &[(String, f64)], market_pot: f64) -> Result<(), String> {
    let hold_key = format!("resolve-hold:{slug}");
    let (mut ledger_left, mut custody_left) = if let Some(stored) = idem_get(&hold_key) {
        let from_custody = stored.parse::<f64>().unwrap_or(0.0);
        let from_ledger = (market_pot - from_custody).max(0.0);
        (from_ledger, from_custody)
    } else {
        let mut book = load();
        let (from_ledger, from_custody) = book.resolution_draw(slug, market_pot);
        book.note_resolution_paid(slug, from_custody);
        save(&book);
        idem_put(&hold_key, from_custody.to_string());
        (from_ledger, from_custody)
    };
    let custody = custody_pot();
    for (index, (user, amount)) in credits.iter().enumerate() {
        if *amount <= 1e-8 {
            continue;
        }
        let Ok(who) = Principal::from_text(user) else {
            continue;
        };
        let mut remain = *amount;
        if ledger_left > 1e-8 && remain > 0.0 {
            let take = remain.min(ledger_left);
            let key = format!("resolve:{slug}:{index}");
            let paid: Result<(), String> = ledger_call("pay_from_pot", (key, slug.to_string(), who, take)).await?;
            paid?;
            ledger_left -= take;
            remain -= take;
        }
        if remain > 1e-8 && custody_left > 1e-8 {
            let take = remain.min(custody_left);
            let key = format!("resolve:{slug}:{index}:c");
            let paid: Result<(), String> = ledger_call("pay_from_pot", (key, custody.clone(), who, take)).await?;
            paid?;
            custody_left -= take;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{StoredTrading, TRADING_IDEM_MEMORY_ID, TRADING_MEMORY_ID};
    use ic_stable_structures::Storable;

    #[test]
    fn trading_memory_is_new_and_the_book_roundtrips() {
        let used = [0u8, 1, 2, 3, 4];
        assert!(!used.contains(&TRADING_MEMORY_ID));
        assert!(!used.contains(&TRADING_IDEM_MEMORY_ID));
        assert_ne!(TRADING_MEMORY_ID, TRADING_IDEM_MEMORY_ID);
        let stored = StoredTrading { schema: 1, balances: vec![("ada".into(), 12.5)], escrow: vec![("m".into(), 4.0)], iou: vec![], custody: 16.5 };
        let back = StoredTrading::from_bytes(stored.to_bytes());
        assert_eq!(back.schema, 1);
        assert_eq!(back.balances, stored.balances);
        assert_eq!(back.escrow, stored.escrow);
        assert!((back.custody - 16.5).abs() < 1e-9);
        let empty = StoredTrading::from_bytes(Cow::Borrowed(&[]));
        assert!(empty.balances.is_empty());
        assert_eq!(empty.schema, 1);
    }

    use std::borrow::Cow;
}
