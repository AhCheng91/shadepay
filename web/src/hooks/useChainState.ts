import { useCallback, useEffect, useState } from 'react';
import type { Address, Hex } from 'viem';
import { publicClient } from '../lib/chain';
import {
  ACCOUNTS,
  CUSDC_ADDRESS,
  PERIOD,
  SHADEPAY_ADDRESS,
  USDC_ADDRESS,
  cusdcAbi,
  shadepayAbi,
  usdcAbi,
} from '../config';
import { describeError } from '../lib/tx';

export interface ProofOnChain {
  proofId: number;
  employee: Address;
  period: bigint;
  threshold: bigint;
  resultHandle: Hex;
  requestedAt: bigint;
  finalized: boolean;
  verified: boolean;
}

export interface ChainState {
  loading: boolean;
  error?: string;
  updatedAt?: number;
  blockNumber?: bigint;
  employer?: Address;
  token?: Address;
  employeeCount?: number;
  locked?: boolean;
  auditors?: Address[];
  employees?: Address[];
  salaried?: Record<string, boolean>;
  paid?: Record<string, boolean>;
  salaryHandles?: Record<string, Hex>;
  fundedHandle?: Hex;
  paidHandle?: Hex;
  totalHandle?: Hex;
  proofCount?: number;
  proofs?: ProofOnChain[];
  hasAuditorAccess?: boolean;
  operatorApproved?: boolean;
  usdcBalance?: bigint;
  usdcAllowance?: bigint;
}

const INITIAL: ChainState = { loading: true, proofs: [], employees: [] };

/**
 * Live read-only snapshot of the deployed ShadePay contract on BSC Testnet (period 202701).
 * Every field comes straight from `eth_call` against the public RPC — no indexer, no backend.
 */
export function useChainState() {
  const [state, setState] = useState<ChainState>(INITIAL);

  const refresh = useCallback(async () => {
    try {
      const blockNumber = await publicClient.getBlockNumber();

      const [employer, token, periodInfo, employeesRaw, proofCountRaw] = await Promise.all([
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'employer' }),
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'token' }),
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getPeriodInfo', args: [PERIOD] }),
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getEmployees', args: [PERIOD] }),
        publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'proofCount' }),
      ]);

      const employees = [...(employeesRaw as readonly Address[])];
      const proofCount = Number(proofCountRaw);

      const [salariedArr, paidArr, salaryArr, fundedHandle, paidHandle, totalHandle, hasAuditorAccess, operatorApproved, usdcBalance, usdcAllowance] =
        await Promise.all([
          Promise.all(employees.map((e) => publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'isSalaried', args: [PERIOD, e] }))),
          Promise.all(employees.map((e) => publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'isPaid', args: [PERIOD, e] }))),
          Promise.all(employees.map((e) => publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getSalary', args: [PERIOD, e] }))),
          publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getPeriodFunded', args: [PERIOD] }),
          publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getPeriodPaid', args: [PERIOD] }),
          publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getPeriodTotal', args: [PERIOD] }),
          publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'hasAuditorAccess', args: [PERIOD, ACCOUNTS.auditor] }),
          publicClient
            .readContract({ address: CUSDC_ADDRESS, abi: cusdcAbi, functionName: 'isOperator', args: [employer as Address, SHADEPAY_ADDRESS] })
            .catch(() => undefined),
          publicClient
            .readContract({ address: USDC_ADDRESS, abi: usdcAbi, functionName: 'balanceOf', args: [ACCOUNTS.employer] })
            .catch(() => undefined),
          publicClient
            .readContract({ address: USDC_ADDRESS, abi: usdcAbi, functionName: 'allowance', args: [ACCOUNTS.employer, CUSDC_ADDRESS] })
            .catch(() => undefined),
        ]);

      const salaried: Record<string, boolean> = {};
      const paid: Record<string, boolean> = {};
      const salaryHandles: Record<string, Hex> = {};
      employees.forEach((e, i) => {
        const key = e.toLowerCase();
        salaried[key] = Boolean(salariedArr[i]);
        paid[key] = Boolean(paidArr[i]);
        salaryHandles[key] = salaryArr[i] as Hex;
      });

      const proofIds = Array.from({ length: Math.min(proofCount, 10) }, (_, i) => BigInt(i + 1));
      const proofsRaw = await Promise.all(
        proofIds.map((id) =>
          publicClient
            .readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getProof', args: [id] })
            .catch(() => null),
        ),
      );
      const proofs: ProofOnChain[] = [];
      proofsRaw.forEach((p, i) => {
        if (!p) return;
        proofs.push({
          proofId: Number(proofIds[i]),
          employee: p[0] as Address,
          period: p[1] as bigint,
          threshold: p[2] as bigint,
          resultHandle: p[3] as Hex,
          requestedAt: p[4] as bigint,
          finalized: Boolean(p[5]),
          verified: Boolean(p[6]),
        });
      });

      setState({
        loading: false,
        error: undefined,
        updatedAt: Date.now(),
        blockNumber,
        employer: employer as Address,
        token: token as Address,
        employeeCount: Number(periodInfo[0]),
        locked: Boolean(periodInfo[1]),
        auditors: [...(periodInfo[2] as readonly Address[])],
        employees,
        salaried,
        paid,
        salaryHandles,
        fundedHandle: fundedHandle as Hex,
        paidHandle: paidHandle as Hex,
        totalHandle: totalHandle as Hex,
        proofCount,
        proofs,
        hasAuditorAccess: Boolean(hasAuditorAccess),
        operatorApproved: operatorApproved === undefined ? undefined : Boolean(operatorApproved),
        usdcBalance: usdcBalance as bigint | undefined,
        usdcAllowance: usdcAllowance as bigint | undefined,
      });
    } catch (err) {
      setState((prev) => ({ ...prev, loading: false, updatedAt: Date.now(), error: describeError(err) }));
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30_000);
    return () => clearInterval(t);
  }, [refresh]);

  return { ...state, refresh };
}
