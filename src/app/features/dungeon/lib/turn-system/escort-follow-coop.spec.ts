import { vi } from 'vitest';

// TurnEngine pulls in EventBus, which wraps a Phaser EventEmitter; the real
// bundle cannot boot under jsdom, so the package comes from the ONE shared
// factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { DEFAULT_ALLY_TACTIC } from './ally-tactics';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { EscortFollowTargets } from './escort-follow-target';
import { RemotePeerEntity } from './remote-peer-entity';
import { TurnEngine } from './turn-engine';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Co-op: a shared mission escort follows a teammate, not only the host's
 * leader (owner 2026-12-09, found while planning #6135).
 *
 * Only the floor host simulates an escort (a puppet replays `escortMoved`),
 * and it used to take the HOST's leader as its leader, so on a guest's
 * screen it ignored them and walked off. Decided: it follows the living
 * teammate nearest by path (the host's leader or a peer's mirror), keeps
 * that teammate until they faint, leave the floor or leave its sight, and
 * gives ties and an unreachable party to the host's leader
 * (`EscortFollowTargets`, answered through `followTargetFor`).
 *
 * The first half drives `EnemyAI.decide` over a context whose
 * `followTargetFor` is a real `EscortFollowTargets`, as the host engine's
 * is. The second half asks a real `TurnEngine` when it answers at all: on
 * the co-op host in round mode, for an escort, with a teammate's mirror on
 * the floor, and never on a solo floor, a puppet or for a partner.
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
const makeHost = (pos: GridPosition) => makeEntity('player', pos, { isPlayer: true });
const makeGuest = (pos: GridPosition, peerId = 'guest') => new RemotePeerEntity(peerId, 'Pikachu', 5, { ...pos });

/** Walkable keys from ASCII rows (`#` is a wall, anything else floor). */
function floorOf(rows: string[]): Set<string> {
    const keys = new Set<string>();
    rows.forEach((row, y) => [...row].forEach((ch, x) => ch !== '#' && keys.add(`${x},${y}`)));
    return keys;
}

const key = (p: GridPosition) => `${p.x},${p.y}`;

/**
 * A room with two ways out: a long corridor east to the host (17 steps),
 * and a door south round a corner to the guest (9 steps), out of the
 * escort's line of sight.
 * ```
 * y0  ########################
 * y1  #.....##################
 * y2  #....E...............H##    E escort (5,2), H host (21,2)
 * y3  #.....##################
 * y4  #.....##################
 * y5  ###.####################
 * y6  ###.####################
 * y7  ###....G################    G guest (7,7)
 * y8  ########################
 * ```
 */
const BOARD = floorOf([
    '########################',
    '#.....##################',
    '#.....................##',
    '#.....##################',
    '#.....##################',
    '###.####################',
    '###.####################',
    '###.....################',
    '########################',
]);
const ESCORT_AT = { x: 5, y: 2 };
const HOST_AT = { x: 21, y: 2 };
const GUEST_AT = { x: 7, y: 7 };

/**
 * The host engine's context as far as an escort's decision reads it: a real
 * grid, the host's leader as `player`, and `followTargetFor` answered by a
 * real `EscortFollowTargets` over the mirrors on the grid. `coop: false` is
 * a solo floor, where the engine leaves `followTargetFor` undefined.
 */
function makeContext(entities: DungeonEntity[], walkable: Set<string>, opts: { coop?: boolean } = {}) {
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const isWalkable = (pos: GridPosition) => walkable.has(key(pos));
    const host = entities.find(e => e.id === 'player')!;
    const targets = new EscortFollowTargets(EnemyAI);
    const picks: string[] = [];
    const context = {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => (id === 'player' ? host : grid.getById(id)),
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
        getAllyTactic: () => DEFAULT_ALLY_TACTIC,
        // Round mode: the host's route is kept, the tile he left is not.
        leaderRoute: (): readonly GridPosition[] => [],
        leaderVacatedTile: (): GridPosition | null => null,
    } as unknown as TurnEngineContext;
    if (opts.coop !== false) {
        context.followTargetFor = (entity: DungeonEntity) => {
            if (!entity.id.startsWith('escort-')) return undefined;
            const mates = grid.getAllAllies().filter(a => a.isRemotePeer);
            if (mates.length === 0) return undefined;
            const pick = targets.targetFor(entity, context, host, mates);
            picks.push(pick.id);
            return pick;
        };
    }
    return { context, grid, picks };
}

function commit(entity: DungeonEntity, action: EntityAction, grid: EntityGrid): void {
    if (action.type === 'move' && action.targetPosition) {
        grid.moveEntity(entity, { ...entity.position }, action.targetPosition);
    }
}

/** Decide and commit up to `turns` times, stopping once beside `target`. */
function walkTo(
    escort: DungeonEntity,
    target: DungeonEntity,
    context: TurnEngineContext,
    grid: EntityGrid,
    turns: number,
): string[] {
    const path: string[] = [];
    for (let i = 0; i < turns && chebyshev(escort.position, target.position) > 1; i++) {
        const action = EnemyAI.decide(escort, context);
        expect(action.type).toBe('move');
        commit(escort, action, grid);
        path.push(key(escort.position));
    }
    return path;
}

describe('escort follow (co-op) — the nearest teammate by path', () => {
    it('walks to the guest round the corner, not after the host down the corridor', () => {
        const host = makeHost(HOST_AT);
        const guest = makeGuest(GUEST_AT);
        const escort = makeEscort(ESCORT_AT);
        const { context, grid, picks } = makeContext([host, guest, escort], BOARD);

        const path = walkTo(escort, guest, context, grid, 12);
        expect(chebyshev(escort.position, guest.position)).toBe(1);
        // Down through the room's south door, never into the east corridor.
        expect(path).toContain('3,5');
        expect(path.every(tile => Number(tile.split(',')[0]) <= 7)).toBe(true);
        expect(new Set(picks)).toEqual(new Set([guest.id]));
    });

    it('stays with the guest it follows when the host comes nearer while the guest is in sight', () => {
        // An open room: the guest three tiles off and in view, the host beside the escort.
        const open = floorOf(['#########', '#.......#', '#.......#', '#.......#', '#########']);
        const escort = makeEscort({ x: 1, y: 2 });
        const host = makeHost({ x: 7, y: 2 });
        const guest = makeGuest({ x: 4, y: 2 });
        const { context, grid, picks } = makeContext([host, guest, escort], open);

        expect(EnemyAI.decide(escort, context)).toMatchObject({ type: 'move', targetPosition: { x: 2, y: 2 } });
        commit(escort, { type: 'move', targetPosition: { x: 2, y: 2 }, direction: 'right' }, grid);

        // The host walks round to stand beside the escort, nearer than the guest.
        grid.moveEntity(host, { ...host.position }, { x: 1, y: 1 });
        // The guest steps away, still in plain view.
        grid.moveEntity(guest, { ...guest.position }, { x: 6, y: 2 });
        expect(EnemyAI.decide(escort, context)).toMatchObject({ type: 'move', targetPosition: { x: 3, y: 2 } });
        expect(new Set(picks)).toEqual(new Set([guest.id]));
    });

    it('gives a tie to the host\'s leader', () => {
        // Equal ways east and west down one corridor, both out of corridor sight.
        const line = floorOf(['###########', '#.........#', '###########']);
        const escort = makeEscort({ x: 5, y: 1 });
        const host = makeHost({ x: 9, y: 1 });
        const guest = makeGuest({ x: 1, y: 1 });
        const { context } = makeContext([host, guest, escort], line);
        expect(EnemyAI.decide(escort, context)).toMatchObject({ type: 'move', targetPosition: { x: 6, y: 1 } });
    });

    it('goes to the host when no teammate can be reached', () => {
        // The guest stands in a sealed pocket; the host is down the corridor.
        const sealed = floorOf(['############', '#.........##', '##########.#', '############']);
        const escort = makeEscort({ x: 2, y: 1 });
        const host = makeHost({ x: 9, y: 1 });
        // (10,2) touches the corridor only across a corner neither wall lets
        // anyone cut.
        const guest = makeGuest({ x: 10, y: 2 });
        const { context } = makeContext([host, guest, escort], sealed);
        expect(EnemyAI.decide(escort, context)).toMatchObject({ type: 'move', targetPosition: { x: 3, y: 1 } });
    });
});

describe('escort follow (co-op) — the guest leaves or faints', () => {
    it('goes back to the host when the guest leaves the floor', () => {
        const host = makeHost(HOST_AT);
        const guest = makeGuest(GUEST_AT);
        const escort = makeEscort(ESCORT_AT);
        const { context, grid, picks } = makeContext([host, guest, escort], BOARD);

        walkTo(escort, guest, context, grid, 12);
        expect(picks.at(-1)).toBe(guest.id);

        // The scene takes a departed teammate's mirror off the grid.
        grid.remove(guest);
        const back = walkTo(escort, host, context, grid, 40);
        expect(chebyshev(escort.position, host.position)).toBe(1);
        expect(back).toContain('3,5'); // back up through the door
        expect(back.at(-1)).toBe('20,2');
    });

    it('goes back to the host when the guest faints, though the guest stands right there', () => {
        const host = makeHost(HOST_AT);
        const guest = makeGuest(GUEST_AT);
        const escort = makeEscort(ESCORT_AT);
        const { context, grid, picks } = makeContext([host, guest, escort], BOARD);

        walkTo(escort, guest, context, grid, 12);
        // Presence carries the owner's HP onto the mirror.
        guest.stats.hp = 0;
        const before = { ...escort.position };
        const action = EnemyAI.decide(escort, context);
        expect(action.type).toBe('move');
        expect(picks.at(-1)).toBe(host.id);
        commit(escort, action, grid);
        // Heading back west along the bottom corridor to the door, toward the host.
        expect(escort.position.x).toBeLessThan(before.x);
    });

    it('picks again when the guest it follows leaves its sight, and takes the nearer host', () => {
        // The host walks over to the escort; the guest then walks off round a corner.
        const board = floorOf(['#########', '#.......#', '#.......#', '#######.#', '#######.#', '#########']);
        const escort = makeEscort({ x: 2, y: 1 });
        const host = makeHost({ x: 7, y: 2 });
        const guest = makeGuest({ x: 4, y: 1 });
        const { context, grid, picks } = makeContext([host, guest, escort], board);

        EnemyAI.decide(escort, context);
        expect(picks.at(-1)).toBe(guest.id);
        grid.moveEntity(host, { ...host.position }, { x: 1, y: 2 });
        EnemyAI.decide(escort, context);
        expect(picks.at(-1)).toBe(guest.id);
        grid.moveEntity(guest, { ...guest.position }, { x: 7, y: 4 });
        EnemyAI.decide(escort, context);
        expect(picks.at(-1)).toBe(host.id);
    });
});

describe('escort follow (co-op) — a solo floor sees no change', () => {
    it('follows the leader down the corridor with no follow target asked', () => {
        // The same board, no teammate: the engine leaves followTargetFor undefined.
        const host = makeHost(HOST_AT);
        const escort = makeEscort(ESCORT_AT);
        const solo = makeContext([host, escort], BOARD, { coop: false });
        expect(solo.context.followTargetFor).toBeUndefined();
        const first = EnemyAI.decide(escort, solo.context);
        expect(first).toMatchObject({ type: 'move', targetPosition: { x: 6, y: 2 } });

        // A co-op floor with no mirror on it decides the same step.
        const escort2 = makeEscort(ESCORT_AT);
        const coop = makeContext([makeHost(HOST_AT), escort2], BOARD);
        expect(EnemyAI.decide(escort2, coop.context)).toEqual(first);
        expect(coop.picks).toEqual([]);
    });
});

describe('escort follow (co-op) — the engine answers followTargetFor only on the co-op host', () => {
    function makeEngine(opts: { roundMode?: boolean; puppet?: boolean; mirror?: boolean } = {}) {
        const grid = new EntityGrid();
        const store = {
            currentWeather: () => null,
            allyTacticFor: () => DEFAULT_ALLY_TACTIC,
            addMessage: () => undefined,
            syncEntities: () => undefined,
            setPhase: () => undefined,
        };
        const playerAdapter = {
            id: 'player',
            speciesName: 'Pikachu',
            pokemonId: '0025',
            position: { ...HOST_AT },
            direction: 'down' as const,
            stats: createEntityStats('Pikachu', 10),
            moves: ['Tackle'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
        };
        const dataManager = {
            getTileAt: (x: number, y: number) => ({ type: BOARD.has(`${x},${y}`) ? 2 : 0 }),
        };
        const engine = new TurnEngine(
            store as never,
            grid,
            dataManager as never,
            playerAdapter as never,
            {} as never,
        );
        if (opts.roundMode !== false) engine.mpRoundMode = () => true;
        if (opts.puppet) engine.puppetEnemyPhase = () => true;
        const escort = makeEscort(ESCORT_AT);
        grid.add(escort);
        const guest = makeGuest(GUEST_AT);
        if (opts.mirror !== false) grid.add(guest);
        return { engine, escort, guest, grid };
    }

    it('names the nearer guest for an escort on the host in round mode', () => {
        const { engine, escort, guest } = makeEngine();
        expect(engine.followTargetFor(escort)).toBe(guest);
    });

    it('is undefined on a solo floor', () => {
        const { engine, escort } = makeEngine({ roundMode: false });
        expect(engine.followTargetFor(escort)).toBeUndefined();
    });

    it('is undefined on a puppet, which only replays the host\'s escort steps', () => {
        const { engine, escort } = makeEngine({ puppet: true });
        expect(engine.followTargetFor(escort)).toBeUndefined();
    });

    it('is undefined with no teammate\'s mirror on the floor', () => {
        const { engine, escort } = makeEngine({ mirror: false });
        expect(engine.followTargetFor(escort)).toBeUndefined();
    });

    it('is undefined for a partner, which follows its own leader', () => {
        const { engine, grid } = makeEngine();
        const partner = makeEntity('ally-1', { x: 2, y: 2 }, { isAlly: true });
        grid.add(partner);
        expect(engine.followTargetFor(partner)).toBeUndefined();
    });
});
