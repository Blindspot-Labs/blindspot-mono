use anchor_lang::prelude::*;

use crate::error::BlindspotError;
use crate::events::ScreenerChanged;
use crate::state::Pool;

/// IX-07. Implements REQ-40, REQ-41, REQ-50; shares REQ-47 (changes only the screener).
#[derive(Accounts)]
pub struct SetScreener<'info> {
    pub admin: Signer<'info>,

    #[account(mut, has_one = admin @ BlindspotError::NotAdmin)]
    pub pool: Box<Account<'info, Pool>>,
}

pub fn process_set_screener(ctx: Context<SetScreener>, new_screener: Pubkey) -> Result<()> {
    require!(new_screener != Pubkey::default(), BlindspotError::InvalidScreener); // REQ-50
    let pool = &mut ctx.accounts.pool;
    pool.screener = new_screener; // REQ-41
    emit!(ScreenerChanged {
        pool: pool.key(),
        screener: new_screener,
    });
    Ok(())
}
