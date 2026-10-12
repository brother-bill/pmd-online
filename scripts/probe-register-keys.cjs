/**
 * Keyboard-only walk of the Team & Guild Register (job 548 — "one tab stop,
 * arrows across every control, a page counter that tells the truth").
 *
 * Boots the built app against a local static server, seeds the same
 * 12-Pokémon roster `probe-dialog-rows.cjs` seeds, opens the register, and
 * drives it with NOTHING BUT KEYS — no clicks, no synthetic focus() — while
 * reading back computed style and the real tab order.
 *
 *   node scripts/probe-register-keys.cjs [baseUrl]
 *
 * This is a probe, not a spec, but it does assert: the three playtest
 * complaints are all things a unit suite can only half-see, because jsdom
 * has no layout (so no measured window) and no browser tab order (so "one
 * press to the footer" is a simulation there and a fact here). Exit code is
 * 1 if any check fails.
 *
 * STALE since 2026-10-12: it walks the ROW markup (.roster-list, .row-open,
 * a Set-free checkbox column), and the register is now a party strip over a
 * box of icons (doc 29 §6f). Everything it asserted has a unit-spec home in
 * team-management-dialog.component.spec.ts (one tab stop per grid, Tab to
 * the footer, absolute row numbers, paging off the edge); porting the walk
 * to the box is a follow-up, not something to run as-is.
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(
        __dirname,
        '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright',
    ),
);

const BASE = process.argv[2] || 'http://127.0.0.1:4373';

/**
 * Production builds hide behind the pre-bootstrap password gate and only
 * install `__pmdTestApi` with `?debug` — src/password-gate.ts documents both
 * openings, and this takes them rather than hand-typing a password.
 */
const GATE_HASH = 'eaa2bded32cc585d3f37c5319abe8890ad28a697ed66d5823f10536cc9c0fdb9';

const { writeSync } = require('node:fs');

/** Unbuffered: this probe is watched while it runs, and a pipe buffers
 *  console.log until exit — which makes a hang look like a silent crash. */
function say(line) {
    writeSync(1, line + '\n');
}

const checks = [];
function check(name, pass, detail) {
    checks.push({ name, pass, detail });
    say(`${pass ? '  ok ' : ' FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

/** Nothing here waits forever: a stalled CDN fetch inside page.evaluate has
 *  no timeout of its own, and a probe that hangs teaches nobody anything. */
function withTimeout(label, promise, ms) {
    return Promise.race([
        promise,
        new Promise((_, reject) =>
            setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms),
        ),
    ]);
}

async function boot(page) {
    say('booting…');
    await page.goto(BASE + '/?debug&title=0');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!window.__pmdTestApi, { timeout: 30000 });
    say('test api up');
    await page.evaluate(() => window.__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    // Exact, not /^play/i: the main menu grew a "Player Wiki" entry and a
    // prefix match then resolves to two options and throws.
    await page.getByRole('option', { name: 'Play', exact: true }).click();
    await page.waitForTimeout(2500);
    // Mark the Act 1 beats as seen, the way the e2e suite does
    // (hub-station-reach.spec.ts:121). Without this the awakening scene
    // ("Hey. Is your name…? ▶ Yes. / No.") opens a `disableClose` story
    // dialog over the register mid-walk — and answering it only advances the
    // chain, so no amount of Escape/Enter drains it.
    await page.evaluate(() => {
        window.__pmdTestApi.markStoryBeat('act1.awakening');
        window.__pmdTestApi.markStoryBeat('square.pond');
    });
    await page.waitForTimeout(500);
    say('in the hub');
}

/** The same seed the row-budget probe uses — twelve distinct species. */
async function seedRoster(page) {
    const count = await withTimeout('roster seed', page.evaluate(async () => {
        const species = [
            'Bulbasaur', 'Squirtle', 'Pikachu', 'Eevee', 'Machop', 'Geodude',
            'Zubat', 'Gastly', 'Cubone', 'Magnemite', 'Psyduck', 'Poliwag',
        ];
        for (const s of species) await window.__pmdTestApi.recruitPartner(s);
        return (await window.__pmdTestApi.getRoster()).length;
    }), 120000);
    if (count < 12) throw new Error(`roster seed only reached ${count} entries`);
    return count;
}

const HELPERS = `
window.__reg = {
    /** The REGISTER's dialog, by identity — never "the last one open".
     *  Recruiting a partner queues story beats, and a beat that opens over
     *  the register would otherwise have this probe walking somebody else's
     *  dialog and reporting it as the register's tab order. */
    pane: () => document.querySelector('cdk-dialog-container:has(.roster-list)')
        || [...document.querySelectorAll('cdk-dialog-container')]
            .find(p => p.querySelector('.panel'))
        || [...document.querySelectorAll('cdk-dialog-container')].pop()
        || null,
    /** Dialogs that are not the register — a story beat that queued up. */
    strays: () => [...document.querySelectorAll('cdk-dialog-container')]
        .filter(p => p !== window.__reg.pane()).length,
    dialogCount: () => document.querySelectorAll('cdk-dialog-container').length,
    list: () => window.__reg.pane()?.querySelector('.roster-list'),
    rows: () => [...window.__reg.list().querySelectorAll('[role="row"]')],
    /** The dialog's real tab order, the way the browser computes it. */
    tabbables() {
        const pane = window.__reg.pane();
        const sel = 'a[href], button:not([disabled]), input:not([disabled]),'
            + ' select:not([disabled]), textarea:not([disabled]), [tabindex]';
        return [...pane.querySelectorAll(sel)].filter(el => {
            if (el.tabIndex < 0) return false;
            const st = getComputedStyle(el);
            if (st.visibility === 'hidden' || st.display === 'none') return false;
            return !!el.offsetParent || st.position === 'fixed';
        });
    },
    where(el) {
        el = el || document.activeElement;
        const pane0 = window.__reg.pane();
        if (!el || !pane0) return null;
        const row = el.closest('[role="row"]');
        const cell = el.closest('[role="gridcell"]');
        const pane = document.querySelector('cdk-dialog-container');
        return {
            tag: el.tagName,
            text: (el.textContent || '').trim().slice(0, 28),
            /** On a row's one control — the thing that opens its menu. */
            rowOpen: el.classList.contains('row-open'),
            inList: !!window.__reg.list()?.contains(el),
            inFooter: !!pane.querySelector('.footer')?.contains(el),
            rowIndex: row ? row.getAttribute('aria-rowindex') : null,
            colIndex: cell ? cell.getAttribute('aria-colindex') : null,
            outline: getComputedStyle(el).outlineWidth + ' ' + getComputedStyle(el).outlineStyle,
            outlineOffset: getComputedStyle(el).outlineOffset,
        };
    },
    counter: () => window.__reg.pane()
        ?.querySelector('app-pmd-cursor-rail .counter')
        ?.textContent.trim(),
    /** Rows whose box is fully inside every clipping ancestor. */
    visibleRows() {
        const list = window.__reg.list();
        let clip = { top: -1e9, bottom: 1e9 };
        for (let n = list; n && n !== document.documentElement; n = n.parentElement) {
            const st = getComputedStyle(n);
            if (st.overflowY !== 'visible' || st.overflow === 'hidden') {
                const b = n.getBoundingClientRect();
                clip = { top: Math.max(clip.top, b.top), bottom: Math.min(clip.bottom, b.bottom) };
            }
        }
        return window.__reg.rows().filter(r => {
            const b = r.getBoundingClientRect();
            return b.top >= clip.top - 1 && b.bottom <= clip.bottom + 1;
        }).length;
    },
    /** The cheap identity of "what the dialog is showing right now". */
    state: () => JSON.stringify([
        window.__reg.counter(),
        window.__reg.rows().length,
        document.activeElement?.tagName,
        document.activeElement?.closest('[role="row"]')?.getAttribute('aria-rowindex'),
        document.activeElement?.closest('[role="gridcell"]')?.getAttribute('aria-colindex'),
    ]),
    rowHeights: () => [...new Set(
        window.__reg.rows().map(r => Math.round(r.getBoundingClientRect().height)),
    )],
    /**
     * Rows whose CONTENT does not fit the row — doc 29 §6.1's bug, which a
     * unit suite cannot see and the clip-chain check above does not catch:
     * the row is fully visible and its bottom line is eaten anyway. Counts
     * the row box and every cell in it, since a cell is a control now and
     * carries the ring clearance.
     */
    overflowing: () => window.__reg.rows().filter(r =>
        [r, ...r.querySelectorAll('[role="gridcell"], .lines')]
            .some(el => el.scrollHeight > el.clientHeight + 1),
    ).length,
};
`;

/**
 * Press a key and wait for the dialog to actually change — never for a
 * clock. An arrow that runs off the window turns a DATA page, which is a
 * round trip through RxDB; on a loaded box that took seconds, and the
 * fixed 300ms sleep this replaces read the BEFORE state and reported a
 * working feature as broken (2026-09-14).
 */
async function pressAndSettle(page, key) {
    const before = await page.evaluate(() => window.__reg.state());
    await page.keyboard.press(key);
    for (let i = 0; i < 40; i++) {
        await page.waitForTimeout(100);
        if ((await page.evaluate(() => window.__reg.state())) !== before) return;
    }
}

/**
 * Dismiss any dialog that is not the register.
 *
 * Escape alone is not enough: recruiting a partner queues a STORY beat, and
 * a story choice ("Hey. Is your name…? ▶ Yes. / No.") is `disableClose` on
 * purpose — it wants an answer. So this alternates Escape (for closable
 * chrome) with Enter (which answers the focused choice). One of these
 * stealing focus mid-walk is not a finding about the register.
 */
async function clearStrays(page, count = () => page.evaluate(() => window.__reg.strays())) {
    for (let i = 0; i < 14; i++) {
        if (!(await count())) return true;
        await page.keyboard.press(i % 2 === 0 ? 'Escape' : 'Enter');
        await page.waitForTimeout(450);
    }
    return !(await count());
}

/** Tab in from wherever focus is until it lands inside the roster grid. */
async function focusIntoList(page) {
    for (let i = 0; i < 40; i++) {
        if (await page.evaluate(() => (window.__reg.where() || {}).inList)) return true;
        await page.keyboard.press('Tab');
        await page.waitForTimeout(60);
    }
    return false;
}

/**
 * One keyboard-only walk of the register, reported rather than asserted, so
 * the caller can throw the attempt away if a story beat interrupted it.
 */
async function keyboardPass(page, window0) {
    const out = [];
    const add = (name, ok, detail) => out.push({ name, pass: ok, detail });
    const strays = () => page.evaluate(() => window.__reg.strays());

    const entered = await focusIntoList(page);
    const at0 = await page.evaluate(() => window.__reg.where());
    add('a Tab walk reaches the list', entered, JSON.stringify(at0));

    add(
        'the list is ONE tab stop',
        (await page.evaluate(
            () => window.__reg.tabbables().filter(el => window.__reg.list().contains(el)).length,
        )) === 1,
    );

    // Both numbers come back divided by the pane zoom, so assert the SHAPE
    // (a real ring, painted inside the border box) rather than "2px/-3px".
    add(
        'the focus ring is drawn INSIDE the cell (#64: inset, so no ancestor clips it)',
        !!at0 &&
            parseFloat(at0.outline) > 0 &&
            at0.outline.endsWith('solid') &&
            parseFloat(at0.outlineOffset) < 0,
        `${at0 && at0.outline} @ ${at0 && at0.outlineOffset}`,
    );

    // Right across the row, THROUGH the checkbox. Two columns now — the
    // Set-free checkbox and the row itself — where this used to walk seven,
    // five of them action buttons (owner, 2026-09-21). With colWrap="loop"
    // the walk cycles, so what is asserted is that BOTH columns are reached
    // and neither swallows the key.
    const across = [];
    for (let i = 0; i < 4; i++) {
        across.push(await page.evaluate(() => window.__reg.where()));
        await pressAndSettle(page, 'ArrowRight');
    }
    across.push(await page.evaluate(() => window.__reg.where()));
    const cols = across.map(a => a && a.colIndex);
    add(
        'ArrowRight walks every column of the row, checkbox included',
        new Set(cols.filter(Boolean)).size === 2,
        `columns visited: ${cols.join(' → ')}`,
    );
    add(
        'the walk passes through the checkbox rather than stopping at it',
        across.some(a => a && a.tag === 'INPUT'),
    );
    add(
        'the other column is the row itself, not an action button',
        across.some(a => a && a.rowOpen),
        JSON.stringify(across.map(a => a && a.text)),
    );
    if (await strays()) return { checks: out, interrupted: true };

    // Back to column 1 and walk down the whole page, then off the end.
    await pressAndSettle(page, 'Home');
    const seen = [(await page.evaluate(() => window.__reg.where()) || {}).rowIndex];
    for (let i = 0; i < window0.rendered + 1; i++) {
        await pressAndSettle(page, 'ArrowDown');
        seen.push((await page.evaluate(() => window.__reg.where()) || {}).rowIndex);
    }
    const runoff = await page.evaluate(() => ({
        counter: window.__reg.counter(),
        where: window.__reg.where(),
    }));
    if (await strays()) return { checks: out, interrupted: true };
    add(
        'running off the bottom turns the page instead of stopping',
        runoff.counter !== window0.counter,
        `${window0.counter} → ${runoff.counter}`,
    );
    add(
        'the cursor keeps travelling — it lands in the list, not in limbo',
        !!runoff.where && runoff.where.inList,
        JSON.stringify(runoff.where),
    );
    add(
        'aria-rowindex keeps counting against the whole roster across the turn',
        Number(runoff.where && runoff.where.rowIndex) > window0.rendered,
        `rowindex=${runoff.where && runoff.where.rowIndex}, visited=${seen.join(',')}`,
    );

    // THE tab-stop complaint: one press from a row to the footer, and back.
    const onRow = await page.evaluate(() => window.__reg.where());
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
    const afterTab = await page.evaluate(() => window.__reg.where());
    if (await strays()) return { checks: out, interrupted: true };
    add(
        'ONE Tab from a row reaches the footer',
        !!afterTab && afterTab.inFooter && !afterTab.inList,
        JSON.stringify(afterTab),
    );

    await page.keyboard.press('Shift+Tab');
    await page.waitForTimeout(150);
    const back = await page.evaluate(() => window.__reg.where());
    if (await strays()) return { checks: out, interrupted: true };
    add(
        'Shift+Tab returns to the row that had the cursor',
        !!back && back.inList && back.rowIndex === (onRow && onRow.rowIndex),
        `${back && back.rowIndex} vs ${onRow && onRow.rowIndex}`,
    );

    // The row's actions are a MENU now (owner, 2026-09-21): the five inline
    // buttons left the row, so the walk across a row is two columns and the
    // way into Info is Enter on the row, then Enter on the first menu item.
    let onRowButton = await page.evaluate(() => window.__reg.where());
    for (let i = 0; i < 3 && !(onRowButton && onRowButton.rowOpen); i++) {
        await pressAndSettle(page, 'ArrowRight');
        onRowButton = await page.evaluate(() => window.__reg.where());
    }
    if (await strays()) return { checks: out, interrupted: true };
    add('reached the row control by keys', !!onRowButton && onRowButton.rowOpen,
        JSON.stringify(onRowButton));
    if (!onRowButton || !onRowButton.rowOpen) return { checks: out, interrupted: false };

    await page.keyboard.press('Enter');
    await page.waitForSelector('.pmd-row-menu:not([hidden]) [role="menuitem"]', {
        timeout: 10000,
    });
    await page.waitForTimeout(200);
    const menu = await page.evaluate(() => {
        const panel = document.querySelector('.pmd-row-menu:not([hidden])');
        const items = [...panel.querySelectorAll('[role="menuitem"]')];
        return {
            role: panel.getAttribute('role'),
            count: items.length,
            firstFocused: document.activeElement === items[0],
            // A later popover is the ONLY thing that paints above the
            // dialog's own popover — z-index cannot get there.
            topLayer: panel.closest('[popover]') !== null,
        };
    });
    add(
        'Enter on a row opens its action menu, in the top layer, first item focused',
        menu.role === 'menu' && menu.count === 5 && menu.firstFocused && menu.topLayer,
        JSON.stringify(menu),
    );

    await page.keyboard.press('Enter');
    await page.waitForSelector('cdk-dialog-container .panel', { timeout: 10000 });
    await page.waitForTimeout(300);
    add(
        'Info opens a sub-panel over the list, not an expander inside the row',
        await page.evaluate(
            () => !!window.__reg.pane().querySelector('.panel') && !window.__reg.list(),
        ),
    );

    // Tab to Back by NAME: the footer's Close is two stops away, and Enter on
    // it ends the probe instead of the panel.
    let onBack = false;
    for (let i = 0; i < 8 && !onBack; i++) {
        await page.keyboard.press('Tab');
        await page.waitForTimeout(80);
        onBack = await page.evaluate(
            () => !!document.activeElement && document.activeElement.classList.contains('back'),
        );
    }
    add('Back is reachable from the panel by Tab alone', onBack);
    if (!onBack) return { checks: out, interrupted: await strays() };

    await page.keyboard.press('Enter');
    await page.waitForSelector('cdk-dialog-container .roster-list', { timeout: 10000 });
    await page.waitForTimeout(400);
    const returned = await page.evaluate(() => window.__reg.where());
    if (await strays()) return { checks: out, interrupted: true };
    add(
        'Back returns focus to the row the menu was opened from',
        !!returned && returned.rowOpen,
        JSON.stringify(returned),
    );

    return { checks: out, interrupted: false };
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
    const seeded = await seedRoster(page);
    say(`seeded roster: ${seeded} entries\n`);

    // Recruiting twelve partners queues story beats. DRAIN them — and drain
    // means "until nothing new arrives", not "press Escape a few times": the
    // beats fire on their own schedule and one that shows up mid-walk would
    // otherwise be reported as the register losing focus.
    const anyDialog = () =>
        page.evaluate(() => document.querySelectorAll('cdk-dialog-container').length);
    let quiet = 0;
    for (let i = 0; i < 30 && quiet < 4; i++) {
        if (await anyDialog()) {
            quiet = 0;
            await page.keyboard.press(i % 2 === 0 ? 'Escape' : 'Enter');
        } else {
            quiet++;
        }
        await page.waitForTimeout(500);
    }
    const strays = await anyDialog();
    check('the hub is clear before the register opens', strays === 0, `${strays} open`);

    await page.evaluate(s => window.__pmdTestApi.openHubStation(s), 'team');
    await page.waitForSelector('.roster-list [role="row"]', { timeout: 15000 });
    // Wait for the WINDOW to settle, and never on a fixed sleep. The first
    // paint is the 50-row data page; the measurement re-pages it to what
    // fits, and that round trip goes through RxDB — on a loaded box it took
    // seconds, and a probe that slept 300ms read the BEFORE state and
    // reported the feature broken. Measured 2026-09-14; this is the only
    // reason that run was red.
    await page.waitForFunction(
        () => {
            const c = document.querySelector('app-pmd-cursor-rail .counter');
            return !!c && /\/\s*[2-9]/.test(c.textContent || '');
        },
        { timeout: 30000 },
    );
    await page.waitForTimeout(400);
    await page.addScriptTag({ content: HELPERS });
    check(
        'the register is the only dialog open',
        await page.evaluate(() => window.__reg.dialogCount()) === 1,
    );

    // ── the window, and the counter that describes it ──
    const window0 = await page.evaluate(() => ({
        rendered: window.__reg.rows().length,
        empty: !!window.__reg.list().querySelector('.member.empty'),
        visible: window.__reg.visibleRows(),
        counter: window.__reg.counter(),
        rowcount: window.__reg.list().getAttribute('aria-rowcount'),
        heights: window.__reg.rowHeights(),
        overflowing: window.__reg.overflowing(),
        scrollable:
            window.__reg.list().scrollHeight > window.__reg.list().clientHeight + 1,
        bodyOverflow: getComputedStyle(
            window.__reg.pane().querySelector('.frame-body'),
        ).overflowY,
    }));
    say('window: ' + JSON.stringify(window0));

    const pages = Number((window0.counter || '').split('/')[1]);
    check('the list rendered real rows, not the empty placeholder', !window0.empty);
    check(
        'the counter describes the WINDOW, not a 50-row data page',
        window0.counter !== 'Page 1 / 1' && pages > 1,
        `counter=${window0.counter} for ${seeded} entries`,
    );
    check(
        'every rendered row is actually visible (nothing clipped away)',
        window0.rendered === window0.visible && window0.rendered > 0,
        `${window0.visible}/${window0.rendered} visible`,
    );
    check(
        'rows are pixel-uniform, which is what lets one stride speak for all',
        window0.heights.length === 1,
        `heights=${JSON.stringify(window0.heights)}`,
    );
    check(
        'no row clips its own content (doc 29 §6.1 — uniform by arithmetic)',
        window0.overflowing === 0,
        `${window0.overflowing} of ${window0.rendered} rows overflow`,
    );
    check('nothing in the list scrolls', !window0.scrollable);
    check(
        'the frame body is pinned shut (scroll="none")',
        window0.bodyOverflow === 'hidden',
        window0.bodyOverflow,
    );
    check(
        'aria-rowcount is the WHOLE roster',
        window0.rowcount === String(seeded),
        `aria-rowcount=${window0.rowcount}`,
    );

    // ── keys only from here on ──
    //
    // Retried as a BLOCK, not asserted once. Recruiting a partner queues
    // story beats that keep arriving for a while, and a `disableClose` story
    // choice that opens over the register mid-walk steals focus — which is a
    // fact about the seeding, not about the register. So the keyboard pass
    // records whether a stray interrupted it, and the first uninterrupted
    // attempt is the one that counts.
    let pass = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
        await clearStrays(page);
        pass = await keyboardPass(page, window0);
        if (!pass.interrupted) break;
        say(`  (attempt ${attempt} interrupted by a story beat — retrying)`);
    }
    if (pass.interrupted) {
        say('  NOTE: every attempt was interrupted by a queued story beat;');
        say('        the results below are from the last one.');
    }
    for (const c of pass.checks) check(c.name, c.pass, c.detail);

    await browser.close();

    const failed = checks.filter(c => !c.pass);
    say(`\n${checks.length - failed.length}/${checks.length} checks passed`);
    if (failed.length) process.exitCode = 1;
}

run().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
