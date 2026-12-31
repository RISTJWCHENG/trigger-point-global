use tpg_engine::book::{matched_collateral, plan_binary_take, BookOrder};
use tpg_engine::cpmm::{binary_probability, initial_binary_pool};

fn order(id: &str, user: &str, outcome: &str, limit: f64, remaining: f64, seq: u64) -> BookOrder {
    BookOrder { id: id.into(), user: user.into(), outcome: outcome.into(), limit_prob: limit, remaining, seq }
}

#[test]
fn crossing_limits_match_at_the_maker_price() {
    let pool = initial_binary_pool(200.0, 0.50).unwrap();
    let makers = vec![order("m1", "bea", "NO", 0.45, 9.0, 1)];
    // NO at 0.45 offers YES at 0.55, worse than the 0.50 pool, so a YES market buy uses the pool.
    let plan = plan_binary_take(pool, true, 20.0, None, "ada", &makers).unwrap();
    assert!(plan.matches.is_empty());
    assert!(plan.pool_spend > 19.0);

    let makers = vec![order("m2", "bea", "NO", 0.55, 11.0, 1)];
    // NO at 0.55 offers YES at 0.45, better than the pool.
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
}

#[test]
fn taker_limit_stops_before_a_worse_maker_and_the_pool() {
    let pool = initial_binary_pool(200.0, 0.40).unwrap();
    let makers = vec![order("m1", "bea", "NO", 0.40, 20.0, 1)];
    // Maker YES ask is 0.60, above the taker's 0.50 limit. Pool is already 0.40, so the limit can still buy from the pool.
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
