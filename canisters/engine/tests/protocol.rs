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
            liquidity: 200.0,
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

#[test]
fn a_second_spawn_cannot_start_while_the_first_lease_is_open() {
    use tpg_engine::route::SpawnLock;
    let mut lock = SpawnLock::default();
    lock.try_begin(1_000, 5_000).unwrap();
    let err = lock.try_begin(1_500, 5_000).unwrap_err();
    assert!(err.contains("already in progress"));
    assert!(lock.try_begin(5_999, 5_000).unwrap_err().contains("already in progress"));
    lock.end();
    lock.try_begin(6_000, 5_000).unwrap();
    // A trap that never calls end still expires, so the router is not stuck.
    assert!(lock.try_begin(10_999, 100).is_err());
    lock.try_begin(11_000, 100).unwrap();
}

#[test]
fn creating_a_market_debits_the_ante_and_resolution_pays_the_pot() {
    use tpg_engine::cpmm::{buy_binary, initial_binary_pool};
    use tpg_engine::settle::{settle, Holding};
    let mut book = LedgerBook::default();
    book.open_account("ada", 1000.0);
    let before = book.supply();
    book.reserve("ante:m", "ada", "m", 200.0, 0, 60_000).unwrap();
    book.commit("ante:m").unwrap();
    assert!((book.balance("ada") - 800.0).abs() < 1e-9);
    assert!((book.pot("m") - 200.0).abs() < 1e-9);
    book.reserve("buy:1", "ada", "m", 50.0, 0, 60_000).unwrap();
    book.commit("buy:1").unwrap();
    let pool = initial_binary_pool(200.0, 0.46).unwrap();
    let trade = buy_binary(pool, true, 50.0).unwrap();
    let credits = settle(
        book.pot("m"),
        "ada",
        &[Holding { user: "ada".into(), side: "YES".into(), shares: trade.shares, invested: 50.0 }],
        "YES",
        1.0,
        "",
    )
    .unwrap();
    let paid: f64 = credits.iter().map(|credit| credit.amount).sum();
    assert!((paid - book.pot("m")).abs() < 1e-6);
    let trader = credits.iter().find(|credit| credit.role == "trader").unwrap();
    assert!((trader.amount - trade.shares).abs() < 1e-6);
    for credit in &credits {
        book.credit_from_pot("m", &credit.user, credit.amount).unwrap();
    }
    assert!(book.pot("m").abs() < 1e-6);
    assert!((book.supply() - before).abs() < 1e-4);
}

#[test]
fn cancel_refunds_invested_cash_and_a_partial_limit_does_not_mint() {
    use tpg_engine::settle::{settle, Holding};
    let credits = settle(
        250.0,
        "ada",
        &[Holding { user: "bea".into(), side: "NO".into(), shares: 20.0, invested: 40.0 }],
        "CANCEL",
        0.5,
        "",
    )
    .unwrap();
    assert!((credits.iter().map(|credit| credit.amount).sum::<f64>() - 250.0).abs() < 1e-6);
    assert!((credits.iter().find(|credit| credit.user == "bea").unwrap().amount - 40.0).abs() < 1e-9);

    let mut book = LedgerBook::default();
    book.open_account("bea", 100.0);
    let before = book.supply();
    book.reserve("limit:1", "bea", "m", 80.0, 0, 9_000).unwrap();
    book.peel("limit:1", "fill:1", 30.0).unwrap();
    book.peel("limit:1", "fill:1", 30.0).unwrap();
    book.commit("fill:1").unwrap();
    assert!((book.pot("m") - 30.0).abs() < 1e-9);
    book.release("limit:1").unwrap();
    assert!((book.balance("bea") - 70.0).abs() < 1e-6);
    assert!((book.supply() - before).abs() < 1e-6);
}

#[test]
fn display_names_replace_the_raw_principal() {
    use tpg_engine::name::{display_name, short_principal, valid_display_name};
    assert!(!valid_display_name("a"));
    assert!(!valid_display_name("has space"));
    assert!(valid_display_name("desk_1"));
    let principal = "vywlc-zkw44-hli6j-u6zv7-ldbcc-zlxpk-edyue-xay2e-gmtq7-ykzbq-oqe";
    assert_eq!(display_name(None, principal), short_principal(principal));
    assert!(!display_name(None, principal).contains(principal));
    assert_eq!(display_name(Some("desk_1"), principal), "desk_1");
    assert!(tpg_engine::name::valid_public_name("Ada Lovelace"));
    assert!(!tpg_engine::name::valid_public_name("a"));
    assert_eq!(display_name(Some("TriggerPointGlobal"), principal), "TriggerPointGlobal");
}

/// Handles are a new ledger map (memory id 5). The balance book stays schema 2
/// on memory id 0, so an upgrade must not rewrite existing stable balances.
#[test]
fn cycles_notice_fires_before_the_floor() {
    use tpg_engine::route::{cycles_notice, CYCLES_FLOOR, CYCLES_WARN};
    assert!(cycles_notice("router", CYCLES_WARN).is_none());
    assert!(cycles_notice("market_shard", CYCLES_WARN - 1).unwrap().contains("under 2T"));
    assert!(cycles_notice("ledger_shard", CYCLES_FLOOR - 1).unwrap().contains("under 1T"));
}

#[test]
fn handle_map_does_not_rewrite_the_balance_book() {
    use tpg_engine::migrate::migrate;
    let (version, steps) = migrate(2);
    assert_eq!(version, 2);
    assert!(steps.is_empty());
    // Memory ids already used by the ledger: 0 book, 1 allowed markets, 2 router,
    // 3 bonus day, 4 display names. 5 is the new handle map and must stay free of those.
    let used = [0u8, 1, 2, 3, 4];
    let handles = 5u8;
    assert!(!used.contains(&handles));
}

#[test]
fn command_bar_filters_narrow_the_index() {
    let row = Summary {
        slug: "gta".into(),
        question: "Will the film open in October?".into(),
        topic: "Culture".into(),
        kind: "NUMERIC".into(),
        probability: 0.39,
        volume: 120.0,
        liquidity: 180.0,
        close_at_ms: 5_000,
        resolution: None,
        creator: "desk".into(),
        shard: "s".into(),
    };
    let rows = vec![row];
    let mut query = Query { now_ms: 1_000, topics: "culture".into(), kinds: "numeric".into(), prob_min: Some(0.3), prob_max: Some(0.5), volume_min: Some(100.0), liquidity_min: Some(100.0), closing_ms: Some(10_000), creator: "desk".into(), text: "october".into(), ..Query::default() };
    assert_eq!(page(&rows, &query, 0, 20).0.len(), 1);
    query.statuses = "resolved".into();
    assert!(page(&rows, &query, 0, 20).0.is_empty());
}
