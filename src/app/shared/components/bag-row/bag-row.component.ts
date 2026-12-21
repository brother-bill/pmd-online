import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { ItemIconComponent } from '../item-icon/item-icon.component';
import { hasItemIcon } from '../../lib/items/item-icon';

/**
 * ONE bag row for the two menus' bags (doc 85 §4, BM-4; owner 2026-12-20:
 * "keep the list; add each item's sprite to its row"): the dungeon ground
 * menu's Items and Throw pages and the town menu's Bag. The item's own
 * sprite (`app-item-icon`) in a square box, then the row's words.
 *
 * Display only, drawn INSIDE the list's row button (doc 85 §2, the
 * `appPmdItemTile` pattern): the button stays the list's, with its focus,
 * its label and its handlers. The words are the HOST's projected content, so
 * the list's own `.item-name` / `.item-count` styles (and the hub's
 * `appAutoScrollLine`) keep reaching them:
 *
 * ```html
 * <button … class="menu-item item-entry">
 *     <app-bag-row [itemId]="item.itemKey">
 *         <span class="item-name">{{ name }} <!-- markers --></span>
 *         <span class="item-count" bagRowEnd>x{{ count }}</span>
 *     </app-bag-row>
 * </button>
 * ```
 *
 * The box is always there, art or not (an id with no icon chain, a chain
 * that ran out), so every row on a page is one height: a windowed list
 * measures one row and fits a page by arithmetic (doc 29 §6.1). Its side is
 * `artPx` when the host gives one, and otherwise the row's font size (1em,
 * `--bag-row-art-size`), so it grows with the player's text size.
 *
 * - **The dungeon bag: 16 design px** (owner 2026-12-20, `artPx`). Under
 *   the text's 0.625 line box (`UI_FONT_LINE_HEIGHT`), so its rows keep
 *   their height and nine rows a page at 1920x1080. At 1em they grew from
 *   38 to 54 px, six a page; at doc 85 Q2's 24/14 of the text, to 84 px,
 *   four a page.
 * - **The town Bag: 1em.** Its rows' floor is already 26/14 of the text, so
 *   a sprite the text's size leaves them at 78 px and four a page.
 *
 * `scripts/capture-bag-rows.cjs` logs both.
 *
 * The art is decoration (`aria-hidden`, and `app-item-icon`'s images carry
 * `alt=""`): the row's name says what the item is, and the button's label
 * is unchanged.
 */
@Component({
    selector: 'app-bag-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent],
    host: {
        '[style.--bag-row-art-size]': 'artSize()',
    },
    template: `
        <span class="art" aria-hidden="true">
            @if (showArt()) {
            <app-item-icon class="icon" [itemId]="itemId()" (failed)="artFailed.set(true)" />
            }
        </span>
        <span class="words"><ng-content /></span>
        <ng-content select="[bagRowEnd]" />
    `,
    styles: [
        `
            :host {
                display: flex;
                flex: 1 1 auto;
                align-items: center;
                gap: 0.5em;
                min-width: 0;
            }

            .art {
                flex: none;
                display: flex;
                align-items: center;
                justify-content: center;
                width: var(--bag-row-art-size, 1em);
                height: var(--bag-row-art-size, 1em);
            }

            .icon {
                width: 100%;
                height: 100%;
            }

            /* The name and its markers take the room; the count stays at the
               row's end, as the button's space-between put it before. */
            .words {
                flex: 1 1 auto;
                display: flex;
                align-items: center;
                min-width: 0;
            }
        `,
    ],
})
export class BagRowComponent {
    /** The item whose sprite the row shows (`itemIconChain`'s id). */
    readonly itemId = input.required<string>();

    /** A fixed side for the sprite's box, in px (the dungeon bag's 16); none: the text's size. */
    readonly artPx = input<number | null>(null);

    protected readonly artSize = computed(() => {
        const px = this.artPx();
        return px === null ? null : `${px}px`;
    });

    /** Every link of the chain failed: the box stays, empty. Reset when the id changes. */
    protected readonly artFailed = linkedSignal({ source: this.itemId, computation: () => false });

    protected readonly showArt = computed(() => !this.artFailed() && hasItemIcon(this.itemId()));
}
