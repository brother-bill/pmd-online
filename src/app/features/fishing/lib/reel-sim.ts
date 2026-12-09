/**
 * The reel: a hooked fish fights inside a vertical water column, and the
 * player keeps a catch band on it by HOLDING the action — holding lifts the
 * band, letting go lets it sink. While the fish is inside the band the catch
 * meter fills; outside it drains. Full lands the fish, empty loses it.
 *
 * Ported from FriendSlop's hangout reel (`HangoutFood.h` `FReelSim`,
 * `HangoutFoodData.cpp` `FReelSim::Step`): the same band physics (lift,
 * gravity, a soft bounce off the bottom), the same darting fish that picks a
 * fresh seeded depth every so often and chases it harder the harder it is,
 * and the same fill/drain meter with one free second at the start. The
 * numbers are `BALANCE.fishReel`, FriendSlop's where it says so.
 *
 * Deterministic: fixed 60 Hz steps and a seed hashed per draw (no shared RNG
 * stream is touched while reeling), so the same params and the same hold at
 * the same steps always give the same result. The reel is local to the
 * angler: nothing of it goes to peers, only the outcome's presence pose.
 */
import { BALANCE } from '../../../shared/config/balance.config';
import type { FishingRodId, FishTier } from '../../../shared/config/fishing/fishing.config';
import { clamp, clamp01 } from '../../../shared/lib/util/clamp';

/** Tier or junk — the same union the lake machine uses (no import cycle). */
export type ReelTier = FishTier | 'junk';

const R = BALANCE.fishReel;

/** One step of the sim, in seconds (FriendSlop: `FReelSim::Dt`). */
export const REEL_DT = 1 / 60;
/** One step of the sim, in milliseconds. */
export const REEL_STEP_MS = 1000 / 60;

/** Everything one reel needs, fixed when the fish is hooked. */
export interface ReelParams {
    /** Seeds the fish's darts. */
    readonly seed: number;
    /** 0 (a tiddler) .. 1 (a legend): how hard it fights. */
    readonly diff: number;
    /** The band's height as a fraction of the column (before clamping). */
    readonly zone: number;
    /** Fill-rate multiplier. */
    readonly fill: number;
    /** Drain-rate multiplier. */
    readonly drain: number;
    /** Fish speed multiplier (`BALANCE.fishReel.calm.speed`). */
    readonly speed: number;
}

/** What the HUD draws: every position is 0 (bottom) .. 1 (top) of the column. */
export interface ReelView {
    /** Bottom of the band. */
    readonly zonePos: number;
    /** Band height. */
    readonly zoneSize: number;
    /** The fish's depth. */
    readonly fish: number;
    /** The catch meter, 0..1. */
    readonly progress: number;
    readonly inZone: boolean;
    readonly holding: boolean;
    readonly diff: number;
}

export type ReelOutcome = 'caught' | 'escaped';

/** 32-bit integer hash (FriendSlop's `Hash`). */
function hash(x: number): number {
    x = (x ^ (x >>> 16)) >>> 0;
    x = Math.imul(x, 0x7feb352d) >>> 0;
    x = (x ^ (x >>> 15)) >>> 0;
    x = Math.imul(x, 0x846ca68b) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
}

/** A seeded 0..1 for draw `k` (FriendSlop's `Rand01`). */
export function reelRand01(seed: number, k: number): number {
    const mixed = (Math.imul(seed | 0, 0x9e3779b9) + Math.imul(k | 0, 0x85ebca6b)) >>> 0;
    return (hash(mixed) & 0xffffff) / 16777216;
}

/** A string's stable 32-bit hash (FNV-1a) — a species' own nudge. */
function stringHash(text: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export interface ReelParamsInput {
    tier: ReelTier;
    seed: number;
    /** The hooked species: each one fights a little harder or softer than its tier. */
    species?: string | null;
    rod?: FishingRodId | null;
}

/**
 * The reel for a hooked fish: rarer fights harder, a better rod widens the
 * band. Every reel gets `BALANCE.fishReel.calm` on top of FriendSlop's
 * numbers (owner 2026-11-20: one mechanic, as gentle as Easy reel was).
 */
export function reelParamsFor(input: ReelParamsInput): ReelParams {
    const nudge = input.species ? ((stringHash(input.species) % 1001) / 1000 - 0.5) * 2 * R.speciesSpread : 0;
    const diff = clamp01(R.tierDiff[input.tier] + nudge);
    const rodZone = input.rod ? R.rodZone[input.rod] : 0;
    return {
        seed: input.seed | 0,
        diff,
        zone: R.zoneBase - R.zonePerDiff * diff + rodZone + R.calm.zone,
        fill: R.calm.fill,
        drain: R.calm.drain,
        speed: R.calm.speed,
    };
}

/**
 * The catch band's height, as a share of the water column: the params'
 * `zone` held between `zoneMin` and `zoneMax`. What the reel plays with,
 * and what the wiki's rods table prints.
 */
export function reelZoneSize(params: Pick<ReelParams, 'zone'>): number {
    return clamp(params.zone, R.zoneMin, R.zoneMax);
}

/** The reel game, one fixed step at a time (FriendSlop `FReelSim`). */
export class ReelSim {
    zonePos = 0;
    zoneVel = 0;
    fish = 0.5;
    fishVel = 0;
    fishGoal = 0.5;
    progress: number = R.startProgress;
    stepN = 0;
    nextGoalAt = 0;
    /** The hold the last step ran with. */
    holding = false;
    /**
     * The player has held at least once this reel. Until then the meter
     * cannot fill: the fish's darts are seeded, and a band left on the
     * bottom met a low-darting fish often enough to land it with no input
     * at all (about 1 reel in 170 on an Old Rod with FriendSlop's own
     * numbers, 1 in 5 with today's calmer ones).
     */
    reeled = false;

    constructor(readonly params: ReelParams) {}

    get zoneSize(): number {
        return reelZoneSize(this.params);
    }

    get inZone(): boolean {
        return this.fish >= this.zonePos && this.fish <= this.zonePos + this.zoneSize;
    }

    get outcome(): ReelOutcome | null {
        if (this.progress >= 1) return 'caught';
        if (this.progress <= 0) return 'escaped';
        return null;
    }

    /** One 60 Hz step with the action held (or not). A finished reel does not move. */
    step(hold: boolean): void {
        if (this.outcome) return;
        this.holding = hold;
        if (hold) this.reeled = true;
        const p = this.params;
        const z = this.zoneSize;
        // The band: holding lifts it, letting go it sinks; it bumps off the bottom.
        this.zoneVel = clamp(this.zoneVel + (hold ? R.lift : R.gravity) * REEL_DT, -R.zoneMaxVel, R.zoneMaxVel);
        this.zonePos += this.zoneVel * REEL_DT;
        if (this.zonePos < 0) {
            this.zonePos = 0;
            this.zoneVel = this.zoneVel < -R.bounceMinVel ? -this.zoneVel * R.bounce : 0;
        }
        if (this.zonePos > 1 - z) {
            this.zonePos = 1 - z;
            this.zoneVel = 0;
        }
        // The fish: darts to a new depth every so often; harder fish dart sooner and faster.
        const d = p.diff;
        if (this.stepN >= this.nextGoalAt) {
            const r = reelRand01(p.seed, this.stepN * 3 + 1);
            // The first dart is always upward, so the band has to be lifted
            // from the start: a band left on the bottom never meets it there.
            this.fishGoal = this.stepN === 0 ? 0.55 + 0.4 * r : 0.04 + 0.92 * r;
            const wait = lerp(R.dartStepsEasy, R.dartStepsHard, d) * (0.5 + reelRand01(p.seed, this.stepN * 3 + 2));
            this.nextGoalAt = this.stepN + Math.max(8, Math.trunc(wait / p.speed));
        }
        const maxV = lerp(R.fishSpeedEasy, R.fishSpeedHard, d) * p.speed;
        const want = clamp((this.fishGoal - this.fish) * 4, -maxV, maxV);
        this.fishVel += (want - this.fishVel) * Math.min(1, REEL_DT * lerp(R.fishTurnEasy, R.fishTurnHard, d) * p.speed);
        this.fish = clamp01(this.fish + this.fishVel * REEL_DT);
        // The meter: fills on the fish, drains off it; a hard fish fills
        // slower and drains faster, but one dart never loses it outright.
        // Nothing fills before the first hold (`reeled`).
        const fill = R.fillRate * (1 - R.fillPerDiff * d) * p.fill;
        const drain = this.stepN < R.graceSteps ? 0 : R.drainRate * (1 + R.drainPerDiff * d) * p.drain;
        this.progress = clamp01(this.progress + (this.inZone && this.reeled ? fill : -drain) * REEL_DT);
        this.stepN++;
    }

    /** An independent copy, mid-reel (the reference controller looks ahead on one). */
    clone(): ReelSim {
        return Object.assign(new ReelSim(this.params), this);
    }

    view(): ReelView {
        return {
            zonePos: this.zonePos,
            zoneSize: this.zoneSize,
            fish: this.fish,
            progress: this.progress,
            inZone: this.inZone,
            holding: this.holding,
            diff: this.params.diff,
        };
    }
}

/**
 * The reference controller: a look-ahead on a copy of the sim. It tries
 * "hold" and "let go" for the next `horizon` steps and keeps whichever leaves
 * the band's centre nearer the fish. The sim is deterministic, so this is
 * what playing it perfectly means here. The unit specs reel with it, and so
 * does the test API's auto-reel; no player can turn it on.
 */
export function reelAutoHold(sim: ReelSim, horizon = 30): boolean {
    const cost = (hold: boolean): number => {
        const probe = sim.clone();
        let total = 0;
        for (let i = 0; i < horizon && !probe.outcome; i++) {
            probe.step(hold);
            total += Math.abs(probe.zonePos + probe.zoneSize / 2 - probe.fish);
        }
        return total;
    };
    return cost(true) < cost(false);
}
