/**
 * The pond Log as pure data + transitions (doc 27 §7). Persistence lives in
 * TownRecordsService; everything here is immutable-in/immutable-out so the
 * day-key, ticket-cap and contest rules can be specced without a database.
 */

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
    /** UTC day key the ticket counter below belongs to. */
    ticketDayKey?: string;
    /** Tickets earned under ticketDayKey (daily cap). */
    ticketsToday?: number;
    /** UTC day key on which the daily contest bonus was last claimed. */
    contestDayKey?: string;
    /** Prize ids bought with tickets (rod skins, aquarium placeholder). */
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
 * Ticket earnings under the daily cap. A new day key resets the counter —
 * offline-identical because the key is the shared UTC day (utcDayKey).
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

/** The daily contest bonus — claimable once per UTC day key. */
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
