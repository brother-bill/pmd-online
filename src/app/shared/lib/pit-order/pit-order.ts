import { PIT_ORDER_DAILY, PIT_ORDER_FIXED, parseDayKey, pitDungeonOn, type PitRunOrder } from '@singularity/pmd-contracts';

/**
 * The order a Pit run keeps to its end (doc 106 §5.3): its rule, and the game
 * day it began on. A run on the main quest's order says neither, here, in a
 * parked run and to a party, so everything it writes or sends reads as it did
 * before there was another order.
 */

/** The highest rule number the contracts let a run's record name (`pitRunOrderFields`). */
const PIT_RULE_MAX = 1_000;

/**
 * The order a save row or a teammate's message names, or null when it names
 * none a run can have: a rule that is no whole number, a day that is no date,
 * the order of the day without its day. A rule newer than this build is kept
 * as it came: whether we can lay it is `pitOrderKnown`'s to say.
 */
export function pitRunOrderOf(raw: { readonly pitDay?: unknown; readonly pitRule?: unknown }): PitRunOrder | null {
    const { pitDay, pitRule = PIT_ORDER_FIXED } = raw;
    if (typeof pitRule !== 'number' || !Number.isInteger(pitRule) || pitRule < 0 || pitRule > PIT_RULE_MAX) return null;
    if (pitDay !== undefined && (typeof pitDay !== 'string' || !parseDayKey(pitDay))) return null;
    if (pitRule === PIT_ORDER_FIXED) return {};
    if (pitRule === PIT_ORDER_DAILY && pitDay === undefined) return null;
    return { ...(pitDay === undefined ? {} : { pitDay }), pitRule };
}

/** Can this build lay the floors of a run on `order`? Not on a rule newer than it. */
export function pitOrderKnown(order: PitRunOrder): boolean {
    return pitDungeonOn(order, 1) !== null;
}

/** A run's order as its parked row says it (`PmdRunState.pitOrder`), the main quest's by its rule. */
export interface ParkedPitOrder {
    pitDay?: string;
    pitRule: number;
}

/**
 * What a park writes of the run's order. The main quest's is named too: a row
 * that says nothing was written before the field.
 */
export function pitOrderToPark(order: PitRunOrder): ParkedPitOrder {
    return { ...(order.pitDay === undefined ? {} : { pitDay: order.pitDay }), pitRule: order.pitRule ?? PIT_ORDER_FIXED };
}

/**
 * The order a parked Pit run goes on in: what its row says, from the save on
 * its way in on. A row from before that field has it on its leader's row, and
 * no word there is the main quest's order: the run was parked before there was
 * another. Null for such an older row saved only on its way in, before a team
 * or a floor of it stood (`DungeonScene.pitPartyToSave`): it takes its order as
 * a new run does.
 */
export function parkedPitOrder(row: {
    readonly floorNumber: number;
    readonly pitOrder?: { readonly pitDay?: unknown; readonly pitRule?: unknown };
    readonly pitParty?: readonly { readonly pitDay?: unknown; readonly pitRule?: unknown }[];
}): PitRunOrder | null {
    const own = row.pitOrder && pitRunOrderOf(row.pitOrder);
    if (own) return own;
    const leader = row.pitParty?.[0];
    if (!leader) return row.floorNumber > 1 ? {} : null;
    return pitRunOrderOf(leader) ?? {};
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
