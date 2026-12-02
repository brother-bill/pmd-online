import {
    FOREIGN_SAMPLE_MAX_CHARS,
    FOREIGN_TALLY_KEY,
    ForeignReportTally,
    foreignErrorReason,
    foreignSummaryMessage,
    stackFrameUrls,
    type TallyStorage,
} from './foreign-reports';

const ORIGIN = 'https://pmd-online.com';

/** An error with the stack a browser would have given it. */
function thrown(message: string, stack: string, name = 'TypeError'): Error {
    const error = new Error(message);
    error.name = name;
    error.stack = stack;
    return error;
}

/** What Angular's global listener reports for an ErrorEvent with no error object. */
function wrappedEvent(message: string, filename: string): Error {
    return new Error(message, { cause: { message, filename, lineno: 1, colno: 1 } });
}

describe('foreignErrorReason', () => {
    describe('a global only an injected script uses', () => {
        it.each([
            // PMD-ONLINE-16, a wallet extension or a crypto in-app browser (Safari's wording).
            ["undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')"],
            ["Cannot read properties of undefined (reading 'request') at window.ethereum"],
            // PMD-ONLINE-17, Firefox for iOS.
            ["Can't find variable: __firefox__"],
            // Chrome for iOS and an app's WKWebView bridge.
            ["Can't find variable: __gCrWeb"],
            ["undefined is not an object (evaluating 'window.webkit.messageHandlers')"],
        ])('%s', message => {
            // Even thrown from what looks like the game's own chunk: the global is the evidence.
            const error = thrown(message, `TypeError: ${message}\n    at ${ORIGIN}/chunk-ABC.js:1:2`);
            expect(foreignErrorReason(error, ORIGIN)).toBe('injected-global');
        });

        it("not the game's own field that happens to be called messageHandlers (kitchen-transport.ts)", () => {
            const error = thrown(
                "Cannot read properties of undefined (reading 'messageHandlers')",
                `TypeError: x\n    at KitchenTransport.on (${ORIGIN}/chunk-K.js:3:9)`,
            );
            expect(foreignErrorReason(error, ORIGIN)).toBeNull();
        });

        it('a string rejection naming one', () => {
            expect(foreignErrorReason("Can't find variable: __firefox__", ORIGIN)).toBe('injected-global');
        });
    });

    describe("thrown in an extension's script", () => {
        it.each([
            ['Chrome', `TypeError: x\n    at e (chrome-extension://abcdefgh/content.js:4:11)\n    at ${ORIGIN}/main-1.js:1:1`],
            ['Firefox', `e@moz-extension://0d1f-22/inject.js:4:11\n@${ORIGIN}/main-1.js:1:1`],
            ['Safari', `e@safari-web-extension://ABCD/script.js:4:11`],
            ["Safari's masked URL", `e@webkit-masked-url://hidden/:4:11`],
        ])('%s', (_browser, stack) => {
            expect(foreignErrorReason(thrown('x', stack), ORIGIN)).toBe('extension-frame');
        });

        it("not when the game's own frame threw and an extension only wraps a listener below it", () => {
            const stack =
                `TypeError: boom\n    at HubWorldScene.update (${ORIGIN}/chunk-HUB.js:10:5)\n` +
                '    at HTMLDocument.wrapped (chrome-extension://abcdefgh/hook.js:2:3)';
            expect(foreignErrorReason(thrown('boom', stack), ORIGIN)).toBeNull();
        });
    });

    describe('no frame from the game’s own origin', () => {
        it('a third-party script an extension added (connect.facebook.net), V8 and Firefox wordings', () => {
            const v8 = 'TypeError: x\n    at fbq (https://connect.facebook.net/en_US/fbevents.js:24:1)';
            const firefox = 'fbq@https://connect.facebook.net/en_US/fbevents.js:24:1\n@https://connect.facebook.net/x.js:1:1';
            expect(foreignErrorReason(thrown('x', v8), ORIGIN)).toBe('no-own-frame');
            expect(foreignErrorReason(thrown('x', firefox), ORIGIN)).toBe('no-own-frame');
        });

        it("any one frame of the game's keeps it the game's, a blob: worker of its own and a port included", () => {
            const mixed = `TypeError: x\n    at a (https://cdn.example/lib.js:1:1)\n    at b (${ORIGIN}/chunk-B.js:2:2)`;
            expect(foreignErrorReason(thrown('x', mixed), ORIGIN)).toBeNull();
            const blob = `TypeError: x\n    at blob:${ORIGIN}/0f3a-11:1:2`;
            expect(foreignErrorReason(thrown('x', blob), ORIGIN)).toBeNull();
            const local = 'TypeError: x\n    at main (http://localhost:4201/main-Z.js:10:5)';
            expect(foreignErrorReason(thrown('x', local), 'http://localhost:4201')).toBeNull();
        });

        it("another host that only starts like the game's is not the game's", () => {
            const stack = `TypeError: x\n    at ${ORIGIN}.evil.example/a.js:1:1`;
            expect(foreignErrorReason(thrown('x', stack), ORIGIN)).toBe('no-own-frame');
        });

        it("a URL in the MESSAGE is not a frame: a failed chunk of the game's is still the game's", () => {
            const message = `Failed to fetch dynamically imported module: https://other.example/chunk-ABC.js:1:1`;
            const stack = `TypeError: ${message}`;
            expect(foreignErrorReason(thrown(message, stack), ORIGIN)).toBeNull();
            expect(stackFrameUrls(thrown(message, stack))).toEqual([]);
        });
    });

    describe('an ErrorEvent with no error object (Angular wraps it, from its own listener)', () => {
        it("a cross-origin \"Script error.\": the browser hides details only for another origin's script", () => {
            expect(foreignErrorReason(wrappedEvent('Script error.', ''), ORIGIN)).toBe('no-own-frame');
        });

        it('is placed by the event’s script, not the wrapper’s stack', () => {
            expect(foreignErrorReason(wrappedEvent('x', 'chrome-extension://abc/c.js'), ORIGIN)).toBe('extension-frame');
            expect(foreignErrorReason(wrappedEvent('x', 'https://connect.facebook.net/f.js'), ORIGIN)).toBe('no-own-frame');
            expect(foreignErrorReason(wrappedEvent('x', `${ORIGIN}/chunk-A.js`), ORIGIN)).toBeNull();
            expect(foreignErrorReason(wrappedEvent("Can't find variable: __firefox__", ''), ORIGIN)).toBe('injected-global');
        });

        it('with no script named and any other message, it is sent', () => {
            expect(foreignErrorReason(wrappedEvent('ResizeObserver loop limit exceeded', ''), ORIGIN)).toBeNull();
        });
    });

    describe('what it cannot place is sent', () => {
        it.each([
            ['no stack', Object.assign(new Error('boom'), { stack: undefined })],
            ['a stack with no URL', thrown('boom', 'Error: boom\n    at <anonymous>\n    at native code')],
            ["a unit test's file paths", thrown('boom', 'Error: boom\n    at /workspace/src/a.spec.ts:1:2\n    at file:///x/y.js:3:4')],
            ['a plain string', 'timeout'],
            ['undefined', undefined],
            ['an object with no prototype', Object.create(null) as unknown],
        ])('%s', (_what, error) => {
            expect(foreignErrorReason(error, ORIGIN)).toBeNull();
        });

        it('and with no origin known (a server render), no frame is the game’s, so only the other rules apply', () => {
            const own = `TypeError: x\n    at ${ORIGIN}/chunk-A.js:1:1`;
            expect(foreignErrorReason(thrown('x', own), '')).toBe('no-own-frame');
            expect(foreignErrorReason(thrown('x', 'Error: x'), '')).toBeNull();
        });
    });
});

describe('ForeignReportTally', () => {
    const DAY = Date.UTC(2026, 11, 2, 9);
    const NEXT_DAY = Date.UTC(2026, 11, 3, 0, 5);

    function memory(): TallyStorage & { map: Map<string, string> } {
        const map = new Map<string, string>();
        return { map, getItem: key => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value) };
    }

    it('sends nothing on the day itself, then the whole earlier day once, on the first drop of a later one', () => {
        const store = memory();
        const tally = new ForeignReportTally(() => store, 0.2, () => 0.1);
        expect(tally.record('injected-global', "ReferenceError: Can't find variable: __firefox__", DAY)).toBeNull();
        expect(tally.record('no-own-frame', 'TypeError: x', DAY + 1000)).toBeNull();
        expect(tally.record('injected-global', 'TypeError: y', DAY + 2000)).toBeNull();

        expect(tally.record('extension-frame', 'TypeError: z', NEXT_DAY)).toEqual({
            day: '2026-12-02',
            count: 3,
            reasons: { 'injected-global': 2, 'no-own-frame': 1 },
            sample: "ReferenceError: Can't find variable: __firefox__",
            sampleRate: 0.2,
        });
        // Sent once: the next drop that day counts toward the new day.
        expect(tally.record('extension-frame', 'TypeError: z', NEXT_DAY + 1)).toBeNull();
        expect(JSON.parse(store.map.get(FOREIGN_TALLY_KEY)!)).toEqual({
            day: '2026-12-03',
            count: 2,
            reasons: { 'extension-frame': 2 },
            sample: 'TypeError: z',
        });
    });

    it('a device sampled out sends nothing for that day, and still starts the next one fresh', () => {
        const store = memory();
        const tally = new ForeignReportTally(() => store, 0.2, () => 0.2);
        tally.record('no-own-frame', 'x', DAY);
        expect(tally.record('no-own-frame', 'x', NEXT_DAY)).toBeNull();
        expect(JSON.parse(store.map.get(FOREIGN_TALLY_KEY)!)).toMatchObject({ day: '2026-12-03', count: 1 });
    });

    it('keeps a short sample, and reads garbage or a refusing storage as a fresh day without throwing', () => {
        const store = memory();
        const tally = new ForeignReportTally(() => store, 1, () => 0);
        tally.record('no-own-frame', 'x'.repeat(500), DAY);
        expect(JSON.parse(store.map.get(FOREIGN_TALLY_KEY)!).sample).toHaveLength(FOREIGN_SAMPLE_MAX_CHARS);

        store.map.set(FOREIGN_TALLY_KEY, '{"day":"yesterday","count":-4}');
        expect(tally.record('no-own-frame', 'x', NEXT_DAY)).toBeNull();
        store.map.set(FOREIGN_TALLY_KEY, 'not json');
        expect(tally.record('no-own-frame', 'x', NEXT_DAY)).toBeNull();

        const refusing: TallyStorage = {
            getItem: () => {
                throw new DOMException('denied', 'SecurityError');
            },
            setItem: () => {
                throw new DOMException('full', 'QuotaExceededError');
            },
        };
        expect(new ForeignReportTally(() => refusing, 1, () => 0).record('no-own-frame', 'x', DAY)).toBeNull();
        expect(new ForeignReportTally(() => null, 1, () => 0).record('no-own-frame', 'x', DAY)).toBeNull();
    });

    it("titles the summary with its count, so the issue's events read at a glance", () => {
        const base = { day: '2026-12-02', reasons: {}, sample: '', sampleRate: 0.2 };
        expect(foreignSummaryMessage({ ...base, count: 1 })).toBe('filtered 1 foreign report');
        expect(foreignSummaryMessage({ ...base, count: 21 })).toBe('filtered 21 foreign reports');
    });
});
