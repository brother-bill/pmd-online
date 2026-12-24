import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect } from '../helpers/fixtures';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu, waitForFloor } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { localSignalling, type LocalSignalling } from '../helpers/nostr-relay';
import { recordPeerConnections, selectedPairs, test, useTurnRelay, type TurnRelay } from '../helpers/turn-relay';
import EN from '../../public/i18n/en.json';

/**
 * What a party's transport must survive (docs/implementation/trystero-0-27.md):
 * joining, a page of the previous build at the door, the floor host reloading
 * in the middle of a run, and the host going for good.
 *
 *   1. A creates a party and B joins it by its code. A page of Trystero 0.26
 *      announces in it: neither player can link to that page, so both are
 *      told to have it reloaded.
 *   2. They enter Tiny Woods together. The floor's host reloads: the other
 *      keeps the floor and takes it over (host handover), and the reloaded
 *      page comes back into the same party and onto the same floor, which is
 *      a join in the middle of a run. One of the two hosts it.
 *   3. The host closes the page. The one left hosts the floor and plays on.
 *
 * COLD BOOT, twice: two players, each its own context, save and party
 * session, paired over real WebRTC through the worker's TURN relay as
 * `dojo-seal` does. `test.slow()` for the two boots, two dungeon entries and
 * a reload in one test. The rules (who is elected, what a rejoin asks) are
 * unit-tested; the goodbye, the re-pairing and the second handshake are only
 * real between two browsers.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

interface Player {
    name: string;
    context: BrowserContext;
    page: Page;
}

const VIEWPORT = { width: 1280, height: 720 } as const;
/** How long two pages on one machine may take to pair, signaling included. */
const LINK_BOUND_MS = 45_000;

const partyPeers = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.partyPeers().length as number);
const isHost = (page: Page) => page.evaluate(() => (window as any).__pmdTestApi.isFloorHost() as boolean);
const floorOf = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.dungeonState()?.floorNumber as number | undefined);

async function bootPlayer(
    browser: Browser, name: string, species: string, signalling: LocalSignalling, relay: TurnRelay,
): Promise<Player | null> {
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    await mirrorAssets(context);
    await context.addInitScript(recordPeerConnections);
    await signalling.route(context);
    await context.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
    const page = await context.newPage();
    await openApp(page);
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    await playFromMenu(page, { starter: { nature: 'Docile', species } });
    await useTurnRelay(page, relay);
    return { name, context, page };
}

async function expectPeers(player: Player, count: number): Promise<void> {
    await expect
        .poll(() => partyPeers(player.page), { message: `${player.name}'s party never held ${count} other`, timeout: LINK_BOUND_MS })
        .toBe(count);
}

test('a party outlives its host reloading mid-run and leaving, and names a page it cannot link to', async ({ browser, turnRelay }) => {
    test.slow(); // two cold boots, two pairings and two dungeon entries, in one test
    const signalling = localSignalling();
    const [a, b] = await Promise.all([
        bootPlayer(browser, 'A', 'Charmander', signalling, turnRelay),
        bootPlayer(browser, 'B', 'Bulbasaur', signalling, turnRelay),
    ]);
    try {
        test.skip(!a || !b, 'game asset CDN unreachable here');
        if (!a || !b) return;

        // ─── 1. one party, and an old page at its door ───
        const ids: string[] = [];
        for (const { page } of [a, b]) {
            ids.push(await page.evaluate(() => (window as any).__pmdTestApi.partyState().selfId as string));
        }
        await a.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
        const aDialog = a.page.locator('app-party-dialog');
        await aDialog.getByRole('button', { name: /^create a party$/i }).click();
        await expect(aDialog.locator('.code')).toBeVisible();
        const code = await a.page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string);
        await b.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
        const bDialog = b.page.locator('app-party-dialog');
        await bDialog.getByRole('textbox', { name: 'Party code' }).fill(code);
        await bDialog.locator('.join-row').getByRole('button', { name: /^join$/i }).click();
        for (const player of [a, b]) {
            await expectPeers(player, 1);
            for (const pair of await selectedPairs(player.page)) {
                expect([pair.local.type, pair.remote.type], `${player.name} paired off the relay`).toEqual(['relay', 'relay']);
            }
        }
        // The id a page has before any party is the one its teammate knows it by.
        const seen = async (page: Page) =>
            page.evaluate(() => (window as any).__pmdTestApi.partyPeers().map((p: { peerId: string }) => p.peerId) as string[]);
        expect(await seen(a.page)).toEqual([ids[1]]);
        expect(await seen(b.page)).toEqual([ids[0]]);
        for (const { page } of [a, b]) await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());

        await signalling.announceOlderPage(code);
        const line = EN.story.party.join['older-page'].replace('{{code}}', code);
        for (const { page } of [a, b]) {
            const notice = page.locator('app-screen-notice');
            await expect(notice.getByText(line).first()).toBeVisible();
            await notice.getByRole('button').click();
            await expect(notice.getByRole('button')).toBeHidden();
        }

        // ─── 2. the host reloads on the floor ───
        expect(await a.page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            api.pinNextRunSeed(4207);
            return api.enterDungeon('tiny-woods');
        })).toBe(true);
        for (const { page } of [a, b]) await waitForFloor(page);
        await expect.poll(async () => [await isHost(a.page), await isHost(b.page)].filter(Boolean).length).toBe(1);
        const [host, guest] = (await isHost(a.page)) ? [a, b] : [b, a];
        const floor = await floorOf(guest.page);

        await openApp(host.page);
        await expectPeers(guest, 0);
        await expect.poll(() => isHost(guest.page), { message: 'nobody took the floor over' }).toBe(true);
        expect(await floorOf(guest.page)).toBe(floor);

        await useTurnRelay(host.page, turnRelay);
        await host.page.getByRole('option', { name: /^play$/i }).click();
        for (const player of [host, guest]) await expectPeers(player, 1);
        await waitForFloor(host.page);
        expect(await host.page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string)).toBe(code);
        await expect.poll(() => floorOf(host.page), { message: 'the reloaded page is not on the party’s floor' }).toBe(floor);
        await expect.poll(async () => [await isHost(a.page), await isHost(b.page)].filter(Boolean).length).toBe(1);

        // ─── 3. the host goes for good ───
        const [leaving, left] = (await isHost(a.page)) ? [a, b] : [b, a];
        await leaving.page.close({ runBeforeUnload: false });
        await expectPeers(left, 0);
        await expect.poll(() => isHost(left.page), { message: 'the floor has no host' }).toBe(true);
        expect(await floorOf(left.page)).toBe(floor);
    } finally {
        await Promise.all([a?.context.close(), b?.context.close()]);
    }
});
