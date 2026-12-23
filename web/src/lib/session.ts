import type { ReactNode } from 'react';
import type { Address } from 'viem';

export interface WalletSession {
  available: boolean;
  walletName: string;
  account?: Address;
  chainId?: number;
  wrongChain: boolean;
  connecting: boolean;
  error?: string;
  connect: () => Promise<void>;
  switchChain: () => Promise<void>;
  disconnect: () => void;
}

export interface Outcome {
  tone: 'success' | 'error' | 'info';
  title: string;
  detail?: ReactNode;
  hash?: string;
}
