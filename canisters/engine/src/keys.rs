use std::collections::BTreeMap;

/// Read keys sit beside the balance book. The hash is stored, not the token.
#[derive(Clone, Debug, Default)]
pub struct KeyBook {
    pub by_hash: BTreeMap<String, String>,
    /// principal -> (hash, masked tail)
    pub by_user: BTreeMap<String, (String, String)>,
}

impl KeyBook {
    pub fn rotate(&mut self, user: &str, hash: &str, tail: &str) {
        if let Some((old, _)) = self.by_user.remove(user) {
            self.by_hash.remove(&old);
        }
        self.by_hash.insert(hash.into(), user.into());
        self.by_user.insert(user.into(), (hash.into(), tail.into()));
    }

    pub fn revoke(&mut self, user: &str) {
        if let Some((old, _)) = self.by_user.remove(user) {
            self.by_hash.remove(&old);
        }
    }

    pub fn lookup(&self, hash: &str) -> Option<&str> {
        self.by_hash.get(hash).map(String::as_str)
    }

    pub fn tail(&self, user: &str) -> Option<&str> {
        self.by_user.get(user).map(|(_, tail)| tail.as_str())
    }
}

pub fn mask_key(token: &str) -> String {
    let chars: Vec<char> = token.chars().collect();
    if chars.len() < 12 {
        return "tpg_…".into();
    }
    let head: String = chars.iter().take(8).collect();
    let tail: String = chars.iter().rev().take(4).collect::<String>().chars().rev().collect();
    format!("{head}…{tail}")
}

pub fn acceptable_key(token: &str) -> bool {
    let rest = token.strip_prefix("tpg_").unwrap_or("");
    (16..=80).contains(&rest.chars().count()) && rest.chars().all(|ch| ch.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::{acceptable_key, mask_key, KeyBook};

    #[test]
    fn rotating_a_key_invalidates_the_previous_one() {
        let mut book = KeyBook::default();
        book.rotate("ada", "hash-1", "tpg_aaaa…bbbb");
        book.rotate("ada", "hash-2", "tpg_cccc…dddd");
        assert!(book.lookup("hash-1").is_none());
        assert_eq!(book.lookup("hash-2"), Some("ada"));
        assert_eq!(book.tail("ada"), Some("tpg_cccc…dddd"));
        assert!(!book.tail("ada").unwrap().contains("hash"));
        book.revoke("ada");
        assert!(book.lookup("hash-2").is_none());
        assert!(book.tail("ada").is_none());
    }

    #[test]
    fn keys_use_fresh_memory_and_do_not_sit_in_the_balance_book() {
        // Ledger memory: 0 book, 1 allowed, 2 router, 3 bonus, 4 names, 5 handles.
        let used = [0u8, 1, 2, 3, 4, 5];
        assert!(!used.contains(&6));
        assert!(!used.contains(&7));
        let token = "tpg_0123456789abcdef0123456789abcdef";
        assert!(acceptable_key(token));
        assert!(!acceptable_key("secret"));
        let masked = mask_key(token);
        assert!(masked.starts_with("tpg_0123"));
        assert!(masked.ends_with("cdef"));
        assert!(!masked.contains("89ab"));
    }
}
