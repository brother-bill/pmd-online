import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterNorth, openApp, playFromMenu } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * A reload mid-bout settles the SAME bout, once (doc 64 v2 §1.5 R11, the
 * sealed seed).
 *
 * Start seals a seed into the run's receipt (`colosseum.run.v2`'s bout
 * record) before the first frame plays, and the settle is the run service's
 * own re-run of that seed, never what the screen showed.
 * `colosseum-army-receipt.spec` proves the reducer settles a seed once and
 * refuses the second; what only a browser has is the rest of the loop: a
 * real page load over the same IndexedDB in the middle of the bout, the
 * arena re-entered, the sealed bout replayed from its seed, and the run
 * moved on exactly once.
 *
 * A reload, not a cold context (this app's CLAUDE.md): `openApp` is a new
 * Angular, RxDB and Phaser boot over the save the bout was sealed in.
 */

interface ColosseumView {
    money: number;
    phase: string | null;
    run: {
        id: number;
        rev: number;
        bout: number;
        hearts: number;
        purse: number;
        sealed: { bout: number; seed: number } | null;
        last: { bout: number; winner: string | null; outcome: string; prize: number } | null;
    } | null;
    sealedWinner: string | null;
}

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

test.describe("Marowak's Colosseum, a reload mid-bout (doc 64 v2 §1.5)", () => {
    test('the sealed bout replays from its seed after a reload and settles once', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);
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

        await enterArena(page);
        const panel = page.getByTestId('colosseum-panel');
        await expect(panel).toHaveAttribute('data-phase', 'start', { timeout: 30_000 });
        await page.getByTestId('colosseum-start').click();
        const picker = page.getByTestId('colosseum-picker');
        await expect(picker).toHaveAttribute('data-phase', 'draft');
        for (const i of [0, 1, 2]) await picker.getByTestId(`army-picker-offer-d${i}`).click();
        await picker.getByTestId('army-picker-confirm').click();
        await expect(panel).toHaveAttribute('data-phase', 'place');
        await page.getByTestId('colosseum-to-sand').click();
        // Placement: the default line-up.
        const placement = page.getByTestId('colosseum-placement');
        await placement.getByRole('button', { name: 'Start the bout' }).click();
        // The bout is up and playing at 1×: the reload lands mid-bout.
        await expect(page.getByTestId('colosseum-scoreboard')).toBeVisible({ timeout: 30_000 });
        await page.getByTestId('colosseum-speed-1').click();
        await expect(page.getByTestId('colosseum-turn')).toHaveText(/Turn ([2-9]|\d\d)\//);
        const before = (await colosseum(page))!;
        expect(before.phase).toBe('bout');
        expect(before.run!.sealed).not.toBeNull();
        const { id, rev } = before.run!;
        const seed = before.run!.sealed!.seed;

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
        expect(replay.run).toMatchObject({ id, rev, sealed: { seed } });
        expect(replay.sealedWinner).toBe(before.sealedWinner);
        await page.getByTestId('colosseum-speed-3').click();
        await expect(page.getByTestId('colosseum-result')).toBeVisible({ timeout: 60_000 });

        const after = (await colosseum(page))!;
        // One settle: one revision past the seal (bout 1's bell never rings),
        // the bout counter moved by one.
        expect(after.run).toMatchObject({ id, rev: rev + 1, bout: before.run!.bout + 1, sealed: null });
        expect(after.run!.last).toMatchObject({ bout: 0, winner: before.sealedWinner });
        expect(after.run!.purse).toBe(after.run!.last!.prize);
        expect(after.run!.hearts).toBe(before.run!.hearts - (after.run!.last!.outcome === 'lose' ? 1 : 0));
        // Carried Poké never moves mid-run: the run is free, and pays only at its end.
        expect(after.money).toBe(before.money);
    });
});
