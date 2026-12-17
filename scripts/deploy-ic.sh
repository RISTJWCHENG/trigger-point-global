#!/usr/bin/env bash
# Upgrade the mainnet canisters. Always --mode upgrade. This script never reinstalls.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="${HOME}/.local/bin:${PATH}"
# tpg-agent is stored as plaintext on purpose. dfx refuses mainnet calls until this is set.
export DFX_WARNING="${DFX_WARNING:--mainnet_plaintext_identity}"

NETWORK="${NETWORK:-ic}"
FLOOR="${CYCLES_FLOOR:-1000000000000}"
IDS_FILE="${IDS_FILE:-canister_ids.json}"

if ! command -v dfx >/dev/null 2>&1; then
  echo "dfx is not installed. The deploy keeps dfx 0.33.1; icp-cli is not a drop-in for canister install --mode upgrade yet."
  exit 0
fi

if [ ! -f "$IDS_FILE" ]; then
  echo "Missing ${IDS_FILE}. Create the canisters, then commit their ids. Nothing was deployed."
  exit 0
fi

set +e
python3 - "$IDS_FILE" <<'PY'
import json, sys
doc = json.load(open(sys.argv[1]))
need = ["router", "market_shard", "ledger_shard", "social", "frontend"]
missing = [name for name in need if not str(doc.get(name, {}).get("ic", "")).strip()]
if missing:
    print("canister_ids.json has no ic id for: " + ", ".join(missing))
    print("Create those canisters and commit the ids. Nothing was deployed.")
    sys.exit(2)
ii = str(doc.get("internet_identity", {}).get("ic", ""))
if ii != "rdmx6-jaaaa-aaaaa-aaadq-cai":
    print("internet_identity.ic must stay rdmx6-jaaaa-aaaaa-aaadq-cai")
    sys.exit(2)
PY
status=$?
set -e
if [ "$status" = "2" ]; then
  exit 0
fi
if [ "$status" != "0" ]; then
  echo "Could not read ${IDS_FILE}."
  exit 1
fi

if [ "${WIPE:-false}" = "true" ]; then
  echo "Refusing to deploy. This script only installs with --mode upgrade and never reinstalls."
  exit 1
fi

if [ -n "${DFX_IDENTITY_PEM:-}" ]; then
  umask 077
  pem="$(mktemp)"
  printf '%s\n' "$DFX_IDENTITY_PEM" > "$pem"
  dfx identity import deploy "$pem" --storage-mode plaintext --force -qqqq >/dev/null
  rm -f "$pem"
  dfx identity use deploy
  echo "Using the identity imported from DFX_IDENTITY_PEM."
else
  if ! dfx identity list | sed 's/^[* ]*//' | grep -qx 'tpg-agent'; then
    echo "Identity tpg-agent is not on this machine, and DFX_IDENTITY_PEM is unset. Nothing was deployed."
    exit 0
  fi
  dfx identity use tpg-agent
  echo "Using dfx identity tpg-agent."
fi

mode_for() {
  local cid="$1"
  local status_text
  status_text="$(dfx canister status "$cid" --network "$NETWORK" 2>&1 || true)"
  if printf '%s\n' "$status_text" | grep -q 'Module hash: None'; then
    echo install
  else
    echo upgrade
  fi
}
echo "Empty canisters get --mode install. Canisters that already have code get --mode upgrade. Reinstall is never used."

id_of() {
  python3 -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]]['ic'])" "$IDS_FILE" "$1"
}

low=""
for name in router market_shard ledger_shard social frontend; do
  cid="$(id_of "$name")"
  status_text="$(dfx canister status "$cid" --network "$NETWORK" 2>&1 || true)"
  balance="$(printf '%s\n' "$status_text" | python3 -c "
import sys,re
text=sys.stdin.read().replace(',','').replace('_','')
m=re.search(r'Balance:\\s*([0-9]+)', text)
print(m.group(1) if m else '')
")"
  if [ -z "$balance" ]; then
    echo "Could not read the cycles balance for ${name} (${cid})."
    echo "$status_text"
    echo "Refusing to deploy."
    exit 1
  fi
  echo "${name} ${cid} balance ${balance} cycles (floor ${FLOOR})"
  if [ "$balance" -lt "$FLOOR" ]; then
    low="${low} ${name}"
  elif [ "$balance" -lt 2000000000000 ]; then
    echo "WARNING: ${name} is under 2T cycles. Top it up before it reaches 1T."
  fi
done
if [ -n "$low" ]; then
  echo "Refusing to deploy. These canisters are under the cycles floor:${low}"
  exit 1
fi

export VITE_ROUTER_ID="$(id_of router)"
export VITE_MARKET_ID="$(id_of market_shard)"
export VITE_LEDGER_ID="$(id_of ledger_shard)"
export VITE_SOCIAL_ID="$(id_of social)"
export VITE_II_ID="rdmx6-jaaaa-aaaaa-aaadq-cai"
export VITE_HOST="https://icp-api.io"

cargo build --release --target wasm32-unknown-unknown --manifest-path canisters/Cargo.toml
npx vite build --config icp/vite.config.ts

wasm_sha() {
  sha256sum "$1" | awk '{print $1}'
}
remote_sha() {
  dfx canister status "$1" --network "$NETWORK" 2>/dev/null | sed -n 's/^Module hash: 0x//p' | tr -d '[:space:]'
}

# ledger_shard before market_shard: buy calls charge, which older ledgers do not have.
# router and social follow. The market-shard wasm template is uploaded after these installs,
# and the frontend asset canister is installed last.
for name in ledger_shard market_shard router social; do
  cid="$(id_of "$name")"
  wasm="canisters/target/wasm32-unknown-unknown/release/${name}.wasm"
  local_sha="$(wasm_sha "$wasm")"
  have="$(remote_sha "$cid")"
  if [ -n "$have" ] && [ "$have" = "$local_sha" ]; then
    echo "Skipping ${name} (${cid}). Module hash already matches."
    continue
  fi
  mode="$(mode_for "$cid")"
  echo "Installing ${name} (${cid}) with --mode ${mode}"
  dfx canister install "$cid" --network "$NETWORK" --mode "$mode" --wasm "$wasm" --yes
done
ROUTER="$(id_of router)"
MARKET="$(id_of market_shard)"
LEDGER="$(id_of ledger_shard)"
registry="$(dfx canister call "$ROUTER" registry --network "$NETWORK" --query 2>/dev/null || true)"
if printf '%s\n' "$registry" | grep -q "$MARKET"; then
  echo "Registry already lists the market shard. Skipping wiring calls."
else
  dfx canister call "$LEDGER" set_router "(principal \"$ROUTER\")" --network "$NETWORK"
  dfx canister call "$LEDGER" authorize_market "(principal \"$MARKET\")" --network "$NETWORK"
  dfx canister call "$MARKET" set_ledger "(principal \"$LEDGER\")" --network "$NETWORK"
  dfx canister call "$MARKET" set_router "(principal \"$ROUTER\")" --network "$NETWORK"
  dfx canister call "$ROUTER" register_genesis "(principal \"$MARKET\", principal \"$LEDGER\")" --network "$NETWORK"
fi
local_market="$(wasm_sha "canisters/target/wasm32-unknown-unknown/release/market_shard.wasm")"
stored="$(dfx canister call "$ROUTER" market_wasm_hash --network "$NETWORK" --query 2>/dev/null || true)"
if printf '%s\n' "$stored" | grep -q "$local_market"; then
  echo "Market wasm is already on the router. Skipping the upload."
else
  echo "Market wasm hash differs. Clearing the stored template before upload."
  dfx canister call "$ROUTER" reset_market_wasm --network "$NETWORK"
  ROUTER_ID="$ROUTER" DFX_NETWORK="$NETWORK" python3 scripts/upload-wasm.py
  stored="$(dfx canister call "$ROUTER" market_wasm_hash --network "$NETWORK" --query 2>/dev/null || true)"
  if ! printf '%s\n' "$stored" | grep -q "$local_market"; then
    echo "Market wasm hash does not match after upload. The template was cleared. Spawn stays refused until a matching upload."
    exit 1
  fi
fi

front="$(id_of frontend)"
echo "Installing frontend assets only (${front}). Backends are not deployed again."
dfx deploy frontend --network "$NETWORK" --yes

echo "Live frontend: https://${front}.icp0.io"
