import { vi, describe, expect, it } from 'vitest';
vi.mock('phaser', () => ({
    Events: { EventEmitter: class { emit() { return true; } on() { return this; } off() { return this; } } },
}));
import { CombatResolver } from './combat-resolver';
import { setGameplayRng, resetGameplayRng } from '../rng';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

function makeEntity(over: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>): DungeonEntity {
    return {
        pokemonId: '0000', position: { x: 1, y: 1 }, direction: 'right',
        stats: createEntityStats(over.speciesName, 5), moves: ['Tackle'],
        isPlayer: false, isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(), destroy: () => undefined, ...over,
    };
}
function ctx(entities: DungeonEntity[]): TurnEngineContext {
    return {
        getEntityAt: (pos: { x: number; y: number }) => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true, isWalkable: () => true,
        getTurnNumber: () => 1, getPhase: () => 'enemy',
        addMessage: () => undefined,
    } as unknown as TurnEngineContext;
}

describe('regular attack (no moveName) parity', () => {
    it('basic attack equals cast Tackle even when moves[0] is stronger', () => {
        const results: Record<string, number> = {};
        for (const [label, action] of [
            ['basic', { type: 'attack' as const, direction: 'right' as const }],
            ['move', { type: 'attack' as const, direction: 'right' as const, moveName: 'Tackle' }],
        ] as const) {
            setGameplayRng(() => 0.5);
            const shinx = makeEntity({ id: 'p', speciesName: 'Shinx', isPlayer: true, moves: ['Spark', 'Tackle'] });
            const zubat = makeEntity({ id: 'e', speciesName: 'Zubat', position: { x: 2, y: 1 } });
            const r = CombatResolver.resolve(shinx, action, ctx([shinx, zubat]));
            results[label] = r[0]?.damage ?? -1;
            resetGameplayRng();
        }
        console.info('PARITY RESULT:', results);
        expect(results['basic']).toBe(results['move']);
    });
});
