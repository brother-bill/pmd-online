import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterNorth, openApp, playFromMenu } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * A reload mid-bout settles the SAME bout, once (doc 64 §6.2, the sealed
 * seed).
 *
 * The bet seals a seed into the receipt before the first frame plays, and
 * the payout is the run service's own re-run of that seed, never what the
 * screen showed. `colosseum-receipt.spec` proves the reducer settles a seed
 * once and refuses the second; what only a browser has is the rest of the
 * loop: a real page load over the same IndexedDB in the middle of the
 * bout, the arena re-entered, the sealed bout replayed from its seed, and
 * the purse moved exactly once.
 *
 * A reload, not a cold context (this app's CLAUDE.md): `openApp` is a new
 * Angular, RxDB and Phaser boot over the save the bet was written to.
 */

interface ColosseumView {
    money: number;
    phase: string | null;
    run: {
        id: number;
        rev: number;
        bout: number;
        purse: number;
        bet: { side: string; stake: number; seed: number } | null;
        last: { winner: string | null; outcome: string; delta: number } | null;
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

async function enterArena(page: Page): Promise<void> {
    await enterNorth(page);
    await waitForPlayerControl(page, 30_000);
    // Not awaited: the handler resolves after the transition it starts.
    await page.evaluate(() => {
        void (window as any).__pmdTestApi.openDistrictStation('colosseum');
    });
    await waitForScene(page, 'ColosseumScene');
}

test.describe("Marowak's Colosseum, a reload mid-bout (doc 64 §6.2)", () => {
    test('the sealed bout replays from its seed after a reload and pays once', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);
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

        await enterArena(page);
        const panel = page.getByTestId('colosseum-panel');
        await expect(panel).toHaveAttribute('data-phase', 'buyIn', { timeout: 30_000 });
        await page.getByTestId(`colosseum-buyin-${BUY_IN}`).click();
        await page.getByTestId('colosseum-buyin').click();
        await expect(panel).toHaveAttribute('data-phase', 'bet');
        await page.getByTestId('colosseum-side-blue').click();
        await page.getByTestId('colosseum-lock').click();
        // Placement: the default line-up.
        const placement = page.getByTestId('colosseum-placement');
        await placement.getByRole('button', { name: 'Start the bout' }).click();
        // The bout is up and playing at 1×: the reload lands mid-bout.
        await expect(page.getByTestId('colosseum-scoreboard')).toBeVisible({ timeout: 30_000 });
        await page.getByTestId('colosseum-speed-1').click();
        await expect(page.getByTestId('colosseum-turn')).toHaveText(/Turn ([2-9]|\d\d)\//);
        const before = (await colosseum(page))!;
        expect(before.phase).toBe('bout');
        expect(before.run!.bet).not.toBeNull();
        const { id, rev } = before.run!;
        const seed = before.run!.bet!.seed;

        // ── the reload ──
        await openApp(page);
        await playFromMenu(page, { starter: null, beats: [] });
        // A reload is a new session: the gate is opened again before the walk in.
        await page.evaluate(() => (window as any).__pmdTestApi.colosseumGate(true));
        await enterArena(page);

        // Back in the arena the sealed bout plays again — the same seed — and
        // settles on the winner the receipt sealed.
        await expect(page.getByTestId('colosseum-scoreboard')).toBeVisible({ timeout: 30_000 });
        const replay = (await colosseum(page))!;
        expect(replay.run).toMatchObject({ id, rev, bet: { seed } });
        expect(replay.sealedWinner).toBe(before.sealedWinner);
        await page.getByTestId('colosseum-speed-3').click();
        await expect(page.getByTestId('colosseum-result')).toBeVisible({ timeout: 60_000 });

        const after = (await colosseum(page))!;
        // One settle: one revision past the bet, the bout counter moved by one.
        expect(after.run).toMatchObject({ id, rev: rev + 1, bout: before.run!.bout + 1, bet: null });
        expect(after.run!.last!.winner).toBe(before.sealedWinner);
        expect(after.run!.purse).toBe(BUY_IN + after.run!.last!.delta);
        // The carried Poké only ever lost the buy-in.
        expect(after.money).toBe(before.money);
    });
});
