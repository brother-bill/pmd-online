import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterNorth } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * Marowak's Colosseum, solo (doc 64 v2, the army run): the one journey a
 * player takes through it, door to door.
 *
 * The run is unit specs: `colosseum-army-receipt.spec` plays whole runs
 * (the free start, the draft, the sealed seed, a reload that settles once,
 * recruits, the muster, Spoils and the stall, hearts, the Final and its bet,
 * the daily cap), `colosseum-run.service.spec` the save seam around it,
 * `colosseum-hud-run.component.spec` the picker and the panels, and
 * `colosseum-presenter-pure.spec` the presenter's waves and budget. What
 * only a browser has is the seam, so this asserts that:
 *
 * - Marowak's dojo dialog has no Colosseum tab (they are separate things,
 *   owner 2026-10-27), and Hitmonchan's gate on the Guild Grounds is a real
 *   scene transition into the arena (the dojo's Gate open, Marowak's line
 *   read);
 * - the run starts free (carried Poké does not move), and the army picker
 *   takes a real draft of three;
 * - To the sand opens the placement, and its Start seals a bout the arena
 *   plays out at 3×;
 * - the settle is the sealed winner, once: a win's prize into the purse, a
 *   loss's heart, carried Poké untouched; Continue moves the run on to the
 *   recruit, and a recruit joins the army;
 * - the Kit and Log panels open and close on their real keys (K, L), and the
 *   log still holds the bout after it ends;
 * - the arena opens in 3D for a player who never chose (owner 2026-10-29;
 *   the 3D view is a lazy chunk, so this is also the one browser load of
 *   it), and its real key (J) puts it down; mid-bout the toggle swaps the
 *   picture to 3D and back without touching the bout;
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
        army: { species: string; count: number; from: string }[];
        paid: boolean;
        sealed: { bout: number; seed: number } | null;
        last: { bout: number; winner: string | null; outcome: string; prize: number } | null;
    } | null;
    sealedWinner: string | null;
}

/** Bout 1's prize and the hearts a run starts with (`BALANCE.colosseum.prizes[0]`, `hearts`). */
const BOUT_1_PRIZE = 50;
const HEARTS = 3;

const colosseum = (page: Page): Promise<ColosseumView | null> =>
    page.evaluate(() => (window as any).__pmdTestApi.colosseumState());

async function waitForScene(page: Page, key: string): Promise<void> {
    await page.waitForFunction(
        (want: string) => (window as any).__pmdTestApi.currentScene() === want,
        key,
    );
}

test.describe("Marowak's Colosseum, solo (doc 64 v2)", () => {
    test('Hitmonchan\'s gate to the arena, draft an army, fight bout 1 at 3×, settle once, recruit, leave', { tag: '@smoke' }, async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);

        // The dojo's Gate (Act 1 done) and Marowak's first line already
        // spent. No Poké: the run is free.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.markStoryBeat('act1.awakening');
                await api.markStoryBeat('act1.lugia');
                await api.markStoryBeat('square.dojo');
            });
            // The Colosseum ships dark until its launch (`BALANCE.colosseum.playerOpen`).
            api.colosseumGate(true);
        });
        const carriedBefore: number = await page.evaluate(
            async () => (await (window as any).__pmdTestApi.getProfile()).money,
        );

        // ── the dojo stays the dojo; Hitmonchan's gate is the way in ──
        await enterNorth(page);
        await waitForPlayerControl(page, 30_000);
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('dojo');
        });
        const dojo = page.locator('app-dojo-dialog');
        await expect(async () => {
            const story = page.locator('app-story-text-dialog');
            if (await story.isVisible()) await page.keyboard.press('Enter');
            await expect(dojo).toBeVisible({ timeout: 1500 });
        }).toPass({ timeout: 30_000 });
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

        // ── start the run: free ──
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
        await expect(picker).toHaveAttribute('data-phase', 'draft');
        const started = (await colosseum(page))!;
        expect(started.money).toBe(carriedBefore);
        expect(started.run).toMatchObject({ bout: 0, hearts: HEARTS, purse: 0, paid: false, army: [], sealed: null });

        // ── the kit panel, on its key ──
        await page.keyboard.press('k');
        await expect(page.getByTestId('colosseum-kit-panel')).toBeVisible();
        await page.keyboard.press('k');
        await expect(page.getByTestId('colosseum-kit-panel')).toBeHidden();

        // ── draft three ──
        for (const i of [0, 1, 2]) await picker.getByTestId(`army-picker-offer-d${i}`).click();
        await picker.getByTestId('army-picker-confirm').click();
        await expect(panel).toHaveAttribute('data-phase', 'place');
        const drafted = (await colosseum(page))!;
        expect(drafted.run!.army).toHaveLength(3);
        expect(drafted.run!.army.every(s => s.count === 1 && s.from === 'draft')).toBe(true);

        // ── to the sand: the placement opens with the default line-up; Start takes it ──
        await page.getByTestId('colosseum-to-sand').click();
        const placement = page.getByTestId('colosseum-placement');
        await placement.getByRole('button', { name: 'Start the bout' }).click();
        await expect(page.getByTestId('colosseum-scoreboard')).toBeVisible({ timeout: 30_000 });
        const sealed = (await colosseum(page))!;
        expect(sealed.phase).toBe('bout');
        expect(sealed.run!.sealed).toMatchObject({ bout: 0 });
        await page.getByTestId('colosseum-speed-3').click();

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
        expect(settled.money).toBe(carriedBefore);

        // ── the log keeps the bout after it ends ──
        await page.keyboard.press('l');
        const log = page.getByTestId('colosseum-log');
        await expect(log).toBeVisible();
        await expect(log.locator('li.line.endWin, li.line.endDraw, li.line.endLimit')).toHaveCount(1);
        await page.keyboard.press('l');
        await expect(log).toBeHidden();

        // ── on to the recruit: one squad joins ──
        await page.getByTestId('colosseum-continue').click();
        await expect(picker).toHaveAttribute('data-phase', 'recruit');
        await picker.locator('[data-testid^="army-picker-offer-"]').first().click();
        await picker.getByTestId('army-picker-confirm').click();
        await expect(picker).toBeHidden();
        const recruited = (await colosseum(page))!;
        expect(recruited.run!.army).toHaveLength(4);
        expect(recruited.run!.army[3]!.from).not.toBe('draft');
        expect(recruited.money).toBe(carriedBefore);

        // ── and out: the run waits for the next visit ──
        await page.getByTestId('colosseum-leave').click();
        await waitForScene(page, 'DistrictNorthScene');
        await waitForPlayerControl(page, 30_000);
    });
});
