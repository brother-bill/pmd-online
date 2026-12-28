import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { getDungeonById, tilesetForFloor } from '../../../shared/config/dungeon-registry';

/**
 * The stairs into a long dungeon's deeper section change the tileset
 * (#7034). Driven through the scene's own `advanceFloor` over a hand-built
 * stand-in (the `leader-sprite-floor.spec.ts` technique), stopped at the
 * floor build, which is where the tileset it was handed is read.
 */

const STOP = new Error('stop at the build');

const FOREST = getDungeonById('purity-forest')!;

/** A Purity Forest run standing on `floor`, wearing `wearing`. */
function sceneOn(floor: number, wearing: string) {
    const buildDungeon = vi.fn(async (_mapName: string, _floor: number) => {
        throw STOP;
    });
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        sceneVisit: {},
        currentMapName: wearing,
        fadeToBlack: vi.fn(async () => true),
        pokemonLoader: { beginStretch: () => undefined, loadPokemon: async () => undefined }, freeLeftSprites: () => undefined,
        persistLeader: vi.fn(async () => undefined),
        crashReports: { reportRejection: () => () => undefined },
        floorSync: { hostCarryEscorts: vi.fn() },
        captureCarryOver: vi.fn(),
        cleanupTurnSystem: vi.fn(),
        dungeonTurnStore: { floorNumber: () => floor, addMessage: vi.fn() },
        run: {
            isPit: () => false,
            isSeeded: () => false,
            floorTileset: (n: number) => tilesetForFloor(FOREST, n),
        },
        beginFloorEntry: vi.fn(),
        buildDungeon,
    });
    return { scene, buildDungeon };
}

/** Down the stairs, or down a shortcut to `landing`. */
async function advance(floor: number, wearing: string, landing?: number): Promise<[string, number]> {
    const { scene, buildDungeon } = sceneOn(floor, wearing);
    if (landing !== undefined) Object.assign(scene, { shortcutPending: { from: floor, landing } });
    const advanceFloor = (DungeonScene.prototype as unknown as { advanceFloor(): Promise<void> }).advanceFloor;
    await expect(advanceFloor.call(scene)).rejects.toBe(STOP);
    expect(buildDungeon).toHaveBeenCalledTimes(1);
    return buildDungeon.mock.calls[0];
}

describe("the stairs into a deeper section (#7034)", () => {
    it('Purity Forest sections start where the registry says', () => {
        expect(FOREST.tilesetSections!.map(s => [s.tileset, s.fromFloor])).toEqual([
            ['PurityForest4', 4],
            ['PurityForest6', 7],
            ['PurityForest7', 10],
        ]);
    });

    it("build the next floor on the section's tileset", async () => {
        expect(await advance(3, 'PurityForest2')).toEqual(['PurityForest4', 4]);
        expect(await advance(9, 'PurityForest6')).toEqual(['PurityForest7', 10]);
    });

    it('keep the tileset inside a section', async () => {
        expect(await advance(1, 'PurityForest2')).toEqual(['PurityForest2', 2]);
        expect(await advance(4, 'PurityForest4')).toEqual(['PurityForest4', 5]);
    });

    it('keep a stand-in inside a section, so the floor does not ask again for the tileset that failed', async () => {
        expect(await advance(5, 'TinyWoods')).toEqual(['TinyWoods', 6]);
    });

    it("leave a stand-in at the next section's first floor", async () => {
        expect(await advance(6, 'TinyWoods')).toEqual(['PurityForest6', 7]);
    });

    it('a shortcut over whole sections wears the one it lands in, and builds nothing between (doc 105)', async () => {
        expect(await advance(3, 'PurityForest2', 11)).toEqual(['PurityForest7', 11]);
        // Onto the first floor of a section, and inside the one it left
        expect(await advance(3, 'PurityForest2', 7)).toEqual(['PurityForest6', 7]);
        expect(await advance(4, 'PurityForest4', 6)).toEqual(['PurityForest4', 6]);
        expect(await advance(4, 'TinyWoods', 6)).toEqual(['TinyWoods', 6]);
    });
});

describe("a deeper section's own track (#7034)", () => {
    const CAVE = getDungeonById('quicksand-cave')!;

    function trackOn(floor: number): string {
        const play = vi.fn(async () => undefined);
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            run: {
                isActive: () => true,
                onBossFloor: () => false,
                descent: () => null,
                dungeon: () => CAVE,
                floorTileset: (n: number) => tilesetForFloor(CAVE, n),
            },
            dungeonTurnStore: { floorNumber: () => floor },
            musicService: { play, stop: vi.fn(), current: () => null },
        });
        (DungeonScene.prototype as unknown as { playFloorBgm(o: object): void }).playFloorBgm.call(scene, {});
        expect(play).toHaveBeenCalledTimes(1);
        return (play.mock.calls[0] as unknown as [string])[0];
    }

    it("plays the dungeon's theme above the section and the section's own from its first floor", () => {
        const pitFrom = CAVE.tilesetSections![0].fromFloor;
        expect(trackOn(pitFrom - 1)).toBe('explorers_of_sky/1-41-quicksand-cave');
        expect(trackOn(pitFrom)).toBe('explorers_of_sky/1-42-quicksand-pit');
    });
});
