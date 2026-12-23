import { createPublicClient, fallback, http } from 'viem';
import { bscTestnetChain, RPC_URLS } from '../config';

/** Read-only BSC Testnet client (CORS-enabled public RPCs, automatic fallback). */
export const publicClient = createPublicClient({
  chain: bscTestnetChain,
  transport: fallback(
    RPC_URLS.map((url) => http(url, { timeout: 12_000, retryCount: 1 })),
    { rank: false, retryCount: 1 },
  ),
  pollingInterval: 3_000,
});
