import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { DungeonScene } from './dungeon.scene';
import { AssetService } from '../../../core/services/asset.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { DungeonLoaderService, TILESET_STAND_IN } from '../lib/dungeon-renderer/dungeon-loader.service';

/**
 * Sentry PMD-ONLINE-8D (2026.12.08+3261e8f, 10 in a day): "Tileset not
 * found: TinyWoods, and no stand-in loaded", out of `buildDungeon` via
 * `onCreate`. Run Tiny Woods, go home, go back in: the scene had freed the
 * Tiny Woods atlas on its way out (`onShutdown`), so the re-entry fetched it
 * again, and on a slow link that fetch failed. Tiny Woods is the last
 * stand-in (`TILESET_STAND_IN`), so there was nothing behind it. The same
 * window had PMD-ONLINE-BJ, that atlas removed under a live sprite.
 *
 * Now the stand-in loads beside the visit's own tileset in the preload pass
 * (`loadVisitTilesets`), it is never freed, and the shutdown frees nothing.
 *
 * The scene is the prototype over the fake Phaser scene with the REAL
 * loader, so what is in the texture cache between visits is the loader's
 * own doing. A dojo bout is the shortest build (`buildDojoFloor` straight
 * after the tileset), as in `tileset-stand-in.spec.ts`; the shutdown runs
 * the real `onShutdown` over stubs for everything it tears down.
 */

const ATLAS = `dungeon:atlas:${TILESET_STAND_IN}`;
const IMAGE = `dungeon:tiles:${TILESET_STAND_IN}`;

/** Anything `onShutdown` tears down that this spec does not look at: callable, and every property another. */
function teardownStub(): unknown {
    const fn = (): unknown => stub;
    const stub: unknown = new Proxy(fn, {
        get: (_target, key) => (key === 'then' || typeof key === 'symbol' ? undefined : stub),
    });
    return stub;
}

function harness() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{ provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } }],
    });
    const loader = TestBed.inject(DungeonLoaderService);
    const fake = fakePhaserScene(makeSpriteManifest(['Idle']));
    const buildDojoFloor = vi.fn();
    const stub = teardownStub();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        load: fake.scene.load,
        textures: fake.scene.textures,
        events: fake.scene.events,
        currentMapName: TILESET_STAND_IN,
        run: { dungeon: () => getDungeonById('tiny-woods'), isDojo: () => true, isTutorial: () => false },
        dungeonLoader: loader,
        crashReports: { captureDegradation: vi.fn(), reportRejection: () => () => undefined },
        buildDojoFloor,
        // What the shutdown tears down.
        session: { updateLocalStatus: vi.fn() },
        partyVote: {},
        dungeonActionService: stub,
        fishingSpot: stub,
        storySay: stub,
        bossFloorController: stub,
        floorEntry: stub,
        cutsceneCue: stub,
        dungeonTurnStore: stub,
        setGraypatch: vi.fn(),
        cleanupTurnSystem: vi.fn(),
        clearTutorialCoach: vi.fn(),
    });
    const call = (method: string, ...args: unknown[]) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].call(scene, ...args);
    const enter = async () => {
        await call('loadVisitTilesets');
        await call('buildDungeon', TILESET_STAND_IN, 1);
    };
    const leave = () => {
        fake.fireSceneEvent('shutdown');
        call('onShutdown');
    };
    return { scene, fake, loader, buildDojoFloor, enter, leave, call };
}

describe('Tiny Woods, left and entered again (Sentry PMD-ONLINE-8D)', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('keeps its atlas through the shutdown', async () => {
        const { fake, enter, leave } = harness();
        await enter();

        leave();

        expect(fake.liveTextureKeys()).toEqual(expect.arrayContaining([ATLAS, IMAGE]));
    });

    it('builds the re-entry on the atlas it kept when the link fails the fetch', async () => {
        const { fake, buildDojoFloor, enter, leave } = harness();
        await enter();
        leave();
        // The link the second entry meets: the atlas will not load.
        fake.failLoads(ATLAS, IMAGE);
        const requests = fake.loads.length;

        await enter();

        expect(buildDojoFloor).toHaveBeenLastCalledWith(TILESET_STAND_IN);
        expect(buildDojoFloor).toHaveBeenCalledTimes(2);
        expect(fake.loads).toHaveLength(requests);
    });

    it('loads the atlas again, and waits for it, when something else freed it between runs', async () => {
        const { fake, loader, buildDojoFloor, enter, leave } = harness();
        await enter();
        leave();
        fake.scene.textures.remove(ATLAS);
        fake.deferLoads(true);

        const entering = enter();
        await vi.waitFor(() => expect(fake.loads.filter(file => file.key === ATLAS)).toHaveLength(2));
        // The build is waiting on the batch, not wearing a texture that is gone.
        expect(buildDojoFloor).toHaveBeenCalledTimes(1);
        fake.flush();
        await entering;

        expect(buildDojoFloor).toHaveBeenCalledTimes(2);
        expect(buildDojoFloor).toHaveBeenLastCalledWith(TILESET_STAND_IN);
        expect(fake.scene.textures.exists(ATLAS)).toBe(true);
        expect(loader.get(TILESET_STAND_IN)?.state).toBe('loaded');
    });

    it("loads the stand-in beside another dungeon's tileset, so a failed one is worn over at once", async () => {
        const { scene, fake, buildDojoFloor, call } = harness();
        Object.assign(scene, { currentMapName: 'MtBlaze' });
        fake.failLoads('dungeon:atlas:MtBlaze');

        await call('loadVisitTilesets');
        expect(fake.loads.map(file => file.key)).toEqual(expect.arrayContaining([ATLAS, IMAGE]));
        const requests = fake.loads.filter(file => file.key === ATLAS).length;
        await call('buildDungeon', 'MtBlaze', 1);

        expect(buildDojoFloor).toHaveBeenCalledExactlyOnceWith(TILESET_STAND_IN);
        // The stand-in came from the preload pass; the build asked for it no more.
        expect(fake.loads.filter(file => file.key === ATLAS)).toHaveLength(requests);
    });
});
