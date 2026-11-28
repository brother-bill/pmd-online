import type { Browser, Page, Route } from '@playwright/test';
import { expect } from '../helpers/fixtures';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu, waitForFloor } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { localSignalling, type LocalSignalling } from '../helpers/nostr-relay';
import { recordPeerConnections, test, useTurnRelay, type TurnRelay } from '../helpers/turn-relay';
import { advanceReadyLine } from '../helpers/tutorial-story';
import EN from '../../public/i18n/en.json';

/**
 * A party's boss scene is the floor host's to move (owner report
 * 2026-11-28, `features/multiplayer/lib/scene-sync.ts`).
 *
 * The report: two players at Bidoof, the GUEST skips the dialogue while the
 * host is still reading. The guest could not move and nothing said why; when
 * the host finished, the guest was handed the after-battle scene ("Will you
 * finally listen to me!") while the host was in the fight; the guest saw a
 * third Bidoof; the host waited on the guest's turn for ever; and the guest
 * who left was put back into a frozen copy of the fight.
 *
 *   1. A (the starter) and B form a party through Play Together, and A takes
 *      both into Tiny Woods on one seed; both jump to the guardian's arena.
 *   2. The floor host stays on its first line. The OTHER client reads every
 *      line it is shown, then holds on the white with "Waiting for <host> to
 *      finish the scene": its phase is still the intro, no Bidoof of its own.
 *   3. The host reads on. Both enter the fight in the same phase with the
 *      same actors (the two Bidoof, no cutscene body), and both are offered a
 *      turn.
 *   4. The host's board clears (`clearEnemies`, through the ordered kill
 *      path). Both get the after-battle scene exactly once, after the host's
 *      stream ordered it.
 *   5. The guest leaves for town and stays there while the host is still on
 *      the floor.
 *
 * It is both saves' first visit, as in the report: the full guardian
 * intro, and the outro with Bidoof's savings choice, which each client
 * answers in its own box (the first option; the answer is not the subject).
 *
 * COLD BOOT, twice, in contexts of its own, for `dojo-seal`'s reasons: two
 * players, each with their own save, account session (stubbed: every other
 * `/api` a 503) and party session, paired over real WebRTC through the
 * worker's loopback TURN relay (`helpers/turn-relay.ts`) with the six pinned
 * signaling relays answered in-process (`helpers/nostr-relay.ts`).
 * `test.slow()` because one test boots both, pairs them, and plays a boss
 * intro and outro on both.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

interface PlayerSpec {
    user: number;
    starter: { nature: string; species: string };
}

interface Player extends PlayerSpec {
    page: Page;
    selfId: string;
    close(): Promise<void>;
}

interface SceneReadout {
    sceneId: string;
    local: 'intro' | 'battle' | 'outro' | 'done' | null;
    shared: { sceneId: string; phase: string; step: number } | null;
    leading: boolean;
    stageActors: number;
    enemies: string[];
    playerAcceptsActions: boolean;
    endReason: string | null;
    waiting: { messageKey: string; names: string; canLeave: boolean } | null;
}

const A_SPEC: PlayerSpec = { user: 6301, starter: { nature: 'Docile', species: 'Charmander' } };
const B_SPEC: PlayerSpec = { user: 6302, starter: { nature: 'Docile', species: 'Bulbasaur' } };
const VIEWPORT = { width: 1280, height: 720 } as const;
const SEED = 20261128;
/** How long two pages on one machine may take to pair, signaling included. */
const LINK_BOUND_MS = 45_000;
const OUTRO_LINE = EN.story.guardian.outro['1'];
const LAST_USER_HINT_KEY = 'pmd-auth-last-user';

const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const scene = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.partyScene() as SceneReadout | null);
const storyBox = (page: Page) => page.locator('app-story-text-dialog');

async function bootPlayer(
    browser: Browser, spec: PlayerSpec, signalling: LocalSignalling, relay: TurnRelay,
): Promise<Player | null> {
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    await mirrorAssets(context);
    await context.addInitScript(recordPeerConnections);
    await signalling.route(context);
    await context.addInitScript(([key, id]) => {
        localStorage.setItem(key, JSON.stringify({ id }));
    }, [LAST_USER_HINT_KEY, spec.user] as const);
    await context.route('**/api/**', route => json(route, 503, {}));
    await context.route('**/api/auth/current-user', route =>
        json(route, 200, { id: spec.user, email: `${spec.user}@example.test` }));
    const page = await context.newPage();
    await openApp(page);
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    await playFromMenu(page, { starter: spec.starter });
    await useTurnRelay(page, relay);
    const selfId = await page.evaluate(() => (window as any).__pmdTestApi.partyState().selfId as string);
    return { ...spec, page, selfId, close: () => context.close() };
}

async function openPlayTogether(page: Page) {
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
    const dialog = page.locator('app-party-dialog');
    await expect(dialog).toBeVisible();
    return dialog;
}

/** What `readUntil` reads up to: the waiting notice, or a phase of our own. */
type Until = { waiting: true } | { local: 'battle' | 'done' };

/**
 * Read story lines on `page` until `until` holds there: a line when a box is
 * up, otherwise one in-page wait for the next box or for `until`. Returns
 * how many of the lines read were the after-battle scene's first.
 */
async function readUntil(page: Page, until: Until): Promise<number> {
    let outroLines = 0;
    for (;;) {
        const state = await page.waitForFunction(
            (want: Until) => {
                const s = (window as any).__pmdTestApi.partyScene();
                const met = 'waiting' in want ? s?.waiting !== null && s?.waiting !== undefined : s?.local === want.local;
                if (met) return 'done';
                return document.querySelector('app-story-text-dialog') ? 'box' : false;
            },
            until,
        ).then(handle => handle.jsonValue());
        if (state === 'done') return outroLines;
        if ((await storyBox(page).textContent())?.includes(OUTRO_LINE)) outroLines++;
        if (await advanceReadyLine(page) === 'choice') {
            // Bidoof's savings (the first visit's one choice, a local box).
            const options = storyBox(page).locator('.choice-option');
            await options.first().click();
            await expect(options).toHaveCount(0);
        }
    }
}

test.describe.configure({ mode: 'serial' });

test('a guest who skips the Bidoof scene waits for the host, then both fight and end it together', async ({ browser, turnRelay }) => {
    // FIXME (2026-11-28): the party does not reach the arena together yet.
    // `jumpToFloor` is one client's debug jump, not the party's stairs vote:
    // the second arrival is elected floor host and plays the intro, while the
    // first is left on a black floor with no scene (measured on the fleet box
    // with this spec, one worker). The arena entry needs a party-wide jump
    // (the host's stairs vote to the boss floor) before this can run; every
    // step after it is written against the real `partyScene` readout.
    test.fixme();
    test.slow(); // two cold boots, a WebRTC pairing, a boss intro and outro on both
    const signalling = localSignalling();
    const [a, b] = await Promise.all([
        bootPlayer(browser, A_SPEC, signalling, turnRelay),
        bootPlayer(browser, B_SPEC, signalling, turnRelay),
    ]);
    try {
        test.skip(!a || !b, 'game asset CDN unreachable here');
        if (!a || !b) return;

        // ─── one party, one run ───
        const aDialog = await openPlayTogether(a.page);
        await aDialog.getByRole('button', { name: /^create a party$/i }).click();
        await expect(aDialog.locator('.code')).toBeVisible();
        const code = await a.page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string | null);
        const bDialog = await openPlayTogether(b.page);
        await bDialog.getByRole('textbox', { name: 'Party code' }).fill(code!);
        await bDialog.locator('.join-row').getByRole('button', { name: /^join$/i }).click();
        for (const player of [a, b]) {
            await expect
                .poll(() => player.page.evaluate(() => (window as any).__pmdTestApi.partyPeers().length as number),
                    { message: `player ${player.user} never met the other player`, timeout: LINK_BOUND_MS })
                .toBe(1);
        }
        for (const page of [a.page, b.page]) {
            await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
            // Standing in the square with nothing up: where a runStart is followed.
            await page.waitForFunction(() => {
                const api = (window as any).__pmdTestApi;
                return api.hubStations()?.promptReady === true && !api.hasOpenDialogs();
            });
        }
        // A starts the run; B follows the real runStart broadcast.
        expect(await a.page.evaluate(seed => {
            const api = (window as any).__pmdTestApi;
            api.pinNextRunSeed(seed);
            return api.enterDungeon('tiny-woods');
        }, SEED)).toBe(true);
        for (const player of [a, b]) await waitForFloor(player.page);
        // One at a time: each jump is its own floor build, and the second
        // client must arrive on the arena the first one is already in.
        for (const player of [a, b]) {
            expect(await player.page.evaluate(() => (window as any).__pmdTestApi.jumpToFloor(99))).toBe(true);
            await player.page.waitForFunction(() => (window as any).__pmdTestApi.partyScene()?.local === 'intro');
        }
        // Whoever holds the floor leads the scene; the other is the guest.
        const aLeads = (await scene(a.page))!.leading;
        const host = aLeads ? a : b;
        const guest = aLeads ? b : a;
        await expect.poll(async () => (await scene(guest.page))!.leading).toBe(false);

        // ─── the guest skips every line; the host stays on its first ───
        await storyBox(host.page).waitFor({ state: 'visible' });
        await readUntil(guest.page, { waiting: true });
        const held = (await scene(guest.page))!;
        expect(held.local, 'the guest is still in the intro, not a fight of its own').toBe('intro');
        expect(held.enemies, 'no Bidoof of the guest’s own').toEqual([]);
        expect(held.shared?.phase).toBe('intro');
        expect(held.waiting?.messageKey).toBe('story.party.scene-wait.host');
        await expect(guest.page.getByTestId('party-scene-wait')).toBeVisible();

        // ─── the host reads on; both fight the same fight ───
        await readUntil(host.page, { local: 'battle' });
        for (const player of [host, guest]) {
            await player.page.waitForFunction(() => {
                const s = (window as any).__pmdTestApi.partyScene();
                return s?.local === 'battle' && s.playerAcceptsActions;
            });
        }
        const [hostFight, guestFight] = [(await scene(host.page))!, (await scene(guest.page))!];
        expect(hostFight.enemies).toEqual(['boss-0', 'boss-1']);
        expect(guestFight.enemies, 'the same actors on both boards').toEqual(hostFight.enemies);
        expect(guestFight.stageActors, 'no cutscene Bidoof left over').toBe(0);
        expect(hostFight.stageActors).toBe(0);
        expect(guestFight.shared?.phase).toBe('battle');
        await expect(guest.page.getByTestId('party-scene-wait')).toBeHidden();

        // ─── the host's board clears through the ordered kill path ───
        expect(await host.page.evaluate(() => (window as any).__pmdTestApi.clearEnemies())).toBe(2);
        const [hostOutros, guestOutros] = await Promise.all([
            readUntil(host.page, { local: 'done' }),
            readUntil(guest.page, { local: 'done' }),
        ]);
        expect(hostOutros, 'the host gets the after-battle scene once').toBe(1);
        expect(guestOutros, 'the guest gets the after-battle scene once').toBe(1);
        for (const player of [host, guest]) expect((await scene(player.page))!.endReason).toBe('clear');

        // ─── the guest leaves for town, and stays there ───
        await guest.page.evaluate(() => (window as any).__pmdTestApi.leaveDungeon());
        await guest.page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene');
        // The host is still in the arena; a whereabouts answer would name it.
        expect(await host.page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('DungeonScene');
        await guest.page.waitForFunction(() => (window as any).__pmdTestApi.hubStations()?.promptReady === true);
        expect(await guest.page.evaluate(() => (window as any).__pmdTestApi.runState().dungeonId)).toBeNull();
        expect(await guest.page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HubWorldScene');
    } finally {
        await Promise.all([a?.close(), b?.close()]);
    }
});
