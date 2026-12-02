import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect } from '../helpers/fixtures';
import { DUNGEON_ASSETS, HUB_ENTRY_BEATS, assetsReachable, enterNorth, openApp, playFromMenu } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { localSignalling, type LocalSignalling } from '../helpers/nostr-relay';
import { recordPeerConnections, selectedPairs, test, useTurnRelay, type TurnRelay } from '../helpers/turn-relay';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * Spinda's Café's song, heard by everyone in it (owner 2026-11-26: "the head
 * chef can change the song everyone hears in the cafe"). Two players in one
 * party walk into the café; both name the same head chef (the lowest peer
 * id, the party's one election); the head chef picks a song from the radio's
 * list with real keys and the OTHER client's music changes to it; the other
 * player's own press on the list is refused out loud and changes nothing.
 *
 * COLD BOOT: two players, each its own context, save and party member,
 * paired over real WebRTC through the local TURN relay as `dojo-seal` does
 * (doc 62 §9 lane 7). The rule itself (who is head chef, whose pick plays,
 * a late joiner, a head chef walking out, a run's dial) is unit-tested in
 * `scenes/radio/cafe-song*.spec.ts`; what only two browsers have is the
 * wire: a pick riding party presence from one client into the other's
 * music.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

interface Player {
    name: string;
    context: BrowserContext;
    page: Page;
    selfId: string;
}

interface SongView {
    headChef: string;
    isHeadChef: boolean;
    pick: string;
    playing: string | null;
    listOpen: boolean;
}

const VIEWPORT = { width: 1280, height: 720 } as const;
/** How long two pages on one machine may take to pair, signalling included. */
const LINK_BOUND_MS = 45_000;
/** The café's door is open from the square's restaurant beat on. */
const BEATS = [...HUB_ENTRY_BEATS, 'square.restaurant'];

const song = (page: Page) =>
    page.evaluate(() => ((window as any).__pmdTestApi.restaurantState()?.song ?? null) as SongView | null);
const partyPeers = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.partyPeers().length as number);

async function bootPlayer(
    browser: Browser,
    name: string,
    species: string,
    signalling: LocalSignalling,
    relay: TurnRelay,
): Promise<Player | null> {
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    await mirrorAssets(context);
    await context.addInitScript(recordPeerConnections);
    await signalling.route(context);
    // A guest: nothing here needs the account API.
    await context.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
    const page = await context.newPage();
    await openApp(page);
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    await playFromMenu(page, { starter: { nature: 'Docile', species }, beats: BEATS });
    await useTurnRelay(page, relay);
    const selfId = await page.evaluate(() => (window as any).__pmdTestApi.partyState().selfId as string);
    if (process.env['DIAG_THROTTLE']) {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env['DIAG_THROTTLE']) });
    }
    return { name, context, page, selfId };
}

/** Through the Guild Grounds' door, and past the title card, as `restaurant.spec.ts` walks in. */
async function walkIntoCafe(page: Page): Promise<void> {
    await enterNorth(page);
    await waitForPlayerControl(page, 30_000);
    await page.evaluate(() => {
        void (window as any).__pmdTestApi.openDistrictStation('restaurant');
    });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'RestaurantScene');
    const title = page.locator('app-restaurant-title');
    await expect(title).toBeVisible();
    await title.getByRole('button', { name: 'Look around', exact: true }).click();
    await expect(title).toBeHidden();
    await waitForPlayerControl(page, 30_000);
}

test.describe.configure({ mode: 'serial' });

test("the head chef's song plays for everyone in the café", async ({ browser, turnRelay }) => {
    test.slow(); // two cold boots, a WebRTC pairing and two walks into the café, in one test
    const signalling = localSignalling();
    const [a, b] = await Promise.all([
        bootPlayer(browser, 'A', 'Charmander', signalling, turnRelay),
        bootPlayer(browser, 'B', 'Bulbasaur', signalling, turnRelay),
    ]);
    try {
        test.skip(!a || !b, 'game asset CDN unreachable here');
        if (!a || !b) return;

        // ─── one party, made the way a player makes one ───
        await a.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
        const aDialog = a.page.locator('app-party-dialog');
        await expect(aDialog).toBeVisible();
        await aDialog.getByRole('button', { name: /^create a party$/i }).click();
        await expect(aDialog.locator('.code')).toBeVisible();
        const code = await a.page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string | null);
        expect(code).toMatch(/^[A-Z2-9]{6}$/);
        await b.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
        const bDialog = b.page.locator('app-party-dialog');
        await expect(bDialog).toBeVisible();
        await bDialog.getByRole('textbox', { name: 'Party code' }).fill(code!);
        await bDialog.locator('.join-row').getByRole('button', { name: /^join$/i }).click();
        const joinT0 = Date.now();
        for (const player of [a, b]) {
            try {
            await expect
                .poll(() => partyPeers(player.page), { message: `${player.name} never met the other player`, timeout: LINK_BOUND_MS })
                .toBe(1);
            } catch (e) {
                for (const p of [a, b]) {
                    const log = await p.page.evaluate(() => JSON.stringify((window as any).__pmdTestApi.mpLog())).catch(err => String(err));
                    const pcs = await p.page.evaluate(() => ((window as any).__e2ePeerConnections ?? []).map((pc: RTCPeerConnection) => [pc.connectionState, pc.iceConnectionState, pc.iceGatheringState, pc.signalingState, (pc.localDescription?.sdp.match(/a=candidate/g) ?? []).length, (pc.remoteDescription?.sdp.match(/a=candidate/g) ?? []).length])).catch(err => String(err));
                    console.log(`DIAG ${p.name} ${p.selfId} pcs=${JSON.stringify(pcs)}`);
                    require('fs').writeFileSync(`/tmp/diag-${p.name}.json`, log);
                    const conn = await p.page.evaluate(async () => JSON.stringify(await (window as any).__pmdTestApi.partyConnectivity())).catch(err => String(err));
                    require('fs').writeFileSync(`/tmp/diag-${p.name}-conn.json`, conn);
                }
                throw e;
            }
            console.log(`DIAG ${player.name} met after ${Date.now() - joinT0}ms`);
            for (const pair of await selectedPairs(player.page)) {
                expect([pair.local.type, pair.remote.type], `${player.name} paired off the relay`).toEqual(['relay', 'relay']);
            }
        }
        await a.page.keyboard.press('Escape');
        await b.page.keyboard.press('Escape');
        await expect(aDialog).toBeHidden();
        await expect(bDialog).toBeHidden();

        // ─── both in the café: one head chef, the same on both screens ───
        await Promise.all([walkIntoCafe(a.page), walkIntoCafe(b.page)]);
        const chefId = [a.selfId, b.selfId].sort()[0];
        const chef = chefId === a.selfId ? a : b;
        const cook = chef === a ? b : a;
        for (const player of [a, b]) {
            await expect
                .poll(async () => (await song(player.page))?.headChef, { message: `${player.name} named another head chef` })
                .toBe(chefId);
        }
        expect((await song(chef.page))!.isHeadChef).toBe(true);
        expect((await song(cook.page))!.isHeadChef).toBe(false);

        // ─── the head chef picks with real keys; the cook's café plays it ───
        await chef.page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('cafe-radio');
        });
        const chefList = chef.page.locator('app-song-list-dialog');
        await expect(chefList).toBeVisible();
        const chefRows = chefList.getByRole('option');
        await expect(chefRows.first()).toBeFocused();
        // The last song, so the cook's list opens with its cursor at the far
        // end: only the rows scroll, so the head chef line stays on screen.
        await chef.page.keyboard.press('End');
        await expect(chefRows.last()).toBeFocused();
        await expect(chefRows.last()).toBeInViewport();
        await expect(chefList.locator('.chef')).toBeInViewport();
        await chef.page.keyboard.press('Enter');
        await expect.poll(async () => (await song(chef.page))!.pick, { message: 'the head chef picked nothing' }).not.toBe('');
        const picked = (await song(chef.page))!.pick;
        await expect
            .poll(async () => (await song(cook.page))?.playing, { message: "the cook's café never played the head chef's pick", timeout: 15_000 })
            .toBe(picked);
        await chef.page.keyboard.press('Escape');
        await expect(chefList).toBeHidden();

        // ─── the cook may read the list, but not change the song ───
        await cook.page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('cafe-radio');
        });
        const cookList = cook.page.locator('app-song-list-dialog');
        await expect(cookList).toBeVisible();
        // The cursor opens on the song playing, the last row, scrolled into
        // view inside the list, and the head chef line above it stays put.
        const cookRows = cookList.getByRole('option');
        await expect(cookRows.last()).toBeFocused();
        await expect(cookRows.last()).toBeInViewport();
        await expect(cookList.locator('.chef')).toContainText('Head chef:');
        await expect(cookList.locator('.chef')).toBeInViewport();
        await cook.page.keyboard.press('ArrowUp');
        await cook.page.keyboard.press('Enter');
        // The reason is on screen, not only in the live region.
        await expect(cookList.locator('.notice')).toHaveText('Only the head chef can change the song.');
        await expect(cookList.locator('.notice')).toBeInViewport();
        await expect(cookList.locator('.chef')).toBeInViewport();
        await expect(cookRows.nth((await cookRows.count()) - 2)).toBeInViewport();
        expect((await song(cook.page))!.playing).toBe(picked);
        expect((await song(chef.page))!.playing).toBe(picked);
        await cook.page.keyboard.press('Escape');
        await expect(cookList).toBeHidden();
    } finally {
        await Promise.all([a?.context.close(), b?.context.close()]);
    }
});
