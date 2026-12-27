import type { HudBox } from '../hud/hud-fit';

/**
 * The design px the level-up panel needs from the top of the game's picture
 * to its own foot: where it stands (`--dhud-leader-top`) and its height,
 * which design space keeps the same at every size of screen and text.
 */
export const LEVEL_UP_PANEL_FOOT_PX = 730;

/** Whether the picture holds the whole panel. A box nobody has measured yet does. */
export function levelUpPanelFits(box: HudBox | null): boolean {
    return box === null || !(box.height > 0) || box.height >= LEVEL_UP_PANEL_FOOT_PX;
}
