import { HttpBackend, HttpErrorResponse, HttpEventType, HttpHeaders, HttpResponse } from '@angular/common/http';
import type { HttpEvent, HttpRequest } from '@angular/common/http';
import { TestRequest } from '@angular/common/http/testing';
import type { HttpTestingController } from '@angular/common/http/testing';
import type { Provider } from '@angular/core';
import { Observable } from 'rxjs';

/**
 * Answers for a generated-client call (`pmdCall`) in a spec, two ways.
 *
 * - One request at a time, over the `HttpTestingController` that
 *   `test-providers.ts` gives every TestBed: each helper below finds the ONE
 *   request with that method and URL (the URL as sent, query included:
 *   `/api/pmd/save?slot=1`), fails the spec when there is none or more than
 *   one, answers it and returns it for a look at what was sent
 *   (`request.body`, `request.context`).
 * - A whole api-time, for a spec whose subject makes a chain of requests it
 *   awaits in turn (a reconcile's GET, then its PUT): `providePmdApiServer`
 *   answers every request as it is sent, from one function
 *   ({@link PmdApiServer}), through the real HttpClient and generated client.
 *   `servePmdApi` is the same function behind a stand-in `Pmd*Service`
 *   (`fake-pmd-save.ts`), for a spec that fakes the client itself.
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

/** One request as a spec's api-time sees it. */
export interface PmdApiRequest {
    method: PmdApiMethod;
    /** As sent, query included: `/api/pmd/save?fork=true`. */
    url: string;
    /** The body as it crossed the wire (a copy, read back from its JSON), null for none. */
    body: unknown;
}

/**
 * A spec's api-time: the answer to each request. A throw (or a rejection) is
 * no answer at all, the network error a browser reports for an offline call.
 */
export type PmdApiServer = (request: PmdApiRequest) => PmdApiAnswer | Promise<PmdApiAnswer>;

/**
 * HttpClient's backend as `serve`: every request is answered one microtask
 * after it is sent (never synchronously, as a real one never is), and one
 * the caller dropped first (a timeout, an abort) is never answered.
 * Replaces the testing backend, so `HttpTestingController` sees nothing.
 */
export function providePmdApiServer(serve: PmdApiServer): Provider[] {
    return [{ provide: HttpBackend, useValue: new ServedBackend(serve) }];
}

class ServedBackend implements HttpBackend {
    constructor(private readonly serve: PmdApiServer) {}

    handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
        return new Observable<HttpEvent<unknown>>(observer => {
            const request = new TestRequest(req, observer);
            let open = true;
            observer.next({ type: HttpEventType.Sent });
            void Promise.resolve()
                .then(() => this.serve(asSent(req.method, req.urlWithParams, req.serializeBody())))
                .then(
                    ({ status = 200, body = null, headers }) => {
                        if (!open) return;
                        // The real backend's answer to a 2xx it cannot read
                        // as JSON (an edge's page on a 200).
                        if (isUnreadable(status, body)) {
                            request.error({ error: new SyntaxError('Unexpected token'), text: body } as unknown as ProgressEvent, { status, statusText: 'OK' });
                            return;
                        }
                        request.flush(body as Parameters<TestRequest['flush']>[0], { status, statusText: statusText(status), headers });
                    },
                    () => {
                        if (open) request.error(new ProgressEvent('error'), { status: 0, statusText: '' });
                    },
                );
            return () => {
                open = false;
            };
        });
    }
}

/**
 * `serve`'s answer to `method url body`, as a generated `Pmd*Service` call
 * observing the response gives it: an `HttpResponse` for a 2xx, an
 * `HttpErrorResponse` with the body as its `error` otherwise, and status 0
 * when `serve` throws. Answered one microtask after it is subscribed.
 */
export function servePmdApi(
    serve: PmdApiServer,
    method: PmdApiMethod,
    url: string,
    body: unknown = null,
): Observable<HttpResponse<unknown>> {
    return new Observable<HttpResponse<unknown>>(observer => {
        let open = true;
        void Promise.resolve()
            .then(() => serve(asSent(method, url, body === null ? null : JSON.stringify(body))))
            .then(
                ({ status = 200, body: answer = null, headers }) => {
                    if (!open) return;
                    const init = { status, statusText: statusText(status), headers: new HttpHeaders(headers), url };
                    if (isUnreadable(status, answer)) {
                        observer.error(new HttpErrorResponse({ ...init, error: { error: new SyntaxError('Unexpected token'), text: answer } }));
                    } else if (status >= 200 && status < 300) {
                        observer.next(new HttpResponse({ ...init, body: answer }));
                        observer.complete();
                    } else {
                        observer.error(new HttpErrorResponse({ ...init, error: answer }));
                    }
                },
                () => {
                    if (open) observer.error(new HttpErrorResponse({ status: 0, statusText: '', error: new ProgressEvent('error'), url }));
                },
            );
        return () => {
            open = false;
        };
    });
}

function asSent(method: string, url: string, body: unknown): PmdApiRequest {
    // The body as serialized for the wire, read back: what the server got,
    // and a copy the caller can no longer change.
    const read = typeof body === 'string' ? readJson(body) : (body ?? null);
    return { method: method as PmdApiMethod, url, body: read };
}

/** A 2xx string body that is not JSON: what HttpClient cannot read for a JSON call. */
function isUnreadable(status: number, body: unknown): body is string {
    return status >= 200 && status < 300 && typeof body === 'string' && readJson(body) === body;
}

function readJson(text: string): unknown {
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return text;
    }
}

function statusText(status: number): string {
    if (status >= 200 && status < 300) return 'OK';
    if (status === 401) return 'Unauthorized';
    if (status === 429) return 'Too Many Requests';
    if (status >= 500) return 'Server Error';
    return 'Refused';
}
