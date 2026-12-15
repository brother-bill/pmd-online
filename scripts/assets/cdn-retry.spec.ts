import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
    CDN_RETRY,
    createCdnClient,
    describeAnswer,
    isUnchecked,
    parseRetryAfter,
    rateLimitPauseMs,
    type CdnAnswer,
    type CdnResponse,
    type CdnRetryPolicy,
} from './cdn-retry.ts';

type Reply = number | { status: number; retryAfter?: string } | 'throw';

/**
 * A tree on a fake clock: each URL answers its scripted replies in order (the
 * last one repeats), and `sleep` moves the clock instead of waiting.
 */
function fakeTree(replies: Record<string, Reply[]>, policy: Partial<CdnRetryPolicy> = {}) {
    let clock = 1_000_000;
    const sent: { url: string; at: number; method: string }[] = [];
    const sleeps: number[] = [];
    const logs: string[] = [];
    const served = new Map<string, number>();
    const client = createCdnClient<CdnResponse>(
        {
            fetch: (url, init) => {
                sent.push({ url, at: clock, method: init.method });
                const script = replies[url] ?? [404];
                const index = served.get(url) ?? 0;
                served.set(url, index + 1);
                const reply = script[Math.min(index, script.length - 1)];
                if (reply === 'throw') return Promise.reject(new TypeError('fetch failed'));
                const { status, retryAfter } = typeof reply === 'number' ? { status: reply, retryAfter: undefined } : reply;
                return Promise.resolve({
                    ok: status >= 200 && status < 300,
                    status,
                    headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? (retryAfter ?? null) : null) },
                });
            },
            sleep: ms => {
                sleeps.push(ms);
                clock += ms;
                return Promise.resolve();
            },
            now: () => clock,
            log: line => logs.push(line),
        },
        policy,
    );
    return { client, sent, sleeps, logs, clock: () => clock };
}

const URL_A = 'http://tree.test/a.png';
const URL_B = 'http://tree.test/b.png';

test('a 200 is the file, on the first try', async () => {
    const tree = fakeTree({ [URL_A]: [200] });
    const answer = await tree.client.request(URL_A);
    assert.equal(answer.kind, 'ok');
    assert.equal(answer.status, 200);
    assert.equal(tree.sent.length, 1);
    assert.equal(tree.sent[0].method, 'HEAD');
    assert.deepEqual(tree.sleeps, []);
});

test('GET is passed through, and the response comes back to read', async () => {
    const tree = fakeTree({ [URL_A]: [200] });
    const answer = await tree.client.request(URL_A, 'GET');
    assert.equal(tree.sent[0].method, 'GET');
    assert.ok(answer.kind === 'ok' && answer.response.ok);
});

test('a 429 is never a miss: it waits out the block and asks again', async () => {
    const tree = fakeTree({ [URL_A]: [429, 429, 200] });
    const answer = await tree.client.request(URL_A);
    assert.equal(answer.kind, 'ok');
    assert.equal(tree.sent.length, 3);
    // No Retry-After: the 10 s floor each time, never the 0.5 s backoff.
    assert.deepEqual(tree.sleeps, [10_000, 10_000]);
    assert.equal(tree.sent[1].at - tree.sent[0].at, 10_000);
});

test('a 429 does not use up the tries a miss is confirmed with', async () => {
    // Three 429s and then a 404 that repeats: absent after the 404's own three tries.
    const tree = fakeTree({ [URL_A]: [429, 429, 429, 404] });
    const answer = await tree.client.request(URL_A);
    assert.deepEqual(answer, { kind: 'absent', status: 404 });
    assert.equal(tree.sent.length, 3 + CDN_RETRY.attempts);
});

test('Retry-After in seconds is honored above the floor', async () => {
    const tree = fakeTree({ [URL_A]: [{ status: 429, retryAfter: '25' }, 200] });
    await tree.client.request(URL_A);
    assert.deepEqual(tree.sleeps, [25_000]);
});

test('Retry-After below the floor still waits the 10 s block', async () => {
    const tree = fakeTree({ [URL_A]: [{ status: 429, retryAfter: '1' }, 200] });
    await tree.client.request(URL_A);
    assert.deepEqual(tree.sleeps, [10_000]);
});

test('Retry-After is capped, so a wild value cannot park the run', async () => {
    const tree = fakeTree({ [URL_A]: [{ status: 429, retryAfter: '86400' }, 200] });
    await tree.client.request(URL_A);
    assert.deepEqual(tree.sleeps, [CDN_RETRY.maxRateLimitWaitMs]);
});

test('a 429 that outlasts every wait ends rate-limited, which is unchecked, not absent', async () => {
    const tree = fakeTree({ [URL_A]: [429] });
    const answer = await tree.client.request(URL_A);
    assert.deepEqual(answer, { kind: 'rate-limited', status: 429 });
    assert.ok(isUnchecked(answer));
    assert.equal(tree.sent.length, CDN_RETRY.rateLimitRetries + 1);
    // At least the whole budget of 10 s blocks was waited out before giving up.
    assert.ok(tree.clock() - 1_000_000 >= CDN_RETRY.rateLimitRetries * CDN_RETRY.rateLimitWaitMs);
    assert.match(describeAnswer(answer), /rate-limited \(429\), not a miss/);
});

test('the pause is shared: a request that starts during it waits instead of sending', async () => {
    // A clock that moves only when the test says so, and sleeps that end when it passes them.
    let clock = 0;
    const sleepers: { until: number; wake: () => void }[] = [];
    const sent: { url: string; at: number }[] = [];
    const logs: string[] = [];
    let aServed = 0;
    const client = createCdnClient<CdnResponse>({
        fetch: url => {
            sent.push({ url, at: clock });
            const status = url === URL_A && aServed++ === 0 ? 429 : 200;
            return Promise.resolve({ ok: status === 200, status, headers: { get: () => (status === 429 ? '12' : null) } });
        },
        sleep: ms => new Promise<void>(wake => sleepers.push({ until: clock + ms, wake })),
        now: () => clock,
        log: line => logs.push(line),
    });
    const settle = () => new Promise<void>(resolve => setImmediate(resolve));
    const advance = async (ms: number) => {
        clock += ms;
        for (const sleeper of sleepers.splice(0)) {
            if (sleeper.until <= clock) sleeper.wake();
            else sleepers.push(sleeper);
        }
        await settle();
    };

    const first = client.request(URL_A);
    await settle();
    assert.equal(sent.length, 1, 'A sent once and got its 429');
    await advance(3_000);
    const second = client.request(URL_B);
    await settle();
    assert.equal(sent.length, 1, 'B waits for the pause A started');
    await advance(8_999);
    assert.equal(sent.length, 1, 'still inside the 12 s block');
    await advance(1);
    assert.equal((await first).kind, 'ok');
    assert.equal((await second).kind, 'ok');
    assert.deepEqual(
        sent.map(entry => [entry.url, entry.at]),
        [
            [URL_A, 0],
            [URL_A, 12_000],
            [URL_B, 12_000],
        ],
    );
    // One line for the pause, not one per request.
    assert.equal(logs.length, 1);
    assert.match(logs[0], /pausing 12 s/);
});

test('a 404 counts only when it repeats', async () => {
    const flaky = fakeTree({ [URL_A]: [404, 200] });
    assert.equal((await flaky.client.request(URL_A)).kind, 'ok');
    assert.deepEqual(flaky.sleeps, [500]);

    const gone = fakeTree({ [URL_A]: [404] });
    assert.deepEqual(await gone.client.request(URL_A), { kind: 'absent', status: 404 });
    assert.equal(gone.sent.length, CDN_RETRY.attempts);
    assert.deepEqual(gone.sleeps, [500, 1000]);
});

test('confirmMisses: false takes the first 404', async () => {
    const tree = fakeTree({ [URL_A]: [404, 200] }, { confirmMisses: false });
    assert.deepEqual(await tree.client.request(URL_A), { kind: 'absent', status: 404 });
    assert.equal(tree.sent.length, 1);
});

test('5xx, 408, 409 and network errors retry on the short backoff and end as no-answer', async () => {
    for (const reply of [503, 408, 409] as const) {
        const tree = fakeTree({ [URL_A]: [reply] }, { confirmMisses: false });
        const answer = await tree.client.request(URL_A);
        assert.deepEqual(answer, { kind: 'no-answer', status: reply }, `status ${reply}`);
        assert.ok(isUnchecked(answer));
        assert.deepEqual(tree.sleeps, [500, 1000]);
    }
    const offline = fakeTree({ [URL_A]: ['throw'] });
    const answer = await offline.client.request(URL_A);
    assert.deepEqual(answer, { kind: 'no-answer', status: 0 });
    assert.equal(describeAnswer(answer), 'not checked: no answer');

    const recovers = fakeTree({ [URL_A]: ['throw', 502, 200] });
    assert.equal((await recovers.client.request(URL_A)).kind, 'ok');
});

test('parseRetryAfter reads seconds and HTTP dates', () => {
    const now = Date.parse('2026-12-15T12:00:00Z');
    assert.equal(parseRetryAfter('10', now), 10_000);
    assert.equal(parseRetryAfter(' 0 ', now), 0);
    assert.equal(parseRetryAfter('Tue, 15 Dec 2026 12:00:30 GMT', now), 30_000);
    assert.equal(parseRetryAfter('Tue, 15 Dec 2026 11:00:00 GMT', now), 0);
    assert.equal(parseRetryAfter(null, now), null);
    assert.equal(parseRetryAfter('', now), null);
    assert.equal(parseRetryAfter('soon', now), null);
    assert.equal(parseRetryAfter('-5', now), null);
    assert.equal(parseRetryAfter('1.5', now), null);
});

test('rateLimitPauseMs holds Retry-After between the floor and the cap', () => {
    assert.equal(rateLimitPauseMs(null), 10_000);
    assert.equal(rateLimitPauseMs(0), 10_000);
    assert.equal(rateLimitPauseMs(15_000), 15_000);
    assert.equal(rateLimitPauseMs(10 * 60_000), 60_000);
});

test('describeAnswer gives the status for an answer and the reason for none', () => {
    const answers: [CdnAnswer<unknown>, string][] = [
        [{ kind: 'ok', status: 200, response: null }, '200'],
        [{ kind: 'absent', status: 404 }, '404'],
        [{ kind: 'no-answer', status: 503 }, 'not checked: 503 on every try'],
    ];
    for (const [answer, text] of answers) assert.equal(describeAnswer(answer), text);
});
