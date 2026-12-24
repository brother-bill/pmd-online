import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterNorth, openApp, playFromMenu } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * A reload mid-bout settles the SAME bout, once, with the seed used in it
 * (doc 64 v2 §1.5 R11, the sealed seed; §4.3 S5, a use saved before its
 * turn; §2.2, an order the same), and the starter picked before it is still
 * the army (§1.2 R1).
 *
 * The starter is picked with one key: the picker opens with focus on its
 * first card, Enter picks it and focus goes to Confirm, which takes it. The
 * arrows' and the pad's walk is `colosseum-hud-run.component.spec`'s: a
 * walk here cost a page round trip a step, about twenty of them, and put
 * this test past its 90s on a loaded CI runner (run 41155499683). That the
 * same three are offered after a reload is `colosseum-run.service.spec`'s
 * and the HUD spec's too; a page load spent here on it would prove nothing
 * those do not.
 *
 * Start seals a seed into the run's receipt (`colosseum.run.v3`'s bout
 * record) before the first frame plays, and the settle is the run service's
 * own re-run of that seed, never what the screen showed. A seed used from
 * the pouch is saved into the same record, and taken from the pouch in the
 * same save, before the turn it is for is shown. So is an order: control is
 * open from turn 1 of bout 1 (owner, 2026-12-22), so this test saves both at
 * the bout's first boundary, the case where the two could trip each other.
 * `colosseum-army-receipt.spec` proves the reducer settles a seed once and
 * refuses the second, and that a use is replayed rather than asked again;
 * what only a browser has is the rest of the loop: the placement's item at
 * the bell, the pause key and the item panel on real keys (P, then Enter on
 * the pouch and on the target), the Take control button by mouse and the
 * order panel, a real page load over the same IndexedDB in the middle of the
 * bout, the arena re-entered, the sealed bout replayed
 * from its seed with the use and the order in it, and the run moved on
 * exactly once with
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
 *
 * The arena is 2D here: the fixture's reset stores that choice, and it is
 * still stored after the reload. In 3D (the default for a player who never
 * chose, `colosseum-solo`'s to test) the view mirrors the whole display list
 * every frame, and this test ran out its 90s on a loaded CI runner (runs
 * 41149371168, 41155499683, 41178710021). Under a 4x CPU throttle on the
 * e2e build it took a median of 62s in 3D and 48s in 2D (2026-10-31): the
 * arena's every step is slower in 3D, and so is the reload's boot. 3x is
 * pressed before the reload (a bout starts at 1x until the player picks a
 * speed), and the device remembers it, so the replay plays at 3x from its
 * first frame with no second press.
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
        sealed: { bout: number; seed: number; uses: { turn: number; item: string; target: unknown }[]; hop: { at: number; orders: unknown[] } | null } | null;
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

/** The token the test puts in the pouch, and how many: one, so the use empties it. */
const SEED = 'blast_seed';

test.describe("Marowak's Colosseum, a reload mid-bout (doc 64 v2 §1.5)", () => {
    test.describe.configure({ mode: 'serial' });

    test('a seed at the bell and an order on turn 1 survive a reload: the sealed bout replays both and settles once', async ({ game }) => {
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
            // Open whatever the launch switch says (`BALANCE.colosseum.playerOpen`).
            api.colosseumGate(true);
        });

        await enterArena(page);
        const panel = page.getByTestId('colosseum-panel');
        await expect(panel).toHaveAttribute('data-phase', 'start', { timeout: 30_000 });
        // The entry fee, then the starter pick: focus opens on the first
        // card, one Enter picks it and moves focus to Confirm, which takes it.
        await page.getByTestId('colosseum-start').click();
        const picker = page.getByTestId('colosseum-picker');
        const first = page.getByTestId('army-picker-offer-o0');
        await expect(first).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(first).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('army-picker-confirm')).toBeFocused();
        const starter = await picker.locator('[data-card="o0"] .species').textContent();
        await page.getByTestId('army-picker-confirm').click();
        await expect(panel).toHaveAttribute('data-phase', 'place');
        // A seed in the pouch, as the Spoils would leave one (between bouts only).
        expect(await page.evaluate((item: string) => (window as any).__pmdTestApi.colosseumGrantItems(item, 1), SEED)).toBe(true);
        expect((await colosseum(page))!.run).toMatchObject({
            army: [{ species: starter, from: 'starter' }],
            items: [{ item: SEED, count: 1 }],
        });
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
        // Control of turn 1, asked for by mouse; the seed comes first.
        await page.getByTestId('colosseum-control-toggle').click();
        await expect(page.getByTestId('colosseum-control-status')).toHaveAttribute('data-state', 'pending');
        // 3x, by mouse: the speed the replay after the reload starts at.
        await page.getByTestId('colosseum-speed-3').click();
        await expect(page.getByTestId('colosseum-speed-3')).toHaveAttribute('aria-pressed', 'true');
        // The pouch: Enter takes its one stack (the click left the cursor on the button).
        await page.getByTestId('colosseum-items-stack-0').press('Enter');
        // The target: the cursor is on the first foe; Enter throws it.
        await expect(items).toHaveAttribute('data-phase', 'target');
        await expect(page.getByTestId('colosseum-items-target-0')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(items).toHaveCount(0);
        await expect(page.getByTestId('colosseum-paused')).toBeVisible();
        // The same boundary, then the order: the starter is the one fighter to take.
        const hop = page.getByTestId('colosseum-hop');
        await expect(hop).toHaveAttribute('data-phase', 'pick');
        await expect(page.getByTestId('colosseum-hop-fighter-0')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(hop).toHaveAttribute('data-phase', 'order');
        await page.getByTestId('colosseum-hop-wait').click();
        await expect(hop).toHaveCount(0);
        await expect.poll(async () => (await colosseum(page))!.run!.sealed!.hop?.orders.length).toBe(1);

        const before = (await colosseum(page))!;
        expect(before.phase).toBe('bout');
        expect(before.run!.items).toEqual([]);
        const { id, rev } = before.run!;
        const { seed, uses, hop: ordered } = before.run!.sealed!;
        expect(uses).toMatchObject([{ turn: 0, item: SEED }]);
        expect(ordered).toEqual({ at: 1, orders: [{ turn: 1, id: 'r0', type: 'wait' }] });

        // ── the reload ──
        await openApp(page);
        await playFromMenu(page, { starter: null, beats: [] });
        // A reload is a new session: the gate is opened again before the walk in.
        await page.evaluate(() => (window as any).__pmdTestApi.colosseumGate(true));
        await enterArena(page);

        // Back in the arena the sealed bout plays again — the same seed, the
        // same use and order, the token still spent — and settles on the
        // winner the receipt sealed.
        const scoreboard = page.getByTestId('colosseum-scoreboard');
        await expect(scoreboard).toBeVisible({ timeout: 30_000 });
        // Held on P while it is read: the replay is bout 1 at 3x, over in
        // seconds, and the scoreboard (with its speed buttons) and the sealed
        // record are gone the moment it settles. Read after an end, the speed
        // check waited out its 10s and the record read `sealed: null`.
        await page.keyboard.press('p');
        await expect(page.getByTestId('colosseum-paused')).toBeVisible();
        const replay = (await colosseum(page))!;
        expect(replay.run).toMatchObject({ id, rev, items: [], sealed: { seed, uses, hop: ordered } });
        // The starter picked before the reload is still the army.
        expect(replay.run!.army).toEqual([{ species: starter, from: 'starter' }]);
        expect(replay.sealedWinner).toBe(before.sealedWinner);
        // The speed pressed before the reload, not the 1x default.
        await expect(scoreboard.getByTestId('colosseum-speed-3')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('colosseum-3d-canvas')).toBeHidden();
        // The use and the order are replayed, never asked for again. The
        // starter is still under control, so turn 2 would wait for its order:
        // H hands it back (at that turn, or on its panel if it is up), and P
        // plays the bout on to its result with no panel in its way.
        await page.keyboard.press('h');
        await page.keyboard.press('p');
        await expect(page.getByTestId('colosseum-paused')).toHaveCount(0);
        await expect(page.getByTestId('colosseum-result')).toBeVisible({ timeout: 60_000 });
        await expect(items).toHaveCount(0);

        const after = (await colosseum(page))!;
        // One settle: the bout counter moved by one and the prize is in the
        // purse once (below), the token not given back. Revisions say only
        // that it moved on: every turn is saved as it is watched.
        expect(after.run).toMatchObject({ id, bout: before.run!.bout + 1, items: [], sealed: null });
        expect(after.run!.rev).toBeGreaterThan(rev);
        expect(after.run!.last).toMatchObject({ bout: 0, winner: before.sealedWinner });
        expect(after.run!.purse).toBe(after.run!.last!.prize);
        expect(after.run!.hearts).toBe(before.run!.hearts - (after.run!.last!.outcome === 'lose' ? 1 : 0));
        // Carried Poké never moves mid-run: the fee left at the start, and the run pays only at its end.
        expect(after.money).toBe(before.money);
    });
});
