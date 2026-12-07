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

/// fixtures/tree.json (Track B): the program's own insertion gives the same root after every leaf.
#[test]
fn tree_fixture_matches_program_insertion() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/tree.json");
    let tree: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let hex_of = |v: &serde_json::Value| v.as_str().unwrap().trim_start_matches("0x").to_string();

    let mut pool = blindspot::state::Pool {
        admin: Default::default(),
        screener: Default::default(),
        mint: Default::default(),
        deposit_amount: 1,
        max_relayer_fee: 0,
        pending_timeout: 1,
        next_leaf_index: 0,
        filled_subtrees: Box::new([[0; 32]; blindspot::constants::TREE_DEPTH]),
        roots: Box::new([[0; 32]; blindspot::constants::ROOT_HISTORY]),
        current_root_index: 0,
        withdrawals: 0,
        bump: 0,
        vault_bump: 0,
    };
    blindspot::merkle::init_tree(&mut pool);
    assert_eq!(hex(&blindspot::merkle::empty_root()), hex_of(&tree["emptyRoot"]));

    let leaves = tree["leaves"].as_array().unwrap();
    assert!(!leaves.is_empty());
    for leaf in leaves {
        let commitment = hex_of(&leaf["commitment"]);
        let mut bytes = [0u8; 32];
        for (i, b) in bytes.iter_mut().enumerate() {
            *b = u8::from_str_radix(&commitment[2 * i..2 * i + 2], 16).unwrap();
        }
        let (index, root) = blindspot::merkle::insert(&mut pool, bytes).unwrap();
        assert_eq!(index as u64, leaf["index"].as_u64().unwrap());
        assert_eq!(hex(&root), hex_of(&leaf["root"]), "root after leaf {index}");
    }
}

/// Pool's hand-written INIT_SPACE must equal its serialised size.
#[test]
fn pool_space_matches_serialized_size() {
    use anchor_lang::{AnchorSerialize, Space};
    let pool = blindspot::state::Pool {
        admin: Default::default(),
        screener: Default::default(),
        mint: Default::default(),
        deposit_amount: 0,
        max_relayer_fee: 0,
        pending_timeout: 0,
        next_leaf_index: 0,
        filled_subtrees: Box::new([[0; 32]; blindspot::constants::TREE_DEPTH]),
        roots: Box::new([[0; 32]; blindspot::constants::ROOT_HISTORY]),
        current_root_index: 0,
        withdrawals: 0,
        bump: 0,
        vault_bump: 0,
    };
    let mut bytes = Vec::new();
    pool.serialize(&mut bytes).unwrap();
    assert_eq!(bytes.len(), blindspot::state::Pool::INIT_SPACE);
}
