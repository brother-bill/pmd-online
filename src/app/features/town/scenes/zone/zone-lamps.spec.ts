import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import OBJECTS from '../../../../../testing/fixtures/objects-manifest.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import type { ColliderSpec, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { lampThreshold } from '../../../../shared/lib/lighting/lamp-lights';
import { lightLuma, lightMapAt, presentLights } from '../../../../shared/lib/lighting/light-map';
import type { Rgb } from '../../../../shared/lib/lighting/light-map';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import type { SheetEntry } from '../../../../shared/lib/rendering/sheet-manifest';
import type { ZoneAmbienceLamp } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodAmbientAt } from '../../../../shared/lib/zone-ambience/zone-mood';
import { ZoneLamps, zoneLampLights } from './zone-lamps';
import { colliderCovers, zoneLampFootprint } from './zone-lamp-footprint';
import type { ZoneLampsHost } from './zone-lamps';

// The plain mock on purpose: no `LightMapLayer` here. Its module binds the
// first spec file's Phaser for the whole worker (`isolate: false`), and
// `zone-night.spec.ts` asserts on its own earcut. The map is read through
// `lightMapAt`, the sum `LightMapLayer.sample` answers with; the night's
// own wiring of the lamps is in that spec.
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

const NOON = 12 * 60;
const MIDNIGHT = 23 * 60;
const SHEETS = new Map((OBJECTS.sheets as SheetEntry[]).map(sheet => [sheet.key, sheet]));

/** The lamp art the task names, every key real in the objects manifest. */
const LAMP_ART = [
    'Garden_Lantern_Post.None', 'Lantern_Stone.None', 'Lantern_Paper.None', 'Festival_Lantern_Stand.None',
    'Guild_Lantern.None', 'Crafted_Iron_Lantern.None', 'Beach_Tiki_Torch.None', 'Beach_Shell_Lamp.None',
    'Campfire.Flip', 'Campfire_Set.None', 'Crystal_Lamp.None', 'Crystal_Glow_Shroom.None', 'Crystal_Cluster.None',
];

const POST: ZoneAmbienceLamp = {
    id: 'post', sheet: 'Garden_Lantern_Post.None', x: 60, y: 100,
    lightOffset: { x: 0, y: -30 }, radius: 40, color: '#ffcc66',
};
const SHROOM: ZoneAmbienceLamp = {
    id: 'shroom', sheet: 'Crystal_Glow_Shroom.None', x: 150, y: 120,
    lightOffset: { x: 0, y: -10 }, radius: 30, color: '#66ccff',
};
/** By its entity name: `objectSheetFor` finds `Campfire.Flip`. */
const FIRE: ZoneAmbienceLamp = {
    id: 'fire', sheet: 'Campfire', x: 30, y: 40, lightOffset: { x: 0, y: -8 }, radius: 50, color: '#ff8833',
};
/** A rock shelf the campfire sits on: already a map collider. */
const SHELF: ColliderSpec = { kind: 'rect', x: 10, y: 30, w: 40, h: 20 };

interface FakeOptions {
    /** Sheets whose atlas will not load. */
    failing?: readonly string[];
    /** Hold every load until `release()`. */
    held?: boolean;
}

interface FakeSprite {
    x: number;
    y: number;
    texture: string;
    frame: string;
    depth: number;
    origin: number[];
    name: string;
    destroyed: boolean;
    setOrigin(ox: number, oy: number): FakeSprite;
    setDepth(depth: number): FakeSprite;
    setName(name: string): FakeSprite;
    destroy: ReturnType<typeof vi.fn>;
}

/** A fake scene and the objects sheets: what `ZoneLamps` draws through. */
function fake(options: FakeOptions = {}) {
    const events = new EventEmitter();
    const textures = new Set<string>();
    const sprites: FakeSprite[] = [];
    function makeSprite(x: number, y: number, texture: string, frame: string): FakeSprite {
        const sprite: FakeSprite = {
            x, y, texture, frame, depth: 0, origin: [0.5, 0.5], name: '', destroyed: false,
            setOrigin: (ox: number, oy: number) => Object.assign(sprite, { origin: [ox, oy] }),
            setDepth: (depth: number) => Object.assign(sprite, { depth }),
            setName: (name: string) => Object.assign(sprite, { name }),
            destroy: vi.fn(() => { sprite.destroyed = true; }),
        };
        sprites.push(sprite);
        return sprite;
    }
    const scene = {
        events,
        time: { now: 0 },
        textures: { exists: (key: string) => textures.has(key), createCanvas: () => null },
        add: { sprite: makeSprite },
    };
    const releases: (() => void)[] = [];
    const textureKey = (category: string, key: string) => `${category}:${key}`;
    const ensureLoaded = vi.fn((_scene: unknown, category: string, key: string) => {
        const finish = (): boolean => {
            if (options.failing?.includes(key)) return false;
            textures.add(textureKey(category, key));
            return true;
        };
        if (!options.held) return Promise.resolve(finish());
        return new Promise<boolean>(resolve => releases.push(() => resolve(finish())));
    });
    const loader = {
        exists: (_category: string, key: string) => SHEETS.has(key),
        get: (_category: string, key: string) => SHEETS.get(key),
        ensureLoaded,
        textureKey,
    } as unknown as ZoneLampsHost['loader'];
    const solids: { rect: MapRect; destroy: ReturnType<typeof vi.fn> }[] = [];
    let alive = true;
    const host = (colliders: readonly ColliderSpec[] = []): ZoneLampsHost => ({
        loader,
        colliders: () => colliders,
        addSolid: rect => {
            const solid = { rect, destroy: vi.fn() };
            solids.push(solid);
            return solid;
        },
        alive: () => alive,
    });
    return {
        scene: scene as unknown as Phaser.Scene, events, sprites, solids, ensureLoaded, host,
        release: () => { for (const release of releases.splice(0)) release(); },
        end: () => { alive = false; },
    };
}

/**
 * What the zone's night map holds at `x, y` for these lamps at `minute`: the
 * temperate grade as ambient, the lamps' lights let in by the evening
 * (`presentLights`), summed as `LightMapLayer.sample` sums them.
 */
function mapAt(lamps: ZoneLamps, minute: number, x: number, y: number): Rgb {
    const frame = lightingAtMinute(minute, {});
    return lightMapAt(x, y, zoneMoodAmbientAt('temperate', minute, {}), presentLights(lamps.lights(), frame.duskMix));
}

describe('zone lamps: the art', () => {
    it('names only real objects-manifest art for the lamps a sidecar can place', () => {
        for (const key of LAMP_ART) expect(SHEETS.get(key), key).toBeDefined();
    });

    it('stands each lamp on its foot from its objects sheet, y-sorted by that foot, one load per sheet', async () => {
        const f = fake();
        const twin: ZoneAmbienceLamp = { ...POST, id: 'post-2', x: 90, y: 80 };
        const lamps = new ZoneLamps(f.scene, [POST, twin, FIRE], f.host());
        await lamps.ready;
        expect(f.ensureLoaded).toHaveBeenCalledTimes(2);
        expect(f.ensureLoaded.mock.calls.map(call => call[2])).toEqual(['Garden_Lantern_Post.None', 'Campfire.Flip']);
        const post = f.sprites.find(s => s.name === 'zone-lamp:post')!;
        expect(post).toMatchObject({ x: 60, y: 100, texture: 'objects:Garden_Lantern_Post.None', frame: 'Garden_Lantern_Post.None_000_000.png' });
        // The art's bottom edge is the foot, and the foot is its sort row.
        expect(post.origin).toEqual([0.5, 1]);
        expect(post.depth).toBe(districtPropDepth(100));
        expect(f.sprites.find(s => s.name === 'zone-lamp:post-2')!.depth).toBeLessThan(post.depth);
        expect(lamps.report().map(row => [row.id, row.sheet, row.state])).toEqual([
            ['post', 'Garden_Lantern_Post.None', 'mounted'],
            ['post-2', 'Garden_Lantern_Post.None', 'mounted'],
            ['fire', 'Campfire.Flip', 'mounted'],
        ]);
        expect(lamps.issues()).toEqual([]);
    });
});

describe('zone lamps: the schedule', () => {
    it('is out by day and lit by night, settling the hour it is found at without a sputter', async () => {
        const f = fake();
        const lamps = new ZoneLamps(f.scene, [POST, SHROOM], f.host());
        await lamps.ready;
        lamps.update(0, 0, false);
        expect(lamps.report().every(row => !row.lit && row.level === 0)).toBe(true);
        expect(lamps.lights().every(light => light.level === 0)).toBe(true);

        const late = new ZoneLamps(f.scene, [POST, SHROOM], f.host());
        await late.ready;
        late.update(1, 5000, false);
        for (const row of late.report()) {
            expect(row.lit).toBe(true);
            expect(row.level).toBeGreaterThan(1 - BALANCE.lampLights.flickerAmount - 1e-9);
        }
    });

    it('comes on staggered at its own dusk threshold, with a soft rise', async () => {
        const f = fake();
        const lamps = new ZoneLamps(f.scene, [POST, SHROOM], f.host());
        await lamps.ready;
        const [first, second] = [POST, SHROOM].sort((a, b) => lampThreshold(a.id) - lampThreshold(b.id));
        expect(lampThreshold(first.id)).not.toBe(lampThreshold(second.id));
        lamps.update(0, 0, false);
        const between = (lampThreshold(first.id) + lampThreshold(second.id)) / 2;
        lamps.update(between, 1000, false);
        const row = (id: string) => lamps.report().find(r => r.id === id)!;
        expect(row(first.id).lit).toBe(true);
        expect(row(second.id).lit).toBe(false);
        // The rise: nothing yet at the moment it catches, then up to full.
        expect(row(first.id).level).toBe(0);
        const levels: number[] = [];
        for (let t = 1000; t <= 4000; t += 50) {
            lamps.update(between, t, false);
            levels.push(row(first.id).level);
        }
        expect(levels.some(level => level > 0 && level < 0.9)).toBe(true);
        expect(levels.at(-1)).toBeGreaterThan(0.9);
    });

    it('flickers in the light when lit, and is steady with no rise under reduced motion', async () => {
        const f = fake();
        const lamps = new ZoneLamps(f.scene, [POST], f.host());
        await lamps.ready;
        lamps.update(1, 0, false);
        const moving = new Set<number>();
        for (let t = 0; t < 10_000; t += 250) {
            lamps.update(1, t, false);
            moving.add(lamps.report()[0].level);
        }
        expect(moving.size).toBeGreaterThan(5);

        const still = new ZoneLamps(f.scene, [POST], f.host());
        await still.ready;
        still.update(0, 0, true);
        still.update(1, 100, true);
        // Lit at once, at full, and held there.
        for (let t = 100; t < 10_000; t += 250) {
            still.update(1, t, true);
            expect(still.report()[0]).toMatchObject({ lit: true, level: 1, reach: 1 });
        }
    });
});

describe('zone lamps: the light map', () => {
    it('lays a head at the flame and a pool round the foot, in the sidecar colour', () => {
        const [head, pool] = zoneLampLights(POST, 0.8, 1.02);
        const tuning = BALANCE.zoneNight.lamps;
        expect(head).toEqual({
            id: 'lamp:post', x: 60, y: 70, radius: 40 * 1.02, baseRadius: 40,
            colour: 0xffcc66, level: 0.8, strength: tuning.headStrength,
        });
        expect(pool).toEqual({
            id: 'lamp:post:pool', x: 60, y: 100, radius: 40 * tuning.pool.radiusScale * 1.02,
            baseRadius: 40 * tuning.pool.radiusScale, colour: 0xffcc66, level: 0.8, strength: tuning.pool.strength,
        });
    });

    it("lights the zone's night map round each lamp by night, each in its own colour, and nothing by day", async () => {
        const f = fake();
        const lamps = new ZoneLamps(f.scene, [POST, SHROOM], f.host());
        await lamps.ready;
        lamps.update(lightingAtMinute(MIDNIGHT, {}).duskMix, 5000, false);
        expect(lamps.lights().map(light => light.id)).toEqual(['lamp:post', 'lamp:post:pool', 'lamp:shroom', 'lamp:shroom:pool']);
        const far = lightLuma(mapAt(lamps, MIDNIGHT, 195, 5));
        expect(lightLuma(mapAt(lamps, MIDNIGHT, 60, 70))).toBeGreaterThan(far + 0.3);
        // The pool lights the ground at the foot, past what the head alone gives it.
        const headOnly = lightMapAt(60, 100, zoneMoodAmbientAt('temperate', MIDNIGHT, {}), presentLights(lamps.lights().slice(0, 1), 1));
        expect(lightLuma(mapAt(lamps, MIDNIGHT, 60, 100))).toBeGreaterThan(lightLuma(headOnly) + 0.05);
        const warm = mapAt(lamps, MIDNIGHT, 60, 70);
        const cool = mapAt(lamps, MIDNIGHT, 150, 110);
        expect(warm.r).toBeGreaterThan(warm.b);
        expect(cool.b).toBeGreaterThan(cool.r);

        // Out by day: each fades over `fadeOutMs` from the frame it goes out on.
        lamps.update(lightingAtMinute(NOON, {}).duskMix, 6000, false);
        expect(lamps.report().every(row => !row.lit)).toBe(true);
        lamps.update(lightingAtMinute(NOON, {}).duskMix, 6000 + BALANCE.lampLights.fadeOutMs, false);
        expect(lamps.lights().every(light => light.level === 0)).toBe(true);
        expect(mapAt(lamps, NOON, 60, 70)).toEqual({ r: 1, g: 1, b: 1 });
    });

    it('lights nothing for a lamp whose art has not arrived yet', async () => {
        const f = fake({ held: true });
        const lamps = new ZoneLamps(f.scene, [POST], f.host());
        lamps.update(1, 5000, false);
        expect(lamps.report()[0]).toMatchObject({ state: 'loading', lit: true });
        expect(lamps.lights()).toEqual([]);
        f.release();
        await lamps.ready;
        expect(lamps.lights().map(light => light.id)).toEqual(['lamp:post', 'lamp:post:pool']);
    });
});

describe('zone lamps: the collider', () => {
    it('stands a footprint round a foot on walkable ground, before the art loads', () => {
        const f = fake({ held: true });
        const lamps = new ZoneLamps(f.scene, [POST], f.host([SHELF]));
        // Synchronous: the wall is up before the art has arrived.
        expect(f.solids.map(solid => solid.rect)).toEqual([zoneLampFootprint(POST, SHEETS.get(POST.sheet)!.frame_width)]);
        expect(lamps.report()[0]).toMatchObject({ state: 'loading', solid: true });
    });

    it('adds nothing for a foot already on one of the map colliders', async () => {
        const f = fake();
        const lamps = new ZoneLamps(f.scene, [FIRE], f.host([SHELF]));
        await lamps.ready;
        expect(colliderCovers(FIRE, [SHELF])).toBe(true);
        expect(f.solids).toEqual([]);
        expect(lamps.report()[0]).toMatchObject({ state: 'mounted', solid: false });
        expect(colliderCovers({ x: 0, y: 0 }, [{ kind: 'circle', cx: 3, cy: 4, r: 5 }])).toBe(true);
        expect(colliderCovers({ x: 0, y: 0 }, [{ kind: 'circle', cx: 3, cy: 4, r: 4.9 }])).toBe(false);
    });

    it('sizes the footprint off the art, centred on the foot, held to its bounds', () => {
        const { widthShare, minWidth, maxWidth, height } = BALANCE.zoneNight.lamps.footprint;
        expect(zoneLampFootprint({ x: 60, y: 100 }, 24)).toEqual({ x: 60 - (24 * widthShare) / 2, y: 100 - height / 2, w: 24 * widthShare, h: height });
        expect(zoneLampFootprint({ x: 0, y: 0 }, 4).w).toBe(minWidth);
        expect(zoneLampFootprint({ x: 0, y: 0 }, 400).w).toBe(maxWidth);
    });
});

describe('zone lamps: a missing sheet', () => {
    it('mounts nothing for a sheet the manifest does not have, and says so', async () => {
        const f = fake();
        const ghost: ZoneAmbienceLamp = { ...POST, id: 'ghost', sheet: 'Haunted_Lantern.None' };
        const lamps = new ZoneLamps(f.scene, [ghost, SHROOM], f.host());
        await lamps.ready;
        expect(f.ensureLoaded.mock.calls.map(call => call[2])).toEqual(['Crystal_Glow_Shroom.None']);
        expect(f.sprites.map(s => s.name)).toEqual(['zone-lamp:shroom']);
        expect(f.solids).toHaveLength(1);
        expect(lamps.report()[0]).toMatchObject({ id: 'ghost', state: 'missing', solid: false });
        lamps.update(1, 5000, false);
        expect(lamps.lights().map(light => light.id)).toEqual(['lamp:shroom', 'lamp:shroom:pool']);
        expect(lamps.issues()).toEqual(['Lamp sheet missing from the objects manifest: Haunted_Lantern.None (ghost)']);
    });

    it('takes its collider down and lights nothing when the atlas will not load', async () => {
        const f = fake({ failing: ['Garden_Lantern_Post.None'] });
        const lamps = new ZoneLamps(f.scene, [POST], f.host());
        expect(f.solids).toHaveLength(1);
        await lamps.ready;
        expect(f.solids[0].destroy).toHaveBeenCalledTimes(1);
        expect(f.sprites).toEqual([]);
        lamps.update(1, 5000, false);
        expect(lamps.lights()).toEqual([]);
        expect(lamps.report()[0]).toMatchObject({ state: 'missing', solid: false });
        expect(lamps.issues()).toEqual(['Lamp sheet unavailable: Garden_Lantern_Post.None']);
    });
});

describe('zone lamps: release', () => {
    it('lets every sprite and collider go at scene shutdown, once, and stops listening', async () => {
        const f = fake();
        const lamps = new ZoneLamps(f.scene, [POST, SHROOM], f.host());
        await lamps.ready;
        expect(f.sprites).toHaveLength(2);
        expect(f.events.listenerCount('shutdown')).toBe(1);
        f.events.emit('shutdown');
        for (const sprite of f.sprites) expect(sprite.destroy).toHaveBeenCalledTimes(1);
        for (const solid of f.solids) expect(solid.destroy).toHaveBeenCalledTimes(1);
        expect(f.events.listenerCount('shutdown')).toBe(0);
        expect(f.events.listenerCount('destroy')).toBe(0);
        lamps.destroy();
        for (const sprite of f.sprites) expect(sprite.destroy).toHaveBeenCalledTimes(1);
        expect(lamps.lights()).toEqual([]);
    });

    it('draws nothing for a load that lands after the visit ended', async () => {
        const f = fake({ held: true });
        const lamps = new ZoneLamps(f.scene, [POST], f.host());
        f.end();
        f.release();
        await lamps.ready;
        expect(f.sprites).toEqual([]);
        expect(f.solids[0].destroy).toHaveBeenCalledTimes(1);

        const g = fake({ held: true });
        const destroyed = new ZoneLamps(g.scene, [POST], g.host());
        destroyed.destroy();
        g.release();
        await destroyed.ready;
        expect(g.sprites).toEqual([]);
    });
});
