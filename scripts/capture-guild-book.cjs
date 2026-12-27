/**
 * Pictures of the Guild's book (doc 102 §4 idea 8) and of the Guild's card
 * with guild night on it, on a desktop and a phone both ways up: the book on
 * the hall's floor, this week's page and an earlier one, guild night on the
 * card, picking one, and the whole card with its members as one tall picture, joined from what
 * scrolls past, on a flat ground.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-guild-corner.cjs`
 * does. Every name is made up, and each answer is parsed through its
 * `@singularity/pmd-contracts` schema first.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-book.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --lang <en|es|ja>,
 * --only <screen tag>, --out <dir> (default docs/design/previews/guild-book).
 * Not a spec: it prints what each page of the book says and what the keyboard
 * does, and asserts nothing.
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const C = require('@singularity/pmd-contracts');

const APP = path.resolve(__dirname, '..');

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
}

const BASE = option('base', 'http://localhost:4201');
const LANG = option('lang', 'en');
const ONLY = option('only', '');
const OUT = path.resolve(APP, option('out', 'docs/design/previews/guild-book'));
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const SCREENS = [
    { tag: 'desktop', width: 1440, height: 810, touch: {} },
    { tag: 'phone-upright', width: 390, height: 844, touch: PHONE },
    { tag: 'phone-sideways', width: 844, height: 390, touch: PHONE },
].filter(screen => !ONLY || screen.tag === ONLY);

// ─── the fixture: a made-up Guild of six, five weeks old ───

const ME = 1;
const DAY = 86_400_000;
const THIS_WEEK = C.gameWeekKey(new Date());
const week = back => C.addRaidWeeks(THIS_WEEK, -back);
const dayOf = (back, at) => new Date(C.parseDayKey(C.raidWeekMonday(week(back))).getTime() + at * DAY).toISOString().slice(0, 10);
const FOUNDED = `${dayOf(4, 1)}T18:00:00.000Z`;
const HOUR = 3_600_000;
const hoursAgo = hours => new Date(Math.floor((Date.now() - hours * HOUR) / HOUR) * HOUR).toISOString();
const card = (userId, alias, teamName, leaderSpecies, rankTier) => ({ userId, alias, teamName, aliasAvatar: leaderSpecies, leaderSpecies, rankTier });
const member = (player, role, extra, joinedAt = `${dayOf(3, 2)}T18:00:00.000Z`) => ({ player, role, joinedAt, ...extra });
const MEMBERS = [
    member(card(ME, 'Merry Pikachu #0007', 'Lantern', 'Pikachu', 4), 'leader', { lastOnlineAt: hoursAgo(0) }, FOUNDED),
    member(card(2, 'Noor', 'Tidepool', 'Totodile', 5), 'officer', { lastOnlineAt: hoursAgo(3), playedThisWeek: true }),
    member(card(3, 'Ana', 'The Night Shift', 'Umbreon', 3), 'member', { lastOnlineAt: hoursAgo(24) }),
    member(card(4, 'Brave Lucario #4821', 'Wandering Moonlight Couriers', 'Lucario', 6), 'member', { lastOnlineAt: hoursAgo(5 * 24) }),
    member(card(5, 'Bo', 'Berry Patrol', 'Eevee', 2), 'member', { lastOnlineAt: hoursAgo(1) }),
    member(card(6, 'Ren', 'Dawn Patrol', 'Cyndaquil', 1), 'member', { lastOnlineAt: hoursAgo(9) }),
];
const badge = (id, count) => ({ badge: id, count });
const raidOf = back => C.raidForWeekKey(week(back));
const GUILD = {
    id: 7, name: 'Wandering Moonlight Crew', tag: 'WMCW', emblem: { shape: 'shield', symbol: 'moon', primary: 'violet', secondary: 'gold' },
    memberCount: MEMBERS.length, openToNewPlayers: true, joinWithoutAsking: false, foundedAt: FOUNDED, members: MEMBERS,
    pennants: [{ boss: raidOf(2).boss, dexNo: raidOf(2).dexNo, weekKey: week(2) }],
    stats: { membersByBadge: [badge('sos-rescuer', 3), badge('helper', 1), badge('raid-veteran', 2)], confirmedRescues: 128, raidClaims: 41 },
};
const LAMPS = { weekKey: THIS_WEEK, size: 5, mayLight: false, lit: [2, 5, 3, 6, ME].map((userId, i) => ({ deed: C.GUILD_LAMP_DEEDS[i % 3], userId })) };

const deed = (userId, day) => ({ userId, day });
/** What was done in the week `back` weeks ago; the week before last has a blank page. */
const WRITTEN = {
    0: {
        joined: [deed(6, dayOf(0, 0))],
        rescues: [{ ...deed(2, dayOf(0, 1)), count: 1 }, { ...deed(5, dayOf(0, 1)), count: 1 }, { ...deed(2, dayOf(0, 2)), count: 1 }],
        raid: { boss: raidOf(0).boss, dexNo: raidOf(0).dexNo, cleared: [deed(3, dayOf(0, 2)), deed(5, dayOf(0, 3))] },
        lamps: { boss: raidOf(0).boss, dexNo: raidOf(0).dexNo, day: dayOf(0, 3), size: 5 },
    },
    2: {
        rescues: [{ ...deed(4, dayOf(2, 4)), count: 3 }],
        raid: { boss: raidOf(2).boss, dexNo: raidOf(2).dexNo, cleared: MEMBERS.slice(0, 5).map(row => deed(row.player.userId, dayOf(2, 5))) },
        lamps: { boss: raidOf(2).boss, dexNo: raidOf(2).dexNo, day: dayOf(2, 6), size: 3 },
    },
    3: { joined: [2, 3, 4, 5].map(id => deed(id, dayOf(3, 2))) },
    4: { joined: [deed(ME, dayOf(4, 1))] },
};

function bookPage(asked) {
    const weekKey = C.GuildBookQuerySchema.parse(asked ? { week: asked } : {}).week ?? THIS_WEEK;
    const back = [0, 1, 2, 3, 4].find(n => week(n) === weekKey);
    return C.GuildBookPageSchema.parse({ weekKey, firstWeekKey: week(4), thisWeekKey: THIS_WEEK, joined: [], rescues: [], raid: null, lamps: null, ...WRITTEN[back] });
}

/** Tonight at 20:00 in `noonZone`, as an instant. */
const tonight = () => new Date(Math.floor(Date.now() / HOUR) * HOUR + 8 * HOUR).toISOString();
/** A zone where it is about noon now, so tonight at 20:00 is always still to come. */
function noonZone() {
    const ahead = 12 - new Date().getUTCHours();
    return ahead === 0 ? 'UTC' : `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;
}

/** The reply to one request, or null for the 404 every other path gets. */
function answer(method, url) {
    const pathname = url.pathname.replace(/^.*?\/api(?=\/)/, '');
    if (pathname === '/auth/current-user') return { id: ME, email: 'me@example.test' };
    if (method !== 'GET') return null;
    if (pathname === '/pmd/guilds/mine') {
        return C.MyGuildResponseSchema.parse({
            membership: {
                guild: GUILD, role: 'leader', joinedAt: FOUNDED, renameAvailableAt: null, applications: [], lamps: LAMPS,
                night: { next: { startsAt: tonight(), activity: 'cafe', coming: [2, 4, 5] }, changeAvailableAt: null }, markShown: true,
            },
            invites: [], applications: [], rejoinAvailableAt: null,
        });
    }
    if (pathname === '/pmd/guilds/mine/book') return bookPage(url.searchParams.get('week'));
    if (pathname === '/pmd/guilds/mine/homes') {
        return C.GuildHomesResponseSchema.parse({
            homes: MEMBERS.slice(1, 4).map(({ player }) => ({ owner: player, tier: 1, updatedAt: FOUNDED, visibility: 'public' })),
        });
    }
    if (pathname === `/pmd/guilds/${GUILD.id}`) return C.GuildCardSchema.parse(GUILD);
    if (pathname === '/pmd/friends/blocks') return C.BlocksResponseSchema.parse({ blocked: [] });
    if (pathname === '/pmd/friends') return C.FriendsResponseSchema.parse({ friends: [] });
    if (pathname === '/pmd/friends/requests') return C.FriendRequestsResponseSchema.parse({ incoming: [], outgoing: [] });
    return null;
}

// ─── the pictures ───

/** Beside the rug the book lies on (`GUILD_CORNER_BOOK`), nearer it than the guildmate next to it. */
const BESIDE_BOOK = { x: 508, y: 290 };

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

const still = page => page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
/** Every portrait in `scope` is in, or its emblem stands in for good. */
const facesIn = (page, scope) => page.waitForFunction(
    css => [...document.querySelectorAll(`${css} app-guild-face`)].every(face => face.querySelector('img')?.complete), scope, { timeout: 15_000 },
).catch(() => console.log('portraits missing in', scope));

/** The dialog from its title to the end of what it scrolls, as one picture. */
async function wholeDialog(page, screen, file) {
    const read = scrollTo => page.evaluate(top => {
        const frame = document.querySelector('app-pmd-dialog-frame');
        const scroller = [...frame.querySelectorAll('.frame-column, .frame-body')].find(el => el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== 'visible');
        scroller.scrollTo({ top, behavior: 'instant' });
        const box = scroller.getBoundingClientRect();
        const outer = frame.getBoundingClientRect();
        const zoom = box.height / scroller.clientHeight;
        return { top: box.top, view: box.height, full: scroller.scrollHeight * zoom, at: scroller.scrollTop * zoom, zoom, left: outer.left, width: outer.width, head: outer.top };
    }, scrollTo);
    // One flat ground and no scroll bar: the panel's own gradient starts again in every strip.
    await page.addStyleTag({ content: 'app-pmd-dialog-frame { --pmd-dialog-frame-bg: #0f1b3d; } app-pmd-dialog-frame :is([role=scrollbar], .track) { visibility: hidden !important; }' });
    await page.mouse.move(0, 0);
    const first = await read(0);
    // On a phone the title is pinned inside what scrolls: a strip at its top is the title again.
    const pinned = await page.evaluate(top => {
        const title = document.querySelector('app-pmd-dialog-frame h2.title').getBoundingClientRect();
        return title.top >= top - 1 ? title.bottom - top + 8 : 0;
    }, first.top);
    const strips = [];
    for (let done = 0; done < first.full - 2;) {
        const from = done === 0 ? 0 : done - pinned;
        const now = await read(from / first.zoom);
        await still(page);
        const skip = done - now.at;
        const height = Math.min(now.view - skip, first.full - done);
        const top = done === 0 ? first.head : now.top + skip;
        const clip = { x: first.left, y: top, width: first.width, height: done === 0 ? now.top + height - first.head : height };
        strips.push((await page.screenshot({ clip })).toString('base64'));
        done += height;
    }
    const joiner = await page.context().browser().newPage();
    const url = await joiner.evaluate(async parts => {
        const images = await Promise.all(parts.map(async part => {
            const image = new Image();
            image.src = `data:image/png;base64,${part}`;
            await image.decode();
            return image;
        }));
        const canvas = document.createElement('canvas');
        canvas.width = images[0].width;
        canvas.height = images.reduce((sum, image) => sum + image.height, 0);
        const context = canvas.getContext('2d');
        let y = 0;
        for (const image of images) {
            context.drawImage(image, 0, y);
            y += image.height;
        }
        return canvas.toDataURL('image/png');
    }, strips);
    await joiner.close();
    fs.writeFileSync(path.join(OUT, `${screen.tag}-${file}.png`), Buffer.from(url.split(',')[1], 'base64'));
}

async function shoot(browser, screen) {
    const context = await browser.newContext({
        baseURL: BASE, viewport: { width: screen.width, height: screen.height }, locale: 'en-US', timezoneId: noonZone(), ...screen.touch,
    });
    await context.addInitScript(id => localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id })), ME);
    await context.route('**/api/**', route => {
        const request = route.request();
        const body = answer(request.method(), new URL(request.url()));
        return route.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
    });
    const auto = require('@singularity/pmd-capture/automation');
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', error => console.log(screen.tag, 'pageerror', error.message));
    const shot = async name => {
        await page.mouse.move(0, 0);
        await still(page);
        await page.screenshot({ path: path.join(OUT, `${screen.tag}-${name}.png`) });
    };
    const flat = async locator => (await locator.innerText()).replace(/\s+/g, ' ');

    await auto.bootToHub(page, { beats: [...auto.HUB_ENTRY_BEATS, 'act1.lugia', 'act1.alakazam-sighting', 'square.charter'] });
    if (LANG !== 'en') await switchLanguage(page, auto);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true);
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('stairs'));
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'GuildHallScene' && window.__pmdTestApi.districtStations()?.promptReady === true);

    // The square's line about tonight would lie over the hall's floor.
    const notice = page.locator('app-screen-notice button');
    if (await notice.count()) await notice.first().click();

    await page.evaluate(at => window.__pmdTestApi.placeWalker(at.x, at.y), BESIDE_BOOK);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.prompt?.endsWith(':guild-book'));
    // The guildmates' sheets and the camera's follow (a lerp) come to rest for the picture.
    await page.waitForTimeout(2_500);
    await shot('book-corner');
    const key = await page.evaluate(() => window.__pmdTestApi.districtStations().prompt);
    // A phone's book opens by touch: a key press would put the touch deck away.
    if (screen.tag === 'desktop') await page.keyboard.press('e');
    else await page.evaluate(at => void window.__pmdTestApi.openDistrictStation(at), key);
    const book = page.locator('app-guild-book-dialog');
    await book.locator('.line').first().waitFor();
    await facesIn(page, 'app-guild-book-dialog');
    console.log(screen.tag, 'opens with focus on', await page.evaluate(() => document.activeElement?.className));
    console.log(screen.tag, await flat(book.locator('.leaf')));
    await shot('book');
    for (const name of [null, 'book-earlier', null, 'book-first']) {
        const said = await book.locator('[role=status]').textContent();
        if (screen.tag === 'desktop') await page.keyboard.press('PageUp');
        else await book.locator('.chev').first().click();
        await page.waitForFunction(before => document.querySelector('app-guild-book-dialog [role=status]').textContent !== before, said);
        await facesIn(page, 'app-guild-book-dialog');
        console.log(screen.tag, await flat(book.locator('.leaf')), '| said:', JSON.stringify(await book.locator('[role=status]').textContent()));
        if (name) await shot(name);
    }
    await page.keyboard.press('Escape');
    await book.waitFor({ state: 'detached' });

    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true);
    const banner = key.replace(/guild-book$/, 'guild-banner');
    await page.evaluate(at => void window.__pmdTestApi.openDistrictStation(at), banner);
    const roll = page.locator('app-guild-roll-dialog');
    await roll.locator('.roster').waitFor();
    await facesIn(page, 'app-guild-roll-dialog');
    await still(page);
    const night = roll.locator('app-guild-night');
    await night.evaluate(element => element.scrollIntoView({ block: 'start' }));
    console.log(screen.tag, 'night', await flat(night));
    console.log(screen.tag, 'button heights', await roll.evaluate(element => {
        const real = css => [...element.querySelectorAll(css)].map(button => Math.round(button.getBoundingClientRect().height));
        return JSON.stringify({ night: real('app-guild-night button'), restyle: real('.edit, .invite, button.visit') });
    }));
    await shot('night-card');
    await wholeDialog(page, screen, 'card-whole');
    await roll.locator('app-guild-night button.pick').click();
    const form = roll.locator('app-guild-night-form');
    await form.waitFor();
    await still(page);
    await wholeDialog(page, screen, 'night-pick');
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        await Promise.all(SCREENS.map(screen => shoot(browser, screen)));
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
