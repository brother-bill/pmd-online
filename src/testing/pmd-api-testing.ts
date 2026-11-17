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
    { status = 200, body = null, headers }: PmdApiAnswer = {},
): TestRequest {
    const request = http.expectOne({ method, url });
    request.flush(body as Parameters<TestRequest['flush']>[0], { status, statusText: statusText(status), headers });
    return request;
}

/** `method url` never reaches api-time: the network error a browser reports, status 0. */
export function failPmdApiOffline(http: HttpTestingController, method: PmdApiMethod, url: string): TestRequest {
    const request = http.expectOne({ method, url });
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
    const request = http.expectOne({ method, url });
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
