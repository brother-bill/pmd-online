import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { getDungeonById, type DungeonDef } from '../../../shared/config/dungeon-registry';
import { RASCAL_CHASE_ID, STORY_RUNS } from '../../story/config/story-runs.config';

/**
 * A story run whose own tileset is not on the CDN still starts, on its
 * stand-in (player report 2026-11-10: "The Back Lanes dungeon doesn't load
 * up"). `tilesets/BackLanes/dungeon-atlas.*` is a 404, and `onPreload` did
 * swap to `ConcealedRuins` once its HEAD check answered. But Phaser does
 * not await an async preload (`BaseScene.preload`): with nothing queued
 * yet it calls `create` at the preload's first await, and `onCreate` built
 * the first floor on `BackLanes` and threw "Tileset not found".
 *
 * So these drive the two phases the way Phaser does, `onPreload` NOT
 * awaited and `onCreate` straight after, and read which tileset the first
 * floor is built on. The scene is the prototype over a fake, as
 * `trap-draw.spec.ts` does; the preload's work past the tileset parks on a
 * promise that never settles, and the build stops the creation.
 */
const STOP = new Error('stop after the first build');

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => (resolve = r));
    return { promise, resolve };
}

function fakeScene(def: DungeonDef) {
    const exists = deferred<boolean>();
    const dungeonLoader = { exists: vi.fn(() => exists.promise), load: vi.fn(async () => undefined) };
    const buildDungeon = vi.fn(async () => {
        throw STOP;
    });
    const crashReports = { captureDegradation: vi.fn() };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        currentMapName: 'DeepDuskForest1',
        run: {
            isActive: () => true,
            runSeed: () => 1,
            dungeon: () => def,
            floorTileset: () => def.tileset,
            peekResumeFloor: () => null,
            isJoiningInProgress: () => false,
            isPit: () => false,
            isDojo: () => false,
            isTutorial: () => false,
            notePresentOnFloor: vi.fn(),
        },
        floorEntry: { begin: vi.fn() },
        // The visit's floor-item manager, made at the head of the preload
        // (`beginItemManagerVisit`): not the subject here.
        injectableService: {
            createInjectableClass: () => ({ destroy: vi.fn(), preloadItemTextures: vi.fn() }),
        },
        nameText: (key: string) => key,
        dungeonLoader,
        crashReports,
        // The rest of the preload (roster, textures, the loader pass) is not
        // the subject: it waits here for good.
        resolveFirstClearCap: () => new Promise(() => {}),
        unstuck: { register: () => () => {} },
        cameras: { main: { setAlpha: vi.fn() } },
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        buildDungeon,
    }) as unknown as DungeonScene;
    const phases = scene as unknown as { onPreload(): Promise<void>; onCreate(): Promise<void> };
    return { phases, exists, dungeonLoader, buildDungeon, crashReports };
}

/** `BaseScene.preload` then `create`, as Phaser runs them on an empty loader queue. */
function enter(phases: { onPreload(): Promise<void>; onCreate(): Promise<void> }): Promise<void> {
    void phases.onPreload();
    return phases.onCreate();
}

describe('a story run whose own tileset is missing still starts (2026-11-10)', () => {
    const chase = STORY_RUNS[RASCAL_CHASE_ID];

    it('the Back Lanes build their first floor on the stand-in when their atlas is a 404', async () => {
        const { phases, exists, dungeonLoader, buildDungeon } = fakeScene(chase.def);
        const created = enter(phases);
        // Create is already waiting when the CDN answers.
        exists.resolve(false);

        await expect(created).rejects.toBe(STOP);
        expect(dungeonLoader.exists).toHaveBeenCalledExactlyOnceWith('BackLanes');
        expect(buildDungeon).toHaveBeenCalledExactlyOnceWith('ConcealedRuins', null, true);
        expect(dungeonLoader.load).not.toHaveBeenCalledWith(expect.anything(), 'BackLanes');
    });

    it('says so once: one report naming the run, the missing tileset and the stand-in (R73)', async () => {
        const { phases, exists, crashReports } = fakeScene(chase.def);
        const created = enter(phases);
        exists.resolve(false);

        await expect(created).rejects.toBe(STOP);
        expect(crashReports.captureDegradation).toHaveBeenCalledExactlyOnceWith(
            'dungeon/tileset-stand-in',
            `Story run ${RASCAL_CHASE_ID} wore its stand-in tileset ConcealedRuins: BackLanes is not on the CDN`,
            { 'run.id': RASCAL_CHASE_ID, 'tileset.missing': 'BackLanes', 'tileset.standIn': 'ConcealedRuins' },
        );
    });

    it('they wear their own tileset once it is on the CDN, and report nothing', async () => {
        const { phases, exists, buildDungeon, crashReports } = fakeScene(chase.def);
        const created = enter(phases);
        exists.resolve(true);

        await expect(created).rejects.toBe(STOP);
        expect(buildDungeon).toHaveBeenCalledExactlyOnceWith('BackLanes', null, true);
        expect(crashReports.captureDegradation).not.toHaveBeenCalled();
    });

    it('a run with no stand-in asks the CDN nothing and builds on its own tileset', async () => {
        const { phases, dungeonLoader, buildDungeon, crashReports } = fakeScene(getDungeonById('tiny-woods')!);

        await expect(enter(phases)).rejects.toBe(STOP);
        expect(dungeonLoader.exists).not.toHaveBeenCalled();
        expect(buildDungeon).toHaveBeenCalledExactlyOnceWith('TinyWoods', null, true);
        expect(crashReports.captureDegradation).not.toHaveBeenCalled();
    });
});
