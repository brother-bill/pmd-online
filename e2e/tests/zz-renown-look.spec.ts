import { writeFileSync, mkdirSync } from 'node:fs';
import { test, expect } from '../helpers/fixtures';
import { PMD_DIRECTIONS } from '../../src/app/shared/lib/grid/grid-util';

const OUT = '/tmp/renown-look';
test('renown pieces', async ({ game }) => {
    test.slow();
    mkdirSync(OUT, { recursive: true });
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(() => { const u = new URL(location.href); u.searchParams.set('dev', ''); history.replaceState(history.state, '', u); });
    await expect(page.locator('app-debug-menu')).toBeAttached();
    await page.keyboard.press('F3');
    await page.getByTestId('dev-hub-tabs').getByRole('tab', { name: 'Previews' }).click();
    await page.getByTestId('dev-preview-sprites').click();
    await page.getByTestId('open-cosmetics-preview').click();
    const dialog = page.locator('app-cosmetics-preview-dialog');
    await dialog.getByTestId('cosmetics-slot-face').click();
    await dialog.getByTestId('cosmetics-piece-none').click();
    await dialog.getByTestId('cosmetics-slot-hat').click();
    await dialog.getByTestId('cosmetics-piece-champion-laurel').click();
    await dialog.getByTestId('cosmetics-slot-neck').click();
    await dialog.getByTestId('cosmetics-piece-arena-sash').click();
    for (const [name, id] of [['Pichu', '0172'], ['Gardevoir', '0282'], ['Snorlax', '0143']]) {
        await dialog.getByTestId('cosmetics-search').fill(name);
        await dialog.getByTestId(`cosmetics-species-${id}`).click();
        await expect(dialog.getByTestId('cosmetics-current-species')).toContainText(name);
        await expect(dialog.getByTestId('cosmetics-status')).toContainText(name);
        for (const f of PMD_DIRECTIONS) {
            const row = dialog.getByTestId(`cosmetics-facing-${f}`);
            await expect(row).toHaveAttribute('data-rendered', 'true', { timeout: 30_000 });
            console.log(name, f, await row.getAttribute('data-visible-pieces'));
        }
        const url = await dialog.getByTestId('cosmetics-stage').locator('canvas').evaluate(c => (c as HTMLCanvasElement).toDataURL('image/png'));
        writeFileSync(`${OUT}/${name}.png`, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    }
});
