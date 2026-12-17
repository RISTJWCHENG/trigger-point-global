//! Pricing and settlement for independent outcomes and scalar markets.
//! Amounts stay on `f64` so they match the rest of the desk. A share pays at most 1 TP.

/// YES and NO of one independent submarket. They sum to 1. Other submarkets are not constrained.
pub fn independent_prices(yes: f64) -> Result<(f64, f64), String> {
    if !yes.is_finite() || !(0.0..=1.0).contains(&yes) {
        return Err("an independent price must be between 0 and 1".into());
    }
    Ok((yes, 1.0 - yes))
}

/// Long payout per share, clamped to the settlement range. Short is the complement.
pub fn scalar_long_payout(value: f64, low: f64, high: f64) -> Result<f64, String> {
    if !value.is_finite() || !low.is_finite() || !high.is_finite() || !(high > low) {
        return Err("scalar bounds must be finite and the high bound must be above the low bound".into());
    }
    Ok(((value - low) / (high - low)).clamp(0.0, 1.0))
}

pub fn scalar_short_payout(value: f64, low: f64, high: f64) -> Result<f64, String> {
    Ok(1.0 - scalar_long_payout(value, low, high)?)
}

/// Pays 1 TP per winning YES or NO share on each submarket. Does not mint: the caller still
/// has to fund the credits from that submarket's pot.
pub fn independent_payout(yes_shares: f64, no_shares: f64, yes_won: bool) -> Result<(f64, f64), String> {
    if !yes_shares.is_finite() || !no_shares.is_finite() || yes_shares < 0.0 || no_shares < 0.0 {
        return Err("share counts must be finite and non-negative".into());
    }
    if yes_won {
        Ok((yes_shares, 0.0))
    } else {
        Ok((0.0, no_shares))
    }
}
