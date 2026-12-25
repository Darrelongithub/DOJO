import { z } from 'zod';
import { presetSchema } from '../contracts/input';
import type { ControlPreset } from '../contracts/input';
import { mappingSchema } from '../input/mapping';
import { CLASSIC } from './controls-classic';

const KEY = 'dojo.settings';

// Each field falls back on its own, so one corrupt value does not wipe the rest.
const settingsSchema = z.object({
  deadzone: z.number().min(0).max(0.4).catch(0.12),
  /** Response target for a plain button; harder inputs get extra time on top. */
  targetMs: z.number().min(300).max(1500).catch(700),
  rumble: z.boolean().catch(true),
  /** Above for clarity, side to look like the real game. */
  camera: z.enum(['above', 'side']).catch('side'),
  presetId: z.string().catch(CLASSIC.id),
  customPresets: z.array(presetSchema).catch([]),
  /** Remaps by the pad's browser id. */
  mappings: z.record(z.string(), mappingSchema).catch({}),
  checked: z.array(z.string()).catch([]),
  /** Cleaned by cleanTuning when used. */
  tuning: z.record(z.string(), z.number()).catch({}),
});
export type Settings = z.infer<typeof settingsSchema>;

export function parseSettings(text: string | null): Settings {
  let raw: unknown = {};
  try { raw = JSON.parse(text ?? '{}'); } catch { /* corrupt save: start from defaults */ }
  return settingsSchema.catch(() => settingsSchema.parse({})).parse(raw);
}

export class SettingsStore {
  value: Settings;
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>) {
    let text: string | null = null;
    try { text = storage.getItem(KEY); } catch { /* storage blocked: run on defaults */ }
    this.value = parseSettings(text);
  }

  /** False means the change works for now but will not survive a refresh. */
  update(change: Partial<Settings>): boolean {
    this.value = { ...this.value, ...change };
    try { this.storage.setItem(KEY, JSON.stringify(this.value)); return true; } catch { return false; }
  }

  get presets(): ControlPreset[] { return [CLASSIC, ...this.value.customPresets]; }
  get preset(): ControlPreset { return this.presets.find((p) => p.id === this.value.presetId) ?? CLASSIC; }

  importPreset(text: string): { ok: true; preset: ControlPreset } | { ok: false; error: string } {
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return { ok: false, error: 'That file is not valid JSON.' }; }
    const p = presetSchema.safeParse(raw);
    if (!p.success) {
      const i = p.error.issues[0];
      return { ok: false, error: `${i?.path.join('.') || 'file'}: ${i?.message ?? 'invalid'}` };
    }
    if (p.data.id === CLASSIC.id) return { ok: false, error: `Change "id" first. "${CLASSIC.id}" is the built-in preset.` };
    this.update({ customPresets: [...this.value.customPresets.filter((x) => x.id !== p.data.id), p.data], presetId: p.data.id });
    return { ok: true, preset: p.data };
  }
}
