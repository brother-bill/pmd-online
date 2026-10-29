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
 * the bout (`undefined` for the default layout), whether the Final bet
 * rides on it, and whether to use a seed or an orb at the bell (`useItem`,
 * doc 64 §4.3 S5: the item panel opens before turn 1), or `null` to step
 * back without starting.
 */
export type PlacementOutcome = { tiles: GridPosition[] | undefined; finalBet: boolean; useItem?: true } | null;

/**
 * Which input owns the arrows: the action menu (Start, Move, Reset, Back)
 * or the tile grid in the arena.
 */
export type PlacementMode = 'menu' | 'grid';

/** What the placement offers besides the formation. */
export interface PlacementOptions {
    /**
     * The Final bet's stake (the whole purse) when it is on offer: the
     * Final, with a purse above 0 (doc 64 v2 §6.2 B3). Null otherwise.
     */
    finalBet: number | null;
    /** The pouch holds a seed or an orb: the menu offers one at the bell. */
    items?: boolean;
}

/**
 * The seam between `ColosseumScene` and the placement overlay (doc 64 v2
 * §2.1), the same shape as `ColosseumHudStore`. The scene opens it with the
 * army's formation and awaits the outcome; the overlay edits it from the
 * keyboard and the pad, the scene from the pointer, and the scene draws the
 * grid, the cursor and the fighters from `edit()`.
 *
 * Placement is unpriced (§2.1 C1): Start seals whatever stands, the default
 * line-up or a moved one, and nothing is refused.
 */
@Injectable({ providedIn: 'root' })
export class ColosseumPlacementStore {
    private readonly _edit = signal<FormationEdit | null>(null);
    private readonly _mode = signal<PlacementMode>('menu');
    private readonly _labels = signal<readonly string[]>([]);
    private readonly _finalBet = signal<number | null>(null);
    private readonly _betTaken = signal(false);
    private readonly _itemsOffered = signal(false);
    private readonly _itemAtBell = signal(false);
    private resolve: ((outcome: PlacementOutcome) => void) | null = null;

    readonly edit = this._edit.asReadonly();
    readonly mode = this._mode.asReadonly();
    /** Each fighter's spoken name ("Pikachu Lv30"), in formation order. */
    readonly labels = this._labels.asReadonly();
    /** The Final bet's stake while it is on offer, else null. */
    readonly finalBet = this._finalBet.asReadonly();
    /** The player has taken the Final bet (sealed with the bout on Start). */
    readonly betTaken = this._betTaken.asReadonly();
    /** A seed or an orb can be used at the bell (the pouch is not empty). */
    readonly itemsOffered = this._itemsOffered.asReadonly();
    /** The player asked to use one at the bell (the item panel opens before turn 1). */
    readonly itemAtBell = this._itemAtBell.asReadonly();

    /** Start a placement; resolves once, on Start or Back. */
    open(edit: FormationEdit, labels: readonly string[], options: PlacementOptions = { finalBet: null }): Promise<PlacementOutcome> {
        this.close(null);
        this._labels.set(labels);
        this._finalBet.set(options.finalBet !== null && options.finalBet > 0 ? options.finalBet : null);
        this._betTaken.set(false);
        this._itemsOffered.set(!!options.items);
        this._itemAtBell.set(false);
        this._edit.set(edit);
        this._mode.set('menu');
        return new Promise(resolve => (this.resolve = resolve));
    }

    setMode(mode: PlacementMode): void {
        if (!this._edit()) return;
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

    /** Take the Final bet, or leave it (only while one is on offer). */
    setBet(taken: boolean): void {
        if (!this._edit() || this._finalBet() === null) return;
        this._betTaken.set(taken);
    }

    /** Use a seed or an orb at the bell, or not (only while the pouch has one). */
    setItemAtBell(on: boolean): void {
        if (!this._edit() || !this._itemsOffered()) return;
        this._itemAtBell.set(on);
    }

    /** Grid mode's Back: put a held fighter down where it was, else return to the menu. */
    back(): void {
        const e = this._edit();
        if (!e) return;
        if (e.held !== null) this.update(dropHeld);
        else this._mode.set('menu');
    }

    /** Start: seal what stands (the default line-up as no tiles), with the bet if it was taken. */
    confirm(): void {
        const e = this._edit();
        if (!e) return;
        const settled = dropHeld(e);
        const tiles = isDefaultFormation(settled) ? undefined : settled.tiles.map(t => ({ x: t.x, y: t.y }));
        const useItem = this._itemAtBell() && this._itemsOffered();
        this.close({ tiles, finalBet: this._betTaken() && this._finalBet() !== null, ...(useItem ? { useItem: true as const } : {}) });
    }

    cancel(): void {
        this.close(null);
    }

    /** The scene is leaving: an open placement ends as Back. */
    close(outcome: PlacementOutcome): void {
        const resolve = this.resolve;
        this.resolve = null;
        this._edit.set(null);
        this._mode.set('menu');
        this._finalBet.set(null);
        this._betTaken.set(false);
        this._itemsOffered.set(false);
        this._itemAtBell.set(false);
        resolve?.(outcome);
    }

    private update(fn: (e: FormationEdit) => FormationEdit): void {
        const e = this._edit();
        if (e) this._edit.set(fn(e));
    }
}
