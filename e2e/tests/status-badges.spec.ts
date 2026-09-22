import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Status badges e2e (design doc 30 §3.1, ticket A2).
 *
 * The unit specs prove the row's order, stacking, fade and reduced-motion
 * behaviour against a fake scene, and that every key the game asks for is
 * really in the shipped manifest. What none of them can prove is the part
 * the ticket is actually about: that a status landing in a REAL dungeon puts
 * a real `icon/` sprite over the leader's head, from a real atlas, playing
 * on a real Phaser clock. That needs the CDN and a running scene.
 *
 * The F3 gallery (A4) is the eventual visual check; until it lands, this is
 * it. It applies sleep through the real `StatusEngine` and then reads the
 * display list — `sceneSprites` reports alpha, visibility and whether an
 * animation with frames is playing, so "a sprite exists" cannot pass for
 * "the player saw it".
 *
 * The HUD half is checked here too, because it is the same key: the chip's
 * <img> must point at the same `icon/` strip the badge plays, and the chip's
 * NAME must still be text (WCAG 1.4.1 / 4.1.2 — never icon-only).
 *
 * Requires the asset CDN (the atlas), and skips itself when it is
 * unreachable, like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface SpriteSnap {
    texture?: string;
    frame?: string;
    visible?: boolean;
    alpha?: number;
    depth?: number;
    animPlaying?: boolean;
    animKey?: string;
    animFrames?: number;
}

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('icon/Sleep.None.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

/** Every live sprite drawn from an `icon/` strip. */
async function badgeSprites(page: Page): Promise<SpriteSnap[]> {
    return page.evaluate(() => (window as any).__pmdTestApi.sceneSprites('sheet:icon:'));
}

test.describe('status badges (doc 30 §3.1)', () => {
    test('sleep puts a playing icon badge over the leader and a chip in the HUD', async ({
        page,
    }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites + atlas)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Charmander leader (not sleep-immune), quiz skipped — same path into
        // Tiny Woods as dungeon-run.spec / status.spec.
        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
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

        // Nothing above the head before anything is wrong with us.
        expect(await badgeSprites(page)).toEqual([]);

        // Act: apply sleep through the real StatusEngine (doc 07) — the same
        // call path a Sleep Seed or a Spore takes.
        expect(
            await page.evaluate(() =>
                (window as any).__pmdTestApi.applyStatusToPlayer('sleep'),
            ),
        ).toBe(true);

        // The atlas is fetched on demand, so the badge arrives a beat later.
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.sceneSprites('sheet:icon:Sleep').length > 0,
            { timeout: 30_000 },
        );

        const [badge] = await badgeSprites(page);
        expect(badge.texture).toBe('sheet:icon:Sleep.None');
        // Visible, not a zero-alpha ghost or an off-list leftover.
        expect(badge.visible).toBe(true);
        expect(badge.alpha).toBeGreaterThan(0);
        // Playing a real animation with real frames in it — the application
        // flash first, then the row's idle loop.
        expect(badge.animPlaying).toBe(true);
        expect(badge.animKey).toContain('sheet:icon:Sleep.None:down@');
        expect(badge.animFrames ?? 0).toBeGreaterThan(1);

        // The HUD chip draws frame 0 of the SAME strip, and still names the
        // status in text beside it.
        const chip = page.locator('app-dungeon-status-panel .status-badge', {
            hasText: 'Sleep',
        });
        await expect(chip).toBeVisible();
        await expect(chip.locator('.status-icon img')).toHaveAttribute(
            'src',
            /\/icon\/Sleep\.None\.png$/,
        );
        // Decoration next to a label, never the label itself.
        await expect(chip.locator('.status-icon img')).toHaveAttribute('alt', '');

        // One status, one badge — the row is not accumulating a sprite per
        // engine call (`updateStatusIndicator` fires on every tick).
        expect((await badgeSprites(page)).length).toBe(1);
    });
});
