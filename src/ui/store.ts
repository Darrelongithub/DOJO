/**
 * Client-side store: tuning + settings, persisted in localStorage and shared with the sim.
 * IndexedDB (attempts) lands in phase 3; this is the small, synchronous part that the render loop
 * must read every frame, so it cannot be async.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_TUNING,
  TUNING_SPECS,
  sanitiseTuning,
  type TuningKey,
  type TuningValues,
} from '../core/contracts/index.ts';
import { DEFAULT_SETTINGS, zSettings, type Settings } from '../core/contracts/index.ts';

const TUNING_KEY = 'dojo.tuning.v1';
const SETTINGS_KEY = 'dojo.settings.v1';

const storage = (): Storage | null => {
  try {
    if (typeof globalThis.localStorage === 'undefined') return null;
    return globalThis.localStorage;
  } catch {
    return null; // blocked by privacy settings
  }
};

function read(key: string): unknown {
  try {
    const raw = storage()?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or private mode: keep running in memory. Nothing here is worth crashing over.
  }
}

export function loadTuning(): TuningValues {
  return sanitiseTuning(read(TUNING_KEY));
}

export function loadSettings(): Settings {
  const parsed = zSettings.safeParse(read(SETTINGS_KEY) ?? {});
  return parsed.success ? parsed.data : { ...DEFAULT_SETTINGS };
}

/** The live tuning values, read per frame by the sim. Mutated in place by the panel. */
export const tuningRef: { current: TuningValues } = { current: loadTuning() };

export function setTuning(key: TuningKey, value: number): void {
  const spec = TUNING_SPECS.find((s) => s.key === key);
  if (!spec) return;
  const clamped = Math.min(spec.max, Math.max(spec.min, value));
  tuningRef.current = { ...tuningRef.current, [key]: clamped };
  write(TUNING_KEY, tuningRef.current);
}

export function resetTuning(): void {
  tuningRef.current = { ...DEFAULT_TUNING };
  write(TUNING_KEY, tuningRef.current);
}

export function useTuning(): [TuningValues, (k: TuningKey, v: number) => void, () => void] {
  const [values, setValues] = useState<TuningValues>(tuningRef.current);
  const set = useCallback((k: TuningKey, v: number) => {
    setTuning(k, v);
    setValues(tuningRef.current);
  }, []);
  const reset = useCallback(() => {
    resetTuning();
    setValues(tuningRef.current);
  }, []);
  return [values, set, reset];
}

export function saveSettings(next: Settings): void {
  write(SETTINGS_KEY, next);
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const patch = useCallback((p: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...p };
      saveSettings(next);
      return next;
    });
  }, []);
  return [settings, patch];
}

/** Rough response-time tracker: how long between a prompt appearing and the player acting. */
export class ReactionClock {
  private startedAt: number | null = null;
  private samples: number[] = [];

  arm(now: number): void {
    this.startedAt = now;
  }

  hit(now: number): number | null {
    if (this.startedAt === null) return null;
    const ms = now - this.startedAt;
    this.startedAt = null;
    this.samples.push(ms);
    if (this.samples.length > 20) this.samples.shift();
    return ms;
  }

  get last(): number | null {
    return this.samples.length ? (this.samples[this.samples.length - 1] ?? null) : null;
  }

  get median(): number | null {
    if (this.samples.length === 0) return null;
    const s = [...this.samples].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)] ?? null;
  }

  get count(): number {
    return this.samples.length;
  }

  clear(): void {
    this.samples = [];
    this.startedAt = null;
  }
}

/** Keep the document title honest about which build is running. */
export function usePhaseTitle(phase: string): void {
  useEffect(() => {
    document.title = `DOJO — ${phase}`;
  }, [phase]);
}
