//! Shared LiteSVM harness for the requirement tests.
//! The tests load target/deploy/blindspot.so, so run `anchor build` first.
#![allow(dead_code)]

use anchor_lang::{AccountDeserialize, InstructionData, ToAccountMetas};
use blindspot::constants::*;
use litesvm::types::FailedTransactionMetadata;
use litesvm::LiteSVM;
use litesvm_token::{CreateAssociatedTokenAccount, CreateMint, MintTo};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

pub use anchor_lang::prelude::Pubkey;
pub use anchor_lang::solana_program::instruction::Instruction;
pub use solana_instruction_error::InstructionError;
use solana_transaction_error::TransactionError;
pub use blindspot::error::BlindspotError;

pub const USDC: u64 = 1_000_000; // 6 decimals
pub const DEPOSIT_AMOUNT: u64 = 100 * USDC;
pub const MAX_FEE: u64 = USDC;
pub const TIMEOUT: i64 = 7 * 24 * 60 * 60;

pub struct Env {
    pub svm: LiteSVM,
    pub admin: Keypair,
    pub screener: Keypair,
    pub mint_authority: Keypair,
    pub mint: Pubkey,
}

pub fn program_id() -> Pubkey {
    blindspot::ID
}

pub const BPF_LOADER_UPGRADEABLE: Pubkey =
    Pubkey::from_str_const("BPFLoaderUpgradeab1e11111111111111111111111");

pub fn program_data_pda() -> Pubkey {
    Pubkey::find_program_address(&[program_id().as_ref()], &BPF_LOADER_UPGRADEABLE).0
}

/// LiteSVM deploys with no upgrade authority. Sets it to `authority` (REQ-48).
/// ProgramData layout: u32 tag, u64 slot, Option<Pubkey> (tag at byte 12, key at 13..45).
pub fn set_upgrade_authority(svm: &mut LiteSVM, authority: &Pubkey) {
    let address = program_data_pda();
    let mut account = svm.get_account(&address).expect("program data");
    account.data[12] = 1;
    account.data[13..45].copy_from_slice(authority.as_ref());
    svm.set_account(address, account).unwrap();
}

pub fn setup() -> Env {
    let mut svm = LiteSVM::new();
    let so = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/blindspot.so");
    svm.add_program_from_file(program_id(), so)
        .expect("run `anchor build` before the tests");

    let admin = Keypair::new();
    let screener = Keypair::new();
    let mint_authority = Keypair::new();
    for kp in [&admin, &screener, &mint_authority] {
        svm.airdrop(&kp.pubkey(), 100_000_000_000).unwrap();
    }
    set_upgrade_authority(&mut svm, &admin.pubkey());
    let mint = CreateMint::new(&mut svm, &mint_authority)
        .decimals(6)
        .send()
        .unwrap();
    Env { svm, admin, screener, mint_authority, mint }
}

pub fn pool_pda(mint: &Pubkey, deposit_amount: u64) -> Pubkey {
    Pubkey::find_program_address(
        &[POOL_SEED, mint.as_ref(), &deposit_amount.to_le_bytes()],
        &program_id(),
    )
    .0
}

pub fn vault_pda(pool: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[VAULT_SEED, pool.as_ref()], &program_id()).0
}

pub fn deposit_pda(pool: &Pubkey, commitment: &[u8; 32]) -> Pubkey {
    Pubkey::find_program_address(&[DEPOSIT_SEED, pool.as_ref(), commitment], &program_id()).0
}

pub fn nullifier_pda(pool: &Pubkey, nullifier_hash: &[u8; 32]) -> Pubkey {
    Pubkey::find_program_address(&[NULLIFIER_SEED, pool.as_ref(), nullifier_hash], &program_id()).0
}

pub fn send(svm: &mut LiteSVM, ix: Instruction, signers: &[&Keypair]) -> Result<(), FailedTransactionMetadata> {
    let payer = signers[0].pubkey();
    let msg = Message::new(&[ix], Some(&payer));
    let tx = Transaction::new(signers, msg, svm.latest_blockhash());
    let res = svm.send_transaction(tx).map(|_| ());
    svm.expire_blockhash();
    res
}

/// Custom program error code (6000 + variant) of a failed transaction, if any.
pub fn error_code(res: &Result<(), FailedTransactionMetadata>) -> Option<u32> {
    match res {
        Err(meta) => match &meta.err {
            TransactionError::InstructionError(_, InstructionError::Custom(c)) => Some(*c),
            _ => None,
        },
        Ok(()) => None,
    }
}

pub fn assert_err(res: Result<(), FailedTransactionMetadata>, expected: BlindspotError) {
    let want: u32 = expected.into();
    assert_eq!(error_code(&res), Some(want), "expected {:?}, got {:?}", want, res.err().map(|m| m.err));
}

pub fn read<T: AccountDeserialize>(svm: &LiteSVM, address: &Pubkey) -> T {
    let account = svm.get_account(address).expect("account not found");
    T::try_deserialize(&mut account.data.as_slice()).expect("failed to deserialize")
}

pub fn token_balance(svm: &LiteSVM, token_account: &Pubkey) -> u64 {
    let account = svm.get_account(token_account).expect("token account not found");
    // SPL token account layout: amount is the u64 at bytes 64..72.
    u64::from_le_bytes(account.data[64..72].try_into().unwrap())
}

/// A funded wallet with an associated token account holding `amount` of the test mint.
pub fn funded_user(env: &mut Env, amount: u64) -> (Keypair, Pubkey) {
    let user = Keypair::new();
    env.svm.airdrop(&user.pubkey(), 10_000_000_000).unwrap();
    let ata = CreateAssociatedTokenAccount::new(&mut env.svm, &user, &env.mint)
        .owner(&user.pubkey())
        .send()
        .unwrap();
    if amount > 0 {
        MintTo::new(&mut env.svm, &env.mint_authority, &env.mint, &ata, amount)
            .send()
            .unwrap();
    }
    (user, ata)
}

// ---------- instruction builders ----------

pub fn ix_initialize_pool(
    admin: &Pubkey,
    mint: &Pubkey,
    deposit_amount: u64,
    max_relayer_fee: u64,
    pending_timeout: i64,
    screener: &Pubkey,
) -> Instruction {
    let pool = pool_pda(mint, deposit_amount);
    Instruction {
        program_id: program_id(),
        accounts: blindspot::accounts::InitializePool {
            mint: *mint,
            admin: *admin,
            pool,
            vault: vault_pda(&pool),
            program: program_id(),
            program_data: program_data_pda(),
            token_program: anchor_spl::token::ID,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
        data: blindspot::instruction::InitializePool {
            deposit_amount,
            max_relayer_fee,
            pending_timeout,
            screener: *screener,
        }
        .data(),
    }
}

pub fn ix_set_screener(admin: &Pubkey, pool: &Pubkey, new_screener: &Pubkey) -> Instruction {
    Instruction {
        program_id: program_id(),
        accounts: blindspot::accounts::SetScreener { admin: *admin, pool: *pool }.to_account_metas(None),
        data: blindspot::instruction::SetScreener { new_screener: *new_screener }.data(),
    }
}

/// Creates the default test pool (100 USDC, 1 USDC max fee, 7 days) and returns its address.
pub fn create_default_pool(env: &mut Env) -> Pubkey {
    let ix = ix_initialize_pool(
        &env.admin.pubkey(),
        &env.mint,
        DEPOSIT_AMOUNT,
        MAX_FEE,
        TIMEOUT,
        &env.screener.pubkey(),
    );
    let admin = env.admin.insecure_clone();
    send(&mut env.svm, ix, &[&admin]).expect("create pool");
    pool_pda(&env.mint, DEPOSIT_AMOUNT)
}

// ---------- clock ----------

pub fn now(svm: &LiteSVM) -> i64 {
    svm.get_sysvar::<solana_clock::Clock>().unix_timestamp
}

/// Moves the cluster clock forward by `seconds`.
pub fn advance_clock(svm: &mut LiteSVM, seconds: i64) {
    let mut clock = svm.get_sysvar::<solana_clock::Clock>();
    clock.unix_timestamp += seconds;
    svm.set_sysvar(&clock);
}

// ---------- deposits and screening ----------

/// A valid commitment: the field element `n` (big-endian), non-zero and below the modulus.
pub fn commitment(n: u64) -> [u8; 32] {
    let mut c = [0u8; 32];
    c[24..].copy_from_slice(&n.to_be_bytes());
    c
}

pub fn ix_deposit(payer: &Pubkey, pool: &Pubkey, mint: &Pubkey, payer_token: &Pubkey, commitment: [u8; 32]) -> Instruction {
    Instruction {
        program_id: program_id(),
        accounts: blindspot::accounts::MakeDeposit {
            payer: *payer,
            pool: *pool,
            deposit: deposit_pda(pool, &commitment),
            payer_token: *payer_token,
            vault: vault_pda(pool),
            mint: *mint,
            token_program: anchor_spl::token::ID,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
        data: blindspot::instruction::Deposit { commitment }.data(),
    }
}

pub fn ix_approve(screener: &Pubkey, pool: &Pubkey, commitment: &[u8; 32]) -> Instruction {
    Instruction {
        program_id: program_id(),
        accounts: blindspot::accounts::ApproveDeposit {
            screener: *screener,
            pool: *pool,
            deposit: deposit_pda(pool, commitment),
        }
        .to_account_metas(None),
        data: blindspot::instruction::ApproveDeposit {}.data(),
    }
}

pub fn ix_decline(screener: &Pubkey, pool: &Pubkey, commitment: &[u8; 32]) -> Instruction {
    Instruction {
        program_id: program_id(),
        accounts: blindspot::accounts::DeclineDeposit {
            screener: *screener,
            pool: *pool,
            deposit: deposit_pda(pool, commitment),
        }
        .to_account_metas(None),
        data: blindspot::instruction::DeclineDeposit {}.data(),
    }
}

pub fn ix_reclaim(payer: &Pubkey, pool: &Pubkey, mint: &Pubkey, payer_token: &Pubkey, commitment: &[u8; 32]) -> Instruction {
    Instruction {
        program_id: program_id(),
        accounts: blindspot::accounts::ReclaimDeposit {
            payer: *payer,
            pool: *pool,
            deposit: deposit_pda(pool, commitment),
            vault: vault_pda(pool),
            payer_token: *payer_token,
            mint: *mint,
            token_program: anchor_spl::token::ID,
        }
        .to_account_metas(None),
        data: blindspot::instruction::ReclaimDeposit {}.data(),
    }
}

/// A pool plus one payer holding `balance`, who has deposited `commitment(1)`.
pub struct Deposited {
    pub env: Env,
    pub pool: Pubkey,
    pub payer: Keypair,
    pub payer_token: Pubkey,
    pub commitment: [u8; 32],
}

pub fn pool_with_deposit(balance: u64) -> Deposited {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let (payer, payer_token) = funded_user(&mut env, balance);
    let c = commitment(1);
    let ix = ix_deposit(&payer.pubkey(), &pool, &env.mint, &payer_token, c);
    send(&mut env.svm, ix, &[&payer]).expect("deposit");
    Deposited { env, pool, payer, payer_token, commitment: c }
}

impl Deposited {
    pub fn approve(&mut self) -> Result<(), FailedTransactionMetadata> {
        let screener = self.env.screener.insecure_clone();
        let ix = ix_approve(&screener.pubkey(), &self.pool, &self.commitment);
        send(&mut self.env.svm, ix, &[&screener])
    }

    pub fn decline(&mut self) -> Result<(), FailedTransactionMetadata> {
        let screener = self.env.screener.insecure_clone();
        let ix = ix_decline(&screener.pubkey(), &self.pool, &self.commitment);
        send(&mut self.env.svm, ix, &[&screener])
    }

    pub fn reclaim(&mut self) -> Result<(), FailedTransactionMetadata> {
        let ix = ix_reclaim(&self.payer.pubkey(), &self.pool, &self.env.mint, &self.payer_token, &self.commitment);
        let payer = self.payer.insecure_clone();
        send(&mut self.env.svm, ix, &[&payer])
    }
}
