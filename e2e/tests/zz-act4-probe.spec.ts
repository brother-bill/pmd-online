// TEMPORARY probe for the Act 4 story pass: not committed.
import { test, expect } from '../helpers/fixtures';
import type { Locator, Page } from '@playwright/test';
import { advanceReadyLine } from '../helpers/tutorial-story';
import * as fs from 'node:fs';

test.describe.configure({ mode: 'serial' });

async function setDev(page: Page): Promise<void> {
    await page.evaluate(() => {
        const url = new URL(location.href);
        url.searchParams.set('dev', '');
        history.replaceState(history.state, '', url);
    });
}

async function openBrowser(page: Page): Promise<Locator> {
    await expect(page.locator('app-debug-menu')).toBeAttached();
    await page.keyboard.press('F3');
    await expect(page.getByTestId('dev-tools-hub')).toBeVisible();
    await page.getByTestId('open-story-browser').click();
    const panel = page.locator('app-story-dev-dialog');
    await expect(panel).toBeVisible();
    await panel.getByTestId('story-dev-tab-story').click();
    return panel;
}

async function readAll(page: Page, label: string, shots: Record<string, string> = {}): Promise<string[]> {
    const lines: string[] = [];
    const sizer = page.locator('app-story-text-dialog .story-line-sizer');
    let idle = 0;
    for (let i = 0; i < 400 && idle < 4; i++) {
        const text = (await sizer.first().getAttribute('data-text', { timeout: 500 }).catch(() => null)) ?? null;
        if (text && lines[lines.length - 1] !== text) {
            lines.push(text);
            for (const [needle, file] of Object.entries(shots)) {
                if (text.includes(needle)) {
                    await page.waitForTimeout(1200);
                    await page.screenshot({ path: file });
                    delete shots[needle];
                }
            }
        }
        if (await page.locator('app-expedition-results-dialog').count()) {
            lines.push('RESULTS: ' + (await page.locator('app-expedition-results-dialog').innerText()).slice(0, 300).replace(/\s+/g, ' '));
            await page.screenshot({ path: `/tmp/probe-${label}-results.png` });
            break;
        }
        const outcome = await Promise.race([
            advanceReadyLine(page).catch(e => 'err:' + String(e).slice(0, 80)),
            new Promise<string>(r => setTimeout(() => r('timeout'), 20_000)),
        ]);
        if (outcome === 'choice') {
            await page.keyboard.press('Enter');
            if (label === 'pecharunt' && lines.some(l => l.includes('I promised.'))) {
                for (const [ms, n] of [[1400, 'a'], [2600, 'b'], [3600, 'c']] as const) {
                    void page.waitForTimeout(ms).then(() => page.screenshot({ path: `/tmp/probe-ascend-${n}.png` })).catch(() => {});
                }
            }
        }
        if (outcome === 'timeout' || String(outcome).startsWith('err')) idle++;
        else idle = 0;
    }
    fs.writeFileSync(`/tmp/probe-${label}.txt`, lines.join('\n'));
    return lines;
}

const POINTS: Array<{ label: string; id: string; outro?: boolean; shots?: Record<string, string> }> = (
    process.env.PROBE_POINTS ?? ''
)
    .split(',')
    .filter(Boolean)
    .map(spec => {
        const [label, id, outro] = spec.split('|');
        return { label, id, outro: outro === 'outro' };
    });

test('dump act4 point ids', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await setDev(page);
    const panel = await openBrowser(page);
    const rows = await panel.locator('[data-point-id]').evaluateAll(els =>
        els.map(el => `${el.getAttribute('data-point-id')} :: ${(el.textContent ?? '').replace(/\s+/g, ' ').slice(0, 90)}`),
    );
    fs.writeFileSync('/tmp/probe-points.txt', rows.join('\n'));
    await page.keyboard.press('Escape');
});

for (const point of POINTS) {
    test(`play ${point.label}`, async ({ game }) => {
        test.setTimeout(600_000);
        const { page } = game;
        await game.skipWithoutAssets();
        await setDev(page);
        const panel = await openBrowser(page);
        const attr = point.outro ? 'data-play-outro' : 'data-play-point';
        await panel.locator(`[${attr}="${point.id}"]`).click();
        await expect(panel).toHaveCount(0);
        const shots: Record<string, string> = {};
        if (point.label === 'pecharunt') {
        }
        if (point.label === 'calyrex') shots['across a table'] = '/tmp/probe-crossing.png';
        if (point.label === 'return') shots['turn off the lamp'] = '/tmp/probe-kitchen.png';
        if (point.label === 'hold-it') shots['Pretty bell'] = '/tmp/probe-shadow.png';
        await readAll(page, point.label, shots);
    });
}
