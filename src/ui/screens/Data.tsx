/**
 * Your data. Export, import, and what is stored where.
 *
 * The brief requires an offline-first save the player owns, and requires honesty about what leaves the
 * machine. This screen is the whole story: loops and progress live in localStorage, the attempt log in
 * IndexedDB, the export is a JSON file, and nothing is uploaded anywhere. There is no "sync" button
 * because there is no server to sync to.
 */

import { useEffect, useRef, useState } from 'react';
import { applySave, buildSave, readSave, recentAttempts, saveAvailable, saveDoc, saveFilename, type DocBundle } from '../../core/storage/save.ts';
import { loadLoops, blankMap } from '../useSkillLoop.ts';
import { loadSettings, loadTuning } from '../store.ts';

export function DataScreen(): React.JSX.Element {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [attemptCount, setAttemptCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void saveAvailable().then(setAvailable);
    void recentAttempts(50_000).then((rows) => setAttemptCount(rows.length));
  }, []);

  const currentDoc = (): DocBundle => ({
    version: 1,
    exportedAt: Date.now(),
    tuning: loadTuning(),
    settings: loadSettings(),
    loops: loadLoops(),
    profile: null,
    journal: [],
  });

  const doExport = async (): Promise<void> => {
    setBusy(true);
    try {
      const built = await buildSave(currentDoc());
      if (!built.ok) {
        setStatus({ ok: false, text: built.reason });
        return;
      }
      const blob = new Blob([JSON.stringify(built.file, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = saveFilename();
      a.click();
      URL.revokeObjectURL(url);
      setStatus({ ok: true, text: `Exported ${built.file.attempts.length} attempts and ${Object.keys(built.file.tuning).length} tuning values.` });
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (file: File): Promise<void> => {
    setBusy(true);
    try {
      const text = await file.text();
      const read = readSave(text);
      if (!read.ok) {
        setStatus({ ok: false, text: read.reason });
        return;
      }
      await applySave(read.file);
      // Loops are small enough to keep in localStorage; write them back so the screens see them.
      const loops = { ...blankMap(), ...loadLoops() };
      await saveDoc({ ...currentDoc(), loops });
      setStatus({ ok: true, text: `Imported ${read.file.attempts.length} attempts. Reload to see the restored progress.` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen screen-pad" style={{ gap: 20 }}>
      <div>
        <h1 className="h-screen">Your data</h1>
        <p className="body muted" style={{ maxWidth: 720 }}>
          Progress is stored in this browser, not in an account. Export a file when you want a backup; import one on
          another machine. Nothing is uploaded, and the AI coach only ever sees the small summary you can read on
          the Coach screen.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 44 }}>
        <div className="col" style={{ gap: 14 }}>
          <h2 className="h-section">Backup</h2>
          <button className="action" onClick={() => void doExport()} disabled={busy}>
            Export a save file
          </button>
          <button className="action" onClick={() => fileRef.current?.click()} disabled={busy}>
            Import a save file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void doImport(f);
              e.target.value = '';
            }}
          />
          {status && (
            <div className="note" style={{ borderTopColor: status.ok ? 'var(--good)' : 'var(--bad)' }}>
              <span className="body" style={{ color: status.ok ? 'var(--good)' : 'var(--bad)' }}>
                {status.text}
              </span>
            </div>
          )}
        </div>

        <div className="col" style={{ gap: 12 }}>
          <h2 className="h-section">What is stored where</h2>
          <table className="grid-table" style={{ fontSize: 16 }}>
            <tbody>
              <tr>
                <td style={{ width: 200 }}>Skill loops and progress</td>
                <td>localStorage, this browser</td>
              </tr>
              <tr>
                <td>Tuning and settings</td>
                <td>localStorage</td>
              </tr>
              <tr>
                <td>Attempt log</td>
                <td>
                  IndexedDB ·{' '}
                  {available === null ? 'checking' : available ? `${attemptCount ?? '…'} rows` : 'unavailable in this window'}
                </td>
              </tr>
              <tr>
                <td>Coach</td>
                <td>Local server at 127.0.0.1:8787. With no key it answers from rules on your machine.</td>
              </tr>
            </tbody>
          </table>
          <span className="tiny">
            A private window can block IndexedDB. Drills still work; the attempt log will not survive the window.
          </span>
        </div>
      </div>
    </div>
  );
}
