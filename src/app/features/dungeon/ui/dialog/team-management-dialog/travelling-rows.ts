import type { MinecraftTraveller, TravellingPokemon } from '@singularity/pmd-contracts';

/**
 * The one Travelling tab's list (owner, 2026-10-20): brobot's Pokémon and
 * Minecraft's travellers in a single list, each row badged with where it
 * comes from, and a filter between the two.
 *
 * > "it would be nice if travelling pokemon included minecraft pokemon too.
 * > can filter between brobot vs minecraft pokemon still, or maybe have an
 * > icon/text saying which pokemon was from where."
 *
 * Pure, so the merge and the filter are checked without a TestBed.
 */

/** Where a travelling Pokémon comes from, as its badge says it. */
export type TravelOrigin = 'brobot' | 'minecraft';

export type TravellingFilter = 'all' | TravelOrigin;

/** The chip row's order. */
export const TRAVELLING_FILTERS: readonly TravellingFilter[] = ['all', 'brobot', 'minecraft'];

/**
 * localStorage, not the save: which chip is lit is a property of this
 * browser, like the other interface preferences (`pmd:ui-settings`,
 * `pmd:home-renderer`), and a visitor never inherits it.
 */
export const TRAVELLING_FILTER_KEY = 'pmd:travelling-filter';

/**
 * One row. `counter` is whose actions it carries — brobot's Bring here /
 * Send back, or Minecraft's Bring here / Cancel — and `origin` is its
 * badge. They differ in one case only: a brobot Pokémon that went on from
 * PMD to Minecraft is listed by BOTH services under the same register row.
 * It is shown once, as the Minecraft traveller (that row holds the live
 * action; brobot's says "bring it back to PMD first"), badged brobot.
 */
export type TravellingRow =
    | { readonly key: string; readonly counter: 'brobot'; readonly origin: 'brobot'; readonly mon: TravellingPokemon }
    | {
          readonly key: string;
          readonly counter: 'minecraft';
          readonly origin: TravelOrigin;
          readonly mon: MinecraftTraveller;
      };

/** brobot's rows first, then Minecraft's, each in the order its server gave. */
export function travellingRows(
    brobot: readonly TravellingPokemon[],
    minecraft: readonly MinecraftTraveller[],
): TravellingRow[] {
    const minecraftHeld = new Set(minecraft.map(mon => mon.registerId));
    const brobotRegistered = new Set(
        brobot.flatMap(mon => (mon.registerId === null ? [] : [mon.registerId])),
    );
    return [
        ...brobot
            .filter(mon => mon.registerId === null || !minecraftHeld.has(mon.registerId))
            .map(mon => ({ key: `brobot:${mon.brobotId}`, counter: 'brobot' as const, origin: 'brobot' as const, mon })),
        ...minecraft.map(mon => ({
            key: `minecraft:${mon.registerId}`,
            counter: 'minecraft' as const,
            origin: brobotRegistered.has(mon.registerId) ? ('brobot' as const) : ('minecraft' as const),
            mon,
        })),
    ];
}

/**
 * The brobot chip shows every brobot Pokémon, wherever it is; the Minecraft
 * chip shows everything the Minecraft counter can act on. So each chip shows
 * what its old tab did, and a brobot Pokémon in Minecraft is under both.
 */
export function rowMatches(row: TravellingRow, filter: TravellingFilter): boolean {
    if (filter === 'brobot') return row.origin === 'brobot';
    if (filter === 'minecraft') return row.counter === 'minecraft';
    return true;
}

export function isTravellingFilter(value: unknown): value is TravellingFilter {
    return TRAVELLING_FILTERS.includes(value as TravellingFilter);
}

/** The stored chip, or All when none is stored or storage is unreadable. */
export function readTravellingFilter(storage: Pick<Storage, 'getItem'> = localStorage): TravellingFilter {
    try {
        const stored = storage.getItem(TRAVELLING_FILTER_KEY);
        return isTravellingFilter(stored) ? stored : 'all';
    } catch {
        /* Storage blocked: the default stands for this session. */
        return 'all';
    }
}

export function storeTravellingFilter(
    filter: TravellingFilter,
    storage: Pick<Storage, 'setItem'> = localStorage,
): void {
    try {
        storage.setItem(TRAVELLING_FILTER_KEY, filter);
    } catch {
        /* Storage full/blocked: the choice lasts for this session. */
    }
}
