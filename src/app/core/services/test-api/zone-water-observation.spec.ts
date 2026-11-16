import { enableProdMode, isDevMode } from '@angular/core';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../../environments/environment';
import type { ZoneAmbienceDiagnostics } from '../../../features/town/lib/zones/zone-ambience-contract';
import { TestApiService } from './test-api.service';
import { liveZoneWaterTextures, observeZoneWater, type ZoneWaterObservation } from './zone-water-observation';

interface Api {
    zoneAmbience(): ZoneWaterObservation | null;
    zoneWaterTexturesLive(keys: readonly string[]): boolean[] | null;
}
const testWindow = window as unknown as { __pmdTestApi?: Api };
const initialDebug = environment.debugHooks;
afterEach(() => {
    delete testWindow.__pmdTestApi;
    environment.debugHooks = initialDebug;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function sprite(name: string, texture: string, frame: string, extra: Record<string, unknown> = {}) {
    return { name, texture: { key: texture }, frame: { name: frame, width: 40, height: 30 }, x: 192, y: 0, depth: -0.5,
        visible: true, tintTopLeft: 0xffffff, ...extra };
}

function zone(overrides: { key?: string; active?: boolean; slug?: string | null } = {}) {
    const diagnostics: ZoneAmbienceDiagnostics = { state: 'ready', regionCount: 2, particleCount: 1, textureCount: 2, retainedBytes: 64, issues: ['note'] };
    const textures = new Set(['__zone-water-3', '__zone-water-4', '__zone-water-9', 'painting']);
    const children = [
        sprite('waterfall-lake:water:main-fall', '__zone-water-3', '7', { tintTopLeft: 0x8588b8 }),
        sprite('waterfall-lake:water:lake-centre', '__zone-water-4', '0', { x: 152, y: 79, visible: false }),
        sprite('', '__zone-water-3', 'spray'),
        sprite('', '__zone-water-3', 'spray', { visible: false }),
        // Another owner's art, even with a water-looking frame, is not this zone's water.
        sprite('mt-blaze:water:lava', '__zone-water-9', '0'),
        sprite('', '__zone-water-9', 'spray'),
        sprite('leader', 'pokemon-25', 'Walk-0'),
    ];
    const scene = {
        scene: { key: overrides.key ?? 'ZoneScene', isActive: () => overrides.active ?? true },
        row: overrides.slug === null ? undefined : { slug: overrides.slug ?? 'waterfall-lake' },
        game: { loop: { frame: 812 }, textures: { exists: (key: string) => textures.has(key) } },
        textures: { exists: (key: string) => textures.has(key) },
        children: { list: children },
        worldArt: { below: { texture: { key: 'painting' }, x: 0, y: 0, frame: { width: 456, height: 312 }, depth: 0, visible: true, tintTopLeft: 0x8588b8 } },
        ambienceDiagnostics: () => diagnostics,
        outdoorLightingFrame: () => ({ tint: 0x8588b8, duskMix: 1, nightStrength: 1, emissiveStrength: 1, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
    };
    return { scene: scene as unknown as Phaser.Scene, diagnostics, textures };
}

describe('zone water observation', () => {
    it('reads only a live zone', () => {
        expect(observeZoneWater(undefined)).toBeNull();
        expect(observeZoneWater(zone({ key: 'HubWorldScene' }).scene)).toBeNull();
        expect(observeZoneWater(zone({ active: false }).scene)).toBeNull();
        expect(observeZoneWater(zone({ slug: null }).scene)).toBeNull();
    });

    it("copies the zone's own named water layers, its spray and the painting under them", () => {
        const { scene, diagnostics } = zone();
        const observed = observeZoneWater(scene)!;
        expect(observed).toEqual({
            scene: 'ZoneScene', slug: 'waterfall-lake', loopFrame: 812,
            ambience: diagnostics,
            painting: { texture: 'painting', x: 0, y: 0, width: 456, height: 312, depth: 0, visible: true, tint: 0x8588b8 },
            lighting: { tint: 0x8588b8, duskMix: 1, nightStrength: 1 },
            water: [
                { region: 'main-fall', texture: '__zone-water-3', textureLive: true, frame: '7', x: 192, y: 0, width: 40, height: 30, depth: -0.5, visible: true, tint: 0x8588b8 },
                { region: 'lake-centre', texture: '__zone-water-4', textureLive: true, frame: '0', x: 152, y: 79, width: 40, height: 30, depth: -0.5, visible: false, tint: 0xffffff },
            ],
            spray: { total: 2, visible: 1 },
        });
        (observed.ambience!.issues as string[]).push('caller edit');
        expect(diagnostics.issues).toEqual(['note']);
    });

    it('reports a released atlas as gone and never vouches for a foreign key', () => {
        const { scene, textures } = zone();
        textures.delete('__zone-water-4');
        expect(observeZoneWater(scene)!.water.map(layer => layer.textureLive)).toEqual([true, false]);
        expect(liveZoneWaterTextures(scene.game, ['__zone-water-3', '__zone-water-4', 'painting'])).toEqual([true, false, false]);
        expect(liveZoneWaterTextures(undefined, ['__zone-water-3'])).toBeNull();
    });

    it('stays closed in optimized production without debug hooks', () => {
        const { scene } = zone();
        const service = Object.create(TestApiService.prototype) as TestApiService;
        Object.assign(service, { scenes: { getCurrentScene: () => scene }, installEventLogs: vi.fn().mockResolvedValue(undefined) });
        (service as unknown as { installHooks(): void }).installHooks();
        const api = testWindow.__pmdTestApi!;
        vi.stubGlobal('ngDevMode', true);
        enableProdMode();
        expect(isDevMode()).toBe(false);
        environment.debugHooks = false;
        expect(api.zoneAmbience()).toBeNull();
        expect(api.zoneWaterTexturesLive(['__zone-water-3'])).toBeNull();
        environment.debugHooks = true;
        expect(api.zoneAmbience()?.water).toHaveLength(2);
        expect(api.zoneWaterTexturesLive(['__zone-water-3'])).toEqual([true]);
    });
});
