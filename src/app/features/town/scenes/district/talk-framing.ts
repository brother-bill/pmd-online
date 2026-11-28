import type Phaser from 'phaser';
import {
    cssToViewRect,
    frameCast,
    frameSpeaker,
    rectInClearView,
} from '../../../dungeon/lib/cutscene/cutscene-framing';
import type { CameraFraming, Cover, FramingView, Rect } from '../../../dungeon/lib/cutscene/cutscene-framing';
import { measureStoryBoxCovers } from '../../../dungeon/lib/cutscene/scene-covers';
import type { TalkBody } from '../../../../shared/lib/cutscene-stage/talk-staging';

/**
 * The town half of talk staging's framing (owner R3, 2026-11-27: Latias sat
 * behind her own portrait in the café scene): a speaking actor is never
 * covered by the story box or the face floating over it, nor off screen.
 *
 * The rule is the dungeon's (`cutscene-framing.ts`, `scene-covers.ts`), run
 * at the camera's own zoom: a town scene never zooms to frame. When the
 * speaker is already in the clear view the camera stays where the script
 * put it. Otherwise it moves the least it can: the speaker with the one
 * spoken to, when both fit the clear strip, else the speaker alone
 * (`frameSpeaker`). On a phone held upright the box sits in the band under
 * the canvas (`PmdBandSheetDirective`), so it covers nothing there and only
 * "on screen" is checked: the framing never chases a box the canvas does
 * not hold.
 */

/** World px kept clear round the pair: a sprite's frame is already padded. */
export const TALK_FRAME_MARGIN_PX = 8;

/**
 * Where the camera's centre goes so `speaker` stands in the clear view, or
 * null when it already does (or the view is empty).
 */
export function talkCameraFix(
    speaker: Rect,
    addressee: Rect | null,
    view: FramingView,
    camera: CameraFraming,
    marginPx = TALK_FRAME_MARGIN_PX,
): { centerX: number; centerY: number } | null {
    if (!(view.width > 0) || !(view.height > 0) || !(camera.zoom > 0)) return null;
    if (rectInClearView(speaker, camera, view)) return null;
    const tuning = { baseZoom: camera.zoom, minZoom: camera.zoom, zoomStep: 0, marginPx };
    const pair = addressee ? frameCast([speaker, addressee], view, tuning) : null;
    if (pair?.fits) return { centerX: pair.centerX, centerY: pair.centerY };
    const alone = frameSpeaker(speaker, view, camera.zoom, marginPx);
    return { centerX: alone.centerX, centerY: alone.centerY };
}

/** The story box and its face over `canvas`, as the camera's bottom covers; null before a box is open. */
export function measureTalkCovers(camera: Phaser.Cameras.Scene2D.Camera, canvas: HTMLCanvasElement | null): Cover[] | null {
    if (!canvas || typeof document === 'undefined') return null;
    const rects = measureStoryBoxCovers(document);
    if (rects.length === 0) return null;
    const box = canvas.getBoundingClientRect();
    return rects.flatMap(rect => {
        const at = cssToViewRect(rect, box, camera.width, camera.height);
        return at ? [{ ...at, edge: 'bottom' as const }] : [];
    });
}

/** How many frames a line waits for its box to open before framing on screen alone. */
const BOX_WAIT_FRAMES = 30;
/** The ease to the fixed framing. */
const TALK_PAN_MS = 350;

/**
 * One line's framing, retried each frame until the story box has opened
 * (its size is only known then) and no pan of the script's is running.
 */
export class TalkFraming {
    private pending: { speaker: TalkBody; addressee: TalkBody | null; frames: number } | null = null;

    constructor(
        private readonly camera: () => Phaser.Cameras.Scene2D.Camera | null,
        private readonly canvas: () => HTMLCanvasElement | null,
        private readonly reducedMotion: () => boolean,
    ) {}

    /** A new line: frame its speaker. */
    line(speaker: TalkBody, addressee: TalkBody | null): void {
        this.pending = { speaker, addressee, frames: 0 };
    }

    step(): void {
        const job = this.pending;
        const camera = this.camera();
        if (!job || !camera) return;
        // A camera following the walker is the script's choice of shot.
        if ((camera as unknown as { _follow?: unknown })._follow) {
            this.pending = null;
            return;
        }
        if (camera.panEffect.isRunning) return;
        // One still walking on calls out from where the script put it; frame them once they stand.
        if (job.speaker.busy?.()) return;
        job.frames += 1;
        const covers = measureTalkCovers(camera, this.canvas());
        if (!covers && job.frames < BOX_WAIT_FRAMES) return;
        this.pending = null;
        const speaker = job.speaker.bounds?.();
        if (!speaker) return;
        const view: FramingView = { width: camera.width, height: camera.height, covers: covers ?? [] };
        const at: CameraFraming = { centerX: camera.midPoint.x, centerY: camera.midPoint.y, zoom: camera.zoom, fits: true };
        const fix = talkCameraFix(speaker, job.addressee?.bounds?.() ?? null, view, at);
        if (!fix) return;
        if (this.reducedMotion()) camera.centerOn(fix.centerX, fix.centerY);
        else camera.pan(fix.centerX, fix.centerY, TALK_PAN_MS, 'Sine.easeInOut');
    }

    clear(): void {
        this.pending = null;
    }
}
