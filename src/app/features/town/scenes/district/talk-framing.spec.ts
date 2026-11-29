import { describe, expect, it } from 'vitest';
import { rectInClearView } from '../../../dungeon/lib/cutscene/cutscene-framing';
import type { CameraFraming, Cover, FramingView, Rect } from '../../../dungeon/lib/cutscene/cutscene-framing';
import { talkCameraFix } from './talk-framing';

/**
 * Owner R3 (2026-11-27): in the café scene Latias stood behind her own
 * portrait. A town scene's speaker is kept in the clear view, at the
 * camera's own zoom, and the camera moves only when it has to.
 */

const ZOOM = 3;
/** A 1920x1080 view with the story box and its face on the bottom right. */
const BOX: Cover = { x: 640, y: 780, width: 640, height: 260, edge: 'bottom' };
const FACE: Cover = { x: 1030, y: 560, width: 240, height: 240, edge: 'bottom' };
const VIEW: FramingView = { width: 1920, height: 1080, covers: [BOX, FACE] };

const camera = (centerX: number, centerY: number): CameraFraming => ({ centerX, centerY, zoom: ZOOM, fits: true });
const body = (x: number, y: number): Rect => ({ x: x - 20, y: y - 40, width: 40, height: 40 });

describe('talk framing', () => {
    it('leaves the camera alone when the speaker is already clear', () => {
        expect(talkCameraFix(body(800, 100), null, VIEW, camera(800, 120))).toBeNull();
    });

    it('moves a speaker out from behind the face, with the one spoken to', () => {
        const at = camera(800, 120);
        // Right of centre and low: under the face on screen.
        const latias = body(870, 200);
        const spinda = body(800, 122);
        expect(rectInClearView(latias, at, VIEW)).toBe(false);
        const fix = talkCameraFix(latias, spinda, VIEW, at);
        expect(fix).not.toBeNull();
        const moved = { ...at, ...fix! };
        expect(rectInClearView(latias, moved, VIEW)).toBe(true);
        expect(rectInClearView(spinda, moved, VIEW)).toBe(true);
    });

    it('brings an off-screen speaker into view', () => {
        const at = camera(800, 120);
        const hero = body(160, 656);
        const fix = talkCameraFix(hero, body(800, 122), VIEW, at);
        expect(rectInClearView(hero, { ...at, ...fix! }, VIEW)).toBe(true);
    });

    it('checks only "on screen" where the box is under the canvas (a phone held upright)', () => {
        const phone: FramingView = { width: 1920, height: 1080, covers: [] };
        expect(talkCameraFix(body(870, 200), null, phone, camera(800, 120))).toBeNull();
    });
});
