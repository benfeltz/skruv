import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { SOUND } from '../src/constants.js';
import { CUE } from '../src/game/haptics.js';
import { ambienceLevel, createTakes, effectFiles, parseSettings } from '../src/game/sounds.js';
import { createMusic } from '../src/sound/music.js';
import { ambienceUrls, createSoundPlayer, effectUrls, musicUrls } from '../src/sound/player.js';
import type { Context } from '../src/sound/player.js';

describe('the recordings', () => {
  it('has every take the constants name, and no others', () => {
    const files = readdirSync(fileURLToPath(new URL('../src/sound/effects', import.meta.url))).sort();
    expect(effectFiles().sort()).toEqual(files);
    expect(Object.keys(effectUrls).sort()).toEqual(files);
  });

  it('has both loops, and five tracks in order', () => {
    expect(Object.keys(ambienceUrls).sort()).toEqual(Object.values(SOUND.ambience).map(({ file }) => file).sort());
    expect(Object.keys(musicUrls)).toEqual(['1-morning.mp3', '2-waltz.mp3', '3-dollhouse.mp3', '4-afternoon.mp3', '5-evening.mp3']);
  });

  it('gives every haptic cue a sound', () => {
    for (const cue of Object.values(CUE)) expect(SOUND.effects[cue].takes.length).toBeGreaterThan(0);
  });
});

describe('createTakes', () => {
  it("goes round the takes, at the moment's level", () => {
    let time = 0;
    const takes = createTakes({ now: () => (time += 1000) });
    const { takes: files, gain } = SOUND.effects.tick;
    const round = [...files, files[0]!];
    expect(round.map(() => takes.next('tick'))).toEqual(round.map((file) => ({ file, gain })));
  });

  it('drops a repeat inside the gap, and only of the same moment', () => {
    let time = 0;
    const takes = createTakes({ now: () => time });
    expect(takes.next('tick')).not.toBeNull();
    time = SOUND.effects.tick.gapMs - 1;
    expect(takes.next('tick')).toBeNull();
    expect(takes.next('home')).not.toBeNull();
    time = SOUND.effects.tick.gapMs;
    expect(takes.next('tick')?.file).toBe(SOUND.effects.tick.takes[1]);
  });
});

describe('parseSettings', () => {
  it.each([null, '', '{', 'null', '[]', '{}', '{"sounds":"no"}'])('is on for %j', (text) => {
    expect(parseSettings(text)).toEqual({ sounds: true, music: true });
  });

  it('remembers each switch', () => {
    for (const settings of [{ sounds: false, music: true }, { sounds: true, music: false }]) expect(parseSettings(JSON.stringify(settings))).toEqual(settings);
  });

  it('leaves music on for a player who turned sounds off before there was any', () => {
    expect(parseSettings('{"sounds":false}')).toEqual({ sounds: false, music: true });
  });
});

describe('ambienceLevel', () => {
  const { birds, crickets } = SOUND.ambience;
  it('is birds from sunrise to sunset and crickets at midnight', () => {
    for (const phase of [0.25, 0.5, 0.75]) expect([ambienceLevel('birds', phase), ambienceLevel('crickets', phase)]).toEqual([birds.gain, 0]);
    expect([ambienceLevel('birds', 0), ambienceLevel('crickets', 0)]).toEqual([0, crickets.gain]);
  });

  it('never has both at once, and fades each', () => {
    const levels = Array.from({ length: 1000 }, (_, i) => [ambienceLevel('birds', i / 1000), ambienceLevel('crickets', i / 1000)] as const);
    expect(levels.every(([b, c]) => b === 0 || c === 0)).toBe(true);
    expect(levels.some(([b]) => b > 0 && b < birds.gain)).toBe(true);
    expect(levels.some(([, c]) => c > 0 && c < crickets.gain)).toBe(true);
  });
});

describe('createMusic', () => {
  function setup({ refuse = false } = {}) {
    const listeners: Record<string, () => void> = {};
    const element = {
      src: '',
      paused: true,
      play: vi.fn(async () => {
        if (refuse) throw new Error('NotAllowedError');
        element.paused = false;
        listeners.playing?.();
      }),
      pause: vi.fn(() => void (element.paused = true)),
      addEventListener: (type: string, fn: () => void) => void (listeners[type] = fn),
    };
    let rest: (() => void) | null = null;
    const onError = vi.fn();
    const music = createMusic({
      element: element as unknown as HTMLAudioElement,
      tracks: ['a', 'b', 'c'],
      first: 1,
      restMs: 10,
      schedule: (fn) => {
        rest = fn;
        return () => void (rest = null);
      },
      onError,
    });
    const end = () => {
      element.paused = true;
      listeners.ended!();
    };
    return { music, element, end, fail: () => listeners.error!(), rested: () => rest?.(), resting: () => rest !== null, onError };
  }

  it('waits for a touch, then plays from the first track round to the start again', () => {
    const { music, element, end, rested } = setup();
    music.setOn(true);
    expect(element.play).not.toHaveBeenCalled();
    music.unlock();
    const heard = [element.src];
    for (let i = 0; i < 3; i++) {
      end();
      rested();
      heard.push(element.src);
      expect(element.paused).toBe(false);
    }
    expect(heard).toEqual(['b', 'c', 'a', 'b']);
  });

  it('keeps the rest through a touch', () => {
    const { music, element, end, resting } = setup();
    music.setOn(true);
    music.unlock();
    end();
    music.unlock();
    expect(element.paused).toBe(true);
    expect(resting()).toBe(true);
  });

  it('pauses and picks up where it was, for the switch and for a hidden page', () => {
    const { music, element } = setup();
    music.setOn(true);
    music.unlock();
    for (const set of [music.setOn, music.setVisible]) {
      set(false);
      expect(element.paused).toBe(true);
      set(true);
      expect([element.paused, element.src]).toEqual([false, 'b']);
    }
  });

  it('goes on to the next track when the page was hidden during a rest', () => {
    const { music, element, end, resting } = setup();
    music.setOn(true);
    music.unlock();
    end();
    music.setVisible(false);
    expect(resting()).toBe(false);
    music.setVisible(true);
    expect([element.paused, element.src]).toEqual([false, 'c']);
  });

  it('skips a track that will not load, and gives up when none will', () => {
    const { music, element, fail, onError } = setup({ refuse: true });
    music.setOn(true);
    music.unlock();
    fail();
    expect(element.src).toBe('c');
    fail();
    fail();
    const tries = element.play.mock.calls.length;
    music.unlock();
    expect(element.play).toHaveBeenCalledTimes(tries);
    expect(onError).toHaveBeenCalledTimes(3);
  });
});

describe('createSoundPlayer', () => {
  function setup() {
    const started: unknown[] = [];
    const fade = vi.fn();
    const context = {
      state: 'suspended',
      currentTime: 0,
      destination: {},
      resume: vi.fn(async () => void (context.state = 'running')),
      suspend: vi.fn(async () => void (context.state = 'suspended')),
      decodeAudioData: vi.fn(async (bytes: ArrayBuffer) => {
        if (!bytes.byteLength) throw new Error('empty');
        return { bytes };
      }),
      createGain: () => ({ gain: { value: 1, setTargetAtTime: fade }, connect() {} }),
      createBufferSource: () => {
        const source = { buffer: null, connect() {}, start: () => started.push(source.buffer) };
        return source;
      },
    };
    const createContext = vi.fn(() => context as unknown as Context);
    const onError = vi.fn();
    const player = createSoundPlayer({ urls: { a: '/a', bad: '/bad' }, createContext, load: async (url) => new ArrayBuffer(url === '/bad' ? 0 : 1), onError });
    return { player, context, createContext, onError, started, fade };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  it('makes no context and no sound before the first touch', async () => {
    const { player, createContext, started } = setup();
    await settle();
    player.play('a', 1);
    player.resume();
    expect(createContext).not.toHaveBeenCalled();
    expect(started).toEqual([]);
  });

  it('plays once unlocked, and makes one context however many touches', async () => {
    const { player, createContext, started } = setup();
    player.unlock();
    await settle();
    player.unlock();
    player.play('a', 1);
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(started).toHaveLength(1);
  });

  it('starts again on the next touch after an interruption', async () => {
    const { player, context, started } = setup();
    player.unlock();
    await settle();
    player.suspend();
    player.play('a', 1);
    expect(started).toEqual([]);
    player.unlock();
    expect(context.state).toBe('running');
    player.play('a', 1);
    expect(started).toHaveLength(1);
  });

  it('starts a loop once, and only fades it after', async () => {
    const { player, started, fade } = setup();
    player.unlock();
    await settle();
    player.loop('a', 0);
    expect(started).toHaveLength(0);
    for (const gain of [0.2, 0.2, 0.1, 0]) player.loop('a', gain);
    expect(started).toHaveLength(1);
    expect(fade.mock.calls.map(([gain]) => gain)).toEqual([0.2, 0.1, 0]);
  });

  it('reports a recording that will not decode and plays the rest', async () => {
    const { player, onError, started } = setup();
    player.unlock();
    await settle();
    expect(onError).toHaveBeenCalledTimes(1);
    player.play('bad', 1);
    player.play('a', 1);
    expect(started).toHaveLength(1);
  });
});
