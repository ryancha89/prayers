import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import type { LiveEvent } from '../src/features/story/api/catLiveApi';
import { useLanguageStore } from '../src/shared/i18n';

/**
 * The 3D cat behind the live talk (CHEESE_* · CheeseRoom.unity · useCheeseRoom).
 *
 * Each of these is a failure nobody would see in a log:
 *   • no CHEESE_INIT and the room never opens — the talk runs against the old drawn plate,
 *   • a CHEESE_STATE that does not follow the loop and he sits still through a line, or works his
 *     mouth in silence,
 *   • no CHEESE_VOICE and the mouth has nothing to run on: Unity never hears the audio, because
 *     THIS app plays it (react-native-sound on a url),
 *   • no CHEESE_END on the way out and his mouth runs under the next screen.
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

// A phone with the exported Unity library in it, and a bridge that only writes down what it is told.
type Post = { type: string; payload?: any };
let mockPosts: Post[] = [];
let mockListeners: ((e: any) => void)[] = [];
jest.mock('../src/features/counseling/bridge', () => ({
  isNativeUnity: () => true,
  nativeUnityBridge: {
    onEvent: (fn: (e: any) => void) => {
      mockListeners.push(fn);
      return () => { mockListeners = mockListeners.filter(f => f !== fn); };
    },
    openCheeseRoom: (payload: any) => mockPosts.push({ type: 'CHEESE_INIT', payload }),
    sendCheeseState: (payload: any) => mockPosts.push({ type: 'CHEESE_STATE', payload }),
    sendCheeseVoice: (payload: any) => mockPosts.push({ type: 'CHEESE_VOICE', payload }),
    sendCheeseLook: (payload: any) => mockPosts.push({ type: 'CHEESE_LOOK', payload }),
    closeCheeseRoom: () => mockPosts.push({ type: 'CHEESE_END' }),
  },
}));
jest.mock('../src/features/counseling/components/UnityHost', () => {
  const { View } = require('react-native');
  return { UnityHost: View };
});

let mockMic: { onText(t: string, f: boolean): void; onEnd(): void } | null = null;
jest.mock('../src/features/story/voice/storySpeech', () => ({
  available: () => true,
  listen: jest.fn(async (_lang: string, onText: any, onEnd: any) => {
    mockMic = { onText, onEnd };
    return { stop: () => mockMic?.onEnd() };
  }),
}));

// His voice: the queue hands the clip to onSpeak, exactly as the real one does when playback starts.
let mockQueued: { text: string; clip?: any }[] = [];
let mockHandlers: { onSpeak?: (t: string, clip?: any) => void; onEmpty?: () => void } = {};
// The real queue holds a sentence that has no audio yet and speaks it when the clip arrives; the
// mock does the same, so a test can see the gap between his words and his voice.
let mockPending: { index: number; text: string }[] = [];
jest.mock('../src/features/story/voice/liveVoice', () => ({
  configure: (h: any) => { mockHandlers = h; },
  push: (text: string, _lang: string, clip?: any) => {
    mockQueued.push({ text, clip });
    mockHandlers.onSpeak?.(text, clip);
  },
  pushAwaitingClip: (index: number, text: string) => { mockPending.push({ index, text }); },
  clipArrived: (index: number, clip: any) => {
    const i = mockPending.findIndex(p => p.index === index);
    if (i < 0) return;
    const [item] = mockPending.splice(i, 1);
    mockQueued.push({ text: item.text, clip });
    mockHandlers.onSpeak?.(item.text, clip);
  },
  noMoreClips: () => { mockPending = []; },
  stop: () => { mockQueued = []; mockPending = []; },
  speaking: () => mockQueued.length > 0,
  idle: () => mockQueued.length === 0 && mockPending.length === 0,
  level: () => (mockQueued.length ? 0.5 : 0),
  current: () => mockQueued[0]?.text ?? null,
  available: () => true,
}));

const mockTurns: { events: LiveEvent[] }[] = [];
jest.mock('../src/features/story/api/catLiveApi', () => {
  const actual = jest.requireActual('../src/features/story/api/catLiveApi');
  return {
    ...actual,
    liveTurn: (_req: any, onEvent: (e: LiveEvent) => void) => {
      (mockTurns.shift()?.events ?? []).forEach(onEvent);
      return { done: Promise.resolve(null), cancel: jest.fn() };
    },
    talkSummary: jest.fn(async () => null),
  };
});

// after the mocks, on purpose
import { CatChatScreen } from '../src/features/story/screens/CatChatScreen';
import { StoryScene } from '../src/features/story/components/StoryScene';
import { useStoryStore } from '../src/features/story/store/storyStore';

describe('the cat is in Unity now', () => {
  let tree: ReactTestRenderer.ReactTestRenderer;
  const typesOf = () => mockPosts.map(p => p.type);
  const last = (type: string) => [...mockPosts].reverse().find(p => p.type === type);

  beforeEach(() => {
    useLanguageStore.setState({ lang: 'en' });
    useStoryStore.setState({ catName: 'Cheese', bargeIn: false });
    mockPosts = [];
    mockListeners = [];
    mockQueued = [];
    mockMic = null;
    mockTurns.length = 0;
    act(() => { tree = ReactTestRenderer.create(<CatChatScreen />); });
  });

  afterEach(() => { try { act(() => tree.unmount()); } catch { /* already gone */ } });

  it('opens the room on the way in and closes it on the way out', () => {
    expect(typesOf()).toContain('CHEESE_INIT');
    expect(last('CHEESE_INIT')!.payload).toEqual({ lang: 'en', catName: 'Cheese' });
    act(() => tree.unmount());
    expect(typesOf()).toContain('CHEESE_END');
  });

  it('keeps the drawn plate up until CHEESE_READY answers', () => {
    const plates = () => tree.root.findAllByType(StoryScene).length;
    expect(plates()).toBe(1);
    act(() => { mockListeners.forEach(fn => fn({ type: 'CHEESE_READY' })); });
    expect(plates()).toBe(0);
  });

  it('follows the talk: listening, then thinking, then speaking with an envelope to move his mouth',
    async () => {
      mockTurns.push({
        events: [
          { kind: 'say', index: 0, text: 'Mm.', clip: { url: 'https://x/a.wav', duration: 1, envelope: { fps: 25, levels: [0, 60, 90] } } },
          { kind: 'meta', intent: 'none', name: null, mood: 'idle', suggestions: [] },
          { kind: 'done' },
        ],
      });

      // Start talking: the mic opens.
      const start = tree.root.findAll(n => typeof n.props.onPress === 'function' &&
        n.props.accessibilityLabel === 'Start talking');
      await act(async () => { start[start.length - 1].props.onPress({ stopPropagation() {} }); });
      expect(last('CHEESE_STATE')!.payload.state).toBe('listening');

      // The player speaks and stops: the line goes out, and he thinks before he answers.
      await act(async () => { mockMic!.onText('hello', true); mockMic!.onEnd(); });
      expect(typesOf().filter(t => t === 'CHEESE_STATE').length).toBeGreaterThan(1);
      expect(last('CHEESE_STATE')!.payload.state).toBe('speaking');

      // And the sentence's envelope went with it — Unity cannot hear the clip.
      const voice = last('CHEESE_VOICE');
      expect(voice).toBeTruthy();
      expect(voice!.payload).toEqual({ key: 's1', fps: 25, levels: [0, 60, 90], startAt: 0 });
    });

  it('sends no envelope for a sentence that had no audio', async () => {
    mockTurns.push({
      events: [
        { kind: 'say', index: 0, text: 'Mm.', clip: null },
        { kind: 'meta', intent: 'none', name: null, mood: 'idle', suggestions: [] },
        { kind: 'done' },
      ],
    });
    const start = tree.root.findAll(n => typeof n.props.onPress === 'function' &&
      n.props.accessibilityLabel === 'Start talking');
    await act(async () => { start[start.length - 1].props.onPress({ stopPropagation() {} }); });
    await act(async () => { mockMic!.onText('hello', true); mockMic!.onEnd(); });
    expect(last('CHEESE_VOICE')).toBeUndefined();
    expect(last('CHEESE_STATE')!.payload.state).toBe('speaking');
  });
});
