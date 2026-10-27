import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterNorth } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * Marowak's Colosseum, solo (doc 64 phase 1): the one journey a player
 * takes through it, door to door.
 *
 * The book, the receipt and the run are unit specs: `colosseum-receipt.spec`
 * plays whole runs (buy-in, stakes, the sealed seed, a reload that settles
 * once, Spoils and the stall, the Finale, the daily cap), and
 * `colosseum-presenter-pure.spec` the presenter's waves and budget. What only
 * a browser has is the seam, so this asserts that:
 *
 * - Marowak's dojo dialog has no Colosseum tab (they are separate things,
 *   owner 2026-10-27), and Hitmonchan's gate on the Guild Grounds is a real
 *   scene transition into the arena (the dojo's Gate open, Marowak's line
 *   read);
 * - the overlay's buy-in takes real carried Poké into the purse, and a real
 *   bet locks a sealed bout the arena plays out at 3×;
 * - the settle pays exactly what the receipt says, once, and Continue moves
 *   the run on to Spoils;
 * - the Kit and Log panels open and close on their real keys (K, L), and the
 *   log still holds the bout after it ends;
 * - the 2D/3D toggle swaps the picture mid-bout on its real key (J) and
 *   back, without touching the bout (the 3D view is a lazy chunk, so this
 *   is also the one browser load of it);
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
        purse: number;
        paid: boolean;
        bet: { side: string; stake: number; seed: number } | null;
        last: { winner: string | null; outcome: string; delta: number; stake: number } | null;
    } | null;
    sealedWinner: string | null;
}

const BUY_IN = 1000;

const colosseum = (page: Page): Promise<ColosseumView | null> =>
    page.evaluate(() => (window as any).__pmdTestApi.colosseumState());

async function waitForScene(page: Page, key: string): Promise<void> {
    await page.waitForFunction(
        (want: string) => (window as any).__pmdTestApi.currentScene() === want,
        key,
    );
}

test.describe("Marowak's Colosseum, solo (doc 64 phase 1)", () => {
    test('Hitmonchan\'s gate to the arena, buy in, back a side, watch it at 3×, get paid once, leave', { tag: '@smoke' }, async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);

        // The dojo's Gate (Act 1 done) and Marowak's first line already
        // spent, and Poké to buy in with.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.markStoryBeat('act1.awakening');
                await api.markStoryBeat('act1.lugia');
                await api.markStoryBeat('square.dojo');
                await api.earnMoney(5000);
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

        // ── buy in ──
        const panel = page.getByTestId('colosseum-panel');
        await expect(panel).toHaveAttribute('data-phase', 'buyIn', { timeout: 30_000 });
        await page.getByTestId(`colosseum-buyin-${BUY_IN}`).click();
        await page.getByTestId('colosseum-buyin').click();
        await expect(panel).toHaveAttribute('data-phase', 'bet');
        const bought = (await colosseum(page))!;
        expect(bought.money).toBe(carriedBefore - BUY_IN);
        expect(bought.run).toMatchObject({ bout: 0, purse: BUY_IN, paid: false, bet: null });

        // ── the kit panel, on its key ──
        await page.keyboard.press('k');
        await expect(page.getByTestId('colosseum-kit-panel')).toBeVisible();
        await page.keyboard.press('k');
        await expect(page.getByTestId('colosseum-kit-panel')).toBeHidden();

        // ── back Red at the ante ──
        await page.getByTestId('colosseum-side-red').click();
        await page.getByTestId('colosseum-lock').click();
        // The placement phase opens with the default line-up; Start takes it.
        const placement = page.getByTestId('colosseum-placement');
        await placement.getByRole('button', { name: 'Start the bout' }).click();
        await expect(page.getByTestId('colosseum-scoreboard')).toBeVisible({ timeout: 30_000 });
        const sealed = (await colosseum(page))!;
        expect(sealed.phase).toBe('bout');
        expect(sealed.run!.bet).toMatchObject({ side: 'red' });
        const stake = sealed.run!.bet!.stake;
        expect(stake).toBeGreaterThan(0);
        // The stake rides on the receipt; the purse moves only at the settle.
        expect(sealed.run!.purse).toBe(BUY_IN);
        await page.getByTestId('colosseum-speed-3').click();

        // ── the 3D view, on its key, mid-bout, and back: one bout, two pictures ──
        // (the settle below still pays the sealed winner, so the switch changed
        // nothing about the bout).
        const view = page.getByTestId('colosseum-view-toggle');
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
        expect(settled.run!.bet).toBeNull();
        expect(settled.run!.last!.winner).toBe(sealed.sealedWinner);
        // Paid once, by the receipt's own delta: the whole stake on a loss,
        // a profit on a win, nothing on a draw.
        const { outcome, delta } = settled.run!.last!;
        expect(outcome).toBe(sealed.sealedWinner === null ? 'draw' : sealed.sealedWinner === 'red' ? 'win' : 'lose');
        if (outcome === 'lose') expect(delta).toBe(-stake);
        if (outcome === 'win') expect(delta).toBeGreaterThan(0);
        if (outcome === 'draw') expect(delta).toBe(0);
        const purseAfter = settled.run!.purse;
        expect(purseAfter).toBe(BUY_IN + delta);
        // Carried Poké does not move mid-run: only the buy-in left it.
        expect(settled.money).toBe(carriedBefore - BUY_IN);

        // ── the log keeps the bout after it ends ──
        await page.keyboard.press('l');
        const log = page.getByTestId('colosseum-log');
        await expect(log).toBeVisible();
        await expect(log.locator('li.line.endWin, li.line.endDraw, li.line.endLimit')).toHaveCount(1);
        await page.keyboard.press('l');
        await expect(log).toBeHidden();

        // ── on to Spoils, then out ──
        await page.getByTestId('colosseum-continue').click();
        await expect(panel).toHaveAttribute('data-phase', 'spoils');
        expect((await colosseum(page))!.run!.purse).toBe(purseAfter);
        await page.getByTestId('colosseum-leave').click();
        await waitForScene(page, 'DistrictNorthScene');
        await waitForPlayerControl(page, 30_000);
    });
});
