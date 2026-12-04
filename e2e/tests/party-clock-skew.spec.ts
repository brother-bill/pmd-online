import type { Browser, BrowserContext, Locator, Page, Route } from '@playwright/test';
import { coinPrizeForDayKey, gameDayKey, hubVisitorForDayKey } from '@singularity/pmd-contracts';
import { expect } from '../helpers/fixtures';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { bootTurns, type BootTurn } from '../helpers/boot-turns';
import { localSignalling, type LocalSignalling } from '../helpers/nostr-relay';
import { test, useTurnRelay, type TurnRelay } from '../helpers/turn-relay';
import EN from '../../public/i18n/en.json';

/**
 * A player whose device clock is off can still join a party (doc 52 §8; the
 * 2026-12-04 report of a player 47 minutes slow, sat alone in an empty
 * party that the host never saw them join).
 *
 * Trystero's Nostr signaling stamps each event with the sender's clock and
 * subscribes from the receiver's. `helpers/nostr-relay.ts` checks time as
 * the pinned strfry relays do (an ephemeral event over 60 s old or 15 min
 * ahead is refused; `since` filters what a subscription is sent), against
 * the real clock of this process. Each page's clock is skewed by an init
 * script (`Date.now()` and `new Date()`), and `GET /api/pmd/daily` answers
 * with the real time, as api-time would.
 *
 *   1. A (a right clock) creates a party. B, 47 minutes slow with the
 *      server unreachable, joins it: its offers are refused as expired and
 *      neither page meets the other. That is the bug, on the device clock
 *      that is all an offline client has.
 *   2. The server answers again. B leaves and joins once more: the join
 *      waits for `ServerClock`, Trystero signs on the corrected clock
 *      (`provideNostrClock`) and A and B pair.
 *   3. C, 47 minutes FAST, boots with the server answering, is told in Play
 *      Together that its clock is 47 min ahead, joins, and pairs with both.
 *
 * COLD BOOT, three times, in a BROWSER of its own: three players, each its
 * own context with its own clock, save and party session. The shared
 * `{ game }` page has one clock and no party. `test.slow()` for the three
 * boots and three pairings in one test. The pages pair through the worker's
 * loopback TURN relay (`helpers/turn-relay.ts`), as `dojo-seal` does.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

const MINUTE_MS = 60_000;
const SKEW_MS = 47 * MINUTE_MS;
const VIEWPORT = { width: 1280, height: 720 } as const;
/** How long two pages on one machine may take to pair, signaling included. */
const LINK_BOUND_MS = 45_000;
const CLOCK = EN.device_clock;

interface Player {
    name: string;
    context: BrowserContext;
    page: Page;
    /** Make `GET /api/pmd/daily` answer (true) or fail with a 503 (false). */
    serverAnswers(on: boolean): void;
}

const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** api-time's daily answer at the REAL instant, whatever the page's clock says. */
function dailyBody() {
    const now = new Date();
    const dayKey = gameDayKey(now);
    return { dayKey, serverTime: now.toISOString(), visitor: hubVisitorForDayKey(dayKey), coinPrize: coinPrizeForDayKey(dayKey), dayRule: 1 };
}

/** Init script: this page's wall clock runs `skewMs` off the real one. */
function skewClock(skewMs: number): void {
    const Real = Date;
    const now = () => Real.now() + skewMs;
    function Skewed(this: unknown, ...args: unknown[]): unknown {
        if (!new.target) return new Real(now()).toString();
        return args.length === 0 ? new Real(now()) : new (Real as unknown as new (...a: unknown[]) => Date)(...args);
    }
    Skewed.prototype = Real.prototype;
    Skewed.now = now;
    Skewed.parse = Real.parse;
    Skewed.UTC = Real.UTC;
    (globalThis as unknown as { Date: unknown }).Date = Skewed;
}

const partyPeers = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.partyPeers().length as number);
const clockState = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.serverClockState() as { trusted: boolean; offsetMs: number });

async function bootPlayer(
    browser: Browser,
    name: string,
    skewMs: number,
    signalling: LocalSignalling,
    relay: TurnRelay,
    turn: BootTurn,
    serverAnswers: boolean,
): Promise<Player | null> {
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    await mirrorAssets(context);
    await signalling.route(context);
    if (skewMs !== 0) await context.addInitScript(skewClock, skewMs);
    let answering = serverAnswers;
    await context.route('**/api/pmd/daily', route => (answering ? json(route, 200, dailyBody()) : json(route, 503, {})));
    const page = await context.newPage();
    await turn(() => openApp(page));
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    await playFromMenu(page);
    // Before any party room exists: every room this page joins pairs through it.
    await useTurnRelay(page, relay);
    return { name, context, page, serverAnswers: on => { answering = on; } };
}

async function openPlayTogether(page: Page): Promise<Locator> {
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
    const dialog = page.locator('app-party-dialog');
    await expect(dialog).toBeVisible();
    return dialog;
}

async function joinCode(dialog: Locator, code: string): Promise<void> {
    await dialog.getByRole('textbox', { name: 'Party code' }).fill(code);
    await dialog.locator('.join-row').getByRole('button', { name: /^join$/i }).click();
}

async function expectPeers(player: Player, count: number): Promise<void> {
    await expect
        .poll(() => partyPeers(player.page), { message: `${player.name} never met the others`, timeout: LINK_BOUND_MS })
        .toBe(count);
}

test('a player whose clock is 47 minutes off joins a party on the server clock', async ({ browser, turnRelay }) => {
    test.slow(); // three cold boots and three pairings, in one test
    const signalling = localSignalling();
    const turn = bootTurns();
    const [a, b] = await Promise.all([
        bootPlayer(browser, 'A (right clock)', 0, signalling, turnRelay, turn, true),
        bootPlayer(browser, 'B (47 min slow)', -SKEW_MS, signalling, turnRelay, turn, false),
    ]);
    let c: Player | null = null;
    try {
        test.skip(!a || !b, 'game asset CDN unreachable here');
        if (!a || !b) return;

        // ─── A opens a party ───
        const aDialog = await openPlayTogether(a.page);
        await aDialog.getByRole('button', { name: /^create a party$/i }).click();
        await expect(aDialog.locator('.code')).toBeVisible();
        const code = await a.page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string | null);
        expect(code).toMatch(/^[A-Z2-9]{6}$/);

        // ─── 1. B on its own clock: refused as expired, nobody meets ───
        expect((await clockState(b.page)).trusted, 'B reached a server it was not meant to').toBe(false);
        const bDialog = await openPlayTogether(b.page);
        await expect(bDialog.locator('.device-clock-notice'), 'no offset is known yet').toHaveCount(0);
        await joinCode(bDialog, code!);
        await expect
            .poll(() => signalling.refusals().filter(r => r.reason.includes('expired')).length, {
                message: "the relay never refused B's stale signaling",
                timeout: LINK_BOUND_MS,
            })
            .toBeGreaterThan(0);
        const stale = signalling.refusals().find(r => r.reason.includes('expired'))!;
        expect(stale.skewS).toBeLessThan(-(SKEW_MS / 1000) + 60);
        expect(await partyPeers(a.page)).toBe(0);
        expect(await partyPeers(b.page)).toBe(0);

        // ─── 2. the server answers: B joins on its clock, and pairs ───
        b.serverAnswers(true);
        await bDialog.getByRole('button', { name: EN.story.party.dialog.leave }).click();
        const refusedBefore = signalling.refusals().length;
        await joinCode(bDialog, code!);
        await expectPeers(a, 1);
        await expectPeers(b, 1);
        const bClock = await clockState(b.page);
        expect(bClock.trusted).toBe(true);
        expect(Math.abs(bClock.offsetMs - SKEW_MS), `B's measured offset ${bClock.offsetMs} ms`).toBeLessThan(MINUTE_MS / 2);
        expect(signalling.refusals().slice(refusedBefore), 'B signed on the server clock').toEqual([]);

        // ─── 3. C, 47 minutes fast, is told so, and pairs too ───
        c = await bootPlayer(browser, 'C (47 min fast)', SKEW_MS, signalling, turnRelay, turn, true);
        test.skip(!c, 'game asset CDN unreachable here');
        if (!c) return;
        await expect.poll(async () => (await clockState(c!.page)).trusted, { message: 'C never synced its clock' }).toBe(true);
        const cDialog = await openPlayTogether(c.page);
        await expect(cDialog.locator('.device-clock-notice')).toContainText(CLOCK.fast.replace('{{minutes}}', '47'));
        await joinCode(cDialog, code!);
        for (const player of [a, b, c]) await expectPeers(player, 2);
        await expect(cDialog.locator('.device-clock-notice'), 'the notice is for a party nobody has joined').toHaveCount(0);
    } finally {
        await Promise.all([a?.context.close(), b?.context.close(), c?.context.close()]);
    }
});
