import type { Page } from '@playwright/test';

/** One control a HUD dock item sits on: both named the way a reader would find them. */
export interface DockCover {
    dock: string;
    under: string;
}

/**
 * Every visible control OUTSIDE the HUD dock (`app-hud-dock`) that one of the
 * dock's items overlaps. Empty is the pass.
 *
 * #1189: the dock floats over the canvas box's bottom-right at z-index 45,
 * above the whole HUD overlay, so anything a design-space panel draws in that
 * corner is under it — at 390x844 its Chat pill sat on the home editor's
 * "3D view" and took the click. The overlap is read from layout rather than
 * from `elementFromPoint`, because a control half under the pill is still a
 * control a player misses.
 *
 * The dock's items are the elements its `.hud-dock-item` wrappers render (a
 * resting transcript included: it lets clicks through, but it draws over
 * whatever is under it). A control is anything a player can press or type
 * into, visible and with a box.
 *
 * Self-contained, because `page.evaluate` serialises it into the browser.
 */
export function controlsUnderDock(page: Page): Promise<DockCover[]> {
    return page.evaluate(() => {
        const dock = document.querySelector('app-hud-dock');
        if (!dock) return [];
        const name = (el: Element) => {
            const label = el.getAttribute('aria-label') ?? el.textContent ?? '';
            const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
            return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''} "${label.replace(/\s+/g, ' ').trim().slice(0, 40)}"`;
        };
        const visible = (el: Element) => {
            const box = el.getBoundingClientRect();
            if (box.width < 1 || box.height < 1) return null;
            const style = getComputedStyle(el);
            if (style.visibility === 'hidden' || Number(style.opacity) === 0) return null;
            return box;
        };
        const items: { el: Element; box: DOMRect }[] = [];
        for (const wrapper of Array.from(dock.querySelectorAll('.hud-dock-item'))) {
            for (const el of Array.from(wrapper.children)) {
                const box = visible(el);
                if (box) items.push({ el, box });
            }
        }
        const controls = Array.from(
            document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])'),
        ).filter(el => !dock.contains(el) && !(el as HTMLButtonElement).disabled);
        const covers: { dock: string; under: string }[] = [];
        for (const control of controls) {
            const box = visible(control);
            if (!box) continue;
            for (const item of items) {
                // One CSS px of slack: two boxes that only share an edge do not overlap.
                const overlapX = Math.min(box.right, item.box.right) - Math.max(box.left, item.box.left);
                const overlapY = Math.min(box.bottom, item.box.bottom) - Math.max(box.top, item.box.top);
                if (overlapX > 1 && overlapY > 1) covers.push({ dock: name(item.el), under: name(control) });
            }
        }
        return covers;
    });
}
