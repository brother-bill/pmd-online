// Types for e2e-csp.mjs, which is plain ESM so the e2e server runs it with
// no build and `node --test` runs its spec; the e2e project imports it from
// e2e/helpers/csp-enforced-run.ts and playwright.config.ts.

export const E2E_CSP_ENV: 'PMD_E2E_CSP';
export const E2E_CSP_ENFORCE: 'enforce';
export const CSP_REPORT_PATH: '/__csp-report';
export const E2E_ONLY_CONNECT_SOURCES: readonly string[];
export function sitePolicyDirectives(headersText: string): string[];
export function enforcedE2ePolicy(headersText: string, options?: { reportUri?: string }): string;
export function loadEnforcedE2ePolicy(headersPath: string): { policy: string; error?: undefined } | { error: string; policy?: undefined };
export function describeCspReport(report: unknown): string;
