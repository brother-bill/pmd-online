import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Trap e2e (doc 30 §1.2): lay a known trap next to the leader, walk onto it
 * for real, and check both halves of what a trap is supposed to do — the log
 * says what sprang, and a sprite appears on the tile.
 *
 * Driven through the keyboard rather than the engine: the trap fires from
 * the tile handler on a committed step, and the step comes from the input
 * layer, so a synthetic call would skip the part that used to be broken.
 *
 * Requires the game asset CDN (tilesets/sprites); skips itself when the
 * assets are unreachable, like the rest of the suite.
 *
 * ## No stopwatch, and no guessing which way is open
 *
 * The first cut laid a trap on each of the four neighbours in turn, held the
 * arrow down for 600ms, waited another 600ms, and treated "did the leader
 * end up one tile over?" as the answer to "is that direction a wall?". Both
 * halves are the same wall-clock guess, and under `--workers=4` the honest
 * answer is often "not yet": the step had not committed when the position
 * was read, so a perfectly open direction was recorded as a wall, the next
 * trap went down somewhere else, and the run ended with no trap under the
 * leader and a log with nothing in it. It passed alone and failed in a
 * suite, which is the shape of a contention bug, not a trap bug.
 *
 * So the direction comes from the engine's own `tileAt().walkableForLeader`
 * — one tile, chosen before anything is laid — and every wait is on state:
 * the leader's tile, the turn counter, the log line. A press that lands
 * mid-round is dropped by design (turn-pacing-probe's header), so a step the
 * floor has already agreed to is pressed again rather than failed.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Presses allowed for one step, since a press mid-round is dropped. */
const PRESS_ATTEMPTS = 6;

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

interface Tile {
    x: number;
    y: number;
}

async function playerPosition(page: Page): Promise<Tile> {
    return page.evaluate(() => {
        const player = (window as any).__pmdTestApi.dungeonState().player;
        return { x: player.position.x, y: player.position.y };
    });
}

/**
 * The one neighbouring tile the leader can actually step onto, asked of the
 * engine rather than discovered by walking into walls. A foe's tile is
 * excluded: an arrow into a foe is refused outright (attacking is its own
 * input), so that press would never commit a step.
 */
async function openNeighbour(
    page: Page,
): Promise<{ key: string; dx: number; dy: number } | null> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        const p = state.player.position;
        const taken = new Set(state.enemies.map((e: Tile) => `${e.x},${e.y}`));
        return (
            [
                { key: 'ArrowRight', dx: 1, dy: 0 },
                { key: 'ArrowDown', dx: 0, dy: 1 },
                { key: 'ArrowLeft', dx: -1, dy: 0 },
                { key: 'ArrowUp', dx: 0, dy: -1 },
            ].find(s => {
                const to = { x: p.x + s.dx, y: p.y + s.dy };
                if (taken.has(`${to.x},${to.y}`)) return false;
                return !!api.tileAt(to.x, to.y)?.walkableForLeader;
            }) ?? null
        );
    });
}

/**
 * Walk the leader one tile onto `target`, waiting on the leader's TILE.
 *
 * The engine only takes input in the `player` phase, and a press that lands
 * while the last round is still resolving is dropped — so this presses again
 * rather than declaring the direction a wall, which is the confusion the old
 * 600ms sleep encoded.
 */
async function stepOnto(page: Page, key: string, target: Tile): Promise<boolean> {
    for (let attempt = 0; attempt < PRESS_ATTEMPTS; attempt++) {
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            undefined,
            { timeout: 15_000 },
        );
        await page.keyboard.press(key);
        const arrived = await page
            .waitForFunction(
                (t: Tile) => {
                    const p = (window as any).__pmdTestApi.dungeonState().player.position;
                    return p.x === t.x && p.y === t.y;
                },
                target,
                { timeout: 3_000 },
            )
            .then(() => true)
            .catch(() => false);
        if (arrived) return true;
    }
    return false;
}

test.describe('a trap underfoot (doc 30 §1.2)', () => {
    test('stepping onto a laid trap springs it and draws its sprite', async ({ page }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));

        // Main menu → hub → Tiny Woods, same path as confusion.spec
        await page.getByRole('option', { name: /^play$/i }).click();
        const tinyWoods = page.getByRole('button', { name: /^\s*\d*\s*tiny woods\b/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();
        await page.getByRole('button', { name: /enter!/i }).click();

        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                const state = api.dungeonState();
                // The ENGINE's registration, not just the store's flags:
                // `startDungeon()` sets phase 'player' the moment the run
                // starts, well before the scene has built a turn engine, and
                // presses before that land on nothing (turn-pacing-probe).
                return state.dungeonActive && state.player !== null && api.turnPacing() !== null;
            },
            { timeout: 60_000 },
        );

        // One open neighbour, chosen from the floor, then a Mud Trap on it
        // and a step onto that exact tile.
        const step = await openNeighbour(page);
        expect(step, 'the leader has no open neighbouring tile to step onto').not.toBeNull();

        const before = await playerPosition(page);
        const target: Tile = { x: before.x + step!.dx, y: before.y + step!.dy };
        const at = await page.evaluate(
            ([dx, dy]) => (window as any).__pmdTestApi.placeTrap('Mud', dx, dy),
            [step!.dx, step!.dy],
        );
        expect(at, 'placeTrap found no leader').toEqual(target);

        expect(
            await stepOnto(page, step!.key, target),
            'the leader never reached the trapped tile',
        ).toBe(true);

        // The trap fires from the TILE HANDLER on the committed step, so the
        // line lands a beat after the leader does — poll the log rather than
        // reading it the instant the tile changed.
        await expect
            .poll(
                async () =>
                    page.evaluate(() =>
                        ((window as any).__pmdTestApi.dungeonState().messages as string[]).some(
                            m => /Mud Trap/i.test(m),
                        ),
                    ),
                { message: 'no Mud Trap line in the log after the step' },
            )
            .toBe(true);

        const drawn = await page.evaluate(
            ([x, y]) => (window as any).__pmdTestApi.trapSpriteAt(x, y),
            [target.x, target.y],
        );
        expect(drawn, 'trap sprang but nothing was drawn on the tile').toBe(true);
    });
});
