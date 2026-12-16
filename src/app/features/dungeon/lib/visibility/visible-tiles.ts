import { BALANCE } from '../../../../shared/config/balance.config';
import type { DarknessLevel } from '../../../../shared/config/dungeon-registry';
import type { GridPosition } from '../../../../shared/types/grid';
import type { StatusType } from '../../../../shared/types/status';

/**
 * WHAT THE LEADER CAN SEE ON A DARK FLOOR, AS ONE PURE FUNCTION (doc 30 §1.3).
 *
 * Everything that has to agree about darkness asks `visibleTiles` and nothing
 * re-derives it: the mask over the field, the minimap's memory of where you
 * have been, and the Z-target list. That is the whole point of the shape —
 * "you cannot target what you cannot see" is true because targeting and
 * drawing read the SAME set, not because two radius checks happen to match.
 *
 * Three rules, all EoS:
 *
 *  - In a hall you see a chebyshev box of `BALANCE.darknessSightTiles` around
 *    you. (A box, not a circle: PMD is a grid game and "the 8 tiles around
 *    me" is the unit every other system here counts in. The mask's soft edge
 *    reaches past the box's diagonal corners — see `darknessEdgeTiles`.)
 *  - A room you are STANDING IN is lit whole, plus its one-tile wall ring so
 *    the room reads as a room and the minimap can outline it. Standing in a
 *    hall next to a room shows only the box — the room lights when you enter.
 *  - `none`, or a floor a Luminous Orb has lit, hides nothing at all.
 *
 * Two more are the LEADER's, not the floor's: Blinker and Dropeye (the
 * `blinded` and `dropeye` flags below).
 *
 * Enemies are not affected (EoS): their sight is `corridorSight`/`roomSight`
 * in the AI and no caller here touches it. Allies have no sight of their own
 * — the party sees what the leader sees, which is why `viewer` is a single
 * position rather than a roster.
 *
 * Multiplayer: this is authority bucket 0 — each client masks its own view
 * from its own leader and nothing about it goes on the wire.
 */

/** dungeon-mystery's "this tile is not in any room" sentinel. */
export const HALL_ROOM_INDEX = 0xff;

export interface VisibilityState {
    /** This floor's level, straight off `darknessForFloor`. */
    darkness: DarknessLevel;
    /** Floor size in tiles — the box is clamped to it. */
    width: number;
    height: number;
    /** A Luminous Orb has lit this floor for the rest of it. */
    lit?: boolean;
    /**
     * The VIEWER has the Blinker status (doc 30 §1.1, G4d) — a fourth rule,
     * and the only one that is about the Pokémon rather than the floor.
     *
     * It outranks everything else here in both directions: it darkens a floor
     * with no darkness at all, and it survives `lit`, because a Luminous Orb
     * lights the dungeon and Blinker shuts the eyes. The sight box shrinks to
     * `BALANCE.blinkerSightTiles` and the lit-room rule is off — a blinded
     * Pokémon standing in a room does not get the room.
     *
     * It lives HERE rather than as a fourth `DarknessLevel` because it is not
     * a property of the floor: `darknessForFloor` would have to be able to
     * return it, the dungeon registry would have to be able to declare it,
     * and neither is ever true.
     */
    blinded?: boolean;
    /**
     * The VIEWER has Dropeye (the Dropeye Seed, doc 06 §3.12): Blinker's
     * milder sibling, and like it a property of the Pokémon. Explorers of
     * Sky treats a Dropeye viewer as standing in a hallway wherever it is
     * (`IsPositionActuallyInSight`'s dropeye flag) and calls no floor without
     * darkness while it lasts (`IsFloorWithoutDarkness`). So the lit-room
     * rule is off, it darkens an undarkened floor and survives a Luminous
     * Orb, and the box is the floor's own hallway box
     * (`darknessSightTiles`), or `BALANCE.dropeyeSightTiles` on a floor with
     * none. Blinker, the smaller box, wins when both are on.
     */
    dropeye?: boolean;
    /** Room id at a tile; `HALL_ROOM_INDEX` (or ≥ 0xf0) for a hall. */
    roomIndexAt(x: number, y: number): number;
}

export interface VisibleArea {
    /**
     * Nothing is hidden — a lit floor or an undarkened one. `tiles` is empty
     * in this case: callers must ask `isVisible`, never `tiles.has` directly,
     * or a lit floor reads as a blind one.
     */
    unlimited: boolean;
    /** Hall sight radius in tiles; 0 when `unlimited`. */
    radius: number;
    /** The room the viewer stands in, or `HALL_ROOM_INDEX`. */
    room: number;
    /** "x,y" keys of every visible tile (empty when `unlimited`). */
    tiles: ReadonlySet<string>;
    /**
     * The LIT ROOM's half of `tiles` — the room you are standing in plus its
     * wall ring, empty in a hall. A subset of `tiles`, kept separate because
     * the mask draws the two halves differently: the room is lit flat to its
     * walls, the hall radius fades out. Drawing a faded edge across a lit
     * room's floor is the artifact this exists to prevent.
     */
    roomTiles: ReadonlySet<string>;
}

/** Shared empty set — a lit floor allocates nothing. */
const NO_TILES: ReadonlySet<string> = new Set<string>();

/** A room id, or a hall. dungeon-mystery uses 0xf0..0xff for non-rooms. */
function isHall(room: number): boolean {
    return room >= 0xf0;
}

/** The whole floor, seen. */
function unlimited(room: number): VisibleArea {
    return { unlimited: true, radius: 0, room, tiles: NO_TILES, roomTiles: NO_TILES };
}

export function visibleTiles(state: VisibilityState, viewer: GridPosition): VisibleArea {
    const room = state.roomIndexAt(viewer.x, viewer.y) ?? HALL_ROOM_INDEX;
    const eyesCut = state.blinded === true || state.dropeye === true;
    if (!eyesCut && (state.darkness === 'none' || state.lit)) return unlimited(room);

    // Blinker wins the radius outright, even on a pitch-dark floor: it is
    // already the smallest box there is. `darknessSightTiles` has no row for
    // `none`, so a Dropeye viewer on an undarkened floor takes its own box
    // (`dropeyeSightTiles`), and only a blinded one would find nothing there.
    // The last branch is a lit, darkened floor with nobody's eyes cut, which
    // returned `unlimited` above.
    const radius = state.blinded
        ? BALANCE.blinkerSightTiles
        : state.darkness === 'none'
            ? BALANCE.dropeyeSightTiles
            : BALANCE.darknessSightTiles[state.darkness];
    const tiles = new Set<string>();
    const roomTiles = new Set<string>();

    const inBounds = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < state.width && y < state.height;

    for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
            const x = viewer.x + dx;
            const y = viewer.y + dy;
            if (inBounds(x, y)) tiles.add(`${x},${y}`);
        }
    }

    // The room you are standing in, whole, plus its wall ring. Scanned over
    // the whole floor because a room id is the only thing that names a room —
    // once per STEP INTO a room's worth of tiles, on a 56×32 grid.
    // Blinded or Dropeye skips it: you cannot take in a room you cannot see
    // across.
    if (!eyesCut && !isHall(room)) {
        for (let x = 0; x < state.width; x++) {
            for (let y = 0; y < state.height; y++) {
                if (state.roomIndexAt(x, y) !== room) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    for (let dy = -1; dy <= 1; dy++) {
                        const rx = x + dx;
                        const ry = y + dy;
                        if (!inBounds(rx, ry)) continue;
                        roomTiles.add(`${rx},${ry}`);
                        tiles.add(`${rx},${ry}`);
                    }
                }
            }
        }
    }

    return { unlimited: false, radius, room, tiles, roomTiles };
}

/**
 * The leader's statuses that cut its sight on ANY floor, lit or undarkened:
 * Blinker and Dropeye. What decides whether the scene mounts a darkness mask
 * for the leader on a floor with no darkness of its own.
 */
export const SIGHT_CUTTING_STATUSES: readonly StatusType[] = ['blinker', 'dropeye'];

/** Does this status list cut its holder's sight (`SIGHT_CUTTING_STATUSES`)? */
export function cutsSight(statuses: readonly { type: StatusType }[] | undefined): boolean {
    return statuses?.some(status => SIGHT_CUTTING_STATUSES.includes(status.type)) === true;
}

/** The one visibility test. Handles the lit floor, which `tiles` cannot. */
export function isVisible(area: VisibleArea, x: number, y: number): boolean {
    return area.unlimited || area.tiles.has(`${x},${y}`);
}
