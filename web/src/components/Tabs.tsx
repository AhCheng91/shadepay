import type { ReactNode } from 'react';
import { IconAudit, IconFileCheck, IconShield, IconUsers, IconWallet } from './icons';

export type TabKey = 'overview' | 'employer' | 'employee' | 'verifier' | 'auditor';

export const TABS: { key: TabKey; label: string; hint: string; icon: ReactNode }[] = [
  { key: 'overview', label: 'Overview', hint: 'Live state & verified receipts', icon: <IconShield width={15} height={15} /> },
  { key: 'employer', label: 'Employer', hint: 'Fund · set salaries · pay', icon: <IconWallet width={15} height={15} /> },
  { key: 'employee', label: 'Employee', hint: 'Decrypt · claim', icon: <IconUsers width={15} height={15} /> },
  { key: 'verifier', label: 'Verifier', hint: 'Income proofs · 1 bit', icon: <IconFileCheck width={15} height={15} /> },
  { key: 'auditor', label: 'Auditor', hint: 'Period total only', icon: <IconAudit width={15} height={15} /> },
];

interface Props {
  active: TabKey;
  onChange: (k: TabKey) => void;
}

export function Tabs({ active, onChange }: Props) {
  return (
    <nav className="tabs" aria-label="Role views">
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          className={`tab ${active === t.key ? 'is-active' : ''}`}
          onClick={() => onChange(t.key)}
          aria-current={active === t.key ? 'page' : undefined}
        >
          <span className="tab-icon">{t.icon}</span>
          <span className="tab-text">
            <span className="tab-label">{t.label}</span>
            <span className="tab-hint">{t.hint}</span>
          </span>
        </button>
      ))}
    </nav>
  );
}
