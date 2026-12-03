import { BALANCE } from '../../../../shared/config/balance.config';
import type { Direction8 } from '../../../../shared/types/grid';

/**
 * A peer's ghost drawn a little in the past, between two of their reports
 * (entity interpolation, doc 10 §2): the square's ghosts and every
 * `PeerGhostLayer` room's (the districts, the plot, the Stadium).
 *
 * The delay is the one number that decides whether that works. Drawn too
 * close to the present, the body reaches the newest report before the next
 * one lands, stops, and lurches on when it does. The square's fixed 120 ms
 * was tuned for a 50 ms send; since #2159 the party paces presence at
 * 200 ms and Zosma's relay coalesces onto a 100 ms tick, so with 30+ players
 * every ghost stopped and lurched (owner 2026-12-03). `InterpDelay` follows
 * the gaps between reports actually arriving instead (`BALANCE.ghostInterp`).
 *
 * Clock-agnostic and Phaser-free: the square stamps with the wall clock (a
 * world peer's `lastSeen` is its relay tick's time, `TickClock`), the ghost
 * layer with its own game-time clock, and a spec with plain numbers.
 */

/** One position report, stamped on the track's clock. */
export interface GhostSnap {
    readonly t: number;
    readonly x: number;
    readonly y: number;
    readonly dir?: Direction8;
    readonly mv?: number;
}

/** Where a ghost is drawn at one instant. */
export interface GhostSample {
    readonly x: number;
    readonly y: number;
    /** Walking: the sender's `mv` when it reports one, else the segment moves. */
    readonly moving: boolean;
    /** The facing the segment reported, or undefined when the peer sends none. */
    readonly dir: Direction8 | undefined;
    /** The segment's own delta (to infer a facing from), 0 when there is no segment. */
    readonly dx: number;
    readonly dy: number;
}

/** `BALANCE.ghostInterp`'s shape, widened to numbers so a spec can try another. */
export type GhostInterpTuning = { readonly [K in keyof typeof BALANCE.ghostInterp]: number };
type InterpTuning = GhostInterpTuning;

/** The running median of the gaps between a walking peer's reports, and the delay it asks for. */
export class InterpDelay {
    private readonly gaps: number[] = [];
    private lastT: number | null = null;
    private lastMoving = false;
    private targetMs: number;
    private currentMs: number;
    private easedAt: number | null = null;

    constructor(private readonly tuning: InterpTuning = BALANCE.ghostInterp) {
        this.targetMs = tuning.initialMs;
        this.currentMs = tuning.initialMs;
    }

    /**
     * A report stamped `t`. `moving` is whether the peer was walking at the
     * report before it: only a walker's gaps are the link's rhythm, since a
     * peer standing still sends nothing until the heartbeat.
     */
    observe(t: number, moving: boolean): void {
        if (this.lastT !== null && this.lastMoving) {
            const gap = t - this.lastT;
            if (gap > 0 && gap <= this.tuning.maxGapMs) {
                this.gaps.push(gap);
                if (this.gaps.length > this.tuning.window) this.gaps.shift();
                this.targetMs = this.computeTarget();
            }
        }
        this.lastT = t;
        this.lastMoving = moving;
    }

    /** The median gap measured so far, or null before `minSamples` of them. */
    medianGap(): number | null {
        if (this.gaps.length < this.tuning.minSamples) return null;
        const sorted = [...this.gaps].sort((a, b) => a - b);
        const mid = sorted.length >> 1;
        return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    /** The delay the measured gaps ask for. */
    target(): number {
        return this.targetMs;
    }

    /** The delay to draw with at `now`: eased toward `target`, never jumped. */
    at(now: number): number {
        const dt = this.easedAt === null ? 0 : Math.max(0, now - this.easedAt);
        this.easedAt = now;
        const target = this.targetMs;
        if (this.currentMs < target) this.currentMs = Math.min(target, this.currentMs + dt * this.tuning.slewUp);
        else if (this.currentMs > target) this.currentMs = Math.max(target, this.currentMs - dt * this.tuning.slewDown);
        return this.currentMs;
    }

    private computeTarget(): number {
        const median = this.medianGap();
        if (median === null) return this.tuning.initialMs;
        const { floorMs, ceilMs, multiple } = this.tuning;
        return Math.min(ceilMs, Math.max(floorMs, median * multiple));
    }
}

/** One ghost's reports and the delay it is drawn at. */
export class GhostTrack {
    private readonly snaps: GhostSnap[] = [];
    readonly delay: InterpDelay;

    constructor(
        first: GhostSnap,
        private readonly tuning: InterpTuning = BALANCE.ghostInterp,
        private readonly warpPx: number = BALANCE.townGhostWarpPx,
    ) {
        this.delay = new InterpDelay(tuning);
        this.snaps.push(first);
        this.delay.observe(first.t, first.mv === 1);
    }

    /** How many reports are held (a spec's window onto the buffer). */
    get length(): number {
        return this.snaps.length;
    }

    /** The newest report. */
    latest(): GhostSnap {
        return this.snaps[this.snaps.length - 1];
    }

    /**
     * A new report. A jump wider than `warpPx` (a station exit, a scene
     * staging, a visit swap) empties the buffer so the body snaps there
     * instead of skating across the map. A report after a long pause (a
     * peer who stood still, then set off) holds the last position until
     * one gap before it, so the walk starts where they started it rather
     * than gliding over the whole pause.
     */
    push(report: GhostSnap): void {
        const prev = this.latest();
        let snap = report;
        // Never behind the newest: the same instant replaces it.
        if (snap.t <= prev.t) snap = { ...snap, t: prev.t };
        const moved = Math.hypot(snap.x - prev.x, snap.y - prev.y);
        const prevMoving = prev.mv === undefined ? moved > 0.5 : prev.mv === 1;
        this.delay.observe(snap.t, prevMoving);
        if (moved > this.warpPx) {
            this.snaps.length = 0;
            this.snaps.push(snap);
            return;
        }
        if (snap.t === prev.t) {
            this.snaps[this.snaps.length - 1] = snap;
            return;
        }
        if (snap.t - prev.t > this.tuning.maxGapMs) {
            const lead = this.delay.medianGap() ?? this.tuning.initialMs / this.tuning.multiple;
            const holdT = Math.max(prev.t + 1, snap.t - lead);
            if (holdT < snap.t) this.snaps.push({ ...prev, t: holdT });
        }
        this.snaps.push(snap);
        while (this.snaps.length > this.tuning.maxSnaps) this.snaps.shift();
    }

    /** Where the ghost is drawn at `now`: `delay.at(now)` in the past. */
    sample(now: number): GhostSample {
        const renderT = now - this.delay.at(now);
        const snaps = this.snaps;
        // Drop history well behind the render time (keep one anchor).
        while (snaps.length > 2 && snaps[1].t <= renderT) snaps.shift();
        const s0 = snaps[0];
        const s1 = snaps.length > 1 ? snaps[1] : undefined;
        let x = s0.x;
        let y = s0.y;
        let moving = false;
        let f = 0;
        if (s1 && renderT > s0.t) {
            f = Math.min(1, (renderT - s0.t) / Math.max(1, s1.t - s0.t));
            x = s0.x + (s1.x - s0.x) * f;
            y = s0.y + (s1.y - s0.y) * f;
            moving = f < 1 && Math.hypot(s1.x - s0.x, s1.y - s0.y) > 0.5;
        }
        // Sender-reported walk state beats the positional guess: it can't
        // flap idle/walk on buffer underruns or sub-pixel segments. At the
        // end of the last segment the newest report's own state holds, so a
        // peer who stopped stands rather than walking on the spot.
        const seg = s1 ?? s0;
        if (seg.mv !== undefined) moving = s1 && f >= 1 ? s1.mv === 1 : s0.mv === 1 || s1?.mv === 1;
        return {
            x,
            y,
            moving,
            dir: seg.dir,
            dx: s1 ? s1.x - s0.x : 0,
            dy: s1 ? s1.y - s0.y : 0,
        };
    }
}
