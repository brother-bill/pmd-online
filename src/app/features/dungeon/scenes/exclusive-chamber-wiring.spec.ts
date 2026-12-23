import { describe, expect, it, vi } from 'vitest';

// EventBus wraps a Phaser emitter, so the package comes from the ONE shared
// factory (`phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { DungeonGenerator } from '../lib/dungeon-generator/dungeon-generator';
import { DungeonStateManager } from '../lib/dungeon-state';
import type { CapRunKind } from '../lib/progression/first-clear-cap';
import { builtChamberPlacements } from '../../../shared/config/exclusive-items/exclusive-chamber-placements';
import { DEPOSIT_BOX_IDS } from '../../../shared/config/deposit-box.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { floorHasSealedStairs } from '../../../shared/lib/dungeon-detour/dungeon-detour';
import { chamberTreasure } from '../../../shared/lib/items/deposit-box';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import { floorSeedFrom } from '../../../shared/lib/util/rng';
import { dtefAtlasFrames, fakeTileScene } from '../../../../testing/dungeon-tile-scene.fake';

/**
 * Doc 88 §5.1, EX-3b and EX-5, through the scene: a type Silk's or built
 * legend item's floor always has a sealed staircase, and the chamber behind
 * it always holds the box AND the item; on an expedition only. The rule itself is `exclusive-chamber.spec.ts`.
 */

const SIDE_PATH = 'side-path';
/** White Silk's floor. */
const SILK_FLOOR = 40;
const SILK = 'white_silk';
const SEALED_LINE = 'dungeon.log.stairs.sealed-somewhere';
const OTHER_KINDS: CapRunKind[] = ['seeded', 'pit', 'story', 'raid', 'dojo', 'tutorial'];

/** The first floor seeds from `from` whose own roll says no seal. */
function unsealedSeeds(count: number, from = 1): number[] {
    const out: number[] = [];
    for (let run = from; out.length < count; run++) {
        const seed = floorSeedFrom(run, SILK_FLOOR);
        if (!floorHasSealedStairs(seed)) out.push(seed);
    }
    return out;
}
const [SEED] = unsealedSeeds(1);

interface Floor {
    kind?: CapRunKind;
    active?: boolean;
    dungeonId?: string;
    seed?: number;
    contentsSeed?: number;
    /** Null is an unsalted run, whose items are the floor seed's. */
    salt?: number | null;
}

function runStub({ kind = 'expedition', active = true, dungeonId = SIDE_PATH, seed = SEED, contentsSeed = seed, salt = null }: Floor) {
    return {
        isActive: () => active,
        capRunKind: () => kind,
        dungeon: () => getDungeonById(dungeonId),
        dl: () => 40,
        floorSeed: () => seed,
        floorContentsSeed: () => contentsSeed,
        contentsSalt: () => salt,
        onBossFloor: () => false,
        isDojo: () => kind === 'dojo',
        // The memory room is the tutorial's only detour, never a chamber.
        isTutorial: () => false,
        isPit: () => kind === 'pit',
        isSeeded: () => kind === 'seeded',
    };
}

const method = (name: string) =>
    (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[name];

/** A built floor of the dungeon, with the scene's seal pass still to run. */
function floorScene(options: Floor = {}) {
    const run = runStub(options);
    const { result } = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed: run.floorSeed(),
        dungeonLevel: run.dl(),
        dungeon: run.dungeon(),
    });
    const state = new DungeonStateManager();
    state.processGenerationResult(result.generationSteps.at(-1)!.dungeon_data.list_tiles, NEUTRAL_LOOT_KEY);
    const addMessage = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run,
        dungeonState: state,
        dungeonGenerationResult: result,
        dungeonTurnStore: { addMessage },
    });
    return {
        state,
        addMessage,
        placeSeal: (floor: number) => method('placeSealedStairs').call(scene, floor),
        seals: () => state.getStairLocations().filter(stair => stair.sealed).map(({ x, y }) => ({ x, y })),
    };
}

/** The items in the chamber `buildDetourFloor` builds, "x,y" → id. */
async function chamberItems(floor: number, options: Floor = {}, detour = 'chamber') {
    const state = new DungeonStateManager();
    const texturesFor = vi.fn(async (_keys: string[]) => undefined);
    const scene = Object.assign(
        Object.create(DungeonScene.prototype) as object,
        fakeTileScene('atlas', dtefAtlasFrames()).scene as unknown as object,
        {
            run: runStub(options),
            dungeonState: state,
            bazaarStalls: [],
            bazaarStallSprites: [],
            dungeonLoader: { atlasKey: () => 'atlas', unloadAllExcept: vi.fn() },
            itemManager: { clear: vi.fn(), renderItems: vi.fn(), ensureItemTexturesLoaded: texturesFor },
            placeStairSprites: vi.fn(),
        },
    );
    await method('buildDetourFloor').call(scene, 'side_path', floor, detour);
    const items = new Map(state.getItemLocations().map(loc => [`${loc.x},${loc.y}`, loc.itemKey]));
    return { items, ids: [...items.values()], loadedArt: texturesFor.mock.lastCall![0] };
}

const silkAt = (items: Map<string, string>) => [...items].find(([, id]) => id === SILK)?.[0];

describe("a Silk's floor is always sealed", () => {
    it('seals it when the seed does not roll a seal, and says so', () => {
        const { placeSeal, seals, addMessage } = floorScene();
        placeSeal(SILK_FLOOR);
        expect(seals()).toHaveLength(1);
        expect(addMessage).toHaveBeenCalledExactlyOnceWith(SEALED_LINE);
    });

    it('every built chamber floor finds a tile for its seal, a legend\'s included', () => {
        const floors = new Map(builtChamberPlacements().map(entry => [`${entry.dungeonId} B${entry.floor}F`, entry]));
        for (const [where, { dungeonId, floor }] of floors) {
            for (const seed of unsealedSeeds(3, floor)) {
                const built = floorScene({ dungeonId, seed });
                built.placeSeal(floor);
                expect(built.seals(), `${where}, seed ${seed}`).toHaveLength(1);
            }
        }
    });

    it('leaves the floor beside it to its own roll', () => {
        const { placeSeal, seals } = floorScene();
        placeSeal(SILK_FLOOR - 1);
        expect(seals()).toEqual([]);
    });

    it.each(OTHER_KINDS)('a %s run on the same floor is not sealed', kind => {
        const { placeSeal, seals, addMessage } = floorScene({ kind });
        placeSeal(SILK_FLOOR);
        expect(seals()).toEqual([]);
        expect(addMessage).not.toHaveBeenCalled();
    });

    it('a free-roam floor is not sealed', () => {
        // Free roam rolls on the floor NUMBER, so take a Silk floor whose
        // number rolls no seal.
        const { dungeonId, floor } = builtChamberPlacements().find(
            entry => entry.item.endsWith('Silk') && !floorHasSealedStairs(entry.floor),
        )!;
        const { placeSeal, seals } = floorScene({ active: false, dungeonId });
        placeSeal(floor);
        expect(seals()).toEqual([]);
    });

    it('a resumed floor keeps its seal where it was', () => {
        // Resumed on another tile than a fresh pass picks, so a move shows.
        const fresh = floorScene();
        fresh.placeSeal(SILK_FLOOR);
        const { state, placeSeal, seals, addMessage } = floorScene();
        const [site] = fresh.seals();
        const at = { x: site.x === 5 ? 6 : 5, y: 5 };
        state.sealStairsAt(at.x, at.y);
        placeSeal(SILK_FLOOR);
        expect(seals()).toEqual([at]);
        expect(addMessage).not.toHaveBeenCalled();
    });
});

describe('the chamber behind it', () => {
    it('holds its rolled items, the box and the Silk, whose art is loaded with theirs', async () => {
        const { ids, loadedArt } = await chamberItems(SILK_FLOOR);
        expect(ids.filter(id => id === SILK)).toHaveLength(1);
        expect(ids).toContain(chamberTreasure(SEED, 40));
        expect(ids).toHaveLength(BALANCE.sealedChamberItems + 2);
        expect(loadedArt).toContain(SILK);
    });

    it('is otherwise the chamber it was: only the Silk is new', async () => {
        const silk = await chamberItems(SILK_FLOOR);
        const plain = await chamberItems(SILK_FLOOR, { kind: 'pit' });
        silk.items.delete(silkAt(silk.items)!);
        expect([...silk.items].sort()).toEqual([...plain.items].sort());
    });

    it('gives two peers with different contents salts the same Silk on the same tile', async () => {
        const host = await chamberItems(SILK_FLOOR, { contentsSeed: 111, salt: 1 });
        const peer = await chamberItems(SILK_FLOOR, { contentsSeed: 222, salt: 2 });
        expect(silkAt(host.items)).toBeDefined();
        expect(silkAt(peer.items)).toBe(silkAt(host.items));
        for (const { ids } of [host, peer]) expect(ids.some(id => DEPOSIT_BOX_IDS.includes(id))).toBe(true);
    });

    it.each(OTHER_KINDS)('holds the box and no Silk on a %s run', async kind => {
        const { ids } = await chamberItems(SILK_FLOOR, { kind });
        expect(ids).toContain(chamberTreasure(SEED, 40));
        expect(ids).not.toContain(SILK);
    });

    it('holds no Silk on the floor beside it, and nor does the treasure room', async () => {
        expect((await chamberItems(SILK_FLOOR - 1)).ids).not.toContain(SILK);
        expect((await chamberItems(SILK_FLOOR, {}, 'room')).ids).not.toContain(SILK);
    });
});

describe('a chamber with two legends', () => {
    const DUNGEON = 'water-maze';
    const FLOOR = 3;
    const LEGENDS = ['seabed_veil', 'air_blade'];

    it('holds both on different tiles, beside the box and the rolled items it had', async () => {
        const { items, ids, loadedArt } = await chamberItems(FLOOR, { dungeonId: DUNGEON });
        const plain = await chamberItems(FLOOR, { dungeonId: DUNGEON, kind: 'pit' });
        const tiles = [...items].filter(([, id]) => LEGENDS.includes(id));
        expect(tiles.map(([, id]) => id).sort()).toEqual([...LEGENDS].sort());
        expect(new Set(tiles.map(([at]) => at)).size).toBe(LEGENDS.length);
        expect(ids).toContain(chamberTreasure(SEED, 40));
        expect(ids).toHaveLength(BALANCE.sealedChamberItems + 1 + LEGENDS.length);
        expect(loadedArt).toEqual(expect.arrayContaining(LEGENDS));
        for (const [at] of tiles) items.delete(at);
        expect([...items].sort()).toEqual([...plain.items].sort());
    });

    it.each(OTHER_KINDS)('holds neither on a %s run', async kind => {
        const { ids } = await chamberItems(FLOOR, { dungeonId: DUNGEON, kind });
        expect(ids).toContain(chamberTreasure(SEED, 40));
        for (const legend of LEGENDS) expect(ids).not.toContain(legend);
    });
});
