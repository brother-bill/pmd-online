import { vi, afterEach, describe, expect, it } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory
// (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Blinker, the AI half (#6643, Explorers of Sky): "A non-player character
 * will move in a random direction until it cannot move further before
 * attacking" (Bulbapedia, Status condition (Mystery Dungeon)). A blinkered
 * foe or partner walks the way it faces and swings the regular attack at
 * whatever stops it, a wall included, whoever stands in sight; the turn
 * after a swing it sets off in a random open direction.
 */

function body(
    id: string,
    position: GridPosition,
    over: Partial<DungeonEntity> = {},
): DungeonEntity {
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position,
        direction: 'right',
        stats: createEntityStats('Rattata', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    };
}

const blind = { statuses: [{ type: 'blinker' as const, turnsLeft: 5 }] };

/** An open 7×7 room, (1..7, 1..7), with `walls` set solid and bodies solid. */
function board(entities: DungeonEntity[], walls: GridPosition[] = []): TurnEngineContext {
    const solid = new Set(walls.map(w => `${w.x},${w.y}`));
    const isWalkable = (p: GridPosition) =>
        p.x >= 1 && p.x <= 7 && p.y >= 1 && p.y <= 7 && !solid.has(`${p.x},${p.y}`);
    const at = (p: GridPosition) => entities.find(e => e.position.x === p.x && e.position.y === p.y);
    return {
        enemyMovePicker: 'tuned',
        getEntityAt: at,
        // The engine's rule in small: no corner cutting past a wall, no body.
        canMoveTo: (entity, p) =>
            isWalkable(p) &&
            isWalkable({ x: p.x, y: entity.position.y }) &&
            isWalkable({ x: entity.position.x, y: p.y }) &&
            (!at(p) || at(p) === entity),
        isWalkable,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: () => undefined,
        removeEntity: () => undefined,
    } as TurnEngineContext;
}

afterEach(() => resetGameplayRng());

describe('Blinker: a blinkered Pokémon walks straight and swings when stopped', () => {
    it('a foe with the leader in plain sight walks the way it faces instead', () => {
        const leader = body('player', { x: 4, y: 6 }, { isPlayer: true, isAlly: true });
        const foe = body('enemy-1', { x: 4, y: 4 }, { ...blind, direction: 'right' });
        const action = EnemyAI.decide(foe, board([leader, foe]));
        expect(action).toEqual({ type: 'move', direction: 'right', targetPosition: { x: 5, y: 4 } });
    });

    it('the same foe unblinkered goes for the leader (the control)', () => {
        const leader = body('player', { x: 4, y: 6 }, { isPlayer: true, isAlly: true });
        const foe = body('enemy-1', { x: 4, y: 4 }, { direction: 'right' });
        const action = EnemyAI.decide(foe, board([leader, foe]));
        expect(action.type === 'move' && action.direction).not.toBe('right');
    });

    it('stopped by a wall, it swings the regular attack at the wall', () => {
        const foe = body('enemy-1', { x: 7, y: 4 }, { ...blind, direction: 'right' });
        const action = EnemyAI.decide(foe, board([foe]));
        expect(action).toEqual({ type: 'attack', direction: 'right', moveName: undefined, confused: true });
    });

    it('stopped by a body, it swings at that body, a teammate included', () => {
        const mate = body('enemy-2', { x: 5, y: 4 });
        const foe = body('enemy-1', { x: 4, y: 4 }, { ...blind, direction: 'right' });
        expect(EnemyAI.decide(foe, board([mate, foe]))).toEqual({
            type: 'attack',
            direction: 'right',
            moveName: undefined,
            confused: true,
        });
    });

    it('the swing at a teammate lands: it treats allies as enemies', () => {
        setGameplayRng(() => 0.5);
        const mate = body('enemy-2', { x: 5, y: 4 });
        const foe = body('enemy-1', { x: 4, y: 4 }, { ...blind, direction: 'right' });
        const context = board([mate, foe]);
        const results = CombatResolver.resolve(foe, EnemyAI.decide(foe, context), context);
        expect(results[0].hit).toBe(true);
        expect(mate.stats.hp).toBeLessThan(mate.stats.maxHp);
    });

    it('a partner does the same: no following the leader, no orders', () => {
        const leader = body('player', { x: 2, y: 4 }, { isPlayer: true, isAlly: true });
        const partner = body('ally-1', { x: 3, y: 4 }, { ...blind, isAlly: true, direction: 'down' });
        const context = board([leader, partner]);
        expect(EnemyAI.decide(partner, context)).toEqual({
            type: 'move',
            direction: 'down',
            targetPosition: { x: 3, y: 5 },
        });
        // Facing the leader, it swings at him: it cannot tell who it is.
        partner.direction = 'left';
        expect(EnemyAI.decide(partner, context)).toEqual({
            type: 'attack',
            direction: 'left',
            moveName: undefined,
            confused: true,
        });
    });

    it('a diagonal step a wall corner blocks is a stop like any other', () => {
        const foe = body('enemy-1', { x: 4, y: 4 }, { ...blind, direction: 'down-right' });
        // (5,5) itself is open; the wall is on the corner at (5,4).
        const context = board([foe], [{ x: 5, y: 4 }]);
        expect(EnemyAI.decide(foe, context)).toEqual({
            type: 'attack',
            direction: 'down-right',
            moveName: undefined,
            confused: true,
        });
    });

    it('the turn after a swing it sets off in a random OPEN direction, one draw', () => {
        // Boxed into a corner: only left, up and up-left are open from (7,7).
        const foe = body('enemy-1', { x: 7, y: 7 }, { ...blind, direction: 'right' });
        const context = board([foe]);
        expect(EnemyAI.decide(foe, context).type).toBe('attack');
        expect(foe.blinkerSwung).toBe(true);

        let draws = 0;
        setGameplayRng(() => {
            draws++;
            return 0;
        });
        const next = EnemyAI.decide(foe, context);
        expect(draws).toBe(1);
        expect(next.type).toBe('move');
        expect(next.type === 'move' && ['left', 'up', 'up-left']).toContain(next.direction);
        expect(foe.blinkerSwung).toBeUndefined();
    });

    it('boxed in on every side, it swings again rather than wait', () => {
        const foe = body('enemy-1', { x: 4, y: 4 }, { ...blind, direction: 'right', blinkerSwung: true });
        const walls = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => ({ x: 4 + dx, y: 4 + dy })))
            .filter(p => p.x !== 4 || p.y !== 4);
        expect(EnemyAI.decide(foe, board([foe], walls))).toEqual({
            type: 'attack',
            direction: 'right',
            moveName: undefined,
            confused: true,
        });
    });

    it('a movement-only turn that is stopped waits', () => {
        const foe = body('enemy-1', { x: 7, y: 4 }, { ...blind, direction: 'right' });
        expect(EnemyAI.decide(foe, board([foe]), true)).toEqual({ type: 'wait' });
        expect(foe.blinkerSwung).toBeUndefined();
    });

    it('cured mid-walk, it forgets the swing and plays normally', () => {
        const leader = body('player', { x: 4, y: 6 }, { isPlayer: true, isAlly: true });
        const foe = body('enemy-1', { x: 4, y: 4 }, { direction: 'right', blinkerSwung: true });
        const action = EnemyAI.decide(foe, board([leader, foe]));
        expect(foe.blinkerSwung).toBeUndefined();
        expect(action.type === 'move' && action.direction).not.toBe('right');
    });
});
