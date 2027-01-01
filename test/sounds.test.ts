import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { SOUND } from '../src/constants.js';
import { CUE } from '../src/game/haptics.js';
import { createTakes, effectFiles, parseSettings } from '../src/game/sounds.js';
import { createSoundPlayer, effectUrls } from '../src/sound/player.js';
import type { Context } from '../src/sound/player.js';

describe('the recordings', () => {
  it('has every take the constants name, and no others', () => {
    const files = readdirSync(fileURLToPath(new URL('../src/sound/effects', import.meta.url))).sort();
    expect(effectFiles().sort()).toEqual(files);
    expect(Object.keys(effectUrls).sort()).toEqual(files);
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
    expect(parseSettings(text)).toEqual({ sounds: true });
  });

  it('remembers off', () => {
    expect(parseSettings(JSON.stringify({ sounds: false }))).toEqual({ sounds: false });
  });
});

describe('createSoundPlayer', () => {
  function setup() {
    const started: unknown[] = [];
    const context = {
      state: 'suspended',
      destination: {},
      resume: vi.fn(async () => void (context.state = 'running')),
      suspend: vi.fn(async () => void (context.state = 'suspended')),
      decodeAudioData: vi.fn(async (bytes: ArrayBuffer) => {
        if (!bytes.byteLength) throw new Error('empty');
        return { bytes };
      }),
      createGain: () => ({ gain: { value: 1 }, connect() {} }),
      createBufferSource: () => {
        const source = { buffer: null, connect() {}, start: () => started.push(source.buffer) };
        return source;
      },
    };
    const createContext = vi.fn(() => context as unknown as Context);
    const onError = vi.fn();
    const player = createSoundPlayer({ urls: { a: '/a', bad: '/bad' }, createContext, load: async (url) => new ArrayBuffer(url === '/bad' ? 0 : 1), onError });
    return { player, context, createContext, onError, started };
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
