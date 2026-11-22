/**
 * The old green frame: a 24×24 nine-patch (PMDO's `MenuBorder`, frame 0, the
 * green ring), 8 source px a side, transparent in the middle.
 *
 * No MENU wears it any more. The main menu, the quiz, the hub's Tab menu and
 * the dungeon's Action menu are HUD panels (`--hud-panel-*`; owner
 * 2026-11-20 and 2026-11-22). What still does is a set of panels: the
 * Colosseum's HUD, placement and army picker, the rhythm game's panel and
 * title card, the move preview card, and `PmdDialogFrame`'s opt-in
 * `classic` variant (no caller today).
 *
 * The DOM wears it as `--pmd-menu-border` (`url(...) 8`, set by
 * `UiOverlayAssetLoaderService`); the loading screen's bar loads the same
 * file as a texture under `MENU_BORDER_KEY` and nine-slices it at the same 8.
 */
export const MENU_BORDER_PATH = 'ui/menu-border/MenuBorder-0.png';
export const MENU_BORDER_KEY = 'menuBorder';
export const MENU_BORDER_SLICE = 8;
