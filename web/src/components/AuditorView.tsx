import { useState } from 'react';
import { ACCOUNTS, PERIOD, SHADEPAY_ADDRESS } from '../config';
import { evidence } from '../evidence';
import { publicClient } from '../lib/chain';
import { makeWalletClient } from '../lib/wallet';
import { decryptHandle, getWalletSdk } from '../lib/fhe';
import { errorName } from '../lib/tx';
import { eqAddr, fmtCusdc, isZeroHandle, shortAddr } from '../lib/format';
import { useRunner } from '../hooks/useRunner';
import type { WalletSession } from '../lib/session';
import type { ChainState } from '../hooks/useChainState';
import { Button, Card, CardHead, HandleChip, Notice, Pill, StatTile } from './ui';
import { AddressLink, OutcomeNotice, RoleBanner } from './RoleBanner';
import { IconAlert, IconCheck, IconEye, IconLock } from './icons';

interface Props {
  wallet: WalletSession;
  chain: ChainState;
  refresh: () => void | Promise<void>;
}

interface Denial {
  name: string;
  message: string;
  who: string;
}

export function AuditorView({ wallet, chain, refresh }: Props) {
  const [revealedTotal, setRevealedTotal] = useState<bigint | null>(null);
  const [denial, setDenial] = useState<Denial | null>(null);

  const { busy, outcome, run } = useRunner(refresh);

  const auditors = chain.auditors ?? [];
  const aliceHandle = chain.salaryHandles?.[ACCOUNTS.alice.toLowerCase()] ?? evidence.handles.salaryAlice;
  const totalHandle = chain.totalHandle ?? evidence.handles.periodTotal;

  const doDecryptTotal = () =>
    run('total', async () => {
      if (!wallet.account) throw new Error('Connect the auditor wallet to decrypt the period total.');
      if (wallet.wrongChain) throw new Error('Switch the wallet to BSC Testnet (chainId 97) first.');
      if (isZeroHandle(totalHandle)) throw new Error('This period has no total handle yet.');
      const wc = makeWalletClient(wallet.account);
      const sdk = await getWalletSdk(wallet.account, wallet.chainId, publicClient, wc);
      const value = (await decryptHandle(sdk, totalHandle, SHADEPAY_ADDRESS)) as bigint;
      setRevealedTotal(value);
      return {
        tone: 'success',
        title: `Period total decrypted: ${fmtCusdc(value)} cUSDC`,
        detail: `totalSalary handle ${totalHandle.slice(0, 14)}… was decrypted for ${shortAddr(wallet.account)} after the Zama relayer checked the FHEVM ACL. This is the only handle the auditor grant covers.`,
      };
    });

  const doTrySalary = () =>
    run('salary', async () => {
      if (!wallet.account) throw new Error('Connect a wallet to attempt decryption.');
      if (wallet.wrongChain) throw new Error('Switch the wallet to BSC Testnet (chainId 97) first.');
      if (isZeroHandle(aliceHandle)) throw new Error('No salary handle for Alice in this period.');
      const wc = makeWalletClient(wallet.account);
      const sdk = await getWalletSdk(wallet.account, wallet.chainId, publicClient, wc);
      const who = shortAddr(wallet.account);
      try {
        const v = (await decryptHandle(sdk, aliceHandle, SHADEPAY_ADDRESS)) as bigint;
        setDenial(null);
        return {
          tone: 'info',
          title: `This wallet decrypted Alice's salary (${fmtCusdc(v)} cUSDC) — it is ACL-entitled`,
          detail: `${who} is Alice or the employer, so the ACL allows this handle. Connect the auditor wallet ${shortAddr(ACCOUNTS.auditor)} to watch the same call fail with NotEntitledError.`,
        };
      } catch (err) {
        const name = errorName(err);
        setDenial({
          name,
          who,
          message:
            name === 'NotEntitledError'
              ? 'The FHEVM ACL has no decryption permission for this wallet on Alice’s salary handle. The auditor grant covers only the period total handle.'
              : String((err as { shortMessage?: string; message?: string })?.shortMessage ?? (err as { message?: string })?.message ?? err),
        });
        return {
          tone: 'info',
          title: `${name} — Alice’s salary stays sealed for ${who}`,
          detail: 'Exactly as designed: granting the auditor access to the period total does not expose any individual salary.',
        };
      }
    });

  const auditorGranted = eqAddr(ACCOUNTS.auditor, auditors[0]) || chain.hasAuditorAccess === true;

  return (
    <div className="view-stack">
      <RoleBanner
        wallet={wallet}
        expected={[ACCOUNTS.auditor]}
        expectedLabel="the granted auditor wallet"
        readOnlyText={
          <>
            The auditor sees period metadata and one handle. Connect the auditor wallet <span className="mono">{shortAddr(ACCOUNTS.auditor)}</span> to decrypt the period total — or
            press the salary button to watch the ACL deny an individual salary.
          </>
        }
        deniedText={
          <>
            Only the granted auditor (and the employer) can decrypt this period&apos;s total. Any other wallet receives{' '}
            <code className="code-inline">NotEntitledError</code> — the same rejection an auditor gets for an individual salary.
          </>
        }
      />
      <OutcomeNotice outcome={outcome} />

      <Card glow="cyan">
        <CardHead
          kicker="Auditor console · selective disclosure"
          title="The period total — and nothing else"
          sub="The employer called grantAuditorAccess(202701, auditor). That grants ACL read access to one handle: totalSalary. Every other encrypted value stays sealed."
          right={
            <Pill tone={auditorGranted ? 'emerald' : 'neutral'} dot>
              hasAuditorAccess = {chain.hasAuditorAccess === undefined ? '—' : String(chain.hasAuditorAccess)}
            </Pill>
          }
        />

        <div className="stat-strip stat-strip-4">
          <StatTile label="Period" value="202701" sub="getPeriodInfo(202701)" />
          <StatTile label="Employees" value={chain.employeeCount ?? '—'} sub="addresses are public" />
          <StatTile label="Period state" value={chain.locked === undefined ? '—' : chain.locked ? 'Locked' : 'Open'} sub="final once auditor granted" tone={chain.locked ? 'emerald' : 'default'} />
          <StatTile label="Auditors" value={auditors.length} sub="granted accounts" />
        </div>

        <div className="two-col">
          <div className="info-list">
            <div className="info-list-title">Granted auditors · getPeriodInfo</div>
            {auditors.length === 0 ? (
              <div className="info-row">
                <span className="info-row-label"> — </span>
                <span className="info-row-value muted">No auditor granted for this period.</span>
              </div>
            ) : (
              auditors.map((a) => (
                <div className="info-row" key={a}>
                  <span className="info-row-label">
                    <AddressLink address={a} head={8} tail={6} />
                  </span>
                  <span className="info-row-value">
                    <Pill tone="cyan" dot>
                      total-only grant
                    </Pill>
                  </span>
                </div>
              ))
            )}
            <div className="info-row">
              <span className="info-row-label">totalSalary handle</span>
              <span className="info-row-value">
                <HandleChip handle={totalHandle} label="euint64" tone="emerald" />
              </span>
            </div>
            <div className="info-row">
              <span className="info-row-label">Alice salary handle</span>
              <span className="info-row-value">
                <HandleChip handle={aliceHandle} label="euint64" tone="default" />
              </span>
            </div>
          </div>

          <div className="auditor-actions">
            <div className="auditor-action-card allowed">
              <div className="auditor-action-head">
                <span className="auditor-action-icon ok">
                  <IconCheck width={15} height={15} />
                </span>
                <div>
                  <div className="auditor-action-title">Decrypt period total</div>
                  <div className="auditor-action-sub">ACL allows: auditor + employer on totalSalary</div>
                </div>
              </div>
              <Button variant="primary" icon={<IconEye width={14} height={14} />} loading={busy === 'total'} onClick={doDecryptTotal} disabled={!!busy}>
                Decrypt period total
              </Button>
              {revealedTotal !== null && (
                <div className="reveal-panel compact">
                  <div className="reveal-panel-label">Decrypted for {shortAddr(wallet.account)}</div>
                  <div className="reveal-panel-value">
                    {fmtCusdc(revealedTotal)} <span className="unit">cUSDC</span>
                  </div>
                </div>
              )}
            </div>

            <div className="auditor-action-card denied">
              <div className="auditor-action-head">
                <span className="auditor-action-icon bad">
                  <IconLock width={15} height={15} />
                </span>
                <div>
                  <div className="auditor-action-title">Try to decrypt Alice&apos;s salary</div>
                  <div className="auditor-action-sub">ACL denies: auditor is not on the salary handle</div>
                </div>
              </div>
              <Button icon={<IconAlert width={14} height={14} />} loading={busy === 'salary'} onClick={doTrySalary} disabled={!!busy}>
                Attempt decryption
              </Button>
              {denial && (
                <div className="denied-panel">
                  <div className="denied-title mono">{denial.name}</div>
                  <div className="denied-body">{denial.message}</div>
                  <div className="denied-sub mono">wallet {denial.who} · handle {aliceHandle.slice(0, 12)}…</div>
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHead
          kicker="Verified 202701 run"
          title="What the auditor got — and what stayed sealed"
          sub="Recorded against the hosted Zama relayer and KMS during the testnet demo run."
        />
        <div className="proof-grid">
          <div className="proof-tile ok">
            <div className="proof-tile-head">
              <IconCheck width={14} height={14} /> Auditor decrypts period total
            </div>
            <div className="proof-tile-value">{fmtCusdc(evidence.checks.auditorPeriodTotal)} cUSDC</div>
            <div className="proof-tile-sub">before grant: {evidence.checks.auditorCannotDecryptAliceSalaryBeforeGrant.error}</div>
          </div>
          <div className="proof-tile bad">
            <div className="proof-tile-head">
              <IconAlert width={14} height={14} /> Auditor → Alice&apos;s salary (after grant)
            </div>
            <div className="proof-tile-value">{evidence.checks.auditorCannotDecryptAliceSalaryAfterGrant.error}</div>
            <div className="proof-tile-sub">rejected: {String(evidence.checks.auditorCannotDecryptAliceSalaryAfterGrant.rejected)}</div>
          </div>
          <div className="proof-tile ok">
            <div className="proof-tile-head">
              <IconCheck width={14} height={14} /> Period locked on first grant
            </div>
            <div className="proof-tile-value">locked = true</div>
            <div className="proof-tile-sub">setSalary reverts with PeriodLocked()</div>
          </div>
          <div className="proof-tile ok">
            <div className="proof-tile-head">
              <IconCheck width={14} height={14} /> Per-period isolation
            </div>
            <div className="proof-tile-value">fresh handles</div>
            <div className="proof-tile-sub">not granting a period keeps it private</div>
          </div>
        </div>
        <div className="card-foot-note">
          <IconLock width={13} height={13} /> ACL permissions are not revocable: once granted, this auditor can decrypt 202701&apos;s total forever. Withhold disclosure in a new period
          simply by not calling grantAuditorAccess there.
        </div>
      </Card>
    </div>
  );
}
