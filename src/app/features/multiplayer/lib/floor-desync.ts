/**
 * Why a floor lost step with its host, in closed words. The word is all that
 * leaves the device (the breadcrumb, the event log line, the co-op report):
 * never the technical reason beside it, a peer or an id.
 */
export const DESYNC_CAUSES = [
    'scene-replay',
    'own-gap',
    'history-timeout',
    'history-gone',
    'history-incomplete',
    'history-invalid',
    'history-short',
    'resync-timeout',
    'snapshot-gap',
    'intent-lost',
    'intent-unreconciled',
    'round-gap',
    'handover',
] as const;

export type DesyncCause = (typeof DESYNC_CAUSES)[number];

/**
 * How the resync after a desync ended: the host's floor was taken (`yes`),
 * it never came (`no`), or the floor was left before it could (`left`).
 */
export type ResyncOutcome = 'yes' | 'no' | 'left';

/** Where a desync happened, and whether the floor stopped for it. */
export interface FloorDesyncFacts {
    cause: DesyncCause;
    floor: number | null;
    round: number | null;
    /**
     * True: the turn gate closed and the player was told. False: the host's
     * floor was fetched, or already in hand, and play went on behind it.
     */
    stopped: boolean;
}

/** One desync as the co-op report keeps it, across floor changes. */
export interface FloorDesyncRecord extends FloorDesyncFacts {
    /** How its resync ended, or null while none has. */
    resync: { outcome: ResyncOutcome; ms: number } | null;
}

/** The kept desyncs as one line, oldest first: `F3 r12 round-gap, resync yes 240ms`. */
export function desyncHistoryText(records: readonly FloorDesyncRecord[]): string {
    return records
        .map(({ cause, floor, round, stopped, resync }) =>
            `F${floor ?? '?'} r${round ?? '?'} ${cause}${stopped ? '' : ' (play went on)'}` +
            (resync ? `, resync ${resync.outcome} ${resync.ms}ms` : ''))
        .join('; ');
}
