use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::BlindspotError;
use crate::events::DepositApproved;
use crate::merkle;
use crate::state::{Deposit, DepositStatus, Pool};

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

pub fn process_approve_deposit(ctx: Context<ApproveDeposit>) -> Result<()> {
    let deposit = &mut ctx.accounts.deposit;
    require!(deposit.status == DepositStatus::Pending, BlindspotError::DepositNotPending); // REQ-19

    // REQ-16, REQ-21, REQ-25
    let (leaf_index, root) = merkle::insert(&mut ctx.accounts.pool, deposit.commitment)?;

    // REQ-17
    deposit.status = DepositStatus::Approved;
    deposit.leaf_index = leaf_index;

    emit!(DepositApproved {
        pool: ctx.accounts.pool.key(),
        commitment: deposit.commitment,
        leaf_index,
        root,
    });
    Ok(())
}
