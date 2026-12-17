//! The market-shard wasm template. Callers store the bytes; this type only decides
//! how a new upload replaces an old one. The stable-memory cell stays a candid blob.

use sha2::{Digest, Sha256};

pub const WASM_CHUNK_LIMIT: usize = 1_000_000;

#[derive(Clone, Default)]
pub struct WasmStore {
    pub bytes: Vec<u8>,
}

impl WasmStore {
    /// Drops the stored bytes. The returned count is how many bytes were cleared.
    pub fn reset(&mut self) -> u32 {
        let cleared = self.bytes.len() as u32;
        self.bytes.clear();
        cleared
    }

    /// Appends one chunk. A chunk over 1MB is refused and the stored bytes stay as they were.
    pub fn append(&mut self, chunk: &[u8]) -> Result<u32, String> {
        if chunk.len() > WASM_CHUNK_LIMIT {
            return Err("chunk exceeds 1MB".into());
        }
        self.bytes.extend_from_slice(chunk);
        Ok(self.bytes.len() as u32)
    }

    pub fn hash(&self) -> String {
        let digest = Sha256::digest(&self.bytes);
        digest.iter().map(|byte| format!("{byte:02x}")).collect()
    }
}
