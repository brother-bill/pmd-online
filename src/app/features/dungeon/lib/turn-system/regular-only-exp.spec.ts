import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { xpForLevel, xpYield } from '../../../../shared/lib/xp-engine/xp-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Half EXP for a foe felled by regular attacks alone (owner 2026-12-07).
 *
 * Every strike here is a real one: `executeAttackStrike` through the
 * resolver, on a pinned RNG, so what is fenced is the ledger the engine
 * keeps from the strikes it actually resolved, not a flag a test set.
 * A thrown item and a trap are the damage the ledger is never told of
 * (`item-use-handler` takes the HP and calls `defeatEntity`, a trap or a
 * tick takes the HP and nothing else), which is exactly how they reach it.
 */

const LEADER_LEVEL = 50;
/** Near the leader's: far below it a foe pays the minimum of 1, and half of that is 1 too. */
const QUARRY_LEVEL = 40;
const QUARRY_HP = 400;

function body(id: string, isPlayer: boolean, level: number, moves: string[]): DungeonEntity {
    return {
        id, isPlayer, isAlly: false, speciesName: 'Spearow', pokemonId: '0021',
        position: { x: isPlayer ? 1 : 2, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: createEntityStats('Spearow', level),
        moves,
        statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        getAttackHitDelayMs: () => 0,
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

function harness() {
    const player = body('player', true, LEADER_LEVEL, ['Peck', 'Leer']);
    player.stats.xp = xpForLevel(LEADER_LEVEL);
    const enemy = body('enemy-0', false, QUARRY_LEVEL, ['Peck']);
    enemy.stats.maxHp = QUARRY_HP;
    enemy.stats.hp = QUARRY_HP;
    const grid = new EntityGrid();
    grid.add(player);
    grid.add(enemy);
    const store = {
        inventory: () => [], currentWeather: () => null, turnNumber: () => 1, belly: () => 100,
        phase: () => 'player', addMessage: vi.fn(), addDamageTrace: vi.fn(),
        syncEntities: vi.fn(), setEndReason: vi.fn(), endDungeon: vi.fn(),
        allyTacticFor: () => 'normal' as const,
    };
    const engine = new TurnEngine(store as never, grid, {} as never, player as never, { getTileStateAt: () => undefined } as never);
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([enemy]);
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        executeAttackStrike(action: EntityAction, deductPp: boolean): Promise<void>;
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
    return {
        engine, player, enemy, internal, strike,
        gained: () => (player.stats.xp ?? 0) - xpForLevel(LEADER_LEVEL),
        alive: () => engine.getAllEnemies().includes(enemy),
    };
}

/** The whole award, or `BALANCE.regularOnlyExpScale` of it. */
function award(regularOnly: boolean): number {
    const total = xpYield('Spearow', QUARRY_LEVEL, xpForLevel(LEADER_LEVEL));
    return Math.max(1, Math.round(total * (regularOnly ? BALANCE.regularOnlyExpScale : 1)));
}

/** Regular attacks until it falls (bounded: a stuck loop is a failure, not a hang). */
async function regularUntilDown(h: ReturnType<typeof harness>): Promise<void> {
    for (let i = 0; i < 400 && h.alive(); i++) await h.strike();
    expect(h.alive()).toBe(false);
}

describe('half EXP for a foe felled by regular attacks alone', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0.5);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('a move kill pays the whole award', async () => {
        const h = harness();
        h.enemy.stats.hp = 1;
        await h.strike('Peck');
        expect(h.alive()).toBe(false);
        expect(h.gained()).toBe(award(false));
    });

    it('a kill made with regular attacks alone pays half', async () => {
        const h = harness();
        await regularUntilDown(h);
        expect(h.gained()).toBe(award(true));
        expect(award(true)).toBeLessThan(award(false));
    });

    it('a move that hurt it first keeps the award whole under a regular finisher', async () => {
        const h = harness();
        await h.strike('Peck');
        expect(h.alive()).toBe(true);
        await regularUntilDown(h);
        expect(h.gained()).toBe(award(false));
    });

    it('a landed status move keeps the award whole too', async () => {
        const h = harness();
        const before = h.enemy.stats.statStages.def;
        await h.strike('Leer');
        expect(h.enemy.stats.statStages.def).toBeLessThan(before);
        expect(h.enemy.stats.hp).toBe(QUARRY_HP);
        await regularUntilDown(h);
        expect(h.gained()).toBe(award(false));
    });

    it('a thrown-item kill pays the whole award', async () => {
        // `item-use-handler`'s KO: the item takes the HP, then the pipeline.
        const h = harness();
        h.enemy.stats.hp = 0;
        await h.engine.defeatEntity(h.enemy, h.player);
        expect(h.gained()).toBe(award(false));
    });

    it('regular hits then a thrown finisher pay the whole award', async () => {
        const h = harness();
        await h.strike();
        expect(h.alive()).toBe(true);
        h.enemy.stats.hp = 0;
        await h.engine.defeatEntity(h.enemy, h.player);
        expect(h.gained()).toBe(award(false));
    });

    it('trap damage between regular hits keeps the award whole', async () => {
        // A trap or a tick tells the ledger nothing; the next regular hit
        // finds the enemy lower than its own damage explains.
        const h = harness();
        await h.strike();
        h.enemy.stats.hp -= 3;
        await regularUntilDown(h);
        expect(h.gained()).toBe(award(false));
    });

    it('a heal between regular hits is not damage and still pays half', async () => {
        const h = harness();
        await h.strike();
        h.enemy.stats.hp = QUARRY_HP;
        await regularUntilDown(h);
        expect(h.gained()).toBe(award(true));
    });

    it('Struggle is a move: its kill pays the whole award (and pays at all)', async () => {
        const h = harness();
        for (const move of h.player.moves) h.internal.ppTracker.drainPP(h.player.id, move);
        h.enemy.stats.hp = 1;
        await h.strike('Peck');
        expect(h.alive()).toBe(false);
        expect(h.gained()).toBe(award(false));
    });

    it('the halving keeps the minimum award of 1', async () => {
        const before = BALANCE.regularOnlyExpScale;
        (BALANCE as { regularOnlyExpScale: number }).regularOnlyExpScale = 0;
        try {
            const h = harness();
            await regularUntilDown(h);
            expect(h.gained()).toBe(1);
        } finally {
            (BALANCE as { regularOnlyExpScale: number }).regularOnlyExpScale = before;
        }
    });

    it('a party floor pays off the host ledger, not this engine’s own', async () => {
        const h = harness();
        h.engine.partyRegularOnlyKill = () => false;
        await regularUntilDown(h);
        expect(h.gained()).toBe(award(false));
    });

    it('a party floor pays our own kill, and a shared one, as what the floor could hold', async () => {
        // A host that took the floor over fells foes another game placed.
        const own = harness();
        own.engine.partyFoeWorth = foe => ({ ...foe, level: 2 });
        own.enemy.stats.hp = 0;
        await own.engine.defeatEntity(own.enemy, own.player);
        expect(own.gained()).toBeGreaterThan(0);
        expect(own.gained()).toBeLessThan(award(false));

        const none = harness();
        none.engine.partyFoeWorth = () => null;
        (none.engine as unknown as { running: boolean }).running = true;
        await none.engine.awardSharedExperience({ speciesName: 'Blissey', level: 100 });
        expect(none.gained()).toBe(0);
    });

    it('a no-XP run (the dojo) pays nothing either way', async () => {
        const h = harness();
        h.engine.setXpDisabled(true);
        await regularUntilDown(h);
        expect(h.gained()).toBe(0);
    });
});
