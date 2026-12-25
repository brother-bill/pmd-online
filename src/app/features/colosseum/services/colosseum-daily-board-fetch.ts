import type { HttpClient } from '@angular/common/http';
import {
    FRIEND_BOARD_ERRORS,
    FriendBoardResponseSchema,
    FriendBoardResultResponseSchema,
    pmdFriendBoards,
    type ColosseumDailyResult,
    type FriendBoardId,
    type FriendBoardResponse,
} from '@singularity/pmd-contracts';
import { accountHoldIn, type AccountHold } from '../../../shared/lib/http/account-hold';
import type { PmdApiSession } from '../../../shared/lib/http/pmd-api';
import type { PmdRequestRefused } from '../../../shared/lib/http/pmd-request';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';

/**
 * The Daily Card's friends ranking on the wire (doc 64 §16.7.5): api-time's
 * `/pmd/friend-boards/colosseum-daily` routes (`pmdFriendBoards`) through
 * `pmdRoute`.
 *
 * Its own chunk, loaded by `ColosseumDailyBoardService` on its first request,
 * as `seeded-attempt-fetch.ts` is: the route definitions and their schemas
 * are not part of the title screen's boot closure (`scripts/boot-js.mjs`).
 *
 * Every function answers; none throws. `unanswered` is anything that is not
 * the server's definite word on what was asked: a network error, a timeout, a
 * 5xx, a 429, or an answer this build cannot read.
 */

const BOARD: FriendBoardId = 'colosseum-daily';

/** No answer, and whether it was the bound that gave up (`ConnectionHealthService.record`). */
export interface DailyBoardUnanswered {
    readonly kind: 'unanswered';
    readonly timedOut: boolean;
}

function unanswered(refused: PmdRequestRefused): DailyBoardUnanswered {
    return { kind: 'unanswered', timedOut: refused.refusal === 'timeout' };
}

/** How a send ended. */
export type DailyBoardSendReply =
    /** Stored: this result, or (`other`) the one the account already had for the day. */
    | { readonly kind: 'counted' | 'other' }
    /** The day has closed: a result is taken until the next game day ends. */
    | { readonly kind: 'late' }
    /** The account is banned or under review. Nothing was stored. */
    | { readonly kind: 'held'; readonly hold: AccountHold }
    | DailyBoardUnanswered;

/**
 * `PUT /pmd/friend-boards/colosseum-daily/{dayKey}`: the day's result. A
 * repeat is harmless. `friend-board.impossible` is not an answer to keep:
 * this build's rules allow the result (the lib's spec holds the two equal), so
 * the server is a release behind, and takes it once it has caught up.
 */
export async function sendDailyBoardResult(
    http: HttpClient,
    session: PmdApiSession,
    dayKey: string,
    result: ColosseumDailyResult,
    timeoutMs: number,
): Promise<DailyBoardSendReply> {
    const answer = await pmdRoute(
        pmdFriendBoards.pmdPutFriendBoardResult,
        { params: { board: BOARD, key: dayKey }, body: result },
        { http, session, schema: FriendBoardResultResponseSchema, timeoutMs },
    );
    if (answer.ok) return { kind: answer.data.counted ? 'counted' : 'other' };
    if (answer.status === 409 && isClosed(answer.body)) return { kind: 'late' };
    const hold = answer.status === 403 ? accountHoldIn(answer.body) : null;
    return hold ? { kind: 'held', hold } : unanswered(answer);
}

/** The keyed refusal of a day that has closed, from the body's `code` or its `message`. */
function isClosed(body: unknown): boolean {
    const error = body as { code?: unknown; message?: unknown } | null;
    return error?.message === FRIEND_BOARD_ERRORS.closed || error?.code === FRIEND_BOARD_ERRORS.closed;
}

/** How a read ended. */
export type DailyBoardReadReply =
    | { readonly kind: 'board'; readonly board: FriendBoardResponse }
    | { readonly kind: 'signed-out' }
    | DailyBoardUnanswered;

/** `GET /pmd/friend-boards/colosseum-daily?key=`: the caller's and their friends' results for one game day. */
export async function fetchDailyBoard(
    http: HttpClient,
    session: PmdApiSession,
    dayKey: string,
    timeoutMs: number,
): Promise<DailyBoardReadReply> {
    const answer = await pmdRoute(
        pmdFriendBoards.pmdGetFriendBoard,
        { params: { board: BOARD }, query: { key: dayKey } },
        { http, session, schema: FriendBoardResponseSchema, timeoutMs },
    );
    if (answer.ok) return { kind: 'board', board: answer.data };
    return answer.refusal === 'signed-out' ? { kind: 'signed-out' } : unanswered(answer);
}
