//! Track B's withdraw proof fixture (fixtures/proofs/), encoded the way the program expects
//! (docs/INTERFACES.md section 4).
#![allow(dead_code)]

use anchor_lang::prelude::Pubkey;

/// BN254 base field modulus, for negating proof_a's y coordinate.
const BASE_MODULUS: &str =
    "21888242871839275222246405745257275088696311157297823662689037894645226208583";

pub struct ProofFixture {
    pub proof_a: [u8; 64],
    pub proof_b: [u8; 128],
    pub proof_c: [u8; 64],
    pub root: [u8; 32],
    pub nullifier_hash: [u8; 32],
    pub commitment: [u8; 32],
    pub recipient: Pubkey,
    pub relayer: Pubkey,
    pub fee: u64,
}

fn read(name: &str) -> serde_json::Value {
    let path = format!("{}/../../fixtures/proofs/{name}", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn s(v: &serde_json::Value) -> &str {
    v.as_str().unwrap()
}

/// Decimal string to 32-byte big-endian.
pub fn dec_be(text: &str) -> [u8; 32] {
    let mut out = [0u8; 32];
    for ch in text.bytes() {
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

pub fn hex_be(text: &str) -> [u8; 32] {
    let text = text.trim_start_matches("0x");
    let mut out = [0u8; 32];
    for (i, b) in out.iter_mut().enumerate() {
        *b = u8::from_str_radix(&text[2 * i..2 * i + 2], 16).unwrap();
    }
    out
}

/// a - b for 32-byte big-endian numbers, a >= b.
pub fn sub_be(a: &[u8; 32], b: &[u8; 32]) -> [u8; 32] {
    let mut out = [0u8; 32];
    let mut borrow = 0i16;
    for i in (0..32).rev() {
        let mut v = a[i] as i16 - b[i] as i16 - borrow;
        borrow = if v < 0 {
            v += 256;
            1
        } else {
            0
        };
        out[i] = v as u8;
    }
    out
}

/// a + b for 32-byte big-endian numbers (no overflow past 256 bits expected).
pub fn add_be(a: &[u8; 32], b: &[u8; 32]) -> [u8; 32] {
    let mut out = [0u8; 32];
    let mut carry = 0u16;
    for i in (0..32).rev() {
        let v = a[i] as u16 + b[i] as u16 + carry;
        out[i] = v as u8;
        carry = v >> 8;
    }
    assert_eq!(carry, 0, "overflow");
    out
}

pub fn load() -> ProofFixture {
    let p = read("proof.json");
    let note = read("note.json");

    // groth16-solana: proof_a negated, G2 limbs as [x.c1, x.c0, y.c1, y.c0].
    let mut proof_a = [0u8; 64];
    proof_a[..32].copy_from_slice(&dec_be(s(&p["pi_a"][0])));
    proof_a[32..].copy_from_slice(&sub_be(&dec_be(BASE_MODULUS), &dec_be(s(&p["pi_a"][1]))));
    let mut proof_b = [0u8; 128];
    proof_b[0..32].copy_from_slice(&dec_be(s(&p["pi_b"][0][1])));
    proof_b[32..64].copy_from_slice(&dec_be(s(&p["pi_b"][0][0])));
    proof_b[64..96].copy_from_slice(&dec_be(s(&p["pi_b"][1][1])));
    proof_b[96..128].copy_from_slice(&dec_be(s(&p["pi_b"][1][0])));
    let mut proof_c = [0u8; 64];
    proof_c[..32].copy_from_slice(&dec_be(s(&p["pi_c"][0])));
    proof_c[32..].copy_from_slice(&dec_be(s(&p["pi_c"][1])));

    ProofFixture {
        proof_a,
        proof_b,
        proof_c,
        root: hex_be(s(&note["root"])),
        nullifier_hash: hex_be(s(&note["nullifierHash"])),
        commitment: hex_be(s(&note["commitment"])),
        recipient: Pubkey::new_from_array(hex_be(s(&note["recipient"]))),
        relayer: Pubkey::new_from_array(hex_be(s(&note["relayer"]))),
        fee: s(&note["fee"]).parse().unwrap(),
    }
}
