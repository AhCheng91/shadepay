import { useCallback, useEffect, useMemo, useState } from 'react';
import { isAddress, type Address, type Hex } from 'viem';
import { ACCOUNTS, PERIOD, SHADEPAY_ADDRESS, shadepayAbi } from '../config';
import { evidence } from '../evidence';
import { publicClient } from '../lib/chain';
import { makeWalletClient } from '../lib/wallet';
import { decryptHandle, getWalletSdk } from '../lib/fhe';
import { sendAndWait } from '../lib/tx';
import { eqAddr, fmtCusdc, isZeroHandle, shortAddr } from '../lib/format';
import { displayName } from '../lib/roles';
import { useRunner } from '../hooks/useRunner';
import type { WalletSession } from '../lib/session';
import type { ChainState } from '../hooks/useChainState';
import { Button, Card, CardHead, Field, HandleChip, Notice, Pill, StatTile } from './ui';
import { OutcomeNotice, RoleBanner } from './RoleBanner';
import { IconAlert, IconCheck, IconEye, IconFileCheck, IconLock, IconWallet } from './icons';

interface Props {
  wallet: WalletSession;
  chain: ChainState;
  refresh: () => void | Promise<void>;
  onNavigate: (tab: 'verifier') => void;
}

interface EmpSnapshot {
  valid: boolean;
  exists?: boolean;
  paid?: boolean;
  handle?: Hex;
}

export function EmployeeView({ wallet, chain, refresh, onNavigate }: Props) {
  const [employeeAddr, setEmployeeAddr] = useState<string>(ACCOUNTS.alice);
  const [period, setPeriod] = useState(String(PERIOD));
  const [snap, setSnap] = useState<EmpSnapshot | null>(null);
  const [revealed, setRevealed] = useState<{ value: bigint; handle: string; by: string } | null>(null);

  const periodBig = useMemo(() => (/^\d+$/.test(period.trim()) ? BigInt(period.trim()) : null), [period]);
  const addrValid = isAddress(employeeAddr);

  const loadEmp = useCallback(async () => {
    if (periodBig === null || !addrValid) {
      setSnap(null);
      return;
    }
    try {
      const emp = employeeAddr as Address;
      const [exists, paid, handle] = await Promise.all([
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'isSalaried', args: [periodBig, emp] }),
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'isPaid', args: [periodBig, emp] }),
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getSalary', args: [periodBig, emp] }),
      ]);
      setSnap({ valid: true, exists: Boolean(exists), paid: Boolean(paid), handle: handle as Hex });
    } catch {
      setSnap({ valid: false });
    }
  }, [periodBig, addrValid, employeeAddr]);

  useEffect(() => {
    setRevealed(null);
    loadEmp();
  }, [loadEmp]);

  const refreshAll = useCallback(async () => {
    await Promise.all([Promise.resolve(refresh()), loadEmp()]);
  }, [refresh, loadEmp]);

  const { busy, outcome, run } = useRunner(refreshAll);

  const isSelf = eqAddr(wallet.account, employeeAddr);

  const doDecrypt = () =>
    run('decrypt', async () => {
      if (!wallet.account) throw new Error('Connect the employee wallet to request decryption.');
      if (wallet.wrongChain) throw new Error('Switch the wallet to BSC Testnet (chainId 97) first.');
      if (!snap?.valid || !snap.exists || !snap.handle || isZeroHandle(snap.handle)) throw new Error('No salary record for this employee in this period.');
      const wc = makeWalletClient(wallet.account);
      const sdk = await getWalletSdk(wallet.account, wallet.chainId, publicClient, wc);
      const value = (await decryptHandle(sdk, snap.handle, SHADEPAY_ADDRESS)) as bigint;
      setRevealed({ value, handle: snap.handle, by: wallet.account });
      return {
        tone: 'success',
        title: `Decrypted: ${fmtCusdc(value)} cUSDC`,
        detail: `Salary handle ${snap.handle.slice(0, 14)}… decrypted for ${shortAddr(wallet.account)} (${displayName(wallet.account)}). The plaintext is returned by the Zama relayer to your browser only — nothing is written back on-chain.`,
      };
    });

  const doClaim = () =>
    run('claim', async () => {
      if (!wallet.account) throw new Error('Connect the employee wallet to claim.');
      if (wallet.wrongChain) throw new Error('Switch the wallet to BSC Testnet (chainId 97) first.');
      if (!periodBig) throw new Error('Enter a numeric period id.');
      if (!isSelf) throw new Error(`claimSalary pays msg.sender's own record. Switch to ${shortAddr(employeeAddr)} to claim this salary.`);
      const wc = makeWalletClient(wallet.account);
      const { hash } = await sendAndWait(wc, publicClient, {
        address: SHADEPAY_ADDRESS,
        abi: shadepayAbi,
        functionName: 'claimSalary',
        args: [periodBig],
      });
      return {
        tone: 'success',
        title: `claimSalary(${periodBig}) — paid to ${shortAddr(wallet.account)}`,
        detail: 'ShadePay called cUSDCMock.confidentialTransfer to your wallet. Your confidential balance increased by an encrypted amount; isPaid is now true.',
        hash,
      };
    });

  const quickFill = (a: string) => () => setEmployeeAddr(a);

  return (
    <div className="view-stack">
      <RoleBanner
        wallet={wallet}
        expected={[ACCOUNTS.alice, ACCOUNTS.bob]}
        expectedLabel="an employee wallet (Alice or Bob)"
        readOnlyText={
          <>
            Pick any employee address below to inspect their on-chain record. Connect Alice&apos;s wallet <span className="mono">{shortAddr(ACCOUNTS.alice)}</span> (or Bob&apos;s) to
            decrypt a salary or claim it.
          </>
        }
        deniedText={
          <>
            This wallet is not the selected employee. <code className="code-inline">decryptValues</code> will fail with{' '}
            <code className="code-inline">NotEntitledError</code> and <code className="code-inline">claimSalary</code> only pays the caller&apos;s own record — that is the privacy
            guarantee working as designed.
          </>
        }
      />
      <OutcomeNotice outcome={outcome} />

      <Card glow="emerald">
        <CardHead
          kicker="Employee console"
          title="Your sealed payslip"
          sub="The chain stores one euint64 handle per (period, employee). Only you and your employer hold ACL permission to decrypt it."
          right={
            <div className="quick-fill">
              <span className="quick-fill-label">Demo accounts</span>
              <Button size="sm" variant={eqAddr(employeeAddr, ACCOUNTS.alice) ? 'primary' : 'secondary'} onClick={quickFill(ACCOUNTS.alice)}>
                Alice
              </Button>
              <Button size="sm" variant={eqAddr(employeeAddr, ACCOUNTS.bob) ? 'primary' : 'secondary'} onClick={quickFill(ACCOUNTS.bob)}>
                Bob
              </Button>
            </div>
          }
        />
        <div className="form-row form-row-2">
          <Field label="Employee address" value={employeeAddr} onChange={setEmployeeAddr} mono placeholder="0x…" hint={addrValid ? `Display name · ${displayName(employeeAddr)}` : 'Enter a valid address'} />
          <Field label="Payroll period" value={period} onChange={(v) => setPeriod(v.replace(/[^\d]/g, ''))} mono placeholder="202701" />
        </div>

        {snap && snap.valid ? (
          <>
            <div className="stat-strip stat-strip-3">
              <StatTile label="isSalaried(period, employee)" value={snap.exists ? 'true' : 'false'} sub="salary record exists" tone={snap.exists ? 'emerald' : 'default'} />
              <StatTile label="isPaid(period, employee)" value={snap.paid ? 'true' : 'false'} sub={snap.paid ? 'payout transferred' : 'not yet claimed'} tone={snap.paid ? 'emerald' : 'amber'} />
              <div className="stat-tile stat-handle-tile">
                <div className="stat-label">getSalary(period, employee)</div>
                <HandleChip handle={snap.handle} label="euint64" tone="emerald" />
                <div className="stat-sub">bytes32 handle · ciphertext lives with the FHE coprocessor</div>
              </div>
            </div>

            <div className="workspace-actions">
              <Button
                variant="primary"
                icon={<IconEye width={14} height={14} />}
                loading={busy === 'decrypt'}
                onClick={doDecrypt}
                disabled={!!busy || !snap.exists || !wallet.account}
                title={!wallet.account ? 'Connect a wallet to decrypt' : undefined}
              >
                Decrypt my salary
              </Button>
              <Button icon={<IconWallet width={14} height={14} />} loading={busy === 'claim'} onClick={doClaim} disabled={!!busy || !snap.exists || snap.paid}>
                {snap.paid ? 'Already paid' : 'Claim salary (claimSalary)'}
              </Button>
              <Button variant="ghost" icon={<IconFileCheck width={14} height={14} />} onClick={() => onNavigate('verifier')}>
                Create an income proof →
              </Button>
            </div>

            {revealed && (
              <div className="reveal-panel">
                <div className="reveal-panel-label">
                  <IconEye width={13} height={13} /> Decrypted for <span className="mono">{shortAddr(revealed.by)}</span> · {revealed.handle.slice(0, 12)}…
                </div>
                <div className="reveal-panel-value">
                  {fmtCusdc(revealed.value)} <span className="unit">cUSDC</span>
                </div>
                <div className="reveal-panel-sub">This plaintext never left your browser session — the chain still holds only the ciphertext handle.</div>
              </div>
            )}

            {!isSelf && wallet.account && (
              <Notice tone="muted" className="tight-top">
                <IconLock width={12} height={12} /> You are connected as <span className="mono">{shortAddr(wallet.account)}</span>. Press <em>Decrypt my salary</em> to see the ACL reject it with{' '}
                <code className="code-inline">NotEntitledError</code> — that is the privacy guarantee, demonstrated live.
              </Notice>
            )}
          </>
        ) : (
          <Notice tone="warn">Enter a valid employee address and numeric period to load the sealed payslip.</Notice>
        )}
      </Card>

      <Card>
        <CardHead
          kicker="Privacy proof · verified 202701 run"
          title="What other wallets get when they try"
          sub="Recorded by scripts/demo.mjs against the live relayer and KMS. Each rejection is an ACL decision, not a UI restriction."
        />
        <div className="proof-grid">
          <div className="proof-tile ok">
            <div className="proof-tile-head">
              <IconCheck width={14} height={14} /> Alice decrypts her own salary
            </div>
            <div className="proof-tile-value">{fmtCusdc(evidence.checks.decryptions.aliceSalaryByAlice)} cUSDC</div>
            <div className="proof-tile-sub">handle {evidence.handles.salaryAlice.slice(0, 12)}…</div>
          </div>
          <div className="proof-tile ok">
            <div className="proof-tile-head">
              <IconCheck width={14} height={14} /> Bob decrypts his own salary
            </div>
            <div className="proof-tile-value">{fmtCusdc(evidence.checks.decryptions.bobSalaryByBob)} cUSDC</div>
            <div className="proof-tile-sub">handle {evidence.handles.salaryBob.slice(0, 12)}…</div>
          </div>
          <div className="proof-tile bad">
            <div className="proof-tile-head">
              <IconAlert width={14} height={14} /> Bob tries to decrypt Alice&apos;s salary
            </div>
            <div className="proof-tile-value">{evidence.checks.bobCannotDecryptAliceSalary.error}</div>
            <div className="proof-tile-sub">rejected: {String(evidence.checks.bobCannotDecryptAliceSalary.rejected)}</div>
          </div>
          <div className="proof-tile bad">
            <div className="proof-tile-head">
              <IconAlert width={14} height={14} /> Alice tries to decrypt the period total
            </div>
            <div className="proof-tile-value">{evidence.checks.aliceCannotDecryptPeriodTotal.error}</div>
            <div className="proof-tile-sub">rejected: {String(evidence.checks.aliceCannotDecryptPeriodTotal.rejected)}</div>
          </div>
        </div>
        <div className="card-foot-note">
          <IconLock width={13} height={13} /> Testnet balance deltas after payout: Alice +{fmtCusdc(evidence.checks.decryptions.alicePayoutDelta)} · Bob +
          {fmtCusdc(evidence.checks.decryptions.bobPayoutDelta)} cUSDC (decrypted by their own wallets).
        </div>
      </Card>
    </div>
  );
}
