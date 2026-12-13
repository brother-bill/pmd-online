import type { Browser, Page, Route } from '@playwright/test';
import { expect } from '../helpers/fixtures';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu, waitForFloor } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { routeOnlineStanding } from '../helpers/online-standing';
import { localSignalling } from '../helpers/nostr-relay';
import { recordPeerConnections, selectedPairs, test, useTurnRelay, type TurnRelay } from '../helpers/turn-relay';
import { advanceReadyLine } from '../helpers/tutorial-story';
import { answerStairsPrompt, askStairsAgain, placeStairsBeside, stepToStairsPrompt } from '../helpers/stairs-prompt';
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
 * Both tests take the party into Tiny Woods' arena the way a party gets
 * there: A (the starter) sets off and B follows the runStart broadcast; each
 * member skips the floor counter to the last floor (`jumpToFloor` with
 * `takeStairs: false`), and once each sees the other there both take the
 * stairs, so the party's stairs vote resolves on both and both build the
 * arena together. Then:
 *
 *   1. The guest skips the intro while the host stays on its first line:
 *      the guest holds with "Waiting for <host> to finish the scene", still
 *      in the intro and with no Bidoof of its own. The host reads on.
 *   2. The host skips first while the guest reads: the host's fight is on,
 *      held with "Waiting for <guest> to finish the scene" and no turn
 *      offered, until the guest finishes.
 *
 * A third test is the way home (owner report 2026-12-01, Sentry
 * PMD-ONLINE-J): both players wear a hat, the guest reads the after-battle
 * scene and goes home while the host is still on its first line, and the
 * host follows later. Each leaving dungeon is watched until it shuts down
 * for a live body left on a freed sheet (`watchLiveBodySheets`): the
 * square's entry used to sweep the sheets of the dungeon it was leaving
 * while Phaser still stepped it, the hidden ghost of the teammate kept a
 * frame with no texture, and its hat's rig threw on every frame, so the
 * dungeon never stopped and the square never finished loading.
 *
 * The first test takes those stairs the way a player does, through the
 * stairs prompt (#5511 part 4, the owner's two-client proof that the prompt
 * never splits a party; `takeStairsByPrompt`). Each client lays a staircase
 * beside its own leader (`placeStairs`: stairs are not shared floor state,
 * and the vote carries only the floor number). A steps on and cancels, and
 * B hears nothing and stays put; A asks again and proceeds, and B's log
 * shows the vote; B steps on and cancels inside the vote, and the vote's
 * timer still takes both into the arena together. The other tests keep
 * `advanceFloor`, which skips the prompt.
 *
 * Either way both enter the fight in the same phase with the same two Bidoof
 * and no cutscene body, both take a turn (the round advances on both), the
 * host's board clears through the ordered kill path, each gets the
 * after-battle scene once, and the guest's Return to town lands in the
 * square while the host is still in the arena.
 *
 * COLD BOOT, twice, in contexts of their own, for `dojo-seal`'s reasons: two
 * players, each with their own save, account session (stubbed: every other
 * `/api` a 503) and party session, paired over real WebRTC through the
 * worker's loopback TURN relay (`helpers/turn-relay.ts`) with the six pinned
 * signaling relays answered in-process (`helpers/nostr-relay.ts`). They boot
 * once, in `beforeAll`, and both tests play on that pair. `test.slow()` on
 * each test: a boss intro, a fight and an outro on two clients.
 *
 * The boot has the project's 90s, as `zosma-party`'s two-player boot does,
 * and NO `test.slow()` of its own. A `beforeAll` runs inside the first test's
 * `TestInfo`, and Playwright marks a `TestInfo` slow once: a `test.slow()` in
 * the hook tripled the hook's own slot and spent the mark, so the first
 * test's `test.slow()` did nothing and its body ran on 90s (job 7409's
 * timeout of the first test; on a loaded box the second test, run alone,
 * timed out the same way at 1.5m, mid-outro, with every wait answering).
 * Two boots and the pairing took 41s on two CPUs shared with two busy loops.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

interface PlayerSpec {
    user: number;
    starter: { nature: string; species: string };
}

interface Player extends PlayerSpec {
    page: Page;
    /** Uncaught page errors, for the co-op return test (PMD-ONLINE-J). */
    errors: string[];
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
/** How long two pages on one machine may take to pair, signaling included. */
const LINK_BOUND_MS = 45_000;
const OUTRO_LINE = EN.story.guardian.outro['1'];
/** The log line a teammate's stairs vote puts in everyone else's log, up to its countdown. */
const VOTE_LINE = EN.dungeon.log.party['stairs-vote'].split('{{')[0];
/** The stairs prompt's note while a vote is open, up to its countdown. */
const VOTE_NOTE = EN.story.dungeon.stairs.vote.split('{{')[0];
/** The line a Cancel on the stairs leaves in the canceling player's own log. */
const STAYED_LINE = EN.dungeon.log.stairs.stayed;
const LAST_USER_HINT_KEY = 'pmd-auth-last-user';

const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const scene = async (page: Page): Promise<SceneReadout> => {
    const readout = await page.evaluate(() => (window as any).__pmdTestApi.partyScene() as SceneReadout | null);
    expect(readout, 'a party scene readout on the floor').not.toBeNull();
    return readout!;
};
const storyBox = (page: Page) => page.locator('app-story-text-dialog');
const sceneWait = (page: Page) => page.getByTestId('party-scene-wait');

async function bootPlayer(
    browser: Browser, spec: PlayerSpec, signalling: ReturnType<typeof localSignalling>, relay: TurnRelay,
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
    await routeOnlineStanding(context);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await openApp(page);
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    await playFromMenu(page, { starter: spec.starter });
    // Team Alakazam's walk-and-talk is what a first Tiny Woods clear starts
    // in the square, and it is not this spec's: the flag is set before any
    // clear, as `boss-encounters` and `pit-mode` set it. It was the second
    // test's first step: thirty lines, fifteen a player read one player
    // after the other, 123s at 6x CPU throttling here (2.1-4.5s a line,
    // every line arriving), so on the deploy runner (run 46745527820) it
    // spent the test's whole 270s inside `standInSquare`.
    await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        return api.arrange(() => api.setStoryFlag('team-alakazam-intro'));
    });
    await useTurnRelay(page, relay);
    return { ...spec, page, errors, close: () => context.close() };
}

async function openPlayTogether(page: Page) {
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
    const dialog = page.locator('app-party-dialog');
    await expect(dialog).toBeVisible();
    return dialog;
}

/**
 * Both players standing in the square with nothing up: where a runStart is
 * followed. Whatever story the square still has to tell (Team Alakazam's,
 * which a first Tiny Woods clear starts, is arranged away at boot) is read
 * to its end first, because leaving mid-scene is not this spec's subject.
 */
async function standInSquare(players: Player[]): Promise<void> {
    for (const { page } of players) {
        for (;;) {
            const state = await page.waitForFunction(() => {
                const api = (window as any).__pmdTestApi;
                // A line a press can act on, as `readUntil` reads it: not an idle box's last one.
                const box = document.querySelector('app-story-text-dialog');
                const line = box?.querySelector('button.advance-hint, .choice-option:not([disabled])')
                    ? box.querySelector('.story-line-sizer')?.getAttribute('data-text') : null;
                if (line) return 'line';
                if (api.currentScene() !== 'HubWorldScene' || api.hubStations()?.promptReady !== true) return false;
                const walker = api.walkerInput();
                if (!walker || walker.cutsceneActive) return false;
                return api.hasOpenDialogs() ? 'dialog' : 'free';
            }).then(handle => handle.jsonValue() as Promise<'line' | 'dialog' | 'free'>);
            if (state === 'free') break;
            if (state === 'dialog') await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
            else await readLine(page);
        }
    }
}

/**
 * A sets off for Tiny Woods (B follows the runStart), and the party takes
 * the last floor's stairs together into the arena. Returns [host, guest].
 */
async function enterArenaTogether(
    a: Player, b: Player, seed: number, stairs: 'prompt' | 'shortcut' = 'shortcut',
): Promise<[Player, Player]> {
    expect(await a.page.evaluate(value => {
        const api = (window as any).__pmdTestApi;
        api.pinNextRunSeed(value);
        return api.enterDungeon('tiny-woods');
    }, seed)).toBe(true);
    for (const player of [a, b]) await waitForFloor(player.page);
    // Each member skips to the last floor; presence then says so.
    for (const player of [a, b]) {
        expect(await player.page.evaluate(() => (window as any).__pmdTestApi.jumpToFloor(99, { takeStairs: false }))).toBe(true);
    }
    for (const player of [a, b]) {
        await player.page.waitForFunction(() => {
            const api = (window as any).__pmdTestApi;
            const floor = api.dungeonState().floorNumber;
            const peers = api.partyPeers() as { floor: number }[];
            return peers.length === 1 && peers[0].floor === floor;
        });
    }
    // …and both take the stairs: the party's vote resolves on both.
    if (stairs === 'prompt') await takeStairsByPrompt(a, b);
    else for (const player of [a, b]) await player.page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());
    for (const player of [a, b]) {
        await player.page.waitForFunction(() => {
            const api = (window as any).__pmdTestApi;
            return api.runState().onBossFloor === true && api.partyScene()?.local === 'intro';
        });
    }
    // One authority: exactly one of the two leads, and its order reached both.
    // Waited for in each page, not with an `expect.poll` over both: on a
    // loaded box one `partyScene()` round trip took 4-5s, so the poll's 10s
    // ran out inside its FIRST pass, whose two reads (A leading, B not, both
    // ordered into the intro) already held (job 7424, run 4's trace).
    for (;;) {
        const leadA = await introLeading(a.page);
        const leadB = await introLeading(b.page);
        if (leadA !== leadB && await introLeading(a.page) === leadA) return leadA ? [a, b] : [b, a];
        // Both claim the scene, or neither does, until the floor's election
        // settles (`FloorSyncService.reevaluateHost`): wait for either to move.
        await Promise.race([introLeading(a.page, leadA), introLeading(b.page, leadB)]);
    }
}

/** This floor's log lines on `page` (`combatTrace`: translated, in order). */
const floorLog = (page: Page) => page.evaluate(() => (window as any).__pmdTestApi.combatTrace().log as string[]);
const voteLines = async (page: Page) => (await floorLog(page)).filter(line => line.startsWith(VOTE_LINE));
const leaderAt = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.dungeonState().player.position as { x: number; y: number });
const floorOf = (page: Page) => page.evaluate(() => {
    const api = (window as any).__pmdTestApi;
    return { floor: api.dungeonState().floorNumber as number, boss: api.runState().onBossFloor as boolean };
});

/**
 * The party takes the last floor's stairs through the stairs prompt (#5511
 * part 4): A cancels (nothing is sent), then proceeds (the vote opens on
 * B), and B cancels inside the vote, which is "not ready", never a veto. The
 * vote's timer takes both down; `enterArenaTogether` waits for both arenas.
 */
async function takeStairsByPrompt(a: Player, b: Player): Promise<void> {
    // The wildlife out of it: a Pokémon in range makes each step a round
    // that waits on the other player, and the subject here is the stairs
    // (`mp-two-clients.mjs` clears both boards the same way).
    for (const player of [a, b]) await player.page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
    // A staircase beside each leader, away from the other player and the
    // other staircase, so neither step meets the other player.
    const [atA, atB] = [await leaderAt(a.page), await leaderAt(b.page)];
    const stairsA = await placeStairsBeside(a.page, [atB]);
    const stairsB = await placeStairsBeside(b.page, [atA, stairsA.at]);
    const floorB = await floorOf(b.page);

    // A steps on and cancels: no vote, so the party never hears of it.
    expect(await stepToStairsPrompt(a.page, stairsA), 'no vote open yet: the prompt has no countdown').toBe('');
    await answerStairsPrompt(a.page, 'cancel');
    await a.page.waitForFunction(line => {
        const api = (window as any).__pmdTestApi;
        return (api.combatTrace().log as string[]).includes(line) && api.playerPromptOpen() === true;
    }, STAYED_LINE);
    expect(await leaderAt(a.page), 'A stays on the stairs').toEqual(stairsA.at);
    expect(await floorOf(a.page), 'A is still on the floor').toEqual(floorB);
    expect(await floorOf(b.page), 'B is still on the floor').toEqual(floorB);
    expect(await voteLines(b.page), 'B never heard of a canceled step').toEqual([]);

    // A asks again from the stairs and proceeds: the vote opens, and B is told.
    expect(await askStairsAgain(a.page), 'still no vote open').toBe('');
    await answerStairsPrompt(a.page, 'proceed');
    await b.page.waitForFunction(
        prefix => ((window as any).__pmdTestApi.combatTrace().log as string[]).some(line => line.startsWith(prefix)),
        VOTE_LINE,
    );
    expect(await voteLines(b.page), 'one vote, told once').toHaveLength(1);

    // B steps on inside the vote: the prompt says the team leaves either
    // way, and B's Cancel only says "not ready".
    expect(await stepToStairsPrompt(b.page, stairsB), 'the vote’s countdown in the note').toContain(VOTE_NOTE);
    await answerStairsPrompt(b.page, 'cancel');
}

/**
 * Whether `page` leads its party scene, once the leader's intro order has
 * reached it; with `not`, once that answer is no longer `not`. One in-page
 * wait on state, with no timeout of its own. A wait that loses
 * `enterArenaTogether`'s race ends at a later state change or when its page
 * closes; `Promise.race` already holds a handler for that rejection.
 */
async function introLeading(page: Page, not?: boolean): Promise<boolean> {
    const settled = await page.waitForFunction(
        (previous: boolean | null) => {
            const s = (window as any).__pmdTestApi.partyScene();
            if (s?.shared?.phase !== 'intro' || s.local !== 'intro') return false;
            return s.leading === previous ? false : { leading: s.leading as boolean };
        },
        not ?? null,
        { polling: 100 },
    ).then(handle => handle.jsonValue() as Promise<{ leading: boolean }>);
    return settled.leading;
}

/** What `readUntil` reads up to: a waiting notice, or a phase of our own. */
type Until = { waiting: string } | { local: 'battle' | 'done' };

/**
 * Read story lines on `page` until `until` holds there: a line when a box
 * is up, otherwise one in-page wait for the next box or for `until`.
 * Returns how many times the after-battle scene's first line came up.
 */
async function readUntil(page: Page, until: Until): Promise<number> {
    let outroLines = 0;
    let lastLine = '';
    for (;;) {
        const state = await page.waitForFunction(
            (want: Until) => {
                const s = (window as any).__pmdTestApi.partyScene();
                const met = 'waiting' in want ? s?.waiting?.messageKey === want.waiting : s?.local === want.local;
                if (met) return { done: true, line: '' };
                const box = document.querySelector('app-story-text-dialog');
                // Only a line a press can act on: Continue, or a reply still
                // to pick. A box that has read out its batch rests IDLE with
                // its last line still in the sizer and neither, until
                // `StorySayService` closes it a task later or hands it the
                // next batch, and an answered party vote's replies stay up
                // disabled until every voter has picked. The last box of a
                // phase gets no next batch, so a reader handed its idle line
                // waited in `advanceReadyLine` for a Continue that never came,
                // to the test's 270s (deploy run 48169425582 on the host's
                // skip, nightly 48134411768 on the guest's): under load the
                // idle box outlived a frame before the phase moved on.
                if (!box?.querySelector('button.advance-hint, .choice-option:not([disabled])')) return false;
                // A box that has just mounted has no line yet: wait for it,
                // or the line it is about to show goes uncounted.
                const line = box.querySelector('.story-line-sizer')?.getAttribute('data-text') ?? '';
                return line ? { done: false, line } : false;
            },
            until,
        ).then(handle => handle.jsonValue() as Promise<{ done: boolean; line: string }>);
        if (state.done) return outroLines;
        if (state.line.includes(OUTRO_LINE) && !lastLine.includes(OUTRO_LINE)) outroLines++;
        lastLine = state.line;
        await readLine(page);
    }
}

/**
 * Advance the story box's line; a choice (Bidoof's savings, a first visit's
 * one) takes its first option. A party vote's replies stay up, disabled,
 * until the other player has picked too, which may be lines away for them:
 * the pick is taken once no reply can be picked again, and `readUntil` waits
 * out the rest.
 */
async function readLine(page: Page): Promise<void> {
    if (await advanceReadyLine(page) === 'choice') {
        await storyBox(page).locator('.choice-option').first().click();
        await expect(storyBox(page).locator('.choice-option:not([disabled])')).toHaveCount(0);
    }
}

/** Both in the fight, in the same phase, on the same board, each offered a turn. */
async function expectSameFight(host: Player, guest: Player): Promise<void> {
    for (const player of [host, guest]) {
        await player.page.waitForFunction(() => {
            const s = (window as any).__pmdTestApi.partyScene();
            return s?.local === 'battle' && s.playerAcceptsActions;
        });
    }
    const [hostFight, guestFight] = [await scene(host.page), await scene(guest.page)];
    expect(hostFight.enemies, 'the two Bidoof on the host').toEqual(['boss-0', 'boss-1']);
    expect(guestFight.enemies, 'the same actors on both boards').toEqual(hostFight.enemies);
    for (const fight of [hostFight, guestFight]) {
        expect(fight.stageActors, 'no cutscene Bidoof left over').toBe(0);
        expect(fight.shared?.phase).toBe('battle');
    }
    await expect(sceneWait(host.page)).toBeHidden();
    await expect(sceneWait(guest.page)).toBeHidden();

    // Both act: each passes its turn, and the round turns over on both.
    const round = async (page: Page) => page.evaluate(() => (window as any).__pmdTestApi.roundState().round as number);
    const before = [await round(host.page), await round(guest.page)];
    for (const player of [host, guest]) await player.page.evaluate(() => (window as any).__pmdTestApi.waitTurn());
    for (const [i, player] of [host, guest].entries()) {
        await player.page.waitForFunction(
            from => ((window as any).__pmdTestApi.roundState().round as number) > from,
            before[i],
        );
    }
}

/** The host's board clears; each plays the after-battle scene once; the guest goes home. */
async function endTogether(host: Player, guest: Player): Promise<void> {
    expect(await host.page.evaluate(() => (window as any).__pmdTestApi.defeatEnemies())).toBe(2);
    const [hostOutros, guestOutros] = await Promise.all([
        readUntil(host.page, { local: 'done' }),
        readUntil(guest.page, { local: 'done' }),
    ]);
    expect(hostOutros, 'the host gets the after-battle scene once').toBe(1);
    expect(guestOutros, 'the guest gets the after-battle scene once').toBe(1);
    for (const player of [host, guest]) expect((await scene(player.page)).endReason).toBe('clear');

    // The guest takes the results' Return to town, and lands in the square.
    await guest.page.locator('app-expedition-results-dialog').getByRole('button', { name: 'Return to town' }).click();
    await guest.page.waitForFunction(() => {
        const api = (window as any).__pmdTestApi;
        return api.currentScene() === 'HubWorldScene' && api.hubStations()?.promptReady === true;
    });
    // The host is still in the arena: a follow would have somewhere to go.
    expect(await host.page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('DungeonScene');
    expect(await guest.page.evaluate(() => (window as any).__pmdTestApi.runState().dungeonId)).toBeNull();
    expect(await guest.page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HubWorldScene');
    // …and the host goes home too, for the next test.
    await host.page.locator('app-expedition-results-dialog').getByRole('button', { name: 'Return to town' }).click();
    await host.page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene');
}

test.describe.configure({ mode: 'serial' });

let a: Player | null = null;
let b: Player | null = null;

test.beforeAll(async ({ browser, turnRelay }) => {
    // No test.slow() here: it would take the first test's (see the header).
    const signalling = localSignalling();
    [a, b] = await Promise.all([
        bootPlayer(browser, A_SPEC, signalling, turnRelay),
        bootPlayer(browser, B_SPEC, signalling, turnRelay),
    ]);
    if (!a || !b) return;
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
    // ICE chose the loopback relay on both ends: any other pair is the host's network.
    for (const player of [a, b]) {
        const pairs = await selectedPairs(player.page);
        expect(pairs, `player ${player.user} has no selected candidate pair`).not.toHaveLength(0);
        for (const pair of pairs) {
            expect([pair.local.type, pair.remote.type], `player ${player.user} paired off the relay`).toEqual(['relay', 'relay']);
        }
    }
});

test.afterAll(async () => {
    await Promise.all([a?.close(), b?.close()]);
});

test('a guest who skips the Bidoof scene waits for the host, then both fight and end it together', async () => {
    test.slow(); // the stairs vote's 10s, then a boss intro, a fight and an outro on two clients
    test.skip(!a || !b, 'game asset CDN unreachable here');
    await standInSquare([a!, b!]);
    const [host, guest] = await enterArenaTogether(a!, b!, 20261128, 'prompt');

    // The guest skips every line; the host stays on its first.
    await storyBox(host.page).waitFor({ state: 'visible' });
    await readUntil(guest.page, { waiting: 'story.party.scene-wait.host' });
    const held = await scene(guest.page);
    expect(held.local, 'the guest is still in the intro, not a fight of its own').toBe('intro');
    expect(held.enemies, 'no Bidoof of the guest’s own').toEqual([]);
    expect(held.shared?.phase).toBe('intro');
    await expect(sceneWait(guest.page)).toBeVisible();
    expect((await scene(host.page)).local, 'the host is still reading').toBe('intro');

    // The host reads on; both fight the same fight, and end it together.
    await readUntil(host.page, { local: 'battle' });
    await expectSameFight(host, guest);
    await endTogether(host, guest);
});

test('a host who skips the Bidoof scene holds the fight until the guest has read it', async () => {
    test.slow(); // a boss intro, a fight and an outro on two clients
    test.skip(!a || !b, 'game asset CDN unreachable here');
    await standInSquare([a!, b!]);
    const [host, guest] = await enterArenaTogether(a!, b!, 20261129);

    // The host skips every line; the guest stays on its first.
    await storyBox(guest.page).waitFor({ state: 'visible' });
    await readUntil(host.page, { waiting: 'story.party.scene-wait.readers' });
    const holding = await scene(host.page);
    expect(holding.local, 'the host has started the fight').toBe('battle');
    expect(holding.playerAcceptsActions, 'but offers no turn while the guest reads').toBe(false);
    await expect(sceneWait(host.page)).toBeVisible();
    // The host's battle order reaches the guest over the link, on its own
    // clock: wait in the guest's page for it to arrive, then check the guest
    // took it while still reading (a single read here raced the delivery).
    const reading = await guest.page.waitForFunction(() => {
        const s = (window as any).__pmdTestApi.partyScene();
        return s?.shared?.phase === 'battle' ? s : false;
    }).then(handle => handle.jsonValue() as Promise<SceneReadout>);
    expect(reading.local, 'the guest is still in its intro').toBe('intro');
    expect(reading.shared?.phase, 'and knows the fight is on').toBe('battle');

    // The guest reads on, straight into the host's fight.
    await readUntil(guest.page, { local: 'battle' });
    await expectSameFight(host, guest);
    await endTogether(host, guest);
});

/** The square is up and taking the walker: what "the square loaded" means here. */
async function squareReady(page: Page): Promise<void> {
    await page.waitForFunction(() => {
        const api = (window as any).__pmdTestApi;
        return api.currentScene() === 'HubWorldScene' && api.hubStations()?.promptReady === true;
    });
}

/** Click Return to town on `player`'s results with its dungeon watched; the square loads and the dungeon kept every sheet. */
async function goHomeWatched(player: Player): Promise<void> {
    expect(await player.page.evaluate(() => (window as any).__pmdTestApi.watchLiveBodySheets())).toBe(true);
    await player.page.locator('app-expedition-results-dialog').getByRole('button', { name: 'Return to town' }).click();
    await squareReady(player.page);
    const report = await player.page.evaluate(() => (window as any).__pmdTestApi.liveBodySheetReport());
    expect(report?.scene).toBe('DungeonScene');
    expect(report?.shutdown, 'the dungeon being left stopped').toBe(true);
    expect(report?.dead, `player ${player.user}: no live body in the dungeon being left lost its sheet`).toEqual([]);
}

test('a party in hats goes home one at a time: each square loads, and each sees the other dressed', async () => {
    test.slow(); // a boss intro, a fight and an outro on two clients
    test.skip(!a || !b, 'game asset CDN unreachable here');
    await standInSquare([a!, b!]);
    for (const player of [a!, b!]) {
        expect(await player.page.evaluate(() => (window as any).__pmdTestApi.equipAccessories(['straw-hat']))).toEqual(['straw-hat']);
        player.errors.length = 0;
    }
    const [host, guest] = await enterArenaTogether(a!, b!, 20261201);
    await Promise.all([readUntil(host.page, { local: 'battle' }), readUntil(guest.page, { local: 'battle' })]);
    await expectSameFight(host, guest);
    expect(await host.page.evaluate(() => (window as any).__pmdTestApi.defeatEnemies())).toBe(2);

    // The guest reads the after-battle scene and goes home; the host is
    // still on its first line, its teammate's ghost hidden behind the scene.
    await storyBox(host.page).waitFor({ state: 'visible' });
    await readUntil(guest.page, { local: 'done' });
    expect((await scene(host.page)).local, 'the host is still in the after-battle scene').toBe('outro');
    await goHomeWatched(guest);
    expect(await host.page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('DungeonScene');

    // The host reads on and follows.
    await readUntil(host.page, { local: 'done' });
    await goHomeWatched(host);

    // Both in the square, each drawing the other in their hat.
    for (const [player, other] of [[host, guest], [guest, host]] as const) {
        const ghost = await player.page.waitForFunction((species: string) => {
            const ghosts = (window as any).__pmdTestApi.worldGhosts() as { species: string; accessories?: string[] }[];
            return ghosts.find(g => g.species === species) ?? false;
        }, other.starter.species).then(handle => handle.jsonValue() as Promise<{ accessories?: string[] }>);
        expect(ghost.accessories, `player ${player.user} draws the other player dressed`).toEqual(['straw-hat']);
    }
    for (const player of [host, guest]) expect(player.errors, `player ${player.user}: no uncaught page error`).toEqual([]);
});
