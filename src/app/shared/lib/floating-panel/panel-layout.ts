/**
 * Where the player has put a floating panel, and how big they made it: the
 * chat (#6128) and the café's order slips (2026-12-25).
 *
 * Per device, like the UI size and the dungeon HUD folds, so it lives in
 * `UiSettingsService` (`pmd:ui-settings`), never the save. Only a layout the
 * player has CHOSEN is stored: absent means the panel's default place.
 *
 * The numbers are screen-independent on purpose, so the same layout reads
 * sensibly after a window resize, on another screen size or at another UI
 * size:
 * - `x` and `y` are 0..1 fractions of the room the panel can travel on each
 *   axis (the viewport less the panel's own size), 0,0 being top-left and
 *   1,1 bottom-right.
 * - `widthEm` and `heightEm` are the RESTING panel's size in the panel's
 *   own `em` (its host font, magnified by the UI size), so the
 *   panel grows and shrinks with the player's text size.
 *
 * This reader only refuses what cannot be a layout. The real minimum size
 * and the clamps to the viewport are applied when the panel is drawn, where
 * the viewport and the font size are known.
 */

import { clamp01 } from '../util/clamp';
import { isRecord } from '../util/is-record';

export interface PanelLayout {
    /** 0..1 across the room the panel can travel horizontally (0 = left). */
    readonly x: number;
    /** 0..1 across the room the panel can travel vertically (0 = top). */
    readonly y: number;
    /** The resting panel's width in its `em`. */
    readonly widthEm: number;
    /** The resting panel's height in its `em`. */
    readonly heightEm: number;
    /**
     * The player put it in the bottom-left corner (`panel-corner.ts`): it is
     * drawn there at its size, and `x` and `y` only say about where that is.
     * Written only while it is.
     */
    readonly corner?: true;
    /**
     * With `corner`: its size was chosen while it rested on the dungeon's bar,
     * which left no room beside it, so it has that size there too. Without it,
     * such a log rests on the bar at its usual size. Written only while it is.
     */
    readonly overBar?: true;
}

/**
 * The largest size kept from storage, in `em`. Generous on purpose (the
 * docked panel is 30em wide; 200em is several screens at the smallest UI
 * size): it only throws out a hand-edited or corrupt number, never a size a
 * player could drag to. The drawn panel is clamped to the viewport anyway.
 */
export const PANEL_LAYOUT_MAX_EM = 200;

/**
 * Read a stored layout back: `undefined` unless every field is a finite
 * number. `x` and `y` are clamped into 0..1; a size must be above 0 and at
 * most `PANEL_LAYOUT_MAX_EM`, or the whole layout is dropped (half a layout
 * is not one, and the default docked panel is the safe answer).
 */
export function parsePanelLayout(raw: unknown): PanelLayout | undefined {
    if (!isRecord(raw)) return undefined;
    const { x, y, widthEm, heightEm } = raw;
    if (!isFiniteNumber(x) || !isFiniteNumber(y)) return undefined;
    if (!isSize(widthEm) || !isSize(heightEm)) return undefined;
    const corner = raw['corner'] === true;
    return {
        x: clamp01(x), y: clamp01(y), widthEm, heightEm,
        ...(corner ? { corner: true as const } : {}),
        ...(corner && raw['overBar'] === true ? { overBar: true as const } : {}),
    };
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isSize(value: unknown): value is number {
    return isFiniteNumber(value) && value > 0 && value <= PANEL_LAYOUT_MAX_EM;
}
