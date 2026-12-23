import type { ChainState } from '../hooks/useChainState';
import { PERIOD } from '../config';
import { fmtNumber, timeAgo } from '../lib/format';
import { Button, Pill } from './ui';
import { IconRefresh } from './icons';
import type { TabKey } from './Tabs';

interface Props {
  chain: ChainState;
  refresh: () => void;
  onNavigate: (tab: TabKey) => void;
}

export function Hero({ chain, refresh, onNavigate }: Props) {
  const employees = chain.employees?.length ?? 0;
  const paid = employees > 0 ? chain.employees!.filter((e) => chain.paid?.[e.toLowerCase()]).length : 0;
  const periodProofs = (chain.proofs ?? []).filter((p) => p.period === PERIOD && p.finalized);
  const trueProofs = periodProofs.filter((p) => p.verified).length;

  return (
    <section className="hero">
      <div className="hero-copy">
        <div className="hero-eyebrow">
          <span className="eyebrow-dot" />
          ZAMA FHEVM · BNB CHAIN PRIVACY HACKATHON
        </div>
        <h1 className="hero-title">
          Salaries stay <span className="grad">sealed</span>.
          <br />
          Proofs stay <span className="grad">honest</span>.
        </h1>
        <p className="hero-sub">
          ShadePay runs confidential payroll on BNB Smart Chain. Every salary is an encrypted{' '}
          <span className="mono hero-mono">euint64</span> paid in ERC-7984 cUSDC. Employees can prove “my income ≥ X” in a single bit, auditors
          see one period total — and nothing else.
        </p>
        <div className="hero-chips">
          <Pill tone="cyan">ERC-7984 cUSDC custody</Pill>
          <Pill tone="emerald">euint64 salaries</Pill>
          <Pill tone="amber">1-bit income proofs</Pill>
          <Pill tone="violet">per-period auditor disclosure</Pill>
        </div>
        <div className="hero-cta">
          <Button variant="primary" onClick={() => onNavigate('employer')}>
            Open the employer console →
          </Button>
          <Button variant="ghost" onClick={() => onNavigate('verifier')}>
            Verify an income proof
          </Button>
        </div>
      </div>

      <aside className="hero-panel card card-glow-emerald">
        <div className="snapshot-head">
          <div>
            <div className="kicker">Live on-chain snapshot</div>
            <div className="snapshot-title">
              ShadePay · period <span className="mono">202701</span>
            </div>
          </div>
          <div className="snapshot-head-right">
            <Pill tone={chain.error ? 'rose' : 'emerald'} dot>
              {chain.error ? 'RPC error' : chain.loading && !chain.updatedAt ? 'syncing' : 'live'}
            </Pill>
            <button type="button" className="icon-btn" onClick={refresh} title="Refresh live reads" aria-label="Refresh live reads">
              <IconRefresh width={14} height={14} />
            </button>
          </div>
        </div>

        <div className="snapshot-grid">
          <div className="snapshot-cell">
            <span className="snapshot-label">Employees</span>
            <span className="snapshot-value">{chain.employeeCount ?? '—'}</span>
            <span className="snapshot-sub">on the encrypted payroll</span>
          </div>
          <div className="snapshot-cell">
            <span className="snapshot-label">Period state</span>
            <span className={`snapshot-value ${chain.locked ? 'ok' : ''}`}>{chain.locked === undefined ? '—' : chain.locked ? 'Locked' : 'Open'}</span>
            <span className="snapshot-sub">auditor granted · final total</span>
          </div>
          <div className="snapshot-cell">
            <span className="snapshot-label">Paid out</span>
            <span className="snapshot-value">
              {employees > 0 ? `${paid} / ${employees}` : '—'}
            </span>
            <span className="snapshot-sub">isPaid(202701, …) = true</span>
          </div>
          <div className="snapshot-cell">
            <span className="snapshot-label">Proofs in 202701</span>
            <span className="snapshot-value ok">
              {chain.proofs ? periodProofs.length : '—'}
              <span className="snapshot-value-sub"> · {trueProofs} TRUE</span>
            </span>
            <span className="snapshot-sub">1 bit each · finalized on-chain</span>
          </div>
        </div>

        <div className="snapshot-foot">
          <span>
            block <span className="mono">{chain.blockNumber ? `#${fmtNumber(chain.blockNumber)}` : '—'}</span>
          </span>
          <span className="dot-sep">·</span>
          <span>{chain.updatedAt ? `refreshed ${timeAgo(chain.updatedAt)}` : 'reading BSC Testnet…'}</span>
          <span className="dot-sep">·</span>
          <span>14 verified txns</span>
        </div>
      </aside>
    </section>
  );
}
