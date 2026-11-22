import { enableProdMode, isDevMode } from '@angular/core';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../environments/environment';
import type { ZoneNightReport } from '../../features/town/scenes/zone/zone-night';
import { TestApiService } from './test-api.service';
import { observeZoneNight, type ZoneNightObservation } from './zone-night-observation';

interface Api { zoneNight(points?: readonly { x: number; y: number }[]): ZoneNightObservation | null }
const testWindow = window as unknown as { __pmdTestApi?: Api };
const initialDebug = environment.debugHooks;
afterEach(() => {
    delete testWindow.__pmdTestApi;
    environment.debugHooks = initialDebug;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function sprite(name: string, frame: string, visible = true) {
    return { name, frame: { name: frame }, visible };
}

function report(): ZoneNightReport {
    return {
        mood: 'volcanic', ambient: 0x5a2622, presence: 1,
        lights: [{ id: 'lava:west-fall', source: 'lava', level: 1 }, { id: 'lava:pool', source: 'lava', level: 0.9 }],
        lava: ['west-fall', 'pool'],
        lamps: [],
        lightMap: { mode: 'map', visible: true, ambient: 0x5a2622, lit: 2, redraws: 3, width: 480, height: 312, fullBright: 2 },
    };
}

function zone(overrides: { key?: string; active?: boolean; slug?: string | null; night?: ZoneNightReport | null } = {}) {
    const night = overrides.night === undefined ? report() : overrides.night;
    const inLava = (x: number, y: number) => x < 50 && y < 120;
    const children = [
        sprite('volcanic-pit:lava:west-fall', '0:7'),
        sprite('volcanic-pit:lava:pool', '1:0', false),
        // The halo and the water are other layers; another zone's lava is not this one's.
        sprite('volcanic-pit:lava-glow:west-fall', '__BASE'),
        sprite('volcanic-pit:water:pool', '3'),
        sprite('mt-blaze:lava:river', '0:2'),
        sprite('leader', 'Walk-0'),
    ];
    const scene = {
        scene: { key: overrides.key ?? 'ZoneScene', isActive: () => overrides.active ?? true },
        row: overrides.slug === null ? undefined : { slug: overrides.slug ?? 'volcanic-pit' },
        game: { loop: { frame: 640 } },
        children: { list: children },
        nightReport: () => night,
        nightSample: (x: number, y: number) => night === null ? null
            : inLava(x, y) ? { r: 1, g: 1, b: 1 } : { r: 0x5a / 255, g: 0x26 / 255, b: 0x22 / 255 },
    };
    return { scene: scene as unknown as Phaser.Scene, night };
}

describe('zone night observation (__pmdTestApi.zoneNight)', () => {
    it('reads only a live zone with a night', () => {
        expect(observeZoneNight(undefined)).toBeNull();
        expect(observeZoneNight(zone({ key: 'HubWorldScene' }).scene)).toBeNull();
        expect(observeZoneNight(zone({ active: false }).scene)).toBeNull();
        expect(observeZoneNight(zone({ slug: null }).scene)).toBeNull();
        // Not a light-map visit: the zone stands no night.
        expect(observeZoneNight(zone({ night: null }).scene)).toBeNull();
    });

    it("copies the report, the zone's own lava surfaces and the light map at the points asked", () => {
        const { scene, night } = zone();
        const observed = observeZoneNight(scene, [{ x: 30, y: 60 }, { x: 300, y: 200 }])!;
        expect(observed).toEqual({
            scene: 'ZoneScene', slug: 'volcanic-pit', loopFrame: 640,
            report: night,
            lava: [
                { region: 'west-fall', frame: '0:7', visible: true },
                { region: 'pool', frame: '1:0', visible: false },
            ],
            samples: [
                { x: 30, y: 60, light: { r: 1, g: 1, b: 1 } },
                { x: 300, y: 200, light: { r: 0x5a / 255, g: 0x26 / 255, b: 0x22 / 255 } },
            ],
        });
        // A copy: the caller cannot reach the scene's report through it.
        expect(observed.report).not.toBe(night);
        (observed.report.lava as string[]).push('caller edit');
        expect(night!.lava).toEqual(['west-fall', 'pool']);
        expect(observeZoneNight(scene)!.samples).toEqual([]);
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
        expect(api.zoneNight()).toBeNull();
        environment.debugHooks = true;
        expect(api.zoneNight([{ x: 30, y: 60 }])).toMatchObject({
            slug: 'volcanic-pit', report: { mood: 'volcanic', lava: ['west-fall', 'pool'] },
            samples: [{ light: { r: 1, g: 1, b: 1 } }],
        });
    });
});
