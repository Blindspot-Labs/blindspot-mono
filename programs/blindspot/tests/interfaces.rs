//! Checks the hash conventions in docs/INTERFACES.md against fixtures/poseidon.json,
//! which the SDK must also pass.
#![allow(deprecated)]

use blindspot::merkle::{hash_pair, ZEROS};
use solana_poseidon::{hashv, Endianness, Parameters};

fn field(n: u8) -> [u8; 32] {
    let mut a = [0u8; 32];
    a[31] = n;
    a
}

fn hex(b: &[u8; 32]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

#[test]
fn poseidon_matches_circomlib_vectors() {
    // circomlib: poseidon([1, 2]) and poseidon([1])
    assert_eq!(
        hex(&hash_pair(&field(1), &field(2)).unwrap()),
        "115cc0f5e7d690413df64c6b9662e9cf2a3617f2743245519e19607a4417189a"
    );
    let one = hashv(Parameters::Bn254X5, Endianness::BigEndian, &[&field(1)]).unwrap().to_bytes();
    assert_eq!(hex(&one), "29176100eaa962bdc1fe6c654d6a3c130e96a4d1168b33848b897dc502820133");
}

#[test]
fn zero_table_is_correct() {
    assert_eq!(ZEROS[0], [0u8; 32]);
    for i in 0..20 {
        assert_eq!(ZEROS[i + 1], hash_pair(&ZEROS[i], &ZEROS[i]).unwrap(), "ZEROS[{}]", i + 1);
    }
}
