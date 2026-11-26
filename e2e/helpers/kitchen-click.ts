import type { CDPSession, Page } from '@playwright/test';

/**
 * Movement parity in the café (owner 2026-11-26: "it would be nice if
 * movement controls are the same in the hub world and in the cafe and dance
 * stadium. Can't sprint the same in either one, and can't left click to move
 * around"), through the real seams: a held Shift is a real keydown through
 * the window listener `HeldInputService` reads, a pad's Ⓑ is a button on the
 * virtual pad `activeGamepad()` polls (`kitchen-input.ts`'s), a click is a
 * real mousedown and a tap a real touch (CDP's `Input.dispatchTouchEvent`,
 * what `Touchscreen.tap` sends), each read by Phaser's own listeners.
 *
 * Nothing here is timed: a pace is a number the game reports (the walker's
 * own for the frame, or the machine's units over its own ticks), and every
 * wait is on state.
 */

interface PaceWindow {
    __kitchenPad?: { axes: number[]; buttons?: { pressed: boolean; touched: boolean; value: number }[] };
    __pmdTestApi: {
        walkerPace(): { pxPerSecond: number; running: boolean; bodyWidthPx: number; bodyWidthsPerSecond: number } | null;
        worldClientPoint(x: number, y: number): { x: number; y: number; onCanvas: boolean } | null;
        restaurantState(): { tick: number; self: number; chefs: { x: number; y: number; move: number; run?: number; held: number; face: number }[] } | null;
        restaurantGrid(): KitchenGridView | null;
    };
}

/** `__pmdTestApi.walkerPace()`: the district walker's pace this frame. */
export interface WalkerPace {
    pxPerSecond: number;
    running: boolean;
    bodyWidthPx: number;
    bodyWidthsPerSecond: number;
    cameraZoom: number;
}

/** `__pmdTestApi.restaurantGrid()`. */
export interface KitchenGridView {
    w: number;
    h: number;
    cellPx: number;
    stations: { c: number; kind: string; crate: string; holds: number[] }[];
    walkGoal: number;
}

export interface ClientPoint {
    x: number;
    y: number;
    onCanvas: boolean;
}

/**
 * Hold a direction (and Shift for a sprint) until the district walker
 * reports that pace, read it, and let go. The keys are COMMANDS held until a
 * state, not for a time.
 */
export async function walkerPace(page: Page, direction: 'ArrowLeft' | 'ArrowRight', sprint: boolean): Promise<WalkerPace> {
    if (sprint) await page.keyboard.down('Shift');
    await page.keyboard.down(direction);
    try {
        const handle = await page.waitForFunction((running: boolean) => {
            const pace = (window as unknown as PaceWindow).__pmdTestApi.walkerPace();
            return pace && pace.running === running && pace.pxPerSecond > 0 ? pace : null;
        }, sprint, { timeout: 30_000 });
        return (await handle.jsonValue()) as WalkerPace;
    } finally {
        await page.keyboard.up(direction);
        if (sprint) await page.keyboard.up('Shift');
        await page.waitForFunction(() => (window as unknown as PaceWindow).__pmdTestApi.walkerPace()?.pxPerSecond === 0);
    }
}

/** The chef's pace over at least `ticks` of the machine's own ticks: units a tick, and whether it ran. */
export interface ChefPace {
    unitsPerTick: number;
    sprinting: boolean;
}

/** How the chef is moved for `chefPace`: keys (Shift for a sprint), or the virtual pad's stick (Ⓑ for a sprint). */
export type PaceInput = { keys: 'ArrowLeft' | 'ArrowRight' } | { stick: -1 | 1 };

/**
 * Move the chef with real input until the machine shows it moving, then
 * measure it over `ticks` machine ticks, and let go. `sprint` holds Shift
 * with the keys, or the pad's Ⓑ (button 1) with the stick.
 */
export async function chefPace(page: Page, input: PaceInput, sprint: boolean, ticks = 4): Promise<ChefPace> {
    const press = async (down: boolean) => {
        if ('keys' in input) {
            if (down) {
                if (sprint) await page.keyboard.down('Shift');
                await page.keyboard.down(input.keys);
            } else {
                await page.keyboard.up(input.keys);
                if (sprint) await page.keyboard.up('Shift');
            }
            return;
        }
        await page.evaluate(
            ({ x, b }) => {
                const pad = (window as unknown as PaceWindow).__kitchenPad!;
                pad.axes.splice(0, 2, x, 0);
                const button = pad.buttons![1];
                button.pressed = b;
                button.touched = b;
                button.value = b ? 1 : 0;
            },
            { x: down ? input.stick : 0, b: down && sprint },
        );
    };
    await press(true);
    try {
        const start = (await (
            await page.waitForFunction((want: boolean) => {
                const s = (window as unknown as PaceWindow).__pmdTestApi.restaurantState();
                const chef = s?.chefs[s.self];
                return chef && chef.move !== 0 && (chef.run === 1) === want ? { tick: s!.tick, x: chef.x } : null;
            }, sprint, { timeout: 15_000 })
        ).jsonValue())!;
        const end = (await (
            await page.waitForFunction(
                ({ from, ticks }) => {
                    const s = (window as unknown as PaceWindow).__pmdTestApi.restaurantState();
                    const chef = s?.chefs[s.self];
                    return chef && s!.tick >= from + ticks ? { tick: s!.tick, x: chef.x, run: chef.run === 1 } : null;
                },
                { from: start.tick, ticks },
                { timeout: 15_000 },
            )
        ).jsonValue())!;
        return { unitsPerTick: Math.abs(end.x - start.x) / (end.tick - start.tick), sprinting: end.run };
    } finally {
        await press(false);
        await page.waitForFunction(() => {
            const s = (window as unknown as PaceWindow).__pmdTestApi.restaurantState();
            return s?.chefs[s.self]?.move === 0;
        });
    }
}

/** The live service's grid (`__pmdTestApi.restaurantGrid()`). */
export async function kitchenGrid(page: Page): Promise<KitchenGridView> {
    const grid = await page.evaluate(() => (window as unknown as PaceWindow).__pmdTestApi.restaurantGrid());
    if (!grid) throw new Error('no service on screen');
    return grid;
}

/**
 * The first of `cells` whose middle is on the canvas (nothing drawn over it)
 * and, for a tap, outside the touch deck's stick zone: a touch there is the
 * stick's, as on every map (`TouchControlsComponent.claims`).
 */
export async function cellClientPoint(
    page: Page,
    grid: KitchenGridView,
    cells: readonly number[],
    what: string,
    forTap = false,
): Promise<ClientPoint & { cell: number }> {
    for (const cell of cells) {
        const world = { x: ((cell % grid.w) + 0.5) * grid.cellPx, y: (Math.floor(cell / grid.w) + 0.5) * grid.cellPx };
        const point = await page.evaluate(
            ({ x, y, tap }) => {
                const at = (window as unknown as PaceWindow).__pmdTestApi.worldClientPoint(x, y);
                if (!at?.onCanvas || !tap) return at;
                const zone = document.querySelector('.stick-zone')?.getBoundingClientRect();
                const inZone = !!zone && zone.width > 0 && at.x >= zone.left && at.x <= zone.right && at.y >= zone.top && at.y <= zone.bottom;
                return inZone ? null : at;
            },
            { ...world, tap: forTap },
        );
        if (point?.onCanvas) return { ...point, cell };
    }
    throw new Error(`${what}: every candidate cell is off the canvas, under the HUD${forTap ? " or in the stick's zone" : ''}`);
}

/** A real tap: one touch down and up through CDP, as `Touchscreen.tap` sends it. */
export async function tap(cdp: CDPSession, point: { x: number; y: number }): Promise<void> {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** Wait until the local chef's hands are as `want` says (`held >= 0` or `-1`). */
export async function waitChefHolding(page: Page, holding: boolean, what: string): Promise<void> {
    await page
        .waitForFunction(
            (want: boolean) => {
                const s = (window as unknown as PaceWindow).__pmdTestApi.restaurantState();
                const chef = s?.chefs[s.self];
                return !!chef && chef.move === 0 && (chef.held >= 0) === want;
            },
            holding,
            { timeout: 30_000 },
        )
        .catch(async error => {
            const s = await page.evaluate(() => (window as unknown as PaceWindow).__pmdTestApi.restaurantState());
            throw new Error(`${what}: the chef never ${holding ? 'took' : 'put down'} anything; chef ${JSON.stringify(s?.chefs[s.self])}. ${String(error)}`);
        });
}
