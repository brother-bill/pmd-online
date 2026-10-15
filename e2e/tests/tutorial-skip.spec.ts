import { test, expect } from '@playwright/test';
import { assetsReachable, openApp } from '../helpers/boot';
import { advanceReadyLine } from '../helpers/tutorial-story';
import { waitForPlayerControl } from '../helpers/walk';
import { TUTORIAL_REWARD } from '../../src/app/shared/config/tutorial.config';

/**
 * COLD BOOT: quiz/Partner writes are the only arrangement. No story/home/reward
 * flags are seeded. The real Beach warning, Partner welcome and reload route
 * are the subject. One page changes viewport without buying another cold boot.
 */
test('Beach cancel preserves its story; phone confirmation earns no quest reward and welcomes home once', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 960 });
    await openApp(page);
    test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.completeQuiz('Docile', 'Charmander');
        await api.recruitPartner('Pikachu');
    });
    const before = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents() };
    });
    await page.getByRole('option', { name: /^play$/i }).press('Enter');
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene');
    const story = page.locator('app-story-text-dialog');
    await expect(story).toBeVisible();
    const line = story.locator('.story-line-sizer');
    const initialLine = await line.getAttribute('data-text');
    await story.getByRole('button', { name: 'Skip tutorial', exact: true }).click();
    const warning = page.getByRole('alertdialog');
    await expect(warning).toContainText(String(TUTORIAL_REWARD.money) + ' Poké');
    await expect(warning).toContainText(String(TUTORIAL_REWARD.rp) + ' RP');
    await expect(warning).toContainText('starter crafting materials');
    await expect(warning.getByRole('button', { name: 'Keep playing', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(warning).toBeHidden();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('BeachIntroScene');
    expect(await line.getAttribute('data-text')).toBe(initialLine);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.getStoryFlags())).not.toHaveProperty('tutorial-skipped', true);

    await page.setViewportSize({ width: 390, height: 844 });
    const skip = story.getByRole('button', { name: 'Skip tutorial', exact: true });
    await expect(skip).toBeInViewport();
    await skip.click();
    await expect(warning).toBeVisible();
    await warning.getByRole('button', { name: 'Skip tutorial', exact: true }).click();
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn)).toBe(true);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.plotBase())).toMatchObject({
        terrain: 'energetic-forest', house: 'tent_charmander',
    });
    await expect(story).toBeVisible();
    for (let lines = 0; lines < 8; lines++) {
        if (await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival'])) break;
        await advanceReadyLine(page);
    }
    await expect.poll(() => page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival'])).toBe(true);
    await waitForPlayerControl(page);
    await expect(story).toBeHidden();
    const after = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { profile: await api.getProfile(), bag: await api.bagContents(),
            storage: await api.storageContents(), flags: await api.getStoryFlags() };
    });
    expect(after.profile.money).toBe(before.profile.money);
    expect(after.profile.rankPoints).toBe(before.profile.rankPoints);
    expect(after.bag).toEqual(before.bag);
    expect(after.storage).toEqual(before.storage);
    expect(after.flags['tutorial-skipped']).toBe(true);
    expect(after.flags['tutorial-skip-home-pending']).toBe(false);
    expect(after.flags['tutorial-reward-paid']).not.toBe(true);
    expect(after.flags['tutorial-child-found']).not.toBe(true);

    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page);
    await page.getByRole('option', { name: /^play$/i }).press('Enter');
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await waitForPlayerControl(page);
    await expect(story).toBeHidden();
    await expect(page.locator('app-tutorial-skip button')).toHaveCount(0);
    const finalProfile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
    expect(finalProfile.money).toBe(before.profile.money);
    expect(finalProfile.rankPoints).toBe(before.profile.rankPoints);
});
