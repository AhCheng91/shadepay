#!/usr/bin/env node
// End-to-end BSC Testnet verification for ShadePay:
//   Employer: mint USDCMock -> approve -> wrap -> setOperator -> fundPayroll -> setSalary (x2)
//   Alice (employee): claimSalary -> proveIncomeAtLeast (true + false) -> public decrypt via KMS
//   Employer/verifier: finalizeProof on-chain
//   Employer: grantAuditorAccess; Auditor decrypts period total (and NOT individual salaries)
// Writes deployments evidence to testnet-demo-evidence.json. Never prints private keys.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, parseAbi, parseGwei, formatEther, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { ZamaSDK } from '@zama-fhe/sdk';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { bscTestnet as zamaBscTestnet } from '@zama-fhe/sdk/chains';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const RPC = process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com';
const PERIOD = BigInt(process.env.SHADEPAY_PERIOD || '202612');
const UNIT = 1_000_000n; // cUSDC / USDCMock have 6 decimals on BSC Testnet
const CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const USDC = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
// BSC Testnet's minimum gas price is 0.1 gwei, but the public mempool is often flooded;
// a modest tip gets our FHE transactions mined promptly.
const GAS_PRICE = parseGwei(process.env.SHADEPAY_GAS_PRICE_GWEI || '3');

const DEPLOYMENT = JSON.parse(fs.readFileSync(path.join(ROOT, 'deployments.bscTestnet.json'), 'utf8'));
const SHADEPAY = DEPLOYMENT.address;
const PAYROLL_ABI = JSON.parse(fs.readFileSync(path.join(ROOT, 'artifacts/contracts/ShadePay.sol/ShadePay.json'), 'utf8')).abi;

const USDCMOCK_ABI = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address account) view returns (uint256)',
  'function decimals() view returns (uint8)',
]);
const CUSDC_ABI = parseAbi([
  'function wrap(address to, uint256 amount) returns (bytes32)',
  'function setOperator(address operator, uint48 until)',
  'function isOperator(address holder, address spender) view returns (bool)',
  'function confidentialBalanceOf(address account) view returns (bytes32)',
]);

function must(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name} in .env`);
  return v;
}

const chain = { ...bscTestnet, rpcUrls: { default: { http: [RPC] } } };
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const zamaChain = { ...zamaBscTestnet, network: RPC };

function walletFor(pk) {
  const account = privateKeyToAccount(pk);
  const walletClient = createWalletClient({ account, chain, transport: http(RPC) });
  return { account, walletClient };
}

function sdkFor(walletClient) {
  return new ZamaSDK(
    createConfig({
      chains: [zamaChain],
      publicClient,
      walletClient,
      relayers: { [zamaChain.id]: node() },
    }),
  );
}

const evidence = {
  chainId: 97,
  network: 'bscTestnet',
  shadepay: SHADEPAY,
  cUSDCMock: CUSDC,
  USDCMock: USDC,
  period: PERIOD.toString(),
  startedAt: new Date().toISOString(),
  accounts: {},
  transactions: [],
  checks: {},
};

function recordTx(label, hash, receipt) {
  const entry = {
    label,
    hash,
    blockNumber: receipt ? Number(receipt.blockNumber) : null,
    status: receipt ? receipt.status : null,
    gasUsed: receipt ? receipt.gasUsed.toString() : null,
  };
  evidence.transactions.push(entry);
  console.log(`[tx] ${label}: ${hash} ${receipt ? `(block ${entry.blockNumber}, gas ${entry.gasUsed})` : ''}`);
  return hash;
}

async function send(walletClient, label, params) {
  const hash = await walletClient.writeContract({ ...params, gasPrice: GAS_PRICE });
  console.log(`[sent] ${label}: ${hash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${label} (${hash})`);
  recordTx(label, hash, receipt);
  return receipt;
}

function firstValue(record) {
  const vals = Object.values(record);
  if (vals.length === 0) throw new Error('Empty decrypted record');
  return vals[0];
}

// JSON.stringify cannot serialize BigInt (viem returns uint64 handles/values as bigint).
const jsonReplacer = (_key, value) => (typeof value === 'bigint' ? value.toString() : value);

async function decrypt(sdk, handle, contractAddress) {
  const res = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }]);
  return firstValue(res);
}

// A never-funded confidential balance is the zero handle; the SDK maps it to 0n.
async function decryptMaybeZero(sdk, handle, contractAddress) {
  if (!handle || /^0x0+$/.test(handle)) return 0n;
  return decrypt(sdk, handle, contractAddress);
}

async function publicDecrypt(sdk, handle) {
  const res = await sdk.decryption.decryptPublicValues([handle]);
  return { value: firstValue(res.clearValues), decryptionProof: res.decryptionProof };
}

async function main() {
  const employer = walletFor(must('EMPLOYER_PRIVATE_KEY'));
  const alice = walletFor(must('ALICE_PRIVATE_KEY'));
  const bob = walletFor(must('BOB_PRIVATE_KEY'));
  const auditor = walletFor(must('AUDITOR_PRIVATE_KEY'));

  evidence.accounts = {
    employer: employer.account.address,
    alice: alice.account.address,
    bob: bob.account.address,
    auditor: auditor.account.address,
  };
  console.log('employer:', employer.account.address, '| alice:', alice.account.address, '| bob:', bob.account.address, '| auditor:', auditor.account.address);

  const sdkEmployer = sdkFor(employer.walletClient);
  const sdkAlice = sdkFor(alice.walletClient);
  const sdkBob = sdkFor(bob.walletClient);
  const sdkAuditor = sdkFor(auditor.walletClient);

  const employerBalanceStart = await publicClient.getBalance({ address: employer.account.address });
  console.log('employer tBNB balance:', formatEther(employerBalanceStart));

  // ------------------------------------------------------------------
  // 0. Fund Alice with a little tBNB if she does not have gas money yet
  // ------------------------------------------------------------------
  const aliceTbnbForGas = await publicClient.getBalance({ address: alice.account.address });
  if (aliceTbnbForGas < parseEther('0.01')) {
    const gasTopup = parseEther('0.02');
    const topupHash = await employer.walletClient.sendTransaction({ to: alice.account.address, value: gasTopup, gasPrice: GAS_PRICE });
    console.log(`[sent] employer -> alice gas top-up 0.02 tBNB: ${topupHash}`);
    const topupReceipt = await publicClient.waitForTransactionReceipt({ hash: topupHash });
    recordTx('employer -> alice gas top-up 0.02 tBNB', topupHash, topupReceipt);
  } else {
    console.log(`alice already has ${formatEther(aliceTbnbForGas)} tBNB for gas; skipping top-up`);
  }

  // ------------------------------------------------------------------
  // 1. Employer gets test USDC -> approves -> wraps into cUSDC -> operator
  // ------------------------------------------------------------------
  const wrapAmount = 10_000n * UNIT;
  await send(employer.walletClient, 'USDCMock.mint(employer, 10,000)', {
    address: USDC,
    abi: USDCMOCK_ABI,
    functionName: 'mint',
    args: [employer.account.address, wrapAmount],
    account: employer.account,
  });
  await send(employer.walletClient, 'USDCMock.approve(cUSDCMock, 10,000)', {
    address: USDC,
    abi: USDCMOCK_ABI,
    functionName: 'approve',
    args: [CUSDC, wrapAmount],
    account: employer.account,
  });
  await send(employer.walletClient, 'cUSDCMock.wrap(employer, 10,000)', {
    address: CUSDC,
    abi: CUSDC_ABI,
    functionName: 'wrap',
    args: [employer.account.address, wrapAmount],
    account: employer.account,
  });
  const until = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
  await send(employer.walletClient, 'cUSDCMock.setOperator(ShadePay, +30d)', {
    address: CUSDC,
    abi: CUSDC_ABI,
    functionName: 'setOperator',
    args: [SHADEPAY, until],
    account: employer.account,
  });

  // ------------------------------------------------------------------
  // 2. Fund the payroll period with an encrypted amount (5,000 cUSDC)
  // ------------------------------------------------------------------
  const FUND = 5_000n * UNIT;
  const SALARY_ALICE = 3_000n * UNIT;
  const SALARY_BOB = 1_500n * UNIT;
  const encFund = await sdkEmployer.encrypt({
    values: [{ value: FUND, type: 'euint64' }],
    contractAddress: SHADEPAY,
    userAddress: employer.account.address,
  });
  await send(employer.walletClient, `ShadePay.fundPayroll(${PERIOD}, enc 5,000 cUSDC)`, {
    address: SHADEPAY,
    abi: PAYROLL_ABI,
    functionName: 'fundPayroll',
    args: [PERIOD, encFund.encryptedValues[0], encFund.inputProof],
    account: employer.account,
  });

  // ------------------------------------------------------------------
  // 3. Set encrypted salaries: Alice 3,000 / Bob 1,500 cUSDC
  // ------------------------------------------------------------------
  const encAlice = await sdkEmployer.encrypt({
    values: [{ value: SALARY_ALICE, type: 'euint64' }],
    contractAddress: SHADEPAY,
    userAddress: employer.account.address,
  });
  await send(employer.walletClient, `ShadePay.setSalary(${PERIOD}, alice, enc 3,000 cUSDC)`, {
    address: SHADEPAY,
    abi: PAYROLL_ABI,
    functionName: 'setSalary',
    args: [PERIOD, alice.account.address, encAlice.encryptedValues[0], encAlice.inputProof],
    account: employer.account,
  });

  const encBob = await sdkEmployer.encrypt({
    values: [{ value: SALARY_BOB, type: 'euint64' }],
    contractAddress: SHADEPAY,
    userAddress: employer.account.address,
  });
  await send(employer.walletClient, `ShadePay.setSalary(${PERIOD}, bob, enc 1,500 cUSDC)`, {
    address: SHADEPAY,
    abi: PAYROLL_ABI,
    functionName: 'setSalary',
    args: [PERIOD, bob.account.address, encBob.encryptedValues[0], encBob.inputProof],
    account: employer.account,
  });

  // ------------------------------------------------------------------
  // 4. Payouts: Alice claims her own salary; employer pushes Bob's salary
  // ------------------------------------------------------------------
  // Snapshot token balances first so the payout check uses the delta of this run
  // (test accounts may hold cUSDC from earlier runs).
  const aliceBalBeforeHandle = await publicClient.readContract({
    address: CUSDC, abi: CUSDC_ABI, functionName: 'confidentialBalanceOf', args: [alice.account.address],
  });
  const bobBalBeforeHandle = await publicClient.readContract({
    address: CUSDC, abi: CUSDC_ABI, functionName: 'confidentialBalanceOf', args: [bob.account.address],
  });
  const aliceBalanceBefore = await decryptMaybeZero(sdkAlice, aliceBalBeforeHandle, CUSDC);
  const bobBalanceBefore = await decryptMaybeZero(sdkBob, bobBalBeforeHandle, CUSDC);

  await send(alice.walletClient, `ShadePay.claimSalary(${PERIOD}) by alice`, {
    address: SHADEPAY,
    abi: PAYROLL_ABI,
    functionName: 'claimSalary',
    args: [PERIOD],
    account: alice.account,
  });
  await send(employer.walletClient, `ShadePay.paySalary(${PERIOD}, bob) by employer`, {
    address: SHADEPAY,
    abi: PAYROLL_ABI,
    functionName: 'paySalary',
    args: [PERIOD, bob.account.address],
    account: employer.account,
  });

  // ------------------------------------------------------------------
  // 5. Private decryptions
  // ------------------------------------------------------------------
  const salaryAliceHandle = await publicClient.readContract({
    address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'getSalary', args: [PERIOD, alice.account.address],
  });
  const salaryBobHandle = await publicClient.readContract({
    address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'getSalary', args: [PERIOD, bob.account.address],
  });
  const totalHandle = await publicClient.readContract({
    address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'getPeriodTotal', args: [PERIOD],
  });
  const fundedHandle = await publicClient.readContract({
    address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'getPeriodFunded', args: [PERIOD],
  });
  const paidHandle = await publicClient.readContract({
    address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'getPeriodPaid', args: [PERIOD],
  });

  evidence.handles = {
    salaryAlice: salaryAliceHandle,
    salaryBob: salaryBobHandle,
    periodTotal: totalHandle,
    periodFunded: fundedHandle,
    periodPaid: paidHandle,
  };

  const aliceSalaryClear = await decrypt(sdkAlice, salaryAliceHandle, SHADEPAY);
  const bobSalaryClear = await decrypt(sdkBob, salaryBobHandle, SHADEPAY);
  const employerTotalClear = await decrypt(sdkEmployer, totalHandle, SHADEPAY);
  const employerFundedClear = await decrypt(sdkEmployer, fundedHandle, SHADEPAY);
  const employerPaidClear = await decrypt(sdkEmployer, paidHandle, SHADEPAY);

  const aliceBalHandle = await publicClient.readContract({
    address: CUSDC, abi: CUSDC_ABI, functionName: 'confidentialBalanceOf', args: [alice.account.address],
  });
  const bobBalHandle = await publicClient.readContract({
    address: CUSDC, abi: CUSDC_ABI, functionName: 'confidentialBalanceOf', args: [bob.account.address],
  });
  const aliceTokenBalance = await decrypt(sdkAlice, aliceBalHandle, CUSDC);
  const bobTokenBalance = await decrypt(sdkBob, bobBalHandle, CUSDC);
  const alicePayoutDelta = BigInt(aliceTokenBalance) - BigInt(aliceBalanceBefore);
  const bobPayoutDelta = BigInt(bobTokenBalance) - BigInt(bobBalanceBefore);

  evidence.checks.decryptions = {
    aliceSalaryByAlice: aliceSalaryClear.toString(),
    bobSalaryByBob: bobSalaryClear.toString(),
    employerPeriodTotal: employerTotalClear.toString(),
    employerPeriodFunded: employerFundedClear.toString(),
    employerPeriodPaid: employerPaidClear.toString(),
    aliceTokenBalanceBefore: aliceBalanceBefore.toString(),
    bobTokenBalanceBefore: bobBalanceBefore.toString(),
    aliceTokenBalance: aliceTokenBalance.toString(),
    bobTokenBalance: bobTokenBalance.toString(),
    alicePayoutDelta: alicePayoutDelta.toString(),
    bobPayoutDelta: bobPayoutDelta.toString(),
  };
  console.log('decryptions:', JSON.stringify(evidence.checks.decryptions));

  // Unauthorized decryption must fail (ACL)
  try {
    await decrypt(sdkBob, salaryAliceHandle, SHADEPAY);
    evidence.checks.bobCannotDecryptAliceSalary = { rejected: false };
  } catch (e) {
    evidence.checks.bobCannotDecryptAliceSalary = { rejected: true, error: String(e?.name || e) };
  }
  try {
    await decrypt(sdkAuditor, salaryAliceHandle, SHADEPAY);
    evidence.checks.auditorCannotDecryptAliceSalaryBeforeGrant = { rejected: false };
  } catch (e) {
    evidence.checks.auditorCannotDecryptAliceSalaryBeforeGrant = { rejected: true, error: String(e?.name || e) };
  }
  try {
    await decrypt(sdkAlice, totalHandle, SHADEPAY);
    evidence.checks.aliceCannotDecryptPeriodTotal = { rejected: false };
  } catch (e) {
    evidence.checks.aliceCannotDecryptPeriodTotal = { rejected: true, error: String(e?.name || e) };
  }
  console.log('negative decrypt checks:', JSON.stringify({
    bobCannotDecryptAliceSalary: evidence.checks.bobCannotDecryptAliceSalary,
    auditorCannotDecryptAliceSalaryBeforeGrant: evidence.checks.auditorCannotDecryptAliceSalaryBeforeGrant,
    aliceCannotDecryptPeriodTotal: evidence.checks.aliceCannotDecryptPeriodTotal,
  }));

  // ------------------------------------------------------------------
  // 6. Selective income threshold proofs: 3,000 >= 2,500 (true) & >= 4,000 (false)
  // ------------------------------------------------------------------
  const proofChecks = [];
  for (const [label, threshold, expected] of [
    ['gte_2500', 2_500n * UNIT, true],
    ['gte_4000', 4_000n * UNIT, false],
  ]) {
    await send(alice.walletClient, `ShadePay.proveIncomeAtLeast(${PERIOD}, ${label})`, {
      address: SHADEPAY,
      abi: PAYROLL_ABI,
      functionName: 'proveIncomeAtLeast',
      args: [PERIOD, threshold],
      account: alice.account,
    });
    const proveTxHash = evidence.transactions[evidence.transactions.length - 1].hash;
    const proofCount = await publicClient.readContract({ address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'proofCount' });
    const proofId = proofCount;
    const proof = await publicClient.readContract({ address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'getProof', args: [proofId] });
    const resultHandle = proof[3];
    const pub = await publicDecrypt(sdkAlice, resultHandle);

    // finalize on-chain with the KMS proof (sent by the employer/verifier wallet)
    await send(employer.walletClient, `ShadePay.finalizeProof(${proofId}, ${pub.value})`, {
      address: SHADEPAY,
      abi: PAYROLL_ABI,
      functionName: 'finalizeProof',
      args: [proofId, pub.value, pub.decryptionProof],
      account: employer.account,
    });
    const finalized = await publicClient.readContract({ address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'getProof', args: [proofId] });

    proofChecks.push({
      proofId: proofId.toString(),
      threshold: threshold.toString(),
      resultHandle,
      publicDecrypted: pub.value,
      expected,
      matched: pub.value === expected,
      finalizedOnChain: finalized[5],
      verifiedOnChain: finalized[6],
      txHash: proveTxHash,
    });
    console.log(`proof ${proofId}: threshold=${threshold} public=${pub.value} expected=${expected} finalized=${finalized[5]} verified=${finalized[6]}`);
  }
  evidence.checks.proofs = proofChecks;

  // The salary handle itself must NOT be publicly decryptable
  try {
    await publicDecrypt(sdkAlice, salaryAliceHandle);
    evidence.checks.salaryNotPubliclyDecryptable = { rejected: false };
  } catch (e) {
    evidence.checks.salaryNotPubliclyDecryptable = { rejected: true, error: String(e?.name || e).slice(0, 200) };
  }
  console.log('salaryNotPubliclyDecryptable:', JSON.stringify(evidence.checks.salaryNotPubliclyDecryptable));

  // ------------------------------------------------------------------
  // 7. Auditor: period-total disclosure only
  // ------------------------------------------------------------------
  await send(employer.walletClient, `ShadePay.grantAuditorAccess(${PERIOD}, auditor)`, {
    address: SHADEPAY,
    abi: PAYROLL_ABI,
    functionName: 'grantAuditorAccess',
    args: [PERIOD, auditor.account.address],
    account: employer.account,
  });

  const auditorTotalClear = await decrypt(sdkAuditor, totalHandle, SHADEPAY);
  evidence.checks.auditorPeriodTotal = auditorTotalClear.toString();
  console.log('auditor decrypted periodTotal:', auditorTotalClear.toString());

  try {
    await decrypt(sdkAuditor, salaryAliceHandle, SHADEPAY);
    evidence.checks.auditorCannotDecryptAliceSalaryAfterGrant = { rejected: false };
  } catch (e) {
    evidence.checks.auditorCannotDecryptAliceSalaryAfterGrant = { rejected: true, error: String(e?.name || e) };
  }
  console.log('auditorCannotDecryptAliceSalaryAfterGrant:', JSON.stringify(evidence.checks.auditorCannotDecryptAliceSalaryAfterGrant));

  const isPaidAlice = await publicClient.readContract({ address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'isPaid', args: [PERIOD, alice.account.address] });
  const isPaidBob = await publicClient.readContract({ address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'isPaid', args: [PERIOD, bob.account.address] });
  const periodInfo = await publicClient.readContract({ address: SHADEPAY, abi: PAYROLL_ABI, functionName: 'getPeriodInfo', args: [PERIOD] });
  const periodInfoObj = Array.isArray(periodInfo)
    ? { employeeCount: Number(periodInfo[0]), locked: periodInfo[1], auditors: periodInfo[2] }
    : { employeeCount: Number(periodInfo.employeeCount), locked: periodInfo.locked, auditors: periodInfo.auditors };
  evidence.checks.isPaidAlice = isPaidAlice;
  evidence.checks.isPaidBob = isPaidBob;
  evidence.checks.periodInfo = periodInfoObj;

  const employerBalanceEnd = await publicClient.getBalance({ address: employer.account.address });
  const aliceBalanceEnd = await publicClient.getBalance({ address: alice.account.address });
  evidence.balances = {
    employerTbnbStart: formatEther(employerBalanceStart),
    employerTbnbEnd: formatEther(employerBalanceEnd),
    aliceTbnbEnd: formatEther(aliceBalanceEnd),
  };
  evidence.finishedAt = new Date().toISOString();

  const ok =
    evidence.checks.decryptions.aliceSalaryByAlice === SALARY_ALICE.toString() &&
    evidence.checks.decryptions.bobSalaryByBob === SALARY_BOB.toString() &&
    evidence.checks.decryptions.employerPeriodTotal === (SALARY_ALICE + SALARY_BOB).toString() &&
    evidence.checks.decryptions.employerPeriodFunded === FUND.toString() &&
    evidence.checks.decryptions.employerPeriodPaid === (SALARY_ALICE + SALARY_BOB).toString() &&
    evidence.checks.decryptions.alicePayoutDelta === SALARY_ALICE.toString() &&
    evidence.checks.decryptions.bobPayoutDelta === SALARY_BOB.toString() &&
    evidence.checks.auditorPeriodTotal === (SALARY_ALICE + SALARY_BOB).toString() &&
    proofChecks.every((p) => p.matched && p.finalizedOnChain && p.verifiedOnChain === p.expected) &&
    evidence.checks.bobCannotDecryptAliceSalary.rejected &&
    evidence.checks.auditorCannotDecryptAliceSalaryAfterGrant.rejected &&
    evidence.checks.aliceCannotDecryptPeriodTotal.rejected &&
    evidence.checks.salaryNotPubliclyDecryptable.rejected &&
    isPaidAlice && isPaidBob;

  evidence.allChecksPassed = ok;
  const outPath = path.join(ROOT, 'testnet-demo-evidence.json');
  fs.writeFileSync(outPath, JSON.stringify(evidence, jsonReplacer, 2) + '\n');
  console.log('ALL CHECKS PASSED:', ok);
  console.log(`employer tBNB start ${evidence.balances.employerTbnbStart} -> end ${evidence.balances.employerTbnbEnd}; alice ${evidence.balances.aliceTbnbEnd}`);
  console.log('saved', outPath);
  if (!ok) process.exit(1);
}

main().catch((err) => {
  console.error('DEMO FAILED:', err);
  evidence.error = String(err?.stack || err);
  evidence.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(ROOT, 'testnet-demo-evidence.json'), JSON.stringify(evidence, jsonReplacer, 2) + '\n');
  process.exit(1);
});
