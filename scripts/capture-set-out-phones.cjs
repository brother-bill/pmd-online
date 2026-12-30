/**
 * The Set Out dialog on phones, with an iPhone's safe area, and how much of
 * the screen its frame takes.
 *
 *   node scripts/e2e-build.mjs && node scripts/e2e-serve.mjs &
 *   node scripts/capture-set-out-phones.cjs <url> <outDir> [844x390 844x340 390x844 ...]
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, playFromMenu, openGateMap } = require('@singularity/pmd-capture/automation');

const [BASE, OUT, ...sizes] = process.argv.slice(2);
const SIZES = (sizes.length ? sizes : ['844x390', '844x340', '750x300', '667x331', '390x844']).map(s => s.split('x').map(Number));

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        const context = await browser.newContext({ baseURL: BASE, viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.75 });
        const page = await context.newPage();
        await openApp(page, {});
        await playFromMenu(page);
        await page.evaluate(() => window.__pmdTestApi.arrange(async () => {
            await window.__pmdTestApi.setStoryFlag('team-alakazam-intro');
            for (const id of ['tiny-woods', 'frosty-forest']) await window.__pmdTestApi.markCleared(id);
        }));
        await openGateMap(page);
        const gate = page.locator('app-set-out-dialog');
        await gate.waitFor();
        const cdp = await context.newCDPSession(page);
        for (const [width, height] of SIZES) {
            const side = width > height;
            // The smallest phone with a notch is 375 by 812.
            const notch = Math.max(width, height) >= 800;
            await page.setViewportSize({ width, height });
            await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: !notch ? { left: 0, right: 0, top: 0, bottom: 0 } : side ? { left: 47, right: 47, top: 0, bottom: 21 } : { left: 0, right: 0, top: 47, bottom: 34 } });
            await page.waitForTimeout(900);
            const seen = await gate.evaluate(el => {
                const box = q => { const r = document.querySelector(q)?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null; };
                return { frame: box('app-set-out-dialog app-pmd-dialog-frame'), fill: Boolean(document.querySelector('.pmd-frame-fill')), layout: el.dataset.layout, short: 'short' in el.dataset };
            });
            console.log(`${width}x${height}`, JSON.stringify(seen));
            await page.screenshot({ path: path.join(OUT, `set-out-${width}x${height}.jpg`), type: 'jpeg', quality: 82 });
        }
    } finally {
        await browser.close();
    }
}
main().catch(error => { console.error(error); process.exit(1); });
