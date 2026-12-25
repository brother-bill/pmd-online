import { HOME_LOOK } from '../view-3d/rooms/home-plan';
import { countWares, lookWare, startPlan, type KeptRoom, type PackHome } from '../view-3d/rooms/pack-home';
import { BIG_HOME } from '../view-3d/rooms/pack-room';
import { catalogEntry, putAway, type CatalogPiece, type DecorPiece } from '../view-3d/rooms/pack-room-decor';
import { wareId } from '../view-3d/rooms/pack-room-wares';
import { YARD_ID } from '../view-3d/rooms/pack-yard';

/** The rooms furnished with what the player owns. The template house has everything there is, so what stands in it is nobody's. */
const LIVED_IN: readonly string[] = [BIG_HOME.id, YARD_ID];

type WareOf = (piece: DecorPiece) => string | null;

function looksOf(plan: KeptRoom['plan']): Set<string> {
    return new Set((plan?.rooms ?? []).flatMap(({ looks, floor }) => [...Object.values(looks).map(look => lookWare('Wall', look)), lookWare('Floor', floor)]));
}

/** The walls and floors every home has, which nobody buys and nobody can give. */
const STARTERS: ReadonlySet<string> = new Set([...looksOf(startPlan(Infinity)), lookWare('Wall', HOME_LOOK.wall), lookWare('Floor', HOME_LOOK.floor)]);

/**
 * What of the home can be given away, and how many: a piece that stands
 * nowhere, a wall or a floor that is up in no room. One wall does for every
 * room, so where it is up, one of it stays. A piece the list does not know
 * may be any of its file's, so then none of that file's can go.
 */
export function freeWares({ owned, rooms }: Pick<PackHome, 'owned' | 'rooms'>, catalog: readonly CatalogPiece[]): ReadonlyMap<string, number> {
    const lived = LIVED_IN.flatMap(id => rooms[id] ?? []);
    const known = new Map<string, string | null>();
    const unsure = new Set<number>();
    const wareOf: WareOf = piece => {
        const key = `${piece.file}/${piece.name}`;
        if (!known.has(key)) {
            const entry = catalogEntry(catalog, piece);
            known.set(key, entry ? wareId(entry) : null);
            if (!entry) unsure.add(piece.file);
        }
        return known.get(key)!;
    };
    const standing = countWares(lived.flatMap(({ pieces }) => pieces ?? []), wareOf);
    const up = new Set(lived.flatMap(({ plan }) => [...looksOf(plan)]));
    const sold = new Map(catalog.map(piece => [wareId(piece), piece.file]));
    const out = new Map<string, number>();
    for (const [ware, count] of Object.entries(owned)) {
        const look = /^(?:Wall|Floor)\//.test(ware);
        if (look ? STARTERS.has(ware) : !sold.has(ware) || unsure.has(sold.get(ware)!)) continue;
        const free = count - (look ? Number(up.has(ware)) : standing.get(ware) ?? 0);
        if (free > 0) out.set(ware, free);
    }
    return out;
}

/**
 * A room about to be kept, without what was traded away while it was open:
 * another tab may have done that. `seen` is the most of each ware that its
 * page has seen the player own. What
 * stands on such a piece is put away with it, and stays the player's.
 */
export function withoutTraded(home: Pick<PackHome, 'owned' | 'rooms'>, id: string, room: KeptRoom, seen: PackHome['owned'], wareOf: WareOf): KeptRoom {
    if (!LIVED_IN.includes(id)) return room;
    const gone = (ware: string): boolean => (home.owned[ware] ?? 0) < (seen[ware] ?? 0);
    const elsewhere = countWares(LIVED_IN.filter(other => other !== id).flatMap(other => home.rooms[other]?.pieces ?? []), wareOf);
    const left = new Map<string, number>();
    let pieces = room.pieces;
    for (const piece of room.pieces ?? []) {
        const ware = wareOf(piece);
        if (!ware || !gone(ware) || !pieces!.includes(piece)) continue;
        const more = left.get(ware) ?? (home.owned[ware] ?? 0) - (elsewhere.get(ware) ?? 0);
        if (more > 0) left.set(ware, more - 1);
        else pieces = putAway(pieces!, piece.id);
    }
    const was = home.rooms[id]?.plan;
    const lost = [...looksOf(room.plan)].some(look => gone(look) && !home.owned[look] && !looksOf(was).has(look));
    return { ...room, ...(pieces && { pieces }), ...(lost && { plan: was }) };
}
