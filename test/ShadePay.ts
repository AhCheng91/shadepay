import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import type { Address } from 'viem';

const connection = await network.create();
const { fhevm, viem } = connection;
const wallets = await viem.getWalletClients();
const [employerWallet, aliceWallet, bobWallet, auditorWallet, outsiderWallet] = wallets;

const EMPLOYER = employerWallet.account.address;
const ALICE = aliceWallet.account.address;
const BOB = bobWallet.account.address;
const AUDITOR = auditorWallet.account.address;
const OUTSIDER = outsiderWallet.account.address;

const PERIOD = 202612n;
const PERIOD_NEXT = 202701n;
const UNIT = 1_000_000n; // cUSDC has 6 decimals; amounts are in token base units

type Wallet = (typeof wallets)[number];

async function deployShadePay() {
  const token = await viem.deployContract('MockConfidentialUSD', [], { client: { wallet: employerWallet } });
  const payroll = await viem.deployContract('ShadePay', [token.address], { client: { wallet: employerWallet } });
  return { tokenAddress: token.address as Address, payrollAddress: payroll.address as Address };
}

async function payrollAs(address: Address, wallet: Wallet) {
  return viem.getContractAt('ShadePay', address, { client: { wallet } });
}

async function tokenAs(address: Address, wallet: Wallet) {
  return viem.getContractAt('MockConfidentialUSD', address, { client: { wallet } });
}

async function encryptAmount(payrollAddress: Address, value: bigint, userAddress: Address) {
  return fhevm.helpers.encryptUint64({ value, contractAddress: payrollAddress, userAddress });
}

/** Deploys token + ShadePay, mints 6,000 cUSDC to the employer, approves ShadePay as operator
 *  and funds `period` with 5,000 cUSDC. */
async function deployFunded(period = PERIOD) {
  const { tokenAddress, payrollAddress } = await deployShadePay();
  const token = await tokenAs(tokenAddress, employerWallet);
  const payroll = await payrollAs(payrollAddress, employerWallet);

  await token.write.mint([EMPLOYER, 6_000n * UNIT]);
  await token.write.setOperator([payrollAddress, 4_000_000_000n]); // far-future Unix timestamp

  const funding = await encryptAmount(payrollAddress, 5_000n * UNIT, EMPLOYER);
  await payroll.write.fundPayroll([period, funding.externalEuint64, funding.inputProof]);

  return { tokenAddress, payrollAddress };
}

async function setSalary(payrollAddress: Address, period: bigint, employee: Address, amount: bigint) {
  const payroll = await payrollAs(payrollAddress, employerWallet);
  const enc = await encryptAmount(payrollAddress, amount, EMPLOYER);
  await payroll.write.setSalary([period, employee, enc.externalEuint64, enc.inputProof]);
}

async function decryptUint64(handle: `0x${string}`, contractAddress: Address, userAddress: Address) {
  return fhevm.helpers.decryptUint64({ euint64: handle, contractAddress, userAddress });
}

void describe('ShadePay', async function () {
  void describe('deployment', async function () {
    void it('sets the employer and confidential token, and rejects a zero token address', async function () {
      const { tokenAddress, payrollAddress } = await deployShadePay();
      const payroll = await payrollAs(payrollAddress, employerWallet);

      assert.equal((await payroll.read.employer()).toLowerCase(), EMPLOYER.toLowerCase());
      assert.equal((await payroll.read.token()).toLowerCase(), tokenAddress.toLowerCase());
      assert.equal((await payroll.read.proofCount()).toString(), '0');

      await assert.rejects(async () => {
        await viem.deployContract('ShadePay', ['0x0000000000000000000000000000000000000000'], {
          client: { wallet: employerWallet },
        });
      });
    });
  });

  void describe('encrypted payroll funding', async function () {
    void it('pulls an encrypted deposit with confidentialTransferFrom and lets the employer decrypt the period budget', async function () {
      const { tokenAddress, payrollAddress } = await deployFunded();
      const payroll = await payrollAs(payrollAddress, employerWallet);
      const token = await tokenAs(tokenAddress, employerWallet);

      const funded = await decryptUint64(await payroll.read.getPeriodFunded([PERIOD]), payrollAddress, EMPLOYER);
      assert.equal(funded, 5_000n * UNIT);

      // 6,000 minted - 5,000 deposited into the period budget = 1,000 left in the employer wallet
      const balanceHandle = await token.read.confidentialBalanceOf([EMPLOYER]);
      const balance = await decryptUint64(balanceHandle, tokenAddress, EMPLOYER);
      assert.equal(balance, 1_000n * UNIT);
    });

    void it('lets the employer top up a period budget with a second encrypted deposit', async function () {
      const { tokenAddress, payrollAddress } = await deployFunded();
      const payroll = await payrollAs(payrollAddress, employerWallet);

      const extra = await encryptAmount(payrollAddress, 500n * UNIT, EMPLOYER);
      await payroll.write.fundPayroll([PERIOD, extra.externalEuint64, extra.inputProof]);

      const funded = await decryptUint64(await payroll.read.getPeriodFunded([PERIOD]), payrollAddress, EMPLOYER);
      assert.equal(funded, 5_500n * UNIT);
    });

    void it('rejects funding from a non-employer', async function () {
      const { payrollAddress } = await deployShadePay();
      const outsiderPayroll = await payrollAs(payrollAddress, outsiderWallet);
      const enc = await encryptAmount(payrollAddress, 100n * UNIT, OUTSIDER);

      await assert.rejects(async () => {
        await outsiderPayroll.write.fundPayroll([PERIOD, enc.externalEuint64, enc.inputProof]);
      }, /NotEmployer/);
    });
  });

  void describe('encrypted salaries and private decryption', async function () {
    void it('stores encrypted salaries and lets the employee, employer decrypt their own records', async function () {
      const { payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);
      await setSalary(payrollAddress, PERIOD, BOB, 1_500n * UNIT);

      const payroll = await payrollAs(payrollAddress, employerWallet);

      const aliceSalaryHandle = await payroll.read.getSalary([PERIOD, ALICE]);
      const bobSalaryHandle = await payroll.read.getSalary([PERIOD, BOB]);

      // Employee decrypts their own salary.
      assert.equal(await decryptUint64(aliceSalaryHandle, payrollAddress, ALICE), 3_000n * UNIT);
      assert.equal(await decryptUint64(bobSalaryHandle, payrollAddress, BOB), 1_500n * UNIT);

      // Employer can decrypt the salaries it encrypted.
      assert.equal(await decryptUint64(aliceSalaryHandle, payrollAddress, EMPLOYER), 3_000n * UNIT);
      assert.equal(await decryptUint64(bobSalaryHandle, payrollAddress, EMPLOYER), 1_500n * UNIT);

      // Period total is the homomorphic sum, readable by the employer.
      const totalHandle = await payroll.read.getPeriodTotal([PERIOD]);
      assert.equal(await decryptUint64(totalHandle, payrollAddress, EMPLOYER), 4_500n * UNIT);

      // Employment metadata is public, salary values are not.
      const employees = await payroll.read.getEmployees([PERIOD]);
      assert.deepEqual(
        employees.map((a: string) => a.toLowerCase()),
        [ALICE.toLowerCase(), BOB.toLowerCase()],
      );
      assert.equal(await payroll.read.isSalaried([PERIOD, ALICE]), true);
      assert.equal(await payroll.read.isPaid([PERIOD, ALICE]), false);
    });

    void it('blocks unauthorized decryption of another employee salary, the period total and the budget', async function () {
      const { payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);

      const payroll = await payrollAs(payrollAddress, employerWallet);
      const aliceSalaryHandle = await payroll.read.getSalary([PERIOD, ALICE]);
      const totalHandle = await payroll.read.getPeriodTotal([PERIOD]);
      const fundedHandle = await payroll.read.getPeriodFunded([PERIOD]);

      // Coworker (Bob) and an unrelated outsider cannot decrypt Alice's salary.
      await assert.rejects(() => decryptUint64(aliceSalaryHandle, payrollAddress, BOB));
      await assert.rejects(() => decryptUint64(aliceSalaryHandle, payrollAddress, OUTSIDER));

      // Employees cannot read the employer's budget or the period total.
      await assert.rejects(() => decryptUint64(totalHandle, payrollAddress, ALICE));
      await assert.rejects(() => decryptUint64(fundedHandle, payrollAddress, ALICE));
      await assert.rejects(() => decryptUint64(fundedHandle, payrollAddress, OUTSIDER));
    });

    void it('rejects duplicate salaries and salary changes by non-employers', async function () {
      const { payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);

      await assert.rejects(async () => {
        await setSalary(payrollAddress, PERIOD, ALICE, 3_500n * UNIT);
      }, /SalaryAlreadySet/);

      const alicePayroll = await payrollAs(payrollAddress, aliceWallet);
      const enc = await encryptAmount(payrollAddress, 4_000n * UNIT, ALICE);
      await assert.rejects(async () => {
        await alicePayroll.write.setSalary([PERIOD, BOB, enc.externalEuint64, enc.inputProof]);
      }, /NotEmployer/);
    });
  });

  void describe('employee payouts', async function () {
    void it('lets an employee claim their encrypted salary from the funded budget', async function () {
      const { tokenAddress, payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);
      await setSalary(payrollAddress, PERIOD, BOB, 1_500n * UNIT);

      const alicePayroll = await payrollAs(payrollAddress, aliceWallet);
      await alicePayroll.write.claimSalary([PERIOD]);

      const tokenAsAlice = await tokenAs(tokenAddress, aliceWallet);
      const balanceHandle = await tokenAsAlice.read.confidentialBalanceOf([ALICE]);
      assert.equal(await decryptUint64(balanceHandle, tokenAddress, ALICE), 3_000n * UNIT);

      const payroll = await payrollAs(payrollAddress, employerWallet);
      assert.equal(await payroll.read.isPaid([PERIOD, ALICE]), true);
      assert.equal(await payroll.read.isPaid([PERIOD, BOB]), false);
      const paidHandle = await payroll.read.getPeriodPaid([PERIOD]);
      assert.equal(await decryptUint64(paidHandle, payrollAddress, EMPLOYER), 3_000n * UNIT);
      // The period paid total is employer-only, even for the first employee paid.
      await assert.rejects(() => decryptUint64(paidHandle, payrollAddress, ALICE));

      // Cannot claim twice.
      await assert.rejects(async () => {
        await alicePayroll.write.claimSalary([PERIOD]);
      }, /SalaryAlreadyPaid/);
    });

    void it('lets the employer push a single salary payout to an employee wallet', async function () {
      const { tokenAddress, payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);
      await setSalary(payrollAddress, PERIOD, BOB, 1_500n * UNIT);

      const payroll = await payrollAs(payrollAddress, employerWallet);
      await payroll.write.paySalary([PERIOD, BOB]);

      const tokenAsBob = await tokenAs(tokenAddress, bobWallet);
      const balanceHandle = await tokenAsBob.read.confidentialBalanceOf([BOB]);
      assert.equal(await decryptUint64(balanceHandle, tokenAddress, BOB), 1_500n * UNIT);

      const paidHandle = await payroll.read.getPeriodPaid([PERIOD]);
      assert.equal(await decryptUint64(paidHandle, payrollAddress, EMPLOYER), 1_500n * UNIT);

      // Bob cannot be paid twice, nor push payouts himself.
      await assert.rejects(async () => {
        await payroll.write.paySalary([PERIOD, BOB]);
      }, /SalaryAlreadyPaid/);
      const bobPayroll = await payrollAs(payrollAddress, bobWallet);
      await assert.rejects(async () => {
        await bobPayroll.write.paySalary([PERIOD, ALICE]);
      }, /NotEmployer/);
    });

    void it('rejects claims from an address without a salary and pays only the rightful employee', async function () {
      const { tokenAddress, payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);

      const outsiderPayroll = await payrollAs(payrollAddress, outsiderWallet);
      await assert.rejects(async () => {
        await outsiderPayroll.write.claimSalary([PERIOD]);
      }, /NoSalary/);

      // Bob has no salary either.
      const bobPayroll = await payrollAs(payrollAddress, bobWallet);
      await assert.rejects(async () => {
        await bobPayroll.write.claimSalary([PERIOD]);
      }, /NoSalary/);

      // After Alice claims, an outsider's token balance was never initialized.
      await (await payrollAs(payrollAddress, employerWallet)).write.paySalary([PERIOD, ALICE]);
      const tokenAsAlice = await tokenAs(tokenAddress, aliceWallet);
      assert.equal(
        await decryptUint64(await tokenAsAlice.read.confidentialBalanceOf([ALICE]), tokenAddress, ALICE),
        3_000n * UNIT,
      );
    });
  });

  void describe('selective income threshold proofs', async function () {
    void it('returns true when salary >= threshold and false otherwise, with only the ebool made public', async function () {
      const { payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);

      const alicePayroll = await payrollAs(payrollAddress, aliceWallet);

      // 3,000 >= 2,500 -> true
      await alicePayroll.write.proveIncomeAtLeast([PERIOD, 2_500n * UNIT]);
      // 3,000 >= 3,000 (boundary) -> true
      await alicePayroll.write.proveIncomeAtLeast([PERIOD, 3_000n * UNIT]);
      // 3,000 >= 3,001 -> false
      await alicePayroll.write.proveIncomeAtLeast([PERIOD, 3_000n * UNIT + 1n]);

      assert.equal(( await alicePayroll.read.proofCount()).toString(), '3');

      const readProof = async (proofId: bigint) => {
        const [employee, period, threshold, result, requestedAt, finalized, verified] =
          await alicePayroll.read.getProof([proofId]);
        return { employee, period, threshold, result, requestedAt, finalized, verified };
      };

      const p1 = await readProof(1n);
      assert.equal(p1.employee.toLowerCase(), ALICE.toLowerCase());
      assert.equal(p1.period, PERIOD);
      assert.equal(p1.threshold, 2_500n * UNIT);
      assert.equal(p1.finalized, false);
      assert.equal(p1.requestedAt > 0n, true);
      assert.equal(await fhevm.helpers.decryptPublicBool({ ebool: p1.result }), true);

      const p2 = await readProof(2n);
      assert.equal(await fhevm.helpers.decryptPublicBool({ ebool: p2.result }), true);

      const p3 = await readProof(3n);
      assert.equal(await fhevm.helpers.decryptPublicBool({ ebool: p3.result }), false);

      // The salary itself must NOT be publicly decryptable — only the 1-bit ebool is.
      const salaryHandle = await alicePayroll.read.getSalary([PERIOD, ALICE]);
      await assert.rejects(() => fhevm.helpers.decryptPublicUint64({ euint64: salaryHandle }));

      // And the verifier still cannot user-decrypt the salary.
      await assert.rejects(() => decryptUint64(salaryHandle, payrollAddress, OUTSIDER));
    });

    void it('only lets a salaried employee prove their own income', async function () {
      const { payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);

      const outsiderPayroll = await payrollAs(payrollAddress, outsiderWallet);
      await assert.rejects(async () => {
        await outsiderPayroll.write.proveIncomeAtLeast([PERIOD, 1_000n * UNIT]);
      }, /NoSalary/);

      // Bob has no salary record in this period either.
      const bobPayroll = await payrollAs(payrollAddress, bobWallet);
      await assert.rejects(async () => {
        await bobPayroll.write.proveIncomeAtLeast([PERIOD, 1_000n * UNIT]);
      }, /NoSalary/);
    });

    void it('finalizes a proof on-chain with the KMS signature and rejects forged values', async function () {
      const { payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);

      const alicePayroll = await payrollAs(payrollAddress, aliceWallet);
      const verifierPayroll = await payrollAs(payrollAddress, outsiderWallet);

      // True proof
      await alicePayroll.write.proveIncomeAtLeast([PERIOD, 2_500n * UNIT]);
      const [, , , trueHandle] = await verifierPayroll.read.getProof([1n]);
      const truePublic = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: trueHandle });
      assert.equal(truePublic.clearValue, true);

      // A forged clear value with the real proof must be rejected.
      await assert.rejects(async () => {
        await verifierPayroll.write.finalizeProof([1n, false, truePublic.checkSignaturesArgs.decryptionProof]);
      });

      await verifierPayroll.write.finalizeProof([1n, truePublic.clearValue, truePublic.checkSignaturesArgs.decryptionProof]);

      const [, , , , , finalized, verified] = await verifierPayroll.read.getProof([1n]);
      assert.equal(finalized, true);
      assert.equal(verified, true);

      // Cannot finalize twice.
      await assert.rejects(async () => {
        await verifierPayroll.write.finalizeProof([1n, truePublic.clearValue, truePublic.checkSignaturesArgs.decryptionProof]);
      }, /ProofAlreadyFinalized/);

      // False proof: 3,000 >= 3,500 -> false
      await alicePayroll.write.proveIncomeAtLeast([PERIOD, 3_500n * UNIT]);
      const [, , , falseHandle] = await verifierPayroll.read.getProof([2n]);
      const falsePublic = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: falseHandle });
      assert.equal(falsePublic.clearValue, false);
      await verifierPayroll.write.finalizeProof([2n, falsePublic.clearValue, falsePublic.checkSignaturesArgs.decryptionProof]);

      const [, , , , , finalized2, verified2] = await verifierPayroll.read.getProof([2n]);
      assert.equal(finalized2, true);
      assert.equal(verified2, false);

      // Unknown proof id.
      await assert.rejects(async () => {
        await verifierPayroll.write.finalizeProof([99n, true, truePublic.checkSignaturesArgs.decryptionProof]);
      }, /ProofNotFound/);
    });
  });

  void describe('auditor period-total disclosure', async function () {
    void it('grants the auditor access to the period total only, not to individual salaries', async function () {
      const { payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);
      await setSalary(payrollAddress, PERIOD, BOB, 1_500n * UNIT);

      const payroll = await payrollAs(payrollAddress, employerWallet);
      await payroll.write.grantAuditorAccess([PERIOD, AUDITOR]);

      assert.equal(await payroll.read.hasAuditorAccess([PERIOD, AUDITOR]), true);
      const [count, locked, auditors] = await payroll.read.getPeriodInfo([PERIOD]);
      assert.equal(count, 2);
      assert.equal(locked, true);
      assert.deepEqual(
        auditors.map((a: string) => a.toLowerCase()),
        [AUDITOR.toLowerCase()],
      );

      // Auditor decrypts the period total (4,500 cUSDC).
      const totalHandle = await payroll.read.getPeriodTotal([PERIOD]);
      assert.equal(await decryptUint64(totalHandle, payrollAddress, AUDITOR), 4_500n * UNIT);

      // Auditor must NOT be able to decrypt individual salaries.
      const aliceSalaryHandle = await payroll.read.getSalary([PERIOD, ALICE]);
      await assert.rejects(() => decryptUint64(aliceSalaryHandle, payrollAddress, AUDITOR));
      await assert.rejects(() => decryptUint64(aliceSalaryHandle, payrollAddress, OUTSIDER));

      // Outsider cannot decrypt the total.
      await assert.rejects(() => decryptUint64(totalHandle, payrollAddress, OUTSIDER));

      // The period is locked once disclosed.
      await assert.rejects(async () => {
        await setSalary(payrollAddress, PERIOD, OUTSIDER, 100n * UNIT);
      }, /PeriodLocked/);

      // Non-employer cannot grant auditor access.
      const outsiderPayroll = await payrollAs(payrollAddress, outsiderWallet);
      await assert.rejects(async () => {
        await outsiderPayroll.write.grantAuditorAccess([PERIOD, OUTSIDER]);
      }, /NotEmployer/);
    });

    void it('keeps disclosure per period: an auditor of one period cannot read another period total', async function () {
      const { payrollAddress } = await deployFunded();
      await setSalary(payrollAddress, PERIOD, ALICE, 3_000n * UNIT);
      await setSalary(payrollAddress, PERIOD, BOB, 1_500n * UNIT);

      await setSalary(payrollAddress, PERIOD_NEXT, ALICE, 1_000n * UNIT);
      await setSalary(payrollAddress, PERIOD_NEXT, BOB, 500n * UNIT);

      const payroll = await payrollAs(payrollAddress, employerWallet);
      await payroll.write.grantAuditorAccess([PERIOD, AUDITOR]);
      await payroll.write.grantAuditorAccess([PERIOD_NEXT, OUTSIDER]);

      const totalFirst = await payroll.read.getPeriodTotal([PERIOD]);
      const totalSecond = await payroll.read.getPeriodTotal([PERIOD_NEXT]);

      assert.equal(await decryptUint64(totalFirst, payrollAddress, AUDITOR), 4_500n * UNIT);
      assert.equal(await decryptUint64(totalSecond, payrollAddress, OUTSIDER), 1_500n * UNIT);

      // Cross-period access is denied.
      await assert.rejects(() => decryptUint64(totalSecond, payrollAddress, AUDITOR));
      await assert.rejects(() => decryptUint64(totalFirst, payrollAddress, OUTSIDER));

      // And the payment flow still works after disclosure.
      const alicePayroll = await payrollAs(payrollAddress, aliceWallet);
      await alicePayroll.write.claimSalary([PERIOD]);
      assert.equal(await payroll.read.isPaid([PERIOD, ALICE]), true);
    });
  });
});
