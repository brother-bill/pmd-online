import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Kecleon Wares moved to the west road (doc 32 §3, §6 H4).
 *
 * The furniture brother was the fourth Kecleon in the square's row — four
 * overlapping walk-up radii 17 px apart, which is the clutter doc 32 §1
 * measured. Home goods belong next to homes, so his counter is wherever the
 * home is: W5a (doc 33 §3) moved the base onto one of PMD's friend-area
 * camps, and the stall stands at that camp's own `wares` point, beside the
 * house.
 *
 * `wares-shelves.spec.ts` covers the SHOP (ten shelves, a real buy, the prop
 * that comes out of it) through `openHubStation('wareshop')`, which is the
 * dialog and not the counter. What that can never prove — and what this
 * ticket is actually about — is that a player can still get to it: that the
 * stall stands on the plot, that walking up to it raises its prompt rather
 * than the tent's or the sign's, and that the interact key opens the wares
 * shop from there. So this walks it, and buys one row at the end to prove the
 * counter it reached is a real one.
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/**
 * Where the stall and the spawn ARE is the terrain's business now, so this
 * spec asks the scene rather than carrying a copy of two coordinates that
 * move with every re-authored camp (`__pmdTestApi.plotBase()`).
 */
function plotBase(page: Page): Promise<{
    terrain: string;
    anchors: Record<string, { x: number; y: number }>;
}> {
    return page.evaluate(() => (window as any).__pmdTestApi.plotBase());
}

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

function playerPos(page: Page): Promise<{ x: number; y: number } | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.playerPos());
}

/**
 * Walk toward a point in bursts until it is within `within` px, or the bursts
 * run out. Bursts rather than one long hold: the walker is frame-rate driven
 * and a single timed press overshoots on a fast box and stops short on a busy
 * one. Returns where the leader actually ended up.
 */
async function approach(
    page: Page,
    target: { x: number; y: number },
    within = 16,
    bursts = 24,
): Promise<{ x: number; y: number }> {
    let pos = (await playerPos(page)) ?? { x: 0, y: 0 };
    for (let i = 0; i < bursts; i++) {
        const dx = target.x - pos.x;
        const dy = target.y - pos.y;
        if (Math.hypot(dx, dy) <= within) break;
        // One axis per burst, the larger error first — a diagonal into a
        // building corner wedges, and the plot's road is an L.
        const key =
            Math.abs(dx) > Math.abs(dy)
                ? dx > 0
                    ? 'ArrowRight'
                    : 'ArrowLeft'
                : dy > 0
                  ? 'ArrowDown'
                  : 'ArrowUp';
        await page.keyboard.down(key);
        await page.waitForTimeout(220);
        await page.keyboard.up(key);
        await page.waitForTimeout(60);
        pos = (await playerPos(page)) ?? pos;
    }
    return pos;
}

test.describe('Kecleon Wares on the west road (doc 32 §6 H4)', () => {
    test('walk up to the stall beside the homes and buy one row', async ({ page }) => {
        test.setTimeout(240_000); // quiz + hub staging + the plot scene + shop art
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 90_000 },
        );

        // A cabin, because several wares shelves refuse an owner with no grid
        // to put anything on, and enough Poké for whatever today's roll is.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.setHomeTier(1);
            await api.earnMoney(50_000);
        });

        // ─── the square no longer has him ───
        await page.waitForFunction(() => !!(window as any).__pmdTestApi.hubStations(), {
            timeout: 90_000,
        });
        const square = await page.evaluate(() => (window as any).__pmdTestApi.hubStations());
        expect(square.stations.map((s: { key: string }) => s.key)).not.toContain('wareshop');

        // ─── down the west road ───
        await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
            { timeout: 60_000 },
        );
        // The camp's own arrival point, off its "Stations" layer. The walker
        // is a CDN fetch behind the map, so both the anchors and the leader
        // are polled for rather than slept past.
        let base = await plotBase(page);
        let spawn!: { x: number; y: number };
        await expect(async () => {
            base = await plotBase(page);
            expect(base?.anchors?.['wares']).toBeTruthy();
            const at = await playerPos(page);
            expect(at).not.toBeNull();
            spawn = at!;
        }).toPass({ timeout: 30_000 });
        const wares = base.anchors['wares'];

        // ─── across the camp to the stall ───
        // One axis at a time, the long one first: a diagonal run into a tree
        // band or a boulder wedges, and every camp has one.
        await approach(page, { x: wares.x, y: spawn.y });
        const at = await approach(page, wares);
        expect(
            Math.hypot(at.x - wares.x, at.y - wares.y),
            `stopped at ${Math.round(at.x)},${Math.round(at.y)} on ${base.terrain}`,
        ).toBeLessThan(56);

        // The prompt the scene actually resolved — the reachability surface.
        // The stall must win it here, not the tent or the road sign, which is
        // the whole reason doc 32 §3 wanted the brothers spread out.
        await expect(async () => {
            const live = await page.evaluate(() =>
                (window as any).__pmdTestApi.districtStations(),
            );
            expect(live?.prompt).toBe('wares');
        }).toPass({ timeout: 15_000 });

        // ─── and the counter is a real one ───
        await page.keyboard.press('KeyE');
        const dialog = page.locator('app-kecleon-shop-dialog');
        await expect(dialog).toBeVisible();

        // Buy the first cell of the first stocked shelf. The wares roll is
        // 4–10 rows spread over ten shelves, so which shelf has stock is a
        // function of today's date — walk them until one does. A cell is ONE
        // control that opens the ware's action menu (doc 29 §6c), so the
        // purchase is two presses.
        const tabs = dialog.locator('.tab');
        const shelves = (await tabs.count()) - 1; // the last tab is Sell
        let bought = false;
        const moneyBefore = await page.evaluate(
            async () => (await (window as any).__pmdTestApi.getProfile()).money,
        );
        for (let i = 0; i < shelves; i++) {
            await tabs.nth(i).click();
            // The Ground shelf (doc 33 §3) sells a CAMP, not an item: its one
            // row opens the terrain picker rather than adding to the bag, so
            // clicking it here would prove nothing about the counter and
            // would move the base out from under the rest of the suite.
            if ((await tabs.nth(i).textContent())?.trim() === 'Ground') continue;
            const wares = dialog.locator('.grid [role="gridcell"] button.icon');
            if ((await wares.count()) === 0) continue;
            await wares.first().click();
            await dialog.locator('.panel-actions button').click();
            await expect(dialog.locator('.notice')).toContainText(/Bought/);
            bought = true;
            break;
        }
        expect(bought, 'every wares shelf was empty today').toBe(true);
        const moneyAfter = await page.evaluate(
            async () => (await (window as any).__pmdTestApi.getProfile()).money,
        );
        expect(moneyAfter).toBeLessThan(moneyBefore);
    });
});
