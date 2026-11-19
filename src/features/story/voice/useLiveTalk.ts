import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lang } from '../../../shared/i18n';
import { devlog } from '../../../shared/devlog';
import type { LiveClip, LiveError, LiveEvent, LiveTurn } from '../api/catLiveApi';
import { liveTurn } from '../api/catLiveApi';
import * as liveVoice from './liveVoice';
import * as speech from './storySpeech';
import type { Mood, StoryIntent, StoryStage } from '../types';

/**
 * Hands-free talking with the cat — the loop behind both the story's free talk and the standalone
 * chat screen.
 *
 *   listening → (silence) → thinking → speaking → listening …
 *
 * What makes it a conversation rather than a form:
 *  - the mic opens itself again the moment he stops talking, so nothing is tapped between turns;
 *  - a line is sent when the player STOPS speaking (a short silence), not when they press send;
 *  - the first sentence is heard while the rest is still being written (catLiveApi streams them);
 *  - the player can cut him off: `interrupt()` silences him and opens the mic at once.
 *
 * BARGE-IN BY VOICE (`duplex`) keeps the mic open while he speaks, so simply talking interrupts
 * him. It needs the phone's echo cancellation, or he hears himself and answers his own sentences:
 * the native recogniser is asked for the voice-chat audio mode, which turns AEC on. Default off
 * until it has been measured on a real device — the tap always works.
 */

export type TalkState = 'off' | 'listening' | 'thinking' | 'speaking';

export interface TalkMeta {
  intent: StoryIntent;
  name: string | null;
  mood: Mood;
  suggestions: string[];
}

export interface LiveTalkOptions {
  lang: Lang;
  /** The story's free-talk stage, or null for free chat. Read fresh on every turn. */
  stage?: StoryStage | null;
  catName: string | null;
  /** The conversation so far, as the server wants it. Called once per turn. */
  getHistory: () => { role: string; text: string }[];
  /** The player's line, as it was understood. */
  onSaid: (text: string) => void;
  /** One of his sentences, as it starts being SPOKEN. `clip` is the audio being played, whose
   *  `envelope` is the only thing a 3D cat can lip-sync to — the audio itself never leaves RN. */
  onCatLine: (text: string, clip?: LiveClip | null) => void;
  /** One of his sentences, as it is WRITTEN — before its audio exists, so about a second earlier
   *  than `onCatLine` for the same words. The server sends the two separately (catLiveApi), and
   *  this is what makes an answer appear at the moment the model has one instead of at the moment
   *  it can be heard. It fires at most once per sentence, and `onCatLine` follows for the same
   *  `index` when the voice starts: a screen that shows the words here must not show them twice. */
  onEarlyLine?: (index: number, text: string) => void;
  /** His stage direction for this turn (at most one), before the first line. */
  onAction?: (text: string) => void;
  /** The end of a turn: what it meant, how he took it, what the player might say next. */
  onMeta?: (meta: TalkMeta) => void;
  onError?: (error: LiveError) => void;
  /** Keep the mic open while he talks (needs echo cancellation — see above). */
  duplex?: boolean;
  /** Stop listening after this long with nothing said at all. */
  idleMs?: number;
  /** A pause this long ends the player's line. */
  silenceMs?: number;
}

const SILENCE_MS = 1200;
const IDLE_MS = 9000;
/** Fewer words than this while he is speaking is taken as his own voice leaking in, not the player. */
const BARGE_IN_WORDS = 2;

export function useLiveTalk(opts: LiveTalkOptions) {
  const [state, setState] = useState<TalkState>('off');
  /** What the mic has heard so far this turn — shown live, so the player can see they are heard. */
  const [heard, setHeard] = useState('');

  const o = useRef(opts);
  o.current = opts;
  const active = useRef(false);
  const listening = useRef<speech.Listening | null>(null);
  const turn = useRef<LiveTurn | null>(null);
  const heardRef = useRef('');
  /**
   * Bumped by every stop: `speech.listen` is asynchronous, so a recogniser asked for before the
   * turn changed can arrive AFTER the mic was closed. Installing it then leaves a listener nobody
   * meant to open — and `listening.current` non-null blocks the next one for good (measured: the
   * second turn of a hands-free talk never reopened the mic).
   */
  const listenGen = useRef(0);
  const silence = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef<TalkState>('off');
  const setPhase = (s: TalkState) => {
    stateRef.current = s;
    setState(s);
  };

  const clearSilence = () => {
    if (silence.current) clearTimeout(silence.current);
    silence.current = null;
  };

  const stopListening = useCallback(() => {
    clearSilence();
    listenGen.current++;
    listening.current?.stop();
    listening.current = null;
  }, []);

  /** Everything off: leaving the screen, or the player closing the mic. */
  const stop = useCallback(() => {
    active.current = false;
    stopListening();
    turn.current?.cancel();
    turn.current = null;
    liveVoice.stop();
    setHeard('');
    setPhase('off');
  }, [stopListening]);

  const send = useCallback((text: string) => {
    const line = text.trim();
    if (!line) return;
    clearSilence();
    setHeard('');
    heardRef.current = '';
    o.current.onSaid(line);
    setPhase('thinking');
    const history = o.current.getHistory();
    turn.current = liveTurn(
      {
        message: line,
        history,
        catName: o.current.catName,
        lang: o.current.lang,
        stage: o.current.stage ?? null,
      },
      (e: LiveEvent) => handle(e),
    );
    turn.current.done.then(err => {
      turn.current = null;
      // The stream is shut: no further clip is coming for a sentence still waiting on one, so it
      // stops waiting and makes its own voice instead of holding the talk open.
      liveVoice.noMoreClips();
      if (!active.current) return;
      if (err) {
        liveVoice.stop();
        o.current.onError?.(err);
        setPhase('listening');
        void listen();
        return;
      }
      // The turn is over. If there is nothing left to hear — he never spoke, or his last sentence
      // finished before the stream closed — the mic opens again here; otherwise the voice queue
      // running dry does it. Without both, a fast turn can leave the loop sitting in `thinking`.
      if (liveVoice.idle()) {
        setPhase('listening');
        void listen();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handle = (e: LiveEvent) => {
    if (!active.current) return;
    switch (e.kind) {
      case 'action':
        o.current.onAction?.(e.text);
        break;
      case 'say':
        setPhase('speaking');
        // The mic stays open through his answer only in duplex; otherwise he would hear himself.
        if (!o.current.duplex) stopListening();
        if (e.clipPending) {
          // The words are here and the voice is still being made: show them now, hold the queue
          // slot, and play the moment the clip lands (liveVoice).
          o.current.onEarlyLine?.(e.index, e.text);
          liveVoice.pushAwaitingClip(e.index, e.text, o.current.lang);
        } else {
          liveVoice.push(e.text, o.current.lang, e.clip ?? null);
        }
        break;
      case 'clip':
        liveVoice.clipArrived(e.index, e.clip);
        break;
      case 'meta':
        o.current.onMeta?.({ intent: e.intent, name: e.name, mood: e.mood, suggestions: e.suggestions });
        break;
      case 'error':
        o.current.onError?.('failed');
        break;
      default:
        break;
    }
  };

  /** Opens the mic. Silence ends the line; silence with nothing said at all ends the listening. */
  const listen = useCallback(async () => {
    if (!active.current || listening.current) return;
    const gen = ++listenGen.current;
    heardRef.current = '';
    setHeard('');
    const armSilence = () => {
      clearSilence();
      silence.current = setTimeout(() => listening.current?.stop(), o.current.silenceMs ?? SILENCE_MS);
    };
    const l = await speech.listen(
      o.current.lang,
      (text, _final) => {
        if (!active.current) return;
        // While he is speaking, a word or two is his own voice coming back through the speaker;
        // a real sentence is the player cutting in, and he stops.
        if (stateRef.current === 'speaking') {
          if (text.trim().split(/\s+/).filter(Boolean).length < BARGE_IN_WORDS) return;
          liveVoice.stop();
          setPhase('listening');
        }
        heardRef.current = text;
        setHeard(text);
        armSilence();
      },
      () => {
        clearSilence();
        listening.current = null;
        const said = heardRef.current.trim();
        if (!active.current) return;
        if (said) {
          send(said);
        } else if (stateRef.current === 'listening') {
          // Heard nothing at all: stay out of the way rather than listen to an empty room.
          setPhase('off');
          active.current = false;
        }
      },
    );
    if (l && (gen !== listenGen.current || !active.current)) {
      // The turn moved on while the recogniser was starting up.
      l.stop();
      return;
    }
    if (!l) {
      devlog('[cat] no microphone for the live talk');
      active.current = false;
      setPhase('off');
      o.current.onError?.('failed');
      return;
    }
    listening.current = l;
    if (stateRef.current !== 'speaking') setPhase('listening');
    clearSilence();
    silence.current = setTimeout(() => listening.current?.stop(), o.current.idleMs ?? IDLE_MS);
  }, [send]);

  const start = useCallback(() => {
    if (active.current) return;
    active.current = true;
    setPhase('listening');
    void listen();
  }, [listen]);

  /** The player cut in (a tap, or a spoken line in duplex): he stops and it is their turn. */
  const interrupt = useCallback(() => {
    liveVoice.stop();
    turn.current?.cancel();
    turn.current = null;
    if (!active.current) {
      active.current = true;
    }
    setPhase('listening');
    void listen();
  }, [listen]);

  /** A typed line (or a tapped suggestion) in the middle of a live talk. */
  const say = useCallback((text: string) => {
    liveVoice.stop();
    stopListening();
    active.current = true;
    send(text);
  }, [send, stopListening]);

  // His queue running dry is the end of his turn: the mic opens itself again.
  useEffect(() => {
    liveVoice.configure({
      onSpeak: (text, clip) => o.current.onCatLine(text, clip),
      onEmpty: () => {
        if (!active.current || turn.current) return;
        setPhase('listening');
        void listen();
      },
    });
    return () => liveVoice.configure({});
  }, [listen]);

  useEffect(() => () => {
    active.current = false;
    listening.current?.stop();
    turn.current?.cancel();
    liveVoice.stop();
    if (silence.current) clearTimeout(silence.current);
  }, []);

  return { state, heard, start, stop, interrupt, say, speaking: () => liveVoice.speaking(), level: () => liveVoice.level() };
}
