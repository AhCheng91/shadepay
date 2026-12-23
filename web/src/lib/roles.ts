import { ACCOUNTS } from '../config';

export type RoleKey = 'employer' | 'alice' | 'bob' | 'auditor' | 'visitor';

export function addressRole(addr?: string | null): RoleKey {
  if (!addr) return 'visitor';
  const a = addr.toLowerCase();
  if (a === ACCOUNTS.employer.toLowerCase()) return 'employer';
  if (a === ACCOUNTS.alice.toLowerCase()) return 'alice';
  if (a === ACCOUNTS.bob.toLowerCase()) return 'bob';
  if (a === ACCOUNTS.auditor.toLowerCase()) return 'auditor';
  return 'visitor';
}

export const ROLE_LABEL: Record<RoleKey, string> = {
  employer: 'Employer',
  alice: 'Alice · Employee',
  bob: 'Bob · Employee',
  auditor: 'Auditor',
  visitor: 'Visitor wallet',
};

export function displayName(addr?: string | null): string {
  const r = addressRole(addr);
  if (r === 'alice') return 'Alice';
  if (r === 'bob') return 'Bob';
  if (r === 'employer') return 'Employer';
  if (r === 'auditor') return 'Auditor';
  return 'Wallet';
}
