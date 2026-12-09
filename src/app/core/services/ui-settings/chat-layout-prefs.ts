/**
 * Where the player has put the chat panel, and how big they made it (#6128).
 *
 * Per device, like the UI size and the dungeon HUD folds, so it lives in
 * `UiSettingsService` (`pmd:ui-settings`), never the save. Only a layout the
 * player has CHOSEN is stored: absent means the default docked panel.
 *
 * The numbers are screen-independent on purpose, so the same layout reads
 * sensibly after a window resize, on another screen size or at another UI
 * size:
 * - `x` and `y` are 0..1 fractions of the room the panel can travel on each
 *   axis (the viewport less the panel's own size), 0,0 being top-left and
 *   1,1 bottom-right.
 * - `widthEm` and `heightEm` are the RESTING panel's size in the chat
 *   widget's own `em` (its host font, magnified by the UI size), so the
 *   panel grows and shrinks with the player's text size.
 *
 * This reader only refuses what cannot be a layout. The real minimum size
 * and the clamps to the viewport are applied when the chat is drawn, where
 * the viewport and the font size are known.
 */

import { clamp01 } from '../../../shared/lib/util/clamp';
import { isRecord } from '../../../shared/lib/util/is-record';

export interface ChatLayout {
    /** 0..1 across the room the panel can travel horizontally (0 = left). */
    readonly x: number;
    /** 0..1 across the room the panel can travel vertically (0 = top). */
    readonly y: number;
    /** The resting panel's width in the chat widget's `em`. */
    readonly widthEm: number;
    /** The resting panel's height in the chat widget's `em`. */
    readonly heightEm: number;
}

/**
 * The largest size kept from storage, in `em`. Generous on purpose (the
 * docked panel is 30em wide; 200em is several screens at the smallest UI
 * size): it only throws out a hand-edited or corrupt number, never a size a
 * player could drag to. The drawn panel is clamped to the viewport anyway.
 */
export const CHAT_LAYOUT_MAX_EM = 200;

/**
 * Read a stored layout back: `undefined` unless every field is a finite
 * number. `x` and `y` are clamped into 0..1; a size must be above 0 and at
 * most `CHAT_LAYOUT_MAX_EM`, or the whole layout is dropped (half a layout
 * is not one, and the default docked panel is the safe answer).
 */
export function parseChatLayout(raw: unknown): ChatLayout | undefined {
    if (!isRecord(raw)) return undefined;
    const { x, y, widthEm, heightEm } = raw;
    if (!isFiniteNumber(x) || !isFiniteNumber(y)) return undefined;
    if (!isSize(widthEm) || !isSize(heightEm)) return undefined;
    return { x: clamp01(x), y: clamp01(y), widthEm, heightEm };
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isSize(value: unknown): value is number {
    return isFiniteNumber(value) && value > 0 && value <= CHAT_LAYOUT_MAX_EM;
}
