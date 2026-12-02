import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { getDungeonById, type DungeonDef } from '../../../shared/config/dungeon-registry';
import { RASCAL_CHASE_ID, STORY_RUNS } from '../../story/config/story-runs.config';
import { TILESET_STAND_IN, type TilesetChoice } from '../lib/dungeon-renderer/dungeon-loader.service';

/**
 * iPhone audit F5: a floor whose tileset would not load (a 404, a failed or
 * timed-out request on a degraded link) threw "Tileset not found" out of
 * `buildDungeon`, at entry or after `advanceFloor` had torn the last floor
 * down, and the player sat on a black floor. The build now wears a
 * stand-in and says so once; only a floor nothing at all would dress still
 * throws.
 *
 * The scene is the prototype over a fake, as `story-run-tileset.spec.ts`
 * does. A dojo bout is the shortest build (`buildDojoFloor` straight after
 * the tileset), so the fake runs one and reads which tileset it got.
 */
function fakeScene(choice: TilesetChoice | undefined, def: DungeonDef = getDungeonById('tiny-woods')!) {
    const loadOrStandIn = vi.fn(async () => choice);
    const buildDojoFloor = vi.fn();
    const crashReports = { captureDegradation: vi.fn() };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run: {
            dungeon: () => def,
            isDojo: () => true,
            isTutorial: () => false,
        },
        dungeonLoader: { loadOrStandIn, loadedNames: () => ['DeepDuskForest1'] },
        crashReports,
        buildDojoFloor,
    }) as unknown as DungeonScene;
    const build = (mapName: string, floor = 1) =>
        (scene as unknown as { buildDungeon(mapName: string, floor: number): Promise<void> }).buildDungeon(mapName, floor);
    const standIns = () => (scene as unknown as { tilesetStandIns(): string[] }).tilesetStandIns();
    return { build, standIns, loadOrStandIn, buildDojoFloor, crashReports };
}

describe('a floor whose tileset will not load still builds (iPhone audit F5)', () => {
    it('builds on the stand-in and reports the degradation', async () => {
        const { build, buildDojoFloor, crashReports } = fakeScene({ mapName: TILESET_STAND_IN, standInFor: 'MtBlaze' });

        await build('MtBlaze');

        expect(buildDojoFloor).toHaveBeenCalledExactlyOnceWith(TILESET_STAND_IN);
        expect(crashReports.captureDegradation).toHaveBeenCalledExactlyOnceWith(
            'dungeon/tileset-stand-in',
            `Tileset MtBlaze did not load; the floor was built on ${TILESET_STAND_IN}`,
            { 'run.id': 'tiny-woods', 'tileset.missing': 'MtBlaze', 'tileset.standIn': TILESET_STAND_IN },
        );
    });

    it('reports the same miss under one identity every floor, so the session sends it once', async () => {
        const { build, crashReports } = fakeScene({ mapName: TILESET_STAND_IN, standInFor: 'MtBlaze' });

        await build('MtBlaze', 1);
        await build('MtBlaze', 2);

        // `captureDegradation` dedupes on (where, message).
        const [first, second] = crashReports.captureDegradation.mock.calls;
        expect(second.slice(0, 2)).toEqual(first.slice(0, 2));
    });

    it('builds on its own tileset and reports nothing when it loads', async () => {
        const { build, buildDojoFloor, crashReports } = fakeScene({ mapName: 'MtBlaze' });

        await build('MtBlaze');

        expect(buildDojoFloor).toHaveBeenCalledExactlyOnceWith('MtBlaze');
        expect(crashReports.captureDegradation).not.toHaveBeenCalled();
    });

    it('still throws when neither the tileset nor any stand-in loads', async () => {
        const { build, buildDojoFloor } = fakeScene(undefined);

        await expect(build('MtBlaze')).rejects.toThrow('Tileset not found: MtBlaze');
        expect(buildDojoFloor).not.toHaveBeenCalled();
    });

    it('offers a cached tileset, then the last stand-in, to a run with none of its own', async () => {
        const { build, loadOrStandIn, standIns } = fakeScene({ mapName: 'MtBlaze' });

        expect(standIns()).toEqual(['DeepDuskForest1', TILESET_STAND_IN]);
        await build('MtBlaze');
        expect(loadOrStandIn).toHaveBeenCalledWith(expect.anything(), 'MtBlaze', ['DeepDuskForest1', TILESET_STAND_IN]);
    });

    it("puts a story run's own stand-in first", () => {
        const chase = STORY_RUNS[RASCAL_CHASE_ID];
        const { standIns } = fakeScene({ mapName: 'BackLanes' }, chase.def);

        expect(standIns()).toEqual([chase.fallbackTileset, 'DeepDuskForest1', TILESET_STAND_IN]);
    });
});
