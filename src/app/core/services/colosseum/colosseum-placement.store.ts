import { Injectable, signal } from '@angular/core';
import type { GridPosition } from '../../../shared/lib/dungeon/turn-system/entity-types';
import {
    activate,
    clickTile,
    dropHeld,
    inArea,
    isDefaultFormation,
    moveCursor,
    resetFormation,
    type FormationEdit,
} from '../../../shared/lib/colosseum/colosseum-formation';

/**
 * What the player decided in the placement phase: the tiles to seal with
 * the bet (`undefined` for the default layout), or `null` to step back to
 * the bet panel without betting.
 */
export type PlacementOutcome = { tiles: GridPosition[] | undefined } | null;

/**
 * Which input owns the arrows: the action menu (Start, Move, Reset, Back)
 * or the tile grid in the arena.
 */
export type PlacementMode = 'menu' | 'grid';

/**
 * How the book prices a placed formation (doc 64 §1.6): `line` is the
 * bank's multiple for the default line-up, `price` simulates a placement
 * (`ColosseumRunService.priceFormation`).
 */
export interface PlacementPricing {
    line: number;
    price: (
        tiles: readonly GridPosition[],
        opts: { onProgress: (done: number) => void; cancelled: () => boolean },
    ) => Promise<{ multiple: number | null } | 'cancelled'>;
}

/**
 * Start on a moved formation does not seal it: the book prices it first.
 * `pricing` while the sims run, then `priced` (the new multiple, to accept
 * or not) or `refused` (the book will not take that placement).
 */
export type PlacementQuote =
    | { state: 'pricing'; done: number }
    | { state: 'priced'; multiple: number; line: number }
    | { state: 'refused'; line: number };

/**
 * The seam between `ColosseumScene` and the placement overlay (doc 64 §1.6),
 * the same shape as `ColosseumHudStore`. The scene opens it with the backed
 * side's formation and awaits the outcome; the overlay edits it from the
 * keyboard and the pad, the scene from the pointer, and the scene draws the
 * grid, the cursor and the fighters from `edit()`.
 */
@Injectable({ providedIn: 'root' })
export class ColosseumPlacementStore {
    private readonly _edit = signal<FormationEdit | null>(null);
    private readonly _mode = signal<PlacementMode>('menu');
    private readonly _labels = signal<readonly string[]>([]);
    private readonly _quote = signal<PlacementQuote | null>(null);
    private resolve: ((outcome: PlacementOutcome) => void) | null = null;
    private pricing: PlacementPricing | null = null;
    /** Bumped by every new quote and every close: a stale run stops. */
    private quoteRun = 0;

    readonly edit = this._edit.asReadonly();
    readonly mode = this._mode.asReadonly();
    /** The book's price for the moved formation, while one is asked for. */
    readonly quote = this._quote.asReadonly();
    /** Each fighter's spoken name ("Pikachu Lv30"), in formation order. */
    readonly labels = this._labels.asReadonly();

    /** Start a placement; resolves once, on Start or Back. */
    open(edit: FormationEdit, labels: readonly string[], pricing: PlacementPricing): Promise<PlacementOutcome> {
        this.close(null);
        this.pricing = pricing;
        this._labels.set(labels);
        this._edit.set(edit);
        this._mode.set('menu');
        return new Promise(resolve => (this.resolve = resolve));
    }

    setMode(mode: PlacementMode): void {
        if (!this._edit() || this._quote()) return;
        this._mode.set(mode);
        if (mode === 'menu') this.update(dropHeld);
    }

    move(dx: number, dy: number): void {
        this.update(e => moveCursor(e, dx, dy));
    }

    activate(): void {
        this.update(activate);
    }

    /** A pointer press on a tile (outside the area it does nothing). */
    click(tile: GridPosition): void {
        this.update(e => clickTile(e, tile));
    }

    /** A pointer over a tile: the cursor follows it inside the area. */
    hover(tile: GridPosition): void {
        this.update(e => (inArea(e, tile) && (tile.x !== e.cursor.x || tile.y !== e.cursor.y) ? { ...e, cursor: { x: tile.x, y: tile.y } } : e));
    }

    reset(): void {
        this.update(resetFormation);
    }

    /** Grid mode's Back: put a held fighter down where it was, else return to the menu. */
    back(): void {
        const e = this._edit();
        if (!e) return;
        if (e.held !== null) this.update(dropHeld);
        else this._mode.set('menu');
    }

    /**
     * Start. The default line-up seals at once on the bank's line; a moved
     * one is priced first, and sealed only by `accept` on that price.
     */
    confirm(): void {
        const e = this._edit();
        if (!e || this._quote()) return;
        const settled = dropHeld(e);
        if (isDefaultFormation(settled) || !this.pricing) {
            this.close({ tiles: undefined });
            return;
        }
        this._edit.set(settled);
        this._mode.set('menu');
        const tiles = settled.tiles.map(t => ({ x: t.x, y: t.y }));
        const run = ++this.quoteRun;
        const line = this.pricing.line;
        this._quote.set({ state: 'pricing', done: 0 });
        void this.pricing
            .price(tiles, {
                onProgress: done => {
                    if (run === this.quoteRun) this._quote.set({ state: 'pricing', done });
                },
                cancelled: () => run !== this.quoteRun,
            })
            .then(result => {
                if (run !== this.quoteRun || result === 'cancelled') return;
                this._quote.set(result.multiple === null ? { state: 'refused', line } : { state: 'priced', multiple: result.multiple, line });
            });
    }

    /** Seal the moved formation at the price the book just quoted. */
    accept(): void {
        const e = this._edit();
        if (!e || this._quote()?.state !== 'priced') return;
        this.close({ tiles: e.tiles.map(t => ({ x: t.x, y: t.y })) });
    }

    /** Leave the quote (or stop the pricing) and go on placing. */
    keepPlacing(): void {
        this.quoteRun++;
        this._quote.set(null);
        this._mode.set('menu');
    }

    cancel(): void {
        this.close(null);
    }

    /** The scene is leaving: an open placement ends as Back. */
    close(outcome: PlacementOutcome): void {
        const resolve = this.resolve;
        this.resolve = null;
        this.pricing = null;
        this.quoteRun++;
        this._quote.set(null);
        this._edit.set(null);
        this._mode.set('menu');
        resolve?.(outcome);
    }

    /** Edits wait while a price is asked for: the quote is for what is shown. */
    private update(fn: (e: FormationEdit) => FormationEdit): void {
        const e = this._edit();
        if (e && !this._quote()) this._edit.set(fn(e));
    }
}
