import { alliesFrontToBack } from './ally-order';
import { DungeonPathfinder } from './dungeon-pathfinder';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { extendLeaderRoute } from './leader-route';
import { BALANCE } from '../../../../shared/config/balance.config';
import { movementCornersClear } from './movement-corners';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Ally follow behavior + leader/ally tile swap (party bugs, 2026-07):
 * - EntityGrid.swapEntities must trade tiles without corrupting the grid
 * - A follower diagonally across a corridor corner is NOT adjacent (the
 *   corner-cut rule blocks the step) and must pursue into the vacated tile
 *   instead of waiting a full tile behind the leader.
 */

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

/**
 * Corridor with a 90° corner turn:
 * ```
 * y0  # # # #
 * y1  . . C #      C = corner tile (2,1)
 * y2  # # D #      D = tile below the corner (2,2)
 * y3  # # . #
 * ```
 */
function makeCornerContext(entities: DungeonEntity[]): TurnEngineContext {
    return makeContext(entities, ['0,1', '1,1', '2,1', '2,2', '2,3']).context;
}

/** A context over a real EntityGrid so a spec can commit steps between decisions. */
function makeContext(entities: DungeonEntity[], walkableKeys: string[]) {
    const walkable = new Set(walkableKeys);
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const isWalkable = (pos: GridPosition) => walkable.has(`${pos.x},${pos.y}`);
    const context = {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
    } as unknown as TurnEngineContext;
    return { context, grid };
}

describe('EntityGrid.swapEntities', () => {
    it('trades tiles and keeps the grid lookup consistent', () => {
        const grid = new EntityGrid();
        const player = makeEntity('player', { x: 1, y: 1 }, { isPlayer: true });
        const ally = makeEntity('ally', { x: 2, y: 1 }, { isAlly: true });
        grid.add(player);
        grid.add(ally);

        grid.swapEntities(player, ally);

        expect(player.position).toEqual({ x: 2, y: 1 });
        expect(ally.position).toEqual({ x: 1, y: 1 });
        expect(grid.getAt({ x: 2, y: 1 })?.id).toBe('player');
        expect(grid.getAt({ x: 1, y: 1 })?.id).toBe('ally');
    });
});

describe('ally follow at corridor corners', () => {
    it('pursues into the vacated corner tile instead of waiting across the corner', () => {
        // Leader turned the corner: now at (2,2). Follower at (1,1) is
        // chebyshev-1 (diagonal) but the corner-cut rule blocks the step —
        // (1,2) and (2,1)… (1,2) is a wall. It must move, not wait.
        const leader = makeEntity('player', { x: 2, y: 2 }, { isPlayer: true });
        const follower = makeEntity('ally', { x: 1, y: 1 }, { isAlly: true });
        const context = makeCornerContext([leader, follower]);

        const action: EntityAction = EnemyAI.decide(follower, context);

        expect(action.type).toBe('move');
        // The only legal approach is through the corner tile the leader vacated
        expect(action.targetPosition).toEqual({ x: 2, y: 1 });
    });

    it('waits when orthogonally adjacent to the leader', () => {
        const leader = makeEntity('player', { x: 2, y: 2 }, { isPlayer: true });
        const follower = makeEntity('ally', { x: 2, y: 1 }, { isAlly: true });
        const context = makeCornerContext([leader, follower]);

        const action: EntityAction = EnemyAI.decide(follower, context);

        expect(action.type).toBe('wait');
    });
});

/**
 * Followers step FRONT TO BACK (ally-order.ts, owner report 2026-09-22).
 *
 * Each ally decides against the grid as the previous one left it. Processed
 * rear-first, the rear ally sees the front ally still standing on the only
 * tile toward the leader, waits, and a one-tile gap opens that closes next
 * round with a catch-up — every round, on every corridor. Nearest-first, the
 * front ally has vacated that tile by the time the rear one asks.
 */
describe('ally step order — front to back', () => {
    /** One round of ally decisions, each committed before the next decides. */
    function stepRound(allies: DungeonEntity[], context: TurnEngineContext, grid: EntityGrid) {
        const acted: string[] = [];
        for (const ally of allies) {
            const action = EnemyAI.decide(ally, context);
            if (action.type === 'move' && action.targetPosition) {
                grid.moveEntity(ally, { ...ally.position }, action.targetPosition);
            }
            acted.push(`${ally.id}:${action.type}`);
        }
        return acted;
    }

    // Straight corridor y=1, x 0..6. The leader just stepped to (4,1);
    // the party is strung out behind: front at (2,1), rear at (1,1).
    const corridor = ['0,1', '1,1', '2,1', '3,1', '4,1', '5,1', '6,1'];
    function makeParty() {
        const leader = makeEntity('player', { x: 4, y: 1 }, { isPlayer: true });
        // Inserted REAR first — the order the grid would hand back.
        const rear = makeEntity('rear', { x: 1, y: 1 }, { isAlly: true });
        const front = makeEntity('front', { x: 2, y: 1 }, { isAlly: true });
        const { context, grid } = makeContext([leader, rear, front], corridor);
        return { leader, rear, front, context, grid };
    }

    it('orders nearest-to-the-leader first, and keeps grid order on ties', () => {
        const leader = { x: 4, y: 1 };
        const rear = makeEntity('rear', { x: 1, y: 1 }, { isAlly: true });
        const front = makeEntity('front', { x: 2, y: 1 }, { isAlly: true });
        const flankA = makeEntity('flank-a', { x: 3, y: 0 }, { isAlly: true });
        const flankB = makeEntity('flank-b', { x: 3, y: 2 }, { isAlly: true });

        const ordered = alliesFrontToBack([rear, flankB, front, flankA], leader);

        // Both flanks are chebyshev 1; they keep their relative order (stable)
        expect(ordered.map(a => a.id)).toEqual(['flank-b', 'flank-a', 'front', 'rear']);
    });

    it('rear-first (the old grid order) leaves a gap: the rear ally waits on the front one', () => {
        const { rear, front, context, grid } = makeParty();
        const acted = stepRound([rear, front], context, grid);
        expect(acted).toEqual(['rear:wait', 'front:move']);
        expect(front.position).toEqual({ x: 3, y: 1 });
        expect(rear.position).toEqual({ x: 1, y: 1 }); // a tile behind — the catch-up next round
    });

    it('front-first closes the column: both allies step in the same round', () => {
        const { leader, rear, front, context, grid } = makeParty();
        const acted = stepRound(alliesFrontToBack([rear, front], leader.position), context, grid);
        expect(acted).toEqual(['front:move', 'rear:move']);
        expect(front.position).toEqual({ x: 3, y: 1 });
        expect(rear.position).toEqual({ x: 2, y: 1 });
        expect(grid.getAt({ x: 2, y: 1 })?.id).toBe('rear');
        expect(grid.getAt({ x: 3, y: 1 })?.id).toBe('front');
    });
});

/**
 * A partner with nothing to fight walks in the leader's footsteps
 * (`EnemyAI.trailLeader`, owner report 2026-11-30).
 *
 * Waiting while still in reach meant that every turn the leader made in open
 * floor stood the partner for a step, then sent it after him on a diagonal:
 * stand, walk, turn, walk, each walk starting its animation over.
 */
describe('ally follow — in the leader\'s footsteps', () => {
    // Open 5x5 floor.
    const open: string[] = [];
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) open.push(`${x},${y}`);

    /** The leader was at (2,2) heading right, the partner behind at (1,2); he has turned down to (2,3). */
    function turned(vacated: GridPosition | null) {
        const leader = makeEntity('player', { x: 2, y: 3 }, { isPlayer: true });
        const partner = makeEntity('ally', { x: 1, y: 2 }, { isAlly: true });
        const { context, grid } = makeContext([leader, partner], open);
        (context as { leaderVacatedTile?: () => GridPosition | null }).leaderVacatedTile = () => vacated;
        return { leader, partner, context, grid };
    }

    it('steps onto the tile the leader left when he turns, instead of standing', () => {
        const { partner, context } = turned({ x: 2, y: 2 });
        const action = EnemyAI.decide(partner, context);
        expect(action).toMatchObject({ type: 'move', direction: 'right', targetPosition: { x: 2, y: 2 } });
    });

    it('keeps walking on every step of a held direction with turns', () => {
        // Leader path: right, down, down, left. The partner starts behind him.
        const leader = makeEntity('player', { x: 2, y: 2 }, { isPlayer: true });
        const partner = makeEntity('ally', { x: 1, y: 2 }, { isAlly: true });
        const { context, grid } = makeContext([leader, partner], open);
        let vacated: GridPosition | null = null;
        (context as { leaderVacatedTile?: () => GridPosition | null }).leaderVacatedTile = () => vacated;
        const partnerAt: string[] = [];
        for (const to of [{ x: 3, y: 2 }, { x: 3, y: 3 }, { x: 3, y: 4 }, { x: 2, y: 4 }]) {
            vacated = { ...leader.position };
            grid.moveEntity(leader, { ...leader.position }, to);
            const action = EnemyAI.decide(partner, context);
            expect(action.type).toBe('move');
            grid.moveEntity(partner, { ...partner.position }, action.targetPosition!);
            partnerAt.push(`${partner.position.x},${partner.position.y}`);
        }
        expect(partnerAt).toEqual(['2,2', '3,2', '3,3', '3,4']);
    });

    it('stands when the leader did not walk', () => {
        const { partner, context } = turned(null);
        expect(EnemyAI.decide(partner, context).type).toBe('wait');
    });

    it('keeps the old rule when the tile is more than a step away', () => {
        // Diagonally adjacent to the leader and two tiles from where he was: wait, as before.
        const leader = makeEntity('player', { x: 3, y: 3 }, { isPlayer: true });
        const partner = makeEntity('ally', { x: 2, y: 2 }, { isAlly: true });
        const { context } = makeContext([leader, partner], open);
        (context as { leaderVacatedTile?: () => GridPosition | null }).leaderVacatedTile = () => ({ x: 4, y: 4 });
        expect(EnemyAI.decide(partner, context).type).toBe('wait');
    });

    it('gives the tile to one partner only', () => {
        const leader = makeEntity('player', { x: 2, y: 3 }, { isPlayer: true });
        const first = makeEntity('first', { x: 1, y: 2 }, { isAlly: true });
        const second = makeEntity('second', { x: 3, y: 2 }, { isAlly: true });
        const { context, grid } = makeContext([leader, first, second], open);
        (context as { leaderVacatedTile?: () => GridPosition | null }).leaderVacatedTile = () => ({ x: 2, y: 2 });
        const a = EnemyAI.decide(first, context);
        expect(a.targetPosition).toEqual({ x: 2, y: 2 });
        grid.moveEntity(first, { ...first.position }, a.targetPosition!);
        expect(EnemyAI.decide(second, context).type).toBe('wait');
    });

    describe('the leader has just sprung a trap', () => {
        // A sprung trap stays armed, and a partner trips it as the leader did.
        const trapOn = (context: object, at: GridPosition) => {
            (context as { hasTrapAt?: (pos: GridPosition) => boolean }).hasTrapAt = pos => pos.x === at.x && pos.y === at.y;
        };

        it('does not follow him onto it when he turns: the partner stands, as it did before', () => {
            const { partner, context } = turned({ x: 2, y: 2 });
            trapOn(context, { x: 2, y: 2 });
            expect(EnemyAI.decide(partner, context).type).toBe('wait');
        });

        it('decides that step exactly as it would with no trail rule', () => {
            for (const partnerAt of [{ x: 1, y: 2 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 0, y: 2 }]) {
                const decide = (trail: boolean) => {
                    const leader = makeEntity('player', { x: 2, y: 3 }, { isPlayer: true });
                    const partner = makeEntity('ally', partnerAt, { isAlly: true });
                    const { context } = makeContext([leader, partner], open);
                    trapOn(context, { x: 2, y: 2 });
                    if (trail) (context as { leaderVacatedTile?: () => GridPosition | null }).leaderVacatedTile = () => ({ x: 2, y: 2 });
                    return EnemyAI.decide(partner, context);
                };
                expect(decide(true)).toEqual(decide(false));
            }
        });

        it('still trails him on the next step, off the trap', () => {
            // He sprang it at (2,2), turned down to (2,3), then on to (2,4): the tile he left now is clean.
            const leader = makeEntity('player', { x: 2, y: 4 }, { isPlayer: true });
            const partner = makeEntity('ally', { x: 1, y: 2 }, { isAlly: true });
            const { context } = makeContext([leader, partner], open);
            trapOn(context, { x: 2, y: 2 });
            (context as { leaderVacatedTile?: () => GridPosition | null }).leaderVacatedTile = () => ({ x: 2, y: 3 });
            expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: { x: 2, y: 3 } });
        });
    });

    describe('the leader has just stepped off a Wonder Tile', () => {
        // A Wonder Tile is in the trap records (`hasTrapAt`) but is no
        // hazard (`hasTrapHazardAt`): the partner trails onto it.
        const wonderOn = (context: object, at: GridPosition) => {
            const on = (pos: GridPosition) => pos.x === at.x && pos.y === at.y;
            Object.assign(context, { hasTrapAt: on, hasTrapHazardAt: () => false });
        };

        it('follows him onto it when he turns', () => {
            const { partner, context } = turned({ x: 2, y: 2 });
            wonderOn(context, { x: 2, y: 2 });
            expect(EnemyAI.decide(partner, context)).toMatchObject({
                type: 'move',
                direction: 'right',
                targetPosition: { x: 2, y: 2 },
            });
        });
    });
});

/**
 * The leash (owner 2026-12-06, Discord pass dec7): a partner more than
 * `BALANCE.allyLeashTiles` from the leader, or out of its sight of him, walks
 * back along the route he took (`EnemyAI.leashStep`, `leaderRoute`). The
 * partner sim's `corridor-spur` and `brawl-behind` measure the same thing
 * over seeds, with foes.
 */
describe('ally follow — the leash', () => {
    /** Walkable keys from ASCII rows (`#` is a wall, anything else floor). */
    function floorOf(rows: string[]): string[] {
        const keys: string[] = [];
        rows.forEach((row, y) => [...row].forEach((ch, x) => ch !== '#' && keys.push(`${x},${y}`)));
        return keys;
    }

    // A corridor that turns back on itself, with a dead-end spur at x 13
    // that points at its last leg: the partner sim's `corridor-spur`.
    const spurBoard = floorOf([
        '#################',
        '#.....###########',
        '#...............#',
        '#.....#######.#.#',
        '#.....#######.#.#',
        '#.....#########.#',
        '#######.........#',
        '#################',
    ]);
    const spur = new Set(['13,3', '13,4']);
    // The leader's walk from the room's door: east, down, then west.
    const leaderWalk: GridPosition[] = [
        ...Array.from({ length: 10 }, (_, i) => ({ x: 6 + i, y: 2 })),
        { x: 15, y: 3 }, { x: 15, y: 4 }, { x: 15, y: 5 }, { x: 15, y: 6 },
        ...Array.from({ length: 7 }, (_, i) => ({ x: 14 - i, y: 6 })),
    ];

    function leashed(walkable: string[], leaderAt: GridPosition, partnerAt: GridPosition, route: GridPosition[]) {
        const leader = makeEntity('player', leaderAt, { isPlayer: true });
        const partner = makeEntity('ally', partnerAt, { isAlly: true });
        const made = makeContext([leader, partner], walkable);
        (made.context as { leaderRoute?: () => readonly GridPosition[] }).leaderRoute = () => route;
        return { leader, partner, ...made };
    }

    it('follows his route past a dead end that points at him', () => {
        // He is at (14,6), four tiles off and out of corridor sight; the
        // step that only closes the distance is the spur's (13,3).
        const route = leaderWalk.slice(0, leaderWalk.findIndex(t => t.x === 14 && t.y === 6));
        const { partner, context } = leashed(spurBoard, { x: 14, y: 6 }, { x: 13, y: 2 }, route);
        expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: { x: 14, y: 2 } });
    });

    it('walks the whole corridor behind him without entering the spur', () => {
        const { leader, partner, context, grid } = leashed(spurBoard, { x: 6, y: 2 }, { x: 2, y: 2 }, []);
        const route: GridPosition[] = [];
        (context as { leaderRoute?: () => readonly GridPosition[] }).leaderRoute = () => route;
        const visited: string[] = [];
        for (const to of [...leaderWalk.slice(1), ...Array<GridPosition | null>(6).fill(null)]) {
            if (to) {
                extendLeaderRoute(route, leader.position);
                grid.moveEntity(leader, { ...leader.position }, to);
            }
            const action = EnemyAI.decide(partner, context);
            if (action.type === 'move') grid.moveEntity(partner, { ...partner.position }, action.targetPosition!);
            visited.push(`${partner.position.x},${partner.position.y}`);
        }
        expect(visited.filter(k => spur.has(k))).toEqual([]);
        expect(chebyshev(partner.position, leader.position)).toBe(1);
    });

    it('finds him by A* when it is off his route', () => {
        // No route at all (a fresh floor, or he warped): the spur still loses.
        const { partner, context } = leashed(spurBoard, { x: 14, y: 6 }, { x: 13, y: 2 }, []);
        expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: { x: 14, y: 2 } });
    });

    it('cuts the loops he walked: the newest route tile in reach wins', () => {
        // Open 6x6 room. He walked a loop around the partner and on east.
        const room: string[] = [];
        for (let x = 0; x < 12; x++) for (let y = 0; y < 6; y++) room.push(`${x},${y}`);
        const route = [
            { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 2 }, { x: 3, y: 3 },
            { x: 2, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 4 }, { x: 4, y: 4 }, { x: 5, y: 4 },
            { x: 6, y: 4 }, { x: 7, y: 4 }, { x: 8, y: 4 }, { x: 9, y: 4 },
        ];
        // In reach: (2,1) at index 1, (3,1) 2, (3,2) 3, (3,3) 4 and (2,3) 5.
        const { partner, context } = leashed(room, { x: 10, y: 4 }, { x: 2, y: 2 }, route);
        expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: { x: 2, y: 3 } });
    });

    it('leaves a partner that still has him in view to the old rule', () => {
        // Open room, three tiles off: the diagonal toward him, not his route.
        const room: string[] = [];
        for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) room.push(`${x},${y}`);
        const route = [{ x: 1, y: 4 }, { x: 1, y: 5 }, { x: 2, y: 5 }, { x: 3, y: 5 }];
        const { partner, context } = leashed(room, { x: 4, y: 5 }, { x: 1, y: 2 }, route);
        expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: { x: 2, y: 3 } });
    });

    // Two rooms and a winding corridor (#6135, "out of sight"): the only
    // way from the partner (P) to the leader (L) leaves room A by its WEST
    // door, while he stands east. Every tile of room A is cheaper by A*'s
    // estimate than the real way, so `findPath` spends its 200 nodes there.
    const twoRooms = [
        '####################################',
        '#............#######.........#######',
        '#.##########.........#######.#######',
        '#.##########################.#######',
        '#.##.............#####.......#######',
        '#.##.............#####.#############',
        '#.##.............#####.##.........##',
        '#.##.............#####.##.........##',
        '#.##.............#####.##.........##',
        '#.##.............#####.##.........##',
        '#........P.......#####.....L......##',
        '####.............########.........##',
        '####.............########.........##',
        '####.............########.........##',
        '####.............########.........##',
        '####.............###################',
        '####################################',
    ];
    const twoRoomsFloor = floorOf(twoRooms);
    const twoRoomsWall = (pos: GridPosition) => (twoRooms[pos.y]?.[pos.x] ?? '#') === '#';
    const partnerStart = { x: 9, y: 10 };
    const leaderSpot = { x: 27, y: 10 };

    it('the two-room board is past findPath\'s 200-node cap, and in reach of a floor-sized search', () => {
        const open = (pos: GridPosition) => !twoRoomsWall(pos);
        expect(DungeonPathfinder.findPath(partnerStart, leaderSpot, open, twoRoomsWall)).toEqual([]);
        const far = DungeonPathfinder.findPathBySteps(
            partnerStart,
            leaderSpot,
            (from, to) => open(to) && movementCornersClear(from, to, twoRoomsWall),
            BALANCE.allyLeashSearchNodes,
        );
        expect(far.length).toBeGreaterThan(40);
    });

    for (const id of ['ally', 'escort-m1']) {
        describe(`a ${id} two rooms and a winding corridor away, off his route`, () => {
            function lost() {
                const leader = makeEntity('player', leaderSpot, { isPlayer: true });
                const ally = makeEntity(id, partnerStart, { isAlly: true });
                const made = makeContext([leader, ally], twoRoomsFloor);
                (made.context as { leaderRoute?: () => readonly GridPosition[] }).leaderRoute = () => [];
                return { leader, ally, ...made };
            }

            it('steps toward the west door, away from the wall that points at him', () => {
                const { ally, context } = lost();
                const action = EnemyAI.decide(ally, context);
                expect(action.type).toBe('move');
                expect(action.targetPosition!.x).toBeLessThan(partnerStart.x);
            });

            it('walks all the way back to him', () => {
                const { leader, ally, context, grid } = lost();
                for (let turn = 0; turn < 80 && chebyshev(ally.position, leader.position) > 1; turn++) {
                    const action = EnemyAI.decide(ally, context);
                    if (action.type === 'move') grid.moveEntity(ally, { ...ally.position }, action.targetPosition!);
                }
                expect(chebyshev(ally.position, leader.position)).toBe(1);
            });
        });
    }

    it('picks the step findPath picked wherever findPath still answers', () => {
        // Every tile more than `allyLeashTiles` from him (so lost however
        // far it sees), with no route: the leash must take the same first
        // step the 200-node `findPath` took before the floor-sized search
        // was added behind it (#6135).
        let compared = 0;
        for (const [rows, leaderAt] of [
            [twoRooms, leaderSpot],
            [twoRooms, { x: 22, y: 6 }],
            [twoRooms, { x: 10, y: 1 }],
        ] as const) {
            const wall = (pos: GridPosition) => (rows[pos.y]?.[pos.x] ?? '#') === '#';
            rows.forEach((row, y) =>
                [...row].forEach((_, x) => {
                    const from = { x, y };
                    if (wall(from) || chebyshev(from, leaderAt) <= BALANCE.allyLeashTiles) return;
                    const before = DungeonPathfinder.getNextStep(from, leaderAt, pos => !wall(pos), wall);
                    if (!before) return;
                    const { partner, context } = leashed(floorOf(rows), leaderAt, from, []);
                    expect(EnemyAI.decide(partner, context), `from ${x},${y}`).toMatchObject({
                        type: 'move',
                        targetPosition: before,
                    });
                    compared++;
                }),
            );
        }
        expect(compared).toBeGreaterThan(100);
    });

    it('does not move a partner told to wait there', () => {
        const route = leaderWalk.slice(0, 18);
        const { partner, context } = leashed(spurBoard, { x: 14, y: 6 }, { x: 13, y: 2 }, route);
        (context as { getAllyTactic?: () => string }).getAllyTactic = () => 'wait-there';
        expect(EnemyAI.decide(partner, context).type).toBe('wait');
    });
});
