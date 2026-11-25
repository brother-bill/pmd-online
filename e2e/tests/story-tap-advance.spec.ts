import type { CDPSession, Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { nextFrame } from '../helpers/walk';
import { awaitStoryLine, lineState } from '../helpers/story-line-state';

/**
 * A tap or click anywhere on the page reads a story line on, not only one on
 * the box (owner, 2026-10-22): the page margin around the canvas on a
 * desktop, the canvas itself, and on a phone the screen outside the canvas,
 * where the thumb rests: held upright in town that is the touch deck under
 * the canvas, which fills the screen above it since #1728.
 *
 * What only a browser shows is the seam. A real click or a real touch goes
 * through the CDK's backdrop, a browser that turns one touch into touch,
 * pointer and compat mouse events plus ONE click, and the document listener
 * `StoryTapAdvanceService` installs. Which taps count (controls, other panes,
 * the press that opened the box, stacked boxes) is unit-pinned in
 * `story-tap-advance.service.spec.ts`, and the box's half (the typewriter
 * rule, an open choice, the backdrop no longer dismissing) in
 * `story-tap-advance.spec.ts`.
 *
 * The box is `__pmdTestApi.sayStory`'s, opened as flavour text is: dismissable,
 * so the first tap on its backdrop used to CLOSE it. Each line is long enough
 * that its crawl (25ms a character, ~5s) is still running when the first tap
 * lands, so every line asserts the typewriter rule: the first tap finishes
 * the line and leaves it up, the second reads on. Every wait is the in-page
 * story-line wait the readers use (`helpers/story-line-state.ts`), no poll.
 *
 * Shared page: the phone is a live viewport change with touch emulated in
 * place (`Emulation.setTouchEmulationEnabled`, what Playwright's `hasTouch`
 * sends), as `quiz` and `stadium-exit` do, and the fixture puts the viewport
 * back.
 */

test.describe.configure({ mode: 'serial' });

const CRAWL = 'The tide has turned and the gulls have gone quiet over the cliffs, and somewhere past the ' +
    'rocks a light is blinking out a message nobody on the beach can read, slow and patient, as if whoever ' +
    'sends it has all night';
const LINES = [`${CRAWL}. First.`, `${CRAWL}. Second.`];

/** How long one press may take to be answered: `advanceReadyLine`'s bound. */
const LINE_ANSWER_MS = 10_000;

/** Somewhere to put a finger: a point, and what is under it. */
interface TapPoint { x: number; y: number; hit: string }

/**
 * In the page: a point to tap that is off the story box and on no control,
 * either on the page OUTSIDE the canvas (`margin`: the widest band beside it,
 * clear of the box) or ON the canvas, clear of the box. A string is the
 * reason there is none. Serialised into the page, so it closes over nothing.
 *
 * Clear of the box, not above it: on a phone held upright the town's canvas
 * fills the screen down to the touch deck (`PORTRAIT_FILL_SCENES`, #1728),
 * the box sits at the canvas's foot, and the page outside the canvas is the
 * deck UNDER the box, where the thumb rests.
 */
function tapPoint(where: 'margin' | 'canvas'): TapPoint | string {
    const canvas = document.querySelector('#game-container canvas')?.getBoundingClientRect();
    const box = document.querySelector('app-story-text-dialog');
    if (!canvas || !box) return 'no canvas or no story box';
    // The box's rows, its floating portrait included. Only what draws a box
    // counts: an element with none (the frame's empty header, `display:
    // none`) reports a rect of 0,0 and would stretch the box to the top of
    // the page.
    const rects = [box, ...box.querySelectorAll('*')].map(el => el.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
    const boxTop = Math.min(...rects.map(r => r.top));
    const boxBottom = Math.max(...rects.map(r => r.bottom));
    // The stretches of rows lo..hi the box leaves free: one, two or none.
    const clear = (lo: number, hi: number) =>
        [[lo, Math.min(hi, boxTop)], [Math.max(lo, boxBottom), hi]].filter(([a, b]) => b > a);
    const band = (x: number, width: number) => ([lo, hi]: number[]) => ({ x, y: (lo + hi) / 2, size: Math.min(width, hi - lo) });
    const [w, h] = [innerWidth, innerHeight];
    const bands = where === 'canvas'
        ? clear(canvas.top, canvas.bottom).map(band(canvas.left + canvas.width / 2, canvas.width))
        : [
            ...clear(0, canvas.top).map(band(w / 2, w)),
            ...clear(canvas.bottom, h).map(band(w / 2, w)),
            ...clear(0, h).map(band(canvas.left / 2, canvas.left)),
            ...clear(0, h).map(band((canvas.right + w) / 2, w - canvas.right)),
        ];
    const best = bands.sort((a, b) => b.size - a.size)[0];
    if (!best || best.size < 16) return `no room to tap (${where}): canvas ${JSON.stringify(canvas)}, box rows ${boxTop}..${boxBottom}, ${JSON.stringify(bands)}`;
    const hit = document.elementFromPoint(best.x, best.y);
    if (!hit) return `nothing under ${best.x},${best.y}`;
    const onCanvas = best.x >= canvas.left && best.x <= canvas.right && best.y >= canvas.top && best.y <= canvas.bottom;
    if ((where === 'margin') === onCanvas) return `${where} point ${best.x},${best.y} is ${onCanvas ? 'on' : 'off'} the canvas`;
    if (box.contains(hit) || hit.closest('button, a, input, select, textarea, [role="button"]')) {
        return `the point is on the box or a control: ${hit.outerHTML.slice(0, 120)}`;
    }
    return { x: best.x, y: best.y, hit: `${hit.tagName.toLowerCase()}.${hit.className}` };
}

async function findTapPoint(page: Page, where: 'margin' | 'canvas'): Promise<TapPoint> {
    const point = await page.evaluate(tapPoint, where);
    if (typeof point === 'string') throw new Error(point);
    return point;
}

/**
 * Read the line on screen with two taps from `tap`, by the readers' own
 * in-page waits: the box's line captured while it types, then 'typed' (the
 * first tap finished the crawl and the line is still up) and 'answered' (the
 * second read it on). `next`: the line that must follow, or null for the box
 * closing.
 */
async function readByTaps(page: Page, tap: () => Promise<void>, next: string | null): Promise<void> {
    const token = `${Date.now()}:${Math.random()}`;
    let captured: string;
    do {
        captured = await page.evaluate(awaitStoryLine, { token, beat: null, sliceMs: 1_000, shows: null });
    } while (captured === 'waiting');
    expect(captured, 'the line was captured while its crawl still ran').toBe('typing');

    await tap();
    const typed = await page.waitForFunction(lineState, { want: 'typed' as const, shows: null }, { timeout: LINE_ANSWER_MS });
    expect(await typed.jsonValue(), 'the first tap finishes the line and leaves it up').toBe('ready');

    await tap();
    await page.waitForFunction(lineState, { want: 'answered' as const, shows: null }, { timeout: LINE_ANSWER_MS });
    const box = page.locator('app-story-text-dialog');
    if (next === null) {
        await expect(box, 'the second tap on the last line closes the box').toHaveCount(0);
    } else {
        expect(await box.locator('.story-line-sizer').getAttribute('data-text'), 'the second tap reads on').toBe(next);
    }
}

async function sayStory(page: Page): Promise<void> {
    await page.evaluate(lines => (window as any).__pmdTestApi.sayStory(lines), LINES);
    await expect(page.locator('app-story-text-dialog')).toBeVisible();
}

test.describe('a tap anywhere on the page reads a story line on', () => {
    test('desktop: a click on the page margin, then on the canvas', async ({ game }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        // Taller than 16:9, so the canvas is letterboxed with page above and
        // below it, as on most desktop windows.
        await page.setViewportSize({ width: 1280, height: 960 });
        await nextFrame(page);
        await sayStory(page);

        const margin = await findTapPoint(page, 'margin');
        await readByTaps(page, () => page.mouse.click(margin.x, margin.y), LINES[1]);

        const canvas = await findTapPoint(page, 'canvas');
        await readByTaps(page, () => page.mouse.click(canvas.x, canvas.y), null);
    });

    test('phone: a tap outside the canvas, on the deck under the box', async ({ game }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        await page.setViewportSize({ width: 390, height: 844 });
        const cdp: CDPSession = await page.context().newCDPSession(page);
        try {
            await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
            // The square is a portrait fill scene: once the page hears the
            // touch screen, the canvas grows down to the deck. Wait for that
            // in the page, so the box opens over the layout a player holds
            // and not the 16:9 strip it replaces.
            await page.waitForFunction(() => {
                const canvas = document.querySelector('#game-container canvas')?.getBoundingClientRect();
                const deck = document.querySelector('app-touch-controls')?.getBoundingClientRect();
                return !!canvas && !!deck && Math.abs(deck.top - canvas.bottom) <= 1;
            }, undefined, { timeout: LINE_ANSWER_MS });
            await sayStory(page);

            // Off the canvas is the touch deck, under the box: its controls
            // are behind the dialog's backdrop, which takes the tap.
            const outside = await findTapPoint(page, 'margin');
            expect(outside.hit, 'the tap lands on the backdrop over the deck').toContain('cdk-overlay-backdrop');
            // A real touch: the browser makes the pointer, touch and compat
            // mouse events and the one click itself, as `Touchscreen.tap` does.
            const tap = async () => {
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: outside.x, y: outside.y }] });
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            };
            await readByTaps(page, tap, LINES[1]);
            await readByTaps(page, tap, null);
        } finally {
            await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
            await cdp.detach();
        }
    });
});
