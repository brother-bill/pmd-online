import { enableProdMode, isDevMode } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../environments/environment';
import type { BossArenaBackdropObservation } from '../../features/dungeon/lib/boss/boss-arena-backdrop';
import { TestApiService } from './test-api.service';

interface Api { bossArenaAmbience(): BossArenaBackdropObservation | null }
const testWindow = window as unknown as { __pmdTestApi?: Api };
const initialDebug = environment.debugHooks;
afterEach(() => {
    delete testWindow.__pmdTestApi;
    environment.debugHooks = initialDebug;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function setup() {
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, { installEventLogs: vi.fn().mockResolvedValue(undefined) });
    (service as unknown as { installHooks(): void }).installHooks();
    return { api: testWindow.__pmdTestApi!, service };
}

const snapshot: BossArenaBackdropObservation = {
    ownerId: 7, generation: 2, state: 'ready', slug: 'mt-blaze',
    presentation: { scale: 1, origin: { x: -16, y: -36 }, crop: { x: 0, y: 0, width: 536, height: 480 }, depth: -1 },
    painted: { x: -16, y: -36, width: 536, height: 480 }, padded: true, visibleTiles: 0,
    objects: [{ objectId: 3, name: 'mt-blaze:biome:embers', x: 120, y: 150, scaleX: 3, scaleY: 3, depth: -0.5, visible: true,
        crop: { x: 0, y: 0, width: 3, height: 3 } }],
    actors: [{ name: 'leader', x: 240, y: 280, scaleX: 1, scaleY: 1, depth: 20, visible: true, crop: null }],
    ambience: { state: 'ready', regionCount: 0, particleCount: 12, textureCount: 1, retainedBytes: 144, issues: [] },
};

describe('boss arena ambience observation test API', () => {
    it('returns copied live observations and reports no owner as null', () => {
        const { api, service } = setup();
        expect(api.bossArenaAmbience()).toBeNull();
        service.registerBossArenaAmbienceReader(() => snapshot);
        const observed = api.bossArenaAmbience()!;
        expect(observed).toMatchObject({ ownerId: 7, generation: 2, objects: [{ objectId: 3 }] });
        (observed as { ownerId: number }).ownerId = 999;
        (observed as { generation: number }).generation = 999;
        (observed.objects[0] as { objectId: number }).objectId = 999;
        (observed.objects[0].crop as { x: number }).x = 99;
        (observed.presentation!.origin as { x: number }).x = 999;
        (observed.ambience!.issues as string[]).push('caller edit');
        expect(api.bossArenaAmbience()).toEqual(snapshot);
        service.registerBossArenaAmbienceReader(undefined);
        expect(api.bossArenaAmbience()).toBeNull();
    });

    it('keeps the observation unavailable in optimized production without debug hooks', () => {
        const { api, service } = setup();
        service.registerBossArenaAmbienceReader(() => snapshot);
        vi.stubGlobal('ngDevMode', true);
        enableProdMode();
        expect(isDevMode()).toBe(false);
        environment.debugHooks = false;
        expect(api.bossArenaAmbience()).toBeNull();
        environment.debugHooks = true;
        expect(api.bossArenaAmbience()).toEqual(snapshot);
    });
});
