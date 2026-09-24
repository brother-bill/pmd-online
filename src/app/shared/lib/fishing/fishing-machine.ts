/**
 * The cast → wait → bite → strike → reel minigame as a pure, time-stepped
 * state machine (doc 27 §3). No Phaser, no Angular, no wall clock — the
 * caller feeds absolute timestamps into tick()/press()/release(), so specs
 * can simulate a whole reel in microseconds and the overlay can drive it
 * from requestAnimationFrame.
 *
 * RNG: all draws go through rng.ts helpers (one seeded draw each). A cast
 * consumes a FIXED number of draws (1 wait + fishPullBursts burst offsets)
 * regardless of outcome, so multiplayer-adjacent determinism never depends
 * on player reactions. Rarity is NOT rolled here — the bite roll
 * (fishing-roll.ts) happens when the caller sees the 'bite' transition.
 */
import { BALANCE } from '../../config/balance.config';
import { randInt } from '../dungeon/rng';

export type FishingPhase =
    | 'wait'
    | 'bite'
    | 'reel'
    | 'landed'
    | 'escaped'
    | 'missed';

export interface FishingMachineConfig {
    waitMinMs: number;
    waitMaxMs: number;
    strikeWindowMs: number;
    reelDurationMs: number;
    tensionBreak: number;
    pullBursts: number;
    pullBurstMs: number;
    tensionRisePerSec: number;
    tensionDecayPerSec: number;
    reelTimeoutMs: number;
    /** Patient fishing: the strike window stays open until a press. */
    patient: boolean;
    /** Simple reel: one press lands the catch — no hold/release timing. */
    simpleReel: boolean;
}

/**
 * The machine's config from BALANCE plus the player's two settings — the one
 * place the 2D reel's numbers are gathered, so `FishingService` and the
 * parity sim (`src/testing/fishing-reel-sim.ts`) cannot play different reels.
 */
export function fishingMachineConfig(settings: { patient: boolean; simpleReel: boolean }): FishingMachineConfig {
    return {
        waitMinMs: BALANCE.fishWaitMinMs,
        waitMaxMs: BALANCE.fishWaitMaxMs,
        strikeWindowMs: BALANCE.fishStrikeWindowMs,
        reelDurationMs: BALANCE.fishReelDurationMs,
        tensionBreak: BALANCE.fishTensionBreak,
        pullBursts: BALANCE.fishPullBursts,
        pullBurstMs: BALANCE.fishPullBurstMs,
        tensionRisePerSec: BALANCE.fishTensionRisePerSec,
        tensionDecayPerSec: BALANCE.fishTensionDecayPerSec,
        reelTimeoutMs: BALANCE.fishReelTimeoutMs,
        patient: settings.patient,
        simpleReel: settings.simpleReel,
    };
}

export interface FishingSnapshot {
    phase: FishingPhase;
    /** Reel progress 0..1 (time held on a slack line). */
    progress: number;
    /** Line tension 0..1 relative to the break point. */
    tension: number;
    /** True while a scheduled pull burst is active (release now!). */
    pulling: boolean;
}

export class FishingMachine {
    private phase: FishingPhase = 'wait';
    private phaseStartMs: number;
    private readonly waitMs: number;
    /** Pull burst start offsets within the reel window, ms, sorted. */
    private readonly burstOffsets: number[];
    private holding = false;
    private progressMs = 0;
    private tension = 0;
    private lastTickMs: number;

    constructor(
        private readonly cfg: FishingMachineConfig,
        nowMs: number,
    ) {
        this.phaseStartMs = nowMs;
        this.lastTickMs = nowMs;
        // Fixed draw count per cast: 1 wait + pullBursts offsets, always.
        this.waitMs = cfg.waitMinMs + randInt(Math.max(1, cfg.waitMaxMs - cfg.waitMinMs + 1));
        const offsets: number[] = [];
        const span = Math.max(1, cfg.reelDurationMs - cfg.pullBurstMs);
        for (let i = 0; i < cfg.pullBursts; i++) offsets.push(randInt(span));
        this.burstOffsets = offsets.sort((a, b) => a - b);
    }

    snapshot(): FishingSnapshot {
        return {
            phase: this.phase,
            progress: Math.min(1, this.progressMs / this.cfg.reelDurationMs),
            tension: Math.min(1, this.tension / Math.max(0.0001, this.cfg.tensionBreak)),
            pulling: this.phase === 'reel' && this.isPulling(this.lastTickMs),
        };
    }

    /** Advance the clock. Returns the phase after the step. */
    tick(nowMs: number): FishingPhase {
        const fromMs = this.lastTickMs;
        nowMs = Math.max(fromMs, nowMs);
        this.lastTickMs = nowMs;
        switch (this.phase) {
            case 'wait':
                // Open the reaction window when the bite is first observable,
                // even if a suspended tab skipped the scheduled wait deadline.
                if (nowMs - this.phaseStartMs >= this.waitMs) this.enter('bite', nowMs);
                break;
            case 'bite':
                // Patient fishing holds the window open — same odds, no timer.
                if (!this.cfg.patient && nowMs - this.phaseStartMs > this.cfg.strikeWindowMs) {
                    this.enter('missed', nowMs);
                }
                break;
            case 'reel':
                this.stepReel(fromMs, nowMs);
                break;
            default:
                break;
        }
        return this.phase;
    }

    /** Confirm pressed (strike, or reel-hold start). */
    press(nowMs: number): FishingPhase {
        this.tick(nowMs);
        if (this.phase === 'bite') {
            this.enter('reel', nowMs);
            this.holding = true;
            if (this.cfg.simpleReel) this.enter('landed', nowMs);
            return this.phase;
        }
        if (this.phase === 'reel') this.holding = true;
        return this.phase;
    }

    /** Confirm released (stop reeling; sheds tension during pulls). */
    release(nowMs: number): FishingPhase {
        this.tick(nowMs);
        if (this.phase === 'reel') this.holding = false;
        return this.phase;
    }

    private enter(phase: FishingPhase, nowMs: number): void {
        this.phase = phase;
        this.phaseStartMs = nowMs;
        if (phase === 'reel') {
            this.holding = false;
            this.progressMs = 0;
            this.tension = 0;
        }
    }

    private isPulling(nowMs: number): boolean {
        const t = nowMs - this.phaseStartMs;
        return this.burstOffsets.some(o => t >= o && t < o + this.cfg.pullBurstMs);
    }

    private stepReel(fromMs: number, nowMs: number): void {
        const deadline = this.phaseStartMs + this.cfg.reelTimeoutMs;
        const endMs = Math.min(nowMs, deadline);
        // Split at every burst edge, including overlaps. Looking only at the
        // END of a frame credits its entire interval to the wrong line state.
        const edges = this.burstOffsets.flatMap(offset => [
            this.phaseStartMs + offset,
            this.phaseStartMs + offset + this.cfg.pullBurstMs,
        ]).filter(edge => edge > fromMs && edge < endMs).sort((a, b) => a - b);
        for (const edge of [...edges, endMs]) {
            if (edge > fromMs) this.integrateReel(fromMs, edge);
            if (this.phase !== 'reel') return;
            fromMs = edge;
        }
        if (nowMs >= deadline) this.enter('escaped', deadline);
    }

    private integrateReel(fromMs: number, toMs: number): void {
        const dtMs = toMs - fromMs;
        const dtSec = dtMs / 1000;
        const pulling = this.isPulling(fromMs);
        if (this.holding) {
            if (pulling) {
                this.tension += this.cfg.tensionRisePerSec * dtSec;
                if (this.tension >= this.cfg.tensionBreak) {
                    this.enter('escaped', toMs);
                    return;
                }
            } else {
                this.progressMs += dtMs;
                this.tension = Math.max(0, this.tension - this.cfg.tensionDecayPerSec * dtSec);
                if (this.progressMs >= this.cfg.reelDurationMs) this.enter('landed', toMs);
            }
        } else {
            this.tension = Math.max(0, this.tension - this.cfg.tensionDecayPerSec * dtSec);
        }
    }
}
