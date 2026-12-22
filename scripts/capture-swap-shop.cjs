/**
 * Croagunk's Swap Shop in the square (doc 88 §5, §8 EX-2c, #7092): one still
 * per painting, for the owner to see where he stands before merge (owner,
 * 2026-12-21: "propose one spot on both square paintings … and save one
 * preview picture of each").
 *
 * Each square is pinned with `__pmdTestApi.useSquare` ('v5', the live
 * contract every player stands in; 'shipped', 5327.png, the fallback when
 * v5's art does not arrive). The leader is placed a step south-west of
 * Croagunk and the square's own play camera (zoom 3) follows it, by day.
 * A third still is the counter itself, opened on v5 through the test API
 * (`openHubStation('swapshop')`, the dialog the station opens), with a few
 * exclusive items in the bag so the Swaps tab has rows.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-swap-shop.cjs http://localhost:4201 [outDir]
 *
 * Writes, to `outDir` (default `records/review/swap-shop`):
 * - `swapshop-v5.png`, `swapshop-5327.png`: the 1920×1080 view;
 * - `swapshop-v5-crop2x.png`, `swapshop-5327-crop2x.png`: Croagunk's
 *   surroundings, 2x nearest-neighbor;
 * - `swapshop-dialog.png`: the counter, open.
 * The square's sprites are not all the game's own art, so these go on the
 * pull request and in the records, not in docs/.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp, playFromMenu, HUB_ENTRY_BEATS } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || recordsDir('review', 'swap-shop'));
const VIEW = { width: 1920, height: 1080 };
/** Croagunk's point on each square (`square-swap-shop.ts`), and where the leader stands beside him. */
const SQUARES = {
    v5: { choice: 'v5', at: { x: 564, y: 450 } },
    5327: { choice: 'shipped', at: { x: 476, y: 176 } },
};
/** The world box round him for the 2x crop. */
const CROP = { w: 200, h: 140 };
/** A few exclusive items for the counter still: a Steel Charm's inputs and two more. */
const ITEMS = ['scizor_wing', 'scizor_card', 'grass_silk', 'red_armlet'];

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

async function frames(page, n) {
    for (let i = 0; i < n; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

/** A fresh page standing in the square `choice` pins, by day. */
async function enter(browser, choice) {
    const context = await browser.newContext({ baseURL: BASE, viewport: VIEW });
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    await openApp(page, {});
    await page.evaluate(c => window.__pmdTestApi.useSquare(c), choice);
    await playFromMenu(page, { beats: HUB_ENTRY_BEATS });
    await page.waitForTimeout(5000); // COMMAND: sit out the square's fade-in and the atlas mounting.
    await page.evaluate(() => window.__pmdLighting?.setHour?.(13));
    return { page, context };
}

/** Stand the leader beside `at` and let the square's camera settle on them. */
async function stand(page, at) {
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [at.x - 20, at.y + 18]);
    let last = '';
    for (let i = 0; i < 40; i++) {
        await frames(page, 6);
        const f = await page.evaluate(() => window.__pmdTestApi.cameraFrame());
        const key = `${Math.round(f.worldView.x * 10)},${Math.round(f.worldView.y * 10)}`;
        if (key === last) return f;
        last = key;
    }
    return page.evaluate(() => window.__pmdTestApi.cameraFrame());
}

/** Scale `png` (base64) by `k`, nearest neighbor, in the page. */
async function scaled(page, png, w, h, k) {
    return page.evaluate(async ([b64, cw, ch, kk]) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = cw * kk;
        c.height = ch * kk;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = false;
        g.drawImage(img, 0, 0, cw * kk, ch * kk);
        return c.toDataURL('image/png').split(',')[1];
    }, [png, w, h, k]);
}

async function shoot(page, frame, at, name) {
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    const s = (VIEW.width / frame.width) * frame.zoom;
    const clip = {
        x: Math.max(0, Math.round((at.x - CROP.w / 2 - frame.worldView.x) * s)),
        y: Math.max(0, Math.round((at.y - CROP.h / 2 - frame.worldView.y) * s)),
        width: Math.round(CROP.w * s),
        height: Math.round(CROP.h * s),
    };
    const crop = (await page.screenshot({ clip })).toString('base64');
    fs.writeFileSync(path.join(OUT, `${name}-crop2x.png`), Buffer.from(await scaled(page, crop, clip.width, clip.height, 2), 'base64'));
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const [name, square] of Object.entries(SQUARES)) {
            const { page, context } = await enter(browser, square.choice);
            const report = await page.evaluate(() => window.__pmdTestApi.squareV5());
            log(name, 'square v5 report:', report ? 'v5' : 'shipped');
            await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
            const frame = await stand(page, square.at);
            await shoot(page, frame, square.at, `swapshop-${name}`);
            log('wrote', `swapshop-${name}.png`);
            await context.close();
        }
        const { page, context } = await enter(browser, 'v5');
        await page.evaluate(
            items => window.__pmdTestApi.arrange(async () => {
                for (const id of items) await window.__pmdTestApi.addToBag(id, 1);
            }),
            ITEMS,
        );
        await page.evaluate(() => window.__pmdTestApi.openHubStation('swapshop'));
        await page.waitForSelector('app-swap-shop-dialog .swap-row, app-swap-shop-dialog .empty', { timeout: 15000 });
        await frames(page, 6);
        await page.screenshot({ path: path.join(OUT, 'swapshop-dialog.png') });
        log('wrote swapshop-dialog.png');
        await context.close();
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
