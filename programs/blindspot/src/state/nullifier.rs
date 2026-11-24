use anchor_lang::prelude::*;

/// PDA ["nullifier", pool, nullifier_hash].
/// Created by IX-05; never changed or closed. Its existence means the note is spent (REQ-24, REQ-29).
#[account]
#[derive(InitSpace)]
pub struct Nullifier {
    pub pool: Pubkey,
    pub bump: u8,
}
