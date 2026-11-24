use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::BlindspotError;
use crate::state::{Deposit, Pool};

/// IX-02. Implements REQ-08 to REQ-13; shares REQ-42.
#[derive(Accounts)]
#[instruction(commitment: [u8; 32])]
pub struct MakeDeposit<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(has_one = mint @ BlindspotError::WrongMint)]
    pub pool: Box<Account<'info, Pool>>,

    #[account(
        init,
        payer = payer,
        space = 8 + Deposit::INIT_SPACE,
        seeds = [DEPOSIT_SEED, pool.key().as_ref(), commitment.as_ref()],
        bump,
    )]
    pub deposit: Box<Account<'info, Deposit>>,

    #[account(
        mut,
        constraint = payer_token.mint == pool.mint @ BlindspotError::WrongMint,
        token::authority = payer,
    )]
    pub payer_token: Box<Account<'info, TokenAccount>>,

    #[account(mut, seeds = [VAULT_SEED, pool.key().as_ref()], bump = pool.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,

    pub mint: Box<Account<'info, Mint>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn process_deposit(_ctx: Context<MakeDeposit>, _commitment: [u8; 32]) -> Result<()> {
    // TODO(Track A): check commitment is canonical and non-zero (REQ-11), balance (REQ-13),
    // transfer_checked payer_token -> vault (REQ-08), record pending deposit (REQ-09), emit DepositMade.
    err!(BlindspotError::NotImplemented)
}
