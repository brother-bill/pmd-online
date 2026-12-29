import { InjectionToken } from '@angular/core';

import { HOME_KIT_URL, NO_LOOKS, readLooks, type HomeLooks } from '../view-3d/rooms/home-looks';
import type { PackRoomSet } from '../view-3d/rooms/pack-room';
import { PACK_ROOM_CATALOGS, PACK_ROOM_CATALOG_URL, readCatalog, type CatalogPiece } from '../view-3d/rooms/pack-room-decor';

/** What the packs have, as lists and pictures: for whoever names or sells their pieces and draws no room. Free of three.js. */

/** Reads the pack's list of pieces. A token so a spec needs no server. */
export const PACK_ROOM_CATALOG_LOADER = new InjectionToken<() => Promise<CatalogPiece[]>>('PACK_ROOM_CATALOG_LOADER', {
    providedIn: 'root',
    factory: () => async () => {
        const lists = await Promise.all(PACK_ROOM_CATALOGS.map(async name => {
            const response = await fetch(`${PACK_ROOM_CATALOG_URL}${name}`);
            return response.ok ? readCatalog(await response.json()) : [];
        }));
        return lists.flat();
    },
});

/** Reads what a home's walls and floors may be. A token so a spec needs no server. */
export const HOME_LOOKS_LOADER = new InjectionToken<() => Promise<HomeLooks>>('HOME_LOOKS_LOADER', {
    providedIn: 'root',
    factory: () => async () => {
        const response = await fetch(`${HOME_KIT_URL}shell.json`);
        return response.ok ? readLooks(await response.json()) : NO_LOOKS;
    },
});

/** The picture taken of a room, or '' for one that is built to a plan. */
export function roomPicture({ id, parts, picture }: PackRoomSet): string {
    return (parts[0].home || parts[0].yard) && !picture ? '' : `${PACK_ROOM_CATALOG_URL}pictures/${picture ?? id}.webp`;
}
