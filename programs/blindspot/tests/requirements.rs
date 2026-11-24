//! One test per requirement in docs/spec.pdf, named req_XX_<behaviour>.
//! Write the test first (it should fail), then implement until it passes.
//! Remove `#[ignore]` as each one is implemented. Run: cargo test -p blindspot
//! The REQ-21 test needs the small tree: cargo test -p blindspot --features small-tree

// UC-01 Create a pool

#[test]
#[ignore = "not implemented"]
fn req_01_stores_pool_configuration() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_02_starts_with_empty_approved_set() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_03_refuses_zero_deposit_amount() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_04_refuses_fee_not_below_deposit_amount() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_05_refuses_non_positive_timeout() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_06_refuses_duplicate_pool() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_07_refuses_non_classic_spl_token() {
    todo!()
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
#[ignore = "not implemented"]
fn req_40_only_admin_may_change_screener() {
    todo!()
}

#[test]
#[ignore = "not implemented"]
fn req_41_new_screener_is_accepted() {
    todo!()
}
