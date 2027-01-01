/**
 * The HUD pieces a floating panel must never cover (#6128: the chat over the
 * minimap, the quick items, the touch controls or a menu). Each one wears
 * `HUD_OBSTACLE_ATTR` on the element whose box IS the visible piece (the
 * minimap's plate, a quick wheel's card, never a full-screen backdrop), and
 * `readHudObstacles` reads their boxes for `placeFloatingPanel`
 * (`floating-panel-placement.ts`).
 *
 * This is a different list from `data-screen-notice-avoid`
 * (`screen-notice-placement.ts`), which the chat itself wears so a notice
 * keeps off it. The chat never wears this attribute: it is the panel being
 * placed. `hud-obstacle-markers.spec.ts` holds the list.
 */

import type { NoticeRect } from '../screen-notice/screen-notice-placement';

/** The attribute a HUD piece wears to keep every floating panel off it. */
export const HUD_OBSTACLE_ATTR = 'data-hud-obstacle';

/**
 * Worn by the pieces only an open quick wheel has to be told about
 * (`quick-wheel-fit.ts`, which also keeps off everything that wears the
 * attribute above or `data-screen-notice-avoid`): the bottom bar's whole
 * plate, the floor banner, and the controls that ride the log's top edge,
 * outside the log's own box. The chat must not read these: two are its own,
 * and it stands flush beside the third.
 */
export const WHEEL_AVOID_ATTR = 'data-wheel-avoid';

/**
 * Sent on the window when the dungeon HUD stood its marked pieces somewhere
 * else (`hud-arranger.ts`): a piece that moves and keeps its size tells no
 * ResizeObserver, and a floating panel has to solve its place again.
 */
export const HUD_OBSTACLES_MOVED = 'pmd-hud-obstacles-moved';

/** The client boxes of one element, `display: contents` read through its children. */
function collectBoxes(element: Element, view: Window, out: NoticeRect[]): void {
    const style = view.getComputedStyle(element);
    if (style.display === 'none') return;
    if (style.display === 'contents') {
        // No box of its own (the HUD dock's .hud-dock-item): its children's are.
        for (const child of Array.from(element.children)) collectBoxes(child, view, out);
        return;
    }
    if (style.visibility === 'hidden' || style.visibility === 'collapse') return;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    out.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
}

/**
 * The client rects of every visible element under `root` (itself included)
 * that wears `HUD_OBSTACLE_ATTR` (or one of `attrs`). Zero-size, `display: none` and
 * `visibility: hidden` ones are skipped. A marked element that is `exclude`,
 * sits inside it or holds it is skipped too, so the panel being placed never
 * stands in its own way. `skip` leaves out more of them.
 */
export function readHudObstacles(
    root: ParentNode,
    exclude?: Element | null,
    attrs: readonly string[] = [HUD_OBSTACLE_ATTR],
    skip: (piece: Element) => boolean = () => false,
): NoticeRect[] {
    const doc = root instanceof Document ? root : (root as Node).ownerDocument;
    const view = doc?.defaultView;
    if (!view) return [];
    const selector = attrs.map(attr => `[${attr}]`).join(', ');
    const marked = Array.from(root.querySelectorAll(selector));
    if (root instanceof Element && root.matches(selector)) marked.unshift(root);
    const out: NoticeRect[] = [];
    for (const element of marked) {
        if ((exclude && (element.contains(exclude) || exclude.contains(element))) || skip(element)) continue;
        collectBoxes(element, view, out);
    }
    return out;
}
