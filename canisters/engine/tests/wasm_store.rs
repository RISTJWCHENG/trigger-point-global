use tpg_engine::wasm_store::WasmStore;

#[test]
fn appending_without_a_reset_corrupts_the_stored_wasm() {
    let mut store = WasmStore { bytes: b"000be3e0-unknown".to_vec() };
    let old_hash = store.hash();
    store.append(b"new-wasm").unwrap();
    assert!(store.bytes.starts_with(b"000be3e0-unknown"));
    assert_ne!(store.hash(), old_hash);
    assert_ne!(store.bytes, b"new-wasm");
}

#[test]
fn reset_then_append_replaces_the_blob_and_the_hash_matches() {
    let mut store = WasmStore { bytes: b"000be3e0-unknown".to_vec() };
    assert_eq!(store.reset(), b"000be3e0-unknown".len() as u32);
    assert!(store.bytes.is_empty());
    assert_eq!(store.hash(), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    assert_eq!(store.append(b"part-a").unwrap(), 6);
    assert_eq!(store.append(b"part-b").unwrap(), 12);
    assert_eq!(store.bytes, b"part-apart-b");
    let fresh = WasmStore { bytes: b"part-apart-b".to_vec() };
    assert_eq!(store.hash(), fresh.hash());
}

#[test]
fn an_oversized_chunk_does_not_change_the_blob() {
    let mut store = WasmStore { bytes: b"kept".to_vec() };
    let chunk = vec![1u8; 1_000_001];
    assert!(store.append(&chunk).is_err());
    assert_eq!(store.bytes, b"kept");
}
