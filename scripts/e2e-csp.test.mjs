/**
 * The enforced policy the e2e server sends (scripts/e2e-csp.mjs): the shipped
 * `_headers`' policy with reports sent to the server and the suite's loopback
 * relay allowed, and nothing else changed. Run with
 * node --test scripts/e2e-csp.test.mjs (also `test:e2e-config`).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
    CSP_REPORT_PATH,
    E2E_ONLY_CONNECT_SOURCES,
    describeCspReport,
    enforcedE2ePolicy,
    loadEnforcedE2ePolicy,
    sitePolicyDirectives,
} from './e2e-csp.mjs';
import { SITE_HEADERS } from './e2e-serve.mjs';

/**
 * The shipped `_headers` lives in the superproject, so the test that reads it
 * is an optional superproject probe, like
 * src/environments/content-security-policy.spec.ts: the one path asked about
 * outside this app is `deploy/registry.yaml`, which says whether the
 * superproject is there. Alone (the public repository, the nightly's
 * standalone clone) it is not and the test skips without touching anything
 * else; inside the superproject `_headers` is read, so a missing one fails.
 */
const IN_SUPERPROJECT = existsSync(join(dirname(fileURLToPath(import.meta.url)), '../../../deploy/registry.yaml'));

const REPORT = 'https://o1.ingest.us.sentry.io/api/2/security/?sentry_key=k&sentry_environment=production';

const HEADERS = `# a comment
/*
  X-Frame-Options: SAMEORIGIN
  Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' 'sha256-abc='; connect-src 'self' wss:; report-uri ${REPORT}; report-to csp
  Reporting-Endpoints: csp="${REPORT}"

/version.json
  Content-Security-Policy: default-src 'none'
`;

test("reads the /* rule's policy, Report-Only or enforced", () => {
    assert.deepEqual(sitePolicyDirectives(HEADERS), [
        "default-src 'self'",
        "script-src 'self' 'sha256-abc='",
        "connect-src 'self' wss:",
        `report-uri ${REPORT}`,
        'report-to csp',
    ]);
    const enforced = HEADERS.replace('Content-Security-Policy-Report-Only:', 'Content-Security-Policy:');
    assert.deepEqual(sitePolicyDirectives(enforced), sitePolicyDirectives(HEADERS));
});

test('enforces the same directives, reporting to the e2e server and allowing the loopback relay', () => {
    assert.equal(
        enforcedE2ePolicy(HEADERS),
        [
            "default-src 'self'",
            "script-src 'self' 'sha256-abc='",
            `connect-src 'self' wss: ${E2E_ONLY_CONNECT_SOURCES.join(' ')}`,
            `report-uri ${CSP_REPORT_PATH}`,
        ].join('; '),
    );
});

test('refuses a _headers with no policy on /*', () => {
    assert.throws(() => sitePolicyDirectives('/*\n  X-Frame-Options: DENY\n'), /no Content-Security-Policy/);
    assert.throws(() => sitePolicyDirectives('/version.json\n  Cache-Control: no-store\n'), /no \/\* rule/);
});

test('a missing superproject is a reason, not a crash', () => {
    assert.match(loadEnforcedE2ePolicy('/nonexistent/_headers').error, /singularity checkout/);
});

test('describes a report as Chromium posts it', () => {
    assert.equal(
        describeCspReport({
            'csp-report': {
                'document-uri': 'http://localhost:4201/',
                'violated-directive': 'img-src',
                'blocked-uri': 'https://cdn.example/a.png',
                'source-file': 'http://localhost:4201/main.js',
                'line-number': 3,
            },
        }),
        'img-src blocked https://cdn.example/a.png on http://localhost:4201/ at http://localhost:4201/main.js:3',
    );
    assert.equal(describeCspReport({ 'csp-report': { 'effective-directive': 'script-src-elem', 'blocked-uri': '' } }), 'script-src-elem blocked (inline) on ?');
});

test('the shipped _headers yields an enforced policy that sends nothing to Sentry', { skip: !IN_SUPERPROJECT && 'no superproject beside this checkout' }, () => {
    const shipped = sitePolicyDirectives(readFileSync(SITE_HEADERS, 'utf8'));
    const { policy } = loadEnforcedE2ePolicy(SITE_HEADERS);
    const directives = policy.split('; ');
    assert.ok(!policy.includes('sentry.io'), policy);
    assert.equal(directives.at(-1), `report-uri ${CSP_REPORT_PATH}`);
    // Every shipped directive but the report ones is there, unchanged except connect-src's additions.
    for (const directive of shipped.filter(d => !/^report-(?:uri|to)\b/.test(d))) {
        const expected = directive.startsWith('connect-src') ? `${directive} ${E2E_ONLY_CONNECT_SOURCES.join(' ')}` : directive;
        assert.ok(directives.includes(expected), `missing: ${expected}`);
    }
});
