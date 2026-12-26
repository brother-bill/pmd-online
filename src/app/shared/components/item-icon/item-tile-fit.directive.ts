import { DestroyRef, Directive, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { ITEM_TILE_HEIGHT, ITEM_TILE_MIN_WIDTH, itemTileFit } from './item-tile-fit';
import type { ItemTileFit } from './item-tile-fit';
import { remeasureWhenLayoutSettles } from '../dialog/pmd-dialog-frame/layout-settled';

/**
 * Sizes the item tiles of one icon grid (`item-tile-fit.ts`): put it on the
 * same `<ul>` as `appPmdIconGrid`, bound to how many items the list holds.
 *
 * ```html
 * <ul ngGrid … [appPmdIconGrid]="rows()" [appPmdItemTileFit]="rows().length">
 *   … <button type="button" appPmdItemTile ngGridCellWidget …></button> …
 * </ul>
 * ```
 *
 * It watches its own box (the icon grid host-binds `flex: 1 1 0`, so the box
 * is what the pane left over and never what the tiles add up to) and
 * publishes the chosen tile width and height as `--pmd-tile-w` /
 * `--pmd-tile-h`, which `PmdItemTileComponent` draws at. The icon grid then
 * counts its columns off the drawn tile, a FIXED cell in its markup
 * contract, and its rows off the row stride, so the window it pages by is
 * the one chosen here. The grid's cell (`ngGridCell`) must not state a
 * `min-width` of its own, or the icon grid reads it as a cell that fills.
 *
 * It measures on its ResizeObserver, after its first render, and again once
 * the layout has settled after a window resize or a frame height change
 * (`remeasureWhenLayoutSettles`), in both directions: a box read while the
 * page was between sizes is never the one it keeps.
 *
 * Until the first measurement (and forever in jsdom) nothing is published
 * and a tile falls back to its minimum size.
 */
@Directive({
    selector: '[appPmdItemTileFit]',
    standalone: true,
    exportAs: 'appPmdItemTileFit',
    host: {
        class: 'pmd-item-tiles',
        '[style.--pmd-tile-w.px]': 'fit()?.width ?? null',
        '[style.--pmd-tile-h.px]': 'appPmdItemTileHeight()',
        '[attr.data-pmd-tile-cols]': 'fit()?.cols ?? null',
    },
})
export class PmdItemTileFitDirective {
    /** How many items the whole list holds (not the page). */
    readonly count = input.required<number>({ alias: 'appPmdItemTileFit' });

    /**
     * The tile height in authored px: `ITEM_TILE_HEIGHT`, or
     * `ITEM_TILE_SHORT_HEIGHT` where the consumer's screen is short.
     */
    readonly appPmdItemTileHeight = input(ITEM_TILE_HEIGHT);

    /** The narrowest a tile may be, in authored px: less in a panel, where one a row would be a page of two. */
    readonly appPmdItemTileMinWidth = input(ITEM_TILE_MIN_WIDTH);

    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly box = signal<{ width: number; height: number } | null>(null);

    /** The tile layout, null until measured. */
    readonly fit = computed<ItemTileFit | null>(() => {
        const box = this.box();
        return box ? itemTileFit(box, this.count(), undefined, this.appPmdItemTileHeight(), this.appPmdItemTileMinWidth()) : null;
    });

    constructor() {
        const observer =
            typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.read());
        observer?.observe(this.element);
        afterNextRender(() => this.read());
        remeasureWhenLayoutSettles(() => this.read());
        inject(DestroyRef).onDestroy(() => observer?.disconnect());
    }

    private read(): void {
        const width = this.element.clientWidth;
        const height = this.element.clientHeight;
        const now = this.box();
        if (now && now.width === width && now.height === height) return;
        this.box.set(width > 0 && height > 0 ? { width, height } : null);
    }
}
