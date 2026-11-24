#!/usr/bin/env bash
# Compiles the withdraw circuit. Needs circom 2.1+ on PATH and `npm install` at the repo root.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
circom src/withdraw.circom --r1cs --wasm --sym -o build
npx snarkjs r1cs info build/withdraw.r1cs
