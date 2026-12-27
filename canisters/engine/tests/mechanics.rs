use tpg_engine::cpmm::{binary_probability, buy_binary, sell_binary};
use tpg_engine::mechanics::{
    independent_payout, independent_pool, independent_prices, initial_independent_pool, parse_independent_side,
    scalar_estimate, scalar_long_payout, scalar_short_payout,
};

#[test]
fn independent_prices_sum_to_one_inside_a_submarket_only() {
    let (yes, no) = independent_prices(0.95).unwrap();
    assert!((yes + no - 1.0).abs() < 1e-12);
    let others = [0.95_f64, 0.84, 0.76];
    let sum: f64 = others.iter().sum();
    assert!(sum > 1.0);
    assert!(independent_prices(1.2).is_err());
}

#[test]
fn independent_settlement_pays_the_winning_side_only() {
    let (yes_pay, no_pay) = independent_payout(100.0, 40.0, true).unwrap();
    assert_eq!(yes_pay, 100.0);
    assert_eq!(no_pay, 0.0);
    let (yes_pay, no_pay) = independent_payout(100.0, 40.0, false).unwrap();
    assert_eq!(yes_pay, 0.0);
    assert_eq!(no_pay, 40.0);
}

#[test]
fn scalar_linear_payout_is_clamped_to_the_range() {
    let long = scalar_long_payout(2.8, 0.0, 6.0).unwrap();
    assert!((long - (2.8 / 6.0)).abs() < 1e-12);
    assert!((scalar_short_payout(2.8, 0.0, 6.0).unwrap() + long - 1.0).abs() < 1e-12);
    assert_eq!(scalar_long_payout(-1.0, 0.0, 6.0).unwrap(), 0.0);
    assert_eq!(scalar_long_payout(7.0, 0.0, 6.0).unwrap(), 1.0);
    assert_eq!(scalar_long_payout(4.0, 0.0, 6.0).unwrap(), 4.0 / 6.0);
    assert!(scalar_long_payout(1.0, 6.0, 6.0).is_err());
}

#[test]
fn independent_subpool_opens_at_the_requested_price_and_round_trips() {
    let pool = initial_independent_pool(80.0, 0.4).unwrap();
    assert!((binary_probability(pool) - 0.4).abs() < 1e-6);
    let bought = buy_binary(pool, true, 20.0).unwrap();
    assert!(bought.after > 0.4);
    let rebuilt = independent_pool(bought.pool.yes, bought.after).unwrap();
    assert!((rebuilt.no - bought.pool.no).abs() < 1e-6);
    let sold = sell_binary(bought.pool, true, bought.shares).unwrap();
    assert!((sold.proceeds - 20.0).abs() < 1e-4);
    assert!((sold.after - 0.4).abs() < 1e-4);
}

#[test]
fn independent_side_defaults_to_yes() {
    assert_eq!(parse_independent_side("a1").unwrap(), ("a1".into(), true));
    assert_eq!(parse_independent_side("a1:NO").unwrap(), ("a1".into(), false));
}

#[test]
fn scalar_estimate_maps_the_long_price_onto_the_range() {
    assert!((scalar_estimate(0.5, 0.0, 6.0).unwrap() - 3.0).abs() < 1e-12);
}
