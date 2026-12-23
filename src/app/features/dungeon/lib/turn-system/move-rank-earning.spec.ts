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
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { MoveRankLedger } from '../progression/move-rank-ledger';

/**
 * Earning move rank points in a dungeon (doc 87 §3.4, §4), and the rank-up
 * mid-run. Every strike is a real one, `executeAttackStrike` (the leader)
 * or `performEntityAttack` (a partner) through the resolver on a pinned
 * RNG, so what is fenced is what the engine credits for the strikes it
 * actually resolved.
 */

const [, RANK_2, RANK_3] = BALANCE.moveRanks.thresholds;
const PER_FLOOR = BALANCE.moveRanks.maxPointsPerMovePerFloor;
const PECK_PP = getPMDMove('Peck').maxPp;

function body(id: string, side: 'player' | 'ally' | 'foe', moves: string[], x: number): DungeonEntity {
    return {
        id, isPlayer: side === 'player', isAlly: side === 'ally', speciesName: 'Spearow', pokemonId: '0021',
        position: { x, y: 1 },
        direction: side === 'player' ? 'right' : 'left',
        stats: createEntityStats('Spearow', side === 'foe' ? 5 : 50),
        moves,
        statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        getAttackHitDelayMs: () => 0,
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

interface HarnessOptions {
    ledger?: MoveRankLedger | null;

    /** Give the leader and the partner the team's ranks (a roster body); false = a body that carries none. */
    teamRanks?: boolean;
}

function harness({ ledger = new MoveRankLedger(), teamRanks = true }: HarnessOptions = {}) {
    // The foe stands between the leader and its partner, each facing it
    const player = body('player', 'player', ['Peck', 'Leer', 'Rock Throw'], 2);
    const ally = body('ally-1', 'ally', ['Peck'], 4);
    const enemy = body('enemy-0', 'foe', ['Peck'], 3);
    enemy.stats.maxHp = 5000;
    enemy.stats.hp = 5000;
    if (teamRanks) {
        player.moveRanks = ledger?.ranks() ?? {};
        ally.moveRanks = ledger?.ranks() ?? {};
    }
    const grid = new EntityGrid();
    grid.add(player);
    grid.add(ally);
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
    engine.setMoveRankLedger(ledger);
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        executeAttackStrike(action: EntityAction, deductPp: boolean, repeat?: boolean): Promise<boolean>;
        performEntityAttack(entity: DungeonEntity, action: EntityAction): Promise<void>;
    };
    internal.ppTracker.initEntity(player.id, player.moves);
    internal.ppTracker.initEntity(ally.id, ally.moves);
    internal.ppTracker.initEntity(enemy.id, enemy.moves);

    const settle = async (pending: Promise<unknown>) => {
        await vi.runAllTimersAsync();
        await pending;
    };
    const strike = (moveName?: string, opts: { repeat?: boolean } = {}) =>
        settle(internal.executeAttackStrike(
            { type: 'attack', direction: 'right', ...(moveName ? { moveName } : {}) },
            !opts.repeat,
            opts.repeat ?? false,
        ));
    const allyStrike = (moveName: string) =>
        settle(internal.performEntityAttack(ally, { type: 'attack', direction: 'left', moveName }));
    const slot = (id: string, move = 'Peck') =>
        internal.ppTracker.getMoveSlotsForEntity(id)?.find(s => s.name === move);
    const rankUpLines = () =>
        store.addMessage.mock.calls.filter(([key]) => key === 'dungeon.log.move.rank-up').map(([, params]) => params);
    return { engine, player, ally, enemy, ledger, strike, allyStrike, slot, rankUpLines, store };
}

describe('earning move rank points (doc 87 §3.4)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0.5);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('a move that hurt a foe earns its move one point', async () => {
        const h = harness();
        await h.strike('Peck');
        expect(h.enemy.stats.hp).toBeLessThan(5000);
        expect(h.ledger!.unbankedPoints()).toEqual({ peck: 1 });
    });

    it('the regular attack and a status move earn nothing', async () => {
        const h = harness();
        await h.strike();
        await h.strike('Leer');
        expect(h.enemy.stats.hp).toBeLessThan(5000);
        expect(h.ledger!.unbankedPoints()).toEqual({});
    });

    it('a miss earns nothing', async () => {
        const h = harness();
        // Rock Throw is a 90: a draw at the top of the range misses
        setGameplayRng(() => 0.99);
        await h.strike('Rock Throw');
        expect(h.enemy.stats.hp).toBe(5000);
        expect(h.ledger!.unbankedPoints()).toEqual({});
    });

    it('a weather repeat of a cast is the same use and earns nothing more', async () => {
        const h = harness();
        await h.strike('Peck');
        await h.strike('Peck', { repeat: true });
        expect(h.ledger!.unbankedPoints()).toEqual({ peck: 1 });
    });

    it('a roster partner earns into the same team ledger', async () => {
        const h = harness();
        await h.allyStrike('Peck');
        await h.strike('Peck');
        expect(h.ledger!.unbankedPoints()).toEqual({ peck: 2 });
    });

    it('stops at the per-floor share, however often the move lands', async () => {
        const h = harness();
        for (let i = 0; i < PER_FLOOR + 2; i++) await h.strike('Peck');
        expect(h.ledger!.points('peck')).toBe(PER_FLOOR);
    });

    it('a body that carries no team ranks (a guest, an escort) earns nothing, nor does a run with no ledger', async () => {
        const guest = harness({ teamRanks: false });
        await guest.strike('Peck');
        expect(guest.ledger!.unbankedPoints()).toEqual({});

        const dojo = harness({ ledger: null });
        await dojo.strike('Peck');
        expect(dojo.store.addMessage).not.toHaveBeenCalledWith('dungeon.log.move.rank-up', expect.anything());
    });
});

describe('a rank-up mid-run (doc 87 §4)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0.5);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('takes effect at once on every team body and says so in the log', async () => {
        const h = harness({ ledger: new MoveRankLedger({ peck: RANK_2 - 1 }) });
        expect(h.player.moveRanks).toEqual({});
        await h.strike('Peck');
        expect(h.rankUpLines()).toEqual([{ move: 'Peck', rank: 2 }]);
        expect(h.player.moveRanks).toEqual({ peck: 2 });
        expect(h.ally.moveRanks).toEqual({ peck: 2 });
        // Rank 2 adds no PP (doc 87 §3.3)
        expect(h.slot('player')).toMatchObject({ maxPp: PECK_PP, currentPp: PECK_PP - 1 });
    });

    it('raises max PP and current PP by the same amount on each body that knows the move', async () => {
        const h = harness({ ledger: new MoveRankLedger({ peck: RANK_3 - 1 }) });
        await h.strike('Peck');
        expect(h.rankUpLines()).toEqual([{ move: 'Peck', rank: 3 }]);
        // The cast spent one, the rank gave one back on top of a bigger max
        expect(h.slot('player')).toMatchObject({ maxPp: PECK_PP + 1, currentPp: PECK_PP });
        expect(h.slot('ally-1')).toMatchObject({ maxPp: PECK_PP + 1, currentPp: PECK_PP + 1 });
        // A move it does not rank keeps its PP
        expect(h.slot('player', 'Leer')).toMatchObject({ maxPp: getPMDMove('Leer').maxPp });
    });

    it('logs nothing on a point that crosses no threshold', async () => {
        const h = harness({ ledger: new MoveRankLedger({ peck: RANK_2 + 1 }) });
        await h.strike('Peck');
        expect(h.rankUpLines()).toEqual([]);
        expect(h.player.moveRanks).toEqual({ peck: 2 });
    });
});

describe('the move lists read the points off the snapshot (doc 87 §7, MR-6)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0.5);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    type Slots = { id: string; moveSlots?: { name: string; rankPoints?: number }[] }[];
    const snapshots = (engine: TurnEngine): Slots =>
        (engine as unknown as { snapshotEntities(): Slots }).snapshotEntities();
    const pointsOf = (engine: TurnEngine, id: string) =>
        snapshots(engine).find(snap => snap.id === id)?.moveSlots?.map(slot => slot.rankPoints);

    it('puts the team\'s points, banked and earned this run, on the leader\'s and the partner\'s slots', async () => {
        const h = harness({ ledger: new MoveRankLedger({ peck: 31, rockthrow: 250 }) });
        expect(pointsOf(h.engine, 'player')).toEqual([31, 0, 250]);
        await h.strike('Peck');
        expect(pointsOf(h.engine, 'player')).toEqual([32, 0, 250]);
        expect(pointsOf(h.engine, 'ally-1')).toEqual([32]);
    });

    it('puts none on a foe\'s slots, a body that carries no team ranks, or a run with no ledger', () => {
        const h = harness({ ledger: new MoveRankLedger({ peck: 31 }) });
        expect(pointsOf(h.engine, 'enemy-0')).toEqual([undefined]);
        expect(pointsOf(harness({ teamRanks: false }).engine, 'player')).toEqual([undefined, undefined, undefined]);
        expect(pointsOf(harness({ ledger: null }).engine, 'player')).toEqual([undefined, undefined, undefined]);
    });
});
