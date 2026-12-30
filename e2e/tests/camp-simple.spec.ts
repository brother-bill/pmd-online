import type { Page } from '@playwright/test';
import { enterPlot } from '../helpers/boot';
import { expect, test } from '../helpers/fixtures';
import { openHubMenu } from '../helpers/hub-menu';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * The simple camp by choice (owner 2026-12-29): from the camp in 3D to the
 * 2D one by Settings → Video and its warning, and back by the same switch,
 * reached from the simple camp itself. The rules (what is kept, what is
 * locked, the way out of the house) are `view-2d-only.service.spec.ts`,
 * `video-settings-section.component.spec.ts` and `plot-2d-only.spec.ts`;
 * this is the seam: the real dialogs over a real camp that restages under them.
 */
async function simpleCampSwitch(page: Page) {
    const menu = await openHubMenu(page);
    await menu.getByText('Settings', { exact: true }).click();
    await page.getByRole('tab', { name: 'Video' }).click();
    return page.getByRole('checkbox', { name: 'Simple camp (2D)' });
}

async function backToTheCamp(page: Page, in3d: boolean): Promise<void> {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tab', { name: 'Video' })).toHaveCount(0);
    await page.waitForFunction(want => ((window as any).__pmdTestApi.camp3d?.state()?.frames ?? 0) > 1 === want, in3d, { timeout: 30_000 });
    await waitForPlayerControl(page);
}

test('a player switches to the simple camp, warned first, and back to 3D from there', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
    await enterPlot(page);
    await page.waitForFunction(() => ((window as any).__pmdTestApi.camp3d?.state()?.frames ?? 0) > 1, undefined, { timeout: 30_000 });
    await waitForPlayerControl(page);

    const simple = await simpleCampSwitch(page);
    await simple.click();
    await expect(page.getByText("You can't decorate the simple camp")).toBeVisible();
    await expect(simple).not.toBeChecked();
    await page.getByRole('button', { name: 'Use the simple camp' }).click();
    await expect(simple).toBeChecked();
    await backToTheCamp(page, false);
    await expect(page.getByRole('button', { name: /3D view/ })).toBeVisible();

    const again = await simpleCampSwitch(page);
    await expect(again).toBeChecked();
    await again.click();
    await backToTheCamp(page, true);
});
