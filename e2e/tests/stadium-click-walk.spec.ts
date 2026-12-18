import { test, expect } from '../helpers/fixtures';
import type { CDPSession, Page } from '@playwright/test';
import { enterNorth } from '../helpers/boot';
import { nextFrame, requirePlayerPos, waitForPlayerControl } from '../helpers/walk';
import { foldChatLog, unfoldChatLog } from '../helpers/chat-log-fold';

/**
 * Movement parity, the Stadium's half (owner 2026-11-26: "it would be nice
 * if movement controls are the same in the hub world and in the cafe and
 * dance stadium. Can't sprint the same in either one, and can't left click
 * to move around").
 *
 * Why this needs a browser: the seam is the subject. A held Shift is a real
 * keydown through the window listener `HeldInputService` reads; a click is
 * a real mousedown, and a tap a real touch (CDP's `Input.dispatchTouchEvent`,
 * what `Touchscreen.tap` sends), each read by Phaser's own listeners, turned
 * into game px by the live scale manager and into a world point by the
 * room's camera. The floor, the path round the counter, the hit test and
 * the gates are unit-tested without one: `club-click-walk.spec.ts` (the
 * floor and the hit test), `club-click-walk-scene.spec.ts` (the scene's
 * presses, gates and arrivals), and `HubWorldPlayer.spec.ts` (the pace).
 *
 * Paces are compared in BODY WIDTHS a second (`__pmdTestApi.walkerPace()`):
 * the square draws its walker at ×1 under a zoom-3 camera, the Stadium at
 * ×3 under zoom 1, so world px a second are not the same unit in the two.
 * Nothing is timed: a pace is the walker's own number for the frame, every
 * wait is on state, and "arrived" is the walker standing on the spot.
 *
 * ONE test, ONE club entry, ending on the Guild Grounds by the doorway (a
 * click on it): a reset from inside the club throws (`stadium-exit.spec.ts`).
 */

interface Pace {
    pxPerSecond: number;
    running: boolean;
    bodyWidthPx: number;
    bodyWidthsPerSecond: number;
    cameraZoom: number;
}

interface ClientPoint {
    x: number;
    y: number;
    onCanvas: boolean;
}

/** Floor spots clear of the counter and the HUD's corners: a click's, then a tap's (right of the stick). */
const FLOOR_SPOT_A = { x: 1100, y: 820 };
const FLOOR_SPOTS_B = [{ x: 1320, y: 930 }, { x: 1000, y: 950 }, { x: 900, y: 760 }];
/** The counter's face, under its keeper (`CLUB_BAR`: x 1460..1880, top 690). */
const BAR_FACE = [{ x: 1640, y: 660 }, { x: 1560, y: 700 }, { x: 1760, y: 640 }];
/** The doorway's steps at the front-left (`DOOR`: centre 210, top 1000). */
const DOORWAY = [{ x: 210, y: 1010 }, { x: 290, y: 1006 }, { x: 140, y: 1006 }, { x: 210, y: 990 }];
/** Close enough to a ground spot to have arrived on it (`BALANCE.clickWalk.arrivePx` is 1.5). */
const ARRIVED_PX = 4;
/** The doorway's own walk-up point (`DOOR` and the `leave` target in `club.scene.ts`). */
const DOOR_POINT = { x: 210, y: 1000 };
/** As far from a walk-up as the walker may stop and still be at it (the bar's check below). */
const AT_WALK_UP_PX = 56 * 3;
/**
 * Rendered frames a press may take to start its walk. The press is read on
 * the next step and the walker moves on the one after, so a walk under way
 * is seen within two or three; thirty means the press was refused.
 */
const START_FRAMES = 30;
/**
 * Rendered frames a walk under way may go without moving before it is called
 * stuck. A walk in slow motion still moves every frame (a runner at 4fps
 * covers MORE ground a frame, not less), so this counts frames, never time:
 * a stuck walk is caught in half a second here and in seconds on a runner,
 * and a slow one is never touched by it.
 */
const STALL_FRAMES = 30;

function currentScene(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.currentScene());
}

/**
 * Hold Sprint and a direction until the walker reports a sprinting pace,
 * read it, and let go. The keys are COMMANDS held until a state, not for a
 * time.
 */
async function sprintPace(page: Page, direction: 'ArrowLeft' | 'ArrowRight'): Promise<Pace> {
    await page.keyboard.down('Shift');
    await page.keyboard.down(direction);
    try {
        const handle = await page.waitForFunction(() => {
            const pace = (window as any).__pmdTestApi.walkerPace();
            return pace && pace.running && pace.pxPerSecond > 0 ? pace : null;
        }, undefined, { timeout: 30_000 });
        return (await handle.jsonValue()) as Pace;
    } finally {
        await page.keyboard.up(direction);
        await page.keyboard.up('Shift');
        await page.waitForFunction(() => (window as any).__pmdTestApi.walkerPace()?.pxPerSecond === 0);
    }
}

/**
 * The first of `spots` whose client point is on the canvas (nothing drawn
 * over it) and, for a tap, outside the touch deck's stick zone: a touch on
 * the canvas there is the virtual stick's, in the square as here
 * (`TouchControlsComponent.claims`).
 */
async function clientPointOnCanvas(
    page: Page,
    spots: readonly { x: number; y: number }[],
    what: string,
    forTap = false,
): Promise<ClientPoint & { spot: { x: number; y: number } }> {
    for (const spot of spots) {
        const point: ClientPoint | null = await page.evaluate(
            ({ x, y, tap }) => {
                const at = (window as any).__pmdTestApi.worldClientPoint(x, y);
                if (!at?.onCanvas || !tap) return at;
                const zone = document.querySelector('.stick-zone')?.getBoundingClientRect();
                const inZone = !!zone && zone.width > 0 && at.x >= zone.left && at.x <= zone.right && at.y >= zone.top && at.y <= zone.bottom;
                return inZone ? null : at;
            },
            { ...spot, tap: forTap },
        );
        if (point?.onCanvas) return { ...point, spot };
    }
    throw new Error(`${what}: every candidate point is off the canvas, under the HUD${forTap ? " or in the stick's zone" : ''}`);
}

/** How a click walk ended, read in the page frame by frame (`followClickWalk`). */
interface WalkEnd {
    /** It came to rest (`stopped`), or the room handed off before it did (`left`). */
    end: 'stopped' | 'left' | 'unstarted' | 'stalled';
    at: { x: number; y: number } | null;
    scene: string | null;
    frames: number;
    ms: number;
}

/**
 * Follow the walk a press just started until it is over, and say how it
 * ended.
 *
 * Bounded by PROGRESS, never by a slice of seconds (the rule
 * `helpers/walk.ts`'s header explains): it fails when the press started no
 * walk within `START_FRAMES`, or when a walk under way stops moving for
 * `STALL_FRAMES`; a walk that is merely slow runs on the test's own clock.
 * The doorway's walk was a 30s wait over a ~1,460px walk at the game
 * clock's pace AND the handoff after it, and a starved runner ran it out
 * (Build Site Images 48188431323). One in-page wait, one rendered frame a
 * read, so a frame is never missed and no round trip is spent per frame.
 */
async function followClickWalk(page: Page, how: string): Promise<WalkEnd> {
    const room = await currentScene(page);
    const outcome = await page.evaluate(
        ({ room, startFrames, stallFrames }) =>
            new Promise<WalkEnd>(resolve => {
                const api = (window as any).__pmdTestApi;
                const began = performance.now();
                let frames = 0;
                let still = 0;
                let walking = false;
                let last: { x: number; y: number } | null = api.playerPos();
                const done = (end: WalkEnd['end']) =>
                    resolve({ end, at: api.playerPos(), scene: api.currentScene(), frames, ms: Math.round(performance.now() - began) });
                const step = () => {
                    frames++;
                    if (api.currentScene() !== room) return done('left');
                    const at: { x: number; y: number } | null = api.playerPos();
                    const pace: number = api.walkerPace()?.pxPerSecond ?? 0;
                    const moved = !!at && !!last && (at.x !== last.x || at.y !== last.y);
                    last = at;
                    if (!walking) {
                        if (pace > 0 || moved) walking = true;
                        else if (frames >= startFrames) return done('unstarted');
                    } else {
                        if (pace === 0 && !moved) return done('stopped');
                        still = moved ? 0 : still + 1;
                        if (still >= stallFrames) return done('stalled');
                    }
                    requestAnimationFrame(step);
                };
                requestAnimationFrame(step);
            }),
        { room, startFrames: START_FRAMES, stallFrames: STALL_FRAMES },
    );
    // Printed, never asserted: a runner's numbers are what this is for.
    console.log(`[stadium-click-walk] ${how}: ${outcome.end} after ${outcome.frames} frames, ${outcome.ms}ms`);
    if (outcome.end === 'unstarted' || outcome.end === 'stalled') {
        const input = await page.evaluate(() => (window as any).__pmdTestApi.walkerInput());
        const clock = await page.evaluate(() => (window as any).__pmdTestApi.frameStats());
        throw new Error(
            `${how}: ${outcome.end === 'unstarted' ? `the press started no walk in ${START_FRAMES} frames` : `the walk stood still for ${STALL_FRAMES} frames`}` +
                ` at ${JSON.stringify(outcome.at)} in ${outcome.scene} · input ${JSON.stringify(input)} · clock ${JSON.stringify(clock)}`,
        );
    }
    return outcome;
}

/** A click or tap on bare floor: the walk goes there, and the walker stands on the spot. */
async function arriveOn(page: Page, spot: { x: number; y: number }, how: string): Promise<void> {
    const walk = await followClickWalk(page, how);
    const at = walk.at;
    if (walk.end !== 'stopped' || !at || Math.hypot(at.x - spot.x, at.y - spot.y) > ARRIVED_PX) {
        throw new Error(`${how}: the walker never stood on (${spot.x},${spot.y}); the walk ${walk.end} at ${JSON.stringify(at)} in ${walk.scene}`);
    }
}

/** Into the club from the Guild Grounds, through the station's real handler. */
async function intoClub(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
    await enterNorth(page);
    await waitForPlayerControl(page, 30_000);
    // Not awaited: the handler resolves after the transition it starts.
    await page.evaluate(() => {
        void (window as any).__pmdTestApi.openDistrictStation('stadium');
    });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'ClubScene');
    await requirePlayerPos(page, 'the club floor');
    await waitForPlayerControl(page, 30_000);
}

test.describe('the Stadium moves like the square (owner 2026-11-26)', () => {
    test.afterEach(({ game }, testInfo) => unfoldChatLog(game.page, testInfo));

    test('sprints at the square\'s pace, and walks to a mouse click and a tap, up to the bar and out of the door', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);
        await waitForPlayerControl(page, 30_000);

        // ── Sprint: the square's pace, then the Stadium's, in body widths ──
        expect(await currentScene(page)).toBe('HubWorldScene');
        const square = await sprintPace(page, 'ArrowRight');
        await intoClub(page);
        const stadium = await sprintPace(page, 'ArrowRight');
        console.log(`[stadium-click-walk] sprint: square ${JSON.stringify(square)}; stadium ${JSON.stringify(stadium)}`);
        expect(stadium.bodyWidthPx, 'the Stadium draws its walker ×3').toBe(square.bodyWidthPx * 3);
        expect(
            stadium.bodyWidthsPerSecond,
            `stadium ${stadium.bodyWidthsPerSecond} body widths/s against the square's ${square.bodyWidthsPerSecond}`,
        ).toBeCloseTo(square.bodyWidthsPerSecond, 6);

        // ── A real left click on bare floor ──
        const a = await clientPointOnCanvas(page, [FLOOR_SPOT_A], 'floor spot A');
        await page.mouse.click(a.x, a.y);
        await arriveOn(page, FLOOR_SPOT_A, 'left click');

        // ── A real tap on bare floor, and a tap on the bar: walk up, then it asks ──
        const cdp: CDPSession = await page.context().newCDPSession(page);
        try {
            await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
            const tap = async (point: ClientPoint) => {
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y }] });
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            };
            const b = await clientPointOnCanvas(page, FLOOR_SPOTS_B, 'floor spot B', true);
            await tap(b);
            await arriveOn(page, b.spot, 'tap');

            // The bar is across the room: the walk goes there first, and only
            // then does the bar do what [E] does there (the drink confirm).
            // `DialogService.confirm` is an alertdialog: a question the player must answer.
            const drink = page.getByRole('alertdialog');
            await expect(drink).toHaveCount(0);
            await tap(await clientPointOnCanvas(page, BAR_FACE, 'the bar', true));
            await followClickWalk(page, 'tap on the bar');
            // The walk is over; what is left is the confirm opening, not the walk.
            await expect(drink).toBeVisible({ timeout: 30_000 });
            const at = await requirePlayerPos(page, 'at the bar');
            expect(Math.hypot(at.x - 1670, at.y - 800), `asked from (${at.x},${at.y}), not at the bar`).toBeLessThan(AT_WALK_UP_PX);
            await drink.getByRole('button', { name: 'Not tonight' }).click();
            await expect(drink).toHaveCount(0);
        } finally {
            await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
            await cdp.detach();
        }
        await nextFrame(page);

        // ── A real click on the doorway: walk onto it, and out ──
        // Across the whole room from the bar, so the walk and the handoff are
        // two waits on two events: the walk followed while it makes progress,
        // then the room's handoff, which reaching the doorway starts at once.
        // The doorway is in the bottom-left corner, under the docked chat
        // log, which stays expanded at rest since #6941: folded, it fades to
        // its footer and leaves the doorway's top step clear, as a player
        // folds it to click there (unfolded again in afterEach).
        await foldChatLog(page);
        await expect
            .poll(() => clientPointOnCanvas(page, DOORWAY, 'the doorway').then(() => true, () => false), {
                message: 'the doorway never came out from under the folded chat log',
                timeout: 15_000,
            })
            .toBe(true);
        await page.mouse.click(...xy(await clientPointOnCanvas(page, DOORWAY, 'the doorway')));
        const out = await followClickWalk(page, 'click on the doorway');
        if (out.end === 'stopped') {
            const at = out.at;
            expect(at && Math.hypot(at.x - DOOR_POINT.x, at.y - DOOR_POINT.y), `the walk stopped at ${JSON.stringify(at)}, not on the doorway`)
                .toBeLessThan(AT_WALK_UP_PX);
        }
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'DistrictNorthScene');
        await requirePlayerPos(page, 'the Guild Grounds');
    });
});

function xy(point: ClientPoint): [number, number] {
    return [point.x, point.y];
}
