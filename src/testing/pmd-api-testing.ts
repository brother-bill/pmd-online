import { vi } from 'vitest';
import { HttpBackend } from '@angular/common/http';
import type { HttpEvent, HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import type { TestRequest } from '@angular/common/http/testing';
import { inject } from '@angular/core';
import type { Provider } from '@angular/core';
import { Observable } from 'rxjs';

/**
 * Answers for a generated-client call (`pmdCall`) in a spec, over the
 * `HttpTestingController` that `test-providers.ts` gives every TestBed.
 *
 * Each helper finds the ONE request with that method and URL (the URL as
 * sent, query included: `/api/pmd/save?slot=1`), fails the spec when there
 * is none or more than one, answers it and returns it for a look at what was
 * sent (`request.body`, `request.context`).
 *
 * A spec whose calls leave behind timers or other awaits (a retry loop, a
 * save write between two calls) cannot answer one request at a time from the
 * outside. It answers every request as it is sent instead, through
 * {@link answerPmdApiAsSent}, the way a `fetch` stub used to.
 *
 * A service that awaits something before it asks (a save read, a snapshot
 * build) has not sent its request by the time the spec's next line runs. For
 * that, {@link sentPmdApi} waits for the request, and the `answer*` /
 * `fail*` helpers below that take a `TestRequest` answer it, then or later
 * (a request held while the session changes). A call that makes several
 * requests in turn (a write, the re-read it sets off, the acks after that) is
 * answered by {@link servePmdApi}, the way a `fetch` mock answers by URL.
 * A service that asks on its own clock (a poll, an effect) under fake timers
 * is answered by {@link answerEachPmdApi}, every open request at a time.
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

/**
 * Every `method url` request open right now, each answered by `answer`
 * (`'offline'` for the network error), oldest first. For a service that asks
 * on its own clock (a poll, an effect, a boot), where a spec cannot say "now
 * there is one": none open is no failure, and the spec counts what it got.
 * A request its caller already cancelled (its timeout ran out) is no longer
 * open: it is dropped, not answered or returned.
 */
export function answerEachPmdApi(
    http: HttpTestingController,
    method: PmdApiMethod,
    url: string,
    answer: PmdApiAnswer | 'offline' | ((request: TestRequest) => PmdApiAnswer | 'offline'),
): TestRequest[] {
    const requests = http.match({ method, url }).filter(request => !request.cancelled);
    for (const request of requests) {
        const given = typeof answer === 'function' ? answer(request) : answer;
        if (given === 'offline') failPmdRequestOffline(request);
        else answerPmdRequest(request, given);
    }
    return requests;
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

/** How {@link answerPmdApiAsSent} answers one request: an answer, or the network failing. */
export type PmdApiReply = PmdApiAnswer | 'offline';

/**
 * A provider that answers each request the moment it is sent, with what
 * `reply` returns for it (a promise is waited for). It goes in the spec's
 * TestBed providers, after the defaults. Answers arrive asynchronously, as
 * the network's do, and a request the caller has already cancelled (a
 * timeout, an abort) is left unanswered.
 *
 * Every request still passes through the `HttpTestingController`, so
 * `verify()` holds, and `reply` sees each one as sent: record them there to
 * assert on the URL, the body or a header.
 */
export function answerPmdApiAsSent(
    reply: (request: HttpRequest<unknown>) => PmdApiReply | Promise<PmdApiReply>,
): Provider {
    return {
        provide: HttpBackend,
        useFactory: () => {
            const http = inject(HttpTestingController);
            // The controller IS the testing backend (`provideHttpClientTesting`).
            const testing = http as unknown as HttpBackend;
            return {
                isTestingBackend: true,
                handle: (request: HttpRequest<unknown>) =>
                    new Observable<HttpEvent<unknown>>(observer => {
                        const subscription = testing.handle(request).subscribe(observer);
                        const [sent] = http.match(open => open === request);
                        void Promise.resolve()
                            .then(() => reply(request))
                            .then(answer => {
                                if (sent.cancelled) return;
                                if (answer === 'offline') {
                                    sent.error(new ProgressEvent('error'), { status: 0, statusText: '' });
                                    return;
                                }
                                const { status = 200, body = null, headers } = answer;
                                sent.flush(body as Parameters<TestRequest['flush']>[0], {
                                    status,
                                    statusText: statusText(status),
                                    headers,
                                });
                            })
                            .catch((error: unknown) => {
                                // A reply that throws is a spec bug: fail the call loudly rather than hang it.
                                if (!sent.cancelled) sent.error(new ProgressEvent('error'), { status: 0, statusText: String(error) });
                                throw error;
                            });
                        return subscription;
                    }),
            } as HttpBackend;
        },
    };
}

function statusText(status: number): string {
    if (status >= 200 && status < 300) return 'OK';
    if (status === 401) return 'Unauthorized';
    if (status === 429) return 'Too Many Requests';
    if (status >= 500) return 'Server Error';
    return 'Refused';
}
