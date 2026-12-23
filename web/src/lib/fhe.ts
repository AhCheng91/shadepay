import type { Address, Hex, PublicClient, WalletClient } from 'viem';
import { createWalletClient, http } from 'viem';
import { bscTestnetChain, RPC_URLS } from '../config';

/**
 * Thin wrapper around Zama's `@zama-fhe/sdk@3.9.2` (the exact version used by
 * scripts/demo.mjs) using its browser relayer (`@zama-fhe/sdk/web`) so that
 * encryption runs in a Web Worker and decryptions are signed by the wallet
 * (EIP-712 user-decrypt permit). Everything is loaded lazily on first use so
 * the read-only explorer never waits for the FHE bundle.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySdk = any;

let walletSdk: { key: string; sdk: AnySdk } | null = null;
let publicSdk: AnySdk | null = null;
let publicSdkFailed = false;

async function loadModules() {
  const [core, viemAdapter, web, chains] = await Promise.all([
    import('@zama-fhe/sdk'),
    import('@zama-fhe/sdk/viem'),
    import('@zama-fhe/sdk/web'),
    import('@zama-fhe/sdk/chains'),
  ]);
  return { core, viemAdapter, web, chains };
}

function fheChain(preset: { id: number } & Record<string, unknown>) {
  // Use the CORS-enabled public RPC for host-chain reads (same override as demo.mjs).
  return { ...preset, network: RPC_URLS[0] };
}

export async function getWalletSdk(account: Address, chainId: number | undefined, publicClient: PublicClient, walletClient: WalletClient): Promise<AnySdk> {
  const key = `${account.toLowerCase()}:${chainId ?? 0}`;
  if (walletSdk && walletSdk.key === key) return walletSdk.sdk;
  const { core, viemAdapter, web, chains } = await loadModules();
  const zamaChain = fheChain(chains.bscTestnet as never);
  const config = viemAdapter.createConfig({
    chains: [zamaChain],
    publicClient,
    walletClient,
    relayers: { [zamaChain.id]: web.web({ timeout: 240_000 }) },
  } as never);
  const sdk = new core.ZamaSDK(config as never);
  walletSdk = { key, sdk };
  return sdk;
}

/** Signer-less SDK for public (KMS) decryption — no wallet needed. */
export async function getPublicSdk(publicClient: PublicClient): Promise<AnySdk> {
  if (publicSdk) return publicSdk;
  if (publicSdkFailed) throw new Error('Public decryption SDK unavailable');
  const { core, viemAdapter, web, chains } = await loadModules();
  const zamaChain = fheChain(chains.bscTestnet as never);
  const readOnlyWallet = createWalletClient({
    chain: bscTestnetChain,
    transport: http(RPC_URLS[0], { timeout: 30_000 }),
  });
  const config = viemAdapter.createConfig({
    chains: [zamaChain],
    publicClient,
    walletClient: readOnlyWallet,
    relayers: { [zamaChain.id]: web.web({ timeout: 240_000 }) },
  } as never);
  const sdk = new core.ZamaSDK(config as never);
  publicSdk = sdk;
  return sdk;
}

export function markPublicSdkFailed() {
  publicSdkFailed = true;
  publicSdk = null;
}

export function resetWalletSdk() {
  if (walletSdk?.sdk?.dispose) {
    try {
      walletSdk.sdk.dispose();
    } catch {
      /* noop */
    }
  }
  walletSdk = null;
}

export interface EncryptedInput {
  encryptedValue: Hex;
  inputProof: Hex;
}

/** Encrypt one uint64 (token base units) bound to `contractAddress` + `userAddress`. */
export async function encryptUint64(sdk: AnySdk, value: bigint, contractAddress: Address, userAddress: Address): Promise<EncryptedInput> {
  const res = await sdk.encrypt({
    values: [{ value, type: 'euint64' }],
    contractAddress,
    userAddress,
  });
  return { encryptedValue: res.encryptedValues[0] as Hex, inputProof: res.inputProof as Hex };
}

/** User decryption: requires the connected wallet to be ACL-entitled for the handle. */
export async function decryptHandle(sdk: AnySdk, handle: Hex, contractAddress: Address): Promise<bigint | boolean> {
  const res = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }]);
  return res[handle] as bigint | boolean;
}

/** Public (KMS) decryption of a publicly-decryptable handle (e.g. a proof's ebool). */
export async function publicDecryptHandle(sdk: AnySdk, handle: Hex): Promise<{ clear: bigint | boolean; abiEncoded: Hex; proof: Hex }> {
  const res = await sdk.decryption.decryptPublicValues([handle]);
  return {
    clear: res.clearValues[handle] as bigint | boolean,
    abiEncoded: res.abiEncodedClearValues as Hex,
    proof: res.decryptionProof as Hex,
  };
}
