import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * The floor's clock, end to end (doc 30 §1.3).
 *
 * The unit specs drive `processWorldPhase` directly; this one proves the
 * clock is actually wired to a REAL floor — that a step the player takes with
 * the keyboard advances it, that the warning reaches the HUD banner (not just
 * the message log the unit specs read), and that the limit turn puts the
 * collapse screen up. All three used to be true of nothing at all: before
 * G6 `turnsOnFloor` paced reinforcements and nothing else.
 *
 * `setTurnsOnFloor` winds the clock forward so this is two steps instead of a
 * thousand. It is the only shortcut taken — the step itself, the world phase
 * it drives, the eject and the screen are the shipped path.
 *
 * Requires the game asset CDN (tilesets/sprites); skips itself when the
 * assets are unreachable, like the rest of the suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

const STEPS = [
    { key: 'ArrowRight', dx: 1, dy: 0 },
    { key: 'ArrowDown', dx: 0, dy: 1 },
    { key: 'ArrowLeft', dx: -1, dy: 0 },
    { key: 'ArrowUp', dx: 0, dy: -1 },
] as const;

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

async function playerPosition(page: Page): Promise<{ x: number; y: number }> {
    return page.evaluate(() => {
        const player = (window as any).__pmdTestApi.dungeonState().player;
        return { x: player.position.x, y: player.position.y };
    });
}

/**
 * Take one committed step in whichever direction is not a wall. Returns false
 * when the leader could not move at all — a bump costs no turn, so the floor
 * clock would not have advanced and the assertion after it would be a lie.
 */
async function stepOnce(page: Page): Promise<boolean> {
    for (const step of STEPS) {
        const before = await playerPosition(page);
        await page.keyboard.down(step.key);
        await page.waitForTimeout(600);
        await page.keyboard.up(step.key);
        await page.waitForTimeout(600);
        const after = await playerPosition(page);
        if (after.x !== before.x || after.y !== before.y) return true;
        // The run may have ended under that step (that IS the assertion in
        // the second half) — stop rather than keep pressing into a dead engine
        const active = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().dungeonActive,
        );
        if (!active) return true;
    }
    return false;
}

test.describe('the floor turn limit and the wind (doc 30 §1.3)', () => {
    test('the last warning reaches the HUD, and the limit turn collapses the run', async ({
        page,
    }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));

        // Main menu → hub → Tiny Woods, same path as trap-step.spec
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
                const state = (window as any).__pmdTestApi.dungeonState();
                return state.dungeonActive && state.player !== null;
            },
            { timeout: 60_000 },
        );

        // A regular dungeon floor runs the shipped limit
        const clock = await page.evaluate(() => (window as any).__pmdTestApi.floorClock());
        expect(clock, 'no floor clock on a live run').not.toBeNull();
        expect(clock.limit).toBeGreaterThan(0);

        // ── the last warning: 50 turns out ──
        await page.evaluate(
            limit => (window as any).__pmdTestApi.setTurnsOnFloor(limit - 51),
            clock.limit,
        );
        expect(await stepOnce(page), 'leader could not take a step').toBe(true);

        // The banner is the half the message log cannot stand in for
        const banner = page.locator('app-dungeon-floor-banner [role="status"]');
        await expect(banner).toBeVisible();
        await expect(banner).toHaveText(/windy/i);

        const warned: string[] = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().messages,
        );
        expect(
            warned.some(m => /windy/i.test(m)),
            `no wind warning in the log: ${warned.join(' | ')}`,
        ).toBe(true);

        // The run is still very much live — a warning is a warning
        expect(
            await page.evaluate(() => (window as any).__pmdTestApi.dungeonState().dungeonActive),
        ).toBe(true);

        // ── the limit turn ──
        await page.evaluate(
            limit => (window as any).__pmdTestApi.setTurnsOnFloor(limit - 1),
            clock.limit,
        );
        expect(await stepOnce(page), 'leader could not take the limit step').toBe(true);

        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().endReason === 'defeat',
            { timeout: 15_000 },
        );

        const state = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState());
        expect(state.dungeonActive).toBe(false);
        expect(
            (state.messages as string[]).some(m => /blew you out/i.test(m)),
            `no eject line in the log: ${(state.messages as string[]).join(' | ')}`,
        ).toBe(true);

        // The collapse screen, not a new one: this is the same defeat overlay
        // a leader faint puts up (doc 30 §1.3 — no second ending)
        await expect(page.getByText(/you were defeated/i)).toBeVisible({ timeout: 15_000 });
    });
});
