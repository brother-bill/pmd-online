/**
 * Kangaskhan's "Store or refill" panel (owner 2026-12-29) in three screens:
 * 1920x1080, an 844x390 phone and a 390x844 phone, with two items starred.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-store-refill.cjs http://localhost:4201 [outDir] [en|es|ja] [screen,screen]
 *
 * It writes `window-<screen>.png` (the bag tab with the button), and the
 * panel with the switch on and off as `on-<screen>.png` and
 * `off-<screen>.png`, then `stored-<screen>.png` after a press with it on. It
 * prints the panel's words, what does not fit, and which controls are under a
 * finger's 44 px on a phone. No assertions: run it, read it and look. About a
 * minute.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, waitForHub, HUB_ENTRY_BEATS, DEFAULT_STARTER } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || '/tmp/store-refill');
const LANG = process.argv[4] || 'en';
const ONLY = process.argv[5]?.split(',');
const PACK = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n', `${LANG}.json`), 'utf8'));
const SCREENS = [
    { name: 'desktop', viewport: { width: 1920, height: 1080 }, touch: false },
    { name: 'landscape', viewport: { width: 844, height: 390 }, touch: true },
    { name: 'phone', viewport: { width: 390, height: 844 }, touch: true },
].filter(screen => !ONLY || ONLY.includes(screen.name));
const BAG = [['oran_berry', 6], ['reviver_seed', 3], ['escape_orb', 2], ['blast_seed', 4], ['big_apple', 2], ['power_band', 1], ['heal_seed', 3], ['sleep_seed', 2]];
const STARS = ['reviver_seed', 'escape_orb'];
const STORAGE = 'app-storage-dialog';
const PANEL = 'app-store-refill-dialog';

async function settle(page, selector) {
    await page
        .waitForFunction(sel => [...document.querySelectorAll(`${sel} img`)].every(img => img.complete), selector, { timeout: 10_000 })
        .catch(() => console.warn('still loading in', selector));
    // The pane's fade, and the frames after it.
    await page.evaluate(async sel => {
        const pane = document.querySelector(sel)?.closest('.cdk-overlay-pane');
        await Promise.all((pane?.getAnimations({ subtree: true }) ?? []).filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => undefined)));
        for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
    }, selector);
}

const read = page =>
    page.evaluate(sel => {
        const root = document.querySelector(sel);
        const pane = root.closest('.cdk-overlay-pane').getBoundingClientRect();
        return {
            pane: [pane.left, pane.top, pane.right, pane.bottom].map(Math.round),
            on: root.querySelector('input').checked,
            lines: [...root.querySelectorAll('.line, .notice')].map(line => line.textContent.trim()),
            hidden: [...root.querySelectorAll('*')].filter(el => el.scrollHeight > el.clientHeight + 2 && /auto|scroll|hidden/.test(getComputedStyle(el).overflowY)).map(el => `${el.className}: ${el.scrollHeight - el.clientHeight}`),
            controls: [...root.querySelectorAll('button, label')].map(el => `${el.textContent.trim().replace(/\s+/g, ' ')} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`),
        };
    }, PANEL);

async function run(browser, screen) {
    const context = await browser.newContext({ baseURL: BASE, viewport: screen.viewport, isMobile: screen.touch, hasTouch: screen.touch });
    await context.addInitScript(language => {
        const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') ?? '{"v":1,"scale":1}');
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
    }, LANG);
    const page = await context.newPage();
    const where = `[${LANG} ${screen.name}]`;
    page.on('pageerror', error => console.warn(where, error.message));
    const shoot = name => page.screenshot({ path: path.join(OUT, `${name}-${screen.name}${LANG === 'en' ? '' : `-${LANG}`}.png`) });
    const press = target => (screen.touch ? target.tap() : target.click());

    await openApp(page);
    await page.evaluate(([starter, beats]) => {
        const api = window.__pmdTestApi;
        return beats.reduce((done, beat) => done.then(() => api.markStoryBeat(beat)), Promise.resolve(api.completeQuiz(starter.nature, starter.species)));
    }, [DEFAULT_STARTER, HUB_ENTRY_BEATS]);
    await page.locator('[role=option]', { hasText: new RegExp(`^\\s*${PACK.common_play}\\s*$`, 'i') }).click();
    await waitForHub(page);
    await page.evaluate(async items => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            for (const [id, qty] of items) await api.addToBag(id, qty);
        });
    }, BAG);
    await page.locator('[data-screen-notice] button').click({ timeout: 2_000 }).catch(() => undefined);
    await page.evaluate(() => window.__pmdTestApi.openHubStation('storage'));
    await page.locator(`${STORAGE} button.icon`).first().waitFor({ timeout: 20_000 });
    // Star as a player does: find it by the search, press its star.
    const search = page.locator(`${STORAGE} lib-game-search input`);
    for (const id of STARS) {
        await search.fill(PACK.item_names?.id?.[id] ?? id.replace('_', ' '));
        await press(page.locator(`${STORAGE} button.icon`).first());
        await press(page.locator(`${STORAGE} button.star`));
        await page.locator(`${STORAGE} button.star[aria-pressed=true]`).waitFor();
    }
    await search.fill('');
    await settle(page, STORAGE);
    await shoot('window');
    await press(page.locator(`${STORAGE} .pack-bag`));
    await page.locator(PANEL).waitFor();
    await settle(page, PANEL);
    await shoot('on');
    console.log(where, 'on', JSON.stringify(await read(page), null, 1));
    await press(page.locator(`${PANEL} label`));
    await settle(page, PANEL);
    await shoot('off');
    console.log(where, 'off', JSON.stringify((await read(page)).lines));
    await press(page.locator(`${PANEL} label`));
    await press(page.locator(`${PANEL} .store`));
    await page.waitForFunction(sel => document.querySelector(`${sel} .notice`).textContent.trim(), PANEL);
    await settle(page, PANEL);
    await shoot('stored');
    console.log(where, 'stored', JSON.stringify((await read(page)).lines));
    await press(page.locator(`${PANEL} .refill-starred`));
    await settle(page, PANEL);
    console.log(where, 'refilled', JSON.stringify((await read(page)).lines));
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const done = await Promise.allSettled(SCREENS.map(screen => run(browser, screen)));
        for (const result of done) if (result.status === 'rejected') console.error(result.reason);
        process.exitCode = done.some(result => result.status === 'rejected') ? 1 : 0;
    } finally {
        await browser.close();
    }
})();
