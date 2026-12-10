use serde::Deserialize;
use tpg_engine::cpmm::{binary_probability, buy_binary, initial_binary_pool, payout_rates, sell_binary, stake_within_limit};

fn bits(hex: &str) -> f64 {
    let mut buf = [0u8; 8];
    for index in 0..8 {
        buf[index] = u8::from_str_radix(&hex[index * 2..index * 2 + 2], 16).unwrap();
    }
    f64::from_le_bytes(buf)
}

fn close(name: &str, got: f64, hex: &str) {
    let want = bits(hex);
    let diff = (got - want).abs();
    assert!(diff <= 1e-9, "{name}: rust {got:.16} typescript {want:.16} diff {diff:e}");
}

#[derive(Deserialize)]
struct Case {
    name: String,
    after: Option<String>,
    shares: Option<String>,
    yes: Option<String>,
    no: Option<String>,
    proceeds: Option<String>,
    spend: Option<String>,
}

#[derive(Deserialize)]
struct Pair {
    y: String,
    n: String,
}

#[derive(Deserialize)]
struct Vectors {
    cases: Vec<Case>,
    yes: Pair,
    no: Pair,
    mkt: Pair,
}

#[test]
fn cpmm_matches_the_typescript_engine() {
    let vectors: Vectors = serde_json::from_str(include_str!("vectors.json")).unwrap();
    for case in &vectors.cases {
        if let Some(prob) = case.name.strip_prefix("open-") {
            let prob: f64 = prob.parse().unwrap();
            let pool = initial_binary_pool(250.0, prob).unwrap();
            close(&case.name, binary_probability(pool), case.after.as_ref().unwrap());
        }
    }
    let by = |name: &str| vectors.cases.iter().find(|item| item.name == name).unwrap();
    {
        let pool = initial_binary_pool(200.0, 0.4).unwrap();
        let trade = buy_binary(pool, true, 50.0).unwrap();
        let case = by("buy-yes-50");
        close("buy-yes shares", trade.shares, case.shares.as_ref().unwrap());
        close("buy-yes after", trade.after, case.after.as_ref().unwrap());
        close("buy-yes pool.yes", trade.pool.yes, case.yes.as_ref().unwrap());
        close("buy-yes pool.no", trade.pool.no, case.no.as_ref().unwrap());
    }
    {
        let pool = initial_binary_pool(200.0, 0.62).unwrap();
        let trade = buy_binary(pool, false, 40.0).unwrap();
        let case = by("buy-no-40");
        close("buy-no shares", trade.shares, case.shares.as_ref().unwrap());
        close("buy-no after", trade.after, case.after.as_ref().unwrap());
    }
    {
        let pool = initial_binary_pool(180.0, 0.66).unwrap();
        let trade = buy_binary(pool, false, 42.0).unwrap();
        let sold = sell_binary(trade.pool, false, trade.shares).unwrap();
        close("sell proceeds", sold.proceeds, by("sell-roundtrip").proceeds.as_ref().unwrap());
    }
    {
        let pool = initial_binary_pool(250.0, 0.55).unwrap();
        let spend = stake_within_limit(pool, true, 0.62, 80.0);
        close("limit spend", spend, by("limit-stake").spend.as_ref().unwrap());
        let trade = buy_binary(pool, true, spend).unwrap();
        assert!(trade.after <= 0.62 + 1e-6);
    }
    let (yes, no) = payout_rates("YES", 0.4);
    close("payout yes", yes, &vectors.yes.y);
    close("payout yes-no", no, &vectors.yes.n);
    let (yes, no) = payout_rates("NO", 0.4);
    close("payout no-yes", yes, &vectors.no.y);
    close("payout no", no, &vectors.no.n);
    let (yes, no) = payout_rates("MKT", 0.25);
    close("payout mkt yes", yes, &vectors.mkt.y);
    close("payout mkt no", no, &vectors.mkt.n);
}

#[test]
fn multi_and_answer_limits_match_the_typescript_engine() {
    use tpg_engine::cpmm::{buy_multi, initial_multi_pool, sell_multi, stake_within_answer_limit};
    let pools = initial_multi_pool(180.0, &[0.5, 0.3, 0.2]).unwrap();
    close("multi pool0", pools[0], "0000000000005240");
    close("multi pool1", pools[1], "0000000000005e40");
    close("multi pool2", pools[2], "0000000000806640");
    let (next, shares, _, after) = buy_multi(&pools, 0, 25.0).unwrap();
    close("multi shares", shares, "910ded7717574640");
    close("multi after", after[0], "3f34d4912ccde33f");
    close("multi next0", next[0], "6ff21288e8284a40");
    let (_, proceeds, _, _) = sell_multi(&next, 0, shares).unwrap();
    close("multi proceeds", proceeds, "0300000000003940");
    close("answer limit", stake_within_answer_limit(&pools, 1, 0.45, 40.0), "e8106ec6c9cd3740");
}
