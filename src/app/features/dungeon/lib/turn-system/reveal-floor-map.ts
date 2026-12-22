import { wholeFloorTiles } from './whole-floor-tiles';

/** The part of `DungeonTurnStore` a reveal writes to. `lightFloor` is optional for the headless stores that have no darkness. */
export interface RevealedFloorStore {
    terrainData(): readonly (readonly number[])[] | null;
    markExplored(tiles: { x: number; y: number }[]): void;
    lightFloor?(): boolean;
}

/**
 * Reveal the floor's whole layout: a Luminous Orb or a Wonder Orb used on it
 * (`ItemUseHandler`), and every floor's arrival under the Hallucination omen
 * (doc 95 §3, `TurnEngine`).
 *
 * WALLS INCLUDED (`wholeFloorTiles`): the minimap draws explored walls and
 * nothing else. And on a darkness floor (doc 30 §1.3) it is a LAMP as well
 * as a map: the field itself stays lit for the rest of the floor. Returns
 * true when it lifted a darkness, which the orb says on a line of its own:
 * "revealed" is about the minimap, and this is about what you can see in
 * front of you.
 */
export function revealFloorMap(store: RevealedFloorStore): boolean {
    const terrain = store.terrainData();
    if (terrain) store.markExplored(wholeFloorTiles(terrain));
    return store.lightFloor?.() ?? false;
}
