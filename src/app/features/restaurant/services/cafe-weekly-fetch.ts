import type { HttpClient } from '@angular/common/http';
import {
    CAFE_WEEKLY_ERRORS,
    CafeWeeklyBestSchema,
    CafeWeeklyBoardResponseSchema,
    pmdCafe,
    type CafeWeeklyBoardResponse,
    type CafeWeeklyResultRequest,
} from '@singularity/pmd-contracts';
import type { PmdApiSession } from '../../../shared/lib/http/pmd-api';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestRefused } from '../../../shared/lib/http/pmd-request';

/**
 * The Weekly Shift's requests (doc 45 §20.4, #6476): api-time's
 * `/pmd/cafe/weekly/*` routes (`pmdCafe`) through `pmdRoute`.
 *
 * Its own chunk, loaded by `CafeWeeklyService` on its first request, so the
 * route definitions and their schemas stay out of the boot closure
 * (`seeded-attempt-fetch.ts`'s pattern).
 *
 * Every function answers; none throws. "No answer" (`unanswered`) is
 * anything that is not the server's definite word: a build with no server, a
 * network error, a timeout, a 5xx, a 429, a 404 from an api-time older than
 * the routes, or an answer this build cannot read.
 */

/** No answer, and whether it was the bound that gave up (`ConnectionHealthService.record`). */
export interface CafeWeeklyUnanswered {
    readonly kind: 'unanswered';
    readonly timedOut: boolean;
}

function unanswered(refused: PmdRequestRefused): CafeWeeklyUnanswered {
    return { kind: 'unanswered', timedOut: refused.refusal === 'timeout' };
}

/** Whether a refusal says the week is over (`cafe.week-closed`), in the body's `message` or its `code`. */
function weekClosed(body: unknown): boolean {
    if (!body || typeof body !== 'object') return false;
    const error = body as { code?: unknown; message?: unknown };
    return error.message === CAFE_WEEKLY_ERRORS.weekClosed || error.code === CAFE_WEEKLY_ERRORS.weekClosed;
}

/** How sending a best ended: the server holds it (or a better one), its week is over, or no answer. */
export type CafeWeeklySendReply = { readonly kind: 'sent' } | { readonly kind: 'closed' } | CafeWeeklyUnanswered;

/** `POST /pmd/cafe/weekly/results`: a finished shift. The server keeps the higher takings, so a repeat is harmless. */
export async function sendCafeWeeklyBest(
    http: HttpClient,
    session: PmdApiSession,
    result: CafeWeeklyResultRequest,
    timeoutMs: number,
): Promise<CafeWeeklySendReply> {
    const answer = await pmdRoute(
        pmdCafe.pmdRecordCafeWeeklyResult,
        { body: result },
        { http, session, schema: CafeWeeklyBestSchema, timeoutMs },
    );
    if (answer.ok) return { kind: 'sent' };
    return weekClosed(answer.body) ? { kind: 'closed' } : unanswered(answer);
}

/** How a board read ended. */
export type CafeWeeklyBoardReply =
    | { readonly kind: 'board'; readonly board: CafeWeeklyBoardResponse }
    | { readonly kind: 'signed-out' }
    | CafeWeeklyUnanswered;

/** `GET /pmd/cafe/weekly/board?key`: the caller's and their friends' bests for one game week. */
export async function fetchCafeWeeklyBoard(
    http: HttpClient,
    session: PmdApiSession,
    key: string,
    timeoutMs: number,
): Promise<CafeWeeklyBoardReply> {
    const answer = await pmdRoute(
        pmdCafe.pmdGetCafeWeeklyBoard,
        { query: { key } },
        { http, session, schema: CafeWeeklyBoardResponseSchema, timeoutMs },
    );
    if (answer.ok) return { kind: 'board', board: answer.data };
    if (answer.refusal === 'signed-out') return { kind: 'signed-out' };
    return unanswered(answer);
}
