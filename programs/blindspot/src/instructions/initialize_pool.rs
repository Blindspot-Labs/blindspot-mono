use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::BlindspotError;
use crate::state::Pool;

/// IX-01. Implements REQ-01 to REQ-07.
#[derive(Accounts)]
#[instruction(deposit_amount: u64)]
pub struct InitializePool<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = 8 + Pool::INIT_SPACE,
        seeds = [POOL_SEED, mint.key().as_ref(), &deposit_amount.to_le_bytes()],
        bump,
    )]
    pub pool: Box<Account<'info, Pool>>,

    #[account(
        init,
        payer = admin,
        seeds = [VAULT_SEED, pool.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = pool,
        token::token_program = token_program,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,

    pub mint: Box<Account<'info, Mint>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn process_initialize_pool(
    _ctx: Context<InitializePool>,
    _deposit_amount: u64,
    _max_relayer_fee: u64,
    _pending_timeout: i64,
    _screener: Pubkey,
) -> Result<()> {
    // TODO(Track A): validate args (REQ-03..05), store config (REQ-01),
    // set filled_subtrees to the zero hashes and roots[0] to the empty root (REQ-02).
    err!(BlindspotError::NotImplemented)
}
