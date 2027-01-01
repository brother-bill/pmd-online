/**
 * Where the Decorate entry (the dock's button, F, the pad's Y, the 3D camp's
 * row) stands, and what it does: one rule for all of them (owner playtest
 * 2026-11-20: "sometimes there was no Decorate menu at all" in the base).
 *
 * Two halves, both pure:
 *
 *  - `houseDoor(facts)`: what the camp publishes about the ground the player
 *    stands on, once the walker is theirs. Null is "no entry here at all":
 *    somebody else's base (MP-1), a dev map preview, or a build without the
 *    pieces a yard is furnished with.
 *  - `decorateEntry(door)`: what the entry is right now, so a button and its
 *    key can never disagree.
 *
 * On the player's OWN camp the entry is always there: usable, or blocked with
 * the reason said (a tent has no yard yet). The rooms of the packs have their
 * own Decorate (`PackRoomDialogComponent`), and the plain 2D room has none.
 */

/** Why the entry is shown but does not open. */
export type DecorateBlock = 'tent';

/** What a scene publishes: where the player stands, and whether Decorate may open there. */
export interface HouseDoor {
    readonly place: 'room' | 'yard';
    readonly access: 'open' | DecorateBlock;
}

/** What the camp knows when it publishes its door. */
export interface HouseDoorFacts {
    /** On somebody else's base (MP-1): a live or async visit, or a model home. */
    readonly visiting: boolean;
    /** The yard can be furnished in this build (`yardPiecesOn`). */
    readonly furnishes: boolean;
    /** The home has rooms. A tier-0 tent has none (`roomsForTier`). */
    readonly hasRooms: boolean;
    /** A dev map preview is staged: nothing on it is anybody's. */
    readonly preview?: boolean;
}

export function houseDoor(facts: HouseDoorFacts): HouseDoor | null {
    if (facts.preview || facts.visiting || !facts.furnishes) return null;
    return { place: 'yard', access: facts.hasRooms ? 'open' : 'tent' };
}

export type DecorateEntry =
    /** Not the player's to decorate here. */
    | { readonly kind: 'hidden' }
    /** On the camp: the press opens the yard's furnishing (`HomeEditorStore.setHouseDoor`'s `walkIn`). */
    | { readonly kind: 'walk-in' }
    /** Shown, and the press says why it does not open. */
    | { readonly kind: 'blocked'; readonly block: DecorateBlock };

export function decorateEntry(door: HouseDoor | null): DecorateEntry {
    if (door?.place !== 'yard') return { kind: 'hidden' };
    return door.access === 'open' ? { kind: 'walk-in' } : { kind: 'blocked', block: door.access };
}

/** The line a blocked press says (and the button's description), per block. */
export const DECORATE_BLOCK_KEYS: Readonly<Record<DecorateBlock, string>> = {
    tent: 'story.home.editor.no-room',
};

/** Two doors that say the same thing (a re-publish that changed nothing). */
export function sameHouseDoor(a: HouseDoor | null, b: HouseDoor | null): boolean {
    return a === b || (!!a && !!b && a.place === b.place && a.access === b.access);
}
