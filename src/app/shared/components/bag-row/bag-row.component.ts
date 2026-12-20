import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { BAG_ROW_ART_PX, rowTypeLength } from '../../config/list-rows.config';
import { ItemIconComponent } from '../item-icon/item-icon.component';
import { TypeIconComponent } from '../type-icon/type-icon.component';
import { BagMarkIconComponent } from './bag-mark-icon.component';
import { BAG_ROW_KEYS, bagTmFacts } from './bag-row-label';

/**
 * One bag stack as a list row (doc 85 §4), display only. Left to right: the
 * item's own sprite (`app-item-icon`) in a square box `BAG_ROW_ART_PX` wide
 * (owner question Q2), the name (registry English, `lang="en"` until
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
 * Every length but the art is in `em` off the row's font, so it fits design
 * space (the dungeon ground menu and the hub panel, `--ui-font-scale`) and
 * the band sheet alike. The art is `BAG_ROW_ART_PX` at the row's 14 px type
 * (`rowTypeLength`). A host whose sheet needs bigger small text sets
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
        '[style.--bag-row-art]': 'artSize',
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
                --type-icon-size: 0.8em;
                --type-icon-pixel-size: 0.8em;
                --bag-mark-icon-size: 0.9em;
            }

            .art {
                display: inline-flex;
                flex: none;
                width: var(--bag-row-art);
                height: var(--bag-row-art);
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

    private readonly trans = inject(TranslationService);
    protected readonly keys = BAG_ROW_KEYS;
    protected readonly artSize = rowTypeLength(BAG_ROW_ART_PX);
    protected readonly tm = computed(() => bagTmFacts(this.itemId()));

    /** The game's one translator, as every menu around the row reads it. */
    protected t(key: string): string {
        return String(this.trans.instant(key));
    }
}
