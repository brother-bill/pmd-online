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
