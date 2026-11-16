import type { StatusType } from '../../../features/dungeon/lib/turn-system/entity-types';
import type { TypeName } from '@pkmn/data';
import { BALANCE } from '../../config/balance.config';

const ABILITY_TUNING = BALANCE.abilities;

/**
 * PMD ("Explorers of Sky") ability effects, transcribed from the in-game
 * ability descriptions. This is the PMD-authentic source of truth for BOTH:
 *
 *   1. The description text shown in the hub info boxes (preferred over the
 *      mainline @pkmn `shortDesc`, which describes the console-game effect).
 *   2. The structured `mechanic` spec the combat/status engine reads to make
 *      the ability actually fire in the dungeon (doc: authority buckets — an
 *      ability effect is bucket-1 deterministic off the seeded RNG, or
 *      bucket-3 when it inflicts status/damage that must stay host-authoritative).
 *
 * IMPORTANT — damage-path abilities (`kind: 'smogonDamage'`) are handled in
 * pmd-damage.ts, via one of two routes:
 *   - State-FREE modifiers (Thick Fat, Filter, Solid Rock, Tinted Lens,
 *     Huge/Pure Power, Hustle, Flower Gift, Solar Power, Download, Unaware)
 *     flow straight through @smogon/calc from the ability name.
 *   - State-DEPENDENT ones are EXPLICIT PMD modifiers in pmd-damage.ts,
 *     because the calc never sees live HP/status (the Torrent-never-fired
 *     bug): pinch quartet (Blaze/Torrent/Overgrow/Swarm ×2 under 25% HP),
 *     Guts (×2 physical while statused), Marvel Scale (÷1.5 physical while
 *     statused), Intimidate (×0.8 incoming physical — PMD's flat effect,
 *     not mainline's on-entry drop). Engine-side HP gates (Defeatist,
 *     Multiscale) work because combat-resolver now passes both HP fractions.
 *   Three more are explicit modifiers rather than by-name ones, because the
 *     calc cannot see what they key off: Scrappy (pmd-damage re-reads the
 *     type chart to build PMD's 1.4×/0.7× scale, which walks straight past
 *     whatever the calc decided about Ghosts) and Plus/Minus (needs a live
 *     ally on the floor). Rivalry is the opposite case and worth the warning:
 *     the calc DOES implement it, and reads a gender it invents from the
 *     species when none is given, so the fix was to feed it the real one —
 *     an explicit modifier on top would have doubled a multiplier that was
 *     already firing.
 *   Either way the tag means: damage path owns it, never re-apply here.
 *
 * ## `none` vs `declined`
 *
 * `none` means "some OTHER system owns this" and is down to Levitate alone
 * (terrain traversal). Everything this engine will not model carries
 * `kind: 'declined'` WITH a reason, which the wiki prints: seven abilities,
 * for three kinds of reason — no live per-entity typing or ability in the
 * damage path (Color Change, Forecast, Trace), no synchronous spawn path
 * (Illuminate), and the three whose own Explorers of Sky description reads
 * "Effectively useless" (Anticipation, Forewarn, Frisk). A reader can tell
 * "not built yet" from "will not be built, here is why" without leaving the
 * table.
 *
 * Run Away and Stench used to make nine, both declined for want of a
 * Terrified condition. G4d built one (doc 30 §1.1), so both now fire — which
 * is the shape this list is meant to have: a declined reason names a missing
 * PIECE, and building the piece is what takes the row off the list.
 *
 * Abilities absent from this table (e.g. Technician, No Guard, Sniper, Iron
 * Fist, Adaptability, Mold Breaker — gen-5+ or gen-4 mons not covered by the
 * classic PMD list) fall back to the mainline @pkmn `shortDesc` for text and
 * to @smogon for any damage effect.
 */

export type PMDAbilityMechanic =
    /**
     * Not a battle effect at all — the ability is resolved by some OTHER
     * system and never reaches this engine. Levitate (terrain traversal) is
     * the only one; the wiki names it explicitly rather than counting it as
     * missing. Anything genuinely unimplemented is `declined` instead.
     */
    | { kind: 'none' }
    /**
     * Deliberately NOT modelled, with the reason stated. The distinction from
     * an unimplemented ability is the whole point of this kind: "does nothing,
     * on purpose, because X" is an answer, and the wiki prints `reason`
     * verbatim beside the ability instead of counting it as a gap. Use it for
     * the two honest cases only:
     *  - the engine has no system the effect could act on (no live per-entity
     *    typing in the damage path);
     *  - the effect is meaningless here, including the several whose own
     *    Explorers of Sky description reads "Effectively useless."
     */
    | { kind: 'declined'; reason: string }
    /** Damage effect already applied by @smogon/calc — documented, not re-applied. */
    | { kind: 'smogonDamage' }
    /**
     * When the holder is damaged by a physical/contact attacker, roll `chance`
     * to inflict `status` on that attacker (Static, Poison Point, Flame Body…).
     * `physicalOnly` narrows it to physical hits (Cute Charm), and the holder
     * goes in as the status SOURCE, which is what lets an infatuation know who
     * charmed it (and refuse a same-gender or genderless pairing).
     */
    | { kind: 'contactStatus'; status: StatusType; chance: number; physicalOnly?: boolean }
    /** Effect Spore: contact rolls one of several statuses at `chance` total. */
    | { kind: 'contactStatusAny'; statuses: StatusType[]; chance: number }
    /**
     * When the holder is damaged by a physical attacker, the attacker loses HP
     * equal to `fraction` of the damage dealt (Rough Skin).
     */
    | { kind: 'contactRecoil'; fraction: number }
    /**
     * The holder is immune to `moveType` moves; on being hit it instead heals
     * (`heal`) and/or boosts a stat (`boostStat`) — Volt/Water Absorb, Flash
     * Fire, Lightning Rod, Storm Drain. Levitate (Ground) is handled separately
     * by terrain-traversal.
     */
    | { kind: 'typeAbsorb'; moveType: TypeName; heal?: boolean; boostStat?: 'spa'; boostStages?: number }
    /** The holder can never be afflicted by these statuses (Limber, Insomnia…). */
    | { kind: 'statusImmunity'; statuses: StatusType[] }
    /** The holder's stats can't be lowered by opponents (Clear Body, White Smoke…). */
    | { kind: 'statDropImmunity'; only?: 'atk' | 'accuracy' }
    /** The holder can never be struck by a critical hit (Battle/Shell Armor). */
    | { kind: 'critImmunity' }
    /** On floor entry (and every 36 turns) the holder sets the floor weather. */
    | { kind: 'weatherSetter'; weather: 'rain' | 'sun' | 'sandstorm' | 'hail' | 'clear' }
    /** Survives an otherwise-lethal hit with 1 HP when at full HP (Sturdy). */
    | { kind: 'surviveOHKO' }
    /** On faint, explode for area damage (Aftermath). */
    | { kind: 'faintExplode' }
    /** Every `everyTurns` turns on the floor, the holder gains a speed stage (Speed Boost). */
    | { kind: 'speedBoost'; everyTurns: number }
    /** At end of turn, `chance` to cure all status conditions (Shed Skin). */
    | { kind: 'endTurnCure'; chance: number }
    /** Permanent accuracy stage bonus (Compoundeyes = +2). */
    | { kind: 'accuracyBoost'; stages: number }
    /** When the holder contracts a status, mirror it to adjacent foes (Synchronize). */
    | { kind: 'synchronize' }
    /** When damaged, `chance` to immobilise the attacker (Arena Trap / Shadow Tag / Magnet Pull). */
    | { kind: 'immobiliseAttacker'; chance: number; onlyType?: TypeName }
    /** Additive crit-rate bonus on the holder's own attacks (Super Luck). */
    | { kind: 'critBoost'; bonus: number }
    /** Being struck by a crit slams the holder's offenses to max stage (Anger Point). */
    | { kind: 'critMaxOffense' }
    /** The holder's own recoil moves cost it nothing (Rock Head). */
    | { kind: 'noRecoil' }
    /** An HP-drain against the holder damages the drainer instead (Liquid Ooze). */
    | { kind: 'reverseDrain' }
    /** Move secondary effects never land on the holder (Shield Dust). */
    | { kind: 'secondaryImmunity' }
    /** The holder's own move secondaries roll at `scalar`× their chance (Serene Grace). */
    | { kind: 'secondaryChanceScalar'; scalar: number }
    /** Every stat-stage change ON the holder is multiplied (Simple). */
    | { kind: 'statChangeScalar'; scalar: number }
    /** Only super-effective (or typeless) damage reaches the holder (Wonder Guard). */
    | { kind: 'superEffectiveOnly' }
    /** Moves carrying this dex flag cannot touch the holder (Soundproof). */
    | { kind: 'moveFlagImmunity'; flag: 'sound' }
    /** Sleep-family durations rolled on the holder are scaled (Early Bird). */
    | { kind: 'sleepDurationScalar'; scalar: number }
    /** No affliction on the holder outlasts `turns` (Natural Cure). */
    | { kind: 'statusDurationCap'; turns: number }
    /** In `weather` the holder's afflictions clear at end of turn (Hydration). */
    | { kind: 'weatherCure'; weather: string }
    /** Cringing raises the holder's movement speed a level (Steadfast). */
    | { kind: 'cringeSpeedBoost' }
    /** In `weather` the holder's natural regen interval is scaled (Rain Dish). */
    | { kind: 'weatherRegen'; weather: string; intervalScalar: number }
    /** In `weather` the holder carries bonus evasion stages (Sand Veil). */
    | { kind: 'weatherEvasion'; weather: string; stages: number }
    /** While confused the holder carries bonus evasion stages (Tangled Feet). */
    | { kind: 'confusedEvasion'; stages: number }
    /** In `weather` the holder's attack repeats once, free (Chlorophyll / Swift Swim). */
    | { kind: 'weatherDoubleStrike'; weather: string }
    /** Attacking the holder costs the attacker `extra` further PP (Pressure). */
    | { kind: 'extraPpCost'; extra: number }
    /** The holder cannot be warped off its tile (Suction Cups). */
    | { kind: 'warpImmunity' }
    /** The holder never has its held item shaken loose (Sticky Hold). */
    | { kind: 'itemAnchor' }
    /** Losing the held item raises the holder's movement speed (Unburden). */
    | { kind: 'unburdenSpeed' }
    /** No explosion resolves while the holder stands on the floor (Damp). */
    | { kind: 'suppressExplosions' }
    /** Casting a move leaves the holder unable to act next turn (Truant). */
    | { kind: 'pauseAfterMove' }
    /** Sleeping entities within `radius` bleed every turn (Bad Dreams). */
    | { kind: 'sleepAura'; damage: number; radius: number }
    /** An empty-handed holder finds a floor item on entry (Pickup). */
    | { kind: 'floorEntryPickup' }
    /**
     * Run Away: taking a hit that leaves the holder under `hpFraction` of its
     * maximum makes it Terrified (doc 30 §1.1, G4d). Its own description
     * exempts the team LEADER, and so does the engine — the one Pokémon the
     * player is steering must never have its attack taken away by an ability
     * it did not choose to bring.
     *
     * A kind of its own rather than a `contactStatus` aimed at the holder:
     * that one rolls a chance against the ATTACKER, and this is a certainty
     * about the DEFENDER. Sharing the row would have made both unreadable.
     */
    | { kind: 'pinchTerrify'; hpFraction: number };

export interface PMDAbilityEffect {
    /** Canonical @pkmn ability name (matches species.abilities values). */
    name: string;
    /** Verbatim PMD (Explorers of Sky) description text. */
    pmdDesc: string;
    /** Structured effect the engine reads (Phase 2 mechanics). */
    mechanic: PMDAbilityMechanic;
}

/** Keyed by the @pkmn ability name (exact casing from species.abilities). */
export const PMD_ABILITY_EFFECTS: Record<string, PMDAbilityEffect> = {
    Aftermath: {
        name: 'Aftermath',
        pmdDesc: 'When this Pokémon is defeated a small explosion occurs.',
        mechanic: { kind: 'faintExplode' },
    },
    'Air Lock': {
        name: 'Air Lock',
        pmdDesc: 'When this Pokémon enters the floor and every 36 turns thereafter, the weather becomes Clear.',
        mechanic: { kind: 'weatherSetter', weather: 'clear' },
    },
    'Anger Point': {
        name: 'Anger Point',
        pmdDesc: 'When this Pokémon is struck by a critical hit, its Attack and Sp. Atk. are boosted to the maximum stage.',
        mechanic: { kind: 'critMaxOffense' },
    },
    Anticipation: {
        name: 'Anticipation',
        pmdDesc: 'Effectively useless.',
        mechanic: {
            kind: 'declined',
            reason: 'Its own Explorers of Sky description is "Effectively useless." There is nothing to build.',
        },
    },
    'Arena Trap': {
        name: 'Arena Trap',
        pmdDesc: "When another Pokémon deals damage to the wielder, if the attacker isn't immune to Ground moves, they may become immobilized (12% chance).",
        mechanic: { kind: 'immobiliseAttacker', chance: 0.12, onlyType: 'Ground' },
    },
    'Bad Dreams': {
        name: 'Bad Dreams',
        pmdDesc: "Pokémon in the vicinity of the wielder, when they're asleep, suffer damage every turn.",
        mechanic: {
            kind: 'sleepAura',
            damage: ABILITY_TUNING.badDreamsDamage,
            radius: ABILITY_TUNING.badDreamsRadius,
        },
    },
    'Battle Armor': {
        name: 'Battle Armor',
        pmdDesc: 'The wielder of this ability will never suffer a critical hit.',
        mechanic: { kind: 'critImmunity' },
    },
    Blaze: {
        name: 'Blaze',
        pmdDesc: "When this Pokémon falls under 25% HP, the power of the Pokémon's Fire-type moves doubles.",
        mechanic: { kind: 'smogonDamage' },
    },
    Chlorophyll: {
        name: 'Chlorophyll',
        pmdDesc: 'When it is Sunny, after the wielder of this ability attacks, it will use the same attack a second time. No extra PP is consumed.',
        mechanic: { kind: 'weatherDoubleStrike', weather: 'sunny' },
    },
    'Clear Body': {
        name: 'Clear Body',
        pmdDesc: "This Pokémon's stats cannot be lowered by its opponents.",
        mechanic: { kind: 'statDropImmunity' },
    },
    'Cloud Nine': {
        name: 'Cloud Nine',
        pmdDesc: 'When this Pokémon enters the floor and every 36 turns thereafter, the weather becomes Clear.',
        mechanic: { kind: 'weatherSetter', weather: 'clear' },
    },
    'Color Change': {
        name: 'Color Change',
        pmdDesc: 'When this Pokémon is attacked, it will adapt the type of the attack used against it provided the move deals any damage.',
        // Retyping an entity cannot reach damage here: pmd-damage.ts builds
        // both sides from the SPECIES name, and type effectiveness is read off
        // the species' own types, not `stats.types`. A Color Change that
        // flipped `stats.types` would change the AI's move scoring and the
        // weather chip immunity while every damage roll carried on as before —
        // an ability that half-works reads as a bug, so it does not fire.
        mechanic: {
            kind: 'declined',
            reason: 'The damage calculator is handed the species, and reads its types from there, so a live type change cannot reach a damage roll.',
        },
    },
    'Compound Eyes': {
        name: 'Compound Eyes',
        pmdDesc: 'This Pokémon has a permanent boost of two stages to its Accuracy.',
        mechanic: { kind: 'accuracyBoost', stages: 2 },
    },
    'Cute Charm': {
        name: 'Cute Charm',
        pmdDesc: 'When this Pokémon suffers from a physical attack that deals damage, there is a 12% chance that the attacker will become infatuated.',
        // The holder is the status SOURCE, so StatusEngine's gender rule
        // applies: a same-gender or genderless attacker shrugs it off.
        mechanic: {
            kind: 'contactStatus',
            status: 'infatuation',
            chance: ABILITY_TUNING.cuteCharmChance,
            physicalOnly: true,
        },
    },
    Damp: {
        name: 'Damp',
        pmdDesc: 'Explosions cannot occur while this Pokémon is on the floor.',
        mechanic: { kind: 'suppressExplosions' },
    },
    Download: {
        name: 'Download',
        pmdDesc: 'When this Pokémon attacks, it will boost its Attack by one stage if the foe has lower Defense than Sp. Def., and boost its Sp. Atk. instead in the opposite case.',
        mechanic: { kind: 'smogonDamage' },
    },
    Drizzle: {
        name: 'Drizzle',
        pmdDesc: 'When this Pokémon enters the floor and every 36 turns thereafter, the weather becomes Rain.',
        mechanic: { kind: 'weatherSetter', weather: 'rain' },
    },
    Drought: {
        name: 'Drought',
        pmdDesc: 'When this Pokémon enters the floor and every 36 turns thereafter, the weather becomes Sunny.',
        mechanic: { kind: 'weatherSetter', weather: 'sun' },
    },
    'Early Bird': {
        name: 'Early Bird',
        pmdDesc: 'This Pokémon wakes up faster than normal from sleeping statuses.',
        mechanic: { kind: 'sleepDurationScalar', scalar: ABILITY_TUNING.earlyBirdSleepScalar },
    },
    'Effect Spore': {
        name: 'Effect Spore',
        pmdDesc: 'When this Pokémon is struck by a physical move and suffers damage, it has a 12% chance to paralyze, poison, or put the attacker to sleep.',
        mechanic: { kind: 'contactStatusAny', statuses: ['paralysis', 'poison', 'sleep'], chance: 0.12 },
    },
    Filter: {
        name: 'Filter',
        pmdDesc: 'This Pokémon takes 3/4 of the normal damage from super-effective moves.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Flame Body': {
        name: 'Flame Body',
        pmdDesc: 'When this Pokémon is struck by another and suffers damage, the attacker has a 12% chance to become burned.',
        mechanic: { kind: 'contactStatus', status: 'burn', chance: 0.12 },
    },
    'Flash Fire': {
        name: 'Flash Fire',
        pmdDesc: 'This Pokémon is immune to all Fire-type moves. When suffering a Fire attack, the wielder will raise one stage (up to two total) in its Sp. Atk. stat.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Fire', boostStat: 'spa', boostStages: 1 },
    },
    'Flower Gift': {
        name: 'Flower Gift',
        pmdDesc: "When this Pokémon attacks during Sunny weather, it has an Attack stage boost of one. If this Pokémon or an ally is attacked during Sunny weather, their Sp. Def. is boosted by one stage.",
        mechanic: { kind: 'smogonDamage' },
    },
    Forecast: {
        name: 'Forecast',
        pmdDesc: 'This Pokémon changes type depending on the weather on the floor.',
        // Same wall as Color Change: the damage path types both sides from
        // the species. Castform's three forms are also separate species rows,
        // and swapping an entity's species mid-floor is a sprite/atlas change,
        // not a stat one.
        mechanic: {
            kind: 'declined',
            reason: 'Same reason as Color Change — the damage calculator types both sides from the species, so a weather-driven retype would change nothing that hurts.',
        },
    },
    Forewarn: {
        name: 'Forewarn',
        pmdDesc: 'Effectively useless.',
        mechanic: {
            kind: 'declined',
            reason: 'Its own Explorers of Sky description is "Effectively useless." There is nothing to build.',
        },
    },
    Frisk: {
        name: 'Frisk',
        pmdDesc: 'Effectively useless.',
        mechanic: {
            kind: 'declined',
            reason: 'Its own Explorers of Sky description is "Effectively useless." There is nothing to build.',
        },
    },
    Guts: {
        name: 'Guts',
        pmdDesc: 'If this Pokémon is burned, paralyzed, or poisoned, then its Attack stat is doubled. (The Burn stat drop is ignored.)',
        mechanic: { kind: 'smogonDamage' },
    },
    'Huge Power': {
        name: 'Huge Power',
        pmdDesc: "When this Pokémon attacks, there's a 33% chance that it will deal 50% extra damage.",
        mechanic: { kind: 'smogonDamage' },
    },
    Hustle: {
        name: 'Hustle',
        pmdDesc: 'This Pokémon has its Attack stat raised by 50% during damage calculation, but physical moves are less accurate.',
        mechanic: { kind: 'smogonDamage' },
    },
    Hydration: {
        name: 'Hydration',
        pmdDesc: 'This Pokémon cures its status problems when it is Raining.',
        mechanic: { kind: 'weatherCure', weather: 'rain' },
    },
    'Hyper Cutter': {
        name: 'Hyper Cutter',
        pmdDesc: "This Pokémon will never have its Attack lowered by opponents' move or Ability effects.",
        mechanic: { kind: 'statDropImmunity', only: 'atk' },
    },
    Illuminate: {
        name: 'Illuminate',
        pmdDesc: 'When this Pokémon suffers damage, a wild Pokémon appears on the floor off-screen if less than 10 foes are on the floor.',
        // The only way to put a mob on the board mid-floor is the trap
        // summon, which is async (it loads the sprite atlas before the
        // spawn) and host-only. This fires from inside a synchronous damage
        // resolution, where there is nothing to await it with — and a hit
        // that quietly queued a spawn for later would not be this ability.
        mechanic: {
            kind: 'declined',
            reason: 'Spawning a wild Pokémon needs the asynchronous, host-only summon path, and this fires in the middle of a damage roll that cannot wait for it.',
        },
    },
    Immunity: {
        name: 'Immunity',
        pmdDesc: 'This Pokémon cannot become poisoned or badly poisoned.',
        mechanic: { kind: 'statusImmunity', statuses: ['poison', 'badPoison'] },
    },
    'Inner Focus': {
        name: 'Inner Focus',
        pmdDesc: 'This Pokémon cannot be made to cringe.',
        mechanic: { kind: 'statusImmunity', statuses: ['cringe'] },
    },
    Insomnia: {
        name: 'Insomnia',
        pmdDesc: 'This Pokémon will never fall asleep, nap, yawn, or have a nightmare.',
        mechanic: { kind: 'statusImmunity', statuses: ['sleep', 'yawn'] },
    },
    Intimidate: {
        name: 'Intimidate',
        pmdDesc: 'Physical attackers deal 80% their normal amount of damage against this Pokémon.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Keen Eye': {
        name: 'Keen Eye',
        pmdDesc: "Opposing Pokémon cannot lower this Pokémon's accuracy.",
        mechanic: { kind: 'statDropImmunity', only: 'accuracy' },
    },
    Levitate: {
        name: 'Levitate',
        pmdDesc: 'This Pokémon becomes immune to Ground type moves.',
        mechanic: { kind: 'none' }, // handled by terrain-traversal.ts (airborne)
    },
    'Lightning Rod': {
        name: 'Lightning Rod',
        pmdDesc: 'When an Electric-type move is used in the same room as the wielder, the attack is negated and the wielder gets a one stage boost in Sp. Atk.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Electric', boostStat: 'spa', boostStages: 1 },
    },
    Limber: {
        name: 'Limber',
        pmdDesc: 'This Pokémon is immune to paralysis.',
        mechanic: { kind: 'statusImmunity', statuses: ['paralysis'] },
    },
    'Liquid Ooze': {
        name: 'Liquid Ooze',
        pmdDesc: 'If this Pokémon is struck by an HP-draining effect, the draining Pokémon is damaged instead of healed.',
        mechanic: { kind: 'reverseDrain' },
    },
    'Magma Armor': {
        name: 'Magma Armor',
        pmdDesc: 'This Pokémon cannot become frozen.',
        mechanic: { kind: 'statusImmunity', statuses: ['freeze'] },
    },
    'Magnet Pull': {
        name: 'Magnet Pull',
        pmdDesc: 'If a Steel-type Pokémon deals damage to the wielder, then they have a 12% chance to become immobilized.',
        mechanic: { kind: 'immobiliseAttacker', chance: 0.12, onlyType: 'Steel' },
    },
    'Marvel Scale': {
        name: 'Marvel Scale',
        pmdDesc: 'When this Pokémon has a status ailment, its Defense stat is 50% higher.',
        mechanic: { kind: 'smogonDamage' },
    },
    Minus: {
        name: 'Minus',
        pmdDesc: "If this Pokémon has an ally on the floor with the Plus ability, this Pokémon's Sp. Atk. is boosted by 50%.",
        // Paired with Plus below — the damage path owns the ×1.5 (an explicit
        // PMD modifier, because @smogon/calc's Plus/Minus needs a live ally
        // it has no way to see). ability-engine decides whether the partner
        // is actually on the floor.
        mechanic: { kind: 'smogonDamage' },
    },
    'Natural Cure': {
        name: 'Natural Cure',
        pmdDesc: "This Pokémon's status ailments last less time and recover naturally, lasting at maximum five turns.",
        mechanic: { kind: 'statusDurationCap', turns: ABILITY_TUNING.naturalCureMaxTurns },
    },
    Oblivious: {
        name: 'Oblivious',
        pmdDesc: 'This Pokémon is unable to become infatuated.',
        // 'none' until G4b, for the honest reason that there was no
        // infatuation to be immune to. Now there is, and the immunity rides
        // the same statusImmunity chokepoint every other one does.
        mechanic: { kind: 'statusImmunity', statuses: ['infatuation'] },
    },
    Overgrow: {
        name: 'Overgrow',
        pmdDesc: 'Whenever this Pokémon falls under 25% HP, its Grass moves will deal double damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Own Tempo': {
        name: 'Own Tempo',
        pmdDesc: 'This Pokémon cannot become confused.',
        mechanic: { kind: 'statusImmunity', statuses: ['confusion'] },
    },
    Pickup: {
        name: 'Pickup',
        pmdDesc: 'When this Pokémon enters a floor, provided it is not holding any item, it will pick up an item.',
        mechanic: { kind: 'floorEntryPickup' },
    },
    Plus: {
        name: 'Plus',
        pmdDesc: "If this Pokémon has an ally on the floor with the Minus ability, this Pokémon's Sp. Atk. is boosted by 50%.",
        /** See Minus — the pair is one modifier, applied in pmd-damage.ts. */
        mechanic: { kind: 'smogonDamage' },
    },
    'Poison Point': {
        name: 'Poison Point',
        pmdDesc: 'When this Pokémon suffers damage from another Pokémon, there is a 12% chance that the attacker will become poisoned.',
        mechanic: { kind: 'contactStatus', status: 'poison', chance: 0.12 },
    },
    Pressure: {
        name: 'Pressure',
        pmdDesc: 'When this Pokémon is attacked, the attacker consumes one more PP than normal.',
        mechanic: { kind: 'extraPpCost', extra: ABILITY_TUNING.pressureExtraPp },
    },
    'Pure Power': {
        name: 'Pure Power',
        pmdDesc: "When this Pokémon attacks, there's a 33% chance that it will deal 50% extra damage.",
        mechanic: { kind: 'smogonDamage' },
    },
    'Rain Dish': {
        name: 'Rain Dish',
        pmdDesc: 'This Pokémon recovers its HP faster than normal during Rainy weather.',
        mechanic: {
            kind: 'weatherRegen',
            weather: 'rain',
            intervalScalar: ABILITY_TUNING.rainDishRegenScalar,
        },
    },
    Rivalry: {
        name: 'Rivalry',
        pmdDesc: 'Deals extra damage to Pokémon of the same gender and less to the opposite gender.',
        // @smogon/calc's own Rivalry, made correct rather than replaced. It
        // was already firing — a Pokemon built without a gender inherits its
        // SPECIES' default one, so a holder collected a multiplier off two
        // invented genders — which is exactly why an explicit PMD modifier
        // would have been the wrong fix: it would have squared it. The real
        // genders (turn-system/gender.ts) now ride in on the damage context,
        // and a genderless side switches the ability off, as it should.
        mechanic: { kind: 'smogonDamage' },
    },
    'Rock Head': {
        name: 'Rock Head',
        pmdDesc: 'This Pokémon suffers no damage from recoil moves like Double-Edge and Flare Blitz.',
        mechanic: { kind: 'noRecoil' },
    },
    'Rough Skin': {
        name: 'Rough Skin',
        pmdDesc: 'When this Pokémon suffers damage from another Pokémon, the attacker will lose HP equal to half the damage dealt.',
        mechanic: { kind: 'contactRecoil', fraction: 0.5 },
    },
    'Run Away': {
        name: 'Run Away',
        pmdDesc: 'When this Pokémon has less than 50% HP, provided it is not the team leader, it becomes Terrified.',
        // Declined until G4d, for want of the state this line needs. Terrified
        // exists now (doc 30 §1.1) and means the half of EoS's condition this
        // engine can express — too frightened to attack. It does not flee:
        // there is still no fleeing AI, and inventing one would be a second
        // ticket wearing this ability's name. The description above is the
        // shipped EoS text and is unchanged, because it describes what lands.
        mechanic: { kind: 'pinchTerrify', hpFraction: BALANCE.runAwayHpFraction },
    },
    'Sand Stream': {
        name: 'Sand Stream',
        pmdDesc: 'When this Pokémon enters the floor and every 36 turns thereafter, the weather becomes Sandstorm.',
        mechanic: { kind: 'weatherSetter', weather: 'sandstorm' },
    },
    'Sand Veil': {
        name: 'Sand Veil',
        pmdDesc: 'During Sandstorm weather, this Pokémon has an automatic boost in Evasion of two stages.',
        mechanic: {
            kind: 'weatherEvasion',
            weather: 'sandstorm',
            stages: ABILITY_TUNING.sandVeilEvasionStages,
        },
    },
    Scrappy: {
        name: 'Scrappy',
        pmdDesc: 'Wielders of this Ability can hit Ghost Pokémon with Normal- and Fighting-type moves.',
        // Explicit PMD modifier, not the calc's own: pmd-damage reads the
        // type chart itself to build its 1.4×/0.7× PMD effectiveness, and
        // that read bypasses whatever @smogon/calc did about Scrappy.
        mechanic: { kind: 'smogonDamage' },
    },
    'Serene Grace': {
        name: 'Serene Grace',
        pmdDesc: 'Moves used by this Pokémon have an extra chance to dole out any of their extra effects.',
        mechanic: { kind: 'secondaryChanceScalar', scalar: ABILITY_TUNING.sereneGraceScalar },
    },
    'Shadow Tag': {
        name: 'Shadow Tag',
        pmdDesc: 'When another Pokémon damages the wielder, the attacker has a 12% chance to become immobilized.',
        mechanic: { kind: 'immobiliseAttacker', chance: 0.12 },
    },
    'Shed Skin': {
        name: 'Shed Skin',
        pmdDesc: "At the end of this Pokémon's turn, it has a 50% chance to heal all of its status problems.",
        mechanic: { kind: 'endTurnCure', chance: 0.5 },
    },
    'Shell Armor': {
        name: 'Shell Armor',
        pmdDesc: 'This Pokémon cannot suffer the effects of a critical hit.',
        mechanic: { kind: 'critImmunity' },
    },
    'Shield Dust': {
        name: 'Shield Dust',
        pmdDesc: 'The additional effects of damaging moves will not affect this Pokémon.',
        mechanic: { kind: 'secondaryImmunity' },
    },
    Simple: {
        name: 'Simple',
        pmdDesc: 'Stat change modifications to this Pokémon are doubled in their magnitude.',
        mechanic: { kind: 'statChangeScalar', scalar: ABILITY_TUNING.simpleStatScalar },
    },
    'Solar Power': {
        name: 'Solar Power',
        pmdDesc: 'When this Pokémon attacks during Sunny weather, it has an Attack boost of one but also loses some HP on attacking.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Solid Rock': {
        name: 'Solid Rock',
        pmdDesc: 'This Pokémon takes 3/4 of the normal damage from super-effective moves.',
        mechanic: { kind: 'smogonDamage' },
    },
    Soundproof: {
        name: 'Soundproof',
        pmdDesc: 'Sound based moves do not affect this Pokémon.',
        mechanic: { kind: 'moveFlagImmunity', flag: 'sound' },
    },
    'Speed Boost': {
        name: 'Speed Boost',
        pmdDesc: 'Every 250 turns the wielder spends on the floor, their movement speed is raised by one stage.',
        mechanic: { kind: 'speedBoost', everyTurns: 250 },
    },
    Static: {
        name: 'Static',
        pmdDesc: 'Whenever another Pokémon attacks the wielder, the attacker has a 12% chance to become paralyzed.',
        mechanic: { kind: 'contactStatus', status: 'paralysis', chance: 0.12 },
    },
    Steadfast: {
        name: 'Steadfast',
        pmdDesc: 'If this Pokémon cringes, it will have its movement speed boosted by one stage.',
        mechanic: { kind: 'cringeSpeedBoost' },
    },
    Stench: {
        name: 'Stench',
        pmdDesc: 'When another Pokémon deals damage to this Pokémon, the attacker has a 12% chance to become Terrified.',
        // Terrified landed with G4d, and this needed no new mechanic at all:
        // "roll a chance to inflict a status on whoever hit me" is exactly
        // Static's and Poison Point's row, with a different status in it.
        mechanic: {
            kind: 'contactStatus',
            status: 'terrified',
            chance: BALANCE.stenchTerrifyChance,
        },
    },
    'Sticky Hold': {
        name: 'Sticky Hold',
        pmdDesc: 'This Pokémon will not let go of held items, even if a trap or a move like Knock Off tries to remove it.',
        mechanic: { kind: 'itemAnchor' },
    },
    'Storm Drain': {
        name: 'Storm Drain',
        pmdDesc: 'When a Water-type move is used in the same room as the wielder, the attack is negated and the wielder gets a one stage boost in Sp. Atk.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Water', boostStat: 'spa', boostStages: 1 },
    },
    Sturdy: {
        name: 'Sturdy',
        pmdDesc: 'This Pokémon will always survive OHKO attacks with 1 HP, provided it has full HP.',
        mechanic: { kind: 'surviveOHKO' },
    },
    'Suction Cups': {
        name: 'Suction Cups',
        pmdDesc: 'This Pokémon cannot be thrown wildly (Whirlwind, Roar, Vital Throw) and nullifies warp effects.',
        mechanic: { kind: 'warpImmunity' },
    },
    'Super Luck': {
        name: 'Super Luck',
        pmdDesc: 'This Pokémon is more likely to deal critical hits.',
        mechanic: { kind: 'critBoost', bonus: ABILITY_TUNING.superLuckCritBonus },
    },
    Swarm: {
        name: 'Swarm',
        pmdDesc: "When this Pokémon falls under 25% HP, the power of the Pokémon's Bug-type moves doubles.",
        mechanic: { kind: 'smogonDamage' },
    },
    'Swift Swim': {
        name: 'Swift Swim',
        pmdDesc: 'When it is Rainy, after the wielder attacks, it will use the same attack a second time. No extra PP is consumed.',
        mechanic: { kind: 'weatherDoubleStrike', weather: 'rain' },
    },
    Synchronize: {
        name: 'Synchronize',
        pmdDesc: 'Whenever this Pokémon suffers burn, poison, bad poison, or paralysis, all enemies within one tile contract the ailment.',
        mechanic: { kind: 'synchronize' },
    },
    'Tangled Feet': {
        name: 'Tangled Feet',
        pmdDesc: 'When this Pokémon is confused, its evasion is boosted two stages.',
        mechanic: { kind: 'confusedEvasion', stages: ABILITY_TUNING.tangledFeetEvasionStages },
    },
    'Thick Fat': {
        name: 'Thick Fat',
        pmdDesc: 'This ability will halve the damage the wielder suffers from Fire- and Ice-type moves.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Tinted Lens': {
        name: 'Tinted Lens',
        pmdDesc: 'This Pokémon deals 50% extra damage when dealing not-very-effective damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    Torrent: {
        name: 'Torrent',
        pmdDesc: 'If this Pokémon has less than 25% HP, then its Water moves deal double damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    Trace: {
        name: 'Trace',
        pmdDesc: "When the wielder suffers damage, it copies one of the attacker's Abilities and replaces this with it.",
        // Half of what an ability does here is decided when the entity is
        // BUILT and cannot be re-decided: Levitate's traversal flags, the
        // weather a setter already imposed on floor entry, Brick Tough-style
        // stat edits. And `stats.ability` is not part of the replicated
        // entity snapshot (doc 10 §2), so a host that Traced would disagree
        // with every puppet about what the Pokémon can now do.
        mechanic: {
            kind: 'declined',
            reason: 'An ability is partly baked in when a Pokémon is built, and is not replicated to other players, so swapping one mid-floor would work differently on every screen.',
        },
    },
    Truant: {
        name: 'Truant',
        pmdDesc: 'When this Pokémon uses a move or an Orb, it will become Paused at the end of the turn.',
        mechanic: { kind: 'pauseAfterMove' },
    },
    Unaware: {
        name: 'Unaware',
        pmdDesc: 'This Pokémon ignores all stat modifiers on itself and the target for all calculations.',
        mechanic: { kind: 'smogonDamage' },
    },
    Unburden: {
        name: 'Unburden',
        pmdDesc: 'When this Pokémon loses its hold item its movement speed increases.',
        mechanic: { kind: 'unburdenSpeed' },
    },
    'Vital Spirit': {
        name: 'Vital Spirit',
        pmdDesc: 'This Pokémon cannot fall asleep, nor be yawning, napping, or having a nightmare.',
        mechanic: { kind: 'statusImmunity', statuses: ['sleep', 'yawn'] },
    },
    'Volt Absorb': {
        name: 'Volt Absorb',
        pmdDesc: "If an Electric attack is dealt to this Pokémon, it is healed instead of damaged by the amount it would've taken.",
        mechanic: { kind: 'typeAbsorb', moveType: 'Electric', heal: true },
    },
    'Water Absorb': {
        name: 'Water Absorb',
        pmdDesc: "If a Water attack is dealt to this Pokémon, it is healed instead of damaged by the amount it would've taken.",
        mechanic: { kind: 'typeAbsorb', moveType: 'Water', heal: true },
    },
    'Water Veil': {
        name: 'Water Veil',
        pmdDesc: 'This Pokémon cannot become burned.',
        mechanic: { kind: 'statusImmunity', statuses: ['burn'] },
    },
    'White Smoke': {
        name: 'White Smoke',
        pmdDesc: 'This Pokémon cannot have its stats lowered by its opponents.',
        mechanic: { kind: 'statDropImmunity' },
    },
    'Wonder Guard': {
        name: 'Wonder Guard',
        pmdDesc: 'Only moves which hit this Pokémon super-effectively may be used against it. Typeless moves (and thrown items) also deal damage.',
        mechanic: { kind: 'superEffectiveOnly' },
    },
};

/** PMD-authentic description for an ability, or undefined to fall back to @pkmn. */
export function getPMDAbilityDesc(abilityName: string | undefined | null): string | undefined {
    if (!abilityName) return undefined;
    return PMD_ABILITY_EFFECTS[abilityName]?.pmdDesc;
}

/** Structured mechanic for an ability, or undefined if not in the PMD table. */
export function getPMDAbilityMechanic(
    abilityName: string | undefined | null,
): PMDAbilityMechanic | undefined {
    if (!abilityName) return undefined;
    return PMD_ABILITY_EFFECTS[abilityName]?.mechanic;
}
