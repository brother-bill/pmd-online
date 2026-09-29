import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { test, expect } from '@playwright/test';
import {
    DUNGEON_ASSETS,
    assetsReachable,
    enterDungeon,
    openApp,
    playFromMenu,
    waitForHub,
} from '../helpers/boot';
import { routeTickets, startWorldRelay } from '../helpers/world-relay';
import type { WorldRelay } from '../helpers/world-relay';

/**
 * Two players meet in Zosma, one invites the other into a party, and both
 * wear the same party tag — then one goes away to Tiny Woods and comes back
 * (doc 50 §7.1, §7a.2, §7a.3, §5.1; #1114, replacing #1112).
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
 * COLD BOOT (opts out of the shared page in `helpers/fixtures.ts`): two
 * players are two browser contexts, each with its own IndexedDB save, its own
 * party session and its own world seat. The shared page is ONE player, and a
 * relay allows one connection per account, so it cannot be both.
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

test.describe.configure({ mode: 'serial' });

/** `devices['Desktop Chrome']`'s viewport, as the shared page uses. */
const VIEWPORT = { width: 1280, height: 720 } as const;

interface PlayerSpec {
    /** The account id the ticket carries. */
    sub: string;
    /** The pseudonym the relay stamps on presence and lists in the roster. */
    alias: string;
    starter: { nature: string; species: string };
}

const A_SPEC: PlayerSpec = {
    sub: '9001',
    alias: 'Brave Charmander #9001',
    starter: { nature: 'Docile', species: 'Charmander' },
};
const B_SPEC: PlayerSpec = {
    sub: '9002',
    alias: 'Calm Bulbasaur #9002',
    starter: { nature: 'Docile', species: 'Bulbasaur' },
};

interface Player extends PlayerSpec {
    context: BrowserContext;
    page: Page;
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
    label: string;
    labelColour: string;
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

/** A cold context on the square, pointed at the relay — or null with no CDN. */
async function bootPlayer(browser: Browser, spec: PlayerSpec, to: WorldRelay): Promise<Player | null> {
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    await cutPartySignalling(context);
    await routeTickets(context, to, spec);
    const page = await context.newPage();
    await openApp(page);
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    await page.evaluate((url: string) => (window as any).__pmdTestApi.useWorldRelay(url), to.url);
    await playFromMenu(page, { starter: spec.starter });
    return { ...spec, context, page };
}

/**
 * The world roster, the way a player opens it: Tab, then the menu's Zosma
 * row. Tab is pressed only until the menu answers — once it is up, Tab is the
 * MENU's key and would close it again.
 */
async function openRoster(page: Page): Promise<Locator> {
    const zosma = page.locator('app-hub-menu button.menu-item', { hasText: /^\s*Zosma\s*$/ });
    await expect(async () => {
        if (!(await zosma.isVisible())) await page.keyboard.press('Tab');
        await expect(zosma).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await zosma.click();
    const roster = page.locator('app-world-roster-dialog');
    await expect(roster).toBeVisible();
    return roster;
}

async function closeRoster(roster: Locator): Promise<void> {
    await roster.getByRole('button', { name: /^close$/i }).click();
    await expect(roster).toBeHidden();
}

/** One roster row, found by the pseudonym it lists. */
const rosterRow = (roster: Locator, alias: string) =>
    roster.locator('li.row').filter({ has: roster.page().locator('.alias', { hasText: alias }) });

/** Is `peerId` drawn in this player's square? */
async function seesGhost(viewer: Player, peerId: string): Promise<boolean> {
    return (await ghosts(viewer.page)).some(ghost => ghost.peerId === peerId);
}

test.describe('Zosma: two players meet, party up, and one goes away and back', () => {
    test.beforeAll(async ({ browser }) => {
        const started = await startWorldRelay();
        if ('unavailable' in started) {
            test.skip(true, `no local Zosma relay: ${started.unavailable}`);
            return;
        }
        relay = started.relay;
        const [first, second] = await Promise.all([
            bootPlayer(browser, A_SPEC, relay),
            bootPlayer(browser, B_SPEC, relay),
        ]);
        if (!first || !second) {
            await first?.context.close();
            await second?.context.close();
            test.skip(true, 'game asset CDN unreachable here (the square and Tiny Woods)');
            return;
        }
        a = first;
        b = second;
    });

    test.afterAll(async () => {
        await a?.context.close();
        await b?.context.close();
        await relay?.stop();
    });

    test('both players join Zosma from the roster and see each other in the square', async () => {
        for (const player of [a, b]) {
            const roster = await openRoster(player.page);
            await roster.getByRole('button', { name: /^join$/i }).click();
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
        await expect(rosterRow(roster, a.alias).locator('.where')).toHaveText('away — Tiny Woods');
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
});
