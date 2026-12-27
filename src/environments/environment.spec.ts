import { describe, it, expect } from 'vitest';
import { environment as dev } from './environment';
import { environment as prod } from './environment.prod';
import { environment as e2e } from './environment.e2e';
import { environment as community } from './environment.community';
import { environment as communityE2e } from './environment.community-e2e';
import { PMD_REGISTRY_PUBLIC_KEY } from '@singularity/pmd-contracts';
import { registryPublicKeyFor } from '../app/shared/lib/registry/attestation';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** angular.json's build configurations, read from the app root (ng test, test:dir) or the superproject's. */
function buildConfigurations(): Record<string, { fileReplacements?: { replace: string; with: string }[] }> {
    const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const file = ['angular.json', 'apps/pmd-online/angular.json'].map(path => join(cwd, path)).find(existsSync)!;
    const workspace = JSON.parse(readFileSync(file, 'utf8')) as {
        projects: Record<string, { architect: { build: { configurations: Record<string, never> } } }>;
    };
    return Object.values(workspace.projects)[0].architect.build.configurations;
}

/**
 * `debugHooks` opens `__pmdTestApi` on a build where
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

    it('the shipped build reads the art packs from the CDN, dev from this computer, and no other build has them', () => {
        expect(prod.packsUrl).toBe(`${prod.assetBaseUrl}/packs/v1/`);
        expect(dev.packsUrl).toBe('http://localhost:8098/');
        for (const env of [e2e, community, communityE2e]) expect(env.packsUrl).toBe('');
    });

    it('only the shipped build turns players\' old furniture into the packs\'', () => {
        expect(prod.furnitureConversion).toBe(true);
        for (const env of [dev, e2e, community, communityE2e]) expect(env.furnitureConversion).toBe(false);
    });

    it('the shipped build and dev furnish the yard with the packs\' pieces', () => {
        for (const env of [prod, dev]) expect(env.yardPieces).toBe(true);
        for (const env of [e2e, community, communityE2e]) expect(env.yardPieces).toBe(false);
    });

    it('only the shipped build registers the service worker', () => {
        // Dev would serve stale code between edits, and the e2e suite must
        // boot the build it just made, not a cached shell (angular.json gives
        // only the production configuration a worker to register).
        expect(prod.serviceWorker).toBe(true);
        expect(dev.serviceWorker).toBe(false);
        expect(e2e.serviceWorker).toBe(false);
    });

    it('every build verifies the register under the published key; only a dev working copy names a local one', () => {
        // A key committed here would be a key whose private half sits on one
        // developer's machine. The e2e build hands its per-run key over through
        // `__pmdTestApi.useRegistryKey` instead.
        for (const env of [dev, e2e, prod, community, communityE2e]) {
            expect(env.registryPublicKey).toBe('');
            expect(registryPublicKeyFor(env)).toBe(PMD_REGISTRY_PUBLIC_KEY);
        }
        // The shipped and community builds are production builds, so even an
        // edited environment file cannot point their seals at another key.
        for (const env of [prod, community]) {
            expect(env.production).toBe(true);
            expect(registryPublicKeyFor({ ...env, registryPublicKey: 'A'.repeat(43) + '=' })).toBe(PMD_REGISTRY_PUBLIC_KEY);
        }
    });

    it('the source link is empty or an https URL in every build', () => {
        // Settings → Credits shows the link only when this is set; a typo'd
        // scheme would ship a link that goes nowhere (or somewhere unsafe).
        for (const env of [dev, e2e, prod]) {
            expect(env.repositoryUrl).toMatch(/^(?:https:\/\/\S+)?$/);
        }
    });

    it('the e2e build is a non-production build that reads the CDN\'s files on its own origin (epic 77)', () => {
        // The CDN refuses an Origin that is not pmd-online.com, and the suite
        // runs on localhost: its server and its disk mirror fetch the CDN for
        // the page, by Node, with no Origin (scripts/lib/asset-proxy.mjs,
        // e2e/helpers/asset-mirror.ts).
        expect(e2e.production).toBe(false);
        expect(e2e.assetBaseUrl).toBe('/assets-local');
        expect(Object.values(e2e).join(' ')).not.toMatch(/assets\.tahatime\.com/);
    });

    it('the builds with a server keep their server, sign-in, tracker and CDN (the community build changes none of them)', () => {
        for (const env of [dev, e2e, prod]) {
            expect(env.apiBaseUrl).toBe('/api');
            expect(env.googleClientId).not.toBe('');
        }
        // The production build is the one build that loads the CDN itself.
        expect(prod.assetBaseUrl).toBe('https://assets.tahatime.com');
    });

    it('the dev build reads assets from this machine, on the community build\'s path (owner, 2026-12-03)', () => {
        // Served by `pnpm dev` (scripts/dev.mjs) from assets-local/ or
        // PMD_ASSETS_DIR; never the project's CDN by default.
        expect(dev.assetBaseUrl).toBe('/assets-local');
        expect(dev.assetBaseUrl).toBe(community.assetBaseUrl);
    });

    it('the community build talks to nobody: no API, sign-in, tracker or world, assets from its own origin', () => {
        for (const env of [community, communityE2e]) {
            expect(env.apiBaseUrl).toBe('');
            expect(env.googleClientId).toBe('');
            expect(env.sentryDsn).toBe('');
            expect(env.sentryTunnel).toBe('');
            expect(env.worldUrl).toBe('');
            expect(env.serviceWorker).toBe(false);
            // A same-origin path, never a host.
            expect(env.assetBaseUrl).toMatch(/^\/[a-z-]+$/);
            expect(Object.values(env).join(' ')).not.toMatch(/tahatime|pmd-online\.com|sentry|google/i);
        }
        expect(community.assetBaseUrl).toBe('/assets-local');
        expect(community.debugHooks).toBe(false);
    });

    it('the community e2e build is the community build plus the test hooks, nothing else', () => {
        expect(communityE2e).toEqual({ ...community, debugHooks: true });
    });

    it('angular.json builds the community configurations on their environment, with no Sentry SDK bundled', () => {
        const configurations = buildConfigurations();
        const replaced = (name: string) => Object.fromEntries(
            (configurations[name]?.fileReplacements ?? []).map(entry => [entry.replace, entry.with]),
        );
        const sdk = 'libs/kit/ngx-utils/src/lib/crash-report/sentry-sdk.ts';
        expect(replaced('community')).toEqual({
            'src/environments/environment.ts': 'src/environments/environment.community.ts',
            [sdk]: 'src/environments/sentry-sdk.community.ts',
        });
        expect(replaced('community-e2e')).toEqual({
            'src/environments/environment.ts': 'src/environments/environment.community-e2e.ts',
            [sdk]: 'src/environments/sentry-sdk.community.ts',
        });
        // The shipped build keeps its SDK.
        expect(replaced('production')[sdk]).toBeUndefined();
    });
});
