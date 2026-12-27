/**
 * Croagunk's Swap Shop on the Guild Grounds (doc 88 §5, §8 EX-2c, #7092):
 * stills for the owner to see where he stands before he opens (owner,
 * 2026-12-21: "We should place croagunk behind one of the stalls in the guild
 * grounds").
 *
 * He is behind PMDO's music stall on the north road, with Kricketune and
 * Nosepass on the verge east of it. The leader stands on the road in front
 * of the counter, a step to its left, at the Grounds' own play camera
 * (zoom 3). The last still is the counter itself, opened through the test
 * API (`openHubStation('swapshop')`, the dialog the station opens) with a
 * few exclusive items in the bag so the Swaps tab has rows.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-swap-shop.cjs http://localhost:4201 [outDir]
 *
 * Writes, to `outDir` (default `records/review/swap-shop`):
 * - `swapshop-day.png`, `swapshop-night.png`: the 1920×1080 view, the prompt up;
 * - `swapshop-day-crop2x.png`, `swapshop-night-crop2x.png`: the stall and its
 *   neighbors, 2x nearest-neighbor;
 * - `swapshop-dialog.png`: the counter, open.
 * The map's art is not the game's own, so these go on the pull request and in
 * the records, not in docs/.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp, playFromMenu, enterNorth, HUB_ENTRY_BEATS } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || recordsDir('review', 'swap-shop'));
const VIEW = { width: 1920, height: 1080 };
/** Where the leader stands: on the road, at the counter's left end (`guild-grounds-stations.ts`, `swapshop`). */
const LEADER = { x: 236, y: 182 };
/** The world box round the stall and the two on the verge, for the 2x crop. */
const CROP = { x: 176, y: 96, w: 190, h: 120 };
/** The hours each still is taken at. */
const HOURS = { day: 13, night: 23 };
/** A few exclusive items for the counter still: a Steel Charm's inputs and two more. */
const ITEMS = ['scizor_wing', 'scizor_card', 'grass_silk', 'red_armlet'];

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

async function frames(page, n) {
    for (let i = 0; i < n; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

/** Let the camera settle on the leader, and return its frame. */
async function settled(page) {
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

async function shoot(page, frame, name) {
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    const s = (VIEW.width / frame.width) * frame.zoom;
    const clip = {
        x: Math.max(0, Math.round((CROP.x - frame.worldView.x) * s)),
        y: Math.max(0, Math.round((CROP.y - frame.worldView.y) * s)),
        width: Math.round(CROP.w * s),
        height: Math.round(CROP.h * s),
    };
    const crop = (await page.screenshot({ clip })).toString('base64');
    fs.writeFileSync(path.join(OUT, `${name}-crop2x.png`), Buffer.from(await scaled(page, crop, clip.width, clip.height, 2), 'base64'));
    log('wrote', `${name}.png and its crop`);
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        const context = await browser.newContext({ baseURL: BASE, viewport: VIEW });
        const page = await context.newPage();
        page.on('pageerror', e => console.warn('[pageerror]', e.message));
        await openApp(page, {});
        await playFromMenu(page, { beats: HUB_ENTRY_BEATS });
        await enterNorth(page);
        await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
        await page.waitForTimeout(3000); // COMMAND: sit out the fade-in and the townsfolk's sheets mounting.
        await page.evaluate(at => window.__pmdTestApi.placeWalker(at.x, at.y), LEADER);
        const frame = await settled(page);
        log('the prompt names', await page.evaluate(() => window.__pmdTestApi.districtStations().prompt));

        const hud = await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
        for (const [name, hour] of Object.entries(HOURS)) {
            await page.evaluate(h => window.__pmdLighting?.setHour?.(h), hour);
            await frames(page, 30);
            await shoot(page, frame, `swapshop-${name}`);
        }

        await hud.evaluate(tag => tag.remove());
        await page.evaluate(h => window.__pmdLighting?.setHour?.(h), HOURS.day);
        await page.evaluate(
            items => window.__pmdTestApi.arrange(async () => {
                for (const id of items) await window.__pmdTestApi.addToBag(id, 1);
            }),
            ITEMS,
        );
        await page.evaluate(() => window.__pmdTestApi.openHubStation('swapshop'));
        await page.waitForSelector('app-swap-shop-dialog .swap-row, app-swap-shop-dialog .empty', { timeout: 15000 });
        // A swap the bag can pay for, picked the way a player does.
        await page.locator('app-swap-shop-dialog .swap-row', { hasText: 'Steel Charm' }).click();
        // Its icon, once its image is decoded (a failed one is reported, not waited out).
        await page.waitForFunction(
            () => [...document.querySelectorAll('app-swap-shop-dialog img')].every(img => img.complete),
            undefined, { timeout: 10_000 },
        ).catch(() => log('the item icon did not arrive'));
        await frames(page, 30);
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
