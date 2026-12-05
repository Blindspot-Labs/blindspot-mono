//! Rule requirements (REQ-42 to REQ-47).
//!
//! Each test runs the same seeded fuzzer: random sequences of every instruction, signed by
//! every actor (payers, the screener, the admin, outsiders), with clock jumps, forged proofs
//! and direct donations to the vault. After every step it checks its rule. A failing seed
//! is printed so the run can be replayed.
//!
//! The pool starts with Track B's fixture note approved at leaf 0, so valid withdrawals are
//! possible until 30 further approvals push its root out of the history.
#![cfg(feature = "insecure-test-setup")]

mod common;

use std::collections::{HashMap, HashSet};

use base64::Engine;
use blindspot::state::{Deposit, DepositStatus, Pool};
use common::*;
use litesvm::types::FailedTransactionMetadata;
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

const SEEDS: u64 = 12;
const STEPS: usize = 80;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Rule {
    Req42BalanceNeverBelowAccounting,
    Req43WithdrawalsNeverExceedApprovals,
    Req44TokensLeaveOnlyByWithdrawOrReclaim,
    Req45NeverApprovedAndRefunded,
    Req46WithdrawalNeverLinksToDeposit,
    Req47ConfigurationNeverChanges,
}

/// Deterministic xorshift64* generator, so a failing seed can be replayed.
struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn chance(&mut self, percent: u64) -> bool {
        self.next() % 100 < percent
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Outcome {
    Deposit,
    Approve,
    Reclaim,
    Withdraw,
    Donate,
    Other,
}

struct Fuzz {
    w: Withdrawable,
    rng: Rng,
    users: Vec<(Keypair, Pubkey)>,
    screener: Keypair,
    /// commitment -> index of its payer in `users` (the fixture note's payer is not a user).
    deposits: HashMap<[u8; 32], Option<usize>>,
    approved: HashSet<[u8; 32]>,
    refunded: HashSet<[u8; 32]>,
    deposits_made: u64,
    refunds: u64,
    withdrawals: u64,
    donated: u64,
    next_commitment: u64,
    config: (Pubkey, Pubkey, u64, u64, i64),
}

impl Fuzz {
    fn new(seed: u64) -> Self {
        let mut w = pool_with_fixture_note();
        let mut users = Vec::new();
        for i in 0..4 {
            // The last user is poor, to exercise InsufficientFunds.
            let balance = if i == 3 { 50 * USDC } else { 2_000 * USDC };
            users.push(funded_user(&mut w.env, balance));
        }
        let screener = w.env.screener.insecure_clone();
        let p: Pool = read(&w.env.svm, &w.pool);
        let config = (p.admin, p.mint, p.deposit_amount, p.max_relayer_fee, p.pending_timeout);
        let mut deposits = HashMap::new();
        deposits.insert(w.fixture.commitment, None);
        let approved = HashSet::from([w.fixture.commitment]);
        Fuzz {
            w,
            rng: Rng::new(seed),
            users,
            screener,
            deposits,
            approved,
            refunded: HashSet::new(),
            deposits_made: 1,
            refunds: 0,
            withdrawals: 0,
            donated: 0,
            next_commitment: 10_000,
            config,
        }
    }

    fn vault_balance(&self) -> u64 {
        token_balance(&self.w.env.svm, &vault_pda(&self.w.pool))
    }

    /// Sends `ix` with a 1.4M compute limit; returns success and the transaction logs.
    fn exec(&mut self, ix: Instruction, signers: &[&Keypair]) -> (bool, Vec<String>) {
        let payer = signers[0].pubkey();
        let msg = Message::new(&[ix_compute_limit(1_400_000), ix], Some(&payer));
        let tx = Transaction::new(signers, msg, self.w.env.svm.latest_blockhash());
        let res = self.w.env.svm.send_transaction(tx);
        self.w.env.svm.expire_blockhash();
        split(res)
    }

    /// Sends `ix` as the fixture's relayer, which has no keypair (signature checks are off).
    fn exec_as_fixture_relayer(&mut self, ix: Instruction) -> (bool, Vec<String>) {
        let relayer = self.w.fixture.relayer;
        if self.w.env.svm.get_account(&relayer).is_none() {
            self.w.env.svm.airdrop(&relayer, 10_000_000_000).unwrap();
        }
        let msg = Message::new(&[ix_compute_limit(1_400_000), ix], Some(&relayer));
        let mut tx = Transaction::new_unsigned(msg);
        tx.message.recent_blockhash = self.w.env.svm.latest_blockhash();
        let res = self.w.env.svm.send_transaction(tx);
        self.w.env.svm.expire_blockhash();
        split(res)
    }

    fn random_deposit(&mut self) -> Option<[u8; 32]> {
        if self.deposits.is_empty() {
            return None;
        }
        let mut all: Vec<_> = self.deposits.keys().copied().collect();
        all.sort();
        Some(all[self.rng.below(all.len())])
    }

    fn random_user(&mut self) -> usize {
        self.rng.below(self.users.len())
    }

    fn deposit_records(&self) -> Vec<(Pubkey, Vec<u8>)> {
        let mut keys: Vec<_> = self.deposits.keys().copied().collect();
        keys.sort();
        keys.iter()
            .map(|c| {
                let address = deposit_pda(&self.w.pool, c);
                (address, self.w.env.svm.get_account(&address).unwrap().data)
            })
            .collect()
    }

    /// One random action. Returns what succeeded, plus the logs of a withdraw attempt.
    fn step(&mut self) -> (Outcome, Option<Vec<String>>) {
        let pool = self.w.pool;
        let mint = self.w.env.mint;
        match self.rng.below(15) {
            // Deposit a new commitment (sometimes invalid, sometimes from the poor user).
            0 | 1 => {
                let u = self.random_user();
                let c = if self.rng.chance(10) {
                    blindspot::constants::FIELD_MODULUS
                } else {
                    self.next_commitment += 1;
                    commitment(self.next_commitment)
                };
                let (payer, token) = (self.users[u].0.insecure_clone(), self.users[u].1);
                let (ok, _) = self.exec(ix_deposit(&payer.pubkey(), &pool, &mint, &token, c), &[&payer]);
                if ok {
                    self.deposits.insert(c, Some(u));
                    self.deposits_made += 1;
                    return (Outcome::Deposit, None);
                }
            }
            // Deposit an existing commitment again.
            2 => {
                if let Some(c) = self.random_deposit() {
                    let u = self.random_user();
                    let (payer, token) = (self.users[u].0.insecure_clone(), self.users[u].1);
                    let (ok, _) = self.exec(ix_deposit(&payer.pubkey(), &pool, &mint, &token, c), &[&payer]);
                    assert!(!ok, "duplicate commitment was accepted");
                }
            }
            // Approve or decline, by the screener or by someone else.
            3..=5 => {
                if let Some(c) = self.random_deposit() {
                    let signer = if self.rng.chance(70) {
                        self.screener.insecure_clone()
                    } else {
                        let u = self.random_user();
                        self.users[u].0.insecure_clone()
                    };
                    let approve = self.rng.chance(60);
                    let ix = if approve {
                        ix_approve(&signer.pubkey(), &pool, &c)
                    } else {
                        ix_decline(&signer.pubkey(), &pool, &c)
                    };
                    let (ok, _) = self.exec(ix, &[&signer]);
                    if ok && approve {
                        self.approved.insert(c);
                        return (Outcome::Approve, None);
                    }
                }
            }
            // Reclaim, by the payer or by someone else.
            6 | 7 => {
                if let Some(c) = self.random_deposit() {
                    let owner = self.deposits[&c];
                    let u = match owner {
                        Some(u) if self.rng.chance(75) => u,
                        _ => self.random_user(),
                    };
                    let (payer, token) = (self.users[u].0.insecure_clone(), self.users[u].1);
                    let (ok, _) = self.exec(ix_reclaim(&payer.pubkey(), &pool, &mint, &token, &c), &[&payer]);
                    if ok {
                        assert_eq!(owner, Some(u), "someone other than the payer reclaimed");
                        self.refunded.insert(c);
                        self.refunds += 1;
                        return (Outcome::Reclaim, None);
                    }
                }
            }
            // Let time pass: up to 8 days.
            8 => advance_clock(&mut self.w.env.svm, (self.rng.next() % (8 * 86_400)) as i64),
            // Valid withdrawal of the fixture note.
            9 => {
                let args = WithdrawArgs::from_fixture(&self.w.fixture, &mint, &self.w.fixture.relayer);
                let (ok, logs) = self.exec_as_fixture_relayer(ix_withdraw(&pool, &mint, &args));
                if ok {
                    self.withdrawals += 1;
                    return (Outcome::Withdraw, Some(logs));
                }
                return (Outcome::Other, Some(logs));
            }
            // Forged or tampered withdrawals by an ordinary user.
            10 => {
                let u = self.random_user();
                let relayer = self.users[u].0.insecure_clone();
                let mut args = WithdrawArgs::from_fixture(&self.w.fixture, &mint, &relayer.pubkey());
                match self.rng.below(4) {
                    0 => {
                        for b in args.proof_a.iter_mut().chain(args.proof_c.iter_mut()) {
                            *b = self.rng.next() as u8;
                        }
                    }
                    1 => args.fee = MAX_FEE + 1,
                    2 => args.recipient_token = ata(&relayer.pubkey(), &mint),
                    _ => args.root = commitment(self.rng.next() >> 1),
                }
                let (ok, logs) = self.exec(ix_withdraw(&pool, &mint, &args), &[&relayer]);
                assert!(!ok, "a forged or tampered withdrawal succeeded");
                return (Outcome::Other, Some(logs));
            }
            // Change the screener: admin (to a key we keep) or an outsider.
            11 => {
                let new_screener = Keypair::new();
                self.w.env.svm.airdrop(&new_screener.pubkey(), 10_000_000_000).unwrap();
                let signer = if self.rng.chance(50) {
                    self.w.env.admin.insecure_clone()
                } else {
                    let u = self.random_user();
                    self.users[u].0.insecure_clone()
                };
                let (ok, _) = self.exec(ix_set_screener(&signer.pubkey(), &pool, &new_screener.pubkey()), &[&signer]);
                if ok {
                    self.screener = new_screener;
                }
            }
            // Send tokens straight to the vault.
            12 => {
                let u = self.random_user();
                let amount = 1 + self.rng.next() % (5 * USDC);
                let payer = self.users[u].0.insecure_clone();
                let vault = vault_pda(&pool);
                if litesvm_token::Transfer::new(&mut self.w.env.svm, &payer, &mint, &vault, amount)
                    .send()
                    .is_ok()
                {
                    self.donated += amount;
                    return (Outcome::Donate, None);
                }
            }
            // Try to re-create the pool with different settings.
            13 => {
                let admin = self.w.env.admin.insecure_clone();
                let ix = ix_initialize_pool(&admin.pubkey(), &mint, DEPOSIT_AMOUNT, 0, 1, &admin.pubkey());
                let (ok, _) = self.exec(ix, &[&admin]);
                assert!(!ok, "pool was re-created");
            }
            // Approve the fixture-free path: deposit and approve in one go, to age the root.
            _ => {
                let u = self.rng.below(3); // a funded user
                self.next_commitment += 1;
                let c = commitment(self.next_commitment);
                let (payer, token) = (self.users[u].0.insecure_clone(), self.users[u].1);
                let (ok, _) = self.exec(ix_deposit(&payer.pubkey(), &pool, &mint, &token, c), &[&payer]);
                if ok {
                    self.deposits.insert(c, Some(u));
                    self.deposits_made += 1;
                    let screener = self.screener.insecure_clone();
                    let (ok, _) = self.exec(ix_approve(&screener.pubkey(), &pool, &c), &[&screener]);
                    if ok {
                        self.approved.insert(c);
                    }
                    return (Outcome::Deposit, None);
                }
            }
        }
        (Outcome::Other, None)
    }

    fn check(&self, rule: Rule, outcome: Outcome, vault_before: u64, records_before: &[(Pubkey, Vec<u8>)], logs: &Option<Vec<String>>) {
        let d = DEPOSIT_AMOUNT;
        let vault = self.vault_balance();
        let pool: Pool = read(&self.w.env.svm, &self.w.pool);
        match rule {
            Rule::Req42BalanceNeverBelowAccounting => {
                let owed = d * (self.deposits_made - self.refunds - self.withdrawals);
                assert!(vault >= owed, "vault {vault} < owed {owed}");
                // Exact accounting: everything above what is owed came from donations.
                assert_eq!(vault, owed + self.donated, "unexplained vault balance");
            }
            Rule::Req43WithdrawalsNeverExceedApprovals => {
                assert_eq!(pool.withdrawals, self.withdrawals);
                assert!(pool.withdrawals <= pool.next_leaf_index as u64, "more withdrawals than approvals");
            }
            Rule::Req44TokensLeaveOnlyByWithdrawOrReclaim => {
                if vault < vault_before {
                    assert!(
                        matches!(outcome, Outcome::Withdraw | Outcome::Reclaim),
                        "tokens left the vault on {outcome:?}"
                    );
                    assert_eq!(vault_before - vault, d, "outflow was not exactly one deposit");
                }
            }
            Rule::Req45NeverApprovedAndRefunded => {
                assert!(self.approved.is_disjoint(&self.refunded), "a deposit was approved and refunded");
                for c in self.deposits.keys() {
                    let dep: Deposit = read(&self.w.env.svm, &deposit_pda(&self.w.pool, c));
                    if dep.status == DepositStatus::Refunded {
                        assert_eq!(dep.leaf_index, blindspot::constants::UNAPPROVED_LEAF);
                    }
                }
            }
            Rule::Req46WithdrawalNeverLinksToDeposit => {
                if let Some(logs) = logs {
                    let after = self.deposit_records();
                    assert_eq!(records_before, after.as_slice(), "a withdrawal changed a deposit record");
                    for line in logs.iter().filter_map(|l| l.strip_prefix("Program data: ")) {
                        let data = base64::engine::general_purpose::STANDARD.decode(line).unwrap();
                        for c in self.deposits.keys() {
                            assert!(!data.windows(32).any(|w| w == c), "a withdrawal log contains a commitment");
                        }
                    }
                }
            }
            Rule::Req47ConfigurationNeverChanges => {
                let now = (pool.admin, pool.mint, pool.deposit_amount, pool.max_relayer_fee, pool.pending_timeout);
                assert_eq!(now, self.config, "pool configuration changed");
            }
        }
    }
}

fn split(res: Result<litesvm::types::TransactionMetadata, FailedTransactionMetadata>) -> (bool, Vec<String>) {
    match res {
        Ok(meta) => (true, meta.logs),
        Err(failed) => (false, failed.meta.logs),
    }
}

fn fuzz(rule: Rule) {
    let mut seen: HashMap<String, u64> = HashMap::new();
    for seed in 0..SEEDS {
        let mut f = Fuzz::new(seed);
        f.w.env.svm = std::mem::take(&mut f.w.env.svm).with_sigverify(false);
        for step in 0..STEPS {
            let vault_before = f.vault_balance();
            let records_before = f.deposit_records();
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let (outcome, logs) = f.step();
                f.check(rule, outcome, vault_before, &records_before, &logs);
                outcome
            }));
            match result {
                Ok(outcome) => *seen.entry(format!("{outcome:?}")).or_default() += 1,
                Err(e) => {
                    let why = e
                        .downcast_ref::<String>()
                        .cloned()
                        .or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string()))
                        .unwrap_or_default();
                    panic!("{rule:?} failed at seed {seed}, step {step}: {why}");
                }
            }
        }
    }
    // Guard against a vacuous run: every kind of successful action must have happened.
    for kind in ["Deposit", "Approve", "Reclaim", "Withdraw", "Donate"] {
        assert!(seen.get(kind).copied().unwrap_or(0) > 0, "fuzzer never produced a successful {kind}: {seen:?}");
    }
    println!("{rule:?}: {seen:?}");
}

#[test]
fn req_42_pool_balance_never_below_accounting() {
    fuzz(Rule::Req42BalanceNeverBelowAccounting);
}

#[test]
fn req_43_withdrawals_never_exceed_approvals() {
    fuzz(Rule::Req43WithdrawalsNeverExceedApprovals);
}

#[test]
fn req_44_tokens_leave_only_by_withdraw_or_reclaim() {
    fuzz(Rule::Req44TokensLeaveOnlyByWithdrawOrReclaim);
}

#[test]
fn req_45_deposit_never_approved_and_refunded() {
    fuzz(Rule::Req45NeverApprovedAndRefunded);
}

#[test]
fn req_46_withdrawal_never_links_to_deposit() {
    fuzz(Rule::Req46WithdrawalNeverLinksToDeposit);
}

#[test]
fn req_47_configuration_except_screener_never_changes() {
    fuzz(Rule::Req47ConfigurationNeverChanges);
}
