import { test, expect } from '../helpers/fixtures';
import type { Locator, Page } from '@playwright/test';
import { enterNorth } from '../helpers/boot';
import { playerPos, requirePlayerPos, waitForPlayerControl, walkIntoExit, walkRoute } from '../helpers/walk';

/**
 * Spinda's Café, door to door (doc 45 §8.4) — the café's ONE browser test.
 *
 * Everything the machine decides is a unit spec: the golden plays a whole
 * four-chef service (`kitchen-golden.spec.ts`), the sync spec three lossy
 * clients (`restaurant-sync.spec.ts`), `kitchen-input.spec.ts` every binding.
 * What only a browser has is the SEAM, so this asserts exactly that:
 *
 * - the Guild Grounds' door is a real scene transition into the café;
 * - a real `E` through Phaser's window listener becomes an `ia` the machine
 *   applies (one press, at a crate, and the chef is holding an apple);
 * - a service runs on the real clock to `ended`, the results dialog closes
 *   it, and the chef's table opens the lobby with **Solo** on it;
 * - the door out lands the walker on the grounds at `restaurant-door`,
 *   outside the café's own walk-up prompt (the `stadium-exit` precedent: a
 *   landing inside the prompt is a held key away from walking straight back
 *   in).
 *
 * The service is Spinda's TUTORIAL shift, not a lobby Solo, and that is not
 * a shortcut: a fresh save is always offered the tutorial first (both
 * walk-ups are Spinda asking for a hand until it is worked, §5.3), so it is
 * the one path every player takes, and at one minute it is the only service
 * that fits a test. A lobby service is four minutes of wall clock, and the
 * tutorial's results have no *Leave* — so the way out is the door, walked.
 *
 * Nothing here moves on a timer: the chef is walked by `mv` intents and
 * judged by the machine's own tick (`chefStopped`); the service is waited
 * for by its phase. `test.slow()` because the shift is sixty seconds of the
 * machine's clock after a three-second countdown, and the machine cannot be
 * hurried: its runner reads `performance.now()`, as the game's does.
 */

interface ChefView {
    x: number;
    y: number;
    held: number;
    face: number;
}

interface CafeView {
    phase: string;
    tick: number;
    chefs: ChefView[];
}

/** Machine units per cell (`BALANCE.restaurant.cellUnits`). */
const U = 256;
/** The Diner's apple crate: row 1, column 1 (`blueprints/diner.json`, the tutorial's menu). */
const APPLE_CRATE = { col: 1, row: 1 };
/** Wire directions (`KitchenDir`): 1 up, 7 left, 0 stop. */
const UP = 1;
const LEFT = 7;
/** `restaurant-door` on `north.json` — where leaving the café lands. */
const CAFE_DOOR = { x: 800, y: 180 };
/** The café's own station anchor (`restaurant` on `north.json`) and `BALANCE.walkUpPromptRadiusPx`. */
const CAFE = { x: 800, y: 122 };
const PROMPT_RADIUS = 56;
/**
 * The Diner's lobby floor, in world px (16 px cells): along row 2 to column
 * 13, down through the gap in the pass at row 5 to the aisle at row 8, whose
 * east end is the door.
 */
const TO_THE_DOOR = [
    { point: { x: 216, y: 40 }, label: 'the kitchen floor under the gap' },
    { point: { x: 216, y: 136 }, label: 'the aisle' },
];

const cafe = (page: Page): Promise<CafeView | null> =>
    page.evaluate(() => (window as any).__pmdTestApi.restaurantState());

async function waitForScene(page: Page, key: string): Promise<void> {
    await page.waitForFunction(
        (want: string) => (window as any).__pmdTestApi.currentScene() === want,
        key,
    );
}

/** Press Enter through a story box until it stays gone (the hub-cutscene idiom). */
async function readStory(page: Page): Promise<void> {
    const box = page.locator('app-story-text-dialog');
    await expect(box).toBeVisible();
    await expect(async () => {
        if (await box.isVisible()) await page.keyboard.press('Enter');
        await expect(box).toBeHidden({ timeout: 1500 });
    }).toPass({ timeout: 30_000 });
}

/**
 * Hold a direction until the machine stops the chef against a wall or a
 * station: the same position on two different ticks, which a moving chef
 * cannot produce. Then let go.
 */
async function walkChef(page: Page, d: number): Promise<ChefView> {
    const press = (dir: number, at: ChefView) =>
        page.evaluate(
            (i: object) => (window as any).__pmdTestApi.restaurantIntent(i),
            { kind: 'mv', d: dir, x: at.x, y: at.y },
        );
    const start = (await cafe(page))!.chefs[0];
    expect(await press(d, start)).toBe(true);
    let last = { tick: -1, x: NaN, y: NaN };
    await expect
        .poll(
            async () => {
                const view = (await cafe(page))!;
                const chef = view.chefs[0];
                const still = view.tick !== last.tick && chef.x === last.x && chef.y === last.y;
                last = { tick: view.tick, x: chef.x, y: chef.y };
                return still;
            },
            { message: `the chef never stopped walking in direction ${d}`, timeout: 20_000, intervals: [50] },
        )
        .toBe(true);
    const stopped = (await cafe(page))!.chefs[0];
    await press(0, stopped);
    return stopped;
}

async function click(button: Locator): Promise<void> {
    await expect(button).toBeVisible();
    await button.click();
}

test.describe.configure({ mode: 'serial' });
test.describe("Spinda's Café, door to door (doc 45 §8.4)", () => {
    test('walk in, work the shift with a real E at a crate, and walk out onto the grounds', async ({ game }) => {
        test.slow(); // A one-minute service on the machine's real clock — see the header.
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);

        // The door is open (the feature's beat); the kitchen is not (the
        // tutorial is unworked) — a fresh save's first visit.
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('square.restaurant'));
        await enterNorth(page);
        await waitForPlayerControl(page, 30_000);

        // ── in through the door ──
        // Not awaited: the handler resolves after the transition it starts.
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('restaurant');
        });
        await waitForScene(page, 'RestaurantScene');
        await requirePlayerPos(page, 'the café floor');
        await waitForPlayerControl(page, 30_000);
        expect((await cafe(page))?.phase).toBe('lobby');

        // ── Spinda's shift ──
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('chef-table');
        });
        await readStory(page);
        await click(page.getByRole('button', { name: "Let's cook" }));
        await expect.poll(async () => (await cafe(page))?.phase, { timeout: 30_000 }).toBe('service');

        // To the apple crate: left along the chef floor to the wall, then up
        // against the crate row — which leaves the chef FACING the crate.
        await walkChef(page, LEFT);
        const atCrate = await walkChef(page, UP);
        expect(Math.floor(atCrate.x / U), 'the chef stopped short of the crate column').toBe(APPLE_CRATE.col);
        expect(Math.floor(atCrate.y / U), 'the chef is not on the row below the crates').toBe(APPLE_CRATE.row + 1);
        expect(atCrate.face).toBe(UP);
        expect(atCrate.held).toBe(-1);

        // THE seam: a real key, through Phaser's window listener, to an `ia`.
        await page.keyboard.press('e');
        await expect
            .poll(async () => (await cafe(page))!.chefs[0].held, {
                message: 'E at the apple crate put nothing in the chef\'s hands',
                timeout: 10_000,
            })
            .toBeGreaterThanOrEqual(0);

        // The doors close on the machine's clock.
        await expect.poll(async () => (await cafe(page))?.phase, { timeout: 120_000, intervals: [500] }).toBe('ended');
        await click(page.getByRole('button', { name: 'Thanks, Spinda!' }));
        await readStory(page);
        await waitForPlayerControl(page, 30_000);

        // The kitchen is open now: the chef's table is the lobby, Solo and all.
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('chef-table');
        });
        const lobby = page.getByRole('dialog');
        await expect(lobby.getByRole('button', { name: 'Solo', exact: true })).toBeVisible();
        await click(lobby.getByRole('button', { name: 'Close', exact: true }));
        await expect(lobby).toBeHidden();
        await waitForPlayerControl(page, 30_000);

        // ── out of the door ──
        await walkRoute(page, TO_THE_DOOR);
        await walkIntoExit(page, 'ArrowRight', 'DistrictNorthScene');
        const out = await requirePlayerPos(page, 'the Guild Grounds');
        expect(
            Math.hypot(out.x - CAFE_DOOR.x, out.y - CAFE_DOOR.y),
            `landed at (${out.x},${out.y}), not by the café's door`,
        ).toBeLessThan(48);
        expect(
            Math.hypot(out.x - CAFE.x, out.y - CAFE.y),
            'landed inside the café door prompt, where a held press re-enters',
        ).toBeGreaterThanOrEqual(PROMPT_RADIUS);
        await waitForPlayerControl(page, 30_000);
        expect(await playerPos(page)).not.toBeNull();
        expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('DistrictNorthScene');
    });
});
