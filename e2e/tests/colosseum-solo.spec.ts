import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterNorth } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';
import { advanceReadyLine } from '../helpers/tutorial-story';
import { BALANCE } from '@pmd-app/shared/config/balance.config';

/**
 * Marowak's Colosseum, solo (doc 64 v2, the army run): the one journey a
 * player takes through it, door to door.
 *
 * The run is unit specs: `colosseum-army-receipt.spec` plays whole runs
 * (the entry fee, the starter pick, the sealed seed, a reload that
 * settles once, the one new Pokémon a bout, Spoils and the stall, hearts,
 * the Final and its bet, the daily cap), `colosseum-run.service.spec` the
 * save seam around it, `colosseum-hud-run.component.spec` the picker and
 * the panels, and
 * `colosseum-presenter-pure.spec` the presenter's waves and budget. What
 * only a browser has is the seam, so this asserts that:
 *
 * - Marowak's dojo dialog has no Colosseum tab (they are separate things,
 *   owner 2026-10-27), and Hitmonchan's gate on the Guild Grounds is a real
 *   scene transition into the arena (the dojo's Gate open, Marowak's line
 *   read);
 * - the run starts for its entry fee (carried Poké drops by exactly that),
 *   and the picker offers three starters; the one clicked is the army
 *   (the pick by Enter and surviving a reload are `colosseum-reload`'s,
 *   the arrows' and the pad's walk `colosseum-hud-run.component.spec`'s);
 * - To the sand opens the placement, and its Start seals a bout the arena
 *   plays out, held on the pause key (P) while it is looked at: it starts
 *   at 1×, the default, and 3× is pressed for the rest of it;
 * - the settle is the sealed winner, once: a win's prize into the purse, a
 *   loss's heart, carried Poké untouched, and a win says its Renown (doc
 *   64 §17); Continue moves the run on to the recruit, and the one new
 *   Pokémon joins the army;
 * - the Kit and Log panels open and close on their real keys (K, L), and the
 *   log still holds the bout after it ends;
 * - How to play opens the Journal on the wiki's Colosseum section (a lazy
 *   chunk, so this is its one browser load over the arena), and Escape
 *   closes only the Journal: focus is back on the button, the run where it
 *   was;
 * - the arena opens in 3D for a player who never chose (owner 2026-10-29;
 *   the 3D view is a lazy chunk, so this is also the one browser load of
 *   it), and its real key (J) puts it down; mid-bout the toggle swaps the
 *   picture to 3D and back without touching the bout. The fixture's reset
 *   chooses 2D for every test, as it does for the home, so this one clears
 *   that choice first (`colosseumRendererPreference`), the way `home-3d`
 *   does;
 * - Leave lands the walker back on the Guild Grounds.
 *
 * It took the smoke tier's Guild Grounds slot from `guild-grounds-round-trip`
 * (owner, 2026-10-22: a new smoke test replaces one): this walks the same
 * north road and opens the same dojo before going on to the arena gate, so it breaks
 * wherever that one broke, and more.
 *
 * Nothing waits on the clock: the bout is waited for by the HUD's stage, and
 * the money by the receipt (`__pmdTestApi.colosseumState`).
 */

interface ColosseumView {
    money: number;
    phase: string | null;
    stage: string;
    run: {
        id: number;
        rev: number;
        bout: number;
        hearts: number;
        purse: number;
        army: { species: string; from: string }[];
        paid: boolean;
        sealed: { bout: number; seed: number } | null;
        last: { bout: number; winner: string | null; outcome: string; prize: number } | null;
    } | null;
    sealedWinner: string | null;
}

/** The entry fee, bout 1's prize and Renown, and the hearts a run starts with, read from the tuning so a retune cannot strand them. */
const ENTRY_FEE = BALANCE.colosseum.entryFee;
const BOUT_1_PRIZE = BALANCE.colosseum.prizes[0]!;
const HEARTS = BALANCE.colosseum.hearts;
const BOUT_1_RENOWN = BALANCE.colosseum.renownPerBout[0]!;

const colosseum = (page: Page): Promise<ColosseumView | null> =>
    page.evaluate(() => (window as any).__pmdTestApi.colosseumState());

async function waitForScene(page: Page, key: string): Promise<void> {
    await page.waitForFunction(
        (want: string) => (window as any).__pmdTestApi.currentScene() === want,
        key,
    );
}

test.describe("Marowak's Colosseum, solo (doc 64 v2)", () => {
    test.describe.configure({ mode: 'serial' });

    test('Hitmonchan\'s gate to the arena, pay in, read How to play, fight bout 1 at 3×, settle once, recruit, leave', { tag: '@smoke' }, async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);

        // The dojo's Gate (Act 1 done), Marowak's first line already
        // spent, and Poké enough for the entry fee.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.markStoryBeat('act1.awakening');
                await api.markStoryBeat('act1.lugia');
                await api.markStoryBeat('square.dojo');
                await api.earnMoney(1000);
            });
            // Open whatever the launch switch says (`BALANCE.colosseum.playerOpen`).
            api.colosseumGate(true);
            // A device that never chose a view, not the reset's 2D.
            api.colosseumRendererPreference.clear();
        });
        expect(await page.evaluate(() => (window as any).__pmdTestApi.colosseumRendererPreference.state()))
            .toEqual({ choice: '3d', stored: null });
        const carriedBefore: number = await page.evaluate(
            async () => (await (window as any).__pmdTestApi.getProfile()).money,
        );

        // ── the dojo stays the dojo; Hitmonchan's gate is the way in ──
        await enterNorth(page);
        await waitForPlayerControl(page, 30_000);
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('dojo');
        });
        // Marowak's returning line, if he has one, then the mat list. Read
        // with `advanceReadyLine`, which presses only a Continue it captured
        // and focused in the page: the loop it replaced pressed Enter
        // whenever the box looked visible, and a press that landed after
        // the line closed went to the dojo dialog opening behind it.
        const dojo = page.locator('app-dojo-dialog');
        for (let line = 0; line < 12; line++) {
            if ((await advanceReadyLine(page, { opens: 'app-dojo-dialog' })) === 'settled') break;
        }
        await expect(dojo).toBeVisible();
        await expect(dojo.getByRole('tab', { name: 'Mazes' })).toBeVisible();
        await expect(dojo.getByRole('tab', { name: 'Colosseum' })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(dojo).toHaveCount(0);
        await waitForPlayerControl(page, 30_000);
        // Not awaited: the handler resolves after the transition it starts.
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('colosseum');
        });
        await waitForScene(page, 'ColosseumScene');

        // ── start the run: the fee, then 1 of 3 starters ──
        const panel = page.getByTestId('colosseum-panel');
        await expect(panel).toHaveAttribute('data-phase', 'start', { timeout: 30_000 });

        // ── the 3D view is the default; J stores 2D for the rest of the run ──
        const view = page.getByTestId('colosseum-view-toggle');
        await expect(page.getByTestId('colosseum-3d-canvas')).toBeVisible({ timeout: 30_000 });
        await expect(view).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('j');
        await expect(page.getByTestId('colosseum-3d-canvas')).toBeHidden();
        await expect(view).toHaveAttribute('aria-pressed', 'false');
        await page.getByTestId('colosseum-start').click();
        const picker = page.getByTestId('colosseum-picker');
        const starters = picker.locator('[data-testid^="army-picker-offer-"]');
        await expect(starters).toHaveCount(BALANCE.colosseum.starterOffers);
        const chosen = await picker.locator('[data-column="offers"] .species').last().textContent();
        await starters.last().click();
        await picker.getByTestId('army-picker-confirm').click();
        await expect(panel).toHaveAttribute('data-phase', 'place');
        const started = (await colosseum(page))!;
        expect(started.money).toBe(carriedBefore - ENTRY_FEE);
        expect(started.run).toMatchObject({ bout: 0, hearts: HEARTS, purse: 0, paid: false, sealed: null });
        expect(started.run!.army).toEqual([{ species: chosen, from: 'starter' }]);

        // ── the kit panel, on its key ──
        await page.keyboard.press('k');
        await expect(page.getByTestId('colosseum-kit-panel')).toBeVisible();
        await page.keyboard.press('k');
        await expect(page.getByTestId('colosseum-kit-panel')).toBeHidden();

        // ── How to play: the manual over the arena, and Escape closes only it ──
        const howTo = page.getByTestId('colosseum-how-to');
        await howTo.click();
        const journal = page.locator('app-journal-dialog');
        await expect(journal).toBeVisible({ timeout: 30_000 });
        await expect(howTo).toHaveAttribute('aria-expanded', 'true');
        const section = journal.locator('h2#colosseum');
        await expect(section).toHaveText('Marowak’s Colosseum');
        await expect(section).toBeInViewport();
        await page.keyboard.press('Escape');
        await expect(journal).toHaveCount(0);
        await expect(howTo).toBeFocused();
        await expect(howTo).toHaveAttribute('aria-expanded', 'false');
        // The arena's own Escape (leave) never saw it.
        await expect(panel).toHaveAttribute('data-phase', 'place');
        expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('ColosseumScene');

        // ── to the sand: the placement opens with the default line-up; Start takes it ──
        await page.getByTestId('colosseum-to-sand').click();
        const placement = page.getByTestId('colosseum-placement');
        await placement.getByRole('button', { name: 'Start the bout' }).click();
        const scoreboard = page.getByTestId('colosseum-scoreboard');
        await expect(scoreboard).toBeVisible({ timeout: 30_000 });
        // Held on its key (P) at once: bout 1 is a 1v1 the army is tuned to
        // win and can be over in seconds (`colosseum-reload`'s header). The
        // scoreboard and its speed buttons exist only while the bout plays,
        // so a click on 3x that came after the end waited out the test's
        // 90s. Paused, the bout waits for the click and every assertion below.
        await page.keyboard.press('p');
        await expect(page.getByTestId('colosseum-paused')).toBeVisible();
        const sealed = (await colosseum(page))!;
        expect(sealed.phase).toBe('bout');
        expect(sealed.run!.sealed).toMatchObject({ bout: 0 });
        // Bouts start at 1x (owner 2026-12-22). 3x is pressed here so this
        // test does not watch the whole bout at 1x.
        await expect(scoreboard.getByTestId('colosseum-speed-1')).toHaveAttribute('aria-pressed', 'true');
        await scoreboard.getByTestId('colosseum-speed-3').click();
        await expect(scoreboard.getByTestId('colosseum-speed-3')).toHaveAttribute('aria-pressed', 'true');

        // ── the 3D view, on its key, mid-bout, and back: one bout, two pictures ──
        // (the settle below is still the sealed winner, so the switch changed
        // nothing about the bout).
        await expect(view).toHaveAttribute('aria-pressed', 'false');
        await page.keyboard.press('j');
        await expect(page.getByTestId('colosseum-3d-canvas')).toBeVisible({ timeout: 30_000 });
        await expect(view).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('j');
        await expect(page.getByTestId('colosseum-3d-canvas')).toBeHidden();
        await expect(view).toHaveAttribute('aria-pressed', 'false');
        // Still the same bout, still held; P plays it on.
        await expect(scoreboard).toBeVisible();
        await page.keyboard.press('p');
        await expect(page.getByTestId('colosseum-paused')).toHaveCount(0);

        // ── the settle ──
        const result = page.getByTestId('colosseum-result');
        await expect(result).toBeVisible({ timeout: 60_000 });
        const settled = (await colosseum(page))!;
        expect(settled.run!.bout).toBe(1);
        expect(settled.run!.sealed).toBeNull();
        expect(settled.run!.last!.winner).toBe(sealed.sealedWinner);
        // Settled once, by the receipt: a win's prize into the purse, a loss's
        // heart, a draw's nothing. Carried Poké never moves mid-run.
        const { outcome } = settled.run!.last!;
        expect(outcome).toBe(sealed.sealedWinner === null ? 'draw' : sealed.sealedWinner === 'red' ? 'win' : 'lose');
        expect(settled.run!.purse).toBe(outcome === 'win' ? BOUT_1_PRIZE : 0);
        expect(settled.run!.hearts).toBe(outcome === 'lose' ? HEARTS - 1 : HEARTS);
        expect(settled.money).toBe(carriedBefore - ENTRY_FEE);
        // A win says the Renown it earned; a loss or a draw says none (doc 64 §17).
        await expect(result.getByTestId('colosseum-result-renown')).toHaveText(outcome === 'win' ? [`+${BOUT_1_RENOWN} Renown`] : []);

        // ── the log keeps the bout after it ends ──
        await page.keyboard.press('l');
        const log = page.getByTestId('colosseum-log');
        await expect(log).toBeVisible();
        await expect(log.locator('li.line.endWin, li.line.endDraw, li.line.endLimit')).toHaveCount(1);
        await page.keyboard.press('l');
        await expect(log).toBeHidden();

        // ── on to the recruit: one new Pokémon joins, win or lose ──
        await page.getByTestId('colosseum-continue').click();
        await expect(picker).toHaveAttribute('data-phase', 'recruit');
        await picker.locator('[data-testid^="army-picker-offer-"]').first().click();
        await picker.getByTestId('army-picker-confirm').click();
        await expect(picker).toBeHidden();
        const recruited = (await colosseum(page))!;
        expect(recruited.run!.army).toHaveLength(2);
        expect(recruited.run!.army[1]!.from).not.toBe('starter');
        expect(recruited.money).toBe(carriedBefore - ENTRY_FEE);

        // ── and out: the run waits for the next visit ──
        await page.getByTestId('colosseum-leave').click();
        await waitForScene(page, 'DistrictNorthScene');
        await waitForPlayerControl(page, 30_000);
    });
});
