/**
 * Where the player parked the chat/log panel, and the arithmetic that keeps
 * it reachable.
 *
 * Owner, 2026-09-21: "the chat/log dialog needs to be draggable around the
 * screen and saves its preferred spot for the user". Two halves, and the
 * second one is the half with a failure mode: a spot chosen on a 2560x1440
 * monitor and restored into an 800x600 window puts the panel — and the only
 * control that opens the composer — outside the viewport, where no pointer
 * and no keyboard can reach it. So a stored position is never trusted as
 * written; it is clamped against the CURRENT viewport every time the panel
 * renders (`clampChatPanelPosition`).
 *
 * Pure functions plus a storage-shaped argument rather than a service: the
 * widget owns one panel and one key, and this file is what a spec can drive
 * without a TestBed.
 */

/** Gap kept between the panel and every screen edge when clamping. */
export const CHAT_PANEL_EDGE_MARGIN_PX = 8;

/**
 * One arrow press of the keyboard move mode (WCAG 2.2 SC 2.1.1 — a
 * drag-only affordance is a fail, and SC 2.5.7 wants a single-pointer
 * alternative to the drag itself). Shift multiplies it so crossing a 2K
 * monitor is a handful of presses rather than a hundred.
 */
export const CHAT_PANEL_NUDGE_PX = 16;
export const CHAT_PANEL_NUDGE_FAST_MULTIPLIER = 4;

/**
 * localStorage key. Namespaced like the rest of this app's preferences, and
 * deliberately NOT in `profile.settings`: a panel position is a property of
 * this SCREEN, not of the save file, and a player with a laptop and a
 * monitor wants a different answer on each.
 */
export const CHAT_PANEL_POSITION_KEY = 'pmd.chat.panelPosition';

/** Viewport-relative top-left of the panel, in CSS px. */
export interface ChatPanelPosition {
    x: number;
    y: number;
}

/** Just the part of a DOMRect / window the clamp needs. */
export interface ChatPanelSize {
    width: number;
    height: number;
}

/** The subset of `Storage` this module touches. */
export type ChatPanelStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function clamp(value: number, low: number, high: number): number {
    return Math.min(Math.max(value, low), high);
}

/**
 * Put `position` back inside `viewport`.
 *
 * When the panel is bigger than the viewport (a tall log on a short window)
 * the max is below the margin, and `Math.max` is what makes the clamp pin
 * the panel to the top-left margin instead of inverting the range and
 * throwing it off the other edge.
 */
export function clampChatPanelPosition(
    position: ChatPanelPosition,
    panel: ChatPanelSize,
    viewport: ChatPanelSize,
    margin = CHAT_PANEL_EDGE_MARGIN_PX,
): ChatPanelPosition {
    const maxX = Math.max(margin, viewport.width - panel.width - margin);
    const maxY = Math.max(margin, viewport.height - panel.height - margin);
    return {
        x: Math.round(clamp(position.x, margin, maxX)),
        y: Math.round(clamp(position.y, margin, maxY)),
    };
}

/**
 * The stored spot, or null for "wherever the stylesheet docks it".
 *
 * Null is a real answer and the DEFAULT one: with no stored position the
 * widget sets no inline geometry at all, so the corner anchoring and both
 * touch docking media queries in `chat-widget.component.ts` keep working
 * untouched. Anything unparseable, non-finite or not an object reads as
 * null for the same reason — a garbage key must not brick the panel.
 */
export function readChatPanelPosition(
    storage: ChatPanelStorage | null | undefined,
): ChatPanelPosition | null {
    if (!storage) return null;
    try {
        const raw = storage.getItem(CHAT_PANEL_POSITION_KEY);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        const { x, y } = parsed as Partial<ChatPanelPosition>;
        if (typeof x !== 'number' || typeof y !== 'number') return null;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        return { x, y };
    } catch {
        /* private mode, quota, or a hand-edited key — dock by default */
        return null;
    }
}

/** Persist the spot, or forget it (`null` — back to the default dock). */
export function writeChatPanelPosition(
    storage: ChatPanelStorage | null | undefined,
    position: ChatPanelPosition | null,
): void {
    if (!storage) return;
    try {
        if (position) storage.setItem(CHAT_PANEL_POSITION_KEY, JSON.stringify(position));
        else storage.removeItem(CHAT_PANEL_POSITION_KEY);
    } catch {
        /* a failed write costs the preference, never the panel */
    }
}
