/**
 * Dialog row-budget probe (job 524 — "dialog chrome eats the content").
 *
 * Boots the built app against a local static server, opens the dialogs the
 * ticket names, and MEASURES how many list rows are actually visible inside
 * the clip chain (frame body / scroller / cursor-list window) at each
 * supported viewport. Run before and after a layout change and diff.
 *
 *   node scripts/probe-dialog-rows.cjs [baseUrl]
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

const VIEWPORTS = [
    { label: 'desktop 1920x1080', width: 1920, height: 1080 },
    { label: 'landscape phone 844x390', width: 844, height: 390 },
    { label: 'portrait phone 390x844', width: 390, height: 844 },
];

/** In-page helpers, injected as a string. */
const HELPERS = `
window.__probe = {
    /** Intersect every clipping ancestor's rect — what the player can see. */
    clipRect(el) {
        let r = { top: -1e9, bottom: 1e9 };
        for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
            const st = getComputedStyle(n);
            if (st.overflowY !== 'visible' || st.overflow === 'hidden') {
                const b = n.getBoundingClientRect();
                r = { top: Math.max(r.top, b.top), bottom: Math.min(r.bottom, b.bottom) };
            }
        }
        return r;
    },
    rows(listSel) {
        const list = document.querySelector(listSel);
        if (!list) return { missing: listSel };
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
    frame() {
        const f = document.querySelector('app-pmd-dialog-frame');
        if (!f) return null;
        const px = n => Math.round(n);
        const box = el => (el ? px(el.getBoundingClientRect().height) : 0);
        const head = f.querySelector('.frame-head');
        const body = f.querySelector('.frame-body');
        const foot = f.querySelector('.frame-foot');
        // Pre-change frames have no wrappers: sum the direct children that
        // are neither the body nor inside it.
        let headH = box(head), footH = box(foot);
        if (!head && !foot) {
            headH = 0; footH = 0;
            let seenBody = false;
            for (const c of f.children) {
                if (c.classList.contains('frame-body')) { seenBody = true; continue; }
                if (seenBody) footH += box(c); else headH += box(c);
            }
        }
        return {
            frameH: box(f),
            headH,
            bodyH: box(body),
            footH,
            clippedChrome: [head, foot].filter(Boolean)
                .filter(el => el.scrollHeight > el.clientHeight + 1).length,
        };
    },
};
`;

/**
 * Production builds hide behind the pre-bootstrap password gate and only
 * install `__pmdTestApi` with `?debug` — src/password-gate.ts documents both
 * openings, and this takes them rather than hand-typing a password.
 */
const GATE_HASH = 'eaa2bded32cc585d3f37c5319abe8890ad28a697ed66d5823f10536cc9c0fdb9';

async function boot(page) {
    await page.goto(BASE + '/?debug&title=0');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!window.__pmdTestApi, { timeout: 30000 });
    await page.evaluate(() => window.__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play/i }).click();
    await page.waitForTimeout(2500);
}

/**
 * A fresh profile has an empty bag AND an empty vault, so every list
 * measures its `@empty` row and nothing else. Seed real rows first: 12
 * distinct items into the bag, then deposit 8 of them by clicking (the
 * bag→vault move is not on the test API).
 */
async function seedItems(page) {
    await page.evaluate(async () => {
        const ids = [
            'oran_berry', 'apple_red', 'max_elixir', 'reviver_seed', 'blast_seed',
            'sleep_seed', 'stun_seed', 'heal_seed', 'sitrus_berry', 'cheri_berry',
            'chesto_berry', 'big_apple',
        ];
        for (const id of ids) await window.__pmdTestApi.addToBag(id, 1);
    });
    await page.evaluate(s => window.__pmdTestApi.openHubStation(s), 'storage');
    await page.waitForSelector('app-pmd-dialog-frame', { timeout: 15000 });
    // The dialog's refresh() is async (RxDB), so the frame renders before
    // the rows do and a bare .count() on an unresolved locator reads 0.
    await page.waitForSelector('.rows.bag .action', { timeout: 15000 });
    // nth(i), not first(): a bag row whose stack hits 0 stays rendered, so
    // clicking "first" eight times deposits one item and then fails seven
    // times against the same emptied row.
    for (let i = 0; i < 8; i++) {
        const btn = page.locator('.rows.bag .action').nth(i);
        if (!(await btn.count())) break;
        await btn.click();
        await page.waitForTimeout(150);
    }
    await closeDialog(page);
}

/**
 * The team/register board measures its own list, and a two-Pokémon starter
 * roster cannot tell "the list is short" from "the list has nowhere to go".
 * `recruitPartner` is the only roster-add on the test API; it re-points
 * profile.partnerRosterId each time, which is fine here — every call still
 * appends a roster row, which is all this needs.
 */
async function seedRoster(page) {
    const count = await page.evaluate(async () => {
        const species = [
            'Bulbasaur', 'Squirtle', 'Pikachu', 'Eevee', 'Machop', 'Geodude',
            'Zubat', 'Gastly', 'Cubone', 'Magnemite', 'Psyduck', 'Poliwag',
        ];
        for (const s of species) await window.__pmdTestApi.recruitPartner(s);
        return (await window.__pmdTestApi.getRoster()).length;
    });
    if (count < 12) throw new Error(`roster seed only reached ${count} entries`);
}

async function closeDialog(page) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
}

/**
 * `waitFor` is not optional politeness. Every one of these dialogs fills
 * its list from an async RxDB read, so the frame is on screen — and its
 * `@empty` row rendered — a beat before the rows are. Measuring on a
 * timeout alone reports "1 row, 29px" for a twelve-entry roster, and does
 * it on some viewports and not others depending on how the machine felt.
 */
async function measureStation(page, station, lists, waitFor) {
    await page.evaluate(s => window.__pmdTestApi.openHubStation(s), station);
    await page.waitForSelector('app-pmd-dialog-frame', { timeout: 15000 });
    if (waitFor) await page.waitForSelector(waitFor, { timeout: 15000 });
    await page.waitForTimeout(600);
    const out = await page.evaluate(
        ({ lists }) => ({
            frame: window.__probe.frame(),
            lists: Object.fromEntries(lists.map(([k, sel]) => [k, window.__probe.rows(sel)])),
        }),
        { lists },
    );
    await closeDialog(page);
    return out;
}

async function measureDungeonGate(page) {
    // The gate has no test-api opener: walk up to it the way the e2e suite
    // does — press Enter until the list renders.
    const deadline = Date.now() + 40000;
    while (Date.now() < deadline) {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(700);
        if (await page.locator('.dungeon-list').count()) break;
    }
    if (!(await page.locator('.dungeon-list').count())) return { error: 'gate never opened' };
    const out = await page.evaluate(() => ({
        frame: window.__probe.frame(),
        lists: { dungeons: window.__probe.rows('.dungeon-list') },
        // The pit and the raid are ROWS of that list now (job 607), so
        // `dungeons.visible` counts them. This is how many of the visible
        // rows are GATES — the number the ticket is about — and it counts
        // only specials that are themselves inside the clip, so a special
        // half off the bottom is not subtracted from a row nobody sees.
        gateRowsVisible: (() => {
            const list = document.querySelector('.dungeon-list');
            if (!list) return 0;
            const clip = window.__probe.clipRect(list);
            let gates = 0;
            for (const li of list.children) {
                const b = li.getBoundingClientRect();
                if (b.top < clip.top - 1 || b.bottom > clip.bottom + 1) continue;
                if (!li.querySelector('.special-row')) gates++;
            }
            return gates;
        })(),
        pinned: ['.pit-row', '.raid-row'].map(
            s => Math.round(document.querySelector(s)?.getBoundingClientRect().height ?? 0),
        ),
        rail: Math.round(
            document.querySelector('app-pmd-cursor-rail')?.getBoundingClientRect().height ?? 0,
        ),
    }));
    await closeDialog(page);
    return out;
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
            await seedItems(page);
            const res = {};
            res.storage = await measureStation(page, 'storage', [
                ['bag', '.rows.bag'],
                ['vault', '.rows.vault'],
            ]);
            res.shop = await measureStation(page, 'shop', [['stock', 'ul.rows']]);
            await seedRoster(page);
            res.team = await measureStation(
                page,
                'team',
                [['roster', '.roster-list']],
                '.roster-list .member:not(.empty)',
            );
            res.gate = await measureDungeonGate(page);
            // …and again with the pit and the weekly raid open, which pins
            // two more rows above the list. Both unlock on the first clear,
            // so this is what the gate looks like for everyone past
            // Tiny Woods.
            await page.evaluate(() => window.__pmdTestApi.clearDungeonsThrough(1));
            res.gateUnlocked = await measureDungeonGate(page);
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
