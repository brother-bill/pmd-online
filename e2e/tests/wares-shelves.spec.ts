import type { Locator, Page, Request } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { closeDialog } from '../helpers/close-dialog';
import { enterPlot } from '../helpers/boot';
import { waresStockResponseFor } from '@singularity/pmd-contracts';
import { closeWaresStock, routeWaresStock } from '../helpers/wares-stock';
import { waitForSceneRevealed } from '../helpers/scene-reveal';
import EN from '../../public/i18n/en.json';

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
 *     there is a real purchase;
 *  3. it draws no Refresh: the stock is api-time's one list (#4598);
 *  4. with no stock to be had (a 503), the shelves are ONE closed tab
 *     whose panel says so once (Sudowoodo's portrait, the line, Try again,
 *     no pager and no footer line), Sell still buys back, and Try again
 *     once api-time answers brings every shelf back;
 *  5. under the title, the server's weekday set ("Monday Items"), or on a
 *     seasonal day the season's line, and when the stock changes, none of
 *     them at a closed counter. Which key each weekday and season reads,
 *     and the formatting of both dates, are the unit specs'
 *     (`wares-day.spec.ts`, and the dialog's "the day's heading" block);
 *     this proves they reach a real pane from a real answer;
 *  6. the Emotes shelf draws every emote as it will look over the player's
 *     head, off the live CDN (owner playtest 2026-11-21): each cell is an
 *     `app-emote-preview`, never a bare glyph; the Buy panel names whose
 *     face a face is, stages the emote on the leader's own sprite and portrait,
 *     and says in words what is bought and how it is used. Which art each
 *     kind picks, and its fallback, is `emote-preview.component.spec.ts`;
 *     this is the seam a unit spec cannot see: the real files loading;
 *  7. Sudowoodo's menu (owner 2026-12-28) sells from the quick shop, two
 *     things of two shelves in one press,
 *     and opens the Workshop shelf without the 3D shop: no room view, and no
 *     request for a model before the preview panel is open. The suite's
 *     build has the packs off, where his stall opens the counter itself, so
 *     the menu is opened by the test API; that the walk-up opens it where
 *     they are on is `plot-wares-stall.spec.ts`'s.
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
 * walked there: the route is the reach spec's to prove. The later tests stand
 * in the square and open the counter's dialog alone (`openWares`,
 * `openHubStation`): their subject is the dialog, not the stall.
 *
 * THE STOCK IS STUBBED, AS TODAY'S. The Wares stock is api-time's
 * (`GET /pmd/wares`, #4598), and the e2e build has no api-time, so
 * `routeWaresStock` answers it and the purchase check with pmd-contracts'
 * own builders for today's game day. The unit spec
 * (`kecleon-shop-dialog.component.spec.ts`, "Sudowoodo Wares on api-time's
 * stock") holds each check verdict and closed reason; this holds the seam: a
 * real request, a real answer, a real purchase.
 *
 * WHY THE PURCHASE IS NOT A NAMED PIECE. Today's stock is a date-seeded
 * roll of six to twelve furniture rows out of the catalogue, plus two set
 * slots (pmd-contracts' `waresStockForDayKey`), so no named piece is
 * reliably on the shelf today.
 * So the buy is "the first stocked shelf's first row", asserted against the
 * shelf's own meaning.
 *
 * Requires the asset CDN; skips itself when it is unreachable, like the rest
 * of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** The ten shelves doc 31 §4 D1 names, in tab order, and the rest. */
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
 * The two tabs every counter has after its shelves, open or closed: Sell, and
 * Buy back for the last things sold to it today (#5802).
 */
const COUNTER_TABS = ['Sell', 'Buy back'];

/**
 * Shelves whose rows are not BAG items, so "buy the first row" would prove
 * something other than what this spec is about — and, for Ground, would move
 * the base out from under the rest of the suite.
 */
const NOT_SHOPPING: readonly string[] = ['Ground', 'Wardrobe', 'Emotes'];

/** A line with one `{{param}}` hole, as a pattern its rendered text matches. */
function withHole(line: string): RegExp {
    const [before, after] = line.split(/\{\{\w+\}\}/);
    const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escape(before)}.+${escape(after ?? '')}$`);
}

/** Today's weekday set, as api-time (and the stub) names it. */
const todaysWeekday = (): string => EN.story.shop.wares.weekday[waresStockResponseFor(new Date()).weekday];

/** What kind of day the header says it is: the season's line on a seasonal day, else the weekday set. */
async function expectTodaysHeading(dialog: Locator): Promise<void> {
    const season = waresStockResponseFor(new Date()).season;
    if (season) await expect(dialog.locator('.wares-day .season')).toHaveText(withHole(EN.story.shop.wares.season[season.id]));
    else await expect(dialog.locator('.wares-day .weekday')).toHaveText(todaysWeekday());
}

/**
 * Open Sudowoodo's counter, its dialog alone (`openHubStation`): the walk
 * up to his stall on the base is the first test's, and these stand in the
 * square.
 */
async function openWares(page: Page): Promise<Locator> {
    const opened = await page.evaluate(() =>
        (window as any).__pmdTestApi.openHubStation('wareshop'),
    );
    expect(opened, 'no Wares dialog to open').toBe(true);
    const dialog = page.locator('app-kecleon-shop-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('h2.title')).toHaveText('Sudowoodo Wares');
    return dialog;
}

test.describe.configure({ mode: 'serial' });

test.describe('Sudowoodo Wares on the base, after doc 31 D1', () => {
    test('the counter stands on the base, opens from its walk-up with E, browses by shelf, and a row bought there is paid for', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/forest.png', 'feature/hub-world/square-v5/objects/stall-back.png']);
        await routeWaresStock(page);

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
        // The camp on screen first. The walker, its prompt and the stall are
        // up while the camp still stages behind a camera at alpha 0, and the
        // plot's E handler goes on at the end of that staging
        // (`PlotScene.onDistrictReady`, after two art fetches and the yard),
        // just before the reveal. A player sees neither the prompt nor the
        // stall before then; a script's press can land there, and on the
        // deploy runner one did (run 46725728083: the dialog never opened).
        await waitForSceneRevealed(page, 'the camp');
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

        // ─── (5) the day, under the title ───
        await expectTodaysHeading(dialog);
        await expect(dialog.locator('.wares-day .next-stock')).toHaveText(withHole(EN.story.shop.wares.next_stock));

        // ─── (2) the shelves ───
        const tabs = dialog.locator('.tab');
        await expect(tabs).toHaveText([...SHELVES, ...COUNTER_TABS]);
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
        // day's furniture is 6–12 rows and two set slots, so SOME bag shelf
        // has something every day.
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

    test('his menu sells from the quick shop and opens the Workshop, and never loads the 3D shop', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await routeWaresStock(page);
        await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(() => api.earnMoney(50_000));
        });
        // What a room or a piece is drawn from in 3D, wherever a build has the
        // packs; their lists and pictures are the quick shop's to read.
        const models: string[] = [];
        const hear = (request: Request) => {
            if (/\/pack\/piece\//.test(request.url())) models.push(request.url());
        };
        page.on('request', hear);
        // Answered at once: there is nothing at the address a build without the packs has for them.
        const nowhere = 'http://localhost:8098/**';
        await page.route(nowhere, route => route.fulfill({ status: 404 }));
        try {
            expect(await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('waresmenu'))).toBe(true);
            const words = EN.packRooms.wares.menu;
            const menu = page.locator('app-wares-menu-dialog');
            const choice = (key: 'quick' | 'workshop' | 'browse' | 'leave') => menu.locator(`[data-choice="${key}"]`);
            await expect(choice('quick')).toBeFocused();
            await page.keyboard.press('Enter');
            const quick = page.locator('app-wares-quick-dialog');
            await expect(quick.locator('h2')).toHaveText(words.quick);
            const money = () => page.evaluate(async () => (await (window as any).__pmdTestApi.getProfile()).money as number);
            const before = await money();

            // Two things ticked by the keys, on two shelves, and one press for both.
            const ware = quick.locator('[data-ware]').first();
            await ware.locator('input').focus();
            await page.keyboard.press('Space');
            await expect(ware.locator('input')).toBeChecked();
            await quick.getByRole('tab', { name: EN.packRooms.wares.shelf.emotes }).click();
            await quick.locator('[data-ware] input').first().focus();
            await page.keyboard.press('Space');
            await expect(quick.locator('[data-testid="quick-count"]')).toHaveText('Selected: 2');
            const total = Number((await quick.locator('[data-testid="quick-total"]').textContent())!.replace(/\D/g, ''));
            await quick.locator('[data-testid="quick-pay"]').focus();
            await page.keyboard.press('Enter');
            await expect(quick.locator('[data-testid="quick-notice"]')).toHaveText('Bought: 2.');
            expect(await money()).toBe(before - total);
            await quick.getByRole('tab', { name: EN.packRooms.wares.quick.furniture }).click();
            await expect(ware).toContainText('You own 1');

            // 3D is asked for by the preview panel, and by nothing before it.
            // This build has no packs to answer, so the panel keeps the picture.
            expect(models).toEqual([]);
            await ware.locator('[data-control="look"]').click();
            const panel = page.locator('app-wares-preview-dialog');
            await expect(panel.locator('[data-preview="flat"]')).toBeVisible();
            expect(models.length).toBeGreaterThan(0);
            const first = await panel.locator('h2').textContent();
            await expect(panel.locator('[data-testid="preview-next"]')).toBeFocused();
            await page.keyboard.press('Enter');
            await expect(panel.locator('h2')).not.toHaveText(first!);
            await closeDialog(panel);
            await expect(ware.locator('[data-control="look"]')).toBeFocused();

            // Back to the menu, and on to the Workshop.
            await page.keyboard.press('Escape');
            await expect(quick).toHaveCount(0);
            await expect(choice('quick')).toBeFocused();
            await choice('workshop').click();
            const workshop = page.locator('app-kecleon-shop-dialog');
            await expect(workshop.locator('h2.title')).toHaveText(words.workshop);
            await expect(workshop.locator('.tab')).toHaveCount(1);
            await expect(workshop.locator('.tab')).toBeHidden();
            await expect(workshop.locator('.grid button.icon').first()).toHaveAttribute('aria-label', /^Crafting Table, /);
            // No tab is on show to start on: the keys are on the first ware.
            await expect(workshop.locator('.grid button.icon').first()).toBeFocused();
            await closeDialog(workshop);
            await expect(choice('workshop')).toBeFocused();

            await expect(page.locator('app-room-view, app-wares-shop-dialog')).toHaveCount(0);
            await choice('leave').click();
            await expect(menu).toHaveCount(0);
        } finally {
            page.off('request', hear);
            await page.unroute(nowhere);
        }
    });

    test('draws no Refresh: the stock is api-time’s one list for every player, and names its season', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        // A seasonal day, whatever today is: Halloween's line and rows on
        // today's everyday stock.
        await routeWaresStock(page, { season: 'halloween' });
        const dialog = await openWares(page);
        const day = dialog.locator('.wares-day');
        await expect(day.locator('.weekday')).toHaveCount(0);
        await expect(day.locator('.season')).toHaveText(withHole(EN.story.shop.wares.season.halloween));
        await expect(day.locator('.next-stock')).toHaveText(withHole(EN.story.shop.wares.next_stock));
        // Open, with stock: the Ground shelf (built from the save, and on
        // sale only while the counter is open) has its two rows…
        await dialog.locator('.tab').nth(SHELVES.indexOf('Ground')).click();
        await expect(dialog.locator('.grid [role="gridcell"] button.icon')).toHaveCount(2);
        // …and nothing anywhere in the dialog refreshes them.
        await expect(dialog.locator('.refresh')).toHaveCount(0);
        await expect(dialog.getByRole('button', { name: /refresh/i })).toHaveCount(0);
        await closeDialog(dialog);
        await expect(dialog).toHaveCount(0);
    });

    test('is one closed panel with Try again when the stock cannot be had, and Sell still works', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await routeWaresStock(page);
        const reopen = await closeWaresStock(page);
        let reopened = false;
        try {
            const dialog = await openWares(page);
            const closed = EN.story.shop.wares.closed_state;
            const panel = dialog.locator('.closed-state');
            // The line ONCE, in the body: never again in the footer.
            await expect(panel.locator('.closed-message')).toHaveText(closed.message);
            await expect(dialog.getByText(closed.message)).toHaveCount(1);
            await expect(dialog.locator('.notice')).toHaveCount(0);
            // No stock, so no day to describe: none of the three lines.
            await expect(dialog.locator('.wares-day p')).toHaveCount(0);
            // The shelves are one tab, beside Sell and Buy back; no grid, so no pager.
            const tabs = dialog.locator('.tab');
            await expect(tabs).toHaveText([closed.tab, EN.story.shop.tab.emotes, ...COUNTER_TABS]);
            await expect(dialog.locator('.grid')).toHaveCount(0);
            await expect(dialog.locator('app-pmd-cursor-rail')).toHaveCount(0);
            await expect(dialog.locator('.refresh')).toHaveCount(0);

            // Try again takes focus and draws the ring; pressed while
            // api-time is still down, the panel stays.
            const retry = panel.getByRole('button', { name: closed.retry });
            await retry.focus();
            await expect(retry).toBeFocused();
            await retry.press('Enter');
            await expect(panel.locator('.closed-message')).toHaveText(closed.message);
            await expect(tabs).toHaveText([closed.tab, EN.story.shop.tab.emotes, ...COUNTER_TABS]);

            // Sell needs no stock list, so it still takes the bag.
            await tabs.filter({ hasText: /^\s*Sell\s*$/ }).click();
            await expect(dialog.locator('ul.grid')).toHaveAttribute('aria-label', 'Items you can sell');
            await expect(panel).toHaveCount(0);

            // api-time back: Try again brings every shelf back.
            await tabs.nth(0).click();
            await reopen();
            reopened = true;
            await panel.getByRole('button', { name: closed.retry }).click();
            await expect(tabs).toHaveText([...SHELVES, ...COUNTER_TABS]);
            await expect(dialog.locator('.tab[aria-selected="true"]')).toBeFocused();
            await expect(dialog.locator('.closed-state')).toHaveCount(0);
            await expectTodaysHeading(dialog);
            await closeDialog(dialog);
            await expect(dialog).toHaveCount(0);
        } finally {
            if (!reopened) await reopen();
        }
    });

    test('the Emotes shelf shows each emote as it will look, and says what it is', async ({ game }, testInfo) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await page.waitForFunction(() => !!(window as any).__pmdTestApi.hubStations(), {
            timeout: 90_000,
        });
        // The counter opens only on a day's stock (#4598), even for the
        // emote shelf, which is built from the save.
        await routeWaresStock(page);
        const dialog = await openWares(page);
        await dialog.locator('.tab').nth(SHELVES.indexOf('Emotes')).click();
        await expect(dialog.locator('ul.grid')).toHaveAttribute('aria-label', 'Emotes shelf');

        // Every cell is the emote itself: a preview, never the bare glyph.
        const wares = dialog.locator('.grid [role="gridcell"] button.icon');
        await expect(wares.first()).toBeVisible();
        const count = await wares.count();
        expect(count).toBeGreaterThan(0);
        await expect(dialog.locator('.grid app-emote-preview')).toHaveCount(count);
        await expect(dialog.locator('.grid .art.glyph')).toHaveCount(0);

        // Faces come first: the leader's own in the bubble, not a species
        // stand-in or an emoji.
        const panel = dialog.locator('.panel');
        const stage = panel.locator('app-emote-preview.stage');
        await dialog.locator('.grid button.icon:has(app-emote-preview[data-emote-kind="portrait"])').first().click();
        await expect(stage).toHaveAttribute('data-emote-kind', 'portrait');
        await expect(stage).toHaveAttribute('data-emote-art', 'portrait', { timeout: 30_000 });
        await expect(stage.locator('.bubble img.portrait')).toBeVisible();
        await expect(panel.locator('.panel-kind')).toHaveText(/’s face$/);
        await expect(panel.locator('.panel-desc')).toContainText(/own portrait pops up in a speech bubble/);
        await testInfo.attach('emotes-shelf-portrait', { body: await dialog.screenshot(), contentType: 'image/png' });

        // The animations are a few pages on; one plays the leader's real sprite off the CDN.
        const anim = dialog.locator('.grid button.icon:has(app-emote-preview[data-emote-kind="anim"])').first();
        await expect(async () => {
            if ((await anim.count()) === 0) await page.keyboard.press('PageDown');
            await expect(anim).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 15_000 });
        await anim.click();
        await expect(stage).toHaveAttribute('data-emote-kind', 'anim');
        await expect(stage).toHaveAttribute('data-emote-art', 'sprite', { timeout: 30_000 });
        await expect(panel.locator('.panel-desc')).toContainText(/^An emote: your .+ performs “.+” right where it stands\./);
        await expect(panel.locator('.panel-desc')).toContainText('emote wheel');
        await testInfo.attach('emotes-shelf-anim', { body: await dialog.screenshot(), contentType: 'image/png' });

        await closeDialog(dialog);
        await expect(dialog).toHaveCount(0);
    });
});
