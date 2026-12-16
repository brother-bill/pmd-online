/**
 * EG-8's Egg in the game (doc 91 §4, §9; owner's art bar 2026-12-15: in-game
 * previews before asking). Captures, from a served e2e build, Kangaskhan
 * Storage's Eggs tab, the bag tab's Egg tile and the hatch dialog at each
 * frame of the strip, then its end.
 *
 * The art is served from `docs/art/eggs/cdn/` in place of the CDN's copy (a
 * `page.route` on the build's `/assets-local/` keys), so this shows the
 * staged files before the operator publishes them. `--cdn` leaves the CDN
 * alone instead, which shows what players see until then: the fallbacks.
 *
 *   node scripts/egg-art/draw-eggs.mjs
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-egg-art.cjs http://localhost:4201 [outDir] [--cdn]
 *
 * Writes, to `outDir` (default `docs/art/eggs/previews`):
 * - `eggs-tab.png`: the Eggs tab with a ready Egg;
 * - `bag-tile.png`: the bag tab, the Egg carried;
 * - `hatch-<n>-<name>.png`: the hatch dialog holding strip frame n;
 * - `hatch-done.png`: the dialog once the Egg has hatched;
 * - with `--cdn` and no strip there, `hatch-stand-in.png` instead of the frames.
 *
 * The dialog's frames are held one at a time: its wobble timer is caught
 * (a 1000 ms `setTimeout` while `__eggHold` is set) so the dialog stays on
 * the Egg, and each frame is set on the strip with its animation off. Then
 * the timers are let go and the dialog finishes as a player sees it.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, bootToHub } = require('@singularity/pmd-capture/automation');

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const BASE = args[0] || 'http://localhost:4201';
const OUT = path.resolve(args[1] || path.join(__dirname, '..', 'docs', 'art', 'eggs', 'previews'));
const FROM_CDN = process.argv.includes('--cdn');
const STAGED = path.join(__dirname, '..', 'docs', 'art', 'eggs', 'cdn');
const VIEW = { width: 1280, height: 800 };
const FRAMES = ['rest', 'lean-left', 'rest-2', 'lean-right', 'crack-1', 'crack-2', 'split', 'still'];
const FRAME_PX = 96;
/** The beats the e2e suite spends to stand in the square with input free (`e2e/helpers/boot.ts`). */
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    const context = await browser.newContext({ baseURL: BASE, viewport: VIEW });
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    if (!FROM_CDN) {
        await page.route(/\/assets-local\/(feature\/eggs\/|item\/Egg_Spotted\.None\.png)/, route => {
            const key = new URL(route.request().url()).pathname.replace(/^.*\/assets-local\//, '');
            const file = path.join(STAGED, key);
            if (!file.startsWith(STAGED) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
            return route.fulfill({ contentType: 'image/png', body: fs.readFileSync(file) });
        });
    }
    // Hold the hatch dialog's wobble while `__eggHold` is set (see the header).
    await page.addInitScript(() => {
        const plain = window.setTimeout.bind(window);
        window.__eggHeld = [];
        window.setTimeout = (fn, ms, ...rest) => {
            if (window.__eggHold && ms === 1000) {
                window.__eggHeld.push(() => fn(...rest));
                return 0;
            }
            return plain(fn, ms, ...rest);
        };
    });

    log('boot');
    await openApp(page);
    await bootToHub(page, { beats: BEATS });
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        api.serverClock({ trusted: true });
        const now = Date.parse(api.serverClockState().now);
        await api.arrange(() => api.arrangeEgg({ species: 'Pichu', gender: 'F', steps: 250, receivedAt: now - 3 * 86_400_000 }));
        api.openHubStation('storage');
    });
    const storage = page.getByRole('dialog', { name: 'Kangaskhan Storage' });
    await storage.waitFor();
    await storage.getByRole('tab', { name: /Eggs/ }).click();
    await storage.getByText('Ready to hatch!').waitFor();
    // The tab's Egg drawn, whichever picture it ends on (its own, or the
    // item icon's chain behind it): a capture with no Egg is a failure.
    await page.waitForFunction(() => [...document.querySelectorAll('.egg-art img')].some(img => img.complete && img.naturalWidth > 0), null, {
        timeout: 15_000,
    });
    await settleImages(page);
    await storage.screenshot({ path: path.join(OUT, 'eggs-tab.png') });
    log('eggs tab');

    await page.evaluate(() => (window.__eggHold = true));
    await storage.getByRole('button', { name: 'Hatch the Egg' }).click();
    const hatch = page.getByRole('dialog', { name: 'The Egg is hatching!' });
    await hatch.waitFor();
    await page.waitForFunction(() => window.__eggHeld.length > 0);
    await settleImages(page);
    // With no strip on the CDN (`--cdn` before publishing) the dialog draws
    // its stand-in: one capture of that instead of the frames.
    const frames = (await hatch.locator('img.strip').count()) ? FRAMES : [];
    if (!frames.length) await hatch.screenshot({ path: path.join(OUT, 'hatch-stand-in.png') });
    for (let i = 0; i < frames.length; i++) {
        await page.evaluate(
            ([frame, px]) => {
                const strip = document.querySelector('app-egg-hatch-dialog img.strip');
                strip.style.animation = 'none';
                strip.style.transform = `translateX(${-frame * px}px)`;
            },
            [i, FRAME_PX],
        );
        await hatch.screenshot({ path: path.join(OUT, `hatch-${i}-${FRAMES[i]}.png`) });
    }
    log('hatch frames');
    await page.evaluate(() => {
        window.__eggHold = false;
        for (const release of window.__eggHeld.splice(0)) release();
    });
    await hatch.getByText('Pichu hatched from the Egg!').waitFor();
    await settleImages(page);
    await hatch.screenshot({ path: path.join(OUT, 'hatch-done.png') });
    log('hatch done');
    await hatch.getByRole('button', { name: 'OK' }).click();

    // A second Egg, carried: the bag tab's tile.
    await page.keyboard.press('Escape');
    await storage.waitFor({ state: 'detached' });
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        const now = Date.parse(api.serverClockState().now);
        await api.arrange(() => api.arrangeEgg({ species: 'Pichu', gender: 'F', steps: 120, receivedAt: now - 3600_000 }));
        api.openHubStation('storage');
    });
    await storage.waitFor();
    await storage.getByRole('tab', { name: /Eggs/ }).click();
    await storage.getByRole('button', { name: 'Take the Egg along in your bag' }).click();
    await storage.getByRole('tab', { name: /Your bag/ }).click();
    await settleImages(page);
    await storage.screenshot({ path: path.join(OUT, 'bag-tile.png') });
    log('bag tile');
    await browser.close();
}

/** Every image on the page loaded (or failed), so a capture never shows one half-drawn. */
async function settleImages(page) {
    await page.waitForFunction(() => [...document.images].every(img => img.complete));
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
