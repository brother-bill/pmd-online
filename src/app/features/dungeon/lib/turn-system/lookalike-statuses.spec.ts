import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle cannot boot under
// jsdom: the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { ItemUseHandler } from './item-use-handler';
import { PPTracker } from './pp-tracker';
import {
    STATUS_META,
    StatusEngine,
    curableByWonderTile,
    getStatuses,
    hasAfflictingStatus,
    hasDropeye,
    hasStatus,
    isSlipped,
    statusTraversal,
} from './status-engine';
import { canEnterTile, traversalOf, type SecondaryTerrainKind } from './terrain-traversal';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { cutsSight, visibleTiles } from '../visibility';
import { BALANCE } from '../../../../shared/config/balance.config';
import { describeItem } from '../../../../shared/config/item-registry';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The lookalike seeds' two statuses (doc 06 §3.12, #6643), each checked
 * against Explorers of Sky (pmdsky-debug's symbol notes and the Mystery
 * Dungeon Wiki's item pages):
 *
 *  - **Dropeye** (Dropeye Seed): "the immediate surrounding area will be
 *    dark, even in rooms". Sky treats a Dropeye viewer as standing in a
 *    hallway wherever it is (`IsPositionActuallyInSight`), calls no floor
 *    free of darkness while it lasts (`IsFloorWithoutDarkness`), and blacks
 *    the minimap out for Blinker alone (`UpdateCamera`). 40-49 turns.
 *  - **Slip** (Slip Seed): "it is possible to walk on water". Sky makes the
 *    holder a water walker (`GetMobilityTypeCheckSlip`), which crosses no
 *    lava; its 127 turns are "infinite", so it lasts the floor.
 *
 * Both seeds are eaten (+5 belly, as every seed) or thrown at whoever they
 * hit, like the Eyedrop and Sleep Seeds they wear.
 */

const PINNED = 0.5;
const N = BALANCE.eatenItemBelly;

function body(id: string, overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: 'Machop',
        pokemonId: '0066',
        position: { x: 5, y: 5 },
        direction: 'right',
        stats: createEntityStats('Machop', 10),
        moves: ['Tackle'],
        isPlayer: id === 'player',
        isAlly: id.startsWith('ally'),
        isBoss: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

const status = (type: EntityStatus['type'], turnsLeft = -1): EntityStatus => ({ type, turnsLeft });

/**
 * A real TurnEngine over a 9×9 floor: one secondary tile at (5,5), every
 * other tile floor, and every tile in room 3, so the leader at (6,5) is
 * standing in a room.
 */
function makeEngine(floor: { darkness?: string; lit?: boolean } = {}, leaderSpecies = 'Machop') {
    const store = {
        inventory: () => [],
        addMessage: () => undefined,
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        turnNumber: () => 1,
        floorDarkness: () => floor.darkness ?? 'none',
        floorLit: () => floor.lit ?? false,
        terrainData: () => Array.from({ length: 9 }, () => new Array(9).fill(2)),
    };
    const grid = new EntityGrid();
    const leader = body('player', {
        speciesName: leaderSpecies,
        stats: createEntityStats(leaderSpecies, 10),
        position: { x: 6, y: 5 },
    });
    grid.add(leader);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: (x: number, y: number) => ({ type: x === 5 && y === 5 ? 1 : 2, roomIndex: 3 }) } as never,
        leader as never,
        { getTileStateAt: () => null } as never,
    );
    return { engine, leader };
}

/** The real handler and status engine over a stub bag whose belly keeps a count. */
function harness(items: string[], entityAt: (p: GridPosition) => DungeonEntity | undefined = () => undefined) {
    const inventory = items.map(itemKey => ({ itemKey, count: 5 }));
    const belly = { now: 50 };
    const restoreBelly = vi.fn((amount: number) => {
        const before = belly.now;
        belly.now = Math.min(100, belly.now + amount);
        return belly.now - before;
    });
    const store = {
        inventory: () => inventory,
        downedTeammates: () => [],
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        restoreBelly,
        terrainData: () => null,
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;
    const statusEngine = new StatusEngine(() => PINNED);
    const handler = new ItemUseHandler(store, new PPTracker(), statusEngine, {
        getTileStateAt: () => undefined,
        setItemAt: () => undefined,
    });
    const logged: LogLine[] = [];
    const context = {
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        getEntityAt: entityAt,
        isWalkable: (p: GridPosition) => p.x >= 0 && p.x < 12,
        getAllAllies: () => [],
        getAllEnemies: () => [],
        isMpPuppet: () => false,
    } as unknown as TurnEngineContext;
    const count = (key: string) => inventory.find(i => i.itemKey === key)?.count ?? 0;
    return { handler, context, logged, belly, restoreBelly, statusEngine, count };
}

describe('Slip (the Slip Seed)', () => {
    const WATER = { x: 5, y: 5 };

    it('a Slipped walker enters water, and not lava or a chasm', () => {
        const { engine, leader } = makeEngine();
        const crossings = (): Record<SecondaryTerrainKind, boolean> => {
            const out = {} as Record<SecondaryTerrainKind, boolean>;
            for (const kind of ['water', 'lava', 'chasm'] as const) {
                engine.setSecondaryTerrain(kind);
                out[kind] = engine.isWalkableFor(leader, WATER);
            }
            return out;
        };
        // A Machop crosses none of the three on its own.
        expect(crossings()).toEqual({ water: false, lava: false, chasm: false });

        leader.statuses = [status('slip')];
        expect(isSlipped(leader)).toBe(true);
        expect(crossings()).toEqual({ water: true, lava: false, chasm: false });

        // Off again, the water closes: the species' own traversal was never touched.
        leader.statuses = [];
        expect(crossings()).toEqual({ water: false, lava: false, chasm: false });
        expect(leader.stats.traversal?.water).toBe(false);
    });

    it('the scene’s own step check reads the same traversal as the engine', () => {
        // `dungeon.scene.ts` hands `statusTraversal(adapter)` to the leader's
        // terrain policy, and `isWalkableFor` (allies, foes, every AI path)
        // reads the same function, so a tile cannot be open to one and shut
        // to the other.
        const { engine, leader } = makeEngine();
        leader.statuses = [status('slip')];
        for (const kind of ['water', 'lava', 'chasm'] as const) {
            engine.setSecondaryTerrain(kind);
            expect(canEnterTile(1, statusTraversal(leader), kind), kind).toBe(engine.isWalkableFor(leader, WATER));
        }
    });

    it('adds water to an Exposed Ghost and leaves it no walls', () => {
        const ghost = body('enemy-1', { speciesName: 'Gastly', stats: createEntityStats('Gastly', 10) });
        // A Ghost already crosses water; Exposed takes its walls, Slip keeps its water.
        ghost.statuses = [status('exposed'), status('slip')];
        expect(statusTraversal(ghost)).toMatchObject({ walls: false, water: true, lava: true });

        const grounded = body('enemy-2');
        grounded.statuses = [status('slip')];
        expect(statusTraversal(grounded)).toMatchObject({ walls: false, water: true, lava: false, chasm: false });
        // Without a status, the species' cached traversal itself comes back.
        const plain = body('enemy-3');
        expect(statusTraversal(plain)).toBe(traversalOf(plain.stats));
    });

    it('is a boon that lasts the floor: untimed, kept by a Wonder Tile and the team cures, gone on the stairs', async () => {
        expect(STATUS_META.slip.duration).toBeNull();
        expect(STATUS_META.slip.beneficial).toBe(true);
        expect(curableByWonderTile('slip')).toBe(false);

        const eater = body('player');
        const h = harness(['slip_seed']);
        expect(await h.handler.useItem('slip_seed', eater, h.context)).toBe(true);
        expect(getStatuses(eater)).toEqual([expect.objectContaining({ type: 'slip', turnsLeft: -1 })]);
        expect(hasAfflictingStatus(eater)).toBe(false);

        // Heal Bell and the rest cure the afflictions and leave the walker its water.
        eater.statuses!.push(status('poison'));
        h.statusEngine.cureAfflictions(eater);
        expect(getStatuses(eater).map(s => s.type)).toEqual(['slip']);

        h.statusEngine.clearAll(eater);
        expect(isSlipped(eater)).toBe(false);
    });

    it.each(['heal_seed', 'lum_berry'])(
        'a %s cures the afflictions and leaves Slip (owner, 2026-12-19, doc 06 §3.12): a walker on water keeps its water',
        async item => {
            const { engine, leader } = makeEngine();
            engine.setSecondaryTerrain('water');
            // Standing on the water tile, poisoned and Invisible as well.
            leader.position = { ...WATER };
            leader.statuses = [status('slip'), status('invisible', 10), status('poison', 99)];
            const h = harness([item]);
            expect(await h.handler.useItem(item, leader, h.context)).toBe(true);
            expect(h.count(item)).toBe(4);

            expect(getStatuses(leader).map(s => s.type)).toEqual(['slip', 'invisible']);
            expect(isSlipped(leader)).toBe(true);
            // Still free to stand on the water and to walk back over it.
            expect(engine.isWalkableFor(leader, WATER)).toBe(true);
            expect(statusTraversal(leader)).toMatchObject({ water: true, lava: false });
        },
    );

    it('a Heal Seed eaten with only Slip on is spent and says nothing happened', async () => {
        const eater = body('player', { statuses: [status('slip')] });
        const h = harness(['heal_seed']);
        expect(await h.handler.useItem('heal_seed', eater, h.context)).toBe(true);
        expect(h.count('heal_seed')).toBe(4);
        expect(isSlipped(eater)).toBe(true);
        expect(h.logged.map(l => l.key)).toContain('dungeon.log.item.ate-nothing');
    });
});

describe('Dropeye (the Dropeye Seed)', () => {
    /** A 9×9 floor that is one room, the viewer in its middle. */
    const state = (extra: Record<string, unknown>) => ({
        darkness: 'none' as const,
        width: 9,
        height: 9,
        roomIndexAt: () => 3,
        ...extra,
    });
    const VIEWER = { x: 4, y: 4 };

    it('a Dropeye leader in a lit room sees the hallway box, not the room', () => {
        // Undarkened, the whole room (and floor) is seen.
        expect(visibleTiles(state({}), VIEWER).unlimited).toBe(true);

        const area = visibleTiles(state({ dropeye: true }), VIEWER);
        const r = BALANCE.dropeyeSightTiles;
        expect(area.unlimited).toBe(false);
        expect(area.radius).toBe(r);
        expect(area.roomTiles.size).toBe(0);
        expect(area.tiles.size).toBe((2 * r + 1) ** 2);
        expect(area.tiles.has(`${VIEWER.x + r},${VIEWER.y}`)).toBe(true);
        expect(area.tiles.has(`${VIEWER.x + r + 1},${VIEWER.y}`)).toBe(false);
    });

    it('keeps a dark floor’s own box, survives a Luminous Orb, and gives way to Blinker', () => {
        for (const darkness of ['dim', 'dark'] as const) {
            const lit = visibleTiles(state({ darkness }), VIEWER);
            expect(lit.roomTiles.size, darkness).toBeGreaterThan(0);
            const dropeye = visibleTiles(state({ darkness, dropeye: true }), VIEWER);
            expect(dropeye.radius, darkness).toBe(BALANCE.darknessSightTiles[darkness]);
            expect(dropeye.roomTiles.size, darkness).toBe(0);
            // A Luminous Orb lights the floor; the eyes stay dim.
            expect(visibleTiles(state({ darkness, lit: true }), VIEWER).unlimited, darkness).toBe(true);
            expect(visibleTiles(state({ darkness, lit: true, dropeye: true }), VIEWER).radius, darkness)
                .toBe(BALANCE.darknessSightTiles[darkness]);
        }
        // Both at once: Blinker's smaller box.
        expect(visibleTiles(state({ dropeye: true, blinded: true }), VIEWER).radius).toBe(BALANCE.blinkerSightTiles);
        expect(BALANCE.blinkerSightTiles).toBeLessThan(BALANCE.dropeyeSightTiles);
    });

    it('the engine hands the leader’s Dropeye through, on a lit floor and an undarkened one', () => {
        for (const floor of [{}, { darkness: 'dark', lit: true }]) {
            const { engine, leader } = makeEngine(floor);
            expect(engine.visibleArea(leader.position)).toBeNull();

            leader.statuses = [status('dropeye', 40)];
            expect(hasDropeye(leader)).toBe(true);
            const area = engine.visibleArea(leader.position);
            expect(area?.unlimited).toBe(false);
            expect(area?.roomTiles.size).toBe(0);
            expect(area?.radius).toBe(
                'darkness' in floor ? BALANCE.darknessSightTiles.dark : BALANCE.dropeyeSightTiles,
            );
        }
    });

    it('mounts the scene’s mask as Blinker does, and Slip does not', () => {
        expect(cutsSight([status('dropeye', 40)])).toBe(true);
        expect(cutsSight([status('blinker', 15)])).toBe(true);
        expect(cutsSight([status('slip')])).toBe(false);
        expect(cutsSight(undefined)).toBe(false);
    });

    it('is an affliction of Explorers of Sky’s 40-49 turns, which a Wonder Tile cures', () => {
        expect(STATUS_META.dropeye.duration).toEqual([40, 49]);
        expect(STATUS_META.dropeye.beneficial).toBeFalsy();
        expect(curableByWonderTile('dropeye')).toBe(true);
    });
});

describe('the Dropeye Seed and the Slip Seed, eaten and thrown', () => {
    it('eaten, each gives the eater its status and +5 belly, like any seed', async () => {
        for (const [seed, type] of [['dropeye_seed', 'dropeye'], ['slip_seed', 'slip']] as const) {
            const eater = body('player');
            const h = harness([seed]);
            expect(await h.handler.useItem(seed, eater, h.context), seed).toBe(true);
            expect(hasStatus(eater, type), seed).toBe(true);
            expect(h.count(seed), seed).toBe(4);
            expect(h.belly.now, seed).toBe(50 + N);
            expect(h.logged.map(line => line.key), seed).toContain(`dungeon.log.status.${type}.applied`);
        }
    });

    it('an eaten Dropeye Seed runs 40-49 turns, and an Eyedrop Seed clears it', async () => {
        const eater = body('player');
        const h = harness(['dropeye_seed', 'eyedrop_seed']);
        await h.handler.useItem('dropeye_seed', eater, h.context);
        const turns = getStatuses(eater)[0]!.turnsLeft;
        expect(turns).toBeGreaterThanOrEqual(BALANCE.dropeyeTurns.min);
        expect(turns).toBeLessThanOrEqual(BALANCE.dropeyeTurns.max);

        expect(await h.handler.useItem('eyedrop_seed', eater, h.context)).toBe(true);
        expect(hasDropeye(eater)).toBe(false);
    });

    it('thrown, each goes off on the foe it hits, and fills nobody’s belly', async () => {
        for (const [seed, type] of [['dropeye_seed', 'dropeye'], ['slip_seed', 'slip']] as const) {
            const foe = body('enemy-1', { position: { x: 7, y: 5 } });
            const h = harness([seed], p => (p.x === foe.position.x && p.y === foe.position.y ? foe : undefined));
            expect(await h.handler.throwItem(seed, body('player'), h.context), seed).toBe(true);
            expect(hasStatus(foe, type), seed).toBe(true);
            expect(h.count(seed), seed).toBe(4);
            expect(h.restoreBelly, seed).not.toHaveBeenCalled();
        }
    });

    it('wear the Eyedrop and Sleep Seeds’ Info text, with "...?" after it', () => {
        expect(describeItem('dropeye_seed')).toBe(`${describeItem('eyedrop_seed').replace(/[.!]$/, '')}...?`);
        expect(describeItem('slip_seed')).toBe(`${describeItem('sleep_seed').replace(/[.!]$/, '')}...?`);
    });
});
