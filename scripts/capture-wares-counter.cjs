/**
 * Sudowoodo Wares' day heading (#4598): the server's weekday set, the
 * season's line and when the stock changes, under the counter's title.
 * Shots for docs/review/sudowoodo-day-stock/README.md: an ordinary day, a
 * seasonal day (and a seasonal row chosen, its Buy panel saying which season
 * it is), and the closed counter, at 2560x1440 and at a 390x844 touch phone.
 *
 * Boots a BUILT e2e app as a guest and answers `/api` with `page.route`:
 *
 * - `GET /api/pmd/wares` for today's game day, built the way api-time builds
 *   it (`waresStockResponseFor(now)` from `@singularity/pmd-contracts`) and
 *   parsed through `WaresStockResponseSchema` on the way out. The seasonal
 *   state is the e2e stub's `season` option (`e2e/helpers/wares-stock.ts`,
 *   `waresStockFixture`): Halloween's line and rows, as rolled on the
 *   window's first day, on today's everyday stock. The page's `ServerClock`
 *   has no server to sync with, so it runs on this box's clock, the one
 *   `now` is read from here: the two agree on the day.
 * - `closed`: the Wares routes answer 503, which closes the whole counter.
 * - every other `/api` path is a 503.
 *
 * One page per state: the client remembers a Wares answer (and a failure)
 * for 15s, so a state on the same page would show the last one's stock.
 * The counter is opened with `__pmdTestApi.openDistrictStation('wareshop')`
 * in the square, the handler Sudowoodo's [E] prompt runs, minus the walk.
 *
 * Writes `<state>-<size>.png` into the output folder. From apps/pmd-online:
 *
 *   (cd ../.. && pnpm exec turbo run build --filter=@singularity/pmd-capture --filter=@singularity/pmd-contracts)
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-wares-counter.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --out <dir>
 * (default docs/review/sudowoodo-day-stock), --zone <IANA zone> (default
 * America/New_York, the player's zone the time line is written in). Reads
 * the live CDN. Not a spec: nothing is asserted.
 */
const path = require('node:path');
const fs = require('node:fs');

const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '../..');
const { chromium } = require(path.resolve(ROOT, 'node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(ROOT, 'libs/pmd-capture/dist/automation/index.js'));
const C = require(path.resolve(ROOT, 'libs/pmd-contracts/dist/index.js'));
const EN = require(path.resolve(APP, 'public/i18n/en.json'));

// ─── arguments ───

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    if (at === -1) return fallback;
    const value = process.argv[at + 1];
    if (!value || value.startsWith('--')) {
        console.error(`--${name} needs a value`);
        process.exit(2);
    }
    return value;
}

const BASE = option('base', 'http://localhost:4201');
const OUT = path.resolve(APP, option('out', 'docs/review/sudowoodo-day-stock'));
const ZONE = option('zone', 'America/New_York');

const SIZES = [
    { tag: '2560x1440', viewport: { width: 2560, height: 1440 } },
    // A phone held upright: a touch context, as ui-scale-probe's phone.
    { tag: '390x844', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];

// ─── the stock ───

/** The season the seasonal state stands in. */
const SEASON = 'halloween';

/**
 * `waresStockFixture(dayKey, { season })` (src/testing/wares-stock.fixture.ts)
 * in plain JS: today's everyday rows, plus the season's rows as rolled on the
 * first day of its window, sorted by key as api-time sorts them.
 */
function seasonalStock(now) {
    const base = C.waresStockResponseFor(now);
    const season = C.WARES_SEASONS.find(row => row.id === SEASON);
    const firstDay = `${base.dayKey.slice(0, 4)}-${season.from}`;
    const seasonalRows = (C.waresStockForDayKey(firstDay) ?? []).filter(row => row.seasonal);
    const rows = [...base.rows.filter(row => !row.seasonal), ...seasonalRows].sort((a, b) =>
        a.itemKey < b.itemKey ? -1 : a.itemKey > b.itemKey ? 1 : 0,
    );
    // The window as it stands on its first day (none of the listed ones wraps the year).
    const endsDayKey = `${firstDay.slice(0, 4)}-${season.to}`;
    return { ...base, season: { id: season.id, endsDayKey }, rows };
}

/** What `GET /api/pmd/wares` answers in each state; null is a 503. */
const STOCK_FOR = {
    // No season whatever today is (the e2e stub's `season: null`).
    ordinary: now => {
        const base = C.waresStockResponseFor(now);
        return { ...base, season: null, rows: base.rows.filter(row => !row.seasonal) };
    },
    seasonal: now => seasonalStock(now),
    closed: () => null,
};

async function stubServer(page, state) {
    await page.route('**/api/**', route => {
        const request = route.request();
        const url = new URL(request.url());
        const pathname = url.pathname.replace(/^.*?\/api(?=\/)/, '');
        if (pathname === '/pmd/wares' && request.method() === 'GET') {
            const stock = STOCK_FOR[state](new Date());
            if (stock) {
                const body = C.WaresStockResponseSchema.parse(stock);
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
            }
        }
        return route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ statusCode: 503, message: 'Service Unavailable' }),
        });
    });
}

// ─── the walk ───

const W = EN.story.shop.wares;

async function settle(page) {
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))));
    // A command: let the pane's open fade finish before the shot.
    await page.waitForTimeout(400);
}

async function shoot(page, state, size) {
    await settle(page);
    const file = path.join(OUT, `${state}-${size.tag}.png`);
    await page.screenshot({ path: file });
    console.log(`${state} @ ${size.tag}: ${path.relative(APP, file)}`);
}

async function openCounter(page) {
    await page.waitForFunction(() => !!window.__pmdTestApi.hubStations(), null, { timeout: 90_000 });
    const opened = await page.evaluate(() => window.__pmdTestApi.openDistrictStation('wareshop'));
    if (!opened) throw new Error('the square is not the live scene');
    const dialog = page.locator('app-kecleon-shop-dialog');
    await dialog.waitFor({ timeout: 30_000 });
    return dialog;
}

async function captureState(context, size, state) {
    const page = await context.newPage();
    page.on('pageerror', e => console.log('pageerror', e.message));
    try {
        await stubServer(page, state);
        await auto.bootToHub(page);
        const dialog = await openCounter(page);
        if (state === 'closed') {
            await dialog.locator('.notice', { hasText: W.closed }).waitFor({ timeout: 30_000 });
            await shoot(page, state, size);
            return;
        }
        await dialog.locator('.wares-day .weekday').waitFor({ timeout: 30_000 });
        if (state === 'seasonal') await dialog.locator('.wares-day .season').waitFor({ timeout: 15_000 });
        await shoot(page, state, size);
        if (state !== 'seasonal') return;
        // A seasonal row chosen: its cell label and the Buy panel's sub line
        // say which season it is. The witch hat is Halloween's Wardrobe piece.
        await dialog.getByRole('tab', { name: 'Wardrobe', exact: true }).click();
        const said = W.seasonal_row.replace('{{season}}', W.season_name[SEASON]);
        const cell = dialog.locator('.grid [role="gridcell"] button.icon');
        const seasonalCell = dialog.locator(`.grid [role="gridcell"] button.icon[aria-label*="${said}"]`).first();
        if ((await seasonalCell.count()) === 0) {
            console.log(`no "${said}" cell on the Wardrobe shelf in the first window (${await cell.count()} cells)`);
            return;
        }
        await seasonalCell.click();
        await dialog.locator('.panel-sub', { hasText: said }).waitFor({ timeout: 15_000 });
        await shoot(page, 'seasonal-row', size);
    } finally {
        await page.close();
    }
}

async function captureAt(browser, size) {
    const context = await browser.newContext({
        baseURL: BASE,
        viewport: size.viewport,
        deviceScaleFactor: 1,
        isMobile: !!size.isMobile,
        hasTouch: !!size.hasTouch,
        locale: 'en-US',
        timezoneId: ZONE,
    });
    try {
        for (const state of Object.keys(STOCK_FOR)) await captureState(context, size, state);
    } finally {
        await context.close();
    }
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--renderer-process-limit=1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        for (const size of SIZES) await captureAt(browser, size);
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
