/**
 * The coach as the UI sees it.
 *
 * Two layers, deliberately ordered: the rule coach always runs locally and always has an answer, then
 * the local server is asked whether it can add anything. If the server is off, has no key, is rate
 * limited, or returns something that does not match the contract, the rule coach's answer stands and
 * the screen says which one you are reading. Nothing here can pretend to be evidence it does not have.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoachReply, CoachRequest } from '../core/contracts/index.ts';
import { zCoachReply } from '../core/contracts/index.ts';

export type CoachSource = 'rule' | 'groq' | 'gemini' | 'offline';

export interface CoachState {
  reply: CoachReply | null;
  source: CoachSource;
  loading: boolean;
  /** Why the server did not answer, in words the player can act on. */
  note: string | null;
  ask: (req: CoachRequest) => Promise<void>;
}

export function useCoach(): CoachState {
  const [reply, setReply] = useState<CoachReply | null>(null);
  const [source, setSource] = useState<CoachSource>('rule');
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );

  const ask = useCallback(async (req: CoachRequest) => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setLoading(true);
    setNote(null);
    try {
      const res = await fetch('/api/coach', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(req),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`server said ${res.status}`);
      const parsed = zCoachReply.safeParse(await res.json());
      if (!parsed.success) throw new Error('reply did not match the contract');
      setReply(parsed.data);
      setSource(parsed.data.meta?.provider ?? 'rule');
      if (parsed.data.meta?.provider === 'rule') {
        setNote('No key found, so this is the rule coach: it reads your reps and cites them. It is not guessing.');
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      // The server is optional. Say so plainly instead of failing the screen.
      setSource('offline');
      setNote('The coach server is not running. The rules-only coach still works, and your reps are still saved.');
    } finally {
      setLoading(false);
    }
  }, []);

  return { reply, source, loading, note, ask };
}
