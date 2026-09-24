/**
 * A simulated player on both fishing reels (doc 44 §2.3, F3D-5) — the one
 * reaction model the parity spec plays the 2D reel (`FishingMachine`) and the
 * Lakeside 3D reel (`FishingMachine3d`) with, so "is the 3D reel easier?" is
 * a number and not an impression.
 *
 * The player sees what the screen shows and acts on it late:
 * - **Reacting** (the bite, a pull burst starting or ending, the fish turning)
 *   costs `latencyMs`, jittered per reaction by `latencyJitterMs`.
 * - **Anticipating** (the timing bar: the marker is visible the whole way up)
 *   costs no latency — the player aims the stop at the zone's centre and
 *   misses it by a normal error of `timingJitterMs`.
 *
 * Two independent streams: the MACHINES draw from the gameplay RNG, seeded per
 * cast, so cast `i` is the same cast on both reels; the PLAYER's noise comes
 * from its own seeded stream, so the model never shifts the machine's draws.
 * Pure: no Angular, no DOM, no wall clock.
 */
import { FishingMachine, fishingMachineConfig } from '../app/shared/lib/fishing/fishing-machine';
import {
    COUNTER_PULL_3D,
    type Fish3dTier,
    FishingMachine3d,
    type Fishing3dSettings,
    type SwimDir3d,
    fishingMachine3dConfig,
} from '../app/shared/lib/fishing/fishing-machine-3d';
import { resetGameplayRng, seedGameplayRng } from '../app/shared/lib/dungeon/rng';

export interface ReactionModel {
    readonly name: string;
    /** Mean delay from something changing on screen to the thumb acting on it. */
    readonly latencyMs: number;
    /** Standard deviation of that delay, per reaction. */
    readonly latencyJitterMs: number;
    /** Standard deviation of an aimed stop around the zone's centre. */
    readonly timingJitterMs: number;
}

/**
 * The players the parity table is printed for. `typical` is the one the gap
 * is ASSERTED on; the other two are printed so a knob change that only
 * helps the sharp player (or only hurts the slow one) is visible in review.
 */
export const REACTION_MODELS: readonly ReactionModel[] = [
    { name: 'sharp', latencyMs: 200, latencyJitterMs: 30, timingJitterMs: 35 },
    { name: 'typical', latencyMs: 280, latencyJitterMs: 50, timingJitterMs: 60 },
    { name: 'slow', latencyMs: 400, latencyJitterMs: 80, timingJitterMs: 90 },
];

/**
 * How often the player SEES the reel: one display frame. What they do is not
 * on this grid — every press, release and pull lands at its own millisecond
 * — but what they react to is noticed on the next frame, as on a screen.
 */
const FRAME_MS = 1000 / 60;
/** The fastest a human re-acts, whatever the jitter draws. */
const MIN_REACTION_MS = 120;
/** A cast that has not ended by now is a bug in the machine, not a slow fish. */
const CAST_CEILING_MS = 120_000;

export type ReelOutcome = 'landed' | 'escaped' | 'missed';

export interface ReelSimSettings {
    readonly patient: boolean;
    readonly timingWindowScale: number;
}

const DEFAULT_SETTINGS: ReelSimSettings = { patient: false, timingWindowScale: 1 };

/** mulberry32 — the player's own noise stream. */
function stream(seed: number): () => number {
    let a = seed | 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export class Player {
    private readonly rand: () => number;

    constructor(
        readonly model: ReactionModel,
        seed: number,
    ) {
        this.rand = stream(seed);
    }

    /** One reaction's delay. */
    reaction(): number {
        return Math.max(MIN_REACTION_MS, this.model.latencyMs + this.normal() * this.model.latencyJitterMs);
    }

    /** One aimed stop's error around the target. */
    aimError(): number {
        return this.normal() * this.model.timingJitterMs;
    }

    /** Box–Muller, one standard normal. */
    private normal(): number {
        const u = Math.max(1e-12, this.rand());
        const v = this.rand();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
}

/** Actions the player has decided on and will perform at `atMs`. */
interface Pending<A> {
    atMs: number;
    action: A;
}

/** The actions due by `nowMs`, in time order, each with its own time. */
function due<A>(queue: Pending<A>[], nowMs: number): Pending<A>[] {
    const ready: Pending<A>[] = [];
    while (queue.length > 0 && queue[0].atMs <= nowMs) ready.push(queue.shift()!);
    return ready;
}

function schedule<A>(queue: Pending<A>[], atMs: number, action: A): void {
    queue.push({ atMs, action });
    queue.sort((a, b) => a.atMs - b.atMs);
}

/** Play one 2D cast (doc 27 §4.1): strike, then hold, letting go through every pull. */
export function simulate2dCast(machineSeed: number, player: Player, settings = DEFAULT_SETTINGS): ReelOutcome {
    seedGameplayRng(machineSeed);
    try {
        const m = new FishingMachine(fishingMachineConfig({ patient: settings.patient, simpleReel: false }), 0);
        const queue: Pending<'press' | 'release'>[] = [];
        let phase = m.tick(0);
        let pulling = false;
        let struck = false;
        for (let t = FRAME_MS; t <= CAST_CEILING_MS; t += FRAME_MS) {
            for (const { atMs, action } of due(queue, t)) phase = action === 'press' ? m.press(atMs) : m.release(atMs);
            phase = m.tick(t);
            if (phase === 'landed' || phase === 'escaped' || phase === 'missed') return phase;
            if (phase === 'bite' && !struck) {
                struck = true;
                schedule(queue, t + player.reaction(), 'press' as const);
            }
            if (phase === 'reel') {
                // The strike's press is still down: the reel starts held. A
                // pull shows (the "release!" cue) → let go, late; it ends →
                // take up the line again, late.
                const now = m.snapshot().pulling;
                if (now !== pulling) {
                    pulling = now;
                    schedule(queue, t + player.reaction(), now ? 'release' : 'press');
                }
            }
        }
        throw new Error('simulate2dCast: the cast never ended');
    } finally {
        resetGameplayRng();
    }
}

type Action3d = { kind: 'press' } | { kind: 'pull'; swim: SwimDir3d };

/**
 * Play one 3D cast (doc 44 §2.2, §2.3): strike, hold the rod opposite the
 * fish (turning with it, late), then stop the marker at the zone's centre.
 */
export function simulate3dCast(
    machineSeed: number,
    tier: Fish3dTier,
    player: Player,
    settings = DEFAULT_SETTINGS,
): ReelOutcome {
    seedGameplayRng(machineSeed);
    try {
        const cfg = fishingMachine3dConfig({
            patient: settings.patient,
            simpleReel: false,
            timingWindowScale: settings.timingWindowScale,
        } satisfies Fishing3dSettings);
        const m = new FishingMachine3d(cfg, 0);
        const queue: Pending<Action3d>[] = [];
        let phase = m.tick(0);
        let struck = false;
        let seenSwim: SwimDir3d | null = null;
        let aimedSweep = -1;
        for (let t = FRAME_MS; t <= CAST_CEILING_MS; t += FRAME_MS) {
            for (const { atMs, action } of due(queue, t)) {
                phase = action.kind === 'press' ? m.press(atMs) : m.setPull(COUNTER_PULL_3D[action.swim], atMs);
            }
            phase = m.tick(t);
            if (phase === 'landed' || phase === 'escaped' || phase === 'missed') return phase;
            if (phase === 'bite' && !struck) {
                struck = true;
                // The service rolls the bite and hands the tier over on this edge.
                m.setTier(tier);
                schedule<Action3d>(queue, t + player.reaction(), { kind: 'press' });
            }
            // Nothing to see while the bobber floats: no snapshot to build.
            if (phase !== 'wrangle' && phase !== 'timing') continue;
            const snap = m.snapshot();
            if (phase === 'wrangle' && snap.swim !== seenSwim) {
                seenSwim = snap.swim;
                if (snap.swim) schedule<Action3d>(queue, t + player.reaction(), { kind: 'pull', swim: snap.swim });
            }
            if (phase === 'timing') {
                // One aimed stop per sweep: the marker restarts from the
                // bottom after every stop, and the centre is half a pass up.
                const stops = snap.stopsTotal - snap.stopsLeft + snap.misses;
                if (stops !== aimedSweep) {
                    aimedSweep = stops;
                    const sweep = cfg.timingSweepMs[tier];
                    // Read on the stop's own upward pass: marker × sweep is the time into it.
                    const sweepStart = t - snap.marker * sweep;
                    // Never before now: a stop cannot be taken back in time.
                    const at = Math.max(t, sweepStart + sweep / 2 + player.aimError());
                    schedule<Action3d>(queue, at, { kind: 'press' });
                }
            }
        }
        throw new Error('simulate3dCast: the cast never ended');
    } finally {
        resetGameplayRng();
    }
}

export interface ParityRow {
    readonly tier: Fish3dTier;
    readonly casts: number;
    /** Land rate, 0..1. */
    readonly rate2d: number;
    readonly rate3d: number;
    /** 3D minus 2D, in percentage points. */
    readonly gapPts: number;
}

/**
 * Land rates on both reels, per tier, for `casts` casts. Cast `i` uses the
 * same machine seed and the same player seed on both reels, so it is the
 * same wait and the same strike on both (the wait is each machine's first
 * draw).
 *
 * The 2D reel is played ONCE and its rate stands in every row: its machine
 * takes no tier at all (doc 27 §4.3 — the reaction never depends on what
 * bit), so playing it again per tier would only re-roll the same fight.
 */
export function parityTable(
    model: ReactionModel,
    tiers: readonly Fish3dTier[],
    casts: number,
    settings: ReelSimSettings = DEFAULT_SETTINGS,
): ParityRow[] {
    const machineSeed = (i: number) => 0x5eed + i;
    const playerSeed = (i: number) => 0x9a7e + i * 31;
    let landed2d = 0;
    for (let i = 0; i < casts; i++) {
        if (simulate2dCast(machineSeed(i), new Player(model, playerSeed(i)), settings) === 'landed') landed2d++;
    }
    const rate2d = landed2d / casts;
    return tiers.map(tier => {
        let landed3d = 0;
        for (let i = 0; i < casts; i++) {
            if (simulate3dCast(machineSeed(i), tier, new Player(model, playerSeed(i)), settings) === 'landed') landed3d++;
        }
        const rate3d = landed3d / casts;
        return { tier, casts, rate2d, rate3d, gapPts: (rate3d - rate2d) * 100 };
    });
}

/** The table as markdown, for the PR body and the spec's log. */
export function formatParityTable(model: ReactionModel, rows: readonly ParityRow[]): string {
    const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
    const lines = [
        `**${model.name}** (reaction ${model.latencyMs}±${model.latencyJitterMs} ms, aim ±${model.timingJitterMs} ms)`,
        '',
        '| Tier | 2D land | 3D land | Gap (pts) |',
        '|---|---|---|---|',
        ...rows.map(
            r => `| ${r.tier} | ${pct(r.rate2d)} | ${pct(r.rate3d)} | ${r.gapPts >= 0 ? '+' : ''}${r.gapPts.toFixed(1)} |`,
        ),
    ];
    return lines.join('\n');
}
