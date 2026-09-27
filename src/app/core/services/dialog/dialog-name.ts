import type { DialogRef } from '@angular/cdk/dialog';

/**
 * A `DialogRef` stand-in for a dialog-shaped component rendered somewhere
 * that is not a CDK pane — see `FullViewPanelRef`.
 */
export interface NamedPanelRef {
    /** The element that carries the panel's `role`, or null before it renders. */
    nameTarget(): Element | null;
}

/**
 * Put a dialog's accessible name on the element assistive tech actually
 * announces — `DialogService`'s naming seam.
 *
 * CDK's `cdk-dialog-container` IS the dialog: it binds `[attr.role]` to
 * `DialogConfig.role` (default `'dialog'`) and owns the name slot,
 * `[attr.aria-label]` ← `DialogConfig.ariaLabel` (default `null`). A name
 * written on anything *inside* that container — the dialog frame, an `<h2>`
 * — is one element too deep: the modal a screen reader announces stays
 * nameless (WCAG 4.1.2). So nothing below the container may claim
 * `role="dialog"` either; the frame is a panel, not a dialog.
 *
 * Two ways in, one destination:
 * - a caller that knows the name up front passes `ariaLabel` (and `role`,
 *   for an alert dialog) on the config it hands `DialogService.open()`, and
 *   CDK renders it;
 * - content that only knows its own name once it renders — an i18n title, a
 *   match result — comes back through here via `PmdDialogFrameComponent`'s
 *   `label` input.
 *
 * The write is a direct attribute set rather than a config mutation on
 * purpose. By the time projected content exists, the container's host
 * binding has already been checked against `ariaLabel: null`; Angular only
 * re-writes an attribute binding when its value *changes*, so leaving the
 * config alone means the binding never fires again and cannot clobber this,
 * and no binding read during change detection sees a value it did not see
 * before (no ExpressionChangedAfterItHasBeenChecked).
 */
export function applyDialogName(ref: DialogRef<unknown> | null, name: string): void {
    // No ref: the frame is used outside a dialog. A ref without an overlay:
    // a spec (or a host) that stubs DialogRef just to satisfy a close()
    // call — there is no container to name, and that is not an error.
    // A panel inside a full-view surface (`FullViewPanels`) has no CDK
    // container; its ref names the element that carries its role instead.
    const container =
        (ref as Partial<NamedPanelRef> | null)?.nameTarget?.() ??
        ref?.overlayRef?.overlayElement?.querySelector('cdk-dialog-container');
    if (!container) return;
    const label = name.trim();
    if (label) container.setAttribute('aria-label', label);
    else container.removeAttribute('aria-label');
}
