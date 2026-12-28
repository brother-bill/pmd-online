import type { FloorRect } from './pack-room-arrange';
import type { DecorMount } from './pack-room-decor';

/**
 * What a room of the packs knew of its pieces: where each stood, and what
 * held it up. Worked out from the whole room when the packs are made ready
 * (`split-pieces.mjs` asks `PackPieces` itself), so the game fetches a piece
 * without the room it is from. Free of three.js.
 */
export interface PieceFacts {
    /** The middle of its underside, the room's space, y over the room's floor. */
    readonly anchor: readonly [number, number, number];
    /** Across, up and toward the front. */
    readonly size: readonly [number, number, number];
    readonly mount: DecorMount;
    /** Which way the wall behind it looks, degrees: 0 from the back wall, 90 from the left. */
    readonly faces: number;
    /** From its middle to that wall. */
    readonly standoff: number;
    readonly on: string | null;
}

export interface RoomFacts {
    readonly file: number;
    readonly floorY: number;
    /** The floor its walls leave. */
    readonly room: FloorRect;
    readonly pieces: ReadonlyMap<string, PieceFacts>;
}

type Three = readonly [number, number, number];

function isThree(value: unknown): value is Three {
    return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

/** A room's `<file>.json`, or null for anything that is not one. */
export function readRoomFacts(file: number, value: unknown): RoomFacts | null {
    const { floorY, room, pieces } = (value ?? {}) as { floorY?: unknown; room?: Partial<FloorRect>; pieces?: Record<string, Partial<PieceFacts>> };
    if (!Number.isFinite(floorY) || !room || !pieces || ![room.minX, room.maxX, room.minZ, room.maxZ].every(Number.isFinite)) return null;
    return {
        file, floorY: floorY as number, room: room as FloorRect,
        pieces: new Map(Object.entries(pieces).flatMap(([name, { anchor, size, mount = 'stand', faces = 0, standoff = 0, on = null }]) =>
            isThree(anchor) && isThree(size) ? [[name, { anchor, size, mount, faces, standoff, on }] as const] : [])),
    };
}
