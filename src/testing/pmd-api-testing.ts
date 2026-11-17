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
    flushAnswer(request, { status, body, headers });
    return request;
}

/** `method url` never reaches api-time: the network error a browser reports, status 0. */
export function failPmdApiOffline(http: HttpTestingController, method: PmdApiMethod, url: string): TestRequest {
    const request = http.expectOne({ method, url });
    request.error(new ProgressEvent('error'), { status: 0, statusText: '' });
    return request;
}

/** What a stand-in server says to one request: an answer, or no answer at all (`'offline'`). */
export type PmdApiServer = (request: HttpRequest<unknown>) => PmdApiAnswer | 'offline';

/**
 * Runs `work` with `server` answering every request it makes, for a service
 * whose calls follow one another through awaits (a send, then a receipt
 * read, then a collect) and whose spec keeps the server's state in a fake.
 * Each request is answered as it is found, in the order sent, and the loop
 * waits a macrotask between rounds, so it wants real timers. Resolves to what
 * `work` resolves to.
 */
export async function servePmdApi<T>(http: HttpTestingController, server: PmdApiServer, work: Promise<T>): Promise<T> {
    let settled = false;
    const done = work.finally(() => {
        settled = true;
    });
    // Rejections are the caller's, through `done`.
    done.catch(() => undefined);
    while (!settled) {
        for (const request of http.match(() => true)) {
            if (request.cancelled) continue;
            const answer = server(request.request);
            if (answer === 'offline') request.error(new ProgressEvent('error'), { status: 0, statusText: '' });
            else flushAnswer(request, answer);
        }
        await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    return done;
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

function flushAnswer(request: TestRequest, { status = 200, body = null, headers }: PmdApiAnswer): void {
    request.flush(body as Parameters<TestRequest['flush']>[0], { status, statusText: statusText(status), headers });
}

function statusText(status: number): string {
    if (status >= 200 && status < 300) return 'OK';
    if (status === 401) return 'Unauthorized';
    if (status === 429) return 'Too Many Requests';
    if (status >= 500) return 'Server Error';
    return 'Refused';
}
