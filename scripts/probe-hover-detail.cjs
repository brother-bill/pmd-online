/**
 * Hover-detail geometry probe (job 1042 — "the popout covers the
 * neighbouring cells"; 2026-09-23 — "it paints under the grid, rows below
 * the hovered cell").
 *
 * Boots the built app, opens the Kangaskhan storage, hovers a cell and
 * MEASURES the boxes the placement math has to work with: the grid
 * container, its rows and cells, the card itself, and how much room there
 * is above and below the grid inside the viewport. For each hover it also
 * reports the hovered cell, whether the card's host is an open popover and
 * the LAST one (the top layer paints in that order, after the dialog), and
 * what a hit test at the card's centre lands on — the card, or the grid it
 * would be hiding under. The top-row hover is saved as a PNG per viewport.
 *
 *   node scripts/probe-hover-detail.cjs [baseUrl] [pngDir]
 *
 * Not a spec: no assertions, just numbers. Playwright is a root workspace
 * dep, required by absolute path per the `verify` skill.
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(
        __dirname,
        '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright',
    ),
);

const BASE = process.argv[2] || 'http://127.0.0.1:4373';
const PNG_DIR = process.argv[3] || require('node:os').tmpdir();

const VIEWPORTS = [
    { label: 'desktop 1920x1080', width: 1920, height: 1080 },
    { label: 'landscape phone 844x390', width: 844, height: 390 },
    { label: 'portrait phone 390x844', width: 390, height: 844 },
];

const GATE_HASH = 'eaa2bded32cc585d3f37c5319abe8890ad28a697ed66d5823f10536cc9c0fdb9';

const HELPERS = `
window.__probe = {
    box(sel) {
        const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const n = v => Math.round(v);
        return { x: n(r.x), y: n(r.y), w: n(r.width), h: n(r.height), bottom: n(r.bottom), right: n(r.right) };
    },
    /*
     * The LAST ".grid" in the document, not the first: a station dialog can
     * still be unmounting when the next one opens, and measuring the stale
     * one reports the previous surface's numbers under the new one's name.
     *
     * No backticks in this comment, and none anywhere else in HELPERS: the
     * whole block is a template literal (CLAUDE.md, the backtick rule), and
     * one inside it ends the string and turns the rest of this file into
     * syntax errors somewhere else entirely.
     */
    liveGrid() {
        return [...document.querySelectorAll('.grid')].pop() ?? null;
    },
    grid() {
        const grid = window.__probe.liveGrid();
        if (!grid) return { missing: '.grid' };
        const rows = [...grid.querySelectorAll('.grid-row')].map(r => window.__probe.box(r));
        const cells = [...grid.querySelectorAll('[role="gridcell"]')].map(c => window.__probe.box(c));
        return {
            magnification: getComputedStyle(document.documentElement).getPropertyValue('--ui-magnification').trim(),
            viewport: { w: innerWidth, h: innerHeight },
            frame: window.__probe.box('app-pmd-dialog-frame'),
            pane: window.__probe.box('.cdk-overlay-pane.pmd-dialog-pane'),
            grid: window.__probe.box(grid),
            rail: window.__probe.box('app-pmd-cursor-rail'),
            info: window.__probe.box('.info'),
            rowCount: rows.length,
            rows: rows.slice(0, 4),
            lastRow: rows[rows.length - 1],
            cellCount: cells.length,
            firstCell: cells[0],
            perRow: rows[0] ? [...document.querySelectorAll('.grid-row')][0].children.length : 0,
        };
    },
    /**
     * The card, plus which grid cells (if any) it is sitting on, the cell it
     * was opened for, and whether it is in the top layer above the dialog.
     */
    card(hovered) {
        const card = document.querySelector('app-pmd-hover-detail-panel');
        const box = window.__probe.box(card);
        if (!box) return null;
        const grid = window.__probe.liveGrid();
        const all = [...(grid?.querySelectorAll('[role="gridcell"]') ?? [])];
        const hits = all.filter(cell => {
            const c = cell.getBoundingClientRect();
            return box.x < c.right && c.left < box.right && box.y < c.bottom && c.top < box.bottom;
        }).length;
        const host = card.closest('[popover]');
        const open = [...document.querySelectorAll('[popover]')].filter(p => p.matches(':popover-open'));
        const hit = document.elementFromPoint(box.x + box.w / 2, box.y + box.h / 2);
        const cell = typeof hovered === 'number' ? window.__probe.box(all[hovered]) : null;
        return {
            ...box,
            cellsCovered: hits,
            hoveredCell: cell,
            gapToCell: cell ? { below: box.y - cell.bottom, above: cell.y - box.bottom } : null,
            // Must be fully opaque: the card lies over the next row.
            background: getComputedStyle(card).backgroundColor,
            popoverOpen: !!host && host.matches(':popover-open'),
            topmostPopover: !!host && open[open.length - 1] === host,
            hitTest: !hit ? 'nothing' : card.contains(hit) ? 'card' : grid?.contains(hit) ? 'grid' : hit.tagName,
        };
    },
};
`;

async function boot(page) {
    await page.goto(BASE + '/?title=0');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!window.__pmdTestApi, { timeout: 60000 });
    await page.evaluate(() => window.__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: 'Play', exact: true }).click();
    await page.waitForTimeout(2500);
}

async function seed(page) {
    return await page.evaluate(async () => {
        const ids = [
            'oran_berry', 'apple_red', 'max_elixir', 'reviver_seed', 'blast_seed',
            'sleep_seed', 'stun_seed', 'heal_seed', 'sitrus_berry', 'cheri_berry',
            'chesto_berry', 'big_apple', 'gummi_blue', 'gummi_red', 'geo_pebble',
            'gravelerock', 'iron_thorn', 'silver_spike', 'stick', 'cacnea_spike',
        ];
        const added = [];
        for (const id of ids) added.push(await window.__pmdTestApi.addToBag(id, 3));
        const bag = await window.__pmdTestApi.bagContents();
        return { added: added.filter(Boolean).length, bag: bag && bag.length };
    });
}

(async () => {
    const browser = await chromium.launch();
    const report = {};
    for (const vp of VIEWPORTS) {
        const context = await browser.newContext({
            viewport: { width: vp.width, height: vp.height },
            hasTouch: false,
        });
        const page = await context.newPage();
        page.on('pageerror', e => console.error('  [pageerror]', e.message));
        await page.addInitScript(HELPERS);
        await page.addInitScript(hash => {
            try {
                localStorage.setItem('pmd:gate:ok', hash);
            } catch {
                /* blocked storage */
            }
        }, GATE_HASH);
        try {
            await boot(page);
            const seeded = await seed(page);
            await page.evaluate(() => window.__pmdTestApi.openHubStation('storage'));
            await page.waitForSelector('.grid [role="gridcell"]', { timeout: 20000 });
            await page.waitForTimeout(600);
            const geometry = await page.evaluate(() => window.__probe.grid());

            // Sweep a row the way a player reading one does, and record
            // where the card landed each time.
            const cells = page.locator('.grid [role="gridcell"] button');
            const total = await cells.count();
            const card = [];
            for (const index of [0, 1, Math.floor(total / 2), total - 1]) {
                // Off the grid first, and long enough for the dismiss grace:
                // the card lies over the row under the hovered cell, so on a
                // narrow grid the NEXT cell can be under it, and a pointer
                // cannot hover a cell the card is covering.
                await page.mouse.move(0, 0);
                await page.waitForTimeout(400);
                await cells.nth(index).hover();
                await page.waitForTimeout(400);
                card.push({ cell: index, ...(await page.evaluate(i => window.__probe.card(i), index)) });
                if (index === 0) {
                    const file = path.join(PNG_DIR, `hover-top-row-${vp.width}x${vp.height}.png`);
                    await page.screenshot({ path: file });
                }
            }

            // …and the same behaviour on a second adopter, whose grid is
            // built by the same directive over a different shelf.
            // TWICE, and that is the feature working: 1.4.13 Dismissible
            // gives the first Escape to the popout and leaves the dialog
            // under it alone. The second one closes the dialog.
            await page.keyboard.press('Escape');
            await page.keyboard.press('Escape');
            // Gone, not merely closing: the two dialogs are both `.grid`
            // hosts and an unmounting one would be measured under the new
            // one's name.
            await page.waitForFunction(() => !document.querySelector('.grid'), {
                timeout: 15000,
            });
            await page.evaluate(() => window.__pmdTestApi.openHubStation('shop'));
            await page.waitForSelector('.grid [role="gridcell"]', { timeout: 20000 });
            await page.waitForTimeout(600);
            const shopGrid = await page.evaluate(() => window.__probe.grid());
            await page.locator('.grid [role="gridcell"] button').first().hover();
            await page.waitForTimeout(400);
            const shopCard = await page.evaluate(() => window.__probe.card());

            report[vp.label] = {
                seeded,
                geometry,
                card,
                shop: { lastRow: shopGrid.lastRow, card: shopCard },
            };
        } catch (err) {
            report[vp.label] = { error: String(err && err.message) };
        }
        await context.close();
    }
    await browser.close();
    console.log(JSON.stringify(report, null, 2));
})();
