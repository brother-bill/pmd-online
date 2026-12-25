/**
 * The run-level check of an enforced-CSP run (`PMD_E2E_CSP=enforce`, wired as
 * `globalSetup` in `playwright.config.ts` only then; `pnpm run
 * test:e2e:smoke:csp`).
 *
 * The e2e server sends the site's policy enforced, with its `report-uri` at
 * the server itself (`scripts/e2e-csp.mjs`), so every violation in every page
 * of every context lands in one list, the cold-boot specs' own contexts
 * included. A blocked boot already fails its test. A blocked image, sound or
 * fetch the test never looks at fails nothing by itself, so this returns a
 * teardown that fails the run when the list grew, naming each report.
 *
 * Setup also refuses a server that does not send the enforced header: outside
 * CI the config reuses whatever already answers on 4201 (an `ng serve`, or an
 * `e2e:serve` started without the variable), and a run against it would pass
 * having enforced nothing.
 */
import { CSP_REPORT_PATH, describeCspReport } from '../../scripts/e2e-csp.mjs';

const BASE_URL = `http://localhost:${process.env['PMD_E2E_PORT'] || 4201}`;

async function reports(): Promise<unknown[]> {
    const response = await fetch(`${BASE_URL}${CSP_REPORT_PATH}`);
    if (!response.ok) throw new Error(`GET ${CSP_REPORT_PATH} answered ${response.status}`);
    return (await response.json()) as unknown[];
}

export default async function cspEnforcedRun(): Promise<() => Promise<void>> {
    const head = await fetch(`${BASE_URL}/`, { method: 'HEAD' });
    const policy = head.headers.get('content-security-policy');
    if (!policy?.includes(`report-uri ${CSP_REPORT_PATH}`)) {
        throw new Error(
            `PMD_E2E_CSP=enforce, but ${BASE_URL} sends ${policy ? `a different policy: ${policy}` : 'no Content-Security-Policy'}. ` +
                'Stop the server already on 4201 (Playwright reuses it outside CI), then run again.',
        );
    }
    const before = (await reports()).length;
    return async () => {
        const fresh = (await reports()).slice(before);
        if (fresh.length === 0) return;
        throw new Error(
            `The enforced Content-Security-Policy blocked ${fresh.length} request(s) during the run:\n` +
                fresh.map(report => `  - ${describeCspReport(report)}`).join('\n'),
        );
    };
}
