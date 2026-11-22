import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setReducedMotionOverride, prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import type { ZoneRegistryEntry } from '../../../../shared/config/zones/zone-registry';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import ROW from '../../../../../testing/fixtures/zone-test-row.json';
import { ZoneScene } from './zone.scene';
import { zoneDescriptor } from '../../../../core/scenes/district-kit/zone-descriptor';

/** Run the scene's actual hooks without constructing its unrelated injected services. */
class Probe extends ZoneScene {
    enter(row: ZoneRegistryEntry) { this.onInit({ slug: row.slug }); Reflect.set(this, 'row', row); }
    stage() { return this.onDistrictCreate(); }
    shutdown() { this.onShutdown(); }
}
function harness() {
    const row = { ...ROW, slug: ZONE_REGISTRY[0].slug } as ZoneRegistryEntry;
    const events = new EventEmitter();
    const sprites: ReturnType<typeof sprite>[] = [];
    const scene = Object.create(Probe.prototype) as Probe;
    const register = vi.fn(() => ({ destroy: vi.fn() }));
    const visible = vi.fn();
    const ambience = vi.fn();
    const stations = vi.fn(async () => {});
    const loader = Object.assign(new EventEmitter(), { spritesheet: vi.fn(), start: vi.fn() });
    const textures = { exists: () => true, get: () => ({ has: () => true }) };
    const sceneData = {
        visitId: 0, row, descriptor: zoneDescriptor(row), events,
        scene: { isActive: () => true }, cameras: { main: { setBackgroundColor: vi.fn() } },
        assetService: { getAssetUrl: (key: string) => key }, textures, load: loader,
        add: { sprite: () => { const item = sprite(); sprites.push(item); return item; } },
        anims: { exists: () => false, create: vi.fn(), generateFrameNumbers: () => [] },
        worldArt: { below: { setVisible: visible } },
        effectiveReducedMotion: prefersReducedMotion,
        registerLightingArt: register, mountDistrictAmbience: ambience, createStations: stations,
        // The night is its own spec's (zone-night.spec.ts, zone-scene-night.spec.ts).
        mountZoneNight: vi.fn(),
        // The interact keys are the base's, proved in zone-interact-input.spec.ts.
        installStationInput: vi.fn(),
        // The base's shutdown belongs to its own specs; invoke this hook with inert visit resources.
        lightingVisit: { cancel: vi.fn() }, stationNpcs: new Map(), stationSitters: new Map(),
        swappableKeepers: new Set(), districtLabels: new Set(), clearInteractables: vi.fn(),
    };
    Object.assign(scene, sceneData);
    return { scene, row, events, sprites, register, visible, ambience, stations, textures, loader };
}
function sprite() {
    const item = { setOrigin: vi.fn(() => item), setDepth: vi.fn(() => item),
        play: vi.fn(() => item), stop: vi.fn(() => item), setFrame: vi.fn(() => item), destroy: vi.fn() };
    return item;
}
afterEach(() => setReducedMotionOverride(undefined));

describe('zone ambience visit lifecycle', () => {
    it('registers animated painting surfaces before hiding the base art and mounts ambience once', async () => {
        setReducedMotionOverride(false);
        const h = harness(); h.scene.enter(h.row); await h.scene.stage();
        expect(h.register).toHaveBeenCalledWith({ sprite: h.sprites[0], kind: 'surface' });
        expect(h.visible).toHaveBeenLastCalledWith(false);
        expect(h.ambience).toHaveBeenCalledOnce();
        expect(h.ambience).toHaveBeenCalledWith({ slug: h.row.slug, sidecarUrl: `zone-ambience/${h.row.slug}.json`, biome: h.row });
        h.scene.shutdown(); expect(h.sprites[0].destroy).toHaveBeenCalledOnce();
        expect(h.register.mock.results[0].value.destroy).toHaveBeenCalledOnce();
    });

    it('continues entry on a native decoration registration failure', async () => {
        setReducedMotionOverride(false);
        const h = harness(); h.register.mockImplementation(() => { throw new Error('allocation'); });
        h.scene.enter(h.row); await h.scene.stage();
        expect(h.sprites[0].destroy).toHaveBeenCalledOnce();
        expect(h.visible).toHaveBeenLastCalledWith(true);
        expect(h.ambience).toHaveBeenCalledOnce(); h.scene.shutdown();
    });

    it('updates the native sheet when motion preferences change and cleans its subscription', async () => {
        setReducedMotionOverride(false);
        const h = harness(); h.scene.enter(h.row); await h.scene.stage();
        setReducedMotionOverride(true);
        expect(h.sprites[0].stop).toHaveBeenCalledOnce(); expect(h.sprites[0].setFrame).toHaveBeenLastCalledWith(0);
        setReducedMotionOverride(false); expect(h.sprites[0].play).toHaveBeenCalledTimes(2);
        h.scene.shutdown(); setReducedMotionOverride(true); setReducedMotionOverride(false);
        expect(h.sprites[0].play).toHaveBeenCalledTimes(2);
    });

    it('releases old art before a repeat visit without duplicate listeners', async () => {
        setReducedMotionOverride(false);
        const h = harness(); h.scene.enter(h.row); await h.scene.stage();
        const count = h.events.listenerCount('shutdown');
        h.scene.enter(h.row); expect(h.sprites[0].destroy).toHaveBeenCalledOnce(); await h.scene.stage();
        expect(h.events.listenerCount('shutdown')).toBe(count);
        expect(h.ambience).toHaveBeenCalledTimes(2);
        h.scene.shutdown(); expect(h.sprites[1].destroy).toHaveBeenCalledOnce();
        expect(h.events.listenerCount('shutdown')).toBe(0);
    });

    it.each(['shutdown', 'restart'])('cleans owned loader callbacks during a pending native sheet on %s', async action => {
        setReducedMotionOverride(false);
        const h = harness(); h.textures.exists = () => false;
        h.scene.enter(h.row); const staging = h.scene.stage();
        await vi.waitFor(() => expect(h.loader.start).toHaveBeenCalledOnce());
        expect(h.loader.listenerCount('complete')).toBe(1);
        expect(h.loader.listenerCount('loaderror')).toBe(1);
        if (action === 'shutdown') h.scene.shutdown(); else h.scene.enter(h.row);
        await staging;
        expect(h.loader.eventNames()).toEqual([]);
        h.textures.exists = () => true; h.loader.emit('complete');
        expect(h.sprites).toHaveLength(0); expect(h.ambience).not.toHaveBeenCalled();
        h.scene.shutdown();
    });

    it('preserves visible painting and scene entry when sheet loading fails', async () => {
        setReducedMotionOverride(false);
        const h = harness(); h.textures.exists = () => false;
        h.scene.enter(h.row); const staging = h.scene.stage();
        await vi.waitFor(() => expect(h.loader.start).toHaveBeenCalledOnce());
        h.loader.emit('loaderror', { key: `district:zone-${h.row.slug}:painting` }); await staging;
        expect(h.loader.eventNames()).toEqual([]);
        expect(h.visible).toHaveBeenLastCalledWith(true);
        expect(h.ambience).toHaveBeenCalledOnce(); h.scene.shutdown();
    });

    it('does not mount decoration after shutdown or restart during station staging', async () => {
        const h = harness(); let resolve!: () => void;
        h.stations.mockImplementationOnce(() => new Promise<void>(r => { resolve = r; }));
        h.scene.enter(h.row); const staging = h.scene.stage(); h.scene.enter(h.row); resolve(); await staging;
        expect(h.ambience).not.toHaveBeenCalled(); expect(h.sprites).toHaveLength(0);
        h.scene.shutdown();
    });
});
