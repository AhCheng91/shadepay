import type { ReactNode } from 'react';
import type { Address } from 'viem';
import type { Outcome, WalletSession } from '../lib/session';
import { addressUrl, txUrl } from '../config';
import { eqAddr, shortAddr, shortHash } from '../lib/format';
import { Button, ExtLink, Notice } from './ui';

interface BannerProps {
  wallet: WalletSession;
  expected: Address[];
  expectedLabel: string;
  readOnlyText: ReactNode;
  deniedText: ReactNode;
}

/** Connection / permission banner shown at the top of each role console. */
export function RoleBanner({ wallet, expected, expectedLabel, readOnlyText, deniedText }: BannerProps) {
  if (!wallet.account) {
    return (
      <Notice tone="info" title="Read-only mode — no wallet connected">
        {readOnlyText}
      </Notice>
    );
  }
  if (wallet.wrongChain) {
    return (
      <Notice tone="error" title={`Wrong network — chain ${wallet.chainId ?? 'unknown'}`}>
        <div className="banner-row">
          <span>ShadePay lives on BNB Smart Chain Testnet (chainId 97). Switch the wallet network to continue.</span>
          <Button variant="primary" size="sm" onClick={wallet.switchChain}>
            Switch to BSC Testnet
          </Button>
        </div>
      </Notice>
    );
  }
  const ok = expected.some((a) => eqAddr(a, wallet.account));
  if (!ok) {
    return (
      <Notice tone="warn" title={`Connected as ${shortAddr(wallet.account)} — not ${expectedLabel}`}>
        {deniedText}
      </Notice>
    );
  }
  return (
    <Notice tone="success" title={`Connected as ${expectedLabel} · ${shortAddr(wallet.account)}`}>
      Wallet is on BSC Testnet (chainId {wallet.chainId}) and holds the on-chain permission this console needs.
    </Notice>
  );
}

export function OutcomeNotice({ outcome }: { outcome: Outcome | null }) {
  if (!outcome) return null;
  const tone = outcome.tone === 'success' ? 'success' : outcome.tone === 'error' ? 'error' : 'info';
  return (
    <Notice tone={tone} title={outcome.title}>
      <div className="outcome-body">
        {outcome.detail && <span>{outcome.detail}</span>}
        {outcome.hash && (
          <ExtLink href={txUrl(outcome.hash)} className="mono outcome-link">
            {shortHash(outcome.hash, 12, 8)} · view on BscScan
          </ExtLink>
        )}
      </div>
    </Notice>
  );
}

export function AddressLink({ address, head = 6, tail = 4 }: { address: string; head?: number; tail?: number }) {
  return (
    <ExtLink href={addressUrl(address)} className="mono">
      {shortAddr(address, head, tail)}
    </ExtLink>
  );
}
