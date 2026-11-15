import { test, expect } from '../helpers/fixtures';
import type { Locator, Page } from '@playwright/test';
import { enterNorth } from '../helpers/boot';
import { playerPos, requirePlayerPos, waitForPlayerControl } from '../helpers/walk';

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
 * - a service runs on the real clock to `ended` (the crew bot feeding the
 *   last table, since a day now closes on an empty room), the results dialog closes
 *   it, and the chef's table opens the lobby with **Solo** on it;
 * - **Solo** (§12) deals a run whose day card holds the runner until a real
 *   key dismisses it, a real Escape through Phaser's listener opens the solo
 *   pause, and its *Leave* lands the walker on the grounds at
 *   `restaurant-door`, outside the café's own walk-up prompt (the
 *   `stadium-exit` precedent: a landing inside the prompt is a held key away
 *   from walking straight back in).
 *
 * Two services, and neither is waited out twice. The first is Spinda's
 * TUTORIAL shift, and that is not a shortcut: a fresh save is always offered
 * the tutorial first (both walk-ups are Spinda asking for a hand until it is
 * worked, §5.3), so it is the one path every player takes, and it is the
 * only service that fits a test. It runs SHORTENED here, to
 * `TUTORIAL_SECONDS` (`__pmdTestApi.restaurantTutorialSeconds`, 2026-10-18):
 * the same machine on the same clock, but CI run 39088928612 spent 102s on
 * this test, most of it waiting out the full minute after the one press
 * that matters. Ten seconds of it are still `service`, so a customer can
 * come in before last orders. The Solo run's day is
 * four minutes of wall clock (the speed assist only slows it), so it is
 * never served: the pause's *Leave* is what a player presses mid-day, and
 * it leaves through the same `departTo` the door does — the door's own walk
 * is `station-reach.ts`'s, not a browser's.
 *
 * Nothing here moves on a timer: the chef is walked by `mv` intents and
 * judged by the machine's own tick (`chefStopped`); the service is waited
 * for by its phase. `test.slow()` because the shift is still forty seconds
 * of the machine's clock after a three-second countdown, and the machine
 * cannot be hurried: its runner reads `performance.now()`, as the game's
 * does, and on a slow runner it drops time rather than catch up.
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
    run: { day: number } | null;
    chefs: ChefView[];
}

/**
 * Spinda's shift for this test: thirty seconds of last orders
 * (`BALANCE.restaurant.lastOrdersSeconds`) after ten of service.
 */
const TUTORIAL_SECONDS = 40;
/** Machine units per cell (`BALANCE.restaurant.cellUnits`). */
const U = 256;
/** The Open Kitchen's apple crate: row 1, column 1 (`blueprints/open.json`, the tutorial's room and menu). */
const APPLE_CRATE = { col: 1, row: 1 };
/** Wire directions (`KitchenDir`): 1 up, 7 left, 0 stop. */
const UP = 1;
const LEFT = 7;
/** `restaurant-door` on `north.json` — where leaving the café lands. */
const CAFE_DOOR = { x: 800, y: 180 };
/** The café's own station anchor (`restaurant` on `north.json`) and `BALANCE.walkUpPromptRadiusPx`. */
const CAFE = { x: 800, y: 122 };
const PROMPT_RADIUS = 56;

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
    test('walk in, work the shift with a real E at a crate, then Solo, the pause, and Leave onto the grounds', async ({ game }) => {
        test.slow(); // A forty-second service on the machine's real clock — see the header.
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
        expect((await cafe(page))?.phase).toBe('lobby');
        // Walking in is the title card (§16.5), and a player looks around first.
        // The card owns input from the moment it opens, which can be before the
        // walker's first free frame (the records read that opens it raced the
        // scene's first frames at four workers), so the walker's control is
        // asserted once the card is closed, not before it opens.
        const title = page.locator('app-restaurant-title');
        await click(title.getByRole('button', { name: 'Look around', exact: true }));
        await expect(title).toBeHidden();
        await waitForPlayerControl(page, 30_000);

        // ── Spinda's shift ──
        expect(await page.evaluate(
            (seconds: number) => (window as any).__pmdTestApi.restaurantTutorialSeconds(seconds),
            TUTORIAL_SECONDS,
        )).toBe(true);
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('chef-table');
        });
        await readStory(page);
        await click(page.getByRole('button', { name: "Let's cook" }));
        // The doors are open: serving, or already on last orders on a slow box.
        await expect.poll(async () => (await cafe(page))?.phase, { timeout: 30_000 }).toMatch(/^(service|lastOrders)$/);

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

        // The doors close on the machine's clock, and the day closes once the
        // room is empty (owner playtest 2026-11-15). The shift runs relaxed
        // patience, so a customer nobody feeds would hold it open for the
        // whole `closingMaxSeconds` cap: the crew bot cooks for whoever came
        // in. The seam above was the subject; it is off again once the day is.
        // The bound covers the shift, the whole cap and the walk out even if
        // the bot leaves a table unfed: 40 s + 90 s + a margin.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.restaurantBot(true))).toBe(true);
        await expect.poll(async () => (await cafe(page))?.phase, { timeout: 180_000, intervals: [500] }).toBe('ended');
        expect(await page.evaluate(() => (window as any).__pmdTestApi.restaurantBot(false))).toBe(true);
        await click(page.getByRole('button', { name: 'Thanks, Spinda!' }));
        await readStory(page);
        await waitForPlayerControl(page, 30_000);

        // ── Solo (§12): the kitchen is open now, and the chef's table is the lobby ──
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('chef-table');
        });
        const lobby = page.locator('app-restaurant-lobby-dialog');
        await click(lobby.getByRole('button', { name: 'Solo', exact: true }));
        await expect(lobby).toBeHidden();

        // Day 1's card holds a solo runner until the player has read it: the
        // machine stands at its first tick while the card is up.
        const card = page.locator('app-restaurant-day-card');
        await expect(card).toBeVisible();
        const held = (await cafe(page))!;
        expect(held.run?.day).toBe(1);
        expect(held.phase).toBe('countdown');
        // Any key starts the day — after the card's own grace, so press until it goes.
        await expect(async () => {
            if (await card.isVisible()) await page.keyboard.press('Space');
            await expect(card).toBeHidden({ timeout: 1500 });
        }).toPass({ timeout: 15_000 });
        await expect
            .poll(async () => (await cafe(page))!.tick, { message: 'the day card let go and the day never started' })
            .toBeGreaterThan(held.tick);

        // A real Escape, through Phaser's listener, is the solo pause (the
        // scene ignores the Escape that closed a dialog, so press until it opens).
        const pause = page.locator('app-restaurant-pause');
        await expect(async () => {
            if (await pause.isVisible()) return;
            // JustDown is sampled by the scene frame. A zero-duration press
            // can release (and clear it) before Phaser samples the key.
            await page.keyboard.down('Escape');
            try {
                await expect(pause).toBeVisible({ timeout: 1500 });
            } finally {
                await page.keyboard.up('Escape');
            }
        }).toPass({ timeout: 15_000 });
        // Paused is a runner flag: no tick passes while the menu is up.
        const paused = (await cafe(page))!.tick;
        await expect(pause.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
        expect((await cafe(page))!.tick).toBe(paused);

        // ── out, from the pause: Leave, and yes (day 1 has no checkpoint to keep) ──
        await click(pause.getByRole('button', { name: 'Leave', exact: true }));
        const ask = page.getByRole('alertdialog', { name: 'Leave the café?' });
        await click(ask.getByRole('button', { name: 'Leave', exact: true }));
        await waitForScene(page, 'DistrictNorthScene');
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
