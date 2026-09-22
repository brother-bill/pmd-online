import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * The Wares counter's shelves, and a bought prop drawn from real art
 * (design doc 31 §4 D1).
 *
 * The unit specs prove the registry, the manifest and the tab strip agree on
 * paper. What none of them can prove is the two things the ticket is
 * actually for:
 *
 *  1. the counter really does browse by shelf — eleven tabs, one icon
 *     grid, and a cell on the Seating shelf is a seat (doc 29 §6c's rule
 *     kept while the tab count went from three to eleven);
 *  2. a prop you buy and put down is DRAWN — a `furniture-<id>` image on the
 *     display list, from a PNG the CDN really serves, and not the labelled
 *     grey rectangle every placeholder row still renders.
 *
 * (2) is the whole point of D1: the art was on the CDN the entire time and
 * the game drew a rectangle over it.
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
    // The ground under all of them (doc 33 §3, W5a): one row that moves the
    // whole base to another camp.
    'Ground',
    // Not a thing for the house at all (doc 23 §11.4) — an emote goes on you.
    'Emotes',
];

/**
 * Shelves whose rows are not BAG items, so "buy the first row" would prove
 * something other than what this spec is about — and, for Ground, would move
 * the base out from under the rest of the suite.
 */
const NOT_SHOPPING: readonly string[] = ['Ground', 'Emotes'];

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('objects/Stump_Chair.None.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

test.describe('Kecleon Wares after doc 31 D1', () => {
    test('browses by shelf, and a bought stump stool is drawn from real art', async ({ page }) => {
        test.setTimeout(240_000); // hub staging + the plot scene + prop loads
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 90_000 },
        );

        // A cabin, because a tent has no grid to put a chair on (tier 0
        // refuses the editor by design), and enough Poké for any shelf.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.setHomeTier(1);
            await api.earnMoney(50_000);
        });

        // ─── (1) the shelves ───
        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('wareshop'));
        const dialog = page.locator('app-kecleon-shop-dialog');
        await expect(dialog).toBeVisible();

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

        await dialog.getByRole('button', { name: 'Leave' }).click();
        await expect(dialog).toHaveCount(0);

        // ─── (2) the prop ───
        // Granted rather than bought, for the reason in this file's header.
        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('stump_chair', 1));

        await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
            { timeout: 60_000 },
        );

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
