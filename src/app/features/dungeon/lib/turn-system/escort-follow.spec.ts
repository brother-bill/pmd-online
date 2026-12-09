import { alliesFrontToBack } from './ally-order';
import { DEFAULT_ALLY_TACTIC, type AllyTactic } from './ally-tactics';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { extendLeaderRoute } from './leader-route';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { withSeededRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Escorts follow the leader like partners (player report #6135,
 * v2026.12.06: escorts stopped following after a corridor corner and
 * sometimes wandered off).
 *
 * A mission escort is an `EnemyEntity` with id `escort-<missionId>` and
 * `isAlly = true` (`dungeon.scene.ts`, the escort spawn). Nobody gives it a
 * standing order, so `DungeonTurnStore.allyTacticFor` hands it the default
 * ("together"), and it decides through the same `EnemyAI.decide` ladder as a
 * partner: `leashStep` (the leader's route, then A*), `trailLeader` (the tile
 * he left) and `holdStation`. The leash (#2476) landed after the reporter's
 * build; these cases pin it for an escort.
 *
 * The helpers are copies of `ally-follow.spec.ts`'s (it exports nothing),
 * with one addition: the context answers `getAllyTactic` as the store does,
 * from an empty order table, so every escort here reads the default.
 */

const ESCORT_ID = 'escort-m1';

function makeEntity(
    id: string,
    pos: GridPosition,
    opts: { isPlayer?: boolean; isAlly?: boolean } = {},
): DungeonEntity {
    return {
        id,
        speciesName: id,
        pokemonId: '0000',
        position: { ...pos },
        direction: 'down',
        stats: createEntityStats('Rattata', 5),
        moves: ['Tackle'],
        isPlayer: opts.isPlayer ?? false,
        isAlly: opts.isAlly ?? false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

const makeEscort = (pos: GridPosition) => makeEntity(ESCORT_ID, pos, { isAlly: true });
const makeLeader = (pos: GridPosition) => makeEntity('player', pos, { isPlayer: true });

/** Walkable keys from ASCII rows (`#` is a wall, anything else floor). */
function floorOf(rows: string[]): string[] {
    const keys: string[] = [];
    rows.forEach((row, y) => [...row].forEach((ch, x) => ch !== '#' && keys.push(`${x},${y}`)));
    return keys;
}

/**
 * A context over a real EntityGrid so a spec can commit steps between
 * decisions. `route` and `vacated` are read live, so a walk can change them.
 */
function makeContext(entities: DungeonEntity[], walkableKeys: string[]) {
    const walkable = new Set(walkableKeys);
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const isWalkable = (pos: GridPosition) => walkable.has(`${pos.x},${pos.y}`);
    // The store's `allyTacticFor`: no order given, so the default.
    const tactics: Record<string, AllyTactic> = {};
    const trail = { route: [] as GridPosition[], vacated: null as GridPosition | null };
    const context = {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
        getAllyTactic: (id: string): AllyTactic => tactics[id] ?? DEFAULT_ALLY_TACTIC,
        leaderRoute: (): readonly GridPosition[] => trail.route,
        leaderVacatedTile: (): GridPosition | null => trail.vacated,
    } as unknown as TurnEngineContext;
    return { context, grid, trail };
}

/** Commit a decided move on the grid (a wait leaves the body where it is). */
function commit(entity: DungeonEntity, action: EntityAction, grid: EntityGrid): void {
    if (action.type === 'move' && action.targetPosition) {
        grid.moveEntity(entity, { ...entity.position }, action.targetPosition);
    }
}

/** The leader takes one step: his route grows and the tile he left is the trail. */
function leaderStep(
    leader: DungeonEntity,
    to: GridPosition,
    grid: EntityGrid,
    trail: { route: GridPosition[]; vacated: GridPosition | null },
): void {
    extendLeaderRoute(trail.route, leader.position);
    trail.vacated = { ...leader.position };
    grid.moveEntity(leader, { ...leader.position }, to);
}

const key = (p: GridPosition) => `${p.x},${p.y}`;

/**
 * Corridor with a 90° corner turn:
 * ```
 * y0  # # # #
 * y1  . . C #      C = corner tile (2,1)
 * y2  # # D #      D = tile below the corner (2,2)
 * y3  # # . #
 * ```
 */
const CORNER = ['0,1', '1,1', '2,1', '2,2', '2,3'];

// A corridor that turns back on itself, with a dead-end spur at x 13 that
// points at its last leg: the partner sim's `corridor-spur`.
const SPUR_BOARD = floorOf([
    '#################',
    '#.....###########',
    '#...............#',
    '#.....#######.#.#',
    '#.....#######.#.#',
    '#.....#########.#',
    '#######.........#',
    '#################',
]);
const SPUR = new Set(['13,3', '13,4']);
// The leader's walk from the room's door: east, down, then west.
const LEADER_WALK: GridPosition[] = [
    ...Array.from({ length: 10 }, (_, i) => ({ x: 6 + i, y: 2 })),
    { x: 15, y: 3 }, { x: 15, y: 4 }, { x: 15, y: 5 }, { x: 15, y: 6 },
    ...Array.from({ length: 7 }, (_, i) => ({ x: 14 - i, y: 6 })),
];

describe('escort follow — reads the default order', () => {
    it('is an ally the store has no order for', () => {
        const escort = makeEscort({ x: 0, y: 1 });
        const { context } = makeContext([makeLeader({ x: 2, y: 1 }), escort], CORNER);
        expect(escort.isAlly).toBe(true);
        expect(context.getAllyTactic?.(escort.id)).toBe('together');
    });
});

describe('escort follow — (a) the 90° corridor corner', () => {
    it('steps into the corner tile from diagonally across it, instead of waiting', () => {
        // The leader turned the corner to (2,2). The escort at (1,1) is
        // chebyshev 1, but the corner-cut rule blocks the diagonal.
        const escort = makeEscort({ x: 1, y: 1 });
        const { context } = makeContext([makeLeader({ x: 2, y: 2 }), escort], CORNER);
        expect(EnemyAI.decide(escort, context)).toMatchObject({ type: 'move', targetPosition: { x: 2, y: 1 } });
    });

    it('steps into it as the tile he just left, too', () => {
        const escort = makeEscort({ x: 1, y: 1 });
        const { context, trail } = makeContext([makeLeader({ x: 2, y: 2 }), escort], CORNER);
        trail.vacated = { x: 2, y: 1 };
        expect(EnemyAI.decide(escort, context)).toMatchObject({
            type: 'move',
            direction: 'right',
            targetPosition: { x: 2, y: 1 },
        });
    });

    it('follows him round the corner and down the next leg, never standing', () => {
        const leader = makeLeader({ x: 1, y: 1 });
        const escort = makeEscort({ x: 0, y: 1 });
        const { context, grid, trail } = makeContext([leader, escort], CORNER);
        const escortAt: string[] = [];
        for (const to of [{ x: 2, y: 1 }, { x: 2, y: 2 }, { x: 2, y: 3 }]) {
            leaderStep(leader, to, grid, trail);
            const action = EnemyAI.decide(escort, context);
            expect(action.type).toBe('move');
            commit(escort, action, grid);
            escortAt.push(key(escort.position));
        }
        expect(escortAt).toEqual(['1,1', '2,1', '2,2']);
    });
});

describe('escort follow — (b) in the leader\'s footsteps', () => {
    // Open 5x5 floor.
    const open: string[] = [];
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) open.push(`${x},${y}`);

    it('steps onto the tile the leader left when he turns, instead of standing', () => {
        // He was at (2,2) heading right with the escort behind at (1,2); he has turned down to (2,3).
        const escort = makeEscort({ x: 1, y: 2 });
        const { context, trail } = makeContext([makeLeader({ x: 2, y: 3 }), escort], open);
        trail.vacated = { x: 2, y: 2 };
        expect(EnemyAI.decide(escort, context)).toMatchObject({
            type: 'move',
            direction: 'right',
            targetPosition: { x: 2, y: 2 },
        });
    });

    it('keeps walking on every step of a held direction with turns', () => {
        const leader = makeLeader({ x: 2, y: 2 });
        const escort = makeEscort({ x: 1, y: 2 });
        const { context, grid, trail } = makeContext([leader, escort], open);
        const escortAt: string[] = [];
        for (const to of [{ x: 3, y: 2 }, { x: 3, y: 3 }, { x: 3, y: 4 }, { x: 2, y: 4 }]) {
            leaderStep(leader, to, grid, trail);
            const action = EnemyAI.decide(escort, context);
            expect(action.type).toBe('move');
            commit(escort, action, grid);
            escortAt.push(key(escort.position));
        }
        expect(escortAt).toEqual(['2,2', '3,2', '3,3', '3,4']);
    });

    it('stands when the leader did not walk and it is beside him', () => {
        const escort = makeEscort({ x: 1, y: 2 });
        const { context } = makeContext([makeLeader({ x: 2, y: 3 }), escort], open);
        expect(EnemyAI.decide(escort, context).type).toBe('wait');
    });
});

describe('escort follow — (c) out of sight round a corner, on his route', () => {
    it('takes his route past a dead end that points at him', () => {
        // He is at (14,6), four tiles off and out of corridor sight; the
        // step that only closes the distance is the spur's (13,3).
        const escort = makeEscort({ x: 13, y: 2 });
        const { context, trail } = makeContext([makeLeader({ x: 14, y: 6 }), escort], SPUR_BOARD);
        trail.route = LEADER_WALK.slice(0, LEADER_WALK.findIndex(t => t.x === 14 && t.y === 6));
        expect(EnemyAI.decide(escort, context)).toMatchObject({ type: 'move', targetPosition: { x: 14, y: 2 } });
    });

    it('walks the whole corridor behind him without entering the spur, and ends beside him', () => {
        const leader = makeLeader({ x: 6, y: 2 });
        const escort = makeEscort({ x: 2, y: 2 });
        const { context, grid, trail } = makeContext([leader, escort], SPUR_BOARD);
        const visited: string[] = [];
        let waitsAway = 0;
        for (const to of [...LEADER_WALK.slice(1), ...Array<GridPosition | null>(6).fill(null)]) {
            if (to) leaderStep(leader, to, grid, trail);
            else trail.vacated = null;
            const action = EnemyAI.decide(escort, context);
            if (action.type !== 'move' && chebyshev(escort.position, leader.position) > 1) waitsAway++;
            commit(escort, action, grid);
            visited.push(key(escort.position));
        }
        expect(visited.filter(k => SPUR.has(k))).toEqual([]);
        // It never stood still while it was away from him: no wandering off, no waiting at the turn.
        expect(waitsAway).toBe(0);
        expect(chebyshev(escort.position, leader.position)).toBe(1);
    });
});

describe('escort follow — (d) off his route', () => {
    it('finds him by A* when it has no route, and the spur still loses', () => {
        // A fresh floor, or he warped: the route is empty.
        const escort = makeEscort({ x: 13, y: 2 });
        const { context } = makeContext([makeLeader({ x: 14, y: 6 }), escort], SPUR_BOARD);
        expect(EnemyAI.decide(escort, context)).toMatchObject({ type: 'move', targetPosition: { x: 14, y: 2 } });
    });

    it('reaches him from there by A* alone, never entering the spur', () => {
        const leader = makeLeader({ x: 14, y: 6 });
        const escort = makeEscort({ x: 13, y: 2 });
        const { context, grid } = makeContext([leader, escort], SPUR_BOARD);
        const visited: string[] = [];
        for (let round = 0; round < 8 && chebyshev(escort.position, leader.position) > 1; round++) {
            const action = EnemyAI.decide(escort, context);
            expect(action.type).toBe('move');
            commit(escort, action, grid);
            visited.push(key(escort.position));
        }
        expect(visited.filter(k => SPUR.has(k))).toEqual([]);
        expect(chebyshev(escort.position, leader.position)).toBe(1);
    });
});

/**
 * A partner and an escort strung out in a 1-wide corridor that turns a
 * corner and opens into a room; the engine steps them front to back
 * (`alliesFrontToBack`, as `turn-engine.ts`'s ally phase does).
 * ```
 * y0  ############
 * y1  #........###     corridor x 1..8
 * y2  ########.###
 * y3  ########.###
 * y4  ########.###
 * y5  ######.....#     room x 6..10, y 5..7
 * y6  ######.....#
 * y7  ######.....#
 * y8  ############
 * ```
 */
describe('escort follow — (e) with a partner, front to back', () => {
    const board = floorOf([
        '############',
        '#........###',
        '########.###',
        '########.###',
        '########.###',
        '######.....#',
        '######.....#',
        '######.....#',
        '############',
    ]);
    const walk: GridPosition[] = [
        { x: 4, y: 1 }, { x: 5, y: 1 }, { x: 6, y: 1 }, { x: 7, y: 1 }, { x: 8, y: 1 },
        { x: 8, y: 2 }, { x: 8, y: 3 }, { x: 8, y: 4 }, { x: 8, y: 5 }, { x: 8, y: 6 }, { x: 8, y: 7 },
    ];

    // He walks two tiles into the room, so there is floor beside him for both
    // (one tile in, the rear one is still in the corridor's mouth, where the
    // corner rule leaves it no tile beside him: true of a partner too).
    function walkTogether(escortInFront: boolean) {
        const leader = makeLeader({ x: 3, y: 1 });
        const escort = makeEscort(escortInFront ? { x: 2, y: 1 } : { x: 1, y: 1 });
        const partner = makeEntity('ally', escortInFront ? { x: 1, y: 1 } : { x: 2, y: 1 }, { isAlly: true });
        // Inserted rear first, the order a grid could hand back.
        const rearFirst = escortInFront ? [partner, escort] : [escort, partner];
        const { context, grid, trail } = makeContext([leader, ...rearFirst], board);
        let escortStuck = 0;
        let longestStuck = 0;
        for (const to of [...walk, ...Array<GridPosition | null>(6).fill(null)]) {
            if (to) leaderStep(leader, to, grid, trail);
            else trail.vacated = null;
            for (const ally of alliesFrontToBack(rearFirst, leader.position)) {
                const action = EnemyAI.decide(ally, context);
                if (ally === escort) {
                    const away = chebyshev(escort.position, leader.position) > 1;
                    escortStuck = action.type !== 'move' && away ? escortStuck + 1 : 0;
                    longestStuck = Math.max(longestStuck, escortStuck);
                }
                commit(ally, action, grid);
            }
        }
        return { leader, escort, partner, longestStuck };
    }

    for (const escortInFront of [true, false]) {
        it(`both reach the leader, the escort ${escortInFront ? 'in front' : 'behind'}`, () => {
            const { leader, escort, partner, longestStuck } = walkTogether(escortInFront);
            expect(chebyshev(escort.position, leader.position)).toBe(1);
            expect(chebyshev(partner.position, leader.position)).toBe(1);
            // Never held behind the partner for more than one round.
            expect(longestStuck).toBeLessThanOrEqual(1);
        });
    }
});

/**
 * Parity: an escort and a partner standing on the same tile of the same
 * board, with the same seed, decide the same thing. Each body is built fresh
 * (a decision may write the body's memory).
 */
describe('escort follow — (f) decides as a partner does', () => {
    const open: string[] = [];
    for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) open.push(`${x},${y}`);

    interface Scene {
        name: string;
        walkable: string[];
        leaderAt: GridPosition;
        allyAt: GridPosition;
        route?: GridPosition[];
        vacated?: GridPosition;
        foeAt?: GridPosition;
    }
    const scenes: Scene[] = [
        { name: 'diagonally across the corner', walkable: CORNER, leaderAt: { x: 2, y: 2 }, allyAt: { x: 1, y: 1 } },
        { name: 'beside him at the corner', walkable: CORNER, leaderAt: { x: 2, y: 2 }, allyAt: { x: 2, y: 1 } },
        {
            name: 'trailing him as he turns',
            walkable: open,
            leaderAt: { x: 2, y: 3 },
            allyAt: { x: 1, y: 2 },
            vacated: { x: 2, y: 2 },
        },
        {
            name: 'out of sight, on his route',
            walkable: SPUR_BOARD,
            leaderAt: { x: 14, y: 6 },
            allyAt: { x: 13, y: 2 },
            route: LEADER_WALK.slice(0, 17),
        },
        { name: 'out of sight, no route', walkable: SPUR_BOARD, leaderAt: { x: 14, y: 6 }, allyAt: { x: 13, y: 2 } },
        { name: 'three tiles off in a room', walkable: open, leaderAt: { x: 4, y: 5 }, allyAt: { x: 1, y: 2 } },
        {
            name: 'a foe beside it and the leader',
            walkable: open,
            leaderAt: { x: 3, y: 3 },
            allyAt: { x: 3, y: 2 },
            foeAt: { x: 4, y: 2 },
        },
    ];

    function decideAs(id: string, scene: Scene, seed: number): EntityAction {
        const ally = makeEntity(id, scene.allyAt, { isAlly: true });
        const bodies = [makeLeader(scene.leaderAt), ally];
        if (scene.foeAt) bodies.push(makeEntity('foe', scene.foeAt));
        const { context, trail } = makeContext(bodies, scene.walkable);
        trail.route = scene.route ? [...scene.route] : [];
        trail.vacated = scene.vacated ?? null;
        return withSeededRng(seed, () => EnemyAI.decide(ally, context));
    }

    for (const scene of scenes) {
        it(`${scene.name}: the same action`, () => {
            for (const seed of [1, 7, 4242]) {
                expect(decideAs(ESCORT_ID, scene, seed)).toEqual(decideAs('ally', scene, seed));
            }
        });
    }
});
