import { test, expect } from '../helpers/fixtures';
import type { Locator, Page } from '@playwright/test';
import { previewableInGroup } from '../../src/app/shared/config/maps/map-preview-registry';
import type { MapPreviewEntry } from '../../src/app/shared/config/maps/map-preview-registry';
import { waitForPlayerControl } from '../helpers/walk';
import { waitForSceneRevealed } from '../helpers/scene-reveal';

/**
 * Dev tools → Maps → Map browser (owner, 2026-10-22; reached from F3 since
 * 2026-11-14): a chain of previews, and Return,
 * with the save unchanged at the end.
 *
 * What only a browser shows is the seam: the developer gate read off the
 * live URL (`?dev`), F3 and the hub's button, the
 * dialog, the banner, each real
 * scene entry staged over real IndexedDB, and the save as the cloud would
 * see it (`exportSave`, the blob `SyncService` pushes) before and after.
 * The inventory, the routes and the restore rules are unit-pinned in
 * `map-preview-registry.spec.ts` and `map-preview.service.spec.ts`.
 *
 * The second test is the owner's playtest of 2026-11-21: the hub is wider
 * (a remembered preset) and folds to a tab; the banner steps camp to camp
 * by its buttons and by `[` / `]`, and switches category; the browser
 * reopens on the map on screen; and Return to where you were is whole, at
 * this viewport on the first screen, and on a phone held upright at the end
 * of the one column the frame scrolls there (2026-12-01, #2094: a phone's
 * dialog scrolls as one column under its pinned title, footer last), reached
 * by a real wheel and pressed by a real click. Which row each step lands on,
 * and the wrap at the ends, are `map-preview-registry.spec.ts`'s and
 * `map-preview-banner.component.spec.ts`'s.
 *
 * The second test also holds the owner's other playtest note of that day
 * ("i thought we only did 7 maps for base camps … and the rest belong to
 * friend areas"): the kinds read Base camps (7) and Friend areas (57), and a
 * Friend Area previews in the zone scene with no plot, so no house.
 *
 * `?dev` is added with `history.replaceState` rather than a reload:
 * `devFlag()` reads the live URL on every call, and a reload would cost
 * the shared page a boot. It is taken off again at the end.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

/**
 * Three previewable rows, and the scene each preview stands in: a camp (a
 * PlotScene over the real save), the beach cold open (a story scene) and a
 * boss arena (the browser's own MapPreviewScene). Until 2026-11-05 it was one
 * of each of six kinds; the other three (a district, a home room, a Friend
 * Area zone) are entered by their own specs, every row's route is
 * `map-preview-registry.spec.ts`, and the restore after any preview is
 * `map-preview.service.spec.ts`. Three is still a chain of previews, Browse
 * between them, then Return.
 */
const PREVIEWS: readonly { id: string; scene: string }[] = [
    { id: 'camps:snow', scene: 'PlotScene' },
    { id: 'cutscene:beach', scene: 'BeachIntroScene' },
    { id: 'boss:mt-thunder', scene: 'MapPreviewScene' },
];

function exportSave(page: Page): Promise<Record<string, unknown>> {
    return page.evaluate(async () => {
        const { savedAt: _savedAt, ...content } = await (window as any).__pmdTestApi.exportSave();
        // Time played keeps counting while the test looks around (PlaytimeService
        // flushes it into the town records row and stamps that row), so the
        // comparison leaves out exactly that field and that row's stamp. Every
        // other field of the row, and of the save, is still compared.
        const withoutPlaytime = (value: unknown): unknown => {
            if (Array.isArray(value)) return value.map(withoutPlaytime);
            if (value === null || typeof value !== 'object') return value;
            const row = value as Record<string, unknown>;
            const isTownRecords = 'pendingRunReports' in row;
            return Object.fromEntries(
                Object.entries(row)
                    .filter(([key]) => !(isTownRecords && (key === 'playtime' || key === 'updatedAt')))
                    .map(([key, inner]) => [key, withoutPlaytime(inner)]),
            );
        };
        return withoutPlaytime(content) as Record<string, unknown>;
    });
}

function currentScene(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.currentScene());
}

async function setDevQuery(page: Page, on: boolean): Promise<void> {
    await page.evaluate(value => {
        const url = new URL(window.location.href);
        if (value) url.searchParams.set('dev', '');
        else url.searchParams.delete('dev');
        history.replaceState(history.state, '', url);
    }, on);
}

async function openMapBrowser(page: Page): Promise<void> {
    // F3 opens the Dev tools hub (behind `?dev` in this build), then the
    // hub's button. The hub's listener is the overlay's: wait for it.
    await expect(page.locator('app-debug-menu')).toBeAttached();
    await page.keyboard.press('F3');
    await expect(page.getByTestId('dev-tools-hub')).toBeVisible();
    await page.getByTestId('dev-hub-tabs').getByRole('tab', { name: 'Previews' }).click();
    await page.getByTestId('dev-preview-maps').click();
    await page.getByTestId('open-map-browser').click();
    await expect(page.locator('app-map-browser-dialog')).toBeVisible();
}

/** The banner's "Base camps 3 of 7", as the 1-based index. */
async function positionIndex(banner: Locator): Promise<number> {
    const text = (await banner.getByTestId('map-preview-position').textContent()) ?? '';
    const match = /(\d+) of \d+/.exec(text);
    if (!match) throw new Error(`no position in "${text}"`);
    return Number(match[1]);
}

/**
 * A camp preview is up and built: the plot stands on that camp's ground, its
 * staging is over and the walker has control. A step camp to camp restarts
 * the plot in place, so the scene's name alone does not say the next one has
 * come.
 *
 * Neither the ground nor the walker says the staging is over. The terrain is
 * the new camp's from `resolveDescriptor` on, and the new walker takes input
 * before `onDistrictCreate` runs; that hook awaits the saved layout before
 * `refreshYardGeometry` puts the house on the camp. Until 2026-12-06 this
 * waited on those two alone, so on a busy page `plotBase().house` was read
 * in that gap and came back null (nightly 47631827293, and one local run in
 * two with decorate-entry before it on the worker). The scene's lifecycle
 * holds `create` until the hook has returned, which `waitForSceneRevealed`
 * reads.
 */
async function campReady(page: Page, camp: MapPreviewEntry): Promise<void> {
    const terrain = camp.target?.kind === 'base-camp' ? camp.target.terrain : null;
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.terrain ?? null), { message: camp.id, timeout: 60_000 })
        .toBe(terrain);
    await waitForSceneRevealed(page, camp.id);
    await waitForPlayerControl(page);
}

test.describe('the developer map browser', () => {
    test.describe.configure({ mode: 'serial' });

    test('previews a camp, a cutscene and a boss arena, returns, and the save is unchanged', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const before = await exportSave(page);
            const beats = await page.evaluate(() => (window as any).__pmdTestApi.getStoryRecord());

            await openMapBrowser(page);
            for (const [index, { id, scene }] of PREVIEWS.entries()) {
                if (index > 0) {
                    await page.getByTestId('map-preview-browse').click();
                    await expect(page.locator('app-map-browser-dialog')).toBeVisible();
                }
                const dialog = page.locator('app-map-browser-dialog');
                await dialog.getByTestId('map-browser-search').fill('');
                await dialog.locator(`[data-map-id="${id}"]`).click();
                await expect(page.locator('app-map-browser-dialog')).toHaveCount(0);
                await expect.poll(() => currentScene(page), { message: id, timeout: 60_000 }).toBe(scene);
                await expect(page.getByTestId('map-preview-banner')).toBeVisible();
            }

            await page.getByTestId('map-preview-return').click();
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('HubWorldScene');
            await expect(page.getByTestId('map-preview-banner')).toHaveCount(0);

            expect(await exportSave(page)).toEqual(before);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.getStoryRecord())).toEqual(beats);
        } finally {
            await setDevQuery(page, false);
        }
    });

    test('the hub widens and folds to a tab; the banner steps, switches category, and the browser reopens on the map', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const before = await exportSave(page);

            // The hub: a width preset, then minimize to the tab and back.
            await expect(page.locator('app-debug-menu')).toBeAttached();
            await page.keyboard.press('F3');
            const hub = page.getByTestId('dev-tools-hub');
            await expect(hub).toBeVisible();
            await page.getByTestId('dev-hub-tabs').getByRole('tab', { name: 'System' }).click();
            await page.getByTestId('dev-tools-width-narrow').click();
            const narrow = (await hub.boundingBox())!.width;
            await page.getByTestId('dev-tools-width-wider').click();
            await expect.poll(async () => (await hub.boundingBox())!.width).toBeGreaterThan(narrow);
            await page.getByTestId('dev-tools-width-wide').click();
            await page.getByTestId('dev-tools-minimize').click();
            await expect(hub).toHaveCount(0);
            await page.getByTestId('dev-tools-tab').click();
            await expect(hub).toBeVisible();
            await expect(page.getByTestId('dev-tools-tab')).toHaveCount(0);

            // The kinds: seven base camps, where a player lives, and the
            // Friend Areas, where recruits do.
            await page.getByTestId('dev-hub-tabs').getByRole('tab', { name: 'Previews' }).click();
            await page.getByTestId('dev-preview-maps').click();
            await page.getByTestId('open-map-browser').click();
            const dialog = page.locator('app-map-browser-dialog');
            await expect(dialog).toBeVisible();
            const camps = previewableInGroup('camps');
            const friends = previewableInGroup('friend');
            await expect(dialog.getByTestId('map-browser-group-camps')).toHaveText('Base camps (7)');
            await expect(dialog.getByTestId('map-browser-group-friend')).toHaveText(`Friend areas (${friends.length})`);
            expect(camps).toHaveLength(7);
            expect(friends).toHaveLength(57);
            await expect(dialog).not.toContainText(/native home/i);

            // Into a camp, then step by the buttons and the bracket keys.
            await dialog.locator(`[data-map-id="${camps[2].id}"]`).click();
            await expect(dialog).toHaveCount(0);
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('PlotScene');
            const banner = page.getByTestId('map-preview-banner');
            await expect(banner.getByTestId('map-preview-where')).toContainText(camps[2].name);
            await campReady(page, camps[2]);
            expect(await positionIndex(banner)).toBe(3);

            await banner.getByTestId('map-preview-next').click();
            await expect(banner.getByTestId('map-preview-where')).toContainText(camps[3].name);
            await campReady(page, camps[3]);
            expect(await positionIndex(banner)).toBe(4);
            await page.keyboard.press(']');
            await expect(banner.getByTestId('map-preview-where')).toContainText(camps[4].name);
            await campReady(page, camps[4]);
            await page.keyboard.press('[');
            await expect(banner.getByTestId('map-preview-where')).toContainText(camps[3].name);
            await campReady(page, camps[3]);
            await banner.getByTestId('map-preview-previous').click();
            await expect(banner.getByTestId('map-preview-where')).toContainText(camps[2].name);
            await campReady(page, camps[2]);

            // Another category: the first Friend Area, a walkable zone. No
            // plot stands there, so no house: a camp's base reads back from
            // `plotBase`, a Friend Area's does not.
            expect(await page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.house ?? null)).not.toBeNull();
            await banner.getByTestId('map-preview-category').click();
            await banner.getByTestId('map-preview-category-friend').click();
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('ZoneScene');
            await expect(banner.getByTestId('map-preview-where')).toContainText(friends[0].name);
            await expect(banner.getByTestId('map-preview-position')).toContainText('Friend areas');
            expect(await page.evaluate(() => (window as any).__pmdTestApi.plotBase())).toBeNull();

            // The browser reopens on the map on screen, focused.
            await banner.getByTestId('map-preview-browse').click();
            await expect(dialog).toBeVisible();
            await expect(dialog.locator(`[data-map-id="${friends[0].id}"]`)).toBeFocused();

            // Return to where you were is whole here, in the footer under the
            // list, on screen at once.
            const back = dialog.getByTestId('map-browser-return');
            await expect(back).toBeInViewport({ ratio: 1 });

            // On a phone held upright the frame fills the screen and the whole
            // dialog is one column under the pinned title (#2094), so the
            // footer comes after every row: Return is reached by scrolling
            // the column to its end, and is whole there. The wheel is a real
            // one over the column, and the press a real one at the button's
            // center (a locator click would scroll it into view itself).
            await page.setViewportSize({ width: 390, height: 844 });
            const frame = dialog.locator('app-pmd-dialog-frame');
            await expect(frame, 'the frame fills a phone screen').toHaveClass(/\bpmd-frame-fill\b/);
            const column = frame.locator(':scope > .frame-column-shell > .frame-column');
            const columnBox = (await column.boundingBox())!;
            await page.mouse.move(columnBox.x + columnBox.width / 2, columnBox.y + columnBox.height / 2);
            // One wheel event moves the column only so far (Chromium caps its
            // delta), so turn it until the column is at its end, as a hand
            // would; each poll is one more turn. "At its end" allows 2px: the
            // pane is zoomed (1.17 at this size), so scrollTop lands on device
            // pixels, a fraction of a CSS px, while scrollHeight and
            // clientHeight are rounded to whole ones, and a column scrolled
            // as far as it goes can read up to ~1.9px short. Within 1px it
            // passed or failed with the catalog's total height: nightly
            // 2026-12-14 on, stopped at the end with Return whole on screen.
            const atEnd = () => column.evaluate(el => el.scrollTop + el.clientHeight >= el.scrollHeight - 2);
            await expect
                .poll(
                    async () => {
                        if (await atEnd()) return true;
                        await page.mouse.wheel(0, columnBox.height * 4);
                        return atEnd();
                    },
                    { message: 'the wheel scrolls the column to its end', intervals: [100], timeout: 30_000 },
                )
                .toBe(true);
            await expect(back).toBeInViewport({ ratio: 1 });
            const backBox = (await back.boundingBox())!;
            await page.mouse.click(backBox.x + backBox.width / 2, backBox.y + backBox.height / 2);
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('HubWorldScene');
            await expect(banner).toHaveCount(0);
            expect(await exportSave(page)).toEqual(before);
        } finally {
            await setDevQuery(page, false);
        }
    });
});
