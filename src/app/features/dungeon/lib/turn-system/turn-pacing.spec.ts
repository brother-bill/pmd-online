import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import type { TurnPacingReport } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';

/**
 * Animation-stall accounting (`awaitAnimation` → `getPacingReport()`).
 *
 * This is the half of the turn-pacing guard that can be pinned down: the
 * e2e probe walks a real floor and asserts the engine absorbed ZERO stalls,
 * and that assertion is only worth anything if a stall actually registers.
 * So the failure it exists to catch — an animation promise that never
 * settles, which used to cost a 5.4s ally walk capped at the 2s bound and
 * read as swallowed input — is reproduced here against fake timers, where
 * it costs no wall-clock at all.
 */

function makeEngine(frameNumber?: () => number | null): TurnEngine {
    const store = {
        inventory: () => [],
        addMessage: () => undefined,
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        turnNumber: () => 0,
        phase: () => 'enemy',
        setPhase: () => undefined,
    };
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        ...(frameNumber ? { frameNumber } : {}),
    };
    return new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
}

/** The private await, reached the way the sibling engine specs reach theirs. */
function awaitAnimation(engine: TurnEngine, p: Promise<unknown> | undefined): Promise<void> {
    return (
        engine as never as {
            awaitAnimation(p: Promise<unknown> | undefined, label: string): Promise<void>;
        }
    ).awaitAnimation(p, 'movement-batch');
}

describe('turn pacing: animation-stall accounting', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('reports no stall for an animation that completes', async () => {
        const engine = makeEngine();
        await awaitAnimation(engine, Promise.resolve());

        const report: TurnPacingReport = engine.getPacingReport();
        expect(report.awaits).toBe(1);
        expect(report.stalls).toBe(0);
        expect(report.stallsByLabel).toEqual({});
    });

    it('counts an animation that never settles, and releases the loop at the bound', async () => {
        const engine = makeEngine();
        const wedged = new Promise<void>(() => undefined); // onComplete never fires

        const pending = awaitAnimation(engine, wedged);
        // Not yet: the loop is still giving the tween its chance.
        await vi.advanceTimersByTimeAsync(engine.getPacingReport().boundMs - 1);
        expect(engine.getPacingReport().stalls).toBe(0);

        await vi.advanceTimersByTimeAsync(1);
        await pending; // the bound let the round continue

        const report = engine.getPacingReport();
        expect(report.stalls).toBe(1);
        expect(report.stallsByLabel).toEqual({ 'movement-batch': 1 });
    });

    it('a slow-but-finishing animation is not a stall (the probe must not fail on a busy host)', async () => {
        const engine = makeEngine();
        const bound = engine.getPacingReport().boundMs;
        // Ten times a walk tween, still inside the bound: this is what a
        // contended machine does to a real animation, and it is NOT the
        // defect. Wall-clock round timings could not tell the two apart.
        const slow = new Promise<void>(resolve => setTimeout(resolve, bound - 1));

        const pending = awaitAnimation(engine, slow);
        await vi.advanceTimersByTimeAsync(bound);
        await pending;

        expect(engine.getPacingReport().stalls).toBe(0);
    });

    it('an absent animation is not an await at all', async () => {
        const engine = makeEngine();
        await awaitAnimation(engine, undefined);
        expect(engine.getPacingReport().awaits).toBe(0);
    });
});

/**
 * The round-end frame yield (`roundSpannedFrame`).
 *
 * Every round used to end on one, and on a held direction that was a frame of
 * standing still on every tile (owner report 2026-11-30, grid-walk.ts). A
 * round the leader walked has already painted; only a round that resolved
 * inside one frame may still spin the loop without a paint.
 */
describe('turn pacing: the round-end frame yield', () => {
    const spanned = (engine: TurnEngine, openedOn: number | null): boolean =>
        (engine as never as { roundSpannedFrame(openedOn: number | null): boolean }).roundSpannedFrame(openedOn);

    it('is skipped once a frame has been drawn since the round opened', () => {
        let frame = 100;
        const engine = makeEngine(() => frame);
        frame = 115; // the leader walked his tile
        expect(spanned(engine, 100)).toBe(true);
    });

    it('is kept for a round that resolved inside one frame', () => {
        const engine = makeEngine(() => 100);
        expect(spanned(engine, 100)).toBe(false);
    });

    it('is kept when there is no frame counter to ask', () => {
        expect(spanned(makeEngine(), null)).toBe(false);
        expect(spanned(makeEngine(() => null), 100)).toBe(false);
        expect(spanned(makeEngine(() => 100), null)).toBe(false);
    });
});

/**
 * The step followers join (`leaderStep`, grid-walk.ts `followerWalkPlan`).
 *
 * Alone, a partner or an enemy walks on the leader's step so that they land
 * in one frame. On a co-op floor nothing walks with it: partners and enemies
 * move on the shared world round and every other walk replays a step the
 * floor host ordered, so they keep the timing they always had there.
 */
describe('turn pacing: the step followers join', () => {
    const walking = (): TurnEngine => {
        const engine = makeEngine();
        (engine as never as { playerAdapter: { currentStep(): unknown } }).playerAdapter.currentStep = () => ({
            elapsedMs: 40,
            totalMs: 250,
        });
        return engine;
    };

    it('is the leader\'s step when playing alone', () => {
        expect(walking().leaderStep()).toEqual({ elapsedMs: 40, totalMs: 250 });
    });

    it('is nothing on a co-op floor', () => {
        const engine = walking();
        engine.mpRoundMode = () => true;
        expect(engine.leaderStep()).toBeNull();
    });

    it('is nothing while the leader stands still', () => {
        expect(makeEngine().leaderStep()).toBeNull();
    });
});

/**
 * The tile a trailing partner is sent to (`leaderVacatedTile`,
 * `EnemyAI.trailLeader`): the one the leader walked off this round.
 */
describe('turn pacing: the tile the leader left', () => {
    interface Internals {
        commitPlayerMove(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void>;
        beginPlayerPhase(): void;
    }

    it('is the tile he stepped off, until the next round opens', () => {
        const engine = makeEngine();
        expect(engine.leaderVacatedTile()).toBeNull();
        void (engine as never as Internals).commitPlayerMove({ x: 1, y: 1 }, { x: 2, y: 1 });
        expect(engine.leaderVacatedTile()).toEqual({ x: 1, y: 1 });
        (engine as never as Internals).beginPlayerPhase();
        expect(engine.leaderVacatedTile()).toBeNull();
    });

    it('is nothing on a co-op floor', () => {
        const engine = makeEngine();
        void (engine as never as Internals).commitPlayerMove({ x: 1, y: 1 }, { x: 2, y: 1 });
        engine.mpRoundMode = () => true;
        expect(engine.leaderVacatedTile()).toBeNull();
    });
});

/**
 * The leader's route (`leaderRoute`), the partner leash's path back
 * (`EnemyAI.leashStep`, owner 2026-12-06): every tile he walked off this
 * floor, kept across rounds.
 */
describe('turn pacing: the route the leader walked', () => {
    interface Internals {
        commitPlayerMove(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void>;
        beginPlayerPhase(): void;
    }

    it('keeps every tile he stepped off, across rounds, and on a co-op floor', () => {
        const engine = makeEngine();
        const internals = engine as never as Internals;
        expect(engine.leaderRoute()).toEqual([]);
        void internals.commitPlayerMove({ x: 1, y: 1 }, { x: 2, y: 1 });
        internals.beginPlayerPhase();
        void internals.commitPlayerMove({ x: 2, y: 1 }, { x: 3, y: 2 });
        internals.beginPlayerPhase();
        engine.mpRoundMode = () => true;
        expect(engine.leaderRoute()).toEqual([{ x: 1, y: 1 }, { x: 2, y: 1 }]);
    });

    it('starts over when he steps off a tile his route does not lead to', () => {
        const engine = makeEngine();
        const internals = engine as never as Internals;
        void internals.commitPlayerMove({ x: 1, y: 1 }, { x: 2, y: 1 });
        void internals.commitPlayerMove({ x: 8, y: 8 }, { x: 9, y: 8 });
        expect(engine.leaderRoute()).toEqual([{ x: 8, y: 8 }]);
    });
});
