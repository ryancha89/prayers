import { useEffect, useState } from 'react';

import { apiBase } from '../../shared/config/api';
import { devlog } from '../../shared/devlog';

/**
 * Whether the server this build is pointed at can hold a LIVE talk at all.
 *
 * WHY THIS EXISTS. The cat has two halves and they ship at different speeds. The story is a
 * script: its beats come from `stories/:story/turn`, which production has served for months. The
 * live talk is `cat_chat/live` — the microphone, the streamed answer, the 3D room — and that route
 * **does not exist on the production server**. It lives on the cheese worktree (`:4010`) and
 * nowhere else, so every mic the app shows while pointed at production is a button that 404s.
 * It also costs a model call and a voice clip per turn, which the scripted story does not.
 *
 * So the entry points are gated on the SERVER, not on `__DEV__`: a dev build pointed at production
 * must hide them, and the Release build on the phone — which is how this feature is actually
 * tested, pointed at a LAN server that DOES have the route — must show them. A build-time flag
 * gets exactly both of those backwards.
 *
 * HOW IT DECIDES. Optimistically, and once: the entries are shown until a live turn comes back
 * 404/501, which is the server saying it has no such route. From then on this build hides them for
 * THAT base url, and the story falls back to what it always had — typed free talk through
 * `storyTurn`, which needs none of this. Pointing the app somewhere else (`setApiBaseOverride`, a
 * new build) asks again, so the day the route lands on production nothing here has to be edited.
 *
 * Deliberately NOT persisted: a server gains routes between launches, and a flag in storage that
 * says otherwise would outlive the deploy that fixed it.
 */

/** The base url that answered "no such route", or null while nothing has. */
let missingFor: string | null = null;
const listeners = new Set<() => void>();

function announce() {
  for (const fn of listeners) fn();
}

/** False once the current server has told us it does not serve `cat_chat/live`. */
export function liveTalkSupported(): boolean {
  return missingFor !== apiBase();
}

/** Called by catLiveApi when a live turn is refused with "no such route". */
export function noteLiveTalkMissing() {
  const base = apiBase();
  if (missingFor === base) return;
  missingFor = base;
  devlog(`[cat] ${base} has no cat_chat/live — hiding the live talk on this server.`);
  announce();
}

/** Called when a live turn actually ran: whatever we thought, this server has it. */
export function noteLiveTalkWorks() {
  if (missingFor === null) return;
  missingFor = null;
  announce();
}

/** Tests, and anything that changes the api base and wants the question asked again. */
export function resetLiveTalkSupport() {
  missingFor = null;
  announce();
}

/** Re-renders a screen when the answer changes under it — the first refusal happens mid-talk. */
export function useLiveTalkSupported(): boolean {
  const [supported, setSupported] = useState(liveTalkSupported);
  useEffect(() => {
    const update = () => setSupported(liveTalkSupported());
    listeners.add(update);
    update();
    return () => {
      listeners.delete(update);
    };
  }, []);
  return supported;
}
