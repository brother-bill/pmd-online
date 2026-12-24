import { vi, describe, expect, it, afterEach } from 'vitest';
// EventBus wraps a Phaser EventEmitter (friendly-fire.spec.ts says why the
// shared factory, never an inline stub).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { EnemyAI } from './enemy-ai';
import { createEntityStats } from './entity-stats-factory';
import { setGameplayRng, resetGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { specRooms } from '../../../../../testing/spec-rooms';

/**
 * `DungeonEntity.spares` (doc 68 §2.4, #6489): Nib, Team Rascal's Shuppet,
 * never attacks the Partner. The target search walks past a spared body,
 * and no move that would catch one is fired.
 */

function body(over: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'position'>): DungeonEntity {
    return {
        speciesName: 'Pikachu',
        pokemonId: '0025',
        direction: 'down',
        isPlayer: false,
        isAlly: false,
        moves: ['Tackle'],
        stats: createEntityStats('Pikachu', 20),
        ...over,
    } as unknown as DungeonEntity;
}

/** Open floor; `present` decides who is standing on the board. */
function aiContext(present: DungeonEntity[]): TurnEngineContext {
    return {
        isWalkable: () => true,
        isWalkableFor: () => true,
        canMoveTo: () => true,
        getEntityAt: (pos: { x: number; y: number }) => present.find(e => e.position.x === pos.x && e.position.y === pos.y),
        getEntitiesById: (id: string) => present.find(e => e.id === id),
        getRoomIndex: specRooms(1),
        addMessage: () => undefined,
        getDungeonLevel: () => 30,
        hasTrapAt: () => false,
        isLavaAt: () => false,
    } as unknown as TurnEngineContext;
}

// The Partner west of Nib and the leader east, both beside it: the scan
// meets the west one first, so without the rule the Partner is the target.
const partner = (): DungeonEntity => body({ id: 'ally-1', position: { x: 1, y: 1 }, isAlly: true, speciesName: 'Squirtle', stats: createEntityStats('Squirtle', 20) });
const leader = (): DungeonEntity => body({ id: 'player', position: { x: 3, y: 1 }, isPlayer: true, speciesName: 'Charmander', stats: createEntityStats('Charmander', 20) });
const nib = (spares?: ReadonlySet<string>): DungeonEntity =>
    body({ id: 'boss-2', position: { x: 2, y: 1 }, speciesName: 'Shuppet', stats: createEntityStats('Shuppet', 20), ...(spares ? { spares } : {}) });

afterEach(() => resetGameplayRng());

describe('a body it spares is never its target', () => {
    it('without the rule, the nearer Partner is the one it swings at', () => {
        setGameplayRng(() => 0.5);
        const action = EnemyAI.decide(nib(), aiContext([partner(), leader(), nib()]));
        expect(action.type).toBe('attack');
        expect(action.direction).toBe('left');
    });

    it('sparing the Partner, it turns on the leader instead', () => {
        for (const roll of [0.05, 0.35, 0.65, 0.95]) {
            setGameplayRng(() => roll);
            const self = nib(new Set(['ally-1']));
            const action = EnemyAI.decide(self, aiContext([partner(), leader(), self]));
            expect(action.direction, `roll ${roll}`).toBe('right');
        }
    });

    it('with only the Partner in sight, it attacks nobody', () => {
        for (const roll of [0.05, 0.5, 0.95]) {
            setGameplayRng(() => roll);
            const self = nib(new Set(['ally-1']));
            const action = EnemyAI.decide(self, aiContext([partner(), self]));
            expect(action.type, `roll ${roll}`).not.toBe('attack');
        }
    });
});

describe('a move that would catch a spared body is not fired', () => {
    // Discharge hits every foe around the user: the leader AND the Partner.
    const discharger = (spares?: ReadonlySet<string>): DungeonEntity =>
        body({ id: 'boss-2', position: { x: 2, y: 1 }, moves: ['Discharge'], isBoss: true, ...(spares ? { spares } : {}) });

    it('sparing the Partner, it never casts Discharge beside them', () => {
        for (const roll of [0.05, 0.25, 0.5, 0.75, 0.95]) {
            setGameplayRng(() => roll);
            const self = discharger(new Set(['ally-1']));
            const action = EnemyAI.decide(self, aiContext([partner(), leader(), self]));
            expect(action.moveName, `roll ${roll}`).not.toBe('Discharge');
        }
    });

    it('without the rule, the same body does cast it', () => {
        const picked = new Set<string | undefined>();
        for (const roll of [0.05, 0.25, 0.5, 0.75, 0.95]) {
            setGameplayRng(() => roll);
            const self = discharger();
            picked.add(EnemyAI.decide(self, aiContext([partner(), leader(), self])).moveName);
        }
        expect(picked.has('Discharge')).toBe(true);
    });
});
