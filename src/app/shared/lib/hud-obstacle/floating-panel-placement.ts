/**
 * Where a floating panel stands (#6128: the chat must never cover the
 * minimap, the quick items, the touch controls or a menu). Everything the
 * panel must stay off wears `HUD_OBSTACLE_ATTR` (`hud-obstacle.ts`), and
 * this module is the rule alone, over plain rectangles in client px, built
 * like `screen-notice-placement.ts` and on its types, so unit specs hold it
 * at every screen shape without a browser.
 *
 * The rule (`placeFloatingPanel`):
 * - The panel stays inside the safe viewport: the viewport less the
 *   safe-area insets. Its preferred box is clipped to that first.
 * - Every obstacle is grown by the margin, so the panel never touches one.
 * - It shrinks before it moves. While some part of the preferred box at
 *   least `minSize` large is clear, the largest such part is the answer
 *   (ties to the one whose center is nearest the preferred center).
 * - Only when no part of the preferred box will do does it move: to the
 *   clear spot whose center is nearest the preferred center, as large as
 *   that spot allows up to the preferred size, and never under `minSize`
 *   (ties to the larger box).
 * - With no clear spot of `minSize` anywhere (a short window full of
 *   controls), a `minSize` box covering the least obstacle area wins, then
 *   the nearest. `clear` says which it was.
 *
 * `clearSpan` is the measure the composer grows by: how much free height a
 * box has above its foot and below its top within its own columns.
 */

import { noticeRectsIntersect, type NoticeInsets, type NoticeRect } from '../screen-notice/screen-notice-placement';

export interface FloatingPanelPlacementInput {
    /** The layout viewport, client px. */
    readonly viewport: { readonly width: number; readonly height: number };
    readonly insets: NoticeInsets;
    /** The gap kept from every obstacle. */
    readonly margin: number;
    /** Where the panel would stand with nothing in the way. */
    readonly preferred: NoticeRect;
    /** The smallest the panel may get before it moves instead. */
    readonly minSize: { readonly width: number; readonly height: number };
    /** What the panel must stay off (`readHudObstacles`). */
    readonly obstacles: readonly NoticeRect[];
}

export interface FloatingPanelPlacement {
    /** The panel's box, client px. */
    readonly rect: NoticeRect;
    /** True when the box touches no obstacle grown by the margin. */
    readonly clear: boolean;
    /** True when the box lies inside the preferred one (it shrank, or stayed). */
    readonly inPlace: boolean;
}

/** The free height a box has to grow into, within its own columns. */
export interface ClearSpan {
    /** From the box's foot up to the nearest obstacle or the bounds' top. */
    readonly above: number;
    /** From the box's top down to the nearest obstacle or the bounds' foot. */
    readonly below: number;
}

const width = (rect: NoticeRect): number => rect.right - rect.left;
const height = (rect: NoticeRect): number => rect.bottom - rect.top;
const area = (rect: NoticeRect): number => width(rect) * height(rect);
const centerDistance = (a: NoticeRect, b: NoticeRect): number =>
    Math.hypot((a.left + a.right - b.left - b.right) / 2, (a.top + a.bottom - b.top - b.bottom) / 2);

/** The viewport less the safe-area insets. */
export function safeViewport(viewport: FloatingPanelPlacementInput['viewport'], insets: NoticeInsets): NoticeRect {
    return { left: insets.left, top: insets.top, right: viewport.width - insets.right, bottom: viewport.height - insets.bottom };
}

/** A box grown by `margin` on every side. */
export function growRect(rect: NoticeRect, margin: number): NoticeRect {
    return { left: rect.left - margin, top: rect.top - margin, right: rect.right + margin, bottom: rect.bottom + margin };
}

function hasArea(rect: NoticeRect): boolean {
    return rect.right > rect.left && rect.bottom > rect.top;
}

function intersection(a: NoticeRect, b: NoticeRect): NoticeRect {
    return {
        left: Math.max(a.left, b.left),
        top: Math.max(a.top, b.top),
        right: Math.min(a.right, b.right),
        bottom: Math.min(a.bottom, b.bottom),
    };
}

function overlapArea(a: NoticeRect, b: NoticeRect): number {
    const both = intersection(a, b);
    return hasArea(both) ? area(both) : 0;
}

function clampInto(value: number, low: number, high: number): number {
    // A box wider than its room keeps its start edge in.
    return high < low ? low : Math.min(Math.max(value, low), high);
}

function unique(values: readonly number[]): number[] {
    return [...new Set(values)].sort((a, b) => a - b);
}

/**
 * Every clear box inside `region` whose left and right edges stand on the
 * region's edges or an obstacle's, as tall as the obstacles in its columns
 * allow. Every largest clear box inside the region is one of them, since
 * such a box is stopped on each side by an obstacle or the region.
 */
export function clearBoxes(region: NoticeRect, obstacles: readonly NoticeRect[]): NoticeRect[] {
    if (!hasArea(region)) return [];
    const xs = unique([region.left, region.right, ...obstacles.flatMap(o => [o.left, o.right])].filter(x => x >= region.left && x <= region.right));
    const boxes: NoticeRect[] = [];
    for (let i = 0; i < xs.length; i++) {
        for (let j = i + 1; j < xs.length; j++) {
            const left = xs[i];
            const right = xs[j];
            // What blocks these columns, top to bottom.
            const blocked = obstacles
                .filter(o => o.left < right && left < o.right && o.top < region.bottom && region.top < o.bottom)
                .map(o => [Math.max(o.top, region.top), Math.min(o.bottom, region.bottom)] as const)
                .sort((a, b) => a[0] - b[0]);
            let top = region.top;
            for (const [from, to] of blocked) {
                if (from > top) boxes.push({ left, top, right, bottom: from });
                top = Math.max(top, to);
            }
            if (region.bottom > top) boxes.push({ left, top, right, bottom: region.bottom });
        }
    }
    return boxes;
}

/** Where the panel goes: see the module's note for the rule. */
export function placeFloatingPanel(input: FloatingPanelPlacementInput): FloatingPanelPlacement {
    const bounds = safeViewport(input.viewport, input.insets);
    const grown = input.obstacles.filter(hasArea).map(rect => growRect(rect, input.margin));

    // The preferred box, held inside the bounds: moved in first, cut only when
    // it is larger than they are.
    const prefWidth = Math.min(width(input.preferred), width(bounds));
    const prefHeight = Math.min(height(input.preferred), height(bounds));
    const prefLeft = clampInto(input.preferred.left, bounds.left, bounds.right - prefWidth);
    const prefTop = clampInto(input.preferred.top, bounds.top, bounds.bottom - prefHeight);
    const preferred: NoticeRect = { left: prefLeft, top: prefTop, right: prefLeft + prefWidth, bottom: prefTop + prefHeight };
    const minWidth = Math.max(0, Math.min(input.minSize.width, prefWidth));
    const minHeight = Math.max(0, Math.min(input.minSize.height, prefHeight));
    const bigEnough = (rect: NoticeRect) => width(rect) >= minWidth && height(rect) >= minHeight && hasArea(rect);

    // 1. Shrink in place: the largest clear part of the preferred box.
    let best: NoticeRect | null = null;
    for (const rect of clearBoxes(preferred, grown)) {
        if (!bigEnough(rect)) continue;
        if (!best || area(rect) > area(best) || (area(rect) === area(best) && centerDistance(rect, preferred) < centerDistance(best, preferred))) {
            best = rect;
        }
    }
    if (best) return { rect: best, clear: true, inPlace: true };

    // 2. Move: the nearest clear spot, as large as it allows.
    let moved: NoticeRect | null = null;
    for (const room of clearBoxes(bounds, grown)) {
        if (!bigEnough(room)) continue;
        const w = Math.min(prefWidth, width(room));
        const h = Math.min(prefHeight, height(room));
        const left = clampInto(preferred.left, room.left, room.right - w);
        const top = clampInto(preferred.top, room.top, room.bottom - h);
        const rect = { left, top, right: left + w, bottom: top + h };
        if (!moved) {
            moved = rect;
            continue;
        }
        const d = centerDistance(rect, preferred);
        const bestD = centerDistance(moved, preferred);
        if (d < bestD || (d === bestD && area(rect) > area(moved))) moved = rect;
    }
    if (moved) return { rect: moved, clear: true, inPlace: false };

    // 3. Nowhere clear: the minimum box over the least of what it must not cover.
    const xs = [preferred.left, preferred.right - minWidth, bounds.left, bounds.right - minWidth];
    const ys = [preferred.bottom - minHeight, preferred.top, bounds.bottom - minHeight, bounds.top];
    for (const rect of grown) {
        xs.push(rect.right, rect.left - minWidth);
        ys.push(rect.bottom, rect.top - minHeight);
    }
    let fallback: { rect: NoticeRect; covered: number; distance: number } | null = null;
    for (const y of unique(ys.map(v => clampInto(v, bounds.top, bounds.bottom - minHeight)))) {
        for (const x of unique(xs.map(v => clampInto(v, bounds.left, bounds.right - minWidth)))) {
            const rect = { left: x, top: y, right: x + minWidth, bottom: y + minHeight };
            let covered = 0;
            for (const obstacle of grown) covered += overlapArea(rect, obstacle);
            const distance = centerDistance(rect, preferred);
            if (!fallback || covered < fallback.covered || (covered === fallback.covered && distance < fallback.distance)) {
                fallback = { rect, covered, distance };
            }
        }
    }
    // `xs` and `ys` are never empty, so neither is the loop.
    const rect = fallback?.rect ?? preferred;
    return { rect, clear: !grown.some(o => noticeRectsIntersect(rect, o)), inPlace: false };
}

/**
 * The free height above `rect`'s foot and below its top, within its own
 * columns (`rect.left` to `rect.right`) and `bounds`. An obstacle across the
 * foot leaves nothing above it; one across the top leaves nothing below.
 * Obstacles are grown by `margin` first, as `placeFloatingPanel` grows them.
 */
export function clearSpan(rect: NoticeRect, obstacles: readonly NoticeRect[], bounds: NoticeRect, margin = 0): ClearSpan {
    let ceiling = bounds.top;
    let floor = bounds.bottom;
    for (const obstacle of obstacles) {
        if (!hasArea(obstacle)) continue;
        const o = growRect(obstacle, margin);
        if (!(o.left < rect.right && rect.left < o.right)) continue;
        if (o.top < rect.bottom) ceiling = Math.max(ceiling, Math.min(o.bottom, rect.bottom));
        if (o.bottom > rect.top) floor = Math.min(floor, Math.max(o.top, rect.top));
    }
    return { above: Math.max(0, rect.bottom - ceiling), below: Math.max(0, floor - rect.top) };
}
