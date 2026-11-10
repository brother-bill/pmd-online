import { CompleteBoardMissionResponseSchema } from '@singularity/pmd-contracts';

/**
 * What `POST /pmd/board/complete` said about one turn-in, as the board acts
 * on it (doc 05 §2, doc 24 §2.3).
 *
 * - `recorded`: the server holds the completion. `credited` is true only for
 *   a FIRST completion (`alreadyCompleted: false`), which is the one that
 *   minted the vault Post credit; a replay mints nothing and says so.
 * - `window-closed`: 400. The board's date is outside api-time's turn-in
 *   window, today's game day and yesterday's (api-time #549). The client's
 *   body is always well formed (`boardDate` comes from the posting id), so a
 *   400 here is that refusal and nothing else. It is a handled outcome: the
 *   job is expired and nothing pays, here or in the vault.
 * - `refused`: any other answer the server gave on purpose (403 unlocks not
 *   synced yet, 404 not on that board, 429 throttled, 401). No vault credit;
 *   the local claim still goes through, as it always did.
 * - `unsent`: no word from the server at all (signed out, offline, timed
 *   out, a 5xx). An offline claim stays local-only.
 */
export type BoardCompletionOutcome =
    | { kind: 'recorded'; credited: boolean }
    | { kind: 'window-closed' }
    | { kind: 'refused'; status: number }
    | { kind: 'unsent' };

/** Classify the response to a completion POST. */
export function boardCompletionOutcome(status: number, body: unknown): BoardCompletionOutcome {
    if (status >= 200 && status < 300) {
        const parsed = CompleteBoardMissionResponseSchema.safeParse(body);
        // A 2xx we cannot read still recorded the completion, but it does
        // not tell us a credit was minted, so none is presented.
        return { kind: 'recorded', credited: parsed.success && !parsed.data.alreadyCompleted };
    }
    if (status === 400) return { kind: 'window-closed' };
    if (status >= 500) return { kind: 'unsent' };
    return { kind: 'refused', status };
}
