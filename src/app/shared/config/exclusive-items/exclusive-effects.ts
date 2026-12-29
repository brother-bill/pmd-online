/**
 * What an Explorers of Sky exclusive item does from the bag (doc 88 §3), as
 * data, and what our dungeon engine has for each kind today (doc 88 §4).
 *
 * Every kind here is one EoS mechanic, read off the 906 item rows
 * `scripts/generate-exclusive-items.ts` parses (`eos-exclusive-items.generated.ts`).
 * The names are ours. The numbers are the source's. A source row whose
 * sentence matches no kind is `unclassified`, and the fidelity spec fails
 * until it is classified or an owner answer says what it does.
 *
 * `EXCLUSIVE_EFFECT_ENGINE` is the plan's map onto the engine, one row per
 * kind:
 *   - `exists`: the engine already has this exact mechanic (usually an
 *     ability effect kind in `pmd-ability-effects.ts`, or a held-item
 *     bonus), so the item only has to grant it from the bag;
 *   - `adapt`: a near mechanic exists and needs a parameter, a gate (a
 *     weather, a chance) or a second source;
 *   - `new`: nothing in the engine does this yet.
 * Whether a kind is BUILT is not this table's to say. The fidelity spec
 * reads that off the registry (`exclusive-items-fidelity.spec.ts`).
 */

/** EoS's weathers. `clear` is our `weather: null`; the rest are `WeatherType`. */
export type ExclusiveWeather = 'clear' | 'sunny' | 'rain' | 'sandstorm' | 'hail' | 'cloudy' | 'fog' | 'snow';

/** The 17 types Explorers of Sky has (no Fairy). */
export type EosType =
    | 'Normal' | 'Fire' | 'Water' | 'Grass' | 'Electric' | 'Ice' | 'Fighting' | 'Poison' | 'Ground'
    | 'Flying' | 'Psychic' | 'Bug' | 'Rock' | 'Ghost' | 'Dragon' | 'Dark' | 'Steel';

/**
 * A type an exclusive item can belong to: EoS's 17 and Fairy. Fairy is the
 * one type this game has and EoS lacks, and the owner's rule is to follow
 * mainline Pokémon there (2026-12-12, doc 88 §2.5), so it has a family of
 * its own (`exclusive-item-additions.ts`).
 */
export type ExclusiveType = EosType | 'Fairy';

/** A stat an exclusive item raises by a flat amount. */
export type ExclusiveStat = 'atk' | 'spAtk' | 'def' | 'spDef';

/** A status EoS's counter effects put on an attacker, by EoS's name for it. */
export type ExclusiveCounterStatus =
    | 'confusion' | 'cringe' | 'paralysis' | 'burn' | 'freeze' | 'sleep' | 'poison' | 'blinker'
    | 'shadowHold' | 'sealed' | 'perishSong' | 'infatuation' | 'constriction' | 'nightmare';

/** A status a bag item makes its Pokémon immune to. `all` is every negative status. */
export type ExclusiveImmunity =
    | 'all' | 'sleep' | 'paralysis' | 'confusion' | 'freeze' | 'infatuation' | 'disable' | 'sealed';

export type ExclusiveEffect =
    /** Flat combat stat bonus (Silk, Dust, most 1★ species items). */
    | { kind: 'statBoost'; atk?: number; spAtk?: number; def?: number; spDef?: number }
    /** Max HP bonus. */
    | { kind: 'maxHpBoost'; amount: number }
    /** +1 movement speed level in a weather (type Gems, some species items). */
    | { kind: 'weatherSpeed'; weather: ExclusiveWeather }
    /** Evasion stages in a weather. */
    | { kind: 'weatherEvasion'; weather: ExclusiveWeather; stages: number }
    /** No negative status lands in a weather (type Gems). */
    | { kind: 'weatherStatusGuard'; weather: ExclusiveWeather }
    /** Attacks twice a turn in a weather. */
    | { kind: 'weatherDoubleStrike'; weather: ExclusiveWeather }
    /** Moves of `type` do no damage (type Globes). */
    | { kind: 'typeGuard'; type: EosType }
    /** Damage from moves of `type` heals instead. */
    | { kind: 'typeAbsorb'; type: EosType }
    /** The holder's moves of `moveTypes` hit `targetType` as a neutral type. */
    | { kind: 'typeMatchupUp'; moveTypes: readonly EosType[]; targetType: EosType }
    /** Moves pass through Reflect and Light Screen. */
    | { kind: 'pierceScreens' }
    /** Adds PP to every move. */
    | { kind: 'ppBoost'; amount: number }
    /** Never takes a critical hit. */
    | { kind: 'critImmunity' }
    /** An attacker sometimes gets one of these statuses; `gender` narrows who. */
    | { kind: 'counterStatus'; statuses: readonly ExclusiveCounterStatus[]; gender?: 'opposite' | 'male' }
    /** Immune to these statuses. */
    | { kind: 'statusImmunity'; statuses: readonly ExclusiveImmunity[] }
    /** Immune to negative status in a weather (Weather Cape: Clear). */
    | { kind: 'weatherStatusImmunity'; weather: ExclusiveWeather }
    /** Stats cannot be lowered. */
    | { kind: 'statDropImmunity' }
    /** Natural HP recovery runs `scalar` times as fast (`walking`: the source's words for it on Heal Dew; EoS gives it the same effect). */
    | { kind: 'regenScale'; scalar: number; walking?: true }
    /** PP comes back after taking damage, sometimes (`oneMove`: the source's words; EoS gives both the same effect, one move). */
    | { kind: 'ppOnDamage'; oneMove?: true }
    /** Earns `amount` Exp. Points after taking damage. */
    | { kind: 'xpOnDamage'; amount: number }
    /** Earns `scalar` times the Exp. Points by the source; null when it gives no number. The engine reads EoS's own number, `BALANCE.exclusiveItems.expBoost`. */
    | { kind: 'xpScale'; scalar: number | null }
    /** Explosion damage: `one` takes 1, `half` halves it (`selfDestruct`: the source names its own Selfdestruct; EoS gives every such item that). */
    | { kind: 'explosionGuard'; mode: 'one' | 'half'; selfDestruct?: true }
    /** No damage from the weather. */
    | { kind: 'weatherDamageImmunity' }
    /** Reflects `fraction` of physical damage taken onto the attacker. */
    | { kind: 'physicalCounter'; fraction: number }
    /** Moves sometimes use no PP. */
    | { kind: 'ppSaver' }
    /** Foes drop Treasure Boxes more often. */
    | { kind: 'boxDropUp' }
    /** Foes drop Poké more often (here and in EoS: only the holder's knockouts leave any). */
    | { kind: 'pokeDropUp' }
    /** Thrown items bounce off. */
    | { kind: 'thrownBounce' }
    /** Protected from thrown items. */
    | { kind: 'thrownGuard' }
    /** HP-draining moves restore all the damage dealt, not half. */
    | { kind: 'drainFull' }
    /** Hidden Stairs spawn more often. */
    | { kind: 'hiddenStairsUp' }
    /** Kecleon Shops spawn more often. */
    | { kind: 'kecleonShopUp' }
    /** Damage taken from `category` moves is multiplied by `scalar`. */
    | { kind: 'damageTakenScale'; category: 'physical' | 'special'; scalar: number }
    /** A fatal hit sometimes leaves 1 HP. */
    | { kind: 'endureChance' }
    /** Sometimes warps away when HP is low. */
    | { kind: 'lowHpWarp' }
    /** The Long Toss status: a straight throw flies until something stops it. */
    | { kind: 'longToss' }
    /** Enemies attacking spend more PP. */
    | { kind: 'extraPpCost' }
    /** HP fully restored on each new floor. */
    | { kind: 'floorFullHeal' }
    /** `amount` PP restored to each move on each new floor. */
    | { kind: 'floorPpRestore'; amount: number }
    /** `amount` HP a turn while standing on water. */
    | { kind: 'waterRegen'; amount: number }
    /** Status conditions clear while standing on water. */
    | { kind: 'waterCure' }
    /** An attacker's movement speed sometimes drops a level when its hit lands. */
    | { kind: 'attackerSlow' }
    /** Its moves and thrown items pass through teammates. */
    | { kind: 'allyPassThrough' }
    /** Pickup activates more often (here: sometimes with full hands too). */
    | { kind: 'pickupUp' }
    /** Eating or drinking anything also restores some HP (EoS's list; the wiki says Berries and Apples). */
    | { kind: 'berryHeal' }
    /** A status move aimed at it is sometimes sent back at its user (EoS's rule; the wiki says the status is). */
    | { kind: 'statusReflect' }
    /** Sometimes turns Invisible when attacked. */
    | { kind: 'invisibleWhenHit' }
    /** Sometimes +1 movement speed when attacked. */
    | { kind: 'speedUpWhenHit' }
    /** Damage dealt multiplied by `scalar`. */
    | { kind: 'damageDealtScale'; scalar: number }
    /** The moves it uses on itself reach the rest of the party (EoS's rule; the wiki names stat-raising ones). */
    | { kind: 'statMovesShareParty' }
    /** Its type changes to one that resists the move it is hit by. */
    | { kind: 'typeShiftResist' }
    /** Enemy moves are sometimes reflected back. */
    | { kind: 'moveReflect' }
    /** Takes a teammate's Poison or Badly Poisoned and heals `heal` HP. */
    | { kind: 'absorbTeamPoison'; heal: number }
    /** The source sentence matched no kind above (the fidelity spec fails on one). */
    | { kind: 'unclassified'; text: string };

export type ExclusiveEffectKind = ExclusiveEffect['kind'];

export type EngineSupport = 'exists' | 'adapt' | 'new';

export interface EngineMapping {
    support: EngineSupport;
    /** Where the mechanic lives today, or what has to be built. */
    path: string;
}

/** The plan's engine map (doc 88 §4). A new kind does not compile until it has a row. */
export const EXCLUSIVE_EFFECT_ENGINE: Readonly<Record<Exclude<ExclusiveEffectKind, 'unclassified'>, EngineMapping>> = {
    statBoost: { support: 'exists', path: 'the bag hook (`exclusive-bag-hook.ts`): the stat and `addCombatBonus`, as a held band\'s, applied with a sign by `applyExclusiveGrant`' },
    maxHpBoost: { support: 'exists', path: 'the bag hook (`exclusive-bag-hook.ts`): `maxHp` and `hp` together, as `applyPermanentBoosts` does, HP held to the new max as it comes off (`applyExclusiveGrant`)' },
    weatherSpeed: { support: 'adapt', path: 'a held travel level, as Protosynthesis\'s: `exclusiveWeatherSpeeds` (`exclusive-mechanics.ts`), laid and lifted by `StatusEngine.syncHeldSpeed` with the floor weather; `clear` holds with no floor weather (`weatherHolds`)' },
    weatherEvasion: { support: 'exists', path: 'ability kind `weatherEvasion` (Sand Veil), given by the bag (`exclusive-mechanics.ts`) through `mechanicsOf` in `ability-engine.ts`; `clear` holds with no floor weather (`weatherHolds`)' },
    weatherStatusGuard: { support: 'adapt', path: 'ability kind `statusImmunity` over `all` with the item\'s weather, given by the bag (`exclusive-mechanics.ts`), as `weatherStatusImmunity`; `abilityBlocksStatus` reads a `clear` row through `weatherHolds`' },
    weatherDoubleStrike: { support: 'exists', path: 'ability kind `weatherDoubleStrike` (Swift Swim), given by the bag (`exclusive-mechanics.ts`) through `mechanicsOf` in `ability-engine.ts`; `clear` holds with no floor weather (`weatherHolds`)' },
    typeGuard: { support: 'adapt', path: 'ability kind `typeAbsorb` with no heal and no boost, given by the bag (`exclusive-mechanics.ts`) through `abilityAbsorbs` in `ability-engine.ts`; a bag `typeAbsorb` of the same type answers first' },
    typeAbsorb: { support: 'exists', path: 'ability kind `typeAbsorb` (Volt Absorb\'s heal), given by the bag (`exclusive-mechanics.ts`) through `mechanicsOf` in `ability-engine.ts`' },
    typeMatchupUp: { support: 'adapt', path: 'Scrappy\'s and Miracle Eye\'s neutral slot (EoS gives no multiplier): `exclusiveTypeMatchups` (`exclusive-mechanics.ts`), handed to `pmd-damage.ts` as `attackerMatchups` by `bagMatchupsOf` in `strike-inputs.ts`' },
    pierceScreens: { support: 'adapt', path: 'Infiltrator\'s Reflect and Light Screen half only: `exclusivePiercesScreens` (`exclusive-mechanics.ts`), read by `screenScalarFor` in `status-engine.ts`; Safeguard and Mist still hold' },
    ppBoost: { support: 'new', path: 'every PP slot\'s maximum, raised and lowered with the bag: `PPTracker.setItemPpBonus`, told by `TurnEngine.syncExclusiveGrants` (`exclusiveAmountOfKind`)' },
    critImmunity: { support: 'exists', path: 'ability kind `critImmunity` (Battle Armor), given by the bag (`exclusive-mechanics.ts`) through `mechanicsOf` in `ability-engine.ts`' },
    counterStatus: { support: 'adapt', path: 'beside the on-hit abilities, with EoS\'s chance and gates: `answerWithCounterStatus` (`exclusive-counter-status.ts`), called by `resolveDefenderOnHit` in `ability-engine.ts`; Shadow Hold and Constriction are `immobilized`, and Seal is the Seal Trap\'s (`seal-move.ts`)' },
    statusImmunity: { support: 'exists', path: 'ability kind `statusImmunity`, given by the bag (`exclusive-mechanics.ts`) through `mechanicsOf` in `ability-engine.ts`; `all` is every affliction a body does not lay on itself, and Seal, no `StatusType`, is `exclusiveBlocksSeal`, read by `seal-move.ts`' },
    weatherStatusImmunity: { support: 'adapt', path: 'ability kind `statusImmunity` over `all` with the item\'s weather, given by the bag (`exclusive-mechanics.ts`); `abilityBlocksStatus` reads a `clear` row through `weatherHolds`' },
    statDropImmunity: { support: 'exists', path: 'ability kind `statDropImmunity` (Clear Body), given by the bag (`exclusive-mechanics.ts`) through `mechanicsOf` in `ability-engine.ts`' },
    regenScale: { support: 'adapt', path: 'a scalar on the natural recovery interval, as Rain Dish\'s: `exclusiveRegenIntervalScalar` (`exclusive-mechanics.ts`), read by `TurnEngine.applyNaturalRegen`' },
    ppOnDamage: { support: 'new', path: '1 PP to one move that is missing some, on a chance, when damage leaves the holder standing: `TurnEngine.restorePpFromDamage`' },
    xpOnDamage: { support: 'adapt', path: 'beside the Joy Ribbon\'s `xpFromDamage`, a flat amount a hit: `CombatResolver.earnFromHit` (`exclusiveXpOnDamage`)' },
    xpScale: { support: 'new', path: 'the item\'s share added to an Exp. award beside Exp. Elite\'s: `exclusiveXpScalar` (`exclusive-mechanics.ts`), read by `TurnEngine.grantPartyExperience`' },
    explosionGuard: { support: 'new', path: '`guardExplosion` (`move-rules/explosion.ts`), the last step of an explosion\'s damage: on a move through `strikeDamageContext`, on its user in `CombatResolver.catchUserInBlast`, and on a trap\'s blast and Aftermath through `shieldedBlast` (`explosion-blast.ts`)' },
    weatherDamageImmunity: { support: 'adapt', path: 'ability kind `weatherChipImmunity` (Overcoat), given by the bag (`exclusive-mechanics.ts`) through `mechanicsOf` in `ability-engine.ts`' },
    physicalCounter: { support: 'adapt', path: 'the `counter` status (Counter) as a permanent share: `exclusiveCounter` (`exclusive-mechanics.ts`), answered in `CombatResolver.reflectDamage` when no reactive state answers' },
    ppSaver: { support: 'exists', path: 'IQ skill PP Saver: `iqPpSaver` in `iq-skills.ts` also answers for the bag (`exclusivePpSaver`), one `PP_SAVER_CHANCE` roll with or without the skill' },
    boxDropUp: { support: 'adapt', path: 'the Treasure Box roll\'s chance, multiplied for the Pokémon that made the knockout: `exclusiveBoxDropScalar` (`exclusive-mechanics.ts`), read by `TurnEngine.rollTreasureBoxDrop`' },
    pokeDropUp: { support: 'new', path: 'a foe the holder knocks out sometimes leaves one of the floor\'s Poké piles, when it left no box: `TurnEngine.rollPokeDrop`' },
    thrownBounce: { support: 'adapt', path: '`throwReach` (`exclusive-throw-guard.ts`), read by both halves of a throw in `item-use-handler.ts`: the item goes back towards its thrower' },
    thrownGuard: { support: 'adapt', path: '`throwReach` (`exclusive-throw-guard.ts`), read by both halves of a throw in `item-use-handler.ts`: the throw misses' },
    drainFull: { support: 'new', path: 'the draining move\'s heal in `CombatResolver`: all the damage dealt in place of the move\'s share; Liquid Ooze still takes the share' },
    hiddenStairsUp: { support: 'adapt', path: 'the hidden staircase\'s seeded hash against a higher chance: `floorHasHiddenStairs`, told by the run\'s `FloorBoosts` (`exclusive-floor-boosts.ts`)' },
    kecleonShopUp: { support: 'adapt', path: 'a higher `kecleon_shop_chance` in `dungeon-generator.ts` (`kecleonShopBoost`), told by the run\'s `FloorBoosts` (`exclusive-floor-boosts.ts`)' },
    damageTakenScale: { support: 'adapt', path: 'the `reflect` / `lightScreen` halving, as a permanent source: `exclusiveDamageTakenScalar` (`exclusive-mechanics.ts`), the `bagTakenScalar` layer of `landedDamage`, which Brick Break and a pierce do not pass; it and a screen never let less than half through together' },
    endureChance: { support: 'adapt', path: 'the Endure status\'s 1 HP, on a chance and from any HP, where `CombatResolver` settles a fatal hit' },
    lowHpWarp: { support: 'adapt', path: 'Emergency Exit\'s warp (`warpEntity`), on a chance at low HP: `answerStruckHolder` (`exclusive-on-hit.ts`), made by `CombatResolver.itemWarp` once the strike is over' },
    longToss: { support: 'new', path: 'the flight\'s range (`throwRangeOf` in `item-throw-path.ts`), as EoS reads the item beside its Long Toss status; this game has no other source of it, so no `StatusType`' },
    extraPpCost: { support: 'exists', path: 'ability kind `extraPpCost` (Pressure\'s `extra`), given by the bag (`exclusive-mechanics.ts`) through `mechanicsOf` in `ability-engine.ts`' },
    floorFullHeal: { support: 'new', path: 'full HP as a floor begins, not on a resumed one: `TurnEngine.applyFloorEntryItems`' },
    floorPpRestore: { support: 'new', path: 'PP to each move as a floor begins, after Deep Breather: `TurnEngine.applyFloorEntryItems`' },
    waterRegen: { support: 'new', path: 'HP at the end of each turn on a water tile: `TurnEngine.applyWaterItems`' },
    waterCure: { support: 'new', path: 'every affliction off at the end of each turn on a water tile: `TurnEngine.applyWaterItems`' },
    attackerSlow: { support: 'adapt', path: 'a timed travel level off the attacker, on a chance: `answerStruckHolder` (`exclusive-on-hit.ts`)' },
    allyPassThrough: { support: 'new', path: 'a line move\'s walk (`RangeResolver`) and a throw\'s flight (`itemThrowPath`, beside Gap Prober) step past teammates' },
    pickupUp: { support: 'adapt', path: 'Pickup (`floorEntryPickup`) with full hands, on a chance, into the Treasure Bag: `TurnEngine.applyFullHandsPickup`' },
    berryHeal: { support: 'new', path: 'a flat heal beside Cheek Pouch\'s, on everything eaten or drunk: `eatingHeals` in `item-use-handler.ts`' },
    statusReflect: { support: 'adapt', path: 'Magic Bounce\'s bounce of a `reflectable` status move, on a chance: `CombatResolver.itemTurnsMove` (EoS bounces the move, not a status already taken)' },
    invisibleWhenHit: { support: 'adapt', path: 'the `invisible` status, on a chance when hit: `answerStruckHolder` (`exclusive-on-hit.ts`)' },
    speedUpWhenHit: { support: 'adapt', path: 'a timed travel level, on a chance when hit: `answerStruckHolder` (`exclusive-on-hit.ts`)' },
    damageDealtScale: { support: 'adapt', path: 'a damage multiplier: `exclusiveDamageDealtScalar` (`exclusive-mechanics.ts`), the `bagDealtScalar` layer of `landedDamage`' },
    statMovesShareParty: { support: 'new', path: 'a move used on the user lands on the team on the floor too: `CombatResolver.selfMoveShare`, for the moves `isSharedSelfMove` names' },
    typeShiftResist: { support: 'new', path: 'Conversion 2\'s table after each hit: `exclusive-type-shift.ts` writes the body\'s one type (`EntityStats.typeShift`), and `retypedContext` (`live-types.ts`) tells `pmd-damage.ts`, which builds a body from its species' },
    moveReflect: { support: 'adapt', path: 'EoS\'s Mirror Move state, on a chance: `CombatResolver.itemTurnsMove`; the move lands on its user' },
    absorbTeamPoison: { support: 'new', path: 'the team\'s poison off and the holder\'s HP back at the end of a turn: `TurnEngine.absorbTeamPoison`' },
};
