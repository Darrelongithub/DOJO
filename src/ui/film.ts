import type { ClipRequest } from '../contracts/api';
import { base64 } from './ai';

export const MAX_CLIP_S = 20;
const LONG_SIDE = 768;

const once = (el: HTMLVideoElement, ok: string, ms = 8000): Promise<void> => new Promise((yes, no) => {
  const timer = setTimeout(() => { done(false); }, ms);
  const good = (): void => { done(true); }; const bad = (): void => { done(false); };
  const done = (v: boolean): void => { clearTimeout(timer); el.removeEventListener(ok, good); el.removeEventListener('error', bad); if (v) yes(); else no(new Error('Chrome cannot play that video.')); };
  el.addEventListener(ok, good); el.addEventListener('error', bad);
});

export async function openVideo(file: Blob): Promise<HTMLVideoElement> {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  const ready = once(v, 'loadeddata');
  v.src = URL.createObjectURL(file);
  await ready;
  if (!Number.isFinite(v.duration)) { const s = once(v, 'seeked'); v.currentTime = 1e7; await s.catch(() => undefined); }
  return v;
}
/** Cuts still frames out of the chosen seconds. Sound and everything outside them stay on this laptop. */
export async function cutFrames(v: HTMLVideoElement, fromS: number, lengthS: number, fps: number, progress: (done: number) => void): Promise<ClipRequest['frames']> {
  const k = Math.min(1, LONG_SIDE / Math.max(v.videoWidth, v.videoHeight, 1));
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(v.videoWidth * k)); c.height = Math.max(2, Math.round(v.videoHeight * k));
  const g = c.getContext('2d');
  if (!g) throw new Error('Canvas is not available');
  const out: ClipRequest['frames'] = [];
  const n = Math.max(1, Math.floor(lengthS * fps));
  v.pause();
  for (let i = 0; i < n; i++) {
    const atS = i / fps;
    const target = Math.min(fromS + atS, Math.max(0, v.duration - 0.01));
    if (Math.abs(v.currentTime - target) > 0.001) { const s = once(v, 'seeked'); v.currentTime = target; await s; }
    g.drawImage(v, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((ok) => { c.toBlob(ok, 'image/jpeg', 0.72); });
    if (b) out.push({ atS: Math.round(atS * 100) / 100, jpeg: await base64(b) });
    progress((i + 1) / n);
  }
  return out;
}
