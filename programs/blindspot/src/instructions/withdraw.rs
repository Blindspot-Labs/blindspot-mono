use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::BlindspotError;
use crate::state::{Nullifier, Pool};

/// IX-05. Implements REQ-22 to REQ-32; shares REQ-42, REQ-43, REQ-44, REQ-46.
#[derive(Accounts)]
#[instruction(
    proof_a: [u8; 64],
    proof_b: [u8; 128],
    proof_c: [u8; 64],
    root: [u8; 32],
    nullifier_hash: [u8; 32],
)]
pub struct Withdraw<'info> {
    #[account(mut)]
    pub relayer: Signer<'info>,

    #[account(mut, has_one = mint)]
    pub pool: Box<Account<'info, Pool>>,

    #[account(mut, seeds = [VAULT_SEED, pool.key().as_ref()], bump = pool.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,

    /// Created here; fails if it already exists. Track A: check emptiness first so the
    /// error is NoteAlreadySpent (REQ-29) instead of the system "already in use" error.
    #[account(
        init,
        payer = relayer,
        space = 8 + Nullifier::INIT_SPACE,
        seeds = [NULLIFIER_SEED, pool.key().as_ref(), nullifier_hash.as_ref()],
        bump,
    )]
    pub nullifier: Box<Account<'info, Nullifier>>,

    /// CHECK: any wallet. Its address is bound into the proof as two public inputs.
    pub recipient: UncheckedAccount<'info>,

    #[account(
        init_if_needed,
        payer = relayer,
        associated_token::mint = mint,
        associated_token::authority = recipient,
        associated_token::token_program = token_program,
    )]
    pub recipient_token: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = relayer,
        associated_token::mint = mint,
        associated_token::authority = relayer,
        associated_token::token_program = token_program,
    )]
    pub relayer_token: Box<Account<'info, TokenAccount>>,

    pub mint: Box<Account<'info, Mint>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[allow(clippy::too_many_arguments)]
pub fn process_withdraw(
    _ctx: Context<Withdraw>,
    _proof_a: [u8; 64],
    _proof_b: [u8; 128],
    _proof_c: [u8; 64],
    _root: [u8; 32],
    _nullifier_hash: [u8; 32],
    _fee: u64,
) -> Result<()> {
    // TODO(Track A), in this order: public inputs < FIELD_MODULUS (REQ-31), fee <= max (REQ-30),
    // root in history (REQ-28), Groth16 verify with groth16-solana (REQ-27), then pay recipient
    // (REQ-22) and relayer (REQ-23) signed by the pool PDA, count the withdrawal, emit Withdrawal
    // without the commitment (REQ-46).
    err!(BlindspotError::NotImplemented)
}
