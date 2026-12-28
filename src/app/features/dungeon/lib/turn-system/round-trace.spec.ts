import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUND_STEPS_REPORTED, RoundTrace, stepName } from './round-trace';

/** Where a held round's time went (`round-trace.ts`): the list its report carries. */
describe('RoundTrace', () => {
    let trace: RoundTrace;
    const pass = (ms: number) => vi.advanceTimersByTime(ms);
    const step = (label: string, ms: number) => {
        const open = trace.enter(label);
        pass(ms);
        trace.leave(open);
    };

    beforeEach(() => {
        vi.useFakeTimers();
        trace = new RoundTrace();
    });
    afterEach(() => vi.useRealTimers());

    it('adds up each step by where it was, whoever it was about', () => {
        trace.atStage('player-action:attack');
        trace.begin();
        const strike = trace.enter('player-strike');
        pass(100);
        for (const id of ['wild-1', 'wild-2', 'wild-3']) step(`faint:${id}`, 250);
        trace.leave(strike);
        trace.atStage('enemy-phase');
        pass(40);

        expect(trace.report()).toEqual({
            ms: 890,
            playerMs: 0,
            stillMs: 40,
            mostlyIn: 'player-action > player-strike > faint',
            steps: [
                { path: 'player-action', count: 1, ms: 850 },
                { path: 'player-action > player-strike', count: 1, ms: 850 },
                { path: 'player-action > player-strike > faint', count: 3, ms: 750 },
                { path: 'enemy-phase', count: 1, ms: 40 },
            ],
        });
        expect(stepName('faint:wild-1')).toBe('faint');
    });

    it('counts a step still open, and one inside a step of its own name once', () => {
        trace.atStage('movement-batch');
        trace.begin();
        trace.enter('movement-batch');
        pass(300);
        expect(trace.report()?.steps).toEqual([{ path: 'movement-batch', count: 1, ms: 300 }]);
    });

    it('stands still only while nothing begins or ends', () => {
        trace.begin();
        const strike = trace.enter('player-strike');
        pass(9000);
        expect(trace.report()).toMatchObject({ ms: 9000, stillMs: 9000 });
        step('defeat', 80);
        expect(trace.report()).toMatchObject({ ms: 9080, stillMs: 0 });
        trace.leave(strike);
    });

    it('stops its clock while the player is waited on', () => {
        trace.begin();
        const recruit = trace.enter('recruit');
        pass(100);
        trace.waitOnPlayer(true);
        pass(30_000);
        trace.waitOnPlayer(true);
        expect(trace.report()).toMatchObject({ ms: 100, playerMs: 30_000, stillMs: 100 });
        trace.waitOnPlayer(false);
        pass(50);
        trace.leave(recruit);
        expect(trace.report()).toMatchObject({ ms: 150, playerMs: 30_000, steps: [{ path: 'recruit', count: 1, ms: 150 }] });
    });

    it('starts over with the next action, and a step carried into it counts from there', () => {
        trace.begin();
        step('defeat', 500);
        const carried = trace.enter('recruit');
        pass(700);
        trace.end();
        expect(trace.report()).toBeNull();

        trace.begin();
        pass(20);
        trace.leave(carried);
        expect(trace.report()).toMatchObject({ ms: 20, playerMs: 0, steps: [{ path: 'recruit', count: 1, ms: 20 }] });
    });

    it('names the longest steps only, in the order they began', () => {
        trace.begin();
        for (let i = 0; i < ROUND_STEPS_REPORTED + 3; i++) step(`step-${i}`, i + 1);
        const steps = trace.report()!.steps;
        expect(steps.map(({ path }) => path)).toEqual(
            Array.from({ length: ROUND_STEPS_REPORTED }, (_, i) => `step-${i + 3}`),
        );
    });
});
