import { expect, it } from 'vitest';
import { CLASSIC } from '../src/config/controls-classic';
import { acceptReply } from '../src/contracts/ai';
import type { AiRequest } from '../src/contracts/ai';
import { presetSchema } from '../src/contracts/input';

it('the built-in preset is valid and has no clashing inputs', () => {
  expect(presetSchema.safeParse(CLASSIC).success).toBe(true);
  const keys = CLASSIC.actions.map((a) => `${a.context} ${JSON.stringify(a.binding)}`);
  expect(new Set(keys).size).toBe(keys.length);
});

it('only accepts AI claims backed by numbers we sent', () => {
  const req: AiRequest = { v: 1, job: 'debrief', question: null, stats: { finesseMedianMs: 612 }, profile: '', drillIds: ['finesse-1'] };
  const reply = (value: number, id: string, key = 'finesseMedianMs'): unknown => ({
    v: 1, notEnoughData: false, message: 'Slow.',
    priorities: [{ claim: 'Finesse is slow', evidence: [{ type: 'stat', key, value }], drill: { type: 'catalogue', id } }],
  });
  expect(acceptReply(reply(612, 'finesse-1'), req)).not.toBeNull();
  expect(acceptReply(reply(300, 'finesse-1'), req)).toBeNull();
  expect(acceptReply(reply(612, 'made-up'), req)).toBeNull();
  expect(acceptReply(reply(612, 'finesse-1', 'toString'), req)).toBeNull();
  expect(acceptReply('{', req)).toBeNull();
});
