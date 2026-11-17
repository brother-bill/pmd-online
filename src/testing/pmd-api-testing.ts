import { vi } from 'vitest';
import type { HttpRequest } from '@angular/common/http';
import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';

/**
 * Answers for a generated-client call (`pmdCall`) in a spec, over the
 * `HttpTestingController` that `test-providers.ts` gives every TestBed.
 *
 * Each helper finds the ONE request with that method and URL (the URL as
 * sent, query included: `/api/pmd/save?slot=1`), fails the spec when there
 * is none or more than one, answers it and returns it for a look at what was
 * sent (`request.body`, `request.context`).
 *
 * A service that awaits something before it asks (a save read, a snapshot
 * build) has not sent its request by the time the spec's next line runs. For
 * that, {@link sentPmdApi} waits for the request, and the `answer*` /
 * `fail*` helpers below that take a `TestRequest` answer it, then or later
 * (a request held while the session changes). A call that makes several
 * requests in turn (a write, the re-read it sets off, the acks after that) is
 * answered by {@link servePmdApi}, the way a `fetch` mock answers by URL.
 */

export type PmdApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface PmdApiAnswer {
    /** 200 unless said otherwise. */
    status?: number;
    /** The answer's body: JSON as an object, anything else as a string. Null for none. */
    body?: unknown;
    headers?: Record<string, string>;
}

/** api-time answers `method url` with `status`, `body` and `headers`. */
export function answerPmdApi(
    http: HttpTestingController,
    method: PmdApiMethod,
    url: string,
    answer: PmdApiAnswer = {},
): TestRequest {
    return answerPmdRequest(http.expectOne({ method, url }), answer);
}

/** `method url` never reaches api-time: the network error a browser reports, status 0. */
export function failPmdApiOffline(http: HttpTestingController, method: PmdApiMethod, url: string): TestRequest {
    return failPmdRequestOffline(http.expectOne({ method, url }));
}

/**
 * The ONE request with that method and URL, once it has been sent: waits
 * (`vi.waitFor`, so fake timers advance too) and fails the spec when it never
 * comes. Unanswered, for {@link answerPmdRequest} and the like.
 */
export function sentPmdApi(http: HttpTestingController, method: PmdApiMethod, url: string): Promise<TestRequest> {
    return vi.waitFor(() => http.expectOne({ method, url }));
}

/** What {@link servePmdApi} answers one request with: an answer, or the network error. */
export type PmdApiResponder = (request: HttpRequest<unknown>) => PmdApiAnswer | 'offline';

/**
 * Answers every request `work` sends, as `respond` says, until `work`
 * settles, and settles as it does. Each request is pushed onto `log` as it is
 * answered (method, `urlWithParams`, `headers`, `serializeBody()` for what
 * went over the wire). Real timers only, as {@link startPmdApiServer}.
 */
export async function servePmdApi<T>(
    http: HttpTestingController,
    work: Promise<T>,
    respond: PmdApiResponder,
    log: HttpRequest<unknown>[] = [],
): Promise<T> {
    const server = startPmdApiServer(http, respond, log);
    try {
        return await work;
    } finally {
        server.stop();
    }
}

/**
 * A small api-time for a whole spec: answers every request as `respond`
 * says, from now until `stop()`, the way a `fetch` stand-in answered
 * whatever the code under test sent, whenever it sent it. Each request is
 * pushed onto `log` as it is answered. It looks for open requests on every
 * macrotask, so it is for real timers only; with fake timers, answer each
 * request with {@link sentPmdApi}.
 */
export function startPmdApiServer(
    http: HttpTestingController,
    respond: PmdApiResponder,
    log: HttpRequest<unknown>[] = [],
): { stop(): void } {
    const timer = setInterval(() => {
        for (const request of http.match(() => true)) {
            log.push(request.request);
            let answer: PmdApiAnswer | 'offline';
            try {
                answer = respond(request.request);
            } catch (error) {
                // A request the stand-in does not know: it never arrives, and
                // the throw reaches the spec as an uncaught error.
                failPmdRequestOffline(request);
                throw error;
            }
            if (answer === 'offline') failPmdRequestOffline(request);
            else answerPmdRequest(request, answer);
        }
    }, 0);
    // Whatever is still open after `stop()` is left for `http.verify()`.
    return { stop: () => clearInterval(timer) };
}

/** api-time answers a request already found ({@link sentPmdApi}). */
export function answerPmdRequest(
    request: TestRequest,
    { status = 200, body = null, headers }: PmdApiAnswer = {},
): TestRequest {
    request.flush(body as Parameters<TestRequest['flush']>[0], { status, statusText: statusText(status), headers });
    return request;
}

/** A request already found never reaches api-time: status 0. */
export function failPmdRequestOffline(request: TestRequest): TestRequest {
    request.error(new ProgressEvent('error'), { status: 0, statusText: '' });
    return request;
}

/**
 * A 2xx whose body HttpClient could not read as JSON (an edge's HTML page on
 * a 200). The real XHR backend reports that as an `HttpErrorResponse` with
 * the 2xx status and `{ error, text }`, and the testing backend never parses
 * a body at all, so this gives that shape by hand.
 */
export function answerPmdApiUnreadable(
    http: HttpTestingController,
    method: PmdApiMethod,
    url: string,
    text: string,
    status = 200,
): TestRequest {
    return answerPmdRequestUnreadable(http.expectOne({ method, url }), text, status);
}

/** {@link answerPmdApiUnreadable} for a request already found. */
export function answerPmdRequestUnreadable(request: TestRequest, text: string, status = 200): TestRequest {
    request.error({ error: new SyntaxError('Unexpected token'), text } as unknown as ProgressEvent, { status, statusText: 'OK' });
    return request;
}

function statusText(status: number): string {
    if (status >= 200 && status < 300) return 'OK';
    if (status === 401) return 'Unauthorized';
    if (status === 429) return 'Too Many Requests';
    if (status >= 500) return 'Server Error';
    return 'Refused';
}
