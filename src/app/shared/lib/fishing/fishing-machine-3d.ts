/**
 * The Lakeside 3D reel (doc 44 §2) as a pure, time-stepped state machine —
 * the sibling of fishing-machine.ts, over the SAME bite, roll and catch.
 * No three.js, no Angular, no wall clock: the caller feeds absolute
 * timestamps into tick()/press()/setPull(), so specs simulate a whole reel
 * in microseconds and the view can drive it from requestAnimationFrame.
 *
 * Phases map onto doc 27's: cast + wait → bite → strike → [wrangle →
 * timing] → landed | escaped, or missed when the strike window lapses. The
 * bracket is the 3D replacement for the 2D reel; Simple reel skips it.
 *
 * RNG: a cast consumes a FIXED number of seeded draws, all in the
 * constructor — 1 wait + fish3dWrangleSegments swim directions — whatever
 * the player does, whatever is rolled and whichever settings are on
 * (`drawsPerCast3d`). The timing phase draws nothing: its marker is a pure
 * function of time. Rarity is NOT rolled here — the caller rolls the bite
 * (fishing-roll.ts) on the 'bite' transition and hands the tier back with
 * `setTier()`, because the tier sets the wrangle's pace and the stamina.
 *
 * The accessibility settings (doc 44 §2.4) arrive in the config, never read
 * from a global: Patient holds the strike open, Simple lands on the strike,
 * and the window scale widens the timing zone (not the sweep).
 */
import type { FishTier } from '../../config/fishing.config';
import { BALANCE } from '../../config/balance.config';
import { pick, randInt } from '../dungeon/rng';

/** Doc 44 §2.3's rows: the five bite tiers plus junk/items. */
export type Fish3dTier = FishTier | 'junk';

export type FishingPhase3d =
    | 'wait'
    | 'bite'
    | 'wrangle'
    | 'timing'
    | 'landed'
    | 'escaped'
    | 'missed';

/** Where the fish swims, relative to the line. */
export type SwimDir3d = 'left' | 'right' | 'away';

/**
 * Where the rod is pulled. `forward` exists only so the stick's up half
 * means something: it is the "same side" for an `away` fish.
 */
export type RodPull3d = 'left' | 'right' | 'back' | 'forward';

/** The seeded swim table, in draw order. */
export const SWIM_DIRS_3D: readonly SwimDir3d[] = ['left', 'right', 'away'];

/** The pull that fights each swim direction (doc 44 §2.2: hold opposite). */
export const COUNTER_PULL_3D: Readonly<Record<SwimDir3d, RodPull3d>> = {
    left: 'right',
    right: 'left',
    away: 'back',
};

/** The pull that goes WITH the fish — the one that raises tension. */
const WITH_PULL: Readonly<Record<SwimDir3d, RodPull3d>> = {
    left: 'left',
    right: 'right',
    away: 'forward',
};

type PerTier = Readonly<Record<Fish3dTier, number>>;

export interface FishingMachine3dConfig {
    waitMinMs: number;
    waitMaxMs: number;
    strikeWindowMs: number;
    wrangleSegments: number;
    wrangleSegmentMs: PerTier;
    wrangleGainPerSec: number;
    wrangleTensionPerSec: number;
    wrangleSlackPerSec: number;
    timingReps: PerTier;
    timingSweepMs: PerTier;
    timingZoneFraction: PerTier;
    timingMaxMisses: number;
    /** Patient fishing: the strike window stays open until a press. */
    patient: boolean;
    /** Simple reel: the strike lands the catch — no wrangle, no timing bar. */
    simpleReel: boolean;
    /** Timing window scale (×1 / ×1.5 / ×2): multiplies the zone, not the sweep. */
    timingWindowScale: number;
}

/** The three player settings the 3D reel reads (doc 44 §2.4). */
export interface Fishing3dSettings {
    patient: boolean;
    simpleReel: boolean;
    timingWindowScale: number;
}

/** The machine's config from BALANCE plus the player's settings. */
export function fishingMachine3dConfig(settings: Fishing3dSettings): FishingMachine3dConfig {
    return {
        waitMinMs: BALANCE.fishWaitMinMs,
        waitMaxMs: BALANCE.fishWaitMaxMs,
        strikeWindowMs: BALANCE.fishStrikeWindowMs,
        wrangleSegments: BALANCE.fish3dWrangleSegments,
        wrangleSegmentMs: BALANCE.fish3dWrangleSegmentMs,
        wrangleGainPerSec: BALANCE.fish3dWrangleGainPerSec,
        wrangleTensionPerSec: BALANCE.fish3dWrangleTensionPerSec,
        wrangleSlackPerSec: BALANCE.fish3dWrangleSlackPerSec,
        timingReps: BALANCE.fish3dTimingReps,
        timingSweepMs: BALANCE.fish3dTimingSweepMs,
        timingZoneFraction: BALANCE.fish3dTimingZoneFraction,
        timingMaxMisses: BALANCE.fish3dTimingMaxMisses,
        patient: settings.patient,
        simpleReel: settings.simpleReel,
        timingWindowScale: settings.timingWindowScale,
    };
}

/**
 * The stored "Timing window" setting, validated: one of
 * fish3dTimingWindowScales, else the pointer's default (×1.5 on coarse
 * pointers — doc 27 §4.2's touch-latency reasoning).
 */
export function resolveTimingWindowScale(stored: unknown, coarsePointer: boolean): number {
    const scales: readonly number[] = BALANCE.fish3dTimingWindowScales;
    if (typeof stored === 'number' && scales.includes(stored)) return stored;
    return coarsePointer ? BALANCE.fish3dTimingWindowScaleCoarse : scales[0];
}

/** Seeded draws one 3D cast consumes, whatever happens after it. */
export function drawsPerCast3d(cfg: Pick<FishingMachine3dConfig, 'wrangleSegments'>): number {
    return 1 + Math.max(0, cfg.wrangleSegments);
}

// ─── Timing-bar math (doc 44 §2.3; promoted from the spike's spike-logic.ts) ───

/**
 * Marker position in [0, 1] after `elapsedMs`: a ping-pong sweep, bottom to
 * top in `sweepMs` and back. Linear on purpose — an eased marker lingers at
 * the ends and makes the real window depend on where the zone sits.
 */
export function timingMarker(elapsedMs: number, sweepMs: number): number {
    if (sweepMs <= 0) return 0.5;
    const phase = (((elapsedMs / sweepMs) % 2) + 2) % 2;
    return phase <= 1 ? phase : 2 - phase;
}

/**
 * Half-height of the centred green zone. The scale widens the ZONE, so at a
 * fixed sweep the time window grows by exactly the scale. Capped at the bar.
 */
export function timingZoneHalf(zoneFraction: number, windowScale: number): number {
    return Math.min(0.5, (zoneFraction * Math.max(windowScale, 0)) / 2);
}

/** Whether a stop at `marker` lands in the zone. */
export function timingHit(marker: number, zoneHalf: number): boolean {
    return Math.abs(marker - 0.5) <= zoneHalf;
}

/** The time window one pass of the marker gives, in ms. */
export function timingWindowMs(sweepMs: number, zoneHalf: number): number {
    return sweepMs * 2 * zoneHalf;
}

// ─── The machine ───

export interface FishingSnapshot3d {
    phase: FishingPhase3d;
    /** The tier the caller handed in at the bite; null before it. */
    tier: Fish3dTier | null;
    /** Wrangle progress 0..1 (1 moves on to the timing bar). */
    progress: number;
    /** Line tension 0..1 (1 snaps the line). */
    tension: number;
    /** The fish's current swim direction during the wrangle, else null. */
    swim: SwimDir3d | null;
    /** Index of the current swim segment (grows past the script; it loops). */
    segment: number;
    /** The rod as the player holds it right now. */
    pull: RodPull3d | null;
    /** Timing marker 0..1 (bottom → top), 0 outside the timing phase. */
    marker: number;
    /** Half-height of the green zone, window scale applied. */
    zoneHalf: number;
    /** Stops still needed to land it. */
    stopsLeft: number;
    /** Stops the tier needs in all. */
    stopsTotal: number;
    /** Misses so far this timing phase. */
    misses: number;
    /** The last stop's result, for the pip/flash feedback; null before one. */
    lastStop: 'hit' | 'miss' | null;
}

export class FishingMachine3d {
    private phase: FishingPhase3d = 'wait';
    private phaseStartMs: number;
    private lastTickMs: number;
    private readonly waitMs: number;
    /** The pre-drawn swim script, one seeded direction per segment. */
    private readonly swimScript: readonly SwimDir3d[];
    private tier: Fish3dTier | null = null;
    private pull: RodPull3d | null = null;
    private progress = 0;
    private tension = 0;
    /** When the current timing sweep started (restarts at every stop). */
    private sweepStartMs = 0;
    private stopsLeft = 0;
    private misses = 0;
    private lastStop: 'hit' | 'miss' | null = null;

    constructor(
        private readonly cfg: FishingMachine3dConfig,
        nowMs: number,
    ) {
        this.phaseStartMs = nowMs;
        this.lastTickMs = nowMs;
        // Fixed draw count per cast: 1 wait + wrangleSegments directions,
        // always — even under Simple reel, which never swims them.
        this.waitMs = cfg.waitMinMs + randInt(Math.max(1, cfg.waitMaxMs - cfg.waitMinMs + 1));
        const script: SwimDir3d[] = [];
        for (let i = 0; i < cfg.wrangleSegments; i++) script.push(pick(SWIM_DIRS_3D));
        this.swimScript = script;
    }

    /** The pre-drawn swim script (the view can foreshadow it; specs pin it). */
    get script(): readonly SwimDir3d[] {
        return this.swimScript;
    }

    snapshot(): FishingSnapshot3d {
        const tier = this.effectiveTier();
        const timing = this.phase === 'timing';
        return {
            phase: this.phase,
            tier: this.tier,
            progress: Math.min(1, this.progress),
            tension: Math.min(1, this.tension),
            swim: this.phase === 'wrangle' ? this.swimAt(this.lastTickMs) : null,
            segment: this.phase === 'wrangle' ? this.segmentAt(this.lastTickMs) : 0,
            pull: this.pull,
            marker: timing
                ? timingMarker(this.lastTickMs - this.sweepStartMs, this.cfg.timingSweepMs[tier])
                : 0,
            zoneHalf: this.zoneHalf(tier),
            stopsLeft: this.stopsLeft,
            stopsTotal: this.cfg.timingReps[tier],
            misses: this.misses,
            lastStop: this.lastStop,
        };
    }

    /**
     * The bite's rolled tier. Call it on the 'bite' transition, before the
     * strike can land — the wrangle pace and the stamina come from it. A
     * strike without one plays at the common pace rather than stalling.
     */
    setTier(tier: Fish3dTier): void {
        if (this.phase === 'wait' || this.phase === 'bite') this.tier = tier;
    }

    /** Advance the clock. Returns the phase after the step. */
    tick(nowMs: number): FishingPhase3d {
        const fromMs = this.lastTickMs;
        nowMs = Math.max(fromMs, nowMs);
        this.lastTickMs = nowMs;
        switch (this.phase) {
            case 'wait':
                // A suspended tab that overslept the wait still gets its bite
                // window from the moment the bite is first observable.
                if (nowMs - this.phaseStartMs >= this.waitMs) this.enter('bite', nowMs);
                break;
            case 'bite':
                // Patient fishing holds the window open — same odds, no timer.
                if (!this.cfg.patient && nowMs - this.phaseStartMs > this.cfg.strikeWindowMs) {
                    this.enter('missed', nowMs);
                }
                break;
            case 'wrangle':
                this.stepWrangle(fromMs, nowMs);
                break;
            default:
                // The timing marker is a function of time: nothing to integrate.
                break;
        }
        return this.phase;
    }

    /** Confirm pressed: the strike, or a timing-bar stop. */
    press(nowMs: number): FishingPhase3d {
        this.tick(nowMs);
        if (this.phase === 'bite') {
            this.enter(this.cfg.simpleReel ? 'landed' : 'wrangle', nowMs);
            return this.phase;
        }
        if (this.phase === 'timing') this.stop(nowMs);
        return this.phase;
    }

    /**
     * The rod's direction from here on (null = slack). Integrates the time
     * up to `nowMs` under the OLD pull first, so a frame never credits its
     * whole interval to the new one.
     */
    setPull(pull: RodPull3d | null, nowMs: number): FishingPhase3d {
        this.tick(nowMs);
        this.pull = pull;
        return this.phase;
    }

    private enter(phase: FishingPhase3d, nowMs: number): void {
        this.phase = phase;
        this.phaseStartMs = nowMs;
        if (phase === 'wrangle') {
            this.progress = 0;
            this.tension = 0;
        }
        if (phase === 'timing') {
            this.sweepStartMs = nowMs;
            this.stopsLeft = this.cfg.timingReps[this.effectiveTier()];
            this.misses = 0;
            this.lastStop = null;
        }
    }

    private effectiveTier(): Fish3dTier {
        return this.tier ?? 'common';
    }

    private zoneHalf(tier: Fish3dTier): number {
        return timingZoneHalf(this.cfg.timingZoneFraction[tier], this.cfg.timingWindowScale);
    }

    private segmentMs(): number {
        return Math.max(1, this.cfg.wrangleSegmentMs[this.effectiveTier()]);
    }

    private segmentAt(nowMs: number): number {
        return Math.max(0, Math.floor((nowMs - this.phaseStartMs) / this.segmentMs()));
    }

    private swimAt(nowMs: number): SwimDir3d {
        return this.swimOf(this.segmentAt(nowMs));
    }

    private swimOf(segment: number): SwimDir3d {
        const script = this.swimScript;
        // A zero-segment config never swims anywhere but away.
        if (script.length === 0) return 'away';
        return script[segment % script.length];
    }

    /**
     * Integrate the wrangle, split at every segment edge the frame crosses.
     * The segment is COUNTED across the edges, never re-derived from the
     * time: with fractional timestamps (performance.now() in a browser) a
     * time sitting exactly on an edge can floor to the segment before it,
     * and re-deriving it gave the same edge back forever — the loop never
     * advanced and the tab hung.
     */
    private stepWrangle(fromMs: number, nowMs: number): void {
        const segMs = this.segmentMs();
        let segment = this.segmentAt(fromMs);
        while (this.phase === 'wrangle' && fromMs < nowMs) {
            const nextEdge = this.phaseStartMs + (segment + 1) * segMs;
            const toMs = Math.min(nowMs, nextEdge);
            if (toMs > fromMs) this.integrateWrangle(fromMs, toMs, this.swimOf(segment));
            fromMs = Math.max(fromMs, toMs);
            if (toMs >= nextEdge) segment++;
        }
    }

    /** One stretch with a constant swim direction and a constant pull. */
    private integrateWrangle(fromMs: number, toMs: number, swim: SwimDir3d): void {
        const dtSec = (toMs - fromMs) / 1000;
        if (this.pull === COUNTER_PULL_3D[swim]) {
            const gain = this.cfg.wrangleGainPerSec;
            const needSec = gain > 0 ? (1 - this.progress) / gain : Infinity;
            if (needSec <= dtSec) {
                // The exact crossing time, so the timing sweep starts at the
                // same instant whatever the frame rate.
                this.progress = 1;
                this.enter('timing', fromMs + needSec * 1000);
                return;
            }
            this.progress += gain * dtSec;
        } else if (this.pull === WITH_PULL[swim]) {
            const rise = this.cfg.wrangleTensionPerSec;
            const needSec = rise > 0 ? (1 - this.tension) / rise : Infinity;
            if (needSec <= dtSec) {
                this.tension = 1;
                this.enter('escaped', fromMs + needSec * 1000);
                return;
            }
            this.tension += rise * dtSec;
        } else {
            // Slack, or a sideways pull that neither fights nor follows it.
            this.progress = Math.max(0, this.progress - this.cfg.wrangleSlackPerSec * dtSec);
        }
    }

    /** A timing-bar stop (D5 b): hits spend stamina, misses are bounded. */
    private stop(nowMs: number): void {
        const tier = this.effectiveTier();
        const marker = timingMarker(nowMs - this.sweepStartMs, this.cfg.timingSweepMs[tier]);
        if (timingHit(marker, this.zoneHalf(tier))) {
            this.lastStop = 'hit';
            this.stopsLeft--;
            if (this.stopsLeft <= 0) {
                this.enter('landed', nowMs);
                return;
            }
        } else {
            this.lastStop = 'miss';
            this.misses++;
            if (this.misses > this.cfg.timingMaxMisses) {
                this.enter('escaped', nowMs);
                return;
            }
        }
        // Every stop restarts the sweep from the bottom.
        this.sweepStartMs = nowMs;
    }
}
