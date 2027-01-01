import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { SOUND } from '../src/constants.js';
import { CUE } from '../src/game/haptics.js';
import { ambienceLevel, createTakes, effectFiles, parseSettings } from '../src/game/sounds.js';
import { landingSpeed, landingStrength } from '../src/game/landing.js';
import { createPhysicsWorld } from '../src/physics/world.js';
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

describe('a landing', () => {
  const { minSpeed, fullSpeed } = SOUND.landing;
  it('is a fall cut short, never a slow settle, a fall still going, or a rise', () => {
    expect(landingSpeed(-2, 0)).toBe(2);
    expect(landingSpeed(-2, 0.1)).toBe(2);
    for (const [before, after] of [[-minSpeed / 2, 0], [-2, -2.1], [-2, -1.9], [1, 0], [0, 0]] as const) expect(landingSpeed(before, after)).toBe(0);
  });

  it('is louder the harder it is, up to full', () => {
    expect(landingStrength(fullSpeed)).toBe(1);
    expect(landingStrength(fullSpeed * 3)).toBe(1);
    expect(landingStrength(minSpeed)).toBeGreaterThan(0);
    expect(landingStrength(1)).toBeLessThan(landingStrength(2));
    expect(createTakes({ now: () => 0 }).next('thud', 0.5)!.gain).toBe(SOUND.effects.thud.gain / 2);
  });

  it('is heard once from the physics, as hard as the fall, and not from a part in the hand', async () => {
    const physics = await createPhysicsWorld();
    const heard: [number, number][] = [];
    physics.onLand((speed, mass) => heard.push([speed, mass]));
    const mesh = { position: { set() {} }, quaternion: { set() {} } };
    const body = physics.register(mesh, { halfExtents: [0.1, 0.02, 0.1], mass: 2, position: [0, 0.5, 0], rotation: [0, 0, 0, 1] });
    const run = (frames: number) => {
      for (let i = 0; i < frames; i++) physics.step(1 / 60);
    };
    run(120);
    expect(heard).toHaveLength(1);
    expect(heard[0]![0]).toBeGreaterThan(2);
    expect(heard[0]![1]).toBeCloseTo(2);
    physics.grab(body);
    for (let y = 0.5; y > 0.1; y -= 0.05) {
      physics.move(body, [0, y, 0]);
      run(1);
    }
    run(5);
    expect(heard).toHaveLength(1);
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
  function setup({ broken = [] as string[] } = {}) {
    const heard: string[] = [];
    const faded: string[] = [];
    let ended: (() => void) | null = null;
    let rest: (() => void) | null = null;
    const onError = vi.fn();
    const music = createMusic({
      urls: ['a', 'b', 'c'],
      first: 1,
      restMs: 10,
      load: async (url) => {
        if (broken.includes(url)) throw new Error(url);
        return url;
      },
      play: (track, done) => {
        heard.push(track);
        ended = done;
        return () => void faded.push(track);
      },
      schedule: (fn) => {
        rest = fn;
        return () => void (rest = null);
      },
      onError,
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    return { music, heard, faded, onError, settle, end: () => ended!(), rested: () => rest!(), resting: () => rest !== null };
  }

  it('waits for a touch, then plays round to the start again, resting between', async () => {
    const { music, heard, settle, end, rested } = setup();
    music.setOn(true);
    await settle();
    expect(heard).toEqual([]);
    music.unlock();
    await settle();
    for (let i = 0; i < 3; i++) {
      end();
      await settle();
      expect(heard).toHaveLength(i + 1);
      rested();
      await settle();
    }
    expect(heard).toEqual(['b', 'c', 'a', 'b']);
  });

  it('starts one track however many touches, while loading, playing and resting', async () => {
    const { music, heard, settle, end, resting } = setup();
    music.setOn(true);
    music.unlock();
    music.unlock();
    await settle();
    music.unlock();
    end();
    music.unlock();
    await settle();
    expect(heard).toEqual(['b']);
    expect(resting()).toBe(true);
  });

  it('fades out when switched off, and opens with the next track when switched on', async () => {
    const { music, heard, faded, settle } = setup();
    music.setOn(true);
    music.unlock();
    await settle();
    music.setOn(false);
    expect(faded).toEqual(['b']);
    music.setOn(true);
    await settle();
    expect(heard).toEqual(['b', 'c']);
  });

  it('plays nothing when switched off during a load or a rest', async () => {
    const { music, heard, settle, end, resting } = setup();
    music.setOn(true);
    music.unlock();
    music.setOn(false);
    await settle();
    expect(heard).toEqual([]);
    music.setOn(true);
    await settle();
    end();
    music.setOn(false);
    expect(resting()).toBe(false);
  });

  it('skips a track that will not load', async () => {
    const { music, heard, onError, settle } = setup({ broken: ['b'] });
    music.setOn(true);
    music.unlock();
    await settle();
    expect(heard).toEqual(['c']);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('gives up when none will, until it is switched on again', async () => {
    const { music, onError, settle } = setup({ broken: ['a', 'b', 'c'] });
    music.setOn(true);
    music.unlock();
    await settle();
    music.unlock();
    await settle();
    expect(onError).toHaveBeenCalledTimes(3);
    music.setOn(false);
    music.setOn(true);
    await settle();
    expect(onError).toHaveBeenCalledTimes(6);
  });
});

describe('createSoundPlayer', () => {
  function setup() {
    const started: unknown[] = [];
    const fade = vi.fn();
    const sources: { onended: (() => void) | null }[] = [];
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
        const source = { buffer: null, onended: null, connect() {}, stop() {}, start: () => started.push(source.buffer) };
        sources.push(source);
        return source;
      },
    };
    const createContext = vi.fn(() => context as unknown as Context);
    const onError = vi.fn();
    const player = createSoundPlayer({ urls: { a: '/a', bad: '/bad' }, createContext, load: async (url) => new ArrayBuffer(url === '/bad' ? 0 : 1), onError });
    return { player, context, createContext, onError, started, fade, sources };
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

  it('plays a track to its end, or fades it without calling it ended', () => {
    const { player, sources, fade } = setup();
    player.unlock();
    const ended = vi.fn();
    player.track({} as AudioBuffer, 0.5, ended);
    sources[0]!.onended!();
    expect(ended).toHaveBeenCalledTimes(1);
    player.track({} as AudioBuffer, 0.5, ended)();
    expect(sources[1]!.onended).toBeNull();
    expect(fade).toHaveBeenLastCalledWith(0, 0, expect.any(Number));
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
