import { test, expect } from '../helpers/fixtures';
import { enterPlot } from '../helpers/boot';
import { playerPos } from '../helpers/walk';
import { closeDialog } from '../helpers/close-dialog';

/**
 * Sudowoodo Wares: the counter on the square, its shelves, and a bought prop
 * drawn from real art (design doc 31 §4 D1).
 *
 * The counter was Kecleon's stall on the base (doc 32 §3 / §6 H4) until the
 * owner took it off the base entirely (2026-10-13) and gave the same shop to
 * Sudowoodo on the square's east road. So the counter is opened in the square
 * now, and the plot is visited only for the half that needs a yard.
 *
 * The unit specs prove the registry, the manifest and the tab strip agree on
 * paper, that Sudowoodo is reachable AND offered on the square
 * (`hub-station-reach.spec.ts`) and that no camp map carries a `wares` point
 * any more (`terrain-descriptor.spec.ts`). What none of them can prove is
 * what the ticket is actually for:
 *
 *  0. the live square stands the `wareshop` counter, and the live base
 *     mounts no stall;
 *  1. the counter really does browse by shelf — eleven tabs, one icon
 *     grid, and a cell on the Seating shelf is a seat (doc 29 §6c's rule
 *     kept while the tab count went from three to eleven) — and a row
 *     bought there is a real purchase;
 *  2. a prop you buy and put down is DRAWN — a `furniture-<id>` image on the
 *     display list, from a PNG the CDN really serves, and not the labelled
 *     grey rectangle every placeholder row still renders.
 *
 * (2) is the whole point of D1: the art was on the CDN the entire time and
 * the game drew a rectangle over it.
 *
 * The counter is opened with `openDistrictStation('wareshop')` in the square,
 * not by walking up and pressing E: that hook runs `HubWorldScene.openStation`,
 * the same handler the E key reaches from Sudowoodo's prompt, and the walk to
 * him is the unit spec's.
 *
 * WHY THE PURCHASE IS NOT "buy the Stump Stool". The Wares stock is a
 * date-seeded roll of four to ten rows out of eighty-eight (`dailyShopStock`,
 * doc 08 §3), so no named piece is reliably on the shelf today, and a probe
 * that demanded one would be a spec that fails on most dates for no reason.
 * So the buy is "whatever this shelf has", asserted against the shelf's own
 * meaning; the Stump Stool is granted and placed afterwards, which is the
 * half that needs a specific texture to read back.
 *
 * Requires the asset CDN (the prop PNG); skips itself when it is
 * unreachable, like the rest of the canvas suite.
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



test.describe('Sudowoodo Wares on the square, after doc 31 D1', () => {
    test('the counter is in the square, browses by shelf, and a bought stool is drawn', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['objects/Stump_Chair.None.png']);


        // A cabin, because a tent has no grid to put a chair on (tier 0
        // refuses the editor by design), and enough Poké for any shelf.
        // Written with Phaser's loop asleep (`arrange`), as every write here.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.setHomeTier(1);
                await api.earnMoney(50_000);
            });
        });

        // ─── (0) the square has the counter ───
        await page.waitForFunction(() => !!(window as any).__pmdTestApi.hubStations(), {
            timeout: 90_000,
        });
        const square = await page.evaluate(() => (window as any).__pmdTestApi.hubStations());
        expect(square.stations.map((s: { key: string }) => s.key)).toContain('wareshop');

        // ─── (1) the shelves ───
        // The square's own walk-up handler, minus the walk.
        const opened = await page.evaluate(() =>
            (window as any).__pmdTestApi.openDistrictStation('wareshop'),
        );
        expect(opened, 'the square is not the live scene').toBe(true);
        const dialog = page.locator('app-kecleon-shop-dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('h2.title')).toHaveText('Sudowoodo Wares');

        const tabs = dialog.locator('.tab');
        await expect(tabs).toHaveText([...SHELVES, 'Sell']);
        // The strip opens on the first shelf, not on a vanished "Buy".
        await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');

        // One icon grid serves all eleven (doc 29 §6c): exactly one, and the
        // rail with it, no matter which tab is showing.
        await expect(dialog.locator('ul.grid')).toHaveCount(1);
        await expect(dialog.locator('app-pmd-cursor-rail')).toHaveCount(1);

        // Walk every shelf. Each one either has cells or says so — and the
        // grid's accessible name follows the tab, which is what a screen
        // reader is told changed.
        // By INDEX, not by text: a tab's textContent carries the template's
        // own whitespace, so an anchored /^Seating$/ never matches it.
        const shelvesWithStock: number[] = [];
        for (const [i, shelf] of SHELVES.entries()) {
            await tabs.nth(i).click();
            await expect(dialog.locator('ul.grid')).toHaveAttribute(
                'aria-label',
                `${shelf} shelf`,
            );
            const wares = dialog.locator('.grid [role="gridcell"] button.icon');
            if ((await wares.count()) > 0) {
                if (!NOT_SHOPPING.includes(shelf)) shelvesWithStock.push(i);
            } else {
                await expect(dialog.locator('.cell.empty')).toBeVisible();
            }
        }
        // The roll is 4–10 rows and the swatch shelves are empty until a
        // dungeon is cleared, so SOME shelf has something every day.
        expect(shelvesWithStock.length, 'every shelf was empty today').toBeGreaterThan(0);

        // The swatch shelf is gated on clears and nothing else (doc 22 §5.3),
        // and it has to follow a clear that lands while the counter is OPEN
        // (owner 2026-09-23: cleared dungeons, no swatches). A fresh save
        // says why it is empty — not "come back tomorrow", which a refresh
        // could never make true.
        const wallpaper = SHELVES.indexOf('Wallpaper');
        await tabs.nth(wallpaper).click();
        await expect(dialog.locator('.cell.empty')).toContainText('Clear a dungeon');
        // The flag first: a Tiny Woods clear on the live square starts Team
        // Alakazam's walk-and-talk behind the counter (`pit-mode.spec.ts`).
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.setStoryFlag('team-alakazam-intro');
                await api.markCleared('tiny-woods');
            });
        });
        await expect(dialog.locator('.grid [role="gridcell"] button.icon').first()).toBeVisible();
        await expect(dialog.locator('.cell.empty')).toHaveCount(0);

        // Buy the first cell of the first stocked shelf, for real. A cell is
        // ONE control that opens the ware's action menu (doc 29 §6c), so the
        // purchase is two presses now, and the NAME is on the cell's label
        // rather than in a column of its own.
        await tabs.nth(shelvesWithStock[0]).click();
        const firstCell = dialog.locator('.grid [role="gridcell"] button.icon').first();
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

        // ─── (2) the prop ───
        // On the base, which mounts no stall any more: its walk-up points are
        // the door and the sign. The walker is a CDN fetch behind the map, so
        // both are polled for.
        await enterPlot(page);
        await expect(async () => {
            const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
            expect(base?.terrain).toBe('forest'); // a fresh save has never picked
            expect(base?.anchors).toHaveProperty('door');
            expect(base?.anchors).toHaveProperty('sign');
            expect(base?.anchors).not.toHaveProperty('wares');
            expect(await playerPos(page)).not.toBeNull();
        }).toPass({ timeout: 30_000 });

        // Granted rather than bought, for the reason in this file's header.
        // The editor is the plot's.
        await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(() => api.addToBag('stump_chair', 1));
        });

        const placed = await page.evaluate(async () => {
            const editor = (window as any).__pmdTestApi.homeEditor;
            if (!(await editor.open())) return { opened: false, placed: false, state: null };
            editor.select('stump_chair');
            editor.cursor(2, 3);
            const ok = await editor.place();
            const state = editor.state();
            editor.close();
            return { opened: true, placed: ok, state };
        });
        expect(placed.opened, 'the editor refused to open').toBe(true);
        expect(
            placed.placed,
            `place() refused: ${placed.state?.announcement ?? 'no reason given'}`,
        ).toBe(true);
        expect(placed.state.placed).toContainEqual(
            expect.objectContaining({ furnitureId: 'stump_chair', x: 2, y: 3 }),
        );

        await expect(async () => {
            const opened = await page.evaluate(() =>
                (window as any).__pmdTestApi.openPlotHouse(),
            );
            expect(opened).toBe(true);
        }).toPass({ timeout: 60_000 });

        // The payload: a real image, from the real PNG, on screen. A
        // placeholder row would be a Rectangle with no texture key at all,
        // so finding this key is itself the "art landed" assertion.
        await expect(async () => {
            const sprites = await page.evaluate(() =>
                (window as any).__pmdTestApi.sceneSprites('furniture-stump_chair'),
            );
            expect(sprites.length, 'no stump stool on the display list').toBe(1);
            expect(sprites[0].visible).toBe(true);
            expect(sprites[0].alpha).toBeGreaterThan(0);
            // A still prop is a plain image, never the sheet atlas the
            // animated flower rows draw from.
            expect(sprites[0].texture).toBe('furniture-stump_chair');
            expect(sprites[0].anims?.isPlaying ?? false).toBe(false);
        }).toPass({ timeout: 60_000 });
    });
});
