import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { repeatLockoutBlocksMove } from './status-engine';
import { getMoveMechanics } from '../../../../shared/lib/pokemon-data';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, DungeonEntitySnapshot, EntityAction } from './entity-types';
import type { HostStrikeRequest, HostStrikeTicket } from './turn-engine';

/**
 * Blood Moon and Gigaton Hammer (doc 83 §3.8, #7114): the user may not use
 * either twice running unless that use failed. Every use here is a real
 * strike (`executeAttackStrike` through the resolver, on a pinned RNG), so
 * what is fenced is the record the strike leaves and the one gate that
 * reads it: the slot the HUD is handed, the leader's cast, and the
 * `canEntityUseMove` every AI asks.
 *
 * Decided in §3.8: the regular attack does not free it (it is not a move,
 * and `lastMoveUsed` never records it), another move does, a failed use
 * does, and so do the stairs.
 */

const FOE_HP = 5000;

function body(id: string, isPlayer: boolean, species: string, pokemonId: string, moves: string[]): DungeonEntity {
    return {
        id, isPlayer, isAlly: false, speciesName: species, pokemonId,
        position: { x: isPlayer ? 1 : 2, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: createEntityStats(species, 50),
        moves,
        statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        getAttackHitDelayMs: () => 0,
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

function harness() {
    const lines: string[] = [];
    const player = body('player', true, 'Tinkaton', '0959', ['Gigaton Hammer', 'Blood Moon', 'Tackle']);
    const enemy = body('enemy-0', false, 'Snorlax', '0143', ['Tackle']);
    enemy.stats.maxHp = FOE_HP;
    enemy.stats.hp = FOE_HP;
    const grid = new EntityGrid();
    grid.add(player);
    grid.add(enemy);
    const store = {
        inventory: () => [], currentWeather: () => null, turnNumber: () => 1, belly: () => 100,
        phase: () => 'player', addMessage: pushLog(lines), addDamageTrace: vi.fn(),
        syncEntities: vi.fn(), setEndReason: vi.fn(), endDungeon: vi.fn(),
        allyTacticFor: () => 'normal' as const,
    };
    const engine = new TurnEngine(store as never, grid, {} as never, player as never, { getTileStateAt: () => undefined } as never);
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([enemy]);
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        executeAttackStrike(action: EntityAction, deductPp: boolean): Promise<void>;
        snapshotEntities(): DungeonEntitySnapshot[];
        clearFloorScopedPartyState(): void;
        executeHostStrike(
            action: EntityAction,
            send: (strike: HostStrikeRequest) => HostStrikeTicket | null,
        ): Promise<boolean>;
    };
    internal.ppTracker.initEntity(player.id, player.moves);
    internal.ppTracker.initEntity(enemy.id, enemy.moves);

    const strike = async (moveName?: string) => {
        const pending = internal.executeAttackStrike(
            { type: 'attack', direction: 'right', ...(moveName ? { moveName } : {}) },
            true,
        );
        await vi.runAllTimersAsync();
        await pending;
    };
    const slot = (name: string) =>
        internal.snapshotEntities().find(s => s.id === 'player')?.moveSlots?.find(s => s.name === name);
    const pp = (name: string) =>
        internal.ppTracker.getMoveSlotsForEntity(player.id)?.find(s => s.name === name)?.currentPp;
    return { engine, player, enemy, internal, lines, strike, slot, pp };
}

describe('Blood Moon and Gigaton Hammer: never twice in a row', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0.5);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('carry the flag from the dex, and no other move the game uses does', () => {
        expect(getMoveMechanics('Gigaton Hammer').repeatLockout).toBe(true);
        expect(getMoveMechanics('Blood Moon').repeatLockout).toBe(true);
        for (const name of ['Tackle', 'Hyper Beam', 'Solar Beam', 'Outrage']) {
            expect(getMoveMechanics(name).repeatLockout, name).toBe(false);
        }
    });

    it('the slot is grayed and the cast refused on the turn after a use that landed', async () => {
        const h = harness();
        expect(h.slot('Gigaton Hammer')?.lockedBy).toBeUndefined();

        await h.strike('Gigaton Hammer');
        expect(h.enemy.stats.hp).toBeLessThan(FOE_HP);
        expect(h.player.stats.lastMoveFailed).toBeUndefined();

        expect(h.slot('Gigaton Hammer')?.lockedBy).toBe('repeatLockout');
        expect(h.slot('Blood Moon')?.lockedBy).toBeUndefined();
        expect(h.slot('Tackle')?.lockedBy).toBeUndefined();
        expect(h.engine.moveLockReason(h.player, 'Gigaton Hammer')).toBe('repeatLockout');
        expect(h.engine.canEntityUseMove('player', 'Gigaton Hammer')).toBe(false);
        expect(h.engine.canEntityUseMove('player', 'Blood Moon')).toBe(true);

        // The cast itself: refused by name, no damage, no PP.
        const hp = h.enemy.stats.hp;
        const pp = h.pp('Gigaton Hammer');
        await h.strike('Gigaton Hammer');
        expect(h.enemy.stats.hp).toBe(hp);
        expect(h.pp('Gigaton Hammer')).toBe(pp);
        expect(h.lines.at(-1)).toContain('twice in a row');
    });

    it('another move frees it', async () => {
        const h = harness();
        await h.strike('Gigaton Hammer');
        await h.strike('Tackle');
        expect(h.slot('Gigaton Hammer')?.lockedBy).toBeUndefined();
        expect(h.engine.canEntityUseMove('player', 'Gigaton Hammer')).toBe(true);

        // And the other lockout move counts as another move.
        await h.strike('Gigaton Hammer');
        await h.strike('Blood Moon');
        expect(h.engine.canEntityUseMove('player', 'Gigaton Hammer')).toBe(true);
        expect(h.engine.canEntityUseMove('player', 'Blood Moon')).toBe(false);
    });

    it('the regular attack does not free it (it is not a move)', async () => {
        const h = harness();
        await h.strike('Gigaton Hammer');
        await h.strike();
        expect(h.slot('Gigaton Hammer')?.lockedBy).toBe('repeatLockout');
        expect(h.engine.canEntityUseMove('player', 'Gigaton Hammer')).toBe(false);
    });

    it('a use that failed leaves it open: a Blood Moon that missed', async () => {
        const h = harness();
        // Accuracy at the floor: nothing lands on a 0.5 draw.
        h.player.stats.statStages.accuracy = 0;
        await h.strike('Blood Moon');
        expect(h.enemy.stats.hp).toBe(FOE_HP);
        expect(h.player.stats.lastMoveFailed).toBe(true);
        expect(h.slot('Blood Moon')?.lockedBy).toBeUndefined();
        expect(h.engine.canEntityUseMove('player', 'Blood Moon')).toBe(true);
    });

    it('the stairs free it, and keep any other last move', async () => {
        const h = harness();
        await h.strike('Gigaton Hammer');
        h.internal.clearFloorScopedPartyState();
        expect(h.player.stats.lastMoveUsed).toBeUndefined();
        expect(h.engine.canEntityUseMove('player', 'Gigaton Hammer')).toBe(true);

        await h.strike('Tackle');
        h.internal.clearFloorScopedPartyState();
        expect(h.player.stats.lastMoveUsed).toBe('Tackle');
    });

    it('a leader switch on the same floor does not free it', async () => {
        const h = harness();
        await h.strike('Gigaton Hammer');
        h.engine.continueFloor();
        h.internal.clearFloorScopedPartyState();
        expect(h.engine.canEntityUseMove('player', 'Gigaton Hammer')).toBe(false);
    });

    it('on a shared floor the owner records its own cast, so its own gate shuts the next one', async () => {
        const h = harness();
        const sent: HostStrikeRequest[] = [];
        const send = (strike: HostStrikeRequest): HostStrikeTicket => {
            sent.push(strike);
            return { settled: Promise.resolve(true), swungTo: () => undefined };
        };
        const hammer: EntityAction = { type: 'attack', moveName: 'Gigaton Hammer', direction: 'right' };

        expect(await h.internal.executeHostStrike(hammer, send)).toBe(true);
        expect(sent).toHaveLength(1);
        expect(h.player.stats.lastMoveUsed).toBe('Gigaton Hammer');
        expect(h.slot('Gigaton Hammer')?.lockedBy).toBe('repeatLockout');

        // The next one never reaches the wire.
        expect(await h.internal.executeHostStrike(hammer, send)).toBe(false);
        expect(sent).toHaveLength(1);
        expect(h.lines.at(-1)).toContain('twice in a row');
    });

    it('binds any body through the one gate: a foe is read the same way', () => {
        const foe = body('enemy-1', false, 'Ursaluna-Bloodmoon', '0901', ['Blood Moon']);
        expect(repeatLockoutBlocksMove(foe, 'Blood Moon')).toBe(false);
        foe.stats.lastMoveUsed = 'Blood Moon';
        expect(repeatLockoutBlocksMove(foe, 'Blood Moon')).toBe(true);
        foe.stats.lastMoveFailed = true;
        expect(repeatLockoutBlocksMove(foe, 'Blood Moon')).toBe(false);
        // Torment's record, without Torment, shuts nothing else.
        foe.stats.lastMoveUsed = 'Tackle';
        foe.stats.lastMoveFailed = undefined;
        expect(repeatLockoutBlocksMove(foe, 'Tackle')).toBe(false);
    });
});
