import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { lightLuma } from '../../../../shared/lib/lighting/light-map';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { ZoneAmbienceLamp, ZoneAmbienceSpec, ZoneMood } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneMoodAmbientAt } from '../../../../shared/lib/zone-ambience/zone-mood';
import { ZoneNight, zoneLavaLights, zoneLightLevel, zoneSidecarLights } from './zone-night';
import type { ZoneNightOptions } from './zone-night';
import { ZoneLamps } from './zone-lamps';
import type { ZoneLampsHost } from './zone-lamps';

/** Earcut stand-in: records each call and fans the outline into triangles (holes are the map's maths, not this). */
const earcut = vi.fn((data: number[], holes: number[] = []) => {
    const outline = (holes[0] ?? data.length / 2);
    const indices: number[] = [];
    for (let i = 1; i + 1 < outline; i++) indices.push(0, i, i + 1);
    return indices;
});

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock({
    Geom: { Polygon: { Earcut: (data: number[], holes?: number[]) => earcut(data, holes) } },
}));

const NOON = 12 * 60;
const MIDNIGHT = 23 * 60;
/** The town's night keyframe: the mood's night grade exactly. */
const NIGHTFALL = 21 * 60;

/** A fake scene with what `LightMapLayer` draws through: a render texture, a Graphics maker, the events. */
function fakeScene() {
    const events = new EventEmitter();
    const order: string[] = [];
    const rts: ReturnType<typeof makeRt>[] = [];
    const graphics: ReturnType<typeof makeGraphics>[] = [];
    function makeRt() {
        const rt = {
            visible: false, depth: 0,
            texture: { setFilter: vi.fn() },
            setOrigin: () => rt, setDepth: (depth: number) => Object.assign(rt, { depth }), setName: () => rt,
            setBlendMode: () => rt, setVisible: (visible: boolean) => Object.assign(rt, { visible }),
            clear: vi.fn(() => order.push('clear')), fill: vi.fn(() => order.push('fill')),
            stamp: vi.fn(() => order.push('stamp')), draw: vi.fn(() => order.push('draw')),
            render: vi.fn(() => order.push('render')), destroy: vi.fn(),
        };
        return rt;
    }
    function makeGraphics() {
        const g = {
            fillStyle: vi.fn(() => g), fillTriangle: vi.fn(() => g), fillPoints: vi.fn(() => g), destroy: vi.fn(),
        };
        return g;
    }
    const scene = {
        events,
        time: { now: 0 },
        textures: { exists: () => false, createCanvas: () => null },
        add: { renderTexture: () => { const rt = makeRt(); rts.push(rt); return rt; } },
        make: { graphics: () => { const g = makeGraphics(); graphics.push(g); return g; } },
    };
    return { scene: scene as unknown as Phaser.Scene, events, rts, graphics, order };
}

/** The zone's frame at `minute`, as `ZoneScene.outdoorLightingFrame` builds it. */
function moodFrame(mood: ZoneMood, minute: number, alwaysDaytime = false): LightingFrame {
    return { ...lightingAtMinute(minute, { alwaysDaytime }), tint: zoneMoodAmbientAt(mood, minute, { alwaysDaytime }) };
}

/** A 200×160 crater: one pool with an island, a runnel, and a torch in the far corner. */
const SPEC: ZoneAmbienceSpec = {
    version: 1, slug: 'test-crater', painting: { width: 200, height: 160 }, water: [],
    lava: [
        { id: 'caldera', kind: 'pool', glow: 0.9,
            outline: [{ x: 40, y: 40 }, { x: 100, y: 40 }, { x: 100, y: 100 }, { x: 40, y: 100 }],
            holes: [[{ x: 60, y: 60 }, { x: 80, y: 60 }, { x: 80, y: 80 }, { x: 60, y: 80 }]] },
        { id: 'runnel', kind: 'flowing', direction: { x: 1, y: 0 }, speed: 4,
            outline: [{ x: 120, y: 130 }, { x: 190, y: 130 }, { x: 190, y: 140 }, { x: 120, y: 140 }] },
    ],
    lights: [{ id: 'torch', x: 180, y: 20, radius: 24, color: '#ffaa44', strength: 0.9, flicker: 'flame' }],
    mood: 'volcanic',
};

interface Setup {
    mood?: ZoneMood;
    minute?: number;
    spec?: ZoneAmbienceSpec | null;
    alwaysDaytime?: boolean;
    reducedMotion?: boolean;
}

function mount(setup: Setup = {}) {
    const fake = fakeScene();
    const state = {
        mood: setup.mood ?? 'volcanic',
        minute: setup.minute ?? MIDNIGHT,
        spec: setup.spec === undefined ? SPEC : setup.spec,
        alwaysDaytime: setup.alwaysDaytime ?? false,
        reducedMotion: setup.reducedMotion ?? false,
    };
    const opts: ZoneNightOptions = {
        painting: { width: 200, height: 160 },
        spec: () => state.spec,
        mood: () => state.mood,
        frame: () => moodFrame(state.mood, state.minute, state.alwaysDaytime),
        alwaysDaytime: () => state.alwaysDaytime,
        reducedMotion: () => state.reducedMotion,
    };
    const night = new ZoneNight(fake.scene, opts);
    const tick = (time: number) => fake.events.emit('update', time, 16);
    return { ...fake, night, state, tick };
}

const isWhite = (rgb: { r: number; g: number; b: number }) => rgb.r === 1 && rgb.g === 1 && rgb.b === 1;

describe('ZoneNight', () => {
    it('is the identity by day: the map hides, nothing is lit, every texel is the painting', () => {
        const { night, rts } = mount({ minute: NOON });
        const report = night.report();
        expect(report.ambient).toBe(0xffffff);
        expect(report.presence).toBe(0);
        expect(report.lights.every(light => light.level === 0)).toBe(true);
        expect(report.lightMap.visible).toBe(false);
        expect(rts.at(-1)!.visible).toBe(false);
        for (const [x, y] of [[0, 0], [70, 50], [180, 20], [150, 135], [199, 159]]) {
            expect(isWhite(night.sample(x, y)), `${x},${y}`).toBe(true);
        }
    });

    it('is dark by night: the mood grade, hue-led, far below the day', () => {
        const { night } = mount({ minute: NIGHTFALL, spec: { ...SPEC, lava: [], lights: [] } });
        const report = night.report();
        expect(report.ambient).toBe(BALANCE.zoneNight.moods.volcanic.night);
        expect(report.lightMap.visible).toBe(true);
        expect(report.lightMap.mode).toBe('map');
        const unlit = night.sample(10, 150);
        expect(lightLuma(unlit)).toBeLessThan(0.3);
        // Red-black, not gray.
        expect(unlit.r).toBeGreaterThan(unlit.b * 1.5);
    });

    it('draws at the zone light-map depth, sized to the painting', () => {
        const { night, rts } = mount();
        expect(rts.at(-1)!.depth).toBe(DISTRICT_LIGHTING_DEPTHS.lightMap);
        expect(night.report().lightMap).toMatchObject({ width: 200, height: 160 });
    });

    it('keeps lava lit at night: its outline full-bright, its island not, its glow on the ground beside it', () => {
        const { night, order, graphics, rts } = mount();
        const report = night.report();
        expect(report.lava).toEqual(['caldera', 'runnel']);
        expect(report.lightMap.fullBright).toBe(2);
        expect(isWhite(night.sample(45, 45))).toBe(true);
        expect(isWhite(night.sample(150, 135))).toBe(true);
        // The island in the caldera is rock: lit by the glow, not held full-bright.
        expect(isWhite(night.sample(70, 70))).toBe(false);
        // Ground just outside the pool is lit warmer than the far corner.
        const beside = lightLuma(night.sample(110, 70));
        const far = lightLuma(night.sample(5, 155));
        expect(beside).toBeGreaterThan(far + 0.1);
        // The lava is drawn LAST, after every light, so no pool tints it.
        const last = order.lastIndexOf('draw');
        expect(last).toBeGreaterThan(order.lastIndexOf('stamp'));
        expect(order[last + 1]).toBe('render');
        expect(rts.at(-1)!.draw).toHaveBeenCalledWith(graphics.at(-1));
        // The caldera was cut around its hole: four outline vertices, the hole from index 4.
        expect(earcut).toHaveBeenCalledWith(expect.any(Array), [4]);
    });

    it('lights each lava region from its own size, and a pool on its pulse', () => {
        const [caldera, runnel] = zoneLavaLights(SPEC.lava!);
        expect(caldera).toMatchObject({ id: 'lava:caldera', source: 'lava', x: 70, y: 70, strength: 0.9, flicker: 'pulse' });
        expect(caldera.pulseSeconds).toBe(BALANCE.zoneNight.lava.pulseSeconds);
        expect(runnel).toMatchObject({ id: 'lava:runnel', x: 155, y: 135, strength: BALANCE.zoneNight.lava.glow, flicker: 'flame' });
        // A box's half diagonal, and a reach beyond it that grows with the box but is capped.
        const half = Math.hypot(60, 60) / 2;
        expect(caldera.radius).toBeCloseTo(half + half * BALANCE.zoneNight.lava.reachScale + BALANCE.zoneNight.lava.reachPad);
        const lake = zoneLavaLights([{ id: 'lake', kind: 'pool',
            outline: [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 2000 }, { x: 0, y: 2000 }] }])[0];
        expect(lake.radius - Math.hypot(2000, 2000) / 2).toBeCloseTo(BALANCE.zoneNight.lava.maxReach);
    });

    it('reads the sidecar light as authored', () => {
        expect(zoneSidecarLights(SPEC.lights!)).toEqual([{
            id: 'torch', source: 'light', x: 180, y: 20, radius: 24, colour: 0xffaa44, strength: 0.9, flicker: 'flame',
        }]);
    });

    it('holds every light steady under reduced motion, and lets a flame and a pulse move otherwise', () => {
        const [caldera, runnel] = zoneLavaLights(SPEC.lava!);
        const steady = { ...runnel, flicker: 'steady' as const };
        const times = [0, 400, 900, 1700, 2600];
        for (const light of [caldera, runnel, steady]) {
            expect(new Set(times.map(t => zoneLightLevel(light, t, true)))).toEqual(new Set([1]));
        }
        expect(new Set(times.map(t => zoneLightLevel(steady, t, false)))).toEqual(new Set([1]));
        expect(new Set(times.map(t => zoneLightLevel(caldera, t, false))).size).toBeGreaterThan(1);
        expect(new Set(times.map(t => zoneLightLevel(runnel, t, false))).size).toBeGreaterThan(1);
        const { night, tick } = mount({ reducedMotion: true });
        const levels = () => night.report().lights.map(light => light.level);
        const first = levels();
        for (const t of times) tick(t);
        expect(levels()).toEqual(first);
        expect(first.every(level => level === night.report().presence)).toBe(true);
    });

    it('gives "Always daytime" the day ambient and no lights, even at midnight', () => {
        const { night } = mount({ alwaysDaytime: true });
        const report = night.report();
        expect(report.ambient).toBe(0xffffff);
        expect(report.lights.every(light => light.level === 0)).toBe(true);
        expect(report.lightMap.visible).toBe(false);
        expect(isWhite(night.sample(10, 150))).toBe(true);
    });

    it('stands at once with the mood, and takes its lights and lava when the sidecar arrives', () => {
        const { night, state, tick, rts } = mount({ minute: NIGHTFALL, spec: null });
        expect(night.report().ambient).toBe(BALANCE.zoneNight.moods.volcanic.night);
        expect(night.report().lights).toEqual([]);
        expect(rts).toHaveLength(1);
        state.spec = SPEC;
        tick(16);
        expect(night.report().lights.map(light => light.id)).toEqual(['torch', 'lava:caldera', 'lava:runnel']);
        // The map is built again with the lava cut in, and the first one let go.
        expect(rts).toHaveLength(2);
        expect(rts[0].destroy).toHaveBeenCalledOnce();
        expect(isWhite(night.sample(45, 45))).toBe(true);
    });

    it('keeps the light map redraw throttle: a simulated minute of flames redraws at its rate, a steady one once', () => {
        const minuteOfFrames = (reducedMotion: boolean) => {
            const { night, tick } = mount({ reducedMotion });
            for (let t = 0; t <= 60_000; t += 1000 / 60) tick(t);
            return night.report().lightMap.redraws;
        };
        const flickering = minuteOfFrames(false);
        expect(flickering).toBeGreaterThan(10);
        expect(flickering).toBeLessThanOrEqual(60_000 / BALANCE.lightMap.flickerRedrawMs + 1);
        expect(minuteOfFrames(true)).toBe(1);
    });

    it('releases everything on destroy, once', () => {
        const { night, events, rts, graphics, tick } = mount();
        expect(events.listenerCount('update')).toBe(1);
        night.destroy();
        night.destroy();
        expect(events.listenerCount('update')).toBe(0);
        expect(events.listenerCount('shutdown')).toBe(0);
        expect(events.listenerCount('destroy')).toBe(0);
        for (const rt of rts) expect(rt.destroy).toHaveBeenCalledOnce();
        for (const g of graphics) expect(g.destroy).toHaveBeenCalledOnce();
        const redraws = night.report().lightMap.redraws;
        tick(5000);
        expect(night.report().lightMap.redraws).toBe(redraws);
    });

    it.each(['shutdown', 'destroy'])('releases everything when the scene emits %s', event => {
        const { events, rts, graphics } = mount();
        events.emit(event);
        expect(events.listenerCount('update')).toBe(0);
        expect(events.listenerCount('shutdown')).toBe(0);
        expect(events.listenerCount('destroy')).toBe(0);
        for (const rt of rts) expect(rt.destroy).toHaveBeenCalledOnce();
        for (const g of graphics) expect(g.destroy).toHaveBeenCalledOnce();
    });
});

describe('ZoneNight lamps (ZoneLamps in the map)', () => {
    const POST: ZoneAmbienceLamp = {
        id: 'post', sheet: 'Garden_Lantern_Post.None', x: 30, y: 120, lightOffset: { x: 0, y: -30 }, radius: 40, color: '#ffcc66',
    };
    const LAMP_SPEC: ZoneAmbienceSpec = { ...SPEC, lava: [], lights: [], lamps: [POST], mood: 'temperate' };

    /** The night over a spec with one lamp, its art drawn from a stand-in objects sheet. */
    function mountWithLamps(setup: Setup & { sheet?: 'present' | 'absent' } = {}) {
        const sprites: { destroy: ReturnType<typeof vi.fn> }[] = [];
        const textures = new Set<string>();
        const fake = fakeScene();
        Object.assign((fake.scene as unknown as { add: object }).add, {
            sprite: () => {
                const sprite = { depth: 0, destroy: vi.fn(), setOrigin: () => sprite, setDepth: (depth: number) => Object.assign(sprite, { depth }), setName: () => sprite };
                sprites.push(sprite);
                return sprite;
            },
        });
        Object.assign(fake.scene.textures, { exists: (key: string) => textures.has(key) });
        const present = setup.sheet !== 'absent';
        const loader = {
            exists: (_c: string, key: string) => present && key === POST.sheet,
            get: (_c: string, key: string) => (present && key === POST.sheet ? { key, frame_width: 24, frame_height: 39 } : undefined),
            ensureLoaded: vi.fn(async (_s: unknown, c: string, key: string) => { textures.add(`${c}:${key}`); return true; }),
            textureKey: (c: string, key: string) => `${c}:${key}`,
        } as unknown as ZoneLampsHost['loader'];
        const solids: { destroy: ReturnType<typeof vi.fn> }[] = [];
        let lamps: ZoneLamps | undefined;
        const state = { minute: setup.minute ?? MIDNIGHT, alwaysDaytime: setup.alwaysDaytime ?? false };
        const night = new ZoneNight(fake.scene, {
            painting: { width: 200, height: 160 },
            spec: () => LAMP_SPEC,
            mood: () => 'temperate',
            frame: () => moodFrame('temperate', state.minute, state.alwaysDaytime),
            alwaysDaytime: () => state.alwaysDaytime,
            reducedMotion: () => setup.reducedMotion ?? false,
            mountLamps: defs => (lamps = new ZoneLamps(fake.scene, defs, {
                loader, colliders: () => [], alive: () => true,
                addSolid: () => { const solid = { destroy: vi.fn() }; solids.push(solid); return solid; },
            })),
        });
        const tick = (time: number) => fake.events.emit('update', time, 16);
        return { ...fake, night, state, tick, sprites, solids, lamps: () => lamps! };
    }

    it('stands the sidecar lamps up when it arrives, and lays each one head and pool in the map by night', async () => {
        const { night, tick, sprites, solids, lamps } = mountWithLamps();
        await lamps().ready;
        tick(5000);
        const report = night.report();
        expect(sprites).toHaveLength(1);
        expect(solids).toHaveLength(1);
        expect(report.lamps).toEqual([expect.objectContaining({ id: 'post', state: 'mounted', solid: true, lit: true })]);
        expect(report.lightMap.lit).toBe(2);
        const far = lightLuma(night.sample(195, 5));
        expect(lightLuma(night.sample(30, 90))).toBeGreaterThan(far + 0.3);
        expect(lightLuma(night.sample(30, 120))).toBeGreaterThan(far + 0.2);
    });

    it('lets no lamp light in by day or under "Always daytime"', async () => {
        const day = mountWithLamps({ minute: NOON });
        await day.lamps().ready;
        day.tick(5000);
        expect(day.night.report().lightMap.lit).toBe(0);
        expect(isWhite(day.night.sample(30, 90))).toBe(true);
        const always = mountWithLamps({ alwaysDaytime: true });
        await always.lamps().ready;
        always.tick(5000);
        expect(always.night.report().lamps[0]).toMatchObject({ lit: false, level: 0 });
    });

    it('reports a sheet the manifest lacks, and mounts nothing for it', async () => {
        const { night, tick, sprites, solids, lamps } = mountWithLamps({ sheet: 'absent' });
        await lamps().ready;
        tick(5000);
        expect(sprites).toEqual([]);
        expect(solids).toEqual([]);
        expect(night.report().lightMap.lit).toBe(0);
        expect(night.lampIssues()).toEqual(['Lamp sheet missing from the objects manifest: Garden_Lantern_Post.None (post)']);
    });

    it('releases the lamps with itself', async () => {
        const { night, sprites, solids, lamps, events } = mountWithLamps();
        await lamps().ready;
        night.destroy();
        for (const sprite of sprites) expect(sprite.destroy).toHaveBeenCalledOnce();
        for (const solid of solids) expect(solid.destroy).toHaveBeenCalledOnce();
        expect(events.listenerCount('shutdown')).toBe(0);
        expect(night.report().lamps).toEqual([]);
    });
});
