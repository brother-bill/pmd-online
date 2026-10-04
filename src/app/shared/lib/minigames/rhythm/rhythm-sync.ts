/**
 * The Stadium's shared timeline, as pure functions (doc 26 §10.6).
 *
 * Everything a synchronized run has to AGREE on is decided here, with every
 * timestamp passed in: no wall clock, no RNG, no Angular. That is what lets
 * the session spec run four clients with skewed clocks and asymmetric links
 * on one fake timeline, and what keeps the rules below from drifting apart
 * between the coordinator and the people following it.
 *
 * ## Two clocks, never subtracted
 *
 * Each client measures time on its OWN monotonic clock (`performance.now()`),
 * whose zero is the page load — two clients' readings mean nothing to each
 * other. The only cross-client quantity is the coordinator's clock OFFSET,
 * estimated NTP-style from request/reply pairs (`clockSample`), and the only
 * shared fact is the coordinator's anchor: "at MY time `c`, the song was at
 * `s`". A client turns that into a `RhythmTimeline` on its own clock and
 * never compares raw timestamps across the wire.
 *
 * ## The timeline drives alignment; the audio still judges
 *
 * `songPositionAt` is where the song SHOULD be. The judgement clock is still
 * the local audio element (see `RhythmService`), and `driftCorrection` is how
 * the one is steered toward the other without seeking every frame.
 */
import { RHYTHM_LANES } from '../../../config/rhythm.config';
import type {
    RhythmAuthority,
    RhythmRejection,
    RhythmRunIdentity,
} from '../../multiplayer/rhythm-protocol';
import { electHost } from '../../multiplayer/host-election';
import type { Beatmap } from './beatmap';

// ─── clock estimation ───

/** One request/reply exchange, reduced. `offsetMs` is coordinator − local. */
export interface ClockSample {
    offsetMs: number;
    rttMs: number;
    /** Local time the reply arrived — a sample's age is measured from here. */
    receivedAtMs: number;
}

/**
 * NTP's four-timestamp sample: `t0` we sent, `t1` the coordinator received,
 * `t2` the coordinator replied, `t3` we received — t0/t3 on our clock, t1/t2
 * on theirs. The offset is exact when the two legs take equal time and off by
 * half the asymmetry otherwise, which is why `estimateClock` prefers the
 * fastest round trips: a short RTT bounds how asymmetric it can have been.
 *
 * Null for an exchange that cannot be real (a reply before its request, a
 * coordinator that answered faster than it held the request).
 */
export function clockSample(t0: number, t1: number, t2: number, t3: number): ClockSample | null {
    if (![t0, t1, t2, t3].every(Number.isFinite)) return null;
    const rttMs = t3 - t0 - (t2 - t1);
    if (t3 < t0 || t2 < t1 || rttMs < 0) return null;
    return { offsetMs: (t1 - t0 + (t2 - t3)) / 2, rttMs, receivedAtMs: t3 };
}

export interface ClockEstimateOptions {
    nowMs: number;
    maxRttMs: number;
    maxAgeMs: number;
    /** Share of the surviving samples, fastest first, that vote. */
    bestFraction: number;
}

export interface ClockEstimate {
    offsetMs: number;
    /** The fastest round trip that voted — a bound on the estimate's error. */
    rttMs: number;
    samples: number;
}

/**
 * The offset to use: outliers (slow round trips, stale samples) discarded,
 * the fastest `bestFraction` kept, and the MEDIAN of their offsets — one
 * delayed leg among them moves a mean, it does not move a median.
 */
export function estimateClock(
    samples: readonly ClockSample[],
    opts: ClockEstimateOptions,
): ClockEstimate | null {
    const usable = samples
        .filter(s => s.rttMs <= opts.maxRttMs && opts.nowMs - s.receivedAtMs <= opts.maxAgeMs)
        .sort((a, b) => a.rttMs - b.rttMs);
    if (usable.length === 0) return null;
    const voters = usable.slice(0, Math.max(1, Math.ceil(usable.length * opts.bestFraction)));
    const offsets = voters.map(s => s.offsetMs).sort((a, b) => a - b);
    const mid = offsets.length >> 1;
    const offsetMs = offsets.length % 2 ? offsets[mid]! : (offsets[mid - 1]! + offsets[mid]!) / 2;
    return { offsetMs, rttMs: voters[0]!.rttMs, samples: usable.length };
}

// ─── the timeline ───

/** Song position as a function of LOCAL time: `position = now − localZeroMs`. */
export interface RhythmTimeline {
    localZeroMs: number;
}

/** "At coordinator time `coordinatorTimeMs` the song was at `songPositionMs`." */
export interface RhythmAnchor {
    coordinatorTimeMs: number;
    songPositionMs: number;
}

/** A coordinator's anchor, projected onto our clock through `offsetMs` (coordinator − local). */
export function timelineFromAnchor(anchor: RhythmAnchor, offsetMs: number): RhythmTimeline {
    return { localZeroMs: anchor.coordinatorTimeMs - offsetMs - anchor.songPositionMs };
}

/** Where the shared song is at local time `localNowMs`; negative during the count-in. */
export function songPositionAt(timeline: RhythmTimeline, localNowMs: number): number {
    return localNowMs - timeline.localZeroMs;
}

/** The anchor a coordinator publishes for its own timeline (its offset to itself is 0). */
export function anchorAt(timeline: RhythmTimeline, localNowMs: number): RhythmAnchor {
    return { coordinatorTimeMs: localNowMs, songPositionMs: songPositionAt(timeline, localNowMs) };
}

/** A fresh run whose song starts `countInMs` after `localNowMs`. */
export function countInTimeline(localNowMs: number, countInMs: number): RhythmTimeline {
    return { localZeroMs: localNowMs + countInMs };
}

// ─── agreement ───

/** The local half of `RhythmRunIdentity`: everything but the run's own id. */
export type RhythmChartIdentity = Omit<RhythmRunIdentity, 'runId'>;

/**
 * What the gameplay fingerprint hashes (`canonicalHash` of this). The clipped
 * chart as the machine will judge it — track, duration, every note's time
 * and lane, in order — and nothing display-only: a regenerated chart with
 * new onset strengths or a retitled song still plays the same run.
 */
export function gameplayFingerprintInput(chart: Beatmap): {
    track: string;
    durationMs: number;
    notes: [number, number][];
} {
    return {
        track: chart.track.trim().replace(/\.mp3$/i, ''),
        durationMs: chart.durationMs,
        notes: chart.notes.map(note => [note.timeMs, RHYTHM_LANES.indexOf(note.lane)]),
    };
}

/** Null when `remote` is a run this client can play; otherwise the first reason it cannot. */
export function runIncompatibility(
    local: RhythmChartIdentity,
    remote: RhythmChartIdentity,
): RhythmRejection | null {
    if (remote.chartId !== local.chartId) return 'chart';
    if (remote.rulesVersion !== local.rulesVersion) return 'rules';
    if (remote.gameplayFingerprint !== local.gameplayFingerprint) return 'fingerprint';
    if (remote.durationMs !== local.durationMs) return 'duration';
    return null;
}

/**
 * Simultaneous proposals, resolved: the proposal of whichever proposer
 * `electHost` picks. Every client that heard the same set picks the same one,
 * and the proposer set IS the set of peers explicitly taking part.
 */
export function resolveProposals<T extends { peerId: string }>(proposals: readonly T[]): T | null {
    const winner = electHost(proposals.map(p => p.peerId));
    return proposals.find(p => p.peerId === winner) ?? null;
}

/**
 * Should `incoming` (from transport sender `fromPeerId`) replace `current`?
 *
 * - `forged`: the claimed coordinator is not the sender. A payload cannot
 *   assert its own author.
 * - a higher generation wins (a handoff happened);
 * - inside one generation, the same coordinator's strictly higher `stateSeq`
 *   wins — duplicates and reordered packets are `stale`;
 * - two coordinators claiming one generation (two survivors elected
 *   themselves from different views) resolve by `electHost`, so both sides
 *   converge on the same one.
 */
export function authorityVerdict(
    current: RhythmAuthority | null,
    incoming: RhythmAuthority,
    fromPeerId: string,
): 'newer' | 'stale' | 'forged' {
    if (incoming.coordinatorId !== fromPeerId) return 'forged';
    if (!current || incoming.generation > current.generation) return 'newer';
    if (incoming.generation < current.generation) return 'stale';
    if (incoming.coordinatorId === current.coordinatorId) {
        return incoming.stateSeq > current.stateSeq ? 'newer' : 'stale';
    }
    return electHost([incoming.coordinatorId, current.coordinatorId]) === incoming.coordinatorId
        ? 'newer'
        : 'stale';
}

/**
 * Is an `end` from `fromPeerId` binding? Same sender rule as a state, and it
 * may repeat the last state's `stateSeq` (it is not a state), but an end from
 * an older generation — or from the losing side of a split generation — is
 * a stale message, not the run's end.
 */
export function endIsBinding(
    current: RhythmAuthority | null,
    incoming: RhythmAuthority,
    fromPeerId: string,
): boolean {
    if (incoming.coordinatorId !== fromPeerId) return false;
    if (!current || incoming.generation > current.generation) return true;
    if (incoming.generation < current.generation) return false;
    return electHost([incoming.coordinatorId, current.coordinatorId]) === incoming.coordinatorId;
}

/** Per-sender sequence gate: only a strictly increasing seq is applied. */
export function isNextSequence(last: number | undefined, seq: number): boolean {
    return last === undefined || seq > last;
}

// ─── joining and alignment ───

/**
 * Is there anything left to play from `positionMs`? A note whose miss window
 * is already closed would be `skipped` by `RhythmMachine`, so a join that
 * leaves no note open is refused rather than started as an empty run.
 */
export function hasPlayableNotes(chart: Beatmap, positionMs: number, missWindowMs: number): boolean {
    const last = chart.notes[chart.notes.length - 1];
    return last !== undefined && last.timeMs + missWindowMs >= positionMs;
}

export interface DriftConfig {
    deadbandMs: number;
    rateGainPerMs: number;
    maxRateDelta: number;
    seekThresholdMs: number;
}

export type DriftAction = { kind: 'rate'; rate: number } | { kind: 'seek' };

/**
 * Steer local audio toward the shared timeline. `driftMs` = audio − shared:
 * positive means our audio is AHEAD and should slow down.
 *
 * Inside the deadband the rate is exactly 1 (no audible wobble for noise);
 * outside it, a proportional nudge bounded by `maxRateDelta`; past the seek
 * threshold a nudge would take too long and the caller re-seeks instead.
 */
export function driftCorrection(driftMs: number, cfg: DriftConfig): DriftAction {
    const magnitude = Math.abs(driftMs);
    if (magnitude > cfg.seekThresholdMs) return { kind: 'seek' };
    if (magnitude <= cfg.deadbandMs) return { kind: 'rate', rate: 1 };
    const excess = (magnitude - cfg.deadbandMs) * Math.sign(driftMs);
    const delta = Math.max(-cfg.maxRateDelta, Math.min(cfg.maxRateDelta, excess * cfg.rateGainPerMs));
    return { kind: 'rate', rate: 1 - delta };
}
