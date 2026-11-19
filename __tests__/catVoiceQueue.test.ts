/**
 * The cat's voice QUEUE (story/voice/liveVoice), tested against the real module.
 *
 * It matters because of what the server now streams: a sentence's words arrive about a second
 * before its audio (catLiveApi), so the queue has to hold a place for a sentence it cannot play
 * yet — without stalling, without letting the mic open into the gap, and without ever speaking
 * two sentences in the order their AUDIO happened to finish rather than the order he said them.
 */

// Every sound loads and finishes at once: this file is about the queue, not the player.
const mockPlayed: string[] = [];
jest.mock('react-native-sound', () => {
  class FakeSound {
    private url: string;
    constructor(url: string, _base: string, loaded: (err: unknown) => void) {
      this.url = url;
      // Asynchronously, like the real one: liveVoice reads the constructed sound inside this
      // callback, so a mock that calls it synchronously hands back `undefined` and nothing plays.
      setImmediate(() => loaded(null));
    }
    play(done: (ok: boolean) => void) {
      mockPlayed.push(this.url);
      done(true);
    }
    stop() {}
    release() {}
  }
  return { __esModule: true, default: FakeSound };
});
// The fallback when no clip ever comes: the sentence fetches its own audio.
const mockNarration = jest.fn(async (_t: string, _p: string, _l: string) =>
  ({ url: 'https://x/own.wav', duration: 1, envelope: null }));
jest.mock('../src/features/journey/api/journeyApi', () => ({ narrationUrl: (...a: any[]) => mockNarration(a[0], a[1], a[2]) }));

import * as liveVoice from '../src/features/story/voice/liveVoice';

const clip = (name: string) => ({ url: `https://x/${name}.wav`, duration: 1, envelope: { fps: 25, levels: [50] } });
/** Lets the queue run: a sentence takes a few ticks to load and play. */
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); };

let spoken: string[] = [];
beforeEach(() => {
  liveVoice.stop();
  mockPlayed.length = 0;
  spoken = [];
  mockNarration.mockClear();
  liveVoice.configure({ onSpeak: text => spoken.push(text) });
});

it('holds a place for a sentence whose audio has not arrived, and speaks it when it does', async () => {
  liveVoice.pushAwaitingClip(0, 'You came back.', 'en');
  await settle();

  // Nothing heard yet — but the talk is not idle, which is what keeps the mic shut in the gap.
  expect(spoken).toEqual([]);
  expect(liveVoice.idle()).toBe(false);

  liveVoice.clipArrived(0, clip('a'));
  await settle();
  expect(spoken).toEqual(['You came back.']);
  expect(mockPlayed).toEqual(['https://x/a.wav']);
  expect(liveVoice.idle()).toBe(true);
});

it('speaks sentences in the order he said them, whatever order their audio finishes in', async () => {
  liveVoice.pushAwaitingClip(0, 'First.', 'en');
  liveVoice.pushAwaitingClip(1, 'Second.', 'en');
  await settle();

  // The second sentence's voice is ready first — a shorter line, or a retry on the first.
  liveVoice.clipArrived(1, clip('second'));
  await settle();
  expect(spoken).toEqual([]);   // nothing jumps the queue

  liveVoice.clipArrived(0, clip('first'));
  await settle();
  expect(spoken).toEqual(['First.', 'Second.']);
  expect(mockPlayed).toEqual(['https://x/first.wav', 'https://x/second.wav']);
});

it('makes its own audio for a sentence whose clip the server could not make', async () => {
  liveVoice.pushAwaitingClip(0, 'No voice for this.', 'en');
  await settle();
  // A null clip is the server answering the promise with "there will be none".
  liveVoice.clipArrived(0, null);
  await settle();

  expect(mockNarration).toHaveBeenCalledWith('No voice for this.', liveVoice.VOICE_PRESET, 'en');
  expect(spoken).toEqual(['No voice for this.']);
});

it('stops waiting when the turn ends with a promise unanswered', async () => {
  liveVoice.pushAwaitingClip(0, 'Half a turn.', 'en');
  await settle();
  expect(liveVoice.idle()).toBe(false);

  // The stream closed without the clip (a dead connection, a server that gave up).
  liveVoice.noMoreClips();
  await settle();
  expect(spoken).toEqual(['Half a turn.']);
  expect(liveVoice.idle()).toBe(true);
});

it('does not jam the queue when the player interrupts a sentence that is still waiting', async () => {
  liveVoice.pushAwaitingClip(0, 'As I was saying.', 'en');
  await settle();
  liveVoice.stop();          // the player cut in
  await settle();
  expect(spoken).toEqual([]);

  // The next turn must play. Before `stop()` released the promise, `drain` sat waiting for a clip
  // that would never come and every later sentence queued behind a turn that was already over.
  liveVoice.push('A new turn.', 'en', clip('new'));
  await settle();
  expect(spoken).toEqual(['A new turn.']);
});

it('ignores a clip for a sentence that is no longer waiting', async () => {
  liveVoice.pushAwaitingClip(0, 'Gone.', 'en');
  liveVoice.stop();
  liveVoice.clipArrived(0, clip('late'));
  await settle();
  expect(spoken).toEqual([]);
  expect(mockPlayed).toEqual([]);
});
