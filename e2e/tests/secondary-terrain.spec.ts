import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Secondary terrain, end to end (doc 30 §1.3).
 *
 * Enabling `f_secondary_terrain_generation` is one boolean in the generator;
 * what this proves is that the boolean actually reaches the PLAYER — that a
 * real floor, built by the real scene with the real tileset, contains water
 * the engine considers walkable for a Water-type leader, and that the leader
 * can step onto it.
 *
 * Everything is read through `__pmdTestApi.tileAt` / `tileUnderPlayer`, which
 * return the ENGINE's own `isWalkableFor` verdict. A probe that recomputed
 * traversal itself would be asserting against its own copy of the rule, and a
 * probe that looked at the canvas could not tell water from a blue floor
 * variant.
 *
 * No wall-clock assertions: the loops below are bounded by attempts and by
 * generous liveness deadlines, and nothing here measures how FAST anything is.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface TileReport {
    x: number;
    y: number;
    type: number;
    terrain: 'water' | 'lava' | 'chasm' | null;
    walkableForLeader: boolean;
}

/** DmaType 1 = secondary terrain (water here); 2 = plain floor. */
const SECONDARY = 1;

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

/** Every secondary tile on the floor, with the engine's verdict on each. */
async function waterTiles(page: Page): Promise<TileReport[]> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const found: TileReport[] = [];
        // The patched floor footprint is 56×32; scanning past it just
        // returns null, so the bound only has to be generous.
        for (let x = 0; x < 64; x++) {
            for (let y = 0; y < 40; y++) {
                const tile = api.tileAt(x, y);
                if (tile && tile.type === 1) found.push(tile);
            }
        }
        return found;
    });
}

/** The four cardinal neighbours of the leader, as the engine sees them. */
async function neighbours(page: Page): Promise<(TileReport | null)[]> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const player = api.dungeonState().player;
        const { x, y } = player.position;
        return [
            api.tileAt(x, y - 1),
            api.tileAt(x, y + 1),
            api.tileAt(x - 1, y),
            api.tileAt(x + 1, y),
        ];
    });
}

const KEY_FOR_NEIGHBOUR = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] as const;

test.describe('secondary terrain: a Water-type leader in a water dungeon', () => {
    test('the floor holds walkable water, and the leader steps onto it', async ({ page }) => {
        // Real asset loads (tileset + sprites), plus warping around a floor
        test.setTimeout(300_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Piplup: a Water type, so `traversal.water` is true and the floor's
        // rivers are shortcuts rather than walls.
        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Piplup'),
        );

        await page.getByRole('option', { name: /^play$/i }).click();

        // The hub binds Enter → dungeon select; scene creation is async, so
        // keep knocking until the dialog answers.
        const tinyWoods = page.getByRole('button', { name: /tiny woods/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();

        // Party-confirmation panel (doc 08 §1): party + bag summary → Enter!
        await page.getByRole('button', { name: /enter!/i }).click();

        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                return api.dungeonState().dungeonActive && api.dungeonState().player !== null;
            },
            { timeout: 60_000 },
        );

        // ── 1. The generated floor really does carry secondary terrain ──
        // A river is a per-seed lottery, so walk floors until one has water
        // (Tiny Woods is a five-floor dungeon; four tries is plenty and the
        // fifth floor's stairs would lead to the boss arena).
        let water: TileReport[] = [];
        for (let floor = 0; floor < 4; floor++) {
            water = await waterTiles(page);
            if (water.length > 0) break;
            await page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());
            await page.waitForFunction(
                floorBefore => {
                    const api = (window as any).__pmdTestApi;
                    const state = api.dungeonState();
                    return (
                        state.floorNumber > floorBefore &&
                        state.dungeonActive &&
                        state.player !== null
                    );
                },
                floor + 1,
                { timeout: 60_000 },
            );
        }
        expect(water.length, 'no secondary terrain on any of four floors').toBeGreaterThan(0);

        // The dungeon's terrain kind comes from its theme tags — Tiny Woods
        // is 'forest', so water (fire → lava, sky/space → chasm).
        expect(water[0].terrain).toBe('water');
        // …and the ENGINE says a Water type may stand there. This is the
        // whole point: the traversal system finally has something to act on.
        expect(water.every(t => t.walkableForLeader)).toBe(true);

        // ── 2. The leader actually steps onto it ──
        // Warp (the real warp-trap path) until the leader is beside water,
        // then walk into it. Bounded by attempts, not by a stopwatch.
        let stepped: TileReport | null = null;
        for (let attempt = 0; attempt < 40 && !stepped; attempt++) {
            const here = await page.evaluate(() =>
                (window as any).__pmdTestApi.tileUnderPlayer(),
            );
            // A warp can land the leader IN the river — that counts as being
            // on water, but the step is what we are here for, so keep going
            // unless we are already adjacent to some.
            const around = await neighbours(page);
            const index = around.findIndex(t => t?.type === SECONDARY && t.walkableForLeader);
            if (index >= 0) {
                const before = await playerPosition(page);
                const key = KEY_FOR_NEIGHBOUR[index];
                // Hold long enough for a turn commit + walk tween on a slow
                // software-GL runner, the same budget floor-advance uses.
                await page.keyboard.down(key);
                await page.waitForTimeout(600);
                await page.keyboard.up(key);
                await page.waitForTimeout(400);
                const after = await playerPosition(page);
                if (after.x !== before.x || after.y !== before.y) {
                    const landed = await page.evaluate(() =>
                        (window as any).__pmdTestApi.tileUnderPlayer(),
                    );
                    if (landed?.type === SECONDARY) stepped = landed;
                    continue;
                }
            }
            expect(here, 'no live floor under the player').not.toBeNull();
            await page.evaluate(() => (window as any).__pmdTestApi.warpPlayer());
            await page.waitForTimeout(200);
        }

        expect(stepped, 'the leader never managed a step onto water').not.toBeNull();
        expect(stepped!.type).toBe(SECONDARY);
        expect(stepped!.terrain).toBe('water');
        expect(stepped!.walkableForLeader).toBe(true);

        // Standing in a river is not a hazard — only lava burns (doc 30 §1.3)
        const state = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState());
        expect(state.dungeonActive).toBe(true);
        expect(state.endReason).toBeNull();
    });
});
