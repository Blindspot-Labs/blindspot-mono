use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::constants::*;
use crate::error::BlindspotError;
use crate::events::DepositMade;
use crate::state::{Deposit, DepositStatus, Pool};

/// IX-02. Implements REQ-08 to REQ-13; shares REQ-42.
///
/// `deposit` uses init_if_needed so a repeated commitment reaches the handler and fails with
/// DepositAlreadyExists (REQ-10) instead of a system error.
#[derive(Accounts)]
#[instruction(commitment: [u8; 32])]
pub struct MakeDeposit<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(has_one = mint @ BlindspotError::WrongMint)]
    pub pool: Box<Account<'info, Pool>>,

    #[account(
        init_if_needed,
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

pub fn process_deposit(ctx: Context<MakeDeposit>, commitment: [u8; 32]) -> Result<()> {
    let accounts = &ctx.accounts;
    require!(accounts.deposit.pool == Pubkey::default(), BlindspotError::DepositAlreadyExists); // REQ-10
    require!(
        commitment != [0u8; 32] && is_canonical(&commitment),
        BlindspotError::InvalidCommitment
    ); // REQ-11
    let amount = accounts.pool.deposit_amount;
    require!(accounts.payer_token.amount >= amount, BlindspotError::InsufficientFunds); // REQ-13

    // REQ-08
    token::transfer_checked(
        CpiContext::new(
            accounts.token_program.key(),
            TransferChecked {
                from: accounts.payer_token.to_account_info(),
                mint: accounts.mint.to_account_info(),
                to: accounts.vault.to_account_info(),
                authority: accounts.payer.to_account_info(),
            },
        ),
        amount,
        accounts.mint.decimals,
    )?;

    // REQ-09
    let pool_key = accounts.pool.key();
    let payer_key = accounts.payer.key();
    let deposit = &mut ctx.accounts.deposit;
    deposit.pool = pool_key;
    deposit.payer = payer_key;
    deposit.commitment = commitment;
    deposit.status = DepositStatus::Pending;
    deposit.created_at = Clock::get()?.unix_timestamp;
    deposit.leaf_index = UNAPPROVED_LEAF;
    deposit.bump = ctx.bumps.deposit;

    emit!(DepositMade {
        pool: pool_key,
        commitment,
        payer: payer_key,
    });
    Ok(())
}
