import { Directive, inject } from '@angular/core';
import { TabPanel } from '@angular/aria/tabs';

/** What `TabPanelPattern.tabIndex` is replaced with: never a tab stop. */
const NEVER_A_TAB_STOP = (): -1 => -1;

/**
 * Takes an `ngTabPanel` back OUT of the tab sequence. Goes on the panel
 * element, next to `ngTabPanel`, whenever the panel's content is focusable.
 *
 * ## Why this exists
 *
 * `@angular/aria`'s `TabPanelPattern` (21.2.13, `_tabs-chunk.mjs`) is
 * unconditional:
 *
 * ```ts
 * hidden   = computed(() => this.inputs.tab()?.expanded() === false);
 * tabIndex = computed(() => this.hidden() ? -1 : 0);
 * ```
 *
 * so every VISIBLE panel gets `tabindex="0"`; the library never asks whether
 * the panel holds anything focusable. The ARIA APG only puts a tabpanel in
 * the tab sequence when it has NO focusable descendants — and ours are full
 * of them: each panel holds an `ngGrid focusMode="roving"`, which is already
 * its own single tab stop. A panel that is ALSO a tab stop costs a Tab press
 * to walk past, and because this app's one focus ring is INSET on `:focus`,
 * it paints a gold border around the whole grid, which reads as "the grid is
 * selected" rather than "the cursor is here" (owner, 2026-09-20).
 *
 * The previous fix bounced focus off the panel from a `(focus)` handler, and
 * that is what the owner saw next, on 2026-09-21: "it focuses two elements
 * very quick and its very jarring". The bounce defers to `afterNextRender`,
 * so the panel really did hold focus for a frame first. Not being a tab stop
 * is one focus move where the bounce was two.
 *
 * ## Why it replaces the pattern's signal instead of binding the attribute
 *
 * Neither binding wins against the library, both measured (jsdom, Angular
 * 21.2, `panel-not-a-tab-stop.spec.ts` is the surviving half of the probe):
 *
 * - a template `[attr.tabindex]="-1"` on the panel element → still `0`. The
 *   element's own update block runs BEFORE host bindings in `refreshView`,
 *   so the directive writes last.
 * - the same binding from a directive's `host`, even listed after `TabPanel`
 *   in `imports` → still `0`.
 * - setting the attribute from an `afterRenderEffect` → `0` on the first
 *   render, `-1` only from the next change detection on. A tab stop for one
 *   frame is exactly the bug.
 *
 * `tabIndex` is a plain instance field on the pattern, and the directive's
 * host binding calls it (`'[attr.tabindex]': '_pattern.tabIndex()'`) on every
 * pass — so replacing the field is the one change that is in effect before
 * the first write and can never be re-ordered behind anything. `_pattern` is
 * declared in the package's public `.d.ts`, so an upgrade that drops or
 * renames it fails the build rather than silently reverting the fix, and the
 * spec covers an upgrade that keeps the field but changes how it is read.
 *
 * The panel stays programmatically focusable (`-1`, not absent), which is
 * what the tab strip's `aria-controls` wiring and scripted focus expect.
 */
@Directive({
    selector: '[appPanelNotATabStop]',
    standalone: true,
})
export class PanelNotATabStopDirective {
    constructor() {
        const panel = inject(TabPanel);
        (panel._pattern as { tabIndex: () => -1 | 0 }).tabIndex = NEVER_A_TAB_STOP;
    }
}
