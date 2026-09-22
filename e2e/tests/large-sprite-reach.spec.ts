import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { requirePlayerPos, waitForPlayerControl, walkTo } from '../helpers/walk';
import { APP_URL } from '../helpers/app-url';

/**
 * A LARGE Pokémon can walk up to Kecleon (fleet/job-1029).
 *
 * The report: "Articuno and similar cannot interact with Kecleon's shop, and
 * some areas of the hub have invisible collision." One cause for both —
 * `HubWorldPlayer` pinned its 16×16 Arcade body to `setOffset(8,16)`, which
 * Arcade reads in TEXTURE space against the frame's display origin. Correct
 * on a 32×32 frame; on Articuno's 88×88 Walk frame it put the body 28px left
 * of the sprite and 20px above its feet, so the ground the player could stand
 * on and the point the walk-up prompt measures from were most of a tile
 * apart, and the displaced box met scenery the sprite was clear of.
 *
 * `hub-station-reach.spec.ts` proves the geometry offline for every frame
 * size in the roster, including that the OLD body could not even spawn an
 * 88px walker outside the square's scenery. What only a browser can show is
 * the rest of the chain — that Phaser really does re-derive the body from the
 * frame it is showing, that the atlas landing and the walk animation do not
 * knock it loose, and that the prompt an 88px leader sees at the counter is
 * the counter's. So this walks there as Articuno and reads both.
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like the rest of the canvas suite. Modelled on `kecleon-brothers.spec.ts`,
 * whose header explains why the last leg leans on a WALL rather than aiming
 * at a point.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Walk-up interaction radius — `BALANCE.walkUpPromptRadiusPx`. */
const STATION_RADIUS = 56;

/** The alcove in front of the north-west stall (`hub-obstacles.json`). */
const ALCOVE = { x: 293, y: 272 };

/**
 * The frame this test needs to be looking at to mean anything.
 *
 * Articuno's Walk frame is 88×88 (`sprite-frame-sizes.json`, measured off the
 * CDN). Anything at or above this is big enough that the old body would have
 * been at least 24px adrift, so a run that somehow ended up on a 32px sprite
 * fails here rather than passing for the wrong reason.
 */
const BIG_FRAME_PX = 64;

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

function hubStations(page: Page): Promise<{
    stations: { key: string; x: number; y: number }[];
    prompt: string | null;
    promptReady: boolean;
}> {
    return page.evaluate(() => (window as any).__pmdTestApi.hubStations());
}

function walkerBody(page: Page): Promise<{
    sprite: { x: number; y: number };
    frame: { w: number; h: number; originX: number; originY: number };
    body: { x: number; y: number; w: number; h: number; offset: { x: number; y: number } };
    bodyOffsetPx: number;
    feetDy: number;
} | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.walkerBody());
}

/** Lean on a wall until the walker stops moving — see `kecleon-brothers`. */
const MIN_BURSTS = 4;
const MAX_BURSTS = 12;

async function leanInto(page: Page, key: string, label: string): Promise<{ x: number; y: number }> {
    const from = await requirePlayerPos(page, label);
    const trail: string[] = [];
    let at = from;
    for (let burst = 0; burst < MAX_BURSTS; burst++) {
        await page.keyboard.down(key);
        try {
            await page.waitForTimeout(220);
        } finally {
            await page.keyboard.up(key);
        }
        await page.waitForTimeout(80);
        const next = await requirePlayerPos(page, label);
        trail.push(`(${next.x},${next.y})`);
        const moved = Math.hypot(next.x - at.x, next.y - at.y);
        at = next;
        if (burst + 1 >= MIN_BURSTS && moved < 1) return at;
    }
    if (Math.hypot(at.x - from.x, at.y - from.y) < 1) {
        throw new Error(
            `${label}: holding ${key} moved the walker nowhere at all — ` +
                `trail ${trail.join(' → ')}`,
        );
    }
    return at;
}

test.describe('a large leader in the square (fleet/job-1029)', () => {
    test('Articuno walks up to Kecleon and his body stays under his feet', async ({ page }) => {
        test.setTimeout(150_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // The biggest thing that can lead a team, rather than a starter: the
        // whole point is the frame size.
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Articuno'));
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 60_000 },
        );
        await page.waitForFunction(
            () =>
                !!(window as any).__pmdTestApi.playerPos() &&
                !!(window as any).__pmdTestApi.hubStations(),
            { timeout: 60_000 },
        );
        await expect
            .poll(async () => (await hubStations(page)).promptReady, {
                message: 'the square never built its walk-up prompt',
                timeout: 30_000,
            })
            .toBe(true);
        await waitForPlayerControl(page, 30_000);

        // ── the body, before anybody walks anywhere ────────────────────────
        // The atlas arrives after the body is created, so this is also the
        // assertion that the re-fit happens at all: at creation the sprite is
        // still on Phaser's 32px `__MISSING` frame.
        await expect
            .poll(async () => (await walkerBody(page))?.frame.w ?? 0, {
                message: 'the leader never loaded a real frame',
                timeout: 30_000,
            })
            .toBeGreaterThanOrEqual(BIG_FRAME_PX);
        const resting = (await walkerBody(page))!;
        expect(
            Math.abs(resting.bodyOffsetPx),
            `the ${resting.frame.w}×${resting.frame.h} walker's body is ` +
                `${resting.bodyOffsetPx}px off its own sprite`,
        ).toBeLessThanOrEqual(1);
        expect(resting.feetDy, 'the feet box hangs below the sprite, not above it').toBe(8);
        expect([resting.body.w, resting.body.h]).toEqual([16, 16]);
        // Derived, not typed: the offset tracks the frame's own origin.
        expect(resting.body.offset.x).toBe(resting.frame.originX - 8);
        expect(resting.body.offset.y).toBe(resting.frame.originY);

        // ── the walk ───────────────────────────────────────────────────────
        const { stations } = await hubStations(page);
        const shop = stations.find(s => s.key === 'shop');
        expect(shop, 'the square has no shop station').toBeDefined();

        await walkTo(page, ALCOVE, 'the Kecleon stall alcove', 24);
        const west = await leanInto(page, 'ArrowLeft', 'the stall alcove west wall');
        expect(
            Math.hypot(west.x - shop!.x, west.y - shop!.y),
            `parked at (${west.x},${west.y}), Kecleon is at (${shop!.x},${shop!.y})`,
        ).toBeLessThan(STATION_RADIUS);
        await expect
            .poll(async () => (await hubStations(page)).prompt, {
                message: 'no walk-up prompt at the counter for an 88px leader',
                timeout: 10_000,
            })
            .toBe('shop');

        // …and the body is still under the sprite after a walk's worth of
        // animation frames, which is what the per-preupdate re-fit is for.
        const walked = (await walkerBody(page))!;
        expect(Math.abs(walked.bodyOffsetPx)).toBeLessThanOrEqual(1);
        expect(walked.feetDy).toBe(8);

        // The shop really opens for him — the ticket's own sentence.
        await page.keyboard.press('e');
        await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 });
    });
});
