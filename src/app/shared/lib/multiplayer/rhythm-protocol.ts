/** Client-only Stadium wire contract. No world relay or durable-save messages. */
export const RHYTHM_VERSION = 1 as const;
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
} as const;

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

export type RhythmRejection = 'chart' | 'fingerprint' | 'rules' | 'duration';
export type RhythmEndReason = 'completed' | 'cancelled' | 'coordinator-left';
type Versioned<T> = T & { version: typeof RHYTHM_VERSION };

/**
 * Unknown wire versions are ignored. Hello discovers a run; proposal/state must
 * match the local chart, fingerprint, rules AND effective duration before play.
 * A mismatch sends a targeted reject and never joins that run.
 *
 * Consumers authenticate authority against fromPeerId (coordinatorId is only a
 * claim), accept only the elected coordinator's generation, and require strictly
 * increasing stateSeq within it. Participant seq increases per (runId, sender),
 * shared by updates and leave. No payload can assert its participant's identity.
 *
 * State anchors are in the coordinator's monotonic clock. Clock replies echo the
 * requestId and coordinator receive/send times; the requester retains its own
 * send/receive times locally to estimate offset. Never subtract timestamps from
 * different clients directly. Negative song positions represent count-in.
 *
 * End is terminal for a runId across ALL generations: delayed proposals, states,
 * or scores cannot revive it. Leave is terminal for that participant in that run;
 * rejoining requires a new runId. Finished/failed updates are final score states.
 * Disconnect/session teardown closes local participation; no payout is on wire.
 */
export type RhythmMessage =
    | Versioned<{ kind: 'hello'; runId?: string }>
    | Versioned<{ kind: 'proposal'; run: RhythmRunIdentity }>
    | Versioned<{
          kind: 'state'; run: RhythmRunIdentity; authority: RhythmAuthority;
          phase: 'count-in' | 'playing'; coordinatorTimeMs: number; songPositionMs: number;
      }>
    | Versioned<{ kind: 'reject'; runId: string; reason: RhythmRejection }>
    | Versioned<{ kind: 'clock-request'; runId: string; requestId: string }>
    | Versioned<{
          kind: 'clock-reply'; runId: string; requestId: string;
          coordinatorReceiveMs: number; coordinatorSendMs: number;
      }>
    | Versioned<{
          kind: 'participant'; runId: string; seq: number; joinPositionMs: number;
          status: 'ready' | 'playing' | 'finished' | 'failed';
          score: number; combo: number; maxCombo: number; judged: number; accountable: number;
      }>
    | Versioned<{ kind: 'leave'; runId: string; seq: number }>
    | Versioned<{ kind: 'end'; runId: string; authority: RhythmAuthority; reason: RhythmEndReason }>;
