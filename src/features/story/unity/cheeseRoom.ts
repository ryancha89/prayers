import { useCallback, useEffect, useRef, useState } from 'react';

import { isNativeUnity, nativeUnityBridge } from '../../counseling/bridge';
import type { Lang } from '../../../shared/i18n';
import type { LiveClip } from '../api/catLiveApi';
import type { TalkState } from '../voice/useLiveTalk';

/**
 * The 3D cat behind a live talk.
 *
 * Until 17-11 the cat on screen was a RENDERED PLATE — a still from the Blender set, with his face
 * swapped between three crops (StoryScene). A plate cannot look at you, cannot turn its head and
 * cannot keep its mouth in time with a line the server wrote a second ago, which is the whole point
 * of a live conversation. So the rigged model went into Unity (CheeseRoom.unity) and this is the
 * wire to it.
 *
 * WHAT IT SENDS, and why each one exists:
 *   CHEESE_INIT   open the room; repeated by the bridge until CHEESE_READY answers
 *   CHEESE_STATE  listening / thinking / speaking — his posture, and whether his mouth may move
 *   CHEESE_VOICE  the envelope of the sentence just started. THIS app plays the audio (the clip is
 *                 a url, react-native-sound), so Unity cannot hear what it has to lip-sync to.
 *   CHEESE_END    on the way out, or his mouth runs under the next screen
 *
 * THE PLATE STAYS UP UNTIL CHEESE_READY, and stays for good if it never comes — the lecture room's
 * rule (LectureScreen): a room that does not answer must not leave a blank screen behind it.
 */
export interface CheeseRoom {
  /** True once Unity has answered CHEESE_READY: the drawn plate may fade out now. */
  ready: boolean;
  /** True when there is a native Unity at all — the simulator without the exported library has none. */
  attempted: boolean;
  /** Call as each sentence STARTS playing (liveVoice's onSpeak), with its clip. */
  sentence: (text: string, clip?: LiveClip | null) => void;
  /** The player's drag: zoom 0..1, yaw/pitch −1..1. */
  look: (camera: { zoom: number; yaw: number; pitch: number }) => void;
}

export function useCheeseRoom(opts: { lang: Lang; catName: string; state: TalkState; enabled?: boolean }): CheeseRoom {
  const { lang, catName, state } = opts;
  const enabled = (opts.enabled ?? true) && isNativeUnity();
  const [ready, setReady] = useState(false);
  /** Each sentence needs a key of its own: Unity restarts the mouth's clock when it changes. */
  const spoken = useRef(0);
  const nameRef = useRef(catName);
  nameRef.current = catName;

  // Once per visit. A name change is not a new room, and re-opening would reload the scene.
  useEffect(() => {
    if (!enabled) return undefined;
    const off = nativeUnityBridge.onEvent(e => {
      if (e.type === 'CHEESE_READY') setReady(true);
    });
    nativeUnityBridge.openCheeseRoom({ lang, catName: nameRef.current });
    return () => {
      off();
      setReady(false);
      nativeUnityBridge.closeCheeseRoom();
    };
  }, [enabled, lang]);

  // His posture follows the talk. Sent even before READY: the bridge remembers the last one and
  // replays it, so a talk that starts while the scene loads does not leave him idle through it.
  useEffect(() => {
    if (!enabled) return;
    nativeUnityBridge.sendCheeseState({ state, mood: '' });
  }, [enabled, state]);

  const sentence = useCallback(
    (text: string, clip?: LiveClip | null) => {
      if (!enabled) return;
      const env = clip?.envelope;
      if (!env?.levels?.length) return; // nothing to lip-sync to; CHEESE_STATE still has him talking
      spoken.current += 1;
      nativeUnityBridge.sendCheeseVoice({
        key: `s${spoken.current}`,
        fps: env.fps || 25,
        levels: env.levels,
        startAt: 0,
      });
    },
    [enabled],
  );

  const look = useCallback(
    (camera: { zoom: number; yaw: number; pitch: number }) => {
      if (enabled) nativeUnityBridge.sendCheeseLook(camera);
    },
    [enabled],
  );

  return { ready, attempted: enabled, sentence, look };
}
