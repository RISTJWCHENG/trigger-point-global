#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="${HOME}/.local/bin:${PATH}"
dfx canister call router set_limits '(1 : nat32, 5000 : nat32, 200000000 : nat64, 100000000000 : nat, 1000000000000 : nat, 100000000000 : nat)'
dfx canister call router route_new_market
dfx canister call market_shard create_binary '("shard-one", "Will the first shard hold this market?", "Resolution criteria long enough for the first shard on the local replica.", "Tech", 80.0 : float64, 0.4 : float64, 1900000000000 : nat64)'
echo "--- maintain (may spawn) ---"
dfx canister call router maintain
echo "--- route after the threshold ---"
dfx canister call router route_new_market
echo "--- registry ---"
dfx canister call router registry
dfx canister call router cycles_alert
