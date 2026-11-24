# circuits (Track B)

The withdraw circuit for Blindspot.

- `src/withdraw.circom`: proves a note's commitment is in the approved set and reveals its nullifier hash. **Draft, not compiled yet.**
- `src/merkle.circom`: Poseidon Merkle inclusion proof. Its left/right rule must match the program's tree insertion.
- `scripts/build.sh`: compile (needs circom 2.1+).
- `scripts/setup-dev.sh`: single-contributor dev setup, then exports `verification_key.json`. Dev only.

The verification key is converted to Rust with [groth16-solana](https://github.com/Lightprotocol/groth16-solana)'s `parse_vk_to_rust.js` and committed as `programs/blindspot/src/vk.rs`. Note that groth16-solana expects `proof_a` negated; the SDK handles this.

Public input order and encodings are fixed in [`../docs/INTERFACES.md`](../docs/INTERFACES.md).
