import { expect, type CDPSession, type Page } from '@playwright/test';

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
    /** One character a cell: '.' a chef may stand there, '#' not. */
    way: string;
    /** The click walk's last few presses and ends, newest last. */
    clickTrace: string[];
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

/** One machine tick as `chefPace`'s recorder saw it. */
interface PaceSample {
    tick: number;
    x: number;
    move: number;
    run: boolean;
}

/** `chefPace`'s in-page recorder (`window.__paceRecorder`): every tick from before the press. */
interface PaceRecorder {
    list: PaceSample[];
    on: boolean;
}

/** How the chef is moved for `chefPace`: the arrow keys (Shift for a sprint), or the virtual pad's stick (Ⓑ for a sprint). */
export type PaceInput = 'keys' | 'stick';

/** Machine units a cell (`BALANCE.restaurant.cellUnits`) and half a chef's box (`chefHalfBody`). */
const CELL_UNITS = 256;
const HALF_BODY = 64;
/** The fastest a chef moves without Running Shoes, units a tick: the sprint (`chefSpeedStraight` × `chefSprintMult`). */
const TOP_UNITS_PER_TICK = 192;

/**
 * How far the chef can walk left and right from where it stands before its
 * box meets anything (`grid.way`, the machine's own `isChefWay`), in units:
 * every row its box covers must be floor along the whole way.
 */
export function clearRun(grid: Pick<KitchenGridView, 'w' | 'way'>, x: number, y: number): { left: number; right: number } {
    const rows: number[] = [];
    for (let row = Math.floor((y - HALF_BODY) / CELL_UNITS); row <= Math.floor((y + HALF_BODY - 1) / CELL_UNITS); row++) rows.push(row);
    const free = (col: number) => col >= 0 && col < grid.w && rows.every(row => grid.way[row * grid.w + col] === '.');
    let right = Math.floor((x + HALF_BODY - 1) / CELL_UNITS);
    while (free(right + 1)) right += 1;
    let left = Math.floor((x - HALF_BODY) / CELL_UNITS);
    while (free(left - 1)) left -= 1;
    return { left: x - HALF_BODY - left * CELL_UNITS, right: (right + 1) * CELL_UNITS - (x + HALF_BODY) };
}

/**
 * The chef's pace with real input, over two to four of the machine's own
 * ticks in which nothing could stop it: the direction is the side with the
 * longer clear run (`clearRun`), and that run must hold the whole sample at
 * the top speed, or this throws rather than measure a walk into a counter. The
 * sample starts on the first tick the machine shows the chef moving that
 * way (a moving chef has stepped on that tick; an in-page recorder started
 * before the press sees it), a tick ending at the run's end is left out,
 * and every tick in it must have moved the chef. `sprint` holds Shift with the keys, or the pad's Ⓑ
 * (button 1) with the stick.
 */
export async function chefPace(page: Page, input: PaceInput, sprint: boolean): Promise<ChefPace> {
    const grid = await kitchenGrid(page);
    const readChef = () =>
        page.evaluate(() => {
            const s = (window as unknown as PaceWindow).__pmdTestApi.restaurantState();
            const c = s?.chefs[s.self];
            return s && c ? { x: c.x, y: c.y, move: c.move, tick: s.tick } : null;
        });
    const first = await readChef();
    if (!first) throw new Error('chefPace: no chef');
    let chef = first;
    let run = clearRun(grid, chef.x, chef.y);
    const need = 4 * TOP_UNITS_PER_TICK;
    const roomNow = async () => {
        const at = await readChef();
        if (!at) return 0;
        const here = clearRun(grid, at.x, at.y);
        return Math.max(here.left, here.right);
    };
    const stand = async () => {
        let stoodAt = -1;
        await expect
            .poll(
                async () => {
                    const at = await readChef();
                    if (!at || at.move !== 0) {
                        stoodAt = -1;
                        return false;
                    }
                    if (stoodAt < 0) stoodAt = at.tick;
                    return at.tick > stoodAt;
                },
                { message: 'chefPace: the chef stands for a whole tick before the sample', timeout: 10_000, intervals: [50] },
            )
            .toBe(true);
        chef = (await readChef())!;
        run = clearRun(grid, chef.x, chef.y);
    };
    // The movement measured before this leaves the chef wherever its key
    // holds ended, and on a slow machine that is not the kitchen's lane: the
    // deploy runner had it between two tables with 128 units clear, twice
    // (2026-11-30). A row too short from end to end cannot hold a sample, so
    // a real click walks the chef to the end of the room's longest clear
    // row, as a player's click does, and the sample starts from there.
    if (run.left + run.right < need) {
        const lanes: { cell: number; room: number }[] = [];
        for (let cell = 0; cell < grid.way.length; cell++) {
            if (grid.way[cell] !== '.') continue;
            const here = clearRun(grid, ((cell % grid.w) + 0.5) * CELL_UNITS, (Math.floor(cell / grid.w) + 0.5) * CELL_UNITS);
            const most = Math.max(here.left, here.right);
            if (most >= need) lanes.push({ cell, room: most });
        }
        lanes.sort((a, b) => b.room - a.room);
        const point = await cellClientPoint(page, grid, lanes.map(lane => lane.cell), 'an open lane for the pace sample');
        await page.mouse.click(point.x, point.y);
        await expect
            .poll(async () => (await readChef())?.move ?? 0, { message: 'chefPace: the click set the chef walking to an open lane', timeout: 10_000, intervals: [50] })
            .not.toBe(0);
        await stand();
        expect(Math.max(run.left, run.right), `chefPace: the chef at (${chef.x},${chef.y}) after the walk to cell ${point.cell}`).toBeGreaterThanOrEqual(need);
    }
    // A chef the sample before left near the middle of its lane has under a
    // sample's room on BOTH sides (2026-12-01: 744 left and 664 right of a
    // 1408-unit lane, where a sample needs 768). Walk it toward the nearer
    // end with the real key until the far side holds a sample, then wait for
    // the machine to show it standing over a whole tick.
    if (Math.max(run.left, run.right) < need && run.left + run.right >= need) {
        const back = run.left <= run.right ? 'ArrowLeft' : 'ArrowRight';
        await page.keyboard.down(back);
        try {
            await expect
                .poll(roomNow, { message: 'chefPace: the chef walks back until its lane holds a sample', timeout: 15_000, intervals: [50] })
                .toBeGreaterThanOrEqual(need);
        } finally {
            await page.keyboard.up(back);
        }
        await stand();
    }
    const sign = run.right >= run.left ? 1 : -1;
    const room = Math.max(run.left, run.right);
    // As many ticks (two to four) as the lane holds at the top speed, with a
    // tick to start on and one a frame may overrun by: every tick's step is
    // a whole table entry, so two are as exact as four.
    const ticks = Math.min(4, Math.floor(room / TOP_UNITS_PER_TICK) - 2);
    if (ticks < 2) {
        throw new Error(`chefPace: the chef at (${chef.x},${chef.y}) has ${room} units clear (${JSON.stringify(run)}), and a sample needs ${4 * TOP_UNITS_PER_TICK}`);
    }
    const key = sign > 0 ? 'ArrowRight' : 'ArrowLeft';
    const press = async (down: boolean) => {
        if (input === 'keys') {
            if (down) {
                if (sprint) await page.keyboard.down('Shift');
                await page.keyboard.down(key);
            } else {
                await page.keyboard.up(key);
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
            { x: down ? sign : 0, b: down && sprint },
        );
    };
    // The recorder runs BEFORE the key goes down, every frame, so the sample
    // starts on the first tick the machine moves the chef, not on whatever
    // tick the page has reached once a wait sent after the press arrives.
    // That wait used to be the sampler: a press and a CDP round trip late,
    // the chef had already run three sprint ticks of its lane (576 of 1444
    // units, 2026-11-29), and a loaded nightly ran the window's last tick
    // into the counter (642 units over four ticks, read as a 160.5 sprint).
    await page.evaluate(() => {
        const w = window as unknown as PaceWindow & { __paceRecorder?: PaceRecorder };
        const list: PaceSample[] = [];
        const recorder: PaceRecorder = { list, on: true };
        const record = () => {
            if (!recorder.on) return;
            const s = w.__pmdTestApi.restaurantState();
            const c = s?.chefs[s.self];
            if (s && c && (list.length === 0 || list[list.length - 1].tick !== s.tick)) {
                list.push({ tick: s.tick, x: c.x, move: c.move, run: c.run === 1 });
            }
            requestAnimationFrame(record);
        };
        w.__paceRecorder = recorder;
        record();
    });
    await press(true);
    try {
        // The recorded ticks from the first one moving this way, until the
        // window is long enough or the chef reaches the end of its clear run.
        const recorded = (await (
            await page.waitForFunction(
                ({ want, dir, ticks, x0, sign, room }) => {
                    const list = (window as unknown as { __paceRecorder?: PaceRecorder }).__paceRecorder?.list ?? [];
                    const from = list.findIndex(sample => sample.move === dir && sample.run === want);
                    if (from < 0) return null;
                    const last = list[list.length - 1];
                    const atEdge = sign * (last.x - x0) >= room;
                    return last.tick >= list[from].tick + ticks || atEdge ? list.slice(from) : null;
                },
                { want: sprint, dir: sign > 0 ? 3 : 7, ticks, x0: chef.x, sign, room },
                { timeout: 15_000, polling: 'raf' },
            )
        ).jsonValue())!;
        // A tick that ends at the run's end may have been cut short by what
        // is there; every tick before it moved a whole table entry.
        const samples = recorded
            .filter(sample => sample.tick <= recorded[0].tick + ticks)
            .filter(sample => sign * (sample.x - chef.x) < room);
        const first = samples[0];
        const last = samples[samples.length - 1];
        if (!first || last.tick - first.tick < 2) {
            throw new Error(`chefPace: fewer than two whole ticks before the chef at (${chef.x},${chef.y}) reached the end of its ${room}-unit run: ${JSON.stringify(recorded)}`);
        }
        for (let i = 1; i < samples.length; i++) {
            const step = Math.abs(samples[i].x - samples[i - 1].x);
            if (step === 0 || samples[i].move === 0) throw new Error(`chefPace: the chef stood still on tick ${samples[i].tick}: ${JSON.stringify(samples)}`);
        }
        return { unitsPerTick: Math.abs(last.x - first.x) / (last.tick - first.tick), sprinting: samples.every(sample => sample.run) };
    } finally {
        await page.evaluate(() => {
            const w = window as unknown as { __paceRecorder?: PaceRecorder };
            if (w.__paceRecorder) w.__paceRecorder.on = false;
            delete w.__paceRecorder;
        });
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

/** Cells between two grid cells, the machine's reach measure (`cellChebyshev`). */
function chebyshev(grid: Pick<KitchenGridView, 'w'>, a: number, b: number): number {
    return Math.max(Math.abs((a % grid.w) - (b % grid.w)), Math.abs(Math.floor(a / grid.w) - Math.floor(b / grid.w)));
}

/**
 * Stand the local chef at least `cells` cells from grid cell `station`
 * (Chebyshev, the machine's reach), so a click on that station has to WALK
 * the chef there. A chef already in reach is served where it stands, with no
 * walk and only the turn (`planKitchenWalk`), and the trials before this
 * leave the chef wherever the machine's timing put it: on the deploy runner
 * (run 46789465463) it was in reach of the steak crate, and the click took a
 * steak having moved 0 units. Already that far: nothing. Otherwise a real
 * click on the nearest floor cell that far (on the canvas) walks it there,
 * and this waits for the machine to show it standing for a whole tick.
 */
export async function standChefAwayFrom(page: Page, grid: KitchenGridView, station: number, cells: number, what: string): Promise<void> {
    const readChef = () =>
        page.evaluate(() => {
            const s = (window as unknown as PaceWindow).__pmdTestApi.restaurantState();
            const c = s?.chefs[s.self];
            return s && c ? { x: c.x, y: c.y, move: c.move, tick: s.tick } : null;
        });
    const cellOf = (at: { x: number; y: number }) => Math.floor(at.y / CELL_UNITS) * grid.w + Math.floor(at.x / CELL_UNITS);
    const start = await readChef();
    if (!start) throw new Error(`standChefAwayFrom ${what}: no chef`);
    const from = cellOf(start);
    if (chebyshev(grid, from, station) >= cells) return;
    const away: number[] = [];
    for (let cell = 0; cell < grid.way.length; cell++) {
        if (grid.way[cell] === '.' && chebyshev(grid, cell, station) >= cells) away.push(cell);
    }
    away.sort((a, b) => chebyshev(grid, a, from) - chebyshev(grid, b, from) || a - b);
    const point = await cellClientPoint(page, grid, away, `floor ${cells} cells from ${what}`);
    await page.mouse.click(point.x, point.y);
    let stoodAt = -1;
    await expect
        .poll(
            async () => {
                const at = await readChef();
                if (!at || at.move !== 0 || chebyshev(grid, cellOf(at), station) < cells) {
                    stoodAt = -1;
                    return false;
                }
                if (stoodAt < 0) stoodAt = at.tick;
                return at.tick > stoodAt;
            },
            {
                message: `the click on cell ${point.cell} stood the chef ${cells} cells from ${what} (it stood at (${start.x},${start.y}))`,
                timeout: 15_000,
                intervals: [50],
            },
        )
        .toBe(true);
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
            const trace = await page.evaluate(() => (window as unknown as PaceWindow).__pmdTestApi.restaurantGrid()?.clickTrace ?? []);
            throw new Error(`${what}: the chef never ${holding ? 'took' : 'put down'} anything; chef ${JSON.stringify(s?.chefs[s.self])}; the click walk: ${JSON.stringify(trace)}. ${String(error)}`);
        });
}
