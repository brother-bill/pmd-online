/**
 * The square on a phone, both ways up (polish pass 2026-11-22: "the town
 * draws in a 390x220 strip with two thirds of the screen black, and the chat
 * field is clipped to 'En'"). Boots a BUILT app into the square once per
 * viewport and writes one full-page screenshot each, the chat bar resting
 * (Quick Chat, the field, the buttons) so the field's width shows:
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-portrait-town.cjs http://localhost:4201 docs/review/<dir>/<prefix>
 *
 * Writes `<prefix>-390x844-touch.png`, `<prefix>-844x390-touch.png` (the
 * phone, `isMobile` + `hasTouch`, which is what the touch layout's media
 * queries match) and `<prefix>-390x844-window.png` (a desktop browser window
 * that narrow, no touch: the geometry of the operator's report), and
 * `<prefix>-1920x1080-desktop.png`, which must not change. It prints
 * the canvas box and the chat field's width for each, and does it all again
 * with the composer open (`-open`). No assertions: run it
 * before and after a layout change and look.
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const { bootToHub } = require(path.resolve(__dirname, '../../../libs/pmd-capture/dist/automation'));

const BASE = process.argv[2] || 'http://localhost:4201';
const PREFIX = process.argv[3] || 'portrait-town';

/**
 * The suite's hub beats (`e2e/helpers/boot.ts`): `square.chat-intro` is chat's
 * town-feature beat, so the resting chat bar is up.
 */
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

const VIEWPORTS = [
    { name: '390x844-touch', viewport: { width: 390, height: 844 }, touch: true },
    { name: '844x390-touch', viewport: { width: 844, height: 390 }, touch: true },
    { name: '390x844-window', viewport: { width: 390, height: 844 }, touch: false },
    { name: '1920x1080-desktop', viewport: { width: 1920, height: 1080 }, touch: false },
];
/** Optional third argument: a comma-separated list of names to shoot (default: all). */
const ONLY = process.argv[4] ? process.argv[4].split(',') : null;

async function frames(page, n) {
    for (let i = 0; i < n; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

async function measure(page) {
    return page.evaluate(() => {
        const rect = el => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        };
        const input = document.querySelector('.talk-input');
        const row = document.querySelector('.input-row');
        return {
            row: rect(row),
            rowFontPx: row ? parseFloat(getComputedStyle(row).fontSize) : null,
            quick: rect(document.querySelector('.quick-btn')),
            panel: rect(document.querySelector('.chat-panel')),
            chatIcon: rect(document.querySelector('.chat-icon')),
            canvas: rect(document.querySelector('#game-container canvas')),
            container: rect(document.querySelector('#game-container')),
            chatField: rect(input),
            clock: rect(document.querySelector('[data-testid="hub-clock"]')),
            deck: rect(document.querySelector('app-touch-controls')),
        };
    });
}

(async () => {
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    for (const { name, viewport, touch } of VIEWPORTS.filter(v => !ONLY || ONLY.includes(v.name))) {
        const context = await browser.newContext({ baseURL: BASE, viewport, isMobile: touch, hasTouch: touch });
        const page = await context.newPage();
        page.on('pageerror', error => console.warn('[pageerror]', error.message));
        await bootToHub(page, { beats: BEATS });
        // The square's camera fades in over 400ms of game clock.
        await page.waitForFunction(() => window.__pmdTestApi?.currentScene?.() === 'HubWorldScene');
        await page.waitForTimeout(3000); // COMMAND: sit out the fade-in and the box's re-fit debounce.
        await frames(page, 10);
        const file = `${PREFIX}-${name}.png`;
        await page.screenshot({ path: file });
        console.log(name, JSON.stringify(await measure(page)));
        console.log('wrote', file);
        // Then the composer, opened the way a player opens it: a tap or
        // click on the resting field (or the chat icon where it rests as one).
        const way = page.locator('.chat-icon, .talk-input').first();
        if (touch) await way.tap();
        else await way.click();
        await frames(page, 10);
        const openFile = `${PREFIX}-${name}-open.png`;
        await page.screenshot({ path: openFile });
        console.log(`${name}-open`, JSON.stringify(await measure(page)));
        console.log('wrote', openFile);
        await context.close();
    }
    await browser.close();
})().catch(error => {
    console.error(error);
    process.exit(1);
});
