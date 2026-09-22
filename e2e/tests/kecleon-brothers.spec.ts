import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { requirePlayerPos, waitForPlayerControl, walkRoute, walkTo } from '../helpers/walk';
import { APP_URL } from '../helpers/app-url';

/**
 * Two Kecleons behind one counter, and Chansey back by the gate (doc 32 §3,
 * owner playtest 2026-09-15).
 *
 * The owner's two corrections to the district split are both MOVES, and both
 * of them are the kind of change every offline assertion passes and a player
 * still cannot use:
 *
 * 1. The TM counter is back beside the shop, 24px away on the same painted
 *    carpet. `hub-station-reach.spec.ts` proves the alcove in front of that
 *    carpet splits between them — but nearest-wins is resolved every frame
 *    from the WALKER's position, and the ticket's bar is the right brother
 *    "from the tile in front of each", verified by walking and not by radius
 *    maths. So this presses arrow keys.
 * 2. Chansey's register is back at (773,260) on the east road. Walking 480px
 *    to it is the only thing that can show the counter is on ground the
 *    player can reach from the square's spawn — `openHubStation('team')`
 *    opened her dialog perfectly for the whole time she was on another map.
 *
 * The two brothers are the reason the walk is aimed at WALLS rather than at
 * points. A key press cannot place the walker more precisely than ~32px on a
 * loaded box (`INPUT_STEP_PX`), and each brother owns ~12px of frontage — so
 * a probe that walked "to the tile in front of the TM counter" would be
 * asserting on a number the input layer cannot deliver. What it CAN deliver
 * is a wall: the alcove is 24px wide, the walker parks against each side of
 * it, and which brother is nearest from there is decided by the collider
 * geometry rather than by how loaded the box is.
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Walk-up interaction radius — `BALANCE.walkUpPromptRadiusPx`. */
const STATION_RADIUS = 56;

/**
 * The alcove in front of the north-west stall, from `hub-obstacles.json`: a
 * 16px body can stand at sprite x 280…303 and nowhere either side of that,
 * from the counter down to the road at y 296. The walk aims for its middle
 * and then leans on each wall in turn.
 */
const ALCOVE = { x: 293, y: 272 };

/** The east–west road along the square's south side, clear from x 280 to 800. */
const ROAD_Y = 300;

/**
 * Where the register is approached from: the counter Chansey stands behind is
 * a collider whose bottom edge is y 288 once W1 traced the square's hitboxes
 * off the painting, so the walkable ground in front of her starts there — 28px
 * from the anchor, well inside the radius.
 */
const REGISTER_FRONT = { x: 773, y: 288 };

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

/** The square's live station points and the prompt it resolved this frame. */
function hubStations(page: Page): Promise<{
    stations: { key: string; x: number; y: number }[];
    prompt: string | null;
    promptReady: boolean;
}> {
    return page.evaluate(() => (window as any).__pmdTestApi.hubStations());
}

/**
 * Lean on a wall until the walker stops moving, and return where it parked.
 *
 * Deliberately NOT `walkTo`: this leg has no target point, it has a direction
 * and a collider, and `walkTo` calls a leg that stops moving "stalled" —
 * which is precisely the success condition here. An overlong hold cannot
 * overshoot a wall, so the bound is generous and the early exit is only an
 * optimisation.
 *
 * `MIN_BURSTS` is the part that had to be learned (this spec's first CI-profile
 * run): a burst issued in the frame a dialog finishes closing can land before
 * the scene is taking presses, and a walker that has not set off yet is
 * indistinguishable from one already against the wall. So "came to rest" is
 * only believed after the walker has been commanded far enough to have crossed
 * the whole 24px alcove several times over.
 */
const MIN_BURSTS = 4;
const MAX_BURSTS = 12;

async function leanInto(
    page: Page,
    key: string,
    label: string,
): Promise<{ x: number; y: number }> {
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

test.describe('the square after the owner corrections (doc 32 §3)', () => {
    test('each Kecleon answers from his own side of the stall', async ({ page }) => {
        // The square's painting and the leader's sheet off the CDN, on a
        // runner that renders in software. Every walk below is bounded and
        // fails inside 20s with its trail (`helpers/walk.ts`), so what is left
        // to wait for is staging.
        test.setTimeout(150_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        // Act 1's opening beat owns the input on hub entry, and a probe
        // pressing into a cutscene stands still exactly like one pressing into
        // a wall (the pit spec, #606).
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

        const { stations } = await hubStations(page);
        const shop = stations.find(s => s.key === 'shop');
        const tms = stations.find(s => s.key === 'tmshop');
        expect(shop, 'the square has no shop station').toBeDefined();
        expect(tms, 'the TM counter is not in the square').toBeDefined();
        // Side by side on one counter, the way the owner asked — and the
        // reason the rest of this test is about walls rather than points.
        expect(Math.abs(tms!.x - shop!.x), 'brothers 20–24px apart').toBeGreaterThanOrEqual(20);
        expect(Math.abs(tms!.x - shop!.x), 'brothers 20–24px apart').toBeLessThanOrEqual(24);
        expect(tms!.y).toBe(shop!.y);

        // ── into the alcove ────────────────────────────────────────────────
        // The spawn is 30px east and 28px south of it, so this is one short
        // leg, and the mouth is the only way in.
        await walkTo(page, ALCOVE, 'the Kecleon stall alcove', 24);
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
        const kecleon = page.getByRole('dialog', { name: 'Kecleon Shop' });
        await expect(kecleon).toBeVisible({ timeout: 20_000 });
        await kecleon.getByRole('button', { name: 'Leave' }).click();
        await expect(kecleon).toHaveCount(0);
        await waitForPlayerControl(page, 30_000);

        // ── and the east wall is the purple one's ──────────────────────────
        // This is the assertion the whole ticket turns on: 24px of carpet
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
        await tmShop.getByRole('button', { name: 'Leave' }).click();
        await expect(tmShop).toHaveCount(0);
    });

    test('the Team Register is back on the east road, and walkable to', async ({ page }) => {
        test.setTimeout(150_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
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

        const { stations } = await hubStations(page);
        const team = stations.find(s => s.key === 'team');
        expect(team, 'the register is not in the square').toBeDefined();
        expect(team!.x).toBe(773);
        expect(team!.y).toBe(260);

        const start = await requirePlayerPos(page, 'the register');
        // The bug class is a station nobody can get to, so the walk has to
        // start a real distance away — the spawn is 480px west of her.
        expect(Math.hypot(start.x - team!.x, start.y - team!.y)).toBeGreaterThan(400);
        expect((await hubStations(page)).prompt).not.toBe('team');

        // Down onto the road that runs along the square's south side, east
        // along it, then up to the counter. Legs rather than one call so a
        // failure names the stretch that broke.
        const at = await walkRoute(page, [
            { point: { x: 300, y: ROAD_Y }, label: 'down to the south road', tolerance: 24 },
            { point: { x: 520, y: ROAD_Y }, label: 'east past the crossroads', tolerance: 32 },
            { point: { x: 740, y: ROAD_Y }, label: 'east to the register', tolerance: 32 },
            { point: REGISTER_FRONT, label: 'up to Chansey’s counter', tolerance: 24 },
        ]);
        expect(Math.hypot(at.x - team!.x, at.y - team!.y)).toBeLessThan(STATION_RADIUS);
        await expect
            .poll(async () => (await hubStations(page)).prompt, { timeout: 20_000 })
            .toBe('team');

        // …and the walk-up opens the register itself, by the key a player
        // presses. Same dialog the guild tree-hut door opened while she was
        // on the Guild Grounds — doc 32 §3's corrections are moves.
        await page.keyboard.press('KeyE');
        await expect(page.getByRole('dialog', { name: 'Team & Guild Register' })).toBeVisible({
            timeout: 20_000,
        });
    });
});
