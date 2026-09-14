import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * In-dungeon Kecleon shop e2e (doc 30 §1.3): stand a stall around the leader
 * on floor 1, walk onto a priced ware for real, walk off the carpet, and
 * check that the shopkeeper stops you — the pay-up sheet, and the bag still
 * holding something that is not yours.
 *
 * Driven through the keyboard, like `trap-step.spec.ts`: the hold and the
 * checkout boundary both fire from the tile handler on a COMMITTED step, so
 * a synthetic move would skip the part that carries the feature.
 *
 * Requires the game asset CDN (tilesets/sprites); skips itself when the
 * assets are unreachable, like the rest of the suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

const KEYS = {
    right: 'ArrowRight',
    left: 'ArrowLeft',
    down: 'ArrowDown',
    up: 'ArrowUp',
} as const;

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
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

async function playerPosition(page: Page): Promise<{ x: number; y: number }> {
    return page.evaluate(() => {
        const player = (window as any).__pmdTestApi.dungeonState().player;
        return { x: player.position.x, y: player.position.y };
    });
}

async function shopState(page: Page): Promise<{
    unpaid: { itemKey: string; count: number; price: number }[];
    debt: number;
    hostile: boolean;
    onCarpet: boolean;
}> {
    return page.evaluate(() => (window as any).__pmdTestApi.shopState());
}

/** One committed step in a direction (press, let the walk finish, release). */
async function step(page: Page, key: string): Promise<void> {
    await page.keyboard.down(key);
    await page.waitForTimeout(600);
    await page.keyboard.up(key);
    await page.waitForTimeout(600);
}

test.describe('a Kecleon shop underfoot (doc 30 §1.3)', () => {
    test('picking a ware up holds it, and stepping off the carpet asks for payment', async ({
        page,
    }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));

        // Main menu → hub → Tiny Woods, same path as trap-step.spec
        await page.getByRole('option', { name: /^play/i }).click();
        const tinyWoods = page.getByRole('button', { name: /tiny woods/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();
        await page.getByRole('button', { name: /enter!/i }).click();

        await page.waitForFunction(
            () => {
                const state = (window as any).__pmdTestApi.dungeonState();
                return state.dungeonActive && state.player !== null;
            },
            { timeout: 60_000 },
        );

        // A stall around the leader instead of waiting for the generator's
        // 20% roll. The leader's own tile is never carpet, so there is
        // always a step onto it and a step back off it.
        const shop = await page.evaluate(() => (window as any).__pmdTestApi.forceKecleonShop(1));
        expect(shop, 'forceKecleonShop found no room around the leader').not.toBeNull();
        expect(shop.tiles.length, 'no carpet was laid').toBeGreaterThan(0);
        expect(shop.wares.length, 'the shelf is empty').toBeGreaterThan(0);
        for (const ware of shop.wares) {
            expect(ware.price, `${ware.itemKey} is on the carpet unpriced`).toBeGreaterThan(0);
        }
        // And a shopkeeper standing in the doorway of his own shop, on the
        // floor as a real (passive) entity rather than a decoration.
        expect(shop.keeper, 'nobody is minding the counter').not.toBeNull();
        const keeperOnFloor: boolean = await page.evaluate(
            ([x, y]) =>
                (window as any).__pmdTestApi
                    .dungeonState()
                    .enemies.some((e: { x: number; y: number }) => e.x === x && e.y === y),
            [shop.keeper.x, shop.keeper.y],
        );
        expect(keeperOnFloor, 'the shopkeeper is not on the floor’s entity grid').toBe(true);

        // Walk onto a ware. Orthogonal neighbours first (one press each);
        // any other ware is reached one axis at a time.
        const start = await playerPosition(page);
        const wares = [...shop.wares].sort(
            (a: { x: number; y: number }, b: { x: number; y: number }) =>
                Math.abs(a.x - start.x) +
                Math.abs(a.y - start.y) -
                (Math.abs(b.x - start.x) + Math.abs(b.y - start.y)),
        );

        let held = false;
        for (const ware of wares) {
            const from = await playerPosition(page);
            const dx = ware.x - from.x;
            const dy = ware.y - from.y;
            if (dx !== 0) await step(page, dx > 0 ? KEYS.right : KEYS.left);
            if (dy !== 0) await step(page, dy > 0 ? KEYS.down : KEYS.up);
            const after = await playerPosition(page);
            if (after.x !== ware.x || after.y !== ware.y) continue; // blocked — try the next
            held = (await shopState(page)).unpaid.length > 0;
            if (held) break;
        }
        expect(held, 'never managed to pick a ware up off the carpet').toBe(true);

        const carrying = await shopState(page);
        expect(carrying.onCarpet, 'the leader should be standing on the carpet').toBe(true);
        expect(carrying.debt, 'a held ware costs something').toBeGreaterThan(0);
        expect(carrying.hostile, 'nobody has stolen anything yet').toBe(false);

        const log: string[] = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().messages,
        );
        expect(
            log.some(m => /Poké for it/i.test(m)),
            `no price in the log: ${log.join(' | ')}`,
        ).toBe(true);

        // Step OFF the carpet — this is the moment the shopkeeper acts.
        // Away from the start tile, so we keep walking outward rather than
        // back and forth across the same two tiles.
        const putBack = page.getByRole('button', { name: /put them back/i });
        for (const key of [KEYS.right, KEYS.down, KEYS.left, KEYS.up]) {
            await step(page, key);
            if (await putBack.isVisible()) break;
            if (!(await shopState(page)).onCarpet) break;
        }

        await expect(putBack, "Kecleon never asked to be paid").toBeVisible({ timeout: 10_000 });
        await expect(page.getByRole('button', { name: /pay up/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /run for it/i })).toBeVisible();

        // Putting them back clears the debt and leaves nobody hostile.
        await putBack.click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.shopState().unpaid.length === 0,
            { timeout: 10_000 },
        );
        const settled = await shopState(page);
        expect(settled.debt).toBe(0);
        expect(settled.hostile, 'a put-back is not a theft').toBe(false);
    });
});
