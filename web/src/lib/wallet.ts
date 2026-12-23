import { createWalletClient, custom, type Address, type WalletClient } from 'viem';
import { bscTestnetChain, CHAIN_ID, CHAIN_ID_HEX, RPC_URLS } from '../config';

export interface WalletInfo {
  available: boolean;
  name: string;
  account?: Address;
  chainId?: number;
  wrongChain: boolean;
}

export function detectWallet(): { available: boolean; name: string } {
  const eth = window.ethereum;
  if (!eth) return { available: false, name: '' };
  if (eth.isMetaMask) return { available: true, name: 'MetaMask' };
  if (eth.isBinance) return { available: true, name: 'Binance Wallet' };
  if (eth.isOKExWallet) return { available: true, name: 'OKX Wallet' };
  if (eth.isTokenPocket) return { available: true, name: 'TokenPocket' };
  return { available: true, name: 'Browser wallet' };
}

export async function requestAccounts(): Promise<Address[]> {
  const eth = window.ethereum;
  if (!eth) throw new Error('No EIP-1193 wallet found in this browser.');
  const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as Address[];
  return accounts ?? [];
}

export async function getChainId(): Promise<number> {
  const eth = window.ethereum;
  if (!eth) throw new Error('No wallet');
  const hex = (await eth.request({ method: 'eth_chainId' })) as string;
  return Number.parseInt(hex, 16);
}

export async function switchToBscTestnet(): Promise<void> {
  const eth = window.ethereum;
  if (!eth) throw new Error('No wallet');
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_ID_HEX }] });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902 || code === -32603) {
      await eth.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: CHAIN_ID_HEX,
            chainName: 'BNB Smart Chain Testnet',
            nativeCurrency: { name: 'Test BNB', symbol: 'tBNB', decimals: 18 },
            rpcUrls: [...RPC_URLS],
            blockExplorerUrls: ['https://testnet.bscscan.com'],
          },
        ],
      });
    } else {
      throw err;
    }
  }
}

export function makeWalletClient(account: Address): WalletClient {
  const eth = window.ethereum;
  if (!eth) throw new Error('No wallet');
  return createWalletClient({
    account,
    chain: bscTestnetChain,
    transport: custom(eth as Parameters<typeof custom>[0]),
  });
}

export function isBscTestnet(chainId?: number): boolean {
  return chainId === CHAIN_ID;
}
