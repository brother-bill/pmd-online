import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../config/balance.config';
import { UI_PHONE_STORY_BOX_FRACTION } from '../../../config/ui-scale.config';
import { estimateStoryBoxCovers, topmost } from './scene-covers';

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

    it('never estimates the compact box past its cap', () => {
        const [box] = estimateStoryBoxCovers(480, 320, 1.3, { compact: true, boxDesignHeight: 400 });
        expect(box.height).toBe(320 * UI_PHONE_STORY_BOX_FRACTION);
    });
});
