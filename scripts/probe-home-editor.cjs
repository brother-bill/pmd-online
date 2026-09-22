/**
 * Home-editor palette probe (job 610 — W3, owner playtest 2026-09-15:
 * "the page 1/1 has horizontal scroll … text is clipping over each other").
 *
 * Boots the built app against a local static server, walks to the plot,
 * steps into the house, opens the placement editor and MEASURES the palette
 * pane: how many rows are actually visible inside the clip chain, whether
 * anything overflows the pane sideways, and whether the hint lines and the
 * list overlap each other. Also drives the pointer placement route the
 * ticket's second defect is about and reports what came back.
 *
 *   node scripts/probe-home-editor.cjs [baseUrl]
 *
 * Not a spec: no assertions, just numbers. Run before and after and diff.
 * Playwright is a root workspace dep, required by absolute path per the
 * `verify` skill.
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(
        __dirname,
        '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright',
    ),
);

const BASE = process.argv[2] || 'http://127.0.0.1:4373';

const VIEWPORTS = [
    { label: 'desktop 1920x1080', width: 1920, height: 1080 },
    { label: 'portrait phone 390x844', width: 390, height: 844 },
    { label: 'landscape phone 844x390', width: 844, height: 390 },
];

/** Pieces to stock the palette with: real art, placeholders, and a yard row. */
const STOCK = [
    'chair_wood', 'stump_chair', 'table', 'bed', 'bookshelf', 'lamp',
    'rug_round', 'crate', 'pot', 'chest', 'plant_leafy', 'hedge',
];

const HELPERS = `
window.__probe = {
    clipRect(el) {
        let r = { top: -1e9, bottom: 1e9, left: -1e9, right: 1e9 };
        for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
            const st = getComputedStyle(n);
            if (st.overflow !== 'visible' || st.overflowX !== 'visible' || st.overflowY !== 'visible') {
                const b = n.getBoundingClientRect();
                r = {
                    top: Math.max(r.top, b.top), bottom: Math.min(r.bottom, b.bottom),
                    left: Math.max(r.left, b.left), right: Math.min(r.right, b.right),
                };
            }
        }
        return r;
    },
    rows(sel) {
        const list = document.querySelector(sel);
        if (!list) return { missing: sel };
        const kids = [...list.children];
        const clip = window.__probe.clipRect(list);
        let visible = 0;
        for (const k of kids) {
            const b = k.getBoundingClientRect();
            if (b.top >= clip.top - 1 && b.bottom <= clip.bottom + 1) visible++;
        }
        const first = kids[0]?.getBoundingClientRect();
        return {
            rendered: kids.length,
            visible,
            rowH: first ? Math.round(first.height) : 0,
            windowH: Math.round(Math.max(0, clip.bottom - clip.top)),
        };
    },
    /** Every scroller inside the editor overlay, in either axis. */
    scrollers() {
        const out = [];
        const root = document.querySelector('app-home-editor');
        if (!root) return out;
        for (const el of root.querySelectorAll('*')) {
            const over = el.scrollWidth - el.clientWidth;
            const down = el.scrollHeight - el.clientHeight;
            if (over > 1 || down > 1) {
                const st = getComputedStyle(el);
                out.push({
                    el: el.tagName.toLowerCase() + '.' + [...el.classList].join('.'),
                    overX: over, overY: down,
                    overflowX: st.overflowX, overflowY: st.overflowY,
                });
            }
        }
        return out;
    },
    /** Anything painting outside the palette panel's own box, sideways. */
    widest() {
        const frame = document.querySelector('.palette-frame');
        if (!frame) return null;
        const fb = frame.getBoundingClientRect();
        let worst = null;
        for (const el of frame.querySelectorAll('*')) {
            const b = el.getBoundingClientRect();
            if (b.width === 0) continue;
            const spill = Math.max(fb.left - b.left, b.right - fb.right);
            if (spill > 1 && (!worst || spill > worst.spill)) {
                worst = {
                    el: el.tagName.toLowerCase() + '.' + [...el.classList].join('.'),
                    spill: Math.round(spill), w: Math.round(b.width),
                };
            }
        }
        return { frameW: Math.round(fb.width), frameH: Math.round(fb.height), worst };
    },
    /** Do two boxes that must not touch actually overlap? */
    overlaps(a, b) {
        const ea = document.querySelector(a), eb = document.querySelector(b);
        if (!ea || !eb) return { missing: !ea ? a : b };
        const ra = ea.getBoundingClientRect(), rb = eb.getBoundingClientRect();
        const dy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        const dx = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        return { overlapPx: Math.round(Math.min(dx, dy) > 0 ? Math.min(dx, dy) : 0) };
    },
    /**
     * The chat widget's dock. It is a screen-space SIBLING of the overlay
     * (phaser-game.component.html), so it floats over whatever the palette
     * puts in the bottom-right corner — which is why the palette reserves
     * room for it rather than running to the bottom of the design box.
     */
    chatDock() {
        const el = document.querySelector('app-chat-widget');
        if (!el) return null;
        const b = el.getBoundingClientRect();
        const wrapper = document.querySelector('.overlay-wrapper')?.getBoundingClientRect();
        const scale = wrapper && wrapper.height ? wrapper.height : 0;
        return {
            h: Math.round(b.height),
            bottomGap: wrapper ? Math.round(wrapper.bottom - b.bottom) : null,
            overlapsPalette: (() => {
                const p = document.querySelector('.palette-frame')?.getBoundingClientRect();
                if (!p) return null;
                const dx = Math.min(p.right, b.right) - Math.max(p.left, b.left);
                const dy = Math.min(p.bottom, b.bottom) - Math.max(p.top, b.top);
                return dx > 0 && dy > 0 ? { dx: Math.round(dx), dy: Math.round(dy) } : false;
            })(),
            insideGameArea: wrapper ? b.top < wrapper.bottom : null,
            _scale: scale,
        };
    },
    railBox() {
        const r = document.querySelector('app-pmd-cursor-rail .rail');
        if (!r) return null;
        const b = r.getBoundingClientRect();
        const counter = document.querySelector('app-pmd-cursor-rail .counter');
        return {
            w: Math.round(b.width), h: Math.round(b.height),
            counterW: Math.round(counter?.getBoundingClientRect().width ?? 0),
            counterText: counter?.textContent?.trim() ?? '',
        };
    },
    /** What a palette placeholder row actually SAYS. */
    placeholderRows() {
        return [...document.querySelectorAll('.row-button')]
            .filter(b => b.querySelector('.thumb.placeholder'))
            .slice(0, 3)
            .map(b => ({
                name: b.querySelector('.row-name')?.textContent?.trim(),
                badge: b.querySelector('.thumb.placeholder')?.textContent?.trim()
                    ?? b.querySelector('.row-art-pending')?.textContent?.trim(),
                text: b.textContent.replace(/\\s+/g, ' ').trim(),
            }));
    },
};
`;

const GATE_HASH = 'eaa2bded32cc585d3f37c5319abe8890ad28a697ed66d5823f10536cc9c0fdb9';

async function boot(page) {
    await page.goto(BASE + '/?debug&title=0');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!window.__pmdTestApi, { timeout: 30000 });
    await page.evaluate(() => window.__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play/i }).click();
    await page.waitForTimeout(2500);
}

/** Stand on the plot, in the house, with the editor open and a full palette. */
async function openEditor(page, stock) {
    await page.evaluate(async ids => {
        await window.__pmdTestApi.setHomeTier(2);
        for (const id of ids) await window.__pmdTestApi.addToBag(id, 2);
    }, stock);
    await page.evaluate(() => window.__pmdTestApi.openPlot());
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', {
        timeout: 30000,
    });
    await page.waitForTimeout(1200);
    // `openPlotHouse` refuses until the walker has staged (the leader's sheet
    // is a CDN fetch), so retry rather than assume.
    await page.waitForFunction(
        async () => (await window.__pmdTestApi.openPlotHouse()) === true,
        { timeout: 30000 },
    );
    await page.waitForTimeout(1200);
    await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
    await page.waitForSelector('.palette-frame', { timeout: 15000 });
    await page.waitForTimeout(600);
}

async function measure(page) {
    return page.evaluate(() => ({
        rows: window.__probe.rows('.rows'),
        rail: window.__probe.railBox(),
        chat: window.__probe.chatDock(),
        spill: window.__probe.widest(),
        scrollers: window.__probe.scrollers(),
        hintVsList: window.__probe.overlaps('.how', '.rows'),
        placeholders: window.__probe.placeholderRows(),
    }));
}

/**
 * Defect 2, end to end: pick the stump chair, click a cell, and see whether
 * the piece went down on that FIRST click and what the editor said — then
 * click the same cell again and read the refusal.
 *
 * WHERE IT CLICKS: the centre of the canvas, which is the centre of the room
 * (the interior is drawn centred on the camera) — pulled left of the palette
 * when the palette is over it, which it is on a phone. Aiming at the raw
 * centre there measures the PANEL; aiming from the canvas's left edge misses
 * the room entirely, because on a portrait phone the strip of room left of
 * the palette is only about 40 screen px wide. A miss is refused by name
 * rather than ignored, which is the fix working, but it is not what this
 * measurement is after.
 */
async function probePlacement(page) {
    const canvas = await page.locator('canvas').first().boundingBox();
    const palette = await page.locator('.palette-frame').boundingBox();
    if (!canvas || !palette) return { error: 'no canvas or no palette' };
    const x = Math.min(canvas.x + canvas.width / 2, palette.x - 20);
    const y = canvas.y + canvas.height / 2;

    const before = await page.evaluate(() => {
        window.__pmdTestApi.homeEditor.select('stump_chair');
        return window.__pmdTestApi.homeEditor.state().placed.length;
    });

    const read = () =>
        page.evaluate(() => {
            const state = window.__pmdTestApi.homeEditor.state();
            // ONE line, which is both the visible feedback and the live
            // region. `[role=status]` alone would find the cursor rail's
            // page-change region first and report its silence.
            const line = document.querySelector('app-home-editor .announce');
            return {
                placed: state.placed.length,
                key: state.announcement,
                live: line?.getAttribute('aria-live') ?? null,
                onScreen: line?.textContent?.trim() ?? null,
                refused: line?.classList.contains('bad') ?? null,
            };
        });

    // Wait for the editor to SPEAK, not for a stopwatch: `place()` awaits
    // the save before it announces, so a fixed timeout reads the room
    // already changed and the announcement still one step behind.
    const clickAndSettle = async () => {
        const was = await page.evaluate(
            () => document.querySelector('app-home-editor .announce')?.textContent ?? '',
        );
        await page.mouse.click(x, y);
        await page
            .waitForFunction(
                prev =>
                    (document.querySelector('app-home-editor .announce')?.textContent ?? '') !==
                    prev,
                was,
                { timeout: 5000 },
            )
            .catch(() => undefined); // silence IS the finding, if it happens
        return read();
    };

    const firstClick = await clickAndSettle();

    // The same cell again: now occupied, so this one must be REFUSED — and
    // say so, which is the half that was missing.
    await page.evaluate(() => window.__pmdTestApi.homeEditor.select('stump_chair'));
    const secondClick = await clickAndSettle();

    return { at: { x: Math.round(x), y: Math.round(y) }, before, firstClick, secondClick };
}

(async () => {
    const browser = await chromium.launch();
    const report = {};
    for (const vp of VIEWPORTS) {
        const context = await browser.newContext({
            viewport: { width: vp.width, height: vp.height },
        });
        const page = await context.newPage();
        page.on('pageerror', e => console.error('  [pageerror]', e.message));
        await page.addInitScript(HELPERS);
        await page.addInitScript(hash => {
            try {
                localStorage.setItem('pmd:gate:ok', hash);
            } catch {
                /* blocked storage: the gate stays up and boot() will time out */
            }
        }, GATE_HASH);
        try {
            await boot(page);
            await openEditor(page, STOCK);
            const res = { stocked: await measure(page) };
            res.placement = await probePlacement(page);
            report[vp.label] = res;
        } catch (err) {
            report[vp.label] = { error: String(err && err.message) };
        }
        await context.close();
    }
    await browser.close();
    const text = JSON.stringify(report, null, 2);
    if (process.env.PROBE_OUT) require('node:fs').writeFileSync(process.env.PROBE_OUT, text);
    console.log(text);
})();
