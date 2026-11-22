import { test, expect } from '../helpers/fixtures';
import { closeDialog } from '../helpers/close-dialog';
import { enterPlot } from '../helpers/boot';

/**
 * Sudowoodo Wares: his stall on the player's own base, its shelves, and a
 * real purchase there (design doc 31 §4 D1).
 *
 * The counter was Kecleon's stall on the base (doc 32 §3 / §6 H4) until the
 * owner took it off the base (2026-10-13) and gave the same shop to
 * Sudowoodo on the square's east road; the owner's playtest of 2026-11-21
 * sent Sudowoodo and his stall out to the player's own camp, beside the west
 * road ("a 3d stand and sudowoodo standing behind"). So the counter is
 * walked up to on the base.
 *
 * The unit specs prove the registry, the manifest and the tab strip agree on
 * paper, where each camp's stall stands and that it is reachable and
 * offered there (`wares-stall-reach.spec.ts`), what the plot draws, makes
 * solid and opens (`plot-wares-stall.spec.ts`), the 3D stand
 * (`camp-3d-props.spec.ts`), and that the square no longer reads the stall
 * out of its contract (`square-v5-reach.spec.ts`). What this proves in a
 * browser:
 *
 *  0. the live square has no counter any more, and the base does: the
 *     stall's two sheets and Sudowoodo's sprite stand on its point;
 *  1. standing in front of the counter, the walk-up prompt is the Wares, and
 *     E (the real key, through Phaser's window listener) opens the shop;
 *  2. the counter really does browse by shelf — every shelf's tab, one icon
 *     grid whose accessible name follows the tab (doc 29 §6c's rule kept
 *     while the tab count went from three to fourteen) — and a row bought
 *     there is a real purchase.
 *
 * Trimmed 2026-11-05 (owner-approved test audit). It used to visit all
 * fourteen shelves, clear a dungeon to watch the Wallpaper shelf re-stock,
 * then enter the base and place and draw a Stump Stool. The shelf contents,
 * the clear-gated swatch shelf and its live re-stock are
 * `kecleon-shop-dialog.component.spec.ts` ("shows only the selected shelf…",
 * "lists the wallpaper of a cleared dungeon", "re-stocks the open shelf when
 * a clear lands…"); a Stump Stool placed and drawn from its real PNG is
 * `furniture-anchoring.spec.ts`'s stool test.
 *
 * The walker is put down in front of the counter (`placeWalker`) rather than
 * walked there: the route is the reach spec's to prove.
 *
 * WHY THE PURCHASE IS NOT A NAMED PIECE. The Wares stock is a date-seeded
 * roll of four to ten rows out of eighty-eight (`dailyShopStock`, doc 08 §3),
 * so no named piece is reliably on the shelf today. So the buy is "the first
 * stocked shelf's first row", asserted against the shelf's own meaning.
 *
 * Requires the asset CDN; skips itself when it is unreachable, like the rest
 * of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** The ten shelves doc 31 §4 D1 names, in tab order, plus Sell. */
const SHELVES = [
    'Seating',
    'Tables',
    'Storage',
    'Wall art',
    'Statues',
    'Plants',
    'Outdoor',
    'Rugs',
    'Wallpaper',
    'Floor',
    // Crafting (doc 53 §2.3): the stations, tools, bulk materials and
    // the day's recipe scrolls.
    'Workshop',
    // The ground under all of them (doc 33 §3, W5a): one row that moves the
    // whole base to another camp.
    'Ground',
    // Not things for the house at all (doc 23 §11.4) — a hat and an emote
    // go on you.
    'Wardrobe',
    'Emotes',
];

/**
 * Shelves whose rows are not BAG items, so "buy the first row" would prove
 * something other than what this spec is about — and, for Ground, would move
 * the base out from under the rest of the suite.
 */
const NOT_SHOPPING: readonly string[] = ['Ground', 'Wardrobe', 'Emotes'];

test.describe('Sudowoodo Wares on the base, after doc 31 D1', () => {
    test('the counter stands on the base, opens from its walk-up with E, browses by shelf, and a row bought there is paid for', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/forest.png', 'feature/hub-world/square-v5/objects/stall-back.png']);

        // Enough Poké for any shelf, and the west road open. Written with
        // Phaser's loop asleep (`arrange`).
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.earnMoney(50_000);
                await api.markStoryBeat('square.plot');
                await api.markStoryBeat('home.arrival');
            });
        });

        // ─── (0) the square has no counter; the base does ───
        await page.waitForFunction(() => !!(window as any).__pmdTestApi.hubStations(), {
            timeout: 90_000,
        });
        const square = await page.evaluate(() => (window as any).__pmdTestApi.hubStations());
        expect(square.stations.map((s: { key: string }) => s.key)).not.toContain('wareshop');

        await enterPlot(page);
        // The two sheets are up with the camp; Sudowoodo's sprite is a CDN
        // fetch that lands after it, so the three are polled together.
        await expect(async () => {
            const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
            expect(base?.wares).toMatchObject({ back: true, counter: true, keeper: true });
            expect(base.anchors.wares).toEqual(base.wares.at);
        }).toPass({ timeout: 40_000 });
        const at: { x: number; y: number } = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().wares.at);

        // ─── (1) in front of the counter, the prompt is his, and E opens it ───
        // The counter's front edge is 18 px below his feet; a walker's feet
        // box hangs below its sprite's y, so 30 px clears the box.
        expect(await page.evaluate(([x, y]) => (window as any).__pmdTestApi.placeWalker(x, y), [at.x, at.y + 30])).toBe(true);
        await page.waitForFunction(() => (window as any).__pmdTestApi.districtStations()?.prompt === 'wares', undefined, {
            timeout: 30_000,
        });
        await page.keyboard.press('e');
        const dialog = page.locator('app-kecleon-shop-dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('h2.title')).toHaveText('Sudowoodo Wares');

        // ─── (2) the shelves ───
        const tabs = dialog.locator('.tab');
        await expect(tabs).toHaveText([...SHELVES, 'Sell']);
        // The strip opens on the first shelf, not on a vanished "Buy".
        await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');

        // One icon grid serves every shelf (doc 29 §6c): exactly one, and the
        // rail with it.
        await expect(dialog.locator('ul.grid')).toHaveCount(1);
        await expect(dialog.locator('app-pmd-cursor-rail')).toHaveCount(1);

        // The first shelf with stock today. The grid's accessible name
        // follows each tab, which is what a screen reader is told changed.
        // By INDEX, not by text: a tab's textContent carries the template's
        // own whitespace, so an anchored /^Seating$/ never matches it. The
        // roll is 4–10 rows, so SOME bag shelf has something every day.
        const wares = dialog.locator('.grid [role="gridcell"] button.icon');
        let stocked = -1;
        for (const [i, shelf] of SHELVES.entries()) {
            if (NOT_SHOPPING.includes(shelf)) continue;
            await tabs.nth(i).click();
            await expect(dialog.locator('ul.grid')).toHaveAttribute('aria-label', `${shelf} shelf`);
            if ((await wares.count()) > 0) {
                stocked = i;
                break;
            }
            await expect(dialog.locator('.cell.empty')).toBeVisible();
        }
        expect(stocked, 'every shelf was empty today').toBeGreaterThanOrEqual(0);
        await expect(dialog.locator('ul.grid')).toHaveCount(1);

        // Buy its first cell, for real. A cell is ONE control that opens the
        // ware's action menu (doc 29 §6c), so the purchase is two presses,
        // and the NAME is on the cell's label rather than in a column.
        const firstCell = wares.first();
        const boughtName = (await firstCell.getAttribute('aria-label'))!.split(',')[0].trim();
        const moneyBefore = await page.evaluate(
            async () => (await (window as any).__pmdTestApi.getProfile()).money,
        );
        await firstCell.click();
        await dialog.locator('.panel-actions button').click();
        await expect(dialog.locator('.notice')).toContainText(/Bought/);
        const moneyAfter = await page.evaluate(
            async () => (await (window as any).__pmdTestApi.getProfile()).money,
        );
        expect(moneyAfter, `${boughtName} cost nothing`).toBeLessThan(moneyBefore);

        await closeDialog(dialog);
        await expect(dialog).toHaveCount(0);
    });
});
