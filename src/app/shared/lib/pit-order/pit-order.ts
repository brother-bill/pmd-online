import { PIT_ORDER_DAILY, PIT_ORDER_FIXED, parseDayKey, pitDungeonOn, type PitRunOrder } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';

/**
 * The order a Pit run keeps to its end (doc 106 §5.3): its rule, and the game
 * day it began on. A run on the main quest's order says neither, here, in a
 * parked run and to a party, so everything it writes or sends reads as it did
 * before there was another order.
 */

/** The highest rule number the contracts let a run's record name (`pitRunOrderFields`). */
const PIT_RULE_MAX = 1_000;

/**
 * What a Pit run keeps to its end: its order, and how strong its floors are.
 * Its party and its parked row say all of it. The server hears of the order
 * alone (`DungeonRunService.pitOrder`): it judges nothing by the strength.
 */
export interface PitRunRules extends PitRunOrder {
    /**
     * Which strengths its floors have (`pitFloorStrengths`), counted from 1 as
     * they were released. Absent: the first, as every run in the order of a
     * day had before there were others.
     */
    pitStrength?: number;
}

/** The strengths a run that sets out now has. */
export const PIT_STRENGTH = BALANCE.pitOrder.pastFloorStrengths.length + 1;

/** A row of a strength table: what an average wild Pokémon of `floor` has in base stats and is worth in base EXP. */
interface FloorStrengthRow {
    readonly floor: number;
    readonly wild: number;
    readonly exp: number;
}

/** The strength table a run on `rules` has. */
export function pitFloorStrengths({ pitStrength = 1 }: PitRunRules): readonly FloorStrengthRow[] {
    const past: readonly (readonly FloorStrengthRow[])[] = BALANCE.pitOrder.pastFloorStrengths;
    return past[pitStrength - 1] ?? BALANCE.pitOrder.floorStrength;
}

/**
 * The floors between which the wild Pokémon of a run on `rules` get stronger
 * than the first strengths had them, or null on a run that has the first.
 * From the last of them down they stay as they are.
 */
export function pitDeepClimb(rules: PitRunRules): { readonly from: number; readonly to: number } | null {
    const [rows, first] = [pitFloorStrengths(rules), pitFloorStrengths({})];
    const parts = rows.findIndex((row, i) => row.wild !== first[i]?.wild);
    return parts < 1 ? null : { from: rows[parts - 1].floor, to: rows[rows.length - 1].floor };
}

/**
 * The order a save row or a teammate's message names, or null when it names
 * none a run can have: a rule that is no whole number, a day that is no date,
 * the order of the day without its day, a strength that is no whole number. A
 * rule or a strength newer than this build is kept as it came: whether we can
 * lay it is `pitOrderKnown`'s to say.
 */
export function pitRunOrderOf(raw: { readonly pitDay?: unknown; readonly pitRule?: unknown; readonly pitStrength?: unknown }): PitRunRules | null {
    const { pitDay, pitRule = PIT_ORDER_FIXED, pitStrength } = raw;
    if (typeof pitRule !== 'number' || !Number.isInteger(pitRule) || pitRule < 0 || pitRule > PIT_RULE_MAX) return null;
    if (pitDay !== undefined && (typeof pitDay !== 'string' || !parseDayKey(pitDay))) return null;
    if (pitStrength !== undefined && (typeof pitStrength !== 'number' || !Number.isInteger(pitStrength) || pitStrength < 1 || pitStrength > PIT_RULE_MAX)) return null;
    if (pitRule === PIT_ORDER_FIXED) return {};
    if (pitRule === PIT_ORDER_DAILY && pitDay === undefined) return null;
    return { ...(pitDay === undefined ? {} : { pitDay }), pitRule, ...(pitStrength === undefined ? {} : { pitStrength }) };
}

/** Can this build lay the floors of a run on `rules`? Not on a rule or a strength newer than it. */
export function pitOrderKnown(rules: PitRunRules): boolean {
    return pitDungeonOn(rules, 1) !== null && (rules.pitStrength ?? 1) <= PIT_STRENGTH;
}

/** A run's rules as its parked row says them (`PmdRunState.pitOrder`), the main quest's order by its rule. */
export interface ParkedPitOrder {
    pitDay?: string;
    pitRule: number;
    pitStrength?: number;
}

/**
 * What a park writes of the run's order. The main quest's is named too: a row
 * that says nothing was written before the field.
 */
export function pitOrderToPark({ pitDay, pitRule = PIT_ORDER_FIXED, pitStrength }: PitRunRules): ParkedPitOrder {
    return { ...(pitDay === undefined ? {} : { pitDay }), pitRule, ...(pitStrength === undefined ? {} : { pitStrength }) };
}

/**
 * The order a parked Pit run goes on in: what its row says, from the save on
 * its way in on. A row from before that field has it on its leader's row. No
 * word in either is the main quest's order, also with no team yet (a run saved
 * only on its way in): the run began before there was another.
 */
export function parkedPitOrder(row: {
    readonly pitOrder?: { readonly pitDay?: unknown; readonly pitRule?: unknown; readonly pitStrength?: unknown };
    readonly pitParty?: readonly { readonly pitDay?: unknown; readonly pitRule?: unknown }[];
}): PitRunRules {
    const own = row.pitOrder && pitRunOrderOf(row.pitOrder);
    if (own) return own;
    return pitRunOrderOf(row.pitParty?.[0] ?? {}) ?? {};
}

/** The team a Pit run is parked with, its leader's row naming the run's order and no other: where a game from before `PmdRunState.pitOrder` reads it. */
export function withPitOrder<T extends PitRunOrder>(team: readonly T[], order: PitRunOrder): T[] {
    return team.map((member, place) => {
        if (place > 0) return member;
        const row = { ...member, ...order };
        if (order.pitDay === undefined) delete row.pitDay;
        if (order.pitRule === undefined) delete row.pitRule;
        return row;
    });
}
