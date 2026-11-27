import { describe, expect, it } from 'vitest';
import { SAVE_VERSION } from '../src/core/contracts/index.ts';
import { buildSave, readSave, saveFilename, applySave, type DocBundle } from '../src/core/storage/save.ts';
import { DEFAULT_TUNING, DEFAULT_SETTINGS } from '../src/core/contracts/index.ts';

/**
 * Save files are the player's data. These tests are about never destroying it: a corrupt file is
 * refused with a reason, a newer file is refused rather than down-converted, and an export always
 * passes the contract it will be imported against.
 */

const doc: DocBundle = {
  version: SAVE_VERSION,
  exportedAt: 0,
  tuning: DEFAULT_TUNING,
  settings: DEFAULT_SETTINGS,
  loops: {},
  profile: null,
  journal: [
    {
      id: 'j1',
      at: 1,
      opponent: 'Test',
      difficulty: 'professional',
      goalsFor: 2,
      goalsAgainst: 1,
    },
  ],
};

describe('save files', () => {
  it('refuses nonsense with a sentence, not an exception', () => {
    const r = readSave('not json at all');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('not JSON');
  });

  it('refuses a JSON file that is not a save', () => {
    const r = readSave(JSON.stringify({ hello: 'world' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('does not look like a DOJO save');
  });

  it('refuses a save from a newer build instead of dropping fields', () => {
    const r = readSave(JSON.stringify({ ...doc, version: SAVE_VERSION + 1, tuning: {}, settings: {}, attempts: [], journal: [] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('newer build');
  });

  it('round-trips its own export', async () => {
    const built = await buildSave(doc);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const back = readSave(JSON.stringify(built.file));
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.file.journal[0]?.opponent).toBe('Test');
  });

  it('names files so a human can sort them', () => {
    expect(saveFilename(new Date(2026, 10, 27, 14, 5))).toBe('dojo-2026-11-27-1405.json');
  });

  it('applies an imported save without throwing when there is no IndexedDB', async () => {
    // vitest runs in node: there is no indexedDB. The save layer must degrade, not crash.
    const applied = await applySave({ ...doc, attempts: [] });
    expect(applied.version).toBe(SAVE_VERSION);
  });
});
