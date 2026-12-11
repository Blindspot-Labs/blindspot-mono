# Changes since spec.pdf

`docs/spec.pdf` is the version submitted for Capstone Assignment 2. The program follows it except for the changes below, found during implementation and code review. These changes are also in Appendix A of `docs/spec.pdf`; the original pages are unchanged.

## Changed

| ID | Was | Now | Why |
| --- | --- | --- | --- |
| REQ-07 | Refused with UnsupportedTokenProgram | Refused with Anchor's AccountOwnedByWrongProgram (3007); the custom error was removed | Anchor creates the vault before custom checks run, so the custom error could never fire. Behaviour is unchanged. |
| REQ-42 | The pool's balance shall never **differ from** the deposit amount × (deposits − refunds − withdrawals) | The pool's balance shall never **be less than** that amount | Anyone can transfer tokens straight to the vault, which raises its balance without any instruction. That cannot take money out, so the rule that protects users is "never less than". |

## Added

| ID | Kind | Requirement | Traces to | Test | Instruction |
| --- | --- | --- | --- | --- | --- |
| REQ-48 | Access | The program shall only allow the program's upgrade authority to create a pool. | UC-01 | Given wallet B that is not the upgrade authority, when B creates a pool, then it is refused and no pool exists. | IX-01, error NotUpgradeAuthority |
| REQ-49 | Refusal | If the screener is the empty address, the program shall refuse to create the pool. | UC-01 | Given a screener of 11111111111111111111111111111111, when the admin creates a pool, then it is refused. | IX-01, error InvalidScreener |
| REQ-50 | Refusal | If the new screener is the empty address, the program shall refuse to change the screener. | UC-06 | Given a pool, when the admin sets the screener to the empty address, then it is refused and the screener is unchanged. | IX-07, error InvalidScreener |

Why REQ-48: pool addresses depend only on the token and deposit amount, and REQ-06 allows one pool per pair, so without it anyone could create the official pool first and control its screener.

## Instruction card changes

- **IX-01 initialize_pool**: implements REQ-01 to REQ-07, REQ-48, REQ-49. New accounts: `program` (this program) and `program_data` (its ProgramData account, whose upgrade authority must equal the admin signer). Errors: drop UnsupportedTokenProgram; add NotUpgradeAuthority (REQ-48) and InvalidScreener (REQ-49).
- **IX-07 set_screener**: implements REQ-40, REQ-41, REQ-50. Add error InvalidScreener (REQ-50).
