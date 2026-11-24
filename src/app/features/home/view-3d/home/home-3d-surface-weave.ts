import { hashString, mulberry32 } from '@singularity/pmd-contracts';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { parseTilesetFrame, surfaceFrameIndices, type SurfaceRole, type SurfaceSection } from './home-3d-surface-frames';

/**
 * Which dungeon-atlas frame each tile of a 3D room surface is (#4727, T2):
 * a face woven from the tileset's own frames instead of one tile repeated.
 *
 *  - A FLOOR is the solid middle (index 7, `survey.md`) in its variants.
 *  - A WALL FACE is the mass's edge open to the south (index 13) along the
 *    floor, the edge open to the north (index 1) under the beam, and the
 *    solid middle in any row between them. A tileset without an edge frame
 *    fills that row with the middle instead.
 *  - The swatch's own variant is the GROUND, picked at
 *    `HOME_3D.surfaces.weave.groundShare`, as the dungeon draws its plain
 *    tile most of the time (`DungeonDataManager`). The tileset's other
 *    variants of that frame are ACCENTS (a flower, a crack, a rock), and an
 *    accent never stands beside a copy of itself, across or up and down.
 *    The ground MAY stand beside itself (owner, 2026-11-24: the surfaces
 *    should flow): it is the plain tile the atlas draws to tile with
 *    itself, and forbidding it would checker every tileset with one accent
 *    (18 floors and 3 walls) and cover two tiles in three with accents on
 *    the rest.
 *  - The draws come from a fixed stream seeded by the face, the atlas and
 *    the variant (never the gameplay stream, as `home3dFloorLight`), so a
 *    room looks the same on every visit and on every device.
 *
 * Pure: the atlas's frame names in, a grid of frame names out. Row 0 is the
 * TOP of the picture: the back of the floor, the beam end of a wall face.
 */

/** The three faces a room weaves: each has its own stream. */
export type Home3dWeaveFace = 'floor' | 'back' | 'left';

export interface Home3dWeaveRequest {
    readonly section: SurfaceSection;
    /** The swatch's own variant: the ground. */
    readonly variant: string;
    readonly face: Home3dWeaveFace;
    readonly cols: number;
    readonly rows: number;
    /** Added to the stream's seed: the atlas, so two tilesets do not share one pattern. */
    readonly salt: string;
}

export interface Home3dWeave {
    readonly cols: number;
    readonly rows: number;
    /** Frame names, row-major, row 0 at the top. */
    readonly tiles: readonly string[];
}

/** One role's frames in one section: the ground first, then the accents in variant order. */
interface RolePool {
    readonly ground: string;
    readonly accents: readonly string[];
}

const byVariant = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

/** The base frames of `section` at `index`, by variant. */
function framesAt(frameNames: Iterable<string>, section: SurfaceSection, index: number): Map<string, string> {
    const out = new Map<string, string>();
    for (const name of frameNames) {
        const frame = parseTilesetFrame(name);
        if (frame?.kind === 'base' && frame.section === section && frame.index === index) out.set(frame.variant, name);
    }
    return out;
}

function pool(frames: Map<string, string>, variant: string): RolePool | null {
    if (!frames.size) return null;
    const variants = [...frames.keys()].sort(byVariant);
    const ground = frames.has(variant) ? variant : variants[0];
    return { ground: frames.get(ground)!, accents: variants.filter(v => v !== ground).map(v => frames.get(v)!) };
}

/** Which role each row of a face is, top to bottom. */
export function home3dWeaveRows(face: Home3dWeaveFace, rows: number): SurfaceRole[] {
    const out: SurfaceRole[] = Array.from({ length: Math.max(0, rows) }, () => 'solidMiddle');
    if (face === 'floor' || rows <= 0) return out;
    out[rows - 1] = 'openSouth';
    if (rows > 1) out[0] = 'openNorth';
    return out;
}

/**
 * Weave a face, or null when the atlas has no solid middle in `section` at
 * all (the room then draws its one-tile fallback, `home3dSurfaceArt`).
 */
export function home3dWeave(frameNames: Iterable<string>, request: Home3dWeaveRequest): Home3dWeave | null {
    const names = [...frameNames];
    const cols = Math.max(0, Math.floor(request.cols));
    const rows = Math.max(0, Math.floor(request.rows));
    const indices = surfaceFrameIndices();
    const middle = pool(framesAt(names, request.section, indices.solidMiddle), request.variant);
    if (!middle || !cols || !rows) return null;
    const pools: Record<SurfaceRole, RolePool> = {
        solidMiddle: middle,
        openSouth: pool(framesAt(names, request.section, indices.openSouth), request.variant) ?? middle,
        openNorth: pool(framesAt(names, request.section, indices.openNorth), request.variant) ?? middle,
    };
    const { groundShare, seed } = HOME_3D.surfaces.weave;
    const next = mulberry32(hashString(`${seed}|${request.face}|${request.section}|${request.salt}|${request.variant}`));
    const roles = home3dWeaveRows(request.face, rows);
    const tiles: string[] = [];
    for (let row = 0; row < rows; row++) {
        const { ground, accents } = pools[roles[row]];
        for (let col = 0; col < cols; col++) {
            const left = col > 0 ? tiles[row * cols + col - 1] : null;
            const up = row > 0 ? tiles[(row - 1) * cols + col] : null;
            // Two draws a tile, whatever is picked, so one tile's choice never shifts the stream for the rest.
            const roll = next();
            const which = next();
            const open = accents.filter(frame => frame !== left && frame !== up);
            tiles.push(open.length && roll >= groundShare ? open[Math.floor(which * open.length)] : ground);
        }
    }
    return { cols, rows, tiles };
}
