// What the game sounds like, as rules: which recording plays for which moment, how loud, and how
// often. Pure: names and numbers only, the clock injected. src/sound/player.ts plays them, and
// src/main.ts ties them to the haptic cues (src/game/haptics.ts), so a moment that buzzes is heard.

import { SOUND } from '../constants.js';

/** A moment with a sound: every haptic cue, and a page turning. */
export type SoundName = keyof typeof SOUND.effects;

/** One recording to play: its file in src/sound/effects/, and its level (0 to 1). */
export interface Take {
  file: string;
  gain: number;
}

/** Every recording's file name. */
export const effectFiles = (): string[] => Object.values(SOUND.effects).flatMap((effect) => [...effect.takes]);

/**
 * `next(name)`: the take to play now, or null when the same moment sounded less than its `gapMs` ago
 * (a fast crank never piles up). Takes go round in order, so one never plays twice running.
 */
export function createTakes({ now }: { now: () => number }) {
  const played = new Map<SoundName, { at: number; index: number }>();
  return {
    next(name: SoundName): Take | null {
      const { takes, gain, gapMs } = SOUND.effects[name];
      const last = played.get(name);
      const at = now();
      if (last && at - last.at < gapMs) return null;
      const index = last ? (last.index + 1) % takes.length : 0;
      played.set(name, { at, index });
      return { file: takes[index]!, gain };
    },
  };
}

/** What the player switched on in the menu. */
export interface SoundSettings {
  sounds: boolean;
}

/** The stored settings; anything missing or unreadable is on. */
export function parseSettings(text: string | null): SoundSettings {
  let stored: unknown = null;
  try {
    stored = JSON.parse(text ?? 'null');
  } catch {
    // Not ours, or cut short: the defaults.
  }
  const off = (key: keyof SoundSettings) => typeof stored === 'object' && stored !== null && (stored as Record<string, unknown>)[key] === false;
  return { sounds: !off('sounds') };
}
