use tpg_engine::gate::MarketGate;
use tpg_engine::ledger::LedgerBook;
use tpg_engine::migrate::migrate;
use tpg_engine::route::{check_cycles, route_market, Route, ShardLoad};
use tpg_engine::cpmm::{buy_binary, initial_binary_pool};
use tpg_engine::search::{page, Query, Summary};

fn shard(id: &str, markets: u32, bytes: u64) -> ShardLoad {
    ShardLoad { id: id.into(), markets, pending: 0, stable_bytes: bytes, users: 0 }
}

#[test]
fn reserve_then_expire_restores_the_balance() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 1000.0);
    let before = book.supply();
    book.reserve("k1", "ada", "m1", 40.0, 1_000, 500).unwrap();
    assert!((book.balance("ada") - 960.0).abs() < 1e-9);
    assert!((book.supply() - before).abs() < 1e-9);
    // The commit never arrives. Time passes the reservation.
    assert_eq!(book.expire(1_500), 1);
    assert!((book.balance("ada") - 1000.0).abs() < 1e-9);
    assert!((book.pot("m1")).abs() < 1e-9);
    assert!((book.supply() - before).abs() < 1e-9);
}

#[test]
fn commit_is_idempotent_and_release_after_commit_does_not_refund() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 1000.0);
    let before = book.supply();
    book.reserve("k1", "ada", "m1", 40.0, 0, 10_000).unwrap();
    book.reserve("k1", "ada", "m1", 40.0, 0, 10_000).unwrap();
    book.commit("k1").unwrap();
    book.commit("k1").unwrap();
    assert!((book.pot("m1") - 40.0).abs() < 1e-9);
    assert!((book.balance("ada") - 960.0).abs() < 1e-9);
    assert!(book.release("k1").unwrap_err().contains("committed"));
    assert!((book.supply() - before).abs() < 1e-9);
    assert_eq!(book.expire(u64::MAX), 0);
}

#[test]
fn a_failed_commit_can_still_be_released() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 80.0);
    book.reserve("k1", "ada", "m1", 25.0, 0, 100).unwrap();
    // Simulate the market shard trapping before commit: only release runs.
    book.release("k1").unwrap();
    book.release("k1").unwrap();
    assert!((book.balance("ada") - 80.0).abs() < 1e-9);
    assert!(book.pot("m1").abs() < 1e-9);
}

#[test]
fn reentrancy_rejects_a_second_writer_and_a_stale_version() {
    let mut gate = MarketGate::default();
    let token = gate.enter("m1").unwrap();
    assert!(gate.enter("m1").unwrap_err().contains("busy"));
    assert!(gate.held("m1", token));
    gate.leave("m1", token).unwrap();
    assert!(gate.enter("m1").is_ok());

    let pool = initial_binary_pool(200.0, 0.4).unwrap();
    let mut version = 1u64;
    let trade = buy_binary(pool, true, 50.0).unwrap();
    let seen = version;
    version += 1; // the first call committed while the second was awaiting the ledger
    let stale = seen;
    assert!(tpg_engine::gate::MarketGate::claim_version(version, stale).is_err());
    assert_eq!(tpg_engine::gate::MarketGate::claim_version(seen, seen).unwrap(), seen + 1);
    let _ = trade;
}

#[test]
fn full_shard_asks_for_a_new_one_and_cycles_are_explicit() {
    let shards = vec![shard("a", 1, 10), shard("b", 1, 10)];
    assert!(matches!(route_market(&shards, 1, 1_000), Route::Spawn));
    let shards = vec![shard("a", 0, 10)];
    assert_eq!(route_market(&shards, 2, 1_000), Route::Use("a".into()));
    assert!(check_cycles(500, 400, 200).unwrap_err().contains("insufficient cycles"));
    assert!(check_cycles(700, 400, 200).is_ok());
}

#[test]
fn migration_is_monotonic() {
    assert_eq!(migrate(0).0, 2);
    assert_eq!(migrate(1).0, 2);
    assert_eq!(migrate(2).0, 2);
    assert_eq!(migrate(9).0, 9);
}

#[test]
fn search_index_pages_without_returning_the_whole_set() {
    let rows: Vec<Summary> = (0..5)
        .map(|index| Summary {
            slug: format!("m{index}"),
            question: format!("question {index}"),
            topic: "Tech".into(),
            kind: "BINARY".into(),
            probability: 0.4,
            volume: 10.0,
            close_at_ms: 1_000_000,
            resolution: None,
            creator: "ada".into(),
            shard: "s".into(),
        })
        .collect();
    let (first, next) = page(&rows, &Query { now_ms: 0, ..Query::default() }, 0, 2);
    assert_eq!(first.len(), 2);
    assert_eq!(next, Some(2));
    let (last, done) = page(&rows, &Query::default(), 4, 2);
    assert_eq!(last.len(), 1);
    assert!(done.is_none());
}
