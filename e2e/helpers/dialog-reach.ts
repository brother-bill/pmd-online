import type { Page } from '@playwright/test';

/**
 * Whether the open dialog's controls can be reached where they are drawn, on
 * a screen too short for the layout's first idea (polish pass 2026-11-22: on
 * a phone held sideways, 844x390, the Trade Post's empty Market drew
 * Pelipper over the search field and clipped its two buttons off the bottom
 * of the shelf, and Sudowoodo's closed stall did the same under its tabs).
 *
 * Three questions, all in real CSS px, in the topmost dialog pane:
 *
 * - `unreachableControls`: every rendered control under `scope` (a tab panel
 *   by default) is on screen, inside every box that clips it, and is what a
 *   tap at its center lands on. A region the player can scroll (computed
 *   `overflow` `auto` or `scroll`, and taller or wider than its box) is
 *   scrolled to the control first, the way a finger or focus would, clear of
 *   what is fixed over its ends (its `scroll-padding`); a box
 *   that only clips (`hidden`, `clip`: a windowed shelf, a `scroll="none"`
 *   frame body) is never scrolled, since nobody can scroll it, and
 *   `scrollIntoView` would have scrolled it anyway and hidden the fault.
 *   A disabled control skips the tap (it may take no pointer events) and
 *   keeps the rest.
 * - `overlapFaults`: no `subjects` box intersects any `obstacles` box, and
 *   every subject is wholly on screen: "the empty line does not sit on the
 *   search field". Each subject is first brought into the regions the
 *   player can scroll, as above: on a phone's screen the frame's column
 *   scrolls the whole dialog under its pinned title (#2094), so a subject
 *   a scroll brings wholly on screen is on screen. The obstacles are
 *   measured after that scroll, where the player sees them.
 * - `cutOffParts`: each `parts` box is wholly on screen and inside every box
 *   that clips it, where it stands, with nothing scrolled to it: "the action
 *   and the line saying why it is refused are always in view". It reads text
 *   as well as controls, and a part that is not drawn at all is a fault.
 *
 * `unreachableControls` and `cutOffParts` take another `root` for a surface
 * that is not a dialog pane: `BAND_SHEET.root`, the sheet under a portrait
 * phone's canvas.
 */

/** The default surface: the topmost dialog pane. */
const DIALOG_PANE = '.pmd-dialog-pane';

/** In-page: serialized, so self-contained. */
const REACH_FAULTS = ({ root: surface, scope, where }: { root: string; scope: string; where: string }): string[] => {
    const pane = [...document.querySelectorAll<HTMLElement>(surface)].pop();
    if (!pane) return [`${where}: no ${surface}`];
    const SLACK = 1;
    const rendered = (el: Element) => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return false;
        for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
            if (style.clip === 'rect(0px, 0px, 0px, 0px)') return false;
        }
        return true;
    };
    const describe = (el: Element | null) => {
        if (!el) return 'nothing';
        const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ');
        const classes = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
        return `${el.tagName.toLowerCase()}${classes.map(c => `.${c}`).join('')} "${label.slice(0, 40)}"`;
    };
    const box = (r: DOMRect) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    const scrolls = (value: string) => value === 'auto' || value === 'scroll';
    /** Screen px of a region's end that its scroll padding keeps clear: the fixed title or footer. */
    const pinned = (padding: string, node: HTMLElement) =>
        (parseFloat(padding) || 0) * (node.clientHeight > 0 ? node.getBoundingClientRect().height / node.clientHeight : 1);
    const clips = (value: string) => value !== 'visible';
    const controls = [...pane.querySelectorAll(scope)].flatMap(root => [
        ...root.querySelectorAll<HTMLElement>(
            'button, input, select, textarea, a[href], [role="button"], [role="tab"], [tabindex="0"]',
        ),
    ]);
    const faults: string[] = [];
    for (const el of new Set(controls)) {
        if (!rendered(el)) continue;
        // Bring it into each region the player can scroll, innermost first.
        for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            const r = el.getBoundingClientRect();
            const a = node.getBoundingClientRect();
            if (scrolls(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
                const top = a.top + pinned(style.scrollPaddingTop, node);
                const bottom = a.bottom - pinned(style.scrollPaddingBottom, node);
                if (r.top < top) node.scrollTop -= top - r.top;
                else if (r.bottom > bottom) node.scrollTop += Math.min(r.bottom - bottom, r.top - top);
            }
            if (scrolls(style.overflowX) && node.scrollWidth > node.clientWidth + 1) {
                if (r.left < a.left) node.scrollLeft -= a.left - r.left;
                else if (r.right > a.right) node.scrollLeft += Math.min(r.right - a.right, r.left - a.left);
            }
        }
        const r = el.getBoundingClientRect();
        const name = describe(el);
        if (r.left < -SLACK || r.top < -SLACK || r.right > innerWidth + SLACK || r.bottom > innerHeight + SLACK) {
            faults.push(`${where}: ${name} is off screen at ${box(r)}`);
            continue;
        }
        let clipped: Element | null = null;
        for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (!clips(style.overflowX) && !clips(style.overflowY)) continue;
            const a = node.getBoundingClientRect();
            const outY = clips(style.overflowY) && (r.top < a.top - SLACK || r.bottom > a.bottom + SLACK);
            const outX = clips(style.overflowX) && (r.left < a.left - SLACK || r.right > a.right + SLACK);
            if (outX || outY) {
                clipped = node;
                break;
            }
        }
        if (clipped) {
            faults.push(`${where}: ${name} at ${box(r)} is clipped by ${describe(clipped)} at ${box(clipped.getBoundingClientRect())}`);
            continue;
        }
        if (el.matches(':disabled, [aria-disabled="true"]')) continue;
        const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        if (!hit || !(hit === el || el.contains(hit))) {
            faults.push(`${where}: a tap on ${name} at ${box(r)} lands on ${describe(hit)}`);
        }
    }
    return faults;
};

/** Every rendered control under `scope` in the open dialog that a finger cannot reach where it is drawn. */
export async function unreachableControls(page: Page, where: string, scope = '[role="tabpanel"]', root = DIALOG_PANE): Promise<string[]> {
    return page.evaluate(REACH_FAULTS, { root, scope, where });
}

/** In-page: serialized, so self-contained. */
const OVERLAP_FAULTS = ({
    where,
    subjects,
    obstacles,
}: {
    where: string;
    subjects: readonly string[];
    obstacles: readonly string[];
}): string[] => {
    const pane = [...document.querySelectorAll<HTMLElement>('.pmd-dialog-pane')].pop();
    if (!pane) return [`${where}: no dialog pane`];
    const box = (r: DOMRect) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    const all = (selectors: readonly string[]) =>
        selectors.flatMap(selector =>
            [...pane.querySelectorAll<HTMLElement>(selector)]
                .map(el => ({ selector, el, rect: el.getBoundingClientRect() }))
                .filter(({ rect }) => rect.width >= 1 && rect.height >= 1),
        );
    const scrolls = (value: string) => value === 'auto' || value === 'scroll';
    /** Screen px of a region's end that its scroll padding keeps clear: the fixed title or footer. */
    const pinned = (padding: string, node: HTMLElement) =>
        (parseFloat(padding) || 0) * (node.clientHeight > 0 ? node.getBoundingClientRect().height / node.clientHeight : 1);
    /** Scroll every region the player can scroll to `el`, innermost first (as `REACH_FAULTS`). */
    const bringIn = (el: HTMLElement) => {
        for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            const r = el.getBoundingClientRect();
            const a = node.getBoundingClientRect();
            if (scrolls(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
                const top = a.top + pinned(style.scrollPaddingTop, node);
                const bottom = a.bottom - pinned(style.scrollPaddingBottom, node);
                if (r.top < top) node.scrollTop -= top - r.top;
                else if (r.bottom > bottom) node.scrollTop += Math.min(r.bottom - bottom, r.top - top);
            }
            if (scrolls(style.overflowX) && node.scrollWidth > node.clientWidth + 1) {
                if (r.left < a.left) node.scrollLeft -= a.left - r.left;
                else if (r.right > a.right) node.scrollLeft += Math.min(r.right - a.right, r.left - a.left);
            }
        }
    };
    const faults: string[] = [];
    for (const subject of all(subjects)) {
        bringIn(subject.el);
        const r = subject.el.getBoundingClientRect();
        const blocks = all(obstacles);
        if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) {
            faults.push(`${where}: ${subject.selector} is off screen at ${box(r)}`);
        }
        for (const block of blocks) {
            const b = block.rect;
            const x = Math.min(r.right, b.right) - Math.max(r.left, b.left);
            const y = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
            if (x > 0.5 && y > 0.5) {
                faults.push(`${where}: ${subject.selector} at ${box(r)} sits on ${block.selector} at ${box(b)}`);
            }
        }
    }
    return faults;
};

/** Every `subjects` box that is off screen or intersects an `obstacles` box, in the open dialog. */
export async function overlapFaults(
    page: Page,
    where: string,
    subjects: readonly string[],
    obstacles: readonly string[],
): Promise<string[]> {
    return page.evaluate(OVERLAP_FAULTS, { where, subjects, obstacles });
}

/** In-page: serialized, so self-contained. */
const CUT_OFF_PARTS = ({ root, where, parts }: { root: string; where: string; parts: readonly string[] }): string[] => {
    const pane = [...document.querySelectorAll<HTMLElement>(root)].pop();
    if (!pane) return [`${where}: no ${root}`];
    const SLACK = 1;
    const box = (r: DOMRect) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    return parts.flatMap(part => {
        const el = pane.querySelector<HTMLElement>(part);
        const r = el?.getBoundingClientRect();
        if (!el || !r || r.width < 1 || r.height < 1) return [`${where}: ${part} is not drawn`];
        if (r.left < -SLACK || r.top < -SLACK || r.right > innerWidth + SLACK || r.bottom > innerHeight + SLACK) {
            return [`${where}: ${part} is off screen at ${box(r)}`];
        }
        for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            const a = node.getBoundingClientRect();
            const outY = style.overflowY !== 'visible' && (r.top < a.top - SLACK || r.bottom > a.bottom + SLACK);
            const outX = style.overflowX !== 'visible' && (r.left < a.left - SLACK || r.right > a.right + SLACK);
            if (outX || outY) return [`${where}: ${part} at ${box(r)} is cut off by .${node.className} at ${box(a)}`];
        }
        return [];
    });
};

/** Every one of `parts` the open dialog draws cut off, off screen or not at all, without scrolling anything. */
export async function cutOffParts(page: Page, where: string, parts: readonly string[], root = DIALOG_PANE): Promise<string[]> {
    return page.evaluate(CUT_OFF_PARTS, { root, where, parts });
}
