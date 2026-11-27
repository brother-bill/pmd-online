// The site's Content-Security-Policy, ENFORCED, for the e2e server
// (`PMD_E2E_CSP=enforce`, `pnpm run test:e2e:smoke:csp`).
//
// Production sends the policy from the superproject's
// `deploy/pages/pmd-online/_headers`, enforced since 2026-11-27 (it was
// Report-Only before, and this run was "Before enforcing" step 3 in
// deploy/pages/README.md, "Content-Security-Policy": the smoke tier against a
// server that sends the enforced header, so a blocked boot fails a test
// rather than a player). This module reads the very `_headers` that ships and
// makes the policy the e2e server sends from it, so the run tests the policy
// players get, never a copy of it. Run it whenever that policy changes.
//
// Two edits, both because this is a test run, not production:
//   - where reports go. The shipped `report-uri` / `report-to` point at
//     Sentry; a test run must not post there. They become one `report-uri`
//     at the e2e server itself (`CSP_REPORT_PATH`), which keeps every report
//     and lets the run fail on one (`e2e/helpers/csp-enforced-run.ts`).
//   - the suite's own loopback servers. Zosma's e2e runs a local
//     `apps/pmd-world` (`e2e/helpers/world-relay.ts`): its socket at
//     `ws://localhost:<port>` and its world directory at
//     `http://localhost:<port>/worlds`, the stand-ins for
//     `wss://world.pmd-online.com` and `https://world.pmd-online.com/worlds`,
//     which production's `wss:` and `https://world.pmd-online.com` cover and a
//     loopback URL on another port does not. So `connect-src` gains
//     `E2E_ONLY_CONNECT_SOURCES`, nothing else. The first enforced run without
//     the http pair reported the directory and failed Zosma's smoke test.
//
// No `import.meta` in this file: playwright.config.ts and
// e2e/helpers/csp-enforced-run.ts import it, and Playwright's Babel transform
// turns a module that mentions `import.meta` into CommonJS that Node then
// evaluates as ESM (config/fleet-e2e-guard.mjs, `findSupervisor`). The path
// of the shipped `_headers` is therefore e2e-serve.mjs's `SITE_HEADERS`.
//
// Tests: node --test scripts/e2e-csp.test.mjs (also `test:e2e-config`).

import { existsSync, readFileSync } from 'node:fs';

/** The variable that turns the e2e server's enforced policy on, and its one value. */
export const E2E_CSP_ENV = 'PMD_E2E_CSP';
export const E2E_CSP_ENFORCE = 'enforce';

/** Where the e2e server takes reports (POST) and hands them back (GET). */
export const CSP_REPORT_PATH = '/__csp-report';

/** The suite's local world relay; see the header. */
export const E2E_ONLY_CONNECT_SOURCES = Object.freeze([
    'ws://localhost:*',
    'ws://127.0.0.1:*',
    'http://localhost:*',
    'http://127.0.0.1:*',
]);

/**
 * The `/*` rule's Content-Security-Policy value, enforced or Report-Only
 * (this outlives the rename), split into directives.
 */
export function sitePolicyDirectives(headersText) {
    const lines = headersText.split('\n');
    const start = lines.findIndex(line => line.trim() === '/*');
    if (start < 0) throw new Error('_headers has no /* rule');
    const rule = [];
    for (const line of lines.slice(start + 1)) {
        if (!/^\s/.test(line) || !line.trim()) break;
        rule.push(line.trim());
    }
    const csp = rule.find(line => /^Content-Security-Policy(?:-Report-Only)?:/i.test(line));
    if (!csp) throw new Error("_headers' /* rule sends no Content-Security-Policy");
    return csp
        .slice(csp.indexOf(':') + 1)
        .split(';')
        .map(directive => directive.trim())
        .filter(Boolean);
}

/**
 * The policy as the e2e server enforces it: the shipped directives, reports
 * sent to `reportUri` instead of Sentry, and the suite's loopback relay in
 * `connect-src`.
 */
export function enforcedE2ePolicy(headersText, { reportUri = CSP_REPORT_PATH } = {}) {
    const directives = sitePolicyDirectives(headersText)
        .filter(directive => !/^report-(?:uri|to)\b/i.test(directive))
        .map(directive =>
            /^connect-src\b/i.test(directive) ? [directive, ...E2E_ONLY_CONNECT_SOURCES].join(' ') : directive,
        );
    if (!directives.some(directive => /^connect-src\b/i.test(directive))) {
        throw new Error("the site's policy has no connect-src to add the e2e relay to");
    }
    return [...directives, `report-uri ${reportUri}`].join('; ');
}

/**
 * The enforced policy from the shipped `_headers`, or a reason it cannot be
 * read: a standalone checkout of the public repository has no superproject.
 */
export function loadEnforcedE2ePolicy(headersPath) {
    if (!existsSync(headersPath)) {
        return {
            error: `${headersPath} does not exist: the enforced-CSP run reads the superproject's _headers, so it needs the singularity checkout.`,
        };
    }
    return { policy: enforcedE2ePolicy(readFileSync(headersPath, 'utf8')) };
}

/** One line for a report as Chromium posts it (`{ "csp-report": { … } }`). */
export function describeCspReport(report) {
    const body = report?.['csp-report'] ?? report ?? {};
    const directive = body['effective-directive'] ?? body['violated-directive'] ?? '?';
    const blocked = body['blocked-uri'] || '(inline)';
    const where = body['source-file'] ? ` at ${body['source-file']}:${body['line-number'] ?? '?'}` : '';
    return `${directive} blocked ${blocked} on ${body['document-uri'] ?? '?'}${where}`;
}
