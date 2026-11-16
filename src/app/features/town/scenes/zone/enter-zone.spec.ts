import { enableProdMode, isDevMode } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());
import MAP from '../../../../../testing/fixtures/zone-test-map.json';
import { environment } from '../../../../../environments/environment';
import { Scenes } from '../../../../shared/enums/scenes';
import { TestApiService } from '../../../../core/services/test-api/test-api.service';
import type { BaseScene } from '../../../../core/scenes/base/base.scene';
import { enterZone, returnToSquare, zoneDevToolsOpen } from './enter-zone';
import { ZoneScene } from './zone.scene';

/** A registry row with an authored map on disk (and the zone browser's capture subject). */
const MAPPED = 'magnetic-quarry';

const initialDebug = environment.debugHooks;
const testWindow = window as unknown as { __pmdTestApi?: { enterZone(slug: string): Promise<boolean> } };
afterEach(() => {
    environment.debugHooks = initialDebug;
    delete testWindow.__pmdTestApi;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function responder(body: unknown, status = 200) {
    return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
}

function fakeScene(key: string = Scenes.HubWorld) {
    const transitionTo = vi.fn(async () => undefined);
    return { scene: { key }, transitionTo, asBase: () => ({ scene: { key }, transitionTo }) as unknown as BaseScene };
}

/** Angular's real production boundary, as the zone authoring spec exercises it. */
function productionBuild(debugHooks: boolean): void {
    vi.stubGlobal('ngDevMode', true);
    enableProdMode();
    expect(isDevMode()).toBe(false);
    environment.debugHooks = debugHooks;
}

describe('enterZone (the hook and the F3 zone browser share it)', () => {
    it('transitions into a mapped registry zone with its slug', async () => {
        const live = fakeScene();
        const fetchMap = responder(MAP);
        expect(await enterZone(live.asBase, MAPPED, fetchMap)).toBe(true);
        expect(fetchMap).toHaveBeenCalledWith(`maps/zone-${MAPPED}.json`);
        expect(live.transitionTo).toHaveBeenCalledWith(Scenes.Zone, ZoneScene, { slug: MAPPED });
    });

    it('refuses an unknown slug without fetching, and an unmapped zone without moving', async () => {
        const live = fakeScene();
        const fetchMap = responder(MAP);
        expect(await enterZone(live.asBase, 'not-a-zone', fetchMap)).toBe(false);
        expect(fetchMap).not.toHaveBeenCalled();
        expect(await enterZone(live.asBase, MAPPED, responder(MAP, 404))).toBe(false);
        expect(live.transitionTo).not.toHaveBeenCalled();
    });

    it('reads the live scene after the map fetch, and refuses with none', async () => {
        const order: string[] = [];
        const fetchMap = vi.fn<typeof fetch>(async () => {
            order.push('fetch');
            return new Response(JSON.stringify(MAP));
        });
        const live = fakeScene();
        await enterZone(() => { order.push('scene'); return live.asBase(); }, MAPPED, fetchMap);
        expect(order).toEqual(['fetch', 'scene']);
        expect(await enterZone(() => undefined, MAPPED, responder(MAP))).toBe(false);
    });

    it('is shut in production unless the build carries debugHooks', async () => {
        const live = fakeScene();
        productionBuild(false);
        expect(zoneDevToolsOpen()).toBe(false);
        expect(await enterZone(live.asBase, MAPPED, responder(MAP))).toBe(false);
        expect(await returnToSquare(live.asBase())).toBe(false);
        expect(live.transitionTo).not.toHaveBeenCalled();
        environment.debugHooks = true;
        expect(zoneDevToolsOpen()).toBe(true);
        expect(await enterZone(live.asBase, MAPPED, responder(MAP))).toBe(true);
    });
});

describe('returnToSquare', () => {
    it('takes a zone back to the square as its own exit would', async () => {
        const { HubWorldScene } = await import('../hub-world/hub-world.scene');
        const zone = fakeScene(Scenes.Zone);
        expect(await returnToSquare(zone.asBase())).toBe(true);
        expect(zone.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, HubWorldScene, { from: 'zone' });
    });

    it('does nothing in the square or with no scene', async () => {
        const hub = fakeScene(Scenes.HubWorld);
        expect(await returnToSquare(hub.asBase())).toBe(false);
        expect(hub.transitionTo).not.toHaveBeenCalled();
        expect(await returnToSquare(undefined)).toBe(false);
    });
});

describe('__pmdTestApi.enterZone', () => {
    function install(scene: unknown) {
        const service = Object.create(TestApiService.prototype) as TestApiService;
        Object.assign(service, {
            scenes: { getCurrentScene: () => scene },
            installEventLogs: vi.fn().mockResolvedValue(undefined),
        });
        (service as unknown as { installHooks(): void }).installHooks();
        return testWindow.__pmdTestApi!;
    }

    it('still returns false for unknown slugs and unmapped zones', async () => {
        const live = fakeScene();
        const api = install(live.asBase());
        const fetchMap = vi.fn<typeof fetch>(async () => new Response('<html>app shell</html>'));
        vi.stubGlobal('fetch', fetchMap);
        expect(await api.enterZone('not-a-zone')).toBe(false);
        expect(fetchMap).not.toHaveBeenCalled();
        expect(await api.enterZone(MAPPED)).toBe(false);
        expect(fetchMap).toHaveBeenCalledWith(`maps/zone-${MAPPED}.json`);
        expect(live.transitionTo).not.toHaveBeenCalled();
    });

    it('enters a mapped zone through the shared function', async () => {
        const live = fakeScene();
        const api = install(live.asBase());
        vi.stubGlobal('fetch', responder(MAP));
        expect(await api.enterZone(MAPPED)).toBe(true);
        expect(live.transitionTo).toHaveBeenCalledWith(Scenes.Zone, ZoneScene, { slug: MAPPED });
    });

    it('stays shut for a production admin', async () => {
        const live = fakeScene();
        const api = install(live.asBase());
        vi.stubGlobal('fetch', responder(MAP));
        productionBuild(false);
        expect(await api.enterZone(MAPPED)).toBe(false);
    });
});
