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
        expect(dev.sentryDsn).toBe('');
        expect(e2e.sentryDsn).toBe('');
        // …and the shipped one does: the pmd-online project's public DSN.
        expect(prod.sentryDsn).toMatch(
            /^https:\/\/[0-9a-f]{32}@o\d+\.ingest\.us\.sentry\.io\/\d+$/,
        );
    });

    it('the shipped build reports through its own origin, never a third-party host', () => {
        // js.sentry-cdn.com and *.ingest.sentry.io are on every common
        // ad-block list: with either in the path, a player with a blocker can
        // send no crash and no issue report (owner playtest 2026-10-06). The
        // SDK is bundled (ngx-utils' `sentry-sdk.ts`), and uploads go to a same-origin
        // path under the API proxy — a path, not a URL.
        expect(prod.sentryTunnel).toBe('/api/pmd/issues');
        expect(prod.sentryTunnel.startsWith(`${prod.apiBaseUrl}/`)).toBe(true);
        expect(prod).not.toHaveProperty('sentryLoaderUrl');
        for (const env of [dev, e2e, prod]) {
            expect(Object.values(env).join(' ')).not.toContain('sentry-cdn.com');
        }
    });

    it('only the shipped build opens Zosma (doc 50 §7.3)', () => {
        // Launch set the prod value; dev and e2e stay empty (no world UI, P2P
        // parties only) — the e2e suite points at its own local relay.
        expect(prod.worldUrl).toBe('wss://world.pmd-online.com');
        expect(dev.worldUrl).toBe('');
        expect(e2e.worldUrl).toBe('');
    });

    it('only the shipped build registers the service worker', () => {
        // Dev would serve stale code between edits, and the e2e suite must
        // boot the build it just made, not a cached shell (angular.json gives
        // only the production configuration a worker to register).
        expect(prod.serviceWorker).toBe(true);
        expect(dev.serviceWorker).toBe(false);
        expect(e2e.serviceWorker).toBe(false);
    });

    it('the source link is empty or an https URL in every build', () => {
        // Settings → Credits shows the link only when this is set; a typo'd
        // scheme would ship a link that goes nowhere (or somewhere unsafe).
        for (const env of [dev, e2e, prod]) {
            expect(env.repositoryUrl).toMatch(/^(?:https:\/\/\S+)?$/);
        }
    });

    it('the e2e build is a non-production build on the real CDN', () => {
        expect(e2e.production).toBe(false);
        expect(e2e.assetBaseUrl).toBe(prod.assetBaseUrl);
    });
});
