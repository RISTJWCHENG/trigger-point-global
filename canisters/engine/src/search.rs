#[derive(Clone, Debug)]
pub struct Summary {
    pub slug: String,
    pub question: String,
    pub topic: String,
    pub kind: String,
    pub probability: f64,
    pub volume: f64,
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
}

pub fn matches(row: &Summary, query: &Query) -> bool {
    if !query.text.is_empty() && !row.question.to_lowercase().contains(&query.text.to_lowercase()) {
        return false;
    }
    if !query.topic.is_empty() {
        let want = query.topic.to_lowercase();
        if row.topic.to_lowercase() != want && topic_id(&row.topic) != want {
            return false;
        }
    }
    if !query.status.is_empty() && query.status != "all" {
        let phase = if row.resolution.is_some() {
            "resolved"
        } else if row.close_at_ms <= query.now_ms {
            "closed"
        } else {
            "open"
        };
        if phase != query.status {
            return false;
        }
    }
    if !query.kind.is_empty() && query.kind != "all" && row.kind.to_lowercase() != query.kind.to_lowercase() {
        return false;
    }
    if query.prob_min.is_some_and(|min| row.probability < min) {
        return false;
    }
    if query.volume_min.is_some_and(|min| row.volume < min) {
        return false;
    }
    if !query.creator.is_empty() && row.creator.to_lowercase() != query.creator.trim_start_matches('@').to_lowercase() {
        return false;
    }
    true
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
