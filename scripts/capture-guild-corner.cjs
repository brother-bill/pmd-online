/**
 * Pictures of the player's Guild's corner in the Lampkeepers' hall
 * (doc 102 §4 idea 1): the banner beside the Guild Roll with four guildmates'
 * Pokémon under it, and a guildmate's player card, on a desktop, a phone
 * upright and the same phone sideways.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-guild-roll.cjs` does:
 * the last-known-user hint, a stub for each read the corner and the card make
 * (each body parsed through its `@singularity/pmd-contracts` schema first)
 * and a 404 for every other `/api` path. Every name is made up. The walker is
 * put down beside a guildmate and `[E]` is pressed, so the prompt and the
 * card are the game's own.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-corner.cjs
 *
 * `--homes` takes idea 6 instead: the banner's walk-up naming the home of the
 * week, and the Guild's card it opens, with the open homes. api-time has no
 * route for those yet, so the stub is the only thing that answers it.
 *
 * `--sos` takes idea 4 instead: the rescue board, with two guildmates' calls
 * for help above two other teams'.
 *
 * `--lamps` takes idea 2: the hall with the week's lamps and the pennants
 * hanging, and the top of the Guild's card, which says who lit them.
 *
 * `--night` takes idea 7: the square's line on the day of the night, the banner
 * naming it, the Guild's card before and after "I'll come", the page it is
 * picked on, and (desktop) the line at the hour, with the game's clock wound
 * on. The stub keeps the night the presses leave.
 *
 * `--gate` takes idea 6 at the home itself: the banner at the gate of the home
 * of the week. The desktop visits Kit's, the phones stand on the player's own
 * plot in their own week. `--view 2d` for the 2D camp (default 3d), `--camp
 * <id>` for another camp than the Forest, `--screen <tag>` for one screen alone
 * (about a minute each under a software renderer).
 *
 * Options: --base <url> (default http://localhost:4201), --out <dir>
 * (default docs/design/previews/guild-corner, guild-homes with --homes,
 * guild-gate with --gate, guild-sos with --sos, guild-lamps with --lamps or guild-night with --night).
 * Not a spec: it prints what each card says, and asserts nothing.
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
const HOMES = process.argv.includes('--homes');
const SOS = process.argv.includes('--sos');
const LAMPS = process.argv.includes('--lamps');
const NIGHT = process.argv.includes('--night');
const GATE = process.argv.includes('--gate');
const VIEW = option('view', '3d');
const CAMP = option('camp', 'forest');
const ONLY = option('screen', '');
const OUT = path.resolve(APP, option('out', `docs/design/previews/guild-${NIGHT ? 'night' : LAMPS ? 'lamps' : HOMES ? 'homes' : GATE ? 'gate' : SOS ? 'sos' : 'corner'}`));
const SCREENS = [
    { tag: 'desktop', width: 1440, height: 810, touch: {} },
    { tag: 'phone-upright', width: 390, height: 844, touch: { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    { tag: 'phone-sideways', width: 844, height: 390, touch: { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
];

// ─── the fixture: a made-up Guild of five ───

const ME = 1;
const KIT = 3;
const JOINED = '2026-12-01T00:00:00.000Z';
const HOME_CHANGED = '2026-12-20T00:00:00.000Z';
/** This player visited two of the homes before that, so those two have changed since. */
const VISITS = { 2: Date.parse(JOINED), 4: Date.parse(JOINED) };
const card = (userId, alias, teamName, leaderSpecies, rankTier, badges) =>
    ({ userId, alias, teamName, aliasAvatar: leaderSpecies, leaderSpecies, rankTier, ...(badges ? { badges } : {}) });
const PLAYERS = [
    card(ME, 'Merry Pikachu #0007', 'Team Lantern', 'Pikachu', 4),
    card(2, 'Noor', 'Team Tidepool', 'Totodile', 5, ['rescue-regular']),
    card(3, 'Kit', 'The Night Shift', 'Umbreon', 3),
    card(4, 'Brave Lucario #4821', 'Team Aura', 'Lucario', 6, ['raid-veteran']),
    card(5, 'Bo', 'Berry Patrol', 'Eevee', 2),
];
const GUILD = {
    id: 7, name: 'Wandering Moonlight Crew', tag: 'WMCW', emblem: { shape: 'shield', symbol: 'moon', primary: 'navy', secondary: 'gold' },
    memberCount: PLAYERS.length, openToNewPlayers: true, foundedAt: JOINED,
    members: PLAYERS.map((player, i) => ({ player, role: i === 0 ? 'leader' : 'member', joinedAt: JOINED })),
    stats: { membersByBadge: [], confirmedRescues: 12, raidClaims: 5 },
};

/** Four open calls for help, in the server's order; two are guildmates'. */
const sos = (id, teamName, leaderSpecies, floor, extra) => ({
    id, dungeonId: 'tiny-woods', dungeonIndex: 1, floor, seed: String(id), teamName, leaderSpecies, status: 'open',
    rewardClaimed: false, rescuersOnTheWay: 0, fromGuildmate: false, createdAt: new Date(Date.now() - id * 3_600_000).toISOString(), ...extra,
});
const CALLS = [
    sos(1, 'Dusk Runners', 'Murkrow', 1, { rewardItemId: 'oran_berry' }),
    sos(2, 'Berry Patrol', 'Eevee', 3, { fromGuildmate: true }),
    sos(3, 'Team Pebble', 'Geodude', 2),
    sos(4, 'Team Tidepool', 'Totodile', 2, { fromGuildmate: true, rescuersOnTheWay: 1 }),
];

/** Idea 2, in the library's shapes: three of five lamps lit, five pennants. The rest of the row is the player's to light. */
function lampParts() {
    const C = require('@singularity/pmd-contracts');
    const weekKey = C.gameWeekKey(new Date());
    const past = C.RAID_SCHEDULE.filter(raid => raid.boss !== C.raidForWeekKey(weekKey).boss).slice(0, 5);
    return {
        lamps: { weekKey, size: 5, mayLight: true, lit: [{ deed: 'rescue', userId: 2 }, { deed: 'raid', userId: 5 }, { deed: 'board', userId: 4 }] },
        pennants: past.map(({ boss, dexNo }, i) => ({ boss, dexNo, weekKey: `2026-W${40 + i}` })),
    };
}

/** Idea 7: a zone where it is about noon now, so tonight at 20:00 is always still to come. */
function noonZone() {
    const ahead = 12 - new Date().getUTCHours();
    return ahead === 0 ? 'UTC' : `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;
}

/** Tonight at 20:00 in `noonZone`, as an instant: eight hours on from its noon. */
const tonight = () => new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 + 8 * 3_600_000).toISOString();

/** The night routes, on this page's own `state.night`. */
function answerNight(method, pathname, state, body) {
    const C = require('@singularity/pmd-contracts');
    if (method === 'PUT' && pathname === '/pmd/guilds/mine/night/coming') {
        const { coming } = C.GuildNightComingRequestSchema.parse(body);
        const others = state.night.next.coming.filter(id => id !== ME);
        state.night = { ...state.night, next: { ...state.night.next, coming: coming ? [ME, ...others] : others } };
    } else if (method === 'PUT' && pathname === '/pmd/guilds/mine/night') {
        const { startsAt, activity } = C.SetGuildNightRequestSchema.parse(body);
        const same = startsAt === state.night.next.startsAt;
        state.night = {
            next: { startsAt, activity, coming: same ? state.night.next.coming : [] },
            changeAvailableAt: new Date(Date.now() + C.GUILD_NIGHT.changeWaitHours * 3_600_000).toISOString(),
        };
    } else return null;
    return C.GuildNightBoardSchema.parse(state.night);
}

/** The reply to one request, or null for the 404 every other path gets. */
function answer(method, pathname, state, body) {
    const C = require('@singularity/pmd-contracts');
    const night = NIGHT ? answerNight(method, pathname, state, body) : null;
    if (night) return night;
    if (pathname === '/auth/current-user') return { id: ME, email: 'me@example.test' };
    if (method !== 'GET') return null;
    if (pathname === '/pmd/guilds/mine') {
        const mine = C.MyGuildResponseSchema.parse({
            membership: { guild: GUILD, role: 'leader', joinedAt: JOINED, renameAvailableAt: null, applications: [] },
            invites: [], applications: [], rejoinAvailableAt: null,
        });
        if (LAMPS) {
            const { lamps, pennants } = lampParts();
            mine.membership.lamps = lamps;
            mine.membership.guild.pennants = pennants;
        }
        if (NIGHT) mine.membership.night = C.GuildNightBoardSchema.parse(state.night);
        return mine;
    }
    if (pathname === `/pmd/guilds/${GUILD.id}`) return { ...C.GuildCardSchema.parse(GUILD), ...(LAMPS ? { pennants: lampParts().pennants } : {}) };
    // The shape of `GuildHomesResponseSchema`. Bo's door is open to friends only.
    if (HOMES && pathname === '/pmd/guilds/mine/homes') {
        return {
            homes: PLAYERS.filter(player => player.userId !== ME).map(owner => ({
                ...C.HomeDirectoryEntrySchema.parse({ owner, tier: 1, updatedAt: HOME_CHANGED }), visibility: owner.alias === 'Bo' ? 'friends' : 'public',
            })),
        };
    }
    // One door open to everyone, so the week is theirs: Kit's for the visitor, the player's own for the rest.
    if (GATE && pathname === '/pmd/guilds/mine/homes') {
        const owner = PLAYERS.find(player => player.userId === (state.visiting ? KIT : ME));
        return C.GuildHomesResponseSchema.parse({ homes: [{ owner, tier: 1, updatedAt: HOME_CHANGED, visibility: 'public' }] });
    }
    if (SOS && pathname === '/pmd/rescues') return C.RescueJobsListResponseSchema.parse({ jobs: CALLS });
    if (SOS && pathname === '/pmd/rescues/mine') return C.RescueJobsListResponseSchema.parse({ jobs: [] });
    if (pathname === '/pmd/friends/blocks') return C.BlocksResponseSchema.parse({ blocked: [] });
    if (pathname === '/pmd/friends') return C.FriendsResponseSchema.parse({ friends: [] });
    if (pathname === '/pmd/friends/requests') return C.FriendRequestsResponseSchema.parse({ incoming: [], outgoing: [] });
    const home = PLAYERS.find(player => pathname === `/pmd/homes/${player.userId}`);
    if (home) {
        return C.VisitHomeResponseSchema.parse({
            owner: home,
            layout: {
                tier: 1, terrain: GATE ? CAMP : 'beau-plains', house: 'house', visibility: 'public',
                rooms: [{ id: 'main', w: 8, h: 6, placed: [] }, { id: 'yard', w: 7, h: 7, placed: [] }],
                residents: [], teamName: home.teamName, leaderSpecies: home.leaderSpecies, badge: '', rankTier: home.rankTier, updatedAt: JOINED,
            },
            updatedAt: JOINED,
        });
    }
    return null;
}

// ─── the walk ───

/** A step beside the corner's first spot (`GUILD_CORNER_SPOTS`), in reach of whoever stands on it. */
const BESIDE_FIRST_SPOT = { x: 380, y: 250 };

/** In reach of the banner's foot (`GUILD_CORNER_BANNER`), a step nearer it than the Guild Roll's board. */
const UNDER_BANNER = { x: 392, y: 214 };

/** Idea 6: the banner's words, then the card it opens. On the desktop, Visit home is pressed too. */
async function shootHomes(page, screen) {
    await page.evaluate(at => window.__pmdTestApi.placeWalker(at.x, at.y), UNDER_BANNER);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.prompt?.endsWith(':guild-banner'), undefined, { timeout: 30_000 });
    const key = await page.evaluate(() => window.__pmdTestApi.districtStations().prompt);
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-corner.png`) });
    if (screen.tag === 'desktop') await page.keyboard.press('e');
    else await page.evaluate(at => void window.__pmdTestApi.openDistrictStation(at), key);
    const homes = page.locator('app-guild-homes');
    await homes.locator('button.visit').first().waitFor({ timeout: 15_000 });
    // The whole section in the picture: the Guild's name above it is idea 1's.
    await homes.locator('.sub-title').first().evaluate(heading => heading.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(500);
    console.log(screen.tag, key, (await homes.innerText()).replace(/\s+/g, ' '));
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-card.png`) });
    if (screen.tag !== 'desktop') return;
    await homes.locator('button.visit').first().click();
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 30_000 });
    console.log('desktop: Visit home walked to', await page.evaluate(() => window.__pmdTestApi.currentScene()));
}

/** Reads whatever is said on, until `done`. */
async function readOn(page, done) {
    const next = page.locator('app-story-text-dialog button.ready').first();
    while (!(await done())) {
        if (await next.isVisible().catch(() => false)) await next.press('Enter', { timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(150);
    }
}

/** Idea 6 at the home: the player beside the banner at its gate. */
async function shootGate(page, screen, visiting) {
    await page.evaluate(async camp => {
        const api = window.__pmdTestApi;
        for (const beat of ['square.plot', 'home.arrival']) await api.markStoryBeat(beat);
        await api.pickTerrain(camp);
        await api.openPlot();
    }, CAMP);
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene' && !!window.__pmdTestApi.plotBase()?.door, undefined, { timeout: 120_000 });
    if (visiting) {
        let arrived = false;
        void (async () => {
            // The stage may still be loading: a visit asked for before it stands answers with none.
            while (!arrived) arrived = (await page.evaluate(key => window.__pmdTestApi.visitHome(key), `async:${KIT}`))?.status === 'ready';
        })();
        await readOn(page, () => arrived);
        const line = page.locator('app-story-text-dialog');
        await line.waitFor({ timeout: 10_000 }).catch(() => undefined);
        await readOn(page, async () => !(await line.isVisible()));
    }
    if (VIEW === '3d') await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 3, undefined, { timeout: 120_000 });
    // Between the road sign and the yard: the camera has the sign and the banner, and no prompt is over them.
    await page.evaluate(() => { const { x, y } = window.__pmdTestApi.plotBase().anchors.sign; window.__pmdTestApi.placeWalker(x - 24, y - 66); });
    await page.mouse.move(screen.width / 2, screen.height - 4);
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(5_000);
    console.log(screen.tag, VIEW, CAMP, visiting ? 'visit' : 'own');
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-${VIEW}.png`), timeout: 120_000 });
}

/** Idea 4: the bulletin board's Rescues tab. */
async function shootSos(page, screen) {
    await page.evaluate(() => void window.__pmdTestApi.openHubStation('board'));
    const board = page.locator('app-bulletin-board-dialog');
    await board.getByRole('tab', { name: 'Rescues' }).click();
    // The emblem's pixel art, not the drawing that stands in until it loads.
    await board.locator('app-guild-emblem image').first().waitFor({ timeout: 15_000 });
    const rows = await board.locator('.mission').evaluateAll(all => all.map(row => ({
        height: Math.round(row.getBoundingClientRect().height),
        text: row.innerText.replace(/\s+/g, ' '),
        name: row.querySelector('button')?.getAttribute('aria-label'),
    })));
    console.log(screen.tag, JSON.stringify(rows, null, 1));
    await page.screenshot({ path: path.join(OUT, `${screen.tag}.png`) });
}

/** Idea 2: the wall, then the card the banner opens, scrolled to the lamps. */
async function shootLamps(page, screen) {
    await page.evaluate(at => window.__pmdTestApi.placeWalker(at.x, at.y), UNDER_BANNER);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.prompt?.endsWith(':guild-banner'), undefined, { timeout: 30_000 });
    const key = await page.evaluate(() => window.__pmdTestApi.districtStations().prompt);
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-corner.png`) });
    if (screen.tag === 'desktop') await page.keyboard.press('e');
    else await page.evaluate(at => void window.__pmdTestApi.openDistrictStation(at), key);
    const lamps = page.locator('app-guild-lamps');
    await lamps.locator('.lamp-art').first().waitFor({ timeout: 15_000 });
    await lamps.locator('.sub-title').first().evaluate(heading => heading.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(500);
    console.log(screen.tag, key, (await lamps.innerText()).replace(/\s+/g, ' '));
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-card.png`) });
}

/** Idea 7: the square's line, taken before the walk to the hall. */
async function shootNightLine(page, screen, name) {
    const notice = page.locator('app-screen-notice');
    await notice.locator('.text', { hasText: 'uild night' }).waitFor({ timeout: 40_000 });
    console.log(screen.tag, name, (await notice.locator('.text').innerText()).replace(/\s+/g, ' '));
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-${name}.png`) });
}

/** Idea 7: the banner, the card it opens, "I'll come", the picker, and the hour. */
async function shootNight(page, screen) {
    const words = require('../public/i18n/en.json').story.guild_roll.night;
    await page.evaluate(at => window.__pmdTestApi.placeWalker(at.x, at.y), UNDER_BANNER);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.prompt?.endsWith(':guild-banner'), undefined, { timeout: 30_000 });
    const key = await page.evaluate(() => window.__pmdTestApi.districtStations().prompt);
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-corner.png`) });
    if (screen.tag === 'desktop') await page.keyboard.press('e');
    else await page.evaluate(at => void window.__pmdTestApi.openDistrictStation(at), key);
    const section = page.locator('app-guild-night');
    await section.getByRole('button', { name: words.come }).waitFor({ timeout: 15_000 });
    await section.evaluate(element => element.scrollIntoView({ block: 'start' }));
    console.log(screen.tag, 'card', (await section.innerText()).replace(/\s+/g, ' '));
    await section.getByRole('button', { name: words.come }).click();
    await section.getByRole('button', { name: words['not-come'] }).waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => [...document.querySelectorAll('app-guild-night app-guild-face')].every(face => face.querySelector('img')?.complete), undefined, { timeout: 15_000 });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    console.log(screen.tag, 'coming', (await section.innerText()).replace(/\s+/g, ' '));
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-card.png`) });
    await section.getByRole('button', { name: words.pick }).click();
    const form = page.locator('app-guild-night-form');
    await form.waitFor({ timeout: 15_000 });
    await form.evaluate(element => element.scrollIntoView({ block: 'start' }));
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-pick.png`) });
    if (screen.tag !== 'desktop') return;
    // By keyboard: Right changes a row's choice, Down is the next row, which is the button that sends the form.
    await form.getByRole('radio', { checked: true }).last().focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await section.locator('.wait').waitFor({ timeout: 15_000 });
    await section.evaluate(element => element.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(500);
    console.log(screen.tag, 'picked', (await section.innerText()).replace(/\s+/g, ' '));
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-card-wait.png`) });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__pmdTestApi.serverClock({ offsetMs: 9 * 3_600_000, trusted: true }));
    await shootNightLine(page, screen, 'started');
}

async function shoot(browser, screen) {
    const context = await browser.newContext({
        baseURL: BASE, viewport: { width: screen.width, height: screen.height }, locale: 'en-US', timezoneId: NIGHT ? noonZone() : 'UTC', ...screen.touch,
    });
    const visiting = screen.tag === 'desktop';
    const state = { visiting, night: { next: { startsAt: tonight(), activity: 'cafe', coming: [2, 4] }, changeAvailableAt: null } };
    await context.addInitScript(({ id, visits, view }) => {
        if (view === '2d') localStorage.setItem('pmd:simple-camp', '1');
        localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id }));
        localStorage.setItem(`pmd.guild.homeVisits.${id}`, JSON.stringify(visits));
    }, { id: ME, visits: VISITS, view: VIEW });
    await context.route('**/api/**', route => {
        const request = route.request();
        const body = answer(request.method(), new URL(request.url()).pathname.replace(/^.*?\/api(?=\/)/, ''), state, request.postDataJSON());
        return route.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
    });
    const auto = require('@singularity/pmd-capture/automation');
    const page = await context.newPage();
    page.on('pageerror', error => console.log(screen.tag, 'pageerror', error.message));
    await auto.bootToHub(page, { beats: [...auto.HUB_ENTRY_BEATS, 'act1.lugia', 'act1.alakazam-sighting'] });
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    if (SOS) {
        await shootSos(page, screen);
        await context.close();
        return;
    }
    if (GATE) {
        await shootGate(page, screen, visiting);
        await context.close();
        return;
    }
    if (NIGHT) await shootNightLine(page, screen, 'square');
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('stairs'));
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'GuildHallScene', undefined, { timeout: 30_000 });
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.mouse.move(0, 0);
    if (HOMES || LAMPS || NIGHT) {
        await (NIGHT ? shootNight : LAMPS ? shootLamps : shootHomes)(page, screen);
        await context.close();
        return;
    }
    await page.evaluate(at => window.__pmdTestApi.placeWalker(at.x, at.y), BESIDE_FIRST_SPOT);
    const prompt = () => window.__pmdTestApi.districtStations()?.prompt;
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.prompt?.includes(':guildmate-'), undefined, { timeout: 30_000 });
    const key = await page.evaluate(prompt);
    // The other three sheets, the banner's art and the camera's follow (a lerp) come to rest for the picture.
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-corner.png`) });
    // A phone's card opens by touch: a key press would put the touch deck away.
    if (screen.tag === 'desktop') await page.keyboard.press('e');
    else await page.evaluate(at => void window.__pmdTestApi.openDistrictStation(at), key);
    const visit = page.locator('app-player-card button.visit-home, .player-card button.visit-home');
    await visit.waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => document.querySelector('.player-card .figure-art.sized, .player-card .portrait.sized'), undefined, { timeout: 15_000 });
    console.log(screen.tag, key, await page.evaluate(() => document.querySelector('.player-card').innerText.replace(/\s+/g, ' ')));
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-card.png`) });
    if (screen.tag === 'desktop') {
        await visit.click();
        await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 30_000 });
        console.log('desktop: Visit home walked to', await page.evaluate(() => window.__pmdTestApi.currentScene()));
    }
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        await Promise.all(SCREENS.filter(screen => !ONLY || screen.tag === ONLY).map(screen => shoot(browser, screen)));
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
