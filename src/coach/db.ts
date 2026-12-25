import { openDB } from 'idb';
import type { IDBPDatabase } from 'idb';

export const REPS = 'attempts';
export const DOCS = 'docs';
let shared: Promise<IDBPDatabase> | null = null;

/** One database for everything. Version 1 had reps only; older saves are kept as they are. */
export function database(): Promise<IDBPDatabase> {
  shared ??= openDB('dojo', 2, {
    upgrade: (db, from) => { if (from < 1) db.createObjectStore(REPS, { keyPath: 'id' }); if (from < 2) db.createObjectStore(DOCS); },
    // Another tab wants to upgrade or delete: step aside instead of blocking it.
    blocking: (_c, _b, e) => { (e.target as IDBDatabase).close(); },
    terminated: () => { shared = null; },
  });
  shared.catch(() => { shared = null; });
  return shared;
}
export function forgetDatabase(): void { shared = null; }
