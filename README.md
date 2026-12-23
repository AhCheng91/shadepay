# ShadePay — Confidential Payroll & Selective Income Proofs (Zama FHEVM · BNB Smart Chain)

> **Hackathon track:** Zama — Confidential Onchain Finance (BNB Chain Privacy Hackathon)
> **Status:** Smart contracts ✅ · 15/15 local FHEVM tests ✅ · BSC Testnet deployment + end-to-end verification ✅ · live frontend on GitHub Pages ✅

**Live app:** https://ahcheng91.github.io/shadepay/
**Contract:** [`0x6e6399339048733581c87ee6c32767731e21b4d8`](https://testnet.bscscan.com/address/0x6e6399339048733581c87ee6c32767731e21b4d8) (BSC Testnet, chainId 97)

![ShadePay — confidential payroll on BNB Chain](docs/screenshots/01-hero.png)

ShadePay lets an employer pay salaries on-chain using a real **ERC-7984 confidential token**
(Zama's `cUSDCMock`) while every amount stays encrypted end-to-end as **`euint64`**.
Employees can then prove **“my monthly salary ≥ X”** to a verifier as a one-bit, publicly
decryptable `ebool` — without revealing the salary itself. An employer can selectively disclose
the **period total** to an auditor (and nothing else).

---

## 1. The live app (`web/`)

A static Vite + React + TypeScript + viem SPA, deployed free to GitHub Pages by
`.github/workflows/deploy-pages.yml`. **No backend, no indexer, no API keys:** every number is a
direct `eth_call` against the deployed contract over public BSC Testnet RPCs, and every FHE
operation runs in the browser through Zama's official `@zama-fhe/sdk@3.9.2` browser relayer.

| | |
|---|---|
| **Overview** | Live contract state (`getPeriodInfo`, `isPaid`, `getProof`, …), the encrypted `euint64` ledger with handles + ACL holders, the disclosure matrix, and the verified 14-transaction testnet receipt with BscScan links. |
| **Employer** | `USDCMock.mint` → `approve` → `cUSDCMock.wrap` → `setOperator(ShadePay)` → `fundPayroll` → `setSalary` → `paySalary` → `grantAuditorAccess`, each with browser-side `euint64` encryption. Period workspace shows live handles and lets the employer decrypt `funded / totalSalary / paid`. |
| **Employee** | Reads `isSalaried` / `isPaid` / `getSalary` for any address, decrypts the connected wallet's own salary through the Zama relayer (EIP-712 permit), claims it with `claimSalary`. |
| **Verifier** | Live on-chain proof registry (`getProof`) with TRUE/FALSE badges, **live KMS public decryption in the browser with no wallet**, and a 3-step create flow: `proveIncomeAtLeast` → public decrypt → `finalizeProof`. |
| **Auditor** | Reads the period metadata and the granted auditor, decrypts the period total (`totalSalary`) as the granted wallet, and attempts an individual salary decrypt to show the live `NotEntitledError` from the ACL. |

### What actually runs in the deployed bundle (honest status)

| Capability | Status in the deployed static app |
|---|---|
| Live reads from BSC Testnet (`getPeriodInfo`, `getSalary`, `getProof`, `isPaid`, `isSalaried`, `hasAuditorAccess`, `cUSDC.isOperator`, `USDCMock.balanceOf`, …) | ✅ Live `eth_call` from the browser, auto-refresh |
| Public KMS decryption of an income proof's `ebool` (`decryptPublicValues`) | ✅ Live in-browser via `@zama-fhe/sdk/web` — **no wallet required**. Verified end-to-end: proof #4 (≥ 4,000 → FALSE) and proof #3 (≥ 2,500 → TRUE), each returning a KMS decryption proof |
| Browser-side `euint64` encryption (`fundPayroll`, `setSalary`) | ✅ Implemented with the browser relayer (Web Worker ZK proof generation, see bundle chunk `encrypt.worker-*.js`), bound to contract + user address with an input proof |
| Wallet user-decryption (`decryptValues`, EIP-712 user-decrypt permit) | ✅ Implemented through the connected wallet's `WalletClient` (the same SDK version and contract addresses as the verified `scripts/demo.mjs` run) |
| All contract writes (`mint`, `approve`, `wrap`, `setOperator`, `fundPayroll`, `setSalary`, `paySalary`, `claimSalary`, `proveIncomeAtLeast`, `finalizeProof`, `grantAuditorAccess`) | ✅ Sent via the injected EIP-1193 wallet (MetaMask / Binance Wallet / OKX) on chainId 97, with automatic network switch/add |
| Read-only / Demo Explorer mode (no wallet) | ✅ Every role view renders live on-chain state + the verified `202701` evidence from `testnet-demo-evidence.json` with BscScan links |
| Wallet-connected write paths in headless CI | ⚠️ Not exercised in CI (no test private keys exist in this repo, by design). They reuse the exact ABI, addresses and SDK calls that were verified on testnet by `scripts/demo.mjs` |

> **Security note:** the repository contains **no private keys**. The demo accounts in the UI are
> public addresses from the testnet run only. Anyone connecting their own wallet can only do what
> the contract already allows that address (`onlyEmployer`, own salary record, etc.).

### Screenshots

| Employer console | Employee console |
|---|---|
| ![Employer console](docs/screenshots/06-employer-console.png) | ![Employee console](docs/screenshots/07-employee-console.png) |

| Verifier console (live KMS public decrypt) | Auditor console |
|---|---|
| ![Verifier console](docs/screenshots/08-verifier-console.png) | ![Auditor console](docs/screenshots/10-auditor-console.png) |

| Encrypted ledger (sealed) | Encrypted ledger (verified amounts revealed) |
|---|---|
| ![Encrypted ledger](docs/screenshots/03-overview-encrypted-ledger.png) | ![Encrypted ledger revealed](docs/screenshots/03b-overview-encrypted-ledger-revealed.png) |

| Disclosure matrix | Verified testnet receipts |
|---|---|
| ![Disclosure matrix](docs/screenshots/04-overview-privacy-matrix.png) | ![Verified receipts](docs/screenshots/05-overview-verified-receipts.png) |

More: [live contract state](docs/screenshots/02-overview-live-state.png) ·
[live public decrypt result](docs/screenshots/09-verifier-live-public-decrypt.png) ·
[mobile hero](docs/screenshots/11-mobile-hero.png) · [mobile employer](docs/screenshots/12-mobile-employer.png)

### Run the frontend locally

```bash
cd web
npm install          # Node ≥ 20.19 / 22.12 (tested on Node 22.18), npm ≥ 10
npm run dev          # http://localhost:5173/shadepay/
npm run build        # static bundle → web/dist/
npm run preview      # serve the production build at http://localhost:4173/shadepay/
```

- `vite.config.ts` sets `base: '/shadepay/'` for the GitHub Pages project site. For a root-domain
  deployment change `base` to `'/'`.
- The evidence JSON is imported directly from the repo root (`../../testnet-demo-evidence.json`),
  so rebuilding the evidence after a new testnet run updates the UI automatically.
- Optional visual verification: `python3 scripts/capture-screenshots.py <base_url>` (Python
  Playwright) drives every tab, checks for console errors and horizontal overflow, exercises the
  live public-decrypt button, and writes `docs/screenshots/`.

---

## 2. What is encrypted and who can decrypt it

| Data | On-chain form | Who can decrypt | Publicly visible |
|---|---|---|---|
| Employee salary `(period, employee)` | `euint64` handle | Employee (own record) · Employer | handle + events only |
| Salary payout amount (ERC-7984 transfer) | `euint64` | Recipient employee · Contract · Sender | `ConfidentialTransfer` event |
| Period budget funded (`funded`) | `euint64` | Employer | handle |
| Period paid total (`paid`) | `euint64` | Employer | handle |
| Period payroll total (`totalSalary`) | `euint64` | Employer · **Granted auditor(s)** | handle |
| Income threshold proof result | `ebool` | **Anyone** (public decryption; 1 bit per proof) | `true` / `false` + threshold |
| Employee list, period id, threshold, timestamps, tx senders | plaintext | — | ✅ |

Design rules applied (from Zama's official `zama-ai/skills` guidance):

- Every stored handle gets `FHE.allowThis` for the contract, and `FHE.allow` only to the intended user(s).
- Every handle received from a caller is validated through `FHE.fromExternal(handle, inputProof)`.
- **The period total never reuses an employee's salary handle** (first salary is summed with an
  encrypted zero), and **the period paid total never reuses the transfer-returned handle**, so no
  accidental ACL sharing between employee and period aggregates.
- `proveIncomeAtLeast` uses `FHE.ge(salary, threshold)` and calls **`FHE.makePubliclyDecryptable`
  only on that `ebool`**. The salary handle itself stays non-public (verified on testnet:
  public decryption of the salary handle fails).
- `finalizeProof` verifies the KMS signature with `FHE.checkSignatures(storedHandle, abi.encode(value), proof)`
  on the **stored** handle — a forged clear value reverts.
- Token custody uses ERC-7984 **pull semantics**: `fundPayroll` calls
  `confidentialTransferFrom(employer, shadePay, amount)` after `FHE.allowTransient(amount, token)`,
  and credits strictly the **returned** (`moved`) handle — an underfunded ERC-7984 transfer moves an
  encrypted zero instead of reverting.
- **ACL permissions are not revocable.** `grantAuditorAccess(period, auditor)` permanently grants
  that auditor read access to that period's `totalSalary` handle. Disclosure is therefore managed
  **per period**: each period has fresh handles; a later period is disclosed only if granted. The
  period is locked (no new salaries) once a first auditor is granted so the disclosed total is final.
  A second auditor added later receives the same final total handle.

## 3. How Zama FHEVM is used

```
 Employer wallet                         ShadePay.sol (FHEVM)                     Employee / Verifier / Auditor
 ───────────────                         ─────────────────────                     ─────────────────────────────
 USDCMock.mint / approve
 cUSDCMock.wrap  ───────────────────►   ERC-7984 confidential balance (euint64)
 cUSDCMock.setOperator(ShadePay)
 fundPayroll(period, extEu64, proof) ─► FHE.fromExternal → confidentialTransferFrom
                                          funded += moved      (ACL: employer)
 setSalary(period, emp, extEu64, proof)► salary stored        (ACL: emp, employer)
                                          totalSalary += salary (ACL: employer)
 paySalary / claimSalary ─────────────► confidentialTransfer(emp, salary)
                                          paid += moved        (ACL: employer)
                                                                              ├─ decryptValues([salary])  → 3,000 (employee)
                                                                              ├─ decryptValues([total])   → 4,500 (employer)
 proveIncomeAtLeast(period, threshold) ► FHE.ge(salary, threshold) → ebool
                                          makePubliclyDecryptable(ebool) only   ├─ decryptPublicValues([ebool]) → TRUE/FALSE + KMS proof
 finalizeProof(id, value, proof) ─────► FHE.checkSignatures(...) records result
 grantAuditorAccess(period, auditor) ──► FHE.allow(totalSalary, auditor); locked  └─ decryptValues([total]) → 4,500 (auditor only)
                                          individual salaries stay NotEntitledError
```

Frontend SDK wiring (`web/src/lib/fhe.ts`):

```ts
const config = createConfig({
  chains: [{ ...bscTestnet, network: RPC_URL }],          // @zama-fhe/sdk/chains preset (chainId 97)
  publicClient, walletClient,                              // viem 2.55
  relayers: { 97: web({ timeout: 240_000 }) },             // @zama-fhe/sdk/web → browser relayer + Web Worker encryption
});
const sdk = new ZamaSDK(config);
const enc = await sdk.encrypt({ values: [{ value: 5000_000000n, type: 'euint64' }], contractAddress: ShadePay, userAddress });
const clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: ShadePay }]);   // EIP-712 permit via wallet
const pub = await sdk.decryption.decryptPublicValues([eboolHandle]);                                            // signer-independent KMS decrypt
```

The same `@zama-fhe/sdk@3.9.2` drives `scripts/demo.mjs` (Node relayer) and the browser bundle
(`web()` relayer) — no API key, no custom relayer.

## 4. Contracts

`contracts/ShadePay.sol` — Solidity `0.8.24`, `@fhevm/solidity@0.14.9`, inherits `ZamaMultiChainConfig`.

| Function | Access | Purpose |
|---|---|---|
| `fundPayroll(uint256 period, externalEuint64 encAmount, bytes inputProof)` | employer | Pull an encrypted confidential-token deposit into the period budget via `confidentialTransferFrom` |
| `setSalary(uint256 period, address employee, externalEuint64 encSalary, bytes inputProof)` | employer | Store encrypted salary (`euint64`), add to period total, grant ACL to employee + employer |
| `paySalary(uint256 period, address employee)` | employer | Single salary payout via `token.confidentialTransfer(employee, salary)` |
| `claimSalary(uint256 period)` | employee | Employee pulls their own encrypted salary (one payout per employee per period) |
| `proveIncomeAtLeast(uint256 period, uint64 threshold)` | employee | `FHE.ge(salary, threshold)` → `ebool`, `FHE.makePubliclyDecryptable(ebool)` only; returns `proofId` |
| `finalizeProof(uint256 proofId, bool value, bytes decryptionProof)` | anyone | `FHE.checkSignatures` verification of the KMS public-decryption proof, recorded on-chain |
| `grantAuditorAccess(uint256 period, address auditor)` | employer | `FHE.allow(period.totalSalary, auditor)`, locks the period for salary edits |
| Views | anyone | `getSalary`, `getPeriodFunded/Paid/Total`, `getPeriodInfo`, `getEmployees`, `getProof`, `isPaid`, `isSalaried`, `hasAuditorAccess`, `proofCount`, `employer`, `token` |

`contracts/mocks/MockConfidentialUSD.sol` — **local-test-only** ERC-7984-like token that mirrors the
behaviour of Zama's deployed `cUSDCMock` (encrypted balances, `confidentialTransfer`,
`confidentialTransferFrom`, `setOperator`/`isOperator`, insufficient balance → encrypted zero).
It is never deployed to a live network; BSC Testnet uses the official `cUSDCMock`.

## 5. Local development (Hardhat 3 + FHEVM plugin)

Requirements: Node ≥ 22.23.4 for the Hardhat toolchain (tested on Node 24.19), npm ≥ 10.

```bash
npm install
npm test          # hardhat test → 15/15 passing (FHEVM cleartext mock)
npx hardhat build # solc 0.8.24, evmVersion cancun
```

The test suite (`test/ShadePay.ts`) uses `@fhevm/hardhat-plugin-v3@0.14.2` + `@fhevm/sdk@0.14.9`:

- deployment: employer/token set, zero token address rejected
- encrypted funding: pull via `confidentialTransferFrom`, employer decrypts budget, top-up, non-employer rejected
- encrypted salaries & private decryption: employee/employer decrypt; coworker & outsider rejected; employee cannot read budget/total
- payouts: employee `claimSalary`, employer `paySalary`, balances decrypted to the right amounts, double-claim rejected, employee cannot read period paid total
- threshold proofs: `>=` true (incl. boundary) and false; **only** the `ebool` is publicly decryptable; salary not public; non-salaried cannot prove
- `finalizeProof`: KMS signature verified on-chain; forged value rejected; replay rejected
- auditor: period total decryptable by granted auditor only; individual salaries still denied; period locked; per-period isolation between auditors

## 6. BSC Testnet deployment (chainId 97)

| Item | Value |
|---|---|
| **ShadePay** | `0x6e6399339048733581c87ee6c32767731e21b4d8` |
| Deploy tx | `0xb7687d4dd8a76297ecfdede83a654de2c8c5f87e53979e226ab012ebb69e9e89` |
| Deployer / employer | `0x99D5B26eDecdC3554065C116430F349eeeCd052e` |
| Block / gas | `149250502` · `1,787,672` gas @ 0.1 gwei (0.00018 tBNB) |
| `cUSDCMock` (Zama official) | `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| `USDCMock` underlying | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` |
| Wrappers Registry | `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43` |
| Compiler | solc 0.8.24, evmVersion cancun, optimizer 200 runs (9,042 bytes bytecode) |
| Explorer | https://testnet.bscscan.com/address/0x6e6399339048733581c87ee6c32767731e21b4d8 |

Metadata: `deployments.bscTestnet.json`.

### End-to-end testnet verification (period `202701`)

`scripts/demo.mjs` drives the full flow on-chain with `@zama-fhe/sdk@3.9.2` (viem + Node relayer,
no API key) against the hosted Zama testnet relayer. All 14 transactions succeeded and
`allChecksPassed: true` — full details in [`testnet-demo-evidence.json`](testnet-demo-evidence.json).

| # | Action | Block | Gas | Transaction |
|---|---|---|---|---|
| 1 | `USDCMock.mint(employer, 10,000)` | 149251706 | 52,587 | [`0x97d609…314f0`](https://testnet.bscscan.com/tx/0x97d609eb3588c154b917002792f8a52960565e83ec645ce3698dcf732e9314f0) |
| 2 | `USDCMock.approve(cUSDCMock, 10,000)` | 149251714 | 46,904 | [`0xd368f1…264c`](https://testnet.bscscan.com/tx/0xd368f1f984ade7af8ecb81193402d525b600217449050bfa99ee5719e19d264c) |
| 3 | `cUSDCMock.wrap(employer, 10,000)` | 149251721 | 349,572 | [`0x6b06f5…49b65`](https://testnet.bscscan.com/tx/0x6b06f550cb4de5e3c6641273e916429b852c1e40fb0b0714442cfb5bcaf49b65) |
| 4 | `cUSDCMock.setOperator(ShadePay, +30d)` | 149251739 | 34,110 | [`0xfc3d24…ac8b1`](https://testnet.bscscan.com/tx/0xfc3d24c6ff35c40577827d699af7159b85cb8c5bc7c19b7d06cf111a298ac8b1) |
| 5 | `ShadePay.fundPayroll(202701, enc 5,000 cUSDC)` | 149251867 | 612,352 | [`0x5fa802…3c8d8`](https://testnet.bscscan.com/tx/0x5fa802dffdc9f38884cee471de9a2b5649be1622a05c24daf6e747b74d03c8d8) |
| 6 | `ShadePay.setSalary(202701, alice, enc 3,000 cUSDC)` | 149251902 | 548,526 | [`0x8a824a…f387cd`](https://testnet.bscscan.com/tx/0x8a824a292ef2952bf3507e50738d243e9029978a54c679726b1db28c42f387cd) |
| 7 | `ShadePay.setSalary(202701, bob, enc 1,500 cUSDC)` | 149251970 | 488,962 | [`0x4e52d5…6750ec`](https://testnet.bscscan.com/tx/0x4e52d5b53531c354fc391f763644c677b7eb75e95ee54fd48aede044986750ec) |
| 8 | `ShadePay.claimSalary(202701)` by alice | 149252052 | 505,441 | [`0x3d33f1…b43284`](https://testnet.bscscan.com/tx/0x3d33f174c009ea05cb3844dc724c10cc02c0bcc8e36392f140ce52114bb43284) |
| 9 | `ShadePay.paySalary(202701, bob)` by employer | 149252071 | 480,657 | [`0xe1be4c…699032`](https://testnet.bscscan.com/tx/0xe1be4cbbd2f64ce72aaf9e0dc642d45adc8b0785f4af86c5eaba8b20ef699032) |
| 10 | `ShadePay.proveIncomeAtLeast(202701, gte_2500)` | 149252376 | 257,661 | [`0x387000…791521`](https://testnet.bscscan.com/tx/0x38700034702a91cdbaff1e9ba97e77e542eb2b9c3c31d8bd9e815606dd791521) |
| 11 | `ShadePay.finalizeProof(3, true)` | 149252424 | 373,367 | [`0xa9bfd8…d95df2`](https://testnet.bscscan.com/tx/0xa9bfd805c5db6f8956a1f47e6f9a006364873aaabb3ef256eab9161076d95df2) |
| 12 | `ShadePay.proveIncomeAtLeast(202701, gte_4000)` | 149252432 | 257,661 | [`0x185fb2…eedcf8`](https://testnet.bscscan.com/tx/0x185fb273f176a6573ec71731e4069f27e99f4e93b6c8c8539d54a7a0e5eedcf8) |
| 13 | `ShadePay.finalizeProof(4, false)` | 149252472 | 373,355 | [`0x4a3b3a…faefd4`](https://testnet.bscscan.com/tx/0x4a3b3a05fb3eec5ab5996e338188e3c3d097f0a4c41627b713499fce1fbaefd4) |
| 14 | `ShadePay.grantAuditorAccess(202701, auditor)` | 149252496 | 150,375 | [`0x6b6572…4c0080`](https://testnet.bscscan.com/tx/0x6b65720d8754b1678302bf4e797c3f8a2898edbc5c2ee40ec3a6fcfd544c0080) |

What the run proved (all recorded in the evidence file):

| Check | Result |
|---|---|
| Alice decrypts own salary · Bob decrypts own salary | `3,000.00` · `1,500.00` cUSDC |
| Employer decrypts `funded` · `totalSalary` · `paid` | `5,000.00` · `4,500.00` · `4,500.00` cUSDC |
| Auditor decrypts period total | `4,500.00` cUSDC |
| Payout deltas (Alice / Bob confidential balances) | `+3,000.00` / `+1,500.00` cUSDC |
| Bob → Alice's salary · Alice → period total · Auditor → Alice's salary (after grant) | `NotEntitledError` (rejected) |
| Public decrypt of Alice's salary handle | `DecryptionFailedError` (rejected) |
| Income proof #3: ≥ 2,500 cUSDC → finalized, verified | `TRUE` |
| Income proof #4: ≥ 4,000 cUSDC → finalized, verified | `FALSE` |
| `isPaid(202701, alice)` · `isPaid(202701, bob)` | `true` · `true` |
| `getPeriodInfo(202701)` | `employeeCount=2`, `locked=true`, 1 auditor |

The same deployed contract also holds an earlier verified period `202612` (2 employees, locked,
auditor granted, both salaries paid; `proofCount` 4 total).

> Tx labels are generated from `SHADEPAY_PERIOD`; the clean evidence run used period `202701`.
> Employer tBNB after deploy + both verification runs: `0.0472573295` tBNB (from `0.1` tBNB).

### Reproduce

```bash
cp .env.example .env      # chmod 600; fill testnet-only keys (never commit .env)
npm install
npm test
npx hardhat build
npm run deploy:bscTestnet   # writes deployments.bscTestnet.json
npm run demo:bscTestnet     # writes testnet-demo-evidence.json
```

Gas note: BSC Testnet's floor is 0.1 gwei; `SHADEPAY_GAS_PRICE_GWEI` (default `3`) lets
transactions clear the public testnet mempool during spam waves. The web app uses the same 3 gwei
for wallet-sent transactions.

## 7. Known limitations & privacy notes

- **Repeated threshold proofs leak bits.** Each `proveIncomeAtLeast` reveals one comparison; many
  thresholds narrow the salary. UX should use coarse thresholds (e.g. 500 USDC steps) and bind a
  fresh proof per verifier.
- **Public metadata:** employee addresses, period ids, thresholds, timestamps, transaction senders
  and payout count remain public (frequency analysis is possible).
- **ACL is non-revocable:** an auditor granted for a period can decrypt that period's total forever.
  Per-period handles + not granting future periods is the control surface; the period locks on first grant.
- **Underfunded payouts:** ERC-7984 moves an encrypted zero when the payer lacks balance. ShadePay
  marks the employee paid and records only the amount the token reports as moved; the employer must
  fund the period budget ≥ total salaries before payouts (the UI shows the funded vs total handles
  to the employer).
- **One payout per transaction** keeps FHE HCU depth O(1); a batch payroll is the client submitting
  `paySalary` per employee sequentially.
- **Local mock ≠ production cryptography:** Hardhat cleartext tests verify logic and ACL behaviour,
  not real ciphertext latency or HCU. The BSC Testnet run above uses the real Zama relayer/KMS.
- **Not audited.** Mainnet path: third-party audit, per-period funding checks, optional
  `withdrawRemaining`, and threshold-proof rate limiting / purpose binding.

Full threat model: [`docs/PRIVACY.md`](docs/PRIVACY.md).

## 8. Repository layout

```
contracts/ShadePay.sol                    core contract (ERC-7984 custody + payroll + threshold proofs + auditor)
contracts/mocks/MockConfidentialUSD.sol   local-test-only ERC-7984 mock
test/ShadePay.ts                          15 Hardhat FHEVM tests
scripts/deploy.mjs                        BSC Testnet deployment (viem)
scripts/demo.mjs                          end-to-end testnet interaction + evidence
scripts/capture-screenshots.py            Playwright visual/functional verification → docs/screenshots/
scripts/readonly-fallback-check.py        Playwright checks for no-wallet actions, invalid period, deep links
deployments.bscTestnet.json               deployed address + deploy tx
testnet-demo-evidence.json                on-chain verification evidence (period 202701)
hardhat.config.ts                         Hardhat 3 + @fhevm/hardhat-plugin-v3 + solc 0.8.24 (cancun)

web/                                      live frontend (Vite 6 + React 18 + TypeScript + viem 2)
  src/config.ts                           addresses, chain, ABIs, evidence types
  src/evidence.ts                         typed import of ../testnet-demo-evidence.json
  src/lib/fhe.ts                          @zama-fhe/sdk 3.9.2 browser relayer wrapper (encrypt / user decrypt / public decrypt)
  src/lib/chain.ts, wallet.ts, tx.ts      viem public client, EIP-1193 wallet session, tx helper
  src/hooks/useChainState.ts              live read-only snapshot of period 202701
  src/hooks/useRunner.ts                  async action state machine for the role consoles
  src/components/                         TopBar, Hero, Tabs, Overview / Employer / Employee / Verifier / Auditor views
  src/styles.css                          dark institutional design system (Inter + JetBrains Mono, bundled)

docs/PRIVACY.md                           privacy & threat model
docs/screenshots/                         captured from the production build (desktop + mobile)
.github/workflows/deploy-pages.yml        build web/ → GitHub Pages (zero cost, Actions source)
```

## 9. Next steps

- Demo video (≤ 3 min), X thread (`@jaycee9178`), HackQuest submission.
- Unshield flow for employees (`cUSDCMock.unwrap` → `USDCMock`) — the SDK `unwrap`/`finalizeUnwrap` is already available.
- Mainnet hardening: third-party audit, per-period funding checks, threshold-proof rate limiting / purpose binding.
