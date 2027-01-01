// What the game sounds like, as rules: which recording plays for which moment, how loud, and how
// often. Pure: names and numbers only, the clock injected. src/sound/player.ts plays them, and
// src/main.ts ties them to the haptic cues (src/game/haptics.ts), so a moment that buzzes is heard.

import { SOUND, STAGE } from '../constants.js';
import { daylightAt, starlightAt } from './scenery.js';

/** A moment with a sound: every haptic cue, a part landing, and a page turning. */
export type SoundName = keyof typeof SOUND.effects;

/** One recording to play: its file in src/sound/effects/, and its level (0 to 1). */
export interface Take {
  file: string;
  gain: number;
}

/** Every recording's file name. */
export const effectFiles = (): string[] => Object.values(SOUND.effects).flatMap((effect) => [...effect.takes]);

/**
 * `next(name, strength)`: the take to play now, `strength` (0 to 1) of its level, or null when the same moment sounded less than its `gapMs` ago
 * (a fast crank never piles up). Takes go round in order, so one never plays twice running.
 */
export function createTakes({ now }: { now: () => number }) {
  const played = new Map<SoundName, { at: number; index: number }>();
  return {
    next(name: SoundName, strength = 1): Take | null {
      const { takes, gain, gapMs } = SOUND.effects[name];
      const last = played.get(name);
      const at = now();
      if (last && at - last.at < gapMs) return null;
      const index = last ? (last.index + 1) % takes.length : 0;
      played.set(name, { at, index });
      return { file: takes[index]!, gain: gain * strength };
    },
  };
}

/** A sound from outside the window. */
export type Ambience = keyof typeof SOUND.ambience;

/**
 * How loud `name` is at the sky's `phase`. Crickets come and go with the stars. Birds sing by day and are
 * done before the first star: full from sunrise to sunset, fading through dusk and back in through dawn.
 */
export function ambienceLevel(name: Ambience, phase: number): number {
  const { gain } = SOUND.ambience[name];
  if (name === 'crickets') return gain * starlightAt(phase);
  const { starsBelow } = STAGE.scenery;
  const sunrise = daylightAt(SUNRISE);
  return gain * Math.min(Math.max((daylightAt(phase) - starsBelow) / (sunrise - starsBelow), 0), 1);
}

/** The phase the sun rises at, a quarter of the way from midnight round to midnight. */
const SUNRISE = 0.25;

/** What the player switched on in the menu. */
export interface SoundSettings {
  sounds: boolean;
  music: boolean;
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
  return { sounds: !off('sounds'), music: !off('music') };
}
