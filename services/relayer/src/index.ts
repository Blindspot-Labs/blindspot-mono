import { PROGRAM_ID } from "@blindspot/sdk";

// TODO(Track B): relayer service.
// 1. HTTP endpoint that accepts { proof, root, nullifierHash, recipient, fee }.
// 2. Check fee >= its minimum and simulate the withdraw (IX-05) first.
// 3. Submit with a compute budget of about 400,000 units; the relayer pays rent and earns the fee.
console.log(`relayer: not implemented yet (program ${PROGRAM_ID})`);
