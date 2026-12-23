import { parseGwei, type Hash, type PublicClient, type TransactionReceipt, type WalletClient } from 'viem';
import { bscTestnetChain } from '../config';

/** BSC Testnet floor is 0.1 gwei; 3 gwei clears the busy public mempool (same as scripts/demo.mjs). */
export const GAS_PRICE = parseGwei('3');

/**
 * Send a contract write through the connected wallet and wait for inclusion.
 * Uses the same 3 gwei gas price as the verified demo script.
 */
export async function sendAndWait(
  walletClient: WalletClient,
  publicClient: PublicClient,
  call: Record<string, unknown>,
): Promise<{ hash: Hash; receipt: TransactionReceipt }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash = (await (walletClient.writeContract as any)({
    ...call,
    gasPrice: GAS_PRICE,
    chain: bscTestnetChain,
    account: walletClient.account!,
  })) as Hash;
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000, pollingInterval: 2_000 });
  if (receipt.status !== 'success') {
    throw new Error(`Transaction reverted on-chain (${hash})`);
  }
  return { hash, receipt };
}

export function describeError(err: unknown): string {
  if (!err) return 'Unknown error';
  const e = err as { name?: string; shortMessage?: string; message?: string; code?: number | string };
  if (e.name === 'NotEntitledError') {
    return 'NotEntitledError — the FHEVM ACL has no decryption permission for this wallet on this handle.';
  }
  if (e.name === 'DecryptionFailedError') {
    return 'DecryptionFailedError — this handle is not publicly decryptable (only its ACL-allowed owners can read it).';
  }
  if (e.shortMessage) return e.shortMessage;
  if (e.message) return e.message.length > 220 ? `${e.message.slice(0, 220)}…` : e.message;
  return String(err);
}

export function errorName(err: unknown): string {
  if (!err) return 'Error';
  const e = err as { name?: string; code?: number | string };
  return e.name || (e.code !== undefined ? `code ${e.code}` : 'Error');
}
