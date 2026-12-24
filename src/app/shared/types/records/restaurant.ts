
export interface RestaurantRecordOf<Checkpoint> {
    /** This record's own version. */
    v: 1;
    /** Stars earned, all time → café level. Every service counts, including as a guest (§1.5). */
    xp: number;
    /** Dishes unlocked beyond the café level's tiers (prizes). */
    dishes: string[];
    /** Layouts unlocked beyond the café level's (prizes). */
    blueprints: string[];
    /** Per layout: the best DAY (§16.6). */
    best: Record<string, { score: number; stars: number }>;
    bestRun?: { days: number; takings: number; at: string };
    /** Pay-once keys — a one-day service's id, or `runId:day` — newest last, bounded. */
    paidServices: string[];
    /** Game day key `pokeToday` counts for. */
    dayKey?: string;
    /** Café Poké minted today — D5's budget (replaces D2's service count). */
    pokeToday?: number;
    /** Spinda's tutorial shift played (§5.3) — the café's own copy of the beat. */
    tutorialDone?: boolean;
    /**
     * The name on this player's café sign (R18) — the one a run they host
     * carries. Absent = Spinda's own; never stored empty. `cafe-sign.ts` is the rule.
     */
    cafeName?: string;
    /**
     * This player's Zosma café preset (#4189, doc 75 §2.4): the menu and the
     * theme sent when they take a public café as its head chef. The NAME is
     * `cafeName`, so a player has one café name. Read defensively; a menu a
     * service could not cook falls back to the Open Kitchen's at use.
     */
    zosmaMenu?: string[];
    zosmaTheme?: string;
    /**
     * The Zosma café meal this player last ate (#4189, doc 75 §4.3): the
     * dish and the game day it was served. ONE stamp, the food-buff slot: a
     * new meal replaces it, and the next expedition's first floor spends it
     * (`takeMeal`) while it is under `BALANCE.cafeMeal.validGameDays` old.
     */
    meal?: { dish: string; day: string };
    /** The Zosma café wage earned on game day `day` (§2.6), up to `BALANCE.cafeMeal.wageDailyCap`. */
    zosmaWage?: { day: string; earned: number };
    /** The Weekly Shift last finished (doc 45 §20.4); a new week's first finish replaces it. */
    weekly?: RestaurantWeekly;
    // ── the run (§13.4) ──
    /** Newest first, at most `checkpointsKept`. */
    runs?: Checkpoint[];
    /**
     * Banks from before each day paid as it closed (2026-12-24). Only read:
     * the next walk into the café pays each in full (`payOldBanks`).
     */
    bank?: RestaurantBank[];
    /** What each run has earned and paid so far, one per run id, until the run ends. */
    runPay?: RestaurantRunPay[];
    /**
     * Pay on the ledger that may not have reached the wallet yet: written in
     * the same mutation as the pay-once key, gone once the credit has landed.
     */
    owed?: RestaurantOwed[];
    runsCompleted?: number;
    // ── rewards (§16.4) — R14 and R16 fill these; they ride the record from v1 ──
    quests?: { dayKey: string; progress: Record<string, number>; claimed: string[] };
    milestones?: string[];
    records?: string[];
    cosmetics?: { owned: string[]; awning?: string; cloth?: string; sign?: string };
}

/** One game week's Weekly Shift on this player's save (doc 45 §20.4): their best try, and whether it has paid. */
export interface RestaurantWeekly {
    /** The game week, `2026-W41`. */
    week: string;
    /** The best try's takings, and the dishes served in that same try. */
    takings: number;
    served: number;
    /** This week's shift has paid. Kept here because `paidServices` forgets a key after 50 services. */
    paid: boolean;
}

/** A run's days in Poké: what they earned, and what of it has been paid. */
export interface RestaurantRunPay {
    runId: string;
    /** Game day key of the run's first settled day; the `staleBankDays` rule reads it. */
    since: string;
    /** The settled days' shares, summed, before the survival multiplier. */
    earned: number;
    /** The Poké this run has paid. */
    paid: number;
}

/** One payment on its way to the wallet. `id` is its receipt there (`owedPokeFlag`). */
export interface RestaurantOwed {
    id: string;
    amount: number;
}

/** A run's bank, as saves held it before each day paid as it closed. */
export interface RestaurantBank {
    runId: string;
    days: RestaurantBankDay[];
    /** Game day key the bank was opened on. */
    since: string;
}

/** One banked day of a run: the share the day earned. */
export interface RestaurantBankDay {
    day: number;
    share: number;
}


/** The record as the save stores it: a run's checkpoint is the café's to read. */
export type StoredRestaurantRecord = RestaurantRecordOf<unknown>;
