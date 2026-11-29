/**
 * The follow camera's hand-back: where a camera that follows a target sits
 * on its first frame, and a per-frame trace that can prove a hand-back did
 * not jump (owner playtest 2026-11-29, build 2026.11.29+1c3040c: in the
 * tutorial Tiny Woods the camera eased onto the Partner's tip, eased back,
 * then jumped the moment the player had control again).
 *
 * Phaser 4's follow, per frame (`Camera#preRender`):
 *
 *     scroll = lerp(scroll, target - followOffset - size * origin, lerp)
 *
 * then clamped to the bounds. `startFollow(target, round, lerpX, lerpY,
 * offsetX = 0, offsetY = offsetX)` does two more things: it WRITES
 * `followOffset` (0 when the offsets are left out) and it SNAPS the scroll
 * to the rest point at once. The dungeon frames its leader above the HUD's
 * bottom bar with a follow offset (`hud-bar-framing.ts`), so a re-armed
 * follow that left the offsets out snapped the camera onto the leader's
 * own center, and the next frame's `frameHudBar` put the offset back for
 * the lerp to glide over: a jump down and a slide back up, at every
 * hand-back (a tip, a floor encounter, a boss scene's release, a leader
 * switch, a warp). The fix keeps the offset through every re-arm
 * (`followDungeonLeader`), and a return pan ends on `followRestCenter`.
 */

/** The slice of a Phaser camera this reads (structural, for the spec). */
export interface FollowRestCamera {
    scrollX: number;
    scrollY: number;
    width: number;
    height: number;
    originX: number;
    originY: number;
    followOffset: { x: number; y: number };
    useBounds?: boolean;
    clampX?(x: number): number;
    clampY?(y: number): number;
}

/**
 * The scroll the follow comes to rest on for a target at `target`:
 * `target - followOffset - size * origin`, clamped to the bounds as
 * `preRender` clamps it. `startFollow` snaps to exactly this.
 */
export function followRestScroll(camera: FollowRestCamera, target: { x: number; y: number }): { x: number; y: number } {
    let x = target.x - camera.followOffset.x - camera.width * camera.originX;
    let y = target.y - camera.followOffset.y - camera.height * camera.originY;
    if (camera.useBounds && camera.clampX && camera.clampY) {
        x = camera.clampX(x);
        y = camera.clampY(y);
    }
    return { x, y };
}

/**
 * The point a pan must end on (`camera.pan`'s and `centerOn`'s argument:
 * the center of the view) so the follow takes over without moving:
 * `followRestScroll` plus half the view. With no bounds this is
 * `target - followOffset`; with bounds it is the clamped center, which a
 * clamped `centerOn` lands on exactly.
 */
export function followRestCenter(camera: FollowRestCamera, target: { x: number; y: number }): { x: number; y: number } {
    const rest = followRestScroll(camera, target);
    return { x: rest.x + camera.width * 0.5, y: rest.y + camera.height * 0.5 };
}

/** One drawn frame of the camera (`traceFollowFrame`), read after the render. */
export interface FollowTraceFrame {
    scrollX: number;
    scrollY: number;
    zoom: number;
    /** A follow target is set and no pan is running: the follow moved this frame's scroll. */
    following: boolean;
    /** The follow's lerp (x, y) this frame; 1 when not following. */
    lerpX: number;
    lerpY: number;
    /** Where the follow rests for the target as it stood this frame; null when not following. */
    restX: number | null;
    restY: number | null;
}

/** The camera as `traceFollowFrame` reads it: Phaser's private `_follow` included. */
export interface TracedCamera extends FollowRestCamera {
    zoom: number;
    lerp: { x: number; y: number };
    panEffect?: { isRunning: boolean };
    _follow?: { x: number; y: number } | null;
}

/** Read one frame. Call it after the frame drew (the game's POST_RENDER), so the scroll is the one on screen. */
export function traceFollowFrame(camera: TracedCamera): FollowTraceFrame {
    const target = camera._follow ?? null;
    const following = !!target && !camera.panEffect?.isRunning;
    const rest = following && target ? followRestScroll(camera, target) : null;
    return {
        scrollX: camera.scrollX,
        scrollY: camera.scrollY,
        zoom: camera.zoom,
        following,
        lerpX: following ? camera.lerp.x : 1,
        lerpY: following ? camera.lerp.y : 1,
        restX: rest?.x ?? null,
        restY: rest?.y ?? null,
    };
}

/** A frame whose scroll moved further than the follow could have taken it. */
export interface FollowJump {
    /** Index into the trace of the frame that jumped. */
    frame: number;
    /** The frame the follow took over on (the one before was not following). */
    handBack: boolean;
    /** World px moved, each axis, and the most the follow allowed. */
    dx: number;
    dy: number;
    allowedX: number;
    allowedY: number;
}

/**
 * Every following frame whose one-frame scroll delta is larger than the
 * follow lerp allows. A follow at lerp `l` moves the scroll by at most
 * `l * |rest - previous scroll|` a frame (for a target that stands still,
 * which every hand-back's leader does), plus up to one SCREEN pixel each
 * way for the screen-pixel grid's snap (`camera-pixel-grid.ts`; `1 / zoom`
 * world px), plus a float epsilon. A snap — a re-armed `startFollow` that
 * lands somewhere other than where the camera was — breaks that bound on
 * the frame the follow takes over, whatever its size.
 *
 * Frames that are not following (a pan, a cutscene's hold) are the
 * staging's own and are not judged here.
 */
export function followJumps(frames: readonly FollowTraceFrame[]): FollowJump[] {
    const out: FollowJump[] = [];
    for (let i = 1; i < frames.length; i++) {
        const now = frames[i];
        const was = frames[i - 1];
        if (!now.following || now.restX === null || now.restY === null) continue;
        const grid = now.zoom > 0 ? 1 / now.zoom : 0;
        const allowedX = now.lerpX * Math.abs(now.restX - was.scrollX) + grid + 1e-6;
        const allowedY = now.lerpY * Math.abs(now.restY - was.scrollY) + grid + 1e-6;
        const dx = now.scrollX - was.scrollX;
        const dy = now.scrollY - was.scrollY;
        if (Math.abs(dx) > allowedX || Math.abs(dy) > allowedY) {
            out.push({ frame: i, handBack: !was.following, dx, dy, allowedX, allowedY });
        }
    }
    return out;
}

/** The trace's hand-backs: the indices where following resumes after frames that were not following. */
export function followHandBacks(frames: readonly FollowTraceFrame[]): number[] {
    const out: number[] = [];
    for (let i = 1; i < frames.length; i++) {
        if (frames[i].following && !frames[i - 1].following) out.push(i);
    }
    return out;
}
