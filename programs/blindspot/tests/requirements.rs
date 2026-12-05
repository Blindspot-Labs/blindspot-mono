//! One test per requirement in docs/spec.pdf, named req_XX_<behaviour>.
//! Write the test first (it should fail), then implement until it passes.
//! Remove `#[ignore]` as each one is implemented. Run: cargo test -p blindspot
//! Run `anchor build` first: the tests load target/deploy/blindspot.so.

mod common;

use anchor_lang::AccountSerialize;
use common::fixtures;
use blindspot::state::{Deposit, DepositStatus, Pool};
use common::*;
use solana_signer::Signer;

// UC-01 Create a pool

#[test]
fn req_01_stores_pool_configuration() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let p: Pool = read(&env.svm, &pool);
    assert_eq!(p.admin, env.admin.pubkey());
    assert_eq!(p.screener, env.screener.pubkey());
    assert_eq!(p.mint, env.mint);
    assert_eq!(p.deposit_amount, DEPOSIT_AMOUNT);
    assert_eq!(p.max_relayer_fee, MAX_FEE);
    assert_eq!(p.pending_timeout, TIMEOUT);
}

#[test]
fn req_02_starts_with_empty_approved_set() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let p: Pool = read(&env.svm, &pool);
    assert_eq!(p.next_leaf_index, 0);
    assert_eq!(p.roots[p.current_root_index as usize], blindspot::merkle::empty_root());
}

#[test]
fn req_03_refuses_zero_deposit_amount() {
    let mut env = setup();
    let ix = ix_initialize_pool(&env.admin.pubkey(), &env.mint, 0, 0, TIMEOUT, &env.screener.pubkey());
    let admin = env.admin.insecure_clone();
    assert_err(send(&mut env.svm, ix, &[&admin]), BlindspotError::ZeroDepositAmount);
}

#[test]
fn req_04_refuses_fee_not_below_deposit_amount() {
    let mut env = setup();
    let ix = ix_initialize_pool(&env.admin.pubkey(), &env.mint, DEPOSIT_AMOUNT, DEPOSIT_AMOUNT, TIMEOUT, &env.screener.pubkey());
    let admin = env.admin.insecure_clone();
    assert_err(send(&mut env.svm, ix, &[&admin]), BlindspotError::FeeNotBelowDepositAmount);
}

#[test]
fn req_05_refuses_non_positive_timeout() {
    let mut env = setup();
    let ix = ix_initialize_pool(&env.admin.pubkey(), &env.mint, DEPOSIT_AMOUNT, MAX_FEE, 0, &env.screener.pubkey());
    let admin = env.admin.insecure_clone();
    assert_err(send(&mut env.svm, ix, &[&admin]), BlindspotError::InvalidPendingTimeout);
}

#[test]
fn req_06_refuses_duplicate_pool() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let other_screener = solana_keypair::Keypair::new().pubkey();
    let ix = ix_initialize_pool(&env.admin.pubkey(), &env.mint, DEPOSIT_AMOUNT, MAX_FEE, TIMEOUT, &other_screener);
    let admin = env.admin.insecure_clone();
    assert_err(send(&mut env.svm, ix, &[&admin]), BlindspotError::PoolAlreadyExists);
    let p: Pool = read(&env.svm, &pool);
    assert_eq!(p.screener, env.screener.pubkey());
}

#[test]
fn req_07_refuses_non_classic_spl_token() {
    let mut env = setup();
    let token_2022 = Pubkey::from_str_const("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
    // A plain, initialised Token-2022 mint (82-byte base layout, no extensions).
    let mut data = vec![0u8; 82];
    data[0] = 1; // mint authority: Some
    data[4..36].copy_from_slice(env.mint_authority.pubkey().as_ref());
    data[44] = 6; // decimals
    data[45] = 1; // is_initialized
    let mint_2022 = Pubkey::new_unique();
    env.svm
        .set_account(
            mint_2022,
            solana_account::Account {
                lamports: 1_461_600,
                data,
                owner: token_2022,
                executable: false,
                rent_epoch: 0,
            },
        )
        .unwrap();
    let ix = ix_initialize_pool(&env.admin.pubkey(), &mint_2022, DEPOSIT_AMOUNT, MAX_FEE, TIMEOUT, &env.screener.pubkey());
    let admin = env.admin.insecure_clone();
    let res = send(&mut env.svm, ix, &[&admin]);
    let wrong_owner: u32 = anchor_lang::error::ErrorCode::AccountOwnedByWrongProgram.into();
    assert_eq!(error_code(&res), Some(wrong_owner));
    assert!(env.svm.get_account(&pool_pda(&mint_2022, DEPOSIT_AMOUNT)).is_none());
}

#[test]
fn req_48_only_upgrade_authority_may_create_pool() {
    let mut env = setup();
    let outsider = solana_keypair::Keypair::new();
    env.svm.airdrop(&outsider.pubkey(), 10_000_000_000).unwrap();
    let ix = ix_initialize_pool(&outsider.pubkey(), &env.mint, DEPOSIT_AMOUNT, MAX_FEE, TIMEOUT, &outsider.pubkey());
    assert_err(send(&mut env.svm, ix, &[&outsider]), BlindspotError::NotUpgradeAuthority);
    assert!(env.svm.get_account(&pool_pda(&env.mint, DEPOSIT_AMOUNT)).is_none());
}

#[test]
fn req_49_refuses_empty_screener_at_creation() {
    let mut env = setup();
    let ix = ix_initialize_pool(&env.admin.pubkey(), &env.mint, DEPOSIT_AMOUNT, MAX_FEE, TIMEOUT, &Pubkey::default());
    let admin = env.admin.insecure_clone();
    assert_err(send(&mut env.svm, ix, &[&admin]), BlindspotError::InvalidScreener);
}

// UC-02 Pay a recipient

#[test]
fn req_08_moves_exact_deposit_amount() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let (payer, payer_token) = funded_user(&mut env, 250 * USDC);
    let ix = ix_deposit(&payer.pubkey(), &pool, &env.mint, &payer_token, commitment(1));
    send(&mut env.svm, ix, &[&payer]).unwrap();
    assert_eq!(token_balance(&env.svm, &payer_token), 150 * USDC);
    assert_eq!(token_balance(&env.svm, &vault_pda(&pool)), 100 * USDC);
}

#[test]
fn req_09_creates_pending_deposit_record() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let (payer, payer_token) = funded_user(&mut env, 250 * USDC);
    let t = now(&env.svm);
    let ix = ix_deposit(&payer.pubkey(), &pool, &env.mint, &payer_token, commitment(1));
    send(&mut env.svm, ix, &[&payer]).unwrap();
    let d: Deposit = read(&env.svm, &deposit_pda(&pool, &commitment(1)));
    assert_eq!(d.payer, payer.pubkey());
    assert_eq!(d.created_at, t);
    assert_eq!(d.status, DepositStatus::Pending);
}

#[test]
fn req_10_refuses_duplicate_commitment() {
    let mut d = pool_with_deposit(250 * USDC);
    let (other, other_token) = funded_user(&mut d.env, 250 * USDC);
    let ix = ix_deposit(&other.pubkey(), &d.pool, &d.env.mint, &other_token, d.commitment);
    assert_err(send(&mut d.env.svm, ix, &[&other]), BlindspotError::DepositAlreadyExists);
    assert_eq!(token_balance(&d.env.svm, &other_token), 250 * USDC);
    assert_eq!(token_balance(&d.env.svm, &vault_pda(&d.pool)), 100 * USDC);
}

#[test]
fn req_11_refuses_invalid_commitment() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let (payer, payer_token) = funded_user(&mut env, 250 * USDC);
    let ix = ix_deposit(&payer.pubkey(), &pool, &env.mint, &payer_token, blindspot::constants::FIELD_MODULUS);
    assert_err(send(&mut env.svm, ix, &[&payer]), BlindspotError::InvalidCommitment);
}

#[test]
fn req_12_refuses_wrong_token() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let payer = solana_keypair::Keypair::new();
    env.svm.airdrop(&payer.pubkey(), 10_000_000_000).unwrap();
    let other_mint = litesvm_token::CreateMint::new(&mut env.svm, &env.mint_authority).decimals(6).send().unwrap();
    let other_token = litesvm_token::CreateAssociatedTokenAccount::new(&mut env.svm, &payer, &other_mint)
        .owner(&payer.pubkey())
        .send()
        .unwrap();
    litesvm_token::MintTo::new(&mut env.svm, &env.mint_authority, &other_mint, &other_token, 250 * USDC).send().unwrap();
    let ix = ix_deposit(&payer.pubkey(), &pool, &env.mint, &other_token, commitment(1));
    assert_err(send(&mut env.svm, ix, &[&payer]), BlindspotError::WrongMint);
}

#[test]
fn req_13_refuses_insufficient_funds() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let (payer, payer_token) = funded_user(&mut env, 99 * USDC);
    let ix = ix_deposit(&payer.pubkey(), &pool, &env.mint, &payer_token, commitment(1));
    assert_err(send(&mut env.svm, ix, &[&payer]), BlindspotError::InsufficientFunds);
    assert_eq!(token_balance(&env.svm, &payer_token), 99 * USDC);
}

// UC-03 Screen a deposit

#[test]
fn req_14_only_screener_may_approve() {
    let mut d = pool_with_deposit(250 * USDC);
    let intruder = d.payer.insecure_clone();
    let ix = ix_approve(&intruder.pubkey(), &d.pool, &d.commitment);
    assert_err(send(&mut d.env.svm, ix, &[&intruder]), BlindspotError::NotScreener);
    let dep: Deposit = read(&d.env.svm, &deposit_pda(&d.pool, &d.commitment));
    assert_eq!(dep.status, DepositStatus::Pending);
}

#[test]
fn req_15_only_screener_may_decline() {
    let mut d = pool_with_deposit(250 * USDC);
    let intruder = d.payer.insecure_clone();
    let ix = ix_decline(&intruder.pubkey(), &d.pool, &d.commitment);
    assert_err(send(&mut d.env.svm, ix, &[&intruder]), BlindspotError::NotScreener);
    let dep: Deposit = read(&d.env.svm, &deposit_pda(&d.pool, &d.commitment));
    assert_eq!(dep.status, DepositStatus::Pending);
}

#[test]
fn req_16_approval_adds_commitment_to_set() {
    let mut d = pool_with_deposit(250 * USDC);
    d.approve().unwrap();
    let p: Pool = read(&d.env.svm, &d.pool);
    assert_eq!(p.next_leaf_index, 1);
    // Root of a depth-20 tree holding only C at leaf 0.
    let mut expected = d.commitment;
    for level in 0..blindspot::constants::TREE_DEPTH {
        expected = blindspot::merkle::hash_pair(&expected, &blindspot::merkle::ZEROS[level]).unwrap();
    }
    assert_eq!(p.roots[p.current_root_index as usize], expected);
}

#[test]
fn req_17_approval_marks_approved() {
    let mut d = pool_with_deposit(250 * USDC);
    d.approve().unwrap();
    let dep: Deposit = read(&d.env.svm, &deposit_pda(&d.pool, &d.commitment));
    assert_eq!(dep.status, DepositStatus::Approved);
    assert_eq!(dep.leaf_index, 0);
}

#[test]
fn req_18_decline_marks_declined() {
    let mut d = pool_with_deposit(250 * USDC);
    d.decline().unwrap();
    let dep: Deposit = read(&d.env.svm, &deposit_pda(&d.pool, &d.commitment));
    assert_eq!(dep.status, DepositStatus::Declined);
}

#[test]
fn req_19_refuses_approving_non_pending() {
    let mut d = pool_with_deposit(250 * USDC);
    d.decline().unwrap();
    assert_err(d.approve(), BlindspotError::DepositNotPending);
}

#[test]
fn req_20_refuses_declining_non_pending() {
    let mut d = pool_with_deposit(250 * USDC);
    d.approve().unwrap();
    assert_err(d.decline(), BlindspotError::DepositNotPending);
}

#[test]
fn req_21_refuses_approval_when_set_full() {
    let mut d = pool_with_deposit(250 * USDC);
    // Mark the tree as full instead of approving 2^20 deposits.
    let mut account = d.env.svm.get_account(&d.pool).unwrap();
    let mut p: Pool = read(&d.env.svm, &d.pool);
    p.next_leaf_index = 1 << blindspot::constants::TREE_DEPTH;
    let mut data = Vec::new();
    p.try_serialize(&mut data).unwrap();
    account.data[..data.len()].copy_from_slice(&data);
    d.env.svm.set_account(d.pool, account).unwrap();
    assert_err(d.approve(), BlindspotError::ApprovedSetFull);
}

// UC-04 Withdraw privately

#[test]
fn req_22_pays_recipient_amount_minus_fee() {
    let mut w = pool_with_fixture_note();
    let cu = w.withdraw_as_fixture_relayer().expect("withdraw");
    println!("withdraw compute units: {cu}");
    let recipient_token = ata(&w.fixture.recipient, &w.env.mint);
    assert_eq!(token_balance(&w.env.svm, &recipient_token), DEPOSIT_AMOUNT - w.fixture.fee); // 99.5 USDC
}

#[test]
fn req_23_pays_relayer_fee() {
    let mut w = pool_with_fixture_note();
    w.withdraw_as_fixture_relayer().expect("withdraw");
    let relayer_token = ata(&w.fixture.relayer, &w.env.mint);
    assert_eq!(token_balance(&w.env.svm, &relayer_token), w.fixture.fee); // 0.5 USDC
    assert_eq!(token_balance(&w.env.svm, &vault_pda(&w.pool)), 0);
}

#[test]
fn req_24_marks_note_spent() {
    let mut w = pool_with_fixture_note();
    w.withdraw_as_fixture_relayer().expect("withdraw");
    let n: blindspot::state::Nullifier = read(&w.env.svm, &nullifier_pda(&w.pool, &w.fixture.nullifier_hash));
    assert_eq!(n.pool, w.pool);
}

#[test]
fn req_25_accepts_latest_30_versions() {
    let mut w = pool_with_fixture_note();
    // 29 more approvals: the fixture's root is now the oldest of the 30 kept.
    let (payer, payer_token) = funded_user(&mut w.env, 29 * DEPOSIT_AMOUNT);
    let screener = w.env.screener.insecure_clone();
    for n in 0..29 {
        let c = commitment(1_000 + n);
        let ix = ix_deposit(&payer.pubkey(), &w.pool, &w.env.mint, &payer_token, c);
        send(&mut w.env.svm, ix, &[&payer]).unwrap();
        send(&mut w.env.svm, ix_approve(&screener.pubkey(), &w.pool, &c), &[&screener]).unwrap();
    }
    w.withdraw_as_fixture_relayer().expect("proof against the 30th-latest root is accepted");
}

#[test]
fn req_26_any_wallet_may_submit_valid_proof() {
    // The submitting relayer is neither the recipient nor the payer; the recipient is paid.
    let mut w = pool_with_fixture_note();
    assert_ne!(w.fixture.relayer, w.fixture.recipient);
    w.withdraw_as_fixture_relayer().expect("withdraw");
    let recipient_token = ata(&w.fixture.recipient, &w.env.mint);
    assert!(token_balance(&w.env.svm, &recipient_token) > 0);
}

#[test]
fn req_27_refuses_invalid_proof() {
    // The fixture proof names recipient W; submit it naming recipient X instead.
    let mut w = pool_with_fixture_note();
    let x = Pubkey::new_unique();
    let mut args = w.args();
    args.recipient = x;
    args.recipient_token = ata(&x, &w.env.mint);
    assert_err_cu(w.withdraw(&args), BlindspotError::InvalidProof);
    assert_eq!(token_balance(&w.env.svm, &vault_pda(&w.pool)), DEPOSIT_AMOUNT);
}

#[test]
fn req_28_refuses_version_older_than_30() {
    let mut w = pool_with_fixture_note();
    // Approve 30 more deposits, pushing the fixture's root out of the 30-root history.
    let (payer, payer_token) = funded_user(&mut w.env, 30 * DEPOSIT_AMOUNT);
    let screener = w.env.screener.insecure_clone();
    for n in 0..30 {
        let c = commitment(1_000 + n);
        let ix = ix_deposit(&payer.pubkey(), &w.pool, &w.env.mint, &payer_token, c);
        send(&mut w.env.svm, ix, &[&payer]).unwrap();
        send(&mut w.env.svm, ix_approve(&screener.pubkey(), &w.pool, &c), &[&screener]).unwrap();
    }
    assert_err_cu(w.withdraw(&w.args()), BlindspotError::UnknownRoot);
}

#[test]
fn req_29_refuses_spent_note() {
    // A real double spend: withdraw once, then submit the same note again.
    let mut w = pool_with_fixture_note();
    w.withdraw_as_fixture_relayer().expect("first withdraw");
    let err = w.withdraw_as_fixture_relayer();
    assert_err_cu(err, BlindspotError::NoteAlreadySpent);
}

#[test]
fn req_29_refuses_spent_note_record() {
    // Mark the fixture note as spent by creating its nullifier record directly.
    let mut w = pool_with_fixture_note();
    let address = nullifier_pda(&w.pool, &w.fixture.nullifier_hash);
    let bump = Pubkey::find_program_address(
        &[blindspot::constants::NULLIFIER_SEED, w.pool.as_ref(), &w.fixture.nullifier_hash],
        &program_id(),
    )
    .1;
    let mut data = Vec::new();
    blindspot::state::Nullifier { pool: w.pool, bump }.try_serialize(&mut data).unwrap();
    w.env.svm
        .set_account(
            address,
            solana_account::Account { lamports: 10_000_000, data, owner: program_id(), executable: false, rent_epoch: 0 },
        )
        .unwrap();
    assert_err_cu(w.withdraw(&w.args()), BlindspotError::NoteAlreadySpent);
    assert_eq!(token_balance(&w.env.svm, &vault_pda(&w.pool)), DEPOSIT_AMOUNT);
}

#[test]
fn req_30_refuses_fee_above_maximum() {
    let mut w = pool_with_fixture_note();
    let mut args = w.args();
    args.fee = MAX_FEE + USDC / 2; // 1.5 USDC, maximum is 1 USDC
    assert_err_cu(w.withdraw(&args), BlindspotError::FeeTooHigh);
}

#[test]
fn req_31_refuses_non_canonical_public_input() {
    let mut w = pool_with_fixture_note();
    let mut args = w.args();
    args.nullifier_hash = fixtures::add_be(&w.fixture.nullifier_hash, &blindspot::constants::FIELD_MODULUS);
    assert_err_cu(w.withdraw(&args), BlindspotError::NonCanonicalPublicInput);
}

#[test]
fn req_32_refuses_payment_not_reaching_recipient() {
    let mut w = pool_with_fixture_note();
    let mut args = w.args();
    args.recipient_token = ata(&Pubkey::new_unique(), &w.env.mint); // belongs to X, not W
    assert_err_cu(w.withdraw(&args), BlindspotError::WrongRecipientAccount);
}

// UC-05 Reclaim a deposit

#[test]
fn req_33_only_payer_may_reclaim() {
    let mut d = pool_with_deposit(250 * USDC);
    d.decline().unwrap();
    let (other, other_token) = funded_user(&mut d.env, 0);
    let ix = ix_reclaim(&other.pubkey(), &d.pool, &d.env.mint, &other_token, &d.commitment);
    assert_err(send(&mut d.env.svm, ix, &[&other]), BlindspotError::NotDepositPayer);
    assert_eq!(token_balance(&d.env.svm, &vault_pda(&d.pool)), 100 * USDC);
}

#[test]
fn req_34_refunds_declined_deposit() {
    let mut d = pool_with_deposit(250 * USDC);
    d.decline().unwrap();
    assert_eq!(token_balance(&d.env.svm, &d.payer_token), 150 * USDC);
    d.reclaim().unwrap();
    assert_eq!(token_balance(&d.env.svm, &d.payer_token), 250 * USDC);
}

#[test]
fn req_35_refunds_timed_out_pending_deposit() {
    let mut d = pool_with_deposit(250 * USDC);
    advance_clock(&mut d.env.svm, TIMEOUT + 1);
    d.reclaim().unwrap();
    assert_eq!(token_balance(&d.env.svm, &d.payer_token), 250 * USDC);
}

#[test]
fn req_36_reclaim_marks_refunded() {
    let mut d = pool_with_deposit(250 * USDC);
    d.decline().unwrap();
    d.reclaim().unwrap();
    let dep: Deposit = read(&d.env.svm, &deposit_pda(&d.pool, &d.commitment));
    assert_eq!(dep.status, DepositStatus::Refunded);
}

#[test]
fn req_37_refuses_reclaiming_approved() {
    let mut d = pool_with_deposit(250 * USDC);
    d.approve().unwrap();
    advance_clock(&mut d.env.svm, TIMEOUT + 1);
    assert_err(d.reclaim(), BlindspotError::DepositApproved);
}

#[test]
fn req_38_refuses_reclaim_before_timeout() {
    let mut d = pool_with_deposit(250 * USDC);
    advance_clock(&mut d.env.svm, 6 * 24 * 60 * 60);
    assert_err(d.reclaim(), BlindspotError::PendingTimeoutNotPassed);
}

#[test]
fn req_39_refuses_reclaiming_refunded() {
    let mut d = pool_with_deposit(250 * USDC);
    d.decline().unwrap();
    d.reclaim().unwrap();
    assert_err(d.reclaim(), BlindspotError::DepositAlreadyRefunded);
    assert_eq!(token_balance(&d.env.svm, &d.payer_token), 250 * USDC);
}

// UC-06 Replace the screener

#[test]
fn req_40_only_admin_may_change_screener() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let intruder = solana_keypair::Keypair::new();
    env.svm.airdrop(&intruder.pubkey(), 10_000_000_000).unwrap();
    let ix = ix_set_screener(&intruder.pubkey(), &pool, &intruder.pubkey());
    assert_err(send(&mut env.svm, ix, &[&intruder]), BlindspotError::NotAdmin);
    let p: Pool = read(&env.svm, &pool);
    assert_eq!(p.screener, env.screener.pubkey());
}

#[test]
fn req_41_new_screener_is_accepted() {
    let mut d = pool_with_deposit(250 * USDC);
    let new_screener = solana_keypair::Keypair::new();
    d.env.svm.airdrop(&new_screener.pubkey(), 10_000_000_000).unwrap();
    let admin = d.env.admin.insecure_clone();
    let ix = ix_set_screener(&admin.pubkey(), &d.pool, &new_screener.pubkey());
    send(&mut d.env.svm, ix, &[&admin]).unwrap();
    let ix = ix_approve(&new_screener.pubkey(), &d.pool, &d.commitment);
    send(&mut d.env.svm, ix, &[&new_screener]).unwrap();
    let dep: Deposit = read(&d.env.svm, &deposit_pda(&d.pool, &d.commitment));
    assert_eq!(dep.status, DepositStatus::Approved);
}

#[test]
fn req_50_refuses_empty_screener_on_change() {
    let mut env = setup();
    let pool = create_default_pool(&mut env);
    let admin = env.admin.insecure_clone();
    let ix = ix_set_screener(&admin.pubkey(), &pool, &Pubkey::default());
    assert_err(send(&mut env.svm, ix, &[&admin]), BlindspotError::InvalidScreener);
    let p: Pool = read(&env.svm, &pool);
    assert_eq!(p.screener, env.screener.pubkey());
}
