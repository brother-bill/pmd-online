import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The team steps as one (Discord report 2026-12-03, owner 2026-12-06).
 *
 * The report: the leader steps, THEN the partner steps, one after the
 * other, and walking feels slow. Explorers of Sky moves the team together,
 * and so does the turn-pacing design: the partner decides after the enemy
 * grid commits, but its walk joins the movement batch the leader's step is
 * in (`turn-engine.ts`, "Ally decisions join the SAME batch").
 *
 * So these drive the real run loop with the leader's walk held in flight —
 * as it is on a real floor, where the step starts at input and lands a
 * quarter-second later — and pin the batch's timing, in order of events:
 *
 *  1. the partner's walk STARTS while the leader's is still in flight;
 *  2. the round does not move on (no next prompt, no enemy strike) until
 *     both walks have landed;
 *  3. the leader's landing alone does not end the round while the
 *     partner's walk is still going (the batch is awaited whole), and the
 *     partner's alone does not either.
 *
 * The reported case was a floor in co-op ROUND MODE. A party session with
 * nobody else in it still fields the player's partners
 * (`mayFieldLocalAllies`) and still runs on the round (`mpRoundMode` is
 * `session.isActive()`), so the partner took its turn in the world round's
 * ally phase, and that round ran only after the leader's walk had been
 * awaited whole: leader, then partner, every tile taking two steps. The
 * leader's step is now carried into the round it completed when that round
 * is queued before he lands (`landOrCarryLeaderStep`), and pinned at the
 * end, with the one case that still waits: a round that had not completed
 * by the time he landed (a teammate yet to act).
 */

interface Deferred {
    promise: Promise<void>;
    resolve: () => void;
}

function deferred(): Deferred {
    let resolve!: () => void;
    const promise = new Promise<void>(r => {
        resolve = r;
    });
    return { promise, resolve };
}

/** Let every queued microtask run (the loop's awaits between two events). */
async function settle(): Promise<void> {
    for (let i = 0; i < 50; i++) await Promise.resolve();
}

type Event = string;

function fixture(opts: {
    rounds: number;
    leader: EntityAction[];
    /** What the partner decides each turn; `wait` once it runs out. */
    partner: EntityAction[];
    partnerAt: GridPosition;
    /** A party session: player actions only commit, allies move on the world tick. */
    coop?: boolean;
    /** Round mode: the commit itself completes the round (a lone host). */
    roundAtCommit?: boolean;
}) {
    let turns = 0;
    const events: Event[] = [];
    const store = {
        dungeonActive: () => turns < opts.rounds,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        allyTacticFor: () => undefined,
        addMessage: pushLog([]),
    };
    const inputs = [...opts.leader];
    /** The leader's walk in flight, armed at input as the real adapter arms it. */
    let leaderWalk: Deferred | null = null;
    const leaderWalks: Deferred[] = [];
    const leader = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 1, y: 1 },
        direction: 'right' as const,
        stats: { ...createEntityStats('Charmander', 5), travelSpeed: 1 },
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            const action = inputs.shift() ?? { type: 'wait' as const };
            events.push(`prompt:${turns}`);
            if (action.type === 'move') {
                leaderWalk = deferred();
                leaderWalks.push(leaderWalk);
                events.push('leader:walk-start');
                const walk = leaderWalk;
                void walk.promise.then(() => events.push('leader:landed'));
            }
            return Promise.resolve<EntityAction>(action);
        },
        // The real adapter's executeAction awaits the walk armed at input,
        // once; a second call finds nothing armed.
        executeAction: () => {
            const walk = leaderWalk;
            leaderWalk = null;
            return walk ? walk.promise : Promise.resolve();
        },
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as unknown as DungeonEntity);

    const partnerInputs = [...opts.partner];
    const partnerWalks: Deferred[] = [];
    const partner: DungeonEntity = {
        id: 'partner',
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { ...opts.partnerAt },
        direction: 'right',
        stats: { ...createEntityStats('Bulbasaur', 10), travelSpeed: 1 },
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        statuses: [],
        waitForAction: () => Promise.resolve<EntityAction>(partnerInputs.shift() ?? { type: 'wait' }),
        executeAction: action => {
            if (action.type !== 'move') return Promise.resolve();
            const walk = deferred();
            partnerWalks.push(walk);
            events.push('partner:walk-start');
            void walk.promise.then(() => events.push('partner:landed'));
            return walk.promise;
        },
        destroy: vi.fn(),
    };
    grid.add(partner);

    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 2 }) } as never,
        leader as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            getTileStateAt: () => undefined,
        } as never,
    );
    vi.spyOn(
        (engine as unknown as { tileHandler: { checkTile(): unknown } }).tileHandler,
        'checkTile',
    ).mockReturnValue({ type: 'none' });
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    // The movement batch is awaited through `awaitAnimation`, raced against
    // a 2s `delayMs` bound. These walks land when the test says so, so that
    // bound never fires here (the bound itself is `turn-pacing.spec.ts`'s);
    // every shorter beat the loop waits passes at once.
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockImplementation(
        ms => (ms >= engine.getPacingReport().boundMs ? new Promise<void>(() => undefined) : Promise.resolve()),
    );
    let round = 0;
    /** Round mode: this player's action for the round is spent (the input gate is shut). */
    let spent = false;
    /** Round mode: the floor host's `roundAdvanced`, as `FloorSync` hands it on. */
    const advanceRound = () => {
        spent = false;
        events.push(`round:${++round}`);
        return engine.requestExternalTick(round);
    };
    if (opts.coop) {
        engine.mpRoundMode = () => true;
        engine.externalTurnGate = () => !spent;
        engine.onPlayerActionCommitted = () => {
            spent = true;
            // A lone host spends the round's last action itself, so its
            // `roundAdvanced` is in the batch the commit produced.
            if (opts.roundAtCommit) void advanceRound();
        };
    }
    return { engine, grid, events, leaderWalks, partnerWalks, advanceRound };
}

const step = (x: number, y: number, direction: EntityAction['direction'] = 'right'): EntityAction => ({
    type: 'move',
    direction,
    targetPosition: { x, y },
});

describe('TurnEngine: the partner steps in the leader\'s movement batch', () => {
    it('starts the partner\'s walk while the leader\'s step is still in flight', async () => {
        const { engine, events, leaderWalks, partnerWalks } = fixture({
            rounds: 1,
            leader: [step(2, 1)],
            // It trails onto the tile the leader leaves.
            partner: [step(1, 1)],
            partnerAt: { x: 0, y: 1 },
        });

        const run = engine.run();
        await settle();

        // Both walks are in flight together; the leader has not landed.
        expect(events).toEqual(['prompt:0', 'leader:walk-start', 'partner:walk-start']);
        expect(leaderWalks).toHaveLength(1);
        expect(partnerWalks).toHaveLength(1);

        leaderWalks[0].resolve();
        partnerWalks[0].resolve();
        await run;
    });

    it('holds the round until BOTH walks land: the leader landing first does not end it', async () => {
        const { engine, events, leaderWalks, partnerWalks } = fixture({
            rounds: 2,
            leader: [step(2, 1), { type: 'wait' }],
            partner: [step(1, 1)],
            partnerAt: { x: 0, y: 1 },
        });

        const run = engine.run();
        await settle();

        leaderWalks[0].resolve();
        await settle();
        // The partner is still walking: no next prompt yet.
        expect(events).not.toContain('prompt:1');

        partnerWalks[0].resolve();
        await run;
        expect(events).toEqual([
            'prompt:0',
            'leader:walk-start',
            'partner:walk-start',
            'leader:landed',
            'partner:landed',
            'prompt:1',
        ]);
    });

    it('holds the round until BOTH walks land: the partner landing first does not end it', async () => {
        const { engine, events, leaderWalks, partnerWalks } = fixture({
            rounds: 2,
            leader: [step(2, 1), { type: 'wait' }],
            partner: [step(1, 1)],
            partnerAt: { x: 0, y: 1 },
        });

        const run = engine.run();
        await settle();

        partnerWalks[0].resolve();
        await settle();
        expect(events).not.toContain('prompt:1');

        leaderWalks[0].resolve();
        await run;
        expect(events.indexOf('prompt:1')).toBeGreaterThan(events.indexOf('leader:landed'));
    });

    it('keeps the team together over a held walk: every round starts both walks before either lands', async () => {
        const { engine, events, leaderWalks, partnerWalks } = fixture({
            rounds: 3,
            leader: [step(2, 1), step(3, 1), step(4, 1)],
            partner: [step(1, 1), step(2, 1), step(3, 1)],
            partnerAt: { x: 0, y: 1 },
        });

        const run = engine.run();
        for (let round = 0; round < 3; round++) {
            await settle();
            expect(leaderWalks).toHaveLength(round + 1);
            expect(partnerWalks).toHaveLength(round + 1);
            leaderWalks[round].resolve();
            partnerWalks[round].resolve();
        }
        await run;

        // Per round: prompt, both starts, then both landings. Never a
        // partner walk that starts after the leader's landing.
        const rounds = [0, 1, 2].map(r => {
            const from = events.indexOf(`prompt:${r}`);
            const to = r < 2 ? events.indexOf(`prompt:${r + 1}`) : events.length;
            return events.slice(from, to);
        });
        for (const round of rounds) {
            expect(round.indexOf('partner:walk-start')).toBeLessThan(round.indexOf('leader:landed'));
        }
    });

    it('swaps in the same batch: the partner\'s half of a place-swap walks with the leader\'s step', async () => {
        const { engine, events, leaderWalks, partnerWalks } = fixture({
            rounds: 1,
            // The leader steps onto the partner, who trades places with him.
            leader: [step(2, 1)],
            partner: [],
            partnerAt: { x: 2, y: 1 },
        });

        const run = engine.run();
        await settle();

        expect(events).toEqual(['prompt:0', 'leader:walk-start', 'partner:walk-start']);
        leaderWalks[0].resolve();
        partnerWalks[0].resolve();
        await run;
    });
});

describe('TurnEngine: round mode carries the leader\'s step into the round it completed', () => {
    it('a party session with nobody else in it: the round is queued at the commit, and the partner walks with the leader', async () => {
        const fx = fixture({
            rounds: 1,
            leader: [step(2, 1)],
            partner: [step(1, 1)],
            partnerAt: { x: 0, y: 1 },
            coop: true,
            roundAtCommit: true,
        });

        const run = fx.engine.run();
        await settle();

        // Before: 'leader:landed' had to come first, then the partner's walk.
        expect(fx.events).toEqual(['prompt:0', 'leader:walk-start', 'round:1', 'partner:walk-start']);

        fx.leaderWalks[0].resolve();
        await settle();
        // The round is the batch: it waits for the partner too.
        expect(fx.engine.leaderVacatedTile()).toEqual({ x: 1, y: 1 });
        fx.partnerWalks[0].resolve();
        await run;
        expect(fx.events.slice(-2)).toEqual(['leader:landed', 'partner:landed']);
    });

    it('a round queued while the leader is still walking: the partner joins the walk then', async () => {
        const fx = fixture({
            rounds: 1,
            leader: [step(2, 1)],
            partner: [step(1, 1)],
            partnerAt: { x: 0, y: 1 },
            coop: true,
        });

        const run = fx.engine.run();
        await settle();
        expect(fx.events).toEqual(['prompt:0', 'leader:walk-start']);

        // The teammate's action lands mid-step and completes the round.
        void fx.advanceRound();
        await settle();
        expect(fx.events).toEqual(['prompt:0', 'leader:walk-start', 'round:1', 'partner:walk-start']);

        fx.leaderWalks[0].resolve();
        fx.partnerWalks[0].resolve();
        await run;
    });

    it('a round still open when the leader lands: the partner waits for it, on the shared round', async () => {
        const fx = fixture({
            rounds: 1,
            leader: [step(2, 1)],
            partner: [step(1, 1)],
            partnerAt: { x: 0, y: 1 },
            coop: true,
        });

        const run = fx.engine.run();
        await settle();
        fx.leaderWalks[0].resolve();
        await settle();
        // Nothing moves on a round nobody has completed.
        expect(fx.partnerWalks).toHaveLength(0);

        void fx.advanceRound();
        await settle();
        expect(fx.events).toEqual(['prompt:0', 'leader:walk-start', 'leader:landed', 'round:1', 'partner:walk-start']);
        fx.partnerWalks[0].resolve();
        await run;
    });

    it('hands the round\'s movers the leader\'s step only while it is carried', async () => {
        const fx = fixture({
            rounds: 1,
            leader: [step(2, 1)],
            partner: [step(1, 1)],
            partnerAt: { x: 0, y: 1 },
            coop: true,
            roundAtCommit: true,
        });
        const vacatedAtPartnerTurn: unknown[] = [];
        const partner = fx.grid.getAllAllies()[0];
        const decide = partner.waitForAction.bind(partner);
        partner.waitForAction = (ctx, movementOnly) => {
            vacatedAtPartnerTurn.push(ctx.leaderVacatedTile?.() ?? null);
            return decide(ctx, movementOnly);
        };

        expect(fx.engine.leaderVacatedTile()).toBeNull();
        const run = fx.engine.run();
        await settle();
        // It decided in the carried round: the tile the leader left is the
        // one to trail onto, as on a solo floor.
        expect(vacatedAtPartnerTurn).toEqual([{ x: 1, y: 1 }]);

        fx.leaderWalks[0].resolve();
        fx.partnerWalks[0].resolve();
        await run;
        // Carried no longer: a co-op floor's answer again.
        expect(fx.engine.leaderVacatedTile()).toBeNull();
    });

    /**
     * A partner shoots at a far foe only while the leader stands
     * (`EnemyAI.standingShot`), and on a co-op floor `leaderVacatedTile`
     * cannot tell it: null there is "a co-op floor" as well as "he stood".
     */
    describe('leaderWalked: did the leader step since the partners\' last turn?', () => {
        const watched = (over: Partial<Parameters<typeof fixture>[0]>) => {
            const fx = fixture({ rounds: 2, leader: [], partner: [], partnerAt: { x: 0, y: 1 }, ...over });
            const heard: { walked: boolean | undefined; tile: GridPosition | null | undefined }[] = [];
            const partner = fx.grid.getAllAllies()[0]!;
            const decide = partner.waitForAction.bind(partner);
            partner.waitForAction = (ctx, movementOnly) => {
                heard.push({ walked: ctx.leaderWalked?.(), tile: ctx.leaderVacatedTile?.() });
                return decide(ctx, movementOnly);
            };
            return { ...fx, heard };
        };

        it('on a solo floor: yes on the round he steps, no on the round he waits', async () => {
            const fx = watched({ leader: [step(2, 1), { type: 'wait' }] });
            const run = fx.engine.run();
            await settle();
            fx.leaderWalks[0]!.resolve();
            await run;
            expect(fx.heard.map(h => h.walked)).toEqual([true, false]);
        });

        it('on a co-op floor: yes on the shared round after he landed, though no tile is given, and no on the next', async () => {
            const fx = watched({ coop: true, leader: [step(2, 1), { type: 'wait' }] });
            const run = fx.engine.run();
            await settle();
            fx.leaderWalks[0]!.resolve();
            await settle();
            expect(fx.heard).toEqual([]);
            void fx.advanceRound();
            await settle();
            expect(fx.heard).toEqual([{ walked: true, tile: null }]);
            void fx.advanceRound();
            await run;
            expect(fx.heard.map(h => h.walked)).toEqual([true, false]);
        });

        it('on a co-op floor: yes in the round a carried step completed', async () => {
            const fx = watched({ rounds: 1, coop: true, roundAtCommit: true, leader: [step(2, 1)] });
            const run = fx.engine.run();
            await settle();
            expect(fx.heard).toEqual([{ walked: true, tile: { x: 1, y: 1 } }]);
            fx.leaderWalks[0]!.resolve();
            await run;
        });
    });
});
