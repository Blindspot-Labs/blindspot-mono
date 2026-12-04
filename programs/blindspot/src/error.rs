use anchor_lang::prelude::*;

/// One error per Refusal and Access requirement (see docs/spec.pdf).
#[error_code]
pub enum BlindspotError {
    // IX-01 initialize_pool
    #[msg("Deposit amount must be greater than zero")]
    ZeroDepositAmount, // REQ-03
    #[msg("Maximum relayer fee must be less than the deposit amount")]
    FeeNotBelowDepositAmount, // REQ-04
    #[msg("Pending timeout must be greater than zero")]
    InvalidPendingTimeout, // REQ-05
    #[msg("A pool already exists for this token and deposit amount")]
    PoolAlreadyExists, // REQ-06
    // REQ-07 (classic SPL tokens only) is enforced by the account type: Anchor error 3007.
    #[msg("Only the program's upgrade authority may create a pool")]
    NotUpgradeAuthority, // REQ-48
    #[msg("Screener must not be the empty address")]
    InvalidScreener, // REQ-49, REQ-50

    // IX-02 deposit
    #[msg("This commitment has already been deposited")]
    DepositAlreadyExists, // REQ-10
    #[msg("Commitment must be a non-zero element of the BN254 scalar field")]
    InvalidCommitment, // REQ-11
    #[msg("Payer's token does not match the pool's token")]
    WrongMint, // REQ-12
    #[msg("Payer holds less than the deposit amount")]
    InsufficientFunds, // REQ-13

    // IX-03 approve_deposit, IX-04 decline_deposit
    #[msg("Only the pool's screener may do this")]
    NotScreener, // REQ-14, REQ-15
    #[msg("Deposit is not pending")]
    DepositNotPending, // REQ-19, REQ-20
    #[msg("The approved set is full")]
    ApprovedSetFull, // REQ-21

    // IX-05 withdraw
    #[msg("Proof does not verify")]
    InvalidProof, // REQ-27
    #[msg("Approved-set version is not among the latest 30")]
    UnknownRoot, // REQ-28
    #[msg("This note has already been spent")]
    NoteAlreadySpent, // REQ-29
    #[msg("Relayer fee is above the pool's maximum")]
    FeeTooHigh, // REQ-30
    #[msg("A public input is not below the field modulus")]
    NonCanonicalPublicInput, // REQ-31
    #[msg("Payment account does not belong to the recipient named in the proof")]
    WrongRecipientAccount, // REQ-32

    // IX-06 reclaim_deposit
    #[msg("Only the deposit's payer may reclaim it")]
    NotDepositPayer, // REQ-33
    #[msg("Approved deposits cannot be reclaimed")]
    DepositApproved, // REQ-37
    #[msg("Pending timeout has not passed")]
    PendingTimeoutNotPassed, // REQ-38
    #[msg("Deposit has already been refunded")]
    DepositAlreadyRefunded, // REQ-39

    // IX-07 set_screener
    #[msg("Only the pool's admin may do this")]
    NotAdmin, // REQ-40

    // Scaffold only: remove once every instruction is implemented.
    #[msg("Instruction not implemented yet")]
    NotImplemented,
}
