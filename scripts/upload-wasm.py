#!/usr/bin/env python3
"""Upload market_shard.wasm to the router in chunks, as the dfx controller."""
import pathlib
import subprocess

wasm = pathlib.Path("canisters/target/wasm32-unknown-unknown/release/market_shard.wasm").read_bytes()
step = 700_000
for index in range(0, len(wasm), step):
    chunk = wasm[index : index + step]
    body = "".join(f"\\{byte:02x}" for byte in chunk)
    path = pathlib.Path("/tmp/tpg-wasm-chunk.did")
    path.write_text(f'(blob "{body}")\n')
    subprocess.check_call(["dfx", "canister", "call", "router", "append_market_wasm", "--argument-file", str(path)])
    print("uploaded", index + len(chunk), "of", len(wasm))
print(subprocess.check_output(["dfx", "canister", "call", "router", "market_wasm_hash"], text=True))
