import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StoryState } from '../engine/storyEngine';

/**
 * Where each chapter was left, so leaving the story mid-morning and coming back resumes there
 * (on the free talk it stopped at, with the log and the cat's name), and Home can say "이어하기".
 * Kept on the device: the story's meaning lives in these few fields, not on the server.
 */
interface SavedChapter {
  state: StoryState;
  updatedAt: number;
}

interface StoryStore {
  saves: Record<string, SavedChapter>;
  /** Chapters played to the end card. */
  done: Record<string, true>;
  /** Cheese speaks aloud (the cat's TTS voice). */
  voice: boolean;
  /**
   * The name the player gave him, kept outside the chapter saves: a finished chapter deletes its
   * save, and he does not forget his name because a chapter ended.
   */
  catName: string | null;
  /** Talking over him interrupts him (needs the phone's echo cancellation — see useLiveTalk). */
  bargeIn: boolean;
  /** The story's free talk runs hands-free: the mic reopens itself after every answer. */
  handsFree: boolean;
  save(chapterId: string, state: StoryState): void;
  finish(chapterId: string): void;
  reset(chapterId: string): void;
  setVoice(on: boolean): void;
  setCatName(name: string | null): void;
  setBargeIn(on: boolean): void;
  setHandsFree(on: boolean): void;
}

function without<T>(map: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...map };
  delete copy[key];
  return copy;
}

export const useStoryStore = create<StoryStore>()(
  persist(
    set => ({
      saves: {},
      done: {},
      voice: true,
      catName: null,
      bargeIn: false,
      handsFree: false,
      save: (chapterId, state) =>
        set(s => ({ saves: { ...s.saves, [chapterId]: { state: { ...state, sfx: null }, updatedAt: Date.now() } } })),
      finish: chapterId => set(s => ({ saves: without(s.saves, chapterId), done: { ...s.done, [chapterId]: true } })),
      reset: chapterId => set(s => ({ saves: without(s.saves, chapterId) })),
      setVoice: voice => set({ voice }),
      setCatName: catName => set({ catName }),
      setBargeIn: bargeIn => set({ bargeIn }),
      setHandsFree: handsFree => set({ handsFree }),
    }),
    { name: 'prayers.story.v1', storage: createJSONStorage(() => AsyncStorage) },
  ),
);
