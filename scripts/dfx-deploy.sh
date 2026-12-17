#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="${HOME}/.local/bin:${PATH}"
command -v dfx >/dev/null || { echo "dfx is not installed. On Windows, use WSL. See docs/ICP_MIGRATION.md."; exit 1; }
dfx start --background || true
if [ ! -f deps/internet_identity/internet_identity_dev.wasm ]; then
  mkdir -p deps/internet_identity
  curl -fsSL -o deps/internet_identity/internet_identity.did "https://github.com/dfinity/internet-identity/releases/download/release-2026-12-04/internet_identity.did"
  curl -fsSL -o /tmp/ii.wasm.gz "https://github.com/dfinity/internet-identity/releases/download/release-2026-12-04/internet_identity_dev.wasm.gz"
  gunzip -c /tmp/ii.wasm.gz > deps/internet_identity/internet_identity_dev.wasm
fi
dfx canister create --all
dfx build router market_shard ledger_shard social
ROUTER="$(dfx canister id router)"
MARKET="$(dfx canister id market_shard)"
LEDGER="$(dfx canister id ledger_shard)"
II="$(dfx canister id internet_identity 2>/dev/null || echo rdmx6-jaaaa-aaaaa-aaadq-cai)"
export VITE_HOST="http://127.0.0.1:4943"
export VITE_ROUTER_ID="$ROUTER"
export VITE_MARKET_ID="$MARKET"
export VITE_LEDGER_ID="$LEDGER"
export VITE_II_ID="$II"
npx vite build --config icp/vite.config.ts
dfx deploy
dfx canister call ledger_shard set_router "(principal \"$ROUTER\")"
dfx canister call ledger_shard authorize_market "(principal \"$MARKET\")"
dfx canister call market_shard set_ledger "(principal \"$LEDGER\")"
dfx canister call market_shard set_router "(principal \"$ROUTER\")"
dfx canister call router register_genesis "(principal \"$MARKET\", principal \"$LEDGER\")"
dfx canister call market_shard seed_demo
dfx canister call ledger_shard mint_pot "(\"gta-vi-october-2027\", 200.0 : float64)" || true
dfx canister call router reset_market_wasm
python3 scripts/upload-wasm.py
echo "frontend: http://${FRONTEND:-$(dfx canister id frontend)}.localhost:4943"
