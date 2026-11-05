import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { leanInto, nextFrame, waitForPlayerControl } from '../helpers/walk';
import { ALCOVE_APPROACH, enterStallAlcove } from '../helpers/stall-alcove';
import { closeDialog } from '../helpers/close-dialog';

/**
 * Two Kecleons behind one counter, and Chansey back by the gate (doc 32 §3,
 * owner playtest 2026-09-15).
 *
 * The owner's two corrections to the district split are both MOVES, and both
 * of them are the kind of change every offline assertion passes and a player
 * still cannot use:
 *
 * 1. The TM counter is back beside the shop, on the same painted carpet
 *    (16px away on square v5, every player's square since 2026-10-23). `hub-station-reach.spec.ts` proves the alcove in front of that
 *    carpet splits between them — but nearest-wins is resolved every frame
 *    from the WALKER's position, and the ticket's bar is the right brother
 *    "from the tile in front of each", verified by walking and not by radius
 *    maths. So this presses arrow keys.
 * 2. Chansey's register is back on the east road, at (784,262) on v5's
 *    contract. That walk was a second test here until 2026-11-05; the route
 *    from the square's spawn, the counter edge a lean stops on and the
 *    prompt there are `square-v5-reach.spec.ts` ("offers every station
 *    somewhere a player can stand", `counter-team`) against the collider
 *    fixture, and the register's dialog is `hub.spec.ts`'s team test.
 *
 * The two brothers are the reason the walk is aimed at WALLS rather than at
 * points. A key press cannot place the walker more precisely than ~32px on a
 * loaded box (`INPUT_STEP_PX`), and each brother owns ~12px of frontage — so
 * a probe that walked "to the tile in front of the TM counter" would be
 * asserting on a number the input layer cannot deliver. What it CAN deliver
 * is a wall: the alcove is 40px wide on v5, the walker parks against each side of
 * it, and which brother is nearest from there is decided by the collider
 * geometry rather than by how loaded the box is. The way IN is walls as
 * well, for the same reason (`helpers/stall-alcove.ts`).
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Walk-up interaction radius — `BALANCE.walkUpPromptRadiusPx`. */
const STATION_RADIUS = 56;

/**
 * The leader's frame this file needs to mean anything for a LARGE walker:
 * Articuno's Walk frame is 88×88 (`sprite-frame-sizes.json`). At or above
 * this, the old fixed body offset would have been at least 24px adrift.
 */
const BIG_FRAME_PX = 64;

/** The walker's sprite, frame and Arcade body together (`__pmdTestApi.walkerBody`). */
function walkerBody(page: Page): Promise<{
    frame: { w: number; h: number; originX: number; originY: number };
    body: { w: number; h: number; offset: { x: number; y: number } };
    bodyOffsetPx: number;
    feetDy: number;
} | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.walkerBody());
}

/** The square's live station points and the prompt it resolved this frame. */
function hubStations(page: Page): Promise<{
    stations: { key: string; x: number; y: number }[];
    prompt: string | null;
    promptReady: boolean;
}> {
    return page.evaluate(() => (window as any).__pmdTestApi.hubStations());
}

/*
 * Serial, over the ONE page this worker booted.
 *
 * `fullyParallel` would otherwise be free to spread these tests across
 * workers, and each worker that takes one pays a full Phaser boot for it —
 * which is the cost `helpers/fixtures.ts` exists to stop paying. Serial keeps
 * the file on one boot, and `resetGame` between tests is what makes that safe.
 */
test.describe.configure({ mode: 'serial' });

test.describe('the square after the owner corrections (doc 32 §3)', () => {
    // Led by the biggest thing that can lead a team (fleet/job-1029): this
    // was `large-sprite-reach.spec.ts`'s own walk to Kecleon until
    // 2026-11-05. `HubWorldPlayer` used to pin its 16×16 Arcade body with a
    // fixed `setOffset(8,16)`, right on a 32px frame and 28px adrift on
    // Articuno's 88px one, so a large leader could not reach the counter.
    // `hub-station-reach.spec.ts` holds the geometry for every frame size;
    // what only a browser shows is Phaser re-deriving the real body from the
    // frame it draws, through the atlas landing and a walk's animation. The
    // warm reset stamps the starter.
    test.use({ resetOptions: { starter: { nature: 'Docile', species: 'Articuno' } } });

    test('each Kecleon answers from his own side of the stall, for a large leader too', async ({ game }) => {
        // The square's painting and the leader's sheet off the CDN, on a
        // runner that renders in software — and still inside the suite's 90s
        // default, because every walk below is bounded and fails inside 20s
        // with its trail (`helpers/walk.ts`). What is left to wait for is
        // staging.
        const { page } = game;
        await game.skipWithoutAssets();

        // Act 1's opening beat owns the input on hub entry, and a probe
        // pressing into a cutscene stands still exactly like one pressing into
        // a wall (the pit spec, #606).
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
        await page.waitForFunction(
            () =>
                !!(window as any).__pmdTestApi.playerPos() &&
                !!(window as any).__pmdTestApi.hubStations(),
            { timeout: 60_000 },
        );
        // The `[E]` layer itself: `createStations` awaits a CDN sprite per
        // keeper and only then builds the prompt text object, so for the first
        // seconds EVERY station reads as "no prompt" (#102).
        await expect
            .poll(async () => (await hubStations(page)).promptReady, {
                message: 'the square never built its walk-up prompt',
                timeout: 30_000,
            })
            .toBe(true);
        await waitForPlayerControl(page, 30_000);

        // ── the large leader's body, before anybody walks ──────────────────
        // The atlas arrives after the body is created, so this is also the
        // assertion that the re-fit happens at all: at creation the sprite is
        // still on Phaser's 32px `__MISSING` frame. The body follows at the
        // next PRE-update step, not in the same instant, so it is polled.
        await expect
            .poll(async () => (await walkerBody(page))?.frame.w ?? 0, {
                message: 'the leader never loaded a real frame',
                timeout: 30_000,
            })
            .toBeGreaterThanOrEqual(BIG_FRAME_PX);
        await expect
            .poll(
                async () => {
                    const b = await walkerBody(page);
                    return b ? b.body.offset.x - (b.frame.originX - 8) : null;
                },
                { message: 'the body was never re-fit to the loaded frame', timeout: 10_000 },
            )
            .toBe(0);
        const resting = (await walkerBody(page))!;
        expect(
            Math.abs(resting.bodyOffsetPx),
            `the ${resting.frame.w}×${resting.frame.h} walker's body is ${resting.bodyOffsetPx}px off its own sprite`,
        ).toBeLessThanOrEqual(1);
        expect(resting.feetDy, 'the feet box hangs below the sprite, not above it').toBe(8);
        expect([resting.body.w, resting.body.h]).toEqual([16, 16]);
        expect(resting.body.offset.y).toBe(resting.frame.originY);

        const { stations } = await hubStations(page);
        const shop = stations.find(s => s.key === 'shop');
        const tms = stations.find(s => s.key === 'tmshop');
        expect(shop, 'the square has no shop station').toBeDefined();
        expect(tms, 'the TM counter is not in the square').toBeDefined();
        // Side by side on one counter, the way the owner asked (16px apart on
        // v5's contract) — and the reason the rest of this test is about
        // walls rather than points.
        expect(tms!.x - shop!.x, 'brothers 16px apart, the TM brother east').toBe(16);
        expect(tms!.y).toBe(shop!.y);

        // ── into the alcove ────────────────────────────────────────────────
        // Stood on the road below the mouth (`placeWalker`: the walk there
        // from the spawn is `hub-station-reach.spec.ts`'s), then Up+Left
        // until the walls stop it — an alcove narrower than one key press on
        // a slow box is entered by its walls, not aimed at
        // (`helpers/stall-alcove.ts`).
        expect(await page.evaluate(
            (at: { x: number; y: number }) => (window as any).__pmdTestApi.placeWalker(at.x, at.y),
            ALCOVE_APPROACH,
        )).toBe(true);
        await nextFrame(page);
        await nextFrame(page);
        await enterStallAlcove(page);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe(
            'HubWorldScene',
        );

        // ── the west wall is the green brother's ───────────────────────────
        const split = (shop!.x + tms!.x) / 2;
        const west = await leanInto(page, 'ArrowLeft', 'the stall alcove west wall');
        // State what the WALK had to achieve separately from what the prompt
        // then says, so a lean that stopped short fails as a lean that stopped
        // short rather than as nearest-wins picking the wrong brother.
        expect(west.x, 'the walker reached the west half of the alcove').toBeLessThan(split);
        expect(Math.hypot(west.x - shop!.x, west.y - shop!.y)).toBeLessThan(STATION_RADIUS);
        await expect
            .poll(async () => (await hubStations(page)).prompt, { timeout: 20_000 })
            .toBe('shop');
        await page.keyboard.press('KeyE');
        // …and the body is still under the sprite after a walk's worth of
        // animation frames, which is what the per-preupdate re-fit is for.
        const walked = (await walkerBody(page))!;
        expect(Math.abs(walked.bodyOffsetPx), 'the body drifted off the sprite on the walk').toBeLessThanOrEqual(1);
        expect(walked.feetDy).toBe(8);
        const kecleon = page.getByRole('dialog', { name: 'Kecleon Shop' });
        await expect(kecleon).toBeVisible({ timeout: 20_000 });
        await closeDialog(kecleon);
        await expect(kecleon).toHaveCount(0);
        await waitForPlayerControl(page, 30_000);

        // ── and the east wall is the purple one's ──────────────────────────
        // This is the assertion the whole ticket turns on: 16px of carpet
        // between two keepers, and the prompt still changes hands when the
        // player crosses the middle of the street in front of them.
        const east = await leanInto(page, 'ArrowRight', 'the stall alcove east wall');
        expect(east.x, 'the walker actually crossed the alcove').toBeGreaterThan(split);
        expect(Math.hypot(east.x - tms!.x, east.y - tms!.y)).toBeLessThan(STATION_RADIUS);
        await expect
            .poll(async () => (await hubStations(page)).prompt, { timeout: 20_000 })
            .toBe('tmshop');
        await page.keyboard.press('KeyE');
        const tmShop = page.getByRole('dialog', { name: 'Kecleon TM Shop' });
        await expect(tmShop).toBeVisible({ timeout: 20_000 });
        await closeDialog(tmShop);
        await expect(tmShop).toHaveCount(0);
    });

});
