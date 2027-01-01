// The music: the tracks played round and round, a short rest between two, so the room is quiet now and then.
// It goes through the same Web Audio context as every other sound (src/sound/player.ts), as Marble Horde's
// does: one touch unlocks both, and a hidden page pauses both. Never an <audio> element, which iOS unlocks
// by rules of its own. Only the track playing is held decoded, since one is about 30 MB.

export interface MusicDeps<Track> {
  /** The tracks' URLs, in playing order. */
  urls: readonly string[];
  /** The index of the track to open with. */
  first: number;
  /** The rest between two tracks, ms. */
  restMs: number;
  /** Fetches and decodes one track. */
  load: (url: string) => Promise<Track>;
  /** Plays a track once and calls `ended` at its end; returns how to fade it out early, which never calls `ended`. */
  play: (track: Track, ended: () => void) => () => void;
  /** `setTimeout`-shaped: runs `fn` after `ms`, returns the cancel. */
  schedule: (fn: () => void, ms: number) => () => void;
  onError?: (error: unknown) => void;
}

/**
 * `{ unlock, setOn }`: music plays while it is on, from the first `unlock` (a touch or a key; further ones do
 * nothing). Switched off it fades out, and switched on again it opens with the next track. A track that won't
 * load is skipped; when none will, the music gives up until it is switched on again.
 */
export function createMusic<Track>({ urls, first, restMs, load, play, schedule, onError = (error) => console.warn('music:', error) }: MusicDeps<Track>) {
  let index = first % urls.length;
  let on = false;
  let unlocked = false;
  let failures = 0;
  // Ends whatever is going on: a load, a track or a rest. Null while there is nothing to end.
  let stop: (() => void) | null = null;

  function next() {
    const url = urls[index]!;
    index = (index + 1) % urls.length;
    let dropped = false;
    stop = () => (dropped = true);
    load(url).then(
      (track) => {
        if (dropped) return;
        failures = 0;
        stop = play(track, () => (stop = schedule(next, restMs)));
      },
      (error: unknown) => {
        if (dropped) return;
        onError(error);
        if (++failures < urls.length) next();
      },
    );
  }

  function update() {
    if (on && unlocked) {
      if (!stop) next();
      return;
    }
    stop?.();
    stop = null;
    failures = 0;
  }

  return {
    unlock() {
      unlocked = true;
      update();
    },
    setOn(value: boolean) {
      on = value;
      update();
    },
  };
}
