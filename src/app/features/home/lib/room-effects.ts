import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { swatchEffects } from '../../../shared/config/swatch-registry';
import { AMBIENCE_EMITTERS, ROOM_EFFECT_FIELDS, type RoomEffects } from '../../../shared/config/room-effects.config';
import { setEffects } from './furniture-sets';
import type { Cell, PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * What a room DOES, resolved from what is in it (design doc 31 §2.2, D3).
 *
 * A PURE module over a `RoomLayout`, which is the only shape both callers
 * have: the owner resolves it from the editor's live room, a VISITOR resolves
 * it from the sanitised snapshot, and because a room carries its wallpaper,
 * its floor and its rugs in both, the two compute the same answer without the
 * effects ever going on the wire. Nothing is stored — an effect is a fact
 * about the rows in the room, and storing it would be a second copy that
 * could disagree with the first the moment a row is retuned.
 *
 * ## Precedence
 *
 * Each of the four fields resolves INDEPENDENTLY, first source wins:
 *
 *   rugs  →  floor  →  wallpaper  →  completed furniture sets
 *
 * Doc §2.2 states the half of that which matters — "one per room, the floor's
 * wins over the wall's" — because a floor is the larger surface and the one
 * you are standing on. Rugs go in FRONT of both, and that is this file's
 * call: a carpet is the smallest, latest, most deliberate thing in the room,
 * and a player who lays a Tidepool Mat over a Lavaflow floor to get the
 * moonlight has made a decorating decision that should stick. The rule is
 * per-field, so a mat that names only a mood leaves the floor's ambience
 * alone instead of blanking the room.
 *
 * Two rugs are ordered by the cell they sit on (top-left first) and then by
 * `instanceId`, never by their order in `placed[]` — a peer may send that
 * array in any order, and "the same room" has to mean the same music.
 *
 * A completed furniture set (doc 58 §4.2.1, `furniture-sets.ts`) comes LAST,
 * so it only fills the fields the room's surfaces leave empty: a swatch or a
 * carpet the player chose always wins over the set's default. Two completed
 * sets naming one field go in `FURNITURE_SETS` order, which both devices
 * hold, and never by placement order.
 */

/** Rugs first, in a stable order two devices both compute. */
function rugsInOrder(room: RoomLayout): PlacedItem[] {
    return room.placed
        .filter(item => getFurnitureDef(item.furnitureId)?.layer === 'rug')
        .sort((a, b) => a.y - b.y || a.x - b.x || a.instanceId.localeCompare(b.instanceId));
}

/**
 * Every effect bundle in the room, most specific first. Exported for the
 * spec and for anything that wants to explain a resolution rather than just
 * take it.
 */
export function roomEffectSources(room: RoomLayout): RoomEffects[] {
    const sources: RoomEffects[] = [];
    for (const rug of rugsInOrder(room)) {
        const effects = getFurnitureDef(rug.furnitureId)?.effects;
        if (effects) sources.push(effects);
    }
    const floor = swatchEffects('floor', room.floor);
    if (floor) sources.push(floor);
    const wall = swatchEffects('wall', room.wallpaper);
    if (wall) sources.push(wall);
    sources.push(...setEffects(room));
    return sources;
}

/**
 * The room's single set of effects — `{}` when nothing in it declares any,
 * which is every room in every save written before D3.
 */
export function resolveRoomEffects(room: RoomLayout | undefined): RoomEffects {
    if (!room) return {};
    const sources = roomEffectSources(room);
    const out: RoomEffects = {};
    for (const field of ROOM_EFFECT_FIELDS) {
        for (const source of sources) {
            const value = source[field];
            if (value !== undefined) {
                // The union of four optional fields is not assignable
                // field-by-field without this: each key has its own value
                // type and the loop has erased which one it is holding.
                (out as Record<string, unknown>)[field] = value;
                break;
            }
        }
    }
    return out;
}

/** True when two resolutions are the same — the scene's "did anything change". */
export function sameRoomEffects(a: RoomEffects, b: RoomEffects): boolean {
    return ROOM_EFFECT_FIELDS.every(field => a[field] === b[field]);
}

/**
 * The cells a room's ambience emitters stand on (doc 31 §2.2), one per
 * `AMBIENCE_EMITTERS`: a deterministic lattice, not a scatter. Two coprime
 * strides walk the room's width and its floor rows (row 0 is the wall), so
 * the owner and a visitor see petals in the same places, a redraw never
 * teleports them, and the 2D room (`PlotScene.applyRoomAmbience`) and the 3D
 * one (`Home3dScene`) stand them on the same cells.
 */
export function ambienceEmitterCells(room: Pick<RoomLayout, 'w' | 'h'>): Cell[] {
    const cells: Cell[] = [];
    for (let i = 0; i < AMBIENCE_EMITTERS; i++) {
        cells.push({
            x: (i * 3 + 1) % Math.max(1, room.w),
            y: 1 + (i * 5) % Math.max(1, room.h - 1),
        });
    }
    return cells;
}
