import { setApiBaseOverride } from '../src/shared/config/api';
import { liveTalkSupported, resetLiveTalkSupport } from '../src/features/story/liveTalkSupport';

/**
 * The gate in front of the cat's LIVE talk (story/liveTalkSupport · catLiveApi).
 *
 * The thing being guarded against is a real one: `cat_chat/live` exists on the cheese server and
 * NOT on production, so the mic the app offers has to follow the server it is pointed at — and a
 * server that has never been asked must be given the benefit of the doubt, or the feature would be
 * invisible on the very builds it is tested with.
 */

jest.mock('../src/features/auth/api/headers', () => ({
  apiHeaders: async () => ({ 'Content-Type': 'application/json' }),
}));
jest.mock('../src/features/auth/store/authStore', () => ({ invalidateGameToken: jest.fn() }));

// The server's answer, decided per test. `send()` only ever resolves through these.
let mockStatus = 200;
let mockBody = '';
class FakeXhr {
  status = 0;
  readyState = 4;
  responseText = '';
  timeout = 0;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  onreadystatechange: (() => void) | null = null;
  open() {}
  setRequestHeader() {}
  abort() {}
  send() {
    this.status = mockStatus;
    this.responseText = mockBody;
    this.onreadystatechange?.();
    this.onload?.();
  }
}
(global as any).XMLHttpRequest = FakeXhr;

// after the mocks, on purpose
import { liveTurn } from '../src/features/story/api/catLiveApi';

const turn = () => liveTurn({ message: 'hi', history: [], catName: null, lang: 'ko' }, () => {}).done;

beforeEach(() => {
  resetLiveTalkSupport();
  setApiBaseOverride(null);
  mockStatus = 200;
  mockBody = '';
});
afterAll(() => setApiBaseOverride(null));

it('offers the live talk until a server says it has no such route', async () => {
  // Never asked: offered. A build-time flag would have to guess here, and guesses wrong on the
  // Release build that is pointed at a LAN server which DOES have the route.
  expect(liveTalkSupported()).toBe(true);

  mockStatus = 404;
  await expect(turn()).resolves.toBe('unsupported');
  expect(liveTalkSupported()).toBe(false);
});

it('tells "this server does not have it" apart from "that turn failed"', async () => {
  mockStatus = 500;
  await expect(turn()).resolves.toBe('failed');
  // A broken turn is not a missing feature: the mic stays.
  expect(liveTalkSupported()).toBe(true);

  mockStatus = 429;
  await expect(turn()).resolves.toBe('limit');
  expect(liveTalkSupported()).toBe(true);

  mockStatus = 501;
  await expect(turn()).resolves.toBe('unsupported');
  expect(liveTalkSupported()).toBe(false);
});

it('asks again when the app is pointed at another server, and when one answers after all', async () => {
  mockStatus = 404;
  await turn();
  expect(liveTalkSupported()).toBe(false);

  // A different base url has not refused anything — this is what makes the day the route lands on
  // production a deploy and not an app release.
  setApiBaseOverride('https://staging.example.com');
  expect(liveTalkSupported()).toBe(true);

  // And a turn that runs clears the mark, so a server that gains the route mid-session is believed.
  setApiBaseOverride(null);
  expect(liveTalkSupported()).toBe(false);
  mockStatus = 200;
  mockBody = 'data: {"kind":"done"}\n\n';
  await expect(turn()).resolves.toBeNull();
  expect(liveTalkSupported()).toBe(true);
});
