import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** What `__pmdTestApi.hubMenu()` answers. */
interface HubMenuState {
    open: boolean;
    canOpen: boolean;
}

/**
 * Open the town menu the way a keyboard player does, with one Escape press
 * (the game's menu key since 2026-12-01; Tab is the browser's and moves
 * focus).
 *
 * Escape TOGGLES the menu, so it is pressed only when the menu's own gate says
 * it would open (`__pmdTestApi.hubMenu().canOpen`), and the press is judged by
 * the menu's state, never by whether it has painted yet. The three specs
 * that open it used to press the key again whenever the menu was not visible
 * within a second. On a loaded runner the open could take longer than that
 * to paint, so the second press closed it, and the two went on alternating
 * until the 30s retry ran out (story-dev-panel, nightly).
 *
 * A press can still go unanswered if the scene's veto shuts between the read
 * and the key (a cutscene starting, say). Then the gate is waited on again
 * and Escape is pressed again, up to three times. The state is read again
 * before each press, so a late open is never toggled shut.
 */
export async function openHubMenu(page: Page): Promise<Locator> {
    // On a touch screen held upright the menu is a band sheet, rendered into
    // a body-level overlay pane (PmdBandSheetDirective), so outside the host.
    const menu = page.locator('app-hub-menu .ground-menu, .pmd-band-sheet-pane .ground-menu.sheet');
    const read = (): Promise<HubMenuState> =>
        page.evaluate(() => (window as any).__pmdTestApi.hubMenu());
    for (let press = 0; press < 3; press++) {
        await page.waitForFunction(
            () => {
                const state = (window as any).__pmdTestApi.hubMenu();
                return state.open || state.canOpen;
            },
            null,
            { timeout: 30_000 },
        );
        if ((await read()).open) break;
        await page.keyboard.press('Escape');
        const opened = await page
            .waitForFunction(() => (window as any).__pmdTestApi.hubMenu().open, null, { timeout: 5_000 })
            .then(
                () => true,
                () => false,
            );
        if (opened) break;
    }
    await expect(menu).toBeVisible();
    return menu;
}

/** The menu's row named `name` (Settings, Online, …). */
export function hubMenuRow(page: Page, name: string): Locator {
    return page.locator('app-hub-menu button.menu-item', { hasText: new RegExp(`^\\s*${name}\\s*$`) });
}
