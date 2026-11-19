import { apiBase } from '../../../shared/config/api';
import { devlog } from '../../../shared/devlog';
import type { Lang } from '../../../shared/i18n';
import { apiHeaders } from '../../auth/api/headers';
import { invalidateGameToken } from '../../auth/store/authStore';
import { noteLiveTalkMissing, noteLiveTalkWorks } from '../liveTalkSupport';
import type { Mood, StoryIntent, StoryStage } from '../types';

/**
 * The cat's LIVE turn — POST /api/v1/prayers/cat_chat/live (Prayers::CatLiveTurn), read as it is
 * written instead of waited for.
 *
 * The server streams one `data:` line per event. The point is the first one: a `say` event arrives
 * as soon as the model has written that sentence, so the cat starts being read while he is still
 * being written. The ordinary turn (`storyApi.storyTurn`) waits for the whole JSON and then for the
 * audio — around a second and a half longer before a word is heard, which is the difference
 * between a conversation and a form submission.
 *
 * WORDS AND AUDIO ARE TWO EVENTS (19-11). The server used to synthesise a sentence before handing
 * it over, so its text waited on its own voice — 1.1–1.4 s measured, per sentence. Now `say`
 * carries `clip_pending` and the audio follows as a `clip` event under the same `index`; a `clip`
 * with a null clip, or `clip_pending: false`, means none is coming. `liveVoice` holds the queue
 * slot in the meantime, so the sentences are still spoken in order.
 *
 * Why XHR and not fetch: React Native's fetch has no streaming body. XHR hands over `responseText`
 * as it grows (readyState 3), which is exactly what an event stream needs and what every RN SSE
 * library does underneath.
 *
 * `stage` present → the story's free talk, and `meta.intent` may branch the chapter. Absent → free
 * chat, where nothing branches.
 */

export interface LiveClip {
  url: string;
  duration: number;
  envelope?: { fps: number; levels: number[] } | null;
}

export type LiveEvent =
  /** The words of one sentence. `clipPending`: its audio is being made and arrives as `clip`. */
  | { kind: 'action'; text: string }
  | { kind: 'say'; index: number; text: string; clip?: LiveClip | null; clipPending?: boolean }
  /** The audio of sentence `index`, after its words. A null clip means it could not be made. */
  | { kind: 'clip'; index: number; clip: LiveClip | null }
  | { kind: 'meta'; intent: StoryIntent; name: string | null; mood: Mood; suggestions: string[] }
  | { kind: 'done' }
  | { kind: 'error'; error: string };

/** `unsupported`: the server has no `cat_chat/live` route at all — see liveTalkSupport. */
export type LiveError = 'offline' | 'limit' | 'failed' | 'unsupported';

export interface LiveRequest {
  message: string;
  history: { role: string; text: string }[];
  catName: string | null;
  lang: Lang;
  /** Only for the story's free talk; left out, it is free chat. */
  stage?: StoryStage | null;
  story?: string;
  /** false: text only, the caller makes its own audio. */
  voice?: boolean;
}

const INTENTS: StoryIntent[] = ['none', 'stay', 'refuse', 'invite', 'name'];
const MOODS: Mood[] = ['idle', 'smug', 'unimpressed', 'curious', 'quiet', 'pleased'];

/** One `data:` line → an event, or null if it is not one we know. */
export function parseEvent(line: string): LiveEvent | null {
  let raw: any;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  switch (raw.kind) {
    case 'action':
      return typeof raw.text === 'string' && raw.text.trim()
        ? { kind: 'action', text: raw.text.trim() }
        : null;
    case 'say': {
      const text = typeof raw.text === 'string' ? raw.text.trim() : '';
      if (!text) return null;
      const c = raw.clip;
      const clip: LiveClip | null = c && typeof c.url === 'string'
        ? { url: c.url, duration: Number(c.duration) || 0, envelope: c.envelope ?? null }
        : null;
      return {
        kind: 'say', index: Number(raw.index) || 0, text, clip,
        // A server that still sends the clip inline (or sends no audio at all) promises nothing.
        clipPending: clip == null && raw.clip_pending === true,
      };
    }
    case 'clip': {
      const c = raw.clip;
      return {
        kind: 'clip',
        index: Number(raw.index) || 0,
        clip: c && typeof c.url === 'string'
          ? { url: c.url, duration: Number(c.duration) || 0, envelope: c.envelope ?? null }
          : null,
      };
    }
    case 'meta':
      return {
        kind: 'meta',
        intent: INTENTS.includes(raw.intent) ? raw.intent : 'none',
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null,
        mood: MOODS.includes(raw.mood) ? raw.mood : 'idle',
        suggestions: Array.isArray(raw.suggestions)
          ? raw.suggestions.filter((s: unknown) => typeof s === 'string' && s).slice(0, 3)
          : [],
      };
    case 'done':
      return { kind: 'done' };
    case 'error':
      return { kind: 'error', error: String(raw.error ?? 'failed') };
    default:
      return null;
  }
}

/**
 * Reads whatever has arrived so far and hands over every COMPLETE event in it. Returns where to
 * carry on from, because the last line in the buffer is usually half an event.
 */
export function drain(buffer: string, from: number, onEvent: (e: LiveEvent) => void): number {
  let cursor = from;
  for (;;) {
    const br = buffer.indexOf('\n', cursor);
    if (br < 0) return cursor;
    const line = buffer.slice(cursor, br).trim();
    cursor = br + 1;
    if (!line.startsWith('data:')) continue;
    const event = parseEvent(line.slice(5).trim());
    if (event) onEvent(event);
  }
}

export interface LiveTurn {
  /** Resolves when the turn is over; the error, if the turn never started. */
  done: Promise<LiveError | null>;
  /** Hangs up: the player interrupted, or left the screen. */
  cancel(): void;
}

/** Starts a live turn. `onEvent` fires as each piece of the cat's answer arrives. */
export function liveTurn(req: LiveRequest, onEvent: (e: LiveEvent) => void): LiveTurn {
  let xhr: XMLHttpRequest | null = null;
  let cancelled = false;
  const done = (async (): Promise<LiveError | null> => {
    let headers = await apiHeaders();
    if (!headers) return 'offline';
    let result = await send(headers);
    // The same one retry authedFetch does: a game token the server has forgotten is a 401, and a
    // fresh one usually works. (Only worth it before anything was streamed.)
    if (result === 401 && headers['Game-Token'] && !cancelled) {
      invalidateGameToken();
      const fresh = await apiHeaders();
      if (fresh && fresh['Game-Token'] !== headers['Game-Token']) {
        headers = fresh;
        result = await send(fresh);
      }
    }
    if (result === null) {
      noteLiveTalkWorks();
      return null;
    }
    if (result === 429) return 'limit';
    if (result === 0) return 'offline';
    // 404/501 is not a turn that went wrong, it is a SERVER THAT DOES NOT HAVE THIS FEATURE —
    // production is one of those. Told apart here so the app can stop offering it rather than
    // show "something went wrong" to a player who would keep trying.
    if (result === 404 || result === 501) {
      noteLiveTalkMissing();
      return 'unsupported';
    }
    return 'failed';
  })();

  /** @returns null when the stream ran, else the HTTP status (0 = never connected). */
  function send(headers: Record<string, string>): Promise<number | null> {
    return new Promise(resolve => {
      if (cancelled) {
        resolve(null);
        return;
      }
      const r = new XMLHttpRequest();
      xhr = r;
      let cursor = 0;
      let streamed = false;
      r.open('POST', `${apiBase()}/api/v1/prayers/cat_chat/live`);
      Object.entries(headers).forEach(([k, v]) => r.setRequestHeader(k, v));
      r.setRequestHeader('Accept', 'text/event-stream');
      r.onreadystatechange = () => {
        // 3 = LOADING: the body so far is in responseText and grows with every chunk.
        if (r.readyState < 3 || r.status !== 200) return;
        cursor = drain(r.responseText, cursor, e => {
          streamed = true;
          if (!cancelled) onEvent(e);
        });
        if (r.readyState === 4) resolve(null);
      };
      r.onerror = () => resolve(streamed ? null : 0);
      r.ontimeout = () => resolve(streamed ? null : 0);
      r.onabort = () => resolve(null);
      r.onload = () => {
        if (r.status === 200) {
          drain(r.responseText, cursor, e => !cancelled && onEvent(e));
          resolve(null);
        } else {
          devlog(`[cat] live turn refused: HTTP ${r.status}`);
          resolve(r.status);
        }
      };
      r.timeout = 45000;
      r.send(JSON.stringify({
        message: req.message,
        history: req.history,
        cat_name: req.catName ?? undefined,
        lang: req.lang,
        stage: req.stage ?? undefined,
        story: req.story ?? 'cheese',
        voice: req.voice === false ? false : undefined,
      }));
    });
  }

  return {
    done,
    cancel() {
      cancelled = true;
      try {
        xhr?.abort();
      } catch {
        // already finished
      }
    },
  };
}

export interface TalkSummary {
  note: string[];
  topics: string[];
  mood: Mood;
  turns: number;
  seconds: number;
}

/**
 * The card at the end of a talk — POST prayers/cat_chat/summary (Prayers::CatChatSummary): two or
 * three lines in the cat's own voice about what was talked about. Not a score; see the service.
 * Null means "no card" (too short a talk, no model, no network) and the screen simply closes.
 */
export async function talkSummary(req: {
  history: { role: string; text: string }[];
  catName: string | null;
  lang: Lang;
  seconds: number;
}): Promise<TalkSummary | null> {
  try {
    const headers = await apiHeaders();
    if (!headers) return null;
    const res = await fetch(`${apiBase()}/api/v1/prayers/cat_chat/summary`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        history: req.history,
        cat_name: req.catName ?? undefined,
        lang: req.lang,
        seconds: Math.round(req.seconds),
      }),
    });
    const b = await res.json().catch(() => null);
    if (!res.ok || !b?.success || !Array.isArray(b.note) || !b.note.length) {
      devlog(`[cat] summary refused: HTTP ${res.status} ${b?.error ?? ''}`);
      return null;
    }
    return {
      note: b.note.filter((l: unknown) => typeof l === 'string' && l).slice(0, 3),
      topics: Array.isArray(b.topics) ? b.topics.filter((t: unknown) => typeof t === 'string' && t).slice(0, 4) : [],
      mood: MOODS.includes(b.mood) ? b.mood : 'idle',
      turns: Number(b.turns) || 0,
      seconds: Number(b.seconds) || 0,
    };
  } catch (e) {
    devlog(`[cat] summary failed: ${String(e)}`);
    return null;
  }
}
