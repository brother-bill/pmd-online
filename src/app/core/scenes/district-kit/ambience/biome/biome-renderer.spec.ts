import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import BG_MANIFEST from '../../../../../../testing/fixtures/bg-manifest.json';
import { setGameplayRng } from '../../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { ZoneAmbienceSpec } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { sheetFrameName, sheetTextureKey } from '../../../../../shared/lib/rendering/sheet-manifest';
import { ZoneAmbienceBudget } from '../water/index';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../../district-plumbing';
import { BiomeRenderer } from './index';
import type { BiomeRendererOptions } from './biome-renderer';

function events() {
    const listeners = new Map<string, Set<(...args: number[]) => void>>();
    const on = (name: string, callback: (...args: number[]) => void) => {
        const set = listeners.get(name) ?? new Set(); set.add(callback); listeners.set(name, set);
    };
    return { on, once: on, off: vi.fn((name: string, callback: (...args: number[]) => void) => listeners.get(name)?.delete(callback)),
        emit: (name: string) => { for (const callback of [...(listeners.get(name) ?? [])]) callback(); } };
}
function sprite() {
    const bus = events();
    const result = { x: 0, y: 0, alpha: 1, visible: true, scale: 1, frame: '' as string | number, destroyed: false,
        crop: [] as number[], depth: 0, name: '', setOrigin: () => result,
        setDepth: (depth: number) => { result.depth = depth; return result; },
        setName: (name: string) => { result.name = name; return result; },
        setFrame: (frame: string | number) => { result.frame = frame; return result; },
        setPosition: (x: number, y: number) => { result.x = x; result.y = y; return result; },
        setAlpha: (alpha: number) => { result.alpha = alpha; return result; },
        setVisible: (visible: boolean) => { result.visible = visible; return result; },
        setScale: (scale: number) => { result.scale = scale; return result; },
        setCrop: (...crop: number[]) => { result.crop = crop; return result; }, setTint: vi.fn(() => result),
        once: bus.once, destroy: vi.fn(() => { if (!result.destroyed) { result.destroyed = true; bus.emit('destroy'); } }),
    }; return result;
}
const spec: ZoneAmbienceSpec = { version: 1, slug: 'test', painting: { width: 64, height: 48 }, water: [] };
function harness(group = 'Caves', specification = spec, budget = new ZoneAmbienceBudget()) {
    const sprites: ReturnType<typeof sprite>[] = [];
    const context = { fillStyle: '', fillRect: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
        translate: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), clip: vi.fn() };
    const keys = new Set<string>();
    const textures = { exists: (key: string) => keys.has(key),
        remove: vi.fn((key: string) => keys.delete(key)),
        get: () => ({ add: vi.fn() }),
        createCanvas: vi.fn((key: string) => { keys.add(key); return { getContext: () => context, refresh: vi.fn() }; }) };
    const camera = { zoom: 2 };
    const bus = events();
    const scene = { textures, cameras: { main: camera }, events: bus, add: { sprite: () => { const item = sprite(); sprites.push(item); return item; } } };
    const sheets = {
        get: vi.fn((_category: string, key: string) => BG_MANIFEST.sheets.find(sheet => sheet.key === key)),
        ensureLoaded: vi.fn((_scene: Phaser.Scene, _category: string, key: string) => { keys.add(sheetTextureKey('bg', key)); return Promise.resolve(true); }),
        frameNames: (_category: string, key: string) => Array.from({ length: BG_MANIFEST.sheets.find(sheet => sheet.key === key)!.frames_per_row }, (_, i) => sheetFrameName(key, 0, i)),
    };
    let reduced = false, night = 0, daytime = false, valid = true;
    let emissive: number | undefined, dusk = 0, quality: 'full' | 'light' = 'full';
    const registrations: ReturnType<typeof vi.fn>[] = [];
    const dependencies = { isVisitValid: () => valid, reducedMotion: () => reduced,
        lightingFrame: () => ({ tint: 0x123456, duskMix: dusk, nightStrength: night, emissiveStrength: emissive ?? night, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
        quality: () => quality,
        registerLighting: vi.fn(() => { const destroy = vi.fn(); registrations.push(destroy); return { destroy, setBaseTint: vi.fn() }; }) };
    const options: BiomeRendererOptions = { row: { source: 'rescue-team' as const, slug: specification.slug, tags: [], group }, sheets, budget, alwaysDaytime: () => daytime };
    const mount = () => new BiomeRenderer(scene as unknown as Phaser.Scene, specification, dependencies, options);
    return { sprites, sheets, textures, context, camera, bus, dependencies, registrations, mount, options, scene,
        reduce: (value: boolean) => { reduced = value; }, night: (value: number) => { night = value; },
        daytime: (value: boolean) => { daytime = value; }, invalidate: () => { valid = false; },
        evening: (frame: { dusk: number; night: number; emissive: number }) => { dusk = frame.dusk; night = frame.night; emissive = frame.emissive; },
        quality: (value: 'full' | 'light') => { quality = value; } };
}

describe('biome renderer', () => {
    it.each(['Caves', 'Glacier', 'Southern Sea'])('projects %s pools and surfaces while retaining native allocation and alpha', async group => {
        const water = [{ id: 'water', kind: 'still' as const, outline: [{ x: 0, y: 0 }, { x: 64, y: 0 }, { x: 64, y: 48 }, { x: 0, y: 48 }] }];
        const a = harness(group, { ...spec, water }), b = harness(group, { ...spec, water });
        b.options.presentation = { scale: 2, origin: { x: 70, y: -20 }, crop: { x: 1, y: 1, width: 40, height: 30 } };
        const native = a.mount(), shown = b.mount(); await Promise.all([native.ready, shown.ready]);
        expect(native.diagnostics()).toEqual(shown.diagnostics());
        for (const delta of [0, 150, 1000, 10000]) {
            native.update(delta); shown.update(delta);
            for (const [i, item] of b.sprites.entries()) {
                const original = a.sprites[i];
                expect(item.x).toBeCloseTo(70 + (original.x - 1) * 2);
                expect(item.y).toBeCloseTo(-20 + (original.y - 1) * 2);
                expect(item.scale).toBe(original.scale * 2);
                expect(item.alpha).toBe(original.alpha); expect(item.frame).toBe(original.frame);
                if (item.visible) {
                    expect(item.x + item.crop[0] * item.scale).toBeGreaterThanOrEqual(70);
                    expect(item.y + item.crop[1] * item.scale).toBeGreaterThanOrEqual(-20);
                    expect(item.x + (item.crop[0] + item.crop[2]) * item.scale).toBeLessThanOrEqual(150);
                    expect(item.y + (item.crop[1] + item.crop[3]) * item.scale).toBeLessThanOrEqual(40);
                }
            }
        }
        a.camera.zoom = b.camera.zoom = 4; native.update(0); shown.update(0);
        expect(b.sprites[0].scale).toBe(a.sprites[0].scale * 2);
        native.destroy(); shown.destroy();
    });
    it('restores clipped pools on reentry without exposing daytime fireflies', async () => {
        const h = harness('Plains');
        h.options.presentation = { scale: 1, origin: { x: 0, y: 0 }, crop: { x: 2, y: 2, width: 62, height: 46 } };
        const renderer = h.mount(); await renderer.ready;
        h.night(1); renderer.update(1000);
        expect(h.sprites.some(item => item.visible)).toBe(true);
        h.daytime(true); renderer.update(1000); expect(h.sprites.every(item => !item.visible)).toBe(true);
        h.daytime(false); renderer.update(0); expect(h.sprites.some(item => item.visible)).toBe(true);
        h.reduce(true); renderer.update(1000); expect(h.sprites[0].visible).toBe(false);
        h.reduce(false); renderer.update(0); expect(h.sprites[0].visible).toBe(true);
        renderer.destroy();
    });
    it.each(['Western Forest', 'Volcanoes', 'Glacier', 'Desert', 'Sky'])('loads real %s sheet geometry and frame names through the sheet service', async group => {
        const h = harness(group), renderer = h.mount(); expect(await renderer.ready).toBe(true);
        expect(h.sheets.ensureLoaded).toHaveBeenCalled();
        renderer.update(200);
        for (const call of h.sheets.ensureLoaded.mock.calls) {
            const entry = BG_MANIFEST.sheets.find(sheet => sheet.key === call[2])!;
            expect(entry).toBeDefined();
            expect(h.sprites.some(sprite => String(sprite.frame).startsWith(`${entry.key}_000_`))).toBe(true);
        }
        expect(h.sprites.length).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxParticles);
        for (const item of h.sprites) {
            expect(item.x + item.crop[2] * item.scale).toBeLessThanOrEqual(spec.painting.width);
            expect(item.y + item.crop[3] * item.scale).toBeLessThanOrEqual(spec.painting.height);
        }
        renderer.destroy();
    });
    it('keeps decorative updates out of the gameplay RNG stream', async () => {
        const rng = vi.fn(() => 0.5); setGameplayRng(rng);
        const h = harness('Volcanoes'), renderer = h.mount(); await renderer.ready;
        renderer.update(1000); renderer.update(4000); h.reduce(true); renderer.update(1000);
        expect(rng).not.toHaveBeenCalled(); renderer.destroy();
    });
    it('tracks zoom, freezes reduced motion, and resumes without spending suspended time', async () => {
        const h = harness('Glacier'), renderer = h.mount(); await renderer.ready;
        renderer.update(250); const movingFrame = h.sprites[0].frame;
        h.reduce(true); renderer.update(2000);
        const position = h.sprites.map(item => [item.x, item.y, item.frame]);
        renderer.update(3000); expect(h.sprites.map(item => [item.x, item.y, item.frame])).toEqual(position);
        expect(h.sprites[0].frame).toBe(sheetFrameName('Snow.16', 0, 0));
        h.camera.zoom = 4; renderer.update(0); expect(h.sprites.every(item => item.scale === 0.25)).toBe(true);
        h.reduce(false); renderer.update(0); expect(h.sprites[0].frame).toBe(movingFrame);
        const snapshot = h.sprites.map(item => [item.x, item.y, item.frame]);
        h.bus.emit('sleep'); renderer.update(5000); expect(renderer.diagnostics().state).toBe('suspended');
        expect(h.sprites.map(item => [item.x, item.y, item.frame])).toEqual(snapshot);
        h.bus.emit('wake'); expect(h.sprites.map(item => [item.x, item.y, item.frame])).toEqual(snapshot);
        h.bus.emit('pause'); h.bus.emit('resume'); expect(renderer.diagnostics().state).toBe('ready');
        renderer.destroy();
    });
    it('reads live night strength and always-daytime, registers shadowless emissive fireflies', async () => {
        const h = harness('Plains'), renderer = h.mount(); await renderer.ready;
        expect(h.sprites.every(item => !item.visible)).toBe(true);
        h.night(0.5); renderer.update(0); expect(h.sprites.every(item => item.visible && item.alpha === BALANCE.zoneAmbience.biome.opacity * 0.5)).toBe(true);
        h.daytime(true); renderer.update(0); expect(h.sprites.every(item => !item.visible)).toBe(true);
        h.daytime(false); h.night(1); h.reduce(true); renderer.update(1000);
        expect(h.sprites.every(item => item.visible && item.alpha === BALANCE.zoneAmbience.biome.opacity / 2)).toBe(true);
        expect(h.dependencies.registerLighting).toHaveBeenCalledWith({ sprite: h.sprites[0], kind: 'actor', projectedShadow: false, emissive: true });
        renderer.destroy(); expect(h.registrations.every(destroy => destroy.mock.calls.length === 1)).toBe(true);
    });
    it('bounds density and releases the shared water/biome visit budget idempotently', async () => {
        const budget = new ZoneAmbienceBudget();
        const held = budget.reserve(0, 0, BALANCE.zoneAmbience.limits.maxParticles - 2)!;
        const h = harness('Volcanoes', spec, budget), renderer = h.mount(); await renderer.ready;
        expect(renderer.diagnostics().particleCount).toBe(2);
        renderer.update(1e8); expect(h.sprites).toHaveLength(2);
        renderer.destroy(); renderer.destroy(); held();
        expect(renderer.diagnostics()).toMatchObject({ textureCount: 0, retainedBytes: 0, particleCount: 0 });
        const all = budget.reserve(BALANCE.zoneAmbience.limits.resourceBudgetBytes, BALANCE.zoneAmbience.limits.maxTextures, BALANCE.zoneAmbience.limits.maxParticles, 'authored');
        expect(all).not.toBeNull(); all!();
        const release = budget.reserve(BALANCE.zoneAmbience.limits.resourceBudgetBytes)!;
        const blocked = harness('Caves', spec, budget), blockedRenderer = blocked.mount(); await blockedRenderer.ready;
        expect(blocked.sprites).toHaveLength(0); expect(blocked.textures.createCanvas).not.toHaveBeenCalled();
        blockedRenderer.destroy(); release();
    });
    it('preserves painting on missing/rejected sheets and retains volcano ember fallback', async () => {
        const h = harness('Volcanoes'); h.sheets.ensureLoaded.mockImplementation(() => Promise.reject(new Error('404')));
        const renderer = h.mount(); expect(await renderer.ready).toBe(true);
        expect(renderer.diagnostics().issues).toContain('Missing sheet: Heat_Wave.1');
        expect(renderer.diagnostics().particleCount).toBe(BALANCE.zoneAmbience.biome.particleCount);
        renderer.destroy();
        const absent = harness('Glacier'); absent.sheets.get.mockReturnValue(undefined);
        const empty = absent.mount(); expect(await empty.ready).toBe(true); expect(absent.sprites).toHaveLength(0); empty.destroy();
    });
    it.each([true, false])('samples reduced motion %s after a pending real sheet load', async reduced => {
        const h = harness('Glacier'); let resolve!: (value: boolean) => void;
        const load = h.sheets.ensureLoaded.getMockImplementation()!;
        h.sheets.ensureLoaded.mockImplementation((...args) => {
            void load(...args);
            return new Promise<boolean>(done => { resolve = done; });
        });
        h.reduce(!reduced); const renderer = h.mount();
        h.reduce(reduced); resolve(true); await renderer.ready;
        renderer.update(250);
        expect(h.sprites[0].frame === sheetFrameName('Snow.16', 0, 0)).toBe(reduced);
        h.reduce(!reduced); renderer.update(250);
        expect(h.sprites[0].frame === sheetFrameName('Snow.16', 0, 0)).toBe(!reduced);
        renderer.destroy();
    });
    it('keeps explicit identity output and resource counts identical', async () => {
        const a = harness('Volcanoes'), b = harness('Volcanoes');
        b.options.presentation = { scale: 1, origin: { x: 0, y: 0 } };
        const native = a.mount(), shown = b.mount(); await Promise.all([native.ready, shown.ready]);
        for (const delta of [0, 200, 1000]) {
            native.update(delta); shown.update(delta);
            const snapshot = (items: ReturnType<typeof sprite>[]) => items.map(item => [item.x, item.y, item.scale, item.frame, item.alpha, item.visible, item.crop]);
            expect(snapshot(a.sprites)).toEqual(snapshot(b.sprites));
            expect(native.diagnostics()).toEqual(shown.diagnostics());
        }
        native.destroy(); shown.destroy();
    });
    it('keeps pending pools hidden during pause and freezes static motes', async () => {
        const h = harness('Volcanoes'); let resolve!: (value: boolean) => void;
        h.sheets.ensureLoaded.mockImplementation(() => new Promise<boolean>(done => { resolve = done; }));
        const renderer = h.mount();
        expect(h.sprites.every(item => !item.visible && item.alpha === 0)).toBe(true);
        h.bus.emit('pause'); resolve(false); await renderer.ready;
        expect(h.sprites.every(item => !item.visible)).toBe(true);
        h.reduce(true); h.bus.emit('resume'); renderer.update(1000);
        const positions = h.sprites.map(item => [item.x, item.y]);
        renderer.update(2000); expect(h.sprites.map(item => [item.x, item.y])).toEqual(positions);
        expect(h.sprites.every(item => item.visible && item.alpha <= BALANCE.zoneAmbience.biome.opacity / 2)).toBe(true);
        renderer.destroy();
    });
    it('never admits a late sheet callback from a shutdown visit into a restarted one', async () => {
        const h = harness('Glacier'); let resolve!: (value: boolean) => void;
        h.sheets.ensureLoaded.mockImplementationOnce(() => new Promise<boolean>(done => { resolve = done; }));
        const old = h.mount(); h.bus.emit('shutdown');
        const current = h.mount(); await current.ready; const count = h.sprites.length;
        resolve(true); expect(await old.ready).toBe(false); expect(h.sprites).toHaveLength(count);
        expect(old.diagnostics().retainedBytes).toBe(0); current.destroy();
    });
    it('invalidates in-flight visits and cleans up failed allocations and listeners', async () => {
        const h = harness('Volcanoes'); let resolve!: (value: boolean) => void;
        h.sheets.ensureLoaded.mockImplementation(() => new Promise<boolean>(done => { resolve = done; }));
        const renderer = h.mount(); h.invalidate(); resolve(true); expect(await renderer.ready).toBe(false);
        expect(h.sprites.every(item => item.destroyed)).toBe(true);
        expect(h.bus.off).toHaveBeenCalledWith('update', expect.any(Function));
        const fail = harness(); fail.textures.createCanvas.mockImplementation(() => { throw new Error('allocation'); });
        const failed = fail.mount(); expect(await failed.ready).toBe(true); expect(failed.diagnostics().retainedBytes).toBe(0); failed.destroy();
    });
    it('omits unknown/disabled ambience and maskless surface sweeps', async () => {
        for (const [group, specification] of [['unknown', spec], ['Caves', { ...spec, biome: false }]] as const) {
            const h = harness(group, specification), renderer = h.mount(); await renderer.ready;
            expect(h.sprites).toHaveLength(0); renderer.destroy();
        }
        const sea = harness('Southern Sea'), renderer = sea.mount(); await renderer.ready;
        expect(renderer.diagnostics().regionCount).toBe(0); renderer.destroy();
    });
    it('clips caustics and glowing cave pulse to authored water and holes, registering surfaces', async () => {
        const outline = [{ x: 1, y: 1 }, { x: 60, y: 1 }, { x: 60, y: 40 }, { x: 1, y: 40 }];
        const hole = [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 20 }, { x: 10, y: 20 }];
        for (const slug of ['test', 'seafloor-cave-glowing']) {
            const h = harness('Southern Sea', { ...spec, slug, water: [{ id: 'sea', kind: 'still', outline, holes: [hole] }] });
            const renderer = h.mount(); expect(await renderer.ready).toBe(true);
            expect(renderer.diagnostics().regionCount).toBe(1);
            expect(h.context.clip).toHaveBeenCalledWith('evenodd');
            expect(h.context.moveTo).toHaveBeenCalledWith(10, 10);
            const target = h.sprites.at(-1)!;
            expect(h.dependencies.registerLighting).toHaveBeenCalledWith({ sprite: target, kind: 'surface' });
            renderer.update(500); h.reduce(true); renderer.update(2000); const alpha = target.alpha, frame = target.frame;
            renderer.update(3000); expect(target.alpha).toBe(alpha); expect(target.frame).toBe(frame);
            renderer.destroy();
        }
    });
    describe('night, depth and quality (parent #4613 item 3)', () => {
        const visible = (h: ReturnType<typeof harness>, part: string) => h.sprites.filter(item => item.name.includes(part) && item.visible).length;
        it.each(['Plains', 'Marsh', 'River', 'Southern Isles'])('%s fireflies come out from dusk, before full night, and leave with the day', async group => {
            const h = harness(group), renderer = h.mount(); await renderer.ready;
            const fireflies = () => h.sprites.filter(item => item.name.includes('__zone-biome-'));
            expect(fireflies().length).toBeGreaterThan(0);
            h.evening({ dusk: 0.2, night: 0, emissive: 0 }); renderer.update(0);
            expect(fireflies().every(item => !item.visible)).toBe(true);
            // The dusk keyframe: the sky is dusk, not yet night.
            h.evening({ dusk: 1, night: 0, emissive: 1 }); renderer.update(0);
            expect(fireflies().every(item => item.visible && item.alpha === BALANCE.zoneAmbience.biome.opacity)).toBe(true);
            h.evening({ dusk: 0.6, night: 0, emissive: 0.4 }); renderer.update(0);
            expect(fireflies().every(item => item.alpha === BALANCE.zoneAmbience.biome.opacity * 0.4)).toBe(true);
            h.daytime(true); renderer.update(0); expect(fireflies().every(item => !item.visible)).toBe(true);
            renderer.destroy();
        });
        it('draws embers and fireflies over the light map and keeps leaves, snow, sand, dust and sheets under it', async () => {
            const cases = [['Volcanoes', 'embers'], ['Plains', 'fireflies'], ['Southern Isles', 'fireflies'],
                ['Glacier', null], ['Western Forest', null], ['Badlands', null], ['Beach', null], ['Caves', null], ['Mountain Range', null]] as const;
            for (const [group, glowing] of cases) {
                const h = harness(group), renderer = h.mount(); await renderer.ready;
                const motes = h.sprites.filter(item => item.name.includes('__zone-biome-'));
                const sheets = h.sprites.filter(item => !item.name.includes('__zone-biome-'));
                expect(h.sprites.length, group).toBeGreaterThan(0);
                for (const item of motes) expect(item.depth, group).toBe(glowing ? DISTRICT_LIGHTING_DEPTHS.emissive : DISTRICT_DEPTHS.animLayer);
                for (const item of sheets) expect(item.depth, group).toBe(DISTRICT_DEPTHS.animLayer);
                expect(DISTRICT_DEPTHS.animLayer).toBeLessThan(DISTRICT_LIGHTING_DEPTHS.lightMap);
                expect(DISTRICT_LIGHTING_DEPTHS.emissive).toBeGreaterThan(DISTRICT_LIGHTING_DEPTHS.lightMap);
                if (glowing) expect(h.dependencies.registerLighting).toHaveBeenCalledWith(expect.objectContaining({ emissive: true }));
                renderer.destroy();
            }
        });
        it('keeps a presentation\'s depth for every member, as the boss arena mounts it, and honors an explicit glow depth', async () => {
            const boss = harness('Volcanoes');
            boss.options.presentation = { scale: 1, origin: { x: 0, y: 0 }, depth: -0.5 }; boss.options.depth = -0.5;
            const arena = boss.mount(); await arena.ready;
            expect(boss.sprites.length).toBeGreaterThan(0);
            expect(boss.sprites.every(item => item.depth === -0.5)).toBe(true); arena.destroy();
            const own = harness('Volcanoes'); own.options.glowDepth = 7; own.options.depth = 3;
            const renderer = own.mount(); await renderer.ready;
            expect(new Set(own.sprites.filter(item => item.name.includes('__zone-biome-')).map(item => item.depth))).toEqual(new Set([7]));
            expect(new Set(own.sprites.filter(item => item.name.includes('Heat_Wave')).map(item => item.depth))).toEqual(new Set([3]));
            renderer.destroy();
        });
        it('Light draws about half the motes and no sheet overlay, and follows the setting live both ways', async () => {
            const h = harness('Volcanoes'), renderer = h.mount(); await renderer.ready;
            renderer.update(0);
            const embers = visible(h, '__zone-biome-'), sheets = visible(h, 'Heat_Wave');
            expect(embers).toBe(BALANCE.zoneAmbience.biome.particleCount); expect(sheets).toBeGreaterThan(0);
            h.quality('light'); renderer.update(16);
            expect(visible(h, '__zone-biome-')).toBe(Math.ceil(embers / BALANCE.zoneAmbience.biome.lightMoteStride));
            expect(visible(h, 'Heat_Wave')).toBe(0);
            h.quality('full'); renderer.update(16);
            expect(visible(h, '__zone-biome-')).toBe(embers); expect(visible(h, 'Heat_Wave')).toBe(sheets);
            renderer.destroy();
        });
        it('a visit mounted on Light fetches no sheet until the setting moves to Full, then fetches it once', async () => {
            const h = harness('Southern Isles'); h.quality('light'); h.night(1);
            const renderer = h.mount(); expect(await renderer.ready).toBe(true);
            renderer.update(16); renderer.update(16);
            expect(h.sheets.ensureLoaded).not.toHaveBeenCalled();
            expect(visible(h, '__zone-biome-')).toBe(BALANCE.zoneAmbience.biome.particleCount / 2);
            h.quality('full'); renderer.update(16); renderer.update(16);
            await vi.waitFor(() => expect(visible(h, 'Petal_Blizzard')).toBeGreaterThan(0));
            expect(h.sheets.ensureLoaded).toHaveBeenCalledTimes(1);
            expect(visible(h, '__zone-biome-')).toBe(BALANCE.zoneAmbience.biome.particleCount);
            h.quality('light'); renderer.update(16); h.quality('full'); renderer.update(16);
            expect(h.sheets.ensureLoaded).toHaveBeenCalledTimes(1);
            renderer.destroy();
            expect(renderer.diagnostics()).toMatchObject({ textureCount: 0, retainedBytes: 0, particleCount: 0 });
        });
        it('a Light visit that ends while its late sheet load is in flight releases everything', async () => {
            const h = harness('Mountain Range'); h.quality('light'); let resolve!: (value: boolean) => void;
            const load = h.sheets.ensureLoaded.getMockImplementation()!;
            h.sheets.ensureLoaded.mockImplementation((...args) => { void load(...args); return new Promise<boolean>(done => { resolve = done; }); });
            const renderer = h.mount(); await renderer.ready;
            h.quality('full'); renderer.update(16); expect(h.sheets.ensureLoaded).toHaveBeenCalledTimes(1);
            renderer.destroy(); resolve(true); await Promise.resolve(); await Promise.resolve();
            expect(h.sprites).toHaveLength(0);
            expect(renderer.diagnostics()).toMatchObject({ textureCount: 0, retainedBytes: 0 });
        });
        it('Light still honors reduced motion: the drawn half holds still', async () => {
            const h = harness('Badlands'); h.quality('light'); h.reduce(true);
            const renderer = h.mount(); await renderer.ready; renderer.update(1000);
            const positions = h.sprites.map(item => [item.x, item.y, item.visible]);
            renderer.update(5000); expect(h.sprites.map(item => [item.x, item.y, item.visible])).toEqual(positions);
            expect(visible(h, '__zone-biome-')).toBeGreaterThan(0);
            expect(h.sprites.filter(item => item.visible).every(item => item.alpha === BALANCE.zoneAmbience.biome.opacity / 2)).toBe(true);
            renderer.destroy();
        });
        it('drifts sand on the beach wind with the sand color, not the cave dust', async () => {
            const h = harness('Beach'), renderer = h.mount(); await renderer.ready;
            expect(h.context.fillStyle).toBe(`#${BALANCE.zoneAmbience.biome.sandColour.toString(16)}`);
            renderer.update(0); const before = h.sprites.map(item => item.x);
            renderer.update(500); expect(h.sprites.map(item => item.x)).not.toEqual(before);
            renderer.destroy();
        });
    });
});
