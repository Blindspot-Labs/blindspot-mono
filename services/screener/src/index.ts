import { PROGRAM_ID } from "@blindspot/sdk";

// TODO(Track B): screening service (holds the screener key; never moves funds).
// 1. Subscribe to DepositMade events for the pool.
// 2. Check the payer with the Chainalysis sanctions API.
// 3. Wait the screening delay, then sign approve_deposit (IX-03) or decline_deposit (IX-04).
console.log(`screener: not implemented yet (program ${PROGRAM_ID})`);
