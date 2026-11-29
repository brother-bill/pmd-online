/**
 * The dungeon camera's pixel grid: keep the scroll on a SCREEN pixel.
 *
 * ## Why it exists (Phaser 3)
 *
 * On phaser 3.90.0 `camera.roundPixels = true` did two jobs off one flag:
 *
 *   - **render** — `renderRoundPixels = roundPixels && Number.isInteger(zoom)`
 *     put every Sprite, Text and TilemapLayer quad on a whole SCREEN pixel.
 *     That one we want: it keeps 24px pixel-art crisp at zoom 5.
 *   - **scroll** — `Camera.preRender` did `sx = Math.floor(sx)` and wrote
 *     that back into `scrollX`, so the camera was quantised to a whole WORLD
 *     pixel — five screen pixels at zoom 5 — and the next frame lerped from
 *     the floored value. That one was the bug.
 *
 * A walker covers `dungeonWalkSpeedPxPerSec / 60` = 1.6 world px a frame — 8
 * screen px. A camera that could only answer in whole world pixels advanced 5
 * screen px on some frames and 10 on others, so every moving sprite's screen
 * delta alternated +3, −2, +3, −2. Measured over 60 frames of a walk
 * (`pnpm run measure:camera-jitter`, dt 16.67ms, zoom 5, lerp 0.1):
 *
 *   scroll grid                   Δ spread    reversals   with a ±10% clock
 *   world-pixel (Phaser 3 floor)    −2..8      31 / 31     −3..9    32 / 32
 *   none, sprites unrounded        0.01..7.2    0 /  0   −0.64..6.85 16 / 16
 *   world-pixel, lerp 1.0           −2..3      47 / 47     −3..4    46 / 46
 *   screen-pixel (this)              0..7       0 /  0     −1..7    14 / 14
 *   none, sprites rounded (Phaser 4) 0..7       0 /  0     −1..7     7 /  7
 *
 * (spread = min..max per-frame screen delta; reversals = leader / ally, over
 * 60 frames. The right-hand pair repeats the run with frame times wobbling
 * ±10%, which is the honest case: with an uneven clock every grid reverses
 * sometimes, because a sprite's own subpixel position crosses a rounding
 * boundary either way. What changes is how big a reversal can be — one
 * screen pixel on the screen grid, five on the world grid.)
 *
 * Three things fall out of that table:
 *
 *   1. **The leader's series is the ally's series.** The camera is a shared
 *      translation, so its quantisation error lands on every sprite in the
 *      frame by exactly the same amount — it does NOT cancel for the follow
 *      target. What is ally-specific is attention: the leader is the thing
 *      the eye tracks, so his wobble reads as the camera breathing and the
 *      partner's reads as the partner being broken.
 *   2. **lerp 1.0 is worse, not better** — a camera pinned to the leader
 *      re-floors a moving target every single frame.
 *   3. **`roundPixels = false` fixed the motion and broke the art** on
 *      Phaser 3: the same flag snapped sprites and tiles to the screen grid.
 *
 * ## Phaser 4 (doc 47 P4-3)
 *
 * Phaser 4's `Camera#preRender` never floors the scroll (the world-pixel
 * row is history), and it BAKES the scroll into `camera.matrix` instead of
 * leaving it to each object's batch. Sprites still land on whole screen
 * pixels — not because the camera says so (the default `vertexRoundMode`
 * rounds only unscaled quads) but because every texture is sampled NEAREST
 * at an integer texel scale (`camera-jitter-model.ts`). So Phaser 4 alone is
 * the last row, which is at least as good as this grid: equal on a steady
 * clock, fewer reversals (7 vs 14, both bounded at −1 px) on an uneven one.
 *
 * The grid stays, deliberately: the upgrade is parity first (doc 47 D3, D6),
 * and this row is the camera the dungeon shipped with. Retiring it is a
 * one-line change in `followDungeonLeader` with the table above as its
 * before/after; it is not made here.
 *
 * ## What this does
 *
 * `preRender` is wrapped per camera: after Phaser's own follow/lerp step the
 * scroll is snapped to `1 / zoom` of a world pixel — i.e. to a whole screen
 * pixel — and because Phaser 4 has already built this frame's matrices from
 * the unsnapped scroll, `matrix` and `matrixCombined` are moved by the same
 * amount (a translation by −Δscroll in world units; the view matrix carries
 * the zoom). The lerp next frame starts from the snapped value, exactly as it
 * did on Phaser 3, so the table's screen-pixel row still describes it. At an
 * integer zoom, `scroll * zoom` being an integer is precisely the condition
 * for a world texel to land on a whole screen pixel.
 *
 * ## Where it is installed
 *
 * `followDungeonLeader()` is the ONE way the dungeon points its camera at the
 * leader (scene entry, floor advance, boss arena, leader switch, mega swap,
 * warp landing — seven `startFollow` calls before this existed, each with the
 * lerp written out again). A new one goes through here too.
 *
 * Districts and the plot follow the same camera through
 * `district-plumbing.followWithFixedZoom` and do NOT get the grid: on
 * Phaser 3 they were on the world-pixel floor (the table's first row at
 * their zoom), and on Phaser 4 they are on the last row.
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
 * object, and nothing here needs a real game. The matrices and the view
 * rectangle are optional so a camera double that has none still snaps.
 */
export interface PixelGridCamera {
    scrollX: number;
    scrollY: number;
    zoomX: number;
    zoomY: number;
    roundPixels: boolean;
    preRender(): void;
    /** Phaser 4's view matrix — carries the scroll (`Camera#preRender`). */
    matrix?: TranslatableMatrix;
    /** …and the view matrix after the camera's screen position. */
    matrixCombined?: TranslatableMatrix;
    midPoint?: { x: number; y: number };
    worldView?: { x: number; y: number };
}

/** `TransformMatrix#translate`: post-multiply by a translation in local units. */
interface TranslatableMatrix {
    translate(x: number, y: number): unknown;
}

/** A sprite the camera can follow — structural, as above. */
export interface FollowTarget {
    x: number;
    y: number;
}

/** A camera that can be pointed at a follow target. */
export interface FollowingCamera extends PixelGridCamera {
    /** Where the follow holds the target from the view's center (Phaser's `followOffset`). */
    followOffset?: { x: number; y: number };
    startFollow(
        target: FollowTarget,
        roundPixels?: boolean,
        lerpX?: number,
        lerpY?: number,
        offsetX?: number,
        offsetY?: number,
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
 * Wrap `camera.preRender` so the scroll lands on the screen-pixel grid.
 * Idempotent per camera.
 */
export function installScreenPixelGrid(camera: PixelGridCamera): void {
    const patched = camera as PatchedCamera;
    if (patched[PIXEL_GRID]) return;

    const base = camera.preRender.bind(camera);
    patched[PIXEL_GRID] = { base };
    camera.preRender = () => {
        base();
        const zoomX = camera.zoomX;
        const zoomY = camera.zoomY;
        if (!camera.roundPixels || !Number.isInteger(zoomX) || !Number.isInteger(zoomY)) return;
        const dx = snapToScreenPixel(camera.scrollX, zoomX) - camera.scrollX;
        const dy = snapToScreenPixel(camera.scrollY, zoomY) - camera.scrollY;
        if (dx === 0 && dy === 0) return;
        camera.scrollX += dx;
        camera.scrollY += dy;
        // This frame's matrices were built from the unsnapped scroll.
        camera.matrix?.translate(-dx, -dy);
        camera.matrixCombined?.translate(-dx, -dy);
        if (camera.midPoint) {
            camera.midPoint.x += dx;
            camera.midPoint.y += dy;
        }
        if (camera.worldView) {
            camera.worldView.x += dx;
            camera.worldView.y += dy;
        }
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
 * and wants its scroll on the screen grid; the wrap installed underneath
 * reads that flag.
 *
 * The camera's `followOffset` is passed back in as it stands. Phaser's
 * `startFollow` WRITES the offset (0 when it is left out) and snaps the
 * scroll to `target - offset` at once, and the dungeon holds its leader
 * above the HUD's bottom bar with that offset (`hud-bar-framing.ts`). Left
 * out, every re-arm snapped the camera onto the leader's own center and the
 * next frame's `frameHudBar` put the offset back for the lerp to slide over:
 * the jump at the end of every staged tip, floor encounter, boss scene,
 * leader switch and warp (owner playtest 2026-11-29, `follow-handback.ts`).
 */
export function followDungeonLeader(
    camera: FollowingCamera,
    target: FollowTarget,
    lerp: number,
): void {
    const offset = camera.followOffset;
    camera.startFollow(target, true, lerp, lerp, offset?.x ?? 0, offset?.y ?? 0);
    installScreenPixelGrid(camera);
}
