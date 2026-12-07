import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { UI_PHONE_STORY_BOX_FRACTION } from '../../../../shared/config/ui-scale.config';
import { estimateStoryBoxCovers, measureHudCovers, measureHudTopBand, storyBoxAtRest, storyBoxSettling, topmost } from './scene-covers';

/**
 * The camera's guess at the story box before one has opened. A phone's box
 * is the compact one (story-text-dialog's class docblock): one line, its
 * face inside it, never more than `UI_PHONE_STORY_BOX_FRACTION` of the
 * screen — the numbers the 480x320 probe measured on 2026-10-13.
 */
describe('estimateStoryBoxCovers', () => {
    it('is the two-line box and its floating face off a phone', () => {
        const [box, face] = estimateStoryBoxCovers(1920, 1080, 3);
        expect(box.height).toBe(BALANCE.bossSceneCamera.storyBoxDesignPx * 3);
        expect(face.top).toBeLessThan(box.top);
    });

    it('is the one-line compact box, face inside, on a phone', () => {
        const covers = estimateStoryBoxCovers(480, 320, 1.3, { compact: true });
        expect(covers).toHaveLength(1);
        // 87 CSS px, measured: 27% of the screen against 45% for the box
        // and 54% of the canvas for box plus face before.
        expect(covers[0].height).toBeCloseTo(87, 0);
        expect(topmost(covers)).toBeGreaterThan(320 * 0.6);
    });

    it('keeps to the touch deck\'s band while the deck is showing (touch-deck-band.ts)', () => {
        // Upright: under the canvas strip and the chat bar, over the face buttons.
        const [upright] = estimateStoryBoxCovers(390, 844, 1.3, {
            compact: true,
            insets: { top: 342, right: 0, bottom: 212, left: 0 },
        });
        expect(upright.top).toBeGreaterThanOrEqual(342);
        expect(upright.top + upright.height).toBeLessThanOrEqual(844 - 212);
        // Sideways: the middle column, above START.
        const [sideways] = estimateStoryBoxCovers(844, 390, 1.3, {
            compact: true,
            insets: { top: 76, right: 180, bottom: 52, left: 180 },
        });
        expect(sideways.left).toBeGreaterThanOrEqual(180);
        expect(sideways.left + sideways.width).toBeLessThanOrEqual(844 - 180);
        expect(sideways.top + sideways.height).toBeLessThanOrEqual(390 - 52);
    });

    it('never estimates the compact box past its cap', () => {
        const [box] = estimateStoryBoxCovers(480, 320, 1.3, { compact: true, boxDesignHeight: 400 });
        expect(box.height).toBe(320 * UI_PHONE_STORY_BOX_FRACTION);
    });
});

/**
 * The boss camera frames around the HUD's pieces element by element, not
 * around the regions the overlay wraps them in (layout B of #3114): a
 * region is as wide as its grid area, the piece only as wide as itself.
 */
describe('measureHudCovers', () => {
    afterEach(() => document.body.replaceChildren());

    function place(tag: string, rect: { left: number; top: number; width: number; height: number }): void {
        const region = document.createElement('div');
        region.className = 'hud-region';
        const [name, cls] = tag.split('.');
        const el = document.createElement(name);
        if (cls) el.className = cls;
        el.getBoundingClientRect = () => DOMRect.fromRect({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
        region.append(el);
        document.body.append(region);
    }

    it('measures the party panel, the HP and Belly chip, the floor pill and the minimap inside their regions (doc 69 §3)', () => {
        place('section.side-panel', { left: 16, top: 16, width: 300, height: 140 });
        place('app-dungeon-vitals', { left: 500, top: 16, width: 350, height: 30 });
        place('app-dungeon-floor-pill', { left: 860, top: 16, width: 200, height: 32 });
        place('app-dungeon-minimap', { left: 1528, top: 16, width: 376, height: 256 });
        expect(measureHudCovers(document)).toEqual([
            { left: 16, top: 16, width: 300, height: 140 },
            { left: 500, top: 16, width: 350, height: 30 },
            { left: 860, top: 16, width: 200, height: 32 },
            { left: 1528, top: 16, width: 376, height: 256 },
        ]);
    });

    it('never measures the bottom bar: it folds for a scene, under the story box', () => {
        place('app-dungeon-move-cards', { left: 400, top: 900, width: 300, height: 150 });
        place('app-dungeon-minimap', { left: 1528, top: 16, width: 376, height: 256 });
        expect(measureHudCovers(document)).toEqual([{ left: 1528, top: 16, width: 376, height: 256 }]);
    });

    it('skips a piece with no box (not rendered yet, or display: none)', () => {
        place('section.side-panel', { left: 16, top: 16, width: 300, height: 64 });
        place('app-dungeon-minimap', { left: 0, top: 0, width: 0, height: 0 });
        expect(measureHudCovers(document)).toHaveLength(1);
    });
});

/**
 * The floor pill's row, stretched across the canvas: a boss scene frames its
 * cast below it, not up beside it (Calyrex on the top edge, 2026-11-04).
 */
describe('measureHudTopBand', () => {
    afterEach(() => document.body.replaceChildren());

    function pill(rect: { left: number; top: number; width: number; height: number }): void {
        const el = document.createElement('app-dungeon-floor-pill');
        el.getBoundingClientRect = () => DOMRect.fromRect({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
        document.body.append(el);
    }

    it('is the pill row across the whole canvas', () => {
        pill({ left: 548, top: 11, width: 159, height: 42 });
        expect(measureHudTopBand({ left: 0, width: 1280 }, document)).toEqual([{ left: 0, top: 11, width: 1280, height: 42 }]);
    });

    it('is nothing while the pill is not drawn', () => {
        expect(measureHudTopBand({ left: 0, width: 1280 }, document)).toEqual([]);
        pill({ left: 0, top: 0, width: 0, height: 0 });
        expect(measureHudTopBand({ left: 0, width: 1280 }, document)).toEqual([]);
    });
});

/**
 * Before a vote's reply, the boss scene waits for the question's box to stop
 * changing height (the dialog frame's `data-settling`), on the page's clock
 * and never longer than its bound.
 */
describe('storyBoxAtRest', () => {
    afterEach(() => {
        document.body.innerHTML = '';
        vi.useRealTimers();
    });

    function storyBox(settling: boolean): HTMLElement {
        const box = document.createElement('app-story-text-dialog');
        const frame = document.createElement('app-pmd-dialog-frame');
        if (settling) frame.setAttribute('data-settling', '');
        box.appendChild(frame);
        document.body.appendChild(box);
        return frame;
    }

    it('is at rest with no box, and with a box whose frame is still', async () => {
        expect(storyBoxSettling()).toBe(false);
        storyBox(false);
        expect(storyBoxSettling()).toBe(false);
        await expect(storyBoxAtRest(1000)).resolves.toBeUndefined();
    });

    it("reads only a story box's frame, not another dialog's", () => {
        const other = document.createElement('app-pmd-dialog-frame');
        other.setAttribute('data-settling', '');
        document.body.appendChild(other);
        expect(storyBoxSettling()).toBe(false);
    });

    it('waits while the frame settles and resolves once it rests', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'performance'] });
        const frame = storyBox(true);
        expect(storyBoxSettling()).toBe(true);
        let done = false;
        void storyBoxAtRest(1000).then(() => (done = true));
        await vi.advanceTimersByTimeAsync(200);
        expect(done).toBe(false);
        frame.removeAttribute('data-settling');
        await vi.advanceTimersByTimeAsync(50);
        expect(done).toBe(true);
    });

    it('gives up at its bound when the frame never rests', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'performance'] });
        storyBox(true);
        let done = false;
        void storyBoxAtRest(1000).then(() => (done = true));
        await vi.advanceTimersByTimeAsync(900);
        expect(done).toBe(false);
        await vi.advanceTimersByTimeAsync(200);
        expect(done).toBe(true);
    });
});
