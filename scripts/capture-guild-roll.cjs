/**
 * The Guild Roll's previews (docs/reference/guild-roll/README.md): the
 * "Registered Guilds" list with one guild, three guilds and a full page, on a
 * phone upright (360x780), the same phone sideways and a desktop (1920x1080),
 * at the normal and the largest UI size.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-trade-post.cjs` does:
 * the last-known-user hint, an `/api/auth/current-user` stub, the two guild
 * routes the roll reads (each body parsed through its
 * `@singularity/pmd-contracts` schema first) and a 503 for every other `/api`
 * path. The dialog is opened through the hall's own station handler. Every
 * guild name is made up.
 *
 * `--layout` says what is on screen, and is the shots' file name prefix:
 *
 * - `today`: whatever the served build draws, on a build from before the
 *   grid (commit 37e64e8b9);
 * - `grid`: the same, on a build that has the grid;
 * - `rows`: the alternative that was only ever a preview, one-line rows in
 *   two columns, drawn over a grid build by the stylesheet below.
 *
 * Each shot is the screen a player sees with the list's heading scrolled to
 * the top. `measures-<layout>.json` holds what the sheets' captions say (the
 * list's height in CSS px and how many guilds are wholly on screen).
 * `--sheets` launches no game: it lays the shots of all three layouts out,
 * one contact sheet per screen and UI size.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-roll.cjs --layout grid --shots <dir>
 *   node scripts/capture-guild-roll.cjs --layout rows --shots <dir>
 *   node scripts/capture-guild-roll.cjs --sheets --shots <dir>
 *
 * Options: --base <url> (default http://localhost:4201), --shots <dir> (the
 * single shots, not committed), --out <dir> (the sheets, default
 * docs/reference/guild-roll). Not a spec: nothing is asserted.
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const APP = path.resolve(__dirname, '..');
const EN = require(path.resolve(APP, 'public/i18n/en.json')).story.guild_roll;

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
}

const BASE = option('base', 'http://localhost:4201');
const SHOTS = path.resolve(APP, option('shots', 'node_modules/.cache/guild-roll-shots'));
const OUT = path.resolve(APP, option('out', 'docs/reference/guild-roll'));
const LAYOUT = option('layout', 'grid');

const PHONE = { isMobile: true, hasTouch: true };
const CONTEXTS = [
    { touch: PHONE, screens: [{ tag: 'phone-upright', width: 360, height: 780 }, { tag: 'phone-sideways', width: 780, height: 360 }] },
    { touch: {}, screens: [{ tag: 'desktop', width: 1920, height: 1080 }] },
];
const SCALES = [{ tag: 'normal', value: 1 }, { tag: 'largest', value: 2 }];
const COUNTS = [1, 3, 8];

// ─── the fixture: made-up guilds, the longest name first ───

const guild = (id, name, tag, memberCount, openToNewPlayers, shape, symbol, primary, secondary) => ({
    id, name, tag, memberCount, openToNewPlayers, emblem: { shape, symbol, primary, secondary }, foundedAt: '2026-12-01T00:00:00.000Z',
});
const GUILDS = [
    guild(1, 'Wandering Moonlight Crew', 'WMCW', 30, true, 'shield', 'moon', 'navy', 'gold'),
    guild(2, 'Tiny Pebbles', 'TP', 4, true, 'circle', 'gem', 'meadow', 'ivory'),
    guild(3, 'Berry Patrol', 'BRRY', 17, false, 'hexagon', 'leaf', 'crimson', 'gold'),
    guild(4, 'Oak & Ember', 'OAK', 1, true, 'crest', 'flame', 'navy', 'amber'),
    guild(5, 'Skyline Couriers', 'SKY', 22, false, 'pennant', 'wing', 'teal', 'ivory'),
    guild(6, 'The Quiet Lanterns', 'TQL', 9, true, 'lantern', 'star', 'violet', 'gold'),
    guild(7, 'Puddle Jumpers', 'PJ', 12, false, 'diamond', 'drop', 'sky', 'ivory'),
    guild(8, 'Northern Compass Society', 'NCS', 28, false, 'star', 'compass', 'crimson', 'ivory'),
];

const ME = 1;
const MINE = { membership: null, invites: [], applications: [], rejoinAvailableAt: null };

/** The reply to one GET, or null for the 503 every other path gets. */
function answer(method, pathname, count) {
    const C = require('@singularity/pmd-contracts');
    if (pathname === '/auth/current-user') return { id: ME, email: 'me@example.test' };
    if (method !== 'GET') return null;
    if (pathname === '/pmd/guilds/mine') return C.MyGuildResponseSchema.parse(MINE);
    if (pathname === '/pmd/guilds') return C.GuildRollPageSchema.parse({ items: GUILDS.slice(0, count), nextCursor: count === 8 ? 'next' : null, hasMore: count === 8 });
    return null;
}

// ─── the alternative: one-line rows in two columns ───

const ROWS_CSS = `
    app-guild-roll-dialog ul.roll { grid-template-columns: repeat(auto-fill, minmax(min(100%, max(110px, 34%)), 1fr)); gap: 4px; }
    app-guild-roll-dialog ul.roll .roll-row { flex-direction: row; min-height: calc(44 * var(--ui-real-px)); gap: 6px; text-align: start; }
    app-guild-roll-dialog ul.roll .tile-emblem { flex: none; font-size: 24px; }
    app-guild-roll-dialog ul.roll .roll-name { display: block; flex: 1 1 0; min-width: 0; white-space: nowrap; text-overflow: ellipsis; }
    app-guild-roll-dialog ul.roll :is(.roll-meta, .roll-open) { flex: none; font-size: 0; }
    app-guild-roll-dialog ul.roll .roll-meta::before { content: attr(data-count); font-size: max(var(--ui-text-floor, 0px), 12px); }
    app-guild-roll-dialog ul.roll .roll-open::before { content: '★'; font-size: 13px; }
`.replace(/;/g, ' !important;');

/** What the stylesheet cannot say: the short count, and the star's key under the list (the shipped words). */
function drawRows(open) {
    const list = document.querySelector('app-guild-roll-dialog ul.roll');
    for (const meta of list.querySelectorAll('.roll-meta')) meta.dataset.count = meta.textContent.trim().split(' ')[0];
    const key = document.createElement('p');
    key.textContent = `★ ${open}`;
    key.style.cssText = 'margin: 0; font-size: max(var(--ui-text-floor, 0px), 12px); line-height: 1.35; color: var(--pmd-ok)';
    list.after(key);
}

// ─── the walk ───

async function settle(page) {
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
    await page.waitForFunction(() => !document.querySelector('app-pmd-dialog-frame[data-settling]'), undefined, { timeout: 15_000 });
}

/** Scroll the list's heading under the title, and measure what is then on screen. */
function frameList() {
    const list = document.querySelector('app-guild-roll-dialog ul.roll');
    const heading = list.previousElementSibling;
    let scroller = list.parentElement;
    while (scroller && !(scroller.scrollHeight - scroller.clientHeight > 1 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    if (scroller) {
        const title = document.querySelector('app-guild-roll-dialog h2.title').getBoundingClientRect();
        const box = scroller.getBoundingClientRect();
        const top = scroller.contains(document.querySelector('app-guild-roll-dialog h2.title')) ? title.bottom : box.top;
        const zoom = box.height / scroller.offsetHeight;
        scroller.scrollTop += (heading.getBoundingClientRect().top - top) / zoom - 4;
    }
    const view = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    const rows = [...list.querySelectorAll('.roll-row')].map(row => row.getBoundingClientRect());
    const box = list.getBoundingClientRect();
    const name = [...list.querySelectorAll('.roll-name')];
    return {
        listHeight: Math.round(box.height),
        listWidth: Math.round(box.width),
        row: { width: Math.round(rows[0].width), height: Math.round(rows[0].height) },
        rowHeights: [...new Set(rows.map(row => Math.round(row.height)))],
        columns: new Set(rows.map(row => Math.round(row.left))).size,
        whole: rows.filter(row => row.top >= view.top - 1 && row.bottom <= Math.min(view.bottom, innerHeight) + 1).length,
        clipped: name.filter(el => el.scrollHeight - el.clientHeight > 1 || el.scrollWidth - el.clientWidth > 1).length,
        overflowX: list.scrollWidth - list.clientWidth,
    };
}

async function capture() {
    fs.mkdirSync(SHOTS, { recursive: true });
    const auto = require('@singularity/pmd-capture/automation');
    const browser = await chromium.launch();
    const measures = {};
    try {
        await Promise.all(CONTEXTS.map(async ({ touch, screens }) => {
            const state = { count: 1 };
            const context = await browser.newContext({ baseURL: BASE, viewport: screens[0], deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC', ...touch });
            await context.addInitScript(id => localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id })), ME);
            await context.route('**/api/**', route => {
                const request = route.request();
                const pathname = new URL(request.url()).pathname.replace(/^.*?\/api(?=\/)/, '');
                const body = answer(request.method(), pathname, state.count);
                return route.fulfill({ status: body ? 200 : 503, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
            });
            const page = await context.newPage();
            page.on('pageerror', error => console.log('pageerror', error.message));
            await auto.bootToHub(page, { beats: [...auto.HUB_ENTRY_BEATS, 'act1.lugia', 'act1.alakazam-sighting'] });
            await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
            await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('stairs'));
            await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'GuildHallScene', undefined, { timeout: 30_000 });
            await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
            // The pointer rests where Play was clicked, which would hover a tile.
            await page.mouse.move(0, 0);
            if (LAYOUT === 'rows') await page.addStyleTag({ content: ROWS_CSS });
            for (const screen of screens) {
                await page.setViewportSize({ width: screen.width, height: screen.height });
                for (const scale of SCALES) {
                    await page.evaluate(value => window.__pmdTestApi.uiScale(value), scale.value);
                    for (const count of COUNTS) {
                        state.count = count;
                        await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('guildRoll'));
                        const dialog = page.getByRole('dialog', { name: EN.title });
                        await dialog.locator('ul.roll .roll-row').nth(count - 1).waitFor({ timeout: 30_000 });
                        if (LAYOUT === 'rows') await page.evaluate(drawRows, EN['open-to-new']);
                        await settle(page);
                        const key = `${screen.tag}-${scale.tag}-${count}`;
                        measures[key] = await page.evaluate(frameList);
                        await page.screenshot({ path: path.join(SHOTS, `${LAYOUT}-${key}.png`) });
                        console.log(LAYOUT, key, JSON.stringify(measures[key]));
                        await page.keyboard.press('Escape');
                        await dialog.waitFor({ state: 'detached', timeout: 15_000 });
                    }
                }
            }
            await context.close();
        }));
    } finally {
        await browser.close();
    }
    fs.writeFileSync(path.join(SHOTS, `measures-${LAYOUT}.json`), JSON.stringify(measures, null, 2));
}

// ─── the contact sheets ───

const LAYOUTS = [
    { tag: 'today', title: 'Today' },
    { tag: 'grid', title: 'A. Grid of tiles' },
    { tag: 'rows', title: 'B. One-line rows, two columns' },
];
/** How wide one shot is drawn on its sheet: the phones at 1:1, the desktop at a little under half. */
const CELL_WIDTH = { 'phone-upright': 360, 'phone-sideways': 780, desktop: 900 };

/** One sheet per screen and UI size: a column per layout, a row per number of guilds. */
async function sheets() {
    fs.mkdirSync(OUT, { recursive: true });
    const measures = Object.fromEntries(LAYOUTS.map(({ tag }) => [tag, JSON.parse(fs.readFileSync(path.join(SHOTS, `measures-${tag}.json`), 'utf8'))]));
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        for (const screen of CONTEXTS.flatMap(context => context.screens)) {
            for (const scale of SCALES) {
                const width = CELL_WIDTH[screen.tag];
                const cells = COUNTS.flatMap(count => LAYOUTS.map(({ tag, title }) => {
                    const key = `${screen.tag}-${scale.tag}-${count}`;
                    const { listHeight, whole } = measures[tag][key];
                    const image = fs.readFileSync(path.join(SHOTS, `${tag}-${key}.png`)).toString('base64');
                    return `<figure><figcaption><b>${title}</b><br>${count} ${count === 1 ? 'guild' : 'guilds'}: list ${listHeight} px tall, ${whole} whole on screen</figcaption><img src="data:image/png;base64,${image}"></figure>`;
                }));
                await page.setViewportSize({ width: 3 * width + 64, height: 600 });
                await page.setContent(`<style>
                    body { margin: 0; padding: 16px; background: #fff; color: #111; font: 15px/1.35 'DejaVu Sans', sans-serif }
                    h1 { margin: 0 0 12px; font-size: 20px }
                    main { display: grid; grid-template-columns: repeat(3, ${width}px); gap: 16px }
                    figure { margin: 0 } figcaption { min-height: 62px } img { display: block; width: 100% }
                </style><h1>${screen.tag.replace('-', ' ')}, ${screen.width}×${screen.height}, ${scale.tag} UI size</h1><main>${cells.join('')}</main>`);
                const file = path.join(OUT, `${screen.tag}-${scale.tag}.png`);
                await page.screenshot({ path: file, fullPage: true });
                console.log(path.relative(APP, file));
            }
        }
    } finally {
        await browser.close();
    }
}

(process.argv.includes('--sheets') ? sheets() : capture()).catch(error => {
    console.error(error);
    process.exit(1);
});
