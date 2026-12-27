import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, Locator, Page, Route } from '@playwright/test';
import { test as base, expect } from '@playwright/test';
import { WORLD_PRESENCE_KEYS, WorldPlayerCardResponseSchema } from '@singularity/pmd-contracts';
import {
    DUNGEON_ASSETS,
    assetsReachable,
    enterDungeon,
    enterNorth,
    enterSouth,
    openApp,
    playFromMenu,
    waitForHub,
} from '../helpers/boot';
import { waitForPlayerControl, walkerRested } from '../helpers/walk';
import { closeDialog } from '../helpers/close-dialog';
import { hubMenuRow, openHubMenu } from '../helpers/hub-menu';
import { mirrorAssets } from '../helpers/asset-mirror';
import { routeOnlineStanding } from '../helpers/online-standing';
import { BOOT_TIMEOUT_MS } from '../helpers/fixtures';
import { routeTickets, startWorldRelay } from '../helpers/world-relay';
import type { WorldRelay } from '../helpers/world-relay';

/**
 * Two players meet in Zosma, one invites the other into a party, and both
 * wear the same party tag — then one goes away to Tiny Woods and comes back
 * (doc 50 §7.1, §7a.2, §7a.3, §5.1; #1114, replacing #1112). Last, both walk
 * into the Stadium and dance one shared run, which only the world can carry
 * here (doc 26 §10.6, `RHYTHM_TRANSPORT`). Before the dance they meet in
 * Zosma's café (doc 75): one takes it and cooks, alone in the crew's kitchen,
 * and the other orders by real presses, is served, and pays.
 *
 * The wire is the subject, so this is two real clients on a real relay: a
 * local `apps/pmd-world` (`helpers/world-relay.ts`), started with a ticket
 * secret of its own. api-time is not in this loop. The app's
 * `POST /api/pmd/world/ticket` is answered by `page.route` with a ticket that
 * the relay's own mint script signs, and `__pmdTestApi.useWorldRelay` points
 * the client at the relay and lets it ask for a ticket with no account
 * session (`WorldConfigService`, gated on `environment.debugHooks`). Signing
 * in for real would switch on save sync and the rest of the signed-in game,
 * none of which is the subject.
 *
 * The one exception is A, who is signed in from boot, because a player card's
 * server half and its Add friend are a signed-in player's (#4541): the
 * last-known-user hint and a `GET /api/auth/current-user` stub, as
 * `dojo-seal` does, with every other `/api` call a 503 so the account syncs
 * nothing. B stays a guest. The card's two api-time calls are `page.route`
 * stubs in that test, with bodies the contract schemas parse.
 *
 * COLD BOOT (opts out of the shared page in `helpers/fixtures.ts`): two
 * players are two browser contexts, each with its own IndexedDB save, its own
 * party session and its own world seat. The shared page is ONE player, and a
 * relay allows one connection per account, so it cannot be both.
 *
 * Each player is a worker fixture (`playerA` … `playerD`, below) with the
 * suite's boot bound, `BOOT_TIMEOUT_MS`, as its own clock, as every other
 * boot in the suite has: a boot is not charged to a test's 90s. Both
 * stories booted their two players AT ONCE inside a `beforeAll`, which runs on
 * the test's 90s, and on a starved runner that ran out with neither page
 * past `app-root` (Build Site Images 48188431323). Fixtures are set up one at
 * a time, so the two boots no longer compete for the same CPU either. Where
 * the time goes when a boot is slow: the page sits in native code in the
 * game's first WebGL setup (software GL on a CPU quota; 15s to 170s at
 * `Emulation.setCPUThrottlingRate` 6 on the fleet box, 2026-12-09), not in
 * anything this spec does before it.
 *
 * The P2P party link is NOT asserted, and it is cut on purpose. It needs the
 * public nostr signalling relays, which this suite must not depend on, so
 * every WebSocket that is not the local relay is closed as it opens. That
 * turns "don't assert on the link" into "there is no link": the invite, the
 * accept, the shared tag and the away row below all have to arrive over the
 * world, which is the claim (the tag rides world presence, §7a.3). It also
 * keeps the run deterministic — a link that formed on one box and not another
 * would change whose copy of a ghost is drawn and whether A's run launch
 * waits on a teammate.
 *
 * The tests run in order and share the two players; each one is a step of
 * the one story, so a failure names the step. It skips when the checkout has
 * no `apps/pmd-world` beside this app, or when the CDN cannot serve the
 * square and the Tiny Woods floor.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

/** `devices['Desktop Chrome']`'s viewport, as the shared page uses. */
const VIEWPORT = { width: 1280, height: 720 } as const;

interface PlayerSpec {
    /** The account id the ticket carries. */
    sub: string;
    /** The pseudonym the relay stamps on presence and lists in the roster. */
    alias: string;
    starter: { nature: string; species: string };
    /** Signed in from boot (see the header); the account id is `sub`. */
    signedIn?: boolean;
}

const A_SPEC: PlayerSpec = {
    sub: '9001',
    alias: 'Brave Charmander #9001',
    starter: { nature: 'Docile', species: 'Charmander' },
    signedIn: true,
};
const B_SPEC: PlayerSpec = {
    sub: '9002',
    alias: 'Calm Bulbasaur #9002',
    starter: { nature: 'Docile', species: 'Bulbasaur' },
};

interface Player extends PlayerSpec {
    context: BrowserContext;
    page: Page;
    /** What the page has received on its world socket (`listenToRelay`). */
    wire: RelayWire;
}

/**
 * Every text frame the page received on its CURRENT world socket, in the
 * order the relay sent them: one socket is one TCP stream, and CDP reports
 * its frames in order. A reload opens a new socket and starts a new list.
 */
interface RelayWire {
    frames: string[];
}

interface RosterEntry {
    id: string;
    alias: string;
    room?: string | null;
    away?: string;
    pt?: string;
}

interface WorldReadout {
    state: { state: string };
    selfId: string | null;
    roster: RosterEntry[];
    partyTag: string | null;
    tagMark: { glyph: string; colour: string } | null;
}

interface GhostReadout {
    peerId: string;
    x: number;
    y: number;
    targetX: number;
    targetY: number;
    walking: boolean;
    label: string;
    labelColour: string;
}

/** `__pmdTestApi.playerCard()`: the player card as it stands (#4541). */
interface CardReadout {
    open: boolean;
    target: { peerId: string; worldPeerId: string | null; name: string } | null;
    openedBy: 'pointer' | 'key';
    focused: boolean;
    visible: boolean;
    rows: string[];
}

/** `__pmdTestApi.peerScreenPoint(peerId)`: a ghost's middle in client px. */
interface PeerPoint {
    x: number;
    y: number;
    onCanvas: boolean;
    onGhost: boolean;
}

/** `__pmdTestApi.rhythmSession()`: the Stadium session's shared run and board. */
interface RhythmReadout {
    activeRun: { runId: string; coordinatorId: string; role: string } | null;
    participants: { peerId: string; self: boolean; name: string | null }[];
}

interface RhythmLobbyReadout {
    lobby: {
        runId: string;
        state: 'open' | 'started' | 'cancelled';
        members: { peerId: string; ready: boolean }[];
    } | null;
}

let relay: WorldRelay | undefined;
let a: Player;
let b: Player;

const world = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.worldState() as WorldReadout);
const ghosts = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.hubGhosts() as GhostReadout[]);
const shareCode = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string | null);
const rhythmSession = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.rhythmSession() as RhythmReadout);
const rhythmLobby = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.rhythmLobby() as RhythmLobbyReadout);
const playerCard = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.playerCard() as CardReadout);

/** Our world peer id, once `welcome` has given us one. */
async function worldId(player: Player): Promise<string> {
    const id = (await world(player.page)).selfId;
    expect(id, `${player.alias} has no world peer id`).not.toBeNull();
    return id!;
}

/**
 * Close every socket the page opens that is not the local relay: the P2P
 * party's public signalling relays, above all. See the header.
 */
async function cutPartySignalling(context: BrowserContext): Promise<void> {
    await context.routeWebSocket(
        url => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
        socket => socket.close(),
    );
}

/** api-time's `GET /api/pmd/population` body (`PopulationResponseSchema`), for the Zosma row's counts. */
const POPULATION = { online: 37, inTown: 2, totalPlayers: 900, totalTrainers: 1234, at: '2026-11-03T12:00:00.000Z' };

/** A returning player's last-known-user hint: an id, never a credential. */
const LAST_USER_HINT_KEY = 'pmd-auth-last-user';

const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/**
 * A signed-in player with nobody to sync with (see the header): the cookie
 * session's restore answered, every other `/api` call a 503. Registered
 * before the ticket and population stubs, which win because Playwright runs
 * the LAST matching route first.
 */
/**
 * api-time's answer for B's card (`POST /api/pmd/players/world-card`): a
 * stranger with a team name of their own and no request either way.
 */
const B_CARD = WorldPlayerCardResponseSchema.parse({
    card: { teamName: 'Team Leafage', alias: B_SPEC.alias, aliasAvatar: 'Bulbasaur', leaderSpecies: 'Bulbasaur', rankTier: 2 },
    stats: { leaderLevel: 5, dungeonsCleared: 3, registered: 12, joinedAt: '2026-10-01T00:00:00.000Z' },
    relation: 'none',
});

async function signIn(context: BrowserContext, spec: PlayerSpec): Promise<void> {
    const id = Number(spec.sub);
    await context.addInitScript(([key, user]) => {
        localStorage.setItem(key, JSON.stringify({ id: user }));
    }, [LAST_USER_HINT_KEY, id] as const);
    await context.route('**/api/**', route => json(route, 503, {}));
    await context.route('**/api/auth/current-user', route => json(route, 200, { id, email: `${id}@example.test` }));
    await routeOnlineStanding(context);
}

/** A cold context on the square, pointed at the relay — or null with no CDN. */
async function bootPlayer(browser: Browser, spec: PlayerSpec, to: WorldRelay): Promise<Player | null> {
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    await mirrorAssets(context);
    await cutPartySignalling(context);
    if (spec.signedIn) await signIn(context, spec);
    await routeTickets(context, to, spec);
    await context.route('**/api/pmd/population', route =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(POPULATION) }),
    );
    const page = await context.newPage();
    const wire = listenToRelay(page, to);
    await openApp(page);
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    await page.evaluate((url: string) => (window as any).__pmdTestApi.useWorldRelay(url), to.url);
    await playFromMenu(page, { starter: spec.starter });
    return { ...spec, context, page, wire };
}

/** A story's relay, or why there is none here. */
type RelaySeat = { relay: WorldRelay } | { skip: string };

/** One player of a story, booted and standing on the square, or why not. */
type PlayerSeat = { player: Player } | { skip: string };

/** The relay a story's players are pointed at: built, started, and stopped at the end. */
async function relaySeat(use: (seat: RelaySeat) => Promise<void>): Promise<void> {
    // Its counts every second, for the café's last word: no strike on either player.
    const started = await startWorldRelay({ statsEveryMs: 1_000 });
    if ('unavailable' in started) {
        await use({ skip: `no local Zosma relay: ${started.unavailable}` });
        return;
    }
    try {
        await use({ relay: started.relay });
    } finally {
        await started.relay.stop();
    }
}

/** One cold boot on the boot's own clock (the header); the context goes with the worker. */
async function playerSeat(
    browser: Browser,
    spec: PlayerSpec,
    relaySeated: RelaySeat,
    use: (seat: PlayerSeat) => Promise<void>,
): Promise<void> {
    if ('skip' in relaySeated) {
        await use(relaySeated);
        return;
    }
    const player = await bootPlayer(browser, spec, relaySeated.relay);
    if (!player) {
        await use({ skip: 'game asset CDN unreachable here (the square and Tiny Woods)' });
        return;
    }
    try {
        await use({ player });
    } finally {
        // A story's afterAll closes it first; a second close does nothing.
        await player.context.close();
    }
}

/** Skip the story unless every seat it needs is filled; its players, in order. */
function seated(seats: readonly (RelaySeat | PlayerSeat)[]): void {
    for (const seat of seats) test.skip('skip' in seat, 'skip' in seat ? seat.skip : '');
}

const C_SPEC: PlayerSpec = { sub: '9101', alias: 'Bold Squirtle #9101', starter: { nature: 'Docile', species: 'Squirtle' } };
const D_SPEC: PlayerSpec = { sub: '9102', alias: 'Quiet Pikachu #9102', starter: { nature: 'Docile', species: 'Pikachu' } };

/**
 * The two stories' relays and players, as worker fixtures (the header): each
 * boot on `BOOT_TIMEOUT_MS`, one after another, set up when the story's
 * `beforeAll` first asks for them. `--grep @smoke` therefore boots only the
 * chat story's two.
 */
const test = base.extend<object, {
    partyRelay: RelaySeat;
    playerA: PlayerSeat;
    playerB: PlayerSeat;
    chatRelay: RelaySeat;
    playerC: PlayerSeat;
    playerD: PlayerSeat;
}>({
    partyRelay: [
        // eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern
        async ({}, use) => relaySeat(use),
        { scope: 'worker' },
    ],
    playerA: [async ({ browser, partyRelay }, use) => playerSeat(browser, A_SPEC, partyRelay, use), { scope: 'worker', timeout: BOOT_TIMEOUT_MS }],
    playerB: [async ({ browser, partyRelay }, use) => playerSeat(browser, B_SPEC, partyRelay, use), { scope: 'worker', timeout: BOOT_TIMEOUT_MS }],
    chatRelay: [
        // eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern
        async ({}, use) => relaySeat(use),
        { scope: 'worker' },
    ],
    playerC: [async ({ browser, chatRelay }, use) => playerSeat(browser, C_SPEC, chatRelay, use), { scope: 'worker', timeout: BOOT_TIMEOUT_MS }],
    playerD: [async ({ browser, chatRelay }, use) => playerSeat(browser, D_SPEC, chatRelay, use), { scope: 'worker', timeout: BOOT_TIMEOUT_MS }],
});

/** Record what the page receives on its world socket (`RelayWire`), from before the socket opens. */
function listenToRelay(page: Page, to: WorldRelay): RelayWire {
    const wire: RelayWire = { frames: [] };
    page.on('websocket', socket => {
        if (!socket.url().startsWith(to.url)) return;
        const frames: string[] = [];
        wire.frames = frames;
        socket.on('framereceived', ({ payload }) => {
            if (typeof payload === 'string') frames.push(payload);
        });
    });
    return wire;
}

/**
 * The world roster, the way a player opens it: Escape, the menu's Zosma &
 * Reports row (a page here: the e2e build has a server and the relay), then
 * its Zosma row. `openHubMenu` presses Escape once the menu would
 * open, never again once it has: Escape is the MENU's key and would close it.
 */
async function openRoster(page: Page): Promise<Locator> {
    await openHubMenu(page);
    await hubMenuRow(page, 'Zosma & Reports').click();
    await hubMenuRow(page, 'Zosma').click();
    const roster = page.locator('app-world-roster-dialog');
    await expect(roster).toBeVisible();
    return roster;
}

async function closeRoster(roster: Locator): Promise<void> {
    await closeDialog(roster);
}

/**
 * From the Guild Grounds, where the café's test left both, into the Stadium:
 * the `stadium` station through its real handler (as `stadium-exit` does).
 */
async function enterStadium(page: Page): Promise<void> {
    await waitForPlayerControl(page, 30_000);
    // Not awaited: the handler resolves after the transition it starts.
    await page.evaluate(() => {
        void (window as any).__pmdTestApi.openDistrictStation('stadium');
    });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'ClubScene');
    await waitForPlayerControl(page, 30_000);
}

/** `__pmdTestApi.cafeState()`: Zosma's café as the relay last sent it here (doc 75). */
interface CafeReadout {
    self: string | null;
    cafe: {
        status: string;
        chef: { peer: string } | null;
        settings: { menu: string[]; open: 0 | 1 };
        orders: { id: string; from: string; dish: string; st: string }[];
    } | null;
}

const cafe = async (page: Page) =>
    ((await page.evaluate(() => (window as any).__pmdTestApi.cafeState())) as CafeReadout).cafe;
/** Carried Poké. */
const money = (page: Page) =>
    page.evaluate(async () => ((await (window as any).__pmdTestApi.campState()) as { money: number }).money);

/** Through the Guild Grounds' café door and past the title card, as `cafe-song-party` walks in. */
async function enterCafe(page: Page): Promise<void> {
    await enterNorth(page);
    await waitForPlayerControl(page, 30_000);
    await page.evaluate(() => void (window as any).__pmdTestApi.openDistrictStation('restaurant'));
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'RestaurantScene');
    const title = page.locator('app-restaurant-title');
    await title.getByRole('button', { name: 'Look around', exact: true }).click();
    await expect(title).toBeHidden();
    await waitForPlayerControl(page, 30_000);
}

/** The café's counter, through its real handler, once the relay has sent this room a café. */
async function openCafeCounter(player: Player): Promise<Locator> {
    await expect.poll(async () => (await cafe(player.page)) !== null, { message: `${player.alias} got no café` }).toBe(true);
    await player.page.evaluate(() => void (window as any).__pmdTestApi.openDistrictStation('zosma-cafe'));
    const counter = player.page.locator('app-zosma-cafe-dialog');
    await expect(counter).toBeVisible();
    return counter;
}

/** Is `peerId` drawn on this player's Stadium floor? */
async function seesOnFloor(viewer: Player, peerId: string): Promise<boolean> {
    const floor = await viewer.page.evaluate(
        () => (window as any).__pmdTestApi.worldGhosts() as { peerId: string }[],
    );
    return floor.some(ghost => ghost.peerId === peerId);
}

/** The star dancer's `[E]` entry — with company, this opens the lobby choices. */
async function dance(player: Player): Promise<void> {
    const started = await player.page.evaluate(() => (window as any).__pmdTestApi.startRhythmRun());
    expect(started, `${player.alias} was not in the Stadium to dance`).toBe(true);
}

/**
 * One roster row, found by the name it lists: the pseudonym here, since a
 * party-mate's row shows their team name only once their P2P presence lands,
 * and this spec cuts the P2P link.
 */
const rosterRow = (roster: Locator, alias: string) =>
    roster.locator('li.row').filter({ has: roster.page().locator('.name', { hasText: alias }) });

/** Is `peerId` drawn in this player's square? */
async function seesGhost(viewer: Player, peerId: string): Promise<boolean> {
    return (await ghosts(viewer.page)).some(ghost => ghost.peerId === peerId);
}

test.describe('Zosma: two players meet, party up, and one goes away and back', () => {
    test.describe.configure({ mode: 'serial' });

    test.beforeAll(({ partyRelay, playerA, playerB }) => {
        seated([partyRelay, playerA, playerB]);
        if ('skip' in partyRelay || 'skip' in playerA || 'skip' in playerB) return;
        relay = partyRelay.relay;
        a = playerA.player;
        b = playerB.player;
    });

    // Early, so the chat story's two do not boot beside these two in one
    // worker; the fixtures' own teardown then finds them closed.
    test.afterAll(async () => {
        await a?.context.close();
        await b?.context.close();
        await relay?.stop();
    });

    test('the Zosma row counts rescue teams and players playing now, and glosses what Zosma is', async () => {
        const roster = await openRoster(a.page);
        const row = roster.locator('app-zosma-row');
        await expect(row.locator('.stats li')).toHaveText(['1,234 rescue teams', '37 playing now']);
        // A short gloss beside the name replaced the "What is Zosma?" disclosure (owner, 2026-11-22).
        await expect(row.locator('.head')).toContainText('(the shared town where players meet)');
        await expect(row.locator('details')).toHaveCount(0);
        await closeRoster(roster);
    });

    test('both players join Zosma from the roster and see each other in the square', async () => {
        for (const player of [a, b]) {
            const roster = await openRoster(player.page);
            // The recommended world's own entry in the list is its one Join (owner 2026-12-09).
            await roster.locator('app-zosma-row li.recommended button.join').click();
            await expect
                .poll(async () => (await world(player.page)).state.state, {
                    message: `${player.alias} never got into the world`,
                })
                .toBe('in');
            await closeRoster(roster);
        }
        const aId = await worldId(a);
        const bId = await worldId(b);

        await expect.poll(() => seesGhost(a, bId), { message: 'A never saw B in the square' }).toBe(true);
        await expect.poll(() => seesGhost(b, aId), { message: 'B never saw A in the square' }).toBe(true);
        // Under the pseudonym the relay stamped, never a team name (§9).
        const bOnA = (await ghosts(a.page)).find(ghost => ghost.peerId === bId);
        expect(bOnA?.label).toContain(b.alias);
    });

    test("A clicks B's ghost: B's card opens, A's walker stays put, Add friend goes out, Escape closes it", async () => {
        const bId = await worldId(b);
        // The card's two api-time calls (#4541). The relay is real, so the
        // token in each body is one it minted for B.
        const cardTokens: string[] = [];
        const friendTokens: string[] = [];
        await a.page.route('**/api/pmd/players/world-card', route => {
            cardTokens.push((route.request().postDataJSON() as { token: string }).token);
            return json(route, 200, B_CARD);
        });
        await a.page.route('**/api/pmd/friends/world', route => {
            friendTokens.push((route.request().postDataJSON() as { token: string }).token);
            return route.fulfill({ status: 204 });
        });

        // Both arrived on the same stone, where a walk to B would go
        // nowhere: B steps a little south first, so a walk would show.
        const bFrom = await walkerRested(b.page);
        expect(bFrom, 'B has no walker in the square').not.toBeNull();
        const placed = await b.page.evaluate(
            ([x, y]: [number, number]) => (window as any).__pmdTestApi.placeWalker(x, y),
            [bFrom!.x, bFrom!.y + 56] as [number, number],
        );
        expect(placed, 'B could not be placed').toBe(true);
        const bAt = await walkerRested(b.page);
        // B's ghost on A's screen has caught up with B and stands still: at
        // B's new spot, since it stood still at the old one too.
        await expect
            .poll(async () => {
                const ghost = (await ghosts(a.page)).find(g => g.peerId === bId);
                return !!ghost && !ghost.walking && Math.hypot(ghost.x - ghost.targetX, ghost.y - ghost.targetY) < 1
                    && Math.hypot(ghost.x - bAt!.x, ghost.y - bAt!.y) < 8;
            }, { message: "B's ghost never came to rest on A's screen" })
            .toBe(true);

        const before = await walkerRested(a.page);
        expect(before, 'A has no walker in the square').not.toBeNull();
        const ghost = (await ghosts(a.page)).find(g => g.peerId === bId)!;
        expect(Math.hypot(ghost.x - before!.x, ghost.y - before!.y), 'B stands too close to A for a walk to show')
            .toBeGreaterThan(24);

        // A real mouse click, through Phaser's own listeners, on B's body.
        const at = await a.page.evaluate(id => (window as any).__pmdTestApi.peerScreenPoint(id) as PeerPoint | null, bId);
        expect(at, "B's ghost is not clickable on A's screen").toMatchObject({ onCanvas: true, onGhost: true });
        await a.page.mouse.click(at!.x, at!.y);

        const card = a.page.getByRole('dialog', { name: b.alias, exact: true });
        await expect(card).toBeVisible();
        // A click moves focus into the card as a key does: the card is modal
        // for the map until it closes (owner 2026-12-06)…
        await expect
            .poll(async () => (await playerCard(a.page)).focused, { message: 'the clicked card never took focus' })
            .toBe(true);
        expect(await playerCard(a.page)).toMatchObject({
            open: true,
            target: { peerId: bId, worldPeerId: bId, name: b.alias },
            openedBy: 'pointer',
            visible: true,
        });
        // …and the click opened the card INSTEAD of walking to B.
        expect(await walkerRested(a.page), "A's walker moved on the click").toEqual(before);

        // B's pseudonym over the team name api-time answered, and Add friend.
        await expect
            .poll(async () => (await playerCard(a.page)).rows, { message: "B's card never showed the server's half" })
            .toEqual(expect.arrayContaining([b.alias, `Rescue team: ${B_CARD.card.teamName}`, 'Add friend']));
        expect(cardTokens, 'the card was asked for once, with a relay token').toHaveLength(1);
        expect(cardTokens[0]).toBeTruthy();

        // A stranger's card carries the world roster row's Invite and Mute & hide (#6461).
        await expect(card.getByRole('button', { name: `Invite ${b.alias} to your party`, exact: true })).toBeVisible();
        await expect(card.getByRole('button', { name: `Mute and hide ${b.alias}`, exact: true })).toBeVisible();

        const add = card.getByRole('button', { name: `Add friend: ${b.alias}`, exact: true });
        await add.click();
        await expect(card.getByText('Request sent', { exact: true })).toBeVisible();
        await expect(add).toBeHidden();
        expect(friendTokens, 'Add friend went out with the token the card came with').toEqual([cardTokens[0]]);

        // Escape is the card's own key, so it needs focus inside: the button
        // that held it is gone, and a pointer player clicks into the card.
        await card.getByRole('heading', { name: b.alias, exact: true }).click();
        expect((await playerCard(a.page)).focused, 'clicking into the card did not focus it').toBe(true);
        await a.page.keyboard.press('Escape');
        await expect(card).toBeHidden();
        expect((await playerCard(a.page)).open).toBe(false);
    });

    test("A invites B from the roster; B accepts and holds A's share code", async () => {
        const roster = await openRoster(a.page);
        await rosterRow(roster, b.alias)
            .getByRole('button', { name: `Invite ${b.alias} to your party` })
            .click();
        await expect(roster.getByText(`Invite sent to ${b.alias}…`)).toBeVisible();
        await closeRoster(roster);

        const code = await shareCode(a.page);
        expect(code, 'inviting created no party on A').not.toBeNull();

        // The prompt names the inviter by pseudonym (§9).
        const prompt = b.page.locator('app-party-invite-dialog');
        await expect(prompt).toContainText(`${a.alias} invites you to their party.`);
        await prompt.getByRole('button', { name: /^accept$/i }).click();
        await expect(prompt).toBeHidden();

        await expect.poll(() => shareCode(b.page), { message: "B never joined A's party" }).toBe(code);
    });

    test("B's ghost on A's screen wears A's party tag — over the world, with no P2P link", async () => {
        const bId = await worldId(b);
        // Nobody reached anybody over P2P (the signalling is cut), so what
        // follows can only have come through the relay.
        for (const player of [a, b]) {
            const peers = await player.page.evaluate(() => (window as any).__pmdTestApi.partyState().peers);
            expect(peers, `${player.alias} linked to a party peer`).toBe(0);
        }
        const mine = await world(a.page);
        expect(mine.partyTag, 'A is in a party, so A has a tag').not.toBeNull();
        expect((await world(b.page)).partyTag).toBe(mine.partyTag);

        // The tag rides B's world presence into A's roster…
        await expect
            .poll(async () => (await world(a.page)).roster.find(entry => entry.id === bId)?.pt, {
                message: "B's world presence never carried the party tag to A",
            })
            .toBe(mine.partyTag);

        // …and onto B's label in A's square: A's glyph, in A's colour.
        const mark = mine.tagMark!;
        await expect
            .poll(async () => {
                const ghost = (await ghosts(a.page)).find(g => g.peerId === bId);
                return ghost ? { prefix: ghost.label.startsWith(`${mark.glyph} `), colour: ghost.labelColour } : null;
            }, { message: "B's label on A's screen never took the party tag" })
            .toEqual({ prefix: true, colour: mark.colour });
    });

    test("A enters Tiny Woods: B's roster reads away and A's ghost leaves B's square", async () => {
        const aId = await worldId(a);
        await enterDungeon(a.page);

        const roster = await openRoster(b.page);
        await expect(rosterRow(roster, a.alias).locator('.where')).toHaveText('away (Tiny Woods)');
        await closeRoster(roster);
        await expect.poll(() => seesGhost(b, aId), { message: "A's ghost stayed in B's square" }).toBe(false);
    });

    test('A leaves the run and reappears in the square', async () => {
        const aId = await worldId(a);
        const left = await a.page.evaluate(() => (window as any).__pmdTestApi.leaveDungeon());
        expect(left, 'A was not on a floor to leave').toBe(true);
        await waitForHub(a.page);

        await expect.poll(() => seesGhost(b, aId), { message: 'A never came back to B\'s square' }).toBe(true);
        await expect
            .poll(async () => (await world(b.page)).roster.find(entry => entry.id === aId)?.away, {
                message: "B's roster still has A away",
            })
            .toBeUndefined();
    });

    test("A takes Zosma's café and opens it; B orders a dish by keyboard", async () => {
        const aId = await worldId(a);
        const bId = await worldId(b);
        // The step before left Tiny Woods by the debug exit, which parks the
        // run, so A's square put up its expedition board; its X (the board's
        // one Close, #6130) keeps it parked.
        const board = a.page.locator('app-expedition-board-dialog');
        await board.locator('[data-pmd-frame-close]').click();
        await expect(board).toBeHidden();
        // Whoever runs it has worked Spinda's shift; a visitor needs the door and the price.
        await a.page.evaluate(() => (window as any).__pmdTestApi.restaurantTutorialDone());
        await b.page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.markStoryBeat('square.restaurant');
            await api.earnMoney(200);
        });
        await Promise.all([enterCafe(a.page), enterCafe(b.page)]);

        const aCounter = await openCafeCounter(a);
        await aCounter.getByRole('button', { name: 'Volunteer as head chef', exact: true }).click();
        // The relay's claim window, its draw, and its offer.
        const offer = a.page.locator('app-zosma-cafe-prompt-dialog');
        await expect(offer).toBeVisible({ timeout: 20_000 });
        await offer.getByRole('button', { name: 'Accept', exact: true }).click();
        for (const { page } of [a, b]) {
            await expect.poll(async () => (await cafe(page))?.chef?.peer, { message: 'A never became head chef' }).toBe(aId);
        }
        await aCounter.getByRole('button', { name: 'Take orders', exact: true }).click();
        await expect.poll(async () => (await cafe(b.page))?.settings.open, { message: 'B never saw it open' }).toBe(1);

        const bCounter = await openCafeCounter(b);
        await expect(bCounter).toContainText(`Run by ${a.alias}`);
        await expect(bCounter).toContainText('Every dish is 80 Poké, paid when it is served.');
        const first = bCounter.getByRole('option').first();
        await first.focus();
        await b.page.keyboard.press('ArrowDown');
        const menu = (await cafe(b.page))!.settings.menu;
        const order = bCounter.getByRole('button', { name: /^Order / });
        await expect(order).toHaveAccessibleName(`Order ${(await bCounter.getByRole('option').nth(1).textContent())!.replace(/[▶·]/g, '').trim()}`);
        await order.press('Enter');
        await expect
            .poll(async () => (await cafe(a.page))?.orders.map(({ from, dish, st }) => ({ from, dish, st })), {
                message: "B's order never reached A",
            })
            .toEqual([{ from: bId, dish: menu[1], st: 'placed' }]);
        await closeDialog(bCounter);
    });

    test('A cooks it alone in the crew kitchen; B is served, pays 80 Poké, and nobody is struck', async () => {
        // A shift on the real clock: the countdown, the guest's walk to a
        // table, the cooking and the walk back, ~40s of the machine's time.
        test.slow();
        const before = await money(b.page);
        const aCounter = a.page.locator('app-zosma-cafe-dialog');
        await aCounter.getByRole('button', { name: "Go to the crew's kitchen", exact: true }).click();
        await expect(aCounter.getByText("You're in the crew's kitchen. Cook the orders at the chef's table.")).toBeVisible();
        await closeDialog(aCounter);

        // The crew bot does the pressing, as in `restaurant.spec.ts`: the café
        // is the subject, and one chef's shift is the case that once took no
        // visitor's order at all.
        await a.page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            api.restaurantBot(true);
            void api.openDistrictStation('chef-table');
        });
        await a.page.locator('app-restaurant-lobby-dialog').getByRole('button', { name: 'Solo', exact: true }).click();
        await expect
            .poll(async () => (await cafe(b.page))?.orders[0]?.st ?? null, { message: "A's kitchen never took B's order", timeout: 45_000 })
            .toBe('cooking');
        const notice = b.page.locator('app-screen-notice');
        await expect(notice).toContainText('was served. You paid 80 Poké.', { timeout: 150_000 });
        expect(await money(b.page)).toBe(before - 80);

        // Alone, the chef may still pause and leave, which gives the café up.
        await a.page.evaluate(() => (window as any).__pmdTestApi.restaurantBot(false));
        await a.page.keyboard.press('Escape');
        const pause = a.page.locator('app-restaurant-pause');
        await pause.getByRole('button', { name: 'Leave', exact: true }).click();
        await a.page.getByRole('alertdialog').getByRole('button', { name: 'Leave', exact: true }).click();
        await expect.poll(async () => (await cafe(b.page))?.status, { message: 'A left and still held the café' }).toBe('vacant');
        // Every café frame of both players, and the relay read each one.
        expect(relay!.strikes()).toEqual({});

        // B walks out the way anybody does: the door's own [E], where they came in.
        await b.page.keyboard.press('e');
        for (const { page } of [a, b]) {
            await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'DistrictNorthScene');
        }
    });

    test('both dance in the Stadium: one shared run over the world, each on the other’s board', async () => {
        const aId = await worldId(a);
        const bId = await worldId(b);
        await Promise.all([enterStadium(a.page), enterStadium(b.page)]);
        // On the floor together, as the world's `club` room has it, before
        // anyone dances: a dancer with nobody to hear starts a run alone.
        await expect.poll(() => seesOnFloor(a, bId), { message: 'A never saw B on the Stadium floor' }).toBe(true);
        await expect.poll(() => seesOnFloor(b, aId), { message: 'B never saw A on the Stadium floor' }).toBe(true);

        // With company, the star offers choices. A opens a lobby, then B
        // joins it before either readies; nobody is playing yet.
        await dance(a);
        const aLobby = a.page.locator('app-rhythm-lobby-panel');
        await expect(aLobby).toHaveAttribute('data-mode', 'choose');
        await aLobby.getByRole('button', { name: 'Open a dance lobby', exact: true }).click();
        await expect(aLobby).toHaveAttribute('data-mode', 'open');

        await dance(b);
        const bLobby = b.page.locator('app-rhythm-lobby-panel');
        await expect(bLobby).toHaveAttribute('data-mode', 'choose');
        await bLobby.getByRole('button', { name: `Join ${a.alias}'s lobby`, exact: true }).click();
        await expect(bLobby).toHaveAttribute('data-mode', 'open');
        const runId = (await rhythmLobby(a.page)).lobby!.runId;
        for (const player of [a, b]) {
            await expect
                .poll(async () => (await rhythmLobby(player.page)).lobby, {
                    message: `${player.alias} never saw both world members waiting in A's lobby`,
                })
                .toMatchObject({
                    runId,
                    state: 'open',
                    members: expect.arrayContaining([
                        expect.objectContaining({ peerId: aId, ready: false }),
                        expect.objectContaining({ peerId: bId, ready: false }),
                    ]),
                });
            expect((await rhythmSession(player.page)).activeRun).toBeNull();
        }

        // B's Ready reaches A over the world before A readies. Both ready
        // starts the shared count-in through the lobby's ordinary path.
        const bReady = bLobby.getByRole('button', { name: 'Ready', exact: true });
        await expect(bReady).toHaveAttribute('aria-pressed', 'false');
        await bReady.click();
        await expect(bReady).toHaveAttribute('aria-pressed', 'true');
        await expect
            .poll(async () => (await rhythmLobby(a.page)).lobby?.members.find(row => row.peerId === bId)?.ready, {
                message: "B's Ready never reached A's lobby",
            })
            .toBe(true);
        const aReady = aLobby.getByRole('button', { name: 'Ready', exact: true });
        await expect(aReady).toHaveAttribute('aria-pressed', 'false');
        await aReady.click();
        await expect
            .poll(async () => (await rhythmSession(a.page)).activeRun?.role, { message: 'A never started a shared run' })
            .toBe('coordinator');
        expect((await rhythmSession(a.page)).activeRun!.runId).toBe(runId);
        await expect
            .poll(async () => (await rhythmSession(b.page)).activeRun?.runId, { message: "B never joined A's run" })
            .toBe(runId);
        // There is no P2P link (see the header): every byte of that came over the relay.
        expect(await a.page.evaluate(() => (window as any).__pmdTestApi.partyState().peers)).toBe(0);

        // One identity each: A coordinates under its WORLD id, and each sees
        // the other's row under that id and the relay's pseudonym.
        expect((await rhythmSession(b.page)).activeRun!.coordinatorId).toBe(aId);
        await expect
            .poll(async () => (await rhythmSession(a.page)).participants.find(row => row.peerId === bId)?.name, {
                message: "B's row never reached A's board",
            })
            .toBe(b.alias);
        await expect
            .poll(async () => (await rhythmSession(b.page)).participants.find(row => row.peerId === aId)?.name, {
                message: "A's row never reached B's board",
            })
            .toBe(a.alias);
        for (const player of [a, b]) {
            const rows = (await rhythmSession(player.page)).participants;
            expect(rows.map(row => row.peerId).sort(), `${player.alias}'s board`).toEqual([aId, bId].sort());
        }
    });
});

/** `__pmdTestApi.chatBubbles()`: one row per bubble the active scene floats. */
interface BubbleReadout {
    speakerId: string;
    text: string;
}

const bubbles = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.chatBubbles() as BubbleReadout[]);
const chatLines = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.chatLog() as { peerId: string; text: string }[]);
const sceneKey = (page: Page) => page.evaluate(() => (window as any).__pmdTestApi.currentScene() as string | null);

/** Is `peerId` drawn where the viewer stands — the square's own ghosts, or any other room's? */
async function seesHere(viewer: Player, peerId: string): Promise<boolean> {
    const hub = (await sceneKey(viewer.page)) === 'HubWorldScene';
    const drawn = await viewer.page.evaluate(
        (inHub: boolean) =>
            ((inHub
                ? (window as any).__pmdTestApi.hubGhosts()
                : (window as any).__pmdTestApi.worldGhosts()) as { peerId: string }[]),
        hub,
    );
    return drawn.some(ghost => ghost.peerId === peerId);
}

/**
 * Proof that the relay is done with everything `speaker` sent so far, and
 * that whatever it sent `listener` because of it is on `listener`'s wire.
 * Answers the frames `listener` received up to that point.
 *
 * Not "wait for my own line to come back": the relay never echoes a frame to
 * its sender (`message` in `apps/pmd-world/src/relay.ts` fans a line out to
 * `member !== session` only). A `card` request IS always answered, to the
 * asker alone, and with `token: null` for a peer in another room (`card`,
 * same file), so this is two of them:
 *
 *  1. The speaker asks for the listener's card. The relay reads one socket's
 *     frames in the order they were sent (`ws.on('message')` in `server.ts`
 *     calls `relay.receive`) and handles each to the end before the next:
 *     `receive` → `frame` → `message` / `card` is synchronous, with no
 *     `await` anywhere in `relay.ts`, and a fan-out is a `socket.send` in
 *     that same call. So by the time the answer leaves, the speaker's
 *     earlier frames have been relayed, or dropped, already.
 *  2. Only then does the listener ask for the speaker's card. Its answer
 *     goes out on the listener's socket after anything step 1's frames put
 *     there, and one socket is one ordered stream.
 *
 * Each answer is waited for on the wire (`RelayWire`), not by the hook's
 * promise, which also settles null when the relay never answers.
 */
async function relayBarrier(speaker: Player, listener: Player): Promise<string[]> {
    await cardRoundTrip(speaker, await worldId(listener));
    return cardRoundTrip(listener, await worldId(speaker));
}

/** One `card` request and the relay's answer to it: every frame the asker's socket received up to and including that answer. */
async function cardRoundTrip(asker: Player, peer: string): Promise<string[]> {
    const frames = asker.wire.frames;
    const from = frames.length;
    await asker.page.evaluate((id: string) => (window as any).__pmdTestApi.worldCardToken(id), peer);
    let answer = -1;
    await expect
        .poll(
            () => (answer = frames.findIndex((frame, i) => i >= from && isCardAnswer(frame, peer))),
            { message: `the relay never answered ${asker.alias}'s card request for ${peer}` },
        )
        .toBeGreaterThanOrEqual(0);
    return frames.slice(0, answer + 1);
}

function isCardAnswer(frame: string, peer: string): boolean {
    try {
        const parsed = JSON.parse(frame) as { t?: unknown; peer?: unknown };
        return parsed.t === 'card' && parsed.peer === peer;
    } catch {
        return false;
    }
}

/** Free text, typed as Team Talk (`sendChat`); waits out the send throttle first. */
async function say(player: Player, text: string): Promise<void> {
    await player.page.waitForFunction(() => (window as any).__pmdTestApi.chatReady() === true);
    const sent = await player.page.evaluate((line: string) => (window as any).__pmdTestApi.sendChat(line), text);
    expect(sent, `${player.alias} could not say "${text}"`).toBe(true);
}

/**
 * The bubble a viewer floats over `speakerId` — the remote player's ghost, or
 * 'self' for the viewer's own walker — once it says `text`.
 */
async function expectBubble(viewer: Player, speakerId: string, text: string, where: string): Promise<void> {
    await expect
        .poll(async () => (await bubbles(viewer.page)).map(b => ({ speakerId: b.speakerId, text: b.text })), {
            message: `${viewer.alias} never floated "${text}" over ${speakerId} in ${where}`,
            timeout: 15_000,
        })
        .toContainEqual({ speakerId, text });
}

/**
 * Evidence for the owner: the viewer's screen with the bubble up. Attached to
 * the report, and also written to `PMD_CHAT_SHOT_DIR` when that is set.
 */
async function shoot(viewer: Player, name: string): Promise<void> {
    const body = await viewer.page.screenshot();
    await test.info().attach(name, { body, contentType: 'image/png' });
    const dir = process.env['PMD_CHAT_SHOT_DIR'];
    if (dir) {
        mkdirSync(dir, { recursive: true });
        await viewer.page.screenshot({ path: path.join(dir, `${name}.png`) });
    }
}

/** Into the world from the roster, as a player does. */
async function joinWorld(player: Player): Promise<void> {
    const roster = await openRoster(player.page);
    await roster.locator('app-zosma-row li.recommended button.join').click();
    await expect
        .poll(async () => (await world(player.page)).state.state, {
            message: `${player.alias} never got into the world`,
        })
        .toBe('in');
    await closeRoster(roster);
}

/**
 * Wait until this player's town map is staged: the moment it starts to say
 * where the player stands and to float bubbles over who stands there.
 *
 * `waitForPlayerControl` is not that moment. `DistrictScene` (the square
 * included) hands the walker its input as soon as the walker is built, but it
 * mounts the chat layer and starts `syncPresence` (the `location`, then the
 * relay's `room` join) only once `onDistrictCreate` has staged the map, which
 * awaits a CDN sheet per station keeper: seconds, on a cold cache after a
 * reload. Until then the client still reports the room it came from, a line
 * it says gets no bubble, and the map is held invisible, so a real player is
 * not "here" yet either. The `[E]` prompt (`districtStations().promptReady`)
 * is built in the same synchronous step, so it is the readable signal.
 *
 * CI run 39651760110 caught it on the Guild Grounds: both players had control
 * at once, but neither sent `room: north` for another 6.5-8.5s, and D's 10s
 * look for C ran out while C's ghost was still loading its sheet. The 30s is
 * the arrival bound `waitForPlayerControl` already gives a map.
 */
async function waitForMapStaged(player: Player): Promise<void> {
    await player.page.waitForFunction(
        () => (window as any).__pmdTestApi.districtStations()?.promptReady === true,
        undefined,
        { timeout: 30_000 },
    );
}

/**
 * Back to the square from any town map: a reload and Play, which starts on
 * the square, then the world again. The Landing cannot launch a run, and its
 * road home is a walk (`landing-round-trip`'s subject), so this is the warp.
 *
 * The world comes back on its own, with no Join: the player was in Zosma
 * when the page went, so the square's `onDistrictReady` reopens the world
 * `pmd.world.rejoin` remembered (doc 50 §7a.6, `PartyRejoinService.
 * rejoinWorld`). That runs in the same synchronous step that builds the `[E]`
 * prompt, so once `waitForMapStaged` returns the rejoin is under way.
 *
 * This used to open the roster and click Join, which was a race with that
 * rejoin: it won only while the square took longer to stage than the Tab
 * menu took to open. CI run 39694484234 lost it for C (the rejoin fetched
 * its ticket 0.5s before the click), so the roster showed "You are in Zosma
 * (2/50)" and Leave, and the click waited out the whole test for a Join
 * that a player in the world is never offered.
 */
async function backToSquare(player: Player, to: WorldRelay): Promise<void> {
    await openApp(player.page);
    await player.page.evaluate((url: string) => (window as any).__pmdTestApi.useWorldRelay(url), to.url);
    await playFromMenu(player.page, { starter: null });
    await waitForMapStaged(player);
    await expect
        .poll(async () => (await world(player.page)).state.state, {
            message: `${player.alias} never got back into the world after the reload`,
        })
        .toBe('in');
}

/**
 * Chat in Zosma reaches everyone in the same room and floats over the speaker
 * there (owner 2026-10-21: "needs to feel like club penguin"; doc 50 §10.4 B).
 * A room is a town map — the square, the Landing, the Guild Grounds, the
 * Stadium — and a line said in one is never heard in another (§5.1).
 *
 * Two strangers on a real relay, no party and no P2P (see the story above):
 * every line below crossed the world room. Bubbles are canvas text, so the
 * assert is `__pmdTestApi.chatBubbles()`, the scene's own bubble layer.
 */
test.describe('Zosma chat: a line said in a room floats over the speaker on every screen in it', () => {
    test.describe.configure({ mode: 'serial' });

    let chatRelay: WorldRelay | undefined;
    let c: Player;
    let d: Player;

    test.beforeAll(({ chatRelay: seat, playerC, playerD }) => {
        seated([seat, playerC, playerD]);
        if ('skip' in seat || 'skip' in playerC || 'skip' in playerD) return;
        chatRelay = seat.relay;
        c = playerC.player;
        d = playerD.player;
    });

    test.afterAll(async () => {
        await c?.context.close();
        await d?.context.close();
        await chatRelay?.stop();
    });

    test('in the square: a typed line floats over the speaker on both screens, and logs', { tag: '@smoke' }, async () => {
        // The north road opens with the awakening (as `enterStadium` above).
        for (const player of [c, d]) {
            await player.page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
        }
        await joinWorld(c);
        await joinWorld(d);
        await Promise.all([waitForMapStaged(c), waitForMapStaged(d)]);
        const cId = await worldId(c);
        await expect.poll(() => seesHere(d, cId), { message: 'D never saw C in the square' }).toBe(true);

        await say(c, 'hello square');
        await expectBubble(c, 'self', 'hello square', 'the square');
        await expectBubble(d, cId, 'hello square', 'the square');
        expect((await chatLines(d.page)).some(l => l.peerId === cId && l.text === 'hello square')).toBe(true);
    });

    test('a line said on the Landing never reaches the square', async () => {
        const cId = await worldId(c);
        await enterSouth(c.page);
        await waitForPlayerControl(c.page, 30_000);
        await waitForMapStaged(c);
        await expect.poll(() => seesHere(d, cId), { message: "C's ghost stayed in D's square" }).toBe(false);

        await say(c, 'only the landing hears this');
        await expectBubble(c, 'self', 'only the landing hears this', 'the Landing');
        // Not a sleep: proof that the relay has handled C's line and that
        // anything it sent D because of it has reached D's page.
        const heard = await relayBarrier(c, d);
        expect(heard.some(frame => frame.includes('only the landing hears this'))).toBe(false);
        expect((await chatLines(d.page)).some(l => l.text === 'only the landing hears this')).toBe(false);
        expect((await bubbles(d.page)).some(b => b.speakerId === cId)).toBe(false);
    });

    test('on the Landing (south): the other player sees the bubble over the speaker', async () => {
        const cId = await worldId(c);
        const dId = await worldId(d);
        await enterSouth(d.page);
        await waitForPlayerControl(d.page, 30_000);
        await waitForMapStaged(d);
        await expect.poll(() => seesHere(d, cId), { message: 'D never saw C on the Landing' }).toBe(true);
        await expect.poll(() => seesHere(c, dId), { message: 'C never saw D on the Landing' }).toBe(true);

        // The Landing's arrival point is its north edge, where a bubble
        // would hang off the top of the view: both step down the path first,
        // side by side, so the screenshot shows the line over its speaker.
        const spawn = await c.page.evaluate(() => (window as any).__pmdTestApi.playerPos() as { x: number; y: number });
        for (const [player, dx] of [[c, -20], [d, 20]] as const) {
            await player.page.evaluate(
                ([x, y]: [number, number]) => (window as any).__pmdTestApi.placeWalker(x, y),
                [spawn.x + dx, spawn.y + 96] as [number, number],
            );
        }
        await say(c, 'hi from the landing!');
        await expectBubble(d, cId, 'hi from the landing!', 'the Landing');
        await shoot(d, 'south-landing-remote-bubble');
        await say(d, 'hey :)');
        await expectBubble(c, dId, 'hey :)', 'the Landing');
    });

    test('at Whiscash Pond: strangers share the pier, and a line typed there floats over its angler', async () => {
        // The world carries an angler only with the lake's keys in its contract (doc 108 §5).
        test.skip(!(WORLD_PRESENCE_KEYS as readonly string[]).includes('fl'), 'the pinned pmd-contracts has no lake keys yet');
        // Not awaited: the handler resolves when the pond closes.
        for (const { page } of [c, d]) {
            await page.evaluate(() => void (window as any).__pmdTestApi.openDistrictStation('pond'));
        }
        for (const { page } of [c, d]) await page.waitForFunction(() => !!(window as any).__pmdTestApi.lakeside);
        const pondOf = ({ page }: Player) => page.getByRole('dialog', { name: 'Whiscash Pond' });
        const count = (player: Player) => pondOf(player).getByRole('button', { name: /^Fishing now: / });
        await expect(count(c)).toHaveText('Fishing now: 1');
        await expect(count(d)).toHaveText('Fishing now: 1');

        // C casts and types at once: every key is in the line, those that strike too.
        await pondOf(c).locator('.lake-action').click();
        await c.page.waitForFunction(() => (window as any).__pmdTestApi.chatReady() === true);
        await c.page.keyboard.press('t');
        await c.page.keyboard.type('the bites are here');
        await c.page.keyboard.press('Enter');
        await expect(pondOf(d).locator('app-lakeside-labels .said')).toHaveText('the bites are here');

        // D's list says who it is, and C is off the pier on leaving it.
        await count(d).click();
        const rows = d.page.getByRole('dialog', { name: 'Fishing now' }).getByRole('listitem');
        await expect(rows).toHaveCount(1);
        await expect(rows).toContainText(c.alias);
        await pondOf(c).getByRole('button', { name: 'Leave', exact: true }).click();
        await expect(rows).toHaveCount(0);
        await expect(count(d)).toHaveText('Fishing now: 0');
    });

    test('on the Guild Grounds (north): both ways, over each ghost', async () => {
        // Two reloads, two Plays and two rejoins before the room is reached.
        test.slow();
        await Promise.all([backToSquare(c, chatRelay!), backToSquare(d, chatRelay!)]);
        const cId = await worldId(c);
        const dId = await worldId(d);
        await Promise.all([enterNorth(c.page), enterNorth(d.page)]);
        await Promise.all([waitForPlayerControl(c.page, 30_000), waitForPlayerControl(d.page, 30_000)]);
        await Promise.all([waitForMapStaged(c), waitForMapStaged(d)]);
        await expect.poll(() => seesHere(d, cId), { message: 'D never saw C on the Guild Grounds' }).toBe(true);
        await expect.poll(() => seesHere(c, dId), { message: 'C never saw D on the Guild Grounds' }).toBe(true);

        await say(c, 'meet me at the stadium');
        await expectBubble(d, cId, 'meet me at the stadium', 'the Guild Grounds');
        await say(d, 'on my way');
        await expectBubble(c, dId, 'on my way', 'the Guild Grounds');
        await shoot(c, 'north-guild-grounds-remote-bubble');
    });

    test('in the Stadium: the dance floor carries it too', async () => {
        const cId = await worldId(c);
        const dId = await worldId(d);
        for (const player of [c, d]) {
            await player.page.evaluate(() => {
                void (window as any).__pmdTestApi.openDistrictStation('stadium');
            });
        }
        for (const player of [c, d]) {
            await player.page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'ClubScene');
            await waitForPlayerControl(player.page, 30_000);
        }
        await expect.poll(() => seesOnFloor(d, cId), { message: 'D never saw C on the Stadium floor' }).toBe(true);
        await expect.poll(() => seesOnFloor(c, dId), { message: 'C never saw D on the Stadium floor' }).toBe(true);

        await say(c, 'lets dance');
        await expectBubble(c, 'self', 'lets dance', 'the Stadium');
        await expectBubble(d, cId, 'lets dance', 'the Stadium');
        await shoot(d, 'north-stadium-remote-bubble');
    });
});
