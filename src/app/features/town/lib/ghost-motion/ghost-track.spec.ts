import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { GhostTrack, InterpDelay } from './ghost-track';

const tuning = BALANCE.ghostInterp;

/** Feed a walker's reports `gapMs` apart; return the delay's target. */
function settleOn(gaps: readonly number[]): InterpDelay {
    const delay = new InterpDelay();
    let t = 0;
    delay.observe(t, true);
    for (const gap of gaps) {
        t += gap;
        delay.observe(t, true);
    }
    return delay;
}

/**
 * A walker at `pxPerMs`, reporting on `arrivals` (ms), drawn every `frameMs`
 * until `untilMs`: the drawn x per frame.
 */
function walk(arrivals: readonly number[], pxPerMs: number, frameMs: number, untilMs: number, sentAt = arrivals) {
    const track = new GhostTrack({ t: arrivals[0], x: sentAt[0] * pxPerMs, y: 0, mv: 1 });
    let next = 1;
    const xs: { t: number; x: number }[] = [];
    for (let now = arrivals[0]; now <= untilMs; now += frameMs) {
        while (next < arrivals.length && arrivals[next] <= now) {
            track.push({ t: arrivals[next], x: sentAt[next] * pxPerMs, y: 0, mv: 1 });
            next++;
        }
        xs.push({ t: now, x: track.sample(now).x });
    }
    return xs;
}

/** Frames (after `fromMs`) on which a walking body did not move: a stall. */
function stalls(xs: readonly { t: number; x: number }[], fromMs: number): number {
    let count = 0;
    for (let i = 1; i < xs.length; i++) if (xs[i].t >= fromMs && xs[i].x - xs[i - 1].x <= 1e-9) count++;
    return count;
}

describe('InterpDelay: the delay follows the reports actually arriving (owner 2026-12-03)', () => {
    it('starts at initialMs until minSamples gaps are in', () => {
        expect(settleOn([]).target()).toBe(tuning.initialMs);
        expect(settleOn(Array(tuning.minSamples - 1).fill(100)).target()).toBe(tuning.initialMs);
    });

    it("is twice the median gap: 200 ms over Zosma's 100 ms tick, 400 over a 200 ms party link", () => {
        expect(settleOn(Array(10).fill(100)).target()).toBe(200);
        expect(settleOn(Array(10).fill(200)).target()).toBe(400);
        // A dropped tick now and then (200 among 100s) does not move a median.
        expect(settleOn([100, 100, 200, 100, 100, 100, 200, 100, 100]).target()).toBe(200);
    });

    it('never goes under the floor nor over the ceiling', () => {
        expect(settleOn(Array(10).fill(20)).target()).toBe(tuning.floorMs);
        expect(settleOn(Array(10).fill(900)).target()).toBe(tuning.ceilMs);
    });

    it("ignores a standing peer's gaps and a pause longer than maxGapMs", () => {
        const delay = new InterpDelay();
        // Standing: heartbeats 3 s apart, never measured.
        for (let t = 0; t <= 12_000; t += 3_000) delay.observe(t, false);
        expect(delay.medianGap()).toBeNull();
        // Walking, one long pause in among 100 ms gaps.
        let t = 20_000;
        for (const gap of [100, 100, tuning.maxGapMs + 1, 100, 100]) delay.observe((t += gap), true);
        expect(delay.medianGap()).toBe(100);
    });

    it('eases a change of delay at slewUp / slewDown ms per ms, never jumping', () => {
        const delay = new InterpDelay();
        expect(delay.at(0)).toBe(tuning.initialMs);
        let t = 0;
        delay.observe(t, true);
        for (let i = 0; i < 10; i++) delay.observe((t += 200), true);
        expect(delay.target()).toBe(400);
        // 100 ms later: up by 100 × slewUp, not all the way.
        expect(delay.at(100)).toBeCloseTo(tuning.initialMs + 100 * tuning.slewUp, 6);
        expect(delay.at(10_000)).toBe(400);
        for (let i = 0; i < 15; i++) delay.observe((t += 100), true);
        expect(delay.target()).toBe(200);
        expect(delay.at(10_100)).toBeCloseTo(400 - 100 * tuning.slewDown, 6);
        expect(delay.at(20_000)).toBe(200);
    });
});

describe('GhostTrack: a walker drawn between reports', () => {
    const frameMs = 1000 / 60;
    const pxPerMs = 0.1; // 100 px/s, the town walk.

    it('the old fixed 120 ms delay stalled on every 200 ms report; the adaptive one never does', () => {
        // The 2026-12-03 trace: reports every 200 ms (a 100 ms tick that
        // carried nothing every other time).
        const arrivals = Array.from({ length: 31 }, (_, i) => i * 200);
        const fixed = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 }, { ...tuning, initialMs: 120, floorMs: 120, ceilMs: 120 });
        let next = 1;
        const fixedXs: { t: number; x: number }[] = [];
        for (let now = 0; now <= 6_000; now += frameMs) {
            while (next < arrivals.length && arrivals[next] <= now) fixed.push({ t: arrivals[next], x: arrivals[next++] * pxPerMs, y: 0, mv: 1 });
            fixedXs.push({ t: now, x: fixed.sample(now).x });
        }
        const adaptive = walk(arrivals, pxPerMs, frameMs, 6_000);
        // Past the first second (the delay has learned the rhythm).
        // The fixed one stood still on over a quarter of its frames.
        expect(stalls(fixedXs, 1_000)).toBeGreaterThan(0.25 * fixedXs.filter(at => at.t >= 1_000).length);
        expect(stalls(adaptive, 1_000)).toBe(0);
    });

    it('moves at the walker\'s own pace once settled, at 30, 60 and 144 fps', () => {
        const arrivals = Array.from({ length: 51 }, (_, i) => i * 100);
        for (const fps of [30, 60, 144]) {
            const xs = walk(arrivals, pxPerMs, 1000 / fps, 5_000);
            for (let i = 1; i < xs.length; i++) {
                if (xs[i].t < 1_500) continue;
                const speed = (xs[i].x - xs[i - 1].x) / (xs[i].t - xs[i - 1].t);
                expect(speed).toBeCloseTo(pxPerMs, 6);
            }
        }
    });

    it('holds where a walker stopped, and sets off from there after a pause', () => {
        const track = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 });
        for (let t = 100; t <= 500; t += 100) track.push({ t, x: t * pxPerMs, y: 0, mv: t === 500 ? 0 : 1 });
        // Long after: at the last report, idle.
        expect(track.sample(3_000)).toMatchObject({ x: 50, moving: false });
        // Set off again 5 s later: the walk starts at 50, not halfway along the pause.
        track.push({ t: 5_500, x: 60, y: 0, mv: 1 });
        const at = track.sample(5_500 + 10);
        expect(at.x).toBe(50);
    });

    it('snaps across a warp instead of gliding over the map', () => {
        const track = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 });
        track.push({ t: 100, x: 10, y: 0, mv: 1 });
        // Further than the 100 ms at a sprint, and the headroom, allow.
        const far = 10 + BALANCE.townGhostWarpPx + BALANCE.walkerRunPxPerSecond * 0.1 + 1;
        track.push({ t: 200, x: far, y: 0, mv: 0 });
        expect(track.length).toBe(1);
        expect(track.sample(200).x).toBe(far);
    });

    describe('a gap in a sprinter\'s reports (#7826)', () => {
        const sprint = BALANCE.walkerRunPxPerSecond / 1000;

        for (const gapMs of [700, 850, 1_000]) {
            for (const everyMs of [100, 200]) {
                it(`glides over a ${gapMs} ms gap between ${everyMs} ms reports, never jumping`, () => {
                    // Two seconds of reports, the gap, and two seconds more.
                    const before = Array.from({ length: 2_000 / everyMs + 1 }, (_, i) => i * everyMs);
                    const arrivals = [...before, ...before.map(t => 2_000 + gapMs + t)];
                    // The case itself: the old rule read this move as a warp.
                    expect(gapMs * sprint).toBeGreaterThan(BALANCE.townGhostWarpPx);
                    const xs = walk(arrivals, sprint, frameMs, 4_000 + gapMs);
                    // At worst the whole gap's ground in the delay the body is
                    // drawn behind by (two reports, or less a frame of it).
                    const catchUp = (gapMs * sprint) / (2 * everyMs - frameMs);
                    for (let i = 1; i < xs.length; i++) {
                        const step = xs[i].x - xs[i - 1].x;
                        expect(step).toBeGreaterThanOrEqual(0);
                        expect(step).toBeLessThanOrEqual(catchUp * frameMs + 1e-6);
                    }
                    // And it is back at the walker's own pace after it.
                    const [a, b] = xs.slice(-2);
                    expect((b.x - a.x) / (b.t - a.t)).toBeCloseTo(sprint, 6);
                });
            }
        }

        it('still snaps when the move is further than a sprint in that gap', () => {
            const far = sprint * 700 + BALANCE.townGhostWarpPx + 1;
            const track = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 });
            track.push({ t: 700, x: far, y: 0, mv: 1 });
            expect(track.length).toBe(1);
            expect(track.sample(700).x).toBe(far);
        });

        it('a long silence earns no more than maxGapMs of sprint, and a peer who only stood earns none', () => {
            const walker = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 });
            walker.push({ t: 60_000, x: sprint * tuning.maxGapMs + BALANCE.townGhostWarpPx + 1, y: 0, mv: 1 });
            expect(walker.length).toBe(1);
            const stander = new GhostTrack({ t: 0, x: 0, y: 0, mv: 0 });
            stander.push({ t: 3_000, x: BALANCE.townGhostWarpPx + 1, y: 0, mv: 0 });
            expect(stander.length).toBe(1);
        });

        it('times the gap on the wall clock when the track\'s own clock ran slow', () => {
            // A second of sprint that a capped game clock counted as 200 ms.
            const x = sprint * 1_000 + BALANCE.townGhostWarpPx - 1;
            const track = new GhostTrack({ t: 0, seenAt: 50_000, x: 0, y: 0, mv: 1 });
            track.sample(0);
            track.push({ t: 200, seenAt: 51_000, x, y: 0, mv: 1 });
            expect(track.length).toBeGreaterThan(1);
            expect(track.sample(200).x).toBeLessThan(x);
        });

        it('snaps by the pace of the room: the club\'s sprint is scaled up', () => {
            const x = 3 * sprint * 700;
            const push = (pace?: number) => {
                const track = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 }, tuning, BALANCE.townGhostWarpPx, pace);
                track.push({ t: 700, x, y: 0, mv: 1 });
                return track.length;
            };
            expect(push()).toBe(1);
            expect(push(3 * BALANCE.walkerRunPxPerSecond)).toBe(2);
        });
    });

    describe('reports that land bunched: one held up, the next right behind it', () => {
        const everyMs = 200; // The party link's send gap.
        const sentAt = Array.from({ length: 31 }, (_, i) => i * everyMs);
        /** Report 10 lands `lateMs` late; the link keeps order, so none overtakes it. */
        const bunched = (lateMs: number) => sentAt.map((t, i) => (i < 10 ? t : Math.max(t, sentAt[10] + lateMs)));
        const sprint = BALANCE.walkerRunPxPerSecond / 1000;
        /** The fastest a body is drawn: the catch-up, while its delay settles down. */
        const fastest = sprint * tuning.catchUpPace * (1 + tuning.slewDown);

        for (const [pace, speed] of [['walk', BALANCE.walkerWalkPxPerSecond / 1000], ['sprint', sprint]] as const) {
            for (const fps of [30, 60]) {
                it(`a ${pace} at ${fps} fps catches up at a run, never in a jump, and is soon back at its own pace`, () => {
                    for (const lateMs of [100, 150, 170, 190, 199, 380, 399, 590]) {
                        const xs = walk(bunched(lateMs), speed, 1000 / fps, 6_000, sentAt);
                        for (let i = 1; i < xs.length; i++) {
                            const step = xs[i].x - xs[i - 1].x;
                            expect(step, `${lateMs} ms late, at ${xs[i].t}`).toBeGreaterThanOrEqual(0);
                            expect(step, `${lateMs} ms late, at ${xs[i].t}`).toBeLessThanOrEqual((fastest * 1000) / fps + 1e-6);
                        }
                        const [a, b] = xs.slice(-2);
                        expect((b.x - a.x) / (b.t - a.t), `${lateMs} ms late, afterwards`).toBeCloseTo(speed, 6);
                        // No further behind than the delay: the lateness is not carried on.
                        expect(b.x).toBeCloseTo((b.t - 2 * everyMs) * speed, 6);
                    }
                });
            }
        }

        it('a stop right behind a late report ends the walk where it ended', () => {
            const track = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 });
            for (let t = 200; t <= 1_000; t += 200) track.push({ t, x: t * sprint, y: 0, mv: 1 });
            track.push({ t: 1_390, x: 1_200 * sprint, y: 0, mv: 1 });
            track.push({ t: 1_400, x: 1_400 * sprint, y: 0, mv: 1 });
            // Same place, standing now: it lands before the paced report's own time.
            track.push({ t: 1_410, x: 1_400 * sprint, y: 0, mv: 0 });
            expect(track.latest()).toMatchObject({ x: 1_400 * sprint, mv: 0 });
            expect(track.latest().t).toBeGreaterThan(1_410);
            expect(track.sample(3_000)).toMatchObject({ x: 1_400 * sprint, moving: false });
        });

        it('measures the link by when reports landed, not by where they were paced to', () => {
            const track = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 });
            for (const t of [190, 200, 390, 400, 590]) track.push({ t, x: t * sprint * 2, y: 0, mv: 1 });
            // Gaps of 190, 10, 190, 10 and 190.
            expect(track.delay.medianGap()).toBe(190);
        });
    });

    it('reports the facing and walk of the segment drawn, and its delta', () => {
        const track = new GhostTrack({ t: 0, x: 0, y: 0, dir: 'right', mv: 1 });
        track.push({ t: 100, x: 10, y: 0, dir: 'right', mv: 1 });
        track.push({ t: 200, x: 10, y: 10, dir: 'down', mv: 1 });
        const at = track.sample(100 + tuning.initialMs + 50);
        expect(at).toMatchObject({ dir: 'down', moving: true, dx: 0, dy: 10 });
    });

    it('keeps at most maxSnaps reports', () => {
        const track = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 });
        for (let t = 10; t <= 1_000; t += 10) track.push({ t, x: t * 0.01, y: 0, mv: 1 });
        expect(track.length).toBe(tuning.maxSnaps);
    });

    it('a report stamped no later than the newest replaces it', () => {
        const track = new GhostTrack({ t: 0, x: 0, y: 0, mv: 1 });
        track.push({ t: 100, x: 10, y: 0, mv: 1 });
        track.push({ t: 100, x: 12, y: 0, mv: 1 });
        track.push({ t: 90, x: 13, y: 0, mv: 1 });
        expect(track.length).toBe(2);
        expect(track.latest()).toMatchObject({ t: 100, x: 13 });
    });
});
