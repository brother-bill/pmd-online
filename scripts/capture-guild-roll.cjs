/**
 * The shipped Guild Roll's pictures (docs/design/previews/guild-roll/): the
 * "Registered Guilds" grid and the page rail in the footer, with one guild,
 * three guilds and a full page, on a phone upright (360x780), the same phone
 * sideways and a desktop (1920x1080), at the normal and the largest UI size.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-trade-post.cjs` does:
 * the last-known-user hint, an `/api/auth/current-user` stub, the two guild
 * routes the roll reads (each body parsed through its
 * `@singularity/pmd-contracts` schema first) and a 503 for every other `/api`
 * path. The dialog is opened through the hall's own station handler. Every
 * guild name is made up.
 *
 * It prints what it measured of each: the columns, the heights the member
 * counts stand at in each row, where the page rail is, and whether the dialog
 * scrolls. Then it lays the shots out, one sheet per screen and UI size.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-roll.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --shots <dir> (the
 * single shots, not committed), --out <dir> (the sheets). Not a spec: nothing
 * is asserted.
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
const OUT = path.resolve(APP, option('out', 'docs/design/previews/guild-roll'));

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

// ─── the walk ───

async function settle(page) {
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
    await page.waitForFunction(() => !document.querySelector('app-pmd-dialog-frame[data-settling]'), undefined, { timeout: 15_000 });
}

/** What the layout came out as, from the top of the dialog. */
function measure() {
    const round = Math.round;
    const dialog = document.querySelector('app-guild-roll-dialog');
    const tiles = [...dialog.querySelectorAll('.roll-row')];
    const top = (tile, part) => round(tile.querySelector(part).getBoundingClientRect().top - tile.getBoundingClientRect().top);
    const rail = dialog.querySelector('.frame-foot app-pmd-cursor-rail');
    const arrows = rail ? [...rail.querySelectorAll('.chev')].map(arrow => arrow.getBoundingClientRect()) : [];
    const scrollers = [...dialog.querySelectorAll('.frame-column, .frame-body')].filter(
        el => el.scrollHeight - el.clientHeight > 1 && /auto|scroll/.test(getComputedStyle(el).overflowY),
    );
    return {
        columns: new Set(tiles.map(tile => round(tile.getBoundingClientRect().left))).size,
        heights: [...new Set(tiles.map(tile => round(tile.getBoundingClientRect().height)))],
        membersAt: [...new Set(tiles.map(tile => top(tile, '.roll-meta')))],
        openAt: [...new Set(tiles.filter(tile => tile.querySelector('.roll-open')).map(tile => top(tile, '.roll-open')))],
        arrow: arrows[0] ? [round(arrows[0].width), round(arrows[0].height)] : null,
        arrowsLevel: arrows.length < 2 || arrows[0].top === arrows[1].top,
        railBottomGap: rail ? round(innerHeight - rail.getBoundingClientRect().bottom) : null,
        scrolls: scrollers.length > 0,
    };
}

async function capture() {
    fs.mkdirSync(SHOTS, { recursive: true });
    const auto = require('@singularity/pmd-capture/automation');
    const browser = await chromium.launch();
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
            for (const screen of screens) {
                await page.setViewportSize({ width: screen.width, height: screen.height });
                for (const scale of SCALES) {
                    await page.evaluate(value => window.__pmdTestApi.uiScale(value), scale.value);
                    for (const count of COUNTS) {
                        state.count = count;
                        await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('guildRoll'));
                        const dialog = page.getByRole('dialog', { name: EN.title });
                        await dialog.locator('ul.roll .roll-row').nth(count - 1).waitFor({ timeout: 30_000 });
                        await settle(page);
                        const key = `${screen.tag}-${scale.tag}-${count}`;
                        if (count === 8) {
                            // Page 2, scrolled to its end: both arrows, and the rail wherever the footer is.
                            await dialog.locator('app-pmd-cursor-rail .chev').nth(1).click();
                            await page.waitForFunction(() => !document.querySelector('app-guild-roll-dialog .chev:disabled'));
                            await page.evaluate(() => document.querySelectorAll('app-guild-roll-dialog :is(.frame-column, .frame-body)').forEach(el => el.scrollTo(0, el.scrollHeight)));
                            await page.mouse.move(0, 0);
                            await settle(page);
                        }
                        console.log(key, JSON.stringify(await page.evaluate(measure)));
                        await page.screenshot({ path: path.join(SHOTS, `${key}.png`) });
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
}

// ─── the contact sheets ───

/** How wide one shot is drawn on its sheet: the phones at 1:1, the desktop at a little under half. */
const CELL_WIDTH = { 'phone-upright': 360, 'phone-sideways': 780, desktop: 900 };

/** One sheet per screen and UI size: one guild, three and a full page, side by side. */
async function sheets() {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        for (const screen of CONTEXTS.flatMap(context => context.screens)) {
            for (const scale of SCALES) {
                const width = CELL_WIDTH[screen.tag];
                const cells = COUNTS.map(count => {
                    const image = fs.readFileSync(path.join(SHOTS, `${screen.tag}-${scale.tag}-${count}.png`)).toString('base64');
                    return `<figure><figcaption>${count === 1 ? '1 guild' : count === 8 ? 'a full page, scrolled to its end' : `${count} guilds`}</figcaption><img src="data:image/png;base64,${image}"></figure>`;
                });
                await page.setViewportSize({ width: COUNTS.length * width + 64, height: 400 });
                await page.setContent(`<style>
                    body { margin: 0; padding: 16px; background: #fff; color: #111; font: 15px/1.35 'DejaVu Sans', sans-serif }
                    h1 { margin: 0 0 12px; font-size: 20px }
                    main { display: grid; grid-template-columns: repeat(${COUNTS.length}, ${width}px); gap: 16px }
                    figure { margin: 0 } figcaption { margin-bottom: 6px } img { display: block; width: 100% }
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

capture()
    .then(sheets)
    .catch(error => {
        console.error(error);
        process.exit(1);
    });
