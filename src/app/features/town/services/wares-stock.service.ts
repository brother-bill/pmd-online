import { Injectable, inject } from '@angular/core';
import type { HttpContext } from '@angular/common/http';
import { PmdWaresService } from '@singularity/contracts/angular';
import {
    WARES_ERROR_CODES,
    WARES_ERRORS,
    WaresPurchaseCheckRequestSchema,
    WaresPurchaseCheckResponseSchema,
    WaresStockResponseSchema,
} from '@singularity/pmd-contracts';
import type { WaresErrorCode, WaresPurchaseCheckRequest, WaresStockResponse } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { PmdReadService } from '../../../core/services/pmd-read/pmd-read.service';
import { MARKET } from '../../../shared/config/balance.config';
import { pmdCall } from '../../../shared/lib/http/pmd-call';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Why the counter is closed:
 *
 * - `unreachable`: no answer came back (offline, a timeout, the shared read
 *   budget backing off), or only an answer for a day already over.
 * - `refused`: api-time answered with a status that is not ok (a 4xx, a 5xx,
 *   a 429).
 * - `malformed`: api-time answered 2xx with a body the contract's schema
 *   refuses, or with a stock for a game day already over on the server's own
 *   clock as this client holds it.
 */
export type WaresClosedReason = 'unreachable' | 'refused' | 'malformed';

/** Today's Sudowoodo stock as api-time answered it, or why there is none. */
export type WaresStock =
    | { state: 'open'; stock: WaresStockResponse }
    | { state: 'closed'; reason: WaresClosedReason };

/**
 * What `POST /pmd/wares/check` said: `'ok'`, a refusal it names
 * (`WARES_ERROR_CODES`), or `'unreachable'` when there was no verdict to be
 * had (offline, a timeout, a throttle, a refusal with no code of ours, a body
 * the contract refuses). Only `'ok'` sells.
 */
export type WaresCheckResult = 'ok' | WaresErrorCode | 'unreachable';

/**
 * The read's key in `PmdReadService`: the path it requests. Exported for the
 * test API's reset, which drops it so one e2e test's closed counter is never
 * the next one's.
 */
export const WARES_STOCK_PATH = '/pmd/wares';
const STOCK_PATH = WARES_STOCK_PATH;

/**
 * Sudowoodo Wares' day, from api-time (#4598).
 *
 * The stock is the server's: `GET /pmd/wares` is read through the shared
 * `PmdReadService` (its dedupe, cache and read budget), and when it cannot be
 * had the counter is CLOSED. This service never rolls a stock, never makes up
 * a row and never falls back to a list the device built, so every player is
 * offered one list and the purchase check below can hold a sale to it.
 *
 * A stock is good until its `nextRotationAt`, on `ServerClock`'s instant. An
 * answer whose rotation is at or before that instant is never served, cached
 * or not: the read is made again, and the counter is closed if that fails too.
 *
 * Both routes are public (guests play), so neither asks for a session.
 * Nothing runs at construction and nothing is armed: every request is made by
 * a caller (`load`, `check`).
 */
@Injectable({ providedIn: 'root' })
export class WaresStockService {
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(ServerClock);
    private readonly reads = inject(PmdReadService);
    /** The generated client for the two Wares routes (`@singularity/contracts/angular`). */
    private readonly api = inject(PmdWaresService);

    /** A load in flight, shared by every caller that asks while it is out. */
    private pending: Promise<WaresStock> | null = null;

    /** Today's stock, or why the counter is closed. Never rejects. */
    load(): Promise<WaresStock> {
        this.pending ??= this.fetch().finally(() => (this.pending = null));
        return this.pending;
    }

    /**
     * `load()`, asked of api-time again: the closed counter's Try again.
     * A failed read is remembered by `PmdReadService` for a while (so a
     * reopen does not hammer a server that is down), which would hand the
     * press the same closed answer with no request sent; this drops that
     * entry first. A shared 429 backoff still holds: a throttled player is
     * not let past it by pressing harder. Never rejects.
     */
    reload(): Promise<WaresStock> {
        if (!this.pending) this.reads.invalidate([STOCK_PATH]);
        return this.load();
    }

    /**
     * Whether a purchase is in today's stock at this list price and quantity
     * (`buyPrice` before any Haggler discount). Writes nothing on the server.
     * A request the contract refuses is never sent (`'unreachable'`). A 409
     * (`stale-day`, `price-mismatch`) means this client's picture of the day
     * is out of date, so the cached stock is dropped and the next `load`
     * reads it afresh. Never rejects.
     */
    async check(request: WaresPurchaseCheckRequest): Promise<WaresCheckResult> {
        const body = WaresPurchaseCheckRequestSchema.safeParse(request);
        if (!body.success) return 'unreachable';
        const answer = await pmdCall(
            ctx => this.api.pmdCheckWaresPurchase({ pmdWaresPurchaseCheckRequest: body.data }, 'response', false, on(ctx)),
            { schema: WaresPurchaseCheckResponseSchema, timeoutMs: MARKET.requestTimeoutMs, session: this.auth },
        );
        if (answer.ok) return 'ok';
        const code = answer.refusal === 'malformed' ? null : refusalCode(answer.body);
        if (!code) return 'unreachable';
        if (WARES_ERRORS[code] === 409) this.reads.invalidate([STOCK_PATH]);
        return code;
    }

    private async fetch(): Promise<WaresStock> {
        let read = await this.readOnce();
        if (read.stock && !this.current(read.stock) && !read.sent) {
            // A cached answer for a day already over: drop it and ask again.
            this.reads.invalidate([STOCK_PATH]);
            read = await this.readOnce();
        }
        const { stock } = read;
        if (stock && this.current(stock)) return { state: 'open', stock };
        if (stock && read.answered) {
            // api-time answered just now, with a day this clock says is over.
            // Not served, and not left in the cache for the next load either.
            this.reads.invalidate([STOCK_PATH]);
            return { state: 'closed', reason: 'malformed' };
        }
        if (read.malformed) return { state: 'closed', reason: 'malformed' };
        if (read.status !== undefined) return { state: 'closed', reason: 'refused' };
        return { state: 'closed', reason: 'unreachable' };
    }

    /**
     * One read through the shared service, and what it saw: whether a request
     * actually left (`sent`; a cache hit or a backoff sends none), whether
     * api-time answered it with a stock (`answered`), whether a 2xx body
     * failed the schema, and the status of an answer that was not ok.
     */
    private async readOnce(): Promise<{
        stock: WaresStockResponse | null;
        sent: boolean;
        answered: boolean;
        malformed: boolean;
        status: number | undefined;
    }> {
        let sent = false;
        let answered = false;
        let malformed = false;
        const result = await this.reads.read(
            STOCK_PATH,
            ctx => {
                sent = true;
                return this.api.pmdGetWaresStock('response', false, on(ctx));
            },
            body => {
                const parsed = WaresStockResponseSchema.safeParse(body);
                answered = parsed.success;
                malformed = !parsed.success;
                return parsed.success ? parsed.data : null;
            },
            { public: true },
        );
        return { stock: result.data, sent, answered, malformed, status: result.status };
    }

    /** The stock has not rotated yet on the server's clock. */
    private current(stock: WaresStockResponse): boolean {
        return Date.parse(stock.nextRotationAt) > this.clock.now().getTime();
    }
}

function on(context: HttpContext): { context: HttpContext } {
    return { context };
}

/**
 * The Wares code a refusal names, or null. api-time answers a plain
 * `HttpException('<code>')` as `{ statusCode, message: '<code>' }`; a `code`
 * field is read too, as `parseRefusal` in market.service.ts does.
 */
function refusalCode(body: unknown): WaresErrorCode | null {
    if (!isRecord(body)) return null;
    const said = [body['code'], body['message']].find((value): value is string => typeof value === 'string');
    return (WARES_ERROR_CODES as readonly string[]).includes(said ?? '') ? (said as WaresErrorCode) : null;
}
