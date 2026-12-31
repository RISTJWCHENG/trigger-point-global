//! Pure desk rules shared by the market and ledger shards.
//! Floats are IEEE-754 `f64`, the same width as JavaScript numbers.

pub mod alerts;
pub mod book;
pub mod cpmm;
pub mod gate;
pub mod holders;
pub mod keys;
pub mod ledger;
pub mod limits;
pub mod mechanics;
pub mod migrate;
pub mod name;
pub mod route;
pub mod search;
pub mod settle;
pub mod social;
pub mod trading;
pub mod wasm_store;

pub const SCHEMA_VERSION: u32 = 2;
pub const STARTING_TP: f64 = 1000.0;
pub const DAILY_BONUS_TP: f64 = 50.0;
pub const MIN_BET: f64 = 1.0;
pub const MAX_STAKE: f64 = 100_000.0;
pub const PAGE_LIMIT: usize = 20;
