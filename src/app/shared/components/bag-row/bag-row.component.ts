import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { ItemIconComponent } from '../item-icon/item-icon.component';
import { TypeIconComponent } from '../type-icon/type-icon.component';
import { BagMarkIconComponent } from './bag-mark-icon.component';
import { BAG_ROW_KEYS, bagTmFacts } from './bag-row-label';

/**
 * One bag stack as a list row (doc 85 §4), display only. Left to right: the
 * item's own sprite (`app-item-icon`) in a square box (`artPx`, below), the name (registry English, `lang="en"` until
 * #5348), a TM's move type badge, the markers, each a glyph AND a word
 * (Sticky; Usable, in town only), the host's own marks, then the count.
 *
 * ## The host pattern
 *
 * The row goes INSIDE the list's own row button (the bag's
 * `appPmdCursorList` row in the dungeon ground menu and the hub Bag), which
 * keeps its focus, its handlers, its dimmed Sticky state and its
 * `aria-label` (`bagRowAriaLabel`, `bag-row-label.ts`); the row only owns
 * how it looks and holds no interactive element of its own (§2). Whatever
 * else a host draws after the markers (the quick-slot chip, #6105) is
 * projected content.
 *
 * Whether the item works in town is the HOST's to say (`townUse`):
 * `isTownUsable` is the town feature's, and `shared/` may not import a
 * feature. A TM's type comes from the item registry (`bagTmFacts`).
 *
 * ## Look
 *
 * Every length but a fixed art box is in `em` off the row's font, so it
 * fits design space (the dungeon ground menu and the hub panel,
 * `--ui-font-scale`) and the band sheet alike. The art's box is `artPx`
 * when the host gives one, and otherwise the row's font size (1em):
 *
 * - **The dungeon bag: `BAG_ROW_ART_PX`, 16 design px** (owner question
 *   Q2, answered 2026-12-20). Under the text's 0.625 line box, so its rows
 *   keep the list pages' height and nine a page at 1920x1080.
 * - **The town Bag: 1em.** Its rows' floor is already 26/14 of the text, so
 *   a sprite the text's size leaves them at 78 px and four a page.
 *
 * The box is drawn on every row, so every row on a page is one height and
 * the windowed list's `pageSize="auto"` still fits whole rows (doc 29
 * §6.1). A host whose sheet needs bigger small text sets
 * `--bag-row-small-min` (the hub's band sheet: 14 px). No focus or hover
 * style: the host control has those.
 */
@Component({
    selector: 'app-bag-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, TypeIconComponent, BagMarkIconComponent],
    host: {
        class: 'bag-row',
        '[attr.data-item]': 'itemId()',
        '[style.--bag-row-art]': 'artSize()',
    },
    template: `
        <span class="art" aria-hidden="true"><app-item-icon [itemId]="itemId()" /></span>
        <span class="name" lang="en">{{ name() }}</span>
        @if (tm(); as tm) {
        <app-type-icon class="tm-type" [type]="tm.type" />
        }
        @if (sticky()) {
        <span class="mark sticky"><app-bag-mark-icon mark="sticky" />{{ t(keys.sticky) }}</span>
        }
        @if (townUse()) {
        <span class="mark town"><app-bag-mark-icon mark="town" />{{ t(keys.town) }}</span>
        }
        <span class="marks"><ng-content /></span>
        <span class="count">×{{ count() }}</span>
    `,
    styles: [
        `
            :host {
                display: flex;
                align-items: center;
                gap: 0.3em;
                flex: 1 1 auto;
                min-width: 0;
                /* Every glyph stands under the dungeon rows' 0.625 line box
                   (UI_FONT_LINE_HEIGHT), so a TM's badge or a marker never
                   makes its row taller than the rest: 0.6em of the row for
                   the badge, 0.75 of the marker's 0.8em word for its glyph. */
                --type-icon-size: 0.6em;
                --type-icon-pixel-size: 0.6em;
                --bag-mark-icon-size: 0.75em;
            }

            .art {
                display: inline-flex;
                flex: none;
                width: var(--bag-row-art, 1em);
                height: var(--bag-row-art, 1em);
            }

            .art app-item-icon {
                width: 100%;
                height: 100%;
            }

            /* The one part that gives way when a row is tight: it ends in
               an ellipsis, and the full name is in the row's accessible
               name. The markers and the count keep their width. */
            .name {
                flex: 0 1 auto;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            /* A glyph AND a word, never color alone (WCAG 1.4.1): the
               glyph is drawn in the word's own color. */
            .mark {
                display: inline-flex;
                align-items: center;
                gap: 0.2em;
                flex: none;
                font-size: max(var(--bag-row-small-min, 0px), 0.8em);
                white-space: nowrap;
            }

            .mark.sticky {
                color: var(--pmd-warn);
            }

            .mark.town {
                color: var(--pmd-ok);
            }

            .marks {
                display: inline-flex;
                align-items: center;
                gap: 0.3em;
                flex: 1 0 auto;
            }

            .count {
                flex: none;
                font-size: max(var(--bag-row-small-min, 0px), 0.86em);
                font-variant-numeric: tabular-nums;
                opacity: 0.7;
                white-space: nowrap;
            }
        `,
    ],
})
export class BagRowComponent {
    /** The item's registry id: its sprite, and a TM's move. */
    readonly itemId = input.required<string>();
    /** The item's name, registry English. */
    readonly name = input.required<string>();
    readonly count = input.required<number>();
    /** The pile is stuck to the bag (doc 30 §1.4): the lock and its word. */
    readonly sticky = input(false);
    /** The item can be used or given in town, which only a town host knows. */
    readonly townUse = input(false);
    /** A fixed side for the sprite's box, in px (the dungeon bag's 16); none: the text's size. */
    readonly artPx = input<number | null>(null);

    private readonly trans = inject(TranslationService);
    protected readonly keys = BAG_ROW_KEYS;
    protected readonly artSize = computed(() => {
        const px = this.artPx();
        return px === null ? null : `${px}px`;
    });
    protected readonly tm = computed(() => bagTmFacts(this.itemId()));

    /** The game's one translator, as every menu around the row reads it. */
    protected t(key: string): string {
        return String(this.trans.instant(key));
    }
}
