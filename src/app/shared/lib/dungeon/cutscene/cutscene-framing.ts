/**
 * Where a scripted scene's camera looks, as plain math (owner playtest
 * 2026-10-07: in the boss scenes the boss was off screen).
 *
 * Two coordinate spaces, and every name says which:
 *
 * - WORLD px — the cast's sprite bounds, the camera's centre.
 * - VIEW px — the camera's own viewport, which in this game is the game
 *   size (1920x1080, or wider on a touch device: `deviceGameWidth`). The
 *   covers (the HUD's top bar, the story box and its floating face) are
 *   measured in CSS px and converted here with `cssToViewRect`.
 *
 * A Phaser camera's centre is `scroll + size / 2` at any zoom, and a world
 * point lands on screen at `(world - centre) * zoom + size / 2` — the two
 * facts everything below is built from.
 *
 * Nothing here touches Phaser, the DOM or the clock, so the boss-floor audit
 * (`boss-scene-framing.spec.ts`) runs the same functions the camera does.
 */

/** A rectangle, top-left plus size. */
export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface FramingView {
    /** The camera viewport, VIEW px. */
    width: number;
    height: number;
    /** What is drawn over the canvas, VIEW px from its top-left. */
    covers: readonly Rect[];
}

export interface FramingTuning {
    /** The zoom the scene starts from — the camera never zooms in past it. */
    baseZoom: number;
    /** The legibility floor; below it the scene pans to the speaker instead. */
    minZoom: number;
    /** Zoom rungs between the two (0.5 = whole and half zooms). */
    zoomStep: number;
    /** World px kept clear round the cast. */
    marginPx: number;
}

export interface CameraFraming {
    /** Camera centre, WORLD px. */
    centerX: number;
    centerY: number;
    zoom: number;
    /** False when the cast does not fit at `minZoom` (the speaker fallback). */
    fits: boolean;
}

/** A `width` x `height` rect centred on (`cx`, `cy`). */
export function rectAround(cx: number, cy: number, width: number, height: number): Rect {
    return { x: cx - width / 2, y: cy - height / 2, width, height };
}

/** A drawn sprite's bounds — its whole frame, padding included. */
export function spriteBounds(sprite: {
    x: number;
    y: number;
    displayWidth: number;
    displayHeight: number;
    originX: number;
    originY: number;
}): Rect {
    return {
        x: sprite.x - sprite.displayWidth * sprite.originX,
        y: sprite.y - sprite.displayHeight * sprite.originY,
        width: sprite.displayWidth,
        height: sprite.displayHeight,
    };
}

/** The smallest rectangle holding every one of `rects`; null for none. */
export function unionRect(rects: readonly Rect[]): Rect | null {
    if (rects.length === 0) return null;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const r of rects) {
        left = Math.min(left, r.x);
        top = Math.min(top, r.y);
        right = Math.max(right, r.x + r.width);
        bottom = Math.max(bottom, r.y + r.height);
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
}

/** `rect` grown by `margin` on every side. */
export function inflateRect(rect: Rect, margin: number): Rect {
    return {
        x: rect.x - margin,
        y: rect.y - margin,
        width: rect.width + 2 * margin,
        height: rect.height + 2 * margin,
    };
}

/**
 * The zooms the framing may use, largest first: `base` itself, then every
 * multiple of `step` below it down to `min`. A `base` under `min` (a player
 * who pinched out with the Specs) is the only rung — the scene never zooms
 * IN to frame, and never below where the player already is.
 */
export function zoomLadder(base: number, min: number, step: number): number[] {
    const rungs = [base];
    if (!(step > 0) || base <= min) return rungs;
    // The first multiple of `step` strictly below `base`; the epsilon keeps
    // a base that IS a multiple (5 / 0.5) from rounding to itself.
    let rung = Math.ceil(base / step - 1e-9) * step - step;
    if (rung >= base) rung -= step;
    for (; rung >= min - 1e-9; rung -= step) {
        rungs.push(Math.round(rung / step) * step);
    }
    return rungs;
}

/**
 * The clear vertical strip over columns `[x0, x1)` of the view: below every
 * cover in the top half that reaches those columns, above every one in the
 * bottom half. A cover beside the columns (the face, when the cast is
 * narrow and centred) does not narrow it.
 */
export function clearSpan(
    view: FramingView,
    x0: number,
    x1: number,
): { top: number; bottom: number } {
    let top = 0;
    let bottom = view.height;
    for (const c of view.covers) {
        if (c.width <= 0 || c.height <= 0) continue;
        if (c.x >= x1 || c.x + c.width <= x0) continue;
        if (c.y + c.height / 2 < view.height / 2) top = Math.max(top, c.y + c.height);
        else bottom = Math.min(bottom, c.y);
    }
    return { top, bottom };
}

/**
 * The camera centre's y that puts a world band centred on `worldCy` in the
 * middle of the screen strip `[top, bottom]` at `zoom`.
 */
function centerYFor(worldCy: number, span: { top: number; bottom: number }, view: FramingView, zoom: number): number {
    const screenCy = (span.top + span.bottom) / 2;
    return worldCy - (screenCy - view.height / 2) / zoom;
}

/**
 * Frame the whole cast: the largest zoom on the ladder at which every rect
 * (plus the margin) fits in the strip the covers leave clear, centred in it.
 *
 * When nothing on the ladder fits, the answer is the floor rung with
 * `fits: false`, centred on the cast — the caller pans to each speaker from
 * there (`frameSpeaker`).
 */
export function frameCast(
    cast: readonly Rect[],
    view: FramingView,
    tuning: FramingTuning,
): CameraFraming | null {
    const tight = unionRect(cast);
    if (!tight) return null;
    const box = inflateRect(tight, tuning.marginPx);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const ladder = zoomLadder(tuning.baseZoom, tuning.minZoom, tuning.zoomStep);
    for (const zoom of ladder) {
        const w = box.width * zoom;
        if (w > view.width) continue;
        const x0 = (view.width - w) / 2;
        const span = clearSpan(view, x0, x0 + w);
        if (box.height * zoom > span.bottom - span.top) continue;
        return { centerX: cx, centerY: centerYFor(cy, span, view, zoom), zoom, fits: true };
    }
    const zoom = ladder[ladder.length - 1];
    const w = Math.min(view.width, box.width * zoom);
    const x0 = (view.width - w) / 2;
    return {
        centerX: cx,
        centerY: centerYFor(cy, clearSpan(view, x0, x0 + w), view, zoom),
        zoom,
        fits: false,
    };
}

/**
 * The pan fallback: one speaker, at `zoom`, centred in the clear strip over
 * its own columns. A speaker taller than the strip keeps its HEAD in view —
 * the top of the rect sits on the top of the strip.
 */
export function frameSpeaker(
    speaker: Rect,
    view: FramingView,
    zoom: number,
    marginPx: number,
): CameraFraming {
    const box = inflateRect(speaker, marginPx);
    const cx = box.x + box.width / 2;
    const w = box.width * zoom;
    const x0 = (view.width - w) / 2;
    const span = clearSpan(view, x0, x0 + w);
    const fits = box.height * zoom <= span.bottom - span.top;
    const centerY = fits
        ? centerYFor(box.y + box.height / 2, span, view, zoom)
        : box.y - (span.top - view.height / 2) / zoom;
    return { centerX: cx, centerY, zoom, fits };
}

/** A world rect as it lands in the view under `framing`, VIEW px. */
export function projectRect(rect: Rect, framing: CameraFraming, view: FramingView): Rect {
    return {
        x: (rect.x - framing.centerX) * framing.zoom + view.width / 2,
        y: (rect.y - framing.centerY) * framing.zoom + view.height / 2,
        width: rect.width * framing.zoom,
        height: rect.height * framing.zoom,
    };
}

/** Do two rects overlap (touching edges do not)? */
export function rectsOverlap(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Is `rect` (WORLD px) wholly on screen under `framing`, and clear of every
 * cover? The audit's assertion — what "the player can see the boss" means.
 * Half a view px of slack absorbs the float error of a centre the screen-pixel
 * grid will round anyway.
 */
export function rectInClearView(rect: Rect, framing: CameraFraming, view: FramingView): boolean {
    const s = projectRect(rect, framing, view);
    const slack = 0.5;
    if (s.x < -slack || s.y < -slack) return false;
    if (s.x + s.width > view.width + slack || s.y + s.height > view.height + slack) return false;
    const inner = inflateRect(s, -slack);
    return !view.covers.some(c => c.width > 0 && c.height > 0 && rectsOverlap(inner, c));
}

/** The canvas's on-page box, CSS px — `getBoundingClientRect()`'s shape. */
export interface CanvasBox {
    left: number;
    top: number;
    width: number;
    height: number;
}

/**
 * A CSS-px page rect in the camera's VIEW px, clipped to the canvas: the part
 * of an overlay that actually sits over the game. Null when none of it does
 * (a portrait phone's story box, which sits below the canvas over the touch
 * deck).
 */
export function cssToViewRect(
    css: { left: number; top: number; width: number; height: number },
    canvas: CanvasBox,
    viewWidth: number,
    viewHeight: number,
): Rect | null {
    if (canvas.width <= 0 || canvas.height <= 0) return null;
    const sx = viewWidth / canvas.width;
    const sy = viewHeight / canvas.height;
    const left = Math.max(css.left, canvas.left);
    const top = Math.max(css.top, canvas.top);
    const right = Math.min(css.left + css.width, canvas.left + canvas.width);
    const bottom = Math.min(css.top + css.height, canvas.top + canvas.height);
    if (right <= left || bottom <= top) return null;
    return {
        x: (left - canvas.left) * sx,
        y: (top - canvas.top) * sy,
        width: (right - left) * sx,
        height: (bottom - top) * sy,
    };
}

/** Smoothstep — the ease every camera move in a scene uses. */
export function easeInOut(t: number): number {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
}
