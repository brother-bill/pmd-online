import { snapToScreenPixel } from './camera-pixel-grid';

/** A rectangle in world pixels. */
export interface WorldRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** What the bounds are sized against: the camera's viewport and zoom. */
export interface CameraView {
    width: number;
    height: number;
    zoom: number;
}

/**
 * Camera bounds that frame one small room: a hidden-stairs detour, or the
 * tutorial's memory room.
 *
 * Those rooms are 13×9 tiles or less and are entered from a tile against
 * the west wall. A camera that only follows the leader then shows a third
 * of the screen as the void past that wall (operator screenshot, tutorial
 * floor 2, 2026-10-17). Bounding the follow to the room fixes an axis the
 * room is larger than the view on: the leader stays followed, clamped at
 * the walls. On an axis the room is SMALLER than the view, Phaser's
 * `clampX` pins the bounds' left edge to the view's left edge, which would
 * move the whole void to the right. So that axis's bounds are widened to
 * exactly the view, centred on the room, and the scroll stops there with
 * the room in the middle.
 *
 * The start is snapped to the screen-pixel grid (`camera-pixel-grid.ts`),
 * so a scroll clamped at a bound needs no snap of its own.
 *
 * `foot`, world px, is how much of the view's foot something is drawn over (the
 * dungeon's log on a phone held upright): the follow may run on past the room by
 * that, so a leader at the bottom wall stands clear of it. What shows past the
 * wall is under what is drawn there.
 */
export function roomCameraBounds(room: WorldRect, view: CameraView, foot = 0): WorldRect {
    const axis = (start: number, size: number, viewSize: number) => {
        const span = Math.max(size, viewSize / view.zoom);
        return { start: snapToScreenPixel(start + (size - span) / 2, view.zoom), span };
    };
    const x = axis(room.x, room.width, view.width);
    const y = axis(room.y, room.height, view.height);
    return { x: x.start, y: y.start, width: x.span, height: y.span + foot };
}

/** Do two rects match, an absent one matching nothing? */
export function sameWorldRect(a: WorldRect | undefined, b: WorldRect | undefined): boolean {
    return !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/**
 * Where a camera centred on `center` comes to rest inside `roomCameraBounds`
 * — Phaser's own clamp, done ahead of time. A camera that eases onto a
 * point and THEN gets its bounds back would jump the difference on the frame
 * the bounds return; easing onto this point lands where the bounds will
 * hold it.
 */
export function clampCenterToRoom(
    center: { x: number; y: number },
    room: WorldRect,
    view: CameraView,
): { x: number; y: number } {
    const bounds = roomCameraBounds(room, view);
    const axis = (at: number, start: number, span: number, viewSize: number) => {
        const half = viewSize / view.zoom / 2;
        return Math.min(Math.max(at, start + half), Math.max(start + half, start + span - half));
    };
    return {
        x: axis(center.x, bounds.x, bounds.width, view.width),
        y: axis(center.y, bounds.y, bounds.height, view.height),
    };
}
