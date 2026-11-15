import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import {
    LAKE_ACTION_KEYS,
    LAKE_PHASE_SCENE_KEYS,
    TACKLE_AT_REST,
    addedLines,
    arcPoint,
    lakeActionFor,
    lakeActionIdle,
    reelInProgress,
    tackleAt,
    tackleOnPhase,
    type LakePhase,
    type TackleState,
} from './lake-reel';

const REEL_MS = BALANCE.fish3dReelInMs;

/** Drive the tackle through phase edges at the given times (ms), as the tackle does. */
function play(edges: readonly [LakePhase, number][], reducedMotion = false): TackleState {
    let state = TACKLE_AT_REST;
    for (const [phase, at] of edges) state = tackleOnPhase(tackleAt(state, at, reducedMotion), phase, at, reducedMotion);
    return state;
}

describe('lake fishing presentation rules', () => {
    it('draws a parabolic cast/catch arc with clamped endpoints', () => {
        const from = { x: 0, y: 0, z: -10 };
        const to = { x: 0.5, y: 0.45, z: -2.3 };
        expect(arcPoint(from, to, 0, 2)).toEqual(from);
        expect(arcPoint(from, to, 1, 2)).toEqual(to);
        expect(arcPoint(from, to, 3, 2)).toEqual(to);
        expect(arcPoint(from, to, 0.5, 2).y).toBeCloseTo((from.y + to.y) / 2 + 2, 9);
    });

    it('offers Cast at rest and after a result, waits while the line is out, strikes on the bite', () => {
        // Owner playtest 2026-09-27: nothing casts on its own, and a miss
        // hands the lake back to the player rather than recasting for them.
        for (const phase of ['idle', 'landed', 'missed'] as const) {
            expect(lakeActionFor(phase), phase).toBe('cast');
            expect(lakeActionIdle(phase), phase).toBe(false);
        }
        for (const phase of ['starting', 'wait'] as const) {
            expect(lakeActionFor(phase), phase).toBe('waiting');
            expect(lakeActionIdle(phase), phase).toBe(true);
        }
        expect(lakeActionFor('bite')).toBe('strike');
        expect(lakeActionIdle('bite')).toBe(false);
        // The reel: the same button, held (owner ask 2026-10-21).
        expect(lakeActionFor('reel')).toBe('reel');
        expect(lakeActionIdle('reel')).toBe(false);
    });

    it('gives every fishing phase an accessible canvas name, the resting lake included', () => {
        for (const phase of ['idle', 'starting', 'wait', 'bite', 'reel', 'landed', 'missed'] as const) {
            expect(LAKE_PHASE_SCENE_KEYS[phase], phase).toMatch(/^story\.fishing\.ui\.lake\.phase\./);
        }
    });

    it('announces only the newly added fishing log lines', () => {
        expect(addedLines(['a', 'b'], ['a', 'b', 'c'])).toEqual(['c']);
        expect(addedLines(['a', 'b', 'c'], ['b', 'c', 'd'])).toEqual(['d']);
        expect(addedLines(['old'], ['cast'])).toEqual(['cast']);
    });

    describe('the tackle after a result (owner report 2026-10-05: the bobber stayed in the water)', () => {
        const OUT: [LakePhase, number][] = [
            ['starting', 100],
            ['wait', 200],
            ['bite', 3_000],
            ['reel', 3_200],
        ];

        for (const result of ['landed', 'missed'] as const) {
            it(`${result} → reeling → stowed, and Cast only once stowed`, () => {
                const out = play(OUT);
                expect(out.pose).toBe('out');

                const reeling = tackleOnPhase(out, result, 3_400, false);
                expect(reeling).toEqual({ pose: 'reeling', sinceMs: 3_400 });
                expect(reelInProgress(reeling, 3_400)).toBe(0);
                // Still on its way back: no Cast, the button is idle.
                const midway = tackleAt(reeling, 3_400 + REEL_MS / 2, false);
                expect(midway.pose).toBe('reeling');
                expect(reelInProgress(midway, 3_400 + REEL_MS / 2)).toBeCloseTo(0.5, 9);
                expect(lakeActionFor(result, midway.pose)).toBe('reeling');
                expect(lakeActionIdle(result, midway.pose)).toBe(true);

                const stowed = tackleAt(reeling, 3_400 + REEL_MS, false);
                expect(stowed.pose).toBe('stowed');
                expect(reelInProgress(stowed, 3_400 + REEL_MS)).toBe(1);
                expect(lakeActionFor(result, stowed.pose)).toBe('cast');
                expect(lakeActionIdle(result, stowed.pose)).toBe(false);
                // The result phase lingers until the next cast; the tackle stays put.
                expect(tackleAt(stowed, 60_000, false)).toBe(stowed);
            });

            it(`${result} under reduced motion is stowed at once, with Cast offered`, () => {
                const stowed = tackleOnPhase(play(OUT, true), result, 3_400, true);
                expect(stowed.pose).toBe('stowed');
                expect(lakeActionFor(result, stowed.pose)).toBe('cast');
            });
        }

        it('a miss straight out of the wait reels in too', () => {
            const state = tackleOnPhase(play([['starting', 0], ['wait', 50]]), 'missed', 9_000, false);
            expect(state.pose).toBe('reeling');
        });

        it('turning reduced motion on mid-reel stows the tackle on the next frame', () => {
            const reeling = tackleOnPhase(play(OUT), 'landed', 3_400, false);
            expect(tackleAt(reeling, 3_401, true).pose).toBe('stowed');
        });

        it('the next cast starts from the stowed tackle, then flies out', () => {
            const afterCatch = play([...OUT, ['landed', 3_400]]);
            const stowed = tackleAt(afterCatch, 3_400 + REEL_MS, false);
            // FishingService.cast(): end() → idle, then start() → starting → wait.
            const idle = tackleOnPhase(stowed, 'idle', 5_000, false);
            expect(idle).toBe(stowed);
            const starting = tackleOnPhase(idle, 'starting', 5_000, false);
            expect(starting).toBe(stowed);
            expect(lakeActionFor('starting', starting.pose)).toBe('waiting');
            const wait = tackleOnPhase(starting, 'wait', 5_300, false);
            expect(wait).toEqual({ pose: 'out', sinceMs: 5_300 });
        });

        it('ending the session mid-cast or mid-reel leaves nothing in the water', () => {
            // The pond closing (FishingService.end → idle) with the line out…
            expect(tackleOnPhase(play(OUT), 'idle', 3_100, false).pose).toBe('stowed');
            // …or with the bobber on its way back.
            const reeling = tackleOnPhase(play(OUT), 'missed', 3_400, false);
            expect(tackleOnPhase(reeling, 'idle', 3_450, false).pose).toBe('stowed');
            // A lake opened again starts with the bobber on the rod.
            expect(TACKLE_AT_REST.pose).toBe('stowed');
            expect(lakeActionFor('idle', TACKLE_AT_REST.pose)).toBe('cast');
        });

        it('a result with no line out (a lake opened on one) has nothing to reel', () => {
            expect(tackleOnPhase(TACKLE_AT_REST, 'landed', 10, false)).toBe(TACKLE_AT_REST);
            expect(tackleOnPhase(TACKLE_AT_REST, 'missed', 10, false)).toBe(TACKLE_AT_REST);
        });

        it('the reel-in has its own label, and every action has a key', () => {
            expect(LAKE_ACTION_KEYS.reeling).toBe('story.fishing.ui.lake.action.reeling');
            for (const key of Object.values(LAKE_ACTION_KEYS)) expect(key).toMatch(/^story\.fishing\.ui\.lake\.action\./);
        });
    });
});
