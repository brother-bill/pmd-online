import type { Page, Route } from '@playwright/test';
import {
    WARES_ERRORS,
    WaresPurchaseCheckRequestSchema,
    WaresStockResponseSchema,
    gameDayKey,
    wareRoomVerdict,
    waresPurchaseVerdict,
    waresStockResponseFor,
} from '@singularity/pmd-contracts';
import type { WaresPurchaseVerdict, WaresSeasonId, WaresStockResponse } from '@singularity/pmd-contracts';
import { WARE_ROOM_TABLE } from '@singularity/pmd-contracts/ware-rooms';
import { waresStockFixture } from '../../src/testing/wares-stock.fixture';

/**
 * Sudowoodo Wares' two api-time routes, answered in the page (#4598).
 *
 * The counter's stock is the server's (`WaresStockService`): with no answer
 * every shelf is closed, Ground included, and only Sell trades. The e2e build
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
 *   NestJS sends (`{ statusCode, message: '<code>' }`). A piece of the
 *   walk-in shop's rooms (`<file>/<name>`) gets `wareRoomVerdict` instead.
 *
 * Both are rebuilt on every request, so a run that crosses the 02:00
 * rollover answers the new day, as api-time would.
 */

export interface WaresStubOptions {
    /**
     * The season the stock carries. Left out: today's own (none outside
     * every window), exactly as api-time answers. `null`: no season, and
     * today's seasonal rows dropped. A season id: that season's line and
     * rows (`waresStockFixture`'s option, rolled as on the window's first
     * day) on today's everyday stock, so a spec can stand at a seasonal
     * counter on any day of the year. The purchase check then holds a sale
     * to THAT stock, so a seasonal row bought there is sold.
     */
    season?: WaresSeasonId | null;
}

/** Pages whose Wares routes are already answered: one handler per page, for the worker. */
const routed = new WeakSet<Page>();
/** Each routed page's options, as its last `routeWaresStock` call set them. */
const optionsOf = new WeakMap<Page, WaresStubOptions>();

/**
 * Answer the Wares routes on `page` as api-time would, from now until the
 * page closes. The routes are installed once: the `game` fixture's page is
 * the worker's, so the first spec to shop installs them and later ones find
 * them. The OPTIONS are set by every call, so a test that asks for no season
 * never inherits the one an earlier test on the same page asked for. (The
 * test API's reset drops the client's cached stock, so the next load asks.)
 */
export async function routeWaresStock(page: Page, options: WaresStubOptions = {}): Promise<void> {
    optionsOf.set(page, options);
    if (routed.has(page)) return;
    routed.add(page);
    await page.route('**/api/pmd/wares', route => answerStock(route, page));
    await page.route('**/api/pmd/wares/check', route => answerCheck(route, page));
}

/** The stock the stub answers at `now`, with the page's options applied. */
function stubStock(now: Date, page: Page): WaresStockResponse {
    const { season } = optionsOf.get(page) ?? {};
    if (season === undefined) return waresStockResponseFor(now);
    return waresStockFixture(gameDayKey(now), { season, serverTime: now.toISOString() });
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

async function answerStock(route: Route, page: Page): Promise<void> {
    if (route.request().method() !== 'GET') return route.fallback();
    // Parsed on the way out, so the stub can never drift from the contract.
    const body = WaresStockResponseSchema.parse(stubStock(new Date(), page));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
}

async function answerCheck(route: Route, page: Page): Promise<void> {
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
    const now = new Date();
    const dayKey = gameDayKey(now);
    const verdict = parsed.data.itemKey.includes('/')
        ? wareRoomVerdict(WARE_ROOM_TABLE, dayKey, parsed.data)
        : optionsOf.get(page)?.season === undefined
            ? waresPurchaseVerdict(dayKey, parsed.data)
            : stubVerdict(stubStock(now, page), parsed.data);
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

/**
 * `waresPurchaseVerdict`'s checks, in its order, held to a stock the stub
 * made up (a season on a day outside it), which pmd-contracts' own verdict
 * would refuse as never offered.
 */
function stubVerdict(
    stock: WaresStockResponse,
    request: { dayKey: string; itemKey: string; qty: number; buyPrice: number },
): WaresPurchaseVerdict {
    if (request.dayKey !== stock.dayKey) return { ok: false, code: 'stale-day' };
    const row = stock.rows.find(candidate => candidate.itemKey === request.itemKey);
    if (!row) return { ok: false, code: 'not-in-stock' };
    if (request.buyPrice !== row.buyPrice) return { ok: false, code: 'price-mismatch' };
    if (request.qty > row.qty) return { ok: false, code: 'over-stock' };
    return { ok: true, row };
}
