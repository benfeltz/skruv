// Plays the game's sounds through Web Audio. A browser lets a page make sound only from a touch or a
// key, so the context is made on the first one and nothing plays before it; a phone call or the page
// going to the background stops it, and the next touch or the return starts it again.

/** The part of an AudioContext this uses, so a test can stand one in. */
export type Context = Pick<AudioContext, 'state' | 'resume' | 'suspend' | 'decodeAudioData' | 'createBufferSource' | 'createGain' | 'currentTime' | 'destination'>;

// How quickly a loop follows its level (s): slow enough that the switch is a fade, not a click.
const FADE_SECONDS = 0.3;
// A fade is over, to the ear, after this many times that.
const FADE_TAIL = 5;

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
 * `{ unlock, play, loop, track, suspend, resume }`: call `unlock` from every touch and key; `play(file, gain)`
 * starts a recording at once, and does nothing while the context isn't running or the recording isn't ready.
 * `loop(file, gain)` keeps a recording going round at that level and is cheap to call every frame. `track`
 * plays a decoded piece of music once; call it only after `unlock`.
 */
export function createSoundPlayer({ urls, createContext, load, onError = (error) => console.warn('sound:', error) }: SoundPlayerDeps) {
  // Fetched at once, decoded when there is a context to do it.
  const files = Object.entries(urls).map(([file, url]) => {
    const data = load(url);
    data.catch(() => {});
    return { file, data };
  });
  const buffers = new Map<string, AudioBuffer>();
  const loops = new Map<string, { level: GainNode; gain: number }>();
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
    loop(file: string, gain: number) {
      const going = loops.get(file);
      if (going ? going.gain === gain : gain === 0) return;
      const buffer = buffers.get(file);
      if (!context || context.state !== 'running' || !buffer) return;
      if (going) {
        going.gain = gain;
        going.level.gain.setTargetAtTime(gain, context.currentTime, FADE_SECONDS);
        return;
      }
      const source = context.createBufferSource();
      const level = context.createGain();
      source.buffer = buffer;
      source.loop = true;
      level.gain.value = 0;
      level.gain.setTargetAtTime(gain, context.currentTime, FADE_SECONDS);
      source.connect(level);
      level.connect(context.destination);
      source.start();
      loops.set(file, { level, gain });
    },
    /** Plays `buffer` once at `gain`, then calls `ended`; returns how to fade it out early, which never calls it. */
    track(buffer: AudioBuffer, gain: number, ended: () => void): () => void {
      if (!context) throw new Error('track: played before unlock');
      const playing = context;
      const source = playing.createBufferSource();
      const level = playing.createGain();
      source.buffer = buffer;
      level.gain.value = gain;
      source.connect(level);
      level.connect(playing.destination);
      source.onended = ended;
      source.start();
      return () => {
        source.onended = null;
        level.gain.setTargetAtTime(0, playing.currentTime, FADE_SECONDS);
        source.stop(playing.currentTime + FADE_SECONDS * FADE_TAIL);
      };
    },
    suspend: () => void context?.suspend().catch(onError),
    resume: start,
  };
}

export type SoundPlayer = ReturnType<typeof createSoundPlayer>;

const byName = (urls: Record<string, string>): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(urls).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]));

/** The recordings' URLs by file name, as the build serves them: the effects, the loops, and the music in its order. */
export const effectUrls = byName(import.meta.glob<string>('./effects/*', { eager: true, query: '?url', import: 'default' }));
export const ambienceUrls = byName(import.meta.glob<string>('./ambience/*', { eager: true, query: '?url', import: 'default' }));
export const musicUrls = byName(import.meta.glob<string>('./music/*', { eager: true, query: '?url', import: 'default' }));

/** Decodes music at `sampleRate`, whatever the speakers run at: a lower rate is a smaller track in memory. */
export const decodeMusic = (bytes: ArrayBuffer, sampleRate: number): Promise<AudioBuffer> => new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes);

/**
 * Tells iOS the game's sound is background sound: it mixes with the player's own music or podcast
 * and keeps quiet when the phone is on silent. Only Safari has the setting.
 */
export function playAsAmbient(nav: Navigator) {
  const { audioSession } = nav as Navigator & { audioSession?: { type: string } };
  if (audioSession) audioSession.type = 'ambient';
}
