/**
 * The HUD pieces a floating panel must never cover (#6128: the chat over the
 * minimap, the quick items, the touch controls or a menu). Each one wears
 * `HUD_OBSTACLE_ATTR` on the element whose box IS the visible piece (the
 * minimap's plate, the move wheel's ring, never a full-screen backdrop), and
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
 * that wears `HUD_OBSTACLE_ATTR`. Zero-size, `display: none` and
 * `visibility: hidden` ones are skipped. A marked element that is `exclude`,
 * sits inside it or holds it is skipped too, so the panel being placed never
 * stands in its own way.
 */
export function readHudObstacles(root: ParentNode, exclude?: Element | null): NoticeRect[] {
    const doc = root instanceof Document ? root : (root as Node).ownerDocument;
    const view = doc?.defaultView;
    if (!view) return [];
    const selector = `[${HUD_OBSTACLE_ATTR}]`;
    const marked = Array.from(root.querySelectorAll(selector));
    if (root instanceof Element && root.matches(selector)) marked.unshift(root);
    const out: NoticeRect[] = [];
    for (const element of marked) {
        if (exclude && (element.contains(exclude) || exclude.contains(element))) continue;
        collectBoxes(element, view, out);
    }
    return out;
}
