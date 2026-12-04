use anchor_lang::prelude::*;

/// Depth of the approved-set Merkle tree: 2^20 commitments (REQ-21).
#[cfg(not(feature = "small-tree"))]
pub const TREE_DEPTH: usize = 20;
/// Test build: 4 commitments, so the "set is full" refusal can be tested.
#[cfg(feature = "small-tree")]
pub const TREE_DEPTH: usize = 2;

/// Number of recent approved-set versions (roots) a withdrawal may prove against (REQ-25, REQ-28).
pub const ROOT_HISTORY: usize = 30;

/// BN254 scalar field modulus, big-endian (REQ-11, REQ-31).
/// 21888242871839275222246405745257275088548364400416034343698204186575808495617
pub const FIELD_MODULUS: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

/// True if `value` (32 bytes, big-endian) is below the BN254 field modulus (REQ-11, REQ-31).
pub fn is_canonical(value: &[u8; 32]) -> bool {
    value < &FIELD_MODULUS
}

/// Leaf index stored on a deposit that has not been approved yet.
pub const UNAPPROVED_LEAF: u32 = u32::MAX;

#[constant]
pub const POOL_SEED: &[u8] = b"pool";
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
#[constant]
pub const DEPOSIT_SEED: &[u8] = b"deposit";
#[constant]
pub const NULLIFIER_SEED: &[u8] = b"nullifier";
