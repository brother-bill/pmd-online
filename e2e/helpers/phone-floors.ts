import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { UI_FIELD_FONT_MIN_PX, UI_TEXT_FLOOR_PX, UI_TOUCH_TARGET_PX } from '@pmd-app/shared/config/ui-scale.config';

/**
 * The phone floors in a real layout (hub audit 2026-11-06, styles.scss
 * "Phone floors"): every control a finger can press in the open dialog at
 * least `UI_TOUCH_TARGET_PX` on both axes, and every visible run of text at
 * least `UI_TEXT_FLOOR_PX` where it lands, in real CSS px.
 *
 * The tokens, the queries and the stylesheet sweep are unit-tested
 * (`ui-scale.config.spec.ts`, "UI phone floors"); what only a browser knows
 * is whether a component's own rule beat the floor (a `min-height`, a fixed
 * box, a font size the sweep could not read), which is what this measures.
 *
 * What counts:
 * - **A target** is a native control (a button, a link, a field, a select,
 *   a summary) or an element whose role says a finger presses it. A checkbox
 *   or radio is measured by its label when the label is the bigger of the
 *   two, since a tap on either toggles it. A disabled control is no target.
 *   Not counted: the custom scrollbar (`role="scrollbar"`), whose hit column
 *   stays at AA's 24 so it cannot take a row's taps and which a finger does
 *   not need (it scrolls the region itself), and a focus-parking cell (an
 *   empty grid's `tabindex` placeholder), which does nothing when tapped.
 * - **Text** is every non-blank text node in the pane whose element is
 *   rendered, `aria-hidden` cues included (a player reads the Q/E beside a
 *   tab strip). Its size is the computed font size times the element's
 *   effective zoom (`currentCSSZoom`), i.e. what the screen shows.
 * - **A field** is a text input, textarea or select. Its font is at least
 *   `UI_FIELD_FONT_MIN_PX` both computed and drawn, or iOS zooms the page in
 *   when it is tapped (styles.scss, "Text fields never zoom the page").
 */

/** One floor broken: what, and how big it came out. */
export interface PhoneFloorFault {
    readonly kind: 'target' | 'text' | 'field';
    readonly what: string;
    readonly size: string;
}

/** In-page: the faults in the topmost dialog pane. Serialized, so self-contained. */
const PANE_FAULTS = ({ minTarget, minText, minField }: { minTarget: number; minText: number; minField: number }): PhoneFloorFault[] | null => {
    const pane = [...document.querySelectorAll<HTMLElement>('.pmd-dialog-pane')].pop();
    if (!pane) return null;
    const rendered = (el: Element) => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return false;
        for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
            // The sr-only idiom: on the page for a screen reader, not on screen.
            if (style.clip === 'rect(0px, 0px, 0px, 0px)') return false;
        }
        return true;
    };
    const describe = (el: Element) => {
        const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ');
        const classes = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
        return `${el.tagName.toLowerCase()}${classes.map(c => `.${c}`).join('')} "${label.slice(0, 40)}"`;
    };
    // Sub-pixel layout: a 44px floor through a 1.08 zoom lands on 43.99.
    const SLACK = 0.5;
    const faults: PhoneFloorFault[] = [];
    const targets = pane.querySelectorAll(
        [
            'button:not([disabled])',
            'a[href]',
            'input:not([type="hidden"]):not([disabled])',
            'select:not([disabled])',
            'textarea:not([disabled])',
            'summary',
            ...['button', 'tab', 'option', 'menuitem', 'checkbox', 'radio', 'switch', 'slider'].map(role => `[role="${role}"]`),
        ].join(', '),
    );
    for (const el of targets) {
        if (el.matches(':disabled') || !rendered(el)) continue;
        let box = el.getBoundingClientRect();
        if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
            for (const label of el.labels ?? []) {
                const r = label.getBoundingClientRect();
                if (Math.min(r.width, r.height) > Math.min(box.width, box.height)) box = r;
            }
        }
        if (box.width < minTarget - SLACK || box.height < minTarget - SLACK) {
            faults.push({ kind: 'target', what: describe(el), size: `${box.width.toFixed(1)}x${box.height.toFixed(1)}` });
        }
    }
    const fields = pane.querySelectorAll<HTMLElement>(
        'input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="button"], [type="submit"], [type="reset"], [type="image"]), textarea, select',
    );
    for (const el of fields) {
        if (!rendered(el)) continue;
        const computed = Number.parseFloat(getComputedStyle(el).fontSize);
        const drawn = computed * ((el as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1);
        if (Math.min(computed, drawn) < minField - 0.05) {
            faults.push({ kind: 'field', what: describe(el), size: `${computed.toFixed(2)}px computed, ${drawn.toFixed(2)}px drawn` });
        }
    }
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node.parentElement;
        if (!el || seen.has(el) || !node.textContent?.trim() || !rendered(el)) continue;
        seen.add(el);
        const zoom = (el as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
        const px = Number.parseFloat(getComputedStyle(el).fontSize) * zoom;
        if (px < minText - 0.05) faults.push({ kind: 'text', what: describe(el), size: `${px.toFixed(2)}px` });
    }
    return faults;
};

/**
 * The open dialog's faults, read once its entry animation has finished
 * (`pmd-dialog-in` scales the container 0.96 -> 1, which would read every
 * box 4% small). `null` when no dialog pane is open.
 */
export async function phoneFloorFaults(page: Page): Promise<PhoneFloorFault[] | null> {
    await page.evaluate(async () => {
        const container = [...document.querySelectorAll('cdk-dialog-container')].pop();
        await Promise.all((container?.getAnimations() ?? []).map(a => a.finished.catch(() => undefined)));
    });
    return page.evaluate(PANE_FAULTS, { minTarget: UI_TOUCH_TARGET_PX, minText: UI_TEXT_FLOOR_PX, minField: UI_FIELD_FONT_MIN_PX });
}

/** `phoneFloorFaults` as one line each, `<where>: <kind> <what> <size>`, for an `expect(...).toEqual([])`. */
export async function phoneFloorFaultLines(page: Page, where: string): Promise<string[]> {
    const faults = await phoneFloorFaults(page);
    expect(faults, `${where}: no dialog pane open`).not.toBeNull();
    return faults!.map(f => `${where}: ${f.kind} ${f.what} ${f.size}`);
}
