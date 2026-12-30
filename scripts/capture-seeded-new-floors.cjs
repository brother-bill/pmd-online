/**
 * The new-floors icon of a seeded run whose floors changed since its day or
 * week began (doc 87 §12, owner 2026-12-29): on the gate's rows, its tooltip
 * open, and in the board's header, on a computer and an upright phone.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-seeded-new-floors.cjs http://localhost:4201 [outDir]
 *
 * Writes, to `outDir` (default `docs/design/previews/seeded-new-floors`), for
 * `desktop` (1280×720) and `phone` (390×844, touch): `row-<size>.png`,
 * `tooltip-<size>.png` (opened by Right from the row, or by a tap on the
 * phone; the phone's in Spanish and Japanese too), `board-<size>.png` and
 * `board-tooltip-<size>.png`. api-time's two answers are stood in for here.
 *
 * An icon under 24 CSS px, a tooltip off the screen, or a raw key on screen
 * fails the run.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, playFromMenu, openGateMap, waitForHub } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || path.join(__dirname, '..', 'docs/design/previews/seeded-new-floors'));
const GENERATOR = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public/generator.json'), 'utf8')).generator;
const SIZES = [
    { name: 'desktop', viewport: { width: 1280, height: 720 }, touch: false },
    { name: 'phone', viewport: { width: 390, height: 844 }, touch: true },
];

/** The day and week being played now, by the 2 AM New York rollover. */
function keysNow() {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() - 2 * 3_600_000));
    const thursday = new Date(`${day}T00:00:00Z`);
    thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
    const year = thursday.getUTCFullYear();
    const week = Math.ceil(((thursday.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
    return { day, week: `${year}-W${String(week).padStart(2, '0')}` };
}

async function standIns(page) {
    const { day, week } = keysNow();
    const restartedAt = new Date(Date.now() - 3_600_000).toISOString();
    const release = (mode, key, seed) => ({ mode, key, generatorVersion: GENERATOR, seed, releasedAt: restartedAt, restartedAt });
    await page.route('**/api/pmd/seeded/today', route =>
        route.fulfill({
            json: { daily: release('daily', day, 1203344), weekly: release('weekly', week, 88120431), nextDayAt: new Date(Date.now() + 6 * 3_600_000).toISOString() },
        }),
    );
    const row = (rank, alias, aliasAvatar, floor, timeMs, seal) => ({
        rank, entryId: rank, you: false, alias, aliasAvatar, floor, outcome: 'fainted', timeMs, review: 'pending', seal,
    });
    await page.route('**/api/pmd/seeded/board/public**', route =>
        route.fulfill({
            json: {
                mode: 'weekly', key: week, heldRows: 10, own: null, restartedAt,
                rows: [row(1, 'Misty', 'staryu', 47, 2_300_000, 2), row(2, 'Brock', 'onix', 31, 1_500_000, 2), row(3, 'Gary', 'eevee', 12, 640_000, 1)],
            },
        }),
    );
}

/** Wait until nothing in the pane has moved for twenty frames. */
const still = page =>
    page.evaluate(async () => {
        const read = () => JSON.stringify([...document.querySelectorAll('.cdk-overlay-pane, .place-list li, .lib-info-tip__panel')].map(el => el.getBoundingClientRect()));
        let last = read();
        for (let quiet = 0, n = 0; quiet < 20 && n < 600; n++) {
            await new Promise(r => requestAnimationFrame(() => r(null)));
            const now = read();
            quiet = now === last ? quiet + 1 : 0;
            last = now;
        }
    });

async function save(page, name) {
    await still(page);
    const raw = await page.evaluate(() => /\b(set_out|dungeon|packRooms)\.[a-z_]+/.exec(document.querySelector('.cdk-overlay-container').innerText)?.[0]);
    if (raw) throw new Error(`${name}: a raw key on screen, ${raw}`);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

/** Open `icon`'s tooltip (the caller's way) and check its size, its target and its words. */
async function opened(page, icon, how) {
    await how();
    const panel = page.locator('.lib-info-tip__panel:visible');
    await panel.waitFor();
    await still(page);
    const [target, bubble, size] = [await icon.boundingBox(), await panel.boundingBox(), page.viewportSize()];
    if (target.width < 24 || target.height < 24) throw new Error(`the icon is ${target.width}x${target.height}`);
    if (bubble.x < 0 || bubble.y < 0 || bubble.x + bubble.width > size.width || bubble.y + bubble.height > size.height) throw new Error('the tooltip leaves the screen');
    return `${Math.round(target.width)}x${Math.round(target.height)} | ${await panel.innerText()}`;
}

async function gate(page) {
    await openGateMap(page);
    const el = page.locator('app-set-out-dialog');
    await el.locator('[data-set-out-view="list"]').click();
    await el.locator('[role="tab"][id$="-tab-events"]').click();
    await el.locator('[data-set-out-new-floors="weekly"]').waitFor();
    return el;
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const size of SIZES) {
            const context = await browser.newContext({ baseURL: BASE, viewport: size.viewport, hasTouch: size.touch, isMobile: size.touch });
            const page = await context.newPage();
            await standIns(page);
            await openApp(page, {});
            await playFromMenu(page);
            await page.evaluate(() =>
                window.__pmdTestApi.arrange(async () => {
                    await window.__pmdTestApi.setStoryFlag('team-alakazam-intro');
                    await window.__pmdTestApi.markCleared('tiny-woods');
                }),
            );
            let el = await gate(page);
            await save(page, `row-${size.name}`);
            const icon = () => el.locator('[data-set-out-new-floors="weekly"] button');
            const byKey = async () => {
                await el.locator('.place[data-kind="weekly"]').focus();
                await page.keyboard.press('ArrowRight');
            };
            console.log(size.name, 'row', await opened(page, icon(), size.touch ? () => icon().tap() : byKey));
            await save(page, `tooltip-${size.name}`);

            await page.keyboard.press('Escape');
            if (!(await el.isVisible())) throw new Error('Escape closed the gate, not the tooltip');
            await el.locator('.place[data-kind="weekly"]').click();
            await el.locator('[data-set-out-event-board]').click();
            const board = page.locator('app-seeded-board-dialog');
            const everyone = board.locator('[data-testid="seeded-board-public"]');
            if ((await everyone.getAttribute('aria-pressed')) !== 'true') await everyone.click();
            const boardIcon = board.locator('[data-testid="seeded-board-new-floors"] button');
            await boardIcon.waitFor();
            await save(page, `board-${size.name}`);
            console.log(size.name, 'board', await opened(page, boardIcon, size.touch ? () => boardIcon.tap() : () => boardIcon.focus()));
            await save(page, `board-tooltip-${size.name}`);

            for (const lang of size.touch ? ['es', 'ja'] : []) {
                await page.evaluate(language => {
                    const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') || '{}');
                    localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
                }, lang);
                await page.reload();
                await page.getByRole('option').first().waitFor({ timeout: 60_000 });
                await page.getByRole('option').first().tap();
                await waitForHub(page);
                el = await gate(page);
                console.log(lang, 'row', await opened(page, icon(), () => icon().tap()));
                await save(page, `tooltip-${size.name}-${lang}`);
            }
            await context.close();
        }
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
