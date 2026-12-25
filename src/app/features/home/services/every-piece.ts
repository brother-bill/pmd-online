import { HOME_KIT_URL, readLooks } from '../view-3d/rooms/home-looks';
import { PACK_ROOM_CATALOGS, PACK_ROOM_CATALOG_URL, readCatalog } from '../view-3d/rooms/pack-room-decor';
import { lookWare } from '../view-3d/rooms/pack-home';
import { wareId } from '../view-3d/rooms/pack-room-wares';
import { NATURE_CATALOG_URL, readNature } from '../view-3d/rooms/pack-yard';

/** As many of each as a tester could want. */
const PLENTY = 99;

/** All there is to furnish with, as if it were owned: every piece, nature's too, every wall and floor. */
export async function everyPiece(): Promise<Readonly<Record<string, number>>> {
    const read = async <T>(url: string, of: (list: never) => T): Promise<T | null> => {
        const response = await fetch(url);
        return response.ok ? of((await response.json()) as never) : null;
    };
    const [nature, looks, ...lists] = await Promise.all([
        read(NATURE_CATALOG_URL, readNature),
        read(`${HOME_KIT_URL}shell.json`, readLooks),
        ...PACK_ROOM_CATALOGS.map(name => read(`${PACK_ROOM_CATALOG_URL}${name}`, readCatalog)),
    ]);
    const wares = [
        ...[...lists, nature].flatMap(pieces => pieces ?? []).map(wareId),
        ...(looks?.walls ?? []).map(({ file }) => lookWare('Wall', file)),
        ...(looks?.floors ?? []).map(({ file }) => lookWare('Floor', file)),
    ];
    return Object.fromEntries(wares.map(ware => [ware, PLENTY]));
}
