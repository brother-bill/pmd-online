import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { isExclusiveItem } from '../../config/item-registry';
import { hasItemIcon } from '../../lib/items/item-icon';
import { EXCLUSIVE_BAG_GLYPH, EXCLUSIVE_BAG_KEYS } from '../../lib/items/exclusive-team-helps';
import { itemNameLang } from '../../lib/items/item-name';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';
import { ItemIconComponent } from '../item-icon/item-icon.component';
import { ExclusiveMarkPreviewService } from '../item-icon/exclusive-mark-preview.service';
import { ExclusiveMarkComponent } from '../item-icon/exclusive-mark.component';
import { TypeIconComponent } from '../type-icon/type-icon.component';
import { BagMarkIconComponent } from './bag-mark-icon.component';
import { BAG_ROW_KEYS, bagTmFacts } from './bag-row-label';

/**
 * One bag stack as a list row (doc 85 §4), display only. Left to right: the
 * item's own sprite (`app-item-icon`) in a square box (`artPx`, below),
 * the name (the host's `itemNameText`, `lang="en"` where that is English
 * on a page that is not: `itemNameLang`), a TM's move type
 * badge, the markers, each a glyph AND a word (Sticky; works from the bag,
 * for an exclusive item, doc 88 §6; Usable, in town only), the host's own
 * marks (the dungeon's quick-slot chip), then the count.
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
 * feature. A TM's type and whether an item is exclusive come from the item
 * registry (`bagTmFacts`, `isExclusiveItem`), so both menus mark the same
 * rows. The row's words are in the host button's `aria-label` too: the
 * dungeon's `itemAriaLabel` says stuck, works from the bag and the quick
 * slot, and `bagRowAriaLabel` adds a TM's type and "usable in town".
 *
 * The sprite's box is always there, art or not (an id with no icon chain,
 * a chain that ran out), so every row on a page is one height.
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
    imports: [ItemIconComponent, ExclusiveMarkComponent, TypeIconComponent, BagMarkIconComponent],
    host: {
        class: 'bag-row',
        '[attr.data-item]': 'itemId()',
        '[class.tight]': 'besideMark() && artPx() !== null',
        '[style.--bag-row-art]': 'artSize()',
    },
    template: `
        <span class="art" aria-hidden="true">
            @if (showArt()) {
            <app-item-icon [itemId]="itemId()" (failed)="artFailed.set(true)" />
            }
            @if (cornerMark()) {
            <app-exclusive-mark [itemId]="itemId()" place="corner" />
            }
        </span>
        <span class="name" [attr.lang]="nameLang()">{{ name() }}</span>
        @if (besideMark()) {
        <app-exclusive-mark class="beside" [itemId]="itemId()" place="beside" />
        }
        @if (tm(); as tm) {
        <app-type-icon class="tm-type" [type]="tm.type" />
        }
        @if (sticky()) {
        <span class="mark sticky"><app-bag-mark-icon mark="sticky" />{{ t(keys.sticky) }}</span>
        }
        @if (exclusive()) {
        <span class="mark exclusive"><span class="glyph" aria-hidden="true">{{ exclusiveGlyph }}</span>{{ t(exclusiveKey) }}</span>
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
                position: relative;
                /* Preview: two thirds of the sprite's box, on its corner. */
                --exclusive-mark-size: calc(var(--bag-row-art, 1em) * 0.68);
                --exclusive-mark-inset: calc(var(--bag-row-art, 1em) * -0.2);
                display: inline-flex;
                flex: none;
                width: var(--bag-row-art, 1em);
                height: var(--bag-row-art, 1em);
            }

            .art app-item-icon {
                width: 100%;
                height: 100%;
            }

            /* Preview: hung over its line's edges, so no row grows. The
               dungeon's rows (a fixed art box) stand closer than the text is
               high, so its mark is smaller, or it would cover its neighbors'. */
            .beside {
                --exclusive-mark-size: 1.15em;
                margin-block: -0.3em;
            }

            :host(.tight) .beside {
                --exclusive-mark-size: 0.85em;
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

            /* Works from the bag (doc 88 §6): the word carries it, the info
               color is the second signal. */
            .mark.exclusive {
                color: var(--pmd-info);
            }

            /* The marker's emoji is drawn by a fallback face, whose own line
               box would stand taller than the dungeon rows' 0.625 one and
               grow that row: a fixed box as tall as the other glyphs
               (--bag-mark-icon-size), the emoji painted over its edges. */
            .glyph {
                display: inline-block;
                flex: none;
                height: var(--bag-mark-icon-size, 1em);
                line-height: var(--bag-mark-icon-size, 1em);
                overflow: visible;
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
    /** The item's name in the player's language (`itemNameText`). */
    readonly name = input.required<string>();
    readonly count = input.required<number>();
    /** The pile is stuck to the bag (doc 30 §1.4): the lock and its word. */
    readonly sticky = input(false);
    /** The item can be used or given in town, which only a town host knows. */
    readonly townUse = input(false);
    /** A fixed side for the sprite's box, in px (the dungeon bag's 16); none: the text's size. */
    readonly artPx = input<number | null>(null);

    private readonly trans = inject(TranslationService);
    private readonly language = inject(PAGE_LANGUAGE);
    /** `en` on a name shown in English on a page that is not (WCAG 3.1.2). */
    protected readonly nameLang = computed(() => itemNameLang(this.itemId(), this.language()));
    private readonly exclusiveMarks = inject(ExclusiveMarkPreviewService);
    /** Preview: an exclusive item's mark is on the sprite's corner. */
    protected readonly cornerMark = computed(() => this.exclusiveMarks.markAt(this.itemId(), 'corner') !== null);
    /** Preview: an exclusive item's mark stands beside its name. */
    protected readonly besideMark = computed(() => this.exclusiveMarks.markAt(this.itemId(), 'beside') !== null);
    protected readonly keys = BAG_ROW_KEYS;
    protected readonly artSize = computed(() => {
        const px = this.artPx();
        return px === null ? null : `${px}px`;
    });
    protected readonly tm = computed(() => bagTmFacts(this.itemId()));
    /** An exclusive item works from the bag (doc 88 §6): its marker. */
    protected readonly exclusive = computed(() => isExclusiveItem(this.itemId()));
    protected readonly exclusiveGlyph = EXCLUSIVE_BAG_GLYPH;
    protected readonly exclusiveKey = EXCLUSIVE_BAG_KEYS.marker;

    /** Every link of the icon chain failed: the box stays, empty. Reset when the id changes. */
    protected readonly artFailed = linkedSignal({ source: this.itemId, computation: () => false });
    protected readonly showArt = computed(() => !this.artFailed() && hasItemIcon(this.itemId()));

    /** The game's one translator, as every menu around the row reads it. */
    protected t(key: string): string {
        this.language();
        return String(this.trans.instant(key));
    }
}
