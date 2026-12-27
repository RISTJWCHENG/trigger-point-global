//! Pricing and settlement for independent outcomes and scalar markets.
//! Amounts stay on `f64` so they match the rest of the desk. A share pays at most 1 TP.

use crate::cpmm::{binary_probability, initial_binary_pool, Pool};

/// Independent submarkets keep weight 0.5 so the NO reserve reconstructs from YES and the price.
pub const INDEPENDENT_P: f64 = 0.5;

/// YES and NO of one independent submarket. They sum to 1. Other submarkets are not constrained.
pub fn independent_prices(yes: f64) -> Result<(f64, f64), String> {
    if !yes.is_finite() || !(0.0..=1.0).contains(&yes) {
        return Err("an independent price must be between 0 and 1".into());
    }
    Ok((yes, 1.0 - yes))
}

pub fn independent_no_reserve(yes_reserve: f64, yes_prob: f64) -> Result<f64, String> {
    if !(yes_reserve > 0.0) || !yes_reserve.is_finite() {
        return Err("independent pool is not open".into());
    }
    let (yes, _) = independent_prices(yes_prob.clamp(1e-9, 1.0 - 1e-9))?;
    Ok(yes_reserve * yes / (1.0 - yes))
}

pub fn independent_pool(yes_reserve: f64, yes_prob: f64) -> Result<Pool, String> {
    Ok(Pool {
        yes: yes_reserve,
        no: independent_no_reserve(yes_reserve, yes_prob)?,
        p: INDEPENDENT_P,
    })
}

/// Opens one binary submarket at `yes_prob`. Equal starting reserves would force the price to 0.5,
/// so the NO reserve is set from the requested price.
pub fn initial_independent_pool(ante: f64, yes_prob: f64) -> Result<Pool, String> {
    let opened = initial_binary_pool(ante, yes_prob)?;
    let price = binary_probability(opened);
    independent_pool(ante, price)
}

pub fn scalar_estimate(long_prob: f64, low: f64, high: f64) -> Result<f64, String> {
    if !long_prob.is_finite() || !low.is_finite() || !high.is_finite() || !(high > low) {
        return Err("scalar bounds must be finite and the high bound must be above the low bound".into());
    }
    Ok(low + long_prob.clamp(0.0, 1.0) * (high - low))
}

pub fn parse_independent_side(raw: &str) -> Result<(String, bool), String> {
    if let Some((id, side)) = raw.rsplit_once(':') {
        if side == "YES" {
            return Ok((id.to_string(), true));
        }
        if side == "NO" {
            return Ok((id.to_string(), false));
        }
    }
    if raw.is_empty() {
        return Err("Choose an answer".into());
    }
    Ok((raw.to_string(), true))
}

pub const SCALAR_LOW_ID: &str = "bound-low";
pub const SCALAR_HIGH_ID: &str = "bound-high";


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
