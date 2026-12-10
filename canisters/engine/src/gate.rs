use std::collections::BTreeMap;

/// Per-market lock used by tests and by a shard before it awaits.
/// A lock must not be the only guard across an inter-canister await:
/// the version check in the market shard is what rejects a stale writer.
#[derive(Default)]
pub struct MarketGate {
    locks: BTreeMap<String, u64>,
    next: u64,
}

impl MarketGate {
    pub fn enter(&mut self, slug: &str) -> Result<u64, String> {
        if self.locks.contains_key(slug) {
            return Err("market is busy".into());
        }
        self.next = self.next.saturating_add(1);
        self.locks.insert(slug.to_string(), self.next);
        Ok(self.next)
    }

    pub fn held(&self, slug: &str, token: u64) -> bool {
        self.locks.get(slug).copied() == Some(token)
    }

    /// After an inter-canister await, only the writer that still sees `seen` may commit.
    pub fn claim_version(current: u64, seen: u64) -> Result<u64, String> {
        if current != seen {
            Err("stale market version".into())
        } else {
            Ok(current.saturating_add(1))
        }
    }

    pub fn leave(&mut self, slug: &str, token: u64) -> Result<(), String> {
        if !self.held(slug, token) {
            return Err("lost the market lock".into());
        }
        self.locks.remove(slug);
        Ok(())
    }
}
