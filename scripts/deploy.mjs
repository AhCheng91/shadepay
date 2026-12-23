#!/usr/bin/env node
// Deploy ShadePay to BNB Smart Chain Testnet (chainId 97) using the compiled Hardhat artifact.
// Usage: node scripts/deploy.mjs   (reads .env: BSC_TESTNET_RPC_URL, EMPLOYER_PRIVATE_KEY)
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, formatEther, formatGwei } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Zama Protocol BSC Testnet addresses (docs.zama.org/protocol/addresses/testnet/apps, 2026-12-17)
const CUSDCMOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const USDCMOCK = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const WRAPPERS_REGISTRY = '0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43';

const RPC = process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com';
const pk = process.env.EMPLOYER_PRIVATE_KEY;
if (!pk) throw new Error('EMPLOYER_PRIVATE_KEY is not set (see .env.example)');

const account = privateKeyToAccount(pk);
const chain = { ...bscTestnet, rpcUrls: { default: { http: [RPC] } } };
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const walletClient = createWalletClient({ account, chain, transport: http(RPC) });

const artifactPath = path.join(ROOT, 'artifacts/contracts/ShadePay.sol/ShadePay.json');
const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
const { abi, bytecode } = artifact;

const balanceBefore = await publicClient.getBalance({ address: account.address });
const gasPrice = await publicClient.getGasPrice();
const chainId = await publicClient.getChainId();
console.log(`chainId: ${chainId}`);
console.log(`deployer: ${account.address}`);
console.log(`balance before: ${formatEther(balanceBefore)} tBNB | gas price: ${formatGwei(gasPrice)} gwei`);

if (chainId !== 97) throw new Error(`Expected BSC Testnet (97), got ${chainId}`);

const hash = await walletClient.deployContract({ abi, bytecode, args: [CUSDCMOCK] });
console.log(`deploy tx: ${hash}`);
const receipt = await publicClient.waitForTransactionReceipt({ hash });
console.log(`status: ${receipt.status} | contract: ${receipt.contractAddress} | block: ${receipt.blockNumber} | gasUsed: ${receipt.gasUsed}`);

const balanceAfter = await publicClient.getBalance({ address: account.address });
console.log(`balance after: ${formatEther(balanceAfter)} tBNB (spent ${formatEther(balanceBefore - balanceAfter)} tBNB)`);

const out = {
  chainId: 97,
  network: 'bscTestnet',
  contract: 'ShadePay',
  address: receipt.contractAddress,
  deployer: account.address,
  transactionHash: hash,
  blockNumber: Number(receipt.blockNumber),
  gasUsed: receipt.gasUsed.toString(),
  effectiveGasPrice: receipt.effectiveGasPrice !== undefined ? receipt.effectiveGasPrice.toString() : null,
  status: receipt.status,
  deployedAt: new Date().toISOString(),
  constructorArgs: { confidentialToken: CUSDCMOCK },
  externalContracts: {
    cUSDCMock: CUSDCMOCK,
    USDCMock: USDCMOCK,
    wrappersRegistry: WRAPPERS_REGISTRY,
  },
  deployerBalanceAfter: formatEther(balanceAfter),
  compiler: 'solc 0.8.24 (evmVersion cancun, optimizer runs 200)',
  explorer: `https://testnet.bscscan.com/address/${receipt.contractAddress}`,
};
const outPath = path.join(ROOT, 'deployments.bscTestnet.json');
fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n');
console.log(`saved ${outPath}`);
