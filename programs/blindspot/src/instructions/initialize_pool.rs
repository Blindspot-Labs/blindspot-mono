use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::BlindspotError;
use crate::merkle;
use crate::program::Blindspot;
use crate::state::Pool;

/// IX-01. Implements REQ-01 to REQ-07, REQ-48 and REQ-49.
///
/// `mint` comes first and is typed as a classic SPL Token mint, so a Token-2022 mint is
/// refused with Anchor's AccountOwnedByWrongProgram (3007) before anything is created (REQ-07).
/// `pool` and `vault` use init_if_needed so a second creation reaches the handler
/// and fails with PoolAlreadyExists (REQ-06) instead of a system error.
/// Only the program's upgrade authority (the team wallet) may sign, so nobody can take
/// the one pool per token and amount before us (REQ-48).
#[derive(Accounts)]
#[instruction(deposit_amount: u64)]
pub struct InitializePool<'info> {
    pub mint: Box<Account<'info, Mint>>,

    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init_if_needed,
        payer = admin,
        space = 8 + Pool::INIT_SPACE,
        seeds = [POOL_SEED, mint.key().as_ref(), &deposit_amount.to_le_bytes()],
        bump,
    )]
    pub pool: Box<Account<'info, Pool>>,

    #[account(
        init_if_needed,
        payer = admin,
        seeds = [VAULT_SEED, pool.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = pool,
        token::token_program = token_program,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,

    #[account(constraint = program.programdata_address()? == Some(program_data.key()))]
    pub program: Program<'info, Blindspot>,

    #[account(
        constraint = program_data.upgrade_authority_address == Some(admin.key())
            @ BlindspotError::NotUpgradeAuthority,
    )]
    pub program_data: Account<'info, ProgramData>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn process_initialize_pool(
    ctx: Context<InitializePool>,
    deposit_amount: u64,
    max_relayer_fee: u64,
    pending_timeout: i64,
    screener: Pubkey,
) -> Result<()> {
    let pool = &mut ctx.accounts.pool;
    require!(pool.admin == Pubkey::default(), BlindspotError::PoolAlreadyExists); // REQ-06
    require!(deposit_amount > 0, BlindspotError::ZeroDepositAmount); // REQ-03
    require!(max_relayer_fee < deposit_amount, BlindspotError::FeeNotBelowDepositAmount); // REQ-04
    require!(pending_timeout > 0, BlindspotError::InvalidPendingTimeout); // REQ-05
    require!(screener != Pubkey::default(), BlindspotError::InvalidScreener); // REQ-49

    // REQ-01
    pool.admin = ctx.accounts.admin.key();
    pool.screener = screener;
    pool.mint = ctx.accounts.mint.key();
    pool.deposit_amount = deposit_amount;
    pool.max_relayer_fee = max_relayer_fee;
    pool.pending_timeout = pending_timeout;
    pool.withdrawals = 0;
    pool.bump = ctx.bumps.pool;
    pool.vault_bump = ctx.bumps.vault;

    // REQ-02
    merkle::init_tree(pool);
    Ok(())
}
