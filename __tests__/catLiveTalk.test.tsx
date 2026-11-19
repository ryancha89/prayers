import React from 'react';
import { Text as RNText, TextInput } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { drain, parseEvent, type LiveEvent } from '../src/features/story/api/catLiveApi';
import { useLanguageStore } from '../src/shared/i18n';

/**
 * Talking to the cat out loud (CatChatScreen · useLiveTalk · cat_chat/live).
 *
 * What this file holds:
 *   1. The stream is read as it arrives, and a chunk that stops mid-line waits for the rest —
 *      the whole point of the endpoint is that sentence one is mockSpoken before sentence two exists.
 *   2. The loop takes no taps: the player stops speaking → the line goes out → he answers → the
 *      mockMic opens itself again.
 *   3. A tap cuts him off: his queue is dropped and it is the player's turn at once.
 */

const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: mockGoBack }) }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
}));
jest.mock('../src/shared/audio/sfx', () => ({
  sfx: { tap: jest.fn(), select: jest.fn(), send: jest.fn(), back: jest.fn() },
}));
jest.mock('../src/features/story/data/plates', () => {
  const plate = { image: 1, face: { rect: [0.4, 0.4, 0.6, 0.6], variants: { idle: 2, blink: 3, talk: 4 } } };
  return { PLATE_SIZE: { w: 1170, h: 2080 }, PLATES: { sofa: plate }, CHEESE_CARD: 1 };
});

// The microphone: the test holds its callbacks and plays the player's part.
let mockMic: { onText(t: string, f: boolean): void; onEnd(): void } | null = null;
const mockMicStop = jest.fn(() => mockMic?.onEnd());
jest.mock('../src/features/story/voice/storySpeech', () => ({
  available: () => true,
  listen: jest.fn(async (_lang: string, onText: any, onEnd: any) => {
    mockMic = { onText, onEnd };
    return { stop: () => mockMicStop() };
  }),
}));

// His voice: a queue the test can drain by hand, so "he has stopped talking" is a decision here.
let mockSpoken: string[] = [];
let mockQueued: string[] = [];
let mockHandlers: { onSpeak?: (t: string, clip?: any) => void; onEmpty?: () => void } = {};
let mockPending: { index: number; text: string }[] = [];
jest.mock('../src/features/story/voice/liveVoice', () => ({
  configure: (h: any) => { mockHandlers = h; },
  push: (text: string) => { mockQueued.push(text); mockHandlers.onSpeak?.(text); mockSpoken.push(text); },
  // A sentence whose audio is still being made: it waits here, exactly as the real queue does.
  pushAwaitingClip: (index: number, text: string) => { mockPending.push({ index, text }); },
  clipArrived: (index: number, clip: any) => {
    const i = mockPending.findIndex(p => p.index === index);
    if (i < 0) return;
    const [item] = mockPending.splice(i, 1);
    mockQueued.push(item.text);
    mockHandlers.onSpeak?.(item.text, clip);
    mockSpoken.push(item.text);
  },
  noMoreClips: () => { mockPending = []; },
  stop: () => { mockQueued = []; mockPending = []; },
  speaking: () => mockQueued.length > 0,
  idle: () => mockQueued.length === 0 && mockPending.length === 0,
  level: () => (mockQueued.length ? 0.5 : 0),
  current: () => mockQueued[0] ?? null,
  available: () => true,
}));
const finishSpeaking = async () => { await act(async () => { mockQueued = []; mockHandlers.onEmpty?.(); }); };

const mockTurns: { events: LiveEvent[]; hold?: boolean }[] = [];
let mockSent: string[] = [];
/** The open stream: `hold: true` keeps it open so a test can send a later event (a clip) and end
 *  the turn itself, which is the order the server guarantees — every clip, then `done`. */
let mockEvent: (e: LiveEvent) => void = () => {};
let mockEndTurn: () => void = () => {};
jest.mock('../src/features/story/api/catLiveApi', () => {
  const actual = jest.requireActual('../src/features/story/api/catLiveApi');
  return {
    ...actual,
    liveTurn: (req: any, onEvent: (e: LiveEvent) => void) => {
      mockSent.push(req.message);
      mockEvent = onEvent;
      const next = mockTurns.shift();
      (next?.events ?? []).forEach(onEvent);
      if (!next?.hold) return { done: Promise.resolve(null), cancel: jest.fn() };
      const done = new Promise<null>(resolve => { mockEndTurn = () => resolve(null); });
      return { done, cancel: jest.fn() };
    },
    talkSummary: jest.fn(async () => null),
  };
});

// after the mocks, on purpose
import { CatChatScreen } from '../src/features/story/screens/CatChatScreen';
import { useStoryStore } from '../src/features/story/store/storyStore';

describe('the stream, read as it arrives', () => {
  it('hands over only whole events and remembers where it stopped', () => {
    const seen: LiveEvent[] = [];
    const first = 'data: {"kind":"say","index":0,"text":"왔나."}\n\ndata: {"kind":"say","inde';
    const at = drain(first, 0, e => seen.push(e));
    expect(seen).toEqual([{ kind: 'say', index: 0, text: '왔나.', clip: null, clipPending: false }]);

    const whole = `${first}x":1,"text":"앉아라."}\n\n`;
    drain(whole, at, e => seen.push(e));
    expect(seen.map(e => (e.kind === 'say' ? e.text : e.kind))).toEqual(['왔나.', '앉아라.']);
  });

  it('keeps a sentence\'s voice clip and drops an event it cannot read', () => {
    const e = parseEvent('{"kind":"say","index":0,"text":"왔나.","clip":{"url":"https://x/a.wav","duration":1.2,"envelope":{"fps":25,"levels":[0,50]}}}');
    expect(e).toEqual({
      kind: 'say', index: 0, text: '왔나.', clipPending: false,
      clip: { url: 'https://x/a.wav', duration: 1.2, envelope: { fps: 25, levels: [0, 50] } },
    });
    expect(parseEvent('not json')).toBeNull();
    expect(parseEvent('{"kind":"say","text":"   "}')).toBeNull();
    expect(parseEvent('{"kind":"meta","intent":"dance","mood":"angry"}'))
      .toEqual({ kind: 'meta', intent: 'none', name: null, mood: 'idle', suggestions: [] });
  });
});

// Recorded off the dev server (POST prayers/cat_chat/live, 18-11-2026). Where no Gemini key
// streams, the turn falls back to the blocking call and the WHOLE event stream lands in one chunk,
// which is the case readyState 3 never gets to show in pieces.
const RECORDED_TURN = [
  'data: {"kind":"action","text":"Cheese nheo mắt nhìn vệt nắng bên cửa sổ."}',
  '',
  'data: {"kind":"say","index":0,"text":"Ta đã ngủ hai giấc, tuần tra bậu cửa.","clip":{"url":"http://127.0.0.1:4010/api/v1/prayers/tts/clips/7101de9c","duration":4.903625,"envelope":{"fps":25,"levels":[0,31,88,42]}}}',
  '',
  'data: {"intent":"none","name":null,"mood":"smug","suggestions":["Ngoài cửa có gì?","Bận rộn quá nhỉ","Kể ta nghe tiếp đi"],"kind":"meta"}',
  '',
  'data: {"kind":"done"}',
  '',
  '',
].join('\n');

describe('words and audio as two events', () => {
  it('reads a promise of audio on the sentence, and the audio under the same index', () => {
    const say = parseEvent('{"kind":"say","index":1,"text":"앉아라.","clip":null,"clip_pending":true}');
    expect(say).toEqual({ kind: 'say', index: 1, text: '앉아라.', clip: null, clipPending: true });

    const clip = parseEvent('{"kind":"clip","index":1,"clip":{"url":"https://x/b.wav","duration":2,"envelope":{"fps":25,"levels":[9]}}}');
    expect(clip).toEqual({
      kind: 'clip', index: 1,
      clip: { url: 'https://x/b.wav', duration: 2, envelope: { fps: 25, levels: [9] } },
    });

    // The server answers every promise, in failure too: a null clip means "make your own".
    expect(parseEvent('{"kind":"clip","index":0,"clip":null}')).toEqual({ kind: 'clip', index: 0, clip: null });
  });

  it('never promises audio when the clip is already there, or when there is none at all', () => {
    // Inline clip (an older server): nothing to wait for.
    const inline = parseEvent('{"kind":"say","index":0,"text":"왔나.","clip":{"url":"https://x/a.wav","duration":1}}');
    expect(inline).toMatchObject({ clipPending: false });
    // voice: false — text only.
    expect(parseEvent('{"kind":"say","index":0,"text":"왔나.","clip":null,"clip_pending":false}'))
      .toMatchObject({ clipPending: false });
  });
});

describe('a whole turn in one chunk (the no-stream fallback)', () => {
  it('reads every event out of it, in order', () => {
    const seen: LiveEvent[] = [];
    drain(RECORDED_TURN, 0, e => seen.push(e));
    expect(seen.map(e => e.kind)).toEqual(['action', 'say', 'meta', 'done']);
    const say = seen[1] as Extract<LiveEvent, { kind: 'say' }>;
    expect(say.clip?.duration).toBeCloseTo(4.903625);
    expect(say.clip?.envelope?.levels).toHaveLength(4);
    const meta = seen[2] as Extract<LiveEvent, { kind: 'meta' }>;
    expect(meta).toMatchObject({ intent: 'none', name: null, mood: 'smug' });
    expect(meta.suggestions).toHaveLength(3);
  });
});

describe('CatChatScreen — the talk takes no taps', () => {
  let tree: ReactTestRenderer.ReactTestRenderer;
  const texts = () => tree.root.findAllByType(RNText).map(n => ([] as any[]).concat(n.props.children).join(''));
  const press = (label: string) => {
    const hit = tree.root.findAll(n => typeof n.props.onPress === 'function' &&
      (n.props.accessibilityLabel === label ||
        n.findAllByType(RNText).some(t => ([] as any[]).concat(t.props.children).join('') === label)));
    if (!hit.length) throw new Error(`no button "${label}" in: ${texts().join(' | ')}`);
    act(() => hit[hit.length - 1].props.onPress({ stopPropagation() {} }));
  };

  beforeEach(() => {
    useLanguageStore.setState({ lang: 'en' });
    useStoryStore.setState({ catName: 'Cheese', bargeIn: false });
    mockMic = null;
    mockSpoken = [];
    mockQueued = [];
    mockSent = [];
    mockTurns.length = 0;
    mockPending = [];
    act(() => { tree = ReactTestRenderer.create(<CatChatScreen />); });
  });
  afterEach(() => act(() => tree.unmount()));

  /** The clip event the server sends after a sentence's words. */
  const mockClip = (index: number, clip: any) => mockEvent({ kind: 'clip', index, clip });

  const say = async (line: string) => {
    act(() => mockMic!.onText(line, false));
    // The player stopped talking: the line goes out and the stream answers.
    await act(async () => { mockMic!.onEnd(); });
  };

  it('sends what was heard when the player stops speaking, and speaks his answer', async () => {
    mockTurns.push({ events: [
      { kind: 'action', text: 'flicks an ear' },
      { kind: 'say', index: 0, text: 'You came back.', clip: null },
      { kind: 'say', index: 1, text: 'Sit down.', clip: null },
      { kind: 'meta', intent: 'none', name: null, mood: 'smug', suggestions: ['What is it?'] },
    ] });

    press('Start talking');
    expect(mockMic).not.toBeNull();
    await say('I am home');

    expect(mockSent).toEqual(['I am home']);
    expect(mockSpoken).toEqual(['You came back.', 'Sit down.']);
    expect(texts().join(' | ')).toContain('Sit down.');
    expect(texts().join(' | ')).toContain('flicks an ear');

    // His queue runs dry → the mockMic is open again, with no tap in between.
    mockMic = null;
    await finishSpeaking();
    expect(mockMic).not.toBeNull();
    expect(texts().join(' | ')).toContain('What is it?');
  });

  it('shows his words while the voice is still being made, and speaks them when it lands', async () => {
    // What the server now streams: the sentence, then its clip about a second later.
    mockTurns.push({ hold: true, events: [
      { kind: 'say', index: 0, text: 'You came back.', clip: null, clipPending: true },
      { kind: 'meta', intent: 'none', name: null, mood: 'idle', suggestions: [] },
    ] });

    press('Start talking');
    await say('I am home');

    // On screen already — this is the second of latency the split buys — and not yet spoken.
    expect(texts().join(' | ')).toContain('You came back.');
    expect(mockSpoken).toEqual([]);
    // And the talk is NOT idle: the mic must not open into the gap.
    expect(mockPending).toHaveLength(1);

    await act(async () => { mockClip(0, { url: 'https://x/a.wav', duration: 1, envelope: { fps: 25, levels: [50] } }); });
    await act(async () => { mockEndTurn(); });
    expect(mockSpoken).toEqual(['You came back.']);
    // Said once, logged once: the early line and the spoken line are the same sentence.
    expect(texts().filter(t => t === 'You came back.')).toHaveLength(1);
  });

  it('cuts him off when the player taps him', async () => {
    mockTurns.push({ events: [{ kind: 'say', index: 0, text: 'As I was saying.', clip: null }] });
    press('Start talking');
    await say('hello');
    expect(mockQueued.length).toBe(1);

    press('Tap to cut in');
    expect(mockQueued.length).toBe(0);
    expect(mockMic).not.toBeNull();
  });

  it('types a line when the mockMic is not wanted', () => {
    mockTurns.push({ events: [{ kind: 'say', index: 0, text: 'Hm.', clip: null }] });
    const input = tree.root.findByType(TextInput);
    act(() => input.props.onChangeText('what did you do today'));
    act(() => input.props.onSubmitEditing());

    expect(mockSent).toEqual(['what did you do today']);
    expect(mockSpoken).toEqual(['Hm.']);
  });

  it('keeps the name he was given for the next talk', async () => {
    mockTurns.push({ events: [
      { kind: 'say', index: 0, text: 'Very well.', clip: null },
      { kind: 'meta', intent: 'name', name: 'Cheddar', mood: 'idle', suggestions: [] },
    ] });
    press('Start talking');
    await say('I will call you Cheddar');
    expect(useStoryStore.getState().catName).toBe('Cheddar');
  });
});
