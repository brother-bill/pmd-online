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

/** A box in CSS px, as `getBoundingClientRect` reads it. */
export interface DockRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** Where the dock's items are drawn, against the canvas box and the viewport. */
export interface DockLayout {
    viewport: { width: number; height: number };
    /** The game canvas's box; null before Phaser has injected it. */
    canvas: DockRect | null;
    items: (DockRect & { name: string })[];
}

/**
 * The HUD dock's items as laid out: each element its `.hud-dock-item`
 * wrappers render, visible and with a box, the way `controlsUnderDock`
 * collects them. Self-contained for `page.evaluate`, as that one is.
 */
export function readDockLayout(page: Page): Promise<DockLayout> {
    return page.evaluate(() => {
        const rect = (box: DOMRect) => ({ left: box.left, top: box.top, right: box.right, bottom: box.bottom });
        const name = (el: Element) => {
            const label = el.getAttribute('aria-label') ?? el.textContent ?? '';
            const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
            return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''} "${label.replace(/\s+/g, ' ').trim().slice(0, 40)}"`;
        };
        const canvas = document.querySelector('#game-container canvas');
        const items: (ReturnType<typeof rect> & { name: string })[] = [];
        for (const wrapper of Array.from(document.querySelectorAll('app-hud-dock .hud-dock-item'))) {
            for (const el of Array.from(wrapper.children)) {
                const box = el.getBoundingClientRect();
                if (box.width < 1 || box.height < 1) continue;
                const style = getComputedStyle(el);
                if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
                items.push({ ...rect(box), name: name(el) });
            }
        }
        return {
            viewport: { width: window.innerWidth, height: window.innerHeight },
            canvas: canvas ? rect(canvas.getBoundingClientRect()) : null,
            items,
        };
    });
}

/** Two boxes overlap by more than a CSS px on both axes: boxes that only share an edge do not. */
function overlaps(a: DockRect, b: DockRect): boolean {
    const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return x > 1 && y > 1;
}

/** Whether `inner` lies within `outer`, give or take a CSS px of rounding. */
function within(inner: DockRect, outer: DockRect): boolean {
    return (
        inner.left >= outer.left - 1 &&
        inner.top >= outer.top - 1 &&
        inner.right <= outer.right + 1 &&
        inner.bottom <= outer.bottom + 1
    );
}

/**
 * Everything wrong with where the dock's items sit (#3112). Empty is the pass.
 *
 * - `'canvas'` (a desktop, and a touch screen held sideways): every item is
 *   inside the canvas box, so none straddles a pillarbox bar, and no two
 *   items' boxes intersect.
 * - `'below-strip'` (a phone held upright, where the dock sits under the
 *   canvas strip and the deck's shoulder row): every item is inside the
 *   viewport, none covers the canvas strip, and no two intersect.
 *
 * Fewer than `atLeast` items is a fault too, so a poll on this cannot pass
 * on a dock that has not laid its items out yet.
 */
export function dockLayoutFaults(layout: DockLayout, rule: 'canvas' | 'below-strip', atLeast = 1): string[] {
    const { canvas, items, viewport } = layout;
    if (!canvas) return ['no game canvas'];
    if (items.length < atLeast) return [`${items.length} dock item(s), expected at least ${atLeast}`];
    const screen = { left: 0, top: 0, right: viewport.width, bottom: viewport.height };
    const faults: string[] = [];
    for (const item of items) {
        if (rule === 'canvas' && !within(item, canvas)) {
            faults.push(`${item.name} ${JSON.stringify(item)} is outside the canvas ${JSON.stringify(canvas)}`);
        }
        if (rule === 'below-strip') {
            if (!within(item, screen)) faults.push(`${item.name} ${JSON.stringify(item)} runs off the screen`);
            if (overlaps(item, canvas)) {
                faults.push(`${item.name} ${JSON.stringify(item)} covers the canvas strip ${JSON.stringify(canvas)}`);
            }
        }
    }
    items.forEach((a, i) => {
        for (const b of items.slice(i + 1)) {
            if (overlaps(a, b)) faults.push(`${a.name} and ${b.name} intersect`);
        }
    });
    return faults;
}
