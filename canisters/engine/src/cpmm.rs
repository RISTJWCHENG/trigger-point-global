#[derive(Clone, Copy, Debug)]
pub struct Pool {
    pub yes: f64,
    pub no: f64,
    pub p: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct Trade {
    pub pool: Pool,
    pub shares: f64,
    pub before: f64,
    pub after: f64,
    pub proceeds: f64,
}

pub fn clamp_prob(prob: f64) -> f64 {
    if !prob.is_finite() {
        0.5
    } else {
        prob.clamp(0.01, 0.99)
    }
}

pub fn binary_probability(pool: Pool) -> f64 {
    let denom = (1.0 - pool.p) * pool.yes + pool.p * pool.no;
    if !(denom > 0.0) || !denom.is_finite() {
        return pool.p;
    }
    let prob = (pool.p * pool.no) / denom;
    if !prob.is_finite() {
        return pool.p;
    }
    prob.clamp(1e-12, 1.0 - 1e-12)
}

pub fn initial_binary_pool(ante: f64, prob: f64) -> Result<Pool, String> {
    if !(ante > 0.0) {
        return Err("Liquidity must be positive".into());
    }
    Ok(Pool { yes: ante, no: ante, p: clamp_prob(prob) })
}

pub fn calculate_binary_shares(pool: Pool, yes: bool, bet: f64) -> f64 {
    if bet == 0.0 {
        return 0.0;
    }
    let y = pool.yes;
    let n = pool.no;
    let p = pool.p;
    let k = y.powf(p) * n.powf(1.0 - p);
    if yes {
        y + bet - (k * (bet + n).powf(p - 1.0)).powf(1.0 / p)
    } else {
        n + bet - (k * (bet + y).powf(-p)).powf(1.0 / (1.0 - p))
    }
}

fn assert_pool(pool: Pool) -> Result<(), String> {
    if !(pool.yes > 0.0) || !(pool.no > 0.0) || !pool.yes.is_finite() || !pool.no.is_finite() {
        Err("Pool would be depleted".into())
    } else {
        Ok(())
    }
}

pub fn buy_binary(pool: Pool, yes: bool, bet: f64) -> Result<Trade, String> {
    if !(bet > 0.0) || !bet.is_finite() {
        return Err("Bet must be positive".into());
    }
    let before = binary_probability(pool);
    let shares = calculate_binary_shares(pool, yes, bet);
    if !shares.is_finite() || !(shares > 0.0) {
        return Err("Trade is too small for this pool".into());
    }
    let next = if yes {
        Pool { yes: pool.yes + bet - shares, no: pool.no + bet, p: pool.p }
    } else {
        Pool { yes: pool.yes + bet, no: pool.no + bet - shares, p: pool.p }
    };
    assert_pool(next)?;
    let after = binary_probability(next);
    if yes && after + 1e-12 < before {
        return Err("Buy YES did not increase probability".into());
    }
    if !yes && after - 1e-12 > before {
        return Err("Buy NO did not decrease probability".into());
    }
    Ok(Trade { pool: next, shares, before, after, proceeds: 0.0 })
}

pub fn cost_to_buy_shares(pool: Pool, yes: bool, target: f64) -> Result<f64, String> {
    if target <= 0.0 {
        return Ok(0.0);
    }
    if !target.is_finite() {
        return Err("Invalid share amount".into());
    }
    let mut hi = target.max(1e-8);
    let mut produced = calculate_binary_shares(pool, yes, hi);
    for _ in 0..40 {
        if produced >= target {
            break;
        }
        hi *= 2.0;
        produced = calculate_binary_shares(pool, yes, hi);
        if !produced.is_finite() {
            return Err("Cannot price this sale".into());
        }
    }
    if !(produced >= target) {
        return Err("Not enough liquidity to price this sale".into());
    }
    let mut lo = 0.0;
    for _ in 0..70 {
        let mid = (lo + hi) / 2.0;
        if calculate_binary_shares(pool, yes, mid) < target {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    Ok(hi)
}

pub fn sell_binary(pool: Pool, yes: bool, shares: f64) -> Result<Trade, String> {
    if !(shares > 0.0) || !shares.is_finite() {
        return Err("Shares must be positive".into());
    }
    let cost = cost_to_buy_shares(pool, !yes, shares)?;
    let bought = buy_binary(pool, !yes, cost)?;
    let proceeds = shares - cost;
    if !proceeds.is_finite() || proceeds < -1e-8 {
        return Err("Sale has no value".into());
    }
    Ok(Trade { pool: bought.pool, shares, before: bought.before, after: bought.after, proceeds: proceeds.max(0.0) })
}

/// Stake that moves the side price up to `limit_prob`, including slices under 1 TP.
/// A book walk uses this for the pool step between makers. Resting-limit fills
/// still use `stake_within_limit`, which keeps the 1 TP floor.
pub fn stake_toward_price(pool: Pool, yes: bool, limit_prob: f64, budget: f64) -> f64 {
    if !(budget > 1e-8) || !budget.is_finite() || !(limit_prob > 0.0) || !(limit_prob < 1.0) {
        return 0.0;
    }
    let start = binary_probability(pool);
    let price = if yes { start } else { 1.0 - start };
    if price >= limit_prob - 1e-8 {
        return 0.0;
    }
    let within = |amount: f64| match buy_binary(pool, yes, amount) {
        Ok(trade) => {
            let px = if yes { trade.after } else { 1.0 - trade.after };
            px <= limit_prob + 1e-6
        }
        Err(_) => false,
    };
    if within(budget) {
        return budget;
    }
    let mut lo = 0.0;
    let mut hi = budget;
    for _ in 0..48 {
        let mid = (lo + hi) / 2.0;
        if mid > 1e-8 && within(mid) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    if lo > 1e-8 { lo } else { 0.0 }
}

pub fn stake_within_limit(pool: Pool, yes: bool, limit_prob: f64, budget: f64) -> f64 {
    if !(budget >= 1.0) || !(limit_prob > 0.0) || !(limit_prob < 1.0) {
        return 0.0;
    }
    let start = binary_probability(pool);
    let price = if yes { start } else { 1.0 - start };
    if price >= limit_prob - 1e-8 {
        return 0.0;
    }
    let within = |amount: f64| match buy_binary(pool, yes, amount) {
        Ok(trade) => {
            let px = if yes { trade.after } else { 1.0 - trade.after };
            px <= limit_prob + 1e-6
        }
        Err(_) => false,
    };
    if within(budget) {
        return budget;
    }
    let mut lo = 0.0;
    let mut hi = budget;
    for _ in 0..48 {
        let mid = (lo + hi) / 2.0;
        if mid >= 1.0 && within(mid) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    if lo >= 1.0 { lo } else { 0.0 }
}

pub fn multi_probabilities(pools: &[f64]) -> Result<Vec<f64>, String> {
    if pools.len() < 2 {
        return Err("Need at least two outcomes".into());
    }
    if pools.iter().any(|pool| !(pool > &0.0) || !pool.is_finite()) {
        return Err("Invalid outcome pool".into());
    }
    let inv: Vec<f64> = pools.iter().map(|pool| 1.0 / pool).collect();
    let sum: f64 = inv.iter().sum();
    Ok(inv.into_iter().map(|value| value / sum).collect())
}

pub fn initial_multi_pool(ante: f64, probabilities: &[f64]) -> Result<Vec<f64>, String> {
    if !(ante > 0.0) {
        return Err("Liquidity must be positive".into());
    }
    if probabilities.len() < 2 {
        return Err("Need at least two answers".into());
    }
    let raw: Vec<f64> = probabilities.iter().map(|prob| prob.max(0.0)).collect();
    let total: f64 = raw.iter().sum();
    if !(total > 0.0) {
        return Err("Probabilities must sum to a positive number".into());
    }
    let normalized: Vec<f64> = raw.into_iter().map(|prob| (prob / total).max(1e-6)).collect();
    let renorm: f64 = normalized.iter().sum();
    let probs: Vec<f64> = normalized.into_iter().map(|prob| prob / renorm).collect();
    let min_p = probs.iter().copied().fold(f64::INFINITY, f64::min);
    Ok(probs.into_iter().map(|prob| (ante * min_p) / prob).collect())
}

pub fn buy_multi(pools: &[f64], index: usize, bet: f64) -> Result<(Vec<f64>, f64, Vec<f64>, Vec<f64>), String> {
    if !(bet > 0.0) || !bet.is_finite() {
        return Err("Bet must be positive".into());
    }
    if index >= pools.len() {
        return Err("Unknown answer".into());
    }
    let before = multi_probabilities(pools)?;
    let mut ending = pools[index];
    for (other, reserve) in pools.iter().enumerate() {
        if other == index {
            continue;
        }
        ending *= reserve / (reserve + bet);
    }
    let shares = pools[index] + bet - ending;
    if !shares.is_finite() || !(shares > 0.0) || !(ending > 0.0) {
        return Err("Trade is too small for this pool".into());
    }
    let next: Vec<f64> = pools
        .iter()
        .enumerate()
        .map(|(other, reserve)| if other == index { ending } else { reserve + bet })
        .collect();
    let after = multi_probabilities(&next)?;
    if after[index] + 1e-12 < before[index] {
        return Err("Buying an answer did not raise its probability".into());
    }
    Ok((next, shares, before, after))
}

fn shares_sold_for_proceeds(pools: &[f64], index: usize, proceeds: f64) -> f64 {
    let mut rebuilt = pools[index];
    for (other, reserve) in pools.iter().enumerate() {
        if other == index {
            continue;
        }
        let next = reserve - proceeds;
        if !(next > 0.0) {
            return f64::INFINITY;
        }
        rebuilt *= reserve / next;
    }
    rebuilt - pools[index] + proceeds
}

pub fn sell_multi(pools: &[f64], index: usize, shares: f64) -> Result<(Vec<f64>, f64, Vec<f64>, Vec<f64>), String> {
    if !(shares > 0.0) || !shares.is_finite() {
        return Err("Shares must be positive".into());
    }
    if index >= pools.len() {
        return Err("Unknown answer".into());
    }
    let others: Vec<f64> = pools.iter().enumerate().filter(|(other, _)| *other != index).map(|(_, reserve)| *reserve).collect();
    let max_proceeds = others.iter().copied().fold(f64::INFINITY, f64::min) * (1.0 - 1e-9);
    if !(max_proceeds > 0.0) {
        return Err("Not enough liquidity to sell".into());
    }
    let at_max = shares_sold_for_proceeds(pools, index, max_proceeds);
    if at_max + 1e-6 < shares {
        return Err("Not enough liquidity to sell this many shares".into());
    }
    let mut lo = 0.0;
    let mut hi = max_proceeds;
    for _ in 0..80 {
        let mid = (lo + hi) / 2.0;
        if shares_sold_for_proceeds(pools, index, mid) < shares {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let proceeds = hi;
    let mut ending = pools[index];
    let mut next: Vec<f64> = pools
        .iter()
        .enumerate()
        .map(|(other, reserve)| if other == index { *reserve } else { reserve - proceeds })
        .collect();
    for other in 0..pools.len() {
        if other == index {
            continue;
        }
        ending *= pools[other] / next[other];
    }
    next[index] = ending;
    if next.iter().any(|reserve| !(reserve > &0.0) || !reserve.is_finite()) {
        return Err("Sale would deplete the pool".into());
    }
    let before = multi_probabilities(pools)?;
    let after = multi_probabilities(&next)?;
    Ok((next, proceeds, before, after))
}

pub fn stake_within_answer_limit(pools: &[f64], index: usize, limit_prob: f64, budget: f64) -> f64 {
    if !(budget >= 1.0) || !(limit_prob > 0.0) || !(limit_prob < 1.0) || index >= pools.len() {
        return 0.0;
    }
    let Ok(start) = multi_probabilities(pools) else {
        return 0.0;
    };
    if start[index] >= limit_prob - 1e-8 {
        return 0.0;
    }
    let within = |amount: f64| match buy_multi(pools, index, amount) {
        Ok((_, _, _, after)) => after[index] <= limit_prob + 1e-6,
        Err(_) => false,
    };
    if within(budget) {
        return budget;
    }
    let mut lo = 0.0;
    let mut hi = budget;
    for _ in 0..48 {
        let mid = (lo + hi) / 2.0;
        if mid >= 1.0 && within(mid) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    if lo >= 1.0 { lo } else { 0.0 }
}

pub fn payout_rates(resolution: &str, probability: f64) -> (f64, f64) {
    match resolution {
        "YES" => (1.0, 0.0),
        "NO" => (0.0, 1.0),
        _ => {
            let p = probability.clamp(0.0, 1.0);
            (p, 1.0 - p)
        }
    }
}
