#!/usr/bin/env bash
# DEV ONLY trusted setup (single contributor). Never use these keys on mainnet.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
PTAU=build/pot14_final.ptau
if [ ! -f "$PTAU" ]; then
  npx snarkjs powersoftau new bn128 14 build/pot14_0000.ptau
  npx snarkjs powersoftau contribute build/pot14_0000.ptau build/pot14_0001.ptau --name="blindspot dev" -e="$(openssl rand -hex 32)"
  npx snarkjs powersoftau prepare phase2 build/pot14_0001.ptau "$PTAU"
fi
npx snarkjs groth16 setup build/withdraw.r1cs "$PTAU" build/withdraw_0000.zkey
npx snarkjs zkey contribute build/withdraw_0000.zkey build/withdraw_final.zkey --name="blindspot dev" -e="$(openssl rand -hex 32)"
npx snarkjs zkey export verificationkey build/withdraw_final.zkey verification_key.json
echo "Exported circuits/verification_key.json"
echo "Next: convert it to programs/blindspot/src/vk.rs with groth16-solana's parse_vk_to_rust.js"
