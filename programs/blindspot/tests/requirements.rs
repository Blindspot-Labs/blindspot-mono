//! One test per requirement in docs/spec.pdf, named req_XX_<behaviour>.
//! Write the test first (it should fail), then implement until it passes.
//! Remove `#[ignore]` as each one is implemented. Run: cargo test -p blindspot
//! The REQ-21 test needs the small tree: cargo test -p blindspot --features small-tree

mod common;

use blindspot::state::Pool;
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
    create_default_pool(&mut env);
    let other = solana_keypair::Keypair::new();
    env.svm.airdrop(&other.pubkey(), 10_000_000_000).unwrap();
    let ix = ix_initialize_pool(&other.pubkey(), &env.mint, DEPOSIT_AMOUNT, MAX_FEE, TIMEOUT, &other.pubkey());
    assert_err(send(&mut env.svm, ix, &[&other]), BlindspotError::PoolAlreadyExists);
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

// UC-02 Pay a recipient

#[test]
#[ignore = "not implemented"]
fn req_08_moves_exact_deposit_amount() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_09_creates_pending_deposit_record() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_10_refuses_duplicate_commitment() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_11_refuses_invalid_commitment() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_12_refuses_wrong_token() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_13_refuses_insufficient_funds() {
    todo!()
}

// UC-03 Screen a deposit

#[test]
#[ignore = "not implemented"]
fn req_14_only_screener_may_approve() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_15_only_screener_may_decline() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_16_approval_adds_commitment_to_set() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_17_approval_marks_approved() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_18_decline_marks_declined() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_19_refuses_approving_non_pending() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_20_refuses_declining_non_pending() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_21_refuses_approval_when_set_full() {
    todo!()
}

// UC-04 Withdraw privately

#[test]
#[ignore = "not implemented"]
fn req_22_pays_recipient_amount_minus_fee() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_23_pays_relayer_fee() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_24_marks_note_spent() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_25_accepts_latest_30_versions() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_26_any_wallet_may_submit_valid_proof() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_27_refuses_invalid_proof() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_28_refuses_version_older_than_30() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_29_refuses_spent_note() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_30_refuses_fee_above_maximum() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_31_refuses_non_canonical_public_input() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_32_refuses_payment_not_reaching_recipient() {
    todo!()
}

// UC-05 Reclaim a deposit

#[test]
#[ignore = "not implemented"]
fn req_33_only_payer_may_reclaim() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_34_refunds_declined_deposit() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_35_refunds_timed_out_pending_deposit() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_36_reclaim_marks_refunded() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_37_refuses_reclaiming_approved() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_38_refuses_reclaim_before_timeout() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_39_refuses_reclaiming_refunded() {
    todo!()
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
#[ignore = "not implemented"]
fn req_41_new_screener_is_accepted() {
    todo!()
}
