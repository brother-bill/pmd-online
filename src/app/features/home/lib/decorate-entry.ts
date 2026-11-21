/**
 * Where the Decorate entry (the dock's button, F, the pad's Y) stands, and
 * what it does — one rule for the room, the yard, the friend-plot lot, 2D
 * and 3D (owner playtest 2026-11-20: "sometimes there was no Decorate menu
 * at all" in the base).
 *
 * Two halves, both pure:
 *
 *  - `houseDoor(facts)`: what a scene publishes about the ground the player
 *    is standing on, once it has staged it and the walker is theirs. Null
 *    is "no entry here at all": somebody else's base (MP-1), a show home or
 *    another player's lot, a dev map preview.
 *  - `decorateEntry(door, editorOpen)`: what the entry is right now. The
 *    dock and the key both read it, so a button and its key can never
 *    disagree again.
 *
 * Hidden only where the ground is not the player's to decorate, or while
 * the editor itself is up. On the player's OWN ground the entry is always
 * there: usable (the room opens the editor; the yard walks through the door
 * and opens it on the Yard), or blocked with the reason said (a tent has no
 * room yet; a lot whose host has not granted "May decorate").
 *
 * The 3D views do not appear here on purpose. Walk mode (J), the 2D
 * fallback after a failure and Escape back to 2D change the picture, never
 * the door: the scene keeps simulating behind every view.
 */

/** Why the entry is shown but does not open the editor. */
export type DecorateBlock = 'tent' | 'frozen';

/** The ground the scene is standing the player on. */
export type HouseDoorPlace = 'room' | 'yard';

/** What a scene publishes: where the player stands, and whether the editor may open there. */
export interface HouseDoor {
    readonly place: HouseDoorPlace;
    readonly access: 'open' | DecorateBlock;
}

/** What the scene knows when it publishes its door. */
export interface HouseDoorFacts {
    readonly place: HouseDoorPlace;
    /** On somebody else's base (MP-1): a live or async visit, or a model home. */
    readonly visiting: boolean;
    /**
     * The friend-plot slot view on screen (room scene only), or null for the
     * house. `edit` is the viewer's own deed (`plotEditTarget`), null on a
     * show home or another player's lot.
     */
    readonly lot: { readonly edit: { readonly mayDecorate: boolean } | null } | null;
    /** The editor has rooms to open on. A tier-0 tent has none (`roomsForTier`). */
    readonly hasRooms: boolean;
    /** A dev map preview is staged: nothing on it is anybody's. */
    readonly preview?: boolean;
}

export function houseDoor(facts: HouseDoorFacts): HouseDoor | null {
    if (facts.preview) return null;
    if (facts.place === 'room' && facts.lot) {
        // A slot's view: only the viewer's own deed has an entry, frozen
        // while its host has not granted "May decorate" (doc 22 §6.4).
        const edit = facts.lot.edit;
        if (!edit) return null;
        return { place: 'room', access: edit.mayDecorate ? 'open' : 'frozen' };
    }
    if (facts.visiting) return null;
    return { place: facts.place, access: facts.hasRooms ? 'open' : 'tent' };
}

export type DecorateEntry =
    /** Not the player's to decorate here, or the editor is already up. */
    | { readonly kind: 'hidden' }
    /** In the room: the press opens the editor. */
    | { readonly kind: 'open' }
    /** In the yard: the press walks through the house's door and opens the editor on the Yard. */
    | { readonly kind: 'walk-in' }
    /** Shown, and the press says why it does not open. */
    | { readonly kind: 'blocked'; readonly block: DecorateBlock };

const HIDDEN: DecorateEntry = { kind: 'hidden' };
const OPEN: DecorateEntry = { kind: 'open' };
const WALK_IN: DecorateEntry = { kind: 'walk-in' };

export function decorateEntry(door: HouseDoor | null, editorOpen: boolean): DecorateEntry {
    if (!door || editorOpen) return HIDDEN;
    if (door.access !== 'open') return { kind: 'blocked', block: door.access };
    return door.place === 'room' ? OPEN : WALK_IN;
}

/** The line a blocked press says (and the button's description), per block. */
export const DECORATE_BLOCK_KEYS: Readonly<Record<DecorateBlock, string>> = {
    tent: 'story.home.editor.no-room',
    frozen: 'story.home.plots.editor.frozen',
};

/** Two doors that say the same thing (a re-publish that changed nothing). */
export function sameHouseDoor(a: HouseDoor | null, b: HouseDoor | null): boolean {
    return a === b || (!!a && !!b && a.place === b.place && a.access === b.access);
}
