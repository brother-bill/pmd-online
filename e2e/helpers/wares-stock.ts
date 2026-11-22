import type { Page, Route } from '@playwright/test';
import {
    WARES_ERRORS,
    WaresPurchaseCheckRequestSchema,
    WaresStockResponseSchema,
    gameDayKey,
    waresPurchaseVerdict,
    waresStockResponseFor,
} from '@singularity/pmd-contracts';

/**
 * Sudowoodo Wares' two api-time routes, answered in the page (#4598).
 *
 * The counter's stock is the server's (`WaresStockService`): with no answer
 * the whole counter is closed, Ground shelf and Sell included. The e2e build
 * has no api-time behind `/api` (`scripts/e2e-serve.mjs` answers a GET it
 * does not serve with the app's own index.html, which the contract's schema
 * refuses), so a spec that shops at Sudowoodo routes the two calls here:
 *
 * - `GET /api/pmd/wares` gets `waresStockResponseFor(now)`, the very builder
 *   api-time answers with, for this instant's game day (pmd-contracts'
 *   `gameDayKey`, 02:00 New York). The page's `ServerClock` has no server to
 *   sync with either, so it runs on this box's clock, the one `now` is read
 *   from here: the two agree on the day.
 * - `POST /api/pmd/wares/check` gets `waresPurchaseVerdict` for that day:
 *   `{ ok: true, dayKey }`, or the refusal's status and code in the shape
 *   NestJS sends (`{ statusCode, message: '<code>' }`).
 *
 * Both are rebuilt on every request, so a run that crosses the 02:00
 * rollover answers the new day, as api-time would.
 */

/** Pages whose Wares routes are already answered: one handler per page, for the worker. */
const routed = new WeakSet<Page>();

/**
 * Answer the Wares routes on `page` as api-time would, from now until the
 * page closes. Idempotent: the `game` fixture's page is the worker's, so the
 * first spec to shop installs the routes and later ones find them.
 */
export async function routeWaresStock(page: Page): Promise<void> {
    if (routed.has(page)) return;
    routed.add(page);
    await page.route('**/api/pmd/wares', answerStock);
    await page.route('**/api/pmd/wares/check', answerCheck);
}

/**
 * Shut the counter: both routes answer 503 until the returned function is
 * called. Registered after `routeWaresStock`, so it is the one Playwright
 * asks first; removing it hands the routes back. The test API's reset drops
 * the client's cached stock (`WARES_STOCK_PATH`), so a closed counter never
 * outlives the test that closed it.
 */
export async function closeWaresStock(page: Page): Promise<() => Promise<void>> {
    const refuse = (route: Route) =>
        route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ statusCode: 503, message: 'Service Unavailable' }),
        });
    await page.route('**/api/pmd/wares', refuse);
    await page.route('**/api/pmd/wares/check', refuse);
    return async () => {
        await page.unroute('**/api/pmd/wares', refuse);
        await page.unroute('**/api/pmd/wares/check', refuse);
    };
}

async function answerStock(route: Route): Promise<void> {
    if (route.request().method() !== 'GET') return route.fallback();
    // Parsed on the way out, so the stub can never drift from the contract.
    const body = WaresStockResponseSchema.parse(waresStockResponseFor(new Date()));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
}

async function answerCheck(route: Route): Promise<void> {
    const request = route.request();
    if (request.method() !== 'POST') return route.fallback();
    const parsed = WaresPurchaseCheckRequestSchema.safeParse(request.postDataJSON());
    if (!parsed.success) {
        await route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({ statusCode: 400, message: 'Bad Request' }),
        });
        return;
    }
    const dayKey = gameDayKey(new Date());
    const verdict = waresPurchaseVerdict(dayKey, parsed.data);
    if (verdict.ok) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, dayKey }) });
        return;
    }
    const status = WARES_ERRORS[verdict.code];
    await route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: status, message: verdict.code }),
    });
}
