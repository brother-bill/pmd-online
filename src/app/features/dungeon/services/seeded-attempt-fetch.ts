import type { HttpClient } from '@angular/common/http';
import {
    SEEDED_ATTEMPT_CONFIG,
    SEEDED_ATTEMPT_ERROR_CODES,
    SEEDED_ATTEMPT_ERRORS,
    SEEDED_REPORT_ERRORS,
    SEEDED_REPORT_LIMITS,
    SeededAttemptResultSchema,
    SeededAttemptTicketSchema,
    SeededBoardResponseSchema,
    SeededCheckpointReceiptSchema,
    SeededInputLogSchema,
    SeededPublicBoardResponseSchema,
    SeededTeamVerdictSchema,
    SeededTodayResponseSchema,
    SeededWeeklyRewardResponseSchema,
    pmdSeeded,
    type EndSeededAttemptRequest,
    type SeededAttemptErrorCode,
    type SeededAttemptMode,
    type SeededAttemptResult,
    type SeededAttemptTicket,
    type SeededBoardResponse,
    type SeededBroughtSave,
    type SeededPublicBoardMode,
    type SeededPublicBoardResponse,
    type SeededTodayResponse,
    type SeededWeeklyRewardResponse,
} from '@singularity/pmd-contracts';
import type { PmdApiSession } from '../../../shared/lib/http/pmd-api';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestRefused } from '../../../shared/lib/http/pmd-request';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';

/**
 * The seeded runs' phase 2 and 3 requests (doc 87 §5.2, SR-5; §5.3, SR-7):
 * api-time's `/pmd/seeded/*` routes (`pmdSeeded`, SR-4) through `pmdRoute`, which sends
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

/**
 * A daily's team verdict as this build reads it (doc 87 §5.3.1, SR-8): null
 * when an api-time from before SR-8 sends none, or a later one a word this
 * build does not know. Either way the attempt is as recorded as before; only
 * the line about the public board is missing.
 */
const TEAM = SeededTeamVerdictSchema.nullable().catch(null);
const TICKET = SeededAttemptTicketSchema.extend({ team: TEAM });
const RESULT = SeededAttemptResultSchema.extend({ team: TEAM });

/** How an open ended. */
export type SeededOpenReply =
    | { readonly kind: 'opened'; readonly ticket: SeededAttemptTicket }
    | { readonly kind: 'refused'; readonly code: SeededOpenRefusal }
    /** The key was used for another request: the kept one opened an attempt under another generator, before an update. */
    | { readonly kind: 'stale-key' }
    | SeededUnanswered;

/** The open's keyed refusals: the day's attempt is spent, the week's reward is, or this build is on other floors. */
export type SeededOpenRefusal =
    | typeof SEEDED_ATTEMPT_ERRORS.dailySpent
    | typeof SEEDED_ATTEMPT_ERRORS.generatorMismatch
    | typeof SEEDED_ATTEMPT_ERRORS.rewardSpent;

const OPEN_REFUSALS: readonly string[] = [
    SEEDED_ATTEMPT_ERRORS.dailySpent,
    SEEDED_ATTEMPT_ERRORS.generatorMismatch,
    SEEDED_ATTEMPT_ERRORS.rewardSpent,
] satisfies readonly SeededOpenRefusal[];

function isOpenRefusal(code: SeededAttemptErrorCode | null): code is SeededOpenRefusal {
    return code !== null && OPEN_REFUSALS.includes(code);
}

/**
 * `POST /pmd/seeded/attempts` for `mode` under this build's generator. Only
 * the open's keyed refusals are refusals here; any other answer is no
 * answer, and the run plays as phase 1 (never a rewarded one: `rewarded`).
 *
 * `save` is the save a daily brought its team from (SR-8): the server judges
 * it once, here, for the public daily board. Null leaves it out, which
 * refuses nothing (the verdict is `unnamed`).
 *
 * `rewarded` opens the week's one rewarded attempt (doc 87 §10.3, the weekly
 * only). Its `idempotencyKey` is the one kept for the week
 * (`seeded-reward-open.ts`), so asking again after a lost answer gets the
 * same attempt back. A 422 says the key opened an attempt this build cannot
 * ask for again (an update changed the generator in between): `stale-key`,
 * and a new key asks the server where the week stands now, since it may have
 * started again on this build's floors (doc 87 §12).
 */
export async function openSeededAttempt(
    http: HttpClient,
    session: PmdApiSession,
    mode: SeededAttemptMode,
    idempotencyKey: string,
    timeoutMs: number,
    save: SeededBroughtSave | null = null,
    rewarded = false,
): Promise<SeededOpenReply> {
    const answer = await pmdRoute(
        pmdSeeded.pmdOpenSeededAttempt,
        { body: { mode, generator: GENERATOR_VERSION, ...(save ? { save } : {}), ...(rewarded ? { rewarded } : {}) } },
        { http, session, schema: TICKET, timeoutMs, headers: { 'Idempotency-Key': idempotencyKey } },
    );
    if (answer.ok) {
        // A ticket for the other mode is not this open's: a server that
        // misread the ask. Play it as no answer rather than the wrong run.
        return answer.data.mode === mode ? { kind: 'opened', ticket: answer.data } : { kind: 'unanswered', timedOut: false };
    }
    const code = answer.status === 409 ? seededRefusalCode(answer.body) : null;
    if (isOpenRefusal(code)) return { kind: 'refused', code };
    if (rewarded && answer.status === 422) return { kind: 'stale-key' };
    return unanswered(answer);
}

/** How a read of the week's reward ended. */
export type SeededWeeklyRewardReply =
    | { readonly kind: 'reward'; readonly reward: SeededWeeklyRewardResponse }
    /** An api-time older than the route: the week pays nothing, so the gate offers nothing. */
    | { readonly kind: 'missing' }
    | { readonly kind: 'signed-out' }
    | SeededUnanswered;

/** `GET /pmd/seeded/weekly-reward`: where the week's one rewarded attempt stands (doc 87 §10.3). */
export async function fetchSeededWeeklyReward(http: HttpClient, session: PmdApiSession, timeoutMs: number): Promise<SeededWeeklyRewardReply> {
    const answer = await pmdRoute(
        pmdSeeded.pmdGetSeededWeeklyReward,
        {},
        { http, session, schema: SeededWeeklyRewardResponseSchema, timeoutMs },
    );
    if (answer.ok) return { kind: 'reward', reward: answer.data };
    if (answer.refusal === 'signed-out') return { kind: 'signed-out' };
    if (answer.status === 404) return { kind: 'missing' };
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
        { http, session, schema: RESULT, timeoutMs },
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

/** How a public board read ended. */
export type SeededPublicBoardReply = { readonly kind: 'board'; readonly board: SeededPublicBoardResponse } | SeededUnanswered;

/**
 * `GET /pmd/seeded/board/public?mode&key` (doc 87 §5.3, SR-7): every
 * account's ended attempt, the weekly's rewarded one, with the review hold; the daily's holds only
 * the attempts whose team the server still holds, judged at each read
 * (§5.3.1, SR-8). Public: a guest reads it too. The session goes with it so
 * a signed-in caller's own row says so.
 */
export async function fetchSeededPublicBoard(
    http: HttpClient,
    session: PmdApiSession,
    mode: SeededPublicBoardMode,
    key: string,
    timeoutMs: number,
): Promise<SeededPublicBoardReply> {
    const answer = await pmdRoute(
        pmdSeeded.pmdGetSeededPublicBoard,
        { query: { mode, key } },
        { http, session, schema: SeededPublicBoardResponseSchema, timeoutMs },
    );
    return answer.ok ? { kind: 'board', board: answer.data } : unanswered(answer);
}

/**
 * How a board report went, each its own line in the dialog:
 *
 *  - `sent`: filed for an admin (204).
 *  - `entry-unknown`: no public board shows the entry any more (404).
 *  - `self-report`: the entry is the caller's own attempt (400).
 *  - `already-reported`: reported from this account before (409).
 *  - `report-limit`: this account's daily cap (429 `seeded.report-limit`).
 *  - `rate-limited`: any other 429 (the route's throttle).
 *  - `signed-out`: no account session, or one api-time refused (401).
 *  - `offline`: no answer at all.
 *  - `unavailable`: anything else (a 5xx, a timeout, a refusal this build
 *    does not know, an api-time older than the route).
 */
export type SeededReportOutcome =
    | 'sent'
    | 'entry-unknown'
    | 'self-report'
    | 'already-reported'
    | 'report-limit'
    | 'rate-limited'
    | 'signed-out'
    | 'offline'
    | 'unavailable';

/** The keyed refusals, by their code (`SEEDED_REPORT_ERRORS`). */
const REPORT_REFUSALS: Readonly<Record<string, SeededReportOutcome>> = {
    [SEEDED_REPORT_ERRORS.entryUnknown]: 'entry-unknown',
    [SEEDED_REPORT_ERRORS.selfReport]: 'self-report',
    [SEEDED_REPORT_ERRORS.alreadyReported]: 'already-reported',
    [SEEDED_REPORT_ERRORS.reportLimit]: 'report-limit',
};

/** A board report's refusal code, from the body's `message` (or `code`); null when it is none of them. */
export function seededReportRefusal(body: unknown): SeededReportOutcome | null {
    if (!body || typeof body !== 'object') return null;
    const error = body as { code?: unknown; message?: unknown };
    for (const value of [error.message, error.code]) {
        if (typeof value === 'string' && Object.hasOwn(REPORT_REFUSALS, value)) return REPORT_REFUSALS[value];
    }
    return null;
}

/**
 * `POST /pmd/seeded/board/reports {entryId, note?}`: the Report button on a
 * public board row. A note that is only whitespace is no note, and a long
 * one is cut to the route's bound.
 */
export async function reportSeededBoardEntry(
    http: HttpClient,
    session: PmdApiSession,
    entryId: number,
    note: string,
    timeoutMs: number,
): Promise<{ readonly outcome: SeededReportOutcome; readonly timedOut: boolean }> {
    const trimmed = note.trim().slice(0, SEEDED_REPORT_LIMITS.noteMaxChars);
    const answer = await pmdRoute(
        pmdSeeded.pmdReportSeededBoardEntry,
        { body: { entryId, ...(trimmed ? { note: trimmed } : {}) } },
        { http, session, timeoutMs },
    );
    if (answer.ok) return { outcome: 'sent', timedOut: false };
    if (answer.status === null) {
        return { outcome: answer.refusal === 'timeout' ? 'unavailable' : 'offline', timedOut: answer.refusal === 'timeout' };
    }
    if (answer.refusal === 'signed-out') return { outcome: 'signed-out', timedOut: false };
    const code = seededReportRefusal(answer.body);
    if (answer.status === 429) return { outcome: code === 'report-limit' ? 'report-limit' : 'rate-limited', timedOut: false };
    return { outcome: code ?? 'unavailable', timedOut: false };
}
