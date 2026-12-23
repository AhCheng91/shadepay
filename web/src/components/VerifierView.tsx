import { useMemo, useState } from 'react';
import type { Address, Hex } from 'viem';
import { ACCOUNTS, PERIOD, SHADEPAY_ADDRESS, shadepayAbi, txUrl } from '../config';
import { evidence } from '../evidence';
import { publicClient } from '../lib/chain';
import { makeWalletClient } from '../lib/wallet';
import { getPublicSdk, getWalletSdk, publicDecryptHandle } from '../lib/fhe';
import { sendAndWait } from '../lib/tx';
import { fmtCusdc, fmtNumber, fmtUnix, parseCusdc, shortAddr, shortHash } from '../lib/format';
import { displayName } from '../lib/roles';
import { useRunner } from '../hooks/useRunner';
import type { WalletSession } from '../lib/session';
import type { ChainState, ProofOnChain } from '../hooks/useChainState';
import { Button, Card, CardHead, CopyButton, ExtLink, Field, HandleChip, Notice, Pill } from './ui';
import { AddressLink, OutcomeNotice } from './RoleBanner';
import { IconBolt, IconCheck, IconEye, IconFileCheck, IconLock } from './icons';

interface Props {
  wallet: WalletSession;
  chain: ChainState;
  refresh: () => void | Promise<void>;
}

interface PendingProof {
  proofId: number;
  resultHandle: Hex;
  threshold: bigint;
  period: bigint;
}

interface PublicResult {
  clear: boolean;
  abiEncoded: Hex;
  proof: Hex;
}

function toBool(v: boolean | bigint): boolean {
  return typeof v === 'boolean' ? v : v !== 0n;
}

function evidenceTxForProof(proofId: number, kind: 'prove' | 'finalize'): string | undefined {
  const needle = kind === 'prove' ? `proveIncomeAtLeast(${PERIOD},` : `finalizeProof(${proofId},`;
  // proof 3 ↔ gte_2500, proof 4 ↔ gte_4000 in the 202701 run
  if (kind === 'prove') {
    const ev = evidence.checks.proofs.find((p) => p.proofId === String(proofId));
    if (ev) return ev.txHash;
    return undefined;
  }
  const match = evidence.transactions.find((t) => t.label.includes(needle));
  return match?.hash;
}

export function VerifierView({ wallet, chain, refresh }: Props) {
  const [period, setPeriod] = useState(String(PERIOD));
  const [threshold, setThreshold] = useState('2500');
  const [pending, setPending] = useState<PendingProof | null>(null);
  const [publicResult, setPublicResult] = useState<PublicResult | null>(null);
  const [decrypted, setDecrypted] = useState<Record<number, PublicResult>>({});

  const { busy, outcome, run } = useRunner(refresh);

  const proofs = useMemo(() => {
    const list = [...(chain.proofs ?? [])];
    list.sort((a, b) => b.proofId - a.proofId);
    return list;
  }, [chain.proofs]);

  const proofs202701 = proofs.filter((p) => p.period === PERIOD);

  const doRequestProof = () =>
    run('prove', async () => {
      if (!wallet.account) throw new Error('Connect an employee wallet (e.g. Alice) to create a proof.');
      if (wallet.wrongChain) throw new Error('Switch the wallet to BSC Testnet (chainId 97) first.');
      if (!/^\d+$/.test(period.trim())) throw new Error('Enter a numeric period id such as 202701.');
      const amount = parseCusdc(threshold);
      if (amount === null || amount <= 0n) throw new Error('Enter a threshold in cUSDC (max 6 decimals).');
      const wc = makeWalletClient(wallet.account);
      const { hash } = await sendAndWait(wc, publicClient, {
        address: SHADEPAY_ADDRESS,
        abi: shadepayAbi,
        functionName: 'proveIncomeAtLeast',
        args: [BigInt(period.trim()), amount],
      });
      const count = await publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'proofCount' });
      const proofId = Number(count);
      const pr = await publicClient.readContract({ address: SHADEPAY_ADDRESS, abi: shadepayAbi, functionName: 'getProof', args: [BigInt(proofId)] });
      const resultHandle = pr[3] as Hex;
      setPending({ proofId, resultHandle, threshold: amount, period: BigInt(period.trim()) });
      setPublicResult(null);
      return {
        tone: 'success',
        title: `Proof #${proofId} requested — threshold ≥ ${fmtCusdc(amount)} cUSDC`,
        detail: `The contract computed FHE.ge(salary, threshold) → ebool and made ONLY that 1-bit result publicly decryptable. Result handle ${resultHandle.slice(0, 14)}… — the salary itself stays sealed.`,
        hash,
      };
    });

  const doPublicDecrypt = (proofId: number, handle: Hex) =>
    run(`pub-${proofId}`, async () => {
      const sdk = await getPublicSdk(publicClient);
      const res = await publicDecryptHandle(sdk, handle);
      const out: PublicResult = { clear: toBool(res.clear), abiEncoded: res.abiEncoded, proof: res.proof };
      setDecrypted((prev) => ({ ...prev, [proofId]: out }));
      if (pending && pending.proofId === proofId) setPublicResult(out);
      return {
        tone: 'success',
        title: `Public decrypt of proof #${proofId} → ${out.clear ? 'TRUE' : 'FALSE'}`,
        detail: 'KMS returned the clear 1-bit result together with a decryption proof. Anyone can run this — no wallet required. Next: record it on-chain with finalizeProof.',
      };
    });

  const doFinalize = () =>
    run('finalize', async () => {
      if (!wallet.account) throw new Error('Connect any wallet to submit finalizeProof.');
      if (wallet.wrongChain) throw new Error('Switch the wallet to BSC Testnet (chainId 97) first.');
      if (!pending || !publicResult) throw new Error('Request a proof and publicly decrypt its result first.');
      const wc = makeWalletClient(wallet.account);
      const { hash } = await sendAndWait(wc, publicClient, {
        address: SHADEPAY_ADDRESS,
        abi: shadepayAbi,
        functionName: 'finalizeProof',
        args: [BigInt(pending.proofId), publicResult.clear, publicResult.proof],
      });
      const done = { ...pending };
      setPending(null);
      setPublicResult(null);
      return {
        tone: 'success',
        title: `Proof #${done.proofId} finalized on-chain → ${publicResult.clear ? 'TRUE' : 'FALSE'}`,
        detail: 'ShadePay verified the KMS signature with FHE.checkSignatures against the stored ebool handle and recorded the result permanently.',
        hash,
      };
    });

  const setDecimals = (v: string) => v.replace(/[^\d.]/g, '');

  return (
    <div className="view-stack">
      <OutcomeNotice outcome={outcome} />

      <Card glow="cyan">
        <CardHead
          kicker="Selective disclosure · 1 bit per proof"
          title="Income threshold proofs"
          sub="An employee proves “my salary ≥ X” without revealing the salary. The contract compares homomorphically and makes only the resulting ebool publicly decryptable."
          right={
            <Pill tone="emerald" dot>
              {chain.loading ? 'syncing…' : `${proofs202701.length} proofs · ${proofs202701.filter((p) => p.finalized).length} finalized in 202701`}
            </Pill>
          }
        />
        <div className="proof-flow">
          <div className="proof-flow-step">
            <span className="proof-flow-num">1</span>
            <div>
              <div className="proof-flow-title">Compare in ciphertext</div>
              <div className="proof-flow-code mono">FHE.ge(salary, threshold) → ebool</div>
            </div>
          </div>
          <div className="proof-flow-step">
            <span className="proof-flow-num">2</span>
            <div>
              <div className="proof-flow-title">Open only the 1-bit result</div>
              <div className="proof-flow-code mono">FHE.makePubliclyDecryptable(ebool)</div>
            </div>
          </div>
          <div className="proof-flow-step">
            <span className="proof-flow-num">3</span>
            <div>
              <div className="proof-flow-title">Anyone reads it from the KMS</div>
              <div className="proof-flow-code mono">decryptPublicValues([handle]) → bool + proof</div>
            </div>
          </div>
          <div className="proof-flow-step">
            <span className="proof-flow-num">4</span>
            <div>
              <div className="proof-flow-title">Record the verified bit on-chain</div>
              <div className="proof-flow-code mono">FHE.checkSignatures(...) → finalizeProof</div>
            </div>
          </div>
        </div>
      </Card>

      {/* ---------------------------------------------- on-chain registry */}
      <Card>
        <CardHead
          kicker="Live · getProof(proofId)"
          title="On-chain proof registry"
          sub={
            <>
              Read live from ShadePay via <code className="code-inline">getProof</code>; thresholds and result handles are public by design. Values were first verified by the 202701 demo run.
            </>
          }
          right={
            <Pill tone="neutral" mono>
              proofCount = {chain.proofCount ?? '—'}
            </Pill>
          }
        />
        {proofs.length === 0 ? (
          <Notice tone="info">{chain.loading ? 'Loading proofs from BSC Testnet…' : 'No proofs recorded yet.'}</Notice>
        ) : (
          <div className="proof-cards">
            {proofs.map((p) => (
              <ProofCard
                key={p.proofId}
                proof={p}
                decrypted={decrypted[p.proofId]}
                busy={busy === `pub-${p.proofId}`}
                onPublicDecrypt={() => doPublicDecrypt(p.proofId, p.resultHandle)}
                disabled={!!busy}
              />
            ))}
          </div>
        )}
      </Card>

      {/* ---------------------------------------------- create new proof */}
      <Card>
        <CardHead
          kicker="Create · proveIncomeAtLeast(period, threshold)"
          title="Request a new threshold proof"
          sub="Step 1 must be sent from a wallet that holds a salary record in the period (e.g. Alice). Steps 2 and 3 can be run by anyone — the verifier needs no wallet for the public decrypt."
        />
        <div className="form-row form-row-2">
          <Field label="Payroll period" value={period} onChange={(v) => setPeriod(v.replace(/[^\d]/g, ''))} mono placeholder="202701" />
          <Field label="Threshold (cUSDC)" value={threshold} onChange={(v) => setThreshold(setDecimals(v))} mono placeholder="2500" hint="Try 2500 (true for Alice) or 4000 (false for Alice)." />
        </div>

        <div className="proof-stepbar">
          <div className={`proof-step ${pending ? 'done' : ''}`}>
            <span className="proof-step-idx">1</span>
            <span className="proof-step-name">proveIncomeAtLeast</span>
            <Button variant="primary" size="sm" loading={busy === 'prove'} onClick={doRequestProof} disabled={!!busy} icon={<IconBolt width={13} height={13} />}>
              Request proof
            </Button>
          </div>
          <div className={`proof-step ${publicResult ? 'done' : pending ? 'active' : ''}`}>
            <span className="proof-step-idx">2</span>
            <span className="proof-step-name">KMS public decrypt</span>
            <Button
              size="sm"
              icon={<IconEye width={13} height={13} />}
              loading={!!pending && busy === `pub-${pending.proofId}`}
              onClick={() => pending && doPublicDecrypt(pending.proofId, pending.resultHandle)}
              disabled={!pending || !!busy}
            >
              Publicly decrypt
            </Button>
          </div>
          <div className={`proof-step ${!pending ? '' : 'active'}`}>
            <span className="proof-step-idx">3</span>
            <span className="proof-step-name">finalizeProof</span>
            <Button variant="primary" size="sm" loading={busy === 'finalize'} onClick={doFinalize} disabled={!pending || !publicResult || !!busy} icon={<IconCheck width={13} height={13} />}>
              Finalize on-chain
            </Button>
          </div>
        </div>

        {pending && (
          <div className="pending-panel">
            <div className="pending-row">
              <span className="pending-label">Proof</span>
              <span className="mono">
                #{pending.proofId} · period {String(pending.period)} · ≥ {fmtCusdc(pending.threshold)} cUSDC
              </span>
            </div>
            <div className="pending-row">
              <span className="pending-label">ebool result handle</span>
              <HandleChip handle={pending.resultHandle} label="ebool" tone="cyan" />
            </div>
            {publicResult && (
              <>
                <div className="pending-row">
                  <span className="pending-label">KMS clear value</span>
                  <Pill tone={publicResult.clear ? 'emerald' : 'rose'}>
                    {publicResult.clear ? 'TRUE' : 'FALSE'} · salary ≥ threshold
                  </Pill>
                </div>
                <div className="pending-row">
                  <span className="pending-label">decryption proof</span>
                  <span className="mono proof-hex" title={publicResult.proof}>
                    {shortHash(publicResult.proof, 22, 14)}
                  </span>
                  <CopyButton text={publicResult.proof} label="Copy decryption proof" />
                </div>
              </>
            )}
          </div>
        )}

        <div className="card-foot-note">
          <IconLock width={13} height={13} /> Each proof leaks exactly one comparison bit. Repeating proofs at many thresholds narrows the salary — use coarse steps and a fresh proof per
          verifier.
        </div>
      </Card>
    </div>
  );
}

function ProofCard({
  proof,
  decrypted,
  busy,
  onPublicDecrypt,
  disabled,
}: {
  proof: ProofOnChain;
  decrypted?: PublicResult;
  busy: boolean;
  onPublicDecrypt: () => void;
  disabled: boolean;
}) {
  const ev = evidence.checks.proofs.find((p) => p.proofId === String(proof.proofId));
  const proveTx = evidenceTxForProof(proof.proofId, 'prove');
  const finalizeTx = evidenceTxForProof(proof.proofId, 'finalize');
  const resultTone = proof.verified ? 'emerald' : 'rose';
  const empName = displayName(proof.employee);

  return (
    <article className={`proof-card ${proof.verified ? 'is-true' : 'is-false'}`}>
      <header className="proof-card-head">
        <div className="proof-card-id">
          <span className="proof-id mono">Proof #{proof.proofId}</span>
          <Pill tone="neutral" mono>
            period {String(proof.period)}
          </Pill>
        </div>
        <div className="proof-card-badges">
          <Pill tone={resultTone} dot>
            {proof.finalized ? `≥ ${fmtCusdc(proof.threshold)} cUSDC → ${proof.verified ? 'TRUE' : 'FALSE'}` : 'pending finalization'}
          </Pill>
        </div>
      </header>

      <div className="proof-card-body">
        <div className="proof-kv">
          <span className="proof-k">Employee</span>
          <span className="proof-v">
            {empName} · <AddressLink address={proof.employee} />
          </span>
        </div>
        <div className="proof-kv">
          <span className="proof-k">Claim</span>
          <span className="proof-v">monthly salary ≥ {fmtCusdc(proof.threshold)} cUSDC</span>
        </div>
        <div className="proof-kv">
          <span className="proof-k">Result (ebool)</span>
          <span className="proof-v">
            <HandleChip handle={proof.resultHandle} label="ebool" tone="cyan" />
          </span>
        </div>
        <div className="proof-kv">
          <span className="proof-k">On-chain</span>
          <span className="proof-v proof-statuses">
            <Pill tone={proof.finalized ? 'emerald' : 'amber'} dot>
              finalized = {String(proof.finalized)}
            </Pill>
            <Pill tone={resultTone} dot>
              verified = {String(proof.verified)}
            </Pill>
            <span className="muted mono small">requested {fmtUnix(proof.requestedAt)}</span>
          </span>
        </div>
      </div>

      {decrypted && (
        <div className={`proof-card-decrypted ${decrypted.clear ? 'ok' : 'bad'}`}>
          <span className="proof-decrypted-label">
            <IconEye width={13} height={13} /> Public decrypt (live, KMS):
          </span>
          <strong>{decrypted.clear ? 'TRUE' : 'FALSE'}</strong>
          <span className="mono small proof-hex" title={decrypted.proof}>
            proof {shortHash(decrypted.proof, 14, 10)}
          </span>
          <CopyButton text={decrypted.proof} label="Copy decryption proof" />
        </div>
      )}

      <footer className="proof-card-foot">
        <Button size="sm" variant="ghost" icon={<IconEye width={13} height={13} />} loading={busy} onClick={onPublicDecrypt} disabled={disabled}>
          Publicly decrypt this proof
        </Button>
        <div className="proof-card-links">
          {proveTx && (
            <ExtLink href={txUrl(proveTx)} className="mono small">
              request tx {shortHash(proveTx, 8, 6)}
            </ExtLink>
          )}
          {finalizeTx && (
            <ExtLink href={txUrl(finalizeTx)} className="mono small">
              finalize tx {shortHash(finalizeTx, 8, 6)}
            </ExtLink>
          )}
          {ev && (
            <span className="muted small">
              <IconFileCheck width={12} height={12} /> matched 202701 run
            </span>
          )}
          {!ev && (
            <span className="muted small">
              <IconLock width={12} height={12} /> live on-chain record
            </span>
          )}
        </div>
      </footer>
    </article>
  );
}
