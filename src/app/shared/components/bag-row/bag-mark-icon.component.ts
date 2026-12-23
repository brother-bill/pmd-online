import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** A bag row's marker: the pile is stuck to the bag, or the item works in town. */
export type BagMark = 'sticky' | 'town';

/** One marker glyph: its path on a 16-unit grid and how its holes are cut. */
export interface BagMarkGlyph {
    readonly d: string;
    readonly rule: 'nonzero' | 'evenodd';
}

/**
 * The bag markers (doc 85 §6, mockup `06-art-order.svg`): a padlock for a
 * Sticky pile (it replaces the row's old 🔒 emoji, which drew in whatever
 * color font the device had) and a star for an item usable in town.
 * Original shapes on a 16-unit grid. Each is drawn in `currentColor`, the
 * color of the word it always sits beside, so it shares that word's
 * contrast (`menu-panel.layout.spec.ts`).
 */
export const BAG_MARK_GLYPHS: Readonly<Record<BagMark, BagMarkGlyph>> = {
    sticky: {
        d: 'M4 7V5a4 4 0 1 1 8 0v2h1v8H3V7h1Zm2 0h4V5a2 2 0 1 0-4 0v2Zm1 3v3h2v-3H7Z',
        rule: 'evenodd',
    },
    town: {
        d: 'M8 1l1.8 4.6L15 6l-4 3.3L12.3 15 8 12.2 3.7 15 5 9.3 1 6l5.2-.4L8 1Z',
        rule: 'evenodd',
    },
};

/**
 * The art strip's cell order (doc 85 §6: `ui/bag-marks.png`, Sticky then
 * Use in town, 16×16 each). Nothing loads the strip yet: BM-8 adds a sheet
 * service on the `TypeIconSheetService` pattern and an
 * `@if (sheet.ready())` branch here that draws `bagMarkCell(mark)`, keeping
 * the vector glyph below as the fallback.
 */
export const BAG_MARK_ORDER: readonly BagMark[] = ['sticky', 'town'];

/** A marker's cell on the strip. */
export function bagMarkCell(mark: BagMark): number {
    return Math.max(0, BAG_MARK_ORDER.indexOf(mark));
}

/**
 * A bag marker as a 16-unit glyph. Decoration beside its word (WCAG 1.4.1),
 * so the host is `aria-hidden`. Sized in `em` off its parent's font.
 */
@Component({
    selector: 'app-bag-mark-icon',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        'aria-hidden': 'true',
        class: 'bag-mark-icon',
        '[attr.data-mark]': 'mark()',
    },
    template: `
        <svg viewBox="0 0 16 16" focusable="false" aria-hidden="true">
            <path fill="currentColor" [attr.fill-rule]="glyph().rule" [attr.d]="glyph().d" />
        </svg>
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                flex: none;
                width: var(--bag-mark-icon-size, 1em);
                height: var(--bag-mark-icon-size, 1em);
            }

            svg {
                display: block;
                width: 100%;
                height: 100%;
            }
        `,
    ],
})
export class BagMarkIconComponent {
    readonly mark = input.required<BagMark>();
    protected readonly glyph = computed(() => BAG_MARK_GLYPHS[this.mark()]);
}
