import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { ExclusiveMarkComponent } from './exclusive-mark.component';
import { ExclusiveMarkPreviewService } from './exclusive-mark-preview.service';
import { ItemIconComponent } from './item-icon.component';

/** What the tile's line under the name is: a price in gold, or a plain note. */
export type ItemTileDetailTone = 'price' | 'note';

/**
 * A pile that cannot be acted on (sold out, every copy stuck), or a pile
 * held back (storage's locked bin): each is drawn its own way, ALONGSIDE the
 * marker and the words in the label, never instead of them (WCAG 1.4.1).
 */
export type ItemTileTone = 'plain' | 'blocked' | 'locked';

/**
 * ONE item row for every item list that shows a pile at a glance: the
 * Kecleon counters (and Sudowoodo's Wares) and Kangaskhan Storage's bag and
 * storage tabs (owner, 2026-11-20: "kangaskhan storage UI should be similar
 * to the kecleon shop [...] we should make these types of lists
 * consistent"). Extracted from the shop's ware tile so the two cannot drift.
 *
 * A tile is the art at one size (a 32px box), the item's name beside it and
 * one line under the name (the price at a counter; slots, locks and loans in
 * storage), with the quantity as a badge on the art. It is drawn INTO the
 * grid cell's own button, so the button stays the consumer's (its
 * `ngGridCellWidget`, its label and its handlers) and the tile only owns how
 * it looks:
 *
 * ```html
 * <button type="button" class="icon" appPmdItemTile ngGridCellWidget
 *     [name]="item.name" [iconId]="item.id" [qty]="item.qty"
 *     [active]="slot.active" [attr.aria-label]="label(item)" …></button>
 * ```
 *
 * Its words are `aria-hidden`: the button's `aria-label` is what a focused
 * cell announces, and it must say the name, the quantity and any reason.
 *
 * On an `<li>` it is a READ-ONLY row (the partner's side of the party
 * trade table, in a cursor list that makes the row its focus stop): the same
 * look, no hover and no pointer hand, and the host names the row with its
 * own `aria-label`, since the tile's words stay `aria-hidden`.
 *
 * Its size comes from the grid's `PmdItemTileFitDirective` (`--pmd-tile-w`,
 * `--pmd-tile-h`); outside one it draws at the tile minimum.
 *
 * Art, first match wins: `iconId` draws that item's bag icon (`failed`
 * reports a dead icon so the host can hand a glyph instead), `glyph` draws
 * that text, and with neither the host's projected content is the art (the
 * Wardrobe's pixel previews).
 *
 * In `LIB_DIRS` (the item-icon folder), so its hover state lives here, once,
 * rather than in each dialog's styles.
 */
@Component({
    // eslint-disable-next-line @angular-eslint/component-selector -- the tile IS the grid cell's native <button> (ngGridCellWidget, its label, Enter and Space), or a read-only list row, not an element wrapping one
    selector: 'button[appPmdItemTile], li[appPmdItemTile]',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, ExclusiveMarkComponent],
    host: {
        class: 'pmd-item-tile',
        '[class.pmd-cursor-active]': 'active()',
        '[class.blocked]': "tone() === 'blocked'",
        '[class.locked]': "tone() === 'locked'",
    },
    template: `
        <span class="art-box" [class.marked]="cornerMarked()">
            @if (iconId(); as id) {
            <app-item-icon class="art" [itemId]="id" (failed)="iconFailed.emit(id)" />
            } @else if (glyph(); as text) {
            <span class="art glyph" aria-hidden="true">{{ text }}</span>
            } @else {
            <ng-content />
            }
            @if (cornerMarked()) {
            <app-exclusive-mark [itemId]="iconId()" place="corner" />
            }
            @if (qty() !== null) {
            <span class="qty" aria-hidden="true">×{{ qty() }}</span>
            }
            @if (flag()) {
            <span class="flag" aria-hidden="true">{{ flag() }}</span>
            }
        </span>
        <span class="text" aria-hidden="true">
            <span class="name">{{ name() }}</span>
            @if (detail()) {
            <span class="detail" [class.price]="detailTone() === 'price'">{{ detail() }}</span>
            }
        </span>
        @if (besideMarked()) {
        <app-exclusive-mark class="beside" [itemId]="iconId()" place="beside" />
        }
        @if (mark()) {
        <span class="mark" aria-hidden="true">{{ mark() }}</span>
        }
    `,
    styles: [
        `
            /* A FIXED box: its width is the fit directive's, never the
               content's, so the icon grid's column count off the drawn
               width reads back the fit. No padding of its own: the global
               ring-clearance floor is the one that applies, so the inset
               focus ring has the band it needs. 46 authored px high against
               WCAG 2.2 AA's 24 CSS-px target (2.5.8). */
            :host {
                position: relative;
                display: flex;
                align-items: flex-start;
                justify-content: flex-start;
                gap: var(--ui-space-4);
                box-sizing: border-box;
                width: var(--pmd-tile-w, 140px);
                height: var(--pmd-tile-h, 46px);
                text-align: start;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm);
                color: inherit;
                font: inherit;
                cursor: pointer;
            }

            :host(button:hover) {
                background: rgba(255, 255, 255, 0.18);
            }

            /* A read-only row (the partner's side of a trade): the cursor
               list's focus stop, with nothing to press, so no pointer hand
               and no hover. */
            :host(li) {
                cursor: default;
            }

            /* Sold out, or a pile nobody will take: the third signal, after
               the marker and the words in the label. */
            :host(.blocked) {
                opacity: 0.55;
                border-style: dashed;
            }

            /* Storage's locked bin: withdraw-only until room frees up. */
            :host(.locked) {
                border-color: rgba(255, 215, 0, 0.45);
                background: rgba(255, 215, 0, 0.08);
            }

            /* The cursor's tile, so the window's position is visible at a
               glance: alongside the focus ring, never instead of it. */
            :host(.pmd-cursor-active) {
                background: rgba(128, 216, 255, 0.22);
                border-color: rgba(128, 216, 255, 0.65);
            }

            /* The one art size for every item list (the owner found the
               storage grid's icons too large beside the shop's). */
            .art-box {
                position: relative;
                display: flex;
                flex: 0 0 auto;
                align-items: center;
                justify-content: center;
                align-self: center;
                width: 32px;
                height: 32px;
                image-rendering: pixelated;
                --exclusive-mark-size: 17px;
            }

            /* Projected art is styled by its host (emulated encapsulation
               does not reach it): fill the 32px box the same way. */
            .art {
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            /* The stand-in for an item with no sprite. Its own line box,
               not the game font's 0.625: these are glyphs Pokemon-MD does
               not have, so the fallback face renders them. */
            .art.glyph {
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            /* The quantity badge on the art, where every item list puts it.
               The multiplication sign is a fallback-face glyph: its own box. */
            .qty {
                position: absolute;
                right: -4px;
                bottom: -4px;
                padding: 0 2px;
                background: rgba(0, 0, 0, 0.7);
                border-radius: calc(2px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.1;
            }

            /* Preview (owner 2026-12-22): whom an exclusive item is for has
               the art's bottom right corner, so the count goes to the bottom
               left. The lock keeps the top left, the check the top right. */
            .art-box.marked .qty {
                right: auto;
                left: -4px;
            }

            /* The good-news marker, on the art's other corner from the
               quantity (the purple Kecleon's check on a disc one of your
               Pokémon can learn). A fallback-face glyph: its own box. Its
               words are the label's and the detail pane's. */
            .flag {
                position: absolute;
                right: -4px;
                top: -4px;
                padding: 0 2px;
                background: rgba(0, 0, 0, 0.7);
                border-radius: calc(2px * var(--ui-chrome, 1));
                color: var(--pmd-ok);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.1;
            }

            .text {
                display: flex;
                flex-direction: column;
                gap: 2px;
                flex: 1 1 auto;
                min-width: 0;
            }

            /* Preview: at the tile's end, beside both lines, so it is as
               large as they are high and stands in a column down the list. */
            .beside {
                --exclusive-mark-size: 24px;
                align-self: center;
            }

            /* One line, then an ellipsis: the whole name is in the label
               and in the dialog's detail pane. */
            .name,
            .detail {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                line-height: 1.2;
            }

            .name {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .detail {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.85;
            }

            .detail.price {
                color: var(--pmd-gold);
                font-size: calc(12px * var(--ui-font-scale, 1));
                font-variant-numeric: tabular-nums;
                opacity: 1;
            }

            /* Top-left, over the art. Line box 1 against its own size: the
               markers are glyphs Pokemon-MD does not have. */
            .mark {
                position: absolute;
                left: 0;
                top: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1;
            }
        `,
    ],
})
export class PmdItemTileComponent {
    /** The item's name, drawn beside the art (one line, then an ellipsis). */
    readonly name = input.required<string>();
    /** An item id to draw its bag icon; null for a glyph or projected art. */
    readonly iconId = input<string | null>(null);
    /** Text art when there is no icon ("?", an emote's glyph). */
    readonly glyph = input<string | null>(null);
    /** The badge on the art; null shows none (a one-of-a-kind ware). */
    readonly qty = input<number | null>(null);
    /** The line under the name; empty shows none. */
    readonly detail = input('');
    readonly detailTone = input<ItemTileDetailTone>('note');
    /** A marker over the art's corner (✕, ⚠, 🔒); the words are the label's. */
    readonly mark = input('');
    /**
     * A good-news marker on the art's top-right corner (✓: one of your
     * Pokémon can learn this TM); empty shows none. The words are the label's.
     */
    readonly flag = input('');
    readonly tone = input<ItemTileTone>('plain');
    /** The grid's cursor is on this tile. */
    readonly active = input(false);

    private readonly exclusiveMarks = inject(ExclusiveMarkPreviewService);
    /** Preview: the art's bottom right corner holds an exclusive item's mark. */
    protected readonly cornerMarked = computed(() => this.exclusiveMarks.markAt(this.iconId(), 'corner') !== null);

    /** Preview: it stands beside the name instead. */
    protected readonly besideMarked = computed(() => this.exclusiveMarks.markAt(this.iconId(), 'beside') !== null);

    /** Every link of `iconId`'s icon failed: the host draws a stand-in. */
    readonly iconFailed = output<string>();
}
