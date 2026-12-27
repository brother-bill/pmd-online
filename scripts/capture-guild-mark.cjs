/**
 * Pictures of the Guild's mark (doc 102 §4 idea 5): by the names in the
 * square, on another player's card and on the player's own, on a desktop and
 * a phone both ways up.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-guild-roll-restyle.cjs`
 * does, and answers the town's socket from inside this script: the marks go
 * out on presence `gm`, as the relay will stamp them. Every name is made up.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-mark.cjs --out <dir>
 *
 * Options: --base <url> (default http://localhost:4201), --only <screen tag>,
 * --lang <en|es|ja>, --old-server (send none of it: the game must show
 * nothing), --out <dir> (required: these pictures are not committed). It
 * prints what each picture says and whether the switch and the Guild's card
 * answered.
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
}

const BASE = option('base', 'http://localhost:4201');
const LANG = option('lang', 'en');
const ONLY = option('only', '');
const OLD = process.argv.includes('--old-server');
const OUT = option('out', '');
if (!OUT) throw new Error('--out <dir> is required');
/** The online-play notice this player has accepted: the library's own number, so the gate stays shut. */
const ONLINE_CONSENT_VERSION = Number(/ONLINE_CONSENT_VERSION = (\d+)/.exec(
    fs.readFileSync(path.resolve(__dirname, '../libs/pmd-shared/pmd-contracts/src/online-standing.ts'), 'utf8'))[1]);
const PACK = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../public/i18n/${LANG}.json`), 'utf8'));
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const SCREENS = [
    { tag: 'desktop', width: 1440, height: 810, touch: {}, card: 'w-cinder', shots: ['town', 'card', 'own'] },
    { tag: 'phone-upright', width: 390, height: 844, touch: PHONE, card: 'w-noor', shots: ['town', 'card', 'own'] },
    { tag: 'phone-sideways', width: 844, height: 390, touch: PHONE, card: 'w-cinder', shots: ['town', 'card', 'own'] },
].filter(screen => !ONLY || screen.tag === ONLY);

const ME = 1;
const JOINED = '2026-12-01T00:00:00.000Z';
const guild = (id, name, tag, shape, symbol, primary, secondary) => ({ id, name, tag, emblem: { shape, symbol, primary, secondary } });
const MINE = guild(7, 'Wandering Moonlight Crew', 'WMCW', 'shield', 'moon', 'violet', 'gold');
const EMBERFALL = guild(8, 'Emberfall', 'EMBR', 'crest', 'flame', 'ember', 'gold');
const TIDEPOOL = guild(9, 'Tidepool Rescue', 'TIDE', 'circle', 'drop', 'sky', 'ivory');
const PEERS = [
    { id: 'w-noor', name: 'Noor', species: 'Totodile', dx: -60, dy: -34, guild: MINE },
    { id: 'w-cinder', name: 'Swift Cyndaquil #0912', species: 'Cyndaquil', dx: 70, dy: 6, guild: EMBERFALL },
    { id: 'w-moss', name: 'Moss', species: 'Torterra', dx: -88, dy: 40, guild: TIDEPOOL },
    // In no Guild, or hiding it: a server says the same for both.
    { id: 'w-sol', name: 'Calm Oddish #0007', species: 'Oddish', dx: 30, dy: 74, guild: null },
];
const markOf = ({ id, tag, emblem }) => [id, tag, emblem.shape, emblem.symbol, emblem.primary, emblem.secondary].join(':');
const card = (userId, alias, teamName, leaderSpecies, rankTier) => ({ userId, alias, teamName, aliasAvatar: leaderSpecies, leaderSpecies, rankTier });
const summary = (row, memberCount) => ({ ...row, memberCount, openToNewPlayers: true, foundedAt: JOINED });
const member = (player, role) => ({ player, role, joinedAt: JOINED });
const guildCard = (row, members) => ({
    ...summary(row, members.length), members, stats: { membersByBadge: [{ badge: 'sos-rescuer', count: 2 }], confirmedRescues: 93, raidClaims: 27 },
});
const OWN_CARD = guildCard(MINE, [member(card(ME, 'Merry Pikachu #0007', 'Lantern', 'Pikachu', 4), 'leader'), member(card(2, 'Noor', 'Tidepool', 'Totodile', 5), 'member')]);
const OTHER_CARD = guildCard(EMBERFALL, [member(card(31, 'Swift Cyndaquil #0912', 'Hearthlight', 'Cyndaquil', 7), 'leader'), member(card(32, 'Ash', 'Slow and Sure', 'Rapidash', 4), 'member')]);

/** The reply to one request, or null for the 404 every other path gets. */
function answer(state, request, pathname) {
    const method = request.method();
    if (pathname === '/auth/current-user') return { id: ME, email: 'me@example.test' };
    if (pathname === '/pmd/online/standing') {
        return { consent: { version: ONLINE_CONSENT_VERSION, acceptedAt: JOINED }, currentConsentVersion: ONLINE_CONSENT_VERSION, notices: [], ban: null, appealUrl: null };
    }
    if (pathname === '/pmd/world/ticket') return { ticket: 'a.made-up.ticket', expiresIn: 60 };
    if (pathname === '/pmd/guilds/mine/mark' && method === 'PUT') {
        state.shown = request.postDataJSON().shown;
        return {};
    }
    if (pathname === '/pmd/guilds/mine') {
        return {
            membership: { guild: OWN_CARD, role: 'leader', joinedAt: JOINED, renameAvailableAt: null, applications: [], ...(OLD ? {} : { markShown: state.shown }) },
            invites: [], applications: [], rejoinAvailableAt: null,
        };
    }
    if (pathname === `/pmd/guilds/${EMBERFALL.id}`) return OTHER_CARD;
    if (pathname === `/pmd/guilds/${MINE.id}`) return OWN_CARD;
    if (pathname === '/pmd/guilds') return { items: [summary(MINE, 2), summary(EMBERFALL, 2)], nextCursor: null, hasMore: false };
    if (pathname === '/pmd/players/world-card') {
        const peer = PEERS.find(row => row.id === request.postDataJSON().token);
        const { userId: _id, ...theirs } = card(0, peer.name, 'Hearthlight', peer.species, 5);
        return {
            card: { ...theirs, badges: ['sos-rescuer'], ...(peer.guild && !OLD ? { guild: peer.guild } : {}) },
            stats: { leaderLevel: 42, dungeonsCleared: 317, registered: 96, joinedAt: '2026-05-02T00:00:00.000Z' },
            relation: 'none', walker: null,
        };
    }
    if (pathname === '/pmd/friends/blocks') return { blocked: [] };
    if (pathname === '/pmd/friends') return { friends: [] };
    if (pathname === '/pmd/friends/requests') return { incoming: [], outgoing: [] };
    return null;
}

/** The town's relay for one client: the four strangers stand round wherever the player does. */
function relay(state) {
    return socket => {
        const send = frame => socket.send(JSON.stringify(frame));
        let placed = false;
        state.sessions += 1;
        socket.onMessage(text => {
            const frame = JSON.parse(text);
            if (frame.t === 'hello') {
                send({ t: 'welcome', self: `w-me${state.sessions}`, world: { id: 'zosma', name: 'Zosma', capacity: 50 }, resume: 'made-up' });
                send({ t: 'roster', full: 1, set: PEERS.map(peer => ({ id: peer.id, alias: peer.name, room: 'hub' })), drop: [] });
            }
            if (frame.t === 'card') send({ t: 'card', peer: frame.peer, token: frame.peer });
            if (frame.t !== 'state') return;
            if ('gm' in frame.d) console.log('THE CLIENT SENT A MARK OF ITS OWN');
            if (placed || typeof frame.d.x !== 'number' || frame.d.location !== 'hub') return;
            placed = true;
            send({
                t: 'peers', room: 'hub', leave: [],
                join: PEERS.map(peer => ({
                    id: peer.id,
                    d: {
                        name: peer.name, species: peer.species, badge: '🥇', rankTier: 5, location: 'hub',
                        x: frame.d.x + peer.dx, y: frame.d.y + peer.dy, dir: 'down', mv: 0,
                        ...(OLD ? {} : { gm: peer.guild ? markOf(peer.guild) : '' }),
                    },
                })),
            });
        });
    };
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
    const state = { shown: true, sessions: 0 };
    const context = await browser.newContext({
        baseURL: BASE, viewport: { width: screen.width, height: screen.height }, locale: 'en-US', timezoneId: 'UTC', ...screen.touch,
    });
    await context.addInitScript(id => localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id })), ME);
    await context.route('**/api/**', route => {
        const body = answer(state, route.request(), new URL(route.request().url()).pathname.replace(/^.*?\/api(?=\/)/, ''));
        return route.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
    });
    await context.route('http://town.test/worlds', route => route.fulfill({
        headers: { 'access-control-allow-origin': '*' }, json: [{ id: 'zosma', name: 'Zosma', population: PEERS.length, capacity: 50, open: true }],
    }));
    await context.routeWebSocket(url => url.hostname !== 'town.test', socket => socket.close());
    await context.routeWebSocket(url => url.hostname === 'town.test', relay(state));
    const auto = require('@singularity/pmd-capture/automation');
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.on('pageerror', error => console.log(screen.tag, 'pageerror', error.message));
    const say = (...words) => console.log(screen.tag, ...words);
    const shot = async name => {
        if (!screen.shots.includes(name)) return;
        await page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
        await page.screenshot({ path: path.join(OUT, `${screen.tag}-${name}.png`) });
    };
    const popover = page.locator('.player-card');
    /** The town menu, page by page, by the rows' own names. */
    const menu = async (...keys) => {
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().canOpen);
        await page.keyboard.press('Escape');
        for (const key of keys) {
            const name = key === 'zosma' ? PACK.story.zosma.menu : PACK.story.hub_menu[key];
            await page.locator('button.menu-item').filter({ hasText: name }).first().click();
        }
    };
    const words = () => popover.evaluate(el => el.innerText.replace(/\s*\n\s*/g, ' | '));

    await auto.bootToHub(page, { beats: [...auto.HUB_ENTRY_BEATS, 'act1.lugia', 'act1.alakazam-sighting', 'square.charter'] });
    if (LANG !== 'en') await switchLanguage(page, auto);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.evaluate(() => window.__pmdTestApi.useWorldRelay('ws://town.test'));
    await menu('online', 'zosma');
    const roster = page.locator('app-world-roster-dialog');
    await roster.locator('app-zosma-row li.recommended button.join').click({ timeout: 8_000 }).catch(async error => { say(await roster.innerText()); throw error; });
    await page.waitForFunction(() => window.__pmdTestApi.worldState().state.state === 'in', undefined, { timeout: 30_000 });
    await page.keyboard.press('Escape');
    await roster.waitFor({ state: 'detached' });
    await page.waitForFunction(count => window.__pmdTestApi.worldGhosts().length === count, PEERS.length, { timeout: 30_000 });
    // The emblem strips, and every body's own sheet.
    await page.waitForLoadState('networkidle').catch(() => undefined);
    say('names:', (await page.evaluate(() => window.__pmdTestApi.worldGhosts().map(ghost => ghost.label))).join('  /  '));
    // A toast the seeded save raised.
    await page.locator('app-screen-notice button').first().click({ timeout: 1_000 }).catch(() => undefined);
    await shot('town');

    const at = await page.evaluate(id => window.__pmdTestApi.peerScreenPoint(id), screen.card);
    if (screen.touch.hasTouch) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await popover.locator('.stats').waitFor();
    say('card:', await words());
    await shot('card');
    const opener = popover.locator('.guild-open');
    if (await opener.count()) {
        await opener.focus();
        await page.keyboard.press('Enter');
        await page.locator('app-guild-roll-dialog .roster').waitFor();
        say('their Guild opened:', await page.locator('app-guild-roll-dialog h3').first().innerText(), '| card up:', await popover.count());
        await page.locator('app-guild-roll-dialog').evaluate(el => el.scrollTop = 0);
        // Back to the roll, then out.
        await page.keyboard.press('Escape');
        await page.locator('app-guild-roll-dialog').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => page.keyboard.press('Escape'));
        await page.locator('app-guild-roll-dialog').waitFor({ state: 'detached' });
    } else await page.keyboard.press('Escape');

    await menu('friends', 'card');
    await popover.locator('.edit-look').waitFor();
    await popover.locator('.guild').waitFor();
    say('own card:', await words(), '| focus:', await page.evaluate(() => document.activeElement?.textContent.trim()));
    await shot('own');
    const box = popover.locator('.mark-switch input');
    if (await box.count()) {
        const sessions = state.sessions;
        await box.focus();
        await page.keyboard.press('Space');
        await page.waitForFunction(() => !document.querySelector('.mark-switch input').checked);
        // The new town session: its socket opened, and the four are back round the player.
        for (let tries = 0; tries < 100 && state.sessions === sessions; tries++) await page.evaluate(() => new Promise(requestAnimationFrame));
        say('switch off: server has', state.shown, '| new town sessions:', state.sessions - sessions);
    } else say('no switch');
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (let i = 0; i < SCREENS.length; i += 2) await Promise.all(SCREENS.slice(i, i + 2).map(screen => shoot(browser, screen)));
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
