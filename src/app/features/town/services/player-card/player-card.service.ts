import { Injectable, computed, signal } from '@angular/core';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import { wornAccessoryFit } from '../../../../shared/config/accessories.config';
import type { PlayerCardTarget } from './player-card-target';

/**
 * Where the card stands: the walker's box (a peer's ghost, or your own
 * walker), in client px, published every frame by the town map while the
 * card is open (`DistrictScene`), the way a room publishes the piece
 * toolbar's anchor (`HomePieceToolbarService.setAnchor`). The box is the one
 * drawn when the card opened, carried with the body's position
 * (`ghostFootprint`), so it moves only when the body does and never with an
 * animation frame of another size. Null while the ghost is off camera or
 * not drawn (a rebuild after a new leader).
 */
export interface PlayerCardAnchor {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/**
 * How the card was opened: a click or a tap on a walker (`pointer`), or the
 * walk-up press, a key, the pad or a menu row (`key`). Either way the card
 * takes focus and holds the map's movement until it closes (owner
 * 2026-12-06: a card a pointer player could walk away from shifted with
 * every step, and WASD walked under it).
 */
export type PlayerCardOpenedBy = 'pointer' | 'key';

/**
 * Draws the card's figure for a look: the opening map's `snapshotFigure` on
 * its own scene, with the body's species and coat already bound. Handed to
 * `open` for the player's own card, so Edit look can redraw the figure for
 * every piece put on or taken off without knowing anything about Phaser.
 * `fit` is the worn slots' nudges (parent #7316).
 */
export type PlayerCardFigureSource = (accessories: readonly string[], fit: AccessoryFit) => Promise<string | null>;

/** How an opening starts, beyond who it is for. */
export interface PlayerCardOpenOptions {
    /**
     * Open the player's own card with Edit look already open (Smeargle's
     * look studio in the square, owner playtest 2026-11-21). Ignored on a
     * peer's card, which has no Edit look.
     */
    editLook?: boolean;
}

function sameAnchor(a: PlayerCardAnchor | null, b: PlayerCardAnchor | null): boolean {
    if (a === b) return true;
    return !!a && !!b && a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
}

/**
 * The player card's seam (parent #4541): which peer's card is up, where it
 * stands and whether it holds input. The player's own card goes through it
 * too (`PlayerCardTarget.own`), with a figure source so Edit look can redraw
 * the figure for each look (`previewLook`). No UI here; the card component (p4)
 * draws it from these signals, and the town maps open it (a click, a tap,
 * `[E]` or the pad on a ghost) and close it (that peer left the room, was
 * muted, or the map shut down).
 *
 * Every opening has a number (`open` returns it). What the map publishes
 * afterwards (the figure, the anchor) and the map's own close carry it, so
 * a figure that finishes drawing after the card moved to someone else, or a
 * map shutting down after the next one opened a card, does nothing.
 */
@Injectable({ providedIn: 'root' })
export class PlayerCardService {
    private readonly _target = signal<PlayerCardTarget | null>(null);
    /** The card's subject, or null with no card up. */
    readonly target = this._target.asReadonly();

    /** A card is up. */
    readonly isOpen = computed(() => this._target() !== null);

    private readonly _opening = signal(0);
    /** Bumped on every `open`: a card component takes focus on a change. */
    readonly opening = this._opening.asReadonly();

    private readonly _openedBy = signal<PlayerCardOpenedBy>('key');
    /** How the card up now was opened (`PlayerCardOpenedBy`). */
    readonly openedBy = this._openedBy.asReadonly();

    private readonly _opensInLook = signal(false);
    /**
     * The card up now was asked to open in Edit look
     * (`PlayerCardOpenOptions.editLook`); the card opens it once, for that
     * opening, and the player can leave it with Done as from any other.
     */
    readonly opensInLook = this._opensInLook.asReadonly();

    private readonly _anchor = signal<PlayerCardAnchor | null>(null);
    /** Where the card stands, while one is up. */
    readonly anchor = computed(() => (this._target() ? this._anchor() : null));

    /**
     * The card is modal for the map while it is up, wherever focus is: the
     * map reads no walker key, stick, walk-up press or click walk
     * (`DistrictScene.isUiCaptured`), and a press on the canvas closes the
     * card instead of walking (owner 2026-12-06). The same as `isOpen`,
     * named for what the maps read it for.
     */
    readonly capturesInput = this.isOpen;

    /** The opening map's figure source, for the card up now (own cards only). */
    private figureSource: PlayerCardFigureSource | null = null;
    /** Bumped on every draw through the source: only the newest draw's picture lands. */
    private figureDraws = 0;

    /**
     * Put up the card for `target`, replacing any card already up. Returns
     * the opening's number, for `setFigure`, `setAnchor` and `close`.
     */
    open(
        target: PlayerCardTarget,
        openedBy: PlayerCardOpenedBy = 'key',
        figure?: PlayerCardFigureSource,
        options: PlayerCardOpenOptions = {},
    ): number {
        const opening = this._opening() + 1;
        this._anchor.set(null);
        this._openedBy.set(openedBy);
        this._opensInLook.set(options.editLook === true && !!target.own);
        this._target.set(copyTarget(target));
        this._opening.set(opening);
        this.figureSource = figure ?? null;
        if (figure) this.drawFigure(opening, target.presence.accessories, target.presence.fit);
        return opening;
    }

    /**
     * Edit look put a piece on or took one off the opening `opening`'s own
     * card: the card says what is worn at once, and the figure is redrawn in
     * it. The figure on show stays up until the new one is drawn, so the
     * picture never blinks to the portrait between looks, and a draw that a
     * later change overtook is dropped. Ignored on a peer's card, or once
     * another card is up.
     *
     * The nudges go with the look the way a save keeps them
     * (`AppearanceService.set`): each slot still worn keeps its nudge, a
     * piece swapped for another in its slot included, and a slot left empty
     * loses its own. `fit` replaces them instead (a failed save putting the
     * last saved look back, nudges and all).
     */
    previewLook(opening: number, accessories: readonly string[], fit?: AccessoryFit): void {
        const target = this._target();
        if (!target?.own || opening !== this._opening()) return;
        const kept = wornAccessoryFit(accessories, fit ?? target.presence.fit);
        this._target.set({ ...target, presence: { ...target.presence, accessories: [...accessories], fit: kept } });
        this.drawFigure(opening, accessories, kept);
    }

    private drawFigure(opening: number, accessories: readonly string[], fit: AccessoryFit): void {
        const source = this.figureSource;
        if (!source) return;
        const draw = ++this.figureDraws;
        const land = (figure: string | null) => {
            if (draw === this.figureDraws) this.setFigure(opening, figure);
        };
        let pending: Promise<string | null>;
        try {
            pending = source([...accessories], { ...fit });
        } catch {
            land(null);
            return;
        }
        void pending.then(land, () => land(null));
    }

    /**
     * Take the card down. With an opening's number, only if that opening is
     * still the one up (a map closing its own card); without, whatever is up
     * (the card's own Close, Escape, B).
     */
    close(opening?: number): void {
        if (opening !== undefined && opening !== this._opening()) return;
        if (!this._target()) return;
        this._target.set(null);
        this._anchor.set(null);
        this._opensInLook.set(false);
        this.figureSource = null;
        this.figureDraws++;
    }

    /** The opening `opening`'s figure is drawn (or could not be: null). Ignored once another card is up. */
    setFigure(opening: number, figure: string | null): void {
        const target = this._target();
        if (!target || opening !== this._opening() || target.figure === figure) return;
        this._target.set({ ...target, figure });
    }

    /** The map says where the opening's ghost is on screen (client px), or null when it cannot. */
    setAnchor(opening: number, anchor: PlayerCardAnchor | null): void {
        if (opening !== this._opening() || !this._target()) return;
        if (sameAnchor(this._anchor(), anchor)) return;
        this._anchor.set(anchor ? { left: anchor.left, top: anchor.top, right: anchor.right, bottom: anchor.bottom } : null);
    }
}

function copyTarget(target: PlayerCardTarget): PlayerCardTarget {
    return {
        ...target,
        presence: { ...target.presence, accessories: [...target.presence.accessories], fit: { ...target.presence.fit } },
        ...(target.own ? { own: { ...target.own } } : {}),
    };
}
