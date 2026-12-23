import { useCallback, useEffect, useMemo, useState } from 'react';
import { isAddress, type Address, type Hex } from 'viem';
import {
  ACCOUNTS,
  CUSDC_ADDRESS,
  PERIOD,
  SHADEPAY_ADDRESS,
  USDC_ADDRESS,
  cusdcAbi,
  shadepayAbi,
  usdcAbi,
} from '../config';
import { publicClient } from '../lib/chain';
import { makeWalletClient } from '../lib/wallet';
import { decryptHandle, encryptUint64, getWalletSdk } from '../lib/fhe';
import { sendAndWait } from '../lib/tx';
import { fmtCusdc, isZeroHandle, parseCusdc, shortAddr } from '../lib/format';
import { useRunner } from '../hooks/useRunner';
import type { WalletSession } from '../lib/session';
import type { ChainState } from '../hooks/useChainState';
import { Button, Card, CardHead, Field, HandleChip, Notice, Pill, StatTile } from './ui';
import { OutcomeNotice, RoleBanner } from './RoleBanner';
import { IconBolt, IconCheck, IconKey, IconLock, IconWallet } from './icons';

interface Props {
  wallet: WalletSession;
  chain: ChainState;
  refresh: () => void | Promise<void>;
}

type StepKey = 'mint' | 'approve' | 'wrap' | 'operator';

interface PeriodSnapshot {
  valid: boolean;
  employeeCount?: number;
  locked?: boolean;
  auditors?: Address[];
  funded?: Hex;
  paid?: Hex;
  total?: Hex;
}

export function EmployerView({ wallet, chain, refresh }: Props) {
  const [period, setPeriod] = useState(String(PERIOD));
  const [wrapAmount, setWrapAmount] = useState('10000');
  const [fundAmount, setFundAmount] = useState('5000');
  const [employeeAddr, setEmployeeAddr] = useState<string>(ACCOUNTS.alice);
  const [salaryAmount, setSalaryAmount] = useState('3000');
  const [payEmployee, setPayEmployee] = useState<string>(ACCOUNTS.bob);
  const [auditorAddr, setAuditorAddr] = useState<string>(ACCOUNTS.auditor);
  const [snap, setSnap] = useState<PeriodSnapshot | null>(null);
  const [decrypted, setDecrypted] = useState<{ funded?: bigint; paid?: bigint; total?: bigint } | null>(null);

  const periodBig = useMemo(() => (/^\d+$/.test(period.trim()) ? BigInt(period.trim()) : null), [period]);
  const periodValid = periodBig !== null && periodBig > 0n;

  const loadPeriod = useCallback(async () => {
    if (!periodValid || periodBig === null) {
      setSnap(null);
      return;
    }
    try {
      const [info, funded, paid, total] = await Promise.all([
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getPeriodInfo', args: [periodBig] }),
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getPeriodFunded', args: [periodBig] }),
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getPeriodPaid', args: [periodBig] }),
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getPeriodTotal', args: [periodBig] }),
      ]);
      setSnap({
        valid: true,
        employeeCount: Number(info[0]),
        locked: Boolean(info[1]),
        auditors: [...(info[2] as readonly Address[])],
        funded: funded as Hex,
        paid: paid as Hex,
        total: total as Hex,
      });
    } catch {
      setSnap({ valid: false });
    }
  }, [periodBig, periodValid]);

  useEffect(() => {
    setDecrypted(null);
    loadPeriod();
  }, [loadPeriod]);

  const refreshAll = useCallback(async () => {
    await Promise.all([Promise.resolve(refresh()), loadPeriod()]);
  }, [refresh, loadPeriod]);

  const { busy, outcome, run } = useRunner(refreshAll);

  const requireWallet = (): Address => {
    if (!wallet.account) throw new Error('Connect a wallet first.');
    if (wallet.wrongChain) throw new Error('Switch the wallet to BSC Testnet (chainId 97) first.');
    return wallet.account;
  };

  const parseAmountOrThrow = (s: string, what: string): bigint => {
    const v = parseCusdc(s);
    if (v === null || v <= 0n) throw new Error(`Enter a valid ${what} amount (positive, up to 6 decimals).`);
    return v;
  };

  const requirePeriod = (): bigint => {
    if (!periodValid || periodBig === null) throw new Error('Enter a numeric period id such as 202701.');
    return periodBig;
  };

  /* --------------------------------------------------------------- setup steps */

  const doStep = (step: StepKey) =>
    run(`step-${step}`, async () => {
      const account = requireWallet();
      const wc = makeWalletClient(account);
      const amount = parseAmountOrThrow(wrapAmount, 'USDCMock');
      if (step === 'mint') {
        const { hash } = await sendAndWait(wc, publicClient, {
          address: USDC_ADDRESS,
          abi: usdcAbi,
          functionName: 'mint',
          args: [account, amount],
        });
        return { tone: 'success', title: `USDCMock.mint(${fmtCusdc(amount)})`, detail: 'Test USDCMock minted to the connected wallet.', hash };
      }
      if (step === 'approve') {
        const { hash } = await sendAndWait(wc, publicClient, {
          address: USDC_ADDRESS,
          abi: usdcAbi,
          functionName: 'approve',
          args: [CUSDC_ADDRESS, amount],
        });
        return { tone: 'success', title: `USDCMock.approve(cUSDCMock, ${fmtCusdc(amount)})`, detail: 'Wrapper allowance set.', hash };
      }
      if (step === 'wrap') {
        const { hash } = await sendAndWait(wc, publicClient, {
          address: CUSDC_ADDRESS,
          abi: cusdcAbi,
          functionName: 'wrap',
          args: [account, amount],
        });
        return { tone: 'success', title: `cUSDCMock.wrap(${fmtCusdc(amount)})`, detail: 'USDCMock shielded into an ERC-7984 confidential balance (euint64).', hash };
      }
      const until = BigInt(Math.floor(Date.now() / 1000) + 30 * 24 * 3600);
      const { hash } = await sendAndWait(wc, publicClient, {
        address: CUSDC_ADDRESS,
        abi: cusdcAbi,
        functionName: 'setOperator',
        args: [SHADEPAY_ADDRESS, until],
      });
      return { tone: 'success', title: 'cUSDCMock.setOperator(ShadePay, +30d)', detail: 'ShadePay can now pull encrypted payroll funding from this wallet.', hash };
    });

  const runAllSetup = () =>
    run('step-all', async () => {
      const account = requireWallet();
      const wc = makeWalletClient(account);
      const amount = parseAmountOrThrow(wrapAmount, 'USDCMock');
      const a = await sendAndWait(wc, publicClient, { address: USDC_ADDRESS, abi: usdcAbi, functionName: 'mint', args: [account, amount] });
      const b = await sendAndWait(wc, publicClient, { address: USDC_ADDRESS, abi: usdcAbi, functionName: 'approve', args: [CUSDC_ADDRESS, amount] });
      const c = await sendAndWait(wc, publicClient, { address: CUSDC_ADDRESS, abi: cusdcAbi, functionName: 'wrap', args: [account, amount] });
      const until = BigInt(Math.floor(Date.now() / 1000) + 30 * 24 * 3600);
      const d = await sendAndWait(wc, publicClient, { address: CUSDC_ADDRESS, abi: cusdcAbi, functionName: 'setOperator', args: [SHADEPAY_ADDRESS, until] });
      return {
        tone: 'success',
        title: `Setup complete — ${fmtCusdc(amount)} cUSDC shielded & ShadePay authorised`,
        detail: '4 transactions mined: mint → approve → wrap → setOperator.',
        hash: d.hash,
      };
    });

  /* --------------------------------------------------------------- payroll actions */

  const doFund = () =>
    run('fund', async () => {
      const account = requireWallet();
      const p = requirePeriod();
      const amount = parseAmountOrThrow(fundAmount, 'cUSDC');
      const wc = makeWalletClient(account);
      const sdk = await getWalletSdk(account, wallet.chainId, publicClient, wc);
      const enc = await encryptUint64(sdk, amount, SHADEPAY_ADDRESS, account);
      const { hash } = await sendAndWait(wc, publicClient, {
        address: SHADEPAY_ADDRESS,
        abi: shadepayAbi,
        functionName: 'fundPayroll',
        args: [p, enc.encryptedValue, enc.inputProof],
      });
      return {
        tone: 'success',
        title: `fundPayroll(${p}) — encrypted ${fmtCusdc(amount)} cUSDC`,
        detail: `Ciphertext ${enc.encryptedValue.slice(0, 14)}… was encrypted locally (euint64) and submitted with a ZK input proof.`,
        hash,
      };
    });

  const doSetSalary = () =>
    run('salary', async () => {
      const account = requireWallet();
      const p = requirePeriod();
      if (!isAddress(employeeAddr)) throw new Error('Enter a valid employee address (0x…).');
      const amount = parseAmountOrThrow(salaryAmount, 'salary');
      const wc = makeWalletClient(account);
      const sdk = await getWalletSdk(account, wallet.chainId, publicClient, wc);
      const enc = await encryptUint64(sdk, amount, SHADEPAY_ADDRESS, account);
      const { hash } = await sendAndWait(wc, publicClient, {
        address: SHADEPAY_ADDRESS,
        abi: shadepayAbi,
        functionName: 'setSalary',
        args: [p, employeeAddr as Address, enc.encryptedValue, enc.inputProof],
      });
      return {
        tone: 'success',
        title: `setSalary(${p}, ${shortAddr(employeeAddr)}) — encrypted`,
        detail: `Salary handle ${enc.encryptedValue.slice(0, 14)}… is ACL-readable only by the employee and the employer. Total updated homomorphically.`,
        hash,
      };
    });

  const doPaySalary = () =>
    run('pay', async () => {
      const account = requireWallet();
      const p = requirePeriod();
      if (!isAddress(payEmployee)) throw new Error('Enter a valid employee address (0x…).');
      const wc = makeWalletClient(account);
      const { hash } = await sendAndWait(wc, publicClient, {
        address: SHADEPAY_ADDRESS,
        abi: shadepayAbi,
        functionName: 'paySalary',
        args: [p, payEmployee as Address],
      });
      return {
        tone: 'success',
        title: `paySalary(${p}, ${shortAddr(payEmployee)})`,
        detail: 'ShadePay called cUSDCMock.confidentialTransfer — the employee receives the encrypted amount, the chain sees only a handle.',
        hash,
      };
    });

  const doGrant = () =>
    run('grant', async () => {
      const account = requireWallet();
      const p = requirePeriod();
      if (!isAddress(auditorAddr)) throw new Error('Enter a valid auditor address (0x…).');
      const wc = makeWalletClient(account);
      const { hash } = await sendAndWait(wc, publicClient, {
        address: SHADEPAY_ADDRESS,
        abi: shadepayAbi,
        functionName: 'grantAuditorAccess',
        args: [p, auditorAddr as Address],
      });
      return {
        tone: 'success',
        title: `grantAuditorAccess(${p}, ${shortAddr(auditorAddr)})`,
        detail: 'The auditor can now decrypt the period total handle. The period is locked and the ACL grant is permanent.',
        hash,
      };
    });

  const doDecryptTotals = () =>
    run('decrypt', async () => {
      const account = requireWallet();
      if (!snap?.valid) throw new Error('Enter a valid period first.');
      const wc = makeWalletClient(account);
      const sdk = await getWalletSdk(account, wallet.chainId, publicClient, wc);
      const out: { funded?: bigint; paid?: bigint; total?: bigint } = {};
      if (snap.funded && !isZeroHandle(snap.funded)) out.funded = (await decryptHandle(sdk, snap.funded, SHADEPAY_ADDRESS)) as bigint;
      if (snap.paid && !isZeroHandle(snap.paid)) out.paid = (await decryptHandle(sdk, snap.paid, SHADEPAY_ADDRESS)) as bigint;
      if (snap.total && !isZeroHandle(snap.total)) out.total = (await decryptHandle(sdk, snap.total, SHADEPAY_ADDRESS)) as bigint;
      if (out.funded === undefined && out.paid === undefined && out.total === undefined) throw new Error('This period has no encrypted handles yet.');
      setDecrypted(out);
      return { tone: 'success', title: 'Decrypted as employer', detail: 'The Zama relayer checked the FHEVM ACL for your wallet (EIP-712 user-decrypt permit signed through the SDK).' };
    });

  const setDecimals = (v: string) => v.replace(/[^\d.]/g, '');

  return (
    <div className="view-stack">
      <RoleBanner
        wallet={wallet}
        expected={[ACCOUNTS.employer]}
        expectedLabel="the employer wallet"
        readOnlyText={
          <>
            You can inspect the live period workspace below. To encrypt amounts and send transactions, connect the employer wallet{' '}
            <span className="mono">{shortAddr(ACCOUNTS.employer)}</span> (on BSC Testnet, chainId 97).
          </>
        }
        deniedText={
          <>
            ShadePay is single-employer: every write function is guarded by <code className="code-inline">onlyEmployer</code> and will revert with{' '}
            <code className="code-inline">NotEmployer()</code> from this wallet. Switch to <span className="mono">{shortAddr(ACCOUNTS.employer)}</span> to send transactions.
          </>
        }
      />
      <OutcomeNotice outcome={outcome} />

      {/* ---------------------------------------------- period workspace */}
      <Card glow="cyan">
        <CardHead
          kicker="Employer console"
          title="Period workspace"
          sub="Handles are read live for whichever period you enter. Everything you encrypt stays a ciphertext on-chain."
          right={
            <div className="period-picker">
              <Field
                label="Payroll period"
                value={period}
                onChange={(v) => setPeriod(v.replace(/[^\d]/g, ''))}
                mono
                placeholder="202701"
                hint="Use a fresh id (e.g. 202702) to rehearse a brand-new cycle."
              />
            </div>
          }
        />

        {snap && snap.valid ? (
          <>
            <div className="stat-strip stat-strip-4">
              <StatTile label="Employees" value={snap.employeeCount ?? 0} sub={`getPeriodInfo(${period})`} />
              <StatTile label="Period state" value={snap.locked ? 'Locked' : 'Open'} sub={snap.locked ? 'auditor granted · salaries frozen' : 'salaries editable'} tone={snap.locked ? 'emerald' : 'default'} />
              <StatTile label="Auditors" value={snap.auditors?.length ?? 0} sub={snap.auditors?.length ? shortAddr(snap.auditors[0]) : 'none granted'} />
              <StatTile label="Handles" value={snap.total && !isZeroHandle(snap.total) ? 'Funded' : 'Empty'} sub="euint64 pointers below" tone={snap.total && !isZeroHandle(snap.total) ? 'cyan' : 'default'} />
            </div>

            <div className="handle-grid">
              <div className="handle-cell">
                <div className="handle-cell-label">
                  funded <span className="muted">· getPeriodFunded</span>
                </div>
                <HandleChip handle={snap.funded} label="euint64" tone="cyan" />
              </div>
              <div className="handle-cell">
                <div className="handle-cell-label">
                  totalSalary <span className="muted">· getPeriodTotal</span>
                </div>
                <HandleChip handle={snap.total} label="euint64" tone="emerald" />
              </div>
              <div className="handle-cell">
                <div className="handle-cell-label">
                  paid <span className="muted">· getPeriodPaid</span>
                </div>
                <HandleChip handle={snap.paid} label="euint64" tone="default" />
              </div>
            </div>

            <div className="workspace-actions">
              <Button variant="primary" icon={<IconKey width={14} height={14} />} loading={busy === 'decrypt'} onClick={doDecryptTotals} disabled={!wallet.account}>
                Decrypt period totals as employer
              </Button>
              {decrypted && (
                <div className="decrypt-strip">
                  {decrypted.funded !== undefined && (
                    <span className="decrypt-chip">
                      <span className="muted">funded</span> <strong>{fmtCusdc(decrypted.funded)}</strong> cUSDC
                    </span>
                  )}
                  {decrypted.total !== undefined && (
                    <span className="decrypt-chip">
                      <span className="muted">totalSalary</span> <strong>{fmtCusdc(decrypted.total)}</strong> cUSDC
                    </span>
                  )}
                  {decrypted.paid !== undefined && (
                    <span className="decrypt-chip">
                      <span className="muted">paid</span> <strong>{fmtCusdc(decrypted.paid)}</strong> cUSDC
                    </span>
                  )}
                </div>
              )}
            </div>
            {snap.locked && (
              <Notice tone="muted" className="tight-top">
                <IconLock width={12} height={12} /> Period is locked: <code className="code-inline">setSalary</code> reverts with{' '}
                <code className="code-inline">PeriodLocked()</code>. FundPayroll and payouts remain available.
              </Notice>
            )}
          </>
        ) : (
          <Notice tone="warn">Enter a valid numeric period id to load its encrypted handles.</Notice>
        )}
      </Card>

      {/* ---------------------------------------------- 1. setup */}
      <Card>
        <CardHead
          kicker="Step 1 · test cUSDC"
          title="Mint, shield and authorise"
          sub="USDCMock is a plain faucet ERC-20. Wrapping it into cUSDCMock (ERC-7984) gives you an encrypted balance that ShadePay can pull with confidentialTransferFrom."
          right={
            <Pill tone={chain.operatorApproved ? 'emerald' : 'amber'} dot>
              operator {chain.operatorApproved === undefined ? '—' : String(chain.operatorApproved)}
            </Pill>
          }
        />
        <div className="form-row">
          <Field label="Amount to wrap (USDCMock → cUSDC)" value={wrapAmount} onChange={(v) => setWrapAmount(setDecimals(v))} mono placeholder="10000" />
          <div className="mini-stats">
            <div className="mini-stat">
              <span className="mini-stat-label">USDCMock balance</span>
              <span className="mini-stat-value mono">{chain.usdcBalance !== undefined ? `${fmtCusdc(chain.usdcBalance)}` : '—'}</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-label">Allowance → cUSDCMock</span>
              <span className="mini-stat-value mono">{chain.usdcAllowance !== undefined ? `${fmtCusdc(chain.usdcAllowance)}` : '—'}</span>
            </div>
          </div>
        </div>
        <div className="step-buttons">
          <Button size="sm" loading={busy === 'step-mint'} onClick={() => doStep('mint')} disabled={!!busy}>
            1 · Mint USDCMock
          </Button>
          <Button size="sm" loading={busy === 'step-approve'} onClick={() => doStep('approve')} disabled={!!busy}>
            2 · Approve cUSDCMock
          </Button>
          <Button size="sm" loading={busy === 'step-wrap'} onClick={() => doStep('wrap')} disabled={!!busy}>
            3 · Wrap → cUSDC
          </Button>
          <Button size="sm" loading={busy === 'step-operator'} onClick={() => doStep('operator')} disabled={!!busy}>
            4 · setOperator(ShadePay, +30d)
          </Button>
          <Button variant="primary" size="sm" icon={<IconBolt width={13} height={13} />} loading={busy === 'step-all'} onClick={runAllSetup} disabled={!!busy && busy !== 'step-all'}>
            Run all 4 steps
          </Button>
        </div>
        <div className="card-foot-note">
          <IconWallet width={13} height={13} /> The 202701 run did exactly this with 10,000 USDCMock — see tx 1–4 in the Overview.
        </div>
      </Card>

      {/* ---------------------------------------------- 2. fund */}
      <Card>
        <CardHead
          kicker={`Step 2 · fundPayroll(${period || '…'})`}
          title="Fund the period with an encrypted budget"
          sub="Your browser encrypts the amount as euint64 and attaches a zero-knowledge input proof. The contract pulls the ciphertext via confidentialTransferFrom and credits only what the token reports as moved."
        />
        <div className="form-row form-row-2">
          <Field label="Budget (cUSDC)" value={fundAmount} onChange={(v) => setFundAmount(setDecimals(v))} mono placeholder="5000" hint="Encrypted locally with @zama-fhe/sdk (Web Worker)." />
          <div className="form-action">
            <Button variant="primary" loading={busy === 'fund'} onClick={doFund} disabled={!!busy}>
              Encrypt &amp; fund payroll
            </Button>
            <span className="form-action-hint">
              sends <code className="code-inline">fundPayroll({period || '…'}, extEu64, proof)</code>
            </span>
          </div>
        </div>
      </Card>

      {/* ---------------------------------------------- 3. setSalary */}
      <Card>
        <CardHead
          kicker={`Step 3 · setSalary(${period || '…'}, employee)`}
          title="Set an encrypted salary"
          sub="Only the employee and the employer receive ACL access to the salary handle. The period total is updated homomorphically — no plaintext ever touches the chain."
        />
        <div className="form-row form-row-2">
          <Field label="Employee address" value={employeeAddr} onChange={setEmployeeAddr} mono placeholder="0x…" hint="Alice · 0xd5A6…503D · Bob · 0xaD0c…bc10" />
          <Field label="Monthly salary (cUSDC)" value={salaryAmount} onChange={(v) => setSalaryAmount(setDecimals(v))} mono placeholder="3000" />
        </div>
        <div className="step-buttons">
          <Button variant="primary" loading={busy === 'salary'} onClick={doSetSalary} disabled={!!busy}>
            Encrypt &amp; set salary
          </Button>
          <span className="form-action-hint">
            One salary per (period, employee): a second call reverts with <code className="code-inline">SalaryAlreadySet()</code>.
          </span>
        </div>
      </Card>

      {/* ---------------------------------------------- 4. paySalary */}
      <Card>
        <CardHead
          kicker={`Step 4 · paySalary(${period || '…'}, employee)`}
          title="Push an encrypted payout"
          sub="ShadePay calls cUSDCMock.confidentialTransfer(employee, salary) — the employee's confidential balance grows by a ciphertext, and the chain only sees a handle."
        />
        <div className="form-row form-row-2">
          <Field label="Employee address" value={payEmployee} onChange={setPayEmployee} mono placeholder="0x…" hint="Bob · 0xaD0c…bc10 — or let Alice self-claim in the Employee tab." />
          <div className="form-action">
            <Button variant="primary" loading={busy === 'pay'} onClick={doPaySalary} disabled={!!busy}>
              Pay salary
            </Button>
            <span className="form-action-hint">One payout per transaction keeps FHE HCU depth O(1).</span>
          </div>
        </div>
      </Card>

      {/* ---------------------------------------------- 5. grantAuditorAccess */}
      <Card>
        <CardHead
          kicker={`Step 5 · grantAuditorAccess(${period || '…'}, auditor)`}
          title="Disclose the period total to an auditor"
          sub="Grants the auditor ACL read access to this period's totalSalary handle — and nothing else. The first grant locks the period so the disclosed total is final."
        />
        <div className="form-row form-row-2">
          <Field label="Auditor address" value={auditorAddr} onChange={setAuditorAddr} mono placeholder="0x…" hint="Demo auditor · 0x392D…17b8" />
          <div className="form-action">
            <Button variant="primary" loading={busy === 'grant'} onClick={doGrant} disabled={!!busy}>
              Grant &amp; lock period
            </Button>
            <span className="form-action-hint">
              <IconCheck width={12} height={12} /> ACL grants are permanent and per-handle; future periods stay private unless granted.
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
