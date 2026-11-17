import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';

/**
 * Answers for a generated-client call (`pmdCall`) in a spec, over the
 * `HttpTestingController` that `test-providers.ts` gives every TestBed.
 *
 * Each helper finds the ONE request with that method and URL (the URL as
 * sent, query included: `/api/pmd/save?slot=1`), fails the spec when there
 * is none or more than one, answers it and returns it for a look at what was
 * sent (`request.body`, `request.context`). The one exception is
 * {@link answerEachPmdApi}, for a request nobody can name the moment of.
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
    const request = http.expectOne({ method, url });
    reply(request, answer);
    return request;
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
        if (given === 'offline') unreachable(request);
        else reply(request, given);
    }
    return requests;
}

function reply(request: TestRequest, { status = 200, body = null, headers }: PmdApiAnswer): void {
    request.flush(body as Parameters<TestRequest['flush']>[0], { status, statusText: statusText(status), headers });
}

function unreachable(request: TestRequest): void {
    request.error(new ProgressEvent('error'), { status: 0, statusText: '' });
}

/** `method url` never reaches api-time: the network error a browser reports, status 0. */
export function failPmdApiOffline(http: HttpTestingController, method: PmdApiMethod, url: string): TestRequest {
    const request = http.expectOne({ method, url });
    unreachable(request);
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

function statusText(status: number): string {
    if (status >= 200 && status < 300) return 'OK';
    if (status === 401) return 'Unauthorized';
    if (status === 429) return 'Too Many Requests';
    if (status >= 500) return 'Server Error';
    return 'Refused';
}
