import type { PlotFacts, PlotFrame, PlotPoint } from '../services/plot-scene-source';
import type { Home3dYardHouse } from '../services/home-3d-yard-house';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import { yardOrigin } from './base-ground';
import { ROOM_ORIGIN } from './room-map';

/**
 * A friend-plot slot's view drawn as the camp its sign stands on (owner
 * 2026-11-05: "touring the show home for friend plots ... needs to be
 * updated to use the same theme as the camp the sale plot is on").
 *
 * The slot's view is its own small room scene (doc 22 §6.4, option A), not
 * a place on the camp's map, so the camp's 3D view is handed the camp it
 * was entered from and the lot stood where that camp's own yard stands: on
 * the yard's flat square (`yardFlatSquare`), centred on the base's door,
 * the show home on that door as the base's house would be. Everything
 * else the camp's view draws (its heightmap, biome, sky, light, foliage,
 * scenery) is the camp's own: one camp scene, not a second one.
 *
 * What the camp lends is `LotCamp`, taken by the outdoor plot when the sign
 * is entered. Everything here is plot-world px of that camp, and a pure
 * shift of the room scene's world: the room's cell (0, 0) (`ROOM_ORIGIN`)
 * lands on the lot's top-left on the camp.
 */
export interface LotCamp {
    readonly terrainId: TerrainId;
    /** The camp's painting, as its own `PlotFacts` name it. */
    readonly painting: PlotFacts['painting'];
    /** The base's door on the camp: the lot's centre cell stands on it. */
    readonly door: PlotPoint;
}

/** The lot's top-left on the camp: its centre cell on the base's door, as `yardOrigin` puts a yard. */
export function lotCampOrigin(camp: Pick<LotCamp, 'door'>, room: Pick<RoomLayout, 'w' | 'h'>): PlotPoint {
    return yardOrigin(camp.door, 0, { w: room.w, h: room.h });
}

/** Where the slot's sign stands, lot px: the 3D lot view's own rule (`HOME_3D.lotSign`). */
export function lotSignPoint(room: Pick<RoomLayout, 'w' | 'h'>): PlotPoint {
    const { column, rowsBelow } = HOME_3D.lotSign;
    const x = Math.min(Math.max(0, column), Math.max(0, room.w - 1));
    return { x: (x + 0.5) * CELL_PX, y: (room.h + rowsBelow) * CELL_PX };
}

/**
 * The camp's facts for a slot's view: the camp's ground, the slot's pieces
 * as the yard, its sign as the road sign, and `house` (the show home while
 * unsold, none once sold) on the base's door. The camp's own dressing (its
 * campfire) belongs to the base, never to a slot.
 */
export function lotCampFacts(camp: LotCamp, room: RoomLayout, house: Omit<Home3dYardHouse, 'door'> | null): PlotFacts {
    const origin = lotCampOrigin(camp, room);
    const sign = lotSignPoint(room);
    return {
        terrainId: camp.terrainId,
        painting: { ...camp.painting },
        yardOrigin: origin,
        yard: room,
        house: house ? { ...house, door: { ...camp.door } } : null,
        sign: { x: origin.x + sign.x, y: origin.y + sign.y },
        dressing: [],
    };
}

/**
 * A camp point back in the room scene's world: `lotCampFrame`'s shift
 * undone, so a click on the lot's camp walks the room scene's walker
 * (owner 2026-11-21).
 */
export function lotCampToRoom(point: PlotPoint, camp: Pick<LotCamp, 'door'>, room: Pick<RoomLayout, 'w' | 'h'>): PlotPoint {
    const origin = lotCampOrigin(camp, room);
    return { x: point.x - origin.x + ROOM_ORIGIN.x, y: point.y - origin.y + ROOM_ORIGIN.y };
}

/** A room-scene point on the camp. */
function shift<T extends PlotPoint>(point: T, dx: number, dy: number): T {
    return { ...point, x: point.x + dx, y: point.y + dy };
}

/**
 * The room scene's frame (room-world px) as a frame on the camp: every
 * actor, the prompt, the pickups, the story's cast, the one-shot effects,
 * the dig target and the camera moved by one offset, the terrain the
 * camp's. Chat lines carry no point.
 */
export function lotCampFrame(frame: PlotFrame, camp: LotCamp, room: Pick<RoomLayout, 'w' | 'h'>): PlotFrame {
    const origin = lotCampOrigin(camp, room);
    const dx = origin.x - ROOM_ORIGIN.x;
    const dy = origin.y - ROOM_ORIGIN.y;
    return {
        ...frame,
        terrainId: camp.terrainId,
        leader: shift(frame.leader, dx, dy),
        ghosts: frame.ghosts.map(ghost => shift(ghost, dx, dy)),
        residents: frame.residents.map(resident => shift(resident, dx, dy)),
        prompt: frame.prompt ? shift(frame.prompt, dx, dy) : null,
        pickups: frame.pickups.map(pickup => shift(pickup, dx, dy)),
        stageActors: frame.stageActors.map(actor => shift(actor, dx, dy)),
        camera: shift(frame.camera, dx, dy),
        ...(frame.effects ? { effects: frame.effects.map(effect => shift(effect, dx, dy)) } : {}),
        ...(frame.dig ? { dig: shift(frame.dig, dx, dy) } : {}),
        ...(frame.emotes ? { emotes: frame.emotes.map(emote => shift(emote, dx, dy)) } : {}),
    };
}
