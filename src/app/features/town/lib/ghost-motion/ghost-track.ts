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
    /**
     * When the report landed on the wall clock, for a track whose `t` is not
     * it. Phaser's frame delta is smoothed and capped, so on a slow machine
     * a game-time clock measures a gap shorter than the peer had to run in.
     */
    readonly seenAt?: number;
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
    /** The instant last drawn (`sample`'s render time), or null before the first. */
    private drawnT: number | null = null;
    /** When the newest report landed. Its snap's `t` is later when `push` paced it. */
    private landedT: number;

    /** `runPxPerSecond` is the room's own sprint pace (the club's is scaled up). */
    constructor(
        first: GhostSnap,
        private readonly tuning: InterpTuning = BALANCE.ghostInterp,
        private readonly warpPx: number = BALANCE.townGhostWarpPx,
        private readonly runPxPerSecond: number = BALANCE.walkerRunPxPerSecond,
    ) {
        this.delay = new InterpDelay(tuning);
        this.snaps.push(first);
        this.landedT = first.t;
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
     * A new report. A move no sprint explains (`reach`: a station exit, a
     * scene staging, a visit swap) empties the buffer so the body snaps
     * there instead of skating across the map. A report after a long pause
     * (a peer who stood still, then set off) holds the last position until
     * one gap before it, so the walk starts where they started it rather
     * than gliding over the whole pause. A report that came after the body
     * had already run out of track holds it until the instant last drawn:
     * it sets off from where it stands on screen, not from partway along.
     *
     * Reports sent evenly can land bunched: one is held up (a busy device,
     * a resend on the ordered channel) and the next comes right behind it.
     * Drawn by when they landed, the body crossed a whole send's ground in a
     * frame or two. So a report's place in the track is no sooner than
     * `catchUpPace` sprints could bring the body there; it runs the late
     * ground off and is back on the reports' own times after it.
     */
    push(report: GhostSnap): void {
        const prev = this.latest();
        // Never behind the newest: the same instant replaces it.
        const landed = Math.max(report.t, this.landedT);
        const gapMs = landed - this.landedT;
        this.landedT = landed;
        const moved = Math.hypot(report.x - prev.x, report.y - prev.y);
        const prevMoving = prev.mv === undefined ? moved > 0.5 : prev.mv === 1;
        this.delay.observe(landed, prevMoving);
        if (moved > this.reach(prev, report, gapMs)) {
            this.snaps.length = 0;
            this.snaps.push({ ...report, t: landed });
            return;
        }
        if (gapMs === 0) {
            this.snaps[this.snaps.length - 1] = { ...report, t: prev.t };
            return;
        }
        let holdT = this.drawnT ?? prev.t;
        if (gapMs > this.tuning.maxGapMs) {
            const lead = this.delay.medianGap() ?? this.tuning.initialMs / this.tuning.multiple;
            holdT = Math.max(holdT, prev.t + 1, landed - lead);
        }
        const held = holdT > prev.t && holdT < landed;
        const setsOffT = held ? holdT : prev.t;
        const t = Math.max(landed, setsOffT + (1_000 * moved) / (this.runPxPerSecond * this.tuning.catchUpPace));
        if (t === prev.t) {
            // Paced past this landing already, and no further to go: the
            // newest report's own state (a stop) at the same place and time.
            this.snaps[this.snaps.length - 1] = { ...report, t };
            return;
        }
        if (held) this.snaps.push({ ...prev, t: holdT });
        this.snaps.push({ ...report, t });
        while (this.snaps.length > this.tuning.maxSnaps) this.snaps.shift();
    }

    /**
     * The furthest a report may be from the one before it and still be a
     * walk: what a sprint covers in the time between them, plus `warpPx`.
     * The time counts only up to `maxGapMs` (longer is a pause), and not at
     * all for a peer standing at both ends, who sent nothing because they
     * went nowhere: such a move is a warp however long they had stood.
     */
    private reach(prev: GhostSnap, next: GhostSnap, landedGapMs: number): number {
        if (prev.mv === 0 && next.mv === 0) return this.warpPx;
        const seenGap = prev.seenAt === undefined || next.seenAt === undefined ? 0 : next.seenAt - prev.seenAt;
        const gapMs = Math.min(this.tuning.maxGapMs, Math.max(landedGapMs, seenGap));
        return this.warpPx + (this.runPxPerSecond * gapMs) / 1000;
    }

    /** Where the ghost is drawn at `now`: `delay.at(now)` in the past. */
    sample(now: number): GhostSample {
        const renderT = now - this.delay.at(now);
        this.drawnT = renderT;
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
