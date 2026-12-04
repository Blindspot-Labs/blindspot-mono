use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::constants::*;
use crate::error::BlindspotError;
use crate::events::DepositRefunded;
use crate::state::{Deposit, DepositStatus, Pool};

/// IX-06. Implements REQ-33 to REQ-39; shares REQ-42, REQ-44, REQ-45.
#[derive(Accounts)]
pub struct ReclaimDeposit<'info> {
    pub payer: Signer<'info>,

    #[account(has_one = mint)]
    pub pool: Box<Account<'info, Pool>>,

    #[account(
        mut,
        has_one = pool,
        has_one = payer @ BlindspotError::NotDepositPayer,
        seeds = [DEPOSIT_SEED, pool.key().as_ref(), deposit.commitment.as_ref()],
        bump = deposit.bump,
    )]
    pub deposit: Box<Account<'info, Deposit>>,

    #[account(mut, seeds = [VAULT_SEED, pool.key().as_ref()], bump = pool.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,

    #[account(mut, token::mint = mint, token::authority = payer)]
    pub payer_token: Box<Account<'info, TokenAccount>>,

    pub mint: Box<Account<'info, Mint>>,
    pub token_program: Program<'info, Token>,
}

pub fn process_reclaim_deposit(ctx: Context<ReclaimDeposit>) -> Result<()> {
    let deposit = &ctx.accounts.deposit;
    match deposit.status {
        DepositStatus::Approved => return err!(BlindspotError::DepositApproved), // REQ-37
        DepositStatus::Refunded => return err!(BlindspotError::DepositAlreadyRefunded), // REQ-39
        DepositStatus::Pending => {
            // REQ-35, REQ-38: pending deposits only once they have waited longer than the timeout.
            let now = Clock::get()?.unix_timestamp;
            let unlocks_at = deposit
                .created_at
                .checked_add(ctx.accounts.pool.pending_timeout)
                .ok_or(BlindspotError::PendingTimeoutNotPassed)?;
            require!(now > unlocks_at, BlindspotError::PendingTimeoutNotPassed);
        }
        DepositStatus::Declined => {} // REQ-34
    }

    // REQ-34, REQ-35: refund the full deposit amount, signed by the pool PDA.
    let pool = &ctx.accounts.pool;
    let amount_bytes = pool.deposit_amount.to_le_bytes();
    let signer_seeds: &[&[&[u8]]] = &[&[POOL_SEED, pool.mint.as_ref(), &amount_bytes, &[pool.bump]]];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.payer_token.to_account_info(),
                authority: pool.to_account_info(),
            },
            signer_seeds,
        ),
        pool.deposit_amount,
        ctx.accounts.mint.decimals,
    )?;

    // REQ-36
    let deposit = &mut ctx.accounts.deposit;
    deposit.status = DepositStatus::Refunded;
    emit!(DepositRefunded {
        pool: deposit.pool,
        commitment: deposit.commitment,
        payer: deposit.payer,
    });
    Ok(())
}
