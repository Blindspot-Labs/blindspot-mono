//! Checks Track B's fixture proof against the program's verifying key and tree,
//! using the same encodings the program will use (docs/INTERFACES.md section 4).
#![cfg(feature = "insecure-test-setup")]

use blindspot::vk::VERIFYINGKEY;
use groth16_solana::groth16::Groth16Verifier;

/// BN254 base field modulus (for negating proof_a's y coordinate).
const BASE_MODULUS: &str =
    "21888242871839275222246405745257275088696311157297823662689037894645226208583";

fn fixture(name: &str) -> serde_json::Value {
    let path = format!("{}/../../fixtures/proofs/{name}", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

/// Decimal string to 32-byte big-endian.
fn dec_be(s: &str) -> [u8; 32] {
    let mut out = [0u8; 32];
    for ch in s.bytes() {
        let mut carry = (ch - b'0') as u32;
        for b in out.iter_mut().rev() {
            let v = (*b as u32) * 10 + carry;
            *b = v as u8;
            carry = v >> 8;
        }
        assert_eq!(carry, 0, "overflow");
    }
    out
}

fn hex_be(s: &str) -> [u8; 32] {
    let s = s.trim_start_matches("0x");
    let mut out = [0u8; 32];
    for i in 0..32 {
        out[i] = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap();
    }
    out
}

/// a - b for 32-byte big-endian numbers, a >= b.
fn sub_be(a: &[u8; 32], b: &[u8; 32]) -> [u8; 32] {
    let mut out = [0u8; 32];
    let mut borrow = 0i16;
    for i in (0..32).rev() {
        let mut v = a[i] as i16 - b[i] as i16 - borrow;
        borrow = if v < 0 { v += 256; 1 } else { 0 };
        out[i] = v as u8;
    }
    out
}

fn s(v: &serde_json::Value) -> &str {
    v.as_str().unwrap()
}

/// snarkjs proof JSON to groth16-solana bytes: proof_a negated, G2 as [x.c1, x.c0, y.c1, y.c0].
fn encode_proof(p: &serde_json::Value) -> ([u8; 64], [u8; 128], [u8; 64]) {
    let mut a = [0u8; 64];
    a[..32].copy_from_slice(&dec_be(s(&p["pi_a"][0])));
    let y = dec_be(s(&p["pi_a"][1]));
    a[32..].copy_from_slice(&sub_be(&dec_be(BASE_MODULUS), &y));

    let mut b = [0u8; 128];
    b[0..32].copy_from_slice(&dec_be(s(&p["pi_b"][0][1])));
    b[32..64].copy_from_slice(&dec_be(s(&p["pi_b"][0][0])));
    b[64..96].copy_from_slice(&dec_be(s(&p["pi_b"][1][1])));
    b[96..128].copy_from_slice(&dec_be(s(&p["pi_b"][1][0])));

    let mut c = [0u8; 64];
    c[..32].copy_from_slice(&dec_be(s(&p["pi_c"][0])));
    c[32..].copy_from_slice(&dec_be(s(&p["pi_c"][1])));
    (a, b, c)
}

fn public_inputs() -> [[u8; 32]; 7] {
    let p = fixture("public.json");
    let mut out = [[0u8; 32]; 7];
    for (i, v) in p.as_array().unwrap().iter().enumerate() {
        out[i] = dec_be(s(v));
    }
    out
}

#[test]
fn fixture_proof_verifies_with_program_key() {
    let (a, b, c) = encode_proof(&fixture("proof.json"));
    let inputs = public_inputs();
    Groth16Verifier::new(&a, &b, &c, &inputs, &VERIFYINGKEY)
        .unwrap()
        .verify()
        .expect("fixture proof must verify");
}

#[test]
fn tampered_recipient_is_rejected() {
    let (a, b, c) = encode_proof(&fixture("proof.json"));
    let mut inputs = public_inputs();
    inputs[2][31] ^= 1;
    assert!(Groth16Verifier::new(&a, &b, &c, &inputs, &VERIFYINGKEY).unwrap().verify().is_err());
}

#[test]
fn fixture_root_matches_program_tree() {
    // The program's tree with the note's commitment at leaf 0 (what IX-03 computes on approval).
    let note = fixture("note.json");
    let mut node = hex_be(s(&note["commitment"]));
    for level in 0..blindspot::constants::TREE_DEPTH {
        node = blindspot::merkle::hash_pair(&node, &blindspot::merkle::ZEROS[level]).unwrap();
    }
    assert_eq!(node, hex_be(s(&note["root"])));
    assert_eq!(node, public_inputs()[0]);
}

#[test]
fn address_halves_match_interface() {
    let note = fixture("note.json");
    let inputs = public_inputs();
    for (addr, hi, lo) in [("recipient", 2, 3), ("relayer", 4, 5)] {
        let bytes = hex_be(s(&note[addr]));
        let mut want_hi = [0u8; 32];
        want_hi[16..].copy_from_slice(&bytes[..16]);
        let mut want_lo = [0u8; 32];
        want_lo[16..].copy_from_slice(&bytes[16..]);
        assert_eq!(inputs[hi], want_hi, "{addr} hi");
        assert_eq!(inputs[lo], want_lo, "{addr} lo");
    }
}
