use anchor_lang::prelude::*;

/// PDA ["deposit", pool, commitment].
/// Created by IX-02; changed by IX-03, IX-04 and IX-06. Never touched by IX-05 (REQ-46).
#[account]
#[derive(InitSpace)]
pub struct Deposit {
    pub pool: Pubkey,
    pub payer: Pubkey,
    /// BN254 field element, big-endian.
    pub commitment: [u8; 32],
    pub status: DepositStatus,
    /// Unix timestamp from the Clock sysvar.
    pub created_at: i64,
    /// Position in the approved set; UNAPPROVED_LEAF until approved.
    pub leaf_index: u32,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum DepositStatus {
    Pending,
    Approved,
    Declined,
    Refunded,
}
