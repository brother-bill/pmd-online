import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { PMDAnimationDriver } from '../dungeon-player/pmd-animation-driver';
import { EntityGrid } from './entity-grid';
import { createEntityStats, createKecleonStats } from './entity-stats-factory';
import { captureEnemyCarry, EnemySpawner } from './enemy-spawner';
import { isReplicatedEnemyId, type DungeonEntity } from './entity-types';

/**
 * Leader faint (doc 03 §4, revised 2026-07-28): the leader going down ENDS
 * the run — the classic PMD rule. It used to promote the next living ally
 * ("Bulbasaur took the lead!"), which both broke the rule and dragged the
 * floor through a full turn-system rebuild.
 */
function makeEngine(opts: { mpSpectator?: boolean } = {}) {
    const messages: string[] = [];
    const endReason: string[] = [];
    let active = true;
    const store = {
        belly: () => 100,
        depleteBelly: () => undefined,
        tickWeather: () => null,
        turnNumber: () => 1,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        dungeonActive: () => active,
        addMessage: (m: string) => messages.push(m),
        syncEntities: () => undefined,
        setPhase: () => undefined,
        setEndReason: (r: string) => endReason.push(r),
        endDungeon: () => (active = false),
    };
    const grid = new EntityGrid();
    const playerStats = createEntityStats('Pikachu', 10);
    playerStats.hp = 0;
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: playerStats,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        lockInput: () => undefined,
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    if (opts.mpSpectator) engine.mpSpectatorDown = () => true;
    const down = () =>
        (engine as never as { handlePlayerDown(): Promise<boolean> }).handlePlayerDown();
    return { engine, grid, playerAdapter, messages, endReason, down, isActive: () => active };
}

function makeAlly(id = 'ally-1'): DungeonEntity {
    const stats = createEntityStats('Bulbasaur', 10);
    return {
        id,
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x: 2, y: 2 },
        direction: 'down',
        stats,
        moves: ['Vine Whip'],
        isPlayer: false,
        isAlly: true,
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: async () => undefined,
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

describe('leader faint ends the run (single player)', () => {
    it('does NOT promote a surviving partner', async () => {
        const { grid, playerAdapter, messages, down } = makeEngine();
        grid.add(makeAlly());

        const survived = await down();

        expect(survived).toBe(false);
        // The partner must still be Bulbasaur, and the player must still be
        // Pikachu — no body-swap
        expect(playerAdapter.speciesName).toBe('Pikachu');
        expect(messages.join(' ')).not.toMatch(/took the lead/i);
    });

    it('ends the run with a defeat reason even with allies alive', async () => {
        const { grid, endReason, down, isActive } = makeEngine();
        grid.add(makeAlly());
        grid.add(makeAlly('ally-2'));

        await down();

        expect(endReason).toEqual(['defeat']);
        expect(isActive()).toBe(false);
    });

    it('ends the run with no allies at all', async () => {
        const { endReason, down } = makeEngine();
        expect(await down()).toBe(false);
        expect(endReason).toEqual(['defeat']);
    });
});

describe('multiplayer keeps the spectator-down flow', () => {
    it('goes DOWN, not out, while teammates stand', async () => {
        const { endReason, messages, down, isActive } = makeEngine({ mpSpectator: true });

        expect(await down()).toBe(true);
        expect(endReason).toEqual([]);
        expect(isActive()).toBe(true);
        expect(messages.join(' ')).toMatch(/Reviver Seed/i);
    });

    it('still never promotes a teammate mirror into our body', async () => {
        const { grid, playerAdapter, down } = makeEngine({ mpSpectator: true });
        const mirror = makeAlly('peer-abc');
        (mirror as unknown as { isRemotePeer: boolean }).isRemotePeer = true;
        grid.add(mirror);

        await down();

        expect(playerAdapter.speciesName).toBe('Pikachu');
        expect(playerAdapter.pokemonId).toBe('0025');
    });
});

/**
 * The floor must survive a mid-run turn-system rebuild. Re-running the
 * spawner put every enemy back at full HP on its original tile — the
 * "the floor reset when my leader died" report.
 */
describe('enemy carry across a mid-run rebuild', () => {
    function enemy(id: string, hp: number, pos: { x: number; y: number }): DungeonEntity {
        const stats = createEntityStats('Starmie', 16);
        stats.hp = hp;
        return {
            id,
            speciesName: 'Starmie',
            pokemonId: '0121',
            position: pos,
            direction: 'left',
            stats,
            moves: ['Water Gun'],
            isShiny: true,
        } as unknown as DungeonEntity;
    }

    it('captures the live state, not the spawn state', () => {
        const carry = captureEnemyCarry([enemy('enemy-0', 7, { x: 9, y: 4 })]);
        expect(carry).toHaveLength(1);
        expect(carry[0]).toMatchObject({
            id: 'enemy-0',
            species: 'Starmie',
            hp: 7,
            position: { x: 9, y: 4 },
            direction: 'left',
            shiny: true,
        });
    });

    it('drops enemies that are already dead', () => {
        const carry = captureEnemyCarry([
            enemy('enemy-0', 7, { x: 9, y: 4 }),
            enemy('enemy-1', 0, { x: 3, y: 3 }),
        ]);
        expect(carry.map(c => c.id)).toEqual(['enemy-0']);
    });

    it('deep-copies position and moves so later mutation cannot leak in', () => {
        const live = enemy('enemy-0', 7, { x: 9, y: 4 });
        const carry = captureEnemyCarry([live]);
        live.position.x = 99;
        live.moves.push('Surf');
        expect(carry[0].position.x).toBe(9);
        expect(carry[0].moves).toEqual(['Water Gun']);
    });
});


describe('shopkeeper rebuild state', () => {
    afterEach(() => vi.restoreAllMocks());
    it.each([true, false])('preserves passive=%s and the wounded combat profile', async isPassive => {
        const keeper = {
            id: 'kecleon-shopkeeper', speciesName: 'Kecleon', pokemonId: '0352',
            stats: { ...createKecleonStats(), hp: 123 }, position: { x: 2, y: 1 },
            direction: 'left', moves: ['Slash'], isPassive,
        } as DungeonEntity;
        // Stub rendering only; exercise the real capture, respawn and grid insertion.
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({
            sprite: {}, shadow: {},
        } as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        const carry = captureEnemyCarry([keeper]);
        expect(carry[0].isPassive).toBe(isPassive);
        const restored = await EnemySpawner.respawnCarried(
            {} as never, new EntityGrid(),
            { loadPokemon: async () => ({}) } as never, carry,
        );
        expect(restored[0].isPassive).toBe(isPassive);
        expect(restored[0].stats).toMatchObject({
            level: 90, hp: 123, maxHp: 330, atk: 255, def: 255, travelSpeed: 2,
        });
    });

    it('reports player damage to the keeper and posse through multiplayer authority', () => {
        expect(isReplicatedEnemyId('kecleon-shopkeeper')).toBe(true);
        expect(isReplicatedEnemyId('kecleon-thief-hunter-0-10')).toBe(true);
        expect(isReplicatedEnemyId('ally-kecleon')).toBe(false);
    });
});
