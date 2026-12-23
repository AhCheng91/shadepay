import { addressUrl, CHAIN_ID, SHADEPAY_ADDRESS } from '../config';
import { shortAddr } from '../lib/format';
import { addressRole, ROLE_LABEL } from '../lib/roles';
import type { WalletSession } from '../lib/session';
import type { ChainState } from '../hooks/useChainState';
import { Button, ExtLink, Pill, Spinner } from './ui';
import { IconWallet } from './icons';

export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="sp-grad" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#34D399" />
          <stop offset="1" stopColor="#22D3EE" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="8.5" fill="#0D1420" />
      <rect x="1" y="1" width="30" height="30" rx="8.5" stroke="url(#sp-grad)" strokeOpacity="0.6" />
      <path d="M16 6 8.6 8.9v5.6c0 4.4 3 8.3 7.4 9.9 4.4-1.6 7.4-5.5 7.4-9.9V8.9L16 6Z" stroke="url(#sp-grad)" strokeWidth="1.35" />
      <path d="M11.8 15.6h8.4M11.8 12.8h4.6M11.8 18.4h6.4" stroke="url(#sp-grad)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

interface Props {
  wallet: WalletSession;
  chain: ChainState;
}

export function TopBar({ wallet, chain }: Props) {
  const role = wallet.account ? addressRole(wallet.account) : null;
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <a className="brand" href="#overview" aria-label="ShadePay overview">
          <LogoMark />
          <span className="brand-name">ShadePay</span>
          <span className="brand-tag">Confidential Payroll</span>
        </a>

        <div className="topbar-right">
          <Pill tone="emerald" dot className="net-pill">
            BSC Testnet · {CHAIN_ID}
          </Pill>
          <ExtLink href={addressUrl(SHADEPAY_ADDRESS)} className="contract-link mono" title={`ShadePay contract ${SHADEPAY_ADDRESS}`}>
            {shortAddr(SHADEPAY_ADDRESS, 6, 4)}
          </ExtLink>

          {wallet.account ? (
            <>
              {wallet.wrongChain ? (
                <Button variant="danger" size="sm" onClick={wallet.switchChain}>
                  Switch to BSC Testnet
                </Button>
              ) : (
                <span className="wallet-chip" title={wallet.account}>
                  <span className="wallet-dot" />
                  <span className="wallet-role">{role ? ROLE_LABEL[role] : 'Wallet'}</span>
                  <span className="wallet-addr mono">{shortAddr(wallet.account, 6, 4)}</span>
                  <button type="button" className="wallet-x" onClick={wallet.disconnect} title="Disconnect this tab" aria-label="Disconnect wallet">
                    ✕
                  </button>
                </span>
              )}
            </>
          ) : (
            <Button variant="primary" size="sm" icon={wallet.connecting ? undefined : <IconWallet width={14} height={14} />} loading={wallet.connecting} onClick={wallet.connect}>
              {wallet.connecting ? 'Connecting…' : 'Connect Wallet'}
            </Button>
          )}
        </div>
      </div>
      {wallet.error && (
        <div className="topbar-error" role="alert">
          {wallet.error}
        </div>
      )}
    </header>
  );
}

export function Footer() {
  const github = 'https://github.com/AhCheng91/shadepay';
  return (
    <footer className="footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <LogoMark size={22} />
          <span>
            <strong>ShadePay</strong> — confidential payroll &amp; selective income proofs on BNB Smart Chain with Zama FHEVM.
          </span>
        </div>
        <div className="footer-links">
          <ExtLink href={github}>GitHub repository</ExtLink>
          <ExtLink href={`${github}/blob/main/docs/PRIVACY.md`}>Privacy notes</ExtLink>
          <ExtLink href={addressUrl(SHADEPAY_ADDRESS)}>ShadePay on BscScan</ExtLink>
          <span className="footer-note">Testnet demo · contracts not audited · BNB Chain Privacy Hackathon (Zama track)</span>
        </div>
      </div>
    </footer>
  );
}

export function InlineLoading() {
  return <Spinner />;
}
