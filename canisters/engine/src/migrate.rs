/// v1 stored balances only. v2 adds reservation expiry.
/// A newer version is left alone so a downgrade does not wipe it.
pub fn migrate(version: u32) -> (u32, &'static [&'static str]) {
    match version {
        0 => (2, &["initialize schema", "add reservation expiry"]),
        1 => (2, &["add reservation expiry"]),
        current => (current, &[]),
    }
}
