import { EventEmitter } from 'node:events';
import { describe, expect, it, vi, afterEach } from 'vitest';
import type Phaser from 'phaser';
import BG_MANIFEST from '../../../../../testing/fixtures/bg-manifest.json';
import { UiSettingsService } from '../../../services/ui-settings/ui-settings.service';
import { prefersReducedMotion, setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZoneAmbienceBudget } from './water';
import { DistrictAmbience } from './district-ambience';
import type { DistrictAmbienceArt, DistrictAmbienceOptions } from './district-ambience';

const spec = { version: 1, slug: 'test-zone', painting: { width: 64, height: 48 }, water: [{
    id: 'pond', kind: 'still', outline: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }],
}] };
function harness(options: Partial<DistrictAmbienceOptions> = {}) {
    const events = new EventEmitter();
    let current = true, minute = 720;
    const settings = new UiSettingsService();
    const sprites: ReturnType<typeof sprite>[] = [];
    const keys = new Set(['custom-below']);
    const source = {};
    const textures = {
        exists: (key: string) => keys.has(key), get: () => source,
        remove: vi.fn((key: string) => keys.delete(key)),
        createCanvas: vi.fn((key: string) => {
            keys.add(key);
            return { add: vi.fn(), refresh: vi.fn(), setFilter: vi.fn(), getContext: () => ({
                createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                putImageData: vi.fn(), fillRect: vi.fn(), clearRect: vi.fn(), fillStyle: '',
            }) };
        }),
    };
    const scene = { events, textures, cameras: { main: { zoom: 4 } }, add: { sprite: () => {
        const item = sprite(); sprites.push(item); return item;
    } } };
    const art: DistrictAmbienceArt = {
        paintingKey: 'custom-below', painting: spec.painting, pixels: vi.fn(async () => ({ ...spec.painting, data: new Uint8ClampedArray(spec.painting.width * spec.painting.height * 4) })),
        sheets: { get: vi.fn(() => undefined), ensureLoaded: vi.fn(async () => false), frameNames: () => [] }, alwaysDaytime: () => settings.alwaysDaytime(),
    };
    const owner = new DistrictAmbience(scene as unknown as Phaser.Scene, {
        slug: spec.slug, sidecarUrl: 'local.json',
        biome: { slug: spec.slug, source: 'rescue-team', group: 'Caves', tags: [] }, ...options,
    }, { isVisitValid: () => current, reducedMotion: prefersReducedMotion, lightingFrame: () => lightingAtMinute(minute, { alwaysDaytime: settings.alwaysDaytime() }) }, art);
    return { owner, events, sprites, textures, art, settings, night: () => { minute = 0; }, invalidate: () => { current = false; } };
}
function sprite() {
    const events = new EventEmitter();
    const item = {
        visible: true,
        setOrigin: vi.fn(() => item), setDepth: vi.fn((_depth: number) => item), setName: vi.fn(() => item),
        setScale: vi.fn((_scale: number) => item), setCrop: vi.fn(() => item), setFrame: vi.fn(() => item), setPosition: vi.fn(() => item), setAlpha: vi.fn(() => item),
        setVisible: vi.fn((visible: boolean) => { item.visible = visible; return item; }), setTint: vi.fn(() => item),
        setBlendMode: vi.fn((_mode: string) => item),
        once: events.once.bind(events), destroy: vi.fn(() => events.emit('destroy')),
    };
    return item;
}
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); vi.restoreAllMocks(); setReducedMotionOverride(undefined); });

describe('district ambience composition', () => {
    it('forwards native presentation and explicit zero depth to both existing adapters', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => spec }));
        const h = harness({ presentation: { scale: 2, origin: { x: 30, y: 40 }, depth: 0 } });
        await h.owner.ready;
        expect(h.events.listenerCount('update')).toBe(2);
        expect(h.sprites.every(item => item.setDepth.mock.calls[0][0] === 0)).toBe(true);
        expect(h.sprites.every(item => item.setScale.mock.calls.at(-1)![0] > 0)).toBe(true);
        h.owner.destroy();
    });
    it('uses biome defaults on a 404 and when no sidecar is requested', async () => {
        const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 404 });
        vi.stubGlobal('fetch', fetcher);
        const h = harness();
        expect(await h.owner.ready).toBe(true);
        expect(h.art.pixels).not.toHaveBeenCalled();
        expect(h.owner.diagnostics().particleCount).toBeGreaterThan(0);
        h.owner.destroy();
        const other = harness({ sidecarUrl: undefined });
        await other.owner.ready;
        expect(fetcher).toHaveBeenCalledOnce();
        other.owner.destroy();
    });

    it.each([null, { ...spec, painting: { width: 9, height: 8 } }, { ...spec, water: [...spec.water, { kind: 'invalid' }] }])(
        'rejects the entire malformed or mismatched sidecar before allocating', async input => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => input }));
            const h = harness();
            expect(await h.owner.ready).toBe(false);
            expect(h.art.pixels).not.toHaveBeenCalled(); expect(h.sprites).toHaveLength(0);
            expect(h.owner.diagnostics().state).toBe('failed'); h.owner.destroy();
        },
    );

    it('rejects malformed JSON rather than mounting fallback water or biome', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.reject(new Error('JSON')) }));
        const h = harness();
        expect(await h.owner.ready).toBe(false); expect(h.sprites).toHaveLength(0); h.owner.destroy();
    });

    it('mounts both adapters with copied diagnostics and exactly one update per adapter', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => spec }));
        const reservations = vi.spyOn(ZoneAmbienceBudget.prototype, 'reserve');
        const h = harness(); expect(await h.owner.ready).toBe(true);
        expect(reservations.mock.calls.length).toBeGreaterThan(1);
        expect(new Set(reservations.mock.contexts).size).toBe(1);
        expect(h.owner.diagnostics()).toMatchObject({ regionCount: 1, state: 'ready' });
        expect(h.owner.diagnostics().particleCount).toBeGreaterThan(0);
        expect(h.owner.diagnostics().issues).not.toBe(h.owner.diagnostics().issues);
        expect(h.events.listenerCount('update')).toBe(2);
        h.events.emit('sleep'); expect(h.owner.diagnostics().state).toBe('suspended');
        h.events.emit('wake'); expect(h.owner.diagnostics().state).toBe('ready');
        h.owner.destroy(); h.owner.destroy();
        expect(h.events.eventNames()).toEqual([]);
        expect(h.sprites.every(item => item.destroy.mock.calls.length === 1)).toBe(true);
        expect(h.textures.remove).toHaveBeenCalled();
    });

    it('samples live motion and night/day preferences on update and wake', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => spec }));
        const h = harness({ biome: { slug: spec.slug, source: 'rescue-team', group: 'Plains', tags: [] } });
        await h.owner.ready;
        const water = h.sprites.at(-1)!;
        const fireflies = h.sprites.filter(item => item !== water);
        expect(fireflies.length).toBeGreaterThan(0);
        expect(fireflies.every(item => !item.visible)).toBe(true);
        h.night(); h.events.emit('update', 0, 1000);
        expect(fireflies.some(item => item.visible)).toBe(true);
        h.settings.setReduceMotion(true); h.events.emit('update', 0, 1000);
        // The first authored atlas frame is named '0'; numeric 0 is Phaser's base frame.
        expect(water.setFrame).toHaveBeenLastCalledWith('0');
        const positions = h.sprites.map(item => item.setPosition.mock.calls.at(-1));
        h.events.emit('update', 0, 1000);
        expect(h.sprites.map(item => item.setPosition.mock.calls.at(-1))).toEqual(positions);
        h.events.emit('pause'); h.settings.setAlwaysDaytime(true); h.events.emit('resume');
        expect(fireflies.every(item => !item.visible)).toBe(true);
        h.owner.destroy();
    });

    it('destroys listeners immediately and rejects late pixels after shutdown', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => spec }));
        const h = harness();
        let resolve!: (pixels: Awaited<ReturnType<DistrictAmbienceArt['pixels']>>) => void;
        let signal!: AbortSignal;
        h.art.pixels = ownedSignal => {
            signal = ownedSignal;
            return new Promise(r => { resolve = r; });
        };
        await vi.waitFor(() => expect(resolve).toBeDefined());
        h.events.emit('shutdown');
        expect(signal.aborted).toBe(true);
        expect(h.events.eventNames()).toEqual([]);
        resolve({ ...spec.painting, data: new Uint8ClampedArray(spec.painting.width * spec.painting.height * 4) });
        expect(await h.owner.ready).toBe(false);
        expect(h.owner.diagnostics()).toMatchObject({ state: 'destroyed', retainedBytes: 0, textureCount: 0 });
    });

    it('releases sheet decorations which finish after a visit is replaced', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
        const h = harness({ biome: { slug: spec.slug, source: 'rescue-team', group: 'Glacier', tags: [] } });
        let resolve!: (loaded: boolean) => void;
        h.art.sheets = {
            get: () => BG_MANIFEST.sheets.find(sheet => sheet.key === 'Snow.16'),
            ensureLoaded: () => new Promise(r => { resolve = r; }), frameNames: () => ['frame'],
        };
        await vi.waitFor(() => expect(resolve).toBeDefined());
        h.invalidate(); h.owner.destroy(); resolve(true);
        expect(await h.owner.ready).toBe(false);
        expect(h.sprites).toHaveLength(0); expect(h.events.eventNames()).toEqual([]);
    });

    it.each(['shutdown', 'destroy', 'restart'])('invalidates pending sidecar callbacks on %s', async event => {
        let resolve!: (response: object) => void;
        vi.stubGlobal('fetch', vi.fn(() => new Promise(r => { resolve = r; })));
        const h = harness();
        if (event === 'restart') h.invalidate(); else h.events.emit(event);
        resolve({ ok: true, json: async () => spec });
        expect(await h.owner.ready).toBe(false);
        expect(h.art.pixels).not.toHaveBeenCalled(); expect(h.sprites).toHaveLength(0);
        expect(h.events.eventNames()).toEqual([]);
    });
    it('mounts all eight authored regions beside a biome that reserves first (Rub-a-Dub River, 2026-11-22)', async () => {
        // Eight 6x4 ponds fill the authored texture pool; the River group's fireflies
        // reserve their mote while the water still waits on the painting.
        const eight = { ...spec, water: Array.from({ length: BALANCE.zoneAmbience.limits.maxTextures }, (_, i) => ({
            id: `pond-${i}`, kind: 'still', outline: [{ x: i * 8, y: 0 }, { x: i * 8 + 6, y: 0 }, { x: i * 8 + 6, y: 4 }, { x: i * 8, y: 4 }],
        })) };
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => eight }));
        const h = harness({ biome: { slug: spec.slug, source: 'rescue-team', group: 'River', tags: [] } });
        let resolve!: (pixels: Awaited<ReturnType<DistrictAmbienceArt['pixels']>>) => void;
        h.art.pixels = () => new Promise(r => { resolve = r; });
        await vi.waitFor(() => expect(resolve).toBeDefined());
        expect(h.owner.diagnostics().particleCount).toBeGreaterThan(0);
        resolve({ ...spec.painting, data: new Uint8ClampedArray(spec.painting.width * spec.painting.height * 4) });
        expect(await h.owner.ready).toBe(true);
        expect(h.owner.diagnostics()).toMatchObject({ state: 'ready', regionCount: eight.water.length, issues: [] });
        expect(h.owner.diagnostics().textureCount).toBe(eight.water.length + 1);
        h.owner.destroy();
    });
    it('registers the lava renderer for a sidecar with lava, on the same budget and one read of the painting', async () => {
        const lava = { ...spec, lava: [{ id: 'flow', kind: 'flowing', direction: { x: 1, y: 0 }, speed: 4,
            outline: [{ x: 16, y: 16 }, { x: 40, y: 16 }, { x: 40, y: 24 }, { x: 16, y: 24 }] }] };
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => lava }));
        const reservations = vi.spyOn(ZoneAmbienceBudget.prototype, 'reserve');
        const h = harness();
        expect(await h.owner.ready).toBe(true);
        // Water, biome and lava each tick once.
        expect(h.events.listenerCount('update')).toBe(3);
        expect(new Set(reservations.mock.contexts).size).toBe(1);
        expect(h.art.pixels).toHaveBeenCalledOnce();
        // The pond and the flow; the lava's halo is an ADD sprite.
        expect(h.owner.diagnostics()).toMatchObject({ regionCount: 2, state: 'ready' });
        expect(h.sprites.filter(item => item.setBlendMode.mock.calls.some(([mode]) => mode === 'ADD'))).toHaveLength(1);
        h.owner.destroy();
        expect(h.events.eventNames()).toEqual([]);
        expect(h.owner.diagnostics()).toMatchObject({ state: 'destroyed', retainedBytes: 0, textureCount: 0 });

        // No lava, no lava renderer.
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...spec, lava: [] }) }));
        const none = harness();
        await none.owner.ready;
        expect(none.events.listenerCount('update')).toBe(2);
        none.owner.destroy();
    });
    it('exposes the one parse it mounted from, and null before, when invalid and after destroy', async () => {
        const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...spec, mood: 'eerie' }) });
        vi.stubGlobal('fetch', fetcher);
        const h = harness();
        expect(h.owner.spec()).toBeNull();
        await h.owner.ready;
        expect(h.owner.spec()).toEqual({ ...spec, mood: 'eerie' });
        expect(h.owner.spec()).toBe(h.owner.spec());
        expect(fetcher).toHaveBeenCalledOnce();
        h.owner.destroy();
        expect(h.owner.spec()).toBeNull();

        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...spec, mood: 'gloomy' }) }));
        const invalid = harness();
        expect(await invalid.owner.ready).toBe(false);
        expect(invalid.owner.spec()).toBeNull();
        invalid.owner.destroy();

        const bare = harness({ sidecarUrl: undefined });
        await bare.owner.ready;
        expect(bare.owner.spec()).toEqual({ version: 1, slug: spec.slug, painting: spec.painting, water: [] });
        bare.owner.destroy();
    });
});
