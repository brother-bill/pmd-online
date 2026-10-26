import { Directive, ElementRef, inject, input } from '@angular/core';

/** The look a lib button takes. */
export type PmdButtonVariant = '' | 'primary' | 'card';

/**
 * The lib's button: `<button appPmdButton>` (or `appPmdButton="primary"`,
 * `appPmdButton="card"`). Every interactive control outside the shared lib
 * is one of these, a lib list/menu row, or a native form field — never a
 * hand-rolled button with its own focus, hover or selected styling
 * (`pmd/no-raw-interactive`, `pmd/no-component-interaction-styles`).
 *
 * What it gives, all owned by `src/styles.scss` so one fix reaches every
 * screen:
 * - the `.pmd-button` look and its hover wash;
 * - the ONE focus cursor (the global inset gold ring, on `:focus`, so the
 *   pad's `element.focus()` paints it exactly like Tab does);
 * - the ONE selected state: bind `[attr.aria-pressed]` for a toggle or a
 *   choice (a side, an amount, a speed) and it draws the gold border and
 *   wash — never a component's own `[aria-pressed]` rule;
 * - `card`: a block-level choice tile (a bet side, a loot piece) with the
 *   same three states, for grids of selectable cards;
 * - `type="button"` unless the template says otherwise, so a button in a
 *   form never submits it by accident.
 */
@Directive({
    selector: 'button[appPmdButton], a[appPmdButton]',
    standalone: true,
    host: {
        class: 'pmd-button',
        '[class.pmd-button--primary]': "variant() === 'primary'",
        '[class.pmd-button--card]': "variant() === 'card'",
        '[attr.type]': "type() ?? (isButton ? 'button' : null)",
    },
})
export class PmdButtonDirective {
    readonly variant = input<PmdButtonVariant>('', { alias: 'appPmdButton' });
    /** Defaults to "button" on a `<button>`; pass `type="submit"` to submit. */
    readonly type = input<string | null>(null);

    protected readonly isButton =
        inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.tagName === 'BUTTON';
}
