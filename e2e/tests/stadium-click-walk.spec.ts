import { test, expect } from '../helpers/fixtures';
import type { CDPSession, Page } from '@playwright/test';
import { enterNorth } from '../helpers/boot';
import { nextFrame, requirePlayerPos, waitForPlayerControl } from '../helpers/walk';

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

/** The walker is standing within `ARRIVED_PX` of `spot`, and still. */
async function waitForArrival(page: Page, spot: { x: number; y: number }, how: string): Promise<void> {
    await page.waitForFunction(
        ({ x, y, near }) => {
            const api = (window as any).__pmdTestApi;
            const at = api.playerPos();
            return !!at && Math.hypot(at.x - x, at.y - y) <= near && api.walkerPace()?.pxPerSecond === 0;
        },
        { ...spot, near: ARRIVED_PX },
        { timeout: 30_000 },
    ).catch(async error => {
        throw new Error(`${how}: the walker never stood on (${spot.x},${spot.y}); it is at ${JSON.stringify(await requirePlayerPos(page, how))}. ${String(error)}`);
    });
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
        await waitForArrival(page, FLOOR_SPOT_A, 'left click');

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
            await waitForArrival(page, b.spot, 'tap');

            // The bar is across the room: the walk goes there first, and only
            // then does the bar do what [E] does there (the drink confirm).
            // `DialogService.confirm` is an alertdialog: a question the player must answer.
            const drink = page.getByRole('alertdialog');
            await expect(drink).toHaveCount(0);
            await tap(await clientPointOnCanvas(page, BAR_FACE, 'the bar', true));
            await expect(drink).toBeVisible({ timeout: 30_000 });
            const at = await requirePlayerPos(page, 'at the bar');
            expect(Math.hypot(at.x - 1670, at.y - 800), `asked from (${at.x},${at.y}), not at the bar`).toBeLessThan(56 * 3);
            await drink.getByRole('button', { name: 'Not tonight' }).click();
            await expect(drink).toHaveCount(0);
        } finally {
            await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
            await cdp.detach();
        }
        await nextFrame(page);

        // ── A real click on the doorway: walk onto it, and out ──
        await page.mouse.click(...xy(await clientPointOnCanvas(page, DOORWAY, 'the doorway')));
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'DistrictNorthScene', undefined, { timeout: 30_000 });
        await requirePlayerPos(page, 'the Guild Grounds');
    });
});

function xy(point: ClientPoint): [number, number] {
    return [point.x, point.y];
}
