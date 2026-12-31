use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReserveState {
    Reserved,
    Committed,
    Released,
}

#[derive(Clone, Debug)]
pub struct Reserve {
    pub user: String,
    pub market: String,
    pub amount: f64,
    pub state: ReserveState,
    pub expires_at: u64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ChargeResult {
    pub balance: f64,
    /// True when this key was already committed. The caller must not debit again.
    pub replay: bool,
}

/// Applies `charge` and remembers the balance from the first successful debit.
/// A replay returns that recorded balance, even if the user has traded since.
pub fn settle_charge(
    book: &mut LedgerBook,
    recorded: &mut BTreeMap<String, u64>,
    key: &str,
    user: &str,
    market: &str,
    amount: f64,
) -> Result<ChargeResult, String> {
    let outcome = book.charge(key, user, market, amount)?;
    if outcome.replay {
        let balance = recorded.get(key).copied().map(f64::from_bits).unwrap_or(outcome.balance);
        return Ok(ChargeResult { balance, replay: true });
    }
    recorded.insert(key.to_string(), outcome.balance.to_bits());
    Ok(outcome)
}

#[derive(Clone, Debug, Default)]
pub struct LedgerBook {
    pub available: BTreeMap<String, f64>,
    pub pots: BTreeMap<String, f64>,
    pub reserves: BTreeMap<String, Reserve>,
}

impl LedgerBook {
    pub fn open_account(&mut self, user: &str, grant: f64) -> f64 {
        *self.available.entry(user.to_string()).or_insert(grant)
    }

    pub fn balance(&self, user: &str) -> f64 {
        self.available.get(user).copied().unwrap_or(0.0)
    }

    pub fn pot(&self, market: &str) -> f64 {
        self.pots.get(market).copied().unwrap_or(0.0)
    }

    /// Available TP, plus TP still reserved, plus market pots.
    /// A committed reserve is already inside a pot and is not counted twice.
    pub fn supply(&self) -> f64 {
        let available: f64 = self.available.values().sum();
        let pots: f64 = self.pots.values().sum();
        let reserved: f64 = self
            .reserves
            .values()
            .filter(|row| row.state == ReserveState::Reserved)
            .map(|row| row.amount)
            .sum();
        available + pots + reserved
    }

    pub fn reserve(&mut self, key: &str, user: &str, market: &str, amount: f64, now: u64, ttl: u64) -> Result<(), String> {
        if !(amount > 0.0) || !amount.is_finite() {
            return Err("amount must be positive".into());
        }
        if let Some(existing) = self.reserves.get(key).cloned() {
            if existing.user == user && existing.market == market && (existing.amount - amount).abs() < 1e-9 {
                if existing.state != ReserveState::Released {
                    return Ok(());
                }
                // A released key may be reserved again with the same terms after a failed place.
            } else {
                return Err("idempotency key reused with different terms".into());
            }
        }
        let bal = self.balance(user);
        if bal + 1e-9 < amount {
            return Err("Not enough TP".into());
        }
        self.available.insert(user.to_string(), bal - amount);
        self.reserves.insert(
            key.to_string(),
            Reserve {
                user: user.to_string(),
                market: market.to_string(),
                amount,
                state: ReserveState::Reserved,
                expires_at: now.saturating_add(ttl),
            },
        );
        Ok(())
    }

    /// Debit `amount` and credit the market pot in one step.
    /// A second call with the same key and the same terms does not move TP again.
    /// `replay` is true when the key was already committed. The balance on a replay
    /// is the user's balance now; the canister stores the balance from the first charge
    /// and returns that instead.
    pub fn charge(&mut self, key: &str, user: &str, market: &str, amount: f64) -> Result<ChargeResult, String> {
        if !(amount > 0.0) || !amount.is_finite() {
            return Err("amount must be positive".into());
        }
        if let Some(existing) = self.reserves.get(key) {
            let same = existing.user == user && existing.market == market && (existing.amount - amount).abs() < 1e-9;
            if !same {
                return Err("idempotency key reused with different terms".into());
            }
            return match existing.state {
                ReserveState::Committed => Ok(ChargeResult { balance: self.balance(user), replay: true }),
                ReserveState::Released => Err("reserve was released".into()),
                ReserveState::Reserved => {
                    self.commit(key)?;
                    Ok(ChargeResult { balance: self.balance(user), replay: false })
                }
            };
        }
        let bal = self.balance(user);
        if bal + 1e-9 < amount {
            return Err("Not enough TP".into());
        }
        let next = bal - amount;
        self.available.insert(user.to_string(), next);
        *self.pots.entry(market.to_string()).or_insert(0.0) += amount;
        self.reserves.insert(
            key.to_string(),
            Reserve {
                user: user.to_string(),
                market: market.to_string(),
                amount,
                state: ReserveState::Committed,
                expires_at: u64::MAX,
            },
        );
        Ok(ChargeResult { balance: next, replay: false })
    }

    /// Undo a committed charge or a reserve that was already committed.
    /// A released or still-reserved key is refused. Committed TP returns to the user.
    pub fn refund_commit(&mut self, key: &str) -> Result<(), String> {
        let Some(row) = self.reserves.get(key).cloned() else {
            return Err("unknown reserve".into());
        };
        if row.state != ReserveState::Committed {
            return Err("reserve is not committed".into());
        }
        let pot = self.pot(&row.market);
        if pot + 1e-6 < row.amount {
            return Err("pot is short".into());
        }
        self.pots.insert(row.market.clone(), pot - row.amount);
        *self.available.entry(row.user.clone()).or_insert(0.0) += row.amount;
        if let Some(stored) = self.reserves.get_mut(key) {
            stored.state = ReserveState::Released;
        }
        Ok(())
    }

    /// Return `amount` of a committed charge to the user and leave the rest in the pot.
    /// The charge row stays committed until the returned slice exhausts it, so a
    /// replay of the original key still sees the first debit.
    pub fn refund_commit_amount(&mut self, key: &str, amount: f64) -> Result<(), String> {
        if amount <= 1e-12 {
            return Ok(());
        }
        if !(amount > 0.0) || !amount.is_finite() {
            return Err("amount must be positive".into());
        }
        let Some(row) = self.reserves.get(key).cloned() else {
            return Err("unknown reserve".into());
        };
        if row.state != ReserveState::Committed {
            return Err("reserve is not committed".into());
        }
        if row.amount + 1e-9 < amount {
            return Err("refund exceeds commit".into());
        }
        let pot = self.pot(&row.market);
        if pot + 1e-6 < amount {
            return Err("pot is short".into());
        }
        self.pots.insert(row.market.clone(), pot - amount);
        *self.available.entry(row.user.clone()).or_insert(0.0) += amount;
        let left = row.amount - amount;
        if let Some(stored) = self.reserves.get_mut(key) {
            if left < 1e-8 {
                stored.amount = 0.0;
                stored.state = ReserveState::Released;
            } else {
                stored.amount = left;
            }
        }
        Ok(())
    }

    pub fn commit(&mut self, key: &str) -> Result<(), String> {
        let Some(row) = self.reserves.get(key) else {
            return Err("unknown reserve".into());
        };
        match row.state {
            ReserveState::Committed => return Ok(()),
            ReserveState::Released => return Err("reserve was released".into()),
            ReserveState::Reserved => {}
        }
        let market = row.market.clone();
        let amount = row.amount;
        self.reserves.get_mut(key).unwrap().state = ReserveState::Committed;
        *self.pots.entry(market).or_insert(0.0) += amount;
        Ok(())
    }

    pub fn release(&mut self, key: &str) -> Result<(), String> {
        let Some(row) = self.reserves.get(key) else {
            return Err("unknown reserve".into());
        };
        match row.state {
            ReserveState::Released => return Ok(()),
            ReserveState::Committed => return Err("already committed".into()),
            ReserveState::Reserved => {}
        }
        let user = row.user.clone();
        let amount = row.amount;
        self.reserves.get_mut(key).unwrap().state = ReserveState::Released;
        *self.available.entry(user).or_insert(0.0) += amount;
        Ok(())
    }

    /// Refunds reservations that were never committed. Committed money stays in the pot.
    /// Returns the released keys so a market shard can close the matching orders.
    pub fn expire(&mut self, now: u64) -> usize {
        self.expire_keys(now).len()
    }

    pub fn expire_keys(&mut self, now: u64) -> Vec<String> {
        let keys: Vec<String> = self
            .reserves
            .iter()
            .filter(|(_, row)| row.state == ReserveState::Reserved && row.expires_at <= now)
            .map(|(key, _)| key.clone())
            .collect();
        for key in &keys {
            let _ = self.release(key);
        }
        keys
    }

    pub fn reserved_count(&self) -> usize {
        self.reserves.values().filter(|row| row.state == ReserveState::Reserved).count()
    }

    pub fn closed_count(&self) -> usize {
        self.reserves
            .values()
            .filter(|row| row.state == ReserveState::Released || row.state == ReserveState::Committed)
            .count()
    }

    /// Drops Released or Committed rows whose retain-until time has passed.
    /// Rows with `expires_at == u64::MAX` stay, so older books keep their idempotency keys.
    pub fn prune_closed(&mut self, now: u64) -> usize {
        let keys: Vec<String> = self
            .reserves
            .iter()
            .filter(|(_, row)| {
                (row.state == ReserveState::Released || row.state == ReserveState::Committed)
                    && row.expires_at != u64::MAX
                    && row.expires_at <= now
            })
            .map(|(key, _)| key.clone())
            .collect();
        let count = keys.len();
        for key in keys {
            self.reserves.remove(&key);
        }
        count
    }

    pub fn is_reserved(&self, key: &str) -> bool {
        self.reserves
            .get(key)
            .map(|row| row.state == ReserveState::Reserved)
            .unwrap_or(false)
    }

    /// Starts the prune clock at close so a released row is kept for one TTL after release.
    pub fn retain_closed(&mut self, key: &str, now: u64, ttl: u64) {
        if let Some(row) = self.reserves.get_mut(key) {
            if row.state != ReserveState::Reserved {
                row.expires_at = now.saturating_add(ttl);
            }
        }
    }

    /// Move `amount` out of an open reservation into a new reserved key.
    /// A second peel of the same child key with the same amount is a no-op.
    pub fn peel(&mut self, parent: &str, child: &str, amount: f64) -> Result<(), String> {
        if !(amount > 0.0) || !amount.is_finite() {
            return Err("amount must be positive".into());
        }
        if let Some(existing) = self.reserves.get(child) {
            if (existing.amount - amount).abs() < 1e-6 && existing.state != ReserveState::Released {
                return Ok(());
            }
            return Err("fill key reused".into());
        }
        let parent_row = self.reserves.get(parent).cloned().ok_or_else(|| "unknown reserve".to_string())?;
        if parent_row.state != ReserveState::Reserved {
            return Err("order is not open".into());
        }
        if parent_row.amount + 1e-9 < amount {
            return Err("order is short".into());
        }
        let left = parent_row.amount - amount;
        if let Some(row) = self.reserves.get_mut(parent) {
            // Keep a fully peeled parent Reserved with amount 0 so unpeel can restore the slice.
            // Cancel, resolve, and expire are what mark the parent Released and refund it.
            row.amount = if left < 1e-8 { 0.0 } else { left };
        }
        self.reserves.insert(
            child.to_string(),
            Reserve {
                user: parent_row.user,
                market: parent_row.market,
                amount,
                state: ReserveState::Reserved,
                expires_at: parent_row.expires_at,
            },
        );
        Ok(())
    }

    /// Puts a peeled child that was never committed back onto the parent hold.
    /// A second unpeel of the same child is a no-op.
    pub fn unpeel(&mut self, parent: &str, child: &str) -> Result<(), String> {
        let Some(child_row) = self.reserves.get(child).cloned() else {
            return Ok(());
        };
        if child_row.state == ReserveState::Released {
            return Ok(());
        }
        if child_row.state != ReserveState::Reserved {
            return Err("fill is already committed".into());
        }
        let Some(parent_row) = self.reserves.get(parent).cloned() else {
            return Err("unknown reserve".into());
        };
        if parent_row.user != child_row.user || parent_row.market != child_row.market {
            return Err("fill key reused".into());
        }
        if parent_row.state != ReserveState::Reserved {
            // Never revive a parent that was already released or committed.
            return self.release(child);
        }
        if let Some(row) = self.reserves.get_mut(parent) {
            row.amount += child_row.amount;
        }
        if let Some(row) = self.reserves.get_mut(child) {
            row.state = ReserveState::Released;
            row.amount = 0.0;
        }
        Ok(())
    }

    /// Puts a peeled slice back, or refunds it to the user if the parent cannot take it.
    pub fn restore_peel(&mut self, parent: &str, child: &str) -> Result<(), String> {
        match self.unpeel(parent, child) {
            Ok(()) => Ok(()),
            Err(_) => self.release(child),
        }
    }

    pub fn credit_from_pot(&mut self, market: &str, user: &str, amount: f64) -> Result<(), String> {
        if !(amount >= 0.0) || !amount.is_finite() {
            return Err("bad payout".into());
        }
        let pot = self.pot(market);
        if pot + 1e-6 < amount {
            return Err("Resolution payout exceeds the market pot".into());
        }
        self.pots.insert(market.to_string(), (pot - amount).max(0.0));
        *self.available.entry(user.to_string()).or_insert(0.0) += amount;
        Ok(())
    }
}
