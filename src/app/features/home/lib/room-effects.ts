import { swatchEffects } from '../../../shared/config/swatch-registry';
import { AMBIENCE_EMITTERS, ROOM_EFFECT_FIELDS, type RoomEffects } from '../../../shared/config/room-effects.config';
import type { Cell, RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * What a room DOES, resolved from what is in it (design doc 31 §2.2, D3).
 *
 * A PURE module over a `RoomLayout`, which is the only shape both callers
 * have: the owner resolves it from the editor's live room, a VISITOR resolves
 * it from the sanitised snapshot, and because a room carries its wallpaper
 * and its floor in both, the two compute the same answer without the
 * effects ever going on the wire. Nothing is stored — an effect is a fact
 * about the rows in the room, and storing it would be a second copy that
 * could disagree with the first the moment a row is retuned.
 *
 * ## Precedence
 *
 * Each of the four fields resolves INDEPENDENTLY: the floor's first, then
 * the wallpaper's (doc §2.2), because a floor is the larger surface and the
 * one you are standing on.
 */

/**
 * Every effect bundle in the room, most specific first. Exported for the
 * spec and for anything that wants to explain a resolution rather than just
 * take it.
 */
export function roomEffectSources(room: RoomLayout): RoomEffects[] {
    const sources: RoomEffects[] = [];
    const floor = swatchEffects('floor', room.floor);
    if (floor) sources.push(floor);
    const wall = swatchEffects('wall', room.wallpaper);
    if (wall) sources.push(wall);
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
