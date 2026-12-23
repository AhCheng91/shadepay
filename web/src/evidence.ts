import raw from '../../testnet-demo-evidence.json';
import type { Evidence } from './config';

/** Verified on-chain evidence produced by scripts/demo.mjs on BSC Testnet (period 202701). */
export const evidence = raw as unknown as Evidence;

export const VERIFIED_AMOUNTS = {
  aliceSalary: BigInt(evidence.checks.decryptions.aliceSalaryByAlice),
  bobSalary: BigInt(evidence.checks.decryptions.bobSalaryByBob),
  periodTotal: BigInt(evidence.checks.decryptions.employerPeriodTotal),
  periodFunded: BigInt(evidence.checks.decryptions.employerPeriodFunded),
  periodPaid: BigInt(evidence.checks.decryptions.employerPeriodPaid),
  auditorTotal: BigInt(evidence.checks.auditorPeriodTotal),
};
