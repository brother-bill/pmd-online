import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterDungeon } from '../helpers/boot';
import { KECLEON_SHOP_RUN_SEED } from '../../src/testing/e2e-floor-seeds';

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
 * Routes use terrain and the live Phaser occupancy predicate separately.
 * Every action replans from the engine's committed position. Checkout can
 * suspend the round before the store publishes that position, so a committed
 * exit or dialog ownership ends movement immediately.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Presses allowed for one step, since a press mid-round is dropped. */
const PRESS_ATTEMPTS = 6;
const ROUTE_ACTIONS = 24;

interface Tile {
    x: number;
    y: number;
}

/** One leg of a route: the key to press and the tile it must land on. */
interface Leg {
    key: string;
    tile: Tile;
}


/** Serialized read of the actual action subscriber, walker and input owners. */
function stepState({ target, from, turn }: { target?: Tile; from?: Tile; turn?: number } = {}) {
    const diagnostics = (window as any).__pmdTestApi.shopCheckoutDiagnostics(target);
    const engine = diagnostics.engine;
    const player = diagnostics.scene?.player;
    const owners = diagnostics.scene?.inputOwners;
    const position: Tile | undefined = engine?.position;
    return {
        position, turn: engine?.turn,
        dialog: !!owners?.dialog,
        committed: !!position && !!target && position.x === target.x && position.y === target.y,
        changed: !!position && !!from && (position.x !== from.x || position.y !== from.y),
        acted: turn !== undefined && engine?.turn !== turn,
        occupied: player?.targetOccupied ?? true,
        ready: !!engine?.acceptsActions && !!player?.updateSubscribed &&
            !!engine.promptOpen && engine.phase === 'player' && !engine.movementBlocker &&
            !player.moving && !player.attacking && !player.displacing && !player.warping &&
            !player.turnLocked && !player.rotationLocked && !player.asleep &&
            !player.uiCaptured && !player.movementRooted && !!owners &&
            !Object.values(owners).some(Boolean) &&
            Object.values(player.arrows).every((key: any) => !key.held && !key.latched && !key.tapped),
    };
}

async function playerPosition(page: Page): Promise<Tile> {
    const state = await page.evaluate(stepState, {});
    expect(state.position, 'no committed leader position').toBeDefined();
    return state.position!;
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
 * against live terrain and occupancy before a key is pressed.
 *
 * Both orders are tried (across then down, down then across) because a stall
 * is one room and either corner can be furniture. The walker permits settled
 * allies and calm keepers, and blocks foes or moving allies. An arrow into
 * a foe is an attack, not a step, so that press would
 * never commit — which is exactly the confusion the 600ms sleep encoded.
 * Null when neither corner is open, and then the caller tries another ware.
 */
async function routeTo(page: Page, to: Tile): Promise<Leg[] | null> {
    return page.evaluate((target: Tile) => {
        const api = (window as any).__pmdTestApi;
        const from: Tile = api.shopCheckoutDiagnostics().engine.position;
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
                        !api.tileAt(next.x, next.y)?.walkableForLeader ||
                        api.shopCheckoutDiagnostics(next).scene.player.targetOccupied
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

type Capture = (boundary: string, target?: Tile, detail?: unknown) => Promise<void>;
type StepOutcome = 'committed' | 'dialog' | 'blocked' | 'acted' | 'unavailable' | 'dropped';

/** Retry only a dropped tap; an action or changed occupancy requires a new plan. */
async function stepOnto(page: Page, key: string, target: Tile, capture: Capture): Promise<StepOutcome> {
    for (let attempt = 0; attempt < PRESS_ATTEMPTS; attempt++) {
        const ready = await waitForStep(page)
            .then(() => true).catch(() => false);
        const before = await page.evaluate(stepState, { target });
        if (before.committed || before.dialog) {
            const outcome = before.committed ? 'committed' : 'dialog';
            await capture('step-result', target, { key, attempt, outcome });
            return outcome;
        }
        if (!ready || !before.ready) {
            await capture('step-result', target, { key, attempt, outcome: 'unavailable' });
            return 'unavailable';
        }
        if (before.occupied) {
            await capture('step-result', target, { key, attempt, outcome: 'blocked' });
            return 'blocked';
        }
        await capture('before-press', target, { key, attempt });
        await page.keyboard.press(key);
        await capture('after-press', target, { key, attempt });
        const args = { target, from: before.position, turn: before.turn };
        await waitForStep(page, args, true).catch(() => null);
        const after = await page.evaluate(stepState, args);
        const outcome: StepOutcome = after.committed ? 'committed' : after.dialog ? 'dialog' :
            after.changed || after.acted ? 'acted' : after.occupied ? 'blocked' : 'dropped';
        await capture('step-result', target, { key, attempt, outcome });
        if (outcome !== 'dropped') return outcome;
    }
    return 'dropped';
}

/** Poll the serialized reader without giving it Node-scope dependencies. */
async function waitForStep(page: Page, args: Parameters<typeof stepState>[0] = {}, finished = false): Promise<void> {
    await expect.poll(async () => {
        const state = await page.evaluate(stepState, args);
        return finished ? state.committed || state.dialog || state.changed || state.acted :
            state.ready || state.dialog;
    }, { timeout: finished ? 3_000 : 10_000 }).toBe(true);
}

/** Replan after every action: combat and ally swaps can change the next leg. */
async function walkTo(page: Page, target: Tile, capture: Capture): Promise<boolean> {
    for (let action = 0; action < ROUTE_ACTIONS; action++) {
        await waitForStep(page);
        const at = await playerPosition(page);
        if (at.x === target.x && at.y === target.y) return true;
        const route = await routeTo(page, target);
        if (!route?.length) return false;
        const leg = route[0];
        const outcome = await stepOnto(page, leg.key, leg.tile, capture);
        if (outcome !== 'committed' && outcome !== 'acted' && outcome !== 'blocked') return false;
    }
    return false;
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

            // A pinned floor, not a fresh `Math.random()` one: the stall needs
            // clear ground two tiles every way from the spawn, or the carpet's
            // edge can have rock on one side and a wild Pokémon on the other
            // (`KECLEON_SHOP_RUN_SEED`, guarded by `e2e-floor-seeds.spec.ts`).
            await enterDungeon(page, 'tiny-woods', { seed: KECLEON_SHOP_RUN_SEED });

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
            const remaining = [...shop.wares];
            let held = false;
            while (remaining.length) {
                await waitForStep(page);
                const at = await playerPosition(page);
                remaining.sort((a: Tile, b: Tile) =>
                    Math.abs(a.x - at.x) + Math.abs(a.y - at.y) -
                    (Math.abs(b.x - at.x) + Math.abs(b.y - at.y)));
                const ware = remaining.shift()!;
                if (!(await walkTo(page, ware, capture))) continue;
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
            let exited = false;
            for (let action = 0; action < PRESS_ATTEMPTS; action++) {
                await waitForStep(page);
                if ((await page.evaluate(stepState, {})).dialog) {
                    await capture('exit-dialog-owned');
                    exited = true;
                    break;
                }
                const exits: Leg[] = await page.evaluate((carpet: Tile[]) => {
                    const api = (window as any).__pmdTestApi;
                    const at: Tile = api.shopCheckoutDiagnostics().engine.position;
                    const laid = new Set(carpet.map(t => `${t.x},${t.y}`));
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
                                !api.shopCheckoutDiagnostics(leg.tile).scene.player.targetOccupied &&
                                !!api.tileAt(leg.tile.x, leg.tile.y)?.walkableForLeader,
                        );
                }, shop.tiles);
                expect(exits.length, 'the carpet has no open tile beside it to step off onto').toBeGreaterThan(0);

                const exit = exits[0];
                const outcome = await stepOnto(page, exit.key, exit.tile, capture);
                await capture('exit-result', exit.tile, { key: exit.key, outcome });
                if (outcome === 'committed' || outcome === 'dialog') {
                    exited = true;
                    break;
                }
                expect(['blocked', 'acted'], 'exit tap did not commit or yield a replannable action').toContain(outcome);
            }
            expect(exited, 'no exit committed within the action bound').toBe(true);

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
