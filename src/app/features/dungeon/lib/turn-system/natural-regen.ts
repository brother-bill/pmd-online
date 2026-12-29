import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * How fast the team heals by itself as turns go by (owner 2026-12-29,
 * docs/audit/walking-heal-built.md): the larger of 1 HP every
 * `naturalRegenEveryTurns` turns and max HP x `naturalRegenShare` a turn.
 *
 * One rule, read by the turn engine, the Status panel, the wiki and the run
 * simulators. Pure and without a draw: the same turns heal the same HP on
 * every client.
 */

/**
 * What a damaging weather does to the healing of whoever it hurts. Whoever it
 * spares (a type, an ability, an item: `weatherChipImmune`) heals as on a
 * clear floor under both.
 *
 *  - `slow`: the flat 1 HP every `naturalRegenEveryTurns` turns, boosts
 *    included, just over the weather's own `damagingWeatherTickEvery`
 *    ("you should just barely out-regen it", #5509).
 *  - `none`: nothing, as in the newer games. A Wish still heals.
 */
export type StormHealing = 'slow' | 'none';

export interface NaturalRegenRule {
    /** Share of max HP a turn. 0: the flat rate alone. */
    readonly share: number;
    readonly storm: StormHealing;
}

/** The flat rate alone, storms included: an engine nothing told its rule, which is what the combat goldens replay. */
export const FLAT_REGEN: NaturalRegenRule = { share: 0, storm: 'slow' };

/** Every run's rule (owner 2026-12-29). */
export const NATURAL_REGEN: NaturalRegenRule = {
    share: BALANCE.naturalRegenShare,
    storm: BALANCE.stormHealing,
};

export interface RegenBody {
    maxHp: number;
    /** Quick Healer, Rain Dish and a bag item, multiplied: 0.5 heals twice as fast. */
    intervalScalar?: number;
    /** Grassy Terrain's factor (`floorRegenScale`): 3 heals three times as fast. */
    terrainScale?: number;
    /** The floor's weather takes HP from this body. */
    hurtByWeather?: boolean;
}

/** HP a turn, before the pauses (an empty Belly, a poison, the leader's attack), which are the engine's. */
export function naturalRegenPerTurn(rule: NaturalRegenRule, body: RegenBody): number {
    const { maxHp, intervalScalar = 1, terrainScale = 1, hurtByWeather = false } = body;
    if (hurtByWeather && rule.storm === 'none') return 0;
    // Whole turns, as this rate has always been counted.
    const flat = 1 / Math.max(1, Math.ceil((BALANCE.naturalRegenEveryTurns * intervalScalar) / terrainScale));
    if (hurtByWeather) return flat;
    return Math.max(flat, (maxHp * rule.share * terrainScale) / intervalScalar);
}

/** The whole HP `owed` has come to, and the part of one still owed. */
export function takeWholeHp(owed: number): { hp: number; left: number } {
    // Six sixths add up to a hair under 1 in binary.
    const hp = Math.floor(owed + 1e-9);
    return { hp, left: Math.max(0, owed - hp) };
}

/** What the weather does to this body's healing, for a line about it: null when nothing changes. */
export function stormHealingEffect(rule: NaturalRegenRule, maxHp: number): StormHealing | null {
    if (rule.storm === 'none') return 'none';
    const slowed = naturalRegenPerTurn(rule, { maxHp, hurtByWeather: true }) < naturalRegenPerTurn(rule, { maxHp });
    return slowed ? 'slow' : null;
}
