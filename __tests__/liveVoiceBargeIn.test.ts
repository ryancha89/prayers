/**
 * The cat's voice queue after a barge-in.
 *
 * Found on the simulator (18-11): the player cut him off mid-sentence, and from then on he reached
 * "speaking" and was never heard or seen again. react-native-sound does not call the `play`
 * completion callback for a sound that was stopped, so the queue's drain loop was still awaiting
 * the interrupted sentence and every later one queued behind it for ever.
 */
const sounds: { url: string; play: jest.Mock; stop: jest.Mock; release: jest.Mock }[] = [];

jest.mock('react-native-sound', () => {
  return function Sound(this: any, url: string, _base: string, onLoad: (e: unknown) => void) {
    this.url = url;
    // Deliberately like the real one: `play`'s callback never fires for a stopped sound.
    this.play = jest.fn();
    this.stop = jest.fn();
    this.release = jest.fn();
    sounds.push(this);
    setImmediate(() => onLoad(null));
    return this;
  };
});

jest.mock('../src/shared/devlog', () => ({ devlog: jest.fn() }));
jest.mock('../src/features/journey/api/journeyApi', () => ({ narrationUrl: jest.fn(async () => null) }));

import * as liveVoice from '../src/features/story/voice/liveVoice';

const clip = (url: string) => ({ url, duration: 2, envelope: { fps: 25, levels: [0, 50] } });
const tick = () => new Promise(r => setImmediate(r));

describe('liveVoice after a barge-in', () => {
  it('speaks the next sentence although the interrupted one never reported back', async () => {
    const spoken: string[] = [];
    liveVoice.configure({ onSpeak: text => spoken.push(text) });

    liveVoice.push('Ta đã ngủ hai giấc.', 'vi', clip('http://x/a.wav'));
    await tick(); await tick();
    expect(spoken).toEqual(['Ta đã ngủ hai giấc.']);
    expect(liveVoice.speaking()).toBe(true);

    // The player cuts in: the sound is stopped, and its play callback will never come.
    liveVoice.stop();
    expect(sounds[0].stop).toHaveBeenCalled();
    await tick(); await tick();
    expect(liveVoice.idle()).toBe(true);

    // The next turn's sentence must still be heard.
    liveVoice.push('Ngoài cửa chỉ có gió.', 'vi', clip('http://x/b.wav'));
    await tick(); await tick();
    expect(spoken).toEqual(['Ta đã ngủ hai giấc.', 'Ngoài cửa chỉ có gió.']);
    expect(sounds).toHaveLength(2);
  });
});
