import type { TypeName } from '@pkmn/data';
import { hashString } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { RESTAURANT_RECORD_TRACKS } from '../../../../shared/config/music-registry';
import { getDish, isCookedStep } from '../../../../shared/config/cafe/recipes.config';
import type { DishDef } from '../../../../shared/config/cafe/recipes.config';
import {
    QUEST_MAX_MEASURES,
    QUEST_POOL,
    RESTAURANT_QUESTS,
    type QuestDef,
    type QuestMeasure,
} from '../../config/restaurant-quests.config';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import type { KitchenState } from '../kitchen/kitchen-machine';
import { restaurantRecordForDay } from './restaurant-records';
import type { PmdRestaurantRecord } from './restaurant-records';

/**
 * Spinda's daily quests (doc 45 §16.4) — pure, like `restaurant-records.ts`.
 *
 * **The same three for everybody.** A game day key (`ServerClock.gameDay()`)
 * hashed with `hashString` picks three quests from the pool and the day's
 * customer type, the daily special's mechanism (`daily-special.ts`) with its
 * own salt — so a party shares its goals, offline, with no server.
 *
 * **Counted from what every client already has.** Each settled day's
 * replicated final state is reduced to `QuestDayFacts` and added to this
 * player's board; nobody's count depends on a peer. A board belongs to ONE
 * game day: the first settle or read on a new day starts it empty.
 *
 * **Claimed once per day key.** A claim writes the quest id to `claimed` in
 * the same pure step that resolves the reward; the grant id
 * (`restaurant:quest:<dayKey>:<questId>`) is `ItemGrantService`'s own
 * idempotence key, so a reload between the two can re-offer the item but
 * never pay it twice.
 */

/** A finished day, reduced to what quests count. */
export interface QuestDayFacts {
    /** Customers fed, by species. */
    species: Record<string, number>;
    served: number;
    burnt: number;
    stars: number;
    critic: number;
    chopped: number;
    drinks: number;
    /** Best combo, tenths. */
    bestCombo: number;
    bussed: number;
    courses: number;
    /** Days survived in the run so far (0 outside a run, or a lost day 1). */
    runDays: number;
}

/** Chopped ingredients one plate of `dish` carries — on the plate, or cooked into a vessel. */
function choppedIn(dish: DishDef): number {
    let n = 0;
    for (const component of dish.components) {
        const steps = isCookedStep(component) ? component.of : [component];
        for (const step of steps) if (step.via.includes('chop')) n += 1;
    }
    return n;
}

/** The facts of the day `state` just closed (`phase === 'ended'`). */
export function questDayFacts(state: KitchenState): QuestDayFacts {
    const score = state.score;
    let chopped = 0;
    let drinks = 0;
    for (const [id, count] of Object.entries(score.perDish)) {
        const dish = getDish(id);
        if (!dish || count <= 0) continue;
        chopped += choppedIn(dish) * count;
        if (dish.served === 'bottle') drinks += count;
    }
    const run = state.run;
    const runDays = run ? (run.status === 'lost' ? run.day - 1 : run.day) : 0;
    return {
        species: { ...score.tally.species },
        served: score.served,
        burnt: score.burnt,
        stars: score.stars,
        critic: score.tally.critic,
        chopped,
        drinks,
        bestCombo: score.bestCombo,
        bussed: score.tally.bussed,
        courses: score.tally.courses,
        runDays: Math.max(0, runDays),
    };
}

// ─── the day's board ───

let questTypesCache: readonly TypeName[] | null = null;

/**
 * The types a "serve N of type X" quest may name: the town regulars' types,
 * because the regulars come to every service (§2.6) — a type nobody who
 * walks in has would make a quest nobody can finish. Sorted, so the pick
 * does not depend on the data's own order.
 */
export function questTypes(): readonly TypeName[] {
    if (questTypesCache) return questTypesCache;
    const types = new Set<TypeName>();
    for (const species of BALANCE.restaurant.townRegulars) {
        for (const type of getPMDSpecies(species)?.types ?? []) types.add(type);
    }
    questTypesCache = [...types].sort();
    return questTypesCache;
}

/** The customer type a game day's type quest names ('Normal' if the data is missing). */
export function questTypeFor(dayKey: string): TypeName {
    const types = questTypes();
    return types.length > 0 ? types[hashString(`restaurant-quest-type:${dayKey}`) % types.length] : 'Normal';
}

/** The day's quests: `perDay` distinct rows of the pool, by the game day key. */
export function dailyQuests(dayKey: string, pool: readonly QuestDef[] = QUEST_POOL): QuestDef[] {
    const left = [...pool];
    const picked: QuestDef[] = [];
    for (let i = 0; i < RESTAURANT_QUESTS.perDay && left.length > 0; i++) {
        const at = hashString(`restaurant-quest:${dayKey}:${i}`) % left.length;
        picked.push(left.splice(at, 1)[0]);
    }
    return picked;
}

/** What one day's facts add to (or, for a MAX measure, reach on) a measure. */
export function measureOf(measure: QuestMeasure, facts: QuestDayFacts, type: TypeName): number {
    switch (measure) {
        case 'typeServed': {
            let n = 0;
            for (const [species, count] of Object.entries(facts.species)) {
                if (getPMDSpecies(species)?.types.includes(type)) n += count;
            }
            return n;
        }
        case 'cleanDay':
            return facts.served > 0 && facts.burnt === 0 ? 1 : 0;
        case 'runDays':
            return facts.runDays;
        case 'critic':
            return facts.critic;
        case 'threeStar':
            return facts.stars >= 3 ? 1 : 0;
        case 'chopped':
            return facts.chopped;
        case 'drinks':
            return facts.drinks;
        case 'combo':
            return facts.bestCombo;
        case 'bussed':
            return facts.bussed;
        case 'courses':
            return facts.courses;
    }
}

export type QuestBoard = NonNullable<PmdRestaurantRecord['quests']>;

/** This player's board for `dayKey` — the stored one, or an empty one on a new day. */
export function questBoardFor(record: PmdRestaurantRecord, dayKey: string): QuestBoard {
    const stored = record.quests;
    if (!stored || stored.dayKey !== dayKey) return { dayKey, progress: {}, claimed: [] };
    return stored;
}

/**
 * A settled day's facts added to the day's board. Only the day's quests
 * move; a MAX measure keeps its best. Returns the record and the quests this
 * day COMPLETED (for the results and the summary to say so).
 */
export function recordQuestDay(
    record: PmdRestaurantRecord,
    facts: QuestDayFacts,
    dayKey: string,
): { record: PmdRestaurantRecord; completed: string[] } {
    const board = questBoardFor(record, dayKey);
    const type = questTypeFor(dayKey);
    const progress = { ...board.progress };
    const completed: string[] = [];
    for (const quest of dailyQuests(dayKey)) {
        const was = progress[quest.id] ?? 0;
        const add = measureOf(quest.measure, facts, type);
        const now = QUEST_MAX_MEASURES.has(quest.measure) ? Math.max(was, add) : was + add;
        progress[quest.id] = now;
        if (was < quest.target && now >= quest.target) completed.push(quest.id);
    }
    return { record: { ...record, quests: { ...board, progress } }, completed };
}

/** One row of the board, as the dialog shows it. */
export interface QuestRow {
    def: QuestDef;
    progress: number;
    done: boolean;
    claimed: boolean;
}

export function questRows(record: PmdRestaurantRecord, dayKey: string): QuestRow[] {
    const board = questBoardFor(record, dayKey);
    return dailyQuests(dayKey).map(def => {
        const progress = Math.min(def.target, board.progress[def.id] ?? 0);
        return {
            def,
            progress,
            done: progress >= def.target,
            claimed: board.claimed.includes(def.id),
        };
    });
}

// ─── claiming ───

/** A quest's reward, resolved against the day and the player's save. */
export type ResolvedQuestReward =
    | { kind: 'poke'; amount: number }
    | { kind: 'item'; itemId: string; qty: number }
    | { kind: 'record'; track: string };

/** `ItemGrantService`'s id for a quest's item — its own pay-once key. */
export function questGrantId(dayKey: string, questId: string): string {
    return `restaurant:quest:${dayKey}:${questId}`;
}

/** The next radio record this player lacks, in the registry's order, or null. */
export function nextRecordTrack(record: PmdRestaurantRecord): string | null {
    const owned = record.records ?? [];
    return RESTAURANT_RECORD_TRACKS.find(track => !owned.includes(track)) ?? null;
}

export function resolveQuestReward(
    def: QuestDef,
    record: PmdRestaurantRecord,
    dayKey: string,
): ResolvedQuestReward {
    const reward = def.reward;
    switch (reward.kind) {
        case 'poke':
            return { kind: 'poke', amount: reward.amount };
        case 'item':
            return { kind: 'item', itemId: reward.itemId, qty: reward.qty };
        case 'furniture':
            return { kind: 'item', itemId: reward.itemId, qty: 1 };
        case 'gummi':
            return { kind: 'item', itemId: `${questTypeFor(dayKey).toLowerCase()}_gummi`, qty: 1 };
        case 'record': {
            const track = nextRecordTrack(record);
            return track
                ? { kind: 'record', track }
                : { kind: 'poke', amount: RESTAURANT_QUESTS.recordFallbackPoke };
        }
    }
}

/**
 * Café Poké under D5's budget (§16.4: quest Poké counts against it) — in
 * full up to `fullPayPokePerDay`, at `softCapPayMult` above.
 */
export function budgetedPoke(amount: number, pokeToday: number): number {
    const r = BALANCE.restaurant;
    const full = Math.max(0, Math.min(amount, r.run.fullPayPokePerDay - pokeToday));
    return Math.round(full + (amount - full) * r.softCapPayMult);
}

export type QuestClaimRefusal = 'unknown' | 'not-done' | 'claimed';

export interface QuestClaim {
    record: PmdRestaurantRecord;
    reward: ResolvedQuestReward;
    /** Poké actually paid (a `poke` reward after the budget), else 0. */
    paid: number;
}

/**
 * Claim one of the day's quests: refused unless it is today's, complete and
 * unclaimed. The claim, a record reward and quest Poké's share of the
 * budget land in the returned record together — the caller credits the Poké
 * and delivers an item AFTER writing it.
 */
export function claimQuest(
    current: PmdRestaurantRecord,
    questId: string,
    dayKey: string,
): QuestClaim | QuestClaimRefusal {
    const row = questRows(current, dayKey).find(r => r.def.id === questId);
    if (!row) return 'unknown';
    if (row.claimed) return 'claimed';
    if (!row.done) return 'not-done';
    const board = questBoardFor(current, dayKey);
    let record: PmdRestaurantRecord = {
        ...current,
        quests: { ...board, claimed: [...board.claimed, questId] },
    };
    const reward = resolveQuestReward(row.def, current, dayKey);
    let paid = 0;
    if (reward.kind === 'poke') {
        // The board and the budget are on the one game day (#1453), so the
        // budget rolls over (or heals) to the board's own key.
        record = restaurantRecordForDay(record, dayKey);
        const today = record.pokeToday ?? 0;
        paid = budgetedPoke(reward.amount, today);
        record = { ...record, pokeToday: today + paid };
    } else if (reward.kind === 'record') {
        record = { ...record, records: [...(record.records ?? []), reward.track] };
    }
    return { record, reward, paid };
}
