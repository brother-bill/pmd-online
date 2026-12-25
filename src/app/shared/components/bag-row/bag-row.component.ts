import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { isExclusiveItem } from '../../config/item-registry';
import { hasItemIcon } from '../../lib/items/item-icon';
import { EXCLUSIVE_BAG_GLYPH, EXCLUSIVE_BAG_KEYS } from '../../lib/items/exclusive-team-helps';
import { bagLimitNote } from '../../lib/items/bag-limit-note';
import { itemNameLang } from '../../lib/items/item-name';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';
import { ItemIconComponent } from '../item-icon/item-icon.component';
import { TypeIconComponent } from '../type-icon/type-icon.component';
import { BagHolderComponent, type BagHolder } from './bag-holder.component';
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
 * An item a Pokémon on the team is HOLDING is a row of the same list
 * (`holder`, owner 2026-12-24): who holds it, face and words
 * (`app-bag-holder`), stands where the count would, since a Pokémon holds
 * one item.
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
 * "Works from bag" and "Usable" stand in one column, on one edge for every
 * row whatever its name's length (`.mark.column`). A host whose rows have
 * the height lets a name (and, in a language that needs it, the column's
 * words) take two lines: `--bag-row-lines`, `--bag-row-line-height` and the
 * `--bag-row-column-*` three, as the town Bag does. One whose marked piles
 * stack also sets `--bag-row-count-min`.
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
    imports: [ItemIconComponent, TypeIconComponent, BagMarkIconComponent, BagHolderComponent],
    host: {
        class: 'bag-row',
        '[attr.data-item]': 'itemId()',
        '[style.--bag-row-art]': 'artSize()',
    },
    template: `
        <span class="art" aria-hidden="true">
            @if (showArt()) {
            <app-item-icon [itemId]="itemId()" (failed)="artFailed.set(true)" />
            }
        </span>
        @if (limit(); as limit) {
        <span class="named">
            <span class="name" [attr.lang]="nameLang()">{{ name() }}</span>{{ ' ' }}<span class="mark limit" [class.over]="limit.over">{{ t(limit.key, limit.params) }}</span>
        </span>
        } @else {
        <span class="name" [attr.lang]="nameLang()">{{ name() }}</span>
        }
        @if (tm(); as tm) {
        <app-type-icon class="tm-type" [type]="tm.type" />
        }
        @if (sticky()) {
        <span class="mark sticky"><app-bag-mark-icon mark="sticky" />{{ t(keys.sticky) }}</span>
        }
        @if (exclusive()) {
        <span class="mark exclusive column" [attr.data-column]="columnSize()"><span class="glyph" aria-hidden="true">{{ exclusiveGlyph }}</span>{{ t(exclusiveKey) }}</span>
        }
        @if (townUse()) {
        <span class="mark town column" [attr.data-column]="columnSize()"><app-bag-mark-icon mark="town" />{{ t(keys.town) }}</span>
        }
        <span class="marks"><ng-content /></span>
        @if (holder(); as holder) {
        <app-bag-holder [portrait]="holder.portrait" [name]="holder.name" />
        } @else {
        <span class="count">×{{ count() }}</span>
        }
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

            /* The one part that gives way when a row is tight: it takes
               --bag-row-lines lines (one, unless the host's rows have room
               for two), then ends in an ellipsis, and the full name is in
               the row's accessible name. The markers and the count keep
               their width. */
            .name {
                display: -webkit-box;
                flex: 0 1 auto;
                min-width: 0;
                overflow: hidden;
                overflow-wrap: anywhere;
                -webkit-box-orient: vertical;
                -webkit-line-clamp: var(--bag-row-lines, 1);
                line-clamp: var(--bag-row-lines, 1);
                line-height: var(--bag-row-line-height, inherit);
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

            /* "Works from bag" and "Usable" are a COLUMN (owner 2026-12-22:
               the words stood wherever each name ended). Pushed to the row's
               end, before a count of one width, and every one as wide as
               the widest word (the hidden copy of it, data-column), so they
               all start on one edge. Sticky stays by the name. */
            .mark.column {
                display: inline-grid;
                grid-template-columns: auto 1fr;
                /* No gap under the word: the hidden copy adds no height. */
                row-gap: 0;
                margin-left: auto;
                max-width: var(--bag-row-column-max, none);
                white-space: var(--bag-row-column-wrap, nowrap);
                /* Japanese breaks at its space, never inside a word. */
                word-break: keep-all;
                line-height: var(--bag-row-column-line-height, inherit);
            }

            .mark.column::after {
                content: attr(data-column);
                grid-column: 1 / -1;
                height: 0;
                /* The gap between the glyph and the word. */
                padding-right: 0.2em;
                overflow: hidden;
                visibility: hidden;
            }

            .mark.column ~ .marks {
                flex-grow: 0;
            }

            .mark.column ~ .marks:empty {
                display: none;
            }

            /* The name and how many the bag holds (doc 104 §8). Side by side,
               the name giving way; or, where the host's rows have the height
               for --bag-row-lines (--bag-row-named: -webkit-box and
               --bag-row-named-part: inline), one text that flows over them,
               the limit after the name, so a long name is never cut for it.
               The item box and the row's accessible name say both whole. */
            .named {
                display: var(--bag-row-named, flex);
                flex: 0 1 auto;
                align-items: center;
                gap: 0.3em;
                min-width: 0;
                overflow: hidden;
                -webkit-box-orient: vertical;
                -webkit-line-clamp: var(--bag-row-lines, 1);
                line-clamp: var(--bag-row-lines, 1);
                line-height: var(--bag-row-line-height, inherit);
            }

            .named .name {
                display: var(--bag-row-named-part, -webkit-box);
            }

            /* Quiet; over the limit the words change, and the color with them. */
            .mark.limit {
                display: inline-block;
                opacity: 0.7;
            }

            .mark.limit.over {
                color: var(--pmd-warn);
                opacity: 1;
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
                /* An emoji's picture sits above the middle of its line box:
                   level with the word beside it. */
                position: relative;
                top: 0.1em;
            }

            .marks {
                display: inline-flex;
                align-items: center;
                gap: 0.3em;
                flex: 1 0 auto;
            }

            /* --bag-row-count-min gives every row the room of its longest
               count, so the column before it does not move with the count:
               the town Bag's, whose Usable piles stack. An exclusive item
               never stacks, so the dungeon's column needs none and its
               names keep the room. */
            .count {
                flex: none;
                min-width: var(--bag-row-count-min, 0);
                text-align: right;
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
    /** The Pokémon on the team holding it; null for a stack in the bag. */
    readonly holder = input<BagHolder | null>(null);
    /** The pile is stuck to the bag (doc 30 §1.4): the lock and its word. */
    readonly sticky = input(false);
    /** The item can be used or given in town, which only a town host knows. */
    readonly townUse = input(false);
    /**
     * Every copy of the item in the bag, loose and stuck, which its limit is
     * read against (doc 104 §8). Null on a row that is not a pile in the bag:
     * it says no limit.
     */
    readonly inBag = input<number | null>(null);
    /** A fixed side for the sprite's box, in px (the dungeon bag's 16); none: the text's size. */
    readonly artPx = input<number | null>(null);

    private readonly trans = inject(TranslationService);
    private readonly language = inject(PAGE_LANGUAGE);
    /** `en` on a name shown in English on a page that is not (WCAG 3.1.2). */
    protected readonly nameLang = computed(() => itemNameLang(this.itemId(), this.language()));
    protected readonly keys = BAG_ROW_KEYS;
    protected readonly artSize = computed(() => {
        const px = this.artPx();
        return px === null ? null : `${px}px`;
    });
    /** "10 at most", or that the pile is over it. */
    protected readonly limit = computed(() => {
        const held = this.inBag();
        return held === null ? null : bagLimitNote(this.itemId(), held);
    });
    protected readonly tm = computed(() => bagTmFacts(this.itemId()));
    /** An exclusive item works from the bag (doc 88 §6): its marker. */
    protected readonly exclusive = computed(() => isExclusiveItem(this.itemId()));
    protected readonly exclusiveGlyph = EXCLUSIVE_BAG_GLYPH;
    protected readonly exclusiveKey = EXCLUSIVE_BAG_KEYS.marker;

    /** The widest marker of the column, which every marker in it is as wide as. */
    protected readonly columnSize = computed(() => `${EXCLUSIVE_BAG_GLYPH}${this.t(EXCLUSIVE_BAG_KEYS.marker)}`);

    /** Every link of the icon chain failed: the box stays, empty. Reset when the id changes. */
    protected readonly artFailed = linkedSignal({ source: this.itemId, computation: () => false });
    protected readonly showArt = computed(() => !this.artFailed() && hasItemIcon(this.itemId()));

    /** The game's one translator, as every menu around the row reads it. */
    protected t(key: string, params?: Record<string, string | number>): string {
        this.language();
        return String(this.trans.instant(key, params));
    }
}
