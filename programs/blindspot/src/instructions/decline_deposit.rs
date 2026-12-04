use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::BlindspotError;
use crate::events::DepositDeclined;
use crate::state::{Deposit, DepositStatus, Pool};

/// IX-04. Implements REQ-15, REQ-18, REQ-20.
#[derive(Accounts)]
pub struct DeclineDeposit<'info> {
    pub screener: Signer<'info>,

    #[account(has_one = screener @ BlindspotError::NotScreener)]
    pub pool: Box<Account<'info, Pool>>,

    #[account(
        mut,
        has_one = pool,
        seeds = [DEPOSIT_SEED, pool.key().as_ref(), deposit.commitment.as_ref()],
        bump = deposit.bump,
    )]
    pub deposit: Box<Account<'info, Deposit>>,
}

pub fn process_decline_deposit(ctx: Context<DeclineDeposit>) -> Result<()> {
    let deposit = &mut ctx.accounts.deposit;
    require!(deposit.status == DepositStatus::Pending, BlindspotError::DepositNotPending); // REQ-20
    deposit.status = DepositStatus::Declined; // REQ-18

    emit!(DepositDeclined {
        pool: ctx.accounts.pool.key(),
        commitment: deposit.commitment,
    });
    Ok(())
}
