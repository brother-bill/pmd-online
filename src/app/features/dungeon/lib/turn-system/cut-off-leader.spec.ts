import { vi } from 'vitest';

// A real TurnEngine wraps a Phaser EventEmitter in its EventBus; the shared
// factory stands in for the package.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { GridPosition } from '../../../../shared/types/grid';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { createEntityStats, reformStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, EntityStatus } from './entity-types';
import { TurnEngine } from './turn-engine';

/**
 * Nobody on the team is left where the stairs cannot be walked to (player
 * report 2026-12-31, Deep Boulder Quarry: "steps unreachable as blocked off
 * by water"). The generator is not how it happens: 60,000 of that dungeon's
 * floors were swept and every one joined its stairs to the spawn. But one
 * floor in twenty has a moated island of treasure, and a body that cannot
 * swim could end up on it: its crossing ended while it was out there, or
 * something set it down there.
 *
 * The floor: `#` wall, `~` water, `S` the stairs, the rest ground. The island
 * is the four tiles in the moat.
 */
const FLOOR = [
    '############',
    '#S.........#',
    '#...~~~~...#',
    '#...~..~...#',
    '#...~..~...#',
    '#...~~~~...#',
    '#..........#',
    '############',
];
const ISLAND: GridPosition[] = [{ x: 5, y: 3 }, { x: 6, y: 3 }, { x: 5, y: 4 }, { x: 6, y: 4 }];
const onIsland = (at: GridPosition) => ISLAND.some(tile => tile.x === at.x && tile.y === at.y);
const isGround = (at: GridPosition) => '.S'.includes(FLOOR[at.y]?.[at.x] ?? '#');
const ashore = (at: GridPosition) => isGround(at) && !onIsland(at);

const SLIP: EntityStatus = { type: 'slip', turnsLeft: -1 } as EntityStatus;

function body(
    over: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName' | 'position'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        direction: 'right',
        stats: createEntityStats(over.speciesName, 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        setConfusionRedirect: () => undefined,
        lockInput: () => undefined,
        tickIdleWait: () => false,
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'wait' }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        warpTo(this: DungeonEntity, to: GridPosition) {
            this.position = { ...to };
        },
        ...over,
    } as DungeonEntity;
}

const leaderAt = (position: GridPosition, speciesName = 'Machop', over: Partial<DungeonEntity> = {}) =>
    body({ id: 'player', speciesName, position, isPlayer: true, ...over });

interface Internal {
    watchLeaderCrossing(): void;
    yieldFrame(): Promise<void>;
    delayMs(ms: number): Promise<void>;
    tileHandler: { checkTile(): unknown };
}

function build(leader: DungeonEntity, others: DungeonEntity[] = [], opts: { stairs?: boolean; rounds?: number } = {}) {
    let turns = 0;
    const store = {
        dungeonActive: () => turns < (opts.rounds ?? 0),
        turnNumber: () => turns,
        advanceTurn: () => void turns++,
        phase: () => 'player',
        setPhase: vi.fn(),
        belly: () => 100,
        depleteBelly: vi.fn(),
        setMaxBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: () => null,
        inventory: () => [],
        addMessage: vi.fn(),
        addDamageTrace: vi.fn(),
        syncEntities: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        setOnShopCarpet: vi.fn(),
        terrainData: () => null,
        allyTacticFor: () => undefined,
        floorNumber: () => 9,
    };
    const grid = new EntityGrid();
    for (const entity of [leader, ...others]) grid.add(entity);
    const engine = new TurnEngine(
        store as never,
        grid,
        {
            getTileAt: (x: number, y: number) => {
                const ch = FLOOR[y]?.[x];
                return ch === undefined
                    ? undefined
                    : { type: ch === '#' ? 0 : ch === '~' ? 1 : 2, roomIndex: ch === '#' ? 0xff : 1, impassable: false };
            },
        } as never,
        leader as never,
        {
            getStairLocations: () => (opts.stairs === false ? [] : [{ x: 1, y: 1 }]),
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            getTileStateAt: () => undefined,
            isShopTileAt: () => false,
        } as never,
    );
    engine.setEnemies(others.filter(other => !other.isAlly));
    const internal = engine as unknown as Internal;
    vi.spyOn(internal.tileHandler, 'checkTile').mockReturnValue({ type: 'none' });
    vi.spyOn(internal, 'yieldFrame').mockResolvedValue();
    vi.spyOn(internal, 'delayMs').mockResolvedValue();
    return { engine, grid, internal };
}

afterEach(() => resetGameplayRng());

describe('a leader whose way across the water ends while it is out there', () => {
    it('the floor is the trap it says it is: no step leads off the island for a walker', () => {
        const leader = leaderAt({ x: 5, y: 3 });
        const { engine } = build(leader);
        expect(engine.footingFor(leader)!({ x: 5, y: 3 })).toBe(false);
        expect(engine.footingFor(leader)!({ x: 2, y: 2 })).toBe(true);
    });

    it('Slip wiped by a revive: the next turn finds it on the shore', () => {
        const leader = leaderAt({ x: 5, y: 3 }, 'Machop', { statuses: [{ ...SLIP }] });
        const { grid, internal } = build(leader);
        internal.watchLeaderCrossing();
        expect(leader.position).toEqual({ x: 5, y: 3 }); // still slipping: it walked out here itself

        leader.statuses = [];
        internal.watchLeaderCrossing();

        expect(ashore(leader.position)).toBe(true);
        expect(grid.getAt(leader.position)).toBe(leader);
    });

    it('the stone off a Mega that flew (Pinsir): the same', () => {
        const base = createEntityStats('Pinsir', 20);
        const leader = leaderAt({ x: 6, y: 4 }, 'Pinsir', { stats: reformStats(base, 'Pinsir', 'Pinsir-Mega') });
        const { internal } = build(leader);
        internal.watchLeaderCrossing();
        expect(leader.position).toEqual({ x: 6, y: 4 });

        leader.stats = reformStats(leader.stats, 'Pinsir-Mega', 'Pinsir');
        internal.watchLeaderCrossing();

        expect(ashore(leader.position)).toBe(true);
    });

    it('the turn loop is what asks: a round after the Slip is gone it stands on the shore', async () => {
        const leader = leaderAt({ x: 5, y: 3 }, 'Machop', { statuses: [{ ...SLIP }] });
        leader.waitForAction = () => {
            leader.statuses = [];
            return Promise.resolve<EntityAction>({ type: 'wait' });
        };
        const { engine } = build(leader, [], { rounds: 2 });
        await engine.run();
        expect(ashore(leader.position)).toBe(true);
    });

    it('in the shallows it is left alone: the shore is one step away', () => {
        const leader = leaderAt({ x: 4, y: 3 }, 'Machop', { statuses: [{ ...SLIP }] });
        const { internal } = build(leader);
        internal.watchLeaderCrossing();
        leader.statuses = [];
        internal.watchLeaderCrossing();
        expect(leader.position).toEqual({ x: 4, y: 3 });
    });

    it('a swimmer, and any leader on a floor with no stairs, is never moved', () => {
        const swimmer = leaderAt({ x: 5, y: 3 }, 'Squirtle');
        expect(build(swimmer).engine.setDownIfCutOff()).toBe(false);
        const walker = leaderAt({ x: 5, y: 3 });
        expect(build(walker, [], { stairs: false }).engine.setDownIfCutOff()).toBe(false);
        expect([swimmer.position, walker.position]).toEqual([{ x: 5, y: 3 }, { x: 5, y: 3 }]);
    });
});

describe('the lead handed to a walker on the island (the swimmer that led swam there)', () => {
    it('it is set down on free ground ashore', () => {
        const leader = leaderAt({ x: 5, y: 3 });
        const beside = body({ id: 'ally', speciesName: 'Squirtle', position: { x: 5, y: 1 }, isAlly: true });
        const { engine, grid } = build(leader, [beside]);
        expect(engine.setDownIfCutOff()).toBe(true);
        expect(ashore(leader.position)).toBe(true);
        expect(grid.getAt(leader.position)).toBe(leader);
        expect(grid.getAt({ x: 5, y: 1 })).toBe(beside);
    });
});

describe('nothing sets a team member down on the island', () => {
    it('a wild Vital Throw: every landing it can draw is ashore, and a foe still lands anywhere', () => {
        const landings = (thrownIsLeader: boolean) => {
            const found: GridPosition[] = [];
            for (let roll = 0; roll < 100; roll++) {
                const leader = leaderAt(thrownIsLeader ? { x: 2, y: 3 } : { x: 3, y: 3 }, 'Machop', {
                    direction: thrownIsLeader ? 'right' : 'left',
                });
                const foe = body({
                    id: 'enemy-1',
                    speciesName: 'Machop',
                    position: thrownIsLeader ? { x: 3, y: 3 } : { x: 2, y: 3 },
                });
                const [thrown, holder] = thrownIsLeader ? [leader, foe] : [foe, leader];
                holder.statuses = [{ type: 'vitalThrow', turnsLeft: 10 } as EntityStatus];
                const from = { ...thrown.position };
                const { engine } = build(leader, [foe]);
                // The hit lands on the low rolls; only the landing's draw is swept.
                setGameplayRng(() => roll / 100);
                CombatResolver.resolve(thrown, { type: 'attack', moveName: 'Tackle', direction: 'right' }, engine);
                if (thrown.position.x !== from.x || thrown.position.y !== from.y) found.push({ ...thrown.position });
            }
            return found;
        };
        const leaderLandings = landings(true);
        expect(leaderLandings.length).toBeGreaterThan(20);
        expect(leaderLandings.filter(onIsland)).toEqual([]);
        expect(landings(false).some(onIsland)).toBe(true);
    });

    it('a wild Fling at a partner beside the moat', () => {
        // The partner floats over the moat; the tile next to it nearest the
        // thrower is the island's.
        const leader = leaderAt({ x: 5, y: 3 });
        leader.position = { x: 9, y: 3 };
        const partner = body({ id: 'ally', speciesName: 'Squirtle', position: { x: 4, y: 3 }, isAlly: true });
        const thrower = body({ id: 'enemy-1', speciesName: 'Machop', position: { x: 10, y: 3 }, direction: 'left' });
        const { engine } = build(leader, [partner, thrower]);
        setGameplayRng(() => 0.5);
        CombatResolver.resolve(thrower, { type: 'attack', moveName: 'Fling', direction: 'left' }, engine);
        expect(leader.position).not.toEqual({ x: 9, y: 3 });
        expect(ashore(leader.position)).toBe(true);
    });

    it('a swimming partner\'s Beat Up calls the leader to the shore side', () => {
        const leader = leaderAt({ x: 1, y: 6 });
        const swimmer = body({ id: 'ally', speciesName: 'Squirtle', position: { x: 5, y: 2 }, isAlly: true });
        // The two tiles ashore that come first are taken: next in order is the island.
        const taken = [{ x: 5, y: 1 }, { x: 6, y: 1 }].map((position, i) =>
            body({ id: `enemy-${i}`, speciesName: 'Rattata', position }));
        const { engine } = build(leader, [swimmer, ...taken]);
        CombatResolver.resolve(swimmer, { type: 'attack', moveName: 'Beat Up', direction: 'down' }, engine);
        expect(leader.position).toEqual({ x: 4, y: 1 });
    });

    it('a revive: the nearest tile the stairs can be walked to from, not the nearest tile', () => {
        // Fell in the moat it was slipping over; somebody floats there now.
        const leader = leaderAt({ x: 5, y: 2 }, 'Machop', { statuses: [{ ...SLIP }] });
        const { engine, grid } = build(leader);
        leader.stats.hp = 0;
        grid.remove(leader);
        const taken = [4, 5, 6].map(x => body({ id: `enemy-${x}`, speciesName: 'Rattata', position: { x, y: 1 } }));
        for (const foe of taken) grid.add(foe);

        engine.reviveDownedPlayer(10);

        expect(ashore(leader.position)).toBe(true);
        expect(grid.getAt(leader.position)).toBe(leader);
    });

    it('a revive on the island itself, the Slip gone with the faint', () => {
        const leader = leaderAt({ x: 5, y: 3 }, 'Machop', { statuses: [{ ...SLIP }] });
        const { engine, grid } = build(leader);
        leader.stats.hp = 0;
        grid.remove(leader);
        engine.reviveDownedPlayer(10);
        expect(ashore(leader.position)).toBe(true);
    });
});

describe('Volt Switch trades only with a teammate whose tile the user can stand on', () => {
    function trade(mateSpecies: string, userSpecies = 'Pikachu') {
        const user = leaderAt({ x: 3, y: 3 }, userSpecies, { direction: 'left', moves: ['Volt Switch'] });
        const mate = body({ id: 'ally', speciesName: mateSpecies, position: { x: 4, y: 3 }, isAlly: true });
        const { engine } = build(user, [mate]);
        setGameplayRng(() => 0.5);
        CombatResolver.resolve(user, { type: 'attack', moveName: 'Volt Switch', direction: 'left' }, engine);
        return [user.position, mate.position];
    }

    it('a walker is not traded into the moat, one step from the island', () => {
        expect(trade('Squirtle')).toEqual([{ x: 3, y: 3 }, { x: 4, y: 3 }]);
    });

    it('two that can both swim still trade', () => {
        expect(trade('Squirtle', 'Lanturn')).toEqual([{ x: 4, y: 3 }, { x: 3, y: 3 }]);
    });
});
