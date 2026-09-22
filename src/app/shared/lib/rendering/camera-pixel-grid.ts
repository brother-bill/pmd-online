/**
 * The dungeon camera's pixel grid: snap the scroll to a SCREEN pixel, not to
 * a world one.
 *
 * ## What was wrong
 *
 * `camera.roundPixels = true` does two jobs off one flag (phaser 3.90.0):
 *
 *   - **render** — `renderRoundPixels = roundPixels && Number.isInteger(zoom)`
 *     is handed to `TransformMatrix.setQuad`, which puts every Sprite, Text
 *     and TilemapLayer quad on a whole SCREEN pixel. This is the one we want:
 *     it is what keeps 24px pixel-art crisp at zoom 5.
 *   - **scroll** — `Camera.preRender` does `sx = Math.floor(sx)` and writes
 *     that back into `scrollX`, so the camera's own position is quantised to
 *     a whole WORLD pixel and the next frame's lerp starts from the floored
 *     value. At zoom 5 a world pixel is FIVE screen pixels. This one is the
 *     bug.
 *
 * A walker covers `dungeonWalkSpeedPxPerSec / 60` = 1.6 world px a frame — 8
 * screen px. A camera that may only answer in whole world pixels advances 5
 * screen px on some frames and 10 on others, so every moving sprite's screen
 * delta alternates +3, −2, +3, −2. Measured over 60 frames of a walk
 * (`pnpm run measure:camera-jitter`, dt 16.67ms, zoom 5, lerp 0.1):
 *
 *   scroll grid               Δ spread    reversals   with a ±10% clock
 *   world-pixel (was shipped)   −2..8      31 / 31     −3..9    32 / 32
 *   none (roundPixels=false)   0.01..7.2    0 /  0   −0.64..6.85 16 / 16
 *   world-pixel, lerp 1.0       −2..3      47 / 47     −3..4    46 / 46
 *   screen-pixel (this)          0..7       0 /  0     −1..7    14 / 14
 *
 * (spread = min..max per-frame screen delta; reversals = leader / ally, over
 * 60 frames. The right-hand pair repeats the run with frame times wobbling
 * ±10%, which is the honest case: with an uneven clock BOTH grids reverse
 * sometimes, because a sprite's own subpixel position crosses a rounding
 * boundary either way. What changes is how big a reversal can be — one
 * screen pixel here, five on the world grid, that being the size of the step
 * each camera is allowed to take.)
 *
 * Three things fall out of that table, and the third is the reason this file
 * is in `rendering/` and not in the ally's tween:
 *
 *   1. **The leader's series is the ally's series.** The camera is a shared
 *      translation, so its quantisation error lands on every sprite in the
 *      frame by exactly the same amount — it does NOT cancel for the follow
 *      target (the standing theory going into this; it is wrong, and the two
 *      columns above are identical because there is nothing to cancel with a
 *      0.1 lerp lagging ~14 world px behind). What is ally-specific is
 *      attention: the leader is the thing the eye tracks and the camera
 *      chases, so his wobble reads as the camera breathing and the partner's
 *      reads as the partner being broken.
 *   2. **lerp 1.0 is worse, not better** — a camera pinned to the leader
 *      re-floors a moving target every single frame, so it steps 5/10/5/10
 *      forever instead of only while catching up.
 *   3. **`roundPixels = false` fixes the motion and breaks the art**: the
 *      same flag is what snaps sprites and tiles to the screen grid, so the
 *      whole scene starts sampling nearest-neighbour texels at fractional
 *      offsets — which is the "blurry" half of the same report.
 *
 * ## What this does
 *
 * Keep the render half, replace the scroll half. `preRender` is wrapped per
 * camera: `roundPixels` is switched off for the duration of Phaser's own
 * follow/lerp step (so the floor never runs), the resulting scroll is snapped
 * to `1 / zoom` of a world pixel — i.e. to a whole screen pixel — and the
 * flag is put back before the render pass so every reader downstream
 * (`renderRoundPixels`, and the handful of game objects like NineSlice and
 * BitmapText that read `camera.roundPixels` directly) behaves exactly as it
 * did. Nothing about crispness changes: at an integer zoom, `scroll * zoom`
 * being an integer is precisely the condition for a world texel to land on a
 * whole screen pixel, which the world-pixel floor was a needlessly coarse way
 * of guaranteeing.
 *
 * The camera matrix does not have to be rebuilt after the snap — Phaser's
 * matrix carries origin, rotation and zoom only (`Camera.preRender`), and
 * scroll is applied per object at batch time — so a value written after the
 * base call is the value that frame renders with.
 *
 * ## Where it is installed
 *
 * `followDungeonLeader()` is the ONE way the dungeon points its camera at the
 * leader (scene entry, floor advance, boss arena, leader switch, mega swap,
 * warp landing — seven `startFollow` calls before this existed, each with the
 * lerp written out again). A new one goes through here too, or the next
 * leader switch quietly re-opens the bug for the rest of the run.
 *
 * Districts and the plot follow the same camera through
 * `district-plumbing.followWithFixedZoom` and have the same arithmetic at
 * zoom 3; they are NOT changed here, because the measurement above was taken
 * for the dungeon's numbers and an outdoor map's camera is bounded (a
 * sub-pixel scroll interacts with `clampX`/`clampY`, see below). Adopting it
 * there is a follow-up with its own before/after.
 *
 * Bounds note: `preRender` clamps to the camera bounds BEFORE this snap, so a
 * snapped scroll can sit up to half a screen pixel outside them. Every map in
 * this app has whole-pixel bounds and an integer `width / zoom`, so the snap
 * is a no-op at a bound; on a map where it is not, that is where to look.
 */

/**
 * The slice of `Phaser.Cameras.Scene2D.Camera` this module touches.
 *
 * Structural on purpose — the helpers below are unit-tested against a plain
 * object, and nothing here needs a real game. `renderRoundPixels` is
 * `readonly` in Phaser's typings (it is assigned inside `preRender` every
 * frame); writing it is the whole point of the wrap, so it is writable here.
 */
export interface PixelGridCamera {
    scrollX: number;
    scrollY: number;
    zoomX: number;
    zoomY: number;
    roundPixels: boolean;
    renderRoundPixels: boolean;
    preRender(): void;
}

/** A sprite the camera can follow — structural, as above. */
export interface FollowTarget {
    x: number;
    y: number;
}

/** A camera that can be pointed at a follow target. */
export interface FollowingCamera extends PixelGridCamera {
    startFollow(
        target: FollowTarget,
        roundPixels?: boolean,
        lerpX?: number,
        lerpY?: number,
    ): unknown;
}

/** What `installScreenPixelGrid` hangs on the camera it patched. */
interface PatchedCamera extends PixelGridCamera {
    [PIXEL_GRID]?: { base: () => void };
}

/**
 * The installed marker, kept ON THE CAMERA.
 *
 * Never a module-level `installed` boolean: specs share module singletons
 * (see the app's CLAUDE.md), and a second game — or a second spec file's fake
 * scene — has a second camera that has not been patched at all.
 */
const PIXEL_GRID = Symbol('pmd.screenPixelGrid');

/**
 * Quantise a scroll value to a whole screen pixel.
 *
 * `Math.round(scroll * zoom) / zoom` — one screen pixel is `1 / zoom` world
 * px, so this is the finest grid on which a world texel still lands on a
 * whole screen pixel. A non-integer or non-finite zoom has no such grid
 * (Phaser turns sprite rounding off there for the same reason), so the value
 * passes through untouched.
 */
export function snapToScreenPixel(scroll: number, zoom: number): number {
    if (!Number.isFinite(zoom) || zoom <= 0) return scroll;
    return Math.round(scroll * zoom) / zoom;
}

/** Has this camera already been wrapped? */
export function hasScreenPixelGrid(camera: PixelGridCamera): boolean {
    return !!(camera as PatchedCamera)[PIXEL_GRID];
}

/**
 * Wrap `camera.preRender` so the scroll lands on the screen-pixel grid
 * instead of the world-pixel one. Idempotent per camera.
 */
export function installScreenPixelGrid(camera: PixelGridCamera): void {
    const patched = camera as PatchedCamera;
    if (patched[PIXEL_GRID]) return;

    const base = camera.preRender.bind(camera);
    patched[PIXEL_GRID] = { base };
    camera.preRender = () => {
        // The flag the scene asked for. Phaser reads it twice inside
        // preRender — once to decide `renderRoundPixels`, once to floor the
        // scroll — and only the second read is unwanted, so it is switched
        // off across the base call and both results are restored after.
        const wanted = camera.roundPixels;
        const zoomX = camera.zoomX;
        const zoomY = camera.zoomY;
        const griddable = Number.isInteger(zoomX) && Number.isInteger(zoomY);

        camera.roundPixels = false;
        base();
        if (wanted && griddable) {
            camera.scrollX = snapToScreenPixel(camera.scrollX, zoomX);
            camera.scrollY = snapToScreenPixel(camera.scrollY, zoomY);
        }
        camera.roundPixels = wanted;
        camera.renderRoundPixels = wanted && griddable;
    };
}

/**
 * Undo the wrap — the live A/B half of `__pmdTestApi.tuneCamera`, so a
 * before/after can be taken in one session without a reload.
 */
export function removeScreenPixelGrid(camera: PixelGridCamera): void {
    const patched = camera as PatchedCamera;
    const record = patched[PIXEL_GRID];
    if (!record) return;
    delete patched[PIXEL_GRID];
    camera.preRender = record.base;
}

/**
 * Point the dungeon camera at the leader: the shared follow parameters, plus
 * the pixel grid. Every `startFollow` in a dungeon goes through here.
 *
 * `roundPixels` is passed as `true` — `startFollow`'s second argument sets
 * the camera flag — because the dungeon renders 24px art at an integer zoom
 * and wants its sprites on the screen grid. The wrap installed underneath is
 * what keeps the same flag from also coarsening the scroll.
 */
export function followDungeonLeader(
    camera: FollowingCamera,
    target: FollowTarget,
    lerp: number,
): void {
    camera.startFollow(target, true, lerp, lerp);
    installScreenPixelGrid(camera);
}
