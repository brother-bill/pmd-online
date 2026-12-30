import type { Browser, Page } from '@playwright/test';
import { expect } from '../helpers/fixtures';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu, waitForFloor } from '../helpers/boot';
import { bootTurns, type BootTurn } from '../helpers/boot-turns';
import { mirrorAssets } from '../helpers/asset-mirror';
import { localSignalling, type LocalSignalling } from '../helpers/nostr-relay';
import { placeStairsBeside } from '../helpers/stairs-prompt';
import { recordPeerConnections, selectedPairs, test, useTurnRelay, type TurnRelay } from '../helpers/turn-relay';
import EN from '../../public/i18n/en.json';

/**
 * A party on a long rescue and its shortcuts (doc 105 §7), on two real
 * clients. A set out: it is Guildmaster and carries a rescue to B86F, whose id
 * puts a shortcut at the stairs of four floors. In order, on one run:
 *
 *   1. B11F: A takes the shortcut and B says no. Both walk down to B12F.
 *   2. Both Save & leave on B12F, and each resumes from their own board, on the
 *      page they left on: one run again, or 3's question would reach nobody.
 *   3. B21F: B says nothing for the question's 20 seconds. Both walk to B22F.
 *   4. B40F: B says yes. Both come out on B51F, on the same map, and B reloads
 *      there and is back on it.
 *   5. Both Save & leave on B51F. B comes back on a new page, A resumes and B
 *      goes with it: the same floor, map and count of skipped floors.
 *   6. B69F: B is down, so it is not asked, and wakes on B81F with 1 HP.
 *   7. On B86F A reaches the fallen team, goes home and is paid in full.
 *
 * What only two browsers show is the seam: the question over the real link,
 * the floor host's word to leave, and two clients that build the landing floor
 * for themselves. The rule, the answers and the refusals are unit-tested
 * (`rescue-shortcut.spec.ts`, `shortcut-party.spec.ts`).
 *
 * Between shortcuts both skip ahead with `jumpToFloor`, so every stop is a real
 * floor reached by its stairs. COLD BOOT, twice, for `dojo-seal`'s reasons: two
 * players, each their own save and party session.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

const DUNGEON = 'crystal-cave-depths';
const TARGET = 86;
/** The id decides the stairs and the lengths (`rescueShortcuts`): B11F, B21F, B40F to B51F, B69F to B81F. */
const RESCUE = {
    id: 'shortcut-party-505', kind: 'daily', type: 'rescue', dungeonId: DUNGEON, targetFloor: TARGET,
    client: 'Eevee', target: 'Eevee', difficulty: 5, reward: { money: 1_234, rp: 100 },
};
const PARTY = EN.story.dungeon.shortcut.party;
const VIEWPORT = { width: 1280, height: 720 } as const;
/** How long two pages on one machine may take to pair, signaling included. */
const LINK_BOUND_MS = 45_000;

interface Player {
    name: string;
    page: Page;
    close(): Promise<void>;
}

async function bootPlayer(
    browser: Browser, name: string, species: string, signalling: LocalSignalling, relay: TurnRelay, turn: BootTurn,
): Promise<Player | null> {
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    await mirrorAssets(context);
    await context.addInitScript(recordPeerConnections);
    await signalling.route(context);
    await context.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
    const page = await context.newPage();
    await turn(() => openApp(page));
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    // On the menu, before the square stands: a write there costs a frame each.
    await page.evaluate(async ({ species, dungeon, rescue }) => {
        const api = (window as any).__pmdTestApi;
        await api.completeQuiz('Docile', species);
        await api.setStoryFlag('team-alakazam-intro');
        await api.markCleared(dungeon);
        await api.resetLevels(100);
        if (!rescue) return;
        const blob = await api.exportSave();
        await api.importSave({ ...blob, profile: { ...blob.profile, rankPoints: 35_000 } });
        if (await api.acceptMission(rescue) !== 'accepted') throw new Error('the rescue was not accepted');
    }, { species, dungeon: DUNGEON, rescue: name === 'A' ? RESCUE : null });
    await playFromMenu(page, { starter: null });
    await useTurnRelay(page, relay);
    return { name, page, close: () => context.close() };
}

/** What the two must agree on: the floor, its map tile by tile, and what this run skipped. */
async function standing(page: Page) {
    return page.evaluate(async dungeon => {
        const api = (window as any).__pmdTestApi;
        const rows: string[] = [];
        for (let y = 0; api.tileAt(0, y); y++) {
            let row = '';
            for (let x = 0, tile = api.tileAt(0, y); tile; tile = api.tileAt(++x, y)) row += tile.type;
            rows.push(row);
        }
        const run = await api.getRunState(dungeon);
        return { floor: api.dungeonState().floorNumber as number, map: rows.join('\n'), shortcuts: run?.shortcuts ?? null };
    }, DUNGEON);
}

/** Wait until every player plays on `floor`, and hold their floors against each other. */
async function togetherOn(players: readonly Player[], floor: number, shortcuts: { skipped: number; landing: number } | null) {
    for (const { page } of players) {
        await page.waitForFunction(want => {
            const api = (window as any).__pmdTestApi;
            return api.dungeonState().floorNumber === want && api.playerPromptReady()
                && api.partyPeers().some((peer: { floor: number }) => peer.floor === want);
        }, floor);
        // The wildlife out of it: one in range makes every step a round that waits on the other player.
        await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
    }
    const [a, b] = [await standing(players[0].page), await standing(players[1].page)];
    expect(a.floor).toBe(floor);
    expect(a.map.length).toBeGreaterThan(100);
    expect(b, 'both stand on one floor, and know of the same shortcuts').toEqual(a);
    expect(a.shortcuts).toEqual(shortcuts);
}

/** Both skip ahead and take the stairs of `floor - 1` together. */
async function goDownTo(players: readonly Player[], floor: number): Promise<void> {
    for (const { page } of players) {
        expect(await page.evaluate(to => (window as any).__pmdTestApi.jumpToFloor(to, { takeStairs: false }), floor)).toBe(true);
    }
    for (const { page } of players) {
        await page.waitForFunction(above =>
            (window as any).__pmdTestApi.partyPeers().some((peer: { floor: number }) => peer.floor === above), floor - 1);
    }
    for (const { page } of players) await page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());
}

/** A steps onto the stairs and picks the shortcut to `landing`. */
async function takeShortcut(page: Page, landing: number): Promise<void> {
    const stairs = await placeStairsBeside(page);
    await page.waitForFunction(() => (window as any).__pmdTestApi.playerPromptOpen() === true);
    await page.keyboard.press(stairs.key);
    const dialog = page.locator('app-shortcut-dialog');
    await dialog.getByRole('button', { name: `Shortcut to B${landing}F` }).click();
    await expect(dialog).toBeHidden();
}

/** Close the page and come back to the party: its room code is remembered, the test's relay is not. */
async function reload(page: Page, relay: TurnRelay): Promise<void> {
    await openApp(page);
    await useTurnRelay(page, relay);
    await page.getByRole('option', { name: /^play$/i }).click();
}

const question = (page: Page) =>
    page.locator('app-confirm-dialog').filter({ has: page.getByRole('heading', { name: PARTY.title, exact: true }) });
const logOf = (page: Page) => page.evaluate(() => (window as any).__pmdTestApi.combatTrace().log as string[]);

test.describe.configure({ mode: 'serial' });

let a: Player | null = null;
let b: Player | null = null;

test.beforeAll(async ({ browser, turnRelay }) => {
    const signalling = localSignalling();
    const turn = bootTurns();
    [a, b] = await Promise.all([
        bootPlayer(browser, 'A', 'Charmander', signalling, turnRelay, turn),
        bootPlayer(browser, 'B', 'Bulbasaur', signalling, turnRelay, turn),
    ]);
    if (!a || !b) return;
    await a.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
    const aDialog = a.page.locator('app-party-dialog');
    await aDialog.getByRole('button', { name: /^create a party$/i }).click();
    await expect(aDialog.locator('.code')).toBeVisible();
    const code = await a.page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string);
    await b.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
    const bDialog = b.page.locator('app-party-dialog');
    await bDialog.getByRole('textbox', { name: 'Party code' }).fill(code);
    await bDialog.locator('.join-row').getByRole('button', { name: /^join$/i }).click();
    for (const { name, page } of [a, b]) {
        await expect
            .poll(() => page.evaluate(() => (window as any).__pmdTestApi.partyPeers().length as number),
                { message: `${name} never met the other player`, timeout: LINK_BOUND_MS })
            .toBe(1);
        for (const pair of await selectedPairs(page)) {
            expect([pair.local.type, pair.remote.type], `${name} paired off the relay`).toEqual(['relay', 'relay']);
        }
        await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
    }
    expect(await a.page.evaluate(dungeon => {
        const api = (window as any).__pmdTestApi;
        api.pinNextRunSeed(20261226);
        return api.enterDungeon(dungeon);
    }, DUNGEON)).toBe(true);
    for (const { page } of [a, b]) await waitForFloor(page);
});

test.afterAll(async () => {
    await Promise.all([a?.close(), b?.close()]);
});

/** A finds the shortcut on `from`, B answers it so, and both walk down one floor. */
async function refusedOn(from: number, landing: number, answer: (page: Page) => Promise<void>): Promise<void> {
    const party = [a!, b!];
    await goDownTo(party, from);
    await togetherOn(party, from, null);
    await takeShortcut(a!.page, landing);
    await expect(question(b!.page)).toContainText(`B${landing}F`);
    await answer(b!.page);
    for (const { page } of party) {
        await page.waitForFunction(line => ((window as any).__pmdTestApi.combatTrace().log as string[]).includes(line),
            EN.dungeon.log.party['shortcut-refused']);
    }
    await expect(question(b!.page)).toBeHidden();
    await togetherOn(party, from + 1, null);
}

test('a no sends the party down the stairs together', async () => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    await refusedOn(11, 28, page => question(page).getByRole('button', { name: PARTY.no }).click());
});

/** Both put the run away from its menu: each keeps their own parked copy, on this page. */
async function saveAndLeave(players: readonly Player[]): Promise<void> {
    for (const { page } of players) {
        await page.keyboard.press('Escape');
        await page.getByRole('option', { name: /rest \(save & leave\)/i }).click();
        await page.getByRole('button', { name: /^save & leave$/i }).click();
    }
}

/** The board opens on arrival in the square, with the parked run on it. */
const resume = (page: Page) =>
    page.locator('app-expedition-board-dialog').getByRole('button', { name: /^resume /i }).click();

test('Save & leave, and each resumes from their own board: one run again', async () => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    const party = [a!, b!];
    await saveAndLeave(party);
    // A first: the rank of whoever sets out again decides the run's shortcuts.
    for (const { page } of party) {
        await resume(page);
        await waitForFloor(page);
    }
    await togetherOn(party, 12, null);
});

// On the run they each resumed: the question B leaves open is the vote reaching the other player.
test('so does no answer', async () => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    await refusedOn(21, 33, async () => undefined);
});

const LANDED = { skipped: 10, landing: 51 };

test('a yes lands the party on one floor, and a member who reloads there is back on it', async ({ turnRelay }) => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    const party = [a!, b!];
    await goDownTo(party, 40);
    await togetherOn(party, 40, null);
    await takeShortcut(a!.page, LANDED.landing);
    await question(b!.page).getByRole('button', { name: PARTY.yes, exact: true }).click();
    await togetherOn(party, LANDED.landing, LANDED);
    const line = EN.dungeon.log.stairs['shortcut-landed'].replace('{{floor}}', '51').replace('{{count}}', '10');
    for (const { page } of party) expect(await logOf(page)).toContain(line);

    await reload(b!.page, turnRelay);
    await waitForFloor(b!.page);
    await togetherOn(party, LANDED.landing, LANDED);
});

test('Save & leave after the landing: the party comes back to the same floor', async ({ turnRelay }) => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    const party = [a!, b!];
    await saveAndLeave(party);
    // B comes back later, on a page of its own: nobody is pulled back into a run they left on the same one.
    await b!.page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene');
    await reload(b!.page, turnRelay);
    for (const { page } of party) {
        await page.waitForFunction(() => {
            const peers = (window as any).__pmdTestApi.partyPeers() as { location: string | null }[];
            return peers.length === 1 && peers[0].location === 'hub';
        });
    }
    // A resumes, and B goes with A.
    await resume(a!.page);
    for (const { page } of party) await waitForFloor(page);
    await togetherOn(party, LANDED.landing, LANDED);
});

test('a member who is down is not asked, and is carried along', async () => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    const party = [a!, b!];
    await goDownTo(party, 69);
    await togetherOn(party, 69, LANDED);
    expect(await b!.page.evaluate(() => (window as any).__pmdTestApi.downSelf())).toBe(true);
    await a!.page.waitForFunction(() => (window as any).__pmdTestApi.downedTeammates().length === 1);
    await takeShortcut(a!.page, 81);
    await togetherOn(party, 81, { skipped: 21, landing: 81 });
    // Wakes with 1 HP and heals about 1/200 of its maximum a turn, so a turn or two may have passed by now.
    const woken = await b!.page.evaluate(() => (window as any).__pmdTestApi.dungeonState().player.stats as { hp: number; maxHp: number });
    expect(woken.hp).toBeGreaterThanOrEqual(1);
    expect(woken.hp).toBeLessThanOrEqual(Math.ceil(woken.maxHp * 0.05));
});

test('the rescue is turned in at home, and pays in full', async () => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    const party = [a!, b!];
    await goDownTo(party, TARGET);
    await togetherOn(party, TARGET, { skipped: 21, landing: 81 });
    const { page } = a!;
    const before = await page.evaluate(() => (window as any).__pmdTestApi.getProfile() as { money: number; rankPoints: number });
    await walkToTheFallenTeam(page, b!.page);
    await page.getByRole('button', { name: EN.story.dungeon['request-leave'].leave, exact: true }).click();
    const results = page.locator('app-expedition-results-dialog');
    await expect(results).toContainText(EN.story.results['floors-skipped'].replace('{{count}}', '21'));
    await results.getByRole('button', { name: 'Return to town' }).click();
    const paid = await page.evaluate(async id => {
        const api = (window as any).__pmdTestApi;
        while ((await api.getMissions()).find((m: { id: string }) => m.id === id)?.status !== 'claimed') {
            await new Promise(requestAnimationFrame);
        }
        const { money, rankPoints } = await api.getProfile();
        return { money, rankPoints };
    }, RESCUE.id);
    expect(paid).toEqual({ money: before.money + RESCUE.reward.money, rankPoints: before.rankPoints + RESCUE.reward.rp });
});

/**
 * Walk the leader, a key press a step, until it stands beside the team it came
 * for. With a Pokémon in range each step is a round, so `teammate` passes its
 * turn in each rather than have the walk wait it out.
 */
async function walkToTheFallenTeam(page: Page, teammate: Page): Promise<void> {
    for (;;) {
        await teammate.evaluate(() => (window as any).__pmdTestApi.waitTurn());
        const step = await page.waitForFunction(() => {
            const api = (window as any).__pmdTestApi;
            const client = api.missionClients()[0];
            if (!client) return { key: null };
            if (api.playerPromptOpen() !== true) return false;
            api.clearEnemies();
            const at = api.dungeonState().player.position as { x: number; y: number };
            const shut = new Set([...api.stairs(), ...api.partyPeers()].map((t: { x: number; y: number }) => `${t.x},${t.y}`));
            const beside = (x: number, y: number) => Math.max(Math.abs(x - client.x), Math.abs(y - client.y)) === 1;
            const from: { x: number; y: number; first: string | null }[] = [{ ...at, first: null }];
            const seen = new Set([`${at.x},${at.y}`]);
            for (const tile of from) {
                if (tile.first && beside(tile.x, tile.y)) return { key: tile.first, at };
                for (const [key, dx, dy] of [['ArrowRight', 1, 0], ['ArrowLeft', -1, 0], ['ArrowDown', 0, 1], ['ArrowUp', 0, -1]] as const) {
                    const [x, y] = [tile.x + dx, tile.y + dy];
                    const name = `${x},${y}`;
                    if (seen.has(name) || shut.has(name) || (x === client.x && y === client.y)) continue;
                    seen.add(name);
                    if (api.tileAt(x, y)?.walkableForLeader) from.push({ x, y, first: tile.first ?? key });
                }
            }
            throw new Error('no way to the fallen team');
        }).then(handle => handle.jsonValue() as Promise<{ key: string | null; at: { x: number; y: number } }>);
        if (!step.key) return;
        await page.keyboard.press(step.key);
        await page.waitForFunction(({ x, y }) => {
            const now = (window as any).__pmdTestApi.dungeonState().player.position;
            return now.x !== x || now.y !== y;
        }, step.at);
    }
}
