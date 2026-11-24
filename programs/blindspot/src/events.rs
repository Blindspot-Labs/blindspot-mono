use anchor_lang::prelude::*;

/// Emitted by IX-02. The screening service watches for it.
#[event]
pub struct DepositMade {
    pub pool: Pubkey,
    pub commitment: [u8; 32],
    pub payer: Pubkey,
}

/// Emitted by IX-03. The indexer rebuilds the tree from these, in leaf_index order.
#[event]
pub struct DepositApproved {
    pub pool: Pubkey,
    pub commitment: [u8; 32],
    pub leaf_index: u32,
    pub root: [u8; 32],
}

/// Emitted by IX-04.
#[event]
pub struct DepositDeclined {
    pub pool: Pubkey,
    pub commitment: [u8; 32],
}

/// Emitted by IX-05. Must never include the commitment or leaf index (REQ-46).
#[event]
pub struct Withdrawal {
    pub pool: Pubkey,
    pub nullifier_hash: [u8; 32],
    pub recipient: Pubkey,
    pub relayer: Pubkey,
    pub fee: u64,
}

/// Emitted by IX-06.
#[event]
pub struct DepositRefunded {
    pub pool: Pubkey,
    pub commitment: [u8; 32],
    pub payer: Pubkey,
}

/// Emitted by IX-07.
#[event]
pub struct ScreenerChanged {
    pub pool: Pubkey,
    pub screener: Pubkey,
}
