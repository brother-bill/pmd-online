import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { dungeonActorDepth } from '../../../shared/lib/pokemon-sprite/dungeon-depth';
import { KEEPER_FIRE_ART, KEEPER_FIRE_TEXTURES } from '../config/keeper-fire-art.config';
import { keeperFireFrame, lightKeeperFire, type KeeperFireArtLoader, type KeeperFireScene } from './keeper-fire';

/**
 * Ho-Oh's fire (owner R15): the flicker as plain frames, and the fire on a
 * stand-in scene (lit on its ring of stones, put out to the cold ring, the
 * animated strip once its row ships).
 */
const TUNE = BALANCE.keeperFire;

describe('keeperFireFrame', () => {
    it('flickers: the flames and the glow move from moment to moment, within the tuning', () => {
        const heights = Array.from({ length: 40 }, (_, i) => keeperFireFrame(i * 97, 1, false).tongues[2].height);
        expect(new Set(heights.map(h => h.toFixed(3))).size).toBeGreaterThan(10);
        const rest = TUNE.flame.heightPx;
        for (const h of heights) {
            expect(h).toBeGreaterThanOrEqual(rest * (1 - TUNE.flame.flickerShare) - 1e-9);
            expect(h).toBeLessThanOrEqual(rest * (1 + TUNE.flame.flickerShare) + 1e-9);
        }
        const radii = Array.from({ length: 20 }, (_, i) => keeperFireFrame(i * 211, 1, false).glow.radius);
        expect(new Set(radii.map(r => r.toFixed(3))).size).toBeGreaterThan(5);
    });

    it('is the same fire on every client: a pure function of the time', () => {
        expect(keeperFireFrame(1234, 1, false)).toEqual(keeperFireFrame(1234, 1, false));
    });

    it('stands tallest in the middle of the ring', () => {
        const tongues = keeperFireFrame(0, 1, true).tongues;
        expect(tongues).toHaveLength(TUNE.flame.tongues);
        const middle = tongues[Math.floor(tongues.length / 2)];
        expect(middle.height).toBeGreaterThan(tongues[0].height);
        expect(middle.height).toBeGreaterThan(tongues[tongues.length - 1].height);
    });

    it('rises embers while it burns', () => {
        const embers = keeperFireFrame(500, 1, false).embers;
        expect(embers).toHaveLength(TUNE.embers.count);
        for (const ember of embers) expect(ember.dy).toBeLessThan(0);
    });

    it('under Reduce motion: a steady flame at rest, a steady glow, no embers', () => {
        const a = keeperFireFrame(0, 1, true);
        const b = keeperFireFrame(4321, 1, true);
        expect(b).toEqual(a);
        expect(a.embers).toEqual([]);
        expect(a.glow).toEqual({ radius: TUNE.glow.radiusPx, alpha: TUNE.glow.alpha });
        for (const tongue of a.tongues) expect(tongue.lean).toBe(0);
    });

    it('has no flame, no light and no embers once out', () => {
        const out = keeperFireFrame(800, 0, false);
        for (const tongue of out.tongues) expect(tongue.height).toBe(0);
        expect(out.glow.alpha).toBe(0);
        expect(out.embers).toEqual([]);
    });
});

/** The stone ring's texture key, as the story's loader names it (`storyPropTextureKey('campfire')`). */
const RING = 'story-prop-Campfire.Flip';

/** A stand-in scene: every object it makes, the tweens and the clock; and a loader that has the art it is told it has. */
function fakeScene(has: readonly string[] = []) {
    const made: { kind: string; calls: string[]; active: boolean; alpha: number; destroy: () => void }[] = [];
    const object = (kind: string) => {
        const o = {
            kind,
            calls: [] as string[],
            active: true,
            alpha: 1,
            destroy: () => void (o.active = false),
        } as (typeof made)[number] & Record<string, unknown>;
        for (const name of ['setPosition', 'setDepth', 'setBlendMode', 'setOrigin', 'clear', 'fillStyle', 'fillEllipse', 'fillRect', 'fillTriangle', 'play', 'stop', 'setFrame', 'setVisible']) {
            o[name] = (...args: unknown[]) => {
                o.calls.push(`${name}(${args.join(',')})`);
                return o;
            };
        }
        o['setAlpha'] = (alpha: number) => {
            o.alpha = alpha;
            return o;
        };
        made.push(o);
        return o;
    };
    const counters: { onUpdate: () => void; stop: ReturnType<typeof vi.fn> }[] = [];
    const tweens = {
        add: vi.fn((config: { targets: Record<string, number>; alpha?: number; level?: number; onComplete?: () => void }) => {
            if (config.alpha !== undefined) config.targets['alpha'] = config.alpha;
            if (config.level !== undefined) config.targets['level'] = config.level;
            config.onComplete?.();
        }),
        addCounter: vi.fn((config: { onUpdate: () => void }) => {
            const counter = { onUpdate: config.onUpdate, stop: vi.fn() };
            counters.push(counter);
            return counter;
        }),
        killTweensOf: vi.fn(),
    };
    const time = { now: 1000 };
    const anims = { exists: vi.fn(() => false), create: vi.fn(), generateFrameNumbers: vi.fn(() => []) };
    const scene = {
        add: {
            graphics: () => object('graphics'),
            image: (x: number, y: number, key: string) => object(`image:${key}@${x},${y}`),
            sprite: (x: number, y: number, key: string) => object(`sprite:${key}@${x},${y}`),
        },
        tweens,
        time,
        anims,
    };
    const loader = {
        ring: vi.fn(async () => (has.includes(RING) ? RING : null)),
        strip: vi.fn(async (key: string) => has.includes(key)),
    } satisfies KeeperFireArtLoader;
    return { scene: scene as unknown as KeeperFireScene, made, counters, tweens, time, anims, loader };
}

const FOOT = { x: 120, y: 84 };

describe('lightKeeperFire', () => {
    it('lights on its ring of stones, sorted with the actors on its floor line, and draws flames over it', async () => {
        const { scene, made, loader } = fakeScene([RING]);
        const fire = await lightKeeperFire(scene, FOOT, { reducedMotion: () => false, loader });
        expect(fire.burning).toBe(true);
        // The strip is not shipped: never asked for.
        expect(loader.strip).not.toHaveBeenCalled();
        const ring = made.find(o => o.kind.startsWith('image:'))!;
        expect(ring.kind).toBe(`image:${RING}@${FOOT.x},${FOOT.y}`);
        expect(ring.calls).toContain(`setDepth(${dungeonActorDepth(FOOT.y) - 0.001})`);
        const graphics = made.filter(o => o.kind === 'graphics');
        expect(graphics).toHaveLength(2);
        expect(graphics[0].calls).toContain('setBlendMode(ADD)');
        expect(graphics[1].calls.some(call => call.startsWith('fillTriangle'))).toBe(true);
    });

    it('redraws every frame on the scene clock', async () => {
        const { scene, made, counters, time, loader } = fakeScene([RING]);
        await lightKeeperFire(scene, FOOT, { reducedMotion: () => false, loader });
        const flames = made.filter(o => o.kind === 'graphics')[1];
        flames.calls.length = 0;
        time.now += 120;
        counters[0].onUpdate();
        expect(flames.calls[0]).toBe('clear()');
        expect(flames.calls.some(call => call.startsWith('fillTriangle'))).toBe(true);
    });

    it('goes out to the cold ring: the flames and the light go, the stones stay', async () => {
        const { scene, made, counters, loader } = fakeScene([RING]);
        const fire = await lightKeeperFire(scene, FOOT, { reducedMotion: () => false, loader });
        await fire.out();
        expect(fire.burning).toBe(false);
        expect(counters[0].stop).toHaveBeenCalled();
        const [light, flames] = made.filter(o => o.kind === 'graphics');
        expect(flames.calls.slice(flames.calls.lastIndexOf('clear()') + 1).filter(call => call.startsWith('fillTriangle'))).toEqual([]);
        expect(light.calls.slice(light.calls.lastIndexOf('clear()') + 1)).toEqual([]);
        const ring = made.find(o => o.kind.startsWith('image:'))!;
        expect(ring.active).toBe(true);
        fire.destroy();
        expect(made.every(o => !o.active)).toBe(true);
    });

    it('burns without its ring when the stones will not load: the fire the lines talk to is never missing', async () => {
        const { scene, made, loader } = fakeScene([]);
        await lightKeeperFire(scene, FOOT, { reducedMotion: () => false, loader });
        expect(made.some(o => o.kind.startsWith('image:'))).toBe(false);
        expect(made.filter(o => o.kind === 'graphics')).toHaveLength(2);
    });

    it('asks for nothing the CDN does not have: the animated strip only once its row ships', async () => {
        expect(KEEPER_FIRE_ART.animated.shipped).toBe(false);
        const shipped = { ...KEEPER_FIRE_ART.animated, shipped: true };
        const { scene, made, anims, loader } = fakeScene([KEEPER_FIRE_TEXTURES.animated]);
        await lightKeeperFire(scene, FOOT, { reducedMotion: () => false, art: shipped, loader });
        expect(loader.strip).toHaveBeenCalledWith(KEEPER_FIRE_TEXTURES.animated, shipped.file, { frameWidth: shipped.frameSize.w, frameHeight: shipped.frameSize.h });
        const strip = made.find(o => o.kind.startsWith('sprite:'))!;
        expect(strip.kind).toBe(`sprite:${KEEPER_FIRE_TEXTURES.animated}@${FOOT.x},${FOOT.y + 16}`);
        expect(strip.calls).toContain(`play(${KEEPER_FIRE_TEXTURES.loop})`);
        expect(anims.create).toHaveBeenCalledWith(expect.objectContaining({ key: KEEPER_FIRE_TEXTURES.loop, frameRate: shipped.fps, repeat: -1 }));
        // The strip carries its own flames: only the light is drawn.
        expect(made.filter(o => o.kind === 'graphics')).toHaveLength(1);
    });

    it('holds the strip still under Reduce motion', async () => {
        const shipped = { ...KEEPER_FIRE_ART.animated, shipped: true };
        const { scene, made, loader } = fakeScene([KEEPER_FIRE_TEXTURES.animated]);
        await lightKeeperFire(scene, FOOT, { reducedMotion: () => true, art: shipped, loader });
        const strip = made.find(o => o.kind.startsWith('sprite:'))!;
        expect(strip.calls.some(call => call.startsWith('play('))).toBe(false);
    });

    it('is a state only on a scene that cannot draw', async () => {
        const { loader } = fakeScene();
        const fire = await lightKeeperFire({} as KeeperFireScene, FOOT, { reducedMotion: () => false, loader });
        expect(fire.burning).toBe(true);
        await fire.out();
        expect(fire.burning).toBe(false);
    });
});
