import { WORLD_CAPACITY_MAX } from '@singularity/pmd-contracts';

/**
 * The Stadium wire contract. It rides the P2P party room as JSON and the Zosma
 * world relay's `rhythm` action as a flat record (`rhythm-world-codec.ts`); the
 * relay simulates nothing, and both ends parse with `parseRhythmMessage`. No
 * durable-save or payout messages.
 */
export const RHYTHM_VERSION = 2 as const;
export const RHYTHM_ACTIONS = { message: 'rhythm' } as const;

/** Wire safety ceilings, not gameplay tuning. All times/positions are milliseconds. */
export const RHYTHM_LIMITS = {
    idChars: 64,
    durationMs: 3_600_000,
    countInMs: 60_000,
    timestampMs: Number.MAX_SAFE_INTEGER,
    sequence: Number.MAX_SAFE_INTEGER,
    rulesVersion: 65_535,
    count: 1_000_000,
    score: 1_000_000_000,
    /** Seats in one run: the most peers a world room can hold. */
    capacity: WORLD_CAPACITY_MAX,
    /** `participant.hits`, under the world's 512-character string cap. */
    hitsChars: 480,
} as const;

/**
 * One judged note in `participant.hits`: `<note index base36><code>`, space
 * separated, e.g. `0p 1g 2m 1z4o`. The index is the note's position in the
 * chart's gameplay notes, at most `RHYTHM_LIMITS.count`.
 */
export const RHYTHM_HIT_CODES = { perfect: 'p', great: 'g', good: 'o', miss: 'm' } as const;
export type RhythmJudgement = keyof typeof RHYTHM_HIT_CODES;

export interface RhythmRunIdentity {
    runId: string;
    chartId: string;
    /** canonicalHash(normalized track, clipped duration, ordered gameplay notes).
     * Exclude display-only strength/title metadata. Computed by the consumer. */
    gameplayFingerprint: string;
    rulesVersion: number;
    durationMs: number;
}

export interface RhythmAuthority {
    coordinatorId: string;
    generation: number;
    stateSeq: number;
}

/** `full`: the run has no seat left (`capacity`). */
export type RhythmRejection = 'chart' | 'fingerprint' | 'rules' | 'duration' | 'full';
export type RhythmEndReason = 'completed' | 'cancelled' | 'coordinator-left';
type Versioned<T> = T & { version: typeof RHYTHM_VERSION };

/**
 * Whose clock a state's anchor is in. `server`: `ServerClock` milliseconds,
 * shared by every client that has synced it, so trusted as-is. `local`: the
 * coordinator's own monotonic clock, which a receiver maps through its clock
 * samples. Absent means `local`.
 */
export type RhythmTimeBase = 'server' | 'local';

/**
 * Unknown wire versions are ignored (v1 included); a deploy reloads everyone. Hello discovers a run; proposal/state must
 * match the local chart, fingerprint, rules AND effective duration before play.
 * A mismatch sends a targeted reject and never joins that run.
 *
 * Consumers authenticate authority against fromPeerId (coordinatorId is only a
 * claim), accept only the elected coordinator's generation, and require strictly
 * increasing stateSeq within it. Participant seq increases per (runId, sender),
 * shared by updates and leave. No payload can assert its participant's identity.
 *
 * A `lobby` state announces a run that has not started: its identity, its
 * authority and its `capacity`, with both anchor numbers 0. Participants in it
 * report `waiting` (not ready) or `ready`; `ready` also covers the count-in.
 * A peer that finds no seat is sent a targeted `full` reject.
 *
 * State anchors are in the clock `timeBase` names. For `local`, clock replies
 * echo the requestId and coordinator receive/send times; the requester retains
 * its own send/receive times locally to estimate offset. Never subtract local
 * timestamps from different clients directly. Negative song positions
 * represent count-in.
 *
 * `participant.hits` is the batch of note results judged since the sender's
 * previous update (`RHYTHM_HIT_CODES`), omitted when there are none. A
 * receiver that missed an update has missed those hits; the totals beside it
 * stay authoritative for the scoreboard.
 *
 * End is terminal for a runId across ALL generations: delayed proposals, states,
 * or scores cannot revive it. Leave closes that participant's row in that run;
 * a sender that comes back to the same run (a lobby re-opened, a waiting member
 * joining the started song late) CONTINUES its seq, so nothing from before the
 * leave can revive it. Finished/failed updates are final score states.
 * Disconnect/session teardown closes local participation; no payout is on wire.
 */
export type RhythmMessage =
    | Versioned<{ kind: 'hello'; runId?: string }>
    | Versioned<{ kind: 'proposal'; run: RhythmRunIdentity }>
    | Versioned<{
          kind: 'state'; run: RhythmRunIdentity; authority: RhythmAuthority;
          phase: 'lobby' | 'count-in' | 'playing'; coordinatorTimeMs: number; songPositionMs: number;
          /** Optional on the wire until the session sends it; absent means `local`. */
          timeBase?: RhythmTimeBase;
          /** Seats in the run, 1..`RHYTHM_LIMITS.capacity`. Optional until the session sends it. */
          capacity?: number;
      }>
    | Versioned<{ kind: 'reject'; runId: string; reason: RhythmRejection }>
    | Versioned<{ kind: 'clock-request'; runId: string; requestId: string }>
    | Versioned<{
          kind: 'clock-reply'; runId: string; requestId: string;
          coordinatorReceiveMs: number; coordinatorSendMs: number;
      }>
    | Versioned<{
          kind: 'participant'; runId: string; seq: number; joinPositionMs: number;
          status: 'waiting' | 'ready' | 'playing' | 'finished' | 'failed';
          score: number; combo: number; maxCombo: number; judged: number; accountable: number;
          hits?: string;
      }>
    | Versioned<{ kind: 'leave'; runId: string; seq: number }>
    | Versioned<{ kind: 'end'; runId: string; authority: RhythmAuthority; reason: RhythmEndReason }>
    /**
     * Cosmetic, mid-song (doc 72 §6): shake ONE dancer's screen (sent to that
     * peer only) or cheer the floor (sent to all). Additive: a build without
     * it drops it at its parse gate, so the version does not move.
     */
    | Versioned<{ kind: 'nudge'; runId: string; act: 'shake' | 'cheer' }>;
