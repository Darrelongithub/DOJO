import { openDB } from 'idb';
import type { IDBPDatabase } from 'idb';
import { attemptSchema } from '../contracts/attempt';
import type { Attempt } from '../contracts/attempt';

const NAME = 'dojo';
const TABLE = 'attempts';

/** Everything you have ever attempted. Kept in memory for the coach, written through to IndexedDB. */
export class AttemptStore {
  readonly list: Attempt[] = [];
  /** False when the browser refuses storage; training still works but will not be remembered. */
  saved = true;
  private db: IDBPDatabase | null = null;

  static async open(): Promise<AttemptStore> {
    const s = new AttemptStore();
    try {
      s.db = await openDB(NAME, 1, { upgrade: (db) => { db.createObjectStore(TABLE, { keyPath: 'id' }); } });
      const rows: unknown[] = await s.db.getAll(TABLE);
      for (const r of rows) { const p = attemptSchema.safeParse(r); if (p.success) s.list.push(p.data); }
      s.list.sort((a, b) => a.at - b.at);
    } catch { s.saved = false; }
    return s;
  }

  async add(a: Attempt): Promise<void> {
    this.list.push(a);
    try { if (this.db) await this.db.put(TABLE, a); } catch { this.saved = false; }
  }

  /** Adds attempts from a backup, skipping broken rows and ones already here. */
  async merge(rows: unknown): Promise<{ added: number; skipped: number }> {
    const have = new Set(this.list.map((a) => a.id));
    const fresh: Attempt[] = [];
    let skipped = 0;
    for (const r of Array.isArray(rows) ? rows : []) {
      const p = attemptSchema.safeParse(r);
      if (p.success && !have.has(p.data.id)) { have.add(p.data.id); fresh.push(p.data); } else skipped++;
    }
    for (const a of fresh) this.list.push(a);
    this.list.sort((a, b) => a.at - b.at);
    try {
      if (this.db) {
        const tx = this.db.transaction(TABLE, 'readwrite');
        await Promise.all([...fresh.map((a) => tx.store.put(a)), tx.done]);
      }
    } catch { this.saved = false; }
    return { added: fresh.length, skipped };
  }
}
