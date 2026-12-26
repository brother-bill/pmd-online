/**
 * Pictures of the Guild Roll as a Guild's own book (doc 87 §6): the list of
 * Guilds, a Guild's card, its members as the leader and as a member, and the
 * leader's Edit page, on a desktop and a phone both ways up.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-guild-join.cjs` does.
 * Every name is made up, and the times count back from now.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-roll-restyle.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --lang <en|es|ja>,
 * --only <screen tag>, --extra (also the open menu, a tile with focus and the
 * top of the Edit page, and that the menu answers the keyboard), --out <dir> (default
 * docs/design/previews/guild-roll-restyle). Not a spec: it prints where each
 * column of the member list starts and anything cut off, and asserts nothing.
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const APP = path.resolve(__dirname, '..');

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
}

const BASE = option('base', 'http://localhost:4201');
const LANG = option('lang', 'en');
const ONLY = option('only', '');
const EXTRA = process.argv.includes('--extra');
const OUT = path.resolve(APP, option('out', 'docs/design/previews/guild-roll-restyle'));
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DESKTOP = { width: 1440, height: 810, touch: {} };
const LEADER = 1;
const MEMBER = 6;
const SCREENS = [
    { tag: 'desktop', me: LEADER, ...DESKTOP, shots: ['roll', 'members-leader', 'edit', 'card'] },
    { tag: 'desktop-as-member', me: MEMBER, ...DESKTOP, shots: ['members'] },
    { tag: 'phone-upright', me: LEADER, width: 390, height: 844, touch: PHONE, shots: ['card', 'members-leader'] },
    { tag: 'phone-sideways', me: LEADER, width: 844, height: 390, touch: PHONE, shots: ['members-leader'] },
].filter(screen => !ONLY || screen.tag === ONLY);

const JOINED = '2026-12-01T00:00:00.000Z';
const HOUR = 3_600_000;
/** The server's own rounding: down to the hour. */
const hoursAgo = hours => new Date(Math.floor((Date.now() - hours * HOUR) / HOUR) * HOUR).toISOString();
const card = (userId, alias, teamName, leaderSpecies, rankTier) => ({ userId, alias, teamName, aliasAvatar: leaderSpecies, leaderSpecies: leaderSpecies || null, rankTier });
const member = (player, role, lastOnlineAt) => ({ player, role, joinedAt: JOINED, ...(lastOnlineAt ? { lastOnlineAt } : {}) });
const MEMBERS = [
    member(card(LEADER, 'Merry Pikachu #0007', 'Lantern', 'Pikachu', 4), 'leader', hoursAgo(0)),
    member(card(2, 'Noor', 'Tidepool', 'Totodile', 5), 'officer', hoursAgo(3)),
    member(card(3, 'Kit', 'The Night Shift', 'Umbreon', 3), 'member', hoursAgo(24)),
    member(card(4, 'Brave Lucario #4821', 'Wandering Moonlight Couriers', 'Lucario', 6), 'member', hoursAgo(5 * 24)),
    member(card(5, 'Bo', '', 'Eevee', 2), 'member', hoursAgo(1)),
    // No look at all: the Guild's emblem stands in.
    member(card(MEMBER, 'Sol', 'Berry Patrol', '', 1), 'member'),
];
const badge = (id, count) => ({ badge: id, count });
const guild = (id, name, tag, shape, symbol, primary, secondary, memberCount, openToNewPlayers) => ({
    id, name, tag, emblem: { shape, symbol, primary, secondary }, memberCount, openToNewPlayers, foundedAt: JOINED,
});
const OWN = {
    ...guild(7, 'Wandering Moonlight Crew', 'WMCW', 'shield', 'moon', 'violet', 'gold', MEMBERS.length, true),
    joinWithoutAsking: false, members: MEMBERS,
    pennants: [{ boss: 'Rayquaza', dexNo: 384, weekKey: '2026-W50' }, { boss: 'Groudon', dexNo: 383, weekKey: '2026-W51' }],
    stats: { membersByBadge: [badge('sos-rescuer', 3), badge('helper', 1), badge('raid-veteran', 2)], confirmedRescues: 128, raidClaims: 41 },
};
const LAMPS = { weekKey: '2026-W52', size: 4, mayLight: false, lit: [{ deed: 'rescue', userId: 2 }, { deed: 'board', userId: LEADER }] };
const ROLL = [
    OWN,
    guild(8, 'Emberfall', 'EMBR', 'crest', 'flame', 'ember', 'gold', 12, true),
    guild(9, 'Tidepool Rescue', 'TIDE', 'circle', 'drop', 'sky', 'ivory', 9, false),
    guild(10, 'Mossy Lantern', 'MOSS', 'lantern', 'leaf', 'meadow', 'ivory', 21, true),
    guild(11, 'Thunder & Tea', 'TEA', 'hexagon', 'bolt', 'amber', 'navy', 5, false),
    guild(12, 'The Quiet Stars', 'QS', 'star', 'star', 'navy', 'sky', 30, false),
    guild(13, 'Rosewing', 'ROSE', 'pennant', 'wing', 'rose', 'crimson', 3, true),
    guild(14, 'Paws of the North', 'PAW', 'diamond', 'paw', 'teal', 'ivory', 17, true),
];
const OTHER = {
    ...ROLL[1],
    joinWithoutAsking: true,
    members: [
        member(card(31, 'Cinder', 'Hearthlight', 'Cyndaquil', 7), 'leader'),
        member(card(32, 'Swift Rapidash #0912', 'Emberfall One', 'Rapidash', 4), 'officer'),
        member(card(33, 'Moss', 'Slow and Sure', 'Torterra', 2), 'member'),
    ],
    stats: { membersByBadge: [badge('sos-rescuer', 4), badge('helper', 1), badge('raid-veteran', 2)], confirmedRescues: 93, raidClaims: 27 },
};
const summaryOf = ({ members: _m, stats: _s, pennants: _p, joinWithoutAsking: _j, ...summary }) => summary;

/** The reply to one request by account `me`, or null for the 404 every other path gets. */
function answer(me, method, pathname) {
    if (pathname === '/auth/current-user') return { id: me, email: 'me@example.test' };
    if (method !== 'GET') return null;
    if (pathname === '/pmd/guilds/mine') {
        const role = MEMBERS.find(row => row.player.userId === me).role;
        const applications = me === LEADER
            ? [{ id: 31, kind: 'application', guild: summaryOf(OWN), player: card(21, 'Dee', 'Dawn Patrol', 'Cyndaquil', 2), createdAt: JOINED }]
            : [];
        return {
            membership: { guild: OWN, role, joinedAt: JOINED, renameAvailableAt: null, applications, lamps: LAMPS },
            invites: [], applications: [], rejoinAvailableAt: null,
        };
    }
    if (pathname === '/pmd/guilds') return { items: ROLL.map(summaryOf), nextCursor: 'more', hasMore: true };
    if (pathname === `/pmd/guilds/${OWN.id}`) return OWN;
    if (pathname === `/pmd/guilds/${OTHER.id}`) return OTHER;
    if (pathname === '/pmd/friends/blocks') return { blocked: [] };
    if (pathname === '/pmd/friends') return { friends: [] };
    if (pathname === '/pmd/friends/requests') return { incoming: [], outgoing: [] };
    return null;
}

/** Where each column starts, row by row, and any words cut off. */
function readRows(list) {
    const edge = list.closest('app-pmd-dialog-frame').getBoundingClientRect();
    const starts = {};
    const cut = [];
    for (const row of list.querySelectorAll('.member')) {
        for (const part of ['face', 'name', 'role', 'team', 'seen', 'menu']) {
            const cell = row.querySelector(`.member-${part}`);
            if (!cell) continue;
            const box = cell.getBoundingClientRect();
            (starts[part] ??= new Set()).add(Math.round(box.left));
            if (cell.scrollWidth > cell.clientWidth + 1 || box.right > edge.right) cut.push(cell.innerText || part);
        }
    }
    return `${Object.entries(starts).map(([part, xs]) => `${part} ${[...xs].join('/')}`).join('  ')}${cut.length ? `  CUT OFF: ${cut}` : ''}`;
}

/** The boot presses Play by its English name, so the language changes over the save it made. */
async function switchLanguage(page, auto) {
    await page.evaluate(language => {
        const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') || '{}');
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
    }, LANG);
    await page.reload();
    await page.getByRole('option').first().click({ timeout: 60_000 });
    await auto.waitForHub(page);
}

async function shoot(browser, screen) {
    const context = await browser.newContext({
        baseURL: BASE, viewport: { width: screen.width, height: screen.height }, locale: 'en-US', timezoneId: 'UTC', ...screen.touch,
    });
    await context.addInitScript(id => localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id })), screen.me);
    await context.route('**/api/**', route => {
        const request = route.request();
        const body = answer(screen.me, request.method(), new URL(request.url()).pathname.replace(/^.*?\/api(?=\/)/, ''));
        return route.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
    });
    const auto = require('@singularity/pmd-capture/automation');
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.on('pageerror', error => console.log(screen.tag, 'pageerror', error.message));
    const dialog = page.locator('app-guild-roll-dialog');
    const settled = () => page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
    const shot = async name => {
        if (!screen.shots.includes(name) && !(EXTRA && ['menu', 'edit-top', 'tile-focus'].includes(name))) return;
        await page.mouse.move(0, 0);
        await settled();
        await page.screenshot({ path: path.join(OUT, `${screen.tag}-${name}.png`) });
    };

    await auto.bootToHub(page, { beats: [...auto.HUB_ENTRY_BEATS, 'act1.lugia', 'act1.alakazam-sighting', 'square.charter'] });
    if (LANG !== 'en') await switchLanguage(page, auto);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('stairs'));
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'GuildHallScene' && window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('guildRoll'));
    await dialog.locator('.roll-row').first().waitFor({ timeout: 30_000 });
    await dialog.locator('app-guild-section:has(.roll)').evaluate(list => list.scrollIntoView({ block: 'start' }));
    await shot('roll');
    if (EXTRA) {
        await dialog.locator('.roll-row').nth(1).focus();
        await shot('tile-focus');
    }

    await dialog.locator('.open-yours').click();
    const roster = dialog.locator('.roster');
    await roster.waitFor({ timeout: 15_000 });
    // Five of the six members have a portrait to load.
    await page.waitForFunction(() => document.querySelectorAll('.member-face img').length >= 5, undefined, { timeout: 15_000 })
        .catch(() => console.log(screen.tag, 'portraits missing'));
    if (screen.tag !== 'desktop') await shot('card');
    await dialog.locator('app-guild-roster').evaluate(list => list.scrollIntoView({ block: 'start' }));
    await shot('members-leader');
    await shot('members');
    console.log(screen.tag, await roster.evaluate(readRows));

    if (EXTRA && screen.me === LEADER) {
        const button = dialog.locator('.member-menu').first();
        await button.focus();
        await page.keyboard.press('Enter');
        await page.locator('.pmd-row-menu [role=menuitem]').nth(2).waitFor();
        await page.keyboard.press('ArrowDown');
        const at = await page.evaluate(() => document.activeElement?.textContent.trim());
        await shot('menu');
        await page.keyboard.press('Escape');
        await page.locator('.pmd-row-menu [role=menuitem]').first().waitFor({ state: 'detached' });
        console.log(screen.tag, `menu: Down is on "${at}", Escape returns to the button:`, await button.evaluate(el => el === document.activeElement));
    }
    if (screen.shots.includes('edit')) {
        await dialog.locator('.lib-game-btn.edit').click();
        await shot('edit-top');
        await dialog.locator('.join-freely input[type=checkbox]').focus();
        await page.evaluate(() => document.querySelectorAll('app-guild-roll-dialog :is(.frame-column, .frame-body)').forEach(el => el.scrollTo(0, el.scrollHeight)));
        await shot('edit');
        // Another Guild's card, from its tile.
        await dialog.locator('app-guild-form .actions button[type=button]').click();
        await dialog.locator('.back').click();
        await dialog.locator(`.roll-row[data-guild-id="${OTHER.id}"]`).click();
        await page.waitForFunction(() => document.querySelectorAll('.member-face img').length >= 3, undefined, { timeout: 15_000 });
        await page.evaluate(() => document.querySelectorAll('app-guild-roll-dialog :is(.frame-column, .frame-body)').forEach(el => el.scrollTo(0, 0)));
        await shot('card');
    }
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        // Two at a time: each is a whole game on a software renderer.
        for (let i = 0; i < SCREENS.length; i += 2) await Promise.all(SCREENS.slice(i, i + 2).map(screen => shoot(browser, screen)));
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
