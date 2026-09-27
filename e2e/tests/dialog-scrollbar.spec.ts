import { expect, test } from '../helpers/fixtures';

/**
 * Browser-level proof that the shared retro scrollbar follows real content
 * mutations and viewport resizes, and that its keyboard endpoint reaches the
 * native scroll position without moving focus onto the text container.
 */
test('dialog scrollbar tracks overflow, resize, and keyboard scrolling', async ({ game }) => {
    const { page } = game;
    // The pond's Rods & Prizes panel: a frame whose child owns the scroll.
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('pond'));
    await page
        .getByRole('dialog', { name: 'Whiscash Pond' })
        .getByRole('button', { name: 'Rods & Prizes', exact: true })
        .click();

    const dialog = page.getByRole('dialog', { name: 'Rods & Prizes' });
    await expect(dialog).toBeVisible();
    const region = dialog.locator('.panel-body');
    await expect(region).not.toHaveAttribute('tabindex');

    const initiallyOverflows = await region.evaluate(
        el => el.scrollHeight > el.clientHeight,
    );
    const baselineViewport = await page.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
    }));

    await region.evaluate(el => {
        const filler = document.createElement('div');
        filler.dataset['scrollbarE2eFiller'] = '';
        filler.setAttribute('aria-hidden', 'true');
        filler.style.height = '1600px';
        el.append(filler);
    });

    const scrollbar = dialog.getByRole('scrollbar');
    await expect(scrollbar).toBeVisible();
    await expect(scrollbar).toHaveAttribute('aria-orientation', 'vertical');
    const regionId = await region.getAttribute('id');
    if (regionId === null) {
        throw new Error('Dialog scroll region must have an id');
    }
    await expect(scrollbar).toHaveAttribute('aria-controls', regionId);
    const regionName = await region.evaluate(el =>
        (el.getAttribute('aria-labelledby') ?? '')
            .split(/\s+/)
            .map(id => document.getElementById(id)?.textContent?.trim() ?? '')
            .filter(Boolean)
            .join(' '),
    );
    await expect(scrollbar).toHaveAttribute('aria-label', regionName);

    await scrollbar.focus();
    await page.keyboard.press('End');
    await expect(scrollbar).toHaveAttribute('aria-valuenow', '100');
    await expect
        .poll(() => region.evaluate(el => el.scrollTop >= el.scrollHeight - el.clientHeight - 1))
        .toBe(true);
    expect(
        await page.evaluate(() =>
            (document.activeElement as HTMLElement | null)?.hasAttribute('data-pmd-scrollbar-control'),
        ),
    ).toBe(true);
    expect(await region.evaluate(el => document.activeElement === el)).toBe(false);

    await region.evaluate(el => {
        const max = el.scrollHeight - el.clientHeight;
        el.scrollTop = max * 0.4;
        el.dispatchEvent(new Event('scroll'));
    });

    // Dialog zoom changes with the viewport. Its CSS clientHeight can stay
    // constant while the rendered region shrinks on screen.
    const beforeResize = (await region.boundingBox())!.height;
    await page.setViewportSize({ width: baselineViewport.width, height: 480 });
    await expect.poll(async () => (await region.boundingBox())!.height).toBeLessThan(beforeResize);
    await expect
        .poll(async () => {
            const accessibleValue = await scrollbar.getAttribute('aria-valuenow');
            const nativeValue = await region.evaluate(el => {
                const max = el.scrollHeight - el.clientHeight;
                return max > 0 ? Math.round((el.scrollTop / max) * 100) : 0;
            });
            return accessibleValue === String(nativeValue);
        })
        .toBe(true);

    await region.evaluate(el => el.querySelector('[data-scrollbar-e2e-filler]')?.remove());
    await expect
        .poll(async () => (await scrollbar.count()) > 0)
        .toBe(initiallyOverflows);

    await page.setViewportSize(baselineViewport);
});
