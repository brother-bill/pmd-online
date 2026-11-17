/**
 * The 3D pond's small, time-stepped fishing state machine: wait → bite →
 * reel → landed / missed. Rarity and the catch are still rolled by
 * FishingService at the bite; the strike hooks that same catch, and the reel
 * (`reel-sim.ts`, FriendSlop's hold-to-lift band) decides whether it lands.
 * The reel is played on fixed 60 Hz steps against the wall clock, so a frame
 * that arrives late plays the steps it missed with the hold as it was.
 */
import type { FishingRodId, FishTier } from '../../../shared/config/fishing/fishing.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { randInt } from '../../../shared/lib/util/rng';
import { REEL_STEP_MS, ReelSim, type ReelView, reelAutoHold, reelParamsFor } from './reel-sim';

export type Fish3dTier = FishTier | 'junk';
export type FishingPhase3d = 'wait' | 'bite' | 'reel' | 'landed' | 'missed';

export interface FishingMachine3dConfig {
    waitMinMs: number;
    waitMaxMs: number;
    strikeWindowMs: number;
    /** The rod in hand: a better one widens the reel's band. */
    rod: FishingRodId | null;
    /** Easy reel: a wider band and a calmer fish. */
    easyReel: boolean;
}

/** The player's settings the machine reads. */
export interface Fishing3dSettings {
    /** Patient fishing: the bite waits for the strike, however long it takes. */
    patient: boolean;
    /** Easy reel (assist): a wider band, a calmer fish, a gentler meter. */
    easyReel?: boolean;
    rod?: FishingRodId | null;
}

/**
 * The machine's config from BALANCE plus the player's settings. Patient
 * fishing is an unbounded strike window, not a longer one: WCAG 2.2.1 asks
 * that a time limit can be turned off, and the odds are rolled at the bite
 * either way, so nothing about the catch changes.
 */
export function fishingMachine3dConfig(
    settings: Fishing3dSettings = { patient: false },
): FishingMachine3dConfig {
    return {
        waitMinMs: BALANCE.fishWaitMinMs,
        waitMaxMs: BALANCE.fishWaitMaxMs,
        strikeWindowMs: settings.patient ? Number.POSITIVE_INFINITY : BALANCE.fishStrikeWindowMs,
        rod: settings.rod ?? null,
        easyReel: settings.easyReel === true,
    };
}

export interface FishingSnapshot3d {
    phase: FishingPhase3d;
    /** The tier supplied by FishingService at the bite, null before it. */
    tier: Fish3dTier | null;
    /** The reel while it runs (and its last frame after), null before the strike. */
    reel: ReelView | null;
    /** A `missed` that came off the reel: the fish was hooked and got away. */
    escaped: boolean;
}

export class FishingMachine3d {
    private phase: FishingPhase3d = 'wait';
    private phaseStartMs: number;
    private lastTickMs: number;
    private readonly waitMs: number;
    private tier: Fish3dTier | null = null;
    private species: string | null = null;
    private reel: ReelSim | null = null;
    /** Reel time owed to the sim, in ms, not yet a whole step. */
    private reelAccMs = 0;
    private holding = false;
    private escaped = false;
    /** Test seam: the reference controller plays the reel (`reelAutoHold`). */
    private autoReel = false;

    constructor(
        private readonly config: FishingMachine3dConfig,
        nowMs: number,
    ) {
        this.phaseStartMs = this.lastTickMs = nowMs;
        this.waitMs =
            config.waitMinMs + randInt(Math.max(1, config.waitMaxMs - config.waitMinMs + 1));
    }

    snapshot(): FishingSnapshot3d {
        return { phase: this.phase, tier: this.tier, reel: this.reel?.view() ?? null, escaped: this.escaped };
    }

    /** The bite's roll: its tier (and species, which tunes the fight). */
    setTier(tier: Fish3dTier, species: string | null = null): void {
        if (this.phase === 'wait' || this.phase === 'bite') {
            this.tier = tier;
            this.species = species;
        }
    }

    tick(nowMs: number): FishingPhase3d {
        const elapsed = Math.max(0, nowMs - this.lastTickMs);
        nowMs = Math.max(this.lastTickMs, nowMs);
        this.lastTickMs = nowMs;
        if (this.phase === 'wait' && nowMs - this.phaseStartMs >= this.waitMs) {
            this.enter('bite', nowMs);
        } else if (
            this.phase === 'bite' &&
            nowMs - this.phaseStartMs >= this.config.strikeWindowMs
        ) {
            this.enter('missed', nowMs);
        } else if (this.phase === 'reel') {
            this.runReel(elapsed, nowMs);
        }
        return this.phase;
    }

    /** The strike: during the bite window it hooks the fish and the reel begins. */
    press(nowMs: number): FishingPhase3d {
        this.tick(nowMs);
        if (this.phase === 'bite') {
            // One seeded draw for the reel's own seed; the reel itself draws
            // nothing more from the shared stream.
            const seed = randInt(0x7fffffff);
            this.reel = new ReelSim(
                reelParamsFor({
                    tier: this.tier ?? 'common',
                    seed,
                    species: this.species,
                    rod: this.config.rod,
                    assist: this.config.easyReel,
                }),
            );
            this.reelAccMs = 0;
            this.enter('reel', nowMs);
        }
        return this.phase;
    }

    /**
     * The reel's hold changed (key, button, pointer or pad). The time up to
     * now is played with the hold as it was; from now on, with the new one.
     */
    setHold(hold: boolean, nowMs: number): FishingPhase3d {
        this.tick(nowMs);
        this.holding = hold;
        return this.phase;
    }

    /** Test seam (specs, `__pmdTestApi`): let the reference controller hold for the player. */
    setAutoReel(on: boolean): void {
        this.autoReel = on;
    }

    private runReel(elapsedMs: number, nowMs: number): void {
        const reel = this.reel;
        if (!reel) return;
        // A backgrounded tab pauses the reel rather than playing it out unseen.
        this.reelAccMs += Math.min(elapsedMs, BALANCE.fishReel.maxCatchUpMs);
        while (this.reelAccMs >= REEL_STEP_MS && !reel.outcome) {
            this.reelAccMs -= REEL_STEP_MS;
            reel.step(this.autoReel ? reelAutoHold(reel) : this.holding);
        }
        if (reel.outcome === 'caught') this.enter('landed', nowMs);
        else if (reel.outcome === 'escaped') {
            this.escaped = true;
            this.enter('missed', nowMs);
        }
    }

    private enter(phase: FishingPhase3d, nowMs: number): void {
        this.phase = phase;
        this.phaseStartMs = nowMs;
    }
}
