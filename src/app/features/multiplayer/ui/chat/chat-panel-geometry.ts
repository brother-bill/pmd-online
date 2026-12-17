/**
 * The floating chat panel's geometry (#6128 items 1 and 2): between the
 * layout the player saved (`ChatLayout`, `chat-layout-prefs.ts`) and the
 * client px the panel is drawn at, and what a move or a resize does to it.
 *
 * Pure functions over plain rectangles, so specs hold them at every screen
 * shape without a browser. The widget reads the DOM (the viewport, its own
 * `em`, the marked HUD pieces) and hands the numbers in.
 *
 * - The saved layout's `x` and `y` are 0..1 fractions of the room the panel
 *   can travel inside the safe viewport (that viewport less the panel's own
 *   size), and its size is the resting panel's, in the widget's `em`.
 * - Every rectangle the player makes (a drag, a step, a drop) is held inside
 *   the safe viewport and to the minimum size (`clampPanelRect`). That is
 *   what is saved.
 * - What is DRAWN is `placeFloatingPanel` over the saved rectangle, the safe
 *   viewport and the marked obstacles (`solveFloatingRect`). A re-solve never
 *   writes the saved layout back, so a menu that pushes the panel aside lets
 *   it return when it closes.
 * - The panel is anchored bottom-left: a resize keeps its left edge and its
 *   foot, so dragging the grip up or right grows it (`resizedRect`).
 * - A collapsed panel is moved at its own drawn height, and its drop saves
 *   the expanded box on the same foot; a resize grows it from that height,
 *   and a drop that grew it ends expanded at the dragged size
 *   (`collapsedDragRects`, #6941).
 */

import type { ChatLayout } from '../../../../core/services/ui-settings/chat-layout-prefs';
import { clamp01 } from '../../../../shared/lib/util/clamp';
import {
    placeFloatingPanel,
    safeViewport,
} from '../../../../shared/lib/hud-obstacle/floating-panel-placement';
import type { NoticeInsets, NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';

/** A width and a height, px. */
export interface PanelSize {
    readonly width: number;
    readonly height: number;
}

/** What turns a layout into px and back: the screen and the widget's `em`. */
export interface PanelFrame {
    /** The layout viewport, client px. */
    readonly viewport: PanelSize;
    readonly insets: NoticeInsets;
    /** The widget's `em` in px (its host font size). */
    readonly emPx: number;
    /** The smallest panel, px (`BALANCE.chatFloat`'s, in px). */
    readonly minSize: PanelSize;
}

const width = (rect: NoticeRect): number => rect.right - rect.left;
const height = (rect: NoticeRect): number => rect.bottom - rect.top;

function clampInto(value: number, low: number, high: number): number {
    return high < low ? low : Math.min(Math.max(value, low), high);
}

/** The minimum size, never larger than the safe viewport. */
function minWithin(frame: PanelFrame, bounds: NoticeRect): PanelSize {
    return {
        width: Math.max(0, Math.min(frame.minSize.width, width(bounds))),
        height: Math.max(0, Math.min(frame.minSize.height, height(bounds))),
    };
}

/**
 * `rect` held to the minimum size and inside the safe viewport: its size
 * first (at least the minimum, at most the bounds), then its position, moved
 * in rather than cut. What a drop saves.
 */
export function clampPanelRect(rect: NoticeRect, frame: PanelFrame): NoticeRect {
    const bounds = safeViewport(frame.viewport, frame.insets);
    const min = minWithin(frame, bounds);
    const w = clampInto(width(rect), min.width, width(bounds));
    const h = clampInto(height(rect), min.height, height(bounds));
    const left = clampInto(rect.left, bounds.left, bounds.right - w);
    const top = clampInto(rect.top, bounds.top, bounds.bottom - h);
    return { left, top, right: left + w, bottom: top + h };
}

/** The saved layout in client px, held as `clampPanelRect` holds a drop. */
export function layoutToRect(layout: ChatLayout, frame: PanelFrame): NoticeRect {
    const bounds = safeViewport(frame.viewport, frame.insets);
    const min = minWithin(frame, bounds);
    const w = clampInto(layout.widthEm * frame.emPx, min.width, width(bounds));
    const h = clampInto(layout.heightEm * frame.emPx, min.height, height(bounds));
    const left = bounds.left + clamp01(layout.x) * Math.max(0, width(bounds) - w);
    const top = bounds.top + clamp01(layout.y) * Math.max(0, height(bounds) - h);
    return { left, top, right: left + w, bottom: top + h };
}

/**
 * A rectangle as a layout to save: fractions of the travel left on each
 * axis (0 where the panel fills the axis, so nothing is left to travel) and
 * the size in `em`. Rounded to four places, so a saved layout reads cleanly
 * and a round trip lands on the same px.
 */
export function rectToLayout(rect: NoticeRect, frame: PanelFrame): ChatLayout {
    const bounds = safeViewport(frame.viewport, frame.insets);
    const held = clampPanelRect(rect, frame);
    const travelX = width(bounds) - width(held);
    const travelY = height(bounds) - height(held);
    const em = frame.emPx > 0 ? frame.emPx : 1;
    const round = (value: number) => Math.round(value * 10_000) / 10_000;
    return {
        x: round(travelX > 0 ? clamp01((held.left - bounds.left) / travelX) : 0),
        y: round(travelY > 0 ? clamp01((held.top - bounds.top) / travelY) : 0),
        widthEm: round(width(held) / em),
        heightEm: round(height(held) / em),
    };
}

/** `start` moved by `dx`, `dy` and held inside the safe viewport. */
export function movedRect(start: NoticeRect, dx: number, dy: number, frame: PanelFrame): NoticeRect {
    return clampPanelRect(
        { left: start.left + dx, top: start.top + dy, right: start.right + dx, bottom: start.bottom + dy },
        frame,
    );
}

/**
 * `start` resized by the grip on its top-right corner, by `dx`, `dy`: the
 * left edge and the foot stay, so right (`dx` > 0) widens it and up
 * (`dy` < 0) heightens it. Held to the minimum size and to the room between
 * the anchored edges and the safe viewport's far ones.
 */
export function resizedRect(start: NoticeRect, dx: number, dy: number, frame: PanelFrame): NoticeRect {
    const bounds = safeViewport(frame.viewport, frame.insets);
    const min = minWithin(frame, bounds);
    const left = clampInto(start.left, bounds.left, bounds.right - min.width);
    const bottom = clampInto(start.bottom, bounds.top + min.height, bounds.bottom);
    const w = clampInto(width(start) + dx, min.width, bounds.right - left);
    const h = clampInto(height(start) - dy, min.height, bottom - bounds.top);
    return { left, top: bottom - h, right: left + w, bottom };
}

/** What a handle does to a collapsed panel: the box drawn now, and the box a drop saves. */
export interface CollapsedDragRects {
    /**
     * The box drawn now. Moved, or resized sideways only, it is the
     * collapsed panel's own height standing on the expanded box's foot;
     * grown (`grown`), it is the dragged box itself.
     */
    readonly drawn: NoticeRect;
    /**
     * What a drop saves as the expanded panel: on the same left edge and
     * foot as `drawn`, at the minimum size or more.
     */
    readonly expanded: NoticeRect;
    /**
     * A resize that has made the panel taller than its collapsed self
     * (#6941, owner 2026-12-17). It is drawn unfolded at the dragged
     * height, and a drop ends it expanded there.
     */
    readonly grown: boolean;
}

/**
 * A move or a resize of the COLLAPSED panel, folded to its newest lines or
 * faded to its footer (#6941 bug 1). The saved layout is the expanded
 * panel's, and the collapsed panel's foot is the expanded one's: expanding
 * grows it upward from where it stands.
 *
 * - A move drags the expanded box that stands on the collapsed one's foot
 *   (`expandedHeight` tall), and draws the collapsed panel at its own height
 *   on that box's foot. Nothing is raised to the minimum height but the
 *   expanded box, so the preview has no empty space under its footer, and
 *   the foot stays where the expanded panel fits above it.
 * - A resize keeps the left edge and the foot, and its height grows
 *   continuously FROM THE COLLAPSED HEIGHT as the grip goes up (owner
 *   2026-12-17: no snap to the saved expanded size). The collapsed height
 *   is its floor while it drags, so the grip never pulls it shorter than it
 *   was. Grown, what a drop saves is the dragged box, raised upward from
 *   its foot to the minimum height when it is let go short of that. Not
 *   grown (a sideways drag), it is the width only, and the expanded height
 *   is kept, as for a move.
 */
export function collapsedDragRects(
    kind: 'move' | 'resize',
    start: NoticeRect,
    expandedHeight: number,
    dx: number,
    dy: number,
    frame: PanelFrame,
): CollapsedDragRects {
    const bounds = safeViewport(frame.viewport, frame.insets);
    const min = minWithin(frame, bounds);
    if (kind === 'resize') {
        // Anchored as resizedRect anchors an expanded panel.
        const left = clampInto(start.left, bounds.left, bounds.right - min.width);
        const bottom = clampInto(start.bottom, bounds.top + min.height, bounds.bottom);
        const w = clampInto(width(start) + dx, min.width, bounds.right - left);
        const h = clampInto(height(start) - dy, height(start), bottom - bounds.top);
        if (h > height(start)) {
            const tall = clampInto(h, min.height, bottom - bounds.top);
            return {
                drawn: { left, top: bottom - h, right: left + w, bottom },
                expanded: { left, top: bottom - tall, right: left + w, bottom },
                grown: true,
            };
        }
    }
    // Raised to the minimum upward from the foot, so the foot is where it stays.
    const tall = Math.max(expandedHeight, min.height);
    const expandedStart: NoticeRect = { ...start, top: start.bottom - tall };
    const expanded = kind === 'move' ? movedRect(expandedStart, dx, dy, frame) : resizedRect(expandedStart, dx, 0, frame);
    const drawn: NoticeRect = { ...expanded, top: expanded.bottom - height(start) };
    return { drawn, expanded, grown: false };
}

/** What `solveFloatingRect` needs besides the layout. */
export interface FloatingSolveInput extends PanelFrame {
    /** The gap kept from every obstacle (`BALANCE.chatFloat.marginPx`). */
    readonly margin: number;
    /** What the panel must stay off (`readHudObstacles`). */
    readonly obstacles: readonly NoticeRect[];
}

/**
 * Where the floating panel is drawn: `placeFloatingPanel` over the saved
 * rectangle. Shrinks in place before it moves, and never under the minimum.
 */
export function solveFloatingRect(layout: ChatLayout, input: FloatingSolveInput): NoticeRect {
    const preferred = layoutToRect(layout, input);
    return placeFloatingPanel({
        viewport: input.viewport,
        insets: input.insets,
        margin: input.margin,
        preferred,
        minSize: input.minSize,
        obstacles: input.obstacles,
    }).rect;
}
