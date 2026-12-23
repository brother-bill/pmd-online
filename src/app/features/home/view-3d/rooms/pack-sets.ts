import type { RoomAmbience } from '../../../../shared/config/room-effects.config';
import type { PackRoomSet } from './pack-room';
import type { CatalogPiece } from './pack-room-decor';
import { WARES_ROOMS, wareId } from './pack-room-wares';

/**
 * The furniture sets of the art packs (owner 2026-12-22: "replace the old
 * sets with the new ones we have based on the new packs rooms"): each of the
 * packs' furnished rooms is one. A room at home with enough different pieces
 * of it completes the set. Nothing is saved: a set is read off what stands
 * in the room, as the old ones are. Free of three.js.
 */

/** As many different pieces as complete a set, however much its room holds. */
const MOST_NEEDED = 12;

export interface PackSet {
    readonly room: PackRoomSet;
    /** Every ware of the room, one of each. */
    readonly wares: readonly string[];
    readonly needed: number;
}

export interface PackSetProgress {
    readonly set: PackSet;
    readonly placed: number;
    readonly complete: boolean;
}

export function packSets(catalog: readonly CatalogPiece[]): readonly PackSet[] {
    const byFile = new Map<number, Set<string>>();
    for (const piece of catalog) byFile.set(piece.file, (byFile.get(piece.file) ?? new Set()).add(wareId(piece)));
    return WARES_ROOMS.flatMap(room => {
        const wares = [...(byFile.get(room.parts[0].file) ?? [])];
        return wares.length ? [{ room, wares, needed: Math.min(MOST_NEEDED, Math.ceil(wares.length / 2)) }] : [];
    });
}

/** The sets a room has something of, the nearest to complete first. */
export function setsIn(sets: readonly PackSet[], wares: ReadonlySet<string>): readonly PackSetProgress[] {
    return sets
        .map(set => {
            const placed = set.wares.filter(ware => wares.has(ware)).length;
            return { set, placed, complete: placed >= set.needed };
        })
        .filter(({ placed }) => placed > 0)
        .sort((a, b) => b.placed / b.set.needed - a.placed / a.set.needed);
}

/** What a finished set does to its room. The light stays the player's own choice. */
export interface PackSetEffect {
    readonly ambience?: RoomAmbience;
    /** Whoever of the team is in the room sleeps. */
    readonly sleep?: true;
}

/** What a finished set does to one room of a home. */
export interface RoomEffect extends PackSetEffect {
    readonly room: number;
}

/** By the sort of room the set is; any other sparkles. */
const EFFECTS: Readonly<Record<string, PackSetEffect>> = {
    bedroom: { sleep: true },
    nursery: { sleep: true },
    kidsRoom: { sleep: true },
    greenhouse: { ambience: 'petals' },
    gardenRoom: { ambience: 'petals' },
    garden: { ambience: 'petals' },
    frontYard: { ambience: 'petals' },
    backyard: { ambience: 'fireflies' },
    flowerShop: { ambience: 'petals' },
    observatory: { ambience: 'fireflies' },
    library: { ambience: 'fireflies' },
    musicShop: { ambience: 'music' },
    theater: { ambience: 'music' },
    bar: { ambience: 'music' },
    lounge: { ambience: 'music' },
};

export function packSetEffect({ room }: Pick<PackSet, 'room'>): PackSetEffect {
    return EFFECTS[room.labelKey.split('.').at(-1)!] ?? { ambience: 'sparkles' };
}
