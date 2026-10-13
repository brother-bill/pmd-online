/**
 * The menus' frame: a 24×24 nine-patch (PMDO's `MenuBorder`, frame 0, the
 * green ring), 8 source px a side, transparent in the middle.
 *
 * The DOM wears it as `--pmd-menu-border` (`url(...) 8`, set by
 * `UiOverlayAssetLoaderService`); a canvas surface that wants to match the
 * menus (the loading screen's bar) loads the same file as a texture under
 * `MENU_BORDER_KEY` and nine-slices it at the same 8.
 */
export const MENU_BORDER_PATH = 'ui/menu-border/MenuBorder-0.png';
export const MENU_BORDER_KEY = 'menuBorder';
export const MENU_BORDER_SLICE = 8;
