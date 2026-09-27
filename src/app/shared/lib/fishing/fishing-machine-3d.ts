/**
 * The 3D pond's small, time-stepped fishing state machine. Rarity and the
 * catch are still rolled by FishingService at the bite; one strike lands that
 * same catch. There is no reel, wrangle, pull direction, or timing minigame.
 */
import type { FishTier } from '../../config/fishing.config';
import { BALANCE } from '../../config/balance.config';
import { randInt } from '../dungeon/rng';

export type Fish3dTier = FishTier | 'junk';
export type FishingPhase3d = 'wait' | 'bite' | 'landed' | 'missed';

export interface FishingMachine3dConfig {
    waitMinMs: number;
    waitMaxMs: number;
    strikeWindowMs: number;
}

/** The player's settings the machine reads. */
export interface Fishing3dSettings {
    /** Patient fishing: the bite waits for the strike, however long it takes. */
    patient: boolean;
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
    };
}

/** One deterministic draw per cast selects its wait; the service rolls the bite separately. */
export function drawsPerCast3d(_config: FishingMachine3dConfig): number {
    return 1;
}

export interface FishingSnapshot3d {
    phase: FishingPhase3d;
    /** The tier supplied by FishingService at the bite, null before it. */
    tier: Fish3dTier | null;
}

export class FishingMachine3d {
    private phase: FishingPhase3d = 'wait';
    private phaseStartMs: number;
    private lastTickMs: number;
    private readonly waitMs: number;
    private tier: Fish3dTier | null = null;

    constructor(
        private readonly config: FishingMachine3dConfig,
        nowMs: number,
    ) {
        this.phaseStartMs = this.lastTickMs = nowMs;
        this.waitMs =
            config.waitMinMs + randInt(Math.max(1, config.waitMaxMs - config.waitMinMs + 1));
    }

    snapshot(): FishingSnapshot3d {
        return { phase: this.phase, tier: this.tier };
    }

    setTier(tier: Fish3dTier): void {
        if (this.phase === 'wait' || this.phase === 'bite') this.tier = tier;
    }

    tick(nowMs: number): FishingPhase3d {
        nowMs = Math.max(this.lastTickMs, nowMs);
        this.lastTickMs = nowMs;
        if (this.phase === 'wait' && nowMs - this.phaseStartMs >= this.waitMs) {
            this.enter('bite', nowMs);
        } else if (
            this.phase === 'bite' &&
            nowMs - this.phaseStartMs >= this.config.strikeWindowMs
        ) {
            this.enter('missed', nowMs);
        }
        return this.phase;
    }

    /** A configured strike lands only during the bite window. */
    press(nowMs: number): FishingPhase3d {
        this.tick(nowMs);
        if (this.phase === 'bite') this.enter('landed', nowMs);
        return this.phase;
    }

    private enter(phase: FishingPhase3d, nowMs: number): void {
        this.phase = phase;
        this.phaseStartMs = nowMs;
    }
}
