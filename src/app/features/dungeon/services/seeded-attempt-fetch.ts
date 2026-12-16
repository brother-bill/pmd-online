import type { HttpClient } from '@angular/common/http';
import {
    SEEDED_ATTEMPT_CONFIG,
    SEEDED_ATTEMPT_ERROR_CODES,
    SEEDED_ATTEMPT_ERRORS,
    SeededAttemptResultSchema,
    SeededAttemptTicketSchema,
    SeededBoardResponseSchema,
    SeededCheckpointReceiptSchema,
    SeededInputLogSchema,
    SeededTodayResponseSchema,
    pmdSeeded,
    type EndSeededAttemptRequest,
    type SeededAttemptErrorCode,
    type SeededAttemptMode,
    type SeededAttemptResult,
    type SeededAttemptTicket,
    type SeededBoardResponse,
    type SeededTodayResponse,
} from '@singularity/pmd-contracts';
import type { PmdApiSession } from '../../../shared/lib/http/pmd-api';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestRefused } from '../../../shared/lib/http/pmd-request';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';

/**
 * The seeded runs' phase 2 requests (doc 87 §5.2, SR-5): api-time's
 * `/pmd/seeded/*` routes (`pmdSeeded`, SR-4) through `pmdRoute`, which sends
 * the session cookies and renews the session once on a 401, as
 * `pmdApiFetch` does.
 *
 * Its own chunk, loaded by `SeededAttemptsService` on its first request: the
 * route definitions and their schemas are not part of the title screen's
 * boot closure (`scripts/boot-js.mjs`), the layout seed's pattern
 * (`layout-seed-fetch.ts`).
 *
 * Every function answers; none throws. "No answer" (`unanswered`) is
 * anything that is not the server's definite word: a build with no server,
 * a network error, a timeout, a 5xx, a 429, a 503 with no salt, a 401 the
 * renewal could not fix, or an answer this build cannot read.
 */

/** No answer, and whether it was the bound that gave up (`ConnectionHealthService.record`). */
export interface SeededUnanswered {
    readonly kind: 'unanswered';
    readonly timedOut: boolean;
}

function unanswered(refused: PmdRequestRefused): SeededUnanswered {
    return { kind: 'unanswered', timedOut: refused.refusal === 'timeout' };
}

/** A keyed refusal's code (`SEEDED_ATTEMPT_ERRORS`), from the body's `code` or its `message`. */
export function seededRefusalCode(body: unknown): SeededAttemptErrorCode | null {
    if (!body || typeof body !== 'object') return null;
    const error = body as { code?: unknown; message?: unknown };
    for (const value of [error.code, error.message]) {
        if ((SEEDED_ATTEMPT_ERROR_CODES as readonly unknown[]).includes(value)) return value as SeededAttemptErrorCode;
    }
    return null;
}

/** `GET /pmd/seeded/today`: the released seeds (public: guests read it too). */
export async function fetchSeededToday(
    http: HttpClient,
    timeoutMs: number,
): Promise<{ readonly kind: 'today'; readonly today: SeededTodayResponse } | SeededUnanswered> {
    const answer = await pmdRoute(pmdSeeded.pmdGetSeededToday, {}, { http, schema: SeededTodayResponseSchema, timeoutMs });
    return answer.ok ? { kind: 'today', today: answer.data } : unanswered(answer);
}

/** How an open ended. */
export type SeededOpenReply =
    | { readonly kind: 'opened'; readonly ticket: SeededAttemptTicket }
    | { readonly kind: 'refused'; readonly code: typeof SEEDED_ATTEMPT_ERRORS.dailySpent | typeof SEEDED_ATTEMPT_ERRORS.generatorMismatch }
    | SeededUnanswered;

/**
 * `POST /pmd/seeded/attempts` for `mode` under this build's generator. Only
 * the open's two keyed refusals are refusals here; any other answer is no
 * answer, and the run plays as phase 1.
 */
export async function openSeededAttempt(
    http: HttpClient,
    session: PmdApiSession,
    mode: SeededAttemptMode,
    idempotencyKey: string,
    timeoutMs: number,
): Promise<SeededOpenReply> {
    const answer = await pmdRoute(
        pmdSeeded.pmdOpenSeededAttempt,
        { body: { mode, generator: GENERATOR_VERSION } },
        { http, session, schema: SeededAttemptTicketSchema, timeoutMs, headers: { 'Idempotency-Key': idempotencyKey } },
    );
    if (answer.ok) {
        // A ticket for the other mode is not this open's: a server that
        // misread the ask. Play it as no answer rather than the wrong run.
        return answer.data.mode === mode ? { kind: 'opened', ticket: answer.data } : { kind: 'unanswered', timedOut: false };
    }
    const code = answer.status === 409 ? seededRefusalCode(answer.body) : null;
    if (code === SEEDED_ATTEMPT_ERRORS.dailySpent || code === SEEDED_ATTEMPT_ERRORS.generatorMismatch) return { kind: 'refused', code };
    return unanswered(answer);
}

/** `POST …/checkpoints {floor}`: true once the server holds the floor, false otherwise (a pace refusal included). */
export async function reportSeededCheckpoint(
    http: HttpClient,
    session: PmdApiSession,
    attemptKey: string,
    floor: number,
    timeoutMs: number,
): Promise<boolean> {
    const answer = await pmdRoute(
        pmdSeeded.pmdSeededCheckpoint,
        { params: { attemptKey }, body: { floor } },
        { http, session, schema: SeededCheckpointReceiptSchema, timeoutMs },
    );
    return answer.ok;
}

/** How an end ended. */
export type SeededEndReply =
    | { readonly kind: 'recorded'; readonly result: SeededAttemptResult }
    | { readonly kind: 'refused'; readonly code: string }
    | SeededUnanswered;

/**
 * `POST …/end`. A keyed 4xx refusal is the server's definite no; a 4xx
 * without a key (a body it would not take) is one too, under the code
 * `invalid`, because sending the same body again cannot change it.
 *
 * `keptLog` is the attempt's input log as the device kept it (doc 87 §5.3,
 * SR-6). It goes up only when it passes the route's own schema, so a log
 * that storage mangled never costs the attempt its end: the end goes
 * without it.
 */
export async function endSeededAttempt(
    http: HttpClient,
    session: PmdApiSession,
    attemptKey: string,
    body: Omit<EndSeededAttemptRequest, 'log'>,
    timeoutMs: number,
    keptLog: unknown = null,
): Promise<SeededEndReply> {
    // The turns are the client's word, held to the route's bound so a long
    // run is still a body api-time takes.
    const turns = Math.min(Math.max(0, Math.floor(body.turns)), SEEDED_ATTEMPT_CONFIG.maxTurns);
    const log = keptLog === null ? null : SeededInputLogSchema.safeParse(keptLog);
    const answer = await pmdRoute(
        pmdSeeded.pmdEndSeededAttempt,
        { params: { attemptKey }, body: { ...body, turns, ...(log?.success ? { log: log.data } : {}) } },
        { http, session, schema: SeededAttemptResultSchema, timeoutMs },
    );
    if (answer.ok) return { kind: 'recorded', result: answer.data };
    const status = answer.status ?? 0;
    // 401 is a session matter and 429 a pace of asking: both may pass later.
    if (status >= 400 && status < 500 && status !== 401 && status !== 429) {
        return { kind: 'refused', code: seededRefusalCode(answer.body) ?? 'invalid' };
    }
    return unanswered(answer);
}

/** How a board read ended. */
export type SeededBoardReply =
    | { readonly kind: 'board'; readonly board: SeededBoardResponse }
    | { readonly kind: 'signed-out' }
    | SeededUnanswered;

/** `GET /pmd/seeded/board?mode&key`: the caller's and their friends' ended attempts. */
export async function fetchSeededBoard(
    http: HttpClient,
    session: PmdApiSession,
    mode: SeededAttemptMode,
    key: string,
    timeoutMs: number,
): Promise<SeededBoardReply> {
    const answer = await pmdRoute(
        pmdSeeded.pmdGetSeededBoard,
        { query: { mode, key } },
        { http, session, schema: SeededBoardResponseSchema, timeoutMs },
    );
    if (answer.ok) return { kind: 'board', board: answer.data };
    if (answer.refusal === 'signed-out') return { kind: 'signed-out' };
    return unanswered(answer);
}
