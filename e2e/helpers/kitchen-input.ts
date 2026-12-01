import type { Page } from '@playwright/test';

/**
 * Kitchen movement, measured the way a player feels it (owner 2026-11-26:
 * "movement in the kitchen … has really high latency"). Everything here goes
 * through the real input seams: `page.keyboard` into Phaser's window
 * listeners, and a virtual pad behind `navigator.getGamepads`, which is what
 * `activeGamepad()` polls. Nothing calls the movement code.
 *
 * The probe counts animation frames in the page and samples where the chef is
 * DRAWN each frame (the hidden walker rides along with the chef's body, so
 * `__pmdTestApi.playerPos()` is the sprite on screen). Its rAF callback is
 * registered after Phaser's, so each sample is that frame's picture. Key
 * events are stamped with the frame they arrived after and their own
 * `timeStamp`, so a gap between two keyups is measured where the game reads
 * it, not where Playwright meant it.
 *
 * "Frames" below: 1 means the first frame drawn after the input already shows
 * the chef moved.
 */

interface ProbeWindow {
    __kitchenProbe?: KitchenProbe;
    __kitchenPad?: { axes: number[]; buttons: { pressed: boolean; touched: boolean; value: number }[]; restore(): void };
    __pmdTestApi: {
        playerPos(): { x: number; y: number } | null;
        restaurantState(): { self: number; chefs: { move: number; face: number }[] } | null;
    };
}

interface KitchenProbe {
    frame: number;
    history: { frame: number; x: number; y: number; t: number }[];
    /**
     * Every frame's rAF time and the clock when the probe's callback ran,
     * which is after Phaser's for that frame: the game read its input at a
     * moment between the two.
     */
    ticks: { frame: number; t: number; after: number }[];
    events: { type: string; key: string; frame: number; t: number }[];
}

/** Install the frame counter, the drawn-position history and the key log (once a page). */
export async function installKitchenProbe(page: Page): Promise<void> {
    await page.evaluate(() => {
        const w = window as unknown as ProbeWindow;
        if (w.__kitchenProbe) return;
        const probe: KitchenProbe = { frame: 0, history: [], ticks: [], events: [] };
        const loop = (t: number): void => {
            probe.frame += 1;
            probe.ticks.push({ frame: probe.frame, t, after: performance.now() });
            if (probe.ticks.length > 900) probe.ticks.shift();
            const at = w.__pmdTestApi.playerPos();
            if (at) {
                probe.history.push({ frame: probe.frame, x: at.x, y: at.y, t });
                if (probe.history.length > 900) probe.history.shift();
            }
            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
        const note = (event: KeyboardEvent): void => {
            if (event.repeat) return;
            probe.events.push({ type: event.type, key: event.key, frame: probe.frame, t: event.timeStamp });
        };
        window.addEventListener('keydown', note, true);
        window.addEventListener('keyup', note, true);
        w.__kitchenProbe = probe;
    });
}

/** How many key events the probe has logged: a mark to read the next ones from. */
function eventMark(page: Page): Promise<number> {
    return page.evaluate(() => (window as unknown as ProbeWindow).__kitchenProbe!.events.length);
}

/**
 * Wait until the chef stands still: the machine's own chef has no move held
 * and the last three drawn positions are equal (a moving body cannot produce
 * that), the `walkerRested` idiom.
 */
export async function waitChefRested(page: Page): Promise<void> {
    await page.waitForFunction(() => {
        const w = window as unknown as ProbeWindow;
        const state = w.__pmdTestApi.restaurantState();
        const chef = state?.chefs[state.self];
        const h = w.__kitchenProbe!.history;
        if (!chef || chef.move !== 0 || h.length < 3) return false;
        const [a, b, c] = h.slice(-3);
        return a.x === b.x && b.x === c.x && a.y === b.y && b.y === c.y;
    });
}

/** The chef's facing as the machine holds it (`KitchenDir`: 1 up … 8 up-left). */
export function chefFace(page: Page): Promise<number> {
    return page.evaluate(() => {
        const state = (window as unknown as ProbeWindow).__pmdTestApi.restaurantState()!;
        return state.chefs[state.self].face;
    });
}

/** A latency: animation frames, and milliseconds from the input's own timestamp to that frame's. */
export interface InputLatency {
    frames: number;
    ms: number;
}

/**
 * Frames from a real keydown to the first frame the chef is drawn somewhere
 * else. Holds the key until then, lets go and waits for the chef to rest.
 */
export async function keyStartFrames(page: Page, key: string): Promise<InputLatency> {
    const mark = await eventMark(page);
    await page.keyboard.down(key);
    const frames = await page.waitForFunction(
        ({ key, mark }) => {
            const p = (window as unknown as ProbeWindow).__kitchenProbe!;
            const down = p.events.slice(mark).find(e => e.type === 'keydown' && e.key === key);
            if (!down) return null;
            const base = [...p.history].reverse().find(h => h.frame <= down.frame);
            const moved = base && p.history.find(h => h.frame > down.frame && (h.x !== base.x || h.y !== base.y));
            return moved ? { frames: moved.frame - down.frame, ms: Math.round(moved.t - down.t) } : null;
        },
        { key, mark },
    );
    const value = (await frames.jsonValue()) as InputLatency;
    await page.keyboard.up(key);
    await waitChefRested(page);
    return value;
}

/** Hold two keys until the chef has been drawn moving on both axes. */
async function holdDiagonal(page: Page, horizontal: string, vertical: string): Promise<void> {
    const start = await page.evaluate(() => (window as unknown as ProbeWindow).__pmdTestApi.playerPos()!);
    await page.keyboard.down(horizontal);
    await page.keyboard.down(vertical);
    await page.waitForFunction(
        (from: { x: number; y: number }) => {
            const at = (window as unknown as ProbeWindow).__pmdTestApi.playerPos();
            return !!at && Math.abs(at.x - from.x) >= 6 && Math.abs(at.y - from.y) >= 6;
        },
        start,
    );
}

/**
 * Frames from letting go of the VERTICAL key of a held diagonal to the first
 * frame the chef stops going up or down (its drawn y unchanged on that frame
 * and the next). The latency of turning out of a diagonal; then the other key
 * goes up too and the chef rests.
 */
export async function diagonalTurnFrames(page: Page, horizontal: string, vertical: string): Promise<InputLatency> {
    await holdDiagonal(page, horizontal, vertical);
    const mark = await eventMark(page);
    await page.keyboard.up(vertical);
    const frames = await page.waitForFunction(
        ({ vertical, mark }) => {
            const p = (window as unknown as ProbeWindow).__kitchenProbe!;
            const up = p.events.slice(mark).find(e => e.type === 'keyup' && e.key === vertical);
            if (!up) return null;
            const after = p.history.filter(h => h.frame >= up.frame);
            for (let i = 1; i + 1 < after.length; i++) {
                if (after[i].y === after[i - 1].y && after[i + 1].y === after[i].y) {
                    return { frames: after[i].frame - up.frame, ms: Math.round(after[i].t - up.t) };
                }
            }
            return null;
        },
        { vertical, mark },
    );
    const value = (await frames.jsonValue()) as InputLatency;
    await page.keyboard.up(horizontal);
    await waitChefRested(page);
    return value;
}

/** The arrow keys as CDP describes them (`Input.dispatchKeyEvent`). */
const ARROW_CODES: Readonly<Record<string, number>> = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };

/**
 * What a released diagonal's two keyups were, as the game read them.
 *
 * - `measuredGapMs`: between the keyups' own stamps (the events'
 *   `timeStamp`, which is what Phaser's `Key.timeUp` holds).
 * - `aloneMs`: how far past the first keyup the LAST frame that read the
 *   other key still held on its own ran, or null when one frame read both
 *   keyups. The game read its input somewhere between that frame's rAF
 *   time (`from`) and the moment the probe's later callback ran (`to`).
 *
 * Both are on the page's clock against the keyup's stamp, the subtraction
 * the game itself makes (`steerFacing`: the frame's `performance.now()`
 * minus `Key.timeUp`). A CDP key event is stamped by its sender, and that
 * stamp sits only loosely on the page's clock (2026-12-01: frames that read
 * the key alone ran up to 95 ms BEFORE the first keyup's stamp), so a gap
 * asked for is never the gap played. Whichever way it falls, a frame that
 * read the key held alone at least the window past the stamp turns the
 * chef, as the game is meant to: as far as anything in the page could
 * know, the key had been held alone that long.
 */
export interface DiagonalRelease {
    gapMs: number;
    measuredGapMs: number;
    aloneMs: { from: number; to: number } | null;
    face: number;
}

/**
 * Let go of a held diagonal one key at a time, `gapMs` apart (the vertical
 * key first), and read the facing the chef is left with. The gap is the
 * subject, so it is a COMMAND (a timer), and the one the game saw is
 * measured from the two keyups' own timestamps and returned beside it
 * (`DiagonalRelease`).
 *
 * These four key events go through a CDP session's `Input.dispatchKeyEvent`,
 * the call `page.keyboard` makes, rather than through `page.keyboard`
 * itself: Playwright serializes keyboard calls on a page and each resolves
 * once the renderer has handled its event, which took 100-200 ms a call on a
 * busy box (a 30 ms gap measured 114-183 ms). Sent unawaited, on schedule,
 * each keyup carries the moment it was sent. Playwright's own keyboard never
 * sees these keys, so it is left with nothing held.
 */
export async function diagonalReleaseFacing(
    page: Page,
    horizontal: string,
    vertical: string,
    gapMs: number,
): Promise<DiagonalRelease> {
    const cdp = await page.context().newCDPSession(page);
    const key = (type: 'rawKeyDown' | 'keyUp', name: string) =>
        cdp.send('Input.dispatchKeyEvent', {
            type,
            key: name,
            code: name,
            windowsVirtualKeyCode: ARROW_CODES[name],
            nativeVirtualKeyCode: ARROW_CODES[name],
            timestamp: Date.now() / 1000,
        });
    try {
        const start = await page.evaluate(() => (window as unknown as ProbeWindow).__pmdTestApi.playerPos()!);
        await key('rawKeyDown', horizontal);
        await key('rawKeyDown', vertical);
        await page.waitForFunction(
            (from: { x: number; y: number }) => {
                const at = (window as unknown as ProbeWindow).__pmdTestApi.playerPos();
                return !!at && Math.abs(at.x - from.x) >= 6 && Math.abs(at.y - from.y) >= 6;
            },
            start,
        );
        const mark = await eventMark(page);
        const first = key('keyUp', vertical);
        // A command, on Node's own clock: the gap between the two keyups is
        // what is measured. Not `page.waitForTimeout`, which waits its turn
        // behind the first keyup's round trip.
        await new Promise(resolve => setTimeout(resolve, gapMs));
        await Promise.all([first, key('keyUp', horizontal)]);
        await waitChefRested(page);
        const read = await page.evaluate(
            ({ horizontal, vertical, mark }) => {
                const probe = (window as unknown as ProbeWindow).__kitchenProbe!;
                const events = probe.events.slice(mark);
                const up = events.find(e => e.type === 'keyup' && e.key === vertical)!;
                const second = events.find(e => e.type === 'keyup' && e.key === horizontal)!;
                // An event logged after frame k's probe callback is read by
                // frame k + 1, so frames up.frame + 1 … second.frame read the
                // horizontal key held alone; the last of them ran latest.
                const last = second.frame > up.frame ? probe.ticks.find(tick => tick.frame === second.frame) : undefined;
                if (second.frame > up.frame && !last) throw new Error(`the probe has no record of frame ${second.frame}`);
                return {
                    measuredGapMs: second.t - up.t,
                    aloneMs: last ? { from: last.t - up.t, to: last.after - up.t } : null,
                };
            },
            { horizontal, vertical, mark },
        );
        return { gapMs, ...read, face: await chefFace(page) };
    } finally {
        await cdp.detach();
    }
}

/**
 * A virtual pad: `navigator.getGamepads()` answers one connected,
 * standard-mapping pad whose left stick and buttons the test moves
 * (`kitchen-click.ts` holds its Ⓑ for a sprint). `restoreVirtualPad`
 * puts the browser's own back.
 */
export async function installVirtualPad(page: Page): Promise<void> {
    await page.evaluate(() => {
        const w = window as unknown as ProbeWindow;
        if (w.__kitchenPad) return;
        const axes = [0, 0, 0, 0];
        const own = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
        const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
        const pad = () => ({
            id: 'e2e-virtual-pad', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), axes: [...axes], buttons,
        });
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad()] });
        // A real connect or disconnect event carries its pad: Phaser's
        // gamepad plugin reads `event.gamepad.index` off it on its next update.
        const padEvent = (type: string) => Object.assign(new Event(type), { gamepad: { ...pad(), connected: type === 'gamepadconnected' } });
        w.__kitchenPad = {
            axes,
            buttons,
            restore: () => {
                if (own) Object.defineProperty(navigator, 'getGamepads', own);
                else delete (navigator as unknown as Record<string, unknown>)['getGamepads'];
                delete w.__kitchenPad;
                window.dispatchEvent(padEvent('gamepaddisconnected'));
            },
        };
        // The UI's pad service polls only while a pad is connected, and the
        // real API tells it with this event: so does the virtual pad.
        window.dispatchEvent(padEvent('gamepadconnected'));
    });
}

/**
 * Press and let go of one pad button on the virtual pad (standard mapping:
 * 0 A, 1 B, 12 d-pad up, 13 d-pad down), holding it for `frames` animation
 * frames each way so every poller (the UI's `LibGamepadService`, Phaser's
 * `activeGamepad`) sees the press and the release on frames of their own.
 */
export async function pressPadButton(page: Page, index: number, frames = 3): Promise<void> {
    await page.evaluate(
        ({ index, frames }) =>
            new Promise<void>(resolve => {
                const pad = (window as unknown as ProbeWindow).__kitchenPad;
                if (!pad) throw new Error('installVirtualPad first');
                const set = (down: boolean) => {
                    pad.buttons[index].pressed = down;
                    pad.buttons[index].touched = down;
                    pad.buttons[index].value = down ? 1 : 0;
                };
                const wait = (n: number, then: () => void) =>
                    n <= 0 ? then() : requestAnimationFrame(() => wait(n - 1, then));
                set(true);
                wait(frames, () => {
                    set(false);
                    wait(frames, resolve);
                });
            }),
        { index, frames },
    );
}

export async function restoreVirtualPad(page: Page): Promise<void> {
    await page.evaluate(() => (window as unknown as ProbeWindow).__kitchenPad?.restore());
}

/** Frames from pushing the stick to (x, y) to the first frame the chef is drawn moved; then back to center. */
export async function stickStartFrames(page: Page, x: number, y: number): Promise<InputLatency> {
    const frames = await page.evaluate(
        ({ x, y }) =>
            new Promise<InputLatency>(resolve => {
                const w = window as unknown as ProbeWindow;
                const p = w.__kitchenProbe!;
                const pushedAt = p.frame;
                const pushedMs = performance.now();
                const base = p.history[p.history.length - 1];
                w.__kitchenPad!.axes.splice(0, 2, x, y);
                const look = (): void => {
                    const moved = p.history.find(h => h.frame > pushedAt && (h.x !== base.x || h.y !== base.y));
                    if (moved) resolve({ frames: moved.frame - pushedAt, ms: Math.round(moved.t - pushedMs) });
                    else requestAnimationFrame(look);
                };
                requestAnimationFrame(look);
            }),
        { x, y },
    );
    await page.evaluate(() => (window as unknown as ProbeWindow).__kitchenPad!.axes.splice(0, 2, 0, 0));
    await waitChefRested(page);
    return frames;
}

/**
 * Push the stick to (x, y) until the chef is drawn moving on both axes, then
 * let it come back to center along `path`: one stick position a frame, each
 * held for its `frames`, the last one always (0, 0). Returns the facing the
 * chef is left with.
 */
export async function stickReturnFacing(
    page: Page,
    x: number,
    y: number,
    path: readonly { x: number; y: number; frames: number }[],
): Promise<number> {
    const start = await page.evaluate(() => (window as unknown as ProbeWindow).__pmdTestApi.playerPos()!);
    await page.evaluate(({ x, y }) => (window as unknown as ProbeWindow).__kitchenPad!.axes.splice(0, 2, x, y), { x, y });
    await page.waitForFunction(
        (from: { x: number; y: number }) => {
            const at = (window as unknown as ProbeWindow).__pmdTestApi.playerPos();
            return !!at && Math.abs(at.x - from.x) >= 6 && Math.abs(at.y - from.y) >= 6;
        },
        start,
    );
    await page.evaluate(
        steps =>
            new Promise<void>(resolve => {
                const axes = (window as unknown as ProbeWindow).__kitchenPad!.axes;
                const frames = steps.flatMap(step => Array.from({ length: Math.max(1, step.frames) }, () => step));
                const next = (): void => {
                    const step = frames.shift();
                    if (!step) {
                        axes.splice(0, 2, 0, 0);
                        resolve();
                        return;
                    }
                    axes.splice(0, 2, step.x, step.y);
                    requestAnimationFrame(next);
                };
                next();
            }),
        [...path],
    );
    await waitChefRested(page);
    return chefFace(page);
}
