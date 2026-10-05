/**
 * The pond Log as pure data + transitions (doc 27 §7). Persistence lives in
 * TownRecordsService; everything here is immutable-in/immutable-out so the
 * day-key, ticket-cap and contest rules can be specced without a database.
 *
 * Two day keys live in this record, and since #1453 they are on the SAME
 * boundary, the game day (`gameDayKey`, 02:00 America/New_York; game-day.ts
 * in pmd-contracts has the rule):
 *
 * - `ticketDayKey` is the pacing cap's stamp. It used to be the device's
 *   local day, so an older save may hold a local key — healed on read.
 * - `contestDayKey` stamps the bonus for catching the day's CONTEST species,
 *   which is generated from the game day so every client and api-time name
 *   the same fish. It used to be the UTC day, which runs ahead of the game
 *   day for a few hours each night — healed on read the same way.
 */

import { gameDayKey, healGameDayStamp } from '@singularity/pmd-contracts';

import { fishingOwnables } from '../../config/fishing.config';

/** One species' line in the pond Log. */
export interface PmdFishingSpeciesRecord {
    count: number;
    /** Best catch in cm (species size proxy × seeded variance). */
    best: number;
    shiny: boolean;
}

/** Whiscash Pond records — the fishing field of pmdTownRecords. */
export interface PmdFishingRecord {
    totalCatches: number;
    bySpecies: Record<string, PmdFishingSpeciesRecord>;
    /** Best rod ever unlocked ('old' | 'good' | 'super'). */
    rod: string;
    /** Whiscash's lost lines recovered so far (thread collectible). */
    linesFound: number;
    /** Pond ticket balance (doc 27 §7 prizes). */
    tickets: number;
    /** Game day key the ticket counter below belongs to (a pacing cap). */
    ticketDayKey?: string;
    /** Tickets earned under ticketDayKey (daily cap). */
    ticketsToday?: number;
    /** Game day key on which the daily contest bonus was last claimed. */
    contestDayKey?: string;
    /**
     * Prize ids the pond has handed over: the wall's rows (rod skins, the
     * aquarium, emotes) and the junk table's furniture. For a furniture row
     * this is the RECEIPT — the piece itself is an ordinary item in the bag
     * or the storeroom, which is what the home editor places.
     */
    prizesOwned?: string[];
}

export function emptyFishingRecord(): PmdFishingRecord {
    return { totalCatches: 0, bySpecies: {}, rod: 'old', linesFound: 0, tickets: 0 };
}

/** A landed Pokémon: bumps totals, best size and the shiny flag. */
export function applyCatch(
    rec: PmdFishingRecord,
    species: string,
    sizeCm: number,
    shiny: boolean,
): PmdFishingRecord {
    const prev = rec.bySpecies[species];
    return {
        ...rec,
        totalCatches: rec.totalCatches + 1,
        bySpecies: {
            ...rec.bySpecies,
            [species]: {
                count: (prev?.count ?? 0) + 1,
                best: Math.max(prev?.best ?? 0, sizeCm),
                shiny: (prev?.shiny ?? false) || shiny,
            },
        },
    };
}

/**
 * The record as of `now`, with both stamps healed onto the game day
 * (`healGameDayStamp`): one ahead of today — a device-local ticket stamp
 * written east of New York, a UTC contest stamp from the evening before — is
 * clamped to today, so what it counted stays counted. Hands back the SAME
 * object when nothing moved; a new one is a heal for the caller to persist
 * (see `dojoRecordForDay`).
 */
export function fishingRecordForDay(rec: PmdFishingRecord, now: Date): PmdFishingRecord {
    const today = gameDayKey(now);
    const ticketDayKey = healGameDayStamp(rec.ticketDayKey, today);
    const contestDayKey = healGameDayStamp(rec.contestDayKey, today);
    if (ticketDayKey === rec.ticketDayKey && contestDayKey === rec.contestDayKey) return rec;
    // A heal only ever moves a stamp that was there, so neither key below
    // can add an `undefined` field to the stored record.
    return {
        ...rec,
        ...(ticketDayKey ? { ticketDayKey } : {}),
        ...(contestDayKey ? { contestDayKey } : {}),
    };
}

/**
 * Ticket earnings under the daily cap. A new day key resets the counter. The
 * key is the game day, the same one `claimContest` below is stamped with.
 */
export function awardTickets(
    rec: PmdFishingRecord,
    dayKey: string,
    amount: number,
    capPerDay: number,
): { rec: PmdFishingRecord; awarded: number } {
    const earnedToday = rec.ticketDayKey === dayKey ? (rec.ticketsToday ?? 0) : 0;
    const awarded = Math.max(0, Math.min(amount, capPerDay - earnedToday));
    return {
        rec: {
            ...rec,
            tickets: rec.tickets + awarded,
            ticketDayKey: dayKey,
            ticketsToday: earnedToday + awarded,
        },
        awarded,
    };
}

/** The daily contest bonus — claimable once per game day key. */
export function claimContest(
    rec: PmdFishingRecord,
    dayKey: string,
): { rec: PmdFishingRecord; claimed: boolean } {
    if (rec.contestDayKey === dayKey) return { rec, claimed: false };
    return { rec: { ...rec, contestDayKey: dayKey }, claimed: true };
}

/** A recovered line; `complete` fires exactly once, on the last one. */
export function applyLineFound(
    rec: PmdFishingRecord,
    linesTotal: number,
): { rec: PmdFishingRecord; found: boolean; complete: boolean } {
    if (rec.linesFound >= linesTotal) return { rec, found: false, complete: false };
    const linesFound = rec.linesFound + 1;
    return { rec: { ...rec, linesFound }, found: true, complete: linesFound === linesTotal };
}

/** Rod ladder only moves up. */
export function applyRod(rec: PmdFishingRecord, rod: string): PmdFishingRecord {
    const ladder = ['old', 'good', 'super'];
    return ladder.indexOf(rod) > ladder.indexOf(rec.rod) ? { ...rec, rod } : rec;
}

/** One piece the record says is owned, and the registry row behind it. */
export interface FishingFurnitureOwed {
    /** The `prizesOwned` id — wall row or junk id. */
    prizeId: string;
    /** The `FURNITURE_REGISTRY` id to hand over. */
    furnitureId: string;
}

/**
 * The grant id a fishing prize is delivered under.
 *
 * Deterministic and spelled in ONE place, because that is the whole
 * exactly-once bound: the purchase, the junk pull and the backfill below all
 * mint the same id for the same prize, so `ItemGrantService` delivers the
 * piece once however many of them fire.
 */
export function fishingPrizeGrantId(prizeId: string): string {
    return `fishing:prize:${prizeId}`;
}

/**
 * The grant id one fished-up berry is delivered under.
 *
 * Unlike a prize, a berry repeats — the same Oran Berry can come up twice in
 * a row — so the id is minted per LANDING (`landing` is a fresh random
 * token), not per item. What the ledger buys here is not exactly-once but
 * never-lost: a berry with nowhere to go stays owed in `pmdPendingGrants`,
 * survives a reload, and is offered again by the next drain, instead of
 * "drifting back into the pond" (owner, 2026-09-23).
 */
export function fishingCatchGrantId(landing: string): string {
    return `fishing:catch:${landing}`;
}

/** True for any grant the pond minted — a prize or a single catch. */
export function isFishingGrantId(id: string): boolean {
    return id.startsWith('fishing:');
}

/**
 * Every placeable piece this record is owed — the migration for saves made
 * while the pond recorded ownership and handed over nothing (doc 27 §7.3 ×
 * doc 31, the "prizes you own but cannot place" bug).
 *
 * Pure, and deliberately NOT a rewrite of the record: the ids in
 * `prizesOwned` are save-stable and still correct — what was missing was the
 * object. The caller turns each row into a grant under
 * `fishingPrizeGrantId`, so running this on every pond visit is idempotent
 * and an existing owner gets exactly one copy, not one per visit.
 *
 * Ids this build does not know (a prize removed later, a save from a newer
 * build) are ignored rather than dropped — the record keeps them, and a
 * build that knows them again hands the piece over.
 */
export function furnitureOwed(rec: PmdFishingRecord): readonly FishingFurnitureOwed[] {
    const owned = new Set(rec.prizesOwned ?? []);
    return fishingOwnables()
        .filter(row => row.kind === 'furniture' && row.furnitureId && owned.has(row.id))
        .map(row => ({ prizeId: row.id, furnitureId: row.furnitureId as string }));
}

export function buyPrize(
    rec: PmdFishingRecord,
    prizeId: string,
    costTickets: number,
): { rec: PmdFishingRecord; bought: boolean } {
    const owned = rec.prizesOwned ?? [];
    if (owned.includes(prizeId) || rec.tickets < costTickets) return { rec, bought: false };
    return {
        rec: { ...rec, tickets: rec.tickets - costTickets, prizesOwned: [...owned, prizeId] },
        bought: true,
    };
}
