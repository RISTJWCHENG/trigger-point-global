use tpg_engine::book::{match_records, matched_collateral, plan_binary_take, plan_spend, BookOrder, BookStep};
use tpg_engine::cpmm::{binary_probability, initial_binary_pool};
use tpg_engine::ledger::LedgerBook;
use tpg_engine::limits::{quote_fill_with_probs, RestingOrder};
use tpg_engine::mechanics::initial_independent_pool;
use tpg_engine::trading::TradingBook;

fn order(id: &str, user: &str, outcome: &str, limit: f64, remaining: f64, seq: u64) -> BookOrder {
    BookOrder { id: id.into(), user: user.into(), outcome: outcome.into(), limit_prob: limit, remaining, seq }
}

#[test]
fn crossing_limits_match_at_the_maker_price() {
    let pool = initial_binary_pool(200.0, 0.50).unwrap();
    let makers = vec![order("m1", "bea", "NO", 0.45, 9.0, 1)];
    let plan = plan_binary_take(pool, true, 20.0, None, "ada", &makers).unwrap();
    assert!(plan.matches.is_empty());
    assert!(plan.pool_spend > 19.0);

    let makers = vec![order("m2", "bea", "NO", 0.55, 11.0, 1)];
    let plan = plan_binary_take(pool, true, 9.0, None, "ada", &makers).unwrap();
    assert_eq!(plan.matches.len(), 1);
    assert!((plan.matches[0].taker_amount - 9.0).abs() < 1e-6);
    assert!((plan.matches[0].shares - 20.0).abs() < 1e-6);
    assert!((plan.matches[0].maker_amount - 11.0).abs() < 1e-6);
    assert!((matched_collateral(&plan) - 20.0).abs() < 1e-6);
    assert!(plan.pool_spend < 1e-6);
}

#[test]
fn partial_maker_fill_leaves_the_rest_of_the_hold() {
    let pool = initial_binary_pool(200.0, 0.60).unwrap();
    let makers = vec![order("m1", "bea", "NO", 0.50, 20.0, 1)];
    let plan = plan_binary_take(pool, true, 5.0, None, "ada", &makers).unwrap();
    assert_eq!(plan.matches.len(), 1);
    assert!(plan.matches[0].maker_amount < 20.0);
    assert!((plan.matches[0].taker_amount + plan.matches[0].maker_amount - plan.matches[0].shares).abs() < 1e-6);
}

#[test]
fn best_price_then_oldest_maker_fills_first() {
    let pool = initial_binary_pool(200.0, 0.70).unwrap();
    let makers = vec![
        order("worse", "bea", "NO", 0.40, 10.0, 1),
        order("newer", "cy", "NO", 0.50, 10.0, 3),
        order("older", "dee", "NO", 0.50, 10.0, 2),
    ];
    let plan = plan_binary_take(pool, true, 5.0, None, "ada", &makers).unwrap();
    assert_eq!(plan.matches[0].maker_id, "older");
}

#[test]
fn maker_better_than_pool_then_pool_takes_the_rest() {
    let pool = initial_binary_pool(200.0, 0.55).unwrap();
    let makers = vec![order("m1", "bea", "NO", 0.50, 5.0, 1)];
    let plan = plan_binary_take(pool, true, 40.0, None, "ada", &makers).unwrap();
    assert_eq!(plan.matches.len(), 1);
    assert!(plan.pool_spend > 1.0);
    assert!(binary_probability(plan.pool) > 0.55);
    let paid: f64 = plan.matches.iter().map(|fill| fill.taker_amount).sum::<f64>() + plan.pool_spend;
    assert!((paid - 40.0).abs() < 1e-4);
    assert!(matches!(plan.steps.first(), Some(BookStep::Match(_))));
    assert!(plan.steps.iter().any(|step| matches!(step, BookStep::Pool { .. })));
}

#[test]
fn taker_limit_stops_before_a_worse_maker_and_the_pool() {
    let pool = initial_binary_pool(200.0, 0.40).unwrap();
    let makers = vec![order("m1", "bea", "NO", 0.40, 20.0, 1)];
    let plan = plan_binary_take(pool, true, 120.0, Some(0.50), "ada", &makers).unwrap();
    assert!(plan.matches.is_empty());
    assert!(plan.pool_spend >= 1.0);
    assert!(binary_probability(plan.pool) <= 0.50 + 1e-6);
    assert!(plan.pool_spend < 120.0);
}

#[test]
fn a_users_own_opposing_order_does_not_match() {
    let pool = initial_binary_pool(200.0, 0.60).unwrap();
    let makers = vec![order("mine", "ada", "NO", 0.55, 11.0, 1)];
    let plan = plan_binary_take(pool, true, 9.0, None, "ada", &makers).unwrap();
    assert!(plan.matches.is_empty());
    assert!(plan.pool_spend > 1.0);
}

#[test]
fn matched_pairs_are_fully_collateralized() {
    let pool = initial_binary_pool(180.0, 0.48).unwrap();
    let makers = vec![
        order("a", "bea", "NO", 0.60, 12.0, 1),
        order("b", "cy", "NO", 0.58, 8.0, 2),
    ];
    let plan = plan_binary_take(pool, true, 25.0, Some(0.70), "ada", &makers).unwrap();
    for fill in &plan.matches {
        assert!((fill.taker_amount + fill.maker_amount - fill.shares).abs() < 1e-6);
    }
    let yes_shares: f64 = plan.matches.iter().map(|fill| fill.shares).sum();
    assert!((matched_collateral(&plan) - yes_shares).abs() < 1e-6);
}

#[test]
fn a_market_order_still_reaches_a_maker_when_the_pool_step_is_under_one_tp() {
    let pool = initial_binary_pool(400.0, 0.50).unwrap();
    // NO at 0.49 offers YES at 0.51, just above the 0.50 pool. Reaching it costs well under 1 TP.
    let makers = vec![order("near", "bea", "NO", 0.49, 20.0, 1)];
    let plan = plan_binary_take(pool, true, 12.0, None, "ada", &makers).unwrap();
    assert!(!plan.matches.is_empty(), "the nearby maker must still fill");
    assert!(plan.pool_spend < 12.0);
    assert!((plan_spend(&plan) - 12.0).abs() < 1e-3);
}

#[test]
fn interleaved_steps_move_the_pool_between_makers() {
    let pool = initial_binary_pool(200.0, 0.50).unwrap();
    let makers = vec![
        order("cheap", "bea", "NO", 0.55, 4.0, 1),
        order("later", "cy", "NO", 0.42, 8.0, 2),
    ];
    let plan = plan_binary_take(pool, true, 30.0, None, "ada", &makers).unwrap();
    let kinds: Vec<&str> = plan.steps.iter().map(|step| match step {
        BookStep::Match(_) => "match",
        BookStep::Pool { .. } => "pool",
    }).collect();
    assert!(kinds.windows(2).any(|pair| pair == ["match", "pool"] || pair == ["pool", "match"]));
    let mut replay = pool;
    for step in &plan.steps {
        if let BookStep::Pool { pool, .. } = step {
            replay = *pool;
        }
    }
    assert!((binary_probability(replay) - binary_probability(plan.pool)).abs() < 1e-9);
}

#[test]
fn a_book_match_records_the_taker_on_every_kind() {
    let pool = initial_binary_pool(200.0, 0.60).unwrap();
    let makers = vec![order("m1", "bea", "NO", 0.55, 11.0, 1)];
    let plan = plan_binary_take(pool, true, 9.0, None, "ada", &makers).unwrap();
    let fill = &plan.matches[0];
    for (taker_side, maker_side) in [("YES", "NO"), ("YES", "NO"), ("a0:YES", "a0:NO")] {
        let (taker, maker) = match_records("ada", taker_side, "bea", maker_side, fill);
        assert_eq!(taker.user, "ada");
        assert_eq!(maker.user, "bea");
        assert!((taker.shares - maker.shares).abs() < 1e-9);
        assert!(taker.shares > 0.0);
        assert!((taker.invested - fill.taker_amount).abs() < 1e-9);
    }
}

#[test]
fn independent_limits_quote_against_that_answer_pool() {
    let pool = initial_independent_pool(100.0, 0.40).unwrap();
    let orders = vec![RestingOrder {
        id: "o1".into(),
        outcome: "a0:YES".into(),
        limit_prob: 0.70,
        remaining: 20.0,
        status: "OPEN".into(),
        seq: 1,
    }];
    let quote = quote_fill_with_probs("INDEPENDENT", pool, 0.40, &[100.0], &[0.40], &["a0".into()], &orders)
        .expect("an independent YES limit above the answer price must fill");
    assert_eq!(quote.order_id, "o1");
    assert!(quote.spend >= 1.0);
}

#[test]
fn resting_take_peels_only_the_spent_slice_and_can_match_again() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 1000.0);
    book.open_account("bea", 1000.0);
    book.reserve("limit:taker:m", "ada", "m", 40.0, 0, 1_000).unwrap();
    book.reserve("limit:maker:m", "bea", "m", 11.0, 0, 1_000).unwrap();
    let supply = book.supply();
    book.peel("limit:maker:m", "match:maker:m:1:1:0", 11.0).unwrap();
    book.commit("match:maker:m:1:1:0").unwrap();
    book.peel("limit:taker:m", "take:taker:m:1:0", 9.0).unwrap();
    book.commit("take:taker:m:1:0").unwrap();
    assert!((book.reserves.get("limit:taker:m").unwrap().amount - 31.0).abs() < 1e-9);
    book.peel("limit:taker:m", "take:taker:m:2:0", 5.0).unwrap();
    book.commit("take:taker:m:2:0").unwrap();
    assert!((book.pot("m") - 25.0).abs() < 1e-9);
    assert!((book.supply() - supply).abs() < 1e-6);
    assert!((book.balance("ada") - 960.0).abs() < 1e-9);
}

#[test]
fn unspent_buy_refund_leaves_other_traders_alone() {
    let mut book = TradingBook::default();
    book.deposit("ada", 100.0).unwrap();
    book.deposit("bea", 80.0).unwrap();
    book.fund_buy("ada", "m1", 40.0).unwrap();
    book.fund_buy("bea", "m2", 20.0).unwrap();
    book.refund_buy("ada", "m1", 15.0).unwrap();
    assert!((book.balance("ada") - 75.0).abs() < 1e-9);
    assert!((book.balance("bea") - 60.0).abs() < 1e-9);
    assert!((book.escrow_of("m1") - 25.0).abs() < 1e-9);
    assert!((book.escrow_of("m2") - 20.0).abs() < 1e-9);
    assert!((book.custody_identity() - book.custody).abs() < 1e-9);
}

#[test]
fn partial_charge_refund_returns_only_the_unspent_slice() {
    let mut book = LedgerBook::default();
    book.open_account("ada", 1000.0);
    book.charge("buy:1", "ada", "m", 40.0).unwrap();
    book.refund_commit_amount("buy:1", 12.0).unwrap();
    assert!((book.balance("ada") - 972.0).abs() < 1e-9);
    assert!((book.pot("m") - 28.0).abs() < 1e-9);
    assert!((book.reserves.get("buy:1").unwrap().amount - 28.0).abs() < 1e-9);
}
