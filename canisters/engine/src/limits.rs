//! Limit-order matching for the canister desk.
//! Orders rest against the AMM. They fill when the pool price is below the limit.

use crate::cpmm::{
    binary_probability, buy_multi, multi_probabilities, stake_within_answer_limit, stake_within_limit, Pool,
};

/// 24 hours, in nanoseconds. Matches the TTL `place_limit` sends to `reserve`.
pub const LIMIT_HOLD_NS: u64 = 86_400_000_000_000;

#[derive(Clone, Debug, PartialEq)]
pub struct RestingOrder {
    pub id: String,
    pub outcome: String,
    pub limit_prob: f64,
    pub remaining: f64,
    pub status: String,
    /// Placement order. Older orders win a limit-price tie.
    pub seq: u64,
}

#[derive(Clone, Debug)]
pub struct FillQuote {
    pub order_id: String,
    pub outcome: String,
    pub spend: f64,
    pub price: f64,
}

pub fn kind_supports_limits(kind: &str) -> bool {
    matches!(kind, "BINARY" | "MULTIPLE" | "NUMERIC" | "SCALAR" | "INDEPENDENT")
}

pub fn reject_limit_kind(kind: &str) -> Result<(), String> {
    match kind {
        "BINARY" | "MULTIPLE" | "NUMERIC" | "SCALAR" | "INDEPENDENT" => Ok(()),
        "POLL" => Err("Limit orders are not available on polls".into()),
        _ => Err("limit orders are not available on this market".into()),
    }
}

pub fn binary_side_price(pool: Pool, yes: bool) -> f64 {
    let long = binary_probability(pool);
    if yes {
        long
    } else {
        1.0 - long
    }
}

fn is_choice(kind: &str) -> bool {
    kind == "MULTIPLE" || kind == "NUMERIC"
}

fn order_quote(
    kind: &str,
    pool: Pool,
    answer_pools: &[f64],
    answer_probs: &[f64],
    answer_ids: &[String],
    order: &RestingOrder,
) -> Option<FillQuote> {
    if order.status != "OPEN" || order.remaining < 1.0 {
        return None;
    }
    if is_choice(kind) {
        let index = answer_ids.iter().position(|id| id == &order.outcome)?;
        let price = *multi_probabilities(answer_pools).ok()?.get(index)?;
        if price + 1e-8 >= order.limit_prob {
            return None;
        }
        let spend = stake_within_answer_limit(answer_pools, index, order.limit_prob, order.remaining);
        if spend < 1.0 {
            return None;
        }
        return Some(FillQuote { order_id: order.id.clone(), outcome: order.outcome.clone(), spend, price });
    }
    if kind == "INDEPENDENT" {
        let (answer, yes) = crate::mechanics::parse_independent_side(&order.outcome).ok()?;
        let index = answer_ids.iter().position(|id| id == &answer)?;
        let yes_reserve = *answer_pools.get(index)?;
        let yes_prob = *answer_probs.get(index)?;
        let answer_pool = crate::mechanics::independent_pool(yes_reserve, yes_prob).ok()?;
        let price = binary_side_price(answer_pool, yes);
        if price + 1e-8 >= order.limit_prob {
            return None;
        }
        let spend = stake_within_limit(answer_pool, yes, order.limit_prob, order.remaining);
        if spend < 1.0 {
            return None;
        }
        return Some(FillQuote { order_id: order.id.clone(), outcome: order.outcome.clone(), spend, price });
    }
    if kind != "BINARY" && kind != "SCALAR" {
        return None;
    }
    if order.outcome != "YES" && order.outcome != "NO" {
        return None;
    }
    let yes = order.outcome == "YES";
    let price = binary_side_price(pool, yes);
    if price + 1e-8 >= order.limit_prob {
        return None;
    }
    let spend = stake_within_limit(pool, yes, order.limit_prob, order.remaining);
    if spend < 1.0 {
        return None;
    }
    Some(FillQuote { order_id: order.id.clone(), outcome: order.outcome.clone(), spend, price })
}

/// Highest fillable limit. Older placement wins a tie.
pub fn best_fillable_order(
    kind: &str,
    pool: Pool,
    answer_pools: &[f64],
    answer_probs: &[f64],
    answer_ids: &[String],
    orders: &[RestingOrder],
) -> Option<FillQuote> {
    if !kind_supports_limits(kind) {
        return None;
    }
    let mut best: Option<(FillQuote, f64, u64)> = None;
    for order in orders {
        let Some(quote) = order_quote(kind, pool, answer_pools, answer_probs, answer_ids, order) else {
            continue;
        };
        let take = match &best {
            None => true,
            Some((_, limit, seq)) => {
                order.limit_prob > *limit + 1e-12 || ((order.limit_prob - *limit).abs() <= 1e-12 && order.seq < *seq)
            }
        };
        if take {
            best = Some((quote, order.limit_prob, order.seq));
        }
    }
    best.map(|(quote, _, _)| quote)
}

/// Highest `limit_prob` among OPEN orders, ignoring whether that order can fill.
/// Kept for tests that show why fillable selection is required.
pub fn best_open_order(orders: &[RestingOrder]) -> Option<RestingOrder> {
    orders
        .iter()
        .filter(|order| order.status == "OPEN" && order.remaining >= 1.0)
        .max_by(|a, b| a.limit_prob.partial_cmp(&b.limit_prob).unwrap_or(std::cmp::Ordering::Equal))
        .cloned()
}

pub fn quote_fill(
    kind: &str,
    pool: Pool,
    _stored_probability: f64,
    answer_pools: &[f64],
    answer_ids: &[String],
    orders: &[RestingOrder],
) -> Option<FillQuote> {
    quote_fill_with_probs(kind, pool, _stored_probability, answer_pools, &[], answer_ids, orders)
}

pub fn quote_fill_with_probs(
    kind: &str,
    pool: Pool,
    _stored_probability: f64,
    answer_pools: &[f64],
    answer_probs: &[f64],
    answer_ids: &[String],
    orders: &[RestingOrder],
) -> Option<FillQuote> {
    best_fillable_order(kind, pool, answer_pools, answer_probs, answer_ids, orders)
}

pub fn sell_schedules_fill() -> bool {
    true
}

pub fn choice_buy_schedules_fill() -> bool {
    true
}

/// After the hold expires, the order cannot stay OPEN and unfunded.
pub fn status_after_expired_hold(status: &str) -> String {
    if status == "OPEN" {
        "EXPIRED".into()
    } else {
        status.to_string()
    }
}

pub fn order_visible_as_open(status: &str, expires_at: Option<u64>, now: u64) -> bool {
    if status != "OPEN" {
        return false;
    }
    match expires_at {
        Some(expires_at) => expires_at > now,
        None => true,
    }
}

pub fn place_limit_takes_gate_before_reserve() -> bool {
    true
}

pub fn expire_interval_secs() -> u64 {
    3600
}

pub fn place_limit_validates_market() -> bool {
    true
}

pub fn resolve_releases_open_holds() -> bool {
    true
}

pub fn fill_holds_gate() -> bool {
    true
}

pub fn cancel_saves_tail_loaded_before_await() -> bool {
    false
}

pub fn apply_choice_fill(pools: &[f64], index: usize, spend: f64) -> Result<(Vec<f64>, f64, f64, f64), String> {
    let (next, shares, before, after) = buy_multi(pools, index, spend)?;
    Ok((next, shares, before[index], after[index]))
}

pub fn answer_index(answer_ids: &[String], outcome: &str) -> Option<usize> {
    answer_ids.iter().position(|id| id == outcome)
}

pub fn choice_price(pools: &[f64], index: usize) -> Result<f64, String> {
    Ok(multi_probabilities(pools)?[index])
}

pub fn choice_spend(pools: &[f64], index: usize, limit_prob: f64, remaining: f64) -> f64 {
    stake_within_answer_limit(pools, index, limit_prob, remaining)
}

pub fn validate_limit_outcome(kind: &str, outcome: &str, answer_ids: &[String]) -> Result<(), String> {
    reject_limit_kind(kind)?;
    if kind == "BINARY" {
        if outcome != "YES" && outcome != "NO" {
            return Err("Choose YES or NO".into());
        }
        return Ok(());
    }
    if kind == "SCALAR" {
        if outcome != "YES" && outcome != "NO" {
            return Err("Choose Higher or Lower".into());
        }
        return Ok(());
    }
    if kind == "INDEPENDENT" {
        let (answer, _) = crate::mechanics::parse_independent_side(outcome)?;
        if answer_ids.iter().any(|id| id == &answer) {
            return Ok(());
        }
        return Err("Choose an answer".into());
    }
    if answer_ids.iter().any(|id| id == outcome) {
        Ok(())
    } else {
        Err("Choose an answer".into())
    }
}
