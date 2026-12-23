import { formatUnits } from 'viem';
import { DECIMALS } from '../config';

/** 3000000000n -> "3,000.00" (6-decimal cUSDC) */
export function fmtCusdc(value: bigint | string | number | undefined | null, opts?: { decimals?: number; compactZero?: boolean }): string {
  if (value === undefined || value === null) return '—';
  const decimals = opts?.decimals ?? 2;
  let v: bigint;
  try {
    v = typeof value === 'bigint' ? value : BigInt(value);
  } catch {
    return String(value);
  }
  const s = formatUnits(v, DECIMALS);
  const [whole, frac = ''] = s.split('.');
  const wholeFmt = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (decimals === 0) return wholeFmt;
  const fracFmt = (frac + '0'.repeat(decimals)).slice(0, decimals);
  if (opts?.compactZero && fracFmt === '0'.repeat(decimals)) return wholeFmt;
  return `${wholeFmt}.${fracFmt}`;
}

/** Parse a human "3,000.5" amount into 6-decimal base units. */
export function parseCusdc(input: string): bigint | null {
  const clean = input.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{0,6})?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  const fracPadded = (frac + '000000').slice(0, 6);
  try {
    return BigInt(whole) * 1_000_000n + BigInt(fracPadded);
  } catch {
    return null;
  }
}

export function shortAddr(addr?: string | null, head = 6, tail = 4): string {
  if (!addr) return '—';
  if (addr.length <= head + tail + 2) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

export function shortHash(hash?: string | null, head = 10, tail = 6): string {
  if (!hash) return '—';
  if (hash.length <= head + tail + 2) return hash;
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

export function shortHandle(h?: string | null): string {
  if (!h) return '—';
  if (/^0x0+$/.test(h)) return '0x0000…0000 (zero)';
  return `${h.slice(0, 10)}…${h.slice(-8)}`;
}

export function isZeroHandle(h?: string | null): boolean {
  return !h || /^0x0+$/.test(h);
}

export function eqAddr(a?: string | null, b?: string | null): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

export function fmtNumber(n: number | bigint): string {
  return Number(n).toLocaleString('en-US');
}

export function fmtTimeUTC(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

export function fmtUnix(unix: bigint | number): string {
  const d = new Date(Number(unix) * 1000);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

export function timeAgo(ts: number | undefined, now: number = Date.now()): string {
  if (!ts) return '';
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}
