import { test, expect } from '../helpers/fixtures';
import { advanceReadyLine } from '../helpers/tutorial-story';

// Throwaway probe (not committed): A3-7e through the story browser's Play, captured mid-scene.
test('capture A3-7e', async ({ game }) => {
    test.slow();
    await game.skipWithoutAssets();
    const page = game.page;
    await page.evaluate(() => {
        const url = new URL(window.location.href);
        url.searchParams.set('dev', '');
        history.replaceState(history.state, '', url);
    });
    expect(await page.evaluate(() => (window as any).__pmdTestApi.storyJump('act3.map'))).toBeNull();
    const marks: [string, string][] = [['On YOU?', 'a-alarm'], ['next step anyway', 'b-step'], ['Thank you for staying', 'c-chest'], ['Boss. Stay.', 'c2-stay'], ['the way the places were', 'd-silenced'], ['walks home', 'e-walk']];
    for (let i = 0; i < 60; i++) {
        const text = await page.waitForFunction(() => {
            const line = document.querySelector('app-story-text-dialog .story-line-sizer');
            const button = document.querySelector('app-story-text-dialog button.advance-hint');
            return line && button?.classList.contains('ready') ? line.getAttribute('data-text') : false;
        }, undefined, { timeout: 60_000 }).then(h => h.jsonValue() as Promise<string>).catch(() => null);
        if (text === null) break;
        const hit = marks.find(([needle]) => text.includes(needle));
        if (hit) await page.screenshot({ path: `/tmp/summit-shots/${hit[1]}.png` });
        const out = await advanceReadyLine(page, { beat: 'act3.map' });
        // The steps run with no box up: catch them mid-sweep (a throwaway probe's waits).
        if (text.includes('in the margin')) { await page.waitForTimeout(1900); await page.screenshot({ path: '/tmp/summit-shots/f-step1.png' }); }
        if (text.includes('Tell him anyway')) { await page.waitForTimeout(1900); await page.screenshot({ path: '/tmp/summit-shots/g-step2.png' }); }
        if (text.includes('how I feel about') && text.includes('Take it')) { await page.waitForTimeout(2600); await page.screenshot({ path: '/tmp/summit-shots/h-sweep.png' }); }
        if (out === 'settled' || out === 'scene') break;
    }
});
