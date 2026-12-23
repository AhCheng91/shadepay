/// <reference types="vite/client" />

interface InjectedEthereum {
  isMetaMask?: boolean;
  isOKExWallet?: boolean;
  isBinance?: boolean;
  isTokenPocket?: boolean;
  request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
  on?(event: string, handler: (...args: unknown[]) => void): void;
  removeListener?(event: string, handler: (...args: unknown[]) => void): void;
}

interface Window {
  ethereum?: InjectedEthereum;
}
