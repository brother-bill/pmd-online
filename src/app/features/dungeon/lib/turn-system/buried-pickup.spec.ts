import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TerrainType, type Tile } from '../../../../shared/lib/floor-generator';
import { BALANCE } from '../../../../shared/config/balance.config';
import { POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { DOJO_RULESETS } from '../../../../shared/config/dojo/dojo.config';
import { EventBus } from '../../../../shared/events/event-bus';
import { AppEvents } from '../../../../shared/events/event-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { dtefAtlasFrames, fakeTileScene, tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import { buildBossArena } from '../boss/boss-arena-builder';
import { buildDojoArena } from '../dojo/dojo-arena-builder';
import { DungeonPlayer } from '../dungeon-player/dungeon-player';
import { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
import { DungeonStateManager } from '../dungeon-state';
import { buildSecretBazaar } from '../secret-room/secret-bazaar-builder';
import { buildSecretRoom } from '../secret-room/secret-room-builder';
import { isImpassableWall } from '../wall-break/wall-break';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction } from './entity-types';
import { canEnterTile, traversalFor, traversalOf } from './terrain-traversal';
import { TurnEngine } from './turn-engine';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * A Pokémon that phases through walls (a Ghost; later the Mobile Scarf)
 * takes the item buried in the wall it stands in, out of the rock, and the
 * wall stays a wall. The leader's pickup is a floor pickup's: the same log
 * line and the same `ITEM_PICKED_UP`, which the scene's claim arbitrates in
 * a party. A phasing ALLY in such a wall puts the item in the team bag too
 * (Explorers of Sky); on open ground it takes what it steps on by its Item
 * Gatherer IQ skill. Each of the leader's
 * own turns spent in the rock costs `BALANCE.inWallBellyPerTurn`. And a
 * protected wall (`f_impassable_wall`, the map border) refuses a phaser, the
 * same rock an Absolute Mover cannot break.
 *
 * Driven through the real run loop over a real renderer, data manager and
 * floor state; only input, animation and the store are fake. The leader's
 * step check is `DungeonPlayer`'s own, under the policy the scene gives it.
 */

/**
 * A corridor through rock (y = 2). Below it, (5, 3) is an impassable wall;
 * everything else interior is ordinary rock.
 */
const MAP = [
    '#########',
    '#########',
    '#.......#',
    '#####X###',
    '#########',
    '#########',
];

const APPLE = 'apple';
const WALL = { x: 2, y: 3 };

interface BodyScript {
    species: string;
    from: GridPosition;
    /** Steps, one per prompt; the body waits once they run out. */
    steps?: GridPosition[];
}

interface FixtureOptions {
    leader?: Partial<BodyScript>;
    ally?: BodyScript;
    /** Rounds to run (default: the leader's step count, at least one). */
    rounds?: number;
    /** Every bag add is refused. */
    bagFull?: boolean;
    bellyDisabled?: boolean;
}

function body(id: string, script: BodyScript, side: 'player' | 'ally') {
    const stats = createEntityStats(script.species, 10);
    const inputs = (script.steps ?? []).map(
        (to): EntityAction => ({ type: 'move', direction: 'down', targetPosition: { ...to } }),
    );
    const entity = {
        id,
        speciesName: script.species,
        pokemonId: '0092',
        position: { ...script.from },
        direction: 'down' as const,
        stats,
        moves: ['Lick'],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        waitForAction: (_engine: unknown, movementOnly = false) => {
            const next = movementOnly ? undefined : inputs.shift();
            return Promise.resolve<EntityAction>(next ?? { type: 'wait' });
        },
        executeAction: (action: EntityAction) => {
            if (action.type === 'move' && action.targetPosition) entity.position = { ...action.targetPosition };
            return Promise.resolve();
        },
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        destroy: () => undefined,
    };
    return entity;
}

function fixture(opts: FixtureOptions = {}) {
    const tiles = tilesFromRows(MAP);
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const renderer = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    renderer.renderTiles(tiles);
    const dataManager = renderer.getDataManager();

    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);

    let turns = 0;
    let belly = 100;
    let money = 0;
    let bag: { itemKey: string; count: number }[] = [];
    const rounds = opts.rounds ?? Math.max(1, opts.leader?.steps?.length ?? 1);
    const store = {
        dungeonActive: () => turns < rounds,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        floorNumber: () => 3,
        belly: () => belly,
        depleteBelly: vi.fn((n: number) => {
            belly = Math.max(0, belly - n);
        }),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => bag,
        inventorySlots: () => bag.length,
        bagCap: () => 48,
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        terrainData: () => null,
        allyTactic: () => 'normal' as const,
        allyTacticFor: () => undefined,
        addMessage: vi.fn(),
        addToInventory: vi.fn((itemKey: string, count: number) => {
            if (opts.bagFull) return false;
            bag = [...bag, { itemKey, count }];
            return true;
        }),
        unpaidItems: () => [],
        earnRunMoney: vi.fn((n: number) => {
            money += n;
        }),
    };

    const leader = body('player', { species: 'Gastly', from: { x: 2, y: 2 }, ...opts.leader }, 'player');
    const ally = opts.ally ? body('ally-1', opts.ally, 'ally') : null;
    const grid = new EntityGrid();
    grid.add(leader as unknown as DungeonEntity);
    if (ally) grid.add(ally as unknown as DungeonEntity);
    const engine = new TurnEngine(store as never, grid, dataManager, leader as never, state);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    if (opts.bellyDisabled) engine.setBellyDisabled(true);

    // The leader's own step check, under the policy the scene gives it.
    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        dataManager,
    }) as unknown as DungeonPlayer;
    player.setTerrainPolicy((tileType, breakable, impassable) =>
        canEnterTile(tileType, traversalOf(leader.stats), 'water', breakable, impassable),
    );
    const canStep = (from: GridPosition, to: GridPosition) =>
        (
            player as unknown as {
                canMoveToWithDiagonalChecks(x: number, y: number, dx: number, dy: number): boolean;
            }
        ).canMoveToWithDiagonalChecks(from.x, from.y, to.x - from.x, to.y - from.y);

    async function run(): Promise<{ x: number; y: number; itemKey: string; count: number }[]> {
        const picked: { x: number; y: number; itemKey: string; count: number }[] = [];
        const onPicked = (payload: { x: number; y: number; itemKey: string; count: number }) =>
            void picked.push({ ...payload });
        EventBus.on(AppEvents.ITEM_PICKED_UP, onPicked);
        try {
            await engine.run();
        } finally {
            EventBus.off(AppEvents.ITEM_PICKED_UP, onPicked);
        }
        return picked;
    }

    /** Every log line's key, in order. */
    const logKeys = () => store.addMessage.mock.calls.map(call => call[0] as string);

    return {
        tiles,
        dataManager,
        state,
        store,
        engine,
        grid,
        leader,
        ally,
        canStep,
        run,
        logKeys,
        belly: () => belly,
        money: () => money,
        bag: () => bag,
    };
}

describe('a phasing leader takes what is buried in the wall', () => {
    it('a Ghost leader steps into the wall: the item goes in the bag, and the wall stays a wall', async () => {
        const f = fixture({ leader: { steps: [WALL] } });
        f.state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: APPLE, count: 1 });
        expect(traversalOf(f.leader.stats).walls).toBe(true);
        expect(f.canStep({ x: 2, y: 2 }, WALL)).toBe(true);

        const picked = await f.run();

        expect(f.leader.position).toEqual(WALL);
        expect(f.state.hasBuriedItemAt(WALL.x, WALL.y)).toBe(false);
        expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
        // The floor pickup's own payload and line.
        expect(picked).toEqual([{ x: WALL.x, y: WALL.y, itemKey: APPLE, count: 1 }]);
        expect(f.logKeys()).toContain('dungeon.log.tile.item-picked-up');
        // Taken out of the rock, not dug out onto it.
        expect(f.tiles[WALL.x][WALL.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
        expect(f.dataManager.getTileAt(WALL.x, WALL.y)?.type).toBe(0);
        expect(f.state.getTileStateAt(WALL.x, WALL.y)?.hasItem).toBeUndefined();
    });

    it('a buried Poké pile goes to run money, with the floor pile line', async () => {
        const f = fixture({ leader: { steps: [WALL] } });
        f.state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: POKE_MONEY_ITEM_ID, count: 40 });

        const picked = await f.run();

        expect(f.money()).toBe(40);
        expect(f.bag()).toEqual([]);
        expect(f.state.hasBuriedItemAt(WALL.x, WALL.y)).toBe(false);
        expect(picked).toEqual([{ x: WALL.x, y: WALL.y, itemKey: POKE_MONEY_ITEM_ID, count: 40 }]);
        expect(f.store.addMessage).toHaveBeenCalledWith('dungeon.log.tile.poke-picked-up', { amount: 40 });
    });

    it('a full bag leaves it buried, says so, and claims nothing', async () => {
        const f = fixture({ leader: { steps: [WALL] }, bagFull: true });
        f.state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: APPLE, count: 1 });

        const picked = await f.run();

        expect(f.leader.position).toEqual(WALL);
        expect(f.state.getBuriedItemAt(WALL.x, WALL.y)).toEqual({ itemKey: APPLE, count: 1 });
        expect(picked).toEqual([]);
        expect(f.logKeys()).toContain('dungeon.log.bag.full-stepped-over');
        expect(f.logKeys()).not.toContain('dungeon.log.tile.item-picked-up');
    });

    it('a leader who cannot phase never reaches it', async () => {
        const f = fixture({ leader: { species: 'Machop', steps: [WALL] } });
        f.state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: APPLE, count: 1 });

        expect(f.canStep({ x: 2, y: 2 }, WALL)).toBe(false);
    });
});

describe('a phasing ally takes what is buried in the wall', () => {
    it('an ally Ghost stepping into the wall puts the item in the team bag', async () => {
        const f = fixture({
            leader: { from: { x: 4, y: 2 } },
            ally: { species: 'Gastly', from: { x: 2, y: 2 }, steps: [WALL] },
        });
        f.state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: APPLE, count: 1 });

        const picked = await f.run();

        expect(f.ally!.position).toEqual(WALL);
        expect(f.state.hasBuriedItemAt(WALL.x, WALL.y)).toBe(false);
        expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
        expect(picked).toEqual([{ x: WALL.x, y: WALL.y, itemKey: APPLE, count: 1 }]);
        expect(f.logKeys()).toContain('dungeon.log.tile.ally-picked-up');
        expect(f.tiles[WALL.x][WALL.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
    });

    it('an ally Ghost pushed into the wall by a phasing leader takes it too', async () => {
        // The leader stands in the rock and trades places with the ally
        // beside it: the ally ends the swap in the wall.
        const f = fixture({
            leader: { from: WALL, steps: [{ x: 2, y: 2 }] },
            ally: { species: 'Gastly', from: { x: 2, y: 2 } },
        });
        f.state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: APPLE, count: 1 });

        await f.run();

        expect(f.leader.position).toEqual({ x: 2, y: 2 });
        expect(f.ally!.position).toEqual(WALL);
        expect(f.state.hasBuriedItemAt(WALL.x, WALL.y)).toBe(false);
        expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
    });

    it('a full bag leaves the ally’s find buried', async () => {
        const f = fixture({
            leader: { from: { x: 4, y: 2 } },
            ally: { species: 'Gastly', from: { x: 2, y: 2 }, steps: [WALL] },
            bagFull: true,
        });
        f.state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: APPLE, count: 1 });

        const picked = await f.run();

        expect(f.ally!.position).toEqual(WALL);
        expect(f.state.getBuriedItemAt(WALL.x, WALL.y)).toEqual({ itemKey: APPLE, count: 1 });
        expect(picked).toEqual([]);
    });

    it('does so with Item Gatherer switched off: its body reaches in, not its IQ', async () => {
        const f = fixture({
            leader: { from: { x: 4, y: 2 } },
            ally: { species: 'Gastly', from: { x: 2, y: 2 }, steps: [WALL] },
        });
        gatherer(f, ['Item Gatherer']);
        f.state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: APPLE, count: 1 });

        await f.run();

        expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
    });
});

/** Give the fixture's ally an IQ of 0, as a new recruit has, less the skills in `off`. */
function gatherer(f: ReturnType<typeof fixture>, off?: string[]): void {
    Object.assign(f.ally!.stats, { iq: 0, iqGroup: 'A', ...(off ? { iqSkillsOff: off } : {}) });
}

/** Item Gatherer through the real round; what it leaves alone is `ally-floor-pickup.spec.ts`. */
describe('an ally picks up the floor item it ends a step on', () => {
    const ITEM = { x: 3, y: 2 };
    const walkOnto = (over: FixtureOptions = {}) => fixture({
        leader: { from: { x: 6, y: 2 } },
        ally: { species: 'Machop', from: { x: 2, y: 2 }, steps: [ITEM] },
        ...over,
    });

    it('puts it in the team bag, with the leader’s own event and its own name in the line', async () => {
        const f = walkOnto();
        gatherer(f);
        f.state.setItemAt(ITEM.x, ITEM.y, APPLE, 1);

        const picked = await f.run();

        expect(f.ally!.position).toEqual(ITEM);
        expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
        expect(picked).toEqual([{ ...ITEM, itemKey: APPLE, count: 1 }]);
        expect(f.logKeys()).toContain('dungeon.log.tile.ally-floor-picked-up');
        expect(f.state.getLootedTiles()).toContain(`${ITEM.x},${ITEM.y}`);
    });

    it('walks past it with the skill switched off', async () => {
        const f = walkOnto();
        gatherer(f, ['Item Gatherer']);
        f.state.setItemAt(ITEM.x, ITEM.y, APPLE, 1);

        const picked = await f.run();

        expect(f.ally!.position).toEqual(ITEM);
        expect(f.state.getTileStateAt(ITEM.x, ITEM.y)?.hasItem).toMatchObject({ itemKey: APPLE, pickedUp: false });
        expect(f.bag()).toEqual([]);
        expect(picked).toEqual([]);
    });

    it('takes what lies on the tile a swap walks it onto', async () => {
        // The leader leaves the item's tile by trading places with the ally.
        const f = fixture({
            leader: { species: 'Machop', from: ITEM, steps: [{ x: 2, y: 2 }] },
            ally: { species: 'Machop', from: { x: 2, y: 2 } },
        });
        gatherer(f);
        f.state.setItemAt(ITEM.x, ITEM.y, APPLE, 1);

        await f.run();

        expect(f.ally!.position).toEqual(ITEM);
        expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
    });

    it('the run and the tutorial can keep a tile for the leader', async () => {
        const kept = walkOnto();
        const tutorial = walkOnto();
        for (const f of [kept, tutorial]) {
            gatherer(f);
            f.state.setItemAt(ITEM.x, ITEM.y, APPLE, 1);
        }
        const asked = vi.fn(() => true);
        kept.engine.keepsForLeader = asked;
        tutorial.engine.setFloorEntryPickupDisabled(true);

        await kept.run();
        await tutorial.run();

        expect(asked).toHaveBeenCalledWith(ITEM, APPLE);
        expect(kept.bag()).toEqual([]);
        expect(tutorial.bag()).toEqual([]);
    });

    it('on a party floor it leaves what came out of any player’s bag', async () => {
        const f = walkOnto();
        gatherer(f);
        f.state.setItemAt(ITEM.x, ITEM.y, APPLE, 1);
        f.engine.floorItemIsGoods = () => true;

        await f.run();

        expect(f.bag()).toEqual([]);
    });
});

describe('a turn in the rock costs Belly', () => {
    const TURNS = 3;

    it('drains `inWallBellyPerTurn` for each of the leader’s turns in a wall, and nothing on the ground', async () => {
        const inWall = fixture({ leader: { steps: [WALL] }, rounds: TURNS });
        const onGround = fixture({ leader: { steps: [{ x: 3, y: 2 }] }, rounds: TURNS });

        await inWall.run();
        await onGround.run();

        expect(inWall.leader.position).toEqual(WALL);
        expect(onGround.leader.position).toEqual({ x: 3, y: 2 });
        expect(onGround.store.depleteBelly).not.toHaveBeenCalledWith(BALANCE.inWallBellyPerTurn);
        expect(onGround.belly() - inWall.belly()).toBe(TURNS * BALANCE.inWallBellyPerTurn);
    });

    it('an ally in the wall costs nothing: the team shares the leader’s Belly', async () => {
        const f = fixture({
            leader: { from: { x: 4, y: 2 } },
            ally: { species: 'Gastly', from: { x: 2, y: 2 }, steps: [WALL] },
            rounds: TURNS,
        });
        const alone = fixture({ leader: { from: { x: 4, y: 2 } }, rounds: TURNS });

        await f.run();
        await alone.run();

        expect(f.ally!.position).toEqual(WALL);
        expect(f.belly()).toBe(alone.belly());
    });

    it('the dojo has no belly clock: no in-wall drain there', async () => {
        const f = fixture({ leader: { steps: [WALL] }, rounds: TURNS, bellyDisabled: true });

        await f.run();

        expect(f.belly()).toBe(100);
    });
});

describe('phasing respects protected walls', () => {
    it('an impassable wall refuses a Ghost leader, straight and on the diagonal', () => {
        const f = fixture({ leader: { from: { x: 5, y: 2 } } });
        expect(f.dataManager.getTileAt(5, 3)).toMatchObject({ type: 0, impassable: true, breakable: false });
        expect(f.canStep({ x: 5, y: 2 }, { x: 5, y: 3 })).toBe(false);
        expect(f.canStep({ x: 4, y: 2 }, { x: 5, y: 3 })).toBe(false);
        // An impassable corner blocks the diagonal past it, too.
        expect(f.canStep({ x: 5, y: 2 }, { x: 6, y: 3 })).toBe(false);
        // The ordinary rock beside it is still a legal step.
        expect(f.canStep({ x: 4, y: 2 }, { x: 4, y: 3 })).toBe(true);
        expect(f.canStep({ x: 2, y: 2 }, { x: 3, y: 3 })).toBe(true);
    });

    it('the map border refuses a Ghost leader', () => {
        const f = fixture({ leader: { from: { x: 1, y: 2 } } });
        expect(f.dataManager.getTileAt(0, 2)?.impassable).toBe(true);
        expect(f.canStep({ x: 1, y: 2 }, { x: 0, y: 2 })).toBe(false);
        expect(f.canStep({ x: 1, y: 2 }, { x: 1, y: 1 })).toBe(true);
    });

    it('the engine refuses it for a Ghost ally or foe, the way every planner reads it', () => {
        const f = fixture({ ally: { species: 'Gastly', from: { x: 4, y: 2 } } });
        const ghost = f.ally as unknown as DungeonEntity;
        expect(f.engine.isWalkableFor(ghost, { x: 5, y: 3 })).toBe(false);
        expect(f.engine.isWalkableFor(ghost, { x: 0, y: 2 })).toBe(false);
        expect(f.engine.isWalkableFor(ghost, { x: 4, y: 3 })).toBe(true);
    });

    it('a step the engine is handed onto an impassable wall is refused by the leader’s own check', () => {
        const ghost = traversalFor(['Ghost', 'Poison']);
        expect(canEnterTile(0, ghost, 'water')).toBe(true);
        expect(canEnterTile(0, ghost, 'water', false, true)).toBe(false);
        // A non-wall is never "impassable" in this sense.
        expect(canEnterTile(2, ghost, 'water', false, true)).toBe(true);
    });
});

/**
 * The hand-built floors: every wall that rings the walkable room is a map
 * edge or flagged, so a Ghost cannot phase out of the arena; and no tile a
 * fighter stands on is flagged, so nothing reachable today is now stuck.
 */
describe('hand-built floors keep their shells protected and their floors open', () => {
    const floors: { name: string; tiles: Tile[][] }[] = [
        { name: 'the boss arena', tiles: buildBossArena(3).tiles },
        { name: 'the dojo arena', tiles: buildDojoArena(7, 4, DOJO_RULESETS['master']).tiles },
        { name: 'the secret room', tiles: buildSecretRoom(11).tiles },
        { name: 'the secret bazaar', tiles: buildSecretBazaar(13).tiles },
    ];

    for (const floor of floors) {
        it(`${floor.name}: the outer ring is protected, and no ground is`, () => {
            const { tiles } = floor;
            const width = tiles.length;
            const height = tiles[0].length;
            for (let x = 0; x < width; x++) {
                for (let y = 0; y < height; y++) {
                    const at = { x, y };
                    const ring = x === 0 || y === 0 || x === width - 1 || y === height - 1;
                    if (ring) expect(isImpassableWall(tiles, at), `${x},${y}`).toBe(true);
                    if (tiles[x][y].terrain_flags.terrain_type !== TerrainType.TERRAIN_WALL) {
                        expect(tiles[x][y].terrain_flags.f_impassable_wall, `${x},${y}`).toBe(false);
                        expect(ring, `${x},${y}`).toBe(false);
                    }
                }
            }
        });
    }

    it('the boss arena: every wall is protected, so a Ghost boss stays in the room', () => {
        const { tiles } = buildBossArena(1);
        for (let x = 0; x < tiles.length; x++) {
            for (let y = 0; y < tiles[0].length; y++) {
                if (tiles[x][y].terrain_flags.terrain_type === TerrainType.TERRAIN_WALL) {
                    expect(isImpassableWall(tiles, { x, y }), `${x},${y}`).toBe(true);
                }
            }
        }
    });
});
