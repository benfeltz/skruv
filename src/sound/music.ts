// The music: one audio element that plays the tracks round and round, a short rest between two, so the
// room is quiet now and then. Streamed rather than decoded whole: two minutes of stereo is 40 MB decoded.

/** The part of an audio element this uses, so a test can stand one in. */
export type MusicElement = Pick<HTMLAudioElement, 'src' | 'paused' | 'play' | 'pause' | 'addEventListener'>;

export interface MusicDeps {
  element: MusicElement;
  /** The tracks' URLs, in playing order. */
  tracks: readonly string[];
  /** The index of the track to open with. */
  first: number;
  /** The rest between two tracks, ms. */
  restMs: number;
  /** `setTimeout`-shaped: runs `fn` after `ms`, returns the cancel. */
  schedule: (fn: () => void, ms: number) => () => void;
  onError?: (error: unknown) => void;
}

/**
 * `{ unlock, setOn, setVisible }`: music plays while it is on, the page is visible and a touch or key has
 * unlocked it. Call `unlock` from every touch and key: it also starts music a phone call stopped. A track
 * that won't load is skipped; when none will, the music gives up.
 */
export function createMusic({ element, tracks, first, restMs, schedule, onError = (error) => console.warn('music:', error) }: MusicDeps) {
  let index = first % tracks.length;
  let on = false;
  let visible = true;
  let unlocked = false;
  let failures = 0;
  let cancelRest: (() => void) | null = null;
  let over = false;
  element.src = tracks[index]!;

  function advance() {
    over = false;
    index = (index + 1) % tracks.length;
    element.src = tracks[index]!;
  }

  function update() {
    if (!on || !visible || !unlocked || failures >= tracks.length) {
      cancelRest?.();
      cancelRest = null;
      if (!element.paused) element.pause();
      return;
    }
    if (cancelRest) return;
    // The rest was cut short by the page going away or the switch: straight on to the next track.
    if (over) advance();
    // A refusal (no touch yet, or a pause landing first) is retried by the next touch.
    if (element.paused) element.play().catch(() => {});
  }

  element.addEventListener('playing', () => {
    failures = 0;
  });
  element.addEventListener('ended', () => {
    over = true;
    cancelRest = schedule(() => {
      cancelRest = null;
      update();
    }, restMs);
  });
  element.addEventListener('error', () => {
    failures++;
    onError(`${tracks[index]} did not play`);
    advance();
    update();
  });

  return {
    unlock() {
      unlocked = true;
      update();
    },
    setOn(next: boolean) {
      on = next;
      update();
    },
    setVisible(next: boolean) {
      visible = next;
      update();
    },
  };
}
