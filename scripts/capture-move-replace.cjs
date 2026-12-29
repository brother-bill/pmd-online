/**
 * The keep-4 prompt with all five moves in view (owner, 2026-12-29), for the
 * owner to look at before merge: on a desktop and on a phone both ways.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-move-replace.cjs http://localhost:4201 [outDir] [lang]
 *
 * Writes, to `outDir` (default `records/review/move-replace`), one picture
 * per screen: `1-desktop.png` (1920x1080), `2-phone-upright.png` (390x844),
 * `3-phone-sideways.png` (844x390). `lang` (en, es, ja) picks the pack.
 *
 * A box that leaves the dialog, a value cut off, anything that scrolls
 * sideways or a button that cannot be scrolled to fails the run. It also
 * prints how much of the dialog is below the fold at each screen.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || recordsDir('review', 'move-replace'));
const LANG = process.argv[4] || 'en';
const SHOTS = [
    { name: '1-desktop', width: 1920, height: 1080, touch: false },
    { name: '2-phone-upright', width: 390, height: 844, touch: true },
    { name: '3-phone-sideways', width: 844, height: 390, touch: true },
];

/** What is wrong with the prompt as it is laid out, and how far it scrolls. */
const measure = () => {
    const root = document.querySelector('app-move-replace-dialog');
    const frame = root.querySelector('app-pmd-dialog-frame').getBoundingClientRect();
    const faults = [];
    const boxes = [...root.querySelectorAll('app-move-box')];
    if (boxes.length !== 5) faults.push(`${boxes.length} move boxes`);
    for (const el of [...boxes, ...root.querySelectorAll('button')]) {
        const r = el.getBoundingClientRect();
        if (r.left < frame.left - 1 || r.right > frame.right + 1) faults.push(`${el.textContent.trim()} leaves the dialog`);
    }
    for (const el of root.querySelectorAll('.line, .stat, .text, app-move-box')) {
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') {
            faults.push(`"${el.textContent.trim()}" is cut off`);
        }
    }
    const scroller = [...root.querySelectorAll('.frame-column, .frame-body')].find(
        el => getComputedStyle(el).display !== 'contents' && el.scrollHeight > el.clientHeight + 1,
    );
    if (scroller && scroller.scrollWidth > scroller.clientWidth + 1) faults.push('it scrolls sideways');
    for (const button of root.querySelectorAll('button.forget, button.skip')) {
        button.scrollIntoView({ block: 'nearest' });
        const r = button.getBoundingClientRect();
        const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        if (!button.contains(hit)) faults.push(`"${button.textContent.trim()}" cannot be reached`);
    }
    if (scroller) scroller.scrollTop = 0;
    return {
        faults,
        zoom: getComputedStyle(root.closest('.cdk-overlay-pane')).zoom,
        frame: `${Math.round(frame.width)}x${Math.round(frame.height)}`,
        below: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
    };
};

async function shoot(browser, { name, width, height, touch }) {
    const context = await browser.newContext({ baseURL: BASE, viewport: { width, height }, isMobile: touch, hasTouch: touch });
    try {
        const page = await context.newPage();
        await context.addInitScript(language => localStorage.setItem('pmd:ui-settings', JSON.stringify({ language })), LANG);
        await openApp(page, {});
        // The main menu first: on a phone it is an overlay of its own, and one that opens later lies on top.
        await page.getByRole('option').first().waitFor();
        await page.evaluate(() => window.__pmdTestApi.openAuditDialog('move-replace'));
        await page.locator('app-move-replace-dialog button.skip').waitFor();
        await page.evaluate(async () => {
            await document.fonts.ready;
            // The dialog eases to its height; read it once it holds still.
            let last = '';
            for (let quiet = 0, n = 0; quiet < 20 && n < 600; n++) {
                await new Promise(r => requestAnimationFrame(() => r(null)));
                const { x, y, height: h } = document.querySelector('app-move-replace-dialog').getBoundingClientRect();
                const now = [x, y, h].join();
                quiet = now === last ? quiet + 1 : 0;
                last = now;
            }
        });
        const { faults, ...layout } = await page.evaluate(measure);
        await page.screenshot({ path: path.join(OUT, `${name}${LANG === 'en' ? '' : `-${LANG}`}.png`) });
        console.log(name, LANG, JSON.stringify(layout));
        return faults.map(fault => `${name} ${LANG}: ${fault}`);
    } finally {
        await context.close();
    }
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        const faults = [];
        for (const shot of SHOTS) faults.push(...(await shoot(browser, shot)));
        if (faults.length) throw new Error(faults.join('\n'));
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
