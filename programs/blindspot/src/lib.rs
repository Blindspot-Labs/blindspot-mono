pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod merkle;
pub mod state;
pub mod vk;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::{Deposit, DepositStatus, Nullifier, Pool};

declare_id!("7u1w2TZSbg71inu34q2rp5ZwriBwifJ5MAGxCjZbbsa5");

#[program]
pub mod blindspot {
    use super::*;

    /// IX-01
    pub fn initialize_pool(
        ctx: Context<InitializePool>,
        deposit_amount: u64,
        max_relayer_fee: u64,
        pending_timeout: i64,
        screener: Pubkey,
    ) -> Result<()> {
        process_initialize_pool(ctx, deposit_amount, max_relayer_fee, pending_timeout, screener)
    }

    /// IX-02
    pub fn deposit(ctx: Context<MakeDeposit>, commitment: [u8; 32]) -> Result<()> {
        process_deposit(ctx, commitment)
    }

    /// IX-03
    pub fn approve_deposit(ctx: Context<ApproveDeposit>) -> Result<()> {
        process_approve_deposit(ctx)
    }

    /// IX-04
    pub fn decline_deposit(ctx: Context<DeclineDeposit>) -> Result<()> {
        process_decline_deposit(ctx)
    }

    /// IX-05
    #[allow(clippy::too_many_arguments)]
    pub fn withdraw(
        ctx: Context<Withdraw>,
        proof_a: [u8; 64],
        proof_b: [u8; 128],
        proof_c: [u8; 64],
        root: [u8; 32],
        nullifier_hash: [u8; 32],
        fee: u64,
    ) -> Result<()> {
        process_withdraw(ctx, proof_a, proof_b, proof_c, root, nullifier_hash, fee)
    }

    /// IX-06
    pub fn reclaim_deposit(ctx: Context<ReclaimDeposit>) -> Result<()> {
        process_reclaim_deposit(ctx)
    }

    /// IX-07
    pub fn set_screener(ctx: Context<SetScreener>, new_screener: Pubkey) -> Result<()> {
        process_set_screener(ctx, new_screener)
    }
}
