# Interface contract

Both tracks build against this file. Change it only when both people agree, in the same pull request as the code change.

## 1. Hash

- Poseidon over the BN254 scalar field, circomlib parameters (x^5 S-box). On-chain: the `sol_poseidon` syscall with `Bn254X5` and big-endian inputs. Off-chain: circomlib / circomlibjs.
- commitment = Poseidon(nullifier, secret)
- nullifier_hash = Poseidon(nullifier)
- Check: both sides must agree on `fixtures/poseidon.json` before anything else is built on them.

## 2. Field elements

- Every field element crosses the boundary as 32 bytes, **big-endian**.
- The program rejects any value >= the field modulus (REQ-11, REQ-31) and a zero commitment (REQ-11).
- Field modulus: `21888242871839275222246405745257275088548364400416034343698204186575808495617`.

## 3. Approved-set tree

- Depth 20 (`small-tree` feature: depth 2, tests only). Leaves are commitments, inserted in approval order starting at leaf 0.
- Empty leaf = 0. zero[0] = 0, zero[i + 1] = Poseidon(zero[i], zero[i]). Empty root = zero[20].
- Parent = Poseidon(left, right). Bit i of the leaf index: 0 = the node is the left child, 1 = the right child.
- The program keeps the latest 30 roots. A proof must use one of them.
- The indexer rebuilds the tree from `DepositApproved { commitment, leaf_index, root }` events and checks its root equals the event's root.

## 4. Withdraw proof

Public inputs, in this exact order (it is also the circuit's declaration order):

| # | Input | Encoding |
| --- | --- | --- |
| 0 | root | 32 bytes BE |
| 1 | nullifier_hash | 32 bytes BE |
| 2 | recipient_hi | recipient address bytes 0..16 as a BE integer, left-padded to 32 bytes |
| 3 | recipient_lo | recipient address bytes 16..32, same encoding |
| 4 | relayer_hi | relayer address bytes 0..16, same encoding |
| 5 | relayer_lo | relayer address bytes 16..32, same encoding |
| 6 | fee | u64 as a BE integer, left-padded to 32 bytes |

- The program builds inputs 2 to 6 itself from the `recipient` and `relayer` accounts and the `fee` argument, so a mismatch fails verification (REQ-27).
- Proof format: groth16-solana. `proof_a` is negated by the SDK before sending; `proof_b` uses groth16-solana's G2 byte order.
- Verification key: exported by Track B from the dev setup and committed as `programs/blindspot/src/vk.rs`. It only compiles with the `insecure-test-setup` feature (tests and devnet only).
- Fixture proofs in `fixtures/proofs/` must use a relayer whose keypair is committed alongside them, because the relayer named in the proof signs the withdraw transaction.

## 5. Program

- Program id (devnet and localnet): `7u1w2TZSbg71inu34q2rp5ZwriBwifJ5MAGxCjZbbsa5`.
- PDA seeds: pool `["pool", mint, deposit_amount u64 LE]`, vault `["vault", pool]`, deposit `["deposit", pool, commitment]`, nullifier `["nullifier", pool, nullifier_hash]`.
- Pool creation (IX-01) must be signed by the program's upgrade authority, so the wallet that deploys the program creates the pools. Pass `program` (the program id) and `program_data` (PDA `[program_id]` of the BPF upgradeable loader).
- IDL: `packages/sdk/src/idl/blindspot.json`. Track A copies it from `target/idl/` after any change to accounts, instructions or events.
- Withdraw (IX-05): `recipient_token` and `relayer_token` must be the associated token accounts of `recipient` and `relayer` for the pool's mint; the program creates them if missing (the relayer pays rent). A wrong `recipient_token` fails with WrongRecipientAccount (REQ-32).
- Withdraw needs about 197,000 compute units, so the relayer must add a ComputeBudget `SetComputeUnitLimit` of at least 250,000.
- Events: `DepositMade`, `DepositApproved`, `DepositDeclined`, `Withdrawal`, `DepositRefunded`, `ScreenerChanged`. `Withdrawal` never carries a commitment or leaf index (REQ-46).

## 6. Test defaults

Test USDC mint with 6 decimals; deposit amount 100 USDC (100,000,000 base units); maximum relayer fee 1 USDC; pending timeout 7 days (604,800 seconds).
