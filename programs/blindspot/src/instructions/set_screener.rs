use anchor_lang::prelude::*;

use crate::error::BlindspotError;
use crate::state::Pool;

/// IX-07. Implements REQ-40, REQ-41; shares REQ-47 (changes only the screener).
#[derive(Accounts)]
pub struct SetScreener<'info> {
    pub admin: Signer<'info>,

    #[account(mut, has_one = admin @ BlindspotError::NotAdmin)]
    pub pool: Box<Account<'info, Pool>>,
}

pub fn process_set_screener(_ctx: Context<SetScreener>, _new_screener: Pubkey) -> Result<()> {
    // TODO(Track A): set pool.screener (REQ-41), emit ScreenerChanged.
    err!(BlindspotError::NotImplemented)
}
