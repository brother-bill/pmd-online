import { PACKS_URL } from '../../../../shared/config/pack-assets';
import type { PackRoomSet } from './pack-room';
import { PACK_ROOM_CATALOG_URL, pieceKind, type CatalogPiece } from './pack-room-decor';
import type { YardBox, YardNeeds, YardPlot } from './pack-yard-plot';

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
/** The packs' pieces, each a small file of its own. */
export const PACK_PIECE_URL = `${PACKS_URL}pack/piece/`;
const NATURE_WARE = 'nature/';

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

/** The door's own cell and the one in front of it, what of them is in the yard. The door may stand between two cells. */
export function doorwayGround({ x, y }: { readonly x: number; readonly y: number }, { w, d }: Pick<YardPlot, 'w' | 'd'>): YardBox[] {
    const [minX, maxX, minZ, maxZ] = [Math.max(0, x), Math.min(w, x + 1), Math.max(0, y), Math.min(d, y + 2)];
    return minX < maxX && minZ < maxZ ? [{ minX: minX - w / 2, maxX: maxX - w / 2, minZ: minZ - d / 2, maxZ: maxZ - d / 2 }] : [];
}

/** More of a thing than this inside the house or the shop, and it is gone from view. */
export const BURIED = 0.5;

/** Whether something of the player's could not stay where the house and the shop would stand: most of it inside one, or any of it in front of a door. Else they overlap. */
export function inTheWay(piece: YardBox, { bodies, ways }: YardNeeds): boolean {
    const shared = (box: YardBox): number => Math.max(0, Math.min(piece.maxX, box.maxX) - Math.max(piece.minX, box.minX)) * Math.max(0, Math.min(piece.maxZ, box.maxZ) - Math.max(piece.minZ, box.minZ));
    return ways.some(way => shared(way) > 1e-6) || bodies.reduce((all, body) => all + shared(body), 0) > BURIED * (piece.maxX - piece.minX) * (piece.maxZ - piece.minZ);
}

/** The other way round: the camp's cells that pieces stand on, by more than an edge. */
export function coveredCells(pieces: readonly YardBox[], { w, h }: { readonly w: number; readonly h: number }): Set<string> {
    const cells = new Set<string>();
    const [first, last] = [(min: number, size: number) => Math.max(0, Math.floor(min + size / 2 + EDGE)), (max: number, size: number) => Math.min(size, Math.ceil(max + size / 2 - EDGE))];
    for (const { minX, maxX, minZ, maxZ } of pieces) {
        for (let row = first(minZ, h); row < last(maxZ, h); row++) {
            for (let col = first(minX, w); col < last(maxX, w); col++) cells.add(`${col},${row}`);
        }
    }
    return cells;
}
/** What of a piece may reach over a cell that still counts as free, meters. */
const EDGE = 0.1;

/** Where a piece's model is. */
export function pieceUrl(file: number, name: string): string {
    return `${PACK_PIECE_URL}${file === NATURE_FILE ? 'nature' : file}/${encodeURIComponent(name)}.glb`;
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
