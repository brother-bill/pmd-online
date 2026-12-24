import { BALANCE } from '../../../../shared/config/balance.config';
import { QUEST_POOL, type QuestDef } from '../../config/restaurant-quests.config';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import { runDay } from '../../lib/kitchen/kitchen-run';
import type { PmdRestaurantRecord } from '../../lib/economy/restaurant-records';
import { questRows, questTypeFor } from '../../lib/economy/restaurant-quests';
import { getMilestone } from '../../lib/economy/restaurant-rewards';

/**
 * What the run summary shows (doc 45 §16.5) — derived from the run's final
 * state, what the records service actually paid, and this session's notes,
 * so the dialog never recomputes a number.
 */

export interface RestaurantSummaryDay {
    day: number;
    titleKey: string;
    /** Stars earned, or null for a day the run never reached. */
    stars: number | null;
    /** The day that ended the run. */
    lost: boolean;
}

export interface RestaurantSummaryQuest {
    id: string;
    params: Record<string, string | number>;
    claimed: boolean;
}

export interface RestaurantSummaryMilestone {
    id: string;
    furniture: { itemId: string; qty: number }[];
    accessories: string[];
}

export interface RestaurantSummaryPay {
    /** Everything the run paid, day by day. 0 when its pay was settled before (a reload). */
    total: number;
    /** The run's shares: `total` is more only by the bonus for finishing day 10. */
    earned: number;
    /** Poké of it the save could not take yet: it lands on the next walk in. */
    late?: number;
    newBestRun: boolean;
}

export interface RestaurantSummaryData {
    status: 'lost' | 'complete' | 'retired';
    remix: boolean;
    /** One tile per day of the run's length, played or not. */
    days: RestaurantSummaryDay[];
    survived: number;
    takings: number;
    /** `×1.4`, or null when no day was settled in this session. */
    bestCombo: string | null;
    pay: RestaurantSummaryPay;
    /** Quests the run's days completed. */
    quests: RestaurantSummaryQuest[];
    milestones: RestaurantSummaryMilestone[];
}

// ─── the R14 key families: built here as template literals, and checked
// against the config's ids by validate-story-keys.ts ───

export const questKey = (id: string): string => `story.restaurant.quest.${id}`;
export const milestoneKey = (id: string): string => `story.restaurant.reward.${id}`;
export const accessoryKey = (id: string): string => `story.restaurant.reward.accessory.${id}`;
export const cosmeticKey = (id: string): string => `story.restaurant.cosmetic.${id}`;
export const slotKey = (slot: string): string => `story.restaurant.cosmetic.slot.${slot}`;

/** A quest's wording params: its target, and the day's type for the type quest. */
export function questParams(def: QuestDef, dayKey: string): Record<string, string | number> {
    return { n: def.measure === 'combo' ? `×${def.target / 10}` : def.target, type: questTypeFor(dayKey) };
}

export function formatCombo(tenths: number): string {
    const combo = Math.max(10, tenths);
    return `×${Math.floor(combo / 10)}.${combo % 10}`;
}

export function runSummaryOf(
    state: KitchenState,
    pay: RestaurantSummaryPay,
    notes: { bestCombo: number; milestones: readonly string[]; questsDone: readonly string[] },
    record: PmdRestaurantRecord,
    dayKey: string,
): RestaurantSummaryData | null {
    const run = state.run;
    if (!run || run.status === 'on') return null;
    const status = run.status;
    const played = new Map(run.ledger.map(row => [row.day, row]));
    const lostDay = status === 'lost' ? run.day : -1;
    const days: RestaurantSummaryDay[] = [];
    for (let day = 1; day <= BALANCE.restaurant.run.days; day++) {
        const row = played.get(day);
        days.push({
            day,
            titleKey: runDay({ ...run, day }).titleKey,
            stars: row ? row.stars : null,
            lost: day === lostDay,
        });
    }
    const survived = status === 'lost' ? run.day - 1 : status === 'retired' ? run.ledger.length : run.day;
    const board = questRows(record, dayKey);
    const quests = [...new Set(notes.questsDone)].flatMap(id => {
        const def = QUEST_POOL.find(q => q.id === id);
        if (!def) return [];
        return [{ id, params: questParams(def, dayKey), claimed: board.some(r => r.def.id === id && r.claimed) }];
    });
    const milestones = [...new Set(notes.milestones)].flatMap(id => {
        const def = getMilestone(id);
        return def
            ? [{ id, furniture: def.furniture.map(f => ({ ...f })), accessories: [...def.accessories] }]
            : [];
    });
    return {
        status,
        remix: run.remix,
        days,
        survived: Math.max(0, survived),
        takings: run.ledger.reduce((sum, row) => sum + row.takings, 0),
        bestCombo: notes.bestCombo > 0 ? formatCombo(notes.bestCombo) : null,
        pay,
        quests,
        milestones,
    };
}
