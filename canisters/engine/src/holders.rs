/// Distinct accounts that still hold shares. A zero balance is not a holder,
/// and one account with two answers counts once.
pub fn count_holders<T: Eq>(rows: impl IntoIterator<Item = (T, f64)>) -> u32 {
    let mut seen: Vec<T> = Vec::new();
    for (id, amount) in rows {
        if amount.abs() <= 1e-9 {
            continue;
        }
        if seen.iter().any(|kept| kept == &id) {
            continue;
        }
        seen.push(id);
    }
    seen.len() as u32
}

#[cfg(test)]
mod tests {
    use super::count_holders;

    #[test]
    fn one_holder_with_two_answers_counts_once() {
        assert_eq!(count_holders([("ada", 10.0), ("ada", 4.0), ("bea", 0.0)]), 1);
    }

    #[test]
    fn a_closed_position_is_not_a_holder() {
        assert_eq!(count_holders([("ada", 0.0), ("bea", 1e-12)]), 0);
        assert_eq!(count_holders([("ada", 2.0), ("bea", 3.0)]), 2);
    }
}
