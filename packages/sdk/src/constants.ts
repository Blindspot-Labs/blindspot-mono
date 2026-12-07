// Must match programs/blindspot/src/constants.rs and docs/INTERFACES.md.

export const PROGRAM_ID = "7u1w2TZSbg71inu34q2rp5ZwriBwifJ5MAGxCjZbbsa5";

export const TREE_DEPTH = 20;
export const ROOT_HISTORY = 30;

/** BN254 scalar field modulus. */
export const FIELD_MODULUS =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

export const SEEDS = {
  pool: "pool",
  vault: "vault",
  deposit: "deposit",
  nullifier: "nullifier",
} as const;

/** Public inputs of the withdraw proof, in the order the program and circuit use. */
export const PUBLIC_INPUT_ORDER = [
  "root",
  "nullifierHash",
  "recipientHi",
  "recipientLo",
  "relayerHi",
  "relayerLo",
  "fee",
] as const;

export const BASE_FIELD_MODULUS =
  21888242871839275222246405745257275088696311157297823662689037894645226208583n;