#!/usr/bin/env python3
"""Upload market_shard.wasm to the router in chunks, as the dfx controller."""
import os
import pathlib
import subprocess

canister = os.environ.get("ROUTER_ID", "router")
wasm = pathlib.Path("canisters/target/wasm32-unknown-unknown/release/market_shard.wasm").read_bytes()
step = 700_000
for index in range(0, len(wasm), step):
    chunk = wasm[index : index + step]
    body = "".join(f"\\{byte:02x}" for byte in chunk)
    path = pathlib.Path("/tmp/tpg-wasm-chunk.did")
    path.write_text(f'(blob "{body}")\n')
    cmd = ["dfx", "canister", "call", canister, "append_market_wasm", "--argument-file", str(path)]
    if os.environ.get("DFX_NETWORK"):
        cmd[3:3] = ["--network", os.environ["DFX_NETWORK"]]
    subprocess.check_call(cmd)
    print("uploaded", index + len(chunk), "of", len(wasm))
hash_cmd = ["dfx", "canister", "call", canister, "market_wasm_hash"]
if os.environ.get("DFX_NETWORK"):
    hash_cmd[3:3] = ["--network", os.environ["DFX_NETWORK"]]
print(subprocess.check_output(hash_cmd, text=True))
