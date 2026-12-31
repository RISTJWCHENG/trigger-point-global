//! CPMM plus a limit-order book.
//! An incoming buy matches opposing makers at the maker's price while that
//! price is at least as good as the pool, then spends the rest on the pool.

use crate::cpmm::{binary_probability, buy_binary, stake_within_limit, Pool};

#[derive(Clone, Debug)]
pub struct BookOrder {
    pub id: String,
    pub user: String,
    /// `YES` or `NO` on this binary book.
    pub outcome: String,
    pub limit_prob: f64,
    pub remaining: f64,
    pub seq: u64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct BookMatch {
    pub maker_id: String,
    pub shares: f64,
    pub taker_amount: f64,
    pub maker_amount: f64,
    pub yes_price: f64,
}

#[derive(Clone, Debug)]
pub struct BookPlan {
    pub matches: Vec<BookMatch>,
    pub pool_spend: f64,
    pub pool: Pool,
    pub taker_shares: f64,
}

fn side_price(pool: Pool, yes: bool) -> f64 {
    let long = binary_probability(pool);
    if yes {
        long
    } else {
        1.0 - long
    }
}

/// Plan one taker buy. `limit` is `None` for a market order.
/// A user's own opposing order is skipped.
pub fn plan_binary_take(
    pool: Pool,
    taker_yes: bool,
    amount: f64,
    limit: Option<f64>,
    taker_user: &str,
    orders: &[BookOrder],
) -> Result<BookPlan, String> {
    if !(amount > 0.0) || !amount.is_finite() {
        return Err("amount must be positive".into());
    }
    let taker_side = if taker_yes { "YES" } else { "NO" };
    let mut makers: Vec<BookOrder> = orders
        .iter()
        .filter(|order| {
            order.outcome != taker_side
                && order.user != taker_user
                && order.remaining >= 1.0
                && order.limit_prob > 0.0
                && order.limit_prob < 1.0
                && (order.outcome == "YES" || order.outcome == "NO")
        })
        .cloned()
        .collect();
    makers.sort_by(|a, b| {
        b.limit_prob
            .partial_cmp(&a.limit_prob)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.seq.cmp(&b.seq))
    });

    let mut left = amount;
    let mut pool = pool;
    let mut matches = Vec::new();
    let mut taker_shares = 0.0;
    let cap = limit.unwrap_or(1.0);
    let max_steps = makers.len().saturating_mul(2).saturating_add(8);

    for _ in 0..max_steps {
        if left < 1e-8 {
            break;
        }
        let pool_price = side_price(pool, taker_yes);
        if let Some(limit) = limit {
            let best_ask = makers.first().map(|maker| 1.0 - maker.limit_prob);
            let maker_ok = best_ask.map(|ask| ask <= limit + 1e-8).unwrap_or(false);
            if pool_price + 1e-8 >= limit && !maker_ok {
                break;
            }
        }
        if let Some(index) = makers.iter().position(|maker| {
            let ask = 1.0 - maker.limit_prob;
            let crosses = cap + 1e-8 >= ask;
            let beats_pool = ask <= pool_price + 1e-8;
            crosses && beats_pool && maker.remaining >= 1.0
        }) {
            let maker = makers[index].clone();
            let ask = 1.0 - maker.limit_prob;
            if !(ask > 0.0) || !(maker.limit_prob > 0.0) {
                makers.remove(index);
                continue;
            }
            let max_shares_taker = left / ask;
            let max_shares_maker = maker.remaining / maker.limit_prob;
            let shares = max_shares_taker.min(max_shares_maker);
            let taker_amount = shares * ask;
            let maker_amount = shares * maker.limit_prob;
            if shares < 1e-8 || taker_amount < 1e-8 {
                makers.remove(index);
                continue;
            }
            left -= taker_amount;
            taker_shares += shares;
            makers[index].remaining -= maker_amount;
            if makers[index].remaining < 1.0 {
                makers.remove(index);
            }
            matches.push(BookMatch {
                maker_id: maker.id,
                shares,
                taker_amount,
                maker_amount,
                yes_price: if taker_yes { ask } else { maker.limit_prob },
            });
            continue;
        }

        let stop = {
            let next_ask = makers.iter().find(|maker| cap + 1e-8 >= 1.0 - maker.limit_prob).map(|maker| 1.0 - maker.limit_prob);
            match (limit, next_ask) {
                (Some(limit), Some(ask)) => limit.min(ask),
                (Some(limit), None) => limit,
                (None, Some(ask)) => ask,
                (None, None) => 0.99,
            }
        };
        if pool_price + 1e-8 >= stop {
            break;
        }
        let spend = if left >= 1.0 {
            let capped = stake_within_limit(pool, taker_yes, stop.min(0.99), left);
            if capped >= 1.0 { capped } else if limit.is_none() && left >= 1.0 { left } else { 0.0 }
        } else {
            0.0
        };
        if spend < 1.0 {
            break;
        }
        let trade = buy_binary(pool, taker_yes, spend)?;
        pool = trade.pool;
        taker_shares += trade.shares;
        left -= spend;
        // Market orders spend the whole budget on the pool when no maker is better.
        if limit.is_none() && makers.iter().all(|maker| 1.0 - maker.limit_prob > side_price(pool, taker_yes) + 1e-8) {
            if left >= 1.0 {
                let trade = buy_binary(pool, taker_yes, left)?;
                pool = trade.pool;
                taker_shares += trade.shares;
                left = 0.0;
            }
            break;
        }
    }

    let pool_spend = amount - left - matches.iter().map(|fill| fill.taker_amount).sum::<f64>();
    Ok(BookPlan {
        matches,
        pool_spend: pool_spend.max(0.0),
        pool,
        taker_shares,
    })
}

pub fn matched_collateral(plan: &BookPlan) -> f64 {
    plan.matches.iter().map(|fill| fill.taker_amount + fill.maker_amount).sum()
}
