import { useCallback, useState } from 'react';
import type { Outcome } from '../lib/session';
import { describeError, errorName } from '../lib/tx';

/** Small async-action state machine shared by all role consoles. */
export function useRunner(refresh: () => void | Promise<void>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const run = useCallback(
    async (key: string, fn: () => Promise<Outcome>) => {
      setBusy(key);
      setOutcome(null);
      try {
        const o = await fn();
        setOutcome(o);
        await refresh();
        return o;
      } catch (err) {
        setOutcome({
          tone: 'error',
          title: errorName(err),
          detail: describeError(err),
        });
        return null;
      } finally {
        setBusy(null);
      }
    },
    [refresh],
  );

  return { busy, outcome, setOutcome, run };
}
