import { CompleteBoardMissionResponseSchema } from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * What `POST /pmd/board/complete` said about one turn-in, as the board acts
 * on it (doc 05 §2, doc 24 §2.3).
 *
 * - `recorded`: the server holds the completion. `credited` is true only for
 *   a FIRST completion (`alreadyCompleted: false`), which is the one that
 *   minted the vault Post credit; a replay mints nothing and says so.
 * - `window-closed`: the 400 that says the board's date is outside api-time's
 *   turn-in window, today's game day and yesterday's (api-time #549), and
 *   ONLY that 400 (`isOutOfWindowRefusal`). It is a handled outcome: the job
 *   is expired and nothing pays, here or in the vault. Any other 400 (a body
 *   the route's validation refused, a proxy's own 400) says nothing about
 *   the window, so it is `unsent`, like a 5xx: the job is kept and the
 *   turn-in goes through locally, as an offline one does.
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

/**
 * api-time's refusal of a `boardDate` outside the window, word for word up to
 * the dates it names: `completeBoardMission` in api-time's
 * `src/app-modules/pmd/pmd.service.ts` throws a `BadRequestException` whose
 * message is "boardDate must be today's game day (2026-11-11) or yesterday's
 * (2026-11-10)", and Nest sends it as `{ statusCode: 400, message, error }`.
 * The route carries no machine code for it yet, so the message is the one
 * signal that tells this 400 from every other.
 */
const OUT_OF_WINDOW_MESSAGE = /^boardDate must be today's game day \(\d{4}-\d{2}-\d{2}\) or yesterday's \(\d{4}-\d{2}-\d{2}\)$/;

/** Is this 400 body api-time's out-of-window refusal, and nothing else? */
export function isOutOfWindowRefusal(body: unknown): boolean {
    return isRecord(body) && typeof body['message'] === 'string' && OUT_OF_WINDOW_MESSAGE.test(body['message']);
}

/** Classify the response to a completion POST: its status and its JSON body (null when unreadable). */
export function boardCompletionOutcome(status: number, body: unknown): BoardCompletionOutcome {
    if (status >= 200 && status < 300) {
        const parsed = CompleteBoardMissionResponseSchema.safeParse(body);
        // A 2xx we cannot read still recorded the completion, but it does
        // not tell us a credit was minted, so none is presented.
        return { kind: 'recorded', credited: parsed.success && !parsed.data.alreadyCompleted };
    }
    if (status === 400) return isOutOfWindowRefusal(body) ? { kind: 'window-closed' } : { kind: 'unsent' };
    if (status >= 500) return { kind: 'unsent' };
    return { kind: 'refused', status };
}
