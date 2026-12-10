#[derive(Clone, Debug)]
pub struct Summary {
    pub slug: String,
    pub question: String,
    pub topic: String,
    pub kind: String,
    pub probability: f64,
    pub volume: f64,
    pub liquidity: f64,
    pub close_at_ms: u64,
    pub resolution: Option<String>,
    pub creator: String,
    pub shard: String,
}

#[derive(Clone, Debug, Default)]
pub struct Query {
    pub text: String,
    pub topic: String,
    pub status: String,
    pub kind: String,
    pub prob_min: Option<f64>,
    pub volume_min: Option<f64>,
    pub creator: String,
    pub now_ms: u64,
    /// Comma-separated. When set, these replace the single topic, status, and kind fields.
    pub topics: String,
    pub statuses: String,
    pub kinds: String,
    pub prob_max: Option<f64>,
    pub liquidity_min: Option<f64>,
    pub closing_ms: Option<u64>,
    pub close_before_ms: Option<u64>,
}

pub fn matches(row: &Summary, query: &Query) -> bool {
    if !query.text.is_empty() && !row.question.to_lowercase().contains(&query.text.to_lowercase()) {
        return false;
    }
    let phase = if row.resolution.is_some() {
        "resolved"
    } else if row.close_at_ms <= query.now_ms {
        "closed"
    } else {
        "open"
    };
    if !query.topics.is_empty() {
        if !split_list(&query.topics).any(|want| row.topic.eq_ignore_ascii_case(&want) || topic_id(&row.topic) == want.to_lowercase()) {
            return false;
        }
    } else if !query.topic.is_empty() {
        let want = query.topic.to_lowercase();
        if row.topic.to_lowercase() != want && topic_id(&row.topic) != want {
            return false;
        }
    }
    if !query.statuses.is_empty() {
        if !split_list(&query.statuses).any(|want| want == phase) {
            return false;
        }
    } else if !query.status.is_empty() && query.status != "all" && phase != query.status {
        return false;
    }
    if !query.kinds.is_empty() {
        if !split_list(&query.kinds).any(|want| row.kind.eq_ignore_ascii_case(&want)) {
            return false;
        }
    } else if !query.kind.is_empty() && query.kind != "all" && !row.kind.eq_ignore_ascii_case(&query.kind) {
        return false;
    }
    if query.prob_min.is_some_and(|min| row.probability < min) {
        return false;
    }
    if query.prob_max.is_some_and(|max| row.probability > max) {
        return false;
    }
    if query.volume_min.is_some_and(|min| row.volume < min) {
        return false;
    }
    if query.liquidity_min.is_some_and(|min| row.liquidity < min) {
        return false;
    }
    if let Some(window) = query.closing_ms {
        if row.resolution.is_some() || row.close_at_ms > query.now_ms.saturating_add(window) {
            return false;
        }
    }
    if query.close_before_ms.is_some_and(|before| row.close_at_ms > before) {
        return false;
    }
    if !query.creator.is_empty() && row.creator.to_lowercase() != query.creator.trim_start_matches('@').to_lowercase() {
        return false;
    }
    true
}

fn split_list(value: &str) -> impl Iterator<Item = &str> {
    value.split(',').map(str::trim).filter(|item| !item.is_empty() && *item != "all")
}

fn topic_id(label: &str) -> String {
    match label.to_lowercase().as_str() {
        "geopolitics" => "geopolitics",
        "economics" => "economics",
        "ai" => "ai",
        "tech" => "tech",
        "crypto" => "crypto",
        "politics" => "politics",
        "science" => "science",
        "sports" => "sports",
        "culture" => "culture",
        _ => "",
    }
    .to_string()
}

pub fn page<'a>(rows: &'a [Summary], query: &Query, cursor: usize, limit: usize) -> (Vec<&'a Summary>, Option<usize>) {
    let limit = limit.clamp(1, crate::PAGE_LIMIT);
    let matched: Vec<_> = rows.iter().filter(|row| matches(row, query)).collect();
    if cursor >= matched.len() {
        return (vec![], None);
    }
    let end = (cursor + limit).min(matched.len());
    let next = if end < matched.len() { Some(end) } else { None };
    (matched[cursor..end].to_vec(), next)
}
