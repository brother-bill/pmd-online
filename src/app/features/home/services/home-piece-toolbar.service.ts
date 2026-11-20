import { Injectable, computed, inject, signal } from '@angular/core';
import type { LibIconName } from '@singularity/ngx-ui';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import {
    PIECE_TOOLBAR_ITEMS,
    PIECE_TOOLBAR_NAME_KEYS,
    PIECE_TOOLBAR_ORDER,
} from '../config/piece-toolbar.config';
import type { PieceToolbarItemId, PieceToolbarMode } from '../config/piece-toolbar.config';
import { HomeEditorStore } from './home-editor.store';

/** One button of the bar, as the views draw it. */
export interface PieceToolbarItem {
    id: PieceToolbarItemId;
    /** i18n key of the button's words. */
    labelKey: string;
    /** The button's icon (ngx-ui's `lib-icon`). */
    icon: LibIconName;
    /** Offered but not pressable right now (Undo with nothing to undo). */
    disabled: boolean;
    /** A toggle's state (`aria-pressed`); absent on a plain button. */
    pressed?: boolean;
}

/** The bar's accessible name: a key, and the i18n key of the piece it names. */
export interface PieceToolbarName {
    key: string;
    itemKey?: string;
}

/**
 * Where the bar should stand: the piece's box on screen, in client px,
 * published by whichever view draws the piece (its projected extent, the
 * piece in hand's ghost while carrying). The bar centres on it, stands above
 * its top and flips below its bottom.
 */
export interface PieceToolbarAnchor {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** Two anchors are the same box. */
export function samePieceToolbarAnchor(a: PieceToolbarAnchor | null, b: PieceToolbarAnchor | null): boolean {
    if (a === b) return true;
    return !!a && !!b && a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
}

/**
 * The drawn bar's host API (ngx-ui's `lib-game-action-bar`), handed in by
 * the component that draws it, so the docked editor can drive it from the
 * pad it already reads (`HomeEditorComponent.dispatch`).
 */
export interface PieceToolbarHost {
    /** One enabled item to the visual left (-1) or right (1), wrapping. False with none. */
    step(direction: -1 | 1): boolean;
    /** Press the item that holds the bar's Tab stop. False with none, or a disabled one. */
    activate(): boolean;
}

/**
 * The piece toolbar's state (#4474): which bar is up, what is on it, and
 * the one route from a button to the editor. No UI here; the 2D and 3D
 * views draw it from these signals, so a button can do nothing that the
 * keyboard, the pad and the action bar cannot (they all end in
 * `HomeEditorStore`).
 *
 * - 'selected': the piece menu is open on a placed piece, empty hands
 *   (`HomeEditorStore.pieceMenu`).
 * - 'carrying': a piece is in hand, from the palette or lifted.
 * - null: neither, or the editor is closed. No bar.
 *
 * The views publish three things into it: that they draw a bar at all
 * (`attachView`), where the piece is on screen (the anchor) and when the bar
 * should take focus (the focus request). The component that draws the bar
 * hands in its host API (`attachHost`), which is how the pad reaches it.
 */
@Injectable({ providedIn: 'root' })
export class HomePieceToolbarService {
    private readonly store = inject(HomeEditorStore);

    readonly mode = computed<PieceToolbarMode | null>(() => {
        if (!this.store.open()) return null;
        if (this.store.heldFurnitureId()) return 'carrying';
        return this.store.pieceMenu() ? 'selected' : null;
    });

    /** The bar's name: "Actions for {{item}}" over a piece, "Placing {{item}}" with one in hand. */
    readonly name = computed<PieceToolbarName | null>(() => {
        const mode = this.mode();
        if (!mode) return null;
        const id = mode === 'carrying' ? this.store.heldFurnitureId() : this.store.itemUnderCursor()?.furnitureId;
        const itemKey = id ? getFurnitureDef(id)?.nameKey : undefined;
        return { key: PIECE_TOOLBAR_NAME_KEYS[mode], ...(itemKey ? { itemKey } : {}) };
    });

    /** The buttons for the mode, in the bar's order. Empty with no bar. */
    readonly items = computed<PieceToolbarItem[]>(() => {
        const mode = this.mode();
        if (!mode) return [];
        return PIECE_TOOLBAR_ORDER[mode]
            .filter(id => this.offered(mode, id))
            .map(id => ({
                id,
                ...PIECE_TOOLBAR_ITEMS[id],
                disabled: id === 'undo' && !this.store.canUndo(),
                ...(id === 'free' ? { pressed: this.store.freePlacement() } : {}),
            }));
    });

    private readonly _anchor = signal<PieceToolbarAnchor | null>(null);
    /** Where the bar stands, while there is a bar. */
    readonly anchor = computed(() => (this.mode() ? this._anchor() : null));

    private readonly _focusRequest = signal(0);
    /** Bumped each time the bar should take focus; a view focuses its first button on a change. */
    readonly focusRequest = this._focusRequest.asReadonly();

    private readonly _views = signal(0);
    /**
     * A view that publishes the anchor is up (the 3D room), so a bar opened
     * now is one the player sees. Where none is (the 2D room, the Yard over
     * the camp), Enter and A keep lifting directly.
     */
    readonly drawable = computed(() => this._views() > 0);

    /** The piece menu's bar is open where the player can see it: B closes it, the pad drives it. */
    readonly menuShown = computed(() => this.mode() === 'selected' && this.drawable());

    private host: PieceToolbarHost | null = null;

    /** A view that draws the bar is up; call the returned function as it goes. */
    attachView(): () => void {
        this._views.update(count => count + 1);
        let attached = true;
        return () => {
            if (!attached) return;
            attached = false;
            this._views.update(count => count - 1);
        };
    }

    /** The drawn bar's host API, while it is drawn; call the returned function as it goes. */
    attachHost(host: PieceToolbarHost): () => void {
        this.host = host;
        return () => {
            if (this.host === host) this.host = null;
        };
    }

    /** The pad's left/right on the bar. False when no bar is drawn, or nothing on it is enabled. */
    step(direction: -1 | 1): boolean {
        return this.host?.step(direction) ?? false;
    }

    /** The pad's A on the bar: the focused item. False when no bar is drawn, or it is disabled. */
    activate(): boolean {
        return this.host?.activate() ?? false;
    }

    /**
     * Back (B, Escape) one layer (#4474): the shown menu closes, else the
     * piece in hand goes back (a lifted one to its own cell). False when
     * neither was up, so the caller does what back did before the bar.
     */
    backOut(): boolean {
        if (this.menuShown()) {
            this.store.closePieceMenu();
            return true;
        }
        if (this.store.heldFurnitureId()) {
            this.store.cancelHeld();
            return true;
        }
        return false;
    }

    /** A view says where the piece is on screen (its box, client px), or null when it cannot. */
    setAnchor(anchor: PieceToolbarAnchor | null): void {
        if (samePieceToolbarAnchor(this._anchor(), anchor)) return;
        this._anchor.set(anchor ? { left: anchor.left, top: anchor.top, right: anchor.right, bottom: anchor.bottom } : null);
    }

    /** Ask the bar to take focus (a view's open gesture, or the bar rebuilding under a press). */
    requestFocus(): void {
        this._focusRequest.update(seq => seq + 1);
    }

    /**
     * Open the bar on the piece under the cursor: the store's piece menu,
     * then focus. The store says why when it refuses.
     */
    open(): boolean {
        if (!this.store.openPieceMenu()) return false;
        this.requestFocus();
        return true;
    }

    /**
     * Press a button. Only what the bar offers right now, and not a
     * disabled one: a stale press (the mode changed under it) does nothing
     * rather than reach a verb the bar no longer shows. After the press the
     * bar may be a different one (Move turns 'selected' into 'carrying'),
     * so focus is asked for again whenever a bar is still up.
     */
    async run(id: PieceToolbarItemId): Promise<boolean> {
        const mode = this.mode();
        const item = this.items().find(entry => entry.id === id);
        if (!mode || !item || item.disabled) return false;
        const done = await this.press(mode, id);
        if (this.mode()) this.requestFocus();
        return done;
    }

    private async press(mode: PieceToolbarMode, id: PieceToolbarItemId): Promise<boolean> {
        const store = this.store;
        switch (id) {
            case 'move': return store.lift();
            case 'rotate':
                if (mode === 'selected') return store.rotatePlaced();
                store.rotate();
                return true;
            case 'put-away': return store.putAway();
            case 'place-another': return store.placeAnother();
            case 'undo': return store.undo();
            case 'close':
                store.closePieceMenu();
                return true;
            case 'place': return store.place();
            case 'free':
                store.toggleFreePlacement();
                return true;
            case 'put-back':
                store.cancelHeld();
                return true;
        }
    }

    /** Is this verb on the bar right now? */
    private offered(mode: PieceToolbarMode, id: PieceToolbarItemId): boolean {
        if (mode === 'selected' && id === 'place-another') return this.store.canPlaceAnother();
        // Put away while carrying sends a LIFTED piece to the storeroom. A
        // palette piece never left it, so Put back is its only way out.
        if (mode === 'carrying' && id === 'put-away') return this.store.lifting();
        return true;
    }
}
