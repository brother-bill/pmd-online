import { describe, expect, it } from 'vitest';
import {
    BootRecorder,
    REPORT_LIMITS,
    formatBootStall,
    isCodeFile,
    shortUrl,
    type BootRequest,
    type BootScreen,
} from '../../e2e/helpers/boot-stall-core';

/** The e2e boot report (`e2e/helpers/boot-stall-core.ts`, #7315), driven with plain objects. */

const ORIGIN = 'http://localhost:4201';

function req(path: string, type: string, method = 'GET', failure: string | null = null): BootRequest {
    const url = path.startsWith('http') ? path : `${ORIGIN}${path}`;
    return {
        url: () => url,
        method: () => method,
        resourceType: () => type,
        failure: () => (failure === null ? null : { errorText: failure }),
    };
}

function clock(): { now: () => number; advance(ms: number): void } {
    let t = 1_000;
    return { now: () => t, advance: ms => (t += ms) };
}

const SCREEN: BootScreen = {
    url: `${ORIGIN}/?title=0`,
    readyState: 'complete',
    documentAgeMs: 61_234,
    notice: 'Still loading. This can take a little longer after an update. | Downloading the game…',
    appRootChildren: 0,
    bootHook: true,
    testApi: false,
};

describe('BootRecorder', () => {
    it('keeps what is still out as pending, with its age, and the code files that came back with status and time', () => {
        const c = clock();
        const recorder = new BootRecorder(c.now);
        const doc = req('/?title=0', 'document');
        const main = req('/main-ABC.js', 'script');
        const chunk = req('/chunk-HUNG.js', 'script');
        const font = req('/media/font.woff2', 'font');
        recorder.request(doc);
        recorder.response({ status: () => 200, request: () => doc });
        c.advance(20);
        recorder.finished(doc);
        recorder.request(main);
        recorder.request(font);
        c.advance(150);
        recorder.response({ status: () => 200, request: () => main });
        recorder.finished(main);
        recorder.finished(font);
        recorder.request(chunk);
        c.advance(59_000);

        const snap = recorder.snapshot('deadline', SCREEN);
        expect(snap.elapsedMs).toBe(59_170);
        expect(snap.origin).toBe(ORIGIN);
        expect(snap.pending).toEqual([{ url: `${ORIGIN}/chunk-HUNG.js`, method: 'GET', type: 'script', ageMs: 59_000 }]);
        // The document and the font are not code files; only main.js is listed.
        expect(snap.files).toEqual([{ url: `${ORIGIN}/main-ABC.js`, status: 200, ms: 150 }]);
    });

    it('lists a failed request with its error and takes it off the pending list', () => {
        const c = clock();
        const recorder = new BootRecorder(c.now);
        const chunk = req('/chunk-X.js', 'script', 'GET', 'net::ERR_ABORTED');
        recorder.request(chunk);
        c.advance(300);
        recorder.failedRequest(chunk);
        const snap = recorder.snapshot('x', SCREEN);
        expect(snap.pending).toEqual([]);
        expect(snap.failed).toEqual([{ url: `${ORIGIN}/chunk-X.js`, type: 'script', error: 'net::ERR_ABORTED', ms: 300 }]);
    });

    it('keeps console errors and uncaught exceptions, not other console lines', () => {
        const recorder = new BootRecorder();
        recorder.console('log', 'hello');
        recorder.console('warning', 'careful');
        recorder.console('error', 'Failed to load module script');
        recorder.pageError('boom');
        expect(recorder.snapshot('x', SCREEN).consoleErrors).toEqual(['Failed to load module script', 'uncaught: boom']);
    });

    it('ignores the end of a request it never saw leave (one sent before the call)', () => {
        const recorder = new BootRecorder();
        recorder.finished(req('/old.js', 'script'));
        recorder.failedRequest(req('/old2.js', 'script', 'GET', 'net::ERR_FAILED'));
        const snap = recorder.snapshot('x', SCREEN);
        expect(snap.files).toEqual([]);
        expect(snap.failed).toEqual([]);
    });
});

describe('isCodeFile', () => {
    it('is a script or stylesheet, or a .js / .mjs / .css path whatever it was fetched as', () => {
        expect(isCodeFile(req('/a', 'script'))).toBe(true);
        expect(isCodeFile(req('/a', 'stylesheet'))).toBe(true);
        expect(isCodeFile(req('/chunk-A.js?v=1', 'fetch'))).toBe(true);
        expect(isCodeFile(req('/styles-B.css', 'other'))).toBe(true);
        expect(isCodeFile(req('/i18n/en.json', 'fetch'))).toBe(false);
        expect(isCodeFile(req('/assets-local/a.png', 'image'))).toBe(false);
    });
});

describe('formatBootStall', () => {
    it('says why, what the boot screen said, what is pending (oldest first), what arrived and what failed', () => {
        const report = formatBootStall({
            reason: 'openApp: the game had not booted 60s after the page load began',
            elapsedMs: 60_000,
            origin: ORIGIN,
            pending: [
                { url: `${ORIGIN}/api/pmd/online/presence`, method: 'POST', type: 'fetch', ageMs: 2_000 },
                { url: `${ORIGIN}/chunk-HUNG.js`, method: 'GET', type: 'script', ageMs: 58_500 },
            ],
            files: [{ url: `${ORIGIN}/main-ABC.js`, status: 200, ms: 150 }],
            failed: [{ url: 'https://assets.tahatime.com/x.png', type: 'image', error: 'net::ERR_FAILED', ms: 12 }],
            consoleErrors: ['Failed to fetch dynamically imported module'],
            screen: SCREEN,
        });
        expect(report).toContain('openApp failed after 60.0s: openApp: the game had not booted 60s');
        expect(report).toContain('Boot screen: Still loading. This can take a little longer after an update. | Downloading the game…');
        expect(report).toContain('app-root children 0 · __pmdBoot present · __pmdTestApi absent');
        const pending = report.split('\n').filter(line => /^\s+\d.*(GET|POST) /.test(line));
        expect(pending[0]).toContain('58.5s  GET script     /chunk-HUNG.js');
        expect(pending[1]).toContain('2.0s  POST fetch      /api/pmd/online/presence');
        expect(report).toContain('JS and CSS that arrived, in order (1):\n  200   150ms  /main-ABC.js');
        // Another origin is shown whole.
        expect(report).toContain('https://assets.tahatime.com/x.png  net::ERR_FAILED');
        expect(report).toContain('Console errors (1):\n  Failed to fetch dynamically imported module');
    });

    it('says the page was gone instead of a boot screen, and still shows paths on the recorded origin', () => {
        const report = formatBootStall({
            reason: 'Target page, context or browser has been closed',
            elapsedMs: 200_000,
            origin: ORIGIN,
            pending: [{ url: `${ORIGIN}/chunk-HUNG.js`, method: 'GET', type: 'script', ageMs: 199_000 }],
            files: [],
            failed: [],
            consoleErrors: [],
            screen: 'the page was already closed (the test timed out first)',
        });
        expect(report).toContain('Boot screen: the page was already closed (the test timed out first)');
        expect(report).toContain(' /chunk-HUNG.js');
        expect(report).toContain('JS and CSS that arrived, in order (0):\n  none');
    });

    it('stays a few KB however much the page did', () => {
        const many = Array.from({ length: 500 }, (_, i) => ({
            url: `${ORIGIN}/chunk-${'X'.repeat(300)}-${i}.js`,
            method: 'GET',
            type: 'script',
            ageMs: i,
            status: 200,
            ms: i,
            error: 'net::ERR_ABORTED',
        }));
        const report = formatBootStall({
            reason: 'x'.repeat(5_000),
            elapsedMs: 1,
            origin: ORIGIN,
            pending: many,
            files: many,
            failed: many,
            consoleErrors: many.map(row => row.url),
            screen: SCREEN,
        });
        expect(report.length).toBeLessThanOrEqual(REPORT_LIMITS.totalChars + 80);
        expect(report).toContain(`… and ${500 - REPORT_LIMITS.pending} more`);
        // A row is a URL or message cut to `lineChars` plus its columns; the
        // reason and the boot notice are cut to `reasonChars` plus a label.
        const longest = Math.max(REPORT_LIMITS.lineChars + 120, REPORT_LIMITS.reasonChars + 60);
        for (const line of report.split('\n')) expect(line.length).toBeLessThan(longest);
    });
});

describe('shortUrl', () => {
    it('shows a same-origin URL as its path and query, anything else whole', () => {
        expect(shortUrl(`${ORIGIN}/chunk-A.js?v=2`, ORIGIN)).toBe('/chunk-A.js?v=2');
        expect(shortUrl('https://assets.tahatime.com/a.png', ORIGIN)).toBe('https://assets.tahatime.com/a.png');
        expect(shortUrl('not a url', ORIGIN)).toBe('not a url');
    });
});
