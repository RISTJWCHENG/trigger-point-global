/// Display names are short handles. An unset name falls back to a short principal.
pub fn valid_display_name(name: &str) -> bool {
    let len = name.chars().count();
    (2..=20).contains(&len) && name.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
}

/// A public display name may include spaces. A handle stays `valid_display_name`.
pub fn valid_public_name(name: &str) -> bool {
    let trimmed = name.trim();
    let len = trimmed.chars().count();
    (2..=32).contains(&len)
        && !trimmed.contains("  ")
        && trimmed.chars().any(|ch| ch.is_ascii_alphabetic())
        && trimmed.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == ' ')
}

pub fn short_principal(principal: &str) -> String {
    if principal.chars().count() <= 11 {
        return principal.to_string();
    }
    let head: String = principal.chars().take(5).collect();
    let tail: String = principal.chars().rev().take(3).collect::<String>().chars().rev().collect();
    format!("{head}…{tail}")
}

pub fn display_name(stored: Option<&str>, principal: &str) -> String {
    match stored.map(str::trim).filter(|name| valid_public_name(name) || valid_display_name(name)) {
        Some(name) => name.to_string(),
        None => short_principal(principal),
    }
}
