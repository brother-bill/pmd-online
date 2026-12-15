// Throwaway probe for #6462; deleted before commit.
import { test, expect } from '@playwright/test';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { closeDialog } from '../helpers/close-dialog';
import { hubMenuRow, openHubMenu } from '../helpers/hub-menu';
import { mirrorAssets } from '../helpers/asset-mirror';
import { routeTickets, startWorldRelay } from '../helpers/world-relay';

test('probe: Travel rows show N here in Zosma', async ({ browser }) => {
    test.slow();
    const started = await startWorldRelay();
    test.skip('unavailable' in started, 'no relay');
    if ('unavailable' in started) return;
    const relay = started.relay;
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    try {
        await mirrorAssets(context);
        await context.routeWebSocket(url => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1', s => s.close());
        await routeTickets(context, relay, { sub: '9201', alias: 'Probe Pikachu #9201' });
        const page = await context.newPage();
        await openApp(page);
        test.skip(!(await assetsReachable(page, DUNGEON_ASSETS)), 'no CDN');
        await page.evaluate((url: string) => (window as any).__pmdTestApi.useWorldRelay(url), relay.url);
        await playFromMenu(page, { starter: { nature: 'Docile', species: 'Pikachu' } });
        // Join from the roster as zosma-party does.
        await openHubMenu(page);
        await hubMenuRow(page, 'Reports & Connection').click();
        await hubMenuRow(page, 'Zosma').click();
        const roster = page.locator('app-world-roster-dialog');
        await expect(roster).toBeVisible();
        await roster.locator('app-zosma-row li.recommended button.join').click();
        await expect.poll(async () => page.evaluate(() => (window as any).__pmdTestApi.worldState().state.state)).toBe('in');
        await closeDialog(roster);
        await openHubMenu(page);
        await hubMenuRow(page, 'Travel').click();
        await expect(page.locator('[data-testid="hub-menu-travel-population-square"]')).toHaveText('1 here', { timeout: 30_000 });
        const rows = await page.locator('[data-testid^="hub-menu-travel-"]').evaluateAll(els =>
            els.filter(e => e.tagName === 'BUTTON').map(e => `${e.getAttribute('data-testid')} | ${e.textContent?.replace(/\s+/g, ' ').trim()}`),
        );
        console.log(rows.join('\n'));
        await page.locator('.ground-menu').screenshot({ path: '/tmp/travel-population.png' });
    } finally {
        await context.close();
        await relay.stop();
    }
});
