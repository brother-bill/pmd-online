import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { nextFrame, walkerRested } from '../helpers/walk';

/**
 * A bubble's glyphs sit in the MIDDLE of its box, emoji included (owner
 * 2026-10-25: "emoji in chat and speech bubbles sit slightly below centre",
 * everywhere a bubble shows one).
 *
 * The bubble used to size its box from the label's font box and pin the
 * text by its bottom edge, so the box's round-up to a whole frame px all
 * went above the text, and an emoji's font box is its colour font's, with a
 * transparent margin that is not even (`ink-bounds.ts` has the numbers).
 * `speech-bubble.ts` (10) now centres the rows the raster really inks.
 *
 * **Why a browser.** The fault lives in the platform's colour-emoji font and
 * in how a real raster lands on device pixels; a spec double has neither.
 * So this reads the SCREEN: each line is bubbled over the walker, the box's
 * interior is cut from a screenshot, and the inked rows inside it are found
 * by colour. Their middle has to be within half a device pixel of the
 * interior's middle, which is the best whole pixels allow (an odd ink height
 * in an even box cannot do better) and what the old layout missed by a whole
 * pixel at 1280×720 with the text size raised, and at 1920×1080 on every
 * plain line. A plain Pokemon-MD line is in the list on purpose: it was
 * already centred at this size, and must stay exactly where it was.
 *
 * The walker is stood away from every station first: town chatter bubbles
 * from a station within `hubChatterRadiusPx`, and a second bubble over the
 * cut would be measured as ink.
 */

/** Device px per CSS px here: the shared page is DPR 1. */
const MAX_OFFSET_DEVICE_PX = 0.5;

/** Clear of every station's chatter radius in the default square. */
const QUIET_SPOT = { x: 560, y: 400 };

const LINES: readonly { label: string; chat?: string; emote?: string }[] = [
    { label: 'plain text', chat: 'Hello!' },
    { label: 'descenders', chat: 'happy gyp' },
    { label: 'text + note', chat: 'Hi ♪' },
    { label: 'emoji alone', chat: '😀' },
    { label: 'text + emoji', chat: 'gg 👍 wp' },
    { label: 'heart emote', emote: 'emoji.heart' },
];

interface BubbleBox {
    textScale: number;
    boxLeft: number;
    boxTop: number;
    boxW: number;
    boxH: number;
    unit: number;
    scale: number;
}

interface CameraFrame {
    zoom: number;
    width: number;
    worldView: { x: number; y: number };
}

/**
 * The camera on the walker, and still. Snapped (`__pmdTestApi.snapCamera`),
 * never waited for: the follow lerp closes a tenth of the gap a FRAME, so
 * coming to rest takes ~90 frames, and on a software-GL runner drawing 5-7
 * fps that is longer than any poll (deploy run 40281502973). Snapped, the
 * camera is on its target this frame, and two reads a frame apart are
 * exactly equal.
 */
async function cameraSettled(page: Page): Promise<CameraFrame> {
    expect(await page.evaluate(() => (window as any).__pmdTestApi.snapCamera()), 'the camera follows nobody').not.toBeNull();
    await nextFrame(page);
    const first: CameraFrame = await page.evaluate(() => (window as any).__pmdTestApi.cameraFrame());
    await nextFrame(page);
    const second: CameraFrame = await page.evaluate(() => (window as any).__pmdTestApi.cameraFrame());
    expect(second.worldView, 'the camera moved after it was snapped onto the walker').toEqual(first.worldView);
    return second;
}

/**
 * Bubble `line` over the walker with the scene's timers frozen.
 *
 * Frozen from before the send until the caller releases them, after the
 * last cut: an emote bubble lives 2.2s on that clock, and on a software-GL
 * runner the round trips from send to screenshot took up to 6.6s, so the
 * bubble could expire before it was photographed. Frozen, it is up for
 * exactly as long as the measurement takes.
 */
async function sendLine(page: Page, line: (typeof LINES)[number]): Promise<void> {
    // In the page, on frames: the send throttle opens a second after the
    // last line, and the line goes the frame it does.
    const handle = await page.waitForFunction((l: (typeof LINES)[number]) => {
        const api = (window as any).__pmdTestApi;
        if (!api.chatReady()) return null;
        if (!api.pauseSceneTimers(true)) return { sent: false };
        return { sent: l.chat ? api.sendChat(l.chat) : api.playEmote(l.emote) };
    }, line);
    const { sent } = (await handle.jsonValue()) as { sent: boolean };
    await handle.dispose();
    expect(sent, `${line.label}: the line was refused`).toBe(true);
}

/**
 * How far the walker's bubble's ink sits below its box's middle, in device
 * px, once it is at rest at text size `textScale` (a live bubble re-rasters
 * for a new preference on its next frame, so one line is measured at both).
 */
async function inkOffset(page: Page, label: string, textScale: number, settled: CameraFrame): Promise<number> {
    // ONE in-page wait, on rendered frames: the bubble at rest at this text
    // size, then the camera and the canvas box read on the same frame.
    // Separate round trips cost ~0.2s each on a busy software-GL runner.
    const ready = await page.waitForFunction(
        (want: number) => {
            const api = (window as any).__pmdTestApi;
            const box = api.chatBubbles().find((b: { speakerId: string }) => b.speakerId === 'self')?.metrics;
            if (!box || box.scale !== 1 || box.textScale !== want) return null;
            const r = document.querySelector('canvas')!.getBoundingClientRect();
            return { box, cam: api.cameraFrame(), canvas: { x: r.x, y: r.y, width: r.width } };
        },
        textScale,
    );
    const { box, cam, canvas } = (await ready.jsonValue()) as {
        box: BubbleBox;
        cam: CameraFrame;
        canvas: { x: number; y: number; width: number };
    };
    await ready.dispose();
    expect(cam.worldView, `${label}: the camera moved while the bubble was up`).toEqual(settled.worldView);
    const b = box;
    // World px → page CSS px (DPR 1, so device px too).
    const k = (cam.zoom * canvas.width) / cam.width;
    const toX = (wx: number) => canvas.x + (wx - cam.worldView.x) * k;
    const toY = (wy: number) => canvas.y + (wy - cam.worldView.y) * k;
    // The interior: inside the one-unit ink border top and bottom, and in
    // from the rounded corners at the sides.
    const inner = {
        x: Math.round(toX(b.boxLeft + 3 * b.unit)),
        y: Math.round(toY(b.boxTop + b.unit)),
        width: Math.round((b.boxW - 6 * b.unit) * k),
        height: Math.round((b.boxH - 2 * b.unit) * k),
    };
    const png = await page.screenshot({ clip: inner });
    const rows = await page.evaluate(async b64 => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = document.createElement('canvas');
        c.width = bitmap.width;
        c.height = bitmap.height;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        const { data } = ctx.getImageData(0, 0, c.width, c.height);
        // The fill is the interior's corner texel (opaque, never ink).
        const fill = [data[0], data[1], data[2]];
        let top = -1;
        let bottom = -1;
        for (let y = 0; y < c.height; y++) {
            for (let x = 0; x < c.width; x++) {
                const i = (y * c.width + x) * 4;
                const d = Math.abs(data[i] - fill[0]) + Math.abs(data[i + 1] - fill[1]) + Math.abs(data[i + 2] - fill[2]);
                if (d > 60) {
                    if (top < 0) top = y;
                    bottom = y + 1;
                    break;
                }
            }
        }
        return { top, bottom, height: c.height };
    }, png.toString('base64'));
    expect(rows.top, `${label}: no ink inside the bubble`).toBeGreaterThan(0);
    expect(rows.bottom, `${label}: the ink reaches the box's bottom edge`).toBeLessThan(rows.height);
    return (rows.top + rows.bottom) / 2 - rows.height / 2;
}

test.describe('bubble glyphs sit in the middle of the box', () => {
    test('chat lines and emotes, plain text and emoji, at both text sizes', async ({ game }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        expect(await page.evaluate(at => (window as any).__pmdTestApi.placeWalker(at.x, at.y), QUIET_SPOT)).toBe(true);
        await walkerRested(page);
        const settled = await cameraSettled(page);
        const heard = await page.evaluate(() => (window as any).__pmdTestApi.hubChatter().length);
        const preference = await page.evaluate(() => (window as any).__pmdTestApi.uiScale());
        const measured: string[] = [];
        try {
            for (const line of LINES) {
                await sendLine(page, line);
                try {
                    for (const textScale of [1, 2]) {
                        await page.evaluate(v => (window as any).__pmdTestApi.uiScale(v), textScale);
                        const offset = await inkOffset(page, line.label, textScale, settled);
                        measured.push(`x${textScale} ${line.label}: ${offset.toFixed(2)}`);
                        expect
                            .soft(Math.abs(offset), `text size ×${textScale}, ${line.label}: ink ${offset} px off the middle`)
                            .toBeLessThanOrEqual(MAX_OFFSET_DEVICE_PX);
                    }
                } finally {
                    await page.evaluate(() => (window as any).__pmdTestApi.pauseSceneTimers(false));
                }
            }
        } finally {
            await page.evaluate(v => (window as any).__pmdTestApi.uiScale(v), preference);
            console.log(`[ink-centre] ${measured.join('; ')}`);
        }
        // Nobody else spoke over the cut: the measurement is the walker's own bubble.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.hubChatter().length)).toBe(heard);
    });
});
