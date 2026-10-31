import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterNorth, openApp, playFromMenu } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * A reload mid-bout settles the SAME bout, once, with the seed used in it
 * (doc 64 v2 §1.5 R11, the sealed seed; §4.3 S5, a use saved before its
 * turn), and the starter picked before it is still the army (§1.2 R1).
 *
 * The starter is picked on the keyboard alone: the arrows walk the picker
 * from the first card to the second, Enter picks it, the arrows walk on to
 * Confirm and Enter takes it. That the same three are offered after a
 * reload is `colosseum-run.service.spec`'s and `colosseum-hud-run.
 * component.spec`'s (the pad's walk too); a page load spent here on it
 * would prove nothing those do not.
 *
 * Start seals a seed into the run's receipt (`colosseum.run.v3`'s bout
 * record) before the first frame plays, and the settle is the run service's
 * own re-run of that seed, never what the screen showed. A seed used from
 * the pouch is saved into the same record, and taken from the pouch in the
 * same save, before the turn it is for is shown.
 * `colosseum-army-receipt.spec` proves the reducer settles a seed once and
 * refuses the second, and that a use is replayed rather than asked again;
 * what only a browser has is the rest of the loop: the placement's item at
 * the bell, the pause key and the item panel on real keys (P, then Enter on
 * the pouch and on the target), a real page load over the same IndexedDB
 * in the middle of the bout, the arena re-entered, the sealed bout replayed
 * from its seed with the use in it, and the run moved on exactly once with
 * the token still spent.
 *
 * The bout is held from before its first turn, never caught in flight:
 * bout 1 is a 1v1 the army is tuned to win (doc 64 v2 §9.4) and can be over
 * in seconds, before an item key pressed mid-bout reaches a turn boundary
 * (e2e run 41017186406). The bell opens the item panel before turn 1, and
 * the pause taken there holds the screen until the reload, so nothing of
 * the bout is shown or settled first. The U key and the Items button asking
 * for the panel are `colosseum-hud-items.component.spec`'s.
 *
 * A reload, not a cold context (this app's CLAUDE.md): `openApp` is a new
 * Angular, RxDB and Phaser boot over the save the bout was sealed in.
 */

interface ColosseumView {
    money: number;
    phase: string | null;
    run: {
        army: { species: string; from: string }[];
        id: number;
        rev: number;
        bout: number;
        hearts: number;
        purse: number;
        items: { item: string; count: number }[];
        sealed: { bout: number; seed: number; uses: { turn: number; item: string; target: unknown }[] } | null;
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

/** Press `key` until the control `testId` has focus (the arrows walk the HUD's controls in order). */
async function arrowTo(page: Page, testId: string, key = 'ArrowDown', max = 40): Promise<void> {
    for (let n = 0; n < max; n++) {
        const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
        if (focused === testId) return;
        await page.keyboard.press(key);
    }
    throw new Error(`${key} never reached ${testId} in ${max} presses`);
}

/** The token the test puts in the pouch, and how many: one, so the use empties it. */
const SEED = 'blast_seed';

test.describe("Marowak's Colosseum, a reload mid-bout (doc 64 v2 §1.5)", () => {
    test.describe.configure({ mode: 'serial' });

    test('a seed used mid-bout survives a reload: the sealed bout replays it and settles once', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.markStoryBeat('act1.awakening');
                await api.markStoryBeat('act1.lugia');
                await api.markStoryBeat('square.dojo');
                await api.earnMoney(1000);
            });
            // The Colosseum ships dark until its launch (`BALANCE.colosseum.playerOpen`).
            api.colosseumGate(true);
        });

        await enterArena(page);
        const panel = page.getByTestId('colosseum-panel');
        await expect(panel).toHaveAttribute('data-phase', 'start', { timeout: 30_000 });
        // The entry fee, then the starter pick, on the keyboard: the first
        // card has focus, the arrows walk to the second, Enter picks it.
        await page.getByTestId('colosseum-start').click();
        const picker = page.getByTestId('colosseum-picker');
        await expect(picker).toHaveAttribute('data-phase', 'starter');
        await expect(page.getByTestId('army-picker-offer-o0')).toBeFocused();
        await arrowTo(page, 'army-picker-offer-o1');
        await page.keyboard.press('Enter');
        await expect(page.getByTestId('army-picker-offer-o1')).toHaveAttribute('aria-pressed', 'true');
        const starter = await picker.locator('[data-card="o1"] .species').textContent();
        await arrowTo(page, 'army-picker-confirm');
        await page.keyboard.press('Enter');
        await expect(picker).toHaveCount(0);
        await expect(panel).toHaveAttribute('data-phase', 'place');
        expect((await colosseum(page))!.run!.army).toEqual([{ species: starter, from: 'starter' }]);
        // A seed in the pouch, as the Spoils would leave one (between bouts only).
        expect(await page.evaluate((item: string) => (window as any).__pmdTestApi.colosseumGrantItems(item, 1), SEED)).toBe(true);
        expect((await colosseum(page))!.run!.items).toEqual([{ item: SEED, count: 1 }]);
        await page.getByTestId('colosseum-to-sand').click();
        // Placement: the default line-up, and the seed at the bell.
        const placement = page.getByTestId('colosseum-placement');
        const atBell = page.getByTestId('colosseum-place-item');
        await atBell.click();
        await expect(atBell).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('colosseum-placement-item')).toBeVisible();
        await placement.getByRole('button', { name: 'Start the bout' }).click();

        // ── the bell: the item panel is up before turn 1 is simulated or shown ──
        const items = page.getByTestId('colosseum-items');
        await expect(items).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId('colosseum-scoreboard')).toBeVisible();
        await expect(items).toHaveAttribute('data-phase', 'pouch');
        await expect(page.getByTestId('colosseum-items-stack-0')).toBeFocused();
        // Paused on its key before the throw, so the turn the seed is for
        // waits at its edge until the reload: the pause leaves focus in the
        // panel (the player paused to use it).
        await page.keyboard.press('p');
        await expect(page.getByTestId('colosseum-paused')).toBeVisible();
        await expect(page.getByTestId('colosseum-items-stack-0')).toBeFocused();
        // The pouch: the cursor is on its one stack; Enter takes it.
        await page.keyboard.press('Enter');
        // The target: the cursor is on the first foe; Enter throws it.
        await expect(items).toHaveAttribute('data-phase', 'target');
        await expect(page.getByTestId('colosseum-items-target-0')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(items).toHaveCount(0);
        await expect(page.getByTestId('colosseum-paused')).toBeVisible();
        await expect.poll(async () => (await colosseum(page))!.run!.sealed!.uses.length).toBe(1);

        const before = (await colosseum(page))!;
        expect(before.phase).toBe('bout');
        expect(before.run!.items).toEqual([]);
        const { id, rev } = before.run!;
        const { seed, uses } = before.run!.sealed!;
        expect(uses[0]).toMatchObject({ item: SEED });

        // ── the reload ──
        await openApp(page);
        await playFromMenu(page, { starter: null, beats: [] });
        // A reload is a new session: the gate is opened again before the walk in.
        await page.evaluate(() => (window as any).__pmdTestApi.colosseumGate(true));
        await enterArena(page);

        // Back in the arena the sealed bout plays again — the same seed, the
        // same use, the token still spent — and settles on the winner the
        // receipt sealed.
        await expect(page.getByTestId('colosseum-scoreboard')).toBeVisible({ timeout: 30_000 });
        const replay = (await colosseum(page))!;
        expect(replay.run).toMatchObject({ id, rev, items: [], sealed: { seed, uses } });
        // The starter picked before the reload is still the army.
        expect(replay.run!.army).toEqual([{ species: starter, from: 'starter' }]);
        expect(replay.sealedWinner).toBe(before.sealedWinner);
        await page.getByTestId('colosseum-speed-3').click();
        // The use is replayed, never asked for again: the bout plays through
        // to its result with no item panel in its way.
        await expect(page.getByTestId('colosseum-result')).toBeVisible({ timeout: 60_000 });
        await expect(items).toHaveCount(0);

        const after = (await colosseum(page))!;
        // One settle: one revision past the use (the emptied pouch marks no
        // turn watched, and bout 1's bell never rings), the bout counter moved
        // by one, and the token not given back.
        expect(after.run).toMatchObject({ id, rev: rev + 1, bout: before.run!.bout + 1, items: [], sealed: null });
        expect(after.run!.last).toMatchObject({ bout: 0, winner: before.sealedWinner });
        expect(after.run!.purse).toBe(after.run!.last!.prize);
        expect(after.run!.hearts).toBe(before.run!.hearts - (after.run!.last!.outcome === 'lose' ? 1 : 0));
        // Carried Poké never moves mid-run: the fee left at the start, and the run pays only at its end.
        expect(after.money).toBe(before.money);
    });
});
