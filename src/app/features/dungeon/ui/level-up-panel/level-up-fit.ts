import type { HudBox } from '../hud/hud-fit';

/**
 * The design px the level-up panel needs from the top of the game's picture
 * to its own foot, on a computer: 714 in English, 794 where the title takes
 * two lines (Spanish), measured 2026-12-27. Design space keeps it the same
 * at every size of screen and text.
 */
export const LEVEL_UP_PANEL_FOOT_PX = 800;

/** Whether the picture holds the whole panel. A box nobody has measured yet does. */
export function levelUpPanelFits(box: HudBox | null): boolean {
    return box === null || !(box.height > 0) || box.height >= LEVEL_UP_PANEL_FOOT_PX;
}

/**
 * Where the stat list scrolls to, page after page, when it is taller than
 * the room it has: whole rows only, the last page ending on the last row.
 * Empty when every row is in view. `pitch` is one row and the gap under it.
 */
export function statPages(list: { scrollHeight: number; clientHeight: number }, pitch: number): number[] {
    const end = list.scrollHeight - list.clientHeight;
    if (!(end > 1) || !(pitch > 0)) return [];
    const step = Math.max(1, Math.floor(list.clientHeight / pitch)) * pitch;
    const pages: number[] = [];
    for (let top = step; top < end; top += step) pages.push(top);
    return [...pages, end];
}
