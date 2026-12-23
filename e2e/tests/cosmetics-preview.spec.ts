import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { PMD_DIRECTIONS } from '../../src/app/shared/lib/grid/grid-util';

/**
 * Dev tools → Pokémon → Cosmetics preview (owner, 2026-12-02: "a way to test
 * cosmetics on pokemon in dev tools/panel so i can see how different
 * combinations look"). Piplup in glasses and a hat, all eight facings.
 *
 * What only a browser shows is the seam: the gate read off the live URL
 * (`?dev`), F3 and the hub's button, the lazy dialog and its own Phaser
 * game, the real sprite sheets and Offsets data off the CDN, and the game's
 * own `PokemonAccessoryRig` hanging each piece on a real body in every
 * facing. Which cells the grid has, what a nudge does to a piece and the
 * Export's shape are unit-pinned in `cosmetics-preview.spec.ts` and
 * `cosmetics-preview-dialog.component.spec.ts`.
 *
 * `?dev` is added with `history.replaceState` rather than a reload, as in
 * `map-browser.spec.ts`, and taken off again at the end.
 */

async function setDevQuery(page: Page, on: boolean): Promise<void> {
    await page.evaluate(value => {
        const url = new URL(window.location.href);
        if (value) url.searchParams.set('dev', '');
        else url.searchParams.delete('dev');
        history.replaceState(history.state, '', url);
    }, on);
}

test.describe('the developer cosmetics preview', () => {
    test('Piplup in glasses and a hat, drawn in all eight facings', async ({ game }, testInfo) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            await expect(page.locator('app-debug-menu')).toBeAttached();
            await page.keyboard.press('F3');
            await expect(page.getByTestId('dev-tools-hub')).toBeVisible();
            await page.getByTestId('dev-hub-tabs').getByRole('tab', { name: 'Previews' }).click();
            await page.getByTestId('dev-preview-sprites').click();
            await page.getByTestId('open-cosmetics-preview').click();
            const dialog = page.locator('app-cosmetics-preview-dialog');
            await expect(dialog).toBeVisible();

            await dialog.getByTestId('cosmetics-search').fill('piplup');
            await dialog.getByTestId('cosmetics-species-0393').click();
            await expect(dialog.getByTestId('cosmetics-current-species')).toContainText('Piplup');
            await dialog.getByTestId('cosmetics-slot-hat').click();
            await dialog.getByTestId('cosmetics-piece-straw-hat').click();
            await dialog.getByTestId('cosmetics-slot-face').click();
            await dialog.getByTestId('cosmetics-piece-sunglasses').click();
            await expect(dialog.getByTestId('cosmetics-piece-sunglasses')).toHaveAttribute('aria-pressed', 'true');
            await dialog.getByTestId('cosmetics-anchors').click();

            // Every facing drawn by the real driver, on a frame of Piplup's own sheet.
            for (const facing of PMD_DIRECTIONS) {
                await expect(dialog.getByTestId(`cosmetics-facing-${facing}`)).toHaveAttribute('data-rendered', 'true', { timeout: 30_000 });
            }
            // Both pieces are drawn in every facing: from behind, the glasses sit
            // BEHIND the head on a measured body (`BEHIND_THE_HEAD` since the
            // placement audit, #2148), so their arms show past it, and the hat stays.
            await expect(dialog.getByTestId('cosmetics-facing-down')).toHaveAttribute('data-visible-pieces', '2');
            await expect(dialog.getByTestId('cosmetics-facing-right')).toHaveAttribute('data-visible-pieces', '2');
            await expect(dialog.getByTestId('cosmetics-facing-up')).toHaveAttribute('data-visible-pieces', '2');
            await expect(dialog.getByTestId('cosmetics-status')).toContainText('Piplup');

            // The two pictures the owner asked for: the canvas whole (every
            // band, read back from its own pixels, so no scroll clips it),
            // and the page as it opens onto the stage.
            const stage = dialog.getByTestId('cosmetics-stage');
            const dataUrl = await stage.locator('canvas').evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL('image/png'));
            const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
            expect(png.length).toBeGreaterThan(1000);
            await testInfo.attach('piplup-glasses-hat-eight-facings', { body: png, contentType: 'image/png' });
            await dialog.getByTestId('cosmetics-mode-facings').scrollIntoViewIfNeeded();
            await testInfo.attach('cosmetics-preview-page', { body: await dialog.screenshot(), contentType: 'image/png' });

            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
        } finally {
            await setDevQuery(page, false);
        }
    });
});
