# ShadePay — Privacy & Threat Model

## 1. Roles and the data they may decrypt

| Role | Can decrypt | Cannot decrypt |
|---|---|---|
| **Employer** (contract owner) | salaries they set for their periods · period `funded` · period `paid` · period `totalSalary` | — (they encrypted the inputs) |
| **Employee** | their own salary handle for each period · their own cUSDC token balance · transfer amounts they receive | colleagues' salaries · period total / budget / paid total |
| **Auditor** (granted per period) | that period's `totalSalary` handle only | individual salaries · other periods · budgets |
| **Verifier / public** | the 1-bit `ebool` result of an `IncomeProof` (true/false) + the public threshold they were given | salaries · period totals |

All decryptions are enforced by the FHEVM ACL contract (`FHE.persistAllowed` / `isAllowed`).
On BSC Testnet the real relayer/KMS rejects unauthorized user-decryption requests
(`NotEntitledError`, observed in `testnet-demo-evidence.json`).

## 2. What is public on-chain

- Addresses of employer, employees and auditors, period ids, thresholds, timestamps, transaction
  senders, number of employees, count of proofs, and all transaction/event hashes.
- Encrypted **handles** (fixed-size identifiers of ciphertexts) in storage slots and events.
  Handles are not plaintext values.

## 3. Leak analysis

- **Repeated threshold proofs.** Each proof answers one `salary ≥ threshold` question. Multiple
  proofs at different thresholds bound the salary (binary search!). Mitigation: coarse thresholds
  (e.g. 500-USDC buckets), one proof per verifier, and treat proof requests as audit events. Future
  work: bind proofs to a purpose + expiry nonce and rate-limit per period.
- **Payout amounts & frequency.** `ConfidentialTransfer` events reveal that a transfer occurred and
  when; amounts stay encrypted. Payroll cadence therefore reveals headcount timing, not values.
- **Employee list.** `getEmployees(period)` is public by design (ACL is only on amounts).
- **Policy amounts.** Salary helper inputs in client code must never be logged or posted in plaintext.

## 4. ACL non-revocation and per-period disclosure

FHEVM ACL grants are **not revocable**. `grantAuditorAccess(period, auditor)`:

1. `FHE.allow(totalSalary_handle, auditor)` permanently allows that auditor to decrypt that handle.
2. Locks the period (`locked = true`) so `setSalary` can no longer change the disclosed total.
3. Additional auditors for the same period get the same final total handle.

Disclosure therefore stops **by period**, not by revocation: period `N+1` creates a fresh
`totalSalary` handle that is disclosed only if `grantAuditorAccess` is called for it. The
time window between a grant and the end of the period is not sensitive for totals because the
period is locked at grant time.

## 5. Smart-contract safeguards

- `FHE.fromExternal(handle, proof)` is used on every external encrypted input; inputs are bound to
  `(ShadePay, sender)`.
- `FHE.allowTransient(amount, token)` is granted before handing any stored handle to the ERC-7984 token.
- Custody credits only the **returned** `moved` handle of `confidentialTransferFrom` (ERC-7984
  moves encrypted zero on insufficient balance instead of reverting).
- First-period-total and first-period-paid handles are derived via `FHE.add(x, encryptedZero)` so
  they never alias an employee-decryptable handle.
- `finalizeProof` calls `FHE.checkSignatures` against the stored `ebool`; tampered values revert and
  proofs are single-finalization.
- `onlyEmployer` guards `fundPayroll`, `setSalary`, `paySalary`, `grantAuditorAccess`.

## 6. Known limitations

- Underfunded payouts move encrypted zero but still mark the employee paid in the current design
  (employer is expected to fund ≥ total salaries; the UI should verify funded vs total).
- `claimSalary` and `paySalary` are one employee per transaction (HCU depth stays O(1)).
- Local Hardhat tests run the FHEVM **cleartext** mock: they verify logic and ACL gating, not real
  ciphertext cost/latency. The BSC Testnet demo exercises the real relayer/KMS pipeline.
- No external audit yet; not mainnet-ready without one.
