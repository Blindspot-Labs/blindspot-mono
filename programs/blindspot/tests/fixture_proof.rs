//! Checks Track B's fixture proof against the program's verifying key, tree and
//! public-input encoding (docs/INTERFACES.md section 4), outside the runtime.
#![cfg(feature = "insecure-test-setup")]

mod common;

use blindspot::instructions::withdraw::{public_inputs, NR_PUBLIC_INPUTS};
use blindspot::vk::VERIFYINGKEY;
use common::fixtures::{self, dec_be};
use groth16_solana::groth16::Groth16Verifier;

/// fixtures/proofs/public.json as 32-byte big-endian values.
fn public_json() -> [[u8; 32]; NR_PUBLIC_INPUTS] {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/proofs/public.json");
    let values: Vec<String> = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let mut out = [[0u8; 32]; NR_PUBLIC_INPUTS];
    for (i, v) in values.iter().enumerate() {
        out[i] = dec_be(v);
    }
    out
}

#[test]
fn program_builds_the_same_public_inputs_as_the_circuit() {
    let f = fixtures::load();
    let built = public_inputs(&f.root, &f.nullifier_hash, &f.recipient, &f.relayer, f.fee);
    assert_eq!(built, public_json());
}

#[test]
fn fixture_proof_verifies_with_program_key() {
    let f = fixtures::load();
    let inputs = public_json();
    Groth16Verifier::new(&f.proof_a, &f.proof_b, &f.proof_c, &inputs, &VERIFYINGKEY)
        .unwrap()
        .verify()
        .expect("fixture proof must verify");
}

#[test]
fn tampered_recipient_is_rejected() {
    let f = fixtures::load();
    let mut inputs = public_json();
    inputs[2][31] ^= 1;
    let mut verifier = Groth16Verifier::new(&f.proof_a, &f.proof_b, &f.proof_c, &inputs, &VERIFYINGKEY).unwrap();
    assert!(verifier.verify().is_err());
}

#[test]
fn fixture_root_matches_program_tree() {
    // The program's tree with the note's commitment at leaf 0 (what IX-03 computes on approval).
    let f = fixtures::load();
    let mut node = f.commitment;
    for level in 0..blindspot::constants::TREE_DEPTH {
        node = blindspot::merkle::hash_pair(&node, &blindspot::merkle::ZEROS[level]).unwrap();
    }
    assert_eq!(node, f.root);
}
