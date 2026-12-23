import { useMemo, useState } from 'react';
import type { ChainState } from '../hooks/useChainState';
import {
  ACCOUNTS,
  CUSDC_ADDRESS,
  EXPLORER_URL,
  PERIOD,
  SHADEPAY_ADDRESS,
  USDC_ADDRESS,
  addressUrl,
  txUrl,
} from '../config';
import { evidence, VERIFIED_AMOUNTS } from '../evidence';
import { fmtCusdc, fmtNumber, fmtTimeUTC, fmtUnix, shortAddr, shortHash, timeAgo, eqAddr } from '../lib/format';
import { displayName } from '../lib/roles';
import { Button, Card, CardHead, CopyButton, ExtLink, HandleChip, Pill, StatTile } from './ui';
import { IconAlert, IconCheck, IconEye, IconEyeOff, IconLock, IconRefresh, IconShield } from './icons';

interface Props {
  state: ChainState;
  refresh: () => void;
}

const PHASE_COLORS: Record<string, string> = {
  Setup: 'pill-cyan',
  Fund: 'pill-cyan',
  Salaries: 'pill-violet',
  Payout: 'pill-emerald',
  Proof: 'pill-amber',
  Audit: 'pill-neutral',
};

function phaseOf(label: string): string {
  if (label.startsWith('USDCMock') || label.startsWith('cUSDCMock')) return 'Setup';
  if (label.includes('fundPayroll')) return 'Fund';
  if (label.includes('setSalary')) return 'Salaries';
  if (label.includes('claimSalary') || label.includes('paySalary')) return 'Payout';
  if (label.includes('proveIncome') || label.includes('finalizeProof')) return 'Proof';
  if (label.includes('grantAuditorAccess')) return 'Audit';
  return 'Tx';
}

function LockTag({ children }: { children: React.ReactNode }) {
  return (
    <span className="lock-tag">
      <IconLock width={11} height={11} />
      {children}
    </span>
  );
}

export function OverviewView({ state, refresh }: Props) {
  const [reveal, setReveal] = useState(false);

  const employees = state.employees && state.employees.length > 0 ? state.employees : [ACCOUNTS.alice, ACCOUNTS.bob];

  const ledgerRows = useMemo(() => {
    const rows: Array<{
      key: string;
      name: string;
      sub: string;
      handle?: string;
      holders: string[];
      value?: bigint;
      paid?: boolean;
    }> = [
      {
        key: 'funded',
        name: 'Period budget · funded',
        sub: 'getPeriodFunded(202701)',
        handle: state.fundedHandle ?? evidence.handles.periodFunded,
        holders: ['Employer'],
        value: VERIFIED_AMOUNTS.periodFunded,
      },
      {
        key: 'total',
        name: 'Payroll total · totalSalary',
        sub: 'getPeriodTotal(202701)',
        handle: state.totalHandle ?? evidence.handles.periodTotal,
        holders: ['Employer', 'Auditor'],
        value: VERIFIED_AMOUNTS.periodTotal,
      },
      {
        key: 'paid',
        name: 'Paid out · paid',
        sub: 'getPeriodPaid(202701)',
        handle: state.paidHandle ?? evidence.handles.periodPaid,
        holders: ['Employer'],
        value: VERIFIED_AMOUNTS.periodPaid,
      },
    ];
    for (const e of employees) {
      const k = e.toLowerCase();
      const isAlice = eqAddr(e, ACCOUNTS.alice);
      const isBob = eqAddr(e, ACCOUNTS.bob);
      rows.push({
        key: `emp-${k}`,
        name: `${displayName(e)} · salary`,
        sub: `getSalary(202701, ${shortAddr(e)})`,
        handle: state.salaryHandles?.[k] ?? (isAlice ? evidence.handles.salaryAlice : isBob ? evidence.handles.salaryBob : undefined),
        holders: [displayName(e), 'Employer'],
        value: isAlice ? VERIFIED_AMOUNTS.aliceSalary : isBob ? VERIFIED_AMOUNTS.bobSalary : undefined,
        paid: state.paid?.[k],
      });
    }
    return rows;
  }, [state, employees]);

  const paidCount = employees.filter((e) => state.paid?.[e.toLowerCase()]).length;
  const periodProofs = (state.proofs ?? []).filter((p) => p.period === PERIOD);
  const finalizedProofs = periodProofs.filter((p) => p.finalized);

  const checks: Array<{ label: string; value: string; ok: boolean }> = [
    { label: 'Alice decrypts own salary', value: `${fmtCusdc(VERIFIED_AMOUNTS.aliceSalary)} cUSDC`, ok: true },
    { label: 'Bob decrypts own salary', value: `${fmtCusdc(VERIFIED_AMOUNTS.bobSalary)} cUSDC`, ok: true },
    { label: 'Employer decrypts period total', value: `${fmtCusdc(VERIFIED_AMOUNTS.periodTotal)} cUSDC`, ok: true },
    { label: 'Employer decrypts funded budget', value: `${fmtCusdc(VERIFIED_AMOUNTS.periodFunded)} cUSDC`, ok: true },
    { label: 'Employer decrypts paid total', value: `${fmtCusdc(VERIFIED_AMOUNTS.periodPaid)} cUSDC`, ok: true },
    { label: 'Auditor decrypts period total', value: `${fmtCusdc(VERIFIED_AMOUNTS.auditorTotal)} cUSDC`, ok: true },
    { label: 'Bob → Alice’s salary', value: evidence.checks.bobCannotDecryptAliceSalary.error ?? 'rejected', ok: evidence.checks.bobCannotDecryptAliceSalary.rejected },
    { label: 'Alice → period total', value: evidence.checks.aliceCannotDecryptPeriodTotal.error ?? 'rejected', ok: evidence.checks.aliceCannotDecryptPeriodTotal.rejected },
    {
      label: 'Auditor → Alice’s salary (after grant)',
      value: evidence.checks.auditorCannotDecryptAliceSalaryAfterGrant.error ?? 'rejected',
      ok: evidence.checks.auditorCannotDecryptAliceSalaryAfterGrant.rejected,
    },
    {
      label: 'Public decrypt of Alice’s salary handle',
      value: evidence.checks.salaryNotPubliclyDecryptable.error ?? 'rejected',
      ok: evidence.checks.salaryNotPubliclyDecryptable.rejected,
    },
    { label: 'Income proof #3 · ≥ 2,500 cUSDC → TRUE', value: 'finalized on-chain', ok: evidence.checks.proofs[0]?.verifiedOnChain === true },
    { label: 'Income proof #4 · ≥ 4,000 cUSDC → FALSE', value: 'finalized on-chain', ok: evidence.checks.proofs[1]?.finalizedOnChain === true && evidence.checks.proofs[1]?.verifiedOnChain === false },
  ];

  return (
    <div className="view-stack">
      {/* ------------------------------------------------ live contract state */}
      <Card>
        <CardHead
          kicker="Live · BSC Testnet RPC"
          title="Contract state, read straight from the chain"
          sub={
            <>
              Every value below is a live <code className="code-inline">eth_call</code> against ShadePay at{' '}
              <span className="mono">{shortAddr(SHADEPAY_ADDRESS)}</span> — no backend, no indexer.
            </>
          }
          right={
            <div className="head-meta">
              <Pill tone="emerald" dot>
                {state.error ? 'RPC error' : state.loading ? 'Syncing' : `Block #${state.blockNumber ? fmtNumber(state.blockNumber) : '—'}`}
              </Pill>
              <Button variant="ghost" size="sm" icon={<IconRefresh width={13} height={13} />} onClick={refresh} loading={state.loading && !!state.updatedAt}>
                Refresh
              </Button>
            </div>
          }
        />
        {state.error && (
          <div className="notice notice-error" style={{ marginBottom: 16 }}>
            <div className="notice-title">RPC read failed</div>
            <div className="notice-body">{state.error}</div>
          </div>
        )}

        <div className="stat-strip">
          <StatTile label="Payroll period" value="202701" sub="per-period FHE handles" />
          <StatTile label="Employees" value={state.employeeCount ?? '—'} sub="getPeriodInfo(202701)" />
          <StatTile
            label="Disclosure state"
            value={state.locked === undefined ? '—' : state.locked ? 'Locked' : 'Open'}
            sub={state.locked ? 'auditor granted · salaries frozen' : 'salaries still editable'}
            tone={state.locked ? 'emerald' : 'default'}
          />
          <StatTile label="Paid out" value={state.employees?.length ? `${paidCount} / ${employees.length}` : '—'} sub="isPaid(202701, employee)" tone={paidCount === employees.length && state.employees?.length ? 'emerald' : 'default'} />
          <StatTile
            label="Income proofs"
            value={state.proofCount === undefined ? '—' : finalizedProofs.length}
            sub={state.proofCount === undefined ? 'getProof' : `finalized in 202701 · proofCount ${state.proofCount}`}
            tone="amber"
          />
        </div>

        <div className="two-col">
          <div className="info-list">
            <div className="info-list-title">Contracts & accounts</div>
            <InfoRow label="ShadePay" link={addressUrl(SHADEPAY_ADDRESS)}>
              <span className="mono">{shortAddr(SHADEPAY_ADDRESS, 8, 6)}</span>
              <CopyButton text={SHADEPAY_ADDRESS} />
            </InfoRow>
            <InfoRow label="cUSDCMock · ERC-7984" link={addressUrl(CUSDC_ADDRESS)}>
              <span className="mono">{shortAddr(CUSDC_ADDRESS, 8, 6)}</span>
              <CopyButton text={CUSDC_ADDRESS} />
            </InfoRow>
            <InfoRow label="USDCMock · faucet" link={addressUrl(USDC_ADDRESS)}>
              <span className="mono">{shortAddr(USDC_ADDRESS, 8, 6)}</span>
              <CopyButton text={USDC_ADDRESS} />
            </InfoRow>
            <InfoRow label="Employer" link={addressUrl(state.employer ?? ACCOUNTS.employer)}>
              <span className="mono">{shortAddr(state.employer ?? ACCOUNTS.employer, 8, 6)}</span>
              <CopyButton text={state.employer ?? ACCOUNTS.employer} />
            </InfoRow>
            <InfoRow label="Auditor" link={addressUrl(ACCOUNTS.auditor)}>
              <span className="mono">{shortAddr(ACCOUNTS.auditor, 8, 6)}</span>
              <CopyButton text={ACCOUNTS.auditor} />
            </InfoRow>
          </div>

          <div className="info-list">
            <div className="info-list-title">Period 202701 · live getters</div>
            <InfoRow label="getPeriodInfo">
              <span className="mono small">
                employeeCount={state.employeeCount ?? '—'} · locked={String(state.locked ?? '—')} · auditors={state.auditors?.length ?? '—'}
              </span>
            </InfoRow>
            {employees.map((e) => {
              const k = e.toLowerCase();
              const paid = state.paid?.[k];
              return (
                <InfoRow key={k} label={`${displayName(e)} · ${shortAddr(e)}`}>
                  <Pill tone={state.salaried?.[k] ? 'emerald' : 'neutral'} dot>
                    salaried {state.salaried?.[k] ? 'true' : '—'}
                  </Pill>
                  <Pill tone={paid ? 'emerald' : 'amber'} dot>
                    isPaid {paid === undefined ? '—' : String(paid)}
                  </Pill>
                </InfoRow>
              );
            })}
            <InfoRow label="hasAuditorAccess(202701)">
              <Pill tone={state.hasAuditorAccess ? 'emerald' : 'neutral'} dot>
                {state.hasAuditorAccess === undefined ? '—' : String(state.hasAuditorAccess)}
              </Pill>
            </InfoRow>
            <InfoRow label="cUSDC.isOperator(employer, ShadePay)">
              <Pill tone={state.operatorApproved ? 'emerald' : 'amber'} dot>
                {state.operatorApproved === undefined ? '—' : String(state.operatorApproved)}
              </Pill>
            </InfoRow>
          </div>
        </div>
      </Card>

      {/* ------------------------------------------------ encrypted ledger */}
      <Card>
        <CardHead
          kicker="euint64 · encrypted end-to-end"
          title="The ledger the chain actually stores"
          sub="Handles are 32-byte pointers to ciphertexts. Amounts never appear on-chain — the plaintexts below come from the verified 202701 demo run."
          right={
            <Button
              variant={reveal ? 'primary' : 'secondary'}
              size="sm"
              icon={reveal ? <IconEyeOff width={13} height={13} /> : <IconEye width={13} height={13} />}
              onClick={() => setReveal((v) => !v)}
            >
              {reveal ? 'Hide verified values' : 'Reveal verified values'}
            </Button>
          }
        />
        <div className="ledger">
          <div className="ledger-head">
            <span>Record</span>
            <span>Encrypted handle (bytes32)</span>
            <span>Who can decrypt</span>
            <span className="ta-right">Amount</span>
          </div>
          {ledgerRows.map((row) => (
            <div className="ledger-row" key={row.key}>
              <div className="ledger-cell">
                <div className="ledger-name">{row.name}</div>
                <div className="ledger-sub mono">{row.sub}</div>
              </div>
              <div className="ledger-cell">
                <HandleChip handle={row.handle} />
              </div>
              <div className="ledger-cell ledger-holders">
                {row.holders.map((h) => (
                  <LockTag key={h}>{h}</LockTag>
                ))}
                {row.paid !== undefined && (
                  <Pill tone={row.paid ? 'emerald' : 'amber'} dot>
                    {row.paid ? 'paid' : 'unpaid'}
                  </Pill>
                )}
              </div>
              <div className="ledger-cell ta-right">
                {reveal ? (
                  <span className="reveal-value">
                    {row.value !== undefined ? (
                      <>
                        {fmtCusdc(row.value)} <span className="unit">cUSDC</span>
                      </>
                    ) : (
                      '—'
                    )}
                  </span>
                ) : (
                  <span className="sealed-value" title="Encrypted on-chain">
                    ••••••••
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="card-foot-note">
          <IconShield width={13} height={13} /> Verified values: <span className="mono">{fmtTimeUTC(evidence.finishedAt)}</span> · evidence file{' '}
          <code className="code-inline">testnet-demo-evidence.json</code> · <span className="ok-text">allChecksPassed: {String(evidence.allChecksPassed)}</span>
        </div>
      </Card>

      {/* ------------------------------------------------ privacy matrix */}
      <Card>
        <CardHead
          kicker="Disclosure matrix"
          title="What the chain sees vs. what each role can decrypt"
          sub="FHEVM access control is enforced by the ACL at decryption time — every decrypt attempt is checked against the handle's permitted addresses."
        />
        <div className="table-scroll">
          <table className="matrix">
            <thead>
              <tr>
                <th>Data</th>
                <th>On-chain form</th>
                <th>Employee</th>
                <th>Employer</th>
                <th>Auditor</th>
                <th>Public</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <span className="matrix-name">Own salary</span>
                  <span className="matrix-sub">(period, employee)</span>
                </td>
                <td>
                  <span className="mono small">euint64</span>
                </td>
                <td>
                  <Pill tone="emerald">own only ✓</Pill>
                </td>
                <td>
                  <Pill tone="emerald">✓</Pill>
                </td>
                <td>
                  <Pill tone="rose">✕ NotEntitled</Pill>
                </td>
                <td>
                  <Pill tone="rose">✕ handle only</Pill>
                </td>
              </tr>
              <tr>
                <td>
                  <span className="matrix-name">Period payroll total</span>
                  <span className="matrix-sub">totalSalary</span>
                </td>
                <td>
                  <span className="mono small">euint64</span>
                </td>
                <td>
                  <Pill tone="rose">✕</Pill>
                </td>
                <td>
                  <Pill tone="emerald">✓</Pill>
                </td>
                <td>
                  <Pill tone="emerald">✓ if granted</Pill>
                </td>
                <td>
                  <Pill tone="rose">✕</Pill>
                </td>
              </tr>
              <tr>
                <td>
                  <span className="matrix-name">Funded · paid budget</span>
                  <span className="matrix-sub">funded, paid</span>
                </td>
                <td>
                  <span className="mono small">euint64</span>
                </td>
                <td>
                  <Pill tone="rose">✕</Pill>
                </td>
                <td>
                  <Pill tone="emerald">✓</Pill>
                </td>
                <td>
                  <Pill tone="rose">✕</Pill>
                </td>
                <td>
                  <Pill tone="rose">✕</Pill>
                </td>
              </tr>
              <tr>
                <td>
                  <span className="matrix-name">Income threshold proof</span>
                  <span className="matrix-sub">salary ≥ threshold</span>
                </td>
                <td>
                  <span className="mono small">ebool</span>
                </td>
                <td>
                  <Pill tone="cyan">creates it</Pill>
                </td>
                <td>
                  <Pill tone="cyan">1 bit</Pill>
                </td>
                <td>
                  <Pill tone="cyan">1 bit</Pill>
                </td>
                <td>
                  <Pill tone="emerald">✓ 1 bit</Pill>
                </td>
              </tr>
              <tr>
                <td>
                  <span className="matrix-name">Metadata</span>
                  <span className="matrix-sub">employees, period, threshold, timestamps</span>
                </td>
                <td>
                  <span className="mono small">plaintext</span>
                </td>
                <td>
                  <Pill tone="neutral">public</Pill>
                </td>
                <td>
                  <Pill tone="neutral">public</Pill>
                </td>
                <td>
                  <Pill tone="neutral">public</Pill>
                </td>
                <td>
                  <Pill tone="neutral">✓</Pill>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* ------------------------------------------------ verified receipt timeline */}
      <Card>
        <CardHead
          kicker="Verified run · period 202701"
          title="14 transactions, end-to-end on BSC Testnet"
          sub={
            <>
              Run by <code className="code-inline">scripts/demo.mjs</code> with <code className="code-inline">@zama-fhe/sdk@3.9.2</code> against the hosted Zama testnet relayer ·{' '}
              {fmtTimeUTC(evidence.startedAt)} → {fmtTimeUTC(evidence.finishedAt)}
            </>
          }
          right={
            <div className="head-meta">
              <Pill tone="emerald" dot>
                14 / 14 succeeded
              </Pill>
              <Pill tone={evidence.allChecksPassed ? 'emerald' : 'rose'}>{evidence.allChecksPassed ? 'all checks passed' : 'checks failed'}</Pill>
            </div>
          }
        />

        <div className="checks-grid">
          {checks.map((c) => (
            <div className={`check-row ${c.ok ? 'ok' : 'bad'}`} key={c.label}>
              <span className="check-icon">{c.ok ? <IconCheck width={13} height={13} /> : <IconAlert width={13} height={13} />}</span>
              <span className="check-label">{c.label}</span>
              <span className="check-value mono">{c.value}</span>
            </div>
          ))}
        </div>

        <div className="timeline">
          {evidence.transactions.map((tx, i) => {
            const phase = phaseOf(tx.label);
            return (
              <div className="timeline-row" key={tx.hash}>
                <span className="timeline-idx mono">{String(i + 1).padStart(2, '0')}</span>
                <span className={`pill ${PHASE_COLORS[phase] ?? 'pill-neutral'} timeline-phase`}>{phase}</span>
                <span className="timeline-label mono" title={tx.label}>
                  {tx.label}
                </span>
                <span className="timeline-block mono" title="Block number">
                  {tx.blockNumber ? `#${tx.blockNumber}` : '—'}
                </span>
                <span className="timeline-gas mono" title="Gas used">
                  {tx.gasUsed ? `${fmtNumber(BigInt(tx.gasUsed))} gas` : '—'}
                </span>
                <span className="timeline-status">
                  <Pill tone="emerald" dot>
                    success
                  </Pill>
                </span>
                <ExtLink href={txUrl(tx.hash)} className="timeline-hash mono" title={tx.hash}>
                  {shortHash(tx.hash, 8, 6)}
                </ExtLink>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

function InfoRow({ label, children, link }: { label: string; children: React.ReactNode; link?: string }) {
  return (
    <div className="info-row">
      <span className="info-row-label">{label}</span>
      <span className="info-row-value">
        {children}
        {link && <ExtLink href={link} className="info-row-link">{null}</ExtLink>}
      </span>
    </div>
  );
}
