/// Price alerts sit beside the comment book. They are not fields of that book,
/// so an upgrade can add them without rewriting comments, votes, or flags.
#[derive(Clone, Debug, PartialEq)]
pub struct PriceAlert {
    pub user: String,
    pub slug: String,
    pub direction: String,
    pub threshold: f64,
    pub active: bool,
}

pub fn set_price_alert(rows: &mut Vec<PriceAlert>, user: &str, slug: &str, direction: &str, threshold: f64) -> Result<(), String> {
    if direction != "above" && direction != "below" {
        return Err("direction must be above or below".into());
    }
    if !(0.0..=1.0).contains(&threshold) || !threshold.is_finite() {
        return Err("threshold must be between 0 and 1".into());
    }
    if let Some(existing) = rows.iter_mut().find(|row| row.user == user && row.slug == slug && row.direction == direction && (row.threshold - threshold).abs() < 1e-6) {
        existing.active = true;
        return Ok(());
    }
    let open = rows.iter().filter(|row| row.user == user && row.slug == slug && row.active).count();
    if open >= 3 {
        return Err("Three active alerts is the limit on one market".into());
    }
    rows.push(PriceAlert { user: user.into(), slug: slug.into(), direction: direction.into(), threshold, active: true });
    Ok(())
}

/// Returns the alerts that just crossed, and marks them inactive.
pub fn fire_price_alerts(rows: &mut [PriceAlert], slug: &str, before: f64, after: f64) -> Vec<PriceAlert> {
    let mut hit = Vec::new();
    for row in rows.iter_mut() {
        if !row.active || row.slug != slug {
            continue;
        }
        let crossed = if row.direction == "above" {
            before < row.threshold && after >= row.threshold
        } else {
            before > row.threshold && after <= row.threshold
        };
        if crossed {
            row.active = false;
            hit.push(row.clone());
        }
    }
    hit
}

#[cfg(test)]
mod tests {
    use super::{fire_price_alerts, set_price_alert, PriceAlert};

    #[test]
    fn an_alert_fires_once_and_does_not_touch_another_book() {
        let mut rows = Vec::new();
        set_price_alert(&mut rows, "ada", "starship", "above", 0.6).unwrap();
        set_price_alert(&mut rows, "bea", "starship", "below", 0.3).unwrap();
        assert!(set_price_alert(&mut rows, "ada", "starship", "sideways", 0.5).is_err());
        let first = fire_price_alerts(&mut rows, "starship", 0.5, 0.62);
        assert_eq!(first.len(), 1);
        assert_eq!(first[0].user, "ada");
        assert!(!rows[0].active);
        assert!(rows[1].active);
        assert!(fire_price_alerts(&mut rows, "starship", 0.62, 0.7).is_empty());
        let again = set_price_alert(&mut rows, "ada", "starship", "above", 0.6).unwrap();
        assert_eq!(again, ());
        assert!(rows.iter().filter(|row| row.user == "ada" && row.active).count() == 1);
        let _typed: Vec<PriceAlert> = rows;
    }

    #[test]
    fn three_open_alerts_is_the_limit() {
        let mut rows = Vec::new();
        set_price_alert(&mut rows, "ada", "m", "above", 0.2).unwrap();
        set_price_alert(&mut rows, "ada", "m", "above", 0.4).unwrap();
        set_price_alert(&mut rows, "ada", "m", "below", 0.1).unwrap();
        assert!(set_price_alert(&mut rows, "ada", "m", "below", 0.05).is_err());
    }
}
