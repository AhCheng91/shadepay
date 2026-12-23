import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { IconCheck, IconCopy, IconArrowUpRight } from './icons';

/* ------------------------------------------------------------------ */
/* Layout primitives                                                   */
/* ------------------------------------------------------------------ */

export function Card(props: { children: ReactNode; className?: string; glow?: 'emerald' | 'cyan' | 'none' }) {
  const { children, className = '', glow = 'none' } = props;
  return <section className={`card card-glow-${glow} ${className}`}>{children}</section>;
}

export function CardHead(props: { kicker?: string; title?: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <header className="card-head">
      <div className="card-head-text">
        {props.kicker && <div className="kicker">{props.kicker}</div>}
        {props.title && <h3 className="card-title">{props.title}</h3>}
        {props.sub && <p className="card-sub">{props.sub}</p>}
      </div>
      {props.right && <div className="card-head-right">{props.right}</div>}
    </header>
  );
}

export function Pill(props: { tone?: 'neutral' | 'emerald' | 'cyan' | 'amber' | 'rose' | 'violet'; children: ReactNode; dot?: boolean; mono?: boolean; className?: string }) {
  const { tone = 'neutral', children, dot, mono, className = '' } = props;
  return (
    <span className={`pill pill-${tone} ${mono ? 'mono' : ''} ${className}`}>
      {dot && <span className="pill-dot" aria-hidden />}
      {children}
    </span>
  );
}

export function StatTile(props: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'default' | 'emerald' | 'cyan' | 'amber' | 'rose' }) {
  const { label, value, sub, tone = 'default' } = props;
  return (
    <div className={`stat-tile stat-${tone}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function Notice(props: { tone?: 'info' | 'success' | 'warn' | 'error' | 'muted'; title?: ReactNode; children?: ReactNode; className?: string }) {
  const { tone = 'info', title, children, className = '' } = props;
  return (
    <div className={`notice notice-${tone} ${className}`} role={tone === 'error' ? 'alert' : undefined}>
      {title && <div className="notice-title">{title}</div>}
      {children && <div className="notice-body">{children}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Buttons & fields                                                    */
/* ------------------------------------------------------------------ */

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({ variant = 'secondary', size = 'md', loading, icon, children, className = '', disabled, ...rest }: BtnProps) {
  return (
    <button
      type="button"
      className={`btn btn-${variant} btn-${size} ${loading ? 'is-loading' : ''} ${className}`}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <span className="spinner" aria-hidden /> : icon ? <span className="btn-icon">{icon}</span> : null}
      <span>{children}</span>
    </button>
  );
}

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  hint?: ReactNode;
  mono?: boolean;
  onChange?: (v: string) => void;
  rightAdorn?: ReactNode;
}

export function Field({ label, hint, mono, onChange, rightAdorn, className = '', ...rest }: FieldProps) {
  return (
    <label className={`field ${className}`}>
      <span className="field-label">{label}</span>
      <span className="field-input-wrap">
        <input
          className={`field-input ${mono ? 'mono' : ''}`}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => onChange?.(e.target.value)}
          {...rest}
        />
        {rightAdorn && <span className="field-adorn">{rightAdorn}</span>}
      </span>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Address / handle / hash chips                                       */
/* ------------------------------------------------------------------ */

export function CopyButton(props: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={`copy-btn ${props.className ?? ''}`}
      title={props.label ?? 'Copy'}
      aria-label={props.label ?? 'Copy to clipboard'}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(props.text);
        } catch {
          /* clipboard may be blocked in sandboxed frames */
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
    >
      {copied ? <IconCheck width={13} height={13} /> : <IconCopy width={13} height={13} />}
    </button>
  );
}

export function ExtLink(props: { href: string; children: ReactNode; className?: string; title?: string }) {
  return (
    <a className={`ext-link ${props.className ?? ''}`} href={props.href} target="_blank" rel="noreferrer noopener" title={props.title}>
      {props.children}
      <IconArrowUpRight width={12} height={12} className="ext-arrow" />
    </a>
  );
}

export function HandleChip(props: { handle?: string | null; label?: string; tone?: 'default' | 'emerald' | 'cyan' }) {
  if (!props.handle) return <span className="handle-chip handle-empty">—</span>;
  return (
    <span className={`handle-chip handle-${props.tone ?? 'default'}`} title={props.handle}>
      {props.label && <span className="handle-label">{props.label}</span>}
      <span className="mono handle-value">{props.handle.slice(0, 10)}…{props.handle.slice(-8)}</span>
      <CopyButton text={props.handle} label="Copy handle" />
    </span>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden />;
}

export function Divider() {
  return <div className="divider" role="presentation" />;
}

export function Dot() {
  return <span className="dot" aria-hidden />;
}
