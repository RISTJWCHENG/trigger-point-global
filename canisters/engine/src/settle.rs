#[derive(Clone, Debug)]
pub struct Holding {
    pub user: String,
    pub side: String,
    pub shares: f64,
    pub invested: f64,
}

#[derive(Clone, Debug)]
pub struct Credit {
    pub user: String,
    pub amount: f64,
    pub role: String,
}

/// Credits that empty the pot. YES/NO/MKT pay binary shares. ANSWER pays the
/// winning answer's shares. CANCEL refunds net invested. The creator receives
/// whatever is left. The sum of credits equals the pot, or the plan is refused.
pub fn settle(
    pot: f64,
    creator: &str,
    holdings: &[Holding],
    resolution: &str,
    probability: f64,
    winner: &str,
) -> Result<Vec<Credit>, String> {
    if !pot.is_finite() || pot < -1e-6 {
        return Err("pot is not a balance".into());
    }
    let mut credits = Vec::new();
    if resolution == "CANCEL" {
        let mut refunded = 0.0;
        for holding in holdings {
            if holding.invested > 1e-8 {
                refunded += holding.invested;
                credits.push(Credit {
                    user: holding.user.clone(),
                    amount: holding.invested,
                    role: "trader".into(),
                });
            }
        }
        if refunded > pot + 0.05 {
            return Err("cancel refunds exceed the pot".into());
        }
        push_creator(&mut credits, creator, (pot - refunded).max(0.0));
        check_sum(pot, &credits)?;
        return Ok(credits);
    }

    let mut paid = 0.0;
    for holding in holdings {
        let payout = match resolution {
            "YES" if holding.side == "YES" => holding.shares,
            "NO" if holding.side == "NO" => holding.shares,
            "MKT" if holding.side == "YES" => holding.shares * probability.clamp(0.0, 1.0),
            "MKT" if holding.side == "NO" => holding.shares * (1.0 - probability.clamp(0.0, 1.0)),
            "ANSWER" if holding.side == winner => holding.shares,
            "SCALAR" if holding.side == "YES" || holding.side == "LONG" => holding.shares * probability.clamp(0.0, 1.0),
            "SCALAR" if holding.side == "NO" || holding.side == "SHORT" => holding.shares * (1.0 - probability.clamp(0.0, 1.0)),
            "INDEP" => independent_credit(holding, winner),
            "YES" | "NO" | "MKT" | "ANSWER" | "SCALAR" => 0.0,
            _ => return Err("resolution must be YES, NO, MKT, ANSWER, SCALAR, INDEP, or CANCEL".into()),
        };
        if payout > 1e-10 {
            paid += payout;
            credits.push(Credit {
                user: holding.user.clone(),
                amount: payout,
                role: "trader".into(),
            });
        }
    }
    if paid > pot + 0.05 {
        return Err("Resolution payout exceeds the market pot".into());
    }
    push_creator(&mut credits, creator, (pot - paid).max(0.0));
    check_sum(pot, &credits)?;
    Ok(credits)
}

fn independent_credit(holding: &Holding, winner: &str) -> f64 {
    let Some((answer, side)) = holding.side.rsplit_once(':') else {
        return 0.0;
    };
    for part in winner.split(',') {
        let Some((id, resolved)) = part.split_once('=') else {
            continue;
        };
        if id == answer && resolved == side {
            return holding.shares;
        }
    }
    0.0
}

fn push_creator(credits: &mut Vec<Credit>, creator: &str, amount: f64) {
    credits.push(Credit {
        user: creator.to_string(),
        amount,
        role: "creator".into(),
    });
}

fn check_sum(pot: f64, credits: &[Credit]) -> Result<(), String> {
    let sum: f64 = credits.iter().map(|credit| credit.amount).sum();
    if (sum - pot).abs() > 0.05 {
        Err(format!("settlement does not conserve the pot: paid {sum} pot {pot}"))
    } else {
        Ok(())
    }
}
