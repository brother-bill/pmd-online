/**
 * Spinda's Café — daily quests, milestones and café cosmetics (doc 45 §16.4).
 *
 * Data only. The rules that read it — which three quests a game day draws,
 * how a finished day moves their progress, which milestones a day or a run
 * earns, what the shop sells — are in `features/restaurant/lib/economy/restaurant-quests.ts`
 * and `restaurant-rewards.ts`, pure and colocated with their specs.
 *
 * Every id a reward names already exists: items in `item-registry.ts`,
 * furniture in `furniture-registry.ts` (a `placeholder` row is a first-class
 * state there and upgrades itself when its art lands), radio records in
 * `music-registry.ts`. The accessories are R16's (§16.7) and are only NAMED
 * here — a milestone's earned accessories are derivable from the milestone
 * list on the record, so they are "queued" until the wardrobe's owned set
 * reads them, with nothing extra stored.
 */

// ─── daily quests ───

/**
 * What a quest counts. Each is read off a settled day's replicated final
 * state (`ScoreState` and its `tally`, the run's ledger) by every client for
 * its own save — so a party shares its goals and nobody's count depends on
 * anyone else's client.
 */
export type QuestMeasure =
    /** Customers of the day's quest type fed. */
    | 'typeServed'
    /** Days that served someone and burnt nothing. */
    | 'cleanDay'
    /** The most days survived in one run (a MAX, not a sum). */
    | 'runDays'
    /** Critics served (§14 day 4). */
    | 'critic'
    /** Three-star days. */
    | 'threeStar'
    /** Chopped ingredients that went out on a served dish. */
    | 'chopped'
    /** Juice-press dishes served. */
    | 'drinks'
    /** The best combo reached, in tenths (a MAX: 15 = ×1.5). */
    | 'combo'
    /** Dirty plates picked up off tables. */
    | 'bussed'
    /** Second courses served (§14 day 5). */
    | 'courses';

/** Measures whose progress is the best single day, not a running total. */
export const QUEST_MAX_MEASURES: ReadonlySet<QuestMeasure> = new Set<QuestMeasure>(['runDays', 'combo']);

export type QuestReward =
    | { kind: 'poke'; amount: number }
    | { kind: 'item'; itemId: string; qty: number }
    /** Furniture for the player's home — an item, one piece each. */
    | { kind: 'furniture'; itemId: string }
    /** A gummi of the day's quest type. */
    | { kind: 'gummi' }
    /** The next radio record (§16.1) the player does not own yet. */
    | { kind: 'record' };

export interface QuestDef {
    id: string;
    measure: QuestMeasure;
    /** Progress that completes it. */
    target: number;
    reward: QuestReward;
}

/**
 * The pool (§16.4's first ten). Wording is `story.restaurant.quest.<id>`,
 * with `{{n}}` the target (and `{{type}}` the day's type).
 */
export const QUEST_POOL: readonly QuestDef[] = [
    { id: 'serve_type', measure: 'typeServed', target: 5, reward: { kind: 'gummi' } },
    { id: 'clean_day', measure: 'cleanDay', target: 1, reward: { kind: 'item', itemId: 'sitrus_berry', qty: 2 } },
    { id: 'survive_3', measure: 'runDays', target: 3, reward: { kind: 'poke', amount: 150 } },
    { id: 'serve_critic', measure: 'critic', target: 1, reward: { kind: 'record' } },
    { id: 'three_star', measure: 'threeStar', target: 1, reward: { kind: 'item', itemId: 'big_apple', qty: 1 } },
    { id: 'chop_40', measure: 'chopped', target: 40, reward: { kind: 'item', itemId: 'apple_red', qty: 3 } },
    { id: 'drinks_8', measure: 'drinks', target: 8, reward: { kind: 'item', itemId: 'dream_juice', qty: 1 } },
    { id: 'combo_15', measure: 'combo', target: 15, reward: { kind: 'poke', amount: 100 } },
    { id: 'bus_20', measure: 'bussed', target: 20, reward: { kind: 'furniture', itemId: 'berry_basket_red' } },
    { id: 'courses_5', measure: 'courses', target: 5, reward: { kind: 'furniture', itemId: 'stump_chair_indoors' } },
];

export const RESTAURANT_QUESTS = {
    /** Quests a game day draws from the pool. */
    perDay: 3,
    /**
     * A `record` quest when the player already owns every record pays this
     * instead — a quest is never a dead claim.
     */
    recordFallbackPoke: 100,
} as const;

// ─── milestones (once per player, forever) ───

export interface MilestoneDef {
    id: string;
    /** Furniture for the player's home, granted once through `ItemGrantService`. */
    furniture: readonly { itemId: string; qty: number }[];
    /** R16's accessories (§16.7): earned, and read off `milestones` by the wardrobe. */
    accessories: readonly string[];
}

/** §16.4's table, in the order the records board lists them. Wording: `story.restaurant.reward.<id>`. */
export const MILESTONES: readonly MilestoneDef[] = [
    { id: 'first_run', furniture: [], accessories: ['chef-toque'] },
    { id: 'first_three_star', furniture: [{ itemId: 'flowerpot_pink', qty: 1 }], accessories: [] },
    { id: 'survive_5', furniture: [{ itemId: 'teaset', qty: 1 }], accessories: ['bow-tie'] },
    { id: 'serve_critic', furniture: [], accessories: ['critic-beret'] },
    { id: 'three_star_x3', furniture: [{ itemId: 'lantern_paper', qty: 1 }], accessories: ['party-hat'] },
    { id: 'complete', furniture: [{ itemId: 'trophy_shelf', qty: 1 }], accessories: ['golden-toque'] },
    { id: 'complete_remix', furniture: [{ itemId: 'bell', qty: 1 }], accessories: ['top-hat'] },
    { id: 'runs_10', furniture: [{ itemId: 'stump_table_indoors', qty: 2 }], accessories: [] },
];

/** Thresholds the milestones test — tuning, so it lives with the table. */
export const MILESTONE_RULES = {
    /** `survive_5`: the day a run must survive. */
    surviveDay: 5,
    /** `three_star_x3`: three-star days in ONE run. */
    threeStarDaysInRun: 3,
    /** `runs_10`: runs completed, all time. */
    runsCompleted: 10,
} as const;

// ─── café cosmetics (the Poké sink D4 moves here) ───

export type CafeCosmeticSlot = 'awning' | 'cloth' | 'sign';

/**
 * Colours only: every cosmetic is a palette choice on a primitive the facade
 * (§5.2) or the room already draws, so none of them needs art or placement.
 */
export interface CafeCosmeticDef {
    id: string;
    slot: CafeCosmeticSlot;
    /** Poké. 0 = the slot's default, owned from the start. */
    price: number;
    /** Awning: the two stripe colours. Cloth: cloth + pattern colour. Sign: board + lettering. */
    colours: readonly [number, number];
    /** Cloth only: how the second colour is laid on. */
    pattern?: 'plain' | 'check' | 'berry';
}

/** Wording: `story.restaurant.cosmetic.<id>`. The first row of each slot is its default. */
export const CAFE_COSMETICS: readonly CafeCosmeticDef[] = [
    { id: 'awning_cream_red', slot: 'awning', price: 0, colours: [0xc8423a, 0xf6ead0] },
    { id: 'awning_mint', slot: 'awning', price: 1500, colours: [0x5fb89a, 0xf6ead0] },
    { id: 'awning_navy', slot: 'awning', price: 1500, colours: [0x2f3f6b, 0xf6ead0] },
    { id: 'cloth_none', slot: 'cloth', price: 0, colours: [0x8d6e4a, 0x53381f] },
    { id: 'cloth_plain', slot: 'cloth', price: 800, colours: [0xf4efe2, 0xd8cfb8], pattern: 'plain' },
    { id: 'cloth_check', slot: 'cloth', price: 800, colours: [0xf4efe2, 0xc8423a], pattern: 'check' },
    { id: 'cloth_berry', slot: 'cloth', price: 800, colours: [0xf7e6ef, 0x4a6fc8], pattern: 'berry' },
    { id: 'sign_painted', slot: 'sign', price: 0, colours: [0x5a3521, 0xfff3d6] },
    { id: 'sign_chalk', slot: 'sign', price: 1200, colours: [0x2f3b33, 0xf2f2e8] },
];

export const CAFE_COSMETIC_SLOTS: readonly CafeCosmeticSlot[] = ['awning', 'cloth', 'sign'];
