// When a falling part has landed, and how hard. Pure: speeds in, numbers out. src/physics/world.ts asks it of
// every moving body after a step; src/main.ts turns the answer into a sound.

import { SOUND } from '../constants.js';

// A fall counts as stopped once less than this share of its speed is left.
const STOPPED_SHARE = 0.5;

/** How fast a body was falling when something stopped it, from its vertical speed before and after a step (down negative); 0 when it did not land. */
export function landingSpeed(before: number, after: number): number {
  return before < -SOUND.landing.minSpeed && after > before * STOPPED_SHARE ? -before : 0;
}

/** How loud a landing at `speed` is, 0 to 1. */
export function landingStrength(speed: number): number {
  return Math.min(speed / SOUND.landing.fullSpeed, 1);
}
