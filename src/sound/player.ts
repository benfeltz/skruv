// Plays the game's sounds through Web Audio. A browser lets a page make sound only from a touch or a
// key, so the context is made on the first one and nothing plays before it; a phone call or the page
// going to the background stops it, and the next touch or the return starts it again.

/** The part of an AudioContext this uses, so a test can stand one in. */
export type Context = Pick<AudioContext, 'state' | 'resume' | 'suspend' | 'decodeAudioData' | 'createBufferSource' | 'createGain' | 'destination'>;

export interface SoundPlayerDeps {
  /** Recording name to its URL. */
  urls: Readonly<Record<string, string>>;
  /** Makes the context; called once, inside the first touch or key. */
  createContext: () => Context;
  load: (url: string) => Promise<ArrayBuffer>;
  /** Where a recording that can't be loaded or decoded goes; the game plays on without it. */
  onError?: (error: unknown) => void;
}

/**
 * `{ unlock, play, suspend, resume }`: call `unlock` from every touch and key; `play(file, gain)` starts a
 * recording at once, and does nothing while the context isn't running or the recording isn't ready.
 */
export function createSoundPlayer({ urls, createContext, load, onError = (error) => console.warn('sound:', error) }: SoundPlayerDeps) {
  // Fetched at once, decoded when there is a context to do it.
  const files = Object.entries(urls).map(([file, url]) => {
    const data = load(url);
    data.catch(() => {});
    return { file, data };
  });
  const buffers = new Map<string, AudioBuffer>();
  let context: Context | null = null;
  const start = () => void context?.resume().catch(onError);

  return {
    unlock() {
      if (!context) {
        const made = (context = createContext());
        for (const { file, data } of files) {
          data
            .then((bytes) => made.decodeAudioData(bytes))
            .then((buffer) => buffers.set(file, buffer))
            .catch(onError);
        }
      }
      if (context.state !== 'running') start();
    },
    play(file: string, gain: number) {
      const buffer = buffers.get(file);
      if (!context || context.state !== 'running' || !buffer) return;
      const source = context.createBufferSource();
      const level = context.createGain();
      source.buffer = buffer;
      level.gain.value = gain;
      source.connect(level);
      level.connect(context.destination);
      source.start();
    },
    suspend: () => void context?.suspend().catch(onError),
    resume: start,
  };
}

export type SoundPlayer = ReturnType<typeof createSoundPlayer>;

/** The effects' URLs by file name, as the build serves them. */
export const effectUrls: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(import.meta.glob<string>('./effects/*', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]),
);

/**
 * Tells iOS the game's sound is background sound: it mixes with the player's own music or podcast
 * and keeps quiet when the phone is on silent. Only Safari has the setting.
 */
export function playAsAmbient(nav: Navigator) {
  const { audioSession } = nav as Navigator & { audioSession?: { type: string } };
  if (audioSession) audioSession.type = 'ambient';
}
