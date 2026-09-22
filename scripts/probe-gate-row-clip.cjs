/**
 * Dungeon-gate row probe (job 549 — "the star clips the range line, and the
 * focus ring sits on the text").
 *
 * Opens the gate with Tiny Woods CLEARED, so the first row carries the ★
 * that used to push the level range out of a fixed-height row, and measures
 * two things per row at two font scales:
 *
 *   1. `scrollHeight <= clientHeight` — the row shows all of its content.
 *   2. Every TEXT NODE's rect sits inside the focus ring's inner edge. The
 *      ring is inset (`outline: 2px` at `outline-offset: -3px`), so it
 *      occupies the 3-5px band inside the border box; text inside that band
 *      is text the cursor is painted over.
 *
 * A pane is `zoom`ed, so rects come back in real screen px while the ring's
 * own lengths are layout px — hence the `* zoom` on the band (the same trap
 * pmd-cursor-list.directive.ts documents for offsetHeight vs rects).
 *
 *   node scripts/probe-gate-row-clip.cjs [baseUrl]
 *
 * Exits non-zero on a violation, so it can be run as a gate.
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(
        __dirname,
        '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright',
    ),
);

const BASE = process.argv[2] || 'http://127.0.0.1:4373';
const GATE_HASH = 'eaa2bded32cc585d3f37c5319abe8890ad28a697ed66d5823f10536cc9c0fdb9';
const FONT_SCALES = [1, 1.5];

const MEASURE = fontScale => {
    const pane = document.querySelector('.pmd-dialog-pane');
    pane.style.setProperty('--ui-font-scale', String(fontScale));
    // Force a layout pass before reading anything back.
    void pane.offsetHeight;

    const rows = [...document.querySelectorAll('.dungeon-row')];
    return rows.map(row => {
        // FOCUS it: the ring is a `:focus` rule, so an unfocused control
        // computes `outline-width: 0` and would report no band at all.
        row.setAttribute('tabindex', '0');
        row.focus();
        const cs = getComputedStyle(row);
        const r = row.getBoundingClientRect();
        // Rects are real screen px, the ring's lengths are layout px. The
        // factor between them is the pane zoom, which IS `--ui-magnification`
        // (ui-scale.config.ts) — read the model's own number rather than
        // dividing two geometry families that disagree under `zoom`.
        // …and take the LARGER of the two candidates rather than trusting
        // either: `--ui-magnification` is the model's number, and the row's
        // own screen height over its layout height is what actually happened
        // to it. Over-stating the band can only make this check stricter.
        const declared =
            parseFloat(
                getComputedStyle(document.documentElement).getPropertyValue('--ui-magnification'),
            ) || 1;
        const measured = row.clientHeight ? r.height / (row.clientHeight + 2) : 1;
        const zoom = Math.max(declared, measured);
        const ringBand =
            (Math.abs(parseFloat(cs.outlineOffset || '0')) + parseFloat(cs.outlineWidth || '0')) *
            zoom;
        const inner = {
            left: r.left + ringBand,
            top: r.top + ringBand,
            right: r.right - ringBand,
            bottom: r.bottom - ringBand,
        };

        /**
         * What of a text node is actually PAINTED. Every line in a row is
         * `nowrap` + `text-overflow: ellipsis`, and a Range rect reports the
         * whole unclipped line, so an ellipsed name would otherwise read as
         * "text 50px past the row's right edge".
         */
        const visible = (box, node) => {
            let rect = { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
            for (let el = node.parentElement; el && el !== row.parentElement; el = el.parentElement) {
                const st = getComputedStyle(el);
                if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
                const b = el.getBoundingClientRect();
                rect = {
                    left: Math.max(rect.left, b.left),
                    top: Math.max(rect.top, b.top),
                    right: Math.min(rect.right, b.right),
                    bottom: Math.min(rect.bottom, b.bottom),
                };
            }
            return rect;
        };

        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        const hits = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.nodeValue.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const raw of range.getClientRects()) {
                if (raw.width === 0 || raw.height === 0) continue;
                const box = visible(raw, node);
                if (box.right <= box.left || box.bottom <= box.top) continue;
                const over =
                    box.top < inner.top - 0.5 ||
                    box.bottom > inner.bottom + 0.5 ||
                    box.left < inner.left - 0.5 ||
                    box.right > inner.right + 0.5;
                if (over)
                    hits.push({
                        text: node.nodeValue.trim().slice(0, 24),
                        box: [box.left - r.left, box.top - r.top, box.right - r.left, box.bottom - r.top].map(
                            n => Math.round(n * 10) / 10,
                        ),
                    });
            }
        }

        return {
            name: (row.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 38),
            h: Math.round(r.height),
            scrollH: row.scrollHeight,
            clientH: row.clientHeight,
            overflows: row.scrollHeight > row.clientHeight + 1,
            ringBand: Math.round(ringBand * 10) / 10,
            onRing: hits,
        };
    });
};

(async () => {
    const browser = await chromium.launch();
    let failures = 0;
    for (const vp of [
        { label: 'desktop 1920x1080', width: 1920, height: 1080 },
        { label: 'portrait phone 390x844', width: 390, height: 844 },
        // Landscape is its own layout since job 607: under 500px tall the
        // row states its facts on ONE line, so it is a different row to
        // clip and a different band for its text to land on.
        { label: 'landscape phone 844x390', width: 844, height: 390 },
    ]) {
        const context = await browser.newContext({
            viewport: { width: vp.width, height: vp.height },
        });
        const page = await context.newPage();
        await page.addInitScript(hash => {
            try {
                localStorage.setItem('pmd:gate:ok', hash);
            } catch {
                /* blocked storage: boot() times out and says so */
            }
        }, GATE_HASH);
        await page.goto(BASE + '/?debug&title=0');
        await page.waitForSelector('app-root');
        await page.waitForFunction(() => !!window.__pmdTestApi, { timeout: 30000 });
        await page.evaluate(() => window.__pmdTestApi.completeQuiz('Docile', 'Charmander'));
        await page.getByRole('option', { name: /^play/i }).click();
        await page.waitForTimeout(2500);
        // Cleared dungeons are the point: a cleared row renders the ★ and a
        // real boss name, which is the content that used to overflow.
        await page.evaluate(() => window.__pmdTestApi.clearDungeonsThrough(3));

        const deadline = Date.now() + 40000;
        while (Date.now() < deadline) {
            await page.keyboard.press('Enter');
            await page.waitForTimeout(700);
            if (await page.locator('.dungeon-list').count()) break;
        }
        if (!(await page.locator('.dungeon-list').count())) {
            console.error(`${vp.label}: gate never opened`);
            failures++;
            await context.close();
            continue;
        }

        for (const scale of FONT_SCALES) {
            const rows = await page.evaluate(MEASURE, scale);
            const stars = rows.filter(r => r.name.includes('★')).length;
            console.log(`\n${vp.label} — --ui-font-scale ${scale} (${stars} row(s) with a ★)`);
            for (const row of rows) {
                const flag = row.overflows || row.onRing.length ? 'FAIL' : 'ok  ';
                console.log(
                    `  ${flag} h=${row.h} scroll=${row.scrollH}/${row.clientH} ` +
                        `ring=${row.ringBand}px  ${row.name}`,
                );
                for (const hit of row.onRing)
                    console.log(`        on the ring: "${hit.text}" at ${hit.box.join(', ')}`);
                if (row.overflows || row.onRing.length) failures++;
            }
        }
        await context.close();
    }
    await browser.close();
    console.log(failures ? `\n${failures} violation(s)` : '\nno violations');
    process.exit(failures ? 1 : 0);
})();
