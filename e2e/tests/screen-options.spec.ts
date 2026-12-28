import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp, playFromMenu } from '../helpers/boot';
import { openHubMenu } from '../helpers/hub-menu';
import { waitForSceneRevealed } from '../helpers/scene-reveal';

/**
 * Settings' two screen options on a phone, in a browser, because both are
 * browser wiring a unit spec cannot reach:
 *
 * - Controls → "On-screen controls": on Auto the touch deck
 *   (`app-touch-controls`) goes away while a keyboard or controller is the
 *   last input and comes back at the next touch, so nobody can lock
 *   themselves out; on Always it stays. The choice is saved. Held upright,
 *   the town menu's first page is wholly on screen with the deck hidden and
 *   with it up: the canvas takes the deck's place, and the menu, a sheet
 *   under the canvas there, opened below the screen (job 11334's find). So
 *   is the player card, whose sheet had the same box (its own test, last).
 * - Interface → "Full screen" asks the browser's Fullscreen API, the box
 *   follows what the browser reports (`fullscreenchange`), and the Settings
 *   dialog that sent the page there stays above the canvas and clickable
 *   (FullscreenService re-raises open dialogs in the top layer). In an
 *   install Android opened full screen there is no row.
 *
 * - The touch buttons' shortcut (X): hidden, a tap no longer brings the deck
 *   back but offers one small "Show buttons" button, clear of the HUD; taps
 *   on the menu and the floor still land; and it survives a reload.
 *
 * A refused request and its message, and the desktop having neither row,
 * are the dialog's unit spec. The manifest's `display_override` is a unit
 * fact (`home-screen-app.spec.ts`).
 *
 * COLD BOOT: the tests take Playwright's own `{ page }`. The phone needs
 * `isMobile` / `hasTouch`, context options the shared desktop page cannot
 * change, and a full-screen test that fails halfway would leave the page
 * full screen for the next test on a shared page.
 */

async function atMainMenu(page: Page): Promise<void> {
    await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({ timeout: 60_000 });
}

/** The ngx-ui choice row wrapping a checkbox or radio: the row is what a player taps. */
function choiceRow(input: Locator): Locator {
    return input.locator('xpath=ancestor::label[1]');
}

/** Settings → Controls' On-screen controls group (Video has an Auto of its own). */
function onScreenControls(settings: Locator): Locator {
    return settings.getByRole('radiogroup', { name: /on-screen controls/i });
}

/**
 * Settings' tab by name. Settings reopens on the tab it was left on this
 * session, so a test picks the one its row is on.
 */
async function showSettingsTab(settings: Locator, name: 'Interface' | 'Controls'): Promise<void> {
    const tab = settings.getByRole('tab', { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** Settings → Controls from the town menu, the way a player gets there mid-game. */
async function openSettingsInTown(page: Page): Promise<Locator> {
    const menu = await openHubMenu(page);
    await menu.getByRole('button', { name: /^settings$/i }).click();
    const settings = page.locator('app-settings-dialog');
    await expect(settings).toBeVisible();
    await showSettingsTab(settings, 'Controls');
    return settings;
}

/** A tap on the game canvas, away from its middle, where nothing is in reach. */
async function tapCanvas(page: Page): Promise<void> {
    const box = await page.locator('canvas').first().boundingBox();
    if (!box) throw new Error('no game canvas to tap');
    await page.touchscreen.tap(box.x + box.width * 0.5, box.y + 12);
}

/** The town menu's sheet, and what a player must see of its page: the title, Close and every row. */
const MENU_SHEET = '.pmd-band-sheet-pane .ground-menu.sheet';
const MENU_PARTS = ['.menu-title', '.sheet-dismiss', 'button.menu-item'];

/** The player card's sheet, and the same of it: the figure, the name and every button, Close among them. */
const CARD_SHEET = '.pmd-band-sheet-pane lib-game-popover.player-card.sheet';
const CARD_PARTS = ['.stage', '.name', 'button.edit-look', 'button.close', 'button'];

/**
 * What of an open sheet a player cannot see, upright: the sheet's own box,
 * and each of `parts` (at least one of each), wholly on screen and the
 * topmost thing at its middle. Empty when it all shows with nothing to scroll.
 */
function hiddenSheetParts(page: Page, sheetSelector: string, parts: readonly string[]): Promise<string[]> {
    return page.evaluate(({ sheetSelector, parts }) => {
        const sheet = document.querySelector(sheetSelector);
        if (!sheet) return ['no sheet'];
        const faults: string[] = [];
        const offScreen = (r: DOMRect): boolean => r.top < -0.5 || r.bottom > window.innerHeight + 0.5;
        const span = (r: DOMRect): string => `${r.top.toFixed(1)}..${r.bottom.toFixed(1)} of ${window.innerHeight}`;
        const box = sheet.getBoundingClientRect();
        if (offScreen(box)) faults.push(`the sheet: ${span(box)}`);
        for (const selector of parts) {
            const found = [...sheet.querySelectorAll(selector)];
            if (found.length === 0) faults.push(`no ${selector}`);
            for (const part of found) {
                const r = part.getBoundingClientRect();
                const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
                if (offScreen(r) || !top || !part.contains(top)) {
                    faults.push(`${selector} ${part.textContent?.trim().replace(/\s+/g, ' ')}: ${span(r)}`);
                }
            }
        }
        return faults;
    }, { sheetSelector, parts });
}

/** The two phones held upright that a sheet is measured on: a tall one and a small one. */
const UPRIGHT_PHONES = [{ width: 390, height: 844 }, { width: 360, height: 640 }];

/**
 * Upright, the town's canvas has taken the room the deck leaves (or all but
 * the HUD dock's band once it is hidden), and the game has been sized to it.
 * On a tall phone the chat's icon has its band between the two: "In town the
 * row stands low on a tall phone, whose small viewport (`100svh`) is at least
 * 720 px", and "the chat's icon stands over the row"
 * (docs/reference/dungeon-upright-phone/index.md, owner 2026-12-27). On a
 * shorter one the icon is inside the deck, which starts right at the canvas.
 * The sheets read that size (`--pmd-game-aspect`), and it lands some frames
 * after the deck comes or goes, so a check made before then measures the
 * layout that is on its way out.
 */
async function uprightLayoutSettled(page: Page, deckUp: boolean): Promise<void> {
    await page.waitForFunction(up => {
        const canvasBox = document.querySelector('#game-container')?.getBoundingClientRect();
        const deck = document.querySelector('app-touch-controls')?.getBoundingClientRect();
        if (!canvasBox || !!deck !== up) return false;
        const root = getComputedStyle(document.documentElement);
        const aspect = Number(root.getPropertyValue('--pmd-game-aspect'));
        const dockBand = 52; // --pmd-touch-dock-reserve, and the low row's margin under the canvas
        const rowLow = window.innerHeight >= 720; // UPRIGHT.tallFromPx
        const floor = deck ? deck.top - (rowLow ? dockBand : 0) : window.innerHeight - dockBand;
        return Math.abs(canvasBox.bottom - floor) < 1.5 && Math.abs(window.innerWidth / aspect - canvasBox.height) < 1.5;
    }, deckUp, { timeout: 10_000 });
}

test.describe('screen options, landscape phone 844x390', () => {
    test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });

    test('Auto hides the touch deck after a key and a touch brings it back; Always keeps it, and is saved', async ({ page }, testInfo) => {
        await openApp(page);
        await atMainMenu(page);
        await playFromMenu(page);
        const deck = page.locator('app-touch-controls');
        await expect(deck.getByRole('button', { name: /^A button/ })).toBeVisible({ timeout: 30_000 });
        await waitForSceneRevealed(page, 'the square, controls on');
        await testInfo.attach('1-phone-square-deck-auto', { body: await page.screenshot(), contentType: 'image/png' });

        // Auto: a hardware key makes the keyboard the last input, so the deck goes.
        await page.keyboard.press('Shift');
        await expect(deck).toHaveCount(0);
        await testInfo.attach('2-phone-square-after-key', { body: await page.screenshot(), contentType: 'image/png' });

        // Held upright with the deck hidden, the canvas takes the deck's
        // place and the HUD dock's chat icon still rests on screen under it.
        await page.setViewportSize({ width: 390, height: 844 });
        const chatIcon = page.locator('app-hud-dock button.chat-icon');
        await expect(chatIcon).toBeVisible();
        await expect
            .poll(async () => {
                const box = await chatIcon.boundingBox();
                return !!box && box.y >= 0 && box.y + box.height <= 844 && box.x >= 0 && box.x + box.width <= 390;
            }, { message: 'the chat icon is on screen with the deck hidden, upright' })
            .toBe(true);
        await testInfo.attach('2b-phone-upright-deck-hidden', { body: await page.screenshot(), contentType: 'image/png' });

        // The town menu opened by key there, on a tall phone and a small one:
        // its whole first page is on screen. Then a tap on its title strip
        // brings the deck back under the open menu, and it still is.
        const menu = await openHubMenu(page);
        for (const size of UPRIGHT_PHONES) {
            const at = `${size.width}x${size.height}`;
            await page.setViewportSize(size);
            await page.keyboard.press('Shift');
            await expect(deck).toHaveCount(0);
            await uprightLayoutSettled(page, false);
            await expect.poll(() => hiddenSheetParts(page, MENU_SHEET, MENU_PARTS), { message: `${at}, deck hidden: the menu's first page` }).toEqual([]);
            await testInfo.attach(`2c-menu-${at}-deck-hidden`, { body: await page.screenshot(), contentType: 'image/png' });
            await menu.locator('.menu-title').tap({ position: { x: 8, y: 8 } });
            await expect(deck).toHaveCount(1);
            await uprightLayoutSettled(page, true);
            await expect.poll(() => hiddenSheetParts(page, MENU_SHEET, MENU_PARTS), { message: `${at}, deck up: the menu's first page` }).toEqual([]);
            await testInfo.attach(`2d-menu-${at}-deck-up`, { body: await page.screenshot(), contentType: 'image/png' });
        }
        await menu.locator('.sheet-dismiss').tap();
        await expect(menu).toHaveCount(0);
        await page.keyboard.press('Shift');
        await expect(deck).toHaveCount(0);
        await page.setViewportSize({ width: 844, height: 390 });

        // A touch anywhere brings it straight back: no way to lock yourself out.
        await tapCanvas(page);
        await expect(deck.getByRole('button', { name: /^A button/ })).toBeVisible();

        // Always, from Settings → Controls (opening the menu by key hides the deck meanwhile).
        const settings = await openSettingsInTown(page);
        const always = onScreenControls(settings).getByRole('radio', { name: /^always$/i });
        const auto = onScreenControls(settings).getByRole('radio', { name: /^auto$/i });
        await expect(auto).toBeChecked();
        await always.scrollIntoViewIfNeeded();
        await choiceRow(always).click();
        await expect(always).toBeChecked();
        await testInfo.attach('3-phone-settings-always', { body: await page.screenshot(), contentType: 'image/png' });
        expect(await page.evaluate(() => localStorage.getItem('pmd:ui-settings'))).toContain('"onScreenControls":"always"');

        // On Always, a key no longer takes the deck away.
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0);
        await expect(deck.getByRole('button', { name: /^A button/ })).toBeVisible();
        await page.keyboard.press('Shift');
        await expect(deck.getByRole('button', { name: /^A button/ })).toBeVisible();
        await testInfo.attach('4-phone-square-always-after-key', { body: await page.screenshot(), contentType: 'image/png' });
    });

    test('the full screen row enters and leaves full screen, and Settings stays on top and clickable', async ({ page }, testInfo) => {
        await openApp(page);
        await atMainMenu(page);
        await page.getByRole('option', { name: /^settings$/i }).click();
        const settings = page.locator('app-settings-dialog');
        await expect(settings).toBeVisible();
        await showSettingsTab(settings, 'Interface');

        const full = settings.getByRole('checkbox', { name: /full screen/i });
        await expect(full).not.toBeChecked();
        await full.scrollIntoViewIfNeeded();
        await choiceRow(full).click();
        await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
        await expect(full).toBeChecked();
        await expect(settings.locator('.full-screen-refused')).toBeEmpty();

        // The page joined the top layer after the dialog; the dialog is still
        // what a tap on it reaches, not the canvas behind it.
        const row = choiceRow(full);
        await expect
            .poll(() => row.evaluate(el => {
                const box = el.getBoundingClientRect();
                return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            }))
            .toBe(true);
        await testInfo.attach('5-phone-full-screen-on', { body: await page.screenshot(), contentType: 'image/png' });

        // Leaving through the browser, not the row, still updates the row.
        await page.evaluate(() => document.exitFullscreen());
        await page.waitForFunction(() => document.fullscreenElement === null);
        await expect(full).not.toBeChecked();

        // And the row leaves it too.
        await row.click();
        await page.waitForFunction(() => document.fullscreenElement !== null);
        await row.click();
        await page.waitForFunction(() => document.fullscreenElement === null);
        await expect(full).not.toBeChecked();
    });

    test('an install Android opened full screen has no full screen row', async ({ page }) => {
        // The display mode the manifest's display_override asks for: answer
        // its query as an installed app would, every other query as before.
        await page.addInitScript(() => {
            const original = window.matchMedia.bind(window);
            window.matchMedia = (query: string) =>
                query.replace(/\s/g, '') === '(display-mode:fullscreen)'
                    ? ({ ...original(query), matches: true, media: query } as MediaQueryList)
                    : original(query);
        });
        await openApp(page);
        await atMainMenu(page);
        await page.getByRole('option', { name: /^settings$/i }).click();
        const settings = page.locator('app-settings-dialog');
        await expect(settings).toBeVisible();
        await showSettingsTab(settings, 'Controls');
        await expect(onScreenControls(settings).getByRole('radio', { name: /^auto$/i })).toBeVisible();
        // Full screen is an Interface row: that tab is up, and it has none.
        await showSettingsTab(settings, 'Interface');
        await expect(settings.getByRole('checkbox', { name: /always daytime/i })).toBeVisible();
        await expect(settings.getByRole('checkbox', { name: /full screen/i })).toHaveCount(0);
    });
});

/**
 * What is wrong with the small "Show buttons" button: not up, under a
 * finger's 44px, or over a HUD piece (named by its class). Read in one go,
 * because it fades by itself some seconds after the tap.
 */
function showButtonFaults(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const button = document.querySelector('[data-testid="show-touch-buttons"]');
        if (!button || getComputedStyle(button).visibility === 'hidden') return ['not up'];
        const b = button.getBoundingClientRect();
        const small = Math.min(b.width, b.height) < 44 ? [`${b.width}x${b.height}`] : [];
        const under = [...document.querySelectorAll<HTMLElement>('[data-hud-obstacle], [data-screen-notice-avoid]')]
            .filter(el => el.dataset['testid'] !== 'show-touch-buttons' && getComputedStyle(el).visibility !== 'hidden')
            .filter(el => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom;
            })
            .map(el => el.className);
        return [...small, ...under];
    });
}

test.describe('the touch buttons shortcut, tablet with a keyboard 1204x625', () => {
    test.use({ viewport: { width: 1204, height: 625 }, isMobile: true, hasTouch: true });

    test('X hides the deck through taps and a reload; the small button brings it back', async ({ page }, testInfo) => {
        await openApp(page);
        await atMainMenu(page);
        await playFromMenu(page);
        const deck = page.locator('app-touch-controls');
        const show = page.getByRole('button', { name: 'Show buttons', exact: true });
        await expect(deck).toHaveCount(1);
        await waitForSceneRevealed(page, 'the square, controls on');

        await page.keyboard.press('x');
        await expect(deck).toHaveCount(0);
        await testInfo.attach('1-hidden', { body: await page.screenshot(), contentType: 'image/png' });

        // A tap on the floor still walks there, and offers the small button:
        // a finger's size, off the HUD, and no deck.
        const walkerY = () => page.evaluate(() => (window as any).__pmdTestApi.walkerBody().sprite.y as number);
        const stood = await walkerY();
        await tapCanvas(page);
        await expect(show).toBeVisible();
        await expect(deck).toHaveCount(0);
        expect(await showButtonFaults(page)).toEqual([]);
        await testInfo.attach('2-show-button', { body: await page.screenshot(), contentType: 'image/png' });
        await expect
            .poll(async () => stood - (await walkerY()), { message: 'the tap walks the leader up the map' })
            .toBeGreaterThan(8);

        // The town menu still answers a finger, and the button keeps off it.
        const menu = await openHubMenu(page);
        await menu.locator('.menu-title').tap({ position: { x: 8, y: 8 } });
        await expect.poll(() => showButtonFaults(page)).toEqual([]);
        await menu.getByRole('button', { name: /^settings$/i }).tap();
        const settings = page.locator('app-settings-dialog');
        await expect(settings).toBeVisible();
        await expect(show).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0);

        // Remembered: the reload comes up with no deck, and a tap offers the button.
        await openApp(page);
        await atMainMenu(page);
        await playFromMenu(page);
        await waitForSceneRevealed(page, 'the square, after the reload');
        await expect(deck).toHaveCount(0);
        await tapCanvas(page);
        await expect(deck).toHaveCount(0);
        await show.tap();
        await expect(deck.getByRole('button', { name: /^A button/ })).toBeVisible();
        await expect(show).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('pmd:ui-settings'))).not.toContain('touchButtonsHidden');

        // The key brings them back too, without a touch.
        await page.keyboard.press('x');
        await expect(deck).toHaveCount(0);
        await page.keyboard.press('x');
        await expect(deck).toHaveCount(1);
    });
});

test.describe('the player card, upright phone 390x844', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    // Its own boot rather than more of the first test above: with this in it,
    // that one took 66s of the 90s limit on a loaded box (2026-12-24).
    test('is wholly on screen in the square with the touch deck hidden and with it up', async ({ page }, testInfo) => {
        await openApp(page);
        await atMainMenu(page);
        await playFromMenu(page);
        const deck = page.locator('app-touch-controls');
        await expect(deck.getByRole('button', { name: /^A button/ })).toBeVisible({ timeout: 30_000 });
        await waitForSceneRevealed(page, 'the square, upright');

        // The menu's Friends → Your card.
        const menu = await openHubMenu(page);
        await menu.getByTestId('hub-menu-friends').tap();
        await menu.getByRole('button', { name: /^your card$/i }).tap();
        const card = page.locator(CARD_SHEET);
        await expect(card).toHaveCount(1);
        for (const size of UPRIGHT_PHONES) {
            const at = `${size.width}x${size.height}`;
            await page.setViewportSize(size);
            await page.keyboard.press('Shift');
            await expect(deck).toHaveCount(0);
            await uprightLayoutSettled(page, false);
            await expect.poll(() => hiddenSheetParts(page, CARD_SHEET, CARD_PARTS), { message: `${at}, deck hidden: the player card` }).toEqual([]);
            await testInfo.attach(`card-${at}-deck-hidden`, { body: await page.screenshot(), contentType: 'image/png' });
            await card.locator('.name').tap();
            await expect(deck).toHaveCount(1);
            await uprightLayoutSettled(page, true);
            await expect.poll(() => hiddenSheetParts(page, CARD_SHEET, CARD_PARTS), { message: `${at}, deck up: the player card` }).toEqual([]);
            await testInfo.attach(`card-${at}-deck-up`, { body: await page.screenshot(), contentType: 'image/png' });
        }
        // Edit look, the card at its tallest, scrolls inside the small screen rather than leaving it.
        await card.locator('button.edit-look').tap();
        await expect(card.locator('.look input[type=radio]').first()).toBeAttached();
        await expect.poll(() => hiddenSheetParts(page, CARD_SHEET, []), { message: 'Edit look, deck up' }).toEqual([]);
        await page.keyboard.press('Shift');
        await expect(deck).toHaveCount(0);
        await uprightLayoutSettled(page, false);
        await expect.poll(() => hiddenSheetParts(page, CARD_SHEET, []), { message: 'Edit look, deck hidden' }).toEqual([]);
        await testInfo.attach('card-edit-look-deck-hidden', { body: await page.screenshot(), contentType: 'image/png' });
        await card.locator('button.close').tap();
        await expect(card).toHaveCount(0);
    });
});
