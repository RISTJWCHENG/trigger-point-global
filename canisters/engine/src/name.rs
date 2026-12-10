/// Display names are short handles. An unset name falls back to a short principal.
pub fn valid_display_name(name: &str) -> bool {
    let len = name.chars().count();
    (2..=20).contains(&len) && name.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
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
    match stored.map(str::trim).filter(|name| valid_display_name(name)) {
        Some(name) => name.to_string(),
        None => short_principal(principal),
    }
}
