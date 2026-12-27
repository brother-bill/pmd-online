import type { CDPSession, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { nextFrame, walkerRested } from '../helpers/walk';
import { decodePng, type DecodedPng } from '../helpers/png';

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
 * The town is hushed for the test (`__pmdTestApi.hushChatter`), and the
 * walker stood away from every station, so the only bubble near the cut is
 * the walker's own. Standing out of earshot is not enough on its own:
 * `resetGame` leaves the walker at the square's spawn, 43 px from Ampharos
 * (earshot is 96), and an exchange he starts there in the second or two
 * before the walker is moved keeps playing its lines on the scene clock
 * wherever the walker goes. On deploy run 40291024608 "ampharos-slow" opened
 * at spawn and its second line landed mid-measurement (one line heard
 * before the count, two after). The hush cuts the exchange in flight and
 * starts no other, so the count below must not move.
 *
 * Round trips into the page are the cost here: on a software-GL runner
 * with four workers each one waits 0.3-0.5s for the main thread the game is
 * drawing on, and the test took 52.9s on run 40291024608 for twelve cuts.
 * So each wait is ONE in-page loop on frames that returns its answer (no
 * handle to read back), a cut's text size is set inside the wait that reads
 * the box, the timers are released by the next send, the cut is taken with
 * one CDP `Page.captureScreenshot` (`page.screenshot` adds three in-page
 * evaluates around the same call), and the PNG is decoded in Node
 * (`helpers/png.ts`), not in the page.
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
 * Frozen from the send until the next send (or the test's end), after the
 * last cut: an emote bubble lives 2.2s on that clock, and on a software-GL
 * runner the round trips from send to screenshot took up to 6.6s, so the
 * bubble could expire before it was photographed. Frozen, it is up for
 * exactly as long as the measurement takes. The previous line's freeze is
 * released here, in the same wait, so the scene clock runs while the send
 * throttle opens.
 */
async function sendLine(page: Page, line: (typeof LINES)[number]): Promise<void> {
    // In the page, on frames: the send throttle opens a second after the
    // last line, and the line goes the frame it does.
    const sent = await page.evaluate(async (l: (typeof LINES)[number]) => {
        const api = (window as any).__pmdTestApi;
        while (!api.chatReady()) {
            api.pauseSceneTimers(false);
            await new Promise(resolve => requestAnimationFrame(resolve));
        }
        if (!api.pauseSceneTimers(true)) return false;
        return (l.chat ? api.sendChat(l.chat) : api.playEmote(l.emote)) as boolean;
    }, line);
    expect(sent, `${line.label}: the line was refused`).toBe(true);
    if (!line.emote) return;
    // The body acts the emote out too (the heart's is a Hop), and the bubble
    // stands on the pose's own drawn top, so it rises with the gesture and
    // comes down after it. The gesture runs on the sprite's clock, not the
    // frozen one: seen to start and to end, the bubble is where it stays.
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        while (api.walkerAnimation() === 'Idle') await frame();
        while (api.walkerAnimation() !== 'Idle') await frame();
        await frame();
    });
}

/**
 * How far the walker's bubble's ink sits below its box's middle, in device
 * px, once it is at rest at text size `textScale` (a live bubble re-rasters
 * for a new preference on its next frame, so one line is measured at both).
 */
async function inkOffset(
    page: Page,
    cdp: CDPSession,
    label: string,
    textScale: number,
    settled: CameraFrame,
): Promise<number> {
    // ONE in-page wait, on rendered frames: the text size set, the bubble at
    // rest at it, then the camera and the canvas box read on the same frame.
    const { box, cam, canvas } = await page.evaluate(async (want: number) => {
        const api = (window as any).__pmdTestApi;
        if (api.uiScale() !== want) api.uiScale(want);
        for (;;) {
            const box = api.chatBubbles().find((b: { speakerId: string }) => b.speakerId === 'self')?.metrics;
            if (box && box.scale === 1 && box.textScale === want) {
                const r = document.querySelector('canvas')!.getBoundingClientRect();
                return {
                    box: box as BubbleBox,
                    cam: api.cameraFrame() as CameraFrame,
                    canvas: { x: r.x, y: r.y, width: r.width },
                };
            }
            await new Promise(resolve => requestAnimationFrame(resolve));
        }
    }, textScale);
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
    // What `page.screenshot({ clip })` sends on Chromium (DPR 1, no pinch
    // zoom, so its clip scale is 1), without its in-page prepare and restore.
    const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        clip: { ...inner, scale: 1 },
        captureBeyondViewport: false,
    });
    const png = Buffer.from(data, 'base64');
    // Decoded here, not in the page: a decode in the page is ~0.6s a cut
    // on a software-GL runner, on the main thread the game draws on.
    const rows = inkRows(decodePng(png));
    expect(rows.top, `${label}: no ink inside the bubble`).toBeGreaterThan(0);
    expect(rows.bottom, `${label}: the ink reaches the box's bottom edge`).toBeLessThan(rows.height);
    return (rows.top + rows.bottom) / 2 - rows.height / 2;
}

/** The first and last rows holding ink, by colour against the interior's fill. */
function inkRows({ width, height, rgba }: DecodedPng): { top: number; bottom: number; height: number } {
    // The fill is the interior's corner texel (opaque, never ink).
    const fill = [rgba[0], rgba[1], rgba[2]];
    let top = -1;
    let bottom = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const d = Math.abs(rgba[i] - fill[0]) + Math.abs(rgba[i + 1] - fill[1]) + Math.abs(rgba[i + 2] - fill[2]);
            if (d > 60) {
                if (top < 0) top = y;
                bottom = y + 1;
                break;
            }
        }
    }
    return { top, bottom, height };
}

test.describe('bubble glyphs sit in the middle of the box', () => {
    test('chat lines and emotes, plain text and emoji, at both text sizes', async ({ game }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        // The town hushed, and the exchange in flight cut, before anything
        // is counted: one opened at spawn plays on otherwise, out of earshot
        // or not.
        const start = await page.evaluate(at => {
            const api = (window as any).__pmdTestApi;
            return { hushed: api.hushChatter(true), placed: api.placeWalker(at.x, at.y) };
        }, QUIET_SPOT);
        expect(start, 'the town would not hush, or the walker could not be placed').toEqual({ hushed: true, placed: true });
        await walkerRested(page);
        const settled = await cameraSettled(page);
        const { heard, preference } = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return { heard: api.hubChatter().length as number, preference: api.uiScale() as number };
        });
        const measured: string[] = [];
        const cdp = await page.context().newCDPSession(page);
        try {
            for (const line of LINES) {
                await sendLine(page, line);
                for (const textScale of [1, 2]) {
                    const offset = await inkOffset(page, cdp, line.label, textScale, settled);
                    measured.push(`x${textScale} ${line.label}: ${offset.toFixed(2)}`);
                    expect
                        .soft(Math.abs(offset), `text size ×${textScale}, ${line.label}: ink ${offset} px off the middle`)
                        .toBeLessThanOrEqual(MAX_OFFSET_DEVICE_PX);
                }
            }
        } finally {
            await cdp.detach();
            await page.evaluate(v => {
                const api = (window as any).__pmdTestApi;
                api.pauseSceneTimers(false);
                api.uiScale(v);
                api.hushChatter(false);
            }, preference);
            console.log(`[ink-centre] ${measured.join('; ')}`);
        }
        // Nobody else spoke over the cut: the measurement is the walker's own bubble.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.hubChatter().length)).toBe(heard);
    });
});
