import DINER from './blueprints/diner.json';
import OPEN from './blueprints/open.json';
import SPLIT from './blueprints/split.json';
import TERRACE from './blueprints/terrace.json';

/**
 * Spinda's Café kitchen LAYOUTS (doc 45 §4.2) — the data half of a
 * blueprint. A blueprint is a layout × a palette; the palette (a cleared
 * dungeon's walls and floor) is presentation and never reaches the machine,
 * so it is not in these files.
 *
 * The grid is one character per 16 px cell. `features/restaurant/lib/kitchen/kitchen-grid.ts`
 * compiles it into what the machine walks (stations, tables and their seats,
 * customer routes); `blueprint.spec.ts` is what proves a layout is playable.
 *
 * The customer path is the `,` cells, not a separate list: the grid already
 * says where customers may walk, and a second copy of it could disagree.
 * Customers walk only `,` / `D` / `s` cells and chefs only `.` — the two
 * never share a cell, which is what makes "chefs do not collide with
 * customers" free rather than a rule to enforce.
 */

export type CellKind =
    | 'wall'
    | 'floor'
    | 'crate'
    | 'stove'
    | 'board'
    | 'counter'
    | 'rack'
    | 'sink'
    | 'bin'
    | 'press'
    | 'pass'
    | 'table'
    | 'seat'
    | 'door'
    | 'path'
    /** A counter until `second_stove` is installed, then a stove. */
    | 'stoveSlot'
    /** A counter until `second_board` is installed, then a board. */
    | 'boardSlot'
    /** The café's radio (legend `M`), one per blueprint on the dining side (§16.1). */
    | 'radio'
    /** The next three are upgrades a run places (§15.1): the serving hatch, */
    | 'hatch'
    /** the call bell, */
    | 'bell'
    /** and the mop and bucket. No launch blueprint authors one; a layout may. */
    | 'mop'
    /**
     * An inside wall segment (legend `=`, R21): drawn and walked as a wall,
     * but the planning editor may move it or put it away (§15.2). The outer
     * ring stays `wall`, which never moves.
     */
    | 'partition'
    /**
     * A potted plant (the blueprint's `plants`, never a legend character):
     * decor that stands in the way, for the lobby walker and for a chef on
     * shift alike, and that the planning editor never moves.
     */
    | 'plant';

export const CELL_KINDS: readonly CellKind[] = [
    'wall', 'floor', 'crate', 'stove', 'board', 'counter', 'rack', 'sink', 'bin',
    'press', 'pass', 'table', 'seat', 'door', 'path', 'stoveSlot', 'boardSlot',
    'radio', 'hatch', 'bell', 'mop', 'partition', 'plant',
];

export interface BlueprintDef {
    id: string;
    nameKey: string;
    /** `[width, height]` in cells. v1 caps the width at 24 (doc 45 §4.4). */
    size: readonly [number, number] | readonly number[];
    rows: readonly string[];
    legend: Readonly<Record<string, string>>;
    /** `"x,y"` → the pot or pan that starts on that stove (or stove slot). */
    vessels: Readonly<Record<string, string>>;
    /** Queue cells at the door, head first. */
    queue: readonly (readonly number[])[];
    /** Where chef 0…3 stand at tick 0. */
    chefSpawns: readonly (readonly number[])[];
    /**
     * `[x, y]` cells a potted plant stands on (doc 45 §19). Not in `rows`, so
     * a run's saved layout (which is rows) never has to know about them:
     * `blueprintKinds` puts a `plant` on each one that is still floor, and
     * that one grid is what the room draws, the lobby walks round and the
     * machine collides a chef with. `room-art.spec.ts` holds each to the
     * decor bar.
     */
    plants?: readonly (readonly number[])[];
    service: {
        seconds: number;
        /** Score for 1/2/3 stars at four chefs, before the team-size scale. */
        stars: readonly number[];
        /** Dishes served for 1/2/3 stars — the relaxed-patience assist's measure. */
        starDishes: readonly number[];
    };
    /** Café level that unlocks the layout (§1.5). */
    unlockLevel: number;
    /** The lobby's quick-start menu (§1.2). */
    defaultMenu: readonly string[];
}

/** The widest and tallest room v1 frames at an integer zoom (§4.4). */
export const BLUEPRINT_MAX_W = 24;
export const BLUEPRINT_MAX_H = 14;

/**
 * The Open Kitchen leads (R21): the room a player walks into, Spinda's
 * tutorial shift's room and the lobby's first pick. One room, the kitchen along the back wall, a short pass
 * between it and an open dining floor, the door in the street wall. The
 * Diner — the same kitchen behind one long counter — stays as a layout of
 * its own (it is also every machine golden's room).
 */
export const BLUEPRINTS: readonly BlueprintDef[] = [OPEN, DINER, SPLIT, TERRACE];

/** The layout a café is drawn in when nobody has picked one. */
export const DEFAULT_BLUEPRINT_ID = OPEN.id;

const BY_ID = new Map(BLUEPRINTS.map(blueprint => [blueprint.id, blueprint]));

export function getBlueprint(id: string): BlueprintDef | undefined {
    return BY_ID.get(id);
}
