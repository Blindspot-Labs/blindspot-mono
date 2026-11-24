use anchor_lang::prelude::*;

use crate::constants::{ROOT_HISTORY, TREE_DEPTH};

/// PDA ["pool", mint, deposit_amount (u64 LE)].
/// Created by IX-01; changed by IX-03, IX-05 and IX-07.
#[account]
#[derive(InitSpace)]
pub struct Pool {
    pub admin: Pubkey,
    pub screener: Pubkey,
    pub mint: Pubkey,
    /// Token base units. Never changes after creation (REQ-47).
    pub deposit_amount: u64,
    /// Token base units, always < deposit_amount.
    pub max_relayer_fee: u64,
    /// Seconds, > 0.
    pub pending_timeout: i64,
    /// Number of approved commitments, and the next free leaf.
    pub next_leaf_index: u32,
    /// Incremental Merkle tree frontier.
    pub filled_subtrees: [[u8; 32]; TREE_DEPTH],
    /// Ring buffer of the latest approved-set versions.
    pub roots: [[u8; 32]; ROOT_HISTORY],
    pub current_root_index: u8,
    /// Number of successful withdrawals (REQ-43).
    pub withdrawals: u64,
    pub bump: u8,
    pub vault_bump: u8,
}
