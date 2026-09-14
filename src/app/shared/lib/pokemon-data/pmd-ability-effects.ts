import type { StatusType } from '../dungeon/turn-system/entity-types';
import type { TypeName } from '@pkmn/data';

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
 *   Rivalry is NOT modelled (kind 'none'): entities now carry a gender
 *     (G4b, for Infatuation), but the damage path has no channel for it.
 *   Either way the tag means: damage path owns it, never re-apply here.
 *
 * Abilities absent from this table (e.g. Technician, No Guard, Sniper, Iron
 * Fist, Adaptability, Mold Breaker — gen-5+ or gen-4 mons not covered by the
 * classic PMD list) fall back to the mainline @pkmn `shortDesc` for text and
 * to @smogon for any damage effect.
 */

export type PMDAbilityMechanic =
    /** Purely cosmetic / flavour, or a utility we haven't mechanised yet. */
    | { kind: 'none' }
    /** Damage effect already applied by @smogon/calc — documented, not re-applied. */
    | { kind: 'smogonDamage' }
    /**
     * When the holder is damaged by a physical/contact attacker, roll `chance`
     * to inflict `status` on that attacker (Static, Poison Point, Flame Body…).
     */
    | { kind: 'contactStatus'; status: StatusType; chance: number }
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
    | { kind: 'immobiliseAttacker'; chance: number; onlyType?: TypeName };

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
        mechanic: { kind: 'none' },
    },
    Anticipation: {
        name: 'Anticipation',
        pmdDesc: 'Effectively useless.',
        mechanic: { kind: 'none' },
    },
    'Arena Trap': {
        name: 'Arena Trap',
        pmdDesc: "When another Pokémon deals damage to the wielder, if the attacker isn't immune to Ground moves, they may become immobilized (12% chance).",
        mechanic: { kind: 'immobiliseAttacker', chance: 0.12, onlyType: 'Ground' },
    },
    'Bad Dreams': {
        name: 'Bad Dreams',
        pmdDesc: "Pokémon in the vicinity of the wielder, when they're asleep, suffer damage every turn.",
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
    },
    'Compound Eyes': {
        name: 'Compound Eyes',
        pmdDesc: 'This Pokémon has a permanent boost of two stages to its Accuracy.',
        mechanic: { kind: 'accuracyBoost', stages: 2 },
    },
    'Cute Charm': {
        name: 'Cute Charm',
        pmdDesc: 'When this Pokémon suffers from a physical attack that deals damage, there is a 12% chance that the attacker will become infatuated.',
        mechanic: { kind: 'none' },
    },
    Damp: {
        name: 'Damp',
        pmdDesc: 'Explosions cannot occur while this Pokémon is on the floor.',
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
    },
    Forewarn: {
        name: 'Forewarn',
        pmdDesc: 'Effectively useless.',
        mechanic: { kind: 'none' },
    },
    Frisk: {
        name: 'Frisk',
        pmdDesc: 'Effectively useless.',
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
    },
    'Hyper Cutter': {
        name: 'Hyper Cutter',
        pmdDesc: "This Pokémon will never have its Attack lowered by opponents' move or Ability effects.",
        mechanic: { kind: 'statDropImmunity', only: 'atk' },
    },
    Illuminate: {
        name: 'Illuminate',
        pmdDesc: 'When this Pokémon suffers damage, a wild Pokémon appears on the floor off-screen if less than 10 foes are on the floor.',
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
    },
    'Natural Cure': {
        name: 'Natural Cure',
        pmdDesc: "This Pokémon's status ailments last less time and recover naturally, lasting at maximum five turns.",
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
    },
    Plus: {
        name: 'Plus',
        pmdDesc: "If this Pokémon has an ally on the floor with the Minus ability, this Pokémon's Sp. Atk. is boosted by 50%.",
        mechanic: { kind: 'none' },
    },
    'Poison Point': {
        name: 'Poison Point',
        pmdDesc: 'When this Pokémon suffers damage from another Pokémon, there is a 12% chance that the attacker will become poisoned.',
        mechanic: { kind: 'contactStatus', status: 'poison', chance: 0.12 },
    },
    Pressure: {
        name: 'Pressure',
        pmdDesc: 'When this Pokémon is attacked, the attacker consumes one more PP than normal.',
        mechanic: { kind: 'none' },
    },
    'Pure Power': {
        name: 'Pure Power',
        pmdDesc: "When this Pokémon attacks, there's a 33% chance that it will deal 50% extra damage.",
        mechanic: { kind: 'smogonDamage' },
    },
    'Rain Dish': {
        name: 'Rain Dish',
        pmdDesc: 'This Pokémon recovers its HP faster than normal during Rainy weather.',
        mechanic: { kind: 'none' },
    },
    Rivalry: {
        name: 'Rivalry',
        pmdDesc: 'Deals extra damage to Pokémon of the same gender and less to the opposite gender.',
        // Entities DO carry a gender since G4b (see turn-system/gender.ts),
        // but nothing threads it into the damage calc — @smogon/calc
        // defaults both sides genderless and our explicit PMD modifiers have
        // no gender term — so this still resolves to nothing. 'none' keeps
        // the table honest; wiring it is a damage-path change, not a
        // one-line retag (it was mistagged smogonDamage once already).
        mechanic: { kind: 'none' },
    },
    'Rock Head': {
        name: 'Rock Head',
        pmdDesc: 'This Pokémon suffers no damage from recoil moves like Double-Edge and Flare Blitz.',
        mechanic: { kind: 'none' },
    },
    'Rough Skin': {
        name: 'Rough Skin',
        pmdDesc: 'When this Pokémon suffers damage from another Pokémon, the attacker will lose HP equal to half the damage dealt.',
        mechanic: { kind: 'contactRecoil', fraction: 0.5 },
    },
    'Run Away': {
        name: 'Run Away',
        pmdDesc: 'When this Pokémon has less than 50% HP, provided it is not the team leader, it becomes Terrified.',
        mechanic: { kind: 'none' },
    },
    'Sand Stream': {
        name: 'Sand Stream',
        pmdDesc: 'When this Pokémon enters the floor and every 36 turns thereafter, the weather becomes Sandstorm.',
        mechanic: { kind: 'weatherSetter', weather: 'sandstorm' },
    },
    'Sand Veil': {
        name: 'Sand Veil',
        pmdDesc: 'During Sandstorm weather, this Pokémon has an automatic boost in Evasion of two stages.',
        mechanic: { kind: 'none' },
    },
    Scrappy: {
        name: 'Scrappy',
        pmdDesc: 'Wielders of this Ability can hit Ghost Pokémon with Normal- and Fighting-type moves.',
        mechanic: { kind: 'none' },
    },
    'Serene Grace': {
        name: 'Serene Grace',
        pmdDesc: 'Moves used by this Pokémon have an extra chance to dole out any of their extra effects.',
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
    },
    Simple: {
        name: 'Simple',
        pmdDesc: 'Stat change modifications to this Pokémon are doubled in their magnitude.',
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
    },
    Stench: {
        name: 'Stench',
        pmdDesc: 'When another Pokémon deals damage to this Pokémon, the attacker has a 12% chance to become Terrified.',
        mechanic: { kind: 'none' },
    },
    'Sticky Hold': {
        name: 'Sticky Hold',
        pmdDesc: 'This Pokémon will not let go of held items, even if a trap or a move like Knock Off tries to remove it.',
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
    },
    'Super Luck': {
        name: 'Super Luck',
        pmdDesc: 'This Pokémon is more likely to deal critical hits.',
        mechanic: { kind: 'none' },
    },
    Swarm: {
        name: 'Swarm',
        pmdDesc: "When this Pokémon falls under 25% HP, the power of the Pokémon's Bug-type moves doubles.",
        mechanic: { kind: 'smogonDamage' },
    },
    'Swift Swim': {
        name: 'Swift Swim',
        pmdDesc: 'When it is Rainy, after the wielder attacks, it will use the same attack a second time. No extra PP is consumed.',
        mechanic: { kind: 'none' },
    },
    Synchronize: {
        name: 'Synchronize',
        pmdDesc: 'Whenever this Pokémon suffers burn, poison, bad poison, or paralysis, all enemies within one tile contract the ailment.',
        mechanic: { kind: 'synchronize' },
    },
    'Tangled Feet': {
        name: 'Tangled Feet',
        pmdDesc: 'When this Pokémon is confused, its evasion is boosted two stages.',
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
    },
    Truant: {
        name: 'Truant',
        pmdDesc: 'When this Pokémon uses a move or an Orb, it will become Paused at the end of the turn.',
        mechanic: { kind: 'none' },
    },
    Unaware: {
        name: 'Unaware',
        pmdDesc: 'This Pokémon ignores all stat modifiers on itself and the target for all calculations.',
        mechanic: { kind: 'smogonDamage' },
    },
    Unburden: {
        name: 'Unburden',
        pmdDesc: 'When this Pokémon loses its hold item its movement speed increases.',
        mechanic: { kind: 'none' },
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
        mechanic: { kind: 'none' },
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
