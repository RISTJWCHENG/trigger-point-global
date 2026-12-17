use tpg_engine::mechanics::{independent_payout, independent_prices, scalar_long_payout, scalar_short_payout};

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
