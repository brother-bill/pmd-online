import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { worldDirectoryUrl } from '../app/features/multiplayer/services/world-directory.service';
import { CONNECTION_STATUS_URL } from '../app/shared/config/connection.config';
import { PARTY_SIGNALING_RELAYS } from '../app/features/multiplayer/config/signaling.config';
import { environment as prod } from './environment.prod';

/**
 * Every address the shipped build connects to is allowed by the site's own
 * `connect-src` (audit 2026-11 PMD-02 / LIVE-04). The policy lives in the
 * superproject, `deploy/pages/pmd-online/_headers`, and the addresses here:
 * when the world directory moved to `https://world.pmd-online.com/worlds`,
 * the policy still said only `wss:`, and in its first Report-Only week 81
 * reports said an enforced header would have blocked it. A new origin in an
 * environment file, or a policy edit that drops one, fails here instead.
 *
 * The match is CSP3's, as Chromium applies it, and deliberately no looser: a
 * scheme-source matches its own scheme (and `http:`/`ws:` their secure
 * upgrades), a host-source its scheme, host and path prefix, `'self'` the
 * page's own origin. A `wss:` source does NOT cover an https fetch.
 *
 * It also holds the policy to the inline code the game ships: index.html's
 * boot-notice script and Angular's critical-CSS `onload` handler, each by
 * hash. Those two are all of it. The app never adds an inline script, an
 * `on*` attribute or a `javascript:` URL at run time, and the static pages
 * (`scripts/site-pages`) carry JSON-LD and, on the Story script pages, one
 * external same-origin module (`/static/suggest-edit.<hash>.js`, allowed as
 * 'self'; its check refuses any inline script). So a "Blocked 'script' from
 * 'inline:'" report in Sentry is not the game's unless its `source-file` is a
 * pmd-online.com URL and its `script-sample` is the start of one of those
 * two. Anything else is a script the visitor's browser put into the page (an
 * extension's main-world script, an in-app browser's injection). PMD-ONLINE-12
 * (one event, 2026-12-02, build 2026.12.01+0cc5503) was one of those: that
 * build's index.html, and the live page as Cloudflare served it on
 * 2026-12-03, carried exactly those two inline pieces, both allowed. These
 * reports go from the browser straight to Sentry's security endpoint, so
 * nothing in the client can filter them (crash-report/foreign-reports.ts).
 *
 * The public pmd-online repository has no superproject beside it, so there
 * the policy cannot be read and the checks skip; inside the superproject (the
 * pointer-bump gate, every automated agent job) a missing `_headers` fails instead.
 */

const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
/** `apps/pmd-online` when run from the app (ng test, test:dir), or the superproject root. */
const SUPERPROJECT = ['../..', '.'].map(path => join(cwd, path)).find(root => existsSync(join(root, 'deploy/registry.yaml')));
const HEADERS = SUPERPROJECT && join(SUPERPROJECT, 'deploy/pages/pmd-online/_headers');

/** The app's index.html, from the app (ng test, test:dir) or from the superproject root. */
const INDEX_HTML = ['src/index.html', 'apps/pmd-online/src/index.html'].map(path => join(cwd, path)).find(path => existsSync(path)) ?? '';

/**
 * What Angular's critical-CSS inlining writes on the stylesheet `<link>` of a
 * production build (`media="print" onload="this.media='all'"`): an inline
 * event handler, which needs `'unsafe-hashes'` and its hash to run.
 */
const CRITICAL_CSS_ONLOAD = "this.media='all'";

/** The CSP source expression that allows exactly this inline text. */
const cspHash = (text: string) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

/**
 * The text of each inline `<script>` in an HTML document that the browser
 * runs: no `src`, and no type, a JavaScript type or `module`. A JSON or
 * JSON-LD block is data, never run, and CSP does not govern it. Production
 * builds keep index.html's inline scripts byte for byte, so the source's hash
 * is the shipped one (the image build checks the built HTML again:
 * scripts/deploy/site-image.mjs in the superproject).
 */
function inlineScripts(html: string): string[] {
    const scripts: string[] = [];
    for (const [, attrs, body] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
        const type = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(attrs)?.[1].toLowerCase() ?? '';
        const runs = type === '' || type === 'module' || /^(?:text|application)\/(?:x-)?(?:javascript|ecmascript)$/.test(type);
        if (runs && !/\bsrc\s*=/i.test(attrs)) scripts.push(body);
    }
    return scripts;
}

/** The page's own origin: what `'self'` means and what a relative URL resolves against. */
const SITE = 'https://pmd-online.com';

/** The `/*` rule's CSP, enforced or Report-Only (the check outlives the rename), by directive. */
function sitePolicy(headers: string): Map<string, string[]> {
    const lines = headers.split('\n');
    const start = lines.findIndex(line => line === '/*');
    const rule: string[] = [];
    for (const line of lines.slice(start + 1)) {
        if (!/^\s/.test(line)) break;
        rule.push(line.trim());
    }
    const csp = rule.find(line => /^Content-Security-Policy(?:-Report-Only)?:/i.test(line));
    if (!csp) throw new Error("_headers' /* rule sends no Content-Security-Policy");
    const policy = new Map<string, string[]>();
    for (const directive of csp.slice(csp.indexOf(':') + 1).split(';')) {
        const [name, ...sources] = directive.trim().split(/\s+/);
        if (name && !policy.has(name.toLowerCase())) policy.set(name.toLowerCase(), sources);
    }
    return policy;
}

/** The scheme a source names also allows its secure upgrade, nothing else. */
const schemeMatches = (source: string, url: string) =>
    source === url || (source === 'http' && url === 'https') || (source === 'ws' && url === 'wss');

/** Whether one source expression allows a fetch of `target` from a page on {@link SITE}. */
function sourceAllows(source: string, target: URL): boolean {
    const scheme = target.protocol.slice(0, -1);
    if (source === "'self'") {
        const self = new URL(SITE);
        const sameHost = target.host === self.host;
        // CSP3: 'self' on an https page also covers wss: to the same host.
        return sameHost && (target.protocol === self.protocol || scheme === 'wss');
    }
    if (source.startsWith("'")) return false; // nonces, hashes, keywords: never a URL
    const schemeOnly = /^([a-z][a-z0-9+.-]*):$/i.exec(source);
    if (schemeOnly) return schemeMatches(schemeOnly[1].toLowerCase(), scheme);
    const host = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([^/:]+|\*)(?::(\d+|\*))?(\/.*)?$/i.exec(source);
    if (!host) return false;
    const [, sourceScheme, wildcard, sourceHost, port, path] = host;
    if (!schemeMatches((sourceScheme ?? new URL(SITE).protocol.slice(0, -1)).toLowerCase(), scheme)) return false;
    const hostname = target.hostname.toLowerCase();
    if (sourceHost !== '*') {
        const want = sourceHost.toLowerCase();
        if (wildcard ? !hostname.endsWith(`.${want}`) : hostname !== want) return false;
    }
    if (port && port !== '*' && port !== (target.port || (scheme === 'http' || scheme === 'ws' ? '80' : '443'))) {
        return false;
    }
    if (!path || path === '/') return true;
    return path.endsWith('/') ? target.pathname.startsWith(path) : target.pathname === path;
}

const allows = (sources: readonly string[], url: string) => sources.some(source => sourceAllows(source, new URL(url, SITE)));

/** Each address the production build connects to, with what it is for. */
function shippedConnections(): { what: string; url: string }[] {
    const directory = worldDirectoryUrl(prod.worldUrl);
    if (directory === null) throw new Error('the production build has no world directory');
    return [
        { what: 'the API (every HttpClient call)', url: `${prod.apiBaseUrl}/pmd/save` },
        { what: 'the Sentry tunnel', url: prod.sentryTunnel },
        { what: 'the connection status page', url: CONNECTION_STATUS_URL },
        { what: 'the CDN', url: `${prod.assetBaseUrl}/sprites/manifest.json` },
        { what: 'the Zosma relay socket', url: prod.worldUrl },
        { what: "the Zosma relay's world directory", url: directory },
        ...PARTY_SIGNALING_RELAYS.map(url => ({ what: 'a party signalling relay', url })),
    ];
}

describe('the CSP matcher this spec uses', () => {
    it('follows CSP3 on the cases the policy depends on', () => {
        expect(allows(['wss:'], 'wss://world.pmd-online.com')).toBe(true);
        // The audit's finding: wss: never covered the directory's https fetch.
        expect(allows(["'self'", 'wss:'], 'https://world.pmd-online.com/worlds')).toBe(false);
        expect(allows(['https://world.pmd-online.com'], 'https://world.pmd-online.com/worlds')).toBe(true);
        expect(allows(['https://accounts.google.com/gsi/'], 'https://accounts.google.com/gsi/status')).toBe(true);
        expect(allows(['https://accounts.google.com/gsi/'], 'https://accounts.google.com/o/oauth2')).toBe(false);
        expect(allows(["'self'"], '/api/pmd/issues')).toBe(true);
        expect(allows(["'self'"], 'https://www.pmd-online.com.evil.example/')).toBe(false);
        expect(allows(['https://assets.tahatime.com'], 'https://evil.example/?https://assets.tahatime.com')).toBe(false);
        expect(allows(['*.tahatime.com'], 'https://assets.tahatime.com/x')).toBe(true);
        expect(allows(['*.tahatime.com'], 'https://tahatime.com/x')).toBe(false);
    });
});

describe.skipIf(!SUPERPROJECT)("pmd-online's Content-Security-Policy (deploy/pages/pmd-online/_headers)", () => {
    const policy = () => sitePolicy(readFileSync(HEADERS!, 'utf8'));

    it('allows every address the shipped build connects to', () => {
        const connectSrc = policy().get('connect-src') ?? policy().get('default-src') ?? [];
        const blocked = shippedConnections()
            .filter(({ url }) => !allows(connectSrc, url))
            .map(({ what, url }) => `${what}: ${url}`);
        expect(blocked).toEqual([]);
    });

    it('names the world directory itself, not a wildcard that would cover it', () => {
        expect(policy().get('connect-src')).toContain('https://world.pmd-online.com');
    });

    it('runs every inline script index.html carries: each one is in script-src by hash', () => {
        const scriptSrc = policy().get('script-src') ?? [];
        const scripts = inlineScripts(readFileSync(INDEX_HTML, 'utf8'));
        expect(scripts.length).toBeGreaterThan(0); // the boot notice; if it moved to a file, drop its hash
        const blocked = scripts.filter(text => !scriptSrc.includes(cspHash(text))).map(cspHash);
        expect(blocked, 'add these to script-src in _headers (and drop the old hash)').toEqual([]);
    });

    it("runs Angular's critical-CSS onload handler: 'unsafe-hashes' and its hash", () => {
        const scriptSrc = policy().get('script-src') ?? [];
        expect(scriptSrc).toContain("'unsafe-hashes'");
        expect(scriptSrc).toContain(cspHash(CRITICAL_CSS_ONLOAD));
    });

    it("keeps 'unsafe-eval' out of script-src: zod runs jitless instead (zod-jitless.ts)", () => {
        const scriptSrc = policy().get('script-src') ?? [];
        expect(scriptSrc).not.toContain("'unsafe-eval'");
        // three's Draco and Basis decoders need wasm, which is a separate, narrower grant.
        expect(scriptSrc).toContain("'wasm-unsafe-eval'");
    });
});
