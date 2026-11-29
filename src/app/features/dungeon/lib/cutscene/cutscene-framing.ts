/**
 * Where a scripted scene's camera looks, as plain math (owner playtest
 * 2026-10-07: in the boss scenes the boss was off screen).
 *
 * Two coordinate spaces, and every name says which:
 *
 * - WORLD px — the cast's sprite bounds, the camera's centre.
 * - VIEW px — the camera's own viewport, which in this game is the game
 *   size (1080 tall, 1920 wide or wider: `gameWidthForViewport`). The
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

import { clampCenterToRoom } from '../../../../shared/lib/rendering/room-camera-bounds';

/** A rectangle, top-left plus size. */
export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * Something drawn over the canvas, VIEW px from its top-left, and the edge
 * it hangs from: the HUD's top bar from the top, the story box and the face
 * floating over it from the bottom. Said, not inferred from where the rect
 * sits — on a small landscape phone the box is so tall that its face is in
 * the upper half of the screen and is still part of the box.
 */
export interface Cover extends Rect {
    edge: 'top' | 'bottom';
}

export interface FramingView {
    /** The camera viewport, VIEW px. */
    width: number;
    height: number;
    covers: readonly Cover[];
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

/**
 * The lowest zoom a scene may use on this screen: `minZoom`, or higher where
 * a tile would otherwise be drawn under `minTileCssPx` on the page —
 * `cssPerViewPx` is the canvas's CSS height over the camera's view height.
 * The floor is about what a person can read, so it is stated in what they
 * see, not in game px: a desktop can pull much further back than a phone.
 */
export function legibleMinZoom(
    minZoom: number,
    minTileCssPx: number,
    tileSize: number,
    cssPerViewPx: number,
): number {
    if (!(cssPerViewPx > 0) || !(tileSize > 0)) return minZoom;
    return Math.max(minZoom, minTileCssPx / (tileSize * cssPerViewPx));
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

/**
 * Whether a sprite stands in the world, so its bounds are world px a frame
 * can hold. A sprite pinned to the screen (scroll factor 0: a figure stood
 * on a story painting or on a held black's blank stage) has SCREEN px for
 * its position, and framing it as world px pulled the camera off the map
 * (owner playtest 2026-11-29, Calyrex's crossing: zoom 4 to 2 and the view
 * half off the arena until the scene ended).
 */
export function standsInWorld(sprite: { scrollFactorX: number; scrollFactorY: number }): boolean {
    return sprite.scrollFactorX !== 0 || sprite.scrollFactorY !== 0;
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
 * top cover that reaches those columns, above every bottom one. A cover
 * beside the columns (the face, when the cast stands left of it) does not
 * narrow it.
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
        if (c.edge === 'top') top = Math.max(top, c.y + c.height);
        else bottom = Math.min(bottom, c.y);
    }
    return { top, bottom };
}

/** Where on screen a `width` x `height` (VIEW px) box goes, and the strip it gets. */
interface Placement {
    /** Left edge on screen, VIEW px. */
    x0: number;
    span: { top: number; bottom: number };
    fits: boolean;
}

/**
 * Place a box across the screen: in the middle when the middle is clear,
 * otherwise slid sideways just past whichever cover blocks it — the HUD's
 * status block on the left, the face on the right. Every candidate column
 * starts or ends on a cover's edge (or is the centred one), so a handful of
 * covers means a handful of candidates. The one that fits nearest the
 * middle wins; when none fits, the tallest strip does (the speaker pan keeps
 * the head in it).
 */
function placeColumn(view: FramingView, width: number, height: number): Placement {
    const maxX0 = Math.max(0, view.width - width);
    const centred = maxX0 / 2;
    const candidates = new Set<number>([centred]);
    for (const c of view.covers) {
        candidates.add(c.x + c.width);
        candidates.add(c.x - width);
    }
    let best: Placement | null = null;
    let bestScore = Infinity;
    for (const raw of candidates) {
        const x0 = Math.min(maxX0, Math.max(0, raw));
        const span = clearSpan(view, x0, x0 + width);
        const room = span.bottom - span.top;
        const fits = height <= room;
        // Fitting beats not fitting; among fits, nearer the middle; among
        // misses, more room.
        const score = fits ? Math.abs(x0 - centred) : view.width * 4 - room;
        if (score < bestScore) {
            bestScore = score;
            best = { x0, span, fits };
        }
    }
    return best ?? { x0: centred, span: { top: 0, bottom: view.height }, fits: height <= view.height };
}

/**
 * The camera centre that puts a world box (centre `worldCx`, `worldCy`) at
 * `place` on screen at `zoom`: horizontally where the column is, vertically
 * in the middle of its strip.
 */
function centreFor(
    worldCx: number,
    worldCy: number,
    width: number,
    place: Placement,
    view: FramingView,
    zoom: number,
): { centerX: number; centerY: number } {
    const screenCx = place.x0 + width / 2;
    const screenCy = (place.span.top + place.span.bottom) / 2;
    return {
        centerX: worldCx - (screenCx - view.width / 2) / zoom,
        centerY: worldCy - (screenCy - view.height / 2) / zoom,
    };
}

/**
 * Frame the whole cast: the largest zoom on the ladder at which every rect
 * (plus the margin) fits in a strip the covers leave clear (`placeColumn`).
 *
 * When nothing on the ladder fits, the answer is the floor rung with
 * `fits: false`, on the cast's centre — the caller pans to each speaker from
 * there (`frameSpeaker`).
 *
 * Given the `floor` the scene stands on (WORLD px), a rung fits only if its
 * framing, clamped onto the floor (`clampToFloor`), still holds every one of
 * `cast` in the clear view, and that clamped framing is the answer.
 */
export function frameCast(
    cast: readonly Rect[],
    view: FramingView,
    tuning: FramingTuning,
    floor?: Rect | null,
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
        const place = placeColumn(view, w, box.height * zoom);
        if (!place.fits) continue;
        const framed: CameraFraming = { ...centreFor(cx, cy, w, place, view, zoom), zoom, fits: true };
        if (!floor) return framed;
        // On the map, or not at all: a rung whose framing the floor cannot
        // hold without hiding someone is not a fit (owner playtest 2026-11-29).
        const onFloor = clampToFloor(framed, floor, view);
        if (cast.every(rect => rectInClearView(rect, onFloor, view))) return onFloor;
    }
    const zoom = ladder[ladder.length - 1];
    return { centerX: cx, centerY: cy, zoom, fits: false };
}

/**
 * The pan fallback: one speaker, at `zoom`, in the clear strip that holds it
 * nearest the middle of the screen — with the margin if it fits, flush if
 * only that fits (a gap between the HUD's corners on a portrait phone can be
 * a few px short of a big frame plus its margin). A speaker taller than
 * every strip keeps its HEAD in view: the top of the rect sits on the top of
 * the tallest one.
 */
export function frameSpeaker(
    speaker: Rect,
    view: FramingView,
    zoom: number,
    marginPx: number,
): CameraFraming {
    const framed = frameSpeakerWith(speaker, view, zoom, marginPx);
    return framed.fits || marginPx <= 0 ? framed : frameSpeakerWith(speaker, view, zoom, 0);
}

function frameSpeakerWith(speaker: Rect, view: FramingView, zoom: number, marginPx: number): CameraFraming {
    const box = inflateRect(speaker, marginPx);
    const w = Math.min(view.width, box.width * zoom);
    const place = placeColumn(view, w, box.height * zoom);
    const centre = centreFor(box.x + box.width / 2, box.y + box.height / 2, w, place, view, zoom);
    if (place.fits) return { ...centre, zoom, fits: true };
    return {
        centerX: centre.centerX,
        centerY: box.y - (place.span.top - view.height / 2) / zoom,
        zoom,
        fits: false,
    };
}

/** What a settled framing holds: everyone, the boss and the hero, or the hero alone. */
export type SettledShot = 'cast' | 'pair' | 'hero';

/**
 * The framing the white clears on once the hero stands on its combat slot
 * (`settleBossFormation`, which in co-op warps the hero there under the
 * white — up to two tiles from where the scene framed it). `hero` is the
 * hero's body ON that slot, `boss` the boss's, `cast` everyone as the fight
 * will open. Tried in order, first fit wins:
 *
 * - `cast` — the whole cast, hero's slot included (`frameCast`);
 * - `pair` — the boss and the hero's slot: the fight's two leads;
 * - `hero` — the hero's slot alone, in the clear strip nearest the middle
 *   (`frameSpeaker`, at the floor zoom).
 *
 * So the hero lands inside the framed area on every screen; before this the
 * camera kept whatever the last line had panned to and the warp's landing
 * re-centred it on the leader, under the story box on a small phone.
 */
export function frameSettled(
    cast: readonly Rect[],
    boss: Rect,
    hero: Rect,
    view: FramingView,
    tuning: FramingTuning,
    floor?: Rect | null,
): (CameraFraming & { shot: SettledShot }) | null {
    const whole = frameCast([...cast, boss, hero], view, tuning, floor);
    if (!whole) return null;
    if (whole.fits) return { ...whole, shot: 'cast' };
    const pair = frameCast([boss, hero], view, tuning, floor);
    if (pair?.fits) return { ...pair, shot: 'pair' };
    return { ...frameSpeaker(hero, view, whole.zoom, tuning.marginPx), shot: 'hero' };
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

/**
 * Slide a framing toward showing nothing but `stage` (a boss arena's
 * painting, WORLD px), as far as it can go without losing anyone in `keep`.
 *
 * The target is the centre `stage` would clamp the view to (centred on an
 * axis the view is wider than). Each axis moves on its own, X then Y, by the
 * largest fraction of the way that leaves every rect in `keep` that was in
 * the clear view still in it (`rectInClearView`); someone who was not in it
 * is not held to it. The zoom never changes, so a scene that had to pull
 * back to hold its cast still does, and the soft padding shows past the art.
 */
export function nudgeIntoStage(
    framing: CameraFraming,
    keep: readonly Rect[],
    stage: Rect,
    view: FramingView,
): CameraFraming {
    const halfW = view.width / framing.zoom / 2;
    const halfH = view.height / framing.zoom / 2;
    const target = (at: number, start: number, size: number, half: number) =>
        size <= half * 2 ? start + size / 2 : Math.min(Math.max(at, start + half), start + size - half);
    const goal = {
        x: target(framing.centerX, stage.x, stage.width, halfW),
        y: target(framing.centerY, stage.y, stage.height, halfH),
    };
    const held = keep.filter(rect => rectInClearView(rect, framing, view));
    const ok = (f: CameraFraming) => held.every(rect => rectInClearView(rect, f, view));
    const slide = (from: CameraFraming, axis: 'centerX' | 'centerY', to: number): CameraFraming => {
        const at = (t: number): CameraFraming => ({ ...from, [axis]: from[axis] + (to - from[axis]) * t });
        if (to === from[axis]) return from;
        if (ok(at(1))) return at(1);
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 12; i++) {
            const mid = (lo + hi) / 2;
            if (ok(at(mid))) lo = mid;
            else hi = mid;
        }
        return at(lo);
    };
    return slide(slide(framing, 'centerX', goal.x), 'centerY', goal.y);
}

/**
 * The lowest zoom at which a `view` (VIEW px) shows nothing past `floor`
 * (WORLD px) on either axis, stepped UP to the next `step` and never above
 * `base` (the zoom the scene started from; a camera the player pulled back
 * with the Specs keeps their zoom).
 *
 * The boss scene's speaker-pan fallback zooms to this (owner playtest
 * 2026-11-29, Mew's quiz): when the cast cannot be held anyway, pulling the
 * camera out to the ladder's floor only showed the void round a 21-tile
 * arena while it panned from one speaker to the next.
 */
export function floorFillZoom(floor: Rect, view: { width: number; height: number }, base: number, step: number): number {
    if (!(floor.width > 0) || !(floor.height > 0) || !(view.width > 0) || !(view.height > 0)) return base;
    const need = Math.max(view.width / floor.width, view.height / floor.height);
    const stepped = step > 0 ? Math.ceil(need / step - 1e-9) * step : need;
    return Math.min(base, stepped);
}

/**
 * Hold a framing on the map (owner playtest 2026-11-29: "the camera in
 * Mew's cutscene pans offcenter off the map to the left"): its centre
 * clamped the way the dungeon's own room bounds clamp a camera
 * (`clampCenterToRoom`), so the view shows nothing past `floor` on an axis
 * it fits inside, and on an axis it is wider than, the floor sits in its
 * middle with the same margin either side.
 *
 * Unless that would hide someone in `keep` who was in the clear view (a
 * speaker by the wall on a screen whose box leaves a short strip): then it
 * slides toward that answer only as far as it hides nobody
 * (`nudgeIntoStage`), its centre still a point on the floor. The camera
 * avoids that case where it can, since `frameCast` given a floor only takes
 * a zoom whose clamped framing still holds the whole cast.
 */
export function keepOnFloor(
    framing: CameraFraming,
    keep: readonly Rect[],
    floor: Rect,
    view: FramingView,
): CameraFraming {
    const clamped = clampToFloor(framing, floor, view);
    const held = keep.filter(rect => rectInClearView(rect, framing, view));
    if (held.every(rect => rectInClearView(rect, clamped, view))) return clamped;
    const nudged = nudgeIntoStage(framing, keep, floor, view);
    return {
        ...nudged,
        centerX: Math.min(Math.max(nudged.centerX, floor.x), floor.x + floor.width),
        centerY: Math.min(Math.max(nudged.centerY, floor.y), floor.y + floor.height),
    };
}

/** `framing` with its centre where `floor`, as room bounds, holds the camera (`clampCenterToRoom`). */
export function clampToFloor(framing: CameraFraming, floor: Rect, view: FramingView): CameraFraming {
    const at = clampCenterToRoom(
        { x: framing.centerX, y: framing.centerY },
        floor,
        { width: view.width, height: view.height, zoom: framing.zoom },
    );
    return { ...framing, centerX: at.x, centerY: at.y };
}
