import { expect, test } from '../helpers/fixtures';

/**
 * Owner, 2026-12-31: a tip that stayed while the pointer crossed it covered
 * the next control, and the storage filter's rows were two heights.
 */
test('a tip goes once the pointer is off its control, and never takes a press', async ({ game }) => {
    const { page } = game;
    const quick = page.getByRole('button', { name: 'Quick Chat' });
    const tip = page.locator('lib-tooltip-content');
    await quick.hover();
    await expect(tip).toBeVisible();
    const box = (await tip.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    // What a press on the tip would reach is the page under it...
    expect(await page.evaluate(at => document.elementFromPoint(at[0], at[1])?.closest('.cdk-overlay-pane') === null, [x, y])).toBe(true);
    // ...and crossing it does not hold it open.
    await page.mouse.move(x, y);
    await expect(tip).toHaveCount(0);
});

test("the storage filter's rows are one height", async ({ game }) => {
    const { page } = game;
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('storage'));
    const filter = page.getByRole('dialog', { name: 'Kangaskhan Storage' }).locator('select');
    await expect(filter).toBeVisible();
    // The open list is the browser's own, so its rows are measured as lines in
    // each option's own font.
    const rows = await filter.evaluate(async (select: HTMLSelectElement) => {
        const lines = [...select.options].map(option => {
            const line = document.body.appendChild(document.createElement('div'));
            line.style.cssText = `position:absolute;white-space:nowrap;line-height:normal;font-size:100px;font-family:${getComputedStyle(option).fontFamily}`;
            line.textContent = option.text;
            return line;
        });
        await document.fonts.load("100px 'Pixel Operator Row'", '&');
        await document.fonts.ready;
        const heights = lines.map(line => `${line.offsetHeight}`);
        lines.forEach(line => line.remove());
        return { heights, texts: [...select.options].map(option => option.text) };
    });
    expect(rows.texts.some(text => text.includes('&'))).toBe(true);
    expect(new Set(rows.heights).size, rows.texts.join(', ')).toBe(1);
});
