import { BALANCE } from '../../../../shared/config/balance.config';
import { impactDelayMs } from './combat-resolver';
import type { MoveVfxHit } from './combat-vfx';

/**
 * One attack timeline on every screen (doc 51 §2, ticket 7).
 *
 * The attacker's own client runs a strike as: swing at 0, resolve + particles
 * + hit/miss/crit sound at the hit frame, the damage number and faint at the
 * hit (+ projectile flight), idle when the animation ends. Its strike goes on
 * the wire AT the hit frame (ticket 6) with the two numbers that fix that
 * shape — `hitDelayMs` and `animMs` — so an observer can run the same
 * sequence relative to the moment IT starts the swing, instead of firing
 * particles at swing start and drawing the damage the moment it arrives.
 *
 * The observer is still one-way latency (plus the hit delay) behind the
 * attacker. That is physics; what this keeps equal is the ORDER and the
 * intervals.
 *
 * Pure: the clock is injected (the dungeon scene passes Phaser's scene
 * clock), so the spec drives it with a fake one.
 */

/** Where the strike's hit frame and its end sit, from swing start. */
export interface StrikeTiming {
    /** Swing start → hit frame (the attacker's `getAttackHitDelayMs`). */
    hitDelayMs: number;
    /** Swing start → the animation's end. */
    animMs: number;
}

/** What the observer draws at each beat of one strike. */
export interface StrikeCues {
    /** 0: start the swing on the attacker's sprite. */
    swing(): void;
    /** `hitDelayMs`: particles and the hit/miss/crit sound. */
    hit(): void;
    /** `animMs`: back to idle — skipped when another swing follows on. */
    idle(): void;
}

export interface TimelineClock {
    now(): number;
    after(delayMs: number, run: () => void): void;
}

/** One strike, placed on the observer's clock. */
export interface ScheduledStrike {
    readonly swingAt: number;
    readonly hitAt: number;
    readonly endAt: number;
    readonly vfx: readonly MoveVfxHit[];
}

interface Tile { x: number; y: number }

/**
 * Hit frame → the moment the hit on `at` becomes visible: the projectile's
 * flight to that tile, the same `impactDelayMs` the attacker's damage number
 * waits for. A tile the strike does not name takes its slowest hit, so a
 * number never lands before the particle that carries it.
 */
export function strikeImpactMs(vfx: readonly MoveVfxHit[], at?: Tile): number {
    const flight = (hit: MoveVfxHit) => impactDelayMs(hit.animationType, hit.attacker, hit.target);
    const aimed = at && vfx.find(hit => hit.target?.x === at.x && hit.target?.y === at.y);
    if (aimed) return flight(aimed);
    return vfx.reduce((slowest, hit) => Math.max(slowest, flight(hit)), 0);
}

/**
 * An area move's hit `index` (`CombatResult.hitIndex`, 0-based) shows this
 * long after its first: the resolver settles the targets one at a time
 * (doc 07 §3.5), and playback keeps that order visible. `scale` is the
 * caller's playback speed (2 = twice as long). Before any projectile flight.
 */
export function aoeHitStaggerMs(index: number, scale = 1): number {
    if (!(index > 0) || !(scale > 0)) return 0;
    return Math.round(index * BALANCE.aoeHitStaggerMs * scale);
}

export class AttackTimeline {
    /** Each attacker's most recently ARRIVED strike — what an outcome belongs to. */
    private readonly latest = new Map<string, ScheduledStrike>();
    /** Each attacker's strikes whose animation has not ended yet. */
    private readonly live = new Map<string, Set<ScheduledStrike>>();

    /**
     * @param maxLagMs how far behind real time an attacker's queue may run.
     *   A burst that would start a swing later than this (a tab that slept
     *   through a multi-hit) starts it at the bound instead, over the tail
     *   of the swing before it.
     */
    constructor(
        private readonly clock: TimelineClock,
        private readonly maxLagMs: number,
    ) {}

    /**
     * A strike arrived: schedule its swing, hit and idle.
     *
     * The swing waits for the attacker's previous one to finish — the
     * attacker plays a multi-hit's strikes back to back, so the observer
     * does too, whatever the network did to the gap between them — and for
     * `startDelayMs` (the rest of a ghost's walk glide), then runs at once.
     */
    strike(
        attackerId: string,
        timing: StrikeTiming,
        cues: StrikeCues,
        opts: { vfx?: readonly MoveVfxHit[]; startDelayMs?: number } = {},
    ): ScheduledStrike {
        const now = this.clock.now();
        const live = this.live.get(attackerId) ?? new Set<ScheduledStrike>();
        const earliest = now + Math.max(0, opts.startDelayMs ?? 0);
        let queued = earliest;
        for (const strike of live) queued = Math.max(queued, strike.endAt);
        const swingAt = Math.max(earliest, Math.min(queued, now + this.maxLagMs));
        const hitDelayMs = Math.max(0, timing.hitDelayMs);
        const entry: ScheduledStrike = {
            swingAt,
            hitAt: swingAt + hitDelayMs,
            endAt: swingAt + Math.max(hitDelayMs, timing.animMs),
            vfx: opts.vfx ?? [],
        };
        this.latest.set(attackerId, entry);
        live.add(entry);
        this.live.set(attackerId, live);
        this.at(entry.swingAt, () => cues.swing());
        this.at(entry.hitAt, () => cues.hit());
        this.at(entry.endAt, () => {
            live.delete(entry);
            if (this.latest.get(attackerId) === entry) this.latest.delete(attackerId);
            // Another swing of theirs is still to play or playing: it owns
            // the sprite, and the last one to end returns it to idle
            if (live.size > 0) return;
            this.live.delete(attackerId);
            cues.idle();
        });
        return entry;
    }

    /**
     * How long an outcome of `attackerId`'s strike — its damage number, its
     * KO — must wait to be drawn: until that strike's hit, plus the flight
     * to `at`. Zero when the attacker has no swing still in progress (a
     * damage-over-time tick, the round-end HP diff, a strike already past
     * its impact).
     *
     * Attribution is by attacker and ORDER: ticket 6 puts a strike's
     * outcomes on the wire right behind the strike, so the latest strike an
     * attacker has in progress is the one they belong to.
     */
    outcomeDelayMs(attackerId: string | undefined, at?: Tile): number {
        const strike = attackerId === undefined ? undefined : this.latest.get(attackerId);
        if (!strike) return 0;
        return Math.max(0, strike.hitAt + strikeImpactMs(strike.vfx, at) - this.clock.now());
    }

    /**
     * How long until `attackerId`'s latest strike reaches its hit frame on
     * this screen, before any flight: what a body that plays its own flight
     * (the leader taking a teammate's hit, `TurnEngine.applyPeerAttackOnSelf`)
     * waits first. Zero when no swing of theirs is in progress.
     */
    hitInMs(attackerId: string | undefined): number {
        const strike = attackerId === undefined ? undefined : this.latest.get(attackerId);
        return strike ? Math.max(0, strike.hitAt - this.clock.now()) : 0;
    }

    private at(time: number, run: () => void): void {
        const delay = time - this.clock.now();
        if (delay <= 0) run();
        else this.clock.after(delay, run);
    }
}
