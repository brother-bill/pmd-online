import type { Page } from '@playwright/test';
import { requirePlayerPos, walkerRested } from './walk';
import type { Point } from './walk';

/**
 * Two walks that end on the walker's STATE however long a frame is: a lean
 * held as one key press until the walker parks against a wall, and a real
 * mouse click on a map that walks to clicks (`DistrictScene`'s click walk).
 *
 * Why not `leanInto` and `walkTo` (`@singularity/pmd-capture/automation`).
 * Both drive the walker in short bursts and read it back between them, and
 * both are wrong-shaped on a runner that draws 4 frames a second, which is
 * the deploy gate's (Build Site Images run 45950466151, 2026-11-27):
 *
 * - `walkTo` stops a burst on a measured guess, and the walker moves in
 *   whole FRAMES: about 40px each there. The Volcanic Pit walk aimed at a
 *   12px band around the causeway's line (x 240) and went 286, 229, 253,
 *   231, 257, 227: every frame boundary fell outside the band, so no burst
 *   length could land in it. A band narrower than a frame is not a tolerance
 *   problem; no keyboard walk can hit it on that host.
 * - `leanInto` presses 220ms bursts and reads each one to rest, a dozen
 *   client round trips a burst, each waiting on a slow main thread: its
 *   first lean took 55s of the test's 90s at `PMD_E2E_CPU_THROTTLE=4` here.
 *
 * So a lean is ONE press: the key goes down, the page watches the walker on
 * every rendered frame (`waitForFunction`'s `raf` polling, no round trips),
 * and the key goes up once it has moved and then stood still. An overlong
 * hold cannot overshoot a wall, so ending a frame or two late changes
 * nothing. And a point a walk must land on exactly is a click: the click
 * walk paths over the walker's own colliders and shortens the physics step
 * onto each corner, so it arrives within `BALANCE.clickWalk.arrivePx`
 * (1.5px) at any frame rate (`HubWorldPlayer`'s world-step clamp).
 *
 * Neither waits on a timer. Both are bounded in the walker's own unit:
 * rendered frames without progress.
 */

/**
 * Game frames (`__pmdTestApi.phaserLoop().frame`) a held key may go unanswered before the lean is called
 * blocked from the start. A guard, not a budget: a walker that has the key
 * moves on its first or second frame on any clock.
 */
const UNMOVED_FRAMES = 30;

/**
 * Frames a moving walker must then stand still, key down, to have parked.
 * `playerPos` is whole pixels and a walking body covers 8px or more a frame
 * on the slowest runner measured (`fps: 4`), so two equal reads in a row are
 * already a wall; three leaves one for a frame that drew without stepping.
 */
const PARKED_FRAMES = 3;

/** Game frames a click walk may go without getting nearer before it is called stuck. */
const CLICK_STUCK_FRAMES = 60;

/** Close enough to a clicked spot to have arrived on it (`BALANCE.clickWalk.arrivePx` is 1.5). */
const CLICK_ARRIVED_PX = 4;

interface HoldWindow {
    __pmdTestApi: {
        playerPos(): Point | null;
        walkerPace(): { pxPerSecond: number } | null;
        worldClientPoint(x: number, y: number): { x: number; y: number; onCanvas: boolean } | null;
        frameStats(): Record<string, unknown> | null;
        walkerInput(): Record<string, boolean> | null;
        phaserLoop(): { running: boolean; frame: number } | null;
    };
    __holdWalk?: {
        last: string | null;
        still: number;
        moved: boolean;
        frames: number;
        best: number;
        idle: number;
        /** The game loop's frame at the last count: only a frame the GAME stepped counts. */
        frame: number;
    };
}

async function diagnostics(page: Page): Promise<string> {
    const state = await page.evaluate(() => {
        const api = (window as unknown as HoldWindow).__pmdTestApi;
        return { clock: api.frameStats(), input: api.walkerInput(), pace: api.walkerPace() };
    });
    return JSON.stringify(state);
}

/**
 * Hold `keys` down until the walker has moved and then parked against
 * whatever stopped it, and return where it rests. Throws when the keys
 * moved it nowhere at all.
 */
export async function leanUntilParked(
    page: Page,
    keys: string | readonly string[],
    label: string,
): Promise<Point> {
    const held = typeof keys === 'string' ? [keys] : keys;
    const from = await requirePlayerPos(page, label);
    await page.evaluate(() => {
        (window as unknown as HoldWindow).__holdWalk = { last: null, still: 0, moved: false, frames: 0, best: 0, idle: 0, frame: -1 };
    });
    try {
        for (const key of held) await page.keyboard.down(key);
        await page.waitForFunction(
            ({ unmovedFrames, parkedFrames }) => {
                const w = window as unknown as HoldWindow;
                const hold = w.__holdWalk!;
                // Polled on the BROWSER's frames, which can outrun the game's
                // (several polls between two game steps read one position and
                // would call a walking body parked): count game frames only.
                const frame = w.__pmdTestApi.phaserLoop()?.frame ?? -1;
                if (frame === hold.frame) return false;
                hold.frame = frame;
                const at = w.__pmdTestApi.playerPos();
                const here = at ? `${at.x},${at.y}` : null;
                hold.frames++;
                if (hold.last !== null && here !== hold.last) hold.moved = true;
                hold.still = here !== null && here === hold.last ? hold.still + 1 : 0;
                hold.last = here;
                return hold.moved ? hold.still >= parkedFrames : hold.frames >= unmovedFrames;
            },
            { unmovedFrames: UNMOVED_FRAMES, parkedFrames: PARKED_FRAMES },
            { polling: 'raf', timeout: 0 },
        );
    } finally {
        for (const key of held) await page.keyboard.up(key);
    }
    const at = (await walkerRested(page)) ?? (await requirePlayerPos(page, label));
    if (Math.hypot(at.x - from.x, at.y - from.y) < 1) {
        throw new Error(
            `${label}: holding ${held.join('+')} moved the walker nowhere from (${from.x},${from.y}) — ` +
                (await diagnostics(page)),
        );
    }
    return at;
}

/**
 * Click the map at `spot` with the real mouse and wait for the walker to
 * stand on it, still. Throws, naming where the walker is, when nothing is
 * clickable there (off the camera, or under the HUD) or when the walk stops
 * getting nearer.
 */
export async function clickWalkTo(page: Page, spot: Point, label: string): Promise<Point> {
    const client = await page.evaluate(
        ({ x, y }) => (window as unknown as HoldWindow).__pmdTestApi.worldClientPoint(x, y),
        spot,
    );
    if (!client?.onCanvas) {
        throw new Error(`${label}: (${spot.x},${spot.y}) is ${client ? 'under the HUD' : 'off the camera'}, nothing to click`);
    }
    await page.evaluate(() => {
        (window as unknown as HoldWindow).__holdWalk = { last: null, still: 0, moved: false, frames: 0, best: Infinity, idle: 0, frame: -1 };
    });
    await page.mouse.click(client.x, client.y);
    const handle = await page.waitForFunction(
        ({ x, y, near, stuckFrames }) => {
            const w = window as unknown as HoldWindow;
            const walk = w.__holdWalk!;
            const frame = w.__pmdTestApi.phaserLoop()?.frame ?? -1;
            if (frame === walk.frame) return null;
            walk.frame = frame;
            const at = w.__pmdTestApi.playerPos();
            if (!at) return null;
            const away = Math.hypot(at.x - x, at.y - y);
            if (away <= near && w.__pmdTestApi.walkerPace()?.pxPerSecond === 0) return 'arrived';
            if (away < walk.best - 0.5) {
                walk.best = away;
                walk.idle = 0;
            } else if (++walk.idle >= stuckFrames) {
                return 'stuck';
            }
            return null;
        },
        { ...spot, near: CLICK_ARRIVED_PX, stuckFrames: CLICK_STUCK_FRAMES },
        { polling: 'raf', timeout: 0 },
    );
    const end = await handle.jsonValue();
    const at = await requirePlayerPos(page, label);
    if (end !== 'arrived') {
        throw new Error(
            `${label}: a click on (${spot.x},${spot.y}) walked the walker to (${at.x},${at.y}) and no nearer ` +
                `in ${CLICK_STUCK_FRAMES} frames — ${await diagnostics(page)}`,
        );
    }
    return at;
}
