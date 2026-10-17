import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { nextFrame } from './walk';

/**
 * The move wheel (hold Q, or tap the L pill on touch), as both of its e2e
 * homes drive it: `move-wheel.spec.ts` measures it on a desktop at two UI
 * sizes, and `ui-scale-probe.spec.ts`'s portrait phone runs `phoneMoveWheel`
 * after its own HUD checks, on the dungeon floor it has already entered.
 */

export interface SpokeRect {
    dir?: string;
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Rendered rects of the four spokes, in real screen pixels. */
export async function spokeRects(page: Page): Promise<SpokeRect[]> {
    return page.evaluate(() =>
        [...document.querySelectorAll('.wheel .spoke')].map(el => {
            const r = el.getBoundingClientRect();
            const dir = [...el.classList].find(c =>
                ['up', 'right', 'down', 'left'].includes(c),
            );
            return { dir, x: r.x, y: r.y, w: r.width, h: r.height };
        }),
    );
}

export function overlaps(
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number },
): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * The leader's move slots arrive with the first entity sync, a tick or two
 * after `dungeonActive` flips. Reading PP before then yields undefined.
 */
async function waitForMoveSlots(page: Page): Promise<number> {
    await page.waitForFunction(
        () =>
            ((window as any).__pmdTestApi.dungeonState().player?.moveSlots?.[0]?.currentPp ??
                0) > 0,
        { timeout: 30_000 },
    );
    return page.evaluate(
        () => (window as any).__pmdTestApi.dungeonState().player.moveSlots[0].currentPp as number,
    );
}

/**
 * Open the wheel by TAPPING the L pill, retrying the whole gesture.
 * tryOpen() declines outside the player phase and says nothing, so under
 * parallel load the tap can land on an enemy turn and simply do nothing.
 */
async function tapOpenWheel(page: Page): Promise<void> {
    const lPill = page
        .locator('app-touch-controls .shoulder-l, app-touch-controls .pill.shoulder-l')
        .first();
    await expect(async () => {
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            { timeout: 5_000 },
        );
        await lPill.tap();
        await expect(page.locator('.wheel')).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 45_000 });
}

/**
 * The wheel on a phone: it fills the screen, a tap outside it cancels, and a
 * tapped spoke casts. Needs a touch context standing on a dungeon floor.
 *
 * On a phone the wheel used to be unusable: it only closed on a direction
 * from the stick or d-pad, so casting meant holding one finger on the L/R
 * pill while a second worked the stick. The wheel now latches open on touch
 * and each spoke is a direct tap target — one finger, on the move you want.
 *
 * All three in that order: the cancel spends no turn, so the same player
 * phase takes the cast. The layout is the same CSS whichever input opened
 * it, so the touch-opened wheel is the one measured.
 */
export async function phoneMoveWheel(page: Page): Promise<void> {
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
        { timeout: 20_000 },
    );
    const ppBefore = await waitForMoveSlots(page);

    // Tap (not hold) the L pill — on touch this LATCHES the wheel open.
    await tapOpenWheel(page);

    // It must stay open after the finger lifts — that is the latch. The
    // thing to let happen is the POINTERUP being processed, which is a
    // frame, not 400ms: a hold would have closed the wheel on that frame
    // and a latch does not.
    await nextFrame(page);
    await nextFrame(page);
    await expect(page.locator('.wheel')).toBeVisible();

    // ── the layout ──
    const wheel = await page.locator('.wheel').boundingBox();
    const nameSize = await page.evaluate(() => {
        const el = document.querySelector('.wheel .spoke .move');
        return el ? parseFloat(getComputedStyle(el).fontSize) : 0;
    });
    const rects = await spokeRects(page);
    const vp = page.viewportSize()!;

    // The wheel renders OUTSIDE the HUD's design box now, so it is sized
    // against the real viewport — no longer capped by the 390x180 canvas
    // strip that portrait gives the HUD.
    expect(wheel!.width, 'move wheel narrower than the phone').toBeGreaterThan(
        Math.min(vp.width, vp.height) * 0.7,
    );
    // 14px x MIN_UI_MAGNIFICATION (1.3) = 18.2px is what the model
    // guarantees here — a portrait phone's raw fit sits under the floor,
    // so this is the floor's own number, measured. It read 12px before
    // the wheel was converted (`clamp(12px, 2.2vmin, 19px)` on a 390px
    // viewport resolves to the clamp's minimum).
    expect(nameSize, 'move wheel name under the floor').toBeGreaterThanOrEqual(16);
    expect(rects).toHaveLength(4);
    for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
            expect(overlaps(rects[i], rects[j]), `${rects[i].dir} overlaps ${rects[j].dir}`).toBe(
                false,
            );
        }
    }
    // Every spoke must be fully on screen — a magnified wheel used to
    // push the top/bottom ones outside the clipped overlay box.
    for (const r of rects) {
        expect(r.x, `${r.dir} clipped left`).toBeGreaterThanOrEqual(0);
        expect(r.y, `${r.dir} clipped top`).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w, `${r.dir} clipped right`).toBeLessThanOrEqual(vp.width);
        expect(r.y + r.h, `${r.dir} clipped bottom`).toBeLessThanOrEqual(vp.height);
    }

    // ── a tap outside the spokes cancels without casting ──
    // A CORNER of the backdrop. It used to be (195, 60) — dead centre,
    // near the top — which stopped being backdrop the moment the wheel
    // grew to fill the screen and the 'up' spoke moved to the top edge.
    // The corners are the part of a compass no spoke can ever reach.
    await page.locator('.wheel-backdrop').tap({ position: { x: 8, y: 8 } });
    await expect(page.locator('.wheel')).toHaveCount(0, { timeout: 5_000 });
    expect(
        await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().player?.moveSlots?.[0]?.currentPp,
        ),
        'the cancel spent PP',
    ).toBe(ppBefore);

    // ── one finger, straight onto the move ──
    await tapOpenWheel(page);
    await page.locator('.wheel .spoke.up').tap();

    // The wheel closes and the move actually fired (PP spent).
    await expect(page.locator('.wheel')).toHaveCount(0, { timeout: 5_000 });
    await expect
        .poll(
            () =>
                page.evaluate(
                    () =>
                        (window as any).__pmdTestApi.dungeonState().player?.moveSlots?.[0]
                            ?.currentPp,
                ),
            { timeout: 15_000 },
        )
        .toBeLessThan(ppBefore);
}
