//! CPMM plus a limit-order book.
//! An incoming buy matches opposing makers at the maker's price while that
//! price is at least as good as the pool, then spends the rest on the pool.
//! The plan is an ordered list of steps so execution can follow the same walk.

use crate::cpmm::{binary_probability, buy_binary, stake_toward_price, Pool};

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
pub enum BookStep {
    Match(BookMatch),
    Pool {
        spend: f64,
        shares: f64,
        before: f64,
        after: f64,
        pool: Pool,
    },
}

#[derive(Clone, Debug)]
pub struct BookPlan {
    pub steps: Vec<BookStep>,
    pub matches: Vec<BookMatch>,
    pub pool_spend: f64,
    pub pool: Pool,
    pub taker_shares: f64,
}

/// One side of a matched fill. The canister writes the same record for maker and taker.
#[derive(Clone, Debug, PartialEq)]
pub struct FillRecord {
    pub user: String,
    pub side: String,
    pub shares: f64,
    pub invested: f64,
}

fn side_price(pool: Pool, yes: bool) -> f64 {
    let long = binary_probability(pool);
    if yes {
        long
    } else {
        1.0 - long
    }
}

/// Both sides of a book match. Taker and maker each receive `shares`.
pub fn match_records(taker: &str, taker_side: &str, maker: &str, maker_side: &str, fill: &BookMatch) -> (FillRecord, FillRecord) {
    (
        FillRecord {
            user: taker.to_string(),
            side: taker_side.to_string(),
            shares: fill.shares,
            invested: fill.taker_amount,
        },
        FillRecord {
            user: maker.to_string(),
            side: maker_side.to_string(),
            shares: fill.shares,
            invested: fill.maker_amount,
        },
    )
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
    let mut steps = Vec::new();
    let mut matches = Vec::new();
    let mut taker_shares = 0.0;
    let cap = limit.unwrap_or(1.0);
    let max_steps = makers.len().saturating_mul(4).saturating_add(16);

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
            let fill = BookMatch {
                maker_id: maker.id,
                shares,
                taker_amount,
                maker_amount,
                yes_price: if taker_yes { ask } else { maker.limit_prob },
            };
            matches.push(fill.clone());
            steps.push(BookStep::Match(fill));
            continue;
        }

        let next_maker = makers.iter().find(|maker| cap + 1e-8 >= 1.0 - maker.limit_prob).cloned();
        let stop = {
            let next_ask = next_maker.as_ref().map(|maker| 1.0 - maker.limit_prob);
            match (limit, next_ask) {
                (Some(limit), Some(ask)) => limit.min(ask),
                (Some(limit), None) => limit,
                (None, Some(ask)) => ask,
                (None, None) => 0.99,
            }
        };
        if pool_price + 1e-8 >= stop {
            // The pool is already at the next maker. Take that maker instead of stopping.
            if let Some(maker) = next_maker {
                let ask = 1.0 - maker.limit_prob;
                if cap + 1e-8 >= ask && maker.remaining >= 1.0 && ask > 0.0 {
                    let max_shares_taker = left / ask;
                    let max_shares_maker = maker.remaining / maker.limit_prob;
                    let shares = max_shares_taker.min(max_shares_maker);
                    let taker_amount = shares * ask;
                    let maker_amount = shares * maker.limit_prob;
                    if shares >= 1e-8 && taker_amount >= 1e-8 {
                        if let Some(index) = makers.iter().position(|row| row.id == maker.id) {
                            left -= taker_amount;
                            taker_shares += shares;
                            makers[index].remaining -= maker_amount;
                            if makers[index].remaining < 1.0 {
                                makers.remove(index);
                            }
                            let fill = BookMatch {
                                maker_id: maker.id,
                                shares,
                                taker_amount,
                                maker_amount,
                                yes_price: if taker_yes { ask } else { maker.limit_prob },
                            };
                            matches.push(fill.clone());
                            steps.push(BookStep::Match(fill));
                            continue;
                        }
                    }
                }
            }
            break;
        }
        let capped = stake_toward_price(pool, taker_yes, stop.min(0.99), left);
        let maker_waiting = next_maker.is_some();
        let spend = if capped > 1e-8 {
            capped
        } else if limit.is_none() && !maker_waiting && left > 1e-8 {
            left
        } else {
            0.0
        };
        if spend <= 1e-8 {
            break;
        }
        let trade = buy_binary(pool, taker_yes, spend)?;
        pool = trade.pool;
        taker_shares += trade.shares;
        left -= spend;
        steps.push(BookStep::Pool {
            spend,
            shares: trade.shares,
            before: trade.before,
            after: trade.after,
            pool,
        });
    }

    let pool_spend = steps
        .iter()
        .map(|step| match step {
            BookStep::Pool { spend, .. } => *spend,
            BookStep::Match(_) => 0.0,
        })
        .sum();
    Ok(BookPlan {
        steps,
        matches,
        pool_spend,
        pool,
        taker_shares,
    })
}

pub fn matched_collateral(plan: &BookPlan) -> f64 {
    plan.matches.iter().map(|fill| fill.taker_amount + fill.maker_amount).sum()
}

pub fn plan_spend(plan: &BookPlan) -> f64 {
    plan.matches.iter().map(|fill| fill.taker_amount).sum::<f64>() + plan.pool_spend
}
