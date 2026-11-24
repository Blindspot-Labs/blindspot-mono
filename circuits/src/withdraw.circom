pragma circom 2.1.6;

include "../../node_modules/circomlib/circuits/poseidon.circom";
include "./merkle.circom";

// DRAFT (Track B): not compiled yet. Check against docs/INTERFACES.md before the first setup.
//
// Proves: commitment = Poseidon(nullifier, secret) is in the approved set under `root`,
// and nullifierHash = Poseidon(nullifier).
// Public inputs, in this exact order (snarkjs orders them by declaration):
//   root, nullifierHash, recipientHi, recipientLo, relayerHi, relayerLo, fee
template Withdraw(levels) {
    // Public
    signal input root;
    signal input nullifierHash;
    signal input recipientHi;
    signal input recipientLo;
    signal input relayerHi;
    signal input relayerLo;
    signal input fee;

    // Private
    signal input nullifier;
    signal input secret;
    signal input pathElements[levels];
    signal input pathIndices[levels];

    component nullifierHasher = Poseidon(1);
    nullifierHasher.inputs[0] <== nullifier;
    nullifierHasher.out === nullifierHash;

    component commitmentHasher = Poseidon(2);
    commitmentHasher.inputs[0] <== nullifier;
    commitmentHasher.inputs[1] <== secret;

    component tree = MerkleTreeChecker(levels);
    tree.leaf <== commitmentHasher.out;
    tree.root <== root;
    for (var i = 0; i < levels; i++) {
        tree.pathElements[i] <== pathElements[i];
        tree.pathIndices[i] <== pathIndices[i];
    }

    // Bind recipient, relayer and fee into the proof so they cannot be changed after proving.
    signal recipientHiSquare;
    signal recipientLoSquare;
    signal relayerHiSquare;
    signal relayerLoSquare;
    signal feeSquare;
    recipientHiSquare <== recipientHi * recipientHi;
    recipientLoSquare <== recipientLo * recipientLo;
    relayerHiSquare <== relayerHi * relayerHi;
    relayerLoSquare <== relayerLo * relayerLo;
    feeSquare <== fee * fee;
}

component main {public [root, nullifierHash, recipientHi, recipientLo, relayerHi, relayerLo, fee]} = Withdraw(20);
