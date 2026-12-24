import type { Object3D } from 'three';

import { PACKS_URL } from '../../../../shared/config/pack-assets';
import { PACK_ROOM_URL, type PackRoomSet } from './pack-room';
import { PACK_ROOM_CATALOG_URL, pieceKind, type CatalogPiece } from './pack-room-decor';

/**
 * The ground outside the player's home, furnished as a room is: the same
 * pieces, kept in the same record of the save (`pack-home.ts`), with no walls
 * and with what already stands in the camp round it. Free of three.js.
 */

/** What the yard is kept under in the save. */
export const YARD_ID = 'yard-1';

/** The nature models are no room's: each is a file of its own, by its own name. No room has this number. */
export const NATURE_FILE = 9999;
const NATURE_URL = `${PACKS_URL}nature/`;
const NATURE_WARE = 'nature/';

/** A stretch of the ground, meters from the yard's middle. */
export interface YardBox {
    readonly minX: number;
    readonly minZ: number;
    readonly maxX: number;
    readonly maxZ: number;
}

export interface YardPlot {
    /** A cell of the camp's own grid is a meter of the packs', so that a Pokémon is as large beside them as indoors. */
    readonly w: number;
    readonly d: number;
    /** Where nothing can be put: the house, the garden's beds and whatever else already stands there. */
    readonly taken: readonly YardBox[];
    /** The camp round it as it looks now, to stand it in; its maker's to free. */
    readonly around?: () => YardScenery | null;
}

export interface YardScenery {
    readonly group: Object3D;
    /** What of it only fills the view: no soft shadows are worked out for it. */
    readonly far: readonly Object3D[];
    dispose(): void;
}

export function yardSet(yard: YardPlot): PackRoomSet {
    return { id: YARD_ID, labelKey: 'packRooms.yard.name', parts: [{ file: 0, col: 0, row: 0, size: [yard.w, yard.d], yard }] };
}

/** Cells of the camp's grid (`"x,y"`) as stretches of the yard, each row's neighbors in one. */
export function takenGround(cells: Iterable<string>, { w, d }: Pick<YardPlot, 'w' | 'd'>): YardBox[] {
    const taken = new Set(cells);
    const out: YardBox[] = [];
    for (let row = 0; row < d; row++) {
        for (let col = 0; col < w; col++) {
            if (!taken.has(`${col},${row}`)) continue;
            const from = col;
            while (col + 1 < w && taken.has(`${col + 1},${row}`)) col++;
            out.push({ minX: from - w / 2, maxX: col + 1 - w / 2, minZ: row - d / 2, maxZ: row + 1 - d / 2 });
        }
    }
    return out;
}

/** Where a piece's model is. */
export function pieceUrl(file: number, name: string): string {
    return file === NATURE_FILE ? `${NATURE_URL}models/${name}.gltf` : `${PACK_ROOM_URL}Room_${file}.glb`;
}

/** A piece's picture. */
export function piecePicture({ file, picture }: Pick<CatalogPiece, 'file' | 'picture'>): string {
    return `${file === NATURE_FILE ? NATURE_URL : PACK_ROOM_CATALOG_URL}thumbs/${picture}.webp`;
}

export function natureWare(name: string): string {
    return `${NATURE_WARE}${name}`;
}

/** The nature models among some wares. */
export function natureOf(wares: Iterable<string>): string[] {
    return [...wares].flatMap(ware => (ware.startsWith(NATURE_WARE) ? [ware.slice(NATURE_WARE.length)] : []));
}

/** The nature models' list. */
export const NATURE_CATALOG_URL = `${NATURE_URL}models.json`;

export function readNature(value: unknown): CatalogPiece[] {
    if (!Array.isArray(value)) return [];
    return (value as readonly { id?: unknown; name?: unknown; size?: unknown }[]).flatMap(({ id, name, size }) => {
        if (typeof id !== 'string' || typeof name !== 'string') return [];
        const [w, h, d] = Array.isArray(size) && size.length === 3 && size.every(Number.isFinite) ? size as number[] : [0, 0, 0];
        return [{ name: id, file: NATURE_FILE, label: name, kind: pieceKind(name), size: [w, d, h] as const, picture: id, repeat: false }];
    });
}
