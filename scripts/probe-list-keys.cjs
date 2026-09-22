/**
 * Keyboard-only walk of every chooser the retro-list sweep migrated
 * (job 584 — docs/design/29-retro-lists.md §7b).
 *
 * The register got this walk first (`probe-register-keys.cjs`, job 548) and
 * it found things no unit suite could: jsdom has no layout, so it has no
 * measured window, no clip chain, no real tab order, and no way to see a row
 * that is fully on screen and still eating its own bottom line. This is the
 * same walk, generalised — one station per entry in STATIONS, driven with
 * NOTHING BUT KEYS.
 *
 *   node scripts/probe-list-keys.cjs [baseUrl] [station …]
 *
 * Run it against `pnpm run build:pmd-online` served statically. Naming
 * stations runs only those; with none it runs them all. Exit code is 1 if
 * any check fails.
 *
 * What it asserts per list, and which doc 29 rule each one is:
 *
 * - the list is ONE tab stop (§4, roving tabindex — the register's third
 *   playtest complaint was ~300 of them)
 * - every rendered row is inside the clip chain (§3.6 — the gate rendered
 *   six and showed two, and the cursor could walk onto an invisible one)
 * - rows are pixel-uniform and none clips its own content (§6.1 — the bug a
 *   clip-chain check does NOT catch: the row is visible and its last line is
 *   eaten anyway)
 * - nothing scrolls, in the list or in the frame body (§5.4, scroll="none")
 * - the counter tracks the CURSOR across a walk, and the ▲/▼ are named
 *   buttons rather than glyph-named ones (§2.2, 4.1.2)
 * - the focus ring is real and INSET, so no ancestor overflow clips it (#64)
 * - Down at the bottom does not strand focus, and Left/Right still leave the
 *   list — a widget that clamps AND eats all four arrows is a 2.1.1 trap
 *   (§3.2, §7a)
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(
        __dirname,
        '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright',
    ),
);
const { writeSync } = require('node:fs');

const ARGS = process.argv.slice(2);
const BASE = ARGS.find(a => a.startsWith('http')) || 'http://127.0.0.1:4373';
const ONLY = ARGS.filter(a => !a.startsWith('http'));

/**
 * Production builds hide behind the pre-bootstrap password gate and only
 * install `__pmdTestApi` with `?debug` — src/password-gate.ts documents both
 * openings, and this takes them rather than hand-typing a password.
 */
const GATE_HASH = 'eaa2bded32cc585d3f37c5319abe8890ad28a697ed66d5823f10536cc9c0fdb9';

/** Unbuffered: a pipe buffers console.log until exit, and a probe that
 *  hangs then looks like a silent crash. */
function say(line) {
    writeSync(1, line + '\n');
}

const checks = [];
function check(name, pass, detail) {
    checks.push({ name, pass, detail });
    say(`${pass ? '  ok ' : ' FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

/**
 * The stations to walk, and how to reach each one. `seed` runs inside the
 * page before the dialog opens; `tab` is clicked by NAME after it does, so a
 * dialog whose FIRST tab is not a chooser (the Trade Post opens on its
 * sortable table) is still covered.
 *
 * Kangaskhan storage walks its BAG list: the two lists are the same
 * directive, and the bag is the one a save can be seeded into from here
 * (nothing in `__pmdTestApi` deposits to the vault).
 * Two surfaces are absent because `__pmdTestApi` has no hook that opens them
 * — the home editor's palette (reached from inside the house) and Form 9-C
 * (reached from the palette) — so their coverage stays with the unit specs
 * plus a manual pass.
 */
const STATIONS = [
    { key: 'storage', list: '.rows.bag', seed: seedItems },
    { key: 'shop', list: '.rows' },
    { key: 'board', list: '.missions' },
    { key: 'dojo', list: '.rows.ladder' },
    { key: 'post', list: '.pane .rows', tab: /stall/i },
    { key: 'visit', list: '.rows', open: 'visit' },
];

/** A bag with enough distinct items that a window has to leave some out. */
async function seedItems(page) {
    await page.evaluate(async () => {
        // Six, not ten: the bag's rank cap is small at Normal rank, and an
        // overflowing grant opens the make-room panel OVER the station this
        // is about to walk (measured — the probe then reported the storage
        // list as unreachable, which was true and was about the seeding).
        const ids = [
            'oran-berry', 'apple', 'reviver-seed', 'blast-seed', 'sleep-seed',
            'stun-seed',
        ];
        // (grantId, itemId, qty, interactive) — non-interactive, or the
        // make-room panel opens over the station this is about to walk.
        for (const id of ids) {
            await window.__pmdTestApi.grantItem('probe:' + id, id, 4, false);
        }
    });
}

const HELPERS = `
window.__list = {
    sel: null,
    pane: () => document.querySelector('cdk-dialog-container:has(' + window.__list.sel + ')')
        || [...document.querySelectorAll('cdk-dialog-container')].pop()
        || document.body,
    node: () => window.__list.pane().querySelector(window.__list.sel),
    rows: () => [...window.__list.node().children].filter(n => n.tagName === 'LI'),
    rail: () => window.__list.pane().querySelector('app-pmd-cursor-rail'),
    counter: () => (window.__list.rail()?.querySelector('.counter')?.textContent || '').trim(),
    chevrons: () => [...(window.__list.rail()?.querySelectorAll('.chev') || [])]
        .map(b => b.getAttribute('aria-label') || ''),
    /** The dialog's real tab order, the way the browser computes it. */
    tabbables() {
        const sel = 'a[href], button:not([disabled]), input:not([disabled]),'
            + ' select:not([disabled]), textarea:not([disabled]), [tabindex]';
        return [...window.__list.pane().querySelectorAll(sel)].filter(el => {
            if (el.tabIndex < 0) return false;
            const st = getComputedStyle(el);
            if (st.visibility === 'hidden' || st.display === 'none') return false;
            return !!el.offsetParent || st.position === 'fixed';
        });
    },
    where(el) {
        el = el || document.activeElement;
        if (!el) return null;
        const row = el.closest('li[aria-posinset]');
        return {
            tag: el.tagName,
            text: (el.textContent || '').trim().slice(0, 24),
            inList: !!window.__list.node()?.contains(el),
            posinset: row ? row.getAttribute('aria-posinset') : null,
            setsize: row ? row.getAttribute('aria-setsize') : null,
            outline: getComputedStyle(el).outlineWidth + ' ' + getComputedStyle(el).outlineStyle,
            outlineOffset: getComputedStyle(el).outlineOffset,
        };
    },
    /** Rows whose box is fully inside every clipping ancestor. */
    visibleRows() {
        const node = window.__list.node();
        let clip = { top: -1e9, bottom: 1e9 };
        for (let n = node; n && n !== document.documentElement; n = n.parentElement) {
            const st = getComputedStyle(n);
            if (st.overflowY !== 'visible' || st.overflow === 'hidden') {
                const b = n.getBoundingClientRect();
                clip = { top: Math.max(clip.top, b.top), bottom: Math.min(clip.bottom, b.bottom) };
            }
        }
        return window.__list.rows().filter(r => {
            const b = r.getBoundingClientRect();
            return b.top >= clip.top - 1 && b.bottom <= clip.bottom + 1;
        }).length;
    },
    rowHeights: () => [...new Set(
        window.__list.rows().map(r => Math.round(r.getBoundingClientRect().height)),
    )],
    /**
     * Rows whose CONTENT does not fit the row — doc 29 §6.1's bug, which the
     * clip-chain check above does NOT catch: a row can be entirely visible
     * and still eat its own bottom line.
     */
    overflowing: () => window.__list.rows().filter(r =>
        [r, ...r.querySelectorAll('button, .lines, .name, .good')]
            .some(el => el.scrollHeight > el.clientHeight + 1),
    ).length,
    state: () => JSON.stringify([
        window.__list.counter(),
        document.activeElement?.closest('li[aria-posinset]')?.getAttribute('aria-posinset'),
        document.activeElement?.tagName,
    ]),
    snapshot: () => ({
        rendered: window.__list.rows().length,
        visible: window.__list.visibleRows(),
        heights: window.__list.rowHeights(),
        overflowing: window.__list.overflowing(),
        counter: window.__list.counter(),
        chevrons: window.__list.chevrons(),
        setsize: window.__list.rows()[0]?.getAttribute('aria-setsize'),
        role: window.__list.node().getAttribute('role'),
        label: window.__list.node().getAttribute('aria-label'),
        describedBy: !!window.__list.node().getAttribute('aria-describedby'),
        stops: window.__list.tabbables()
            .filter(el => window.__list.node().contains(el)).length,
        listScrolls:
            window.__list.node().scrollHeight > window.__list.node().clientHeight + 1,
        bodyOverflow: (() => {
            const body = window.__list.pane().querySelector('.frame-body');
            return body ? getComputedStyle(body).overflowY : 'n/a';
        })(),
    }),
};
`;

/** Press a key and wait for the list to actually change — never a clock. */
async function pressAndSettle(page, key) {
    const before = await page.evaluate(() => window.__list.state());
    await page.keyboard.press(key);
    for (let i = 0; i < 20; i++) {
        await page.waitForTimeout(60);
        if ((await page.evaluate(() => window.__list.state())) !== before) return true;
    }
    return false;
}

/** Tab in from wherever focus is until it lands inside the list. */
async function focusIntoList(page) {
    for (let i = 0; i < 60; i++) {
        if (await page.evaluate(() => (window.__list.where() || {}).inList)) return true;
        await page.keyboard.press('Tab');
        await page.waitForTimeout(40);
    }
    return false;
}

async function boot(page) {
    say('booting…');
    await page.goto(BASE + '/?debug&title=0');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!window.__pmdTestApi, { timeout: 30000 });
    await page.evaluate(() => window.__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play/i }).click();
    await page.waitForTimeout(2500);
    // Mark the Act 1 beats as seen, the way the e2e suite does. Without this
    // the awakening scene opens a `disableClose` story dialog over whatever
    // is being walked, and answering it only advances the chain.
    await page.evaluate(() => {
        window.__pmdTestApi.markStoryBeat('act1.awakening');
        window.__pmdTestApi.markStoryBeat('square.pond');
    });
    await page.waitForTimeout(600);
    say('in the hub');
}

/** Close everything that is open, so each station starts from a clean hub. */
async function clearDialogs(page) {
    const open = () =>
        page.evaluate(() => document.querySelectorAll('cdk-dialog-container').length);
    for (let i = 0; i < 12 && (await open()); i++) {
        await page.keyboard.press(i % 2 === 0 ? 'Escape' : 'Enter');
        await page.waitForTimeout(250);
    }
    return (await open()) === 0;
}

async function openStation(page, station) {
    if (station.open === 'visit') {
        await page.evaluate(() => window.__pmdTestApi.openVisitDialog());
    } else {
        await page.evaluate(k => window.__pmdTestApi.openHubStation(k), station.key);
    }
    await page.waitForSelector('cdk-dialog-container', { timeout: 15000 });
    if (station.tab) {
        const tab = page.locator('cdk-dialog-container [role="tab"]').filter({
            hasText: station.tab,
        });
        if (await tab.count()) {
            await tab.first().click();
            await page.waitForTimeout(300);
        }
    }
    await page.waitForSelector(`cdk-dialog-container ${station.list}`, { timeout: 15000 });
    // Let the measured window settle: the first paint is pre-measurement and
    // a ResizeObserver pass follows it. Waiting on the RAIL rather than on a
    // clock — it only exists once the list has rendered.
    await page.waitForSelector('app-pmd-cursor-rail .counter', { timeout: 15000 });
    await page.waitForTimeout(500);
}

async function walk(page, station) {
    const name = station.key;
    const add = (label, ok, detail) => check(`${name}: ${label}`, ok, detail);

    await page.addScriptTag({ content: HELPERS });
    await page.evaluate(sel => (window.__list.sel = sel), station.list);

    const shot = await page.evaluate(() => window.__list.snapshot());
    say(`  ${name}: ${JSON.stringify(shot)}`);

    // An `@empty` placeholder is NOT a row: it carries no `appPmdCursorRow`,
    // so no set position and no tab stop, and there is nothing to walk. Say
    // so and check only what is still meaningful, rather than reporting five
    // failures that all mean "this save has no listings". The layout checks
    // below the fold still run — an empty message the player cannot read is
    // a real finding, and this is where it was found (the Trade Post's).
    const empty = shot.setsize === null;
    if (empty) say(`  ${name}: the list is EMPTY on this save — walking what still applies`);

    add('the container carries list semantics and a name (1.3.1, 4.1.2)',
        shot.role === 'list' && !!shot.label, `role=${shot.role} label=${shot.label}`);
    add('the rail describes the window to AT (aria-describedby)', shot.describedBy);
    if (!empty) {
        add('rows are numbered against the WHOLE list, not the slice',
            Number(shot.setsize) >= shot.rendered, `setsize=${shot.setsize}`);
    }
    add('every rendered row is actually visible (nothing clipped away)',
        shot.rendered > 0 && shot.rendered === shot.visible,
        `${shot.visible}/${shot.rendered} visible`);
    add('rows are pixel-uniform — one stride speaks for all of them',
        shot.heights.length === 1, `heights=${JSON.stringify(shot.heights)}`);
    add('no row clips its own content (doc 29 §6.1)',
        shot.overflowing === 0, `${shot.overflowing} of ${shot.rendered}`);
    add('nothing in the list scrolls', !shot.listScrolls);
    add('the frame body is pinned shut (scroll="none")',
        shot.bodyOverflow === 'hidden' || shot.bodyOverflow === 'n/a', shot.bodyOverflow);
    add('the chevrons are NAMED buttons, not glyph-named ones (4.1.2)',
        shot.chevrons.length === 2 && shot.chevrons.every(Boolean),
        JSON.stringify(shot.chevrons));
    add('the counter says which page the cursor is on',
        /\d+\s*\/\s*\d+/.test(shot.counter), shot.counter);
    add('the list is ONE tab stop, not one per row',
        shot.stops === (empty ? 0 : 1), `${shot.stops} stops over ${shot.rendered} rows`);
    if (empty) return;

    const entered = await focusIntoList(page);
    const at0 = await page.evaluate(() => window.__list.where());
    add('a Tab walk reaches the list', entered, JSON.stringify(at0));
    if (!entered) return;

    // Both numbers come back divided by the pane zoom, so assert the SHAPE
    // (a real ring, painted inside the border box) rather than "2px/-3px".
    add('the focus ring is drawn INSIDE the control (#64: inset, so no ancestor clips it)',
        parseFloat(at0.outline) > 0 &&
            at0.outline.endsWith('solid') &&
            parseFloat(at0.outlineOffset) < 0,
        `${at0.outline} @ ${at0.outlineOffset}`);

    // Walk past the bottom of the window: the cursor must keep travelling
    // and the page must follow it.
    await pressAndSettle(page, 'Home');
    const seen = [];
    for (let i = 0; i < shot.rendered + 2; i++) {
        await pressAndSettle(page, 'ArrowDown');
        seen.push((await page.evaluate(() => window.__list.where()) || {}).posinset);
    }
    const after = await page.evaluate(() => ({
        where: window.__list.where(),
        counter: window.__list.counter(),
        visible: window.__list.visibleRows(),
        rendered: window.__list.rows().length,
    }));
    const total = Number(shot.setsize);
    add('walking off the window keeps the cursor in the list',
        !!after.where && after.where.inList, JSON.stringify(after.where));
    add('the window follows the cursor — the row it lands on is on screen',
        after.rendered === after.visible, `${after.visible}/${after.rendered}`);
    if (total > shot.rendered) {
        add('the counter tracks the cursor past the first page',
            after.counter !== shot.counter, `${shot.counter} → ${after.counter}`);
        add('the cursor reaches rows the first window did not hold',
            Number(after.where.posinset) > shot.rendered,
            `posinset=${after.where.posinset}, visited=${seen.join(',')}`);
    } else {
        add('a one-page list clamps rather than wrapping (doc 29 §3.2)',
            Number(after.where.posinset) === total,
            `posinset=${after.where.posinset} of ${total}`);
    }

    // 2.1.1: a widget that CLAMPS and eats all four arrows is a keyboard
    // trap. Left/Right are the documented way out.
    const beforeLeft = await page.evaluate(() => window.__list.where());
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    const afterLeft = await page.evaluate(() => window.__list.where());
    add('Left/Right are declined, so the list is not a keyboard trap (2.1.1)',
        !!afterLeft && (!afterLeft.inList || afterLeft.text !== beforeLeft.text),
        JSON.stringify(afterLeft));

    // …and Tab still leaves in one press, which is the whole point of the
    // roving tabindex.
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
    const afterTab = await page.evaluate(() => window.__list.where());
    add('ONE Tab leaves the list', !!afterTab && !afterTab.inList, JSON.stringify(afterTab));
}

async function run() {
    const browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', e => say('  [pageerror] ' + e.message));
    await page.addInitScript(hash => {
        try {
            localStorage.setItem('pmd:gate:ok', hash);
        } catch {
            /* blocked storage: the gate stays up and boot() will time out */
        }
    }, GATE_HASH);

    await boot(page);

    const wanted = ONLY.length ? STATIONS.filter(s => ONLY.includes(s.key)) : STATIONS;
    for (const station of wanted) {
        say(`\n── ${station.key} ──`);
        try {
            await clearDialogs(page);
            if (station.seed) {
                await station.seed(page);
                // Again AFTER seeding: a grant can queue a panel of its own.
                await clearDialogs(page);
            }
            await openStation(page, station);
            await walk(page, station);
        } catch (err) {
            check(`${station.key}: the walk completed`, false, String(err.message || err));
        }
    }

    await browser.close();
    const failed = checks.filter(c => !c.pass);
    say(`\n${checks.length - failed.length}/${checks.length} checks passed`);
    if (failed.length) process.exitCode = 1;
}

run().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
