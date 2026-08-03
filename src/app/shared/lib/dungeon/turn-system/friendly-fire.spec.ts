import { vi, describe, expect, it } from 'vitest';
vi.mock('phaser', () => ({
    Events: {
        EventEmitter: class {
            emit(): boolean {
                return true;
            }
            on(): this {
                return this;
            }
            off(): this {
                return this;
            }
        },
    },
}));

import { TurnEngine } from './turn-engine';
import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { EnemyAI } from './enemy-ai';
import { hitsAllySide } from './move-support';
import { createEntityStats } from './entity-stats-factory';
import { setGameplayRng, resetGameplayRng } from '../rng';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

describe('hitsAllySide (move data)', () => {
    it('flags the room-wide `all` family and nothing else', () => {
        // Canon PMD: Surf/Boomburst wash over everyone in the room
        expect(hitsAllySide('Surf')).toBe(true);
        expect(hitsAllySide('Boomburst')).toBe(true);
        // Aimed enemy-target moves filter their own side out
        expect(hitsAllySide('Tackle')).toBe(false);
        expect(hitsAllySide('Ember')).toBe(false);
        // Support moves are MEANT for allies — not friendly fire
        expect(hitsAllySide('Growl')).toBe(false);
        expect(hitsAllySide('not-a-move')).toBe(false);
    });
});

function partner(over: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id: 'ally-1',
        speciesName: 'Squirtle',
        pokemonId: '0007',
        position: { x: 1, y: 1 },
        direction: 'right',
        isPlayer: false,
        isAlly: true,
        moves: ['Surf', 'Tackle'],
        stats: createEntityStats('Squirtle', 20),
        ...over,
    } as unknown as DungeonEntity;
}

const foe = {
    id: 'enemy-1',
    speciesName: 'Rattata',
    pokemonId: '0019',
    position: { x: 2, y: 1 },
    direction: 'left',
    isPlayer: false,
    isAlly: false,
    moves: ['Tackle'],
    stats: createEntityStats('Rattata', 10),
} as unknown as DungeonEntity;

const leader = {
    id: 'player',
    speciesName: 'Charmander',
    pokemonId: '0004',
    position: { x: 0, y: 1 },
    direction: 'right',
    isPlayer: true,
    isAlly: false,
    moves: ['Tackle'],
    stats: createEntityStats('Charmander', 20),
} as unknown as DungeonEntity;

/** Open floor; `present` decides who is standing on the board. */
function aiContext(present: DungeonEntity[]): TurnEngineContext {
    return {
        isWalkable: () => true,
        isWalkableFor: () => true,
        canMoveTo: () => true,
        getEntityAt: (pos: { x: number; y: number }) =>
            present.find(e => e.position.x === pos.x && e.position.y === pos.y),
        getEntitiesById: (id: string) => present.find(e => e.id === id),
        getRoomIndex: () => 1,
        addMessage: () => undefined,
        getDungeonLevel: () => 30,
        hasTrapAt: () => false,
        isLavaAt: () => false,
    } as unknown as TurnEngineContext;
}

describe('AI never volunteers friendly fire (partner Surf)', () => {
    it('an ally next to its leader picks the aimed move, not the room-wide one', () => {
        setGameplayRng(() => 0.5);
        const ally = partner();
        // Leader at (0,1), ally at (1,1), foe at (2,1): Surf would wash over
        // the leader, so it must not even be a candidate.
        const action = EnemyAI.decide(ally, aiContext([leader, ally, foe]));
        resetGameplayRng();

        expect(action.type).toBe('attack');
        expect(action.moveName).not.toBe('Surf');
        expect(action.moveName).toBe('Tackle');
    });

    it('with no teammate in the blast the same ally is free to use it', () => {
        const ally = partner();
        const results = new Set<string>();
        // Weighted pick — sample the stream so the Surf branch shows up.
        for (const roll of [0.05, 0.35, 0.65, 0.95]) {
            setGameplayRng(() => roll);
            const action = EnemyAI.decide(ally, aiContext([ally, foe]));
            if (action.moveName) results.add(action.moveName);
            resetGameplayRng();
        }
        expect(results.has('Surf')).toBe(true);
    });
});

/** Engine harness (mirrors turn-engine-regen.spec) for the private paths. */
function makeEngine() {
    const messages: string[] = [];
    const store = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal',
        addMessage: (m: string) => messages.push(m),
        syncEntities: vi.fn(),
    };
    const grid = new EntityGrid();
    const playerAdapter = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 1, y: 1 },
        direction: 'right' as const,
        stats: createEntityStats('Charmander', 20),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    // The regular attack is no longer a bespoke engine method — it is a
    // no-moveName action through the ordinary resolver (typeless Tackle),
    // which is exactly what the player path now runs. Range resolution needs
    // a walkable floor, which the stub renderer above cannot provide, so the
    // resolver gets the same minimal context regular-attack.spec.ts uses.
    const resolverCtx = {
        getEntityAt: (pos: { x: number; y: number }) => grid.getAt(pos),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: (m: string) => messages.push(m),
    } as unknown as TurnEngineContext;
    const basicAttack = async (action: { direction: string; confused?: boolean }) => {
        CombatResolver.resolve(
            playerAdapter as never,
            { type: 'attack', ...action } as never,
            resolverCtx,
        );
    };
    return { engine, grid, playerAdapter, messages, basicAttack };
}

describe('the regular attack obeys the side rule', () => {
    it('does nothing to a teammate standing in front of you', async () => {
        const { grid, messages, basicAttack } = makeEngine();
        const ally = partner({ position: { x: 2, y: 1 } });
        grid.add(ally);
        const before = ally.stats.hp;

        await basicAttack({ direction: 'right' });

        expect(ally.stats.hp).toBe(before);
        expect(messages.some(m => /nothing happened/i.test(m))).toBe(true);
    });

    it('but a CONFUSED swing does connect with them', async () => {
        const { grid, basicAttack } = makeEngine();
        const ally = partner({ position: { x: 2, y: 1 } });
        grid.add(ally);
        const before = ally.stats.hp;

        await basicAttack({ direction: 'right', confused: true });

        expect(ally.stats.hp).toBeLessThan(before);
    });

    it('still hits the opposing side normally', async () => {
        const { grid, basicAttack } = makeEngine();
        const enemy = { ...foe, position: { x: 2, y: 1 } } as DungeonEntity;
        enemy.stats = createEntityStats('Rattata', 10);
        grid.add(enemy);
        const before = enemy.stats.hp;

        await basicAttack({ direction: 'right' });

        expect(enemy.stats.hp).toBeLessThan(before);
    });
});
