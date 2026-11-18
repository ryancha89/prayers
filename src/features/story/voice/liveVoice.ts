import { devlog } from '../../../shared/devlog';
import type { Lang } from '../../../shared/i18n';
import type { LiveClip } from '../api/catLiveApi';
import { narrationUrl } from '../../journey/api/journeyApi';

/**
 * The cat's voice in a LIVE talk: a queue, not a single line.
 *
 * `storyVoice.speak` plays one line and resolves — right for a visual novel where the player taps
 * to continue. A spoken conversation arrives in pieces: the server streams sentence one with its
 * clip while sentence two is still being written, so the pieces must line up and play back to back
 * with no gap, and the whole queue must stop dead the moment the player speaks (barge-in).
 *
 *   push(clip | text)   queue a sentence; it plays as soon as the one before it ends
 *   stop()              silence, now, and forget the rest — the player interrupted
 *   level()             0..1 loudness of what is playing, for the cat's mouth
 *   idle()              nothing playing and nothing queued: the mic may open again
 */

let SoundModule: any = null;
try {
  const mod = require('react-native-sound');
  SoundModule = mod?.default ?? mod;
} catch {
  SoundModule = null;
}

export const VOICE_PRESET = 'cheese';

interface Item {
  clip?: LiveClip | null;
  text: string;
  lang: Lang;
}

let queue: Item[] = [];
let playing: { sound: any; item: Item; startedAt: number } | null = null;
/** Bumped by every stop(): anything in flight from before is dropped on arrival. */
let generation = 0;
let draining = false;
/** Resolves whatever playOne is awaiting (a load or a playback) when stop() cuts it short. */
let cancelCurrent: (() => void) | null = null;
let onEmpty: (() => void) | null = null;
let onLine: ((text: string, clip?: LiveClip | null) => void) | null = null;

export function available(): boolean {
  return !!SoundModule;
}

/** `onSpeak` fires as each sentence STARTS being spoken — what the bubble shows, and (with the
 *  clip) what the 3D cat's mouth runs on: Unity never hears the audio, so it is sent the clip's
 *  envelope at the moment playback starts. The clip is undefined when there was nothing to hear. */
export function configure(handlers: {
  onEmpty?: () => void;
  onSpeak?: (text: string, clip?: LiveClip | null) => void;
}): void {
  onEmpty = handlers.onEmpty ?? null;
  onLine = handlers.onSpeak ?? null;
}

export function push(text: string, lang: Lang, clip?: LiveClip | null): void {
  if (!text.trim()) return;
  queue.push({ clip, text, lang });
  void drain();
}

export function stop(): void {
  generation++;
  queue = [];
  const was = playing;
  playing = null;
  // ⚠️ react-native-sound does NOT call the `play` completion callback when a sound is stopped or
  // released, so whoever is awaiting it would wait for ever — and `drain` would stay `draining`,
  // which makes every later sentence queue behind a turn that already ended. One barge-in used to
  // silence the cat permanently: he reached "speaking" and nothing was ever heard or shown again.
  const waiting = cancelCurrent;
  cancelCurrent = null;
  if (was) {
    try {
      was.sound.stop?.();
      was.sound.release?.();
    } catch {
      // already gone
    }
  }
  waiting?.();
}

export function speaking(): boolean {
  return playing != null;
}

export function idle(): boolean {
  return !playing && queue.length === 0;
}

/** What the cat is saying right now (for the bubble), or null. */
export function current(): string | null {
  return playing?.item.text ?? null;
}

/** 0..1 loudness of the line being spoken; 0 when silent or unknown. */
export function level(): number {
  if (!playing) return 0;
  const env = playing.item.clip?.envelope;
  if (!env?.levels?.length) return 0.5;
  const i = Math.floor(((Date.now() - playing.startedAt) / 1000) * env.fps);
  return i >= 0 && i < env.levels.length ? Math.min(1, env.levels[i] / 60) : 0;
}

async function drain(): Promise<void> {
  if (draining || playing) return;
  draining = true;
  try {
    while (queue.length) {
      const gen = generation;
      const item = queue.shift()!;
      const ok = await playOne(item, gen);
      if (gen !== generation) return; // interrupted: the rest of the queue is gone with it
      if (!ok) onLine?.(item.text); // nothing to hear — show the line anyway, with no envelope
    }
  } finally {
    draining = false;
    if (idle()) onEmpty?.();
  }
}

/** A resolver that can be called twice — by the player and by stop() — and only counts once. */
function once<T>(resolve: (v: T) => void): (v: T) => void {
  let done = false;
  return v => {
    if (done) return;
    done = true;
    resolve(v);
  };
}

async function playOne(item: Item, gen: number): Promise<boolean> {
  if (!SoundModule) return false;
  let url = item.clip?.url;
  if (!url) {
    // The server streamed text only (voice: false, or synthesis failed mid-turn): make the clip
    // the ordinary way rather than losing his voice for that sentence.
    const made = await narrationUrl(item.text, VOICE_PRESET, item.lang);
    if (gen !== generation) return false;
    url = made?.url;
    if (made) item.clip = { url: made.url, duration: made.duration, envelope: made.envelope ?? null };
  }
  if (!url) return false;

  const sound: any = await new Promise(resolve => {
    const settle = once(resolve);
    cancelCurrent = () => settle(null);
    const s = new SoundModule(url, '', (err: unknown) => settle(err ? null : s));
  });
  cancelCurrent = null;
  if (!sound || gen !== generation) {
    sound?.release?.();
    return false;
  }
  playing = { sound, item, startedAt: Date.now() };
  onLine?.(item.text, item.clip);
  const finished = await new Promise<boolean>(resolve => {
    const settle = once(resolve);
    cancelCurrent = () => settle(false);
    sound.play((ok: boolean) => {
      if (!ok) devlog('[cat] live voice playback failed');
      settle(ok);
    });
  });
  cancelCurrent = null;
  if (playing?.sound === sound) {
    sound.release?.();
    playing = null;
  }
  return finished;
}
