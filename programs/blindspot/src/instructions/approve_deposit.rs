use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::BlindspotError;
use crate::state::{Deposit, Pool};

/// IX-03. Implements REQ-14, REQ-16, REQ-17, REQ-19, REQ-21, REQ-25; shares REQ-43, REQ-45.
#[derive(Accounts)]
pub struct ApproveDeposit<'info> {
    pub screener: Signer<'info>,

    #[account(mut, has_one = screener @ BlindspotError::NotScreener)]
    pub pool: Box<Account<'info, Pool>>,

    #[account(
        mut,
        has_one = pool,
        seeds = [DEPOSIT_SEED, pool.key().as_ref(), deposit.commitment.as_ref()],
        bump = deposit.bump,
    )]
    pub deposit: Box<Account<'info, Deposit>>,
}

pub fn process_approve_deposit(_ctx: Context<ApproveDeposit>) -> Result<()> {
    // TODO(Track A): require pending (REQ-19) and room (REQ-21), insert commitment with
    // sol_poseidon (REQ-16), push new root into the ring buffer (REQ-25), mark approved (REQ-17),
    // emit DepositApproved.
    err!(BlindspotError::NotImplemented)
}
