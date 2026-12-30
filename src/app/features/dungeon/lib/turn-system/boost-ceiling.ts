import { getItemDef } from '../../../../shared/config/item-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { boostLimit, heldToMaxHp, ownStat } from '../../../../shared/lib/permanent-boosts/boost-limits';
import type { EntityStats } from './entity-types';
import { BRICK_TOUGH_MAX_HP, STAT_TRADE_DOWN, STAT_TRADE_UP } from './iq-skills';

/**
 * The most a teammate's body can have, from what this game knows of it
 * (owner, 2026-12-29). Presence and a combat sheet carry finished numbers,
 * worked out by the teammate's own game, and a game from before the limit
 * still counts every vitamin. Each number is held here to its species' own at
 * its level, the most permanent boost the species takes, and what its held
 * item, its IQ skills and the party's bag give: a body inside the limit is
 * never lowered.
 */

const COMBAT_STATS = ['atk', 'def', 'spAtk', 'spDef'] as const;
type CombatStat = (typeof COMBAT_STATS)[number];
type CombatBonuses = NonNullable<EntityStats['combatBonuses']>;

/** Whose body it is. */
export interface TeammateBody {
    /** The Pokémon's own species: the limit is this one's. */
    species: string;
    /** The species its numbers come from: its Mega's or its forme's, or its own. */
    standsAs: string;
    heldItem: string | null;
    stats: EntityStats;
}

/** What the held item and the party's bag give a stat, at most. */
function carried(body: TeammateBody, stat: CombatStat): number {
    const held = getItemDef(body.heldItem ?? '')?.held?.[stat] ?? 0;
    return Math.max(0, held) + Math.max(0, body.stats.exclusiveGrant?.[stat] ?? 0);
}

/** What Aggressor and Defender multiply a stat by. Skills nobody has told us are taken as the raise. */
function trade(body: TeammateBody, stat: CombatStat): number {
    const skills = body.stats.iqSkills;
    if (!skills) return STAT_TRADE_UP;
    const [raises, lowers] = stat === 'atk' || stat === 'spAtk' ? ['Aggressor', 'Defender'] : ['Defender', 'Aggressor'];
    return (skills.includes(raises) ? STAT_TRADE_UP : 1) * (skills.includes(lowers) ? STAT_TRADE_DOWN : 1);
}

/** Flat bonuses as sent, each at most what the limit, the held item and the bag give. */
export function boundedBonuses(body: TeammateBody, bonuses: CombatBonuses): CombatBonuses {
    const bounded: CombatBonuses = {};
    for (const stat of COMBAT_STATS) {
        const sent = bonuses[stat];
        if (sent !== undefined) bounded[stat] = Math.min(sent, boostLimit(body.species, stat) + carried(body, stat));
    }
    return bounded;
}

/** Hold a teammate's numbers, in place, to the most a body like it can have. */
export function boundTeammateStats(body: TeammateBody): void {
    const { stats, species, standsAs } = body;
    for (const stat of COMBAT_STATS) {
        const own = ownStat(standsAs, stat, stats.level);
        if (own === null) return;
        const limit = boostLimit(species, stat);
        const scale = trade(body, stat);
        // What was drunk before the run is traded with the rest; what is
        // drunk in it is added after, whole.
        const most = Math.max(Math.round((own + limit) * scale), Math.round(own * scale) + limit);
        stats[stat] = Math.min(stats[stat], most + carried(body, stat));
    }
    const ownHp = ownStat(standsAs, 'maxHp', stats.level) ?? BALANCE.boostLimits.maxHp;
    const bagHp = Math.max(0, stats.exclusiveGrant?.maxHp ?? 0);
    stats.maxHp = Math.min(stats.maxHp, ownHp + boostLimit(species, 'maxHp') + BRICK_TOUGH_MAX_HP + bagHp);
    heldToMaxHp(stats);
}
