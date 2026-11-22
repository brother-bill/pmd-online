import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import ROW from '../../../../../testing/fixtures/zone-test-row.json';
import type { ZoneRegistryEntry } from '../../../../shared/config/zones/zone-registry';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { zoneDescriptor } from '../../../../core/scenes/district-kit/zone-descriptor';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { LightingFrame, LightingProfile } from '../../../../shared/lib/lighting/lighting.types';
import type { ZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { newYorkTime } from '../../../../../testing/civil-time';
import { ZoneScene } from './zone.scene';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/** The scene's own night hooks, without its injected services. */
class Probe extends ZoneScene {
    enter(slug: string, camp = false) { this.onInit({ slug, camp }); }
    descriptorNow(): Promise<DistrictDescriptor> { return this.resolveDescriptor(); }
    frame(): LightingFrame { return this.outdoorLightingFrame(); }
    mountNight() { this.mountZoneNight(); }
    shutdown() { this.onShutdown(); }
}

const volcanic = ZONE_REGISTRY.find(entry => entry.slug === 'volcanic-pit')!;

function harness(at: Date, settings: { alwaysDaytime?: boolean } = {}) {
    const events = new EventEmitter();
    const scene = Object.create(Probe.prototype) as Probe;
    let spec: ZoneAmbienceSpec | null = null;
    const ambience = { spec: () => spec };
    Object.assign(scene, {
        visitId: 0, events, row: volcanic, camp: null,
        descriptor: zoneDescriptor(volcanic),
        lightingClock: {
            now: () => at,
            profile: (authored: LightingProfile) => ({ ...authored, alwaysDaytime: settings.alwaysDaytime === true || authored.alwaysDaytime === true }),
        },
        add: {}, textures: { exists: () => false }, time: { now: 0 },
        worldArt: { below: { frame: { realWidth: 320, realHeight: 240 } } },
        map: { widthPx: 320, heightPx: 240 },
        effectiveReducedMotion: () => false,
        clearDistrictAmbience: vi.fn(),
        // The base's own shutdown is its spec's; this one is the zone's hook.
        lightingVisit: { cancel: vi.fn() }, stationNpcs: new Map(), stationSitters: new Map(),
        swappableKeepers: new Set(), districtLabels: new Set(), clearInteractables: vi.fn(),
        ambience,
    });
    return { scene, events, setSpec: (next: ZoneAmbienceSpec | null) => { spec = next; } };
}

describe('ZoneScene night wiring', () => {
    it('gives a Friend Area visit a light map, and leaves the plot and story descriptors alone', async () => {
        const { scene } = harness(newYorkTime(2026, 9, 4, 22));
        scene.enter(volcanic.slug);
        expect((await scene.descriptorNow()).lighting).toEqual({ lightMap: true });
        scene.enter(volcanic.slug, false);
        const camp = await scene.descriptorNow();
        expect(camp.lighting).toEqual({ lightMap: true });
        // The plot's home grounds and every other caller of the bare descriptor keep the town tint.
        expect(zoneDescriptor(ROW as ZoneRegistryEntry).lighting).toEqual({});
    });

    it('hands the ambience the mood frame: the town dusk, the mood ambient as tint', () => {
        const { scene } = harness(newYorkTime(2026, 9, 4, 21));
        Object.assign(scene, { descriptor: { ...zoneDescriptor(volcanic), lighting: { lightMap: true } } });
        const frame = scene.frame();
        expect(scene.zoneMood()).toBe('volcanic');
        expect(frame.tint).toBe(BALANCE.zoneNight.moods.volcanic.night);
        expect(frame.duskMix).toBe(1);
        // Without a light map (before the descriptor resolves) it is the town's own frame.
        Object.assign(scene, { descriptor: zoneDescriptor(volcanic) });
        expect(scene.frame().tint).not.toBe(BALANCE.zoneNight.moods.volcanic.night);
    });

    it('reads the sidecar mood once it is parsed', () => {
        const { scene, setSpec } = harness(newYorkTime(2026, 9, 4, 21));
        Object.assign(scene, { descriptor: { ...zoneDescriptor(volcanic), lighting: { lightMap: true } } });
        setSpec({ version: 1, slug: volcanic.slug, painting: { width: 320, height: 240 }, water: [], mood: 'eerie' });
        expect(scene.zoneMood()).toBe('eerie');
        expect(scene.frame().tint).toBe(BALANCE.zoneNight.moods.eerie.night);
    });

    it('is the day ambient under "Always daytime"', () => {
        const { scene } = harness(newYorkTime(2026, 9, 4, 23), { alwaysDaytime: true });
        Object.assign(scene, { descriptor: { ...zoneDescriptor(volcanic), lighting: { lightMap: true } } });
        expect(scene.frame().tint).toBe(0xffffff);
    });

    it('stands the night on a light-map visit, reports it, and lets it go at shutdown', () => {
        const { scene, events } = harness(newYorkTime(2026, 9, 4, 21));
        expect(scene.nightReport()).toBeNull();
        // No light map (the bare descriptor): no night.
        scene.mountNight();
        expect(scene.nightReport()).toBeNull();
        Object.assign(scene, { descriptor: { ...zoneDescriptor(volcanic), lighting: { lightMap: true } } });
        scene.mountNight();
        const report = scene.nightReport()!;
        expect(report.mood).toBe('volcanic');
        expect(report.ambient).toBe(BALANCE.zoneNight.moods.volcanic.night);
        expect(report.lightMap).toMatchObject({ width: 320, height: 240 });
        expect(events.listenerCount('update')).toBe(1);
        // A second mount replaces the first, never doubles it.
        scene.mountNight();
        expect(events.listenerCount('update')).toBe(1);
        scene.shutdown();
        expect(scene.nightReport()).toBeNull();
        expect(events.listenerCount('update')).toBe(0);
    });
});
