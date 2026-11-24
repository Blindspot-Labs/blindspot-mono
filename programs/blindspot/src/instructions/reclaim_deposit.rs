use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::BlindspotError;
use crate::state::{Deposit, Pool};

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

pub fn process_reclaim_deposit(_ctx: Context<ReclaimDeposit>) -> Result<()> {
    // TODO(Track A): refuse approved (REQ-37), refunded (REQ-39) and pending before timeout (REQ-38);
    // refund deposit_amount signed by the pool PDA (REQ-34, REQ-35), mark refunded (REQ-36),
    // emit DepositRefunded.
    err!(BlindspotError::NotImplemented)
}
