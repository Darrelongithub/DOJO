/**
 * Offline-first storage.
 *
 * The brief's rules that shape this file:
 *  - everything works with no network, so the primary store is IndexedDB in the browser;
 *  - a save is a file the player owns, so export and import are first-class, versioned, and never
 *    silently mangle an old export;
 *  - a corrupt save must not break the app: parsing is total, and a bad file is refused with a reason.
 *
 * Attempts are the bulk (up to 50k), so they live in their own object store and are read in pages.
 * Tuning, settings, loops, profile and the match journal are small and are kept as one document.
 */

import { SAVE_VERSION, zSave, type SaveFile } from '../contracts/index.ts';
import type { SkillsLoopMap } from '../contracts/index.ts';
import type { Settings } from '../contracts/index.ts';
import type { TuningValues } from '../contracts/index.ts';

const DB_NAME = 'dojo';
const DB_VERSION = 1;
const STORE_DOCS = 'docs';
const STORE_ATTEMPTS = 'attempts';

export interface AttemptRow {
  id: string;
  drillId: string;
  at: number;
  session: string;
  requested: string;
  recognised: string;
  responseMs: number | null;
  score: number;
  success: boolean;
  metrics: Record<string, number>;
  inputs: string[];
  kick?: string;
  notes?: string;
}

/** Everything that is not an attempt. One record, so a partial write cannot split the save. */
export interface DocBundle {
  version: number;
  exportedAt: number;
  tuning: TuningValues;
  settings: Settings;
  loops: SkillsLoopMap;
  profile: Record<string, unknown> | null;
  journal: SaveFile['journal'];
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DOCS)) db.createObjectStore(STORE_DOCS);
      if (!db.objectStoreNames.contains(STORE_ATTEMPTS)) {
        const store = db.createObjectStore(STORE_ATTEMPTS, { keyPath: 'id' });
        store.createIndex('at', 'at');
        store.createIndex('drillId', 'drillId');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

function tx<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const t = db.transaction(store, mode);
      const req = run(t.objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * The save is available or it is not. Callers get a boolean rather than an exception, because the app
 * has to keep working in a private window where IndexedDB throws on open.
 */
export async function saveAvailable(): Promise<boolean> {
  return (await openDb()) !== null;
}

export async function saveDoc(bundle: DocBundle): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  const ok = await tx(db, STORE_DOCS, 'readwrite', (s) => s.put(bundle, 'bundle'));
  return ok !== null;
}

export async function loadDoc(): Promise<DocBundle | null> {
  const db = await openDb();
  if (!db) return null;
  const raw = await tx<DocBundle>(db, STORE_DOCS, 'readonly', (s) => s.get('bundle') as IDBRequest<DocBundle>);
  if (!raw || typeof raw !== 'object') return null;
  return raw;
}

export async function addAttempts(rows: AttemptRow[]): Promise<boolean> {
  if (rows.length === 0) return true;
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const t = db.transaction(STORE_ATTEMPTS, 'readwrite');
      const store = t.objectStore(STORE_ATTEMPTS);
      for (const r of rows) store.put(r);
      t.oncomplete = () => resolve(true);
      t.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function recentAttempts(limit = 50): Promise<AttemptRow[]> {
  const db = await openDb();
  if (!db) return [];
  const all = await tx<AttemptRow[]>(db, STORE_ATTEMPTS, 'readonly', (s) => s.getAll() as IDBRequest<AttemptRow[]>);
  if (!all) return [];
  return all.sort((a, b) => b.at - a.at).slice(0, limit);
}

/**
 * Build an export file. Always validates the result against the contract before it is handed to the
 * player, so a broken save is caught here rather than in their hands.
 */
export async function buildSave(doc: DocBundle): Promise<{ ok: true; file: SaveFile } | { ok: false; reason: string }> {
  const attempts = await recentAttempts(50_000);
  const candidate = {
    version: SAVE_VERSION,
    exportedAt: Date.now(),
    tuning: doc.tuning as unknown as Record<string, number>,
    settings: doc.settings as unknown as Record<string, string | number | boolean>,
    attempts,
    profile: doc.profile,
    journal: doc.journal,
  };
  const parsed = zSave.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, reason: 'The save did not match its own contract. Nothing was written; this is a bug worth reporting.' };
  }
  return { ok: true, file: parsed.data };
}

/** Parse an imported file. Every failure has a sentence a player can understand. */
export function readSave(text: string): { ok: true; file: SaveFile } | { ok: false; reason: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'That file is not JSON. If it came from another app, it is not a DOJO save.' };
  }
  const parsed = zSave.safeParse(json);
  if (!parsed.success) {
    return { ok: false, reason: 'That file does not look like a DOJO save. Nothing was changed.' };
  }
  if (parsed.data.version > SAVE_VERSION) {
    return {
      ok: false,
      reason: `That save is from a newer build (version ${parsed.data.version}; this app reads ${SAVE_VERSION}). Update rather than risk losing it.`,
    };
  }
  return { ok: true, file: parsed.data };
}

/** Replace local state with an imported save. Returns the document to push into the stores. */
export async function applySave(file: SaveFile): Promise<DocBundle> {
  const doc: DocBundle = {
    version: SAVE_VERSION,
    exportedAt: file.exportedAt,
    tuning: file.tuning as unknown as TuningValues,
    settings: file.settings as unknown as Settings,
    loops: {},
    profile: file.profile ?? null,
    journal: file.journal,
  };
  await saveDoc(doc);
  await addAttempts(file.attempts as AttemptRow[]);
  return doc;
}

/** A filename a human can sort: dojo-2026-11-27-1420.json */
export function saveFilename(now = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `dojo-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`;
}
