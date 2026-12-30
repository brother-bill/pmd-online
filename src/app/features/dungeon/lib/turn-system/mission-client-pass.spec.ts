import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { alliesFrontToBack } from './ally-order';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction } from './entity-types';
import { PlayerEntityAdapter } from './player-entity-adapter';
import { TurnEngine } from './turn-engine';
import { maxCatchUpStepPx } from '../grid-walk';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { DungeonGenerator, floorGenerationProps } from '../dungeon-generator/dungeon-generator';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * A request client stands on any free tile, corridors included. The leader
 * walks over one; his partners, escorts and guests used to stop dead behind
 * it for the rest of the floor (Great Canyon B3F, seed 409461: the partner
 * stood below the client from turn 8 to turn 55).
 *
 * They step past it now: over the client and onto the tile beyond in one
 * turn, so nobody ends a turn on the client while there is another way.
 * Wild Pokémon still may not, and a Secret Bazaar keeper is solid for all.
 *
 * Maps are rows of text: `#` wall, `C` a client, `K` a keeper, else floor.
 */

const at = (x: number, y: number): GridPosition => ({ x, y });

function makeBody(id: string, pos: GridPosition, extra: Partial<DungeonEntity> = {}): DungeonEntity {
    const body: DungeonEntity = {
        id,
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { ...pos },
        direction: 'down',
        stats: createEntityStats('Bulbasaur', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        statuses: [],
        waitForAction: context => Promise.resolve(EnemyAI.decide(body, context)),
        executeAction: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
        ...extra,
    };
    return body;
}

function makeFloor(rows: string[], leaderAt: GridPosition, bodies: DungeonEntity[], puppet = false) {
    const cell = (x: number, y: number) => rows[y]?.[x] ?? '#';
    const grid = new EntityGrid();
    const leader = makeBody('player', leaderAt, { isPlayer: true, isAlly: false });
    Object.assign(leader, { lockInput: vi.fn() });
    grid.add(leader);
    for (const body of bodies) grid.add(body);
    const engine = new TurnEngine(
        {
            inventory: () => [],
            addMessage: () => undefined,
            syncEntities: vi.fn(),
            setPhase: vi.fn(),
            allyTacticFor: () => undefined,
        } as never,
        grid,
        { getTileAt: (x: number, y: number) => ({ type: cell(x, y) === '#' ? 0 : 2 }) } as never,
        leader as never,
        {
            getTileStateAt: (x: number, y: number) =>
                cell(x, y) === 'C'
                    ? { hasMissionClient: { missionId: 'm1', species: 'Wynaut', kind: 'rescue' } }
                    : cell(x, y) === 'K'
                      ? { hasBazaarStall: { kind: 'shop', species: 'Ursaring' } }
                      : undefined,
            getShopDoorTiles: () => [],
            isShopTileAt: () => false,
        } as never,
    );
    engine.setEnemies(bodies.filter(body => !body.isAlly));
    if (puppet) engine.puppetEnemyPhase = () => true;
    const internals = engine as unknown as {
        commitPlayerMove(from: GridPosition, to: GridPosition): Promise<void>;
        processEntity(entity: DungeonEntity, opts: { deferMoveAnim: (anim: Promise<void>) => void }): Promise<void>;
        swappedAllies: Set<string>;
    };
    const onClient = (body: DungeonEntity) => cell(body.position.x, body.position.y) === 'C';
    /** One round, as the engine runs it: the leader's step, then the team front to back. */
    const round = async (to: GridPosition) => {
        if (to.x !== leader.position.x || to.y !== leader.position.y) {
            await internals.commitPlayerMove({ ...leader.position }, to);
        }
        for (const ally of alliesFrontToBack(grid.getAllAllies(), leader.position)) {
            if (internals.swappedAllies.has(ally.id)) continue;
            await internals.processEntity(ally, { deferMoveAnim: () => undefined });
        }
        internals.swappedAllies.clear();
    };
    /** The leader walks on while his team cannot follow (asleep, held). */
    const walkAlone = async (path: GridPosition[]) => {
        for (const to of path) await internals.commitPlayerMove({ ...leader.position }, to);
    };
    return { engine, grid, leader, round, walkAlone, onClient };
}

const stepsOf = (body: DungeonEntity): EntityAction[] =>
    vi.mocked(body.executeAction).mock.calls.map(([action]) => action).filter(action => action.type === 'move');

/** A one-tile corridor running down column 1, the client at (1,4). */
const CORRIDOR = ['###', '#.#', '#.#', '#.#', '#C#', '#.#', '#.#', '#.#', '###'];

describe('the leader and a request client', () => {
    it('is never blocked by one, and is by a keeper', () => {
        const grid = new EntityGrid();
        const player = {
            currentGridPosition: at(1, 5),
            direction: 'up' as const,
            tileOccupiedCheck: undefined as ((x: number, y: number) => boolean) | undefined,
        };
        const adapter = new PlayerEntityAdapter(player as never, 'Pikachu', '0025', 10);
        grid.add(adapter);
        const keeper = at(2, 5);
        // The scene's own predicate: keepers, and nothing about clients.
        adapter.wireEntityGrid(grid, (x, y) => x === keeper.x && y === keeper.y);
        expect(player.tileOccupiedCheck!(1, 4)).toBe(false);
        expect(player.tileOccupiedCheck!(2, 5)).toBe(true);
    });

    it('walks onto its tile and off the far side', async () => {
        const { leader, round } = makeFloor(CORRIDOR, at(1, 5), []);
        await round(at(1, 4));
        expect(leader.position).toEqual(at(1, 4));
        await round(at(1, 3));
        expect(leader.position).toEqual(at(1, 3));
    });
});

describe('allies follow the leader past a client in a corridor', () => {
    it.each([
        ['a partner', { id: 'ally-1', isRosterMember: true }],
        ['a mission escort', { id: 'escort-m2' }],
        ['a story guest', { id: 'guest-1' }],
    ])('%s steps over it in one turn and never ends one on it', async (_who, extra) => {
        const ally = makeBody(extra.id, at(1, 6), extra);
        const { round, onClient } = makeFloor(CORRIDOR, at(1, 5), [ally]);
        const walked: number[] = [];
        for (const y of [4, 3, 2, 1]) {
            await round(at(1, y));
            expect(onClient(ally)).toBe(false);
            walked.push(ally.position.y);
        }
        // Up to the client, a wait while the leader fills the far tile, over it, on.
        expect(walked).toEqual([5, 5, 3, 2]);
        expect(stepsOf(ally)[1]).toMatchObject({ direction: 'up', targetPosition: at(1, 3) });
    });

    it('the two-tile step is short enough to be drawn as a walk, never a jump', () => {
        // `EnemyEntity.executeMove` snaps a sprite asked to cover more.
        const twoTiles = 2 * DungeonConfig.TILE.TILE_SIZE;
        expect(Math.hypot(twoTiles, twoTiles)).toBeLessThanOrEqual(maxCatchUpStepPx());
    });

    it('two followers go over one after the other', async () => {
        const first = makeBody('escort-m2', at(1, 6));
        const second = makeBody('escort-m3', at(1, 7));
        const { leader, round, onClient } = makeFloor(CORRIDOR, at(1, 5), [first, second]);
        for (const y of [4, 3, 2, 1, 1, 1]) {
            await round(at(1, y));
            expect(onClient(first) || onClient(second)).toBe(false);
        }
        expect(leader.position).toEqual(at(1, 1));
        expect(first.position).toEqual(at(1, 2));
        expect(second.position).toEqual(at(1, 3));
    });

    it('two clients side by side are one step too', async () => {
        const rows = ['###', '#.#', '#.#', '#C#', '#C#', '#.#', '#.#', '###'];
        const ally = makeBody('ally-1', at(1, 6));
        const { round, onClient } = makeFloor(rows, at(1, 5), [ally]);
        for (const y of [4, 3, 2, 1]) {
            await round(at(1, y));
            expect(onClient(ally)).toBe(false);
        }
        expect(ally.position).toEqual(at(1, 2));
    });

    it('a client standing on a bend is passed round the bend', async () => {
        const rows = ['######', '#C...#', '#.####', '#.####', '######'];
        const ally = makeBody('ally-1', at(1, 3));
        const { round, onClient } = makeFloor(rows, at(1, 2), [ally]);
        for (const to of [at(1, 1), at(2, 1), at(3, 1), at(4, 1)]) {
            await round(to);
            expect(onClient(ally)).toBe(false);
        }
        expect(ally.position).toEqual(at(3, 1));
    });

    it('a partner lost far behind walks back past it (the leash)', async () => {
        const rows = ['###', ...Array.from({ length: 12 }, (_, i) => (i === 8 ? '#C#' : '#.#')), '###'];
        const ally = makeBody('ally-1', at(1, 12));
        const { round, onClient } = makeFloor(rows, at(1, 1), [ally]);
        for (let turn = 0; turn < 12; turn++) {
            await round(at(1, 1));
            expect(onClient(ally)).toBe(false);
        }
        expect(ally.position).toEqual(at(1, 2));
    });

    it('a partner left behind on a loop follows his route over it, and does not pace at its feet', async () => {
        const rows = ['#########', '#.......#', '#.#####.#', '#C#####.#', '#.#####.#', '#.......#', '#########'];
        const ally = makeBody('ally-1', at(3, 5));
        const { leader, round, walkAlone, onClient } = makeFloor(rows, at(2, 5), [ally]);
        // Far enough round the loop that the other way is the shorter one.
        await walkAlone([
            at(1, 5), at(1, 4), at(1, 3), at(1, 2), at(1, 1), at(2, 1), at(3, 1),
            at(4, 1), at(5, 1), at(6, 1), at(7, 1), at(7, 2), at(7, 3),
        ]);
        for (let turn = 0; turn < 14; turn++) {
            await round(at(7, 3));
            expect(onClient(ally)).toBe(false);
        }
        expect(Math.abs(ally.position.y - leader.position.y)).toBe(1);
        expect(ally.position.x).toBe(7);
    });

    it('the reported floor: Great Canyon B3F, seed 409461, client at (33,6)', async () => {
        const { result } = DungeonGenerator.generateReachableFloor({
            storeAllSteps: false,
            seed: floorSeedFrom(409461, 3),
            hiddenStairs: false,
            floorProperties: floorGenerationProps(20),
        });
        const tiles = result.generationSteps[result.generationSteps.length - 1]!.dungeon_data.list_tiles;
        const rows = tiles[0]!.map((_, y) =>
            tiles.map((column, x) => (x === 33 && y === 6 ? 'C' : column[y]!.terrain_flags.terrain_type === 1 ? '.' : '#')).join(''),
        );
        // The corridor the report describes: one tile wide either side of the client.
        expect([4, 5, 6, 7].map(y => rows[y]!.slice(32, 35))).toEqual(['#.#', '#.#', '#C#', '#..']);
        const ally = makeBody('ally-1', at(34, 7));
        const { round, onClient } = makeFloor(rows, at(33, 7), [ally]);
        for (const to of [at(33, 6), at(33, 5), at(33, 4), at(33, 3)]) {
            await round(to);
            expect(onClient(ally)).toBe(false);
        }
        expect(ally.position).toEqual(at(33, 4));
    });
});

describe('where there is a way round', () => {
    it('an ally in a room walks round the client, a tile at a time', async () => {
        const rows = ['#######', '#.....#', '#.....#', '#..C..#', '#.....#', '#.....#', '#######'];
        const ally = makeBody('ally-1', at(3, 5));
        const { round, onClient } = makeFloor(rows, at(3, 1), [ally]);
        for (let turn = 0; turn < 4; turn++) {
            await round(at(3, 1));
            expect(onClient(ally)).toBe(false);
        }
        expect(ally.position.y).toBe(2);
        let from = at(3, 5);
        for (const { targetPosition } of stepsOf(ally)) {
            expect(Math.max(Math.abs(targetPosition!.x - from.x), Math.abs(targetPosition!.y - from.y))).toBe(1);
            from = targetPosition!;
        }
    });
});

describe('the leader turns back from the client into his ally', () => {
    it('the ally goes past the client instead of being traded onto it', async () => {
        const ally = makeBody('ally-1', at(1, 3));
        const { grid, leader, round } = makeFloor(CORRIDOR, at(1, 4), [ally]);
        await round(at(1, 3));
        expect(leader.position).toEqual(at(1, 3));
        expect(ally.position).toEqual(at(1, 5));
        expect(grid.getAt(at(1, 5))).toBe(ally);
        expect(grid.getAt(at(1, 4))).toBeUndefined();
        expect(stepsOf(ally)).toEqual([{ type: 'move', direction: 'down', targetPosition: at(1, 5) }]);
    });

    it('with no tile beyond it, the ally takes the client\'s, and leaves it when it can', async () => {
        const rows = ['###', '#.#', '#.#', '#.#', '#C#', '###'];
        const ally = makeBody('ally-1', at(1, 3));
        const { round } = makeFloor(rows, at(1, 4), [ally]);
        await round(at(1, 3));
        expect(ally.position).toEqual(at(1, 4));
        await round(at(1, 2));
        expect(ally.position).toEqual(at(1, 3));
    });
});

describe('who still may not pass', () => {
    it('a wild Pokémon waits behind the client', () => {
        const foe = makeBody('enemy-1', at(1, 6), { isAlly: false });
        const { engine } = makeFloor(CORRIDOR, at(1, 1), [foe]);
        expect(engine.canMoveTo(foe, at(1, 5))).toBe(true);
        foe.position = at(1, 5);
        expect(engine.canMoveTo(foe, at(1, 4))).toBe(false);
        const action = EnemyAI.decide(
            Object.assign(foe, { lastKnownPlayerPos: at(1, 1), turnsSinceLastSeen: 0 }),
            engine,
        );
        expect(action.targetPosition?.y ?? 5).toBeGreaterThanOrEqual(5);
    });

    it('nobody passes a Secret Bazaar keeper', async () => {
        const rows = CORRIDOR.map(row => row.replace('C', 'K'));
        const ally = makeBody('ally-1', at(1, 5));
        const { round } = makeFloor(rows, at(1, 2), [ally]);
        for (let turn = 0; turn < 3; turn++) await round(at(1, 2));
        expect(ally.position).toEqual(at(1, 5));
    });

    it('an ally whose far tile is taken waits, and does not stop on the client', async () => {
        const ally = makeBody('ally-1', at(1, 5));
        const { round } = makeFloor(CORRIDOR, at(1, 3), [ally]);
        await round(at(1, 3));
        expect(ally.position).toEqual(at(1, 5));
        expect(stepsOf(ally)).toEqual([]);
    });

    it('a rooted ally does not go over it', async () => {
        const ally = makeBody('ally-1', at(1, 5), {
            statuses: [{ type: 'immobilized', turnsRemaining: 5 }] as never,
        });
        const { round } = makeFloor(CORRIDOR, at(1, 2), [ally]);
        await round(at(1, 2));
        expect(ally.position).toEqual(at(1, 5));
    });
});

describe('a party', () => {
    it('the host orders an escort\'s step past the client as one step, and every screen lands it on the same tile', async () => {
        const hosted = makeBody('escort-m2', at(1, 5));
        const host = makeFloor(CORRIDOR, at(1, 2), [hosted]);
        const ordered: { to: GridPosition; direction: string }[] = [];
        host.engine.onEscortMoved = (_escort, to, direction) => ordered.push({ to, direction });
        await host.round(at(1, 2));
        expect(ordered).toEqual([{ to: at(1, 3), direction: 'up' }]);

        const mirrored = makeBody('escort-m2', at(1, 5));
        const guest = makeFloor(CORRIDOR, at(1, 7), [mirrored], true);
        guest.engine.applyReplicatedEscortMove('escort-m2', ordered[0]!.to, 'up');
        expect(mirrored.position).toEqual(hosted.position);
        expect(guest.grid.getAt(at(1, 3))).toBe(mirrored);
    });
});
