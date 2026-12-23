import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { MoveDetails } from '../../lib/pokemon-data';

/** A move's damage category: Physical, Special or Status. */
export type MoveCategory = MoveDetails['category'];

/** One category glyph: its path on a 16-unit grid, how its holes are cut, and its color. */
export interface MoveCategoryGlyph {
    readonly d: string;
    readonly rule: 'nonzero' | 'evenodd';
    /**
     * The glyph's fill. Each is held to 3:1 (SC 1.4.11) on both ends of the
     * panel surface and under the cursor row's wash
     * (`move-category-icon.component.spec.ts`).
     */
    readonly color: string;
}

/**
 * The move category glyphs (doc 85 §6, mockup `06-art-order.svg`): a burst
 * for Physical, rings for Special and two arrows for Status. Original
 * shapes drawn for this game on a 16-unit grid, not the main series'
 * category marks.
 */
export const MOVE_CATEGORY_GLYPHS: Readonly<Record<MoveCategory, MoveCategoryGlyph>> = {
    Physical: {
        d: 'M8 1l1.6 3.7L13.5 3l-1.2 4L16 8l-3.7 1.6 1.2 4-3.9-1.7L8 15l-1.6-3.1-3.9 1.7 1.2-4L0 8l3.7-1.1L2.5 3l3.9 1.7L8 1Z',
        rule: 'evenodd',
        color: '#ff9a5c',
    },
    Special: {
        d: 'M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm0 2.2a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6Z',
        rule: 'evenodd',
        color: '#8fb4ff',
    },
    Status: {
        d: 'M4.5 1 8 5.5H5.7V15H3.3V5.5H1L4.5 1Zm7 14L8 10.5h2.3V1h2.4v9.5H15L11.5 15Z',
        rule: 'evenodd',
        color: '#c8c8d8',
    },
};

/**
 * The art strip's cell order (doc 85 §6: `ui/move-category-icons.png`,
 * Physical, Special, Status, 16×16 each). Nothing loads the strip yet: BM-8
 * adds a `MoveCategoryIconSheetService` on the `TypeIconSheetService`
 * pattern (one image per app, a `ready` signal) and an
 * `@if (sheet.ready())` branch in this template that draws
 * `moveCategoryIconCell(category)`, keeping the vector glyph below as the
 * fallback until the strip loads, or when it never does.
 */
export const MOVE_CATEGORY_ICON_ORDER: readonly MoveCategory[] = ['Physical', 'Special', 'Status'];

/** A category's cell on the strip. */
export function moveCategoryIconCell(category: MoveCategory): number {
    return Math.max(0, MOVE_CATEGORY_ICON_ORDER.indexOf(category));
}

/**
 * A move's category as a 16-unit glyph. Decoration: the category is said in
 * words in the row's accessible name and in the move's details, so the host
 * is `aria-hidden`. Sized in `em` off its parent's font, or by
 * `--move-category-icon-size`.
 */
@Component({
    selector: 'app-move-category-icon',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        'aria-hidden': 'true',
        class: 'move-category-icon',
        '[attr.data-category]': 'category()',
        '[style.color]': 'glyph().color',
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
                width: var(--move-category-icon-size, 1em);
                height: var(--move-category-icon-size, 1em);
            }

            svg {
                display: block;
                width: 100%;
                height: 100%;
            }
        `,
    ],
})
export class MoveCategoryIconComponent {
    readonly category = input.required<MoveCategory>();
    protected readonly glyph = computed(() => MOVE_CATEGORY_GLYPHS[this.category()] ?? MOVE_CATEGORY_GLYPHS.Status);
}
