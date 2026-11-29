import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterBossFloor } from '../helpers/boot';
import { advanceReadyLine } from '../helpers/tutorial-story';

const api = (page: Page) => page.evaluate(() => {
    const a = (window as any).__pmdTestApi;
    const o = a.bossArenaAmbience();
    return { state: o?.state ?? null, visibleTiles: o?.visibleTiles ?? null, painting: o?.objects?.[0]?.visible ?? null,
        phase: a.dungeonState().phase, endReason: a.dungeonState().endReason, scene: a.currentScene(),
        results: !!document.querySelector('app-expedition-results-dialog') };
});

test('repro: arena after Zapdos falls', async ({ game }, info) => {
    test.slow();
    await game.skipWithoutAssets();
    const page = game.page;
    await enterBossFloor(page, 'mt-thunder', 3217);
    for (let i = 0; i < 60; i++) {
        const read = await advanceReadyLine(page, { encounter: 'outcome' });
        if (read === 'settled') break;
        if (read === 'choice') await page.locator('app-story-text-dialog .choice-option').first().press('Enter');
    }
    await page.waitForFunction(() => {
        const a = (window as any).__pmdTestApi;
        return a.dungeonState().phase === 'player' && a.playerPromptReady() && !document.querySelector('app-story-text-dialog');
    });
    console.log('fight', JSON.stringify(await api(page)));
    await info.attach('fight', { body: await page.screenshot(), contentType: 'image/png' });
    expect(await page.evaluate(() => (window as any).__pmdTestApi.defeatEnemies())).toBe(1);
    const samples: unknown[] = [];
    for (let i = 0; i < 80; i++) {
        samples.push(await api(page));
        if (await page.locator('app-expedition-results-dialog').isVisible()) break;
        const read = await advanceReadyLine(page, { opens: 'app-expedition-results-dialog' });
        if (read === 'choice') await page.locator('app-story-text-dialog .choice-option').first().press('Enter');
    }
    await page.locator('app-expedition-results-dialog').waitFor();
    console.log('outro samples', JSON.stringify(samples));
    console.log('results', JSON.stringify(await api(page)));
    await page.screenshot({ path: '/tmp/repro/results.png' });
});
