//! Shard-local trading balances.
//!
//! TP stays on `f64`, the same width as the ledger and the pool. A fast buy
//! moves value from a user's trading balance into a market escrow. A fast sell
//! moves it back, or records an IOU when the cash still sits in that market's
//! ledger pot. The custody pot on the ledger equals trading balances plus
//! escrow minus IOUs.

use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq)]
pub struct TradingBook {
    pub balances: BTreeMap<String, f64>,
    pub escrow: BTreeMap<String, f64>,
    pub iou: BTreeMap<String, f64>,
    /// Mirror of the shard custody pot on the ledger.
    pub custody: f64,
}

impl Default for TradingBook {
    fn default() -> Self {
        Self { balances: BTreeMap::new(), escrow: BTreeMap::new(), iou: BTreeMap::new(), custody: 0.0 }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct PotSlice {
    pub pot: String,
    pub amount: f64,
}

impl TradingBook {
    pub fn balance(&self, user: &str) -> f64 {
        self.balances.get(user).copied().unwrap_or(0.0)
    }

    pub fn escrow_of(&self, slug: &str) -> f64 {
        self.escrow.get(slug).copied().unwrap_or(0.0)
    }

    pub fn iou_of(&self, slug: &str) -> f64 {
        self.iou.get(slug).copied().unwrap_or(0.0)
    }

    /// `sum(balances) + sum(escrow) - sum(iou)`. Must match `custody`.
    pub fn custody_identity(&self) -> f64 {
        let balances: f64 = self.balances.values().sum();
        let escrow: f64 = self.escrow.values().sum();
        let iou: f64 = self.iou.values().sum();
        balances + escrow - iou
    }

    pub fn deposit(&mut self, user: &str, amount: f64) -> Result<f64, String> {
        if !(amount > 0.0) || !amount.is_finite() {
            return Err("amount must be positive".into());
        }
        let next = self.balance(user) + amount;
        self.balances.insert(user.to_string(), next);
        self.custody += amount;
        Ok(next)
    }

    pub fn debit(&mut self, user: &str, amount: f64) -> Result<f64, String> {
        if !(amount > 0.0) || !amount.is_finite() {
            return Err("amount must be positive".into());
        }
        let bal = self.balance(user);
        if bal + 1e-9 < amount {
            return Err("Not enough TP".into());
        }
        let next = (bal - amount).max(0.0);
        if next < 1e-12 {
            self.balances.remove(user);
        } else {
            self.balances.insert(user.to_string(), next);
        }
        Ok(next)
    }

    pub fn credit(&mut self, user: &str, amount: f64) -> f64 {
        if amount <= 1e-12 {
            return self.balance(user);
        }
        let next = self.balance(user) + amount;
        self.balances.insert(user.to_string(), next);
        next
    }

    /// Whole stake comes from the trading balance. No ledger call.
    pub fn fund_buy(&mut self, user: &str, slug: &str, amount: f64) -> Result<f64, String> {
        let next = self.debit(user, amount)?;
        *self.escrow.entry(slug.to_string()).or_insert(0.0) += amount;
        self.net(slug);
        Ok(next)
    }

    /// Sale proceeds land in the trading balance. Escrow is spent first.
    /// The rest is an IOU against that market's ledger pot.
    pub fn fund_sell(&mut self, user: &str, slug: &str, proceeds: f64) -> Result<f64, String> {
        if !(proceeds >= 0.0) || !proceeds.is_finite() {
            return Err("bad proceeds".into());
        }
        if proceeds <= 1e-12 {
            return Ok(self.balance(user));
        }
        let from_escrow = proceeds.min(self.escrow_of(slug));
        if from_escrow > 0.0 {
            self.set_escrow(slug, self.escrow_of(slug) - from_escrow);
        }
        let from_ledger = proceeds - from_escrow;
        if from_ledger > 1e-12 {
            *self.iou.entry(slug.to_string()).or_insert(0.0) += from_ledger;
        }
        let next = self.credit(user, proceeds);
        self.net(slug);
        Ok(next)
    }

    /// Return an unspent buy slice to this user and this market's escrow.
    /// Other users and other markets stay as they are.
    pub fn refund_buy(&mut self, user: &str, slug: &str, amount: f64) -> Result<f64, String> {
        if amount <= 1e-12 {
            return Ok(self.balance(user));
        }
        if !(amount > 0.0) || !amount.is_finite() {
            return Err("amount must be positive".into());
        }
        let escrow = self.escrow_of(slug);
        if escrow + 1e-9 < amount {
            return Err("escrow is short".into());
        }
        self.set_escrow(slug, escrow - amount);
        let next = self.credit(user, amount);
        self.net(slug);
        Ok(next)
    }

    /// Debit the trading balance before any inter-canister withdraw.
    pub fn begin_withdraw(&mut self, user: &str, amount: f64) -> Result<f64, String> {
        self.debit(user, amount)
    }

    pub fn abort_withdraw(&mut self, user: &str, unpaid: f64) -> f64 {
        self.credit(user, unpaid)
    }

    /// Assign a withdraw that was already debited to the custody pot, then to IOUs.
    pub fn allocate_withdraw(&mut self, amount: f64) -> Result<Vec<PotSlice>, String> {
        if !(amount > 0.0) || !amount.is_finite() {
            return Err("amount must be positive".into());
        }
        let mut need = amount;
        let mut slices = Vec::new();
        let from_custody = need.min(self.custody.max(0.0));
        if from_custody > 1e-8 {
            self.custody = (self.custody - from_custody).max(0.0);
            need -= from_custody;
            slices.push(PotSlice { pot: "custody".into(), amount: from_custody });
        }
        let slugs: Vec<String> = self.iou.keys().cloned().collect();
        for slug in slugs {
            if need <= 1e-6 {
                break;
            }
            let have = self.iou_of(&slug);
            let take = need.min(have);
            if take <= 1e-8 {
                continue;
            }
            self.set_iou(&slug, have - take);
            need -= take;
            slices.push(PotSlice { pot: slug, amount: take });
        }
        if need > 1e-4 {
            return Err("trading book is short".into());
        }
        Ok(slices)
    }

    /// How a resolution of `market_pot` is backed. Ledger pays the rest; custody pays the escrow.
    pub fn resolution_draw(&self, slug: &str, market_pot: f64) -> (f64, f64) {
        let pot = market_pot.max(0.0);
        let from_custody = self.escrow_of(slug).min(pot);
        let from_ledger = (pot - from_custody).max(0.0);
        (from_ledger, from_custody)
    }

    pub fn note_resolution_paid(&mut self, slug: &str, custody_paid: f64) {
        self.escrow.remove(slug);
        self.custody = (self.custody - custody_paid.max(0.0)).max(0.0);
    }

    /// Ledger pot that must remain for this market: the shard pot, minus escrow, plus IOU.
    pub fn ledger_pot(&self, slug: &str, market_pot: f64) -> f64 {
        market_pot - self.escrow_of(slug) + self.iou_of(slug)
    }

    fn net(&mut self, slug: &str) {
        let cancel = self.escrow_of(slug).min(self.iou_of(slug));
        if cancel <= 1e-12 {
            return;
        }
        self.set_escrow(slug, self.escrow_of(slug) - cancel);
        self.set_iou(slug, self.iou_of(slug) - cancel);
    }

    fn set_escrow(&mut self, slug: &str, amount: f64) {
        if amount <= 1e-12 {
            self.escrow.remove(slug);
        } else {
            self.escrow.insert(slug.to_string(), amount);
        }
    }

    fn set_iou(&mut self, slug: &str, amount: f64) {
        if amount <= 1e-12 {
            self.iou.remove(slug);
        } else {
            self.iou.insert(slug.to_string(), amount);
        }
    }
}

/// Split holder credits across the market ledger pot, then the custody pot.
pub fn split_payouts(credits: &[(String, f64)], from_ledger: f64, from_custody: f64) -> Vec<(String, f64, bool)> {
    let mut ledger_left = from_ledger.max(0.0);
    let mut custody_left = from_custody.max(0.0);
    let mut out = Vec::new();
    for (user, amount) in credits {
        let mut remain = amount.max(0.0);
        if remain <= 1e-8 {
            continue;
        }
        if ledger_left > 1e-8 {
            let take = remain.min(ledger_left);
            out.push((user.clone(), take, false));
            ledger_left -= take;
            remain -= take;
        }
        if remain > 1e-8 {
            let take = remain.min(custody_left);
            if take > 1e-8 {
                out.push((user.clone(), take, true));
                custody_left -= take;
            }
        }
    }
    out
}

/// A stored deposit key returns the recorded balance and does not credit again.
pub fn apply_deposit(book: &mut TradingBook, done: &mut BTreeMap<String, f64>, key: &str, user: &str, amount: f64) -> Result<f64, String> {
    if let Some(balance) = done.get(key) {
        return Ok(*balance);
    }
    let balance = book.deposit(user, amount)?;
    done.insert(key.to_string(), balance);
    Ok(balance)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conserved(book: &TradingBook) {
        assert!((book.custody - book.custody_identity()).abs() < 1e-6, "custody {} identity {}", book.custody, book.custody_identity());
    }

    #[test]
    fn deposit_buy_sell_withdraw_conserves_tp() {
        let mut book = TradingBook::default();
        let mut wallet = 1_000.0;
        let ledger_market = 200.0;
        let mut market_pot = 200.0;
        book.deposit("ada", 100.0).unwrap();
        wallet -= 100.0;
        conserved(&book);
        assert!((book.balance("ada") - 100.0).abs() < 1e-9);

        book.fund_buy("ada", "m", 40.0).unwrap();
        market_pot += 40.0;
        conserved(&book);
        assert!((book.ledger_pot("m", market_pot) - ledger_market).abs() < 1e-6);

        book.fund_sell("ada", "m", 15.0).unwrap();
        market_pot -= 15.0;
        conserved(&book);
        assert!((book.balance("ada") - 75.0).abs() < 1e-6);
        assert!((book.ledger_pot("m", market_pot) - ledger_market).abs() < 1e-6);

        let next = book.begin_withdraw("ada", 50.0).unwrap();
        assert!((next - 25.0).abs() < 1e-6);
        let slices = book.allocate_withdraw(50.0).unwrap();
        assert!((slices.iter().map(|slice| slice.amount).sum::<f64>() - 50.0).abs() < 1e-6);
        wallet += 50.0;
        conserved(&book);
        let supply = wallet + ledger_market + book.custody;
        assert!((supply - 1_200.0).abs() < 1e-4);
    }

    #[test]
    fn a_wallet_buy_then_a_fast_sell_is_backed_by_an_iou() {
        let mut book = TradingBook::default();
        let mut ledger_market = 200.0;
        let mut market_pot = 200.0;
        ledger_market += 50.0;
        market_pot += 50.0;
        book.fund_sell("ada", "m", 50.0).unwrap();
        market_pot -= 50.0;
        conserved(&book);
        assert!(book.custody.abs() < 1e-9);
        assert!((book.balance("ada") - 50.0).abs() < 1e-9);
        assert!((book.ledger_pot("m", market_pot) - ledger_market).abs() < 1e-6);
        book.fund_buy("ada", "m", 50.0).unwrap();
        market_pot += 50.0;
        conserved(&book);
        assert!(book.balance("ada").abs() < 1e-6);
        assert!((book.ledger_pot("m", market_pot) - ledger_market).abs() < 1e-6);
    }

    #[test]
    fn resolution_pays_escrow_from_custody_and_leaves_trading_balances() {
        let mut book = TradingBook::default();
        book.deposit("ada", 80.0).unwrap();
        book.fund_buy("ada", "m", 30.0).unwrap();
        let market_pot = 200.0 + 30.0;
        let (from_ledger, from_custody) = book.resolution_draw("m", market_pot);
        assert!((from_custody - 30.0).abs() < 1e-9);
        assert!((from_ledger - 200.0).abs() < 1e-9);
        let credits = vec![("ada".into(), 30.0), ("creator".into(), 200.0)];
        let slices = split_payouts(&credits, from_ledger, from_custody);
        let paid: f64 = slices.iter().map(|(_, amount, _)| *amount).sum();
        assert!((paid - market_pot).abs() < 1e-6);
        let custody_paid: f64 = slices.iter().filter(|(_, _, custody)| *custody).map(|(_, amount, _)| *amount).sum();
        book.note_resolution_paid("m", custody_paid);
        conserved(&book);
        assert!(book.escrow_of("m").abs() < 1e-12);
        assert!((book.balance("ada") - 50.0).abs() < 1e-6);
        assert!((book.custody - 50.0).abs() < 1e-6);
    }

    #[test]
    fn a_short_trading_balance_does_not_move_and_a_second_withdraw_cannot_double_spend() {
        let mut book = TradingBook::default();
        book.deposit("ada", 10.0).unwrap();
        assert!(book.fund_buy("ada", "m", 25.0).unwrap_err().contains("Not enough"));
        assert!((book.balance("ada") - 10.0).abs() < 1e-9);
        assert!(book.escrow_of("m").abs() < 1e-12);
        book.begin_withdraw("ada", 10.0).unwrap();
        assert!(book.begin_withdraw("ada", 10.0).is_err());
        book.abort_withdraw("ada", 10.0);
        assert!((book.balance("ada") - 10.0).abs() < 1e-9);
        conserved(&book);
    }

    #[test]
    fn replaying_a_deposit_key_does_not_credit_twice() {
        let mut book = TradingBook::default();
        let mut done = BTreeMap::new();
        let first = apply_deposit(&mut book, &mut done, "k", "ada", 40.0).unwrap();
        let second = apply_deposit(&mut book, &mut done, "k", "ada", 40.0).unwrap();
        assert!((first - second).abs() < 1e-12);
        assert!((book.balance("ada") - 40.0).abs() < 1e-9);
        assert!((book.custody - 40.0).abs() < 1e-9);
        conserved(&book);
    }
}
