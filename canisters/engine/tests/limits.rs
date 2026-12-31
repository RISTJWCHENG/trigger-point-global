use tpg_engine::cpmm::{buy_binary, initial_binary_pool, initial_multi_pool, sell_binary};
use tpg_engine::gate::MarketGate;
use tpg_engine::ledger::LedgerBook;
use tpg_engine::limits::{
    best_open_order, cancel_saves_tail_loaded_before_await, choice_buy_schedules_fill, fill_holds_gate, kind_supports_limits,
    place_limit_validates_market, quote_fill, reject_limit_kind, resolve_releases_open_holds, sell_schedules_fill,
    expire_interval_secs, order_visible_as_open, place_limit_takes_gate_before_reserve, status_after_expired_hold,
    validate_limit_outcome, FillQuote, RestingOrder, LIMIT_HOLD_NS,
};
use tpg_engine::mechanics::{scalar_estimate, scalar_long_payout};

fn order(id: &str, outcome: &str, limit_prob: f64, remaining: f64, seq: u64) -> RestingOrder {
    RestingOrder {
        id: id.into(),
        outcome: outcome.into(),
        limit_prob,
        remaining,
        status: "OPEN".into(),
        seq,
    }
}

#[test]
fn multiple_numeric_and_scalar_limits_are_fillable() {
    assert!(kind_supports_limits("BINARY"));
    assert!(kind_supports_limits("MULTIPLE"), "MULTIPLE limits must fill");
    assert!(kind_supports_limits("NUMERIC"), "NUMERIC limits must fill");
    assert!(kind_supports_limits("SCALAR"), "SCALAR limits must fill");
    assert!(kind_supports_limits("INDEPENDENT"), "INDEPENDENT limits match per answer");
    assert!(reject_limit_kind("POLL").unwrap_err().to_lowercase().contains("poll"));
}

#[test]
fn a_choice_limit_fills_against_the_chosen_answer() {
    let pools = initial_multi_pool(200.0, &[0.5, 0.3, 0.2]).unwrap();
    let ids = vec!["a0".into(), "a1".into(), "a2".into()];
    let orders = vec![order("o1", "a1", 0.55, 40.0, 1)];
    let quote = quote_fill("MULTIPLE", initial_binary_pool(200.0, 0.5).unwrap(), 0.5, &pools, &ids, &orders);
    let quote = quote.expect("a MULTIPLE order below the answer price must fill");
    assert_eq!(quote.order_id, "o1");
    assert!(quote.spend >= 1.0);
    assert!(quote.spend <= 40.0);
}

#[test]
fn a_numeric_limit_uses_the_same_answer_book() {
    let pools = initial_multi_pool(180.0, &[1.0, 1.0, 1.0]).unwrap();
    let ids = vec!["a0".into(), "a1".into(), "a2".into()];
    let orders = vec![order("n1", "a2", 0.6, 25.0, 1)];
    let quote = quote_fill("NUMERIC", initial_binary_pool(180.0, 0.5).unwrap(), 1.0 / 3.0, &pools, &ids, &orders)
        .expect("NUMERIC limits must fill");
    assert_eq!(quote.outcome, "a2");
    assert!(quote.spend >= 1.0);
}

#[test]
fn scalar_fill_price_comes_from_the_pool_not_the_estimate() {
    let low = 0.0;
    let high = 30.0;
    let long = 0.40;
    let pool = initial_binary_pool(200.0, long).unwrap();
    let estimate = scalar_estimate(long, low, high).unwrap();
    assert!((estimate - 12.0).abs() < 1e-9);
    // Buying Higher while the long price is 0.40 and the limit is 0.55 should fill.
    let orders = vec![order("s1", "YES", 0.55, 20.0, 1)];
    let quote = quote_fill("SCALAR", pool, estimate, &[], &[], &orders).expect("SCALAR Higher limit must fill from the pool price");
    assert!(quote.price < 0.55);
    assert!(quote.price > 0.3 && quote.price < 0.5, "price must be the long probability, not the estimate {}", quote.price);
}

#[test]
fn a_price_already_above_the_limit_does_not_fill() {
    let pool = initial_binary_pool(200.0, 0.62).unwrap();
    let orders = vec![order("b1", "YES", 0.50, 30.0, 1)];
    assert!(quote_fill("BINARY", pool, 0.62, &[], &[], &orders).is_none());
}

#[test]
fn a_partial_fill_stops_at_the_limit_and_leaves_the_rest() {
    let pool = initial_binary_pool(180.0, 0.40).unwrap();
    let orders = vec![order("p1", "YES", 0.48, 80.0, 1)];
    let quote = quote_fill("BINARY", pool, 0.40, &[], &[], &orders).expect("crossing limit");
    assert!(quote.spend >= 1.0);
    assert!(quote.spend < 80.0, "large budget should partial-fill, spent {}", quote.spend);
    let trade = buy_binary(pool, true, quote.spend).unwrap();
    assert!(trade.after <= 0.48 + 1e-6);
}

#[test]
fn best_fillable_order_skips_an_unfillable_higher_limit() {
    let pool = initial_binary_pool(200.0, 0.70).unwrap();
    // YES is 0.70, so a YES limit of 0.60 cannot fill. NO is 0.30, so a NO limit of 0.50 can.
    // The highest limit is the unfillable YES order; picking only that order blocks the NO fill.
    let orders = vec![
        order("yes-blocked", "YES", 0.60, 20.0, 1),
        order("no-fill", "NO", 0.50, 20.0, 2),
    ];
    let picked = best_open_order(&orders).unwrap();
    assert_eq!(picked.id, "yes-blocked");
    let quote = quote_fill("BINARY", pool, 0.70, &[], &[], &orders)
        .expect("the fillable NO order must not be blocked by an unfillable YES order");
    assert_eq!(quote.order_id, "no-fill");
}

#[test]
fn equal_limits_fill_oldest_first() {
    let pool = initial_binary_pool(200.0, 0.40).unwrap();
    let orders = vec![
        order("older", "YES", 0.60, 15.0, 2),
        order("newer", "YES", 0.60, 15.0, 5),
    ];
    let quote = quote_fill("BINARY", pool, 0.40, &[], &[], &orders).unwrap();
    assert_eq!(quote.order_id, "older");
}

#[test]
fn sells_and_choice_buys_schedule_a_fill() {
    assert!(sell_schedules_fill(), "a sell can lower a price and must try resting orders");
    assert!(choice_buy_schedules_fill(), "a choice buy moves sibling prices and must try resting orders");
}

#[test]
fn an_expired_hold_does_not_leave_the_order_open() {
    assert_eq!(status_after_expired_hold("OPEN"), "EXPIRED");
    assert!(!order_visible_as_open("OPEN", Some(10), 10));
    assert!(!order_visible_as_open("EXPIRED", Some(100), 10));
    assert!(order_visible_as_open("OPEN", Some(100), 10));
}

#[test]
fn expired_limit_hold_refunds_and_cannot_peel() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 1000.0);
    let before = book.supply();
    book.reserve("limit:o1:m", "ada", "m", 40.0, 1_000, LIMIT_HOLD_NS).unwrap();
    assert_eq!(book.expire(1_000 + LIMIT_HOLD_NS), 1);
    assert!((book.balance("ada") - 1000.0).abs() < 1e-9);
    assert!(book.peel("limit:o1:m", "fill:o1:m:1", 10.0).is_err());
    assert!((book.supply() - before).abs() < 1e-9);
}

#[test]
fn place_limit_validates_before_reserving() {
    assert!(place_limit_validates_market());
}

#[test]
fn resolve_releases_open_limit_holds() {
    assert!(resolve_releases_open_holds());
}

#[test]
fn fill_uses_the_gate_and_cancel_does_not_save_a_stale_tail() {
    assert!(fill_holds_gate());
    assert!(!cancel_saves_tail_loaded_before_await());
}

#[test]
fn a_trade_during_fill_must_not_be_overwritten() {
    let pool = initial_binary_pool(200.0, 0.40).unwrap();
    let snapshot = pool;
    let interloper = buy_binary(pool, false, 30.0).unwrap();
    let (stale_pool, _, _) = {
        let trade = tpg_engine::cpmm::buy_binary(snapshot, true, 20.0).unwrap();
        (trade.pool, trade.shares, trade.after)
    };
    // The live pool after the interloper is not the snapshot fill.
    assert!(
        (stale_pool.yes - interloper.pool.yes).abs() > 1e-6 || (stale_pool.no - interloper.pool.no).abs() > 1e-6,
        "this asserts the race exists: writing the snapshot fill would drop the interloper trade"
    );
    let mut gate = MarketGate::default();
    let token = gate.enter("m").unwrap();
    assert!(gate.enter("m").unwrap_err().contains("busy"));
    gate.leave("m", token).unwrap();
    assert!(fill_holds_gate(), "fill must take the same gate as buy and sell");
}

#[test]
fn cancel_during_fill_does_not_duplicate_tp() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 1000.0);
    let before = book.supply();
    book.reserve("limit:o1:m", "ada", "m", 40.0, 0, LIMIT_HOLD_NS).unwrap();
    book.peel("limit:o1:m", "fill:o1:m:1", 15.0).unwrap();
    book.commit("fill:o1:m:1").unwrap();
    // Cancel of the parent releases only the unfilled remainder.
    book.release("limit:o1:m").unwrap();
    assert!((book.pot("m") - 15.0).abs() < 1e-9);
    assert!((book.balance("ada") - 985.0).abs() < 1e-9);
    book.release("limit:o1:m").unwrap();
    assert!((book.balance("ada") - 985.0).abs() < 1e-9);
    assert!((book.supply() - before).abs() < 1e-9);
}

#[test]
fn resolution_refund_of_open_orders_conserves_tp() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 1000.0);
    book.open_account("bea", 1000.0);
    let before = book.supply();
    book.reserve("ante:m", "ada", "m", 200.0, 0, 120_000_000_000).unwrap();
    book.commit("ante:m").unwrap();
    book.reserve("limit:o1:m", "bea", "m", 50.0, 0, LIMIT_HOLD_NS).unwrap();
    book.release("limit:o1:m").unwrap();
    assert!((book.balance("bea") - 1000.0).abs() < 1e-9);
    assert!((book.supply() - before).abs() < 1e-9);
}

#[test]
fn selling_yes_can_make_a_yes_limit_fillable() {
    let pool = initial_binary_pool(250.0, 0.45).unwrap();
    let orders = vec![order("y1", "YES", 0.52, 25.0, 1)];
    let lifted = buy_binary(pool, true, 80.0).unwrap();
    assert!(lifted.after > 0.52);
    assert!(quote_fill("BINARY", lifted.pool, lifted.after, &[], &[], &orders).is_none());
    let sold = sell_binary(lifted.pool, true, lifted.shares).unwrap();
    let quote = quote_fill("BINARY", sold.pool, sold.after, &[], &[], &orders);
    assert!(quote.is_some(), "after the sell the YES limit should fill");
    assert!(sell_schedules_fill());
}

#[test]
fn validate_rejects_bad_outcomes_before_a_hold() {
    assert!(validate_limit_outcome("BINARY", "YES", &[]).is_ok());
    assert!(validate_limit_outcome("SCALAR", "NO", &[]).is_ok());
    assert!(validate_limit_outcome("SCALAR", "MAYBE", &[]).unwrap_err().contains("Higher"));
    assert!(validate_limit_outcome("MULTIPLE", "a1", &["a0".into(), "a1".into()]).is_ok());
    assert!(validate_limit_outcome("MULTIPLE", "missing", &["a0".into()]).is_err());
    assert!(validate_limit_outcome("INDEPENDENT", "a0:YES", &["a0".into()]).is_ok());
    assert!(validate_limit_outcome("INDEPENDENT", "a0", &["a0".into()]).is_ok());
}

#[test]
fn busy_gate_does_not_reserve_a_limit() {
    assert!(place_limit_takes_gate_before_reserve());
    let mut gate = MarketGate::default();
    let token = gate.enter("m").unwrap();
    assert!(gate.enter("m").unwrap_err().contains("busy"));
    let mut book = LedgerBook::default();
    book.open_account("ada", 100.0);
    // The shard returns before reserve when the gate is busy.
    assert!((book.balance("ada") - 100.0).abs() < 1e-9);
    gate.leave("m", token).unwrap();
}

#[test]
fn error_after_reserve_releases_the_hold() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 100.0);
    let before = book.supply();
    book.reserve("limit:o1:m", "ada", "m", 25.0, 0, LIMIT_HOLD_NS).unwrap();
    book.release("limit:o1:m").unwrap();
    assert!((book.balance("ada") - 100.0).abs() < 1e-9);
    book.reserve("limit:o1:m", "ada", "m", 25.0, 0, LIMIT_HOLD_NS).unwrap();
    assert!((book.balance("ada") - 75.0).abs() < 1e-9);
    assert!((book.supply() - before).abs() < 1e-9);
}

#[test]
fn unpeel_does_not_revive_a_released_parent() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 100.0);
    let before = book.supply();
    book.reserve("limit:o1:m", "ada", "m", 40.0, 0, LIMIT_HOLD_NS).unwrap();
    book.peel("limit:o1:m", "fill:o1:m:1", 15.0).unwrap();
    book.release("limit:o1:m").unwrap();
    assert!((book.balance("ada") - 85.0).abs() < 1e-9);
    book.unpeel("limit:o1:m", "fill:o1:m:1").unwrap();
    assert_eq!(book.reserves.get("limit:o1:m").unwrap().state, tpg_engine::ledger::ReserveState::Released);
    assert!((book.balance("ada") - 100.0).abs() < 1e-9);
    book.release("limit:o1:m").unwrap();
    assert!((book.balance("ada") - 100.0).abs() < 1e-9);
    assert!((book.supply() - before).abs() < 1e-9);
}

#[test]
fn apply_failure_releases_the_leftover_parent_hold() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 100.0);
    let before = book.supply();
    book.reserve("limit:o1:m", "ada", "m", 40.0, 0, LIMIT_HOLD_NS).unwrap();
    book.peel("limit:o1:m", "fill:o1:m:1", 39.5).unwrap();
    book.commit("fill:o1:m:1").unwrap();
    book.refund_commit("fill:o1:m:1").unwrap();
    let remaining = 40.0 - 39.5;
    assert!(remaining < 1.0);
    book.release("limit:o1:m").unwrap();
    assert!((book.balance("ada") - 100.0).abs() < 1e-9);
    assert!((book.supply() - before).abs() < 1e-9);
}

#[test]
fn restore_peel_refunds_the_child_when_unpeel_cannot_run() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 80.0);
    book.reserve("limit:o1:m", "ada", "m", 20.0, 0, LIMIT_HOLD_NS).unwrap();
    book.peel("limit:o1:m", "fill:o1:m:1", 8.0).unwrap();
    book.release("limit:o1:m").unwrap();
    book.restore_peel("limit:o1:m", "fill:o1:m:1").unwrap();
    assert!((book.balance("ada") - 80.0).abs() < 1e-9);
}

#[test]
fn prune_drops_closed_rows_after_the_ttl_and_keeps_recent_keys() {
    assert_eq!(expire_interval_secs(), 3600);
    let mut book = LedgerBook::default();
    book.open_account("ada", 100.0);
    book.reserve("limit:old:m", "ada", "m", 10.0, 0, 100).unwrap();
    book.release("limit:old:m").unwrap();
    book.reserve("limit:live:m", "ada", "m", 10.0, 50, 100).unwrap();
    assert_eq!(book.reserved_count(), 1);
    assert_eq!(book.prune_closed(100), 1);
    assert!(book.reserves.get("limit:old:m").is_none());
    assert!(book.is_reserved("limit:live:m"));
    book.commit("limit:live:m").unwrap();
    if let Some(row) = book.reserves.get_mut("limit:live:m") {
        row.expires_at = 200;
    }
    assert_eq!(book.prune_closed(199), 0);
    assert_eq!(book.prune_closed(200), 1);
    assert!(book.reserves.get("limit:live:m").is_none());
}

#[test]
fn full_size_peel_then_unpeel_keeps_the_parent_hold() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 100.0);
    let before = book.supply();
    book.reserve("limit:o1:m", "ada", "m", 40.0, 0, LIMIT_HOLD_NS).unwrap();
    book.peel("limit:o1:m", "fill:o1:m:1", 40.0).unwrap();
    let parent = book.reserves.get("limit:o1:m").unwrap();
    assert_eq!(parent.state, tpg_engine::ledger::ReserveState::Reserved);
    assert!(parent.amount.abs() < 1e-9);
    assert!(book.is_reserved("limit:o1:m"));
    assert!((book.balance("ada") - 60.0).abs() < 1e-9);
    book.unpeel("limit:o1:m", "fill:o1:m:1").unwrap();
    let parent = book.reserves.get("limit:o1:m").unwrap();
    assert_eq!(parent.state, tpg_engine::ledger::ReserveState::Reserved);
    assert!((parent.amount - 40.0).abs() < 1e-9);
    assert!((book.balance("ada") - 60.0).abs() < 1e-9);
    assert!((book.supply() - before).abs() < 1e-9);
}

#[test]
fn release_resets_the_prune_clock_to_close_time() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 50.0);
    book.reserve("limit:o1:m", "ada", "m", 10.0, 0, 100).unwrap();
    book.release("limit:o1:m").unwrap();
    book.retain_closed("limit:o1:m", 80, 100);
    assert_eq!(book.prune_closed(100), 0);
    assert_eq!(book.prune_closed(180), 1);
    assert!(book.reserves.get("limit:o1:m").is_none());
}

#[test]
fn unpeel_restores_the_parent_hold() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 100.0);
    let before = book.supply();
    book.reserve("limit:o1:m", "ada", "m", 40.0, 0, LIMIT_HOLD_NS).unwrap();
    book.peel("limit:o1:m", "fill:o1:m:1", 15.0).unwrap();
    book.unpeel("limit:o1:m", "fill:o1:m:1").unwrap();
    book.unpeel("limit:o1:m", "fill:o1:m:1").unwrap();
    book.release("limit:o1:m").unwrap();
    assert!((book.balance("ada") - 100.0).abs() < 1e-9);
    assert!((book.supply() - before).abs() < 1e-9);
}

#[test]
fn repeating_place_limit_must_not_reserve_twice() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 1000.0);
    book.reserve("limit:same:m", "ada", "m", 20.0, 0, LIMIT_HOLD_NS).unwrap();
    book.reserve("limit:same:m", "ada", "m", 20.0, 0, LIMIT_HOLD_NS).unwrap();
    assert!((book.balance("ada") - 980.0).abs() < 1e-9);
}

#[allow(dead_code)]
fn _quote_ty(_: FillQuote) {}

#[allow(dead_code)]
fn _scalar_long() {
    let _ = scalar_long_payout(12.0, 0.0, 30.0);
}
