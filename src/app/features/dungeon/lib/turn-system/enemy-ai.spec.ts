import { EnemyAI } from './enemy-ai';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/** Minimal ally that follows the leader (no hostiles in sight). */
function makeAlly(iq?: number, iqGroup?: string): DungeonEntity {
    return {
        id: 'ally',
        speciesName: 'Pikachu',
        pokemonId: '025',
        position: { x: 0, y: 0 },
        direction: 'right',
        isPlayer: false,
        isAlly: true,
        moves: ['Tackle'],
        stats: {
            hp: 30,
            maxHp: 30,
            level: 5,
            types: ['Electric'],
            statStages: { atk: 10, spAtk: 10, def: 10, spDef: 10, accuracy: 10, evasion: 10, speed: 1 },
            travelSpeed: 1,
            iq,
            iqGroup,
        },
    } as unknown as DungeonEntity;
}

const leader = {
    id: 'player',
    position: { x: 2, y: 0 },
    isPlayer: true,
    isAlly: false,
    stats: { hp: 30, maxHp: 30, level: 5, types: ['Normal'] },
} as unknown as DungeonEntity;

/** Open floor + a single trap tile at (1,0), directly between ally and leader. */
function makeContext(trap = { x: 1, y: 0 }): TurnEngineContext {
    return {
        isWalkable: () => true,
        isWalkableFor: () => true,
        getEntityAt: (pos: { x: number; y: number }) =>
            pos.x === leader.position.x && pos.y === leader.position.y ? leader : undefined,
        getEntitiesById: (id: string) => (id === 'player' ? leader : undefined),
        canMoveTo: () => true,
        hasTrapAt: (pos: { x: number; y: number }) => pos.x === trap.x && pos.y === trap.y,
        isLavaAt: () => false,
    } as unknown as TurnEngineContext;
}

describe('EnemyAI — Trap Avoider ally pathing', () => {
    it('routes a Trap Avoider ally (DG, 240) around a trap on the direct path', () => {
        const action = EnemyAI.decide(makeAlly(240, 'D'), makeContext());
        expect(action.type).toBe('move');
        // It steps toward the leader but NOT onto the trap tile (1,0).
        expect(action.targetPosition).toBeDefined();
        expect(action.targetPosition).not.toEqual({ x: 1, y: 0 });
    });

    it('without the skill, the ally takes the direct step onto the trap', () => {
        const action = EnemyAI.decide(makeAlly(/* no iq */), makeContext());
        expect(action.type).toBe('move');
        expect(action.targetPosition).toEqual({ x: 1, y: 0 });
    });
});

describe('EnemyAI — Wary Fighter retreat', () => {
    it('an ally flagged waryRetreat steps directly away from the nearest foe, once', () => {
        const ally = makeAlly(180, 'E'); // Wary Fighter group EFHJ, req 180
        ally.position = { x: 5, y: 5 };
        ally.stats.waryRetreat = true;
        const foe = {
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 5, y: 4 }, // directly above the ally
            isPlayer: false,
            isAlly: false,
            stats: { hp: 20, maxHp: 20, level: 5, types: ['Normal'] },
        } as unknown as DungeonEntity;
        const ctx = {
            isWalkable: () => true,
            isWalkableFor: () => true,
            getEntityAt: (p: { x: number; y: number }) =>
                p.x === foe.position.x && p.y === foe.position.y ? foe : undefined,
            getEntitiesById: () => undefined,
            canMoveTo: () => true,
        } as unknown as TurnEngineContext;

        const action = EnemyAI.decide(ally, ctx);
        expect(action.type).toBe('move');
        expect(action.targetPosition).toEqual({ x: 5, y: 6 }); // away from (5,4)
        expect(ally.stats.waryRetreat).toBe(false); // consumed
    });
});

describe('EnemyAI — deterministic target selection', () => {
    function body(
        id: string,
        position: GridPosition,
        options: {
            enemy?: boolean;
            boss?: boolean;
            peer?: boolean;
            hp?: number;
            statuses?: EntityStatus[];
        } = {},
    ): DungeonEntity {
        const enemy = options.enemy ?? false;
        const species = options.boss ? 'Articuno' : enemy ? 'Rattata' : 'Pikachu';
        const stats = createEntityStats(species, options.boss ? 50 : 5);
        stats.hp = options.hp ?? stats.hp;
        return {
            id,
            speciesName: species,
            pokemonId: options.boss ? '0144' : enemy ? '0019' : '0025',
            position: { ...position },
            direction: 'right',
            isPlayer: !enemy && !options.peer,
            isAlly: options.peer ?? false,
            isBoss: options.boss ?? false,
            moves: ['Tackle'],
            stats,
            statuses: options.statuses ?? [],
        } as unknown as DungeonEntity;
    }

    function board(
        enemy: DungeonEntity,
        targets: DungeonEntity[],
        walls: GridPosition[] = [],
    ): TurnEngineContext {
        const wall = (p: GridPosition) => walls.some(w => w.x === p.x && w.y === p.y);
        return {
            isWalkable: (p: GridPosition) => !wall(p),
            isWalkableFor: (_entity: DungeonEntity, p: GridPosition) => !wall(p),
            getEntityAt: (p: GridPosition) =>
                [enemy, ...targets].find(e => e.position.x === p.x && e.position.y === p.y),
            getEntitiesById: (id: string) => [enemy, ...targets].find(e => e.id === id),
            canMoveTo: (_entity: DungeonEntity, p: GridPosition) =>
                !wall(p) && !targets.some(e => e.stats.hp > 0 && e.position.x === p.x && e.position.y === p.y),
        } as unknown as TurnEngineContext;
    }

    function selectedPosition(enemy: DungeonEntity): GridPosition | undefined {
        return (enemy as DungeonEntity & { lastKnownPlayerPos?: GridPosition }).lastKnownPlayerPos;
    }

    it('makes ordinary enemies and bosses choose nearest, not the last coordinate scanned', () => {
        for (const boss of [false, true]) {
            const enemy = body('enemy', { x: 5, y: 5 }, { enemy: true, boss });
            const nearerEarlierInScan = body('peer-near', { x: 3, y: 5 }, { peer: true });
            const fartherLaterInScan = body('player-far', { x: 8, y: 5 });

            EnemyAI.decide(enemy, board(enemy, [nearerEarlierInScan, fartherLaterInScan]));

            expect(selectedPosition(enemy), `boss=${boss}`).toEqual(nearerEarlierInScan.position);
        }
    });

    it('keeps scan-order ties stable without consuming randomness', () => {
        const enemy = body('boss', { x: 5, y: 5 }, { enemy: true });
        const first = body('peer-first', { x: 3, y: 5 }, { peer: true });
        const second = body('player-second', { x: 7, y: 5 });
        const context = board(enemy, [first, second]);

        for (let turn = 0; turn < 5; turn++) {
            EnemyAI.decide(enemy, context);
            expect(selectedPosition(enemy)).toEqual(first.position);
        }
    });

    it('skips dead, invisible and wall-phased bodies and selects a valid fallback', () => {
        const enemy = body('boss', { x: 5, y: 5 }, { enemy: true });
        const dead = body('dead', { x: 4, y: 4 }, { hp: 0 });
        const invisible = body('invisible', { x: 4, y: 5 }, {
            statuses: [{ type: 'invisible', turnsLeft: 3 }],
        });
        const inWall = body('in-wall', { x: 5, y: 4 });
        const valid = body('valid', { x: 7, y: 5 });

        EnemyAI.decide(enemy, board(enemy, [dead, invisible, inWall, valid], [inWall.position]));

        expect(selectedPosition(enemy)).toEqual(valid.position);
    });

    it('retargets immediately after death or board removal (disconnect/stairs)', () => {
        const enemy = body('boss', { x: 5, y: 5 }, { enemy: true });
        const targets = [
            body('peer', { x: 4, y: 5 }, { peer: true }),
            body('player', { x: 7, y: 5 }),
        ];
        const context = board(enemy, targets);

        EnemyAI.decide(enemy, context);
        expect(selectedPosition(enemy)).toEqual(targets[0].position);

        targets[0].stats.hp = 0;
        EnemyAI.decide(enemy, context);
        expect(selectedPosition(enemy)).toEqual(targets[1].position);

        targets.splice(1, 1); // peer mirror removal: disconnect or waiting on stairs
        const replacement = body('remaining-player', { x: 5, y: 7 });
        targets.push(replacement);
        EnemyAI.decide(enemy, context);
        expect(selectedPosition(enemy)).toEqual(replacement.position);
    });

    it('does not turn Taunt into an MMO-style threat or target lock', () => {
        const enemy = body('taunted-boss', { x: 5, y: 5 }, {
            enemy: true,
            statuses: [{ type: 'taunt', turnsLeft: 3 }],
        });
        const nearer = body('nearer', { x: 4, y: 5 });
        const farther = body('farther', { x: 8, y: 5 });

        EnemyAI.decide(enemy, board(enemy, [nearer, farther]));

        expect(selectedPosition(enemy)).toEqual(nearer.position);
    });

    it('waits on the nearest visible target when temporarily path-blocked', () => {
        const enemy = body('enemy', { x: 5, y: 5 }, { enemy: true });
        const target = body('player', { x: 7, y: 5 });
        const context = board(enemy, [target]);
        context.canMoveTo = () => false;

        const action = EnemyAI.decide(enemy, context);

        expect(selectedPosition(enemy)).toEqual(target.position);
        expect(action.type).toBe('wait');
    });
});

describe('wall-phased targets are invisible to the AI', () => {
    it('does not attack or camp beside a ghost embedded in a wall', () => {
        const enemy = {
            id: 'enemy-1',
            speciesName: 'Rattata',
            pokemonId: '019',
            position: { x: 2, y: 2 },
            direction: 'right',
            isPlayer: false,
            isAlly: false,
            moves: ['Tackle'],
            stats: { hp: 20, maxHp: 20, level: 5, types: ['Normal'] },
        } as unknown as DungeonEntity;
        const ghost = {
            id: 'player',
            speciesName: 'Gastly',
            position: { x: 3, y: 2 }, // adjacent — INSIDE a wall tile
            isPlayer: true,
            isAlly: false,
            stats: { hp: 30, maxHp: 30, level: 5, types: ['Ghost'] },
        } as unknown as DungeonEntity;
        const wall = (p: { x: number; y: number }) => p.x === 3 && p.y === 2;
        const ctx = {
            isWalkable: (p: { x: number; y: number }) => !wall(p),
            isWalkableFor: (_e: unknown, p: { x: number; y: number }) => !wall(p),
            getEntityAt: (p: { x: number; y: number }) =>
                p.x === ghost.position.x && p.y === ghost.position.y ? ghost : undefined,
            getEntitiesById: () => undefined,
            canMoveTo: () => true,
        } as unknown as TurnEngineContext;

        const action = EnemyAI.decide(enemy, ctx);
        expect(action.type).not.toBe('attack');
    });
});

/**
 * Fog halves the MOBS' sight (doc 17). Asserted through the AI's own
 * memory write rather than the step it takes: `lastKnownPlayerPos` is set
 * exactly when a target was seen this turn, while a pursuit step and a
 * wander step are both `type: 'move'` and tell the two apart only by luck.
 */
describe('EnemyAI — fog sight radius', () => {
    /** Open floor, leader six tiles east — inside roomSight (8), outside a
     *  fogged 4. */
    function makeSighting(weather: string | null) {
        const enemy = {
            id: 'enemy-1',
            speciesName: 'Rattata',
            pokemonId: '019',
            position: { x: 0, y: 0 },
            direction: 'right',
            isPlayer: false,
            isAlly: false,
            moves: ['Tackle'],
            stats: { hp: 20, maxHp: 20, level: 5, types: ['Normal'] },
        } as unknown as DungeonEntity;
        const target = {
            id: 'player',
            speciesName: 'Piplup',
            position: { x: 6, y: 0 },
            isPlayer: true,
            isAlly: false,
            stats: { hp: 30, maxHp: 30, level: 5, types: ['Water'] },
        } as unknown as DungeonEntity;
        const ctx = {
            isWalkable: () => true,
            isWalkableFor: () => true,
            getEntityAt: (p: { x: number; y: number }) =>
                p.x === target.position.x && p.y === target.position.y ? target : undefined,
            getEntitiesById: () => undefined,
            canMoveTo: () => true,
            getWeather: () => weather,
        } as unknown as TurnEngineContext;
        EnemyAI.decide(enemy, ctx);
        return (enemy as unknown as { lastKnownPlayerPos?: { x: number; y: number } })
            .lastKnownPlayerPos;
    }

    it('spots a leader 6 tiles away on a clear floor', () => {
        expect(makeSighting(null)).toEqual({ x: 6, y: 0 });
    });

    it('walks straight past the same leader in fog', () => {
        expect(makeSighting('fog')).toBeUndefined();
    });

    it('only fog blinds it — the other skies leave sight alone', () => {
        for (const weather of ['sunny', 'rain', 'hail', 'snow', 'cloudy', 'sandstorm']) {
            expect(makeSighting(weather)).toEqual({ x: 6, y: 0 });
        }
    });
});

describe('EnemyAI: a guard (`holdsPost`, doc 103 §2.1)', () => {
    const wild = (holdsPost: boolean) => ({
        id: 'boss-pit-mini-10', speciesName: 'Rattata', pokemonId: '0019', position: { x: 5, y: 5 }, direction: 'down',
        isPlayer: false, isAlly: false, isBoss: true, holdsPost, moves: ['Tackle'], statuses: [], stats: createEntityStats('Rattata', 13),
    }) as unknown as DungeonEntity;
    const emptyFloor = {
        isWalkable: () => true, isWalkableFor: () => true, canMoveTo: () => true,
        getEntityAt: () => undefined, getEntitiesById: () => undefined,
    } as unknown as TurnEngineContext;

    it('stays where it stands with nobody in sight, where any other foe wanders', () => {
        expect(EnemyAI.decide(wild(true), emptyFloor)).toEqual({ type: 'wait' });
        expect(EnemyAI.decide(wild(false), emptyFloor).type).toBe('move');
    });

    it('goes after somebody it saw, as any foe does', () => {
        const guard = Object.assign(wild(true), { lastKnownPlayerPos: { x: 9, y: 5 }, turnsSinceLastSeen: 1 });
        expect(EnemyAI.decide(guard, emptyFloor).type).toBe('move');
    });
});
