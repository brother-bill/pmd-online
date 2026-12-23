import { gameDayKey, healGameDayStamp } from '@singularity/pmd-contracts';
import type { BagRow, ItemSpendStep } from '../../../../core/services/save/save.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { MAX_IQ } from '../../../../shared/lib/pokemon-data';

/**
 * Berry juice at Spinda's Juice Bar (owner 2026-12-23, doc 45 §21): the five
 * berries that cure one condition, mixed freely, raise IQ by 1 for every
 * `BALANCE.berryJuice.berriesPerIq`, up to `berriesPerDay` berries a game day.
 *
 * Pure: `BerryJuiceService` owns the writes, and the window reads the same
 * functions, so what it says is what a press does.
 */

const { berriesPerIq, berriesPerDay } = BALANCE.berryJuice;

/** The berries the juice takes, in registry order. Not the Lum Berry, which cures everything. */
export const JUICE_BERRY_IDS: readonly string[] = [
    'pecha_berry',
    'cheri_berry',
    'chesto_berry',
    'rawst_berry',
    'aspear_berry',
];

/** Where a berry may come from. Never storage's locked bin. */
export type BerrySource = Exclude<ItemSpendStep['from'], 'storageLocked'>;

/** Berries of one kind from one place: a pile on offer, or a part of the mix. */
export interface BerryPile {
    readonly itemId: string;
    readonly source: BerrySource;
    readonly count: number;
}

const BERRY_SOURCES: readonly BerrySource[] = ['bag', 'storage'];

/**
 * Every pile the juice can be mixed from: the bag's loose copies and
 * storage's free ones. Copies stuck in the bag, copies locked in storage and
 * a berry a Pokémon holds are never on the list, so nothing can put them in.
 */
export function berryPiles(
    bag: readonly BagRow[],
    storage: readonly { readonly itemId: string; readonly qty: number }[],
): BerryPile[] {
    return JUICE_BERRY_IDS.flatMap(itemId => {
        const inBag = bag.find(row => row.itemId === itemId);
        const counts: Record<BerrySource, number> = {
            bag: inBag ? inBag.qty - inBag.stickyQty : 0,
            storage: storage.find(row => row.itemId === itemId)?.qty ?? 0,
        };
        return BERRY_SOURCES.filter(source => counts[source] > 0).map(source => ({ itemId, source, count: counts[source] }));
    });
}

export function berryCount(piles: readonly BerryPile[]): number {
    return piles.reduce((sum, pile) => sum + pile.count, 0);
}

/** The IQ this many berries make, with no Pokémon in mind. */
export function berryJuiceIq(berries: number): number {
    return Math.floor(berries / berriesPerIq);
}

/** What a mix does for a Pokémon at `iq`: the IQ gained, and only the berries that takes. */
export function planBerryJuice(iq: number, berries: number): { gain: number; used: number } {
    const gain = Math.max(0, Math.min(berryJuiceIq(berries), MAX_IQ - iq));
    return { gain, used: gain * berriesPerIq };
}

/** The first `berries` of a mix, in the order it lists them. */
export function takeFromMix(mix: readonly BerryPile[], berries: number): BerryPile[] {
    let owed = berries;
    return mix.flatMap(part => {
        const count = Math.min(part.count, owed);
        owed -= count;
        return count > 0 ? [{ ...part, count }] : [];
    });
}

// ─── the day's count, in the profile's settings ───

/**
 * The day's count in the profile's synced settings bag, so it needs no schema
 * version: `<game day>|<berries>`. Beside `spareThanks`, and like every other
 * daily limit in the save it follows the save: a reload and another device
 * read the same count, and each save slot, which has its own berries and its
 * own Pokémon, keeps its own.
 */
export const BERRY_JUICE_SETTING = 'berryJuice';

export interface BerryJuiceRecord {
    /** The game day (`gameDayKey`) `blended` belongs to; '' before the first. */
    readonly day: string;
    /** Berries blended on it. */
    readonly blended: number;
}

const RECORD = /^(\d{4}-\d{2}-\d{2})\|(\d{1,4})$/;

/** The stored record; anything that is not one reads as never blended. */
export function parseBerryJuice(stored: unknown): BerryJuiceRecord {
    const match = typeof stored === 'string' ? RECORD.exec(stored) : null;
    return match ? { day: match[1], blended: Number(match[2]) } : { day: '', blended: 0 };
}

export function formatBerryJuice({ day, blended }: BerryJuiceRecord): string {
    return `${day}|${blended}`;
}

/**
 * The record as of `now`, on today's stamp. A stamp ahead of today, from a
 * clock since wound back, is today's (`healGameDayStamp`), so its count
 * stands and no second allowance opens.
 */
export function berryJuiceToday(record: BerryJuiceRecord, now: Date): BerryJuiceRecord {
    const today = gameDayKey(now);
    return { day: today, blended: healGameDayStamp(record.day, today) === today ? record.blended : 0 };
}

/** Berries the day still takes. */
export function berriesLeft(today: BerryJuiceRecord): number {
    return Math.max(0, berriesPerDay - today.blended);
}
