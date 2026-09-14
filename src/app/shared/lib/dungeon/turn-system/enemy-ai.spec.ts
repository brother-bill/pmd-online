import { EnemyAI } from './enemy-ai';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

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
