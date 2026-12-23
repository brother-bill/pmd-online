import { BALANCE } from '../balance.config';
import type { ExclusiveEffect } from './exclusive-effects';
import { EXCLUSIVE_ITEMS_TABLE } from './exclusive-item-additions';
import type { EosExclusiveItem } from './exclusive-item-source';
import { EXCLUSIVE_EFFECT_KINDS_WIRED } from './exclusive-items.tracking';

/**
 * An exclusive row's facts (`ItemDef.exclusive`), spelled out here so this
 * file needs nothing from `item-registry.ts`, which imports it.
 */
type ExclusiveFacts = { readonly eosName: string } & Pick<EosExclusiveItem, 'appliesTo' | 'effect'>;

/**
 * What an exclusive item does, in words (doc 88 §3, EX-1a): one source of
 * wording for the item's Info text (`describeItem`) and the adherence audit
 * (`scripts/audit-exclusive-items.ts`). The source table holds EoS's facts
 * and none of its sentences, so nothing here quotes the game.
 */

const STAT_NAME = { atk: 'Atk', spAtk: 'Sp. Atk', def: 'Def', spDef: 'Sp. Def' } as const;
const WEATHER_NAME: Record<string, string> = {
    clear: 'Clear', sunny: 'Sunny', rain: 'Rain', sandstorm: 'Sandstorm', hail: 'Hail', cloudy: 'Cloudy', fog: 'Fog', snow: 'Snow',
};
const STATUS_NAME: Record<string, string> = {
    all: 'every status', confusion: 'confusion', cringe: 'cringe', paralysis: 'paralysis', burn: 'burn', freeze: 'freeze',
    sleep: 'sleep', poison: 'poison', blinker: 'Blinker', shadowHold: 'Shadow Hold', sealed: 'Seal', perishSong: 'Perish Song',
    infatuation: 'infatuation', constriction: 'Constriction', nightmare: 'Nightmare', disable: 'Disable',
};

function fraction(value: number): string {
    if (value === 0.5) return '1/2';
    if (value === 0.25) return '1/4';
    return String(value);
}

/**
 * One line saying what an effect does, in this game's own words (never
 * Explorers of Sky's sentence): "Sp. Atk +10, Sp. Def +7", "immune to
 * sleep". The audit's effect column and the item's Info text both read it.
 */
export function describeExclusiveEffect(effect: ExclusiveEffect): string {
    switch (effect.kind) {
        case 'statBoost':
            return (Object.keys(STAT_NAME) as (keyof typeof STAT_NAME)[])
                .filter(stat => effect[stat] !== undefined)
                .map(stat => `${STAT_NAME[stat]} +${effect[stat]}`)
                .join(', ');
        case 'maxHpBoost': return `max HP +${effect.amount}`;
        case 'weatherSpeed': return `speed +1 level in ${WEATHER_NAME[effect.weather]}`;
        case 'weatherEvasion': return `evasion +${effect.stages} in ${WEATHER_NAME[effect.weather]}`;
        case 'weatherStatusGuard': return `no negative status in ${WEATHER_NAME[effect.weather]}`;
        case 'weatherDoubleStrike': return `attacks twice in ${WEATHER_NAME[effect.weather]}`;
        case 'typeGuard': return `${effect.type} moves do no damage`;
        case 'typeAbsorb': return `${effect.type} damage heals instead`;
        case 'typeMatchupUp': return `${effect.moveTypes.join(' and ')} moves hit ${effect.targetType} harder`;
        case 'pierceScreens': return 'moves pass Reflect and Light Screen';
        case 'ppBoost': return `+${effect.amount} PP on every move`;
        case 'critImmunity': return 'no critical hits taken';
        case 'counterStatus': {
            const who = effect.gender === 'male' ? 'a male attacker' : effect.gender === 'opposite' ? 'an attacker of the other gender' : 'an attacker';
            return `${who} sometimes gets ${effect.statuses.map(status => STATUS_NAME[status]).join(' or ')}`;
        }
        case 'statusImmunity': return `immune to ${effect.statuses.map(status => STATUS_NAME[status]).join(', ')}`;
        case 'weatherStatusImmunity': return `immune to status in ${WEATHER_NAME[effect.weather]}`;
        case 'statDropImmunity': return 'stats cannot be lowered';
        case 'regenScale': return `natural HP recovery ×${effect.scalar}`;
        case 'ppOnDamage': return `damage sometimes gives ${BALANCE.exclusiveItems.ppOnDamageAmount} PP back to one move`;
        case 'xpOnDamage': return `${effect.amount} Exp. Points when hit`;
        case 'xpScale': return effect.scalar === null ? 'extra Exp. Points (amount not given)' : `Exp. Points ×${1 + BALANCE.exclusiveItems.expBoost}`;
        case 'explosionGuard': return `explosions do ${effect.mode === 'one' ? '1' : 'half'} damage, its own too`;
        case 'weatherDamageImmunity': return 'no weather damage';
        case 'physicalCounter': return `${effect.fraction === 1 ? 'all' : fraction(effect.fraction)} of physical damage returned`;
        case 'ppSaver': return 'moves sometimes use no PP';
        case 'boxDropUp': return 'foes drop more Treasure Boxes';
        case 'pokeDropUp': return 'foes drop more Poké';
        case 'thrownBounce': return 'thrown items bounce off';
        case 'thrownGuard': return 'protected from thrown items';
        case 'drainFull': return 'draining moves restore all damage dealt';
        case 'hiddenStairsUp': return 'more Hidden Stairs';
        case 'kecleonShopUp': return 'more Kecleon Shops';
        case 'damageTakenScale': return `${effect.category} damage taken ×${fraction(effect.scalar)}`;
        case 'endureChance': return 'sometimes survives a fatal hit at 1 HP';
        case 'lowHpWarp': return 'sometimes warps away at low HP';
        case 'longToss': return 'Long Toss: thrown items fly until something stops them';
        case 'extraPpCost': return 'attackers spend more PP';
        case 'floorFullHeal': return 'full HP on each new floor';
        case 'floorPpRestore': return `+${effect.amount} PP to each move on each new floor`;
        case 'waterRegen': return `${effect.amount} HP a turn on water`;
        case 'waterCure': return 'status cured on water';
        case 'attackerSlow': return 'an attacker that hits is sometimes slowed';
        case 'allyPassThrough': return 'moves that fly in a line, and harmful throws, pass through teammates';
        case 'pickupUp': return 'Pickup sometimes works with full hands, into the bag';
        case 'berryHeal': return `any Berry, seed, drink, Gummi or other food also heals ${BALANCE.exclusiveItems.berryHealHp} HP`;
        case 'statusReflect': return 'status moves sometimes bounce back at their user';
        case 'invisibleWhenHit': return 'sometimes turns Invisible when hit';
        case 'speedUpWhenHit': return 'sometimes speed +1 when hit';
        case 'damageDealtScale': return `damage dealt ×${effect.scalar}`;
        case 'statMovesShareParty': return 'moves used on itself reach the whole party';
        case 'typeShiftResist': return 'changes to a type that resists the hit';
        case 'moveReflect': return 'sometimes reflects enemy moves';
        case 'absorbTeamPoison': return `takes teammates' poison, heals ${effect.heal}`;
        case 'unclassified': return `UNCLASSIFIED: ${effect.text}`;
    }
}

/** Every Pokémon an item helps, by its source row's group (doc 88 §2.4). */
function whoItHelps(facts: ExclusiveFacts): string {
    if ('type' in facts.appliesTo) return `every ${facts.appliesTo.type}-type Pokémon on the team`;
    const species = englishList(facts.appliesTo.species);
    return GROUP_BY_NAME.get(facts.eosName) === 'egg' ? `only the ${species} it hatched with` : `${species} on the team`;
}

const GROUP_BY_NAME: ReadonlyMap<string, string> = new Map(EXCLUSIVE_ITEMS_TABLE.map(row => [row.name, row.group]));

function englishList(words: readonly string[]): string {
    if (words.length <= 2) return words.join(' and ');
    return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * An exclusive item's Info text: that it works from the bag, whom it helps
 * and what it does. Until the engine reads its effect's kind from the bag
 * (`EXCLUSIVE_EFFECT_KINDS_WIRED`) the item does nothing, and says so.
 */
export function describeExclusiveItem(facts: ExclusiveFacts): string {
    const parts = [
        `An exclusive item. It works from your bag and is never held: it helps ${whoItHelps(facts)} (${describeExclusiveEffect(facts.effect)}).`,
    ];
    if (!EXCLUSIVE_EFFECT_KINDS_WIRED.has(facts.effect.kind)) parts.push(NOT_BUILT);
    return parts.join(' ');
}

const NOT_BUILT = 'Its effect is not in the game yet.';

/**
 * What the item does and nothing else ("Water damage heals instead."), for
 * a small box that already lists who can use it (`app-item-box`, beside
 * `app-exclusive-who`) and has no room to say it twice.
 */
export function describeExclusiveEffectOnly(facts: Pick<ExclusiveFacts, 'effect'>): string {
    const effect = describeExclusiveEffect(facts.effect);
    const sentence = `${effect.charAt(0).toUpperCase()}${effect.slice(1)}.`;
    return EXCLUSIVE_EFFECT_KINDS_WIRED.has(facts.effect.kind) ? sentence : `${sentence} ${NOT_BUILT}`;
}
