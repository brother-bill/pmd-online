/**
 * The exclusive items whose effect is an ABILITY mechanic (doc 88 §4, EX-1c):
 * five `exists` kinds the ability engine already runs for Volt Absorb,
 * Insomnia, Battle Armor, Clear Body and Pressure. The bag hook
 * (`exclusiveGrants`) records which of these items help a body on the
 * body's grant (`EntityStats.exclusiveGrant.mechanics`, registry ids), and
 * `mechanicsOf` in `ability-engine.ts` reads them through
 * `exclusiveMechanicsOf`, after the body's abilities and outside their
 * suppression: an exclusive item is not an ability, so Gastro Acid, Mold
 * Breaker and Neutralizing Gas leave it working, and no ability swap or
 * copy (Trace, Receiver, Mummy, Wandering Spirit, and Skill Swap and Role
 * Play once they are built) ever takes it, since those read
 * `heldAbilities` / `activeAbilities`.
 *
 * Each mechanic is NAMED BY ITS ITEM, so the ability log lines say which
 * item fired ("Scizor's Red Armlet absorbed the attack!").
 *
 * EX-1d added the two weather kinds Sand Veil and Swift Swim run
 * (`weatherEvasion`, `weatherDoubleStrike`). An item's weather can be EoS's
 * Clear, which this game keeps as `weather: null`, so the ability engine
 * reads every weather row through `weatherHolds`: `clear` holds exactly
 * when the floor has no weather, and no ability has a `clear` row. EX-1d
 * also records `ppSaver` items here, which are no ability mechanic:
 * `iqPpSaver` asks `exclusivePpSaver`, so the IQ skill and the item give
 * one PP Saver roll between them.
 *
 * EX-6a (doc 88 §8) added six `adapt` kinds. Two are ability mechanics:
 * `weatherDamageImmunity` is Overcoat's `weatherChipImmunity`, and
 * `weatherStatusImmunity` (Castform's Weather Cape) is a `statusImmunity`
 * over `all` with the item's weather, which `abilityBlocksStatus` reads
 * through `weatherHolds`. Four are read off the same record by readers of
 * their own, since no ability does exactly what they do:
 * `exclusivePiercesScreens` (Reflect and Light Screen only, where
 * Infiltrator also passes Safeguard and Mist), `exclusiveDamageTakenScalar`
 * (`damageTakenScale`), `exclusiveDamageDealtScalar` (`damageDealtScale`)
 * and `exclusiveCounter`
 * (`physicalCounter`, a permanent Counter of the item's share).
 *
 * EX-3a (doc 88 §8) added the type families' Gems and Globes, and the
 * species items of the same kinds. `weatherStatusGuard` is the Weather
 * Cape's mechanic in the item's own weather. `typeGuard` is a `typeAbsorb`
 * that neither heals nor raises anything, so the hit does nothing; a bag
 * item that heals on the same type answers before it
 * (`exclusiveMechanicsOf`). `weatherSpeed` has a reader of its own,
 * `exclusiveWeatherSpeeds`: the status engine holds the rise
 * (`StatusEngine.syncHeldSpeed`), as it does Protosynthesis's.
 *
 * EX-6b (doc 88 §8) added `counterStatus`, read by `exclusiveCounterStatuses`
 * and answered in `exclusive-counter-status.ts`, and with it Seal, so an
 * immunity to it (Shadow Veil) now holds: `exclusiveBlocksSeal`.
 *
 * EX-6c (doc 88 §8) added eleven more, none of them an ability mechanic.
 * Nine are read by kind (`exclusiveItemOfKind`): the hit reactions
 * (`exclusive-on-hit.ts`), the throws turned away
 * (`exclusive-throw-guard.ts`), and the fatal hit survived and the moves
 * bounced (`CombatResolver`). `xpOnDamage` is `exclusiveXpOnDamage`, and
 * `typeMatchupUp` is `exclusiveTypeMatchups`, for the damage calc.
 *
 * EX-4c (doc 88 §8) added `boxDropUp`, no ability mechanic either:
 * `exclusiveBoxDropScalar`, which `TurnEngine.rollTreasureBoxDrop` reads off
 * the Pokémon that knocked the foe out.
 * EX-6d (doc 88 §8) added two read here: `regenScale`
 * (`exclusiveRegenIntervalScalar`, the natural recovery's clock) and
 * `pickupUp` (`exclusiveItemOfKind`, Pickup with full hands). Its other two,
 * `hiddenStairsUp` and `kecleonShopUp`, change the floor before any body
 * stands on it, so they are never on a grant: the run holds them
 * (`FloorBoosts`, `shared/lib/items/exclusive-floor-boosts.ts`).
 *
 * EX-6e (doc 88 §8) added six read here, none of them an ability mechanic.
 * `floorFullHeal`, `waterCure` and `berryHeal` are `exclusiveItemOfKind`;
 * `ppBoost`, `floorPpRestore` and `waterRegen` carry an amount
 * (`exclusiveAmountOfKind`). The turn engine asks as a floor begins
 * (`applyFloorEntryItems`), at the end of a turn on water
 * (`applyWaterItems`) and for the PP maximum (`syncExclusiveGrants`), and
 * the item handler once something is eaten (`eatingHeals`).
 *
 * EX-6f (doc 88 §8) added seven on the combat path, none of them an ability
 * mechanic. `explosionGuard` is `exclusiveExplosionGuard`, which every
 * explosion reads (the moves, the traps, Aftermath). The rest are
 * `exclusiveItemOfKind` and, for `absorbTeamPoison`, `exclusiveAmountOfKind`:
 * `ppOnDamage` (`TurnEngine.restorePpFromDamage`), `drainFull` and
 * `statMovesShareParty` (`CombatResolver`), `longToss` and `allyPassThrough`
 * (`itemThrowPath`; `RangeResolver` for a line move) and `absorbTeamPoison`
 * (`TurnEngine.absorbTeamPoison`).
 *
 * EX-6g (doc 88 §8) added the last three, none of them an ability mechanic:
 * `xpScale` (`exclusiveXpScalar`, an Exp. award's multiplier), `pokeDropUp`
 * (`TurnEngine.rollPokeDrop`) and `typeShiftResist`
 * (`exclusive-type-shift.ts`), both `exclusiveItemOfKind`.
 *
 * Pure and deterministic: no RNG draw, no Angular, no save.
 */
import type {
    ExclusiveCounterStatus,
    ExclusiveEffect,
    ExclusiveEffectKind,
    ExclusiveImmunity,
} from '../../../../shared/config/exclusive-items/exclusive-effects';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import type { ExplosionGuard, PMDAbilityMechanic } from '../../../../shared/lib/pokemon-data';
import type { StatusType } from '../../../../shared/types/status';

/**
 * The effect kinds the bag records on a body's grant by item
 * (`EntityStats.exclusiveGrant.mechanics`) for the engine to read there:
 * the ability mechanics (EX-1c's five, EX-1d's two weather kinds, EX-6a's
 * two, EX-3a's two guards), `ppSaver` (EX-1d), which `iqPpSaver` reads
 * through `exclusivePpSaver`, EX-6a's four that have readers of their own
 * (`exclusivePiercesScreens`, `exclusiveDamageDealtScalar`,
 * `exclusiveDamageTakenScalar`, `exclusiveCounter`),
 * EX-3a's `weatherSpeed` (`exclusiveWeatherSpeeds`), EX-6b's
 * `counterStatus` (`exclusiveCounterStatuses`), EX-6c's eleven
 * (`exclusiveItemOfKind`, `exclusiveXpOnDamage`, `exclusiveTypeMatchups`),
 * EX-4c's `boxDropUp` (`exclusiveBoxDropScalar`), EX-6d's `regenScale`
 * (`exclusiveRegenIntervalScalar`) and `pickupUp`, EX-6e's six
 * (`exclusiveItemOfKind`, `exclusiveAmountOfKind`), EX-6f's seven (those
 * two and `exclusiveExplosionGuard`), and EX-6g's three (`exclusiveXpScalar`,
 * `exclusiveItemOfKind`).
 */
export const EXCLUSIVE_MECHANIC_KINDS: ReadonlySet<ExclusiveEffectKind> = new Set<ExclusiveEffectKind>([
    'typeAbsorb',
    'statusImmunity',
    'critImmunity',
    'statDropImmunity',
    'extraPpCost',
    'weatherEvasion',
    'weatherDoubleStrike',
    'ppSaver',
    'weatherDamageImmunity',
    'weatherStatusImmunity',
    'pierceScreens',
    'damageTakenScale',
    'damageDealtScale',
    'physicalCounter',
    'weatherSpeed',
    'weatherStatusGuard',
    'typeGuard',
    'counterStatus',
    'typeMatchupUp',
    'xpOnDamage',
    'thrownBounce',
    'thrownGuard',
    'endureChance',
    'lowHpWarp',
    'attackerSlow',
    'invisibleWhenHit',
    'speedUpWhenHit',
    'statusReflect',
    'moveReflect',
    'boxDropUp',
    'regenScale',
    'pickupUp',
    'ppBoost',
    'berryHeal',
    'floorFullHeal',
    'waterRegen',
    'floorPpRestore',
    'waterCure',
    'explosionGuard',
    'ppOnDamage',
    'drainFull',
    'longToss',
    'allyPassThrough',
    'absorbTeamPoison',
    'statMovesShareParty',
    'xpScale',
    'pokeDropUp',
    'typeShiftResist',
]);

/**
 * Whether a mechanic's `weather` row holds under the floor's weather. An
 * exclusive item's `clear` (EoS's Clear, our `weather: null`; doc 88 §4)
 * holds exactly when the floor has none: `null`, or `undefined` from a
 * caller that turned the floor's `null` into an absent field
 * (`strike-inputs.ts`). Every other row holds under its own weather only,
 * as `weather === row` always did, so no ability's behavior changes: none
 * has a `clear` row.
 */
export function weatherHolds(weather: string | null | undefined, row: string): boolean {
    return row === 'clear' ? weather == null : weather === row;
}

/**
 * Every status a body LAYS ON ITSELF as the cost of its own move: Hyper
 * Beam's recharge, Glaive Rush's Wide Open and Rest's nap. "Immune to every
 * status" (Life Ring, Ancient Ring) means what a foe, a trap or an item does
 * to the holder, so these stay out of `all`: otherwise the item would make
 * Hyper Beam free and Rest fail.
 */
export const SELF_LAID_STATUSES: readonly StatusType[] = ['recharging', 'wideOpen', 'napping'];

/**
 * `all`: every affliction (`isAffliction`, the statuses with no
 * `beneficial` flag in `STATUS_META`) but `SELF_LAID_STATUSES`. Listed by
 * hand, because the status table's module imports the ability engine, which
 * imports this one. `exclusive-mechanics.spec.ts` holds the list to the
 * table, so a new affliction fails it until it is added here.
 */
export const EXCLUSIVE_ALL_STATUSES: readonly StatusType[] = [
    'sleep', 'poison', 'badPoison', 'burn', 'paralysis', 'freeze', 'confusion', 'yawn', 'cringe',
    'petrified', 'immobilized', 'leechSeed', 'curse', 'taunt', 'encore', 'infatuation', 'perishSong',
    'torment', 'disable', 'nightmare', 'blinker', 'terrified', 'muzzled', 'exposed', 'whiffer',
    'sleepless', 'embargo', 'paused', 'healBlock', 'gastroAcid', 'destinyBond', 'dropeye', 'throatChop',
    'grounded', 'soaked', 'magicPowdered', 'forestCursed', 'trickOrTreated',
];

/** EoS's status names (`ExclusiveImmunity`) as this game's `StatusType`s. */
const IMMUNITY_STATUSES: Readonly<Record<ExclusiveImmunity, readonly StatusType[]>> = {
    all: EXCLUSIVE_ALL_STATUSES,
    // As Insomnia and Vital Spirit: no sleep, and no Yawn that leads to it.
    sleep: ['sleep', 'yawn'],
    paralysis: ['paralysis'],
    confusion: ['confusion'],
    freeze: ['freeze'],
    infatuation: ['infatuation'],
    disable: ['disable'],
    // Seal (Spiritomb's Shadow Veil) is no `StatusType` but a move shut for
    // the floor (`seal-move.ts`), so `exclusiveBlocksSeal` answers for it.
    sealed: [],
};

/** One bag item's mechanic as a bag item's effect, or null for a kind that is not one. */
export function exclusiveEffectMechanic(effect: ExclusiveEffect): PMDAbilityMechanic | null {
    switch (effect.kind) {
        case 'typeAbsorb':
            // EoS: "damage from moves of this type heals instead" (Volt Absorb's heal).
            return { kind: 'typeAbsorb', moveType: effect.type, heal: true };
        case 'statusImmunity':
            return {
                kind: 'statusImmunity',
                statuses: [...new Set(effect.statuses.flatMap(status => IMMUNITY_STATUSES[status]))],
            };
        case 'critImmunity':
            return { kind: 'critImmunity' };
        case 'statDropImmunity':
            // Every stat, as Clear Body.
            return { kind: 'statDropImmunity' };
        case 'extraPpCost':
            return { kind: 'extraPpCost', extra: BALANCE.abilities.pressureExtraPp };
        case 'weatherEvasion':
            // Sand Veil's mechanic, with the item's weather and stages (EoS: +2).
            return { kind: 'weatherEvasion', weather: effect.weather, stages: effect.stages };
        case 'weatherDoubleStrike':
            // Swift Swim's mechanic, with the item's weather.
            return { kind: 'weatherDoubleStrike', weather: effect.weather };
        case 'weatherDamageImmunity':
            // EoS: "no damage from the weather". Overcoat's: sandstorm and
            // hail are the weathers that chip.
            return { kind: 'weatherChipImmunity' };
        case 'typeGuard':
            // EoS: "moves of this type do no damage" (the type Globes).
            // Volt Absorb's negation with no heal and no boost.
            return { kind: 'typeAbsorb', moveType: effect.type };
        case 'weatherStatusImmunity':
        case 'weatherStatusGuard':
            // EoS: immune to negative status in its weather (Weather Cape:
            // Clear; the type Gems: each its own). Every affliction, as
            // `all` reads for Life Ring, under the item's weather
            // (`abilityBlocksStatus`, `weatherHolds`).
            return { kind: 'statusImmunity', statuses: [...EXCLUSIVE_ALL_STATUSES], weather: effect.weather };
        default:
            return null;
    }
}

/** A mechanic a bag item gives, with the item's name for the log line. */
export interface ExclusiveHeldMechanic {
    readonly name: string;
    readonly mechanic: PMDAbilityMechanic;
}

const NONE: readonly ExclusiveHeldMechanic[] = [];

/** Keyed on the grant's own array, which `applyExclusiveGrant` replaces rather than edits. */
const cache = new WeakMap<readonly string[], readonly ExclusiveHeldMechanic[]>();

/**
 * The mechanics the bag gives a body, read off its stats' grant record
 * (`EntityStats.exclusiveGrant.mechanics`), in the grant's item order but
 * for the `typeGuard` items, which come last: `abilityAbsorbs` takes the
 * first row of a move's type, and an item that heals on that type must beat
 * one that only stops it (Scizor's Red Armlet over the Bug family's Defend
 * Globe, both Flying). An id that names no exclusive row, or a kind that is
 * not a mechanic, gives nothing.
 */
export function exclusiveMechanicsOf(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): readonly ExclusiveHeldMechanic[] {
    const ids = stats?.exclusiveGrant?.mechanics;
    if (!ids || ids.length === 0) return NONE;
    let out = cache.get(ids);
    if (!out) {
        const built: ExclusiveHeldMechanic[] = [];
        const guards: ExclusiveHeldMechanic[] = [];
        for (const id of ids) {
            const item = ITEM_REGISTRY[id];
            if (!item?.exclusive) continue;
            const { effect } = item.exclusive;
            const mechanic = exclusiveEffectMechanic(effect);
            if (mechanic) (effect.kind === 'typeGuard' ? guards : built).push({ name: item.name, mechanic });
        }
        out = [...built, ...guards];
        cache.set(ids, out);
    }
    return out;
}

/**
 * Whether the bag gives this body PP Saver (EX-1d, `ppSaver`), read off its
 * grant record like the mechanics. `iqPpSaver` ORs it with the IQ skill, so
 * a body with both still rolls `PP_SAVER_CHANCE` once (decided, doc 88 §4).
 */
export function exclusivePpSaver(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): boolean {
    const ids = stats?.exclusiveGrant?.mechanics;
    return !!ids && ids.some(id => ITEM_REGISTRY[id]?.exclusive?.effect.kind === 'ppSaver');
}

/**
 * What the bag multiplies the Treasure Box chance by for a foe this body
 * knocks out (EX-4c, `boxDropUp`), read off its grant record:
 * `BALANCE.exclusiveItems.treasureBoxDropUpScalar` with such an item, else 1.
 * Two items of the kind would be one question, as `ppSaver` is; no Pokémon
 * has two. `TurnEngine.rollTreasureBoxDrop` asks it. Reads no RNG.
 */
export function exclusiveBoxDropScalar(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): number {
    const has = exclusiveEffectsOf(stats).some(held => held.effect.kind === 'boxDropUp');
    return has ? BALANCE.exclusiveItems.treasureBoxDropUpScalar : 1;
}

/** The effects the bag gives a body, by item, read off its grant record. */
interface ExclusiveHeldEffect {
    readonly name: string;
    readonly effect: ExclusiveEffect;
}

const NO_EFFECTS: readonly ExclusiveHeldEffect[] = [];

/** Keyed on the grant's own array, as `cache` is. */
const effectCache = new WeakMap<readonly string[], readonly ExclusiveHeldEffect[]>();

function exclusiveEffectsOf(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): readonly ExclusiveHeldEffect[] {
    const ids = stats?.exclusiveGrant?.mechanics;
    if (!ids || ids.length === 0) return NO_EFFECTS;
    let out = effectCache.get(ids);
    if (!out) {
        const built: ExclusiveHeldEffect[] = [];
        for (const id of ids) {
            const item = ITEM_REGISTRY[id];
            if (item?.exclusive) built.push({ name: item.name, effect: item.exclusive.effect });
        }
        out = built;
        effectCache.set(ids, out);
    }
    return out;
}

/**
 * Whether the bag lets this body's moves pass a target's Reflect and Light
 * Screen (EX-6a, `pierceScreens`). Only those two: Infiltrator's mechanic
 * also passes Safeguard and Mist, and EoS's items name the screens alone,
 * so this is a reader of its own rather than `bypassScreens`
 * (`screenScalarFor` asks it).
 */
export function exclusivePiercesScreens(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): boolean {
    return exclusiveEffectsOf(stats).some(held => held.effect.kind === 'pierceScreens');
}

/**
 * What the attacker's bag does to its hit (EX-6a, `damageDealtScale`:
 * Palkia's Air Blade, ×1.5). 1 without such an item, and for a hit on
 * itself (confusion). `landOn` applies it after the tuning layer
 * (`landedDamage`'s `bagDealtScalar`), so a fixed-damage or one-hit-KO move
 * is left alone. Reads no RNG.
 */
export function exclusiveDamageDealtScalar(
    attacker: { stats?: { exclusiveGrant?: { mechanics?: readonly string[] } } } | undefined,
    target: object,
): number {
    if (!attacker || attacker === target) return 1;
    let scalar = 1;
    for (const { effect } of exclusiveEffectsOf(attacker.stats)) {
        if (effect.kind === 'damageDealtScale') scalar *= effect.scalar;
    }
    return scalar;
}

/**
 * What the target's bag lets through of a hit of this category (EX-6a,
 * `damageTakenScale`: the Regis' Sashes and Dialga's Time Shield halve
 * physical damage, Suicune's Aqua Mantle and three species items special
 * damage). 1 without such an item. Different items multiply (doc 88 §3,
 * rule 2: different items add up); no Pokémon has two of these today. The
 * regular attack is Physical, as the screens read it. `landedDamage` takes
 * it as `bagTakenScalar` and holds it and a screen to half together. Reads
 * no RNG.
 */
export function exclusiveDamageTakenScalar(
    target: { stats?: { exclusiveGrant?: { mechanics?: readonly string[] } } },
    category: string | undefined,
): number {
    let scalar = 1;
    for (const { effect } of exclusiveEffectsOf(target.stats)) {
        if (effect.kind !== 'damageTakenScale') continue;
        if ((effect.category === 'physical' && category === 'Physical') || (effect.category === 'special' && category === 'Special')) {
            scalar *= effect.scalar;
        }
    }
    return scalar;
}

/** A permanent counter the bag gives (`physicalCounter`): the item that answers, and the share. */
export interface ExclusiveCounter {
    /** The item's name, for the log line. */
    readonly name: string;
    /** The share of the physical damage taken that goes back. */
    readonly fraction: number;
}

/**
 * The bag's Counter on this body (EX-6a, `physicalCounter`), or null: a
 * physical hit it survives sends `fraction` of the damage back at the
 * attacker, a permanent Counter status of the item's share (doc 88 §4).
 * `CombatResolver.reflectDamage` answers with it under the Counter status's
 * own rules (an adjacent, hostile attacker, a physical move or the regular
 * attack), when no reactive state answered the hit first. Two such items
 * would add their shares (rule 2), named by the first; no Pokémon has two.
 */
export function exclusiveCounter(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): ExclusiveCounter | null {
    let found: ExclusiveCounter | null = null;
    for (const { name, effect } of exclusiveEffectsOf(stats)) {
        if (effect.kind !== 'physicalCounter') continue;
        found = found ? { name: found.name, fraction: found.fraction + effect.fraction } : { name, fraction: effect.fraction };
    }
    return found;
}

/**
 * The movement speed levels a `weatherSpeed` item gives in its weather.
 * EoS's own number (the source sentence: one level), so a fact of the item
 * and not a tuning number.
 */
const WEATHER_SPEED_LEVELS = 1;

/**
 * The speed the bag holds this body faster by under the floor's `weather`
 * (EX-3a, `weatherSpeed`): one rise per item whose weather holds, named by
 * the item, so two different items add up and `StatusEngine.syncHeldSpeed`
 * lays and lifts each on its own. `null` is a clear sky; `undefined` is a
 * caller with no weather to read, which gets no rise, not even a `clear`
 * one. Reads no RNG.
 */
export function exclusiveWeatherSpeeds(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
    weather: string | null | undefined,
): { ability: string; levels: number }[] {
    if (weather === undefined) return [];
    return exclusiveEffectsOf(stats).flatMap(({ name, effect }) =>
        effect.kind === 'weatherSpeed' && weatherHolds(weather, effect.weather)
            ? [{ ability: name, levels: WEATHER_SPEED_LEVELS }]
            : [],
    );
}

/** A status the bag may lay on an attacker (`counterStatus`), named by its item. */
export interface ExclusiveHeldCounterStatus {
    readonly name: string;
    readonly statuses: readonly ExclusiveCounterStatus[];
    readonly gender?: 'opposite' | 'male';
}

/**
 * The bag's `counterStatus` items on this body (EX-6b), in the grant's item
 * order. `answerWithCounterStatus` (`exclusive-counter-status.ts`) rolls them.
 */
export function exclusiveCounterStatuses(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): readonly ExclusiveHeldCounterStatus[] {
    return exclusiveEffectsOf(stats).flatMap(({ name, effect }) =>
        effect.kind === 'counterStatus'
            ? [{ name, statuses: effect.statuses, ...(effect.gender ? { gender: effect.gender } : {}) }]
            : [],
    );
}

/** The EX-6c kinds, EX-6d's `pickupUp`, three of EX-6e's, five of EX-6f's and two of EX-6g's that carry no number of their own: having the item is all there is to read. */
export type ExclusivePlainKind =
    | 'thrownBounce'
    | 'thrownGuard'
    | 'endureChance'
    | 'lowHpWarp'
    | 'attackerSlow'
    | 'invisibleWhenHit'
    | 'speedUpWhenHit'
    | 'statusReflect'
    | 'moveReflect'
    | 'pickupUp'
    | 'berryHeal'
    | 'floorFullHeal'
    | 'waterCure'
    | 'ppOnDamage'
    | 'drainFull'
    | 'longToss'
    | 'allyPassThrough'
    | 'statMovesShareParty'
    | 'pokeDropUp'
    | 'typeShiftResist';

/**
 * The name of the bag item that gives this body `kind` (EX-6c), for the log
 * line, or undefined. Two items of one kind are one question, as an ability
 * and an item of one kind are (EX-1c); no Pokémon has two. Reads no RNG.
 */
export function exclusiveItemOfKind(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
    kind: ExclusivePlainKind,
): string | undefined {
    return exclusiveEffectsOf(stats).find(held => held.effect.kind === kind)?.name;
}

/** The Exp. Points the bag pays this body for a hit it took, and the item that pays (EX-6c, `xpOnDamage`), or null. */
export function exclusiveXpOnDamage(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): ExclusiveHeldAmount | null {
    return exclusiveAmountOfKind(stats, 'xpOnDamage');
}

/** The kinds whose source row carries one amount: EX-6c's `xpOnDamage`, three of EX-6e's and EX-6f's `absorbTeamPoison`. */
export type ExclusiveAmountKind = 'xpOnDamage' | 'ppBoost' | 'floorPpRestore' | 'waterRegen' | 'absorbTeamPoison';

/** An amount the bag gives, and the item that gives it. */
export interface ExclusiveHeldAmount {
    readonly name: string;
    readonly amount: number;
}

/**
 * The bag item that gives this body `kind`, with the source row's amount, or
 * null. Two items of one kind are one, as in Explorers of Sky, which tests a
 * flag; no Pokémon has two. Reads no RNG.
 */
export function exclusiveAmountOfKind(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
    kind: ExclusiveAmountKind,
): ExclusiveHeldAmount | null {
    for (const { name, effect } of exclusiveEffectsOf(stats)) {
        if (effect.kind !== kind) continue;
        return { name, amount: effect.kind === 'absorbTeamPoison' ? effect.heal : effect.amount };
    }
    return null;
}

/** A bag item's guard against explosions, and the item that gives it. */
export interface ExclusiveExplosionGuard {
    readonly name: string;
    readonly guard: ExplosionGuard;
}

/**
 * The bag item that shields this body from explosions (EX-6f,
 * `explosionGuard`), or null: they do 1 damage, or half. Explorers of Sky
 * gives the items that also name the holder's own Selfdestruct the same effect
 * as those that do not, and asks it of every body in the blast, the user in
 * its center included, so `selfDestruct` changes nothing here. Reads no RNG.
 */
export function exclusiveExplosionGuard(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): ExclusiveExplosionGuard | null {
    for (const { name, effect } of exclusiveEffectsOf(stats)) {
        if (effect.kind === 'explosionGuard') return { name, guard: effect.mode };
    }
    return null;
}

/**
 * The bag's scalar on this body's natural-recovery INTERVAL (EX-6d,
 * `regenScale`): one over the item's rate, 1 without one. Heal Dew's
 * "while walking" is the same rate: Explorers of Sky gives it the effect the
 * other eight carry, and natural recovery is the recovery a body has as
 * turns go by, which waiting a turn passes as a step does. Two such items
 * are one (EoS tests a flag); no Pokémon has two. Reads no RNG.
 */
export function exclusiveRegenIntervalScalar(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): number {
    for (const { effect } of exclusiveEffectsOf(stats)) {
        if (effect.kind === 'regenScale') return 1 / effect.scalar;
    }
    return 1;
}

/**
 * What the bag multiplies this body's Exp. awards by (EX-6g, `xpScale`):
 * Explorers of Sky's share (`BALANCE.exclusiveItems.expBoost`, not the source
 * table's rounder number), 1 without an item. A row whose source gives no number (Evolve
 * Charm, doc 88 §11.2) has no registry row, and would give 1. Two such items
 * are one (EoS tests a flag); no Pokémon has two. Reads no RNG.
 */
export function exclusiveXpScalar(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): number {
    for (const { effect } of exclusiveEffectsOf(stats)) {
        if (effect.kind === 'xpScale' && effect.scalar !== null) return 1 + BALANCE.exclusiveItems.expBoost;
    }
    return 1;
}

/** A type this body's moves no longer lose power to (`PMDDamageContext.attackerMatchups`). */
export type ExclusiveTypeMatchup = Pick<Extract<ExclusiveEffect, { kind: 'typeMatchupUp' }>, 'moveTypes' | 'targetType'>;

/**
 * The bag's `typeMatchupUp` items on an attacker (EX-6c): Normal and
 * Fighting into Ghost (Scrappy's rule) or Psychic into Dark (Miracle Eye's).
 * EoS gives no multiplier: the slot is read as neutral
 * (`EXCLUSIVE_EFF_SCRAPPY`, `EXCLUSIVE_EFF_MIRACLE_EYE`), so the calc needs
 * only the pair. Empty without one. Reads no RNG.
 */
export function exclusiveTypeMatchups(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
): readonly ExclusiveTypeMatchup[] {
    return exclusiveEffectsOf(stats).flatMap(({ effect }) =>
        effect.kind === 'typeMatchupUp' ? [{ moveTypes: effect.moveTypes, targetType: effect.targetType }] : [],
    );
}

/**
 * The immunities that also stop a move being sealed. `disable` is here
 * because Explorers of Sky has ONE effect for the two words its item texts
 * use: Shadow Veil ("sealed") and Predict Torc, Repel Scarf and Reli-Torc
 * ("Disable") all carry `EXCLUSIVE_EFF_NO_MOVE_DISABLING`, which
 * `TrySealMove` asks (pret/pmd-sky, `EXCLUSIVE_ITEM_EFFECT_DATA`).
 */
const SEAL_IMMUNITIES: readonly ExclusiveImmunity[] = ['all', 'sealed', 'disable'];

/**
 * Whether the bag keeps this body's moves from being sealed (EX-6b): one of
 * `SEAL_IMMUNITIES`, or "no negative status" in a weather that holds now
 * (Weather Cape, the type Gems), as `TrySealMove` refuses too. `weather` is
 * `abilityBlocksStatus`'s: undefined is a caller with none to read, which
 * gets no weather row. Reads no RNG.
 */
export function exclusiveBlocksSeal(
    stats: { exclusiveGrant?: { mechanics?: readonly string[] } } | undefined,
    weather: string | null | undefined,
): boolean {
    return exclusiveEffectsOf(stats).some(({ effect }) => {
        if (effect.kind === 'statusImmunity') return effect.statuses.some(status => SEAL_IMMUNITIES.includes(status));
        if (effect.kind !== 'weatherStatusImmunity' && effect.kind !== 'weatherStatusGuard') return false;
        return weather !== undefined && weatherHolds(weather, effect.weather);
    });
}
