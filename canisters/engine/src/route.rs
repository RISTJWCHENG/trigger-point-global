#[derive(Clone, Debug)]
pub struct ShardLoad {
    pub id: String,
    pub markets: u32,
    pub pending: u32,
    pub stable_bytes: u64,
    pub users: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Route {
    Use(String),
    Spawn,
}

pub fn route_market(shards: &[ShardLoad], max_markets: u32, max_bytes: u64) -> Route {
    if let Some(shard) = shards.iter().find(|shard| shard.markets.saturating_add(shard.pending) < max_markets && shard.stable_bytes < max_bytes) {
        Route::Use(shard.id.clone())
    } else {
        Route::Spawn
    }
}

pub fn route_user(shards: &[ShardLoad], max_users: u32, max_bytes: u64) -> Route {
    if let Some(shard) = shards.iter().find(|shard| shard.users < max_users && shard.stable_bytes < max_bytes) {
        Route::Use(shard.id.clone())
    } else {
        Route::Spawn
    }
}

/// Spawning spends `spawn_cost` and must leave `floor` cycles in the router.
pub fn check_cycles(balance: u128, floor: u128, spawn_cost: u128) -> Result<(), String> {
    let need = floor.saturating_add(spawn_cost);
    if balance < need {
        Err(format!("insufficient cycles to create shard: have {balance} need {need}"))
    } else {
        Ok(())
    }
}

pub fn principal_bucket(principal: &str, buckets: u32) -> u32 {
    if buckets == 0 {
        return 0;
    }
    let mut hash: u32 = 2_166_136_261;
    for byte in principal.as_bytes() {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(1_677_7619);
    }
    hash % buckets
}
