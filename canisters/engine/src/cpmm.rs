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
