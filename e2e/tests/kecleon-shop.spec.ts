import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterDungeon } from '../helpers/boot';

/**
 * In-dungeon Kecleon shop e2e (doc 30 §1.3): stand a stall around the leader
 * on floor 1, walk onto a priced ware for real, walk off the carpet, and
 * check that the shopkeeper stops you — the pay-up sheet, and the bag still
 * holding something that is not yours.
 *
 * Driven through the keyboard: the hold and the checkout boundary both fire
 * from the tile handler on a COMMITTED step, so a synthetic move would skip
 * the part that carries the feature.
 *
 * Requires the game asset CDN (tilesets/sprites); skips itself when the
 * assets are unreachable, like the rest of the suite.
 *
 * ## No stopwatch, and no walking into walls to find out
 *
 * The first cut held each arrow down for 600ms, waited another 600ms, and
 * read "did the leader end up on the ware?" as the answer. Both halves are
 * the same wall-clock guess, and under `--workers=4` the honest answer is
 * often "not yet": the step had not committed when the position was read, so
 * a reachable ware was written off as blocked, the walk carried on toward the
 * next one from wherever it had actually got to, and the run ended with
 * "never managed to pick a ware up off the carpet" — passing alone and
 * failing in a suite, which is the shape of a contention bug, not a shop bug.
 *
 * So the route is asked of the engine's own `tileAt().walkableForLeader`
 * BEFORE anything is pressed, and every wait is on state: the leader's tile,
 * the turn phase, the shop ledger. A press that lands mid-round is dropped by
 * design (turn-pacing-probe's header), so a step the floor has already agreed
 * to is pressed again rather than failed.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Presses allowed for one step, since a press mid-round is dropped. */
const PRESS_ATTEMPTS = 6;

interface Tile {
    x: number;
    y: number;
}

/** One leg of a route: the key to press and the tile it must land on. */
interface Leg {
    key: string;
    tile: Tile;
}



async function playerPosition(page: Page): Promise<Tile> {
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

/**
 * An L-shaped route from where the leader stands to `to`, proved tile by tile
 * against the engine's own floor before a key is pressed.
 *
 * Both orders are tried (across then down, down then across) because a stall
 * is one room and either corner can be furniture. A tile with a foe on it is
 * excluded: an arrow into a foe is an attack, not a step, so that press would
 * never commit — which is exactly the confusion the 600ms sleep encoded.
 * Null when neither corner is open, and then the caller tries another ware.
 */
async function routeTo(page: Page, to: Tile): Promise<Leg[] | null> {
    return page.evaluate((target: Tile) => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        const from: Tile = state.player.position;
        const taken = new Set(state.enemies.map((e: Tile) => `${e.x},${e.y}`));
        const keyFor = (axis: 'x' | 'y', delta: number): string =>
            axis === 'x'
                ? delta > 0
                    ? 'ArrowRight'
                    : 'ArrowLeft'
                : delta > 0
                  ? 'ArrowDown'
                  : 'ArrowUp';
        for (const order of [
            ['x', 'y'],
            ['y', 'x'],
        ] as ('x' | 'y')[][]) {
            const legs: { key: string; tile: Tile }[] = [];
            let at: Tile = { x: from.x, y: from.y };
            let open = true;
            for (const axis of order) {
                while (open && at[axis] !== target[axis]) {
                    const delta = target[axis] > at[axis] ? 1 : -1;
                    const next: Tile = { x: at.x, y: at.y };
                    next[axis] += delta;
                    if (
                        taken.has(`${next.x},${next.y}`) ||
                        !api.tileAt(next.x, next.y)?.walkableForLeader
                    ) {
                        open = false;
                        break;
                    }
                    legs.push({ key: keyFor(axis, delta), tile: next });
                    at = next;
                }
                if (!open) break;
            }
            if (open) return legs;
        }
        return null;
    }, to);
}

/**
 * Walk the leader one tile onto `target`, waiting on the leader's TILE.
 *
 * The engine only takes input in the `player` phase, and a press that lands
 * while the last round is still resolving is dropped — so this presses again
 * rather than declaring the direction a wall.
 */
type Capture = (boundary: string, target?: Tile, detail?: unknown) => Promise<void>;

async function stepOnto(page: Page, key: string, target: Tile, capture: Capture): Promise<boolean> {
    for (let attempt = 0; attempt < PRESS_ATTEMPTS; attempt++) {
        const ready = await page
            .waitForFunction(
                () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
                undefined,
                { timeout: 10_000 },
            )
            .then(() => true)
            .catch(() => false);
        // The floor stopped offering the player a turn — a dialog owns the
        // input now, which is a state the caller asserts on, not a stall to
        // keep pressing at.
        if (!ready) {
            await capture('step-result', target, { key, attempt, arrived: false, ready });
            return false;
        }
        await capture('before-press', target, { key, attempt });
        await page.keyboard.press(key);
        await capture('after-press', target, { key, attempt });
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
        await capture('step-result', target, { key, attempt, arrived, ready });
        if (arrived) return true;
    }
    return false;
}

/** Walk a whole route, one committed step at a time. */
async function walkRoute(page: Page, legs: Leg[], capture: Capture): Promise<boolean> {
    for (const leg of legs) {
        if (!(await stepOnto(page, leg.key, leg.tile, capture))) return false;
    }
    return true;
}

test.describe('a Kecleon shop underfoot (doc 30 §1.3)', () => {
    test('picking a ware up holds it, and stepping off the carpet asks for payment', async ({ game }, testInfo) => {
        const { page } = game;
        const snapshots: unknown[] = [];
        const capture: Capture = async (boundary, target, detail) => {
            if (snapshots.length >= 128) snapshots.shift();
            try {
                const snapshot = await page.evaluate(target => {
                    const api = (window as any).__pmdTestApi;
                    const visible = (element: Element) => element.getClientRects().length > 0;
                    const focus = document.activeElement;
                    return {
                        diagnostics: api.shopCheckoutDiagnostics(target), shop: api.shopState(),
                        frameStats: api.frameStats(),
                        documentFocused: document.hasFocus(),
                        focus: focus ? { tag: focus.tagName, id: focus.id, role: focus.getAttribute('role'),
                            label: focus.getAttribute('aria-label')?.slice(0, 160) } : null,
                        dialogs: [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
                            .filter(visible).slice(0, 8).map(element => ({
                                role: element.getAttribute('role'), label: element.getAttribute('aria-label'),
                                buttons: [...element.querySelectorAll('button')].filter(visible)
                                    .slice(0, 16).map(button => button.textContent?.slice(0, 160)),
                            })),
                    };
                }, target);
                snapshots.push({ boundary, target, detail, snapshot });
            } catch (error) {
                snapshots.push({ boundary, target, detail, captureError: String(error) });
            }
        };
        try {
            await game.skipWithoutAssets();


            await enterDungeon(page);

            await page.waitForFunction(
                () => {
                    const api = (window as any).__pmdTestApi;
                    const state = api.dungeonState();
                    // The ENGINE's registration, not just the store's flags:
                    // `startDungeon()` sets phase 'player' the moment the run
                    // starts, well before the scene has built a turn engine, and
                    // presses before that land on nothing.
                    return state.dungeonActive && state.player !== null && api.turnPacing() !== null;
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

            // Walk onto a ware. Nearest first, and each candidate's route is
            // proved against the floor before a key is pressed.
            const start = await playerPosition(page);
            const wares = [...shop.wares].sort(
                (a: Tile, b: Tile) =>
                    Math.abs(a.x - start.x) +
                    Math.abs(a.y - start.y) -
                    (Math.abs(b.x - start.x) + Math.abs(b.y - start.y)),
            );

            let held = false;
            for (const ware of wares) {
                const route = await routeTo(page, ware);
                if (!route || !(await walkRoute(page, route, capture))) continue; // blocked — try the next
                // The pickup fires from the tile handler on the committed step,
                // so the ledger lands a beat after the leader does.
                held = await page
                    .waitForFunction(
                        () => (window as any).__pmdTestApi.shopState().unpaid.length > 0,
                        undefined,
                        { timeout: 5_000 },
                    )
                    .then(() => true)
                    .catch(() => false);
                if (held) break;
            }
            expect(held, 'never managed to pick a ware up off the carpet').toBe(true);

            const carrying = await shopState(page);
            expect(carrying.onCarpet, 'the leader should be standing on the carpet').toBe(true);
            expect(carrying.debt, 'a held ware costs something').toBeGreaterThan(0);
            expect(carrying.hostile, 'nobody has stolen anything yet').toBe(false);

            await expect
                .poll(
                    async () =>
                        page.evaluate(() =>
                            ((window as any).__pmdTestApi.dungeonState().messages as string[]).some(
                                m => /Poké for it/i.test(m),
                            ),
                        ),
                    { message: 'no price in the log after the pickup' },
                )
                .toBe(true);

            // Step OFF the carpet — this is the moment the shopkeeper acts. The
            // tile is chosen from the floor (walkable, unoccupied, and not one of
            // the carpet tiles the stall reported) rather than found by pressing
            // arrows and seeing what happens.
            const putBack = page.getByRole('button', { name: /put them back/i });
            const exits: Leg[] = await page.evaluate((carpet: Tile[]) => {
                const api = (window as any).__pmdTestApi;
                const state = api.dungeonState();
                const at: Tile = state.player.position;
                const laid = new Set(carpet.map(t => `${t.x},${t.y}`));
                const taken = new Set(state.enemies.map((e: Tile) => `${e.x},${e.y}`));
                return [
                    { key: 'ArrowRight', dx: 1, dy: 0 },
                    { key: 'ArrowDown', dx: 0, dy: 1 },
                    { key: 'ArrowLeft', dx: -1, dy: 0 },
                    { key: 'ArrowUp', dx: 0, dy: -1 },
                ]
                    .map(step => ({
                        key: step.key,
                        tile: { x: at.x + step.dx, y: at.y + step.dy },
                    }))
                    .filter(
                        leg =>
                            !laid.has(`${leg.tile.x},${leg.tile.y}`) &&
                            !taken.has(`${leg.tile.x},${leg.tile.y}`) &&
                            !!api.tileAt(leg.tile.x, leg.tile.y)?.walkableForLeader,
                    );
            }, shop.tiles);
            expect(exits.length, 'the carpet has no open tile beside it to step off onto').toBeGreaterThan(0);

            for (const exit of exits) {
                const arrived = await stepOnto(page, exit.key, exit.tile, capture);
                await capture('exit-result', exit.tile, { key: exit.key, arrived });
                if (await putBack.isVisible()) break;
                if (!(await shopState(page)).onCarpet) break;
            }

            await capture('before-payment-assertion');
            await expect(putBack, 'Kecleon never asked to be paid').toBeVisible({ timeout: 10_000 });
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
        } finally {
            // Evidence already received survives a later timeout or page teardown.
            // An attachment failure must never replace the scenario's failure.
            try {
                await testInfo.attach('shop-checkout-diagnostics', {
                    body: JSON.stringify(snapshots, null, 2), contentType: 'application/json',
                });
            } catch { /* Keep the original assertion/timeout. */ }
        }
    });
});
