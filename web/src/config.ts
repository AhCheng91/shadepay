import { defineChain, parseAbi, type Address, type Hex } from 'viem';

/** BNB Smart Chain Testnet (Chapel) */
export const CHAIN_ID = 97;
export const CHAIN_ID_HEX = '0x61';
export const EXPLORER_URL = 'https://testnet.bscscan.com';

/** Public RPC endpoints with browser CORS (fallback transport rotates between them). */
export const RPC_URLS = [
  'https://bsc-testnet-rpc.publicnode.com',
  'https://bsc-testnet.bnbchain.org',
] as const;

/** Payroll period demonstrated on testnet (January 2027). */
export const PERIOD = 202701n;
/** Earlier verified period on the same contract. */
export const EARLIER_PERIOD = 202612n;
/** cUSDC / USDCMock use 6 decimals on BSC Testnet. */
export const UNIT = 1_000_000n;
export const DECIMALS = 6;

/** Live BSC Testnet addresses (see deployments.bscTestnet.json). */
export const SHADEPAY_ADDRESS = '0x6e6399339048733581c87ee6c32767731e21b4d8' as Address;
export const CUSDC_ADDRESS = '0xbD875FBC6048461f703691793049Da082CeF9e78' as Address;
export const USDC_ADDRESS = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC' as Address;

/** Public demo accounts used during the verified 202701 run (addresses only). */
export const ACCOUNTS = {
  employer: '0x99D5B26eDecdC3554065C116430F349eeeCd052e' as Address,
  alice: '0xd5A6CacA69aEC928E2A61f7c8e2F67c39A32503D' as Address,
  bob: '0xaD0c3C1005AD97109CDa3c58Ed8a98124f76bc10' as Address,
  auditor: '0x392D5F4B3E162984e187db3dF8D766FA809d17b8' as Address,
};

export const bscTestnetChain = defineChain({
  id: CHAIN_ID,
  name: 'BNB Smart Chain Testnet',
  nativeCurrency: { name: 'Test BNB', symbol: 'tBNB', decimals: 18 },
  rpcUrls: { default: { http: [...RPC_URLS] } },
  blockExplorers: { default: { name: 'BscScan Testnet', url: EXPLORER_URL } },
  testnet: true,
});

export const txUrl = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const addressUrl = (address: string) => `${EXPLORER_URL}/address/${address}`;
export const blockUrl = (n: number | bigint) => `${EXPLORER_URL}/block/${n}`;

/** ShadePay ABI (FHE handles are bytes32 on the wire). */
export const shadepayAbi = parseAbi([
  'function employer() view returns (address)',
  'function token() view returns (address)',
  'function proofCount() view returns (uint256)',
  'function fundPayroll(uint256 period, bytes32 encryptedAmount, bytes inputProof) returns (bytes32)',
  'function setSalary(uint256 period, address employee, bytes32 encryptedSalary, bytes inputProof)',
  'function paySalary(uint256 period, address employee) returns (bytes32)',
  'function claimSalary(uint256 period) returns (bytes32)',
  'function proveIncomeAtLeast(uint256 period, uint64 threshold) returns (uint256)',
  'function finalizeProof(uint256 proofId, bool value, bytes decryptionProof)',
  'function grantAuditorAccess(uint256 period, address auditor)',
  'function getSalary(uint256 period, address employee) view returns (bytes32)',
  'function isSalaried(uint256 period, address employee) view returns (bool)',
  'function isPaid(uint256 period, address employee) view returns (bool)',
  'function getPeriodFunded(uint256 period) view returns (bytes32)',
  'function getPeriodPaid(uint256 period) view returns (bytes32)',
  'function getPeriodTotal(uint256 period) view returns (bytes32)',
  'function getPeriodInfo(uint256 period) view returns (uint32 employeeCount, bool locked, address[] auditors)',
  'function getEmployees(uint256 period) view returns (address[])',
  'function hasAuditorAccess(uint256 period, address auditor) view returns (bool)',
  'function getProof(uint256 proofId) view returns (address employee, uint256 period, uint64 threshold, bytes32 result, uint64 requestedAt, bool finalized, bool verified)',
  'event PayrollFunded(uint256 indexed period, address indexed employer, bytes32 amount)',
  'event SalarySet(uint256 indexed period, address indexed employee, bytes32 salary)',
  'event SalaryPaid(uint256 indexed period, address indexed employee, bytes32 amount)',
  'event IncomeProofRequested(uint256 indexed proofId, address indexed employee, uint256 indexed period, uint64 threshold, bytes32 result)',
  'event IncomeProofFinalized(uint256 indexed proofId, bool result)',
  'event AuditorAccessGranted(uint256 indexed period, address indexed auditor, bytes32 periodTotal)',
]);

/** USDCMock — plain ERC-20 test faucet token (underlying). */
export const usdcAbi = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
  'function decimals() view returns (uint8)',
]);

/** cUSDCMock — ERC-7984 confidential wrapper (Zama). */
export const cusdcAbi = parseAbi([
  'function wrap(address to, uint256 amount) returns (bytes32)',
  'function setOperator(address operator, uint48 until)',
  'function isOperator(address holder, address spender) view returns (bool)',
  'function confidentialBalanceOf(address account) view returns (bytes32)',
]);

export interface EvidenceTx {
  label: string;
  hash: string;
  blockNumber: number | null;
  status: 'success' | string;
  gasUsed: string | null;
}

export interface EvidenceProof {
  proofId: string;
  threshold: string;
  resultHandle: string;
  publicDecrypted: boolean;
  expected: boolean;
  matched: boolean;
  finalizedOnChain: boolean;
  verifiedOnChain: boolean;
  txHash: string;
}

export interface Evidence {
  chainId: number;
  network: string;
  shadepay: string;
  cUSDCMock: string;
  USDCMock: string;
  period: string;
  startedAt: string;
  finishedAt: string;
  accounts: { employer: string; alice: string; bob: string; auditor: string };
  transactions: EvidenceTx[];
  checks: {
    decryptions: {
      aliceSalaryByAlice: string;
      bobSalaryByBob: string;
      employerPeriodTotal: string;
      employerPeriodFunded: string;
      employerPeriodPaid: string;
      aliceTokenBalanceBefore: string;
      bobTokenBalanceBefore: string;
      aliceTokenBalance: string;
      bobTokenBalance: string;
      alicePayoutDelta: string;
      bobPayoutDelta: string;
    };
    bobCannotDecryptAliceSalary: { rejected: boolean; error?: string };
    auditorCannotDecryptAliceSalaryBeforeGrant: { rejected: boolean; error?: string };
    aliceCannotDecryptPeriodTotal: { rejected: boolean; error?: string };
    proofs: EvidenceProof[];
    salaryNotPubliclyDecryptable: { rejected: boolean; error?: string };
    auditorPeriodTotal: string;
    auditorCannotDecryptAliceSalaryAfterGrant: { rejected: boolean; error?: string };
    isPaidAlice: boolean;
    isPaidBob: boolean;
    periodInfo: { employeeCount: number; locked: boolean; auditors: string[] };
  };
  handles: {
    salaryAlice: Hex;
    salaryBob: Hex;
    periodTotal: Hex;
    periodFunded: Hex;
    periodPaid: Hex;
  };
  balances: { employerTbnbStart: string; employerTbnbEnd: string; aliceTbnbEnd: string };
  allChecksPassed: boolean;
}
