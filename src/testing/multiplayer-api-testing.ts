import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import {
    answerPmdRequest,
    failPmdRequestOffline,
    type PmdApiAnswer,
    type PmdApiMethod,
} from './pmd-api-testing';

/**
 * What the multiplayer specs need beyond `pmd-api-testing.ts`, built on its
 * helpers.
 */

/**
 * Every `method url` request open right now, each answered by `answer`
 * (`'offline'` for the network error), oldest first. For a service that asks
 * on its own clock under fake timers (a poll, an effect, a boot, a refresh
 * timer), where a spec cannot say "now there is one" and
 * `startPmdApiServer`'s real-timer loop does not run: none open is no
 * failure, and the spec counts what it got. A request its caller already
 * cancelled (its timeout ran out) is no longer open: it is dropped, not
 * answered or returned.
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
