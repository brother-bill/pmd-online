import {
    CAFE_COSMETICS,
    CAFE_COSMETIC_SLOTS,
    MILESTONES,
    MILESTONE_RULES,
    type CafeCosmeticDef,
    type CafeCosmeticSlot,
    type MilestoneDef,
} from '../../config/restaurant-quests.config';
import type { KitchenState } from '../kitchen/kitchen-machine';
import type { PmdRestaurantRecord } from './restaurant-records';

/**
 * Spinda's Café's once-forever rewards and its Poké sink (doc 45 §16.4) —
 * pure, like `restaurant-records.ts`.
 *
 * **Milestones** are tested against a settled day (or a retired run) and
 * this player's record AFTER that settle, so "complete day 10" and "10 runs
 * completed" read the same record the payout just wrote. An earned id goes
 * on `record.milestones` inside the same mutation; its furniture is then
 * granted through `ItemGrantService` under `milestoneGrantId`, which is its
 * own pay-once key. Its accessories are not stored separately: the wardrobe
 * (R16) reads `earnedAccessories(record)`.
 *
 * **Café cosmetics** (awning, tablecloth, sign) are bought with Poké and kept
 * forever. Each slot's first row is its free default, so a new café is
 * already dressed and "owned" never has to list the defaults.
 */

// ─── milestones ───

/** What a milestone check reads about the day (or run end) that triggered it. */
export interface MilestoneFacts {
    /** A run day was settled (any status). */
    inRun: boolean;
    stars: number;
    critic: number;
    /** Days survived in the run so far. */
    survived: number;
    /** Three-star days in this run's ledger so far. */
    threeStarDays: number;
    completed: boolean;
    remix: boolean;
}

export function milestoneFactsOf(state: KitchenState): MilestoneFacts {
    const run = state.run;
    const survived = run ? (run.status === 'lost' ? run.day - 1 : run.status === 'retired' ? run.ledger.length : run.day) : 0;
    return {
        inRun: !!run,
        stars: state.phase === 'ended' ? state.score.stars : 0,
        critic: state.phase === 'ended' ? state.score.tally.critic : 0,
        survived: Math.max(0, survived),
        threeStarDays: run ? run.ledger.filter(row => row.stars >= 3).length : 0,
        completed: run?.status === 'complete',
        remix: !!run?.remix,
    };
}

function earns(id: string, facts: MilestoneFacts, record: PmdRestaurantRecord): boolean {
    switch (id) {
        case 'first_run':
            return facts.inRun;
        case 'first_three_star':
            return facts.stars >= 3;
        case 'survive_5':
            return facts.survived >= MILESTONE_RULES.surviveDay;
        case 'serve_critic':
            return facts.critic > 0;
        case 'three_star_x3':
            return facts.threeStarDays >= MILESTONE_RULES.threeStarDaysInRun;
        case 'complete':
            return facts.completed;
        case 'complete_remix':
            return facts.completed && facts.remix;
        case 'runs_10':
            return (record.runsCompleted ?? 0) >= MILESTONE_RULES.runsCompleted;
        default:
            return false;
    }
}

/**
 * Milestones `facts` earns that `record` does not hold yet, in table order,
 * and the record holding them.
 */
export function awardMilestones(
    record: PmdRestaurantRecord,
    facts: MilestoneFacts,
): { record: PmdRestaurantRecord; earned: MilestoneDef[] } {
    const held = record.milestones ?? [];
    const earned = MILESTONES.filter(m => !held.includes(m.id) && earns(m.id, facts, record));
    if (earned.length === 0) return { record, earned };
    return { record: { ...record, milestones: [...held, ...earned.map(m => m.id)] }, earned };
}

export function getMilestone(id: string): MilestoneDef | undefined {
    return MILESTONES.find(m => m.id === id);
}

/** `ItemGrantService`'s id for one piece of a milestone's furniture. */
export function milestoneGrantId(milestoneId: string, itemId: string): string {
    return `restaurant:milestone:${milestoneId}:${itemId}`;
}

/** Every accessory this player's milestones have earned — what R16's owned set reads. */
export function earnedAccessories(record: PmdRestaurantRecord): string[] {
    const held = record.milestones ?? [];
    return MILESTONES.filter(m => held.includes(m.id)).flatMap(m => [...m.accessories]);
}

// ─── café cosmetics ───

export function getCafeCosmetic(id: string): CafeCosmeticDef | undefined {
    return CAFE_COSMETICS.find(c => c.id === id);
}

/** A slot's rows, default first. */
export function cafeCosmeticsFor(slot: CafeCosmeticSlot): CafeCosmeticDef[] {
    return CAFE_COSMETICS.filter(c => c.slot === slot);
}

export function ownsCafeCosmetic(record: PmdRestaurantRecord, id: string): boolean {
    const def = getCafeCosmetic(id);
    if (!def) return false;
    return def.price === 0 || (record.cosmetics?.owned ?? []).includes(id);
}

/** What the café wears: each slot's chosen row if owned, else its default. */
export type CafeStyle = Record<CafeCosmeticSlot, CafeCosmeticDef>;

export function cafeStyle(record: PmdRestaurantRecord): CafeStyle {
    const chosen = record.cosmetics ?? { owned: [] };
    const pick = (slot: CafeCosmeticSlot, id: string | undefined): CafeCosmeticDef => {
        const def = id ? getCafeCosmetic(id) : undefined;
        return def && def.slot === slot && ownsCafeCosmetic(record, def.id) ? def : cafeCosmeticsFor(slot)[0];
    };
    return {
        awning: pick('awning', chosen.awning),
        cloth: pick('cloth', chosen.cloth),
        sign: pick('sign', chosen.sign),
    };
}

/** The facade's share of the style: awning stripes, sign board and lettering. */
export function cafeFacadeStyle(record: PmdRestaurantRecord): {
    awning: readonly [number, number];
    sign: readonly [number, number];
} {
    const style = cafeStyle(record);
    return { awning: style.awning.colours, sign: style.sign.colours };
}

export type CafeCosmeticRefusal = 'unknown' | 'owned' | 'not-owned';

/**
 * Add a bought cosmetic to the owned set and wear it. Pure: the caller took
 * the Poké first (`SaveService.spendMoney` is the affordability check).
 */
export function addCafeCosmetic(
    record: PmdRestaurantRecord,
    id: string,
): PmdRestaurantRecord | CafeCosmeticRefusal {
    const def = getCafeCosmetic(id);
    if (!def) return 'unknown';
    if (ownsCafeCosmetic(record, id)) return 'owned';
    const cosmetics = record.cosmetics ?? { owned: [] };
    return { ...record, cosmetics: { ...cosmetics, owned: [...cosmetics.owned, id], [def.slot]: id } };
}

/** Wear an owned cosmetic in its slot. */
export function wearCafeCosmetic(
    record: PmdRestaurantRecord,
    id: string,
): PmdRestaurantRecord | CafeCosmeticRefusal {
    const def = getCafeCosmetic(id);
    if (!def) return 'unknown';
    if (!ownsCafeCosmetic(record, id)) return 'not-owned';
    const cosmetics = record.cosmetics ?? { owned: [] };
    return { ...record, cosmetics: { ...cosmetics, [def.slot]: id } };
}

// ─── reading a stored record's reward fields ───

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const stringList = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/**
 * The reward fields of a stored record, read defensively — `townRecords` is
 * `z.unknown()`, so a broken client's `quests` must read as no board rather
 * than crash the café. Absent stays absent.
 */
export function sanitizeRewardFields(raw: Record<string, unknown>): Partial<PmdRestaurantRecord> {
    const out: Partial<PmdRestaurantRecord> = {};
    const quests = raw['quests'];
    if (isObject(quests) && typeof quests['dayKey'] === 'string') {
        const progress: Record<string, number> = {};
        if (isObject(quests['progress'])) {
            for (const [id, n] of Object.entries(quests['progress'])) {
                if (typeof n === 'number' && Number.isFinite(n) && n >= 0) progress[id] = Math.floor(n);
            }
        }
        out.quests = { dayKey: quests['dayKey'], progress, claimed: stringList(quests['claimed']) };
    }
    if (raw['milestones'] !== undefined) out.milestones = stringList(raw['milestones']);
    if (raw['records'] !== undefined) out.records = stringList(raw['records']);
    const cosmetics = raw['cosmetics'];
    if (isObject(cosmetics)) {
        const clean: NonNullable<PmdRestaurantRecord['cosmetics']> = { owned: stringList(cosmetics['owned']) };
        for (const slot of CAFE_COSMETIC_SLOTS) {
            if (typeof cosmetics[slot] === 'string') clean[slot] = cosmetics[slot];
        }
        out.cosmetics = clean;
    }
    return out;
}
