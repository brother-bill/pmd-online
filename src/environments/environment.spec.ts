import { describe, it, expect } from 'vitest';
import { environment as dev } from './environment';
import { environment as prod } from './environment.prod';
import { environment as e2e } from './environment.e2e';

/**
 * `debugHooks` opens `__pmdTestApi` and the F3 menu on a build where
 * `isDevMode()` is false. That is exactly what the e2e build wants and
 * exactly what a shipped build must not have, and the difference between
 * the two is one boolean in a file nobody reads twice — so it is pinned
 * here rather than trusted.
 */
describe('environments', () => {
    it('only the e2e build carries the debug hooks', () => {
        expect(e2e.debugHooks).toBe(true);
        expect(prod.debugHooks).toBe(false);
        // Dev does not need the flag: isDevMode() already opens those gates.
        expect(dev.debugHooks).toBe(false);
    });

    it('only a shipped build may report to the error tracker', () => {
        // A developer's broken local save, or the suite's deliberate ones,
        // must never land in the tracker next to players' real failures.
        expect(dev.sentryLoaderUrl).toBe('');
        expect(e2e.sentryLoaderUrl).toBe('');
        // …and the shipped one does: the pmd-online project's Loader Script.
        expect(prod.sentryLoaderUrl).toMatch(
            /^https:\/\/js\.sentry-cdn\.com\/[0-9a-f]{32}\.min\.js$/,
        );
    });

    it('only the shipped build opens Zosma (doc 50 §7.3)', () => {
        // Launch set the prod value; dev and e2e stay empty (no world UI, P2P
        // parties only) — the e2e suite points at its own local relay.
        expect(prod.worldUrl).toBe('wss://world.pmd-online.com');
        expect(dev.worldUrl).toBe('');
        expect(e2e.worldUrl).toBe('');
    });

    it('the e2e build skips the password gate and keeps the real CDN', () => {
        // `password-gate.ts` returns early when production is false; a gate
        // in front of the suite would fail every spec at the first goto.
        expect(e2e.production).toBe(false);
        expect(e2e.assetBaseUrl).toBe(prod.assetBaseUrl);
    });
});
