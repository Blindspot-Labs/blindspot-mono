use anchor_lang::prelude::*;
use anchor_spl::associated_token::{self, get_associated_token_address, AssociatedToken};
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};
use groth16_solana::groth16::Groth16Verifier;

use crate::constants::*;
use crate::error::BlindspotError;
use crate::events::Withdrawal;
use crate::merkle;
use crate::state::{Nullifier, Pool};
use crate::vk::VERIFYINGKEY;

/// Number of public inputs of the withdraw circuit (docs/INTERFACES.md section 4).
pub const NR_PUBLIC_INPUTS: usize = 7;

/// IX-05. Implements REQ-22 to REQ-32; shares REQ-42, REQ-43, REQ-44, REQ-46.
///
/// Never reads or writes a Deposit account, and its event carries no commitment (REQ-46).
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

    /// Exists once its note is spent (REQ-24). init_if_needed so a second withdrawal reaches
    /// the handler and fails with NoteAlreadySpent (REQ-29) instead of a system error.
    #[account(
        init_if_needed,
        payer = relayer,
        space = 8 + Nullifier::INIT_SPACE,
        seeds = [NULLIFIER_SEED, pool.key().as_ref(), nullifier_hash.as_ref()],
        bump,
    )]
    pub nullifier: Box<Account<'info, Nullifier>>,

    /// CHECK: any wallet. Its address is bound into the proof as two public inputs.
    pub recipient: UncheckedAccount<'info>,

    /// CHECK: must be the recipient's associated token account for the pool's mint (REQ-32);
    /// checked and created if missing in the handler.
    #[account(mut)]
    pub recipient_token: UncheckedAccount<'info>,

    /// CHECK: must be the relayer's associated token account for the pool's mint;
    /// checked and created if missing in the handler.
    #[account(mut)]
    pub relayer_token: UncheckedAccount<'info>,

    pub mint: Box<Account<'info, Mint>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// Left-pads a 16-byte half of an address to a 32-byte big-endian field element.
fn half(bytes: &[u8]) -> [u8; 32] {
    let mut out = [0u8; 32];
    out[16..].copy_from_slice(bytes);
    out
}

/// Public inputs in circuit order: root, nullifier_hash, recipient hi/lo, relayer hi/lo, fee.
pub fn public_inputs(
    root: &[u8; 32],
    nullifier_hash: &[u8; 32],
    recipient: &Pubkey,
    relayer: &Pubkey,
    fee: u64,
) -> [[u8; 32]; NR_PUBLIC_INPUTS] {
    let r = recipient.to_bytes();
    let l = relayer.to_bytes();
    let mut fee_be = [0u8; 32];
    fee_be[24..].copy_from_slice(&fee.to_be_bytes());
    [*root, *nullifier_hash, half(&r[..16]), half(&r[16..]), half(&l[..16]), half(&l[16..]), fee_be]
}

#[allow(clippy::too_many_arguments)]
pub fn process_withdraw(
    ctx: Context<Withdraw>,
    proof_a: [u8; 64],
    proof_b: [u8; 128],
    proof_c: [u8; 64],
    root: [u8; 32],
    nullifier_hash: [u8; 32],
    fee: u64,
) -> Result<()> {
    let pool = &ctx.accounts.pool;

    // REQ-31: root and nullifier hash are the only public inputs not built by the program.
    require!(
        is_canonical(&root) && is_canonical(&nullifier_hash),
        BlindspotError::NonCanonicalPublicInput
    );
    require!(fee <= pool.max_relayer_fee, BlindspotError::FeeTooHigh); // REQ-30
    require!(merkle::is_known_root(pool, &root), BlindspotError::UnknownRoot); // REQ-25, REQ-28
    require!(ctx.accounts.nullifier.pool == Pubkey::default(), BlindspotError::NoteAlreadySpent); // REQ-29

    // REQ-32: the payment must land in the recipient's own token account.
    let mint_key = ctx.accounts.mint.key();
    let recipient_key = ctx.accounts.recipient.key();
    let relayer_key = ctx.accounts.relayer.key();
    require_keys_eq!(
        ctx.accounts.recipient_token.key(),
        get_associated_token_address(&recipient_key, &mint_key),
        BlindspotError::WrongRecipientAccount
    );
    require_keys_eq!(
        ctx.accounts.relayer_token.key(),
        get_associated_token_address(&relayer_key, &mint_key),
        BlindspotError::WrongRecipientAccount
    );

    // REQ-27: the proof binds root, nullifier hash, recipient, relayer and fee.
    let inputs = public_inputs(&root, &nullifier_hash, &recipient_key, &relayer_key, fee);
    let mut verifier = Groth16Verifier::<NR_PUBLIC_INPUTS>::new(&proof_a, &proof_b, &proof_c, &inputs, &VERIFYINGKEY)
        .map_err(|_| error!(BlindspotError::InvalidProof))?;
    verifier.verify().map_err(|_| error!(BlindspotError::InvalidProof))?;

    // REQ-24: spend the note.
    let pool_key = pool.key();
    let nullifier = &mut ctx.accounts.nullifier;
    nullifier.pool = pool_key;
    nullifier.bump = ctx.bumps.nullifier;

    // Create the payout accounts if they do not exist yet; the relayer pays the rent.
    for (token_account, authority) in [
        (&ctx.accounts.recipient_token, ctx.accounts.recipient.to_account_info()),
        (&ctx.accounts.relayer_token, ctx.accounts.relayer.to_account_info()),
    ] {
        associated_token::create_idempotent(CpiContext::new(
            ctx.accounts.associated_token_program.key(),
            associated_token::Create {
                payer: ctx.accounts.relayer.to_account_info(),
                associated_token: token_account.to_account_info(),
                authority,
                mint: ctx.accounts.mint.to_account_info(),
                system_program: ctx.accounts.system_program.to_account_info(),
                token_program: ctx.accounts.token_program.to_account_info(),
            },
        ))?;
    }

    // REQ-22, REQ-23: pay out from the vault, signed by the pool PDA.
    let pool = &ctx.accounts.pool;
    let amount_bytes = pool.deposit_amount.to_le_bytes();
    let signer_seeds: &[&[&[u8]]] = &[&[POOL_SEED, pool.mint.as_ref(), &amount_bytes, &[pool.bump]]];
    let decimals = ctx.accounts.mint.decimals;
    let payouts = [
        (ctx.accounts.recipient_token.to_account_info(), pool.deposit_amount - fee),
        (ctx.accounts.relayer_token.to_account_info(), fee),
    ];
    for (to, amount) in payouts {
        if amount == 0 {
            continue;
        }
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to,
                    authority: pool.to_account_info(),
                },
                signer_seeds,
            ),
            amount,
            decimals,
        )?;
    }

    // REQ-43
    let pool = &mut ctx.accounts.pool;
    pool.withdrawals = pool.withdrawals.checked_add(1).ok_or(BlindspotError::InvalidProof)?;

    // REQ-46: no commitment or leaf index in the event.
    emit!(Withdrawal {
        pool: pool_key,
        nullifier_hash,
        recipient: recipient_key,
        relayer: relayer_key,
        fee,
    });
    Ok(())
}
