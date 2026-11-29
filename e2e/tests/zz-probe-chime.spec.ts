import { test, expect } from '../helpers/fixtures';

// THROWAWAY probe: not committed.
test('probe: Latios outro, is Chime there', async ({ game }) => {
    test.setTimeout(400_000);
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(() => { const u = new URL(location.href); u.searchParams.set('dev', ''); history.replaceState(history.state, '', u); });
    await page.keyboard.press('F3');
    await expect(page.getByTestId('dev-tools-hub')).toBeVisible();
    await page.getByTestId('open-story-browser').click();
    const panel = page.locator('app-story-dev-dialog');
    await panel.getByTestId('story-dev-tab-story').click();
    await panel.locator('[data-play-outro="beat:act2.latios"]').click();
    await expect(panel).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.bossEncounter()), { timeout: 120_000 }).toMatchObject({ dungeonId: 'northern-range' });
    const dump = async (label: string) => {
        const d = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            const st = api.dungeonState();
            return { floor: st.floor, allies: st.allies, enc: api.bossEncounter(), chime: api.sceneSprites('0358').map((s: any) => ({ t: s.texture, v: s.visible, a: s.alpha, x: s.x, y: s.y })) };
        });
        console.log(label, JSON.stringify(d));
    };
    await dump('intro');
    await page.screenshot({ path: '/tmp/probe-latios-intro.png' });
    // click through every line until the after.chime line shows
    for (let i = 0; i < 80; i++) {
        const text = await page.locator('app-story-text-dialog .story-line-sizer').getAttribute('data-text').catch(() => null);
        if (text && text.includes('roll-caller')) { await dump('after.chime'); await page.screenshot({ path: '/tmp/probe-latios-after.png' }); break; }
        await page.keyboard.press('Enter');
        await page.waitForTimeout(400);
    }
});
