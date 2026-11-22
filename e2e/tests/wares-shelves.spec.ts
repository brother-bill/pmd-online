import { test, expect } from '../helpers/fixtures';
import { closeDialog } from '../helpers/close-dialog';

/**
 * Sudowoodo Wares: the counter on the square, its shelves, and a real
 * purchase there (design doc 31 §4 D1).
 *
 * The counter was Kecleon's stall on the base (doc 32 §3 / §6 H4) until the
 * owner took it off the base entirely (2026-10-13) and gave the same shop to
 * Sudowoodo on the square's east road. So the counter is opened in the square.
 *
 * The unit specs prove the registry, the manifest and the tab strip agree on
 * paper, that Sudowoodo is reachable AND offered on the square
 * (`hub-station-reach.spec.ts`) and that no camp map carries a `wares` point
 * any more (`terrain-descriptor.spec.ts`). What this proves in a browser:
 *
 *  0. the live square stands the `wareshop` counter;
 *  1. the counter really does browse by shelf — every shelf's tab, one icon
 *     grid whose accessible name follows the tab (doc 29 §6c's rule kept
 *     while the tab count went from three to fourteen) — and a row bought
 *     there is a real purchase.
 *  2. the Emotes shelf draws every emote as it will look over the player's
 *     head, off the live CDN (owner playtest 2026-11-21): each cell is an
 *     `app-emote-preview`, never a bare glyph; the Buy panel names the KIND
 *     ("Emote"), stages the emote on the leader's own sprite and portrait,
 *     and says in words what is bought and how it is used. Which art each
 *     kind picks, and its fallback, is `emote-preview.component.spec.ts`;
 *     this is the seam a unit spec cannot see: the real files loading.
 *
 * Trimmed 2026-11-05 (owner-approved test audit). It used to visit all
 * fourteen shelves, clear a dungeon to watch the Wallpaper shelf re-stock,
 * then enter the base and place and draw a Stump Stool. The shelf contents,
 * the clear-gated swatch shelf and its live re-stock are
 * `kecleon-shop-dialog.component.spec.ts` ("shows only the selected shelf…",
 * "lists the wallpaper of a cleared dungeon", "re-stocks the open shelf when
 * a clear lands…"); a Stump Stool placed and drawn from its real PNG is
 * `furniture-anchoring.spec.ts`'s stool test; a base without a stall is
 * `terrain-descriptor.spec.ts`.
 *
 * The counter is opened with `openDistrictStation('wareshop')` in the square,
 * not by walking up and pressing E: that hook runs `HubWorldScene.openStation`,
 * the same handler the E key reaches from Sudowoodo's prompt, and the walk to
 * him is the unit spec's.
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

test.describe('Sudowoodo Wares on the square, after doc 31 D1', () => {
    // Two tests on one counter: one worker, one boot.
    test.describe.configure({ mode: 'serial' });

    test('the counter is in the square, browses by shelf, and a row bought there is paid for', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        // Enough Poké for any shelf. Written with Phaser's loop asleep
        // (`arrange`).
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(() => api.earnMoney(50_000));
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

    test('the Emotes shelf shows each emote as it will look, and says what it is', async ({ game }, testInfo) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await page.waitForFunction(() => !!(window as any).__pmdTestApi.hubStations(), {
            timeout: 90_000,
        });
        const opened = await page.evaluate(() =>
            (window as any).__pmdTestApi.openDistrictStation('wareshop'),
        );
        expect(opened, 'the square is not the live scene').toBe(true);
        const dialog = page.locator('app-kecleon-shop-dialog');
        await expect(dialog).toBeVisible();
        await dialog.locator('.tab').nth(SHELVES.indexOf('Emotes')).click();
        await expect(dialog.locator('ul.grid')).toHaveAttribute('aria-label', 'Emotes shelf');

        // Every cell is the emote itself: a preview, never the bare glyph.
        const wares = dialog.locator('.grid [role="gridcell"] button.icon');
        await expect(wares.first()).toBeVisible();
        const count = await wares.count();
        expect(count).toBeGreaterThan(0);
        await expect(dialog.locator('.grid app-emote-preview')).toHaveCount(count);
        await expect(dialog.locator('.grid .art.glyph')).toHaveCount(0);

        // The first cell is an animation emote (the shelf sorts anim.* first):
        // its stage plays the leader's real sprite off the CDN.
        await wares.first().click();
        const panel = dialog.locator('.panel');
        await expect(panel.locator('.panel-kind')).toHaveText('Emote');
        const stage = panel.locator('app-emote-preview.stage');
        await expect(stage).toHaveAttribute('data-emote-kind', 'anim');
        await expect(stage).toHaveAttribute('data-emote-art', 'sprite', { timeout: 30_000 });
        await expect(panel.locator('.panel-desc')).toContainText(/^An emote: your .+ performs “.+” right where it stands\./);
        await expect(panel.locator('.panel-desc')).toContainText('emote wheel');
        await testInfo.attach('emotes-shelf-anim', { body: await dialog.screenshot(), contentType: 'image/png' });

        // A portrait emote, where the page shows one: the leader's own face
        // in the bubble, not a species stand-in or an emoji.
        const portraitCell = dialog.locator('.grid button.icon:has(app-emote-preview[data-emote-kind="portrait"])').first();
        if ((await portraitCell.count()) > 0) {
            await portraitCell.click();
            await expect(stage).toHaveAttribute('data-emote-kind', 'portrait');
            await expect(stage).toHaveAttribute('data-emote-art', 'portrait', { timeout: 30_000 });
            await expect(stage.locator('.bubble img.portrait')).toBeVisible();
            await expect(panel.locator('.panel-desc')).toContainText(/own portrait pops up in a speech bubble/);
            await testInfo.attach('emotes-shelf-portrait', { body: await dialog.screenshot(), contentType: 'image/png' });
        }

        await closeDialog(dialog);
        await expect(dialog).toHaveCount(0);
    });
});
