import type { StatusType } from '../../types/status';
import type { TypeName } from '@pkmn/data';
import type { PMDTerrain } from './pmd-types';
import { BALANCE } from '../../config/balance.config';
import { pmdGenerations } from './pmd-generations';
import type { MinimapReveal } from '../../config/item-registry';

const ABILITY_TUNING = BALANCE.abilities;

/**
 * What a weather ability does to the floor: the sky it brings (Drizzle,
 * Drought, Sand Stream, Snow Warning), or `'clear'` for the two that cancel
 * weather (Air Lock, Cloud Nine). A wire value too: a party member's team
 * verdicts ride its presence (`wab`), so the floor host can resolve the sky
 * for every team on the floor.
 */
export type WeatherAbilityVerdict = 'rain' | 'sun' | 'sandstorm' | 'hail' | 'clear';

/** The dex move flags an ability can make its holder immune to (`moveFlagImmunity`). */
export type MoveFlagImmunity = 'sound' | 'bullet' | 'powder' | 'wind';

/**
 * The stats an on-hit stat change moves (`hitStatChange`), keyed as the
 * dex's boosts. `spe` is movement speed: one level, timed, whatever the
 * count, as every speed change in a dungeon is.
 */
export type HitStat = 'atk' | 'def' | 'spa' | 'spd' | 'spe';

/** Which hits set off an on-hit stat change (`hitStatChange`). */
export type HitStatTrigger =
    /** Any damaging hit another Pokémon lands on the holder. */
    | 'any'
    /** A physical one: a physical move, or the regular attack. */
    | 'physical'
    /** A contact move, or the regular attack (a blow, as the guards read it). */
    | 'contact'
    /** A wind move (the dex's `wind` flag), which the holder's own immunity turns away. */
    | 'wind'
    /** A hit of one of these types: the type it struck with, so a typeless regular attack is none. */
    | { types: readonly TypeName[] };

/**
 * Every major status (status-engine's `STATUS_META` rows marked `major`),
 * and the drowsiness that comes before a sleep: what Leaf Guard (in sun)
 * and Comatose keep off their holder. Napping is one, so Rest fails for
 * either. Listed here because this file may not import the status engine;
 * `holder-immunity-abilities.spec.ts` holds it to the table.
 */
export const MAJOR_STATUSES_AND_DROWSY: readonly StatusType[] = [
    'sleep',
    'yawn',
    'napping',
    'nightmare',
    'poison',
    'badPoison',
    'burn',
    'paralysis',
    'freeze',
    'petrified',
];

/**
 * What Flower Veil keeps off a Grass-type teammate: the harmful statuses
 * less Rest's napping, which only a body's own Rest lays, and Flower Veil
 * lets a body's own doing through.
 */
export const FLOWER_VEIL_STATUSES: readonly StatusType[] = MAJOR_STATUSES_AND_DROWSY.filter(status => status !== 'napping');

/** Every `WeatherAbilityVerdict`, for the parsers that read one off the wire. */
export const WEATHER_ABILITY_VERDICTS: readonly WeatherAbilityVerdict[] = ['rain', 'sun', 'sandstorm', 'hail', 'clear'];

/**
 * What each ability does in a dungeon here, as data AND as words. This table
 * is the source of truth for both:
 *
 *   1. The `description` shown in the info boxes, the status panel and the
 *      wiki (preferred over the mainline @pkmn `shortDesc`, which describes
 *      the console-game effect).
 *   2. The structured `mechanic` spec the combat/status engine reads to make
 *      the ability actually fire in the dungeon (doc: authority buckets — an
 *      ability effect is bucket-1 deterministic off the seeded RNG, or
 *      bucket-3 when it inflicts status/damage that must stay host-authoritative).
 *
 * ## The descriptions are this project's own words
 *
 * Hand-written, and not transcribed from any game, wiki or FAQ (the move
 * descriptions' rule, pmd-move-descriptions.ts). Each line says what THIS
 * engine does with the ability, read off the code that applies it
 * (ability-engine.ts, pmd-damage.ts and the callers they name), including
 * where that differs from Explorers of Sky: the
 * terrain setters work on solo floors only, Pickup is a teammate's. When a
 * mechanic changes, its line changes with it. A new line is written fresh:
 * never paste one from elsewhere. A count or chance the engine reads from
 * `BALANCE` is interpolated rather than typed, so a retune cannot leave the
 * line behind; a scalar is put in words ("half", "double"), and the spec
 * fails when a retune leaves those words behind. A "stage" in a line is the
 * stage the move descriptions count in (one mainline stage, two steps of
 * the 0–20 scale), so "one stage" here and in a move's line are the same
 * size. `pmd-ability-descriptions.spec.ts` holds the lines to the mechanics
 * and fails on the stock phrases of the text this replaced.
 *
 * IMPORTANT — damage-path abilities (`kind: 'smogonDamage'`) are handled in
 * pmd-damage.ts, via one of two routes:
 *   - State-FREE modifiers (Filter, Solid Rock, Tinted Lens, Hustle,
 *     Flower Gift, Solar Power, and the coverage audit's Strong Jaw and its
 *     kin) flow straight through @smogon/calc from the ability name. Thick
 *     Fat, Heatproof and Download are explicit ones (the calc's rule, by
 *     hand), so the calc's single ability slot stays free for a partner
 *     ability: Azumarill's Huge Power, Bronzong's Levitate, Porygon-Z's
 *     Adaptability.
 *   - State-DEPENDENT ones are EXPLICIT PMD modifiers in pmd-damage.ts,
 *     because the calc never sees live HP/status (the Torrent-never-fired
 *     bug): pinch quartet (Blaze/Torrent/Overgrow/Swarm ×2 under 25% HP),
 *     Guts (×2 physical while statused), Marvel Scale (÷1.5 physical while
 *     statused), Intimidate (×0.8 incoming physical — PMD's flat effect,
 *     not mainline's on-entry drop, and never on a Guard Dog attacker's
 *     hit). Engine-side HP gates (Defeatist,
 *     Multiscale) work because combat-resolver now passes both HP fractions.
 *     Huge Power and Pure Power are Explorers of Sky's roll, not the calc's
 *     ×2: the resolver draws `hugePowerChance` for a holder's physical hit
 *     and pmd-damage applies `hugePowerScalar` when it lands.
 *   Three more are explicit modifiers rather than by-name ones, because the
 *     calc cannot see what they key off: Scrappy (pmd-damage re-reads the
 *     type chart to build PMD's 1.4×/0.7× scale, which walks straight past
 *     whatever the calc decided about Ghosts) and Plus/Minus (needs a live
 *     ally on the floor). Unaware is read by pmd-damage's stat-stage step
 *     too: the calc is handed no stages (they go on the EoS table there),
 *     so its own Unaware would have nothing to ignore. Rivalry is the opposite case and worth the warning:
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
 * for five kinds of reason — no live per-entity typing in the damage path
 * (Color Change, Forecast), no synchronous spawn path
 * (Illuminate), the two that only reveal a foe's moves in the main
 * series, which a dungeon has nothing to act on (Anticipation,
 * Forewarn), one Explorers of Sky never made work (Multitype), and one with
 * no item to read (RKS System: no Memory exists here, and its retype would
 * meet Color Change's wall besides). A reader can tell "not built yet"
 * from "will not be built, here is why" without leaving the table. A declined ability's description says
 * first that it has no effect here, because the info boxes print the
 * description without the reason.
 *
 * Run Away and Stench used to make nine, both declined for want of a
 * Terrified condition. G4d built one (doc 30 §1.1), so both now fire — which
 * is the shape this list is meant to have: a declined reason names a missing
 * PIECE, and building the piece is what takes the row off the list. Trace
 * made one more until a body's ability could change mid-floor and reach
 * the other players (#6486, part 17: "Ability swaps" below). Frisk made
 * one more until the owner gave it a use of our own (2026-12-29, "Items on
 * the map" below).
 *
 * A Pokémon has BOTH of its abilities at once (Explorers of Sky's rule,
 * `eosAbilities`), so every row here can be a body's first or its second.
 *
 * ## The team abilities
 *
 * A dungeon has no "ally on the field", so the abilities that reach a
 * holder's allies in the main series (Healer, Flower Veil, Sweet Veil,
 * Aroma Veil, Victory Star, Hospitality) reach its teammates within
 * `BALANCE.abilities.teamAbilityRadius` tiles instead, on either side of
 * the floor, a party member's body included. `teammatesNear` in
 * ability-engine.ts is the one read of who that is; a new ability that
 * reaches the team around its holder reads it too. Telepathy needs no
 * reach: a teammate's hit passes it by wherever it comes from.
 *
 * ## Held items and berries
 *
 * Klutz is read through `held-item-gate.ts`, the one door every passive
 * held-item read in the dungeon goes through; a Mega Stone is not one, so
 * it still works. Unnerve, Cheek Pouch, Ripen and Cud Chew are read on
 * `ItemUseHandler`'s eat path (its `EATEN_CATEGORIES`). Unnerve reaches the
 * foes within `BALANCE.abilities.unnerveRadius` tiles, the team abilities'
 * reading turned round, and wild Pokémon never eat, so it is a foe's
 * ability that bites. A berry thrown at a Pokémon is eaten by it, so the
 * berry three read it too; Unnerve does not, because nobody chose to eat it.
 *
 * ## Priority
 *
 * A dungeon has no priority bracket: who acts when is the speed levels'
 * business (`travel-speed.ts`, the turn engine's sub-rounds). So a "quick"
 * move is one the dex gives a priority above 0, or one Prankster (status
 * moves) or Triage (moves that restore HP) quickens, and quickness is read
 * three ways. Prankster and Triage: once a turn, a quick move does not use
 * up its user's action, which is what one more speed level would have
 * given it (`TurnEngine.noteQuickMove`). Armor Tail, Dazzling and Queenly
 * Majesty: a quick move a foe aims at the holder or a teammate near it is
 * turned away, beside the guards' refusal (`abilityTurnsQuickMove`); they
 * were calculator abilities until they had rows here. Stall and Mycelium
 * Might read "goes last" instead: the holder's swing resolves after every
 * other swing of its round (`abilityActsLast`). A leader acts when its
 * player does, so neither ever holds a leader back. Explorers of Sky read
 * Stall as "attacks only a foe right in front of it", a limit on the AI and
 * no use to anyone; its line says so.
 *
 * ## Leaving the fight
 *
 * A dungeon has no switching out, so the three abilities that act as their
 * holder leaves the battle read the dungeon's own ways of leaving one.
 * Regenerator heals as the holder leaves a floor by the stairs or a
 * pitfall (`DungeonScene.performFloorAdvance`), and as a leader hands the
 * lead to a teammate (`switchDungeonLeader`'s `leaderStepsDown`), both
 * through `TurnEngine.regenerateOnLeaving`. Emergency Exit and Wimp Out
 * warp a holder a hit has taken to half its HP or less, once a floor,
 * through the Warp Trap's path (`TurnEngine.warpEntity`), so Suction Cups
 * and Ingrain hold it there too; the team leader is exempt, as Run Away's
 * is, and both lines say so.
 *
 * ## Stat changes when hit
 *
 * Twelve abilities change a stat when a hit lands on their holder, and they
 * share one kind, `hitStatChange`: a trigger (any hit, a physical one, a
 * contact one, a type, or a wind move), the stages, and who they land on
 * (the holder; the attacker, Gooey's; or every other body within
 * `BALANCE.abilities.cottonDownRadius` tiles, Cotton Down's). It is read in
 * `reactToHit` (ability-engine.ts) on a hit the holder survives, through the
 * stage path every move takes (`CombatResolver.applyStatStages`), so Simple,
 * Contrary, Clear Body and Mist read it as they read a move. A speed change
 * is one movement-speed level for a while, as Motor Drive's is, however many
 * stages the main series gives (Steam Engine's six). Anger Shell and Berserk
 * add `crossesHp`: only the hit that takes the holder across half its HP.
 * Wind Rider's change comes where its immunity turns the wind move away, since
 * such a move never lands. Cotton Down never slows a team's leader, whose
 * speed only its own player's game decides on a party floor. Weak Armor,
 * Stamina, Water Compaction and Wind Rider were calculator abilities before:
 * the calculator changed the stat between the strikes of a multi-strike
 * move, which the dungeon resolves one strike at a time, so it never held
 * them in a dungeon, and `pmd-damage.ts` hands it none of them now
 * (`APPLIED_HERE`). Rattled's other half answers Intimidate's entry drop,
 * which this engine reads as a flat cut to physical damage, so its line
 * says Intimidate does not set it off.
 *
 * ## Knockouts
 *
 * Seven abilities answer a faint. Moxie, Chilling Neigh, Grim Neigh and
 * Beast Boost (`knockoutStatRise`) raise a stat of a holder whose move or
 * regular attack knocked a Pokémon out, through the stage path every move
 * takes, read in the faint handler with the knocker-out known
 * (`TurnEngine.defeatEntity`, for the strikes `handleDefeatedEntities`
 * settles; a thrown item is not a strike, so it does not count). A party
 * member's strike is resolved by the floor host (`resolvePartyStrike`),
 * which credits the mirror there, so the rise rides the strike's `self`
 * back to its owner. Soul-Heart (`faintStatRise`) and Supreme Overlord's
 * tally read every fainted body as it leaves the board
 * (`TurnEngine.removeEntity`, beside Retaliate's rally), so a teammate's
 * KO on a party floor counts on every screen. A team leader's fall never
 * passes there (it ends a solo run, and in a party the leader stays a
 * spectator), so neither counts it, and both lines say so. Supreme
 * Overlord (`faintedTeamPower`) is a pmd-damage step off the count the
 * strike passes in (`attackerFaintedTeammates`); the engine is rebuilt for
 * each floor, so the count is the floor's. Innards Out
 * (`knockoutHurtsAttacker`) is read where the strike that knocked its
 * holder out is resolved (`CombatResolver.resolveSingleTarget`), because
 * only there is the HP the hit took known, and outside Mold Breaker's
 * reach, as Emergency Exit is. Magic Guard keeps the HP; Damp does not
 * stop it, as it does not in the main series.
 *
 * ## Floor entry and travel speed
 *
 * A dungeon's "switch-in" is a body arriving on a floor: as the floor
 * begins (the hook Pickup, Screen Cleaner and the weather setters use, once
 * a floor, never again on a leader switch), or when it turns up partway
 * through one (`TurnEngine.addEnemy`). `TurnEngine.applyFloorEntryAbilities`
 * reads four abilities there. Intrepid Sword and Dauntless Shield
 * (`floorEntryStatRise`) raise the holder's Attack or Defense one stage
 * through the stage path every move takes; they were calculator abilities
 * before, and the calculator's +1 held for every hit, so `pmd-damage.ts`
 * hands it neither now (`APPLIED_HERE`). Supersweet Syrup
 * (`floorEntryFoeDrop`) takes one stage of evasion off each foe within
 * `BALANCE.abilities.supersweetSyrupRadius` tiles, through the same path,
 * so Clear Body and Mist keep it off. Each body is changed only by the
 * client that owns it (its leader and local allies; the enemies on the
 * floor's authority, which tells its party what landed, as part 9's
 * knockout rises do), and a party member's Syrup reaches a foe through its
 * mirror on the floor host, as Hospitality's heal does.
 *
 * Slow Start and Quick Feet are Explorers of Sky's, and they needed the
 * piece the travel-speed model lacked: a change that belongs to an
 * ability (`TravelSpeedChange.ability`, travel-speed.ts). Slow Start
 * (`floorEntrySlow`) lays a timed one-level slow tagged with its name for
 * `BALANCE.abilities.slowStartTurns` of the holder's own turns, Explorers
 * of Sky's seven, and leaves Attack alone, as Explorers of Sky did (the
 * main series halves both for five turns). Quick Feet (`afflictedSpeedUp`)
 * holds a one-level rise, which never counts down, for as long as the
 * holder has a harmful status (`hasAfflictingStatus`); the status engine
 * lays and lifts it as a status lands or comes off, and checks it again on
 * every speed tick (`StatusEngine.syncHeldSpeed`). Paralysis here is
 * a chance to lose the turn, not a slowdown, so the main series' "ignores
 * the Speed drop" has nothing to act on: the turns paralysis takes, it
 * still takes. Neither draws from the seeded stream.
 *
 * Speed Boost (`speedBoost`) is read there too, for a team body only: one
 * permanent level as it arrives on each floor (the first, and a resumed
 * one), then another every `everyTurns` turns it spends there
 * (`TurnEngine.tickSpeedBoost`). Before 2026-12-19 the first level also
 * waited `everyTurns` turns, and a floor rarely lasts that long (player
 * report, owner's call: "floor 1 turn 1, then every 250 turns after").
 *
 * ## Afflictions the holder spreads
 *
 * `contactStatus` (Static, Poison Point, Flame Body, Cute Charm, Stench) is
 * the DEFENDER's: a hit on the holder rolls a status onto whoever struck it.
 * Static, Poison Point, Flame Body and Cute Charm answer a PHYSICAL hit only
 * (`physicalOnly`; owner 2026-12-21, #7240, for the first three): a special
 * move never sets them off, at any range, and a physical ranged move (Rock
 * Throw) or the regular attack does. Stench answers any damaging hit.
 * Poison Touch and Toxic
 * Chain are its twin on the attacker's side (`strikeStatus`): once the
 * holder's own damaging hit lands and leaves the target standing, it rolls
 * a status onto the target, after the move's own effects, through the
 * status engine with the holder as the source, so the immunities hold and
 * the status rides the strike's `statusApplied` to the other copies, as a
 * move's poison does. Shield Dust refuses it as it does an extra effect.
 * Poison Puppeteer (`poisonConfuses`) confuses a target the holder's move
 * or regular attack poisoned, read where the strike's statuses are
 * gathered. Corrosion (`poisonsAnyType`) is read in the status engine's
 * type immunity, keyed on the source, so a Poison or Steel type is poisoned
 * by the holder however the poison is laid. Cursed Body
 * (`hitDisablesMove`) is a defender's reaction beside `contactStatus`: it
 * lays the `disable` status, naming the move that hit, on the attacker.
 *
 * Toxic Debris (`hitLaysTrap`) lays the trap table's Poison Trap, the
 * dungeon's Toxic Spikes, on the attacker's tile. A floor's traps are the
 * wild side's (a wild Pokémon's step never springs one, `enemySpringsTrap`)
 * and a laid trap has no party wire field (Toxic Spikes the move is not
 * offered for that reason, `move-support.ts`), so only a wild holder lays
 * one, hit by the player's team, and only on a solo floor
 * (`TurnEngine.layAbilityTrap`). It is not in the floor's seed, so a
 * floor resumed from a quicksave, rebuilt from that seed, comes back
 * without it.
 *
 * ## Answers to a stat change
 *
 * Defiant and Competitive (`dropAnswer`) and Opportunist (`copyFoeRaise`)
 * are read at the end of the stage path every move and every ability's
 * stat change takes (`CombatResolver.applyStageSteps`), off the changes
 * that LANDED there: a drop Clear Body, Full Metal Body, a veil or Mist
 * kept off is no drop, and a raise Contrary turned into a drop is one.
 * Defiant's rise goes back through the same path with the holder as its
 * source, so Simple doubles it, Contrary turns it into a drop, and it can
 * never set itself off again; it is added to the target's own deltas, so
 * it rides the strike's result (or `reportEnemyBoosts`) to the other copies
 * as the drop does. "A foe" is a body on the other side (`isEnemy`).
 * Opportunist's copy is the raise as it landed on the foe, put on the
 * holder through the same path, and a copy is never copied again, so two
 * holders cannot feed each other. It reaches only a holder this game owns,
 * and only on a solo floor (`TurnEngineContext.partyFloor`): on a party
 * floor a raise is worked out on one player's game and told to the others
 * as a number, so a holder on the other games would never see it.
 *
 * Guard Dog's main-series half, "Intimidate raises its Attack", has
 * nothing to answer here: Intimidate is pmd-damage's flat cut to the
 * physical hits its holder takes, not a drop. So the cut does not apply to
 * a Guard Dog holder's hits (`intimidateImmunity`). Its other half, that it
 * cannot be forced out, is the moves that move a body off its tile
 * (`moveAnchor`): Roar, Whirlwind, Dragon Tail, Circle Throw and Fling are
 * refused where Suction Cups refuses them. Unlike Suction Cups it does not
 * hold against a warp trap, an item or its own Teleport, since none of
 * those is another Pokémon's move.
 *
 * ## Finding and taking items
 *
 * Honey Gather (`floorEntryFind`) is read beside Pickup as a floor begins
 * (`TurnEngine.applyFloorEntryPickup`), for the same bodies: a teammate
 * this game owns, never the leader (whose pockets are the bag), holding
 * nothing. Explorers of Sky raised the odds of Nectar in a Treasure Box;
 * this engine opens no box's contents, so the reading is Super Mystery
 * Dungeon's: a chance, `BALANCE.abilities.honeyGatherChance`, at a Nectar
 * found as the floor begins and held. Unlike Pickup it takes nothing off
 * the floor, so its one draw sits behind the ability and an empty hand.
 *
 * Ball Fetch (`fetchMissedThrow`) is read on the thrower's own miss path
 * (`ItemUseHandler.throwItem`): a thrown item of the team's that reached
 * no body comes back to an empty-handed holder this game owns, the thrower
 * itself first, else the one nearest where it came down, instead of
 * landing or being lost. Once a floor for each holder
 * (`EntityStats.ballFetched`). A throw the floor host resolves on a party
 * floor reached a body there, so it is no miss.
 *
 * Magician (`strikeTakesItem`) and Pickpocket (`contactTakesItem`) move a
 * held item between foes: Magician's holder takes the item of a foe its
 * damaging hit leaves standing, read after the move's own effects as
 * Poison Touch is; Pickpocket's takes the item of a foe whose contact hit
 * it survives, read among the defender's answers in `reactToHit`, so the
 * Hit-and-Runner IQ skill slips past it. Both go through one rule
 * (`abilityTheftRefusal`, held-item-take.ts) and one door
 * (`TurnEngine.takeItemByAbility`): the taker's hands are empty, the
 * loser's are not, a stuck item stays put and Sticky Hold holds on, and
 * Unburden answers the loss. Only the floor's authority moves an item (a
 * solo game, or the floor host), and never a party member's: its held
 * item is its owner's save, and no wire field moves one (Trick is not
 * offered for the same reason, `move-support.ts`). A wild Pokémon spawns
 * holding nothing, so what one holds it took, and it drops it where it
 * faints (`TurnEngine.dropCarriedItem`).
 *
 * ## Items on the map
 *
 * Frisk (`revealsOnMap`) is the X-Ray Specs' reveal, items only, given by an
 * ability (owner 2026-12-29, a player's idea). The turn engine puts it on
 * the holder's snapshot (`abilityMapReveals`), and the minimap's one
 * visibility rule reads it beside the leader's held item (`markerShows`,
 * dungeon-minimap.component.ts). It differs from the Specs in two ways: any
 * member of the local team brings it, not the leader alone, and it never
 * gives a surprise away (`MinimapItem.surprise`: an armed Monster House, a
 * closed-off room). Display only: no draw, no log line and no wire field,
 * and a teammate's Frisk shows its own player's map.
 *
 * ## Move type, weight and an extra hit
 *
 * Refrigerate, Aerilate and Pixilate (`convertMoveType`) were calculator
 * abilities with no row: the calculator turned a Normal move into an Ice,
 * Flying or Fairy one for its own roll and added a fifth to its power, and
 * everything else still saw a Normal move (the type chart swap, a type
 * absorb, Wonder Guard, the AI's scoring, the log). They are Normalize's
 * sibling now: `strikeMoveType` reads the conversion where it reads
 * Normalize, so every type-keyed reaction gets the converted type, and the
 * enemy AI scores the move by it (`abilityMoveType`). The power stays the
 * calculator's, so each row is `smogonDamage` with the conversion in `also`,
 * and pmd-damage reads the conversion through the same rule
 * (`convertedMoveType`) for its own type steps, handing the calculator the
 * ability only when it converts the move. A move whose type comes from
 * something else keeps it (`TYPE_CONVERSION_EXEMPT_MOVES`), and the
 * regular attack stays typeless; the calculator, which used to convert that
 * attack's borrowed Tackle, is never handed the ability for it.
 *
 * Parental Bond (`moveStrikesAgain`) is Chlorophyll's repeat with a smaller
 * second strike: a leader's damaging move that strikes once strikes again
 * at `BALANCE.abilities.parentalBondSecondStrikeScale` of the damage, on
 * the factor Me First's boost rides (`EntityAction.damageScale`), for the
 * one PP of the use. Only a leader can Mega Evolve, and Mega Kangaskhan is
 * the one holder, so the leader's path is the whole of it. The calculator
 * folded both strikes into one roll before; it holds the ability no more
 * (`APPLIED_HERE`).
 *
 * Heavy Metal and Light Metal (`weightScalar`) scale a body's weight where
 * pmd-damage hands the weight-keyed rules the two weights
 * (`resolveMovePower`: Low Kick, Grass Knot, Heavy Slam, Heat Crash). A
 * Pokémon has both of its abilities, and Duraludon has both of these, so
 * its weight comes out as it is. Stakeout (`freshTargetPower`) is a
 * pmd-damage step off a flag the turn engine sets for a target that arrived
 * where it stands this turn (`TurnEngine.arrivedThisTurn`): as the floor
 * began, turning up partway through, or warped. A late arrival lands in the
 * world phase, after every swing of its turn, so its turn is the next one.
 *
 * ## The highest stat, in sun or on Electric Terrain
 *
 * Protosynthesis and Quark Drive (`highestStatBoost`) raise the holder's
 * highest stat while the floor's sky is sun or its terrain is Electric
 * Terrain. No Booster Energy exists here, so the floor is the only switch.
 * The highest stat is read off the body's own five stats, without stages,
 * Attack first on a tie (`highestStatOf`, the rule Beast Boost reads too).
 * Attack, Special Attack, Defense or Special Defense is
 * `BALANCE.abilities.highestStatScalar` times as high, a pmd-damage step
 * on the hits the holder strikes with that stat or takes on it, off the
 * sky (`weather`) and the terrain (`terrain`) the damage context carries;
 * the calc's own rule needs a stat it is never told, so it holds neither
 * (`APPLIED_HERE`). Speed is one movement-speed level instead, as every
 * speed change in a dungeon is: a held travel-speed change, beside Quick
 * Feet's, that the status engine checks on every speed tick against the
 * floor it reads (`StatusEngine.syncHeldSpeed`). Quark Drive needs no
 * footing: Electric Terrain's own boost reaches only a grounded mover,
 * but the ability reads the floor, so a floating Iron Moth has it too.
 *
 * ## Damage auras
 *
 * Fourteen abilities change the damage of hits between OTHER Pokémon, or
 * were the calculator's alone (#6486, part 20). Each of the first ten is a
 * pmd-damage step off ability names the strike's context carries, which
 * the turn system gathers off the bodies on the floor
 * (`strikeDamageContext`), and the calc holds none of them (`APPLIED_HERE`).
 * Battery and Power Spot (`teamPower`) power a teammate's hit, and Friend
 * Guard (`teamDamageScalar`) softens a hit on one, when the holder stands
 * within the team abilities' reach of that teammate (`teammatesNear`,
 * `abilityTeamPowerAround`, `abilityTeamGuardsAround`); never the holder's
 * own, and two holders never stack. A Mold Breaker's hit walks past a
 * teammate's Friend Guard, as it walks past a teammate's veil.
 *
 * Dark Aura, Fairy Aura, Aura Break and the four Ruin abilities act on the
 * whole field in the main series, which the calculator read as "the holder
 * is one side of the hit". A dungeon floor is no field, so the reading is a
 * reach: they act on every hit whose user or target stands within
 * `BALANCE.abilities.fieldAuraRadius` tiles of the holder, the holder's own
 * hits included, on either side (`FIELD_AURA_KINDS`,
 * `abilityFieldAurasAround`). An aura (`typeAura`) scales a move of its
 * type, or Aura Break's factor scales it instead when one is in reach too
 * (`auraBreak`). A Ruin (`ruin`) lowers the stat a hit reads on a Pokémon
 * without that Ruin: the stat it strikes with (Body Press's Defense, Foul
 * Play's target's Attack) scales the hit, the stat it strikes divides it.
 *
 * Prism Armor and Shadow Shield stay the calculator's own (`smogonDamage`):
 * it reads a hit's main-series effectiveness, which the PMD chart swap
 * keeps, and the HP fraction the strike passes in. Mold Breaker turns them
 * off, as it turns off every ability of the Pokémon it hits here, and both
 * lines say so. Teravolt and Turboblaze are Mold Breaker (`moldBreaker`).
 *
 * ## Terrain and weather setters
 *
 * The weather setters (`weatherSetter`) are settled as a floor begins by
 * `FloorWeather` (floor-weather.ts), Explorers of Sky's order deciding
 * between two of them (`resolveWeatherVerdicts`). On a party floor the floor
 * host settles the sky from its own board and every teammate's verdicts,
 * which ride presence (`wab`), and sends it to the rest. Orichalcum Pulse is
 * a sun verdict there and Delta Stream a clear one, Air Lock's, so neither
 * needed a new wire word. Each also has a half of its own. Orichalcum Pulse
 * and Hadron Engine (`fieldStatBoost`) raise Attack in sun and Special
 * Attack on Electric Terrain by `BALANCE.abilities.fieldStatScalar`, a
 * pmd-damage step off the sky and terrain the damage context carries,
 * however the sky or terrain came; the calc is handed neither
 * (`APPLIED_HERE`), because it would need a terrain in its field, and its
 * terrain rules are the combat resolver's floor scale here. Delta Stream
 * (`strongWinds`) keeps its clear sky's strong winds while a living holder
 * is on the floor: pmd-damage rolls a Flying slot that a move would hit
 * super effectively as neutral, both in the calc's roll and on the PMD
 * chart, off `PMDDamageContext.strongWinds`. Primordial Sea and Desolate
 * Land (`skySmothersType`, doc 109) are Kyogre's rain and Groudon's sun, with
 * a type that fails in them while the holder is there. The main series also
 * keeps other weather out while they last; here a weather move still ends it.
 *
 * The terrain setters (`terrainSetter`: the four Surges and Hadron Engine)
 * lay their terrain for the rest of the floor as it begins, beside the
 * other floor-entry abilities (`TurnEngine.applyFloorEntryTerrain`), the
 * first of Electric, Grassy, Misty and Psychic Terrain winning a tie.
 * Sand Spit and Seed Sower (`hitSetsField`) start a sandstorm, or lay
 * Grassy Terrain for the move's turns, when a damaging hit by another
 * Pokémon leaves the holder standing (`reactToHit`, through
 * `TurnEngine.setFieldByAbility`). A sky Sand Spit starts is set only on
 * the game that owns the floor's sky (solo, or the floor host, whose sky
 * then goes to every player), as a weather move's is. A terrain an ability
 * lays is solo-only: a floor's terrain has no wire field, and each screen
 * of a party lays one from the casts it sees, so an ability's terrain on
 * one screen would be a floor the other screens never have. Their lines
 * say so.
 *
 * ## Charge, copying and partners
 *
 * Wind Power and Electromorphosis (`hitCharges`) needed the piece the
 * status table lacked: the main series' Charge effect, which this engine
 * had no state for (the move Charge only raises a stage here, and stays
 * so: that is the move audit's). They lay the `charged` status on a holder
 * that survives a hit, any damaging hit for Electromorphosis and a wind
 * move (the dex's `wind` flag) for Wind Power, read in `reactToHit` beside
 * the on-hit stat changes and through the hooks' `charge`, so the status
 * rides the strike's `statusApplied` to the other copies as a move's does.
 * A Charged body's next Electric-type move (its type as this use carries
 * it, `strikeMoveType`) deals `BALANCE.abilities.chargedPowerScalar` times
 * the damage, on Me First's factor (`EntityAction.damageScale`), for every
 * target and every strike of that one use, and casting it spends the charge
 * hit or miss (`CombatResolver.strikes`). On a party floor the floor host
 * resolves a member's strike against its mirror, and the spent charge rides
 * `self.cured` back to the owner. Untimed: otherwise it lasts the floor.
 *
 * Dancer (`copyDance`) reads the dex's `dance` flag. Once a dance another
 * Pokémon used within `BALANCE.abilities.dancerRadius` tiles has resolved,
 * the holder uses the same move as a called move (no PP, the move's first
 * rank, `EntityAction.calledMove`), once a turn, and a called move is never
 * copied, so two holders cannot dance forever (`TurnEngine.answerDance`).
 * It skips a dance it could not choose now (a turn-taking status, a status
 * dance under Taunt), one that costs HP (Clangorous Soul), and a move this
 * game does not offer (`isCallableMove`). Like Opportunist it is solo
 * floors only: a party floor's enemy turns are told to the other players
 * as the host resolved them, with no wire for an extra one.
 *
 * Commander (`partnerStatRise`) reads its main-series pairing as a floor
 * ability: a Dondozo on the holder's side within the team abilities' reach
 * gets two stages of each of its four battle stats and a movement-speed
 * level, through the stage path every move takes, read with the other
 * floor-entry abilities (`TurnEngine.applyFloorEntryAbilities`), once a
 * floor for each Dondozo. The holder does not climb inside: a body that
 * cannot act or be hit is a state this engine does not have, and its line
 * says it stays where it is.
 *
 * ## Formes that change mid-floor
 *
 * Seven abilities switch their holder between two formes of its species
 * (`formeChange`): Schooling, Shields Down, Power Construct, Hunger Switch,
 * Zero to Hero, Stance Change and Tera Shift. Which two is `battle-formes.ts`'s ability
 * table, beside Relic Song's move table, so the party wire's allow-list for
 * a forme (presence `fm`, `CombatSheet.formeSpecies`, a strike's
 * `self.forme`) takes the new formes by itself. When is the mechanic's
 * `when`, read by ability-engine.ts (`abilityFormeAt`, `abilityStanceForme`)
 * at four sites. At the end of each of the holder's turns
 * (`TurnEngine.tickFormeAbilities`, beside Speed Boost's tick): Schooling
 * and Shields Down read the holder's HP against
 * `BALANCE.abilities.schoolingHpFraction` and `shieldsDownHpFraction`, and
 * Hunger Switch flips. As a floor begins with the holder on it
 * (`TurnEngine.applyFloorEntryAbilities`): the two HP readings again, the
 * main series' switch-in, and Tera Shift. As the holder leaves a floor
 * (`TurnEngine.regenerateOnLeaving`, beside Regenerator): Zero to Hero,
 * whose main-series "switching out" is the dungeon's leaving a floor, as
 * Regenerator's is, so a Palafin is a Hero from its second floor on. Just
 * before a use (`CombatResolver.strikes`): Stance Change, Blade Forme for
 * a damaging move or the regular attack, Shield Forme for King's Shield,
 * so the hit is worked out in the new forme.
 *
 * Each change goes through the engine's one door, `changeForme`, which
 * Relic Song uses too: `reformStats` moves the species' share of each stat,
 * the types and the ability, and the scene redraws the sprite in the
 * forme's art (the base forme's where SpriteCollab has none). The damage
 * roll reads the forme's species (`strikeSpeciesOf`), so its weight and
 * types count. As with Relic Song, only a body on a player's team changes
 * (the leader, its own allies, and a teammate player's body through its
 * own game or the floor host's mirror): nothing redraws a wild Pokémon in
 * another forme or tells a party which forme it is in, so a wild holder
 * stays in the forme it appeared in. Hunger Switch's flip is silent, as it
 * is in the main series, and is not told to the party as a line; its
 * ghost follows presence `fm`. Aura Wheel's type follows Morpeko's mode
 * (`formeMoveType`). Shields Down's Meteor Form also keeps every major
 * status off its holder (`statusImmunity`'s `forme`). Nothing here draws.
 *
 * ## One-hit shields and disguises
 *
 * Disguise and Ice Face (`hitShield`) put a shield between the holder and
 * the first hit of a floor that would damage it, read in the damage step
 * (`CombatResolver.resolveSingleTargetUnbroken`, through `abilityShieldsHit`)
 * after the absorbers and Wonder Guard, which turn a hit away before it
 * lands, and before anything else reads what it dealt: the hit deals
 * nothing and does nothing else. Disguise's holder loses
 * `BALANCE.abilities.disguiseChipFraction` of its maximum HP in the hit's
 * place; Ice Face stops only a physical move or the regular attack. The
 * shield is then spent for the floor (`EntityStats.shieldBroken`, which the
 * stairs clear), and Ice Face's comes back at the end of the holder's turn
 * in hail, this game's snow (`abilityShieldRestores`: the team's on its own
 * turn end, a wild one's on the floor's clock). Mold Breaker switches the
 * holder's abilities off for its strike, so it goes straight through.
 *
 * Gulp Missile (`gulpMissile`) fills the holder's mouth when it uses Surf or
 * Dive, hit or miss, read beside Relic Song's change
 * (`CombatResolver.catchGulpMissile`): an Arrokuda above
 * `gulpMissileGorgingHpFraction` of its HP, a Pikachu at or below
 * (`EntityStats.gulpMissile`). The next damaging hit it survives spits the
 * catch at the attacker, among the defender's answers in `reactToHit`:
 * `gulpMissileDamageFraction` of the attacker's own maximum HP (Magic Guard
 * keeps it off), then one stage of Defense or a paralysis, through the
 * stage path and the status engine every move takes.
 *
 * The three are their one species' own, so only a Mimikyu, an Eiscue or a
 * Cramorant has anything to bust, melt or catch with. Each state is the
 * body's, wild or not; what a player SEES of it is the forme
 * `battle-formes.ts`'s ability table pairs with it (Busted Form, Noice Face,
 * Gulping and Gorging Form), which only a body on a player's team takes,
 * as part 18's formes are (`changeForme`). The floor host resolves a hit on
 * a teammate player's body and tells it, and every copy of a wild one, what
 * the hit left the ability in (`ReplicatedHit.formeAfter`,
 * `applyAbilityFormeAfter`).
 *
 * Illusion (`illusion`) is a guise (`EntityStats.illusion`, `illusion.ts`).
 * A wild Zorua or Zoroark wears a species of its own floor's spawn table,
 * picked on a stream of its own off the floor's seed and its id, as its
 * moveset is, so every client of a party builds the same guise with no word
 * on the wire and the gameplay stream never moves; it is drawn as that
 * species and the log calls it by it (`who`). A holder on a player's team
 * puts on the last other member of its team as a floor begins
 * (`teamIllusionGuise`): its leader's guise reaches its teammates as
 * presence `il`, whose ghost of it is drawn as that species and whose log
 * calls its mirror so, and a sealed seat keeps one only when its declared
 * species holds Illusion (`sealPresence`). A player's own team is always
 * shown to that player as it is. Nothing in the fight reads the guise. A hit
 * that takes HP off the holder ends it, on the copy that resolved it and on
 * every copy the hit is told to (`applyReplicatedHit`).
 *
 * ## Ability swaps
 *
 * Five abilities change which ability a body holds, and they share one
 * piece: a floor-scoped override (`EntityStats.abilityOverride`), the one
 * ability the body holds in place of both of its own until it leaves the
 * floor. `activeAbilities` (ability-engine.ts) reads it, so every rule in
 * the engine and the damage context reads it too, and Gastro Acid still
 * wins: a suppressed body holds nothing, override or not. It lives on the
 * stats for `pinchWarped`'s reason (a leader switch keeps it), and the
 * stairs drop it (`statsAfterRebuild`). It reaches the other players on
 * the combat sheet (`CombatSheet.abilityOverride`) and in presence (`ab`),
 * through the `parse*` validators, as a forme does; a party member's own
 * strike that changed it on the floor host comes back in the strike's
 * `self.ability`. Every change goes through one door,
 * `TurnEngine.changeAbilities`, which changes all the bodies it is handed
 * or none: a living body this game owns (its leader and allies; the
 * enemies on the floor's authority; a teammate player's mirror only while
 * the floor host resolves that player's own strike).
 *
 * Mummy and Lingering Aroma (`contactGivesAbility`) give the holder's
 * ability to whoever struck it with a contact move or the regular attack,
 * read in `reactToHit`. Wandering Spirit (`contactSwapsAbility`) trades
 * instead: the holder takes the attacker's first ability that can be
 * traded, and the attacker takes Wandering Spirit. Receiver
 * (`inheritsFaintedAbility`) takes the ability of a teammate within
 * `BALANCE.abilities.teamAbilityRadius` tiles that faints, read where
 * Soul-Heart is (`TurnEngine.answerFaint`). Trace (`floorEntryCopyAbility`)
 * copies the ability of the nearest foe on the floor as it arrives, read
 * first in `TurnEngine.applyFloorEntryAbilities`, so a copied Intrepid
 * Sword still takes effect. A body that holds an ability bound to its
 * species or forme (`UNSWAPPABLE_ABILITIES`: Stance Change, Schooling,
 * Disguise and the rest) keeps its abilities, and an ability that only
 * makes sense on its own holder (`UNCOPYABLE_ABILITIES`: Trace itself,
 * Receiver, Illusion, Wonder Guard and the rest) is never copied. What a
 * body's abilities did as it was built or as the floor began stays as it
 * was: Levitate's footing, Klutz's held-item gate (read off the body's own
 * abilities) and the floor's weather and terrain. None of these draws.
 *
 * ## Neutralizing Gas
 *
 * While a holder stands anywhere on the floor (as Damp does), every other
 * body's abilities do nothing, on both sides (`suppressOtherAbilities`).
 * It goes through the door Gastro Acid and Mold Breaker take:
 * `activeAbilities` (ability-engine.ts) reads `abilitiesNeutralized`
 * (held-abilities.ts), so every rule and the damage context hear it. The
 * holder's own abilities work, and so does an ability bound to a species or
 * form (`UNSWAPPABLE_ABILITIES`). The state is the floor's: the turn engine
 * owns one cloud a floor, naming the bodies there that hold the ability,
 * and hands it to every body on the floor (`TurnEngine.settleNeutralizingGas`)
 * as the floor begins (before the weather roll, Pickup, Screen Cleaner and
 * the terrain setters, so a suppressed Drizzle or Surge sets nothing), as a
 * body arrives (`addEnemy`) or leaves (`removeEntity`), after an ability
 * swap (`changeAbilities`) and as each round begins. Whether a holder's gas
 * is on is read when asked: one that faints or takes Gastro Acid lets the
 * others' abilities back at once. A holder that turns up partway through a
 * floor leaves the weather and terrain as they were, as a copied weather
 * ability does. On a party floor each screen works it out from the bodies it
 * sees, a teammate's mirror among them (its abilities ride its combat
 * sheet), with no wire field of its own. It reads no RNG.
 *
 * Abilities absent from this table fall back to the mainline @pkmn
 * `shortDesc` for text and to @smogon for any damage effect, and the wiki
 * lists them by name as not implemented yet. None of them is Explorers of
 * Sky's now. Honey Gather made one until a find on floor entry stood in
 * for its Treasure Box odds (#6486, part 13), Quick Feet and Slow Start
 * made three until an ability could own a travel-speed change (#6486,
 * part 10). Leaf Guard made six until the status engine
 * learned to read the floor's sky where a status lands
 * (`StatusEngine.getWeather`, #6486), Klutz made five until every passive
 * held-item read went through one gate (`held-item-gate.ts`), and Stall
 * made four until it was read as acting last (see "Priority").
 * The rest came after Explorers of Sky. #6486 built them most common first
 * and closed with part 21, which built Wind Power, Electromorphosis, Dancer
 * and Commander and declined RKS System; any still absent is tracked in
 * `AUDIT_TRACKING` (`scripts/audit-ability-coverage.ts`), by its own ticket
 * or a reason. `docs/audit/ability-coverage.md` (`pnpm run audit:abilities`)
 * lists every one, most common first, with the species that hold it.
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
     *  - the effect is meaningless here, such as the abilities that only
     *    reveal a foe's moves in the main series.
     */
    | { kind: 'declined'; reason: string }
    /** Damage effect already applied by @smogon/calc — documented, not re-applied. */
    | { kind: 'smogonDamage' }
    /**
     * When the holder is damaged by another Pokémon's hit, roll `chance` to
     * inflict `status` on that attacker. `physicalOnly` narrows it to physical
     * hits, contact or not (Static, Poison Point, Flame Body, Cute Charm; the
     * category is tested before the draw, so a special hit draws nothing);
     * without it any damaging hit counts (Stench). The holder
     * goes in as the status SOURCE, which is what lets an infatuation know who
     * charmed it (and refuse a same-gender or genderless pairing). The
     * attacker's twin, a status the holder's own hit lays, is `strikeStatus`.
     */
    | { kind: 'contactStatus'; status: StatusType; chance: number; physicalOnly?: boolean }
    /** Effect Spore: contact rolls one of several statuses at `chance` total. */
    | { kind: 'contactStatusAny'; statuses: StatusType[]; chance: number }
    /**
     * When a physical hit, contact or not, damages the holder, the attacker
     * loses HP equal to `fraction` of the damage dealt (Rough Skin, Iron
     * Barbs). A special move never sets it off: Static's rule (#7240).
     */
    | { kind: 'contactRecoil'; fraction: number }
    /**
     * The holder is immune to `moveType` moves; on being hit it instead heals
     * (`heal`) and/or boosts a stat (`boostStat`) — Volt/Water Absorb, Flash
     * Fire, Lightning Rod, Storm Drain. Levitate (Ground) is handled separately
     * by terrain-traversal.
     */
    | {
          kind: 'typeAbsorb';
          moveType: TypeName;
          heal?: boolean;
          /** Flash Fire's Special Attack, Sap Sipper's Attack, Well-Baked Body's Defense. */
          boostStat?: 'atk' | 'def' | 'spa';
          boostStages?: number;
          /** Motor Drive: the absorbed hit makes the holder move one level faster. */
          boostSpeed?: boolean;
      }
    /**
     * The holder can never be afflicted by these statuses (Limber, Insomnia…).
     * With `weather`, only while that sky is up: Leaf Guard's sun, read where
     * the status lands (`StatusEngine.getWeather`).
     */
    | {
          kind: 'statusImmunity';
          statuses: StatusType[];
          weather?: string;
          /** Only while the holder is in this forme (`DungeonEntity.formeSpecies`): Shields Down's Meteor Form. */
          forme?: string;
      }
    /** The holder's stats can't be lowered by opponents (Clear Body, White Smoke…; Big Pecks: Defense only). */
    | { kind: 'statDropImmunity'; only?: 'atk' | 'def' | 'accuracy' }
    /** The holder can never be struck by a critical hit (Battle/Shell Armor). */
    | { kind: 'critImmunity' }
    /** On floor entry (and every 36 turns) the holder sets the floor weather. */
    | { kind: 'weatherSetter'; weather: WeatherAbilityVerdict }
    /** Survives an otherwise-lethal hit with 1 HP when at full HP (Sturdy). */
    | { kind: 'surviveOHKO' }
    /** On faint, explode for area damage (Aftermath). */
    | { kind: 'faintExplode' }
    /** On arriving on a floor, then every `everyTurns` turns there, the holder gains a speed stage (Speed Boost). */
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
    /**
     * The holder's hits on a poisoned (or badly poisoned) target are always
     * critical hits (Merciless). The crit is still drawn, and the armors,
     * Critical Dodger and Lucky Chant still turn it away.
     */
    | { kind: 'critOnPoisoned' }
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
    /** Every stat-stage change ON the holder is multiplied (Simple ×2, Contrary ×−1). */
    | { kind: 'statChangeScalar'; scalar: number }
    /** Only super-effective (or typeless) damage reaches the holder (Wonder Guard). */
    | { kind: 'superEffectiveOnly' }
    /**
     * Moves carrying this dex flag cannot touch the holder (Soundproof;
     * Bulletproof's `bullet`; Overcoat's `powder`, which keeps Effect Spore
     * off it too).
     */
    | { kind: 'moveFlagImmunity'; flag: MoveFlagImmunity }
    /** Sandstorm and hail never chip the holder (Overcoat). */
    | { kind: 'weatherChipImmunity' }
    /**
     * Whatever reads "is this target asleep" counts the holder as asleep,
     * though it acts as normal (Comatose). Bad Dreams and Hex read it
     * (`countsAsAsleep` in the status engine).
     */
    | { kind: 'countsAsAsleep' }
    /** Status moves other Pokémon aim at the holder fail (Good as Gold). */
    | { kind: 'statusMoveImmunity' }
    /**
     * A status move another Pokémon aims at the holder, if the dex marks it
     * as one that can be turned back (`reflectable`), is used on its user
     * instead (Magic Bounce).
     */
    | { kind: 'reflectStatusMoves' }
    /**
     * A status move another Pokémon aims at the holder, if it can miss, rolls
     * at `scalar` times its accuracy (Wonder Skin).
     */
    | { kind: 'statusMoveAccuracyScalar'; scalar: number }
    /**
     * The holder's moves, and whatever else it inflicts on another Pokémon,
     * pass the target's Reflect, Light Screen, Safeguard and Mist as if they
     * were not up (Infiltrator). Read where each of the four is
     * (`screenScalarFor`, `statusRefused`, `mistBlocksStatDrop`).
     */
    | { kind: 'bypassScreens' }
    /**
     * The holder's contact moves, and its regular attack, go through Protect,
     * the shields and the team guards; Max Guard alone still holds (Unseen
     * Fist). Read where a guard turns a move away (`CombatResolver.guardOn`).
     */
    | { kind: 'contactPassesGuards' }
    /**
     * When a floor begins with the holder on it, or the holder turns up on
     * one partway through, Reflect and Light Screen end on every Pokémon
     * there (Screen Cleaner). Read beside Pickup, on floor entry, and where
     * a late spawn lands (`TurnEngine.applyScreenCleaner`).
     */
    | { kind: 'floorEntryClearScreens' }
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
    /** Its twin on a terrain (Surge Surfer): the holder's attack repeats once while `terrain` covers the floor. */
    | { kind: 'terrainDoubleStrike'; terrain: PMDTerrain }
    /** Attacking the holder costs the attacker `extra` further PP (Pressure). */
    | { kind: 'extraPpCost'; extra: number }
    /** The holder cannot be warped off its tile (Suction Cups). */
    | { kind: 'warpImmunity' }
    /**
     * The holder never has its held item shaken loose by a Trip Trap, nor
     * taken by Magician or Pickpocket (Sticky Hold).
     */
    | { kind: 'itemAnchor' }
    /**
     * Losing the held item to a Trip Trap or a foe's Magician or Pickpocket
     * raises the holder's movement speed (Unburden).
     */
    | { kind: 'unburdenSpeed' }
    /** No explosion resolves while the holder stands on the floor (Damp). */
    | { kind: 'suppressExplosions' }
    /**
     * While the holder stands anywhere on the floor, every other body's
     * abilities do nothing, but for one bound to its species or form
     * (Neutralizing Gas). See "Neutralizing Gas" in the header. Reads no RNG.
     */
    | { kind: 'suppressOtherAbilities' }
    /** Casting a move leaves the holder unable to act next turn (Truant). */
    | { kind: 'pauseAfterMove' }
    /** Sleeping entities within `radius` bleed every turn (Bad Dreams). */
    | { kind: 'sleepAura'; damage: number; radius: number }
    /** An empty-handed holder finds a floor item on entry (Pickup). */
    | { kind: 'floorEntryPickup' }
    /**
     * Run Away: taking a hit that leaves the holder under `hpFraction` of its
     * maximum makes it Terrified (doc 30 §1.1, G4d). The team LEADER is
     * exempt, and its description says so — the one Pokémon the
     * player is steering must never have its attack taken away by an ability
     * it did not choose to bring.
     *
     * A kind of its own rather than a `contactStatus` aimed at the holder:
     * that one rolls a chance against the ATTACKER, and this is a certainty
     * about the DEFENDER. Sharing the row would have made both unreadable.
     */
    | { kind: 'pinchTerrify'; hpFraction: number }
    /**
     * Magic Guard: nothing but a direct hit takes HP from the holder. The
     * engine reads it where weather chip, the status bleeds, recoil and
     * Rough Skin take HP, which is the list its description gives.
     */
    | { kind: 'indirectDamageImmunity' }
    /**
     * A status bleed on the holder changes: `heal` turns each beat into that
     * much HP back (Poison Heal), `scalar` scales it (Heatproof's burn).
     */
    | { kind: 'statusBleed'; statuses: StatusType[]; heal?: boolean; scalar?: number }
    /** A move that strikes a varying number of times strikes the most it can (Skill Link). */
    | { kind: 'maxHits' }
    /** Accuracy and evasion stages count for nothing on the holder's moves and on moves at it (No Guard). */
    | { kind: 'ignoreAccuracyStages' }
    /** The target's abilities do nothing against the holder's moves (Mold Breaker). */
    | { kind: 'moldBreaker' }
    /** Every move the holder uses is Normal-type (Normalize). */
    | { kind: 'normalize' }
    /**
     * Sheer Force: the holder's moves never roll their extra effects. The
     * damage half (×1.3 on a move that has any) is @smogon/calc's, so the row
     * is `smogonDamage` with this in `also`. The rolls are still drawn, so
     * the seeded stream does not move.
     */
    | { kind: 'noSecondaries' }
    /**
     * Gluttony: while the LEADER holds it, the team's belly drain moves
     * `steps` up its table (`BALANCE.bellyDrainStepScales`): x2 alone.
     */
    | { kind: 'bellyDrainSteps'; steps: number }
    /*
     * The team abilities (#6486). A dungeon has no "ally on the field", so
     * each reads the holder's teammates within
     * `BALANCE.abilities.teamAbilityRadius` tiles (`teammatesNear` in
     * ability-engine.ts, the one helper for "teammates near the holder").
     */
    /**
     * Healer: at the end of each of its turns, a teammate near a holder with
     * a harmful status (`MAJOR_STATUSES_AND_DROWSY`) rolls `chance` to be
     * cured of it. Rolled on the teammate's own status tick, by whoever owns
     * its statuses, so a party member's Healer cures your leader too.
     */
    | { kind: 'teamStatusCure'; chance: number }
    /**
     * The holder and its teammates near it cannot be given these `statuses`
     * (Sweet Veil, Aroma Veil). `onlyType` narrows the guarded to that type,
     * the holder included (Flower Veil's Grass), and `fromOthers` lets a
     * body's own doing through (Flower Veil: "by others"). Read where every
     * status lands (`statusRefused`).
     */
    | { kind: 'teamStatusImmunity'; statuses: StatusType[]; onlyType?: TypeName; fromOthers?: boolean }
    /** Another Pokémon cannot lower the stats of the holder or a teammate near it, of `onlyType` when set (Flower Veil). */
    | { kind: 'teamStatDropImmunity'; onlyType?: TypeName }
    /** A teammate's damaging move or regular attack never hurts the holder (Telepathy). */
    | { kind: 'teammateDamageImmunity' }
    /** The holder's and its nearby teammates' hit chance is multiplied by `scalar` (Victory Star). */
    | { kind: 'teamAccuracyScalar'; scalar: number }
    /** As a floor begins, every teammate near the holder gets back `fraction` of its maximum HP (Hospitality). */
    | { kind: 'floorEntryTeamHeal'; fraction: number }
    /*
     * Held items and berries (#6486, part 4). A berry is an item of the
     * `berry` category, eaten on `ItemUseHandler`'s eat path: from the bag,
     * from its own hand (Item Master), or thrown into its mouth.
     */
    /**
     * Klutz: the holder's held item does nothing for it. Read through
     * `held-item-gate.ts`, the one door every passive held-item read goes
     * through. A Mega Stone still works: Mega Evolution reads the stone off
     * the hand, not through the gate.
     */
    | { kind: 'heldItemInert' }
    /**
     * Unnerve: a body on the other side within `radius` tiles of the holder
     * cannot eat a berry or a seed (`abilityUnnervesEater`).
     */
    | { kind: 'foesCannotEat'; radius: number }
    /** Cheek Pouch: a berry the holder eats also gives back `fraction` of its maximum HP. */
    | { kind: 'berryHeal'; fraction: number }
    /** Ripen: the HP or PP a berry the holder eats gives is multiplied by `scalar`. */
    | { kind: 'berryEffectScalar'; scalar: number }
    /** Cud Chew: a berry the holder eats works again at the end of its turn `afterTurns` turns later. */
    | { kind: 'berryRepeat'; afterTurns: number }
    /*
     * Priority (#6486, part 5). A dungeon has no priority bracket, so a
     * "quick" move is read through speed levels instead: see "Priority" in
     * the header.
     */
    /**
     * Prankster (`status`), Triage (`heal`: the dex's heal flag, the
     * draining moves included): the holder's moves of that kind are quick.
     * Once a turn, using one does not use up the holder's action
     * (`TurnEngine.noteQuickMove`), unless it already moves at the top
     * speed level. With `darkImmune`, a quick status move it aims at a
     * Dark-type foe has no effect on it (`abilityTurnsQuickMove`).
     */
    | { kind: 'quickMoves'; moves: 'status' | 'heal'; darkImmune?: boolean }
    /**
     * Quick Draw: when the holder uses a damaging move, `chance` that it
     * does not use up its action (`TurnEngine.noteQuickMove`, once a turn, as
     * for a quick move). The move is not a quick one, so no guard turns it
     * away, as in the main series.
     */
    | { kind: 'quickDraw'; chance: number }
    /**
     * Gorilla Tactics: on each floor the holder can use only the first move
     * it used there (`firstMoveLock` in the status engine, read by
     * `TurnEngine.moveLockReason`). Its regular attack stays free.
     */
    | { kind: 'firstMoveOnly' }
    /**
     * Armor Tail, Dazzling, Queenly Majesty: a quick move (dex priority
     * above 0, or one a `quickMoves` ability quickens) that a foe aims at
     * the holder or a teammate near it is turned away (`abilityTurnsQuickMove`).
     */
    | { kind: 'teamQuickMoveGuard' }
    /**
     * Stall (every move and the regular attack), Mycelium Might (`status`
     * moves only): the holder's swing resolves after every other swing of
     * the round it acts in (`abilityActsLast`). A leader acts when its
     * player does, so it is never put off.
     */
    | { kind: 'actsLast'; moves?: 'status' }
    /** Mycelium Might: the target's abilities do nothing against the holder's status moves (Mold Breaker's path, `withAbilitiesSuppressed`). */
    | { kind: 'statusMoldBreaker' }
    /*
     * Leaving the fight (#6486, part 7). A dungeon has no switching out, so
     * see "Leaving the fight" in the header for what stands in for it.
     */
    /**
     * Regenerator: the holder gets back `fraction` of its maximum HP when it
     * leaves a floor by the stairs (a pitfall too: `performFloorAdvance`), and
     * when, as the team leader, it hands the lead to a teammate
     * (`switchDungeonLeader`'s `leaderStepsDown`). Heal Block stops it.
     * Read by `TurnEngine.regenerateOnLeaving` through `abilityLeaveHeal`.
     */
    | { kind: 'leaveHeal'; fraction: number }
    /**
     * Emergency Exit, Wimp Out: the first hit on a floor that takes the
     * holder from above `hpFraction` of its maximum HP to that share or less,
     * and leaves it standing, warps it to a random tile it can stand on
     * (`warpEntity`, the Warp Trap's path, so Suction Cups and Ingrain hold
     * it). A team leader is exempt, as Run Away's is. Read after the strike
     * resolves (`CombatResolver.resolveSingleTarget`, `abilityPinchWarp`),
     * outside Mold Breaker's reach, as in the main series.
     */
    | { kind: 'pinchWarp'; hpFraction: number }
    /*
     * Stat changes when hit (#6486, part 8): see "Stat changes when hit" in
     * the header.
     */
    /**
     * A hit of the `on` kind that the holder survives changes `stages`
     * (main-series stages; `spe` is one movement-speed level for a while)
     * on `target`: the holder, the attacker, or every other body within
     * `radius` tiles but a team's leader (Cotton Down). With `crossesHp`,
     * only a hit that takes the holder from above that share of its max HP
     * to that share or less (Anger Shell, Berserk). Read in `reactToHit`;
     * a `wind` one where the immunity beside it turns the move away
     * (`abilityStatChangesOnTurnedMove`). Reads no RNG.
     */
    | {
          kind: 'hitStatChange';
          on: HitStatTrigger;
          stages: Partial<Record<HitStat, number>>;
          target: 'holder' | 'attacker' | 'around';
          radius?: number;
          crossesHp?: number;
      }
    /*
     * Knockouts (#6486, part 9): see "Knockouts" in the header.
     */
    /**
     * When the holder's move or regular attack knocks another Pokémon out
     * and the holder is still standing, `stat` rises by one stage (`spe`:
     * one movement-speed level for a while). `'highest'` is the holder's
     * highest of Attack, Defense, Special Attack, Special Defense and Speed
     * as its stats stand (Beast Boost), the first in that order on a tie.
     * Read in the faint handler (`TurnEngine.defeatEntity`, through
     * `abilityKnockoutStages`), and for a party member's strike where the
     * floor host resolves it (`resolvePartyStrike`). Reads no RNG.
     */
    | { kind: 'knockoutStatRise'; stat: HitStat | 'highest' }
    /**
     * When any other Pokémon on the floor faints, `stat` rises by one stage
     * (Soul-Heart). Read where a fainted body leaves the board
     * (`TurnEngine.removeEntity`, beside Retaliate's rally). Reads no RNG.
     */
    | { kind: 'faintStatRise'; stat: HitStat }
    /**
     * The holder's attacks deal `step` more damage for each Pokémon on its
     * side that has fainted on this floor, up to `max` of them (Supreme
     * Overlord). A pmd-damage step off the count the caller passes
     * (`PMDDamageContext.attackerFaintedTeammates`); the floor's tally is
     * the turn engine's (`faintedTeammates`).
     */
    | { kind: 'faintedTeamPower'; step: number; max: number }
    /**
     * When a move or a regular attack knocks the holder out, its user loses
     * the HP the hit took from the holder (Innards Out), unless Magic Guard
     * keeps it; Damp does not stop it. Read once the strike is over
     * (`CombatResolver.resolveSingleTarget`), outside Mold Breaker's reach.
     */
    | { kind: 'knockoutHurtsAttacker' }
    /*
     * Floor entry and travel speed (#6486, part 10): see "Floor entry and
     * travel speed" in the header.
     */
    /**
     * While the holder has a harmful status it moves `levels` faster, a
     * change that never counts down and comes off with the last affliction
     * (Quick Feet). Laid and lifted by the status engine
     * (`StatusEngine.syncHeldSpeed`, through `abilityAfflictedSpeed`).
     * Reads no RNG.
     */
    | { kind: 'afflictedSpeedUp'; levels: number }
    /**
     * As the holder arrives on a floor it moves one level slower for `turns`
     * of its own turns (Slow Start). Read on floor entry and on a late
     * arrival (`TurnEngine.applyFloorEntryAbilities`, through
     * `abilityFloorEntrySlow`). Reads no RNG.
     */
    | { kind: 'floorEntrySlow'; turns: number }
    /**
     * As the holder arrives on a floor, its `stat` rises by one stage
     * (Intrepid Sword, Dauntless Shield). Read where `floorEntrySlow` is,
     * through `abilityFloorEntryStages`. Reads no RNG.
     */
    | { kind: 'floorEntryStatRise'; stat: 'atk' | 'def' }
    /**
     * As the holder arrives on a floor, every foe within `radius` tiles of it
     * loses one stage of `stat` (Supersweet Syrup). Read where
     * `floorEntrySlow` is, through `abilityFloorEntryFoeDrop`. Reads no RNG.
     */
    | { kind: 'floorEntryFoeDrop'; stat: 'evasion'; radius: number }
    /*
     * Afflictions the holder spreads (#6486, part 11): see "Afflictions the
     * holder spreads" in the header.
     */
    /**
     * `contactStatus`'s twin on the ATTACKER's side: once the holder's own
     * damaging hit lands and leaves the target standing, roll `chance` to
     * lay `status` on the target, the holder as its source (Poison Touch,
     * Toxic Chain). `contactOnly` narrows it to a contact move or the
     * regular attack. Shield Dust refuses it. Rolled in
     * `CombatResolver.resolveSingleTargetUnbroken` after the move's own
     * effects (`abilityStrikeStatuses`); the gate comes before the draw.
     */
    | { kind: 'strikeStatus'; status: StatusType; chance: number; contactOnly?: boolean }
    /**
     * A target the holder's move or its `strikeStatus` poisons (or badly
     * poisons) is confused too, the holder as the source (Poison
     * Puppeteer). Read where the strike's statuses are gathered
     * (`CombatResolver.puppeteerConfuses`). Reads no RNG of its own.
     */
    | { kind: 'poisonConfuses' }
    /**
     * Poison and bad poison the holder lays land on Poison and Steel types
     * as on any other (Corrosion). The status engine's type immunity is
     * keyed on the source (`statusRefused`, `abilityPoisonsAnyType`).
     */
    | { kind: 'poisonsAnyType' }
    /**
     * When a move damages the holder and leaves it standing, roll `chance`
     * to disable that move for its user (the `disable` status, which names
     * the move). The regular attack is no move and cannot be disabled, so
     * it draws nothing (Cursed Body). Read in `reactToHit`.
     */
    | { kind: 'hitDisablesMove'; chance: number }
    /**
     * When a physical hit (a physical move or the regular attack) from the
     * player's side damages a wild holder and leaves it standing, a seen
     * `trap` is laid on the attacker's tile, on a solo floor, where the
     * tile can take one (Toxic Debris). Read in `reactToHit`, laid by the
     * turn engine (`TurnEngine.layAbilityTrap`). Reads no RNG.
     */
    | { kind: 'hitLaysTrap'; trap: 'Poison' }
    /*
     * Answers to a stat change (#6486, part 12): see "Answers to a stat
     * change" in the header.
     */
    /**
     * For each of the holder's stats a foe's doing lowers (a drop that
     * landed, its movement speed included), `stat` rises by `stages`
     * (Defiant's Attack, Competitive's Special Attack). Read at the end of
     * the stage path every move takes (`CombatResolver.applyStageSteps`,
     * through `abilityDropAnswers`), so Simple and Contrary scale the rise
     * as they scale any other. Reads no RNG.
     */
    | { kind: 'dropAnswer'; stat: 'atk' | 'spa'; stages: number }
    /**
     * When a foe of the holder within `radius` tiles gets a stat raise, the
     * holder gets the same raise, once, and a copy is never copied again
     * (Opportunist). Solo floors only. Read where `dropAnswer` is
     * (`abilityRaiseCopiers`). Reads no RNG.
     */
    | { kind: 'copyFoeRaise'; radius: number }
    /**
     * Intimidate's flat cut to physical damage does not apply to the
     * holder's hits (Guard Dog). A pmd-damage step (`intimidateCuts`).
     */
    | { kind: 'intimidateImmunity' }
    /**
     * Another Pokémon's move cannot move the holder from its tile: Roar,
     * Whirlwind, Dragon Tail, Circle Throw, a Fling of it (Guard Dog). Read
     * where those moves are refused (`CombatResolver.blowRefusal`, the
     * Fling's throw, through `abilityHoldsAgainstMoves`). A warp trap, an
     * item and its own moves still move it, where `warpImmunity` holds
     * against them all.
     */
    | { kind: 'moveAnchor' }
    /*
     * Finding and taking items (#6486, part 13): see "Finding and taking
     * items" in the header.
     */
    /**
     * As a floor begins, an empty-handed teammate holder (never the leader)
     * finds `item` at `chance` and holds it (Honey Gather's Nectar). Read
     * beside Pickup (`TurnEngine.applyFloorEntryPickup`, through
     * `abilityFloorEntryFind`). One draw, behind the ability and the empty
     * hand.
     */
    | { kind: 'floorEntryFind'; item: string; chance: number }
    /**
     * While the holder stands on the floor, its own player's minimap shows
     * these marker families on unwalked ground, less the surprises (Frisk's
     * items; "Items on the map" in the header). Read by the turn engine's
     * snapshot (`abilityMapReveals`). Reads no RNG.
     */
    | { kind: 'revealsOnMap'; families: readonly MinimapReveal[] }
    /**
     * A thrown item of the team's that reached no body comes back to the
     * empty-handed holder instead of landing, once a floor (Ball Fetch). Read
     * on the thrower's miss path (`ItemUseHandler.throwItem`, through
     * `abilityFetchesMissedThrow`). Reads no RNG.
     */
    | { kind: 'fetchMissedThrow' }
    /**
     * The empty-handed holder takes the held item of a foe its damaging hit
     * leaves standing (Magician). Read after the move's own effects
     * (`CombatResolver`, through `abilityTakesStruckItem`), moved by
     * `TurnEngine.takeItemByAbility`. Reads no RNG.
     */
    | { kind: 'strikeTakesItem' }
    /**
     * The empty-handed holder takes the held item of a foe whose contact hit
     * it survives (Pickpocket). Read in `reactToHit`, moved by
     * `TurnEngine.takeItemByAbility`. Reads no RNG.
     */
    | { kind: 'contactTakesItem' }
    /*
     * Move type, weight and an extra hit (#6486, part 14): see "Move type,
     * weight and an extra hit" in the header.
     */
    /**
     * The holder's `from` moves are `to` moves, for everything that reads a
     * move's type (Refrigerate, Aerilate, Pixilate): Normalize's sibling,
     * read where its retype is (`strikeMoveType`, through
     * `abilityConvertedMoveType`), and by pmd-damage, which hands the calc
     * the ability so its own rule adds the power. A move whose type comes
     * from something else keeps it (`TYPE_CONVERSION_EXEMPT_MOVES`), and the
     * regular attack stays typeless. The row is `smogonDamage` with this in
     * `also`. Reads no RNG.
     */
    | { kind: 'convertMoveType'; from: TypeName; to: TypeName }
    /**
     * When the holder leads a player's team, each damaging move it uses that
     * strikes once strikes a second time at `damageScale` of the damage, as
     * part of the same use (Parental Bond). Read where Chlorophyll's repeat
     * is (`TurnEngine.executeExtraSwing`, `extraSwing` on the floor host,
     * through `abilityStrikesAgain`). Reads no RNG.
     */
    | { kind: 'moveStrikesAgain'; damageScale: number }
    /**
     * The holder's weight is multiplied by `scalar` wherever a move reads it
     * (Heavy Metal, Light Metal). A pmd-damage step, where the weight-keyed
     * damage rules read the two bodies' weights (`abilityWeightScalar`).
     */
    | { kind: 'weightScalar'; scalar: number }
    /**
     * The holder's hits deal `scalar` times their damage to a target that
     * arrived on its tile this turn (Stakeout). A pmd-damage step off
     * `PMDDamageContext.defenderArrivedThisTurn`, which the turn engine keeps
     * (`TurnEngine.arrivedThisTurn`).
     */
    | { kind: 'freshTargetPower'; scalar: number }
    /*
     * The highest stat, in sun or on Electric Terrain (#6486, part 15): see
     * that section of the header.
     */
    /**
     * While the floor's sky is `weather` (Protosynthesis) or its terrain is
     * `terrain` (Quark Drive), the holder's highest stat (`highestStatOf`)
     * is `scalar` times as high: a pmd-damage step on the hits it strikes
     * with that stat or takes on it (`highestStatBoost`). A Speed that is
     * highest is `speedLevels` movement-speed levels instead, a held
     * travel-speed change the status engine lays and lifts
     * (`StatusEngine.syncHeldSpeed`, through `abilityHighestStatSpeed`).
     * Reads no RNG.
     */
    | { kind: 'highestStatBoost'; weather?: string; terrain?: PMDTerrain; scalar: number; speedLevels: number }
    /*
     * Damage auras (#6486, part 20): see "Damage auras" in the header. Each
     * is a pmd-damage step, off the abilities the strike's context names
     * (`PMDDamageContext.attackerTeamAbilities`, `defenderTeamAbilities`,
     * `fieldAbilities`). None reads RNG.
     */
    /**
     * A teammate's hit, when the holder stands within the team abilities'
     * reach of the teammate, deals `scalar` times its damage: a special move
     * only with `special` (Battery), else any move or regular attack (Power
     * Spot). Never the holder's own; two holders do not stack.
     */
    | { kind: 'teamPower'; scalar: number; special?: boolean }
    /**
     * A hit on a teammate within the team abilities' reach of the holder
     * deals `scalar` times its damage (Friend Guard). Never the holder's
     * own; two holders do not stack; a Mold Breaker's hit passes it.
     */
    | { kind: 'teamDamageScalar'; scalar: number }
    /**
     * A move of `type`, used by or on a Pokémon within
     * `BALANCE.abilities.fieldAuraRadius` tiles of the holder, deals `scalar`
     * times its damage (Dark Aura, Fairy Aura). Two of one type do not stack.
     */
    | { kind: 'typeAura'; type: TypeName; scalar: number }
    /** With the holder in reach (`typeAura`'s), a type aura's hit deals `scalar` times its damage instead (Aura Break). */
    | { kind: 'auraBreak'; scalar: number }
    /**
     * In every hit in reach (`typeAura`'s), the `stat` the hit reads is
     * `scalar` times as high on a Pokémon without this ability (Beads,
     * Sword, Tablets and Vessel of Ruin).
     */
    | { kind: 'ruin'; stat: Exclude<HitStat, 'spe'>; scalar: number }
    /*
     * Terrain and weather setters (#6486, part 16): see "Terrain and weather
     * setters" in the header.
     */
    /**
     * As a solo floor begins with the holder on it, `terrain` covers the
     * floor for the rest of it, as the move of that name lays it (the four
     * Surges, Hadron Engine). Read beside the other floor-entry abilities
     * (`TurnEngine.applyFloorEntryTerrain`, through `floorEntryTerrain`).
     * Never on a party floor: a floor's terrain has no wire field. Reads no RNG.
     */
    | { kind: 'terrainSetter'; terrain: PMDTerrain }
    /**
     * A damaging hit by another Pokémon that the holder survives starts
     * `weather` (Sand Spit's sandstorm, the store's token) or lays `terrain`
     * (Seed Sower's Grassy Terrain), unless the floor already has it. Read in
     * `reactToHit`; the turn engine's door (`TurnEngine.setFieldByAbility`)
     * starts a sky only on the game that owns it and lays a terrain only on a
     * solo floor. Reads no RNG.
     */
    | { kind: 'hitSetsField'; weather?: 'sandstorm'; terrain?: PMDTerrain }
    /**
     * While the floor's sky is `weather` (Orichalcum Pulse's sun) or its
     * terrain is `terrain` (Hadron Engine's Electric Terrain), the holder's
     * `stat` is `scalar` times as high: a pmd-damage step on the hits it
     * strikes with that stat (`fieldStatBoost`). The calc's own rule is
     * never handed either (`APPLIED_HERE`). Reads no RNG.
     */
    | { kind: 'fieldStatBoost'; stat: 'atk' | 'spa'; weather?: string; terrain?: PMDTerrain; scalar: number }
    /**
     * While a living holder is on the floor, a move that is super effective
     * on a Flying type because of that type hits the Flying type as a
     * neutral one instead (Delta Stream). A pmd-damage step off
     * `PMDDamageContext.strongWinds`, which the strike context sets from
     * the bodies on the floor (`abilityStrongWindsOnFloor`). Reads no RNG.
     */
    | { kind: 'strongWinds' }
    /**
     * While a living holder is on the floor and its sky is `weather` (the
     * store's token), a damaging move of `type` fails, whoever uses it, on
     * both sides (Primordial Sea, Desolate Land). Read before a move aims
     * (`smotheredBySky`), by the resolver and by every AI that chooses one.
     * Reads no RNG.
     */
    | { kind: 'skySmothersType'; weather: 'rain' | 'sunny'; type: 'Fire' | 'Water' }
    /*
     * Charge, copying and partners (#6486, part 21): see that section of the
     * header.
     */
    /**
     * A hit of the `on` kind (any damaging hit, or a wind move: the dex's
     * `wind` flag) that lands on the holder and leaves it standing makes it
     * Charged, the `charged` status: its next Electric-type move deals
     * `BALANCE.abilities.chargedPowerScalar` times the damage, and using it
     * spends the charge (`CombatResolver.strikes`). Wind Power,
     * Electromorphosis. Read in `reactToHit`, through the hooks' `charge`.
     * Reads no RNG.
     */
    | { kind: 'hitCharges'; on: 'any' | 'wind' }
    /**
     * When another Pokémon within `radius` tiles uses a dance move (the dex's
     * `dance` flag), the holder uses the same move straight after it, once a
     * turn, as a called move: no PP, the move's first rank, and never copied
     * again (Dancer). Solo floors only. Read by the turn engine once the
     * dance has resolved (`TurnEngine.answerDance`, through
     * `abilityDanceCopiers`). Reads no RNG of its own.
     */
    | { kind: 'copyDance'; radius: number }
    /**
     * A `partner` species on the holder's side within the team abilities'
     * reach (`teammatesNear`) gets `stages` (main-series stages; `spe` is one
     * movement-speed level for a while) as a floor begins, or as either of
     * the two turns up partway through one, once a floor (Commander's
     * Dondozo). Read where the floor-entry abilities are
     * (`TurnEngine.applyFloorEntryAbilities`, through
     * `abilityCommandedPartner`). Reads no RNG.
     */
    | { kind: 'partnerStatRise'; partner: string; stages: Partial<Record<HitStat, number>> }
    /**
     * Formes that change mid-floor (#6486, part 18): see that section of
     * the header.
     */
    /**
     * Switches a holder of the pair's species between the two formes its
     * ability names (`abilityFormePair`, battle-formes.ts), at the moment
     * `when` names:
     *  - `hpAbove`: the other forme while its HP is above `fraction` of its
     *    maximum, the base at that share or below, as a floor begins and at
     *    the end of each of its turns (Schooling, Shields Down);
     *  - `eachTurn`: the other forme from the one it is in, at the end of
     *    each of its turns (Hunger Switch);
     *  - `leavingFloor`: the other forme as it leaves a floor, for good
     *    (Zero to Hero);
     *  - `hpAtOrBelow`: the other forme once its HP is at or below `fraction`
     *    at the end of one of its turns, until the floor ends; as the next
     *    one begins its HP is read again, both ways (Power Construct);
     *  - `floorEntry`: the other forme as a floor begins with it there, for
     *    good (Tera Shift);
     *  - `stance`: the other forme just before a damaging move or its
     *    regular attack, the base just before `baseMove` (Stance Change).
     * Read through `abilityFormeAt` and `abilityStanceForme`; changed by the
     * engine's `changeForme`. Reads no RNG.
     */
    | {
          kind: 'formeChange';
          when: FormeChangeMoment;
          fraction?: number;
          baseMove?: string;
      }
    /*
     * One-hit shields and disguises (#6486, part 19): see that section of
     * the header.
     */
    /**
     * The first hit of a floor that would damage the holder lands on its
     * shield instead (Disguise, Ice Face): `on` names which hits (`any`
     * damaging hit, or a `physical` one: a physical move or the regular
     * attack), and the holder loses `chipFraction` of its maximum HP in the
     * hit's place (Disguise's eighth; none for Ice Face). The shield is
     * spent (`EntityStats.shieldBroken`) and the holder takes the pair's
     * other forme (`brokenForme`); a new floor brings it back, and so does
     * `restoredIn`'s sky at the end of the holder's turn (Ice Face in
     * hail). Read through `abilityShieldsHit` in the damage step and
     * `abilityShieldRestores` at the turn's end. Reads no RNG.
     */
    | { kind: 'hitShield'; on: 'any' | 'physical'; chipFraction?: number; restoredIn?: string; brokenForme: string }
    /**
     * After the holder uses one of `moves`, it has caught something
     * (`EntityStats.gulpMissile`): `catches.high` while its HP is above
     * `gorgingAtOrBelow` of its maximum, `catches.low` at that share or
     * below. The next damaging hit it takes from another Pokémon spits it
     * at the attacker, which loses `damageFraction` of its own maximum HP
     * and has its Defense lowered one stage (the high catch) or is
     * paralyzed (the low one). Gulp Missile. Read through
     * `abilityGulpCatch` after the use, and among the defender's answers
     * (`reactToHit`) for the spit. Reads no RNG.
     */
    | {
          kind: 'gulpMissile';
          moves: readonly string[];
          damageFraction: number;
          gorgingAtOrBelow: number;
          catches: { readonly high: string; readonly low: string };
      }
    /**
     * The holder appears as another Pokémon (Illusion): a wild one as a
     * species of its floor's spawn table, one on a player's team as the
     * last other member of its team (`illusion.ts`). The guise
     * (`EntityStats.illusion`) draws it and names it in the log, for
     * everyone but its own player, until a hit takes HP off it. Nothing in
     * the fight reads it: its types, moves and stats stay its own. Reads no
     * RNG from the gameplay stream.
     */
    | { kind: 'illusion' }

    /*
     * Ability swaps (#6486, part 17): see "Ability swaps" in the header.
     */
    /**
     * A contact move or the regular attack that damages the holder gives
     * the attacker the holder's ability, in place of both of its own, for
     * the rest of the floor (Mummy, Lingering Aroma). Read in `reactToHit`,
     * changed by `TurnEngine.changeAbilities`. Reads no RNG.
     */
    | { kind: 'contactGivesAbility' }
    /**
     * A contact move or the regular attack that damages the holder trades
     * abilities: the holder takes the attacker's first one that can be
     * traded, and the attacker takes the holder's (Wandering Spirit). Read
     * in `reactToHit`. Reads no RNG.
     */
    | { kind: 'contactSwapsAbility' }
    /**
     * The holder takes the ability of a teammate within `radius` tiles
     * that faints (Receiver), once, since the ability it takes replaces
     * this one. Read in `TurnEngine.answerFaint`. Reads no RNG.
     */
    | { kind: 'inheritsFaintedAbility'; radius: number }
    /**
     * As it arrives on a floor, the holder copies the ability of the
     * nearest foe on the floor (Trace). Read first in
     * `TurnEngine.applyFloorEntryAbilities`. Reads no RNG.
     */
    | { kind: 'floorEntryCopyAbility' };

/** When a `formeChange` ability switches its holder's forme. */
export type FormeChangeMoment = 'hpAbove' | 'hpAtOrBelow' | 'eachTurn' | 'leavingFloor' | 'floorEntry' | 'stance';

export interface PMDAbilityEffect {
    /** Canonical @pkmn ability name (matches species.abilities values). */
    name: string;
    /**
     * What the ability does here, in this project's own words: one or more
     * whole sentences, written from the engine's behavior (see the header).
     */
    description: string;
    /** Structured effect the engine reads (Phase 2 mechanics). */
    mechanic: PMDAbilityMechanic;
    /**
     * Further effects of the same ability, for one that does more than one
     * thing (Dry Skin: a Water absorb AND rain regen). The engine reads them
     * beside `mechanic`; `mechanic` is the one that names the ability's kind.
     */
    also?: PMDAbilityMechanic[];
}

/** The team abilities' reach in tiles, for the lines that print it (`teammatesNear`). */
const TEAM_RADIUS = ABILITY_TUNING.teamAbilityRadius;

/** Unnerve's reach in tiles, for its line (`abilityUnnervesEater`). */
const UNNERVE_RADIUS = ABILITY_TUNING.unnerveRadius;

/** When Cud Chew's berry comes back, in words: "its next turn" at the tuned one turn. */
const CUD_CHEW_WHEN =
    ABILITY_TUNING.cudChewDelayTurns === 1 ? 'its next turn' : `its turn ${ABILITY_TUNING.cudChewDelayTurns} turns later`;

/** What a quick move buys its user (Prankster, Triage), for both lines (`TurnEngine.noteQuickMove`). */
const QUICK_ACTION =
    "Once a turn, using a quick move does not use up its turn: it gets one more action that turn, as a Pokémon one speed level faster would. At the top speed level it gains nothing. On a party floor a player's own leader does not get the extra action, because every player's actions in a round are counted alike.";

/** The abilities that turn a quick move away, for the lines of the two that make one. */
const QUICK_GUARDS = 'Armor Tail, Dazzling and Queenly Majesty turn them away.';

/** Armor Tail, Dazzling and Queenly Majesty, one line for the three (`abilityTurnsQuickMove`). */
const QUICK_GUARD_LINE = `A quick move a foe aims at it, or at a teammate within ${TEAM_RADIUS} tiles of it, is turned away and does nothing. A move is quick if it strikes first in the main series, such as Quick Attack, Sucker Punch or Fake Out, or if Prankster or Triage makes it quick. A foe with Mold Breaker gets through.`;

/** Why a leader's Stall or Mycelium Might never holds it back (`abilityActsLast`). */
const ACTS_LAST_LEADER = 'A team leader is never held back: it acts when its player does.';

/**
 * Emergency Exit and Wimp Out, one line for the two (`abilityPinchWarp`).
 * "half" is `pinchWarpHpFraction` in words; the descriptions spec fails
 * when a retune leaves it behind.
 */
const PINCH_WARP_LINE =
    "The first time on a floor that a hit takes it from above half its maximum HP to half or less, it warps to a random spot on the floor, as a Warp Trap would send it. Suction Cups or Ingrain keeps it where it is. A team's leader is never affected.";

/**
 * Anger Shell and Berserk's trigger, in words (`hitStatChange`'s
 * `crossesHp`). "half" is `pinchStatsHpFraction`; the descriptions spec
 * fails when a retune leaves it behind.
 */
const PINCH_STATS_WHEN = 'When a hit takes it from above half its maximum HP to half or less and it survives';

/** A speed change an on-hit ability makes, as its lines say it (one level, timed). */
const FOR_A_WHILE = 'for a while';

/** Gooey and Tangling Hair, one line for the two (`hitStatChange` on the attacker). */
const SLOWS_ATTACKER_LINE = `When a contact move or a regular attack damages it and it survives, the attacker moves one level slower ${FOR_A_WHILE}.`;

/** What sets off Moxie and its kin (`knockoutStatRise`), in words. */
const KNOCKOUT_WHEN = 'When its move or its regular attack knocks out another Pokémon and it is still standing';

/**
 * Why Soul-Heart and Supreme Overlord never count a team leader's fall: it
 * ends a solo run, and in a party the leader goes down as a spectator on
 * its own player's game, never through the faint that counts here.
 */
const LEADER_FALL_UNCOUNTED = "A team leader's fall is not counted.";

/** When the floor-entry abilities act (`TurnEngine.applyFloorEntryAbilities`), in words. */
const ON_ARRIVAL = 'When a floor begins with it there, or when it turns up partway through one';

/** What sets off Poison Touch and Toxic Chain (`strikeStatus`), in words, for the hits `which` names. */
const STRIKE_LANDS = (which: string): string => `When ${which} damages another Pokémon and leaves it standing`;

/** Shield Dust's answer to a `strikeStatus`, which it refuses as it does a move's extra effect. */
const SHIELD_DUST_REFUSES = 'A target with Shield Dust is not affected.';

/**
 * Defiant and Competitive, one line for the two (`dropAnswer`). Intimidate
 * here is pmd-damage's flat cut, not a drop, so it never sets them off.
 */
const DROP_ANSWER_LINE = (stat: string): string =>
    `For each of its stats a foe lowers, its ${stat} rises by ${stagesText(ABILITY_TUNING.dropAnswerStages * BALANCE.pmdStagesPerMainlineStage)}. A drop to its movement speed counts, and so does a raise a foe gives it that Contrary turns into a drop. A drop it makes itself does not, nor one that is kept off. Intimidate here is a flat cut to the damage of physical hits, not a drop, so it does not set it off.`;

/** Magician's and Pickpocket's opening: when it takes the foe's item. */
const THEFT_TAKER = (when: string): string => `${when} it takes that item into its own empty hands.`;

/** What Magician and Pickpocket share: who keeps an item, and the party rule. */
const THEFT_RULES =
    "An item stuck in place, or held by Sticky Hold, stays put, and Unburden answers the loss. A wild Pokémon drops what it took where it faints. On a party floor only the floor host's game moves an item, and only between a wild Pokémon and the host's own team.";

/** A share as a whole percentage, for a line that prints a tuned chance. */
const pct = (share: number): string => `${Math.round(share * 100)}%`;

/** A share of a hit in words ("a quarter"), else a percentage, for Parental Bond's line. */
const shareText = (share: number): string =>
    ({ 0.125: 'an eighth', 0.25: 'a quarter', 0.5: 'half', 0.75: 'three quarters' } as Record<number, string>)[share] ?? pct(share);

/** A damage factor in words ("double"), else "N times", for Stakeout's line. */
const factorText = (factor: number): string =>
    ({ 1.5: 'one and a half times', 2: 'double', 3: 'triple' } as Record<number, string>)[factor] ?? `${factor} times`;

/**
 * Protosynthesis and Quark Drive, one line for the two (`highestStatBoost`):
 * `when` opens it ("In sun"), `lasts` names what has to hold.
 */
const HIGHEST_STAT_LINE = (when: string, lasts: string, extra = ''): string =>
    `${when}, its highest stat is ${ABILITY_TUNING.highestStatScalar} times as high. An Attack or Special Attack that is highest makes the moves it strikes with that stat hit harder, its regular attack striking with Attack, and a Defense or Special Defense that is highest makes the moves that strike that stat hurt it less. If Speed is highest, it moves one level faster instead, for as long as ${lasts}.${extra} Its stats are compared as they are, without stages, and on a tie the first of Attack, Defense, Special Attack, Special Defense and Speed wins.`;

/** The reach of the auras and the Ruin abilities in tiles, for their lines (`abilityFieldAurasAround`). */
const FIELD_RADIUS = ABILITY_TUNING.fieldAuraRadius;

/** Which hits an aura or a Ruin ability reaches, in words: the opening of each line. */
const FIELD_REACH = `In a hit whose user or target is within ${FIELD_RADIUS} tiles of it, its own hits included, on either side`;

/** Dark Aura and Fairy Aura, one line for the two (`typeAura`). */
const TYPE_AURA_LINE = (type: TypeName, name: string): string =>
    `${FIELD_REACH}, a ${type}-type move deals ${ABILITY_TUNING.typeAuraScalar} times its damage. With a Pokémon with Aura Break in that reach too, the move deals ${shareText(ABILITY_TUNING.auraBreakScalar)} of its damage instead. A second ${name} adds nothing more.`;

/**
 * The four Ruin abilities, one line for the four (`ruin`): `stat` is the
 * stat a hit reads, with the words for which side of the hit owns it.
 */
const RUIN_LINE = (stat: string, name: string): string =>
    `${FIELD_REACH}, ${stat} counts as ${ABILITY_TUNING.ruinStatScalar} times as high, unless the Pokémon it belongs to has ${name} too.`;

/** Battery and Power Spot, one line for the two (`teamPower`): `which` names the hits it powers. */
const TEAM_POWER_LINE = (which: string, name: string, scalar: number): string =>
    `A teammate within ${TEAM_RADIUS} tiles of it deals ${scalar} times the damage with ${which}. Its own hits are not powered up, and a second ${name} nearby adds nothing more.`;

/** Teravolt and Turboblaze, one line for the two (`moldBreaker`). */
const MOLD_BREAKER_LINE =
    "The target's abilities do nothing against its moves, as with Mold Breaker: a Sturdy, a Levitate, a Wonder Guard or an ability that absorbs a type does not stop them, and a Static or a Rough Skin does not answer them.";

/** A weight factor in words ("twice as heavy"), for Heavy Metal's and Light Metal's lines. */
const weightText = (factor: number): string =>
    ({ 2: 'twice as heavy', 0.5: 'half as heavy' } as Record<number, string>)[factor] ?? `${factor} times as heavy`;

/**
 * The moves whose type comes from something other than the move, so an
 * ability that converts a move's type leaves them alone (`convertMoveType`):
 * the dungeon, the held Berry, the weather, the user's own type, a held
 * plate, the terrain. Struggle is no move of the user's at all. The main
 * series' list; pmd-damage keeps the calc to it, which would otherwise
 * convert the ones this game works out by its own rule.
 */
export const TYPE_CONVERSION_EXEMPT_MOVES: ReadonlySet<string> = new Set([
    'hiddenpower', 'naturalgift', 'weatherball', 'revelationdance', 'judgment', 'multiattack',
    'technoblast', 'terrainpulse', 'terablast', 'naturepower', 'struggle',
]);

/** Refrigerate, Aerilate and Pixilate, one line for the three (`convertMoveType`). */
const TYPE_CONVERSION_LINE = (to: TypeName): string =>
    `Its Normal-type moves are ${to}-type moves, with a fifth more power. Everything that reads a move's type reads ${to}: the type chart, the same-type bonus, an ability that absorbs a type, Wonder Guard, and how a Pokémon picks its moves. A move whose type comes from something else keeps it, such as Hidden Power, Weather Ball or Natural Gift. Its regular attack stays typeless.`;

/**
 * Wind Power and Electromorphosis, what being Charged does (`hitCharges`,
 * the `charged` status). "double" is `chargedPowerScalar` in words; the
 * descriptions spec fails when a retune leaves it behind.
 */
const CHARGED_LINE = `Its next Electric-type move deals ${factorText(ABILITY_TUNING.chargedPowerScalar)} the damage, to every Pokémon and in every strike of that one use, and using it spends the charge, hit or miss. Until then the charge lasts until the floor ends.`;

/** Heavy Metal and Light Metal, one line for the two (`weightScalar`). */
const WEIGHT_LINE = (scalar: number, other: string): string => {
    const [heavier, lighter] = scalar > 1 ? ['harder', 'less hard'] : ['less hard', 'harder'];
    return `It counts as ${weightText(scalar)} wherever a move reads a Pokémon's weight: Low Kick and Grass Knot hit it ${heavier}, Heavy Slam and Heat Crash hit it ${lighter}, and its own Heavy Slam and Heat Crash hit ${heavier}. With ${other} as well, the two cancel out.`;
};

/**
 * Who a `formeChange` ability switches, for the lines that say it: a
 * body on a player's team, as Relic Song's change (`changeForme`).
 */
const FORME_WHO = "Only a Pokémon on a player's team changes: a wild one stays in the form it appeared in.";

/** What a change of forme keeps (`reformStats`), for the same lines. */
const FORME_KEEPS = "Its stats become the new form's, with whatever it has gained on top kept and its HP at the same share of its maximum.";

/**
 * Schooling and Shields Down, one line for the two (`formeChange`'s
 * `hpAbove`): `fraction` is the tuned share, in words.
 */
const FORME_HP_LINE = (species: string, alternate: string, base: string, fraction: number, extra = ''): string =>
    `As a floor begins with it there, and at the end of each of its turns, ${species} takes ${alternate} while its HP is above ${shareText(fraction)} of its maximum, and ${base} at ${shareText(fraction)} or below.${extra} ${FORME_KEEPS} ${FORME_WHO}`;

/**
 * One-hit shields and disguises (#6486, part 19): what every line of the
 * four says about Mold Breaker, which switches the holder's abilities off
 * for the strike (`withAbilitiesSuppressed`).
 */
const SHIELD_MOLD = 'A move that ignores abilities, and any move or regular attack of a Mold Breaker, goes straight through it.';

/** Who is drawn in a shield's other form: a body on a player's team, as `FORME_WHO` says. */
const SHIELD_LOOK = (forme: string): string =>
    `On a player's team it shows as its ${forme}; a wild one keeps the look it appeared with.`;

/**
 * The abilities an ability swap never takes off a body or puts on one
 * (#6486, part 17): each belongs to its holder's species or form, so
 * Mummy, Lingering Aroma and Wandering Spirit leave a body holding one of
 * them as it is, and Trace and Receiver never take one. The main series'
 * list, less the ones no Pokémon here holds.
 */
export const UNSWAPPABLE_ABILITIES: ReadonlySet<string> = new Set([
    'Battle Bond', 'Comatose', 'Commander', 'Disguise', 'Gulp Missile', 'Hunger Switch', 'Ice Face',
    'Multitype', 'Power Construct', 'RKS System', 'Schooling', 'Shields Down', 'Stance Change',
    'Tera Shift', 'Zen Mode', 'Zero to Hero',
]);

/**
 * The abilities Trace and Receiver never copy (#6486, part 17): the
 * unswappable ones, and those that only work on the holder they were made
 * for (an Illusion with no disguise to wear, a Wonder Guard on a body that
 * is not a Shedinja's one HP) or would copy again (Trace, Receiver).
 */
export const UNCOPYABLE_ABILITIES: ReadonlySet<string> = new Set([
    ...UNSWAPPABLE_ABILITIES,
    'Flower Gift', 'Forecast', 'Illusion', 'Imposter', 'Neutralizing Gas', 'Power of Alchemy',
    'Protosynthesis', 'Quark Drive', 'Receiver', 'Trace', 'Wonder Guard',
]);

/**
 * An ability name off the wire (`CombatSheet.abilityOverride`, presence
 * `ab`, a strike's `self.ability`) in the dex's spelling, or undefined for
 * a name the dex does not know, which the parsers drop rather than refuse
 * the payload for.
 */
export function knownAbilityName(name: string | null | undefined): string | undefined {
    if (!name) return undefined;
    const ability = pmdGenerations.get(9).abilities.get(name);
    return ability?.exists ? ability.name : undefined;
}

/** How long an ability swap lasts, for the five lines (`EntityStats.abilityOverride`). */
const UNTIL_FLOOR_ENDS = 'until the end of the floor';

/** Who keeps its abilities through a swap (`UNSWAPPABLE_ABILITIES`), in words. */
const SWAP_FIXED = 'whose ability belongs to its species or form, such as Stance Change, Schooling or Disguise';

/** What Trace and Receiver never take (`UNCOPYABLE_ABILITIES`), in words. */
const COPY_REFUSED =
    'An ability that only works for the Pokémon it belongs to is not taken, such as Trace, Receiver, Illusion or Wonder Guard, and neither is one that belongs to a species or form.';

/** Mummy and Lingering Aroma, one line for the two (`contactGivesAbility`). */
const GIVES_LINE = (name: string): string =>
    `When a contact move or the regular attack of another Pokémon damages it, the attacker's ability becomes ${name} in place of both of its own ${UNTIL_FLOOR_ENDS}, so the attacker passes it on in the same way. An attacker that already has ${name} is not changed, and neither is one ${SWAP_FIXED}.`;

/**
 * Steps on the engine's 0–20 stage scale, in the stages a description counts
 * (one per mainline stage, as the move descriptions count them).
 */
function stagesText(pmdSteps: number): string {
    const stages = pmdSteps / BALANCE.pmdStagesPerMainlineStage;
    const word = ['no', 'one', 'two', 'three', 'four'][stages] ?? String(stages);
    return `${word} stage${stages === 1 ? '' : 's'}`;
}

/**
 * The weather setters' party rule, for every one of their lines
 * (`weatherSetter`): on a party floor the floor host settles the sky from
 * every team's abilities and the wild side's (floor-weather.ts).
 */
const WEATHER_SETTER_PARTY =
    "On a party floor it counts too, on any player's team or on the wild side: the floor host's game settles the sky for every player.";

/** What a weather setter does as a floor begins, `sky` its whole sentence (`weatherSetter`). */
const WEATHER_SETTER_LINE = (sky: string): string =>
    `When a floor begins with it on the floor, ${sky} ${WEATHER_SETTER_PARTY}`;

/** Air Lock, Cloud Nine and Delta Stream's sky: clear, over any other weather ability (`resolveWeatherVerdicts`). */
const CLEAR_SKY = 'the floor starts with clear skies instead of rolling its weather, whatever other weather ability is there.';

/** What Primordial Sea and Desolate Land do to one type (`skySmothersType`). */
const SMOTHERS_LINE = (type: string, sky: string): string =>
    `While it is on the floor and it ${sky}, damaging ${type}-type moves fail, whoever uses them: foes, itself and its own team alike.`;

/**
 * Why a terrain an ability lays stays off a party floor: a floor's terrain
 * has no wire field, and each player's game lays one from the moves it sees.
 */
const TERRAIN_SOLO_ONLY =
    "On a party floor it lays none: each player's game lays a terrain from the moves it sees used, and nothing would tell the other games about one an ability laid.";

/** The terrain names a line prints, by the floor conditions' tokens. */
const TERRAIN_NAMES: Readonly<Record<PMDTerrain, string>> = {
    electricTerrain: 'Electric Terrain',
    grassyTerrain: 'Grassy Terrain',
    mistyTerrain: 'Misty Terrain',
    psychicTerrain: 'Psychic Terrain',
};

/**
 * The four Surges and Hadron Engine, one line (`terrainSetter`). Two of
 * them on one floor settle by `TERRAIN_SETTER_ORDER`, which the line names.
 */
const TERRAIN_SETTER_LINE = (terrain: PMDTerrain, extra = ''): string =>
    `In a solo run, when a floor begins with it on the floor, ${TERRAIN_NAMES[terrain]} covers the whole floor, as the move ${TERRAIN_NAMES[terrain]} would, until another terrain replaces it or a move ends it. If another terrain ability is there too, the first of Electric, Grassy, Misty and Psychic Terrain is the one laid.${extra} ${TERRAIN_SOLO_ONLY}`;

/** A stat factor in words ("a third higher"), for Orichalcum Pulse's and Hadron Engine's lines. */
const raiseText = (factor: number): string =>
    ({ [4 / 3]: 'a third higher', 1.5: 'half again as high', 2: 'twice as high' } as Record<number, string>)[factor] ?? `${factor} times as high`;

/** The damage the same factor adds, in words ("a third more"). */
const moreText = (factor: number): string =>
    ({ [4 / 3]: 'a third more', 1.5: 'half again as much', 2: 'double the' } as Record<number, string>)[factor] ?? `${factor} times the`;

/** What a hit sets off for Sand Spit and Seed Sower (`hitSetsField`), in words. */
const HIT_SURVIVED = "another Pokémon's move or regular attack damages it and it survives";

/** Keyed by the @pkmn ability name (exact casing from species.abilities). */
export const PMD_ABILITY_EFFECTS: Record<string, PMDAbilityEffect> = {
    Aftermath: {
        name: 'Aftermath',
        description: "When it faints it explodes: every Pokémon next to it loses HP equal to a quarter of the fainted Pokémon's maximum HP. A Pokémon with Damp anywhere on the floor stops the blast.",
        mechanic: { kind: 'faintExplode' },
    },
    'Air Lock': {
        name: 'Air Lock',
        description: WEATHER_SETTER_LINE(CLEAR_SKY),
        mechanic: { kind: 'weatherSetter', weather: 'clear' },
    },
    'Anger Point': {
        name: 'Anger Point',
        description: 'When a critical hit strikes it and it survives, its Attack and Special Attack jump to the highest stage.',
        mechanic: { kind: 'critMaxOffense' },
    },
    Anticipation: {
        name: 'Anticipation',
        description: "It has no effect in this game. In the main series it warns of a foe's dangerous moves.",
        mechanic: {
            kind: 'declined',
            reason: "All it does is warn of a foe's moves, and nothing in a dungeon acts on such a warning. Explorers of Sky gave it no use either.",
        },
    },
    'Arena Trap': {
        name: 'Arena Trap',
        description: 'When another Pokémon damages it and it survives, that attacker has a 12% chance to be held in place, unable to walk away. A Flying-type attacker is never held.',
        mechanic: { kind: 'immobiliseAttacker', chance: 0.12, onlyType: 'Ground' },
    },
    'Bad Dreams': {
        name: 'Bad Dreams',
        description: `A sleeping Pokémon within ${ABILITY_TUNING.badDreamsRadius} tiles of it, on either side, falls into a nightmare. A sleeper that cannot have one loses ${ABILITY_TUNING.badDreamsDamage} HP every turn instead.`,
        mechanic: {
            kind: 'sleepAura',
            damage: ABILITY_TUNING.badDreamsDamage,
            radius: ABILITY_TUNING.badDreamsRadius,
        },
    },
    'Battle Armor': {
        name: 'Battle Armor',
        description: 'Critical hits never land on it.',
        mechanic: { kind: 'critImmunity' },
    },
    Blaze: {
        name: 'Blaze',
        description: 'While its HP is under a quarter of its maximum, its Fire-type moves deal double damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    Chlorophyll: {
        name: 'Chlorophyll',
        description: "In sunny weather, when it is on a player's team, as the leader or a partner, each damaging attack it makes strikes a second time, for the one PP the move costs.",
        mechanic: { kind: 'weatherDoubleStrike', weather: 'sunny' },
    },
    'Clear Body': {
        name: 'Clear Body',
        description: 'Other Pokémon cannot lower its stats. Its own moves still can.',
        mechanic: { kind: 'statDropImmunity' },
    },
    'Cloud Nine': {
        name: 'Cloud Nine',
        description: WEATHER_SETTER_LINE(CLEAR_SKY),
        mechanic: { kind: 'weatherSetter', weather: 'clear' },
    },
    'Color Change': {
        name: 'Color Change',
        description: 'It has no effect in this game. In the main series it takes on the type of a move that hits it.',
        // Declined while a retype could not reach damage. A type change with
        // one fixed result is a status now (doc 98, `liveTypes`), and a type
        // chosen by the hit is AI Brooch's (doc 88 §8 EX-6g,
        // `EntityStats.typeShift`), sent to the party. So this one can be
        // built (doc 88 §11.4); until then it does not fire.
        mechanic: {
            kind: 'declined',
            reason: 'The damage calculator is handed the species, and reads its types from there, so a live type change cannot reach a damage roll.',
        },
    },
    'Compound Eyes': {
        name: 'Compound Eyes',
        description: 'It aims as if its accuracy were always one stage higher.',
        mechanic: { kind: 'accuracyBoost', stages: 2 },
    },
    'Cute Charm': {
        name: 'Cute Charm',
        description: `When a physical hit damages it and it survives, the attacker has a ${pct(ABILITY_TUNING.cuteCharmChance)} chance to become infatuated. Only an attacker of the opposite gender can be.`,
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
        description: 'While it is anywhere on the floor, a Pokémon using Self-Destruct or Explosion does not faint from it, and Aftermath does not go off.',
        mechanic: { kind: 'suppressExplosions' },
    },
    Download: {
        name: 'Download',
        description: "Each time it attacks, it checks the target: if the target's Special Defense is no higher than its Defense, its special moves deal 1.5 times their damage to it, and otherwise its physical moves do.",
        // An explicit modifier in pmd-damage.ts (the calc's rule and its
        // ×1.5, by hand), so the calc's one slot holds Porygon-Z's
        // Adaptability beside it (#6486).
        mechanic: { kind: 'smogonDamage' },
    },
    Drizzle: {
        name: 'Drizzle',
        description: WEATHER_SETTER_LINE('rain falls for the whole floor.'),
        mechanic: { kind: 'weatherSetter', weather: 'rain' },
    },
    Drought: {
        name: 'Drought',
        description: WEATHER_SETTER_LINE('the sun shines for the whole floor.'),
        mechanic: { kind: 'weatherSetter', weather: 'sun' },
    },
    'Early Bird': {
        name: 'Early Bird',
        description: 'Sleep and drowsiness last only half as many turns on it.',
        mechanic: { kind: 'sleepDurationScalar', scalar: ABILITY_TUNING.earlyBirdSleepScalar },
    },
    'Effect Spore': {
        name: 'Effect Spore',
        description: 'When a physical hit damages it and it survives, the attacker has a 12% chance to be paralyzed, poisoned or put to sleep, picked at random.',
        mechanic: { kind: 'contactStatusAny', statuses: ['paralysis', 'poison', 'sleep'], chance: 0.12 },
    },
    Filter: {
        name: 'Filter',
        description: 'Super-effective hits deal it only three-quarters of their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Flame Body': {
        name: 'Flame Body',
        description: 'When a physical hit damages it and it survives, the attacker has a 12% chance to be burned. A special move never sets it off, whatever the range.',
        // Physical hits only, contact or ranged (owner 2026-12-21, #7240).
        mechanic: { kind: 'contactStatus', status: 'burn', chance: 0.12, physicalOnly: true },
    },
    'Flash Fire': {
        name: 'Flash Fire',
        description: 'A Fire-type attack aimed at it deals no damage and raises its Special Attack by one stage instead.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Fire', boostStat: 'spa', boostStages: 1 },
    },
    'Flower Gift': {
        name: 'Flower Gift',
        description: 'In sunny weather, its Attack and Special Defense are 1.5 times as high.',
        mechanic: { kind: 'smogonDamage' },
    },
    Forecast: {
        name: 'Forecast',
        description: 'It has no effect in this game. In the main series it changes type with the weather.',
        // Castform's three weather forms are species rows of their own, so
        // this is a forme change (`battle-formes.ts`) that follows the sky,
        // not a type state like Soak's (doc 98 §1). Not built.
        mechanic: {
            kind: 'declined',
            reason: 'Same reason as Color Change — the damage calculator types both sides from the species, so a weather-driven retype would change nothing that hurts.',
        },
    },
    Forewarn: {
        name: 'Forewarn',
        description: "It has no effect in this game. In the main series it reveals a foe's strongest move.",
        mechanic: {
            kind: 'declined',
            reason: "All it does is reveal a foe's move, and nothing in a dungeon acts on that. Explorers of Sky gave it no use either.",
        },
    },
    Frisk: {
        name: 'Frisk',
        description:
            "While it is on a player's team, as the leader or a partner, that player's map shows the items lying on the floor, even where the team has not been. It does not show items buried in walls, in a Monster House nobody has set off, or in a room cut off from the stairs.",
        // Ours (owner 2026-12-29). In Explorers of Sky its regular attack
        // names the item a foe holds (doc 110 §1).
        mechanic: { kind: 'revealsOnMap', families: ['items'] },
    },
    Guts: {
        name: 'Guts',
        description: 'While it has a harmful status, its physical hits deal double damage, and a burn does not weaken any of its hits.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Huge Power': {
        name: 'Huge Power',
        description: `Each of its physical hits has a ${pct(ABILITY_TUNING.hugePowerChance)} chance to land with its Attack half again as high.`,
        mechanic: { kind: 'smogonDamage' },
    },
    Hustle: {
        name: 'Hustle',
        description: 'Its Attack is 1.5 times as high for physical hits, with no cost to its accuracy.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Gorilla Tactics': {
        name: 'Gorilla Tactics',
        description:
            'Its Attack is 1.5 times as high for physical hits, but on each floor it can use only the first move it used there. The next floor lets it choose again. Its regular attack is not a move, so it can always use it. A move linked to that first one does not go off with it.',
        mechanic: { kind: 'smogonDamage' },
        also: [{ kind: 'firstMoveOnly' }],
    },
    Hydration: {
        name: 'Hydration',
        description: 'In rain, every harmful status on it washes off at the end of each turn.',
        mechanic: { kind: 'weatherCure', weather: 'rain' },
    },
    'Hyper Cutter': {
        name: 'Hyper Cutter',
        description: 'Other Pokémon cannot lower its Attack.',
        mechanic: { kind: 'statDropImmunity', only: 'atk' },
    },
    Illuminate: {
        name: 'Illuminate',
        description: 'It has no effect in this game. In Explorers of Sky, taking damage could call a wild Pokémon to the floor.',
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
        description: 'It cannot be poisoned or badly poisoned.',
        mechanic: { kind: 'statusImmunity', statuses: ['poison', 'badPoison'] },
    },
    'Inner Focus': {
        name: 'Inner Focus',
        description: 'It never cringes.',
        mechanic: { kind: 'statusImmunity', statuses: ['cringe'] },
    },
    Insomnia: {
        name: 'Insomnia',
        description: 'It cannot be put to sleep or made drowsy. It can still nap with Rest.',
        mechanic: { kind: 'statusImmunity', statuses: ['sleep', 'yawn'] },
    },
    Intimidate: {
        name: 'Intimidate',
        description: 'Physical hits deal it only 80% of their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Keen Eye': {
        name: 'Keen Eye',
        description: 'Other Pokémon cannot lower its accuracy.',
        mechanic: { kind: 'statDropImmunity', only: 'accuracy' },
    },
    Levitate: {
        name: 'Levitate',
        description: 'It floats, so it can cross water, lava and chasms, and it passes over traps set in the ground. Lava still burns it unless it is a Fire type. Ground-type moves deal it only 1 damage.',
        mechanic: { kind: 'none' }, // handled by terrain-traversal.ts (airborne)
    },
    'Lightning Rod': {
        name: 'Lightning Rod',
        description: 'An Electric-type attack aimed at it deals no damage and raises its Special Attack by one stage instead. It does not draw attacks aimed at others.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Electric', boostStat: 'spa', boostStages: 1 },
    },
    Limber: {
        name: 'Limber',
        description: 'It cannot be paralyzed.',
        mechanic: { kind: 'statusImmunity', statuses: ['paralysis'] },
    },
    'Liquid Ooze': {
        name: 'Liquid Ooze',
        description: 'A move that drains HP from it hurts the drainer by the amount it tried to drain.',
        mechanic: { kind: 'reverseDrain' },
    },
    'Magma Armor': {
        name: 'Magma Armor',
        description: 'It cannot be frozen.',
        mechanic: { kind: 'statusImmunity', statuses: ['freeze'] },
    },
    'Magnet Pull': {
        name: 'Magnet Pull',
        description: 'When a Steel-type Pokémon damages it and it survives, that attacker has a 12% chance to be held in place, unable to walk away.',
        mechanic: { kind: 'immobiliseAttacker', chance: 0.12, onlyType: 'Steel' },
    },
    'Marvel Scale': {
        name: 'Marvel Scale',
        description: 'While it has a harmful status, physical hits deal it only two-thirds of their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    Merciless: {
        name: 'Merciless',
        description: 'Every hit it lands on a poisoned Pokémon is a critical hit, unless the target is guarded against critical hits.',
        mechanic: { kind: 'critOnPoisoned' },
    },
    Minus: {
        name: 'Minus',
        description: `While a Pokémon with Plus is alive on its side of the floor, its special moves deal ${ABILITY_TUNING.plusMinusSpecialScalar} times their damage.`,
        // Paired with Plus below — the damage path owns the ×1.5 (an explicit
        // PMD modifier, because @smogon/calc's Plus/Minus needs a live ally
        // it has no way to see). ability-engine decides whether the partner
        // is actually on the floor.
        mechanic: { kind: 'smogonDamage' },
    },
    'Natural Cure': {
        name: 'Natural Cure',
        description: `No harmful status on it lasts more than ${ABILITY_TUNING.naturalCureMaxTurns} turns, even one that would otherwise last until cured.`,
        mechanic: { kind: 'statusDurationCap', turns: ABILITY_TUNING.naturalCureMaxTurns },
    },
    Oblivious: {
        name: 'Oblivious',
        description: 'It cannot become infatuated, and Captivate does not work on it.',
        // 'none' until G4b, for the honest reason that there was no
        // infatuation to be immune to. Now there is, and the immunity rides
        // the same statusImmunity chokepoint every other one does.
        // Captivate asks for the ability by name (`targetSparedBy`).
        mechanic: { kind: 'statusImmunity', statuses: ['infatuation'] },
    },
    Overgrow: {
        name: 'Overgrow',
        description: 'While its HP is under a quarter of its maximum, its Grass-type moves deal double damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Own Tempo': {
        name: 'Own Tempo',
        description: 'It cannot become confused.',
        mechanic: { kind: 'statusImmunity', statuses: ['confusion'] },
    },
    Pickup: {
        name: 'Pickup',
        description: "When a floor begins, if it is on a player's team, is not the leader and holds nothing, it picks up the nearest item lying on the floor and holds it.",
        mechanic: { kind: 'floorEntryPickup' },
    },
    Plus: {
        name: 'Plus',
        description: `While a Pokémon with Minus is alive on its side of the floor, its special moves deal ${ABILITY_TUNING.plusMinusSpecialScalar} times their damage.`,
        /** See Minus — the pair is one modifier, applied in pmd-damage.ts. */
        mechanic: { kind: 'smogonDamage' },
    },
    'Poison Point': {
        name: 'Poison Point',
        description: 'When a physical hit damages it and it survives, the attacker has a 12% chance to be poisoned. A special move never sets it off, whatever the range.',
        // Physical hits only, contact or ranged (owner 2026-12-21, #7240).
        mechanic: { kind: 'contactStatus', status: 'poison', chance: 0.12, physicalOnly: true },
    },
    Pressure: {
        name: 'Pressure',
        description: `A move that damages it without knocking it out costs the attacker ${ABILITY_TUNING.pressureExtraPp} extra PP.`,
        mechanic: { kind: 'extraPpCost', extra: ABILITY_TUNING.pressureExtraPp },
    },
    'Pure Power': {
        name: 'Pure Power',
        description: `Each of its physical hits has a ${pct(ABILITY_TUNING.hugePowerChance)} chance to land with its Attack half again as high.`,
        mechanic: { kind: 'smogonDamage' },
    },
    'Rain Dish': {
        name: 'Rain Dish',
        description: 'In rain, its natural HP recovery is twice as fast.',
        mechanic: {
            kind: 'weatherRegen',
            weather: 'rain',
            intervalScalar: ABILITY_TUNING.rainDishRegenScalar,
        },
    },
    Rivalry: {
        name: 'Rivalry',
        description: 'Its moves hit 1.25 times as hard against a Pokémon of its own gender and 0.75 times as hard against the other gender. Nothing changes when either side is genderless.',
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
        description: 'Its own recoil moves cost it no HP.',
        mechanic: { kind: 'noRecoil' },
    },
    'Rough Skin': {
        name: 'Rough Skin',
        description: 'When a physical hit damages it and it survives, the attacker loses HP equal to half the damage it dealt. A special move never sets it off, whatever the range.',
        mechanic: { kind: 'contactRecoil', fraction: 0.5 },
    },
    'Run Away': {
        name: 'Run Away',
        description: "When a hit leaves it under half its maximum HP, it becomes Terrified and cannot attack. A team's leader is never affected.",
        // Declined until G4d, for want of the state this line needs. Terrified
        // exists now (doc 30 §1.1) and means the half of EoS's condition this
        // engine can express — too frightened to attack. It does not flee:
        // there is still no fleeing AI, and inventing one would be a second
        // ticket wearing this ability's name, which is why the line above
        // says "cannot attack" and nothing about running.
        mechanic: { kind: 'pinchTerrify', hpFraction: BALANCE.runAwayHpFraction },
    },
    'Sand Stream': {
        name: 'Sand Stream',
        description: WEATHER_SETTER_LINE(`a sandstorm blows for ${BALANCE.damagingWeatherTurns} turns.`),
        mechanic: { kind: 'weatherSetter', weather: 'sandstorm' },
    },
    'Sand Veil': {
        name: 'Sand Veil',
        description: `In a sandstorm, it dodges as if its evasion were ${stagesText(ABILITY_TUNING.sandVeilEvasionStages)} higher.`,
        mechanic: {
            kind: 'weatherEvasion',
            weather: 'sandstorm',
            stages: ABILITY_TUNING.sandVeilEvasionStages,
        },
    },
    Scrappy: {
        name: 'Scrappy',
        description: 'Its Normal- and Fighting-type moves can hit Ghost types: the Ghost type counts as neutral to them.',
        // Explicit PMD modifier, not the calc's own: pmd-damage reads the
        // type chart itself to build its 1.4×/0.7× PMD effectiveness, and
        // that read bypasses whatever @smogon/calc did about Scrappy.
        mechanic: { kind: 'smogonDamage' },
    },
    'Serene Grace': {
        name: 'Serene Grace',
        description: 'The extra effects of its moves are twice as likely to happen.',
        mechanic: { kind: 'secondaryChanceScalar', scalar: ABILITY_TUNING.sereneGraceScalar },
    },
    'Shadow Tag': {
        name: 'Shadow Tag',
        description: 'When another Pokémon damages it and it survives, that attacker has a 12% chance to be held in place, unable to walk away.',
        mechanic: { kind: 'immobiliseAttacker', chance: 0.12 },
    },
    'Shed Skin': {
        name: 'Shed Skin',
        description: 'At the end of each turn, it has a 50% chance to shed every status it has, good or bad.',
        mechanic: { kind: 'endTurnCure', chance: 0.5 },
    },
    'Shell Armor': {
        name: 'Shell Armor',
        description: 'Critical hits never land on it.',
        mechanic: { kind: 'critImmunity' },
    },
    'Shield Dust': {
        name: 'Shield Dust',
        description: "The extra effects of other Pokémon's moves never land on it.",
        mechanic: { kind: 'secondaryImmunity' },
    },
    Simple: {
        name: 'Simple',
        description: 'Every raise or drop to its Attack, Defense, Special Attack, Special Defense, accuracy or evasion counts double. Changes to its movement speed do not.',
        mechanic: { kind: 'statChangeScalar', scalar: ABILITY_TUNING.simpleStatScalar },
    },
    'Solar Power': {
        name: 'Solar Power',
        description: 'In sunny weather, its Special Attack is 1.5 times as high, with no cost to its HP.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Solid Rock': {
        name: 'Solid Rock',
        description: 'Super-effective hits deal it only three-quarters of their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    Soundproof: {
        name: 'Soundproof',
        description: 'Sound-based moves have no effect on it, so Roar and Whirlwind cannot blow it away.',
        mechanic: { kind: 'moveFlagImmunity', flag: 'sound' },
    },
    'Speed Boost': {
        name: 'Speed Boost',
        description: "On a player's team, it moves one level faster as it arrives on each floor, then again every 250 turns it spends there, up to the fastest speed.",
        mechanic: { kind: 'speedBoost', everyTurns: 250 },
    },
    Static: {
        name: 'Static',
        description: 'When a physical hit damages it and it survives, the attacker has a 12% chance to be paralyzed. A special move never sets it off, whatever the range.',
        // Physical hits only, contact or ranged (owner 2026-12-21, #7240).
        mechanic: { kind: 'contactStatus', status: 'paralysis', chance: 0.12, physicalOnly: true },
    },
    Steadfast: {
        name: 'Steadfast',
        description: 'When it cringes, it moves one level faster.',
        mechanic: { kind: 'cringeSpeedBoost' },
    },
    Stench: {
        name: 'Stench',
        description: `When another Pokémon damages it and it survives, the attacker has a ${pct(BALANCE.stenchTerrifyChance)} chance to become Terrified and unable to attack.`,
        // Terrified landed with G4d, and this needed no new mechanic at all:
        // "roll a chance to inflict a status on whoever hit me" is exactly
        // Static's and Poison Point's row, with a different status in it.
        // Unlike theirs it answers ANY damaging hit, special too: the owner's
        // physical-only call (2026-12-21, #7240) named Static, Poison Point
        // and Flame Body, not Stench.
        mechanic: {
            kind: 'contactStatus',
            status: 'terrified',
            chance: BALANCE.stenchTerrifyChance,
        },
    },
    'Sticky Hold': {
        name: 'Sticky Hold',
        description: "A Trip Trap cannot knock its held item loose, and a foe's Magician or Pickpocket cannot take it. A leader still drops something from the bag.",
        mechanic: { kind: 'itemAnchor' },
    },
    'Storm Drain': {
        name: 'Storm Drain',
        description: 'A Water-type attack aimed at it deals no damage and raises its Special Attack by one stage instead. It does not draw attacks aimed at others.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Water', boostStat: 'spa', boostStages: 1 },
    },
    Sturdy: {
        name: 'Sturdy',
        description: 'At full HP, it survives any hit that would knock it out, with 1 HP left.',
        mechanic: { kind: 'surviveOHKO' },
    },
    'Suction Cups': {
        name: 'Suction Cups',
        description: 'Nothing can move it from its tile: not Roar or Whirlwind, warp traps, warping items or even its own Teleport.',
        mechanic: { kind: 'warpImmunity' },
    },
    'Super Luck': {
        name: 'Super Luck',
        description: `Its chance of landing a critical hit is ${Math.round(ABILITY_TUNING.superLuckCritBonus * 100)} percentage points higher.`,
        mechanic: { kind: 'critBoost', bonus: ABILITY_TUNING.superLuckCritBonus },
    },
    Swarm: {
        name: 'Swarm',
        description: 'While its HP is under a quarter of its maximum, its Bug-type moves deal double damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Swift Swim': {
        name: 'Swift Swim',
        description: "In rain, when it is on a player's team, as the leader or a partner, each damaging attack it makes strikes a second time, for the one PP the move costs.",
        mechanic: { kind: 'weatherDoubleStrike', weather: 'rain' },
    },
    Synchronize: {
        name: 'Synchronize',
        description: 'When it is burned, poisoned, badly poisoned or paralyzed, every foe standing next to it gets the same status.',
        mechanic: { kind: 'synchronize' },
    },
    'Tangled Feet': {
        name: 'Tangled Feet',
        description: `While confused, it dodges as if its evasion were ${stagesText(ABILITY_TUNING.tangledFeetEvasionStages)} higher.`,
        mechanic: { kind: 'confusedEvasion', stages: ABILITY_TUNING.tangledFeetEvasionStages },
    },
    'Thick Fat': {
        name: 'Thick Fat',
        description: 'Fire- and Ice-type moves deal it half damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Tinted Lens': {
        name: 'Tinted Lens',
        description: 'Its not-very-effective hits deal double damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    Torrent: {
        name: 'Torrent',
        description: 'While its HP is under a quarter of its maximum, its Water-type moves deal double damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    Trace: {
        name: 'Trace',
        description: `${ON_ARRIVAL}, it copies the ability of the nearest foe on the floor, in place of both of its own, ${UNTIL_FLOOR_ENDS}. The copy takes effect at once, so a copied Intrepid Sword raises its Attack as it arrives, but a copied weather or terrain ability does not change the floor's weather or terrain, which were settled as the floor began. ${COPY_REFUSED}`,
        // #6486, part 17: declined until a body's ability could change
        // mid-floor and reach the other players (`abilityOverride`, "Ability
        // swaps" in the header).
        mechanic: { kind: 'floorEntryCopyAbility' },
    },
    Truant: {
        name: 'Truant',
        description: 'After it uses a move, it is Paused for its next turn. Its regular attack does not cause this.',
        mechanic: { kind: 'pauseAfterMove' },
    },
    Unaware: {
        name: 'Unaware',
        description: "When it attacks, the target's raised or lowered Defense and Special Defense are ignored. When it is hit, the attacker's raised or lowered Attack and Special Attack are ignored.",
        mechanic: { kind: 'smogonDamage' },
    },
    Unburden: {
        name: 'Unburden',
        description: "When a Trip Trap knocks its held item loose, or a foe's Magician or Pickpocket takes it, it moves one level faster. A leader that trips drops from the bag instead, which does not set it off.",
        mechanic: { kind: 'unburdenSpeed' },
    },
    'Vital Spirit': {
        name: 'Vital Spirit',
        description: 'It cannot be put to sleep or made drowsy. It can still nap with Rest.',
        mechanic: { kind: 'statusImmunity', statuses: ['sleep', 'yawn'] },
    },
    'Volt Absorb': {
        name: 'Volt Absorb',
        description: 'An Electric-type attack aimed at it deals no damage and heals it by that much instead.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Electric', heal: true },
    },
    'Water Absorb': {
        name: 'Water Absorb',
        description: 'A Water-type attack aimed at it deals no damage and heals it by that much instead.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Water', heal: true },
    },
    'Water Veil': {
        name: 'Water Veil',
        description: 'It cannot be burned.',
        mechanic: { kind: 'statusImmunity', statuses: ['burn'] },
    },
    'White Smoke': {
        name: 'White Smoke',
        description: 'Other Pokémon cannot lower its stats. Its own moves still can.',
        mechanic: { kind: 'statDropImmunity' },
    },
    'Wonder Guard': {
        name: 'Wonder Guard',
        description: 'Only super-effective moves can damage it. Regular attacks and thrown items still hurt it.',
        mechanic: { kind: 'superEffectiveOnly' },
    },
    // ─── Explorers of Sky's abilities the table lacked (2026-12-05) ───
    //
    // Player reports: abilities the wiki did not list "just do not work".
    // Every generation 4 ability (Explorers of Sky's set) now has a row, or
    // is in the wiki's "not built yet" table by name. The EoS facts are from
    // Bulbapedia's Mystery Dungeon sections and pmdsky-debug, as cited.
    Adaptability: {
        name: 'Adaptability',
        description: 'A move that shares one of its types deals double damage, instead of the usual 1.5 times.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Dry Skin': {
        name: 'Dry Skin',
        description: 'A Water-type attack aimed at it deals no damage and heals it by that much instead. Fire-type moves deal it 1.5 times their damage. In rain, its natural HP recovery is four times as fast. It does not lose HP in sunny weather here, as it does in Explorers of Sky.',
        // The Fire half is an explicit modifier in pmd-damage.ts (EoS's ×1.5,
        // not the calc's ×1.25), so the calc is never handed Dry Skin.
        mechanic: { kind: 'typeAbsorb', moveType: 'Water', heal: true },
        also: [{ kind: 'weatherRegen', weather: 'rain', intervalScalar: ABILITY_TUNING.iceBodyRegenScalar }],
    },
    Heatproof: {
        name: 'Heatproof',
        description: 'Fire-type moves deal it half damage, and a burn takes half as much HP from it.',
        // The Fire half is an explicit modifier in pmd-damage.ts (the calc's
        // own half, by hand), so the calc's one slot holds Bronzong's
        // Levitate beside it (#6486).
        mechanic: { kind: 'smogonDamage' },
        also: [{ kind: 'statusBleed', statuses: ['burn'], scalar: 0.5 }],
    },
    'Ice Body': {
        name: 'Ice Body',
        description: 'In hail, its natural HP recovery is four times as fast.',
        mechanic: { kind: 'weatherRegen', weather: 'hail', intervalScalar: ABILITY_TUNING.iceBodyRegenScalar },
    },
    'Iron Fist': {
        name: 'Iron Fist',
        description: 'Its punching moves deal 1.5 times their damage.',
        // EoS's ×1.5, an explicit modifier in pmd-damage.ts (the calc's own
        // Iron Fist is the main series' ×1.2).
        mechanic: { kind: 'smogonDamage' },
    },
    'Magic Guard': {
        name: 'Magic Guard',
        description: 'Only a direct hit takes HP from it: weather, poison, a burn, a nightmare, its own recoil and Rough Skin never do.',
        mechanic: { kind: 'indirectDamageImmunity' },
    },
    'Mold Breaker': {
        name: 'Mold Breaker',
        description: "The target's abilities do nothing against its moves: a Sturdy, a Wonder Guard, a Volt Absorb or a Soundproof does not stop them, and a Static does not answer them.",
        mechanic: { kind: 'moldBreaker' },
    },
    'Motor Drive': {
        name: 'Motor Drive',
        description: 'An Electric-type attack aimed at it deals no damage and makes it move one level faster instead.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Electric', boostSpeed: true },
    },
    Multitype: {
        name: 'Multitype',
        description: "It has no effect in this game. In the main series it changes its holder's type to match a held plate.",
        mechanic: {
            kind: 'declined',
            reason: 'Explorers of Sky never made it work either: the ability is there only as an unused placeholder, and there are no plates to hold.',
        },
    },
    'No Guard': {
        name: 'No Guard',
        description: 'Raised or lowered accuracy and evasion count for nothing in a move it uses or a move used on it, and its own accuracy and dodging IQ skills do nothing.',
        mechanic: { kind: 'ignoreAccuracyStages' },
    },
    Normalize: {
        name: 'Normalize',
        description: 'Every move it uses is Normal-type. Its regular attack stays typeless.',
        mechanic: { kind: 'normalize' },
    },
    'Poison Heal': {
        name: 'Poison Heal',
        description: 'Poison heals it instead of hurting it: each time the poison would take HP, it gets that much back.',
        mechanic: { kind: 'statusBleed', statuses: ['poison', 'badPoison'], heal: true },
    },
    Reckless: {
        name: 'Reckless',
        description: 'Its moves with recoil, and the ones that hurt it when they miss, deal 1.5 times their damage.',
        // EoS's ×1.5, an explicit modifier in pmd-damage.ts.
        mechanic: { kind: 'smogonDamage' },
    },
    'Skill Link': {
        name: 'Skill Link',
        description: 'A move that strikes a varying number of times always strikes the most times it can.',
        mechanic: { kind: 'maxHits' },
    },
    Sniper: {
        name: 'Sniper',
        description: 'Its critical hits deal double damage, instead of the usual 1.5 times.',
        // An explicit modifier in pmd-damage.ts: the calc's own Sniper would
        // stack its ×1.5 on top of the crit's ×1.5.
        mechanic: { kind: 'smogonDamage' },
    },
    'Snow Cloak': {
        name: 'Snow Cloak',
        description: `In hail, it dodges as if its evasion were ${stagesText(ABILITY_TUNING.sandVeilEvasionStages)} higher.`,
        mechanic: { kind: 'weatherEvasion', weather: 'hail', stages: ABILITY_TUNING.sandVeilEvasionStages },
    },
    'Snow Warning': {
        name: 'Snow Warning',
        description: WEATHER_SETTER_LINE(`hail falls for ${BALANCE.damagingWeatherTurns} turns.`),
        mechanic: { kind: 'weatherSetter', weather: 'hail' },
    },
    // Defeatist came after Explorers of Sky (generation 5), but the whole of
    // what it does is a stat cut the damage calculator already applies off
    // the real HP (`attackerHpFraction`), so it works, and has a line.
    Defeatist: {
        name: 'Defeatist',
        description: 'While its HP is at half its maximum or less, its Attack and Special Attack are halved.',
        mechanic: { kind: 'smogonDamage' },
    },
    Technician: {
        name: 'Technician',
        description: 'Its weaker moves, those with a power of 60 or less, deal 1.5 times their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    // ─── The ability coverage audit's first pass (2026-12-07) ───
    //
    // Player reports (Discord, 2026-12-04 to 12-06): "Water Bubble, Strong
    // Jaw do nothing". `docs/audit/ability-coverage.md` lists every ability a
    // Pokémon holds with what the engine does with it, most common first
    // (`pnpm run audit:abilities`). Two groups are here:
    //
    //   - Abilities whose damage half the calculator already applied, with no
    //     row, so the game showed the main-series text and the wiki called
    //     them not built. Each multiplier below was read off
    //     `calculatePMDDamage` (`pmd-ability-coverage.spec.ts` holds them),
    //     and what the calc cannot do (Water Bubble's burn, Purifying Salt's
    //     statuses, Sheer Force's lost effects) is an `also` mechanic.
    //   - Abilities that did nothing at all, built on the kinds above where
    //     one fits. None came after generation 4 in Explorers of Sky, so their
    //     dungeon rule is this game's reading of the main-series one, as
    //     Defeatist's is; Gluttony is Explorers of Sky's own.
    'Strong Jaw': {
        name: 'Strong Jaw',
        description: 'Its biting moves deal 1.5 times their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Tough Claws': {
        name: 'Tough Claws',
        description: 'Its moves that make contact deal 1.3 times their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Mega Launcher': {
        name: 'Mega Launcher',
        description: 'Its pulse moves, such as Dark Pulse and Aura Sphere, deal 1.5 times their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    // Gallade's second ability since #7033 (today's pair for Gen 1-4).
    Sharpness: {
        name: 'Sharpness',
        description: 'Its slicing moves, such as Leaf Blade and Night Slash, deal 1.5 times their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Sheer Force': {
        name: 'Sheer Force',
        description: 'Its moves never cause their extra effects, such as a burn or a stat drop, and a move that has one deals 1.3 times its damage instead.',
        mechanic: { kind: 'smogonDamage' },
        also: [{ kind: 'noSecondaries' }],
    },
    'Water Bubble': {
        name: 'Water Bubble',
        description: 'Its Water-type moves deal double damage, Fire-type moves deal it half damage, and it cannot be burned.',
        mechanic: { kind: 'smogonDamage' },
        also: [{ kind: 'statusImmunity', statuses: ['burn'] }],
    },
    Fluffy: {
        name: 'Fluffy',
        description: 'Moves that make contact deal it half damage, and Fire-type moves deal it double damage. A Fire-type move that makes contact deals its usual damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Fur Coat': {
        name: 'Fur Coat',
        description: 'Physical moves deal it half damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Punk Rock': {
        name: 'Punk Rock',
        description: 'Its sound-based moves deal 1.3 times their damage, and sound-based moves deal it half damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    Steelworker: {
        name: 'Steelworker',
        description: 'Its Steel-type moves deal 1.5 times their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    Transistor: {
        name: 'Transistor',
        description: 'Its Electric-type moves deal 1.3 times their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    "Dragon's Maw": {
        name: "Dragon's Maw",
        description: 'Its Dragon-type moves deal 1.5 times their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Sand Force': {
        name: 'Sand Force',
        description: 'In a sandstorm, its Rock-, Ground- and Steel-type moves deal 1.3 times their damage.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Purifying Salt': {
        name: 'Purifying Salt',
        description: 'Ghost-type moves deal it half damage. It cannot be burned, frozen, paralyzed, poisoned or badly poisoned, and it cannot be put to sleep or made drowsy.',
        mechanic: { kind: 'smogonDamage' },
        also: [{ kind: 'statusImmunity', statuses: ['burn', 'freeze', 'paralysis', 'poison', 'badPoison', 'sleep', 'yawn'] }],
    },
    'Sap Sipper': {
        name: 'Sap Sipper',
        description: 'A Grass-type attack aimed at it deals no damage and raises its Attack by one stage instead.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Grass', boostStat: 'atk', boostStages: 1 },
    },
    'Earth Eater': {
        name: 'Earth Eater',
        description: 'A Ground-type attack aimed at it deals no damage and heals it by that much instead.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Ground', heal: true },
    },
    'Well-Baked Body': {
        name: 'Well-Baked Body',
        description: 'A Fire-type attack aimed at it deals no damage and raises its Defense by two stages instead.',
        mechanic: { kind: 'typeAbsorb', moveType: 'Fire', boostStat: 'def', boostStages: 2 },
    },
    Bulletproof: {
        name: 'Bulletproof',
        description: 'Ball and bomb moves, such as Shadow Ball, Sludge Bomb and Bullet Seed, have no effect on it.',
        mechanic: { kind: 'moveFlagImmunity', flag: 'bullet' },
    },
    'Iron Barbs': {
        name: 'Iron Barbs',
        description: 'When a physical hit damages it and it survives, the attacker loses HP equal to half the damage it dealt. A special move never sets it off, whatever the range.',
        // Rough Skin's row: the two are the same ability in the main series.
        mechanic: { kind: 'contactRecoil', fraction: 0.5 },
    },
    'Big Pecks': {
        name: 'Big Pecks',
        description: 'Other Pokémon cannot lower its Defense.',
        mechanic: { kind: 'statDropImmunity', only: 'def' },
    },
    Contrary: {
        name: 'Contrary',
        description: 'Every raise or drop to its Attack, Defense, Special Attack, Special Defense, accuracy or evasion goes the other way: a raise lowers it and a drop raises it. Changes to its movement speed do not.',
        mechanic: { kind: 'statChangeScalar', scalar: ABILITY_TUNING.contraryStatScalar },
    },
    'Sand Rush': {
        name: 'Sand Rush',
        description: "In a sandstorm, when it is on a player's team, as the leader or a partner, each damaging attack it makes strikes a second time, for the one PP the move costs.",
        // Swift Swim's and Chlorophyll's rule, in its own weather: a speed
        // ability's extra action, as this engine reads those two.
        mechanic: { kind: 'weatherDoubleStrike', weather: 'sandstorm' },
    },
    'Slush Rush': {
        name: 'Slush Rush',
        description: "In hail, when it is on a player's team, as the leader or a partner, each damaging attack it makes strikes a second time, for the one PP the move costs.",
        mechanic: { kind: 'weatherDoubleStrike', weather: 'hail' },
    },
    'Surge Surfer': {
        name: 'Surge Surfer',
        description: "On Electric Terrain, when it is on a player's team, as the leader or a partner, each damaging attack it makes strikes a second time, for the one PP the move costs.",
        mechanic: { kind: 'terrainDoubleStrike', terrain: 'electricTerrain' },
    },
    Gluttony: {
        name: 'Gluttony',
        description:
            "While it leads the team, the team's Belly empties twice as fast. Beside a slow-down such as Energy Saver, the two cancel out.",
        // Explorers of Sky's rule, a cost and not a gift (header): one step
        // up the drain's table, so a slow-down one step down cancels it.
        // The belly is the team's and its clock is the leader's.
        mechanic: { kind: 'bellyDrainSteps', steps: ABILITY_TUNING.gluttonyBellyDrainSteps },
    },
    'Leaf Guard': {
        name: 'Leaf Guard',
        description:
            'In sunny weather no harmful status lands on it: it cannot be put to sleep, made drowsy, poisoned, badly poisoned, burned, paralyzed, frozen or petrified, or given a nightmare, and Rest fails for it.',
        // The sky is read where the status lands (`StatusEngine.getWeather`),
        // so a status cast before the sun came out stays, as in the main series.
        mechanic: { kind: 'statusImmunity', statuses: [...MAJOR_STATUSES_AND_DROWSY], weather: 'sunny' },
    },
    Overcoat: {
        name: 'Overcoat',
        description:
            "Powder and spore moves, such as Sleep Powder, Stun Spore and Spore, have no effect on it, and neither does an Effect Spore it strikes. Sandstorm and hail never take HP from it.",
        mechanic: { kind: 'moveFlagImmunity', flag: 'powder' },
        also: [{ kind: 'weatherChipImmunity' }],
    },
    Comatose: {
        name: 'Comatose',
        description:
            'It is always half asleep, though it acts as normal, so no harmful status lands on it: it cannot be put to sleep, made drowsy, poisoned, badly poisoned, burned, paralyzed, frozen or petrified, or given a nightmare, and Rest fails for it. Bad Dreams torments it as it would a sleeper, and Hex hits it as hard as it hits a Pokémon with a status.',
        mechanic: { kind: 'statusImmunity', statuses: [...MAJOR_STATUSES_AND_DROWSY] },
        also: [{ kind: 'countsAsAsleep' }],
    },
    'Good as Gold': {
        name: 'Good as Gold',
        description:
            "A status move another Pokémon aims at it fails, whoever uses it. A move that works on a whole team or the whole floor, such as Reflect or a weather, is not aimed at it and still works.",
        mechanic: { kind: 'statusMoveImmunity' },
    },
    'Wonder Skin': {
        name: 'Wonder Skin',
        description:
            'A status move another Pokémon aims at it lands half as often as it would anywhere else, if the move can miss at all.',
        mechanic: { kind: 'statusMoveAccuracyScalar', scalar: ABILITY_TUNING.wonderSkinAccuracyScalar },
    },
    'Magic Bounce': {
        name: 'Magic Bounce',
        description:
            'A status move another Pokémon aims at it that can be turned back, such as Thunder Wave, Growl, Spore or Leech Seed, bounces off it and lands on the Pokémon that used it instead. A bounced move is not bounced again, and Roar and Whirlwind just fail against it.',
        mechanic: { kind: 'reflectStatusMoves' },
    },
    Infiltrator: {
        name: 'Infiltrator',
        description:
            "Its moves slip past the target's Reflect and Light Screen, which do not soften its hits, and past Mist, which does not stop it lowering the target's stats. Safeguard does not keep off a status it gives.",
        // Aurora Veil lays the same two screens here, so it is passed too.
        // The Decoy (Substitute) is not a screen in a dungeon: it draws
        // attacks rather than soaking them, and Infiltrator leaves it be.
        mechanic: { kind: 'bypassScreens' },
    },
    'Unseen Fist': {
        name: 'Unseen Fist',
        description:
            'Its contact moves and its regular attack go straight through Protect, Detect, the shields such as Spiky Shield, and team guards such as Wide Guard and Quick Guard, and a shield it breaks through does not punish it. Max Guard alone still stops them.',
        mechanic: { kind: 'contactPassesGuards' },
    },
    'Screen Cleaner': {
        name: 'Screen Cleaner',
        description:
            'When a floor begins with it there, or when it turns up partway through one, Reflect and Light Screen end on every Pokémon on the floor, on both sides.',
        mechanic: { kind: 'floorEntryClearScreens' },
    },
    Healer: {
        name: 'Healer',
        description: `At the end of each turn, every teammate within ${TEAM_RADIUS} tiles of it that is asleep, drowsy, having a nightmare, poisoned, burned, paralyzed, frozen or petrified has a ${pct(ABILITY_TUNING.healerCureChance)} chance to be cured of it. It never cures itself.`,
        mechanic: { kind: 'teamStatusCure', chance: ABILITY_TUNING.healerCureChance },
    },
    'Flower Veil': {
        name: 'Flower Veil',
        description: `It guards every Grass-type teammate within ${TEAM_RADIUS} tiles of it, and itself if it is Grass-type. Another Pokémon cannot lower their stats, and nothing but their own doing can put them to sleep, make them drowsy, give them a nightmare, or leave them poisoned, badly poisoned, burned, paralyzed, frozen or petrified.`,
        mechanic: { kind: 'teamStatusImmunity', statuses: [...FLOWER_VEIL_STATUSES], onlyType: 'Grass', fromOthers: true },
        also: [{ kind: 'teamStatDropImmunity', onlyType: 'Grass' }],
    },
    'Sweet Veil': {
        name: 'Sweet Veil',
        description: `It and every teammate within ${TEAM_RADIUS} tiles of it cannot be put to sleep or made drowsy, and Rest fails for them. One already asleep stays asleep.`,
        mechanic: { kind: 'teamStatusImmunity', statuses: ['sleep', 'yawn', 'napping'] },
    },
    'Pastel Veil': {
        name: 'Pastel Veil',
        description: `It and every teammate within ${TEAM_RADIUS} tiles of it cannot be poisoned or badly poisoned. One already poisoned stays poisoned.`,
        mechanic: { kind: 'teamStatusImmunity', statuses: ['poison', 'badPoison'] },
    },
    'Aroma Veil': {
        name: 'Aroma Veil',
        description: `It and every teammate within ${TEAM_RADIUS} tiles of it cannot be taunted, tormented or infatuated, and cannot be given an Encore, a Disable or a Heal Block.`,
        mechanic: {
            kind: 'teamStatusImmunity',
            statuses: ['taunt', 'encore', 'torment', 'disable', 'healBlock', 'infatuation'],
        },
    },
    Telepathy: {
        name: 'Telepathy',
        description:
            "Damaging moves and regular attacks from its own teammates never hurt it: a partner's Earthquake or Explosion beside it, or a confused teammate's swing, passes it by. Its team's status moves still reach it.",
        mechanic: { kind: 'teammateDamageImmunity' },
    },
    'Victory Star': {
        name: 'Victory Star',
        description: `The moves and regular attacks of it and of every teammate within ${TEAM_RADIUS} tiles of it are a tenth more likely to hit.`,
        mechanic: { kind: 'teamAccuracyScalar', scalar: ABILITY_TUNING.victoryStarAccuracyScalar },
    },
    Hospitality: {
        name: 'Hospitality',
        description: `When a floor begins, every teammate within ${TEAM_RADIUS} tiles of it gets back a quarter of its maximum HP. It does not heal itself, and Heal Block stops it.`,
        mechanic: { kind: 'floorEntryTeamHeal', fraction: ABILITY_TUNING.hospitalityHealFraction },
    },
    Klutz: {
        name: 'Klutz',
        description:
            'The item it holds does nothing for it: no stat bonus, no guard against a status, no help recruiting or earning EXP, no map reveal, no zoom, no pierce and no slower belly. It will not eat a berry or seed it is holding, and Natural Gift ignores one. A Mega Stone still lets it Mega Evolve.',
        mechanic: { kind: 'heldItemInert' },
    },
    Unnerve: {
        name: 'Unnerve',
        description: `A Pokémon on the other side within ${UNNERVE_RADIUS} tiles of it is too nervous to eat a berry or a seed, from the bag or from its own hand. The item stays in the bag and no turn is spent. Wild Pokémon never eat, so it matters when a foe has it. A berry or seed thrown at a Pokémon still works, and so does a Reviver Seed.`,
        mechanic: { kind: 'foesCannotEat', radius: UNNERVE_RADIUS },
    },
    'Cheek Pouch': {
        name: 'Cheek Pouch',
        description:
            'Every berry it eats also gives it back a third of its maximum HP, after the berry has done its own work. A berry thrown at it counts. Heal Block stops the extra HP.',
        mechanic: { kind: 'berryHeal', fraction: ABILITY_TUNING.cheekPouchHealFraction },
    },
    Ripen: {
        name: 'Ripen',
        description:
            'A berry it eats gives double: an Oran or Sitrus Berry restores double the HP, and a Leppa Berry double the PP. A berry that cures a status cures it as before.',
        mechanic: { kind: 'berryEffectScalar', scalar: ABILITY_TUNING.ripenBerryScalar },
    },
    'Cud Chew': {
        name: 'Cud Chew',
        description: `At the end of ${CUD_CHEW_WHEN} after it eats a berry, it chews the berry again and the berry works a second time, at no cost. Only the last berry it ate comes back.`,
        mechanic: { kind: 'berryRepeat', afterTurns: ABILITY_TUNING.cudChewDelayTurns },
    },
    Prankster: {
        name: 'Prankster',
        description: `Its status moves are quick. ${QUICK_ACTION} A Dark-type foe is unaffected by its status moves, and ${QUICK_GUARDS}`,
        mechanic: { kind: 'quickMoves', moves: 'status', darkImmune: true },
    },
    Triage: {
        name: 'Triage',
        description: `Its moves that restore HP are quick: Recover, Synthesis, Wish, Heal Pulse and the like, and the draining moves such as Giga Drain and Drain Punch. ${QUICK_ACTION} ${QUICK_GUARDS}`,
        mechanic: { kind: 'quickMoves', moves: 'heal' },
    },
    'Quick Draw': {
        name: 'Quick Draw',
        description: `When it uses a damaging move, there is a ${pct(ABILITY_TUNING.quickDrawChance)} chance that the move does not use up its turn: it gets one more action that turn, at most once a turn. At the top speed level it gains nothing. On a party floor a player's own leader does not get the extra action, because every player's actions in a round are counted alike.`,
        mechanic: { kind: 'quickDraw', chance: ABILITY_TUNING.quickDrawChance },
    },
    'Armor Tail': {
        name: 'Armor Tail',
        description: QUICK_GUARD_LINE,
        mechanic: { kind: 'teamQuickMoveGuard' },
    },
    Dazzling: {
        name: 'Dazzling',
        description: QUICK_GUARD_LINE,
        mechanic: { kind: 'teamQuickMoveGuard' },
    },
    'Queenly Majesty': {
        name: 'Queenly Majesty',
        description: QUICK_GUARD_LINE,
        mechanic: { kind: 'teamQuickMoveGuard' },
    },
    Stall: {
        name: 'Stall',
        description: `Its moves and its regular attack land after every other Pokémon's in the turn, the foes' included. ${ACTS_LAST_LEADER} Explorers of Sky gave it another meaning: a Pokémon with it attacked only a foe right in front of it.`,
        mechanic: { kind: 'actsLast' },
    },
    'Mycelium Might': {
        name: 'Mycelium Might',
        description: `Its status moves land after every other Pokémon's in the turn, the foes' included, and the target's abilities do nothing against them, as against a Pokémon with Mold Breaker. Its damaging moves are not changed. ${ACTS_LAST_LEADER}`,
        mechanic: { kind: 'actsLast', moves: 'status' },
        also: [{ kind: 'statusMoldBreaker' }],
    },
    Regenerator: {
        name: 'Regenerator',
        description:
            "Each time it leaves a floor by the stairs, or falls through a pitfall, it gets back a third of its maximum HP. When it leads the team and hands the lead to a teammate, it gets the same. Heal Block stops it.",
        mechanic: { kind: 'leaveHeal', fraction: ABILITY_TUNING.regeneratorHealFraction },
    },
    'Emergency Exit': {
        name: 'Emergency Exit',
        description: PINCH_WARP_LINE,
        mechanic: { kind: 'pinchWarp', hpFraction: ABILITY_TUNING.pinchWarpHpFraction },
    },
    'Wimp Out': {
        name: 'Wimp Out',
        description: PINCH_WARP_LINE,
        mechanic: { kind: 'pinchWarp', hpFraction: ABILITY_TUNING.pinchWarpHpFraction },
    },
    'Weak Armor': {
        name: 'Weak Armor',
        description: `When a physical move or a regular attack damages it and it survives, its Defense falls by one stage and it moves one level faster ${FOR_A_WHILE}.`,
        mechanic: { kind: 'hitStatChange', on: 'physical', stages: { def: -1, spe: 2 }, target: 'holder' },
    },
    Stamina: {
        name: 'Stamina',
        description: "When another Pokémon's attack damages it and it survives, its Defense rises by one stage.",
        mechanic: { kind: 'hitStatChange', on: 'any', stages: { def: 1 }, target: 'holder' },
    },
    'Wind Rider': {
        name: 'Wind Rider',
        description:
            'Wind moves, such as Gust, Hurricane and Whirlwind, have no effect on it: each one used on it makes its Attack rise by one stage instead.',
        mechanic: { kind: 'moveFlagImmunity', flag: 'wind' },
        also: [{ kind: 'hitStatChange', on: 'wind', stages: { atk: 1 }, target: 'holder' }],
    },
    Rattled: {
        name: 'Rattled',
        description: `When a Bug-type, Dark-type or Ghost-type attack damages it and it survives, it moves one level faster ${FOR_A_WHILE}. Intimidate here is a flat cut to the damage of physical hits, not a drop when a foe arrives, so it does not set Rattled off.`,
        mechanic: { kind: 'hitStatChange', on: { types: ['Bug', 'Dark', 'Ghost'] }, stages: { spe: 1 }, target: 'holder' },
    },
    'Thermal Exchange': {
        name: 'Thermal Exchange',
        description: 'When a Fire-type attack damages it and it survives, its Attack rises by one stage. It cannot be burned.',
        mechanic: { kind: 'hitStatChange', on: { types: ['Fire'] }, stages: { atk: 1 }, target: 'holder' },
        also: [{ kind: 'statusImmunity', statuses: ['burn'] }],
    },
    'Water Compaction': {
        name: 'Water Compaction',
        description: 'When a Water-type attack damages it and it survives, its Defense rises by two stages.',
        mechanic: { kind: 'hitStatChange', on: { types: ['Water'] }, stages: { def: 2 }, target: 'holder' },
    },
    'Cotton Down': {
        name: 'Cotton Down',
        description: `When another Pokémon's attack damages it and it survives, every other Pokémon within ${ABILITY_TUNING.cottonDownRadius} tiles of it, on either side, moves one level slower ${FOR_A_WHILE}. A team's leader is never slowed by it.`,
        mechanic: {
            kind: 'hitStatChange',
            on: 'any',
            stages: { spe: -1 },
            target: 'around',
            radius: ABILITY_TUNING.cottonDownRadius,
        },
    },
    Gooey: {
        name: 'Gooey',
        description: SLOWS_ATTACKER_LINE,
        mechanic: { kind: 'hitStatChange', on: 'contact', stages: { spe: -1 }, target: 'attacker' },
    },
    'Tangling Hair': {
        name: 'Tangling Hair',
        description: SLOWS_ATTACKER_LINE,
        mechanic: { kind: 'hitStatChange', on: 'contact', stages: { spe: -1 }, target: 'attacker' },
    },
    Justified: {
        name: 'Justified',
        description: 'When a Dark-type attack damages it and it survives, its Attack rises by one stage.',
        mechanic: { kind: 'hitStatChange', on: { types: ['Dark'] }, stages: { atk: 1 }, target: 'holder' },
    },
    'Steam Engine': {
        name: 'Steam Engine',
        description: `When a Fire-type or Water-type attack damages it and it survives, it moves one level faster ${FOR_A_WHILE}. One change moves a Pokémon's speed one level here, however large it is in the main series.`,
        mechanic: { kind: 'hitStatChange', on: { types: ['Fire', 'Water'] }, stages: { spe: 6 }, target: 'holder' },
    },
    'Anger Shell': {
        name: 'Anger Shell',
        description: `${PINCH_STATS_WHEN}, its Attack and Special Attack rise by one stage, its Defense and Special Defense fall by one stage, and it moves one level faster ${FOR_A_WHILE}.`,
        mechanic: {
            kind: 'hitStatChange',
            on: 'any',
            stages: { atk: 1, spa: 1, spe: 1, def: -1, spd: -1 },
            target: 'holder',
            crossesHp: ABILITY_TUNING.pinchStatsHpFraction,
        },
    },
    Berserk: {
        name: 'Berserk',
        description: `${PINCH_STATS_WHEN}, its Special Attack rises by one stage.`,
        mechanic: {
            kind: 'hitStatChange',
            on: 'any',
            stages: { spa: 1 },
            target: 'holder',
            crossesHp: ABILITY_TUNING.pinchStatsHpFraction,
        },
    },
    Moxie: {
        name: 'Moxie',
        description: `${KNOCKOUT_WHEN}, its Attack rises by one stage.`,
        mechanic: { kind: 'knockoutStatRise', stat: 'atk' },
    },
    'Chilling Neigh': {
        name: 'Chilling Neigh',
        description: `${KNOCKOUT_WHEN}, its Attack rises by one stage.`,
        mechanic: { kind: 'knockoutStatRise', stat: 'atk' },
    },
    'Grim Neigh': {
        name: 'Grim Neigh',
        description: `${KNOCKOUT_WHEN}, its Special Attack rises by one stage.`,
        mechanic: { kind: 'knockoutStatRise', stat: 'spa' },
    },
    'Beast Boost': {
        name: 'Beast Boost',
        description: `${KNOCKOUT_WHEN}, its highest stat of Attack, Defense, Special Attack, Special Defense and Speed rises by one stage, the first of them in that order on a tie. Speed rising means it moves one level faster ${FOR_A_WHILE}.`,
        mechanic: { kind: 'knockoutStatRise', stat: 'highest' },
    },
    'Soul-Heart': {
        name: 'Soul-Heart',
        description: `When any other Pokémon on the floor faints, on either side, its Special Attack rises by one stage. ${LEADER_FALL_UNCOUNTED}`,
        mechanic: { kind: 'faintStatRise', stat: 'spa' },
    },
    'Supreme Overlord': {
        name: 'Supreme Overlord',
        description: `Its moves and its regular attack deal ${pct(ABILITY_TUNING.supremeOverlordStep)} more damage for each Pokémon on its own side that has fainted on this floor, counting up to ${ABILITY_TUNING.supremeOverlordMaxFainted} of them. ${LEADER_FALL_UNCOUNTED}`,
        mechanic: {
            kind: 'faintedTeamPower',
            step: ABILITY_TUNING.supremeOverlordStep,
            max: ABILITY_TUNING.supremeOverlordMaxFainted,
        },
    },
    'Innards Out': {
        name: 'Innards Out',
        description:
            'When a move or a regular attack knocks it out, the Pokémon that used it loses as much HP as the hit took from it. Magic Guard keeps that HP from being lost; Damp does not stop it.',
        mechanic: { kind: 'knockoutHurtsAttacker' },
    },
    'Quick Feet': {
        name: 'Quick Feet',
        description:
            'While it has a harmful status, it moves one level faster, up to the fastest speed, and it goes back to its own speed when the last one is cured or wears off. Paralysis here does not slow a Pokémon but makes it lose turns, and it still loses them.',
        mechanic: { kind: 'afflictedSpeedUp', levels: ABILITY_TUNING.speedLevelsPerBoost },
    },
    'Slow Start': {
        name: 'Slow Start',
        description: `${ON_ARRIVAL}, it moves one level slower for its next ${ABILITY_TUNING.slowStartTurns} turns. Its Attack is not lowered. A Wonder Tile ends the slowdown early, as it ends any change of speed.`,
        mechanic: { kind: 'floorEntrySlow', turns: ABILITY_TUNING.slowStartTurns },
    },
    'Intrepid Sword': {
        name: 'Intrepid Sword',
        description: `${ON_ARRIVAL}, its Attack rises by one stage.`,
        mechanic: { kind: 'floorEntryStatRise', stat: 'atk' },
    },
    'Dauntless Shield': {
        name: 'Dauntless Shield',
        description: `${ON_ARRIVAL}, its Defense rises by one stage.`,
        mechanic: { kind: 'floorEntryStatRise', stat: 'def' },
    },
    'Supersweet Syrup': {
        name: 'Supersweet Syrup',
        description: `${ON_ARRIVAL}, each Pokémon on the other side within ${ABILITY_TUNING.supersweetSyrupRadius} tiles of it loses one stage of evasion. A Pokémon whose stats other Pokémon cannot lower, or one under Mist, keeps its evasion.`,
        mechanic: { kind: 'floorEntryFoeDrop', stat: 'evasion', radius: ABILITY_TUNING.supersweetSyrupRadius },
    },
    'Poison Touch': {
        name: 'Poison Touch',
        description: `${STRIKE_LANDS('its contact move or its regular attack')}, the target has a ${pct(ABILITY_TUNING.poisonTouchChance)} chance to be poisoned. ${SHIELD_DUST_REFUSES}`,
        mechanic: { kind: 'strikeStatus', status: 'poison', chance: ABILITY_TUNING.poisonTouchChance, contactOnly: true },
    },
    'Toxic Chain': {
        name: 'Toxic Chain',
        description: `${STRIKE_LANDS('its move or its regular attack')}, the target has a ${pct(ABILITY_TUNING.toxicChainChance)} chance to be badly poisoned. ${SHIELD_DUST_REFUSES}`,
        mechanic: { kind: 'strikeStatus', status: 'badPoison', chance: ABILITY_TUNING.toxicChainChance },
    },
    'Poison Puppeteer': {
        name: 'Poison Puppeteer',
        description: 'A Pokémon its move or its regular attack poisons or badly poisons is confused as well.',
        mechanic: { kind: 'poisonConfuses' },
    },
    Corrosion: {
        name: 'Corrosion',
        description: 'Poison and bad poison it lays, by a move or by an ability, land on Poison- and Steel-type Pokémon as on any other.',
        mechanic: { kind: 'poisonsAnyType' },
    },
    'Cursed Body': {
        name: 'Cursed Body',
        description: `When another Pokémon's move damages it and it survives, that move has a ${pct(ABILITY_TUNING.cursedBodyChance)} chance to be disabled for its user. The regular attack is not a move, so it cannot be disabled.`,
        mechanic: { kind: 'hitDisablesMove', chance: ABILITY_TUNING.cursedBodyChance },
    },
    'Toxic Debris': {
        name: 'Toxic Debris',
        description:
            "In a solo run, when a wild Pokémon with it survives a physical hit from the player's team, a Poison Trap, already seen, appears on the attacker's tile, unless that tile is not plain floor or already holds a trap, an item or stairs. A floor's traps catch only the player's team, so on the player's team it does nothing, and on a party floor it does nothing either.",
        mechanic: { kind: 'hitLaysTrap', trap: 'Poison' },
    },
    Defiant: {
        name: 'Defiant',
        description: DROP_ANSWER_LINE('Attack'),
        mechanic: { kind: 'dropAnswer', stat: 'atk', stages: ABILITY_TUNING.dropAnswerStages },
    },
    Competitive: {
        name: 'Competitive',
        description: DROP_ANSWER_LINE('Special Attack'),
        mechanic: { kind: 'dropAnswer', stat: 'spa', stages: ABILITY_TUNING.dropAnswerStages },
    },
    Opportunist: {
        name: 'Opportunist',
        description: `In a solo run, when a foe within ${ABILITY_TUNING.opportunistRadius} tiles of it has a stat raised, it gets the same raise, once; a foe moving a level faster makes it move a level faster ${FOR_A_WHILE}. A raise it copied is never copied in turn. On a party floor it does nothing.`,
        mechanic: { kind: 'copyFoeRaise', radius: ABILITY_TUNING.opportunistRadius },
    },
    'Full Metal Body': {
        name: 'Full Metal Body',
        // Clear Body's row: the two are the same ability in the main series.
        description: 'Other Pokémon cannot lower its stats. Its own moves still can.',
        mechanic: { kind: 'statDropImmunity' },
    },
    'Guard Dog': {
        name: 'Guard Dog',
        description:
            "Intimidate does not cut the damage of its physical hits. Another Pokémon's Roar, Whirlwind, Dragon Tail, Circle Throw or Fling cannot move it from its tile. A warp trap, a warping item or its own Teleport still moves it.",
        mechanic: { kind: 'intimidateImmunity' },
        also: [{ kind: 'moveAnchor' }],
    },
    'Honey Gather': {
        name: 'Honey Gather',
        description: `When a floor begins, if it is on a player's team, is not the leader and holds nothing, it has a ${pct(ABILITY_TUNING.honeyGatherChance)} chance to find a Nectar and hold it.`,
        mechanic: { kind: 'floorEntryFind', item: 'nectar', chance: ABILITY_TUNING.honeyGatherChance },
    },
    'Ball Fetch': {
        name: 'Ball Fetch',
        description:
            "Once a floor, while it holds nothing, an item its team throws that hits no Pokémon comes back to it, and it holds it, rather than falling to the ground or being lost. Its own throws come back to it first.",
        mechanic: { kind: 'fetchMissedThrow' },
    },
    Magician: {
        name: 'Magician',
        description: `${THEFT_TAKER('When its move or regular attack damages a foe that holds an item, and leaves it standing,')} ${THEFT_RULES}`,
        mechanic: { kind: 'strikeTakesItem' },
    },
    Pickpocket: {
        name: 'Pickpocket',
        description: `${THEFT_TAKER("When a foe that holds an item hits it with a contact move or a regular attack, and it survives,")} ${THEFT_RULES}`,
        mechanic: { kind: 'contactTakesItem' },
    },
    Refrigerate: {
        name: 'Refrigerate',
        description: TYPE_CONVERSION_LINE('Ice'),
        mechanic: { kind: 'smogonDamage' },
        also: [{ kind: 'convertMoveType', from: 'Normal', to: 'Ice' }],
    },
    Aerilate: {
        name: 'Aerilate',
        description: TYPE_CONVERSION_LINE('Flying'),
        mechanic: { kind: 'smogonDamage' },
        also: [{ kind: 'convertMoveType', from: 'Normal', to: 'Flying' }],
    },
    Pixilate: {
        name: 'Pixilate',
        description: TYPE_CONVERSION_LINE('Fairy'),
        mechanic: { kind: 'smogonDamage' },
        also: [{ kind: 'convertMoveType', from: 'Normal', to: 'Fairy' }],
    },
    'Parental Bond': {
        name: 'Parental Bond',
        description: `When it leads a player's team, each damaging move it uses strikes a second time, dealing ${shareText(ABILITY_TUNING.parentalBondSecondStrikeScale)} of the damage, for the one PP the move costs. A move that deals a set amount, such as Seismic Toss, deals it in full again. A move that already strikes more than once, and its regular attack, strike as usual.`,
        mechanic: { kind: 'moveStrikesAgain', damageScale: ABILITY_TUNING.parentalBondSecondStrikeScale },
    },
    'Heavy Metal': {
        name: 'Heavy Metal',
        description: WEIGHT_LINE(ABILITY_TUNING.heavyMetalWeightScalar, 'Light Metal'),
        mechanic: { kind: 'weightScalar', scalar: ABILITY_TUNING.heavyMetalWeightScalar },
    },
    'Light Metal': {
        name: 'Light Metal',
        description: WEIGHT_LINE(ABILITY_TUNING.lightMetalWeightScalar, 'Heavy Metal'),
        mechanic: { kind: 'weightScalar', scalar: ABILITY_TUNING.lightMetalWeightScalar },
    },
    Protosynthesis: {
        name: 'Protosynthesis',
        description: HIGHEST_STAT_LINE('In sun', 'the sun lasts'),
        mechanic: {
            kind: 'highestStatBoost',
            weather: 'sunny',
            scalar: ABILITY_TUNING.highestStatScalar,
            speedLevels: ABILITY_TUNING.speedLevelsPerBoost,
        },
    },
    'Quark Drive': {
        name: 'Quark Drive',
        description: HIGHEST_STAT_LINE(
            'On Electric Terrain',
            'the terrain lasts',
            ' It need not be touching the ground, as a move the terrain powers up must.',
        ),
        mechanic: {
            kind: 'highestStatBoost',
            terrain: 'electricTerrain',
            scalar: ABILITY_TUNING.highestStatScalar,
            speedLevels: ABILITY_TUNING.speedLevelsPerBoost,
        },
    },
    // Damage auras (#6486, part 20): see "Damage auras" in the header.
    Battery: {
        name: 'Battery',
        description: TEAM_POWER_LINE('its special moves', 'Battery', ABILITY_TUNING.batterySpecialScalar),
        mechanic: { kind: 'teamPower', scalar: ABILITY_TUNING.batterySpecialScalar, special: true },
    },
    'Power Spot': {
        name: 'Power Spot',
        description: TEAM_POWER_LINE('its moves and its regular attack', 'Power Spot', ABILITY_TUNING.powerSpotScalar),
        mechanic: { kind: 'teamPower', scalar: ABILITY_TUNING.powerSpotScalar },
    },
    'Friend Guard': {
        name: 'Friend Guard',
        description: `A hit on a teammate within ${TEAM_RADIUS} tiles of it deals ${shareText(ABILITY_TUNING.friendGuardScalar)} of its damage. A hit on itself deals its full damage, and a second Friend Guard nearby takes nothing more off. A foe with Mold Breaker gets through.`,
        mechanic: { kind: 'teamDamageScalar', scalar: ABILITY_TUNING.friendGuardScalar },
    },
    'Dark Aura': {
        name: 'Dark Aura',
        description: TYPE_AURA_LINE('Dark', 'Dark Aura'),
        mechanic: { kind: 'typeAura', type: 'Dark', scalar: ABILITY_TUNING.typeAuraScalar },
    },
    'Fairy Aura': {
        name: 'Fairy Aura',
        description: TYPE_AURA_LINE('Fairy', 'Fairy Aura'),
        mechanic: { kind: 'typeAura', type: 'Fairy', scalar: ABILITY_TUNING.typeAuraScalar },
    },
    'Aura Break': {
        name: 'Aura Break',
        description: `${FIELD_REACH}, Dark Aura and Fairy Aura weaken a move of their type instead of powering it up: it deals ${shareText(ABILITY_TUNING.auraBreakScalar)} of its damage. With neither aura in reach it does nothing.`,
        mechanic: { kind: 'auraBreak', scalar: ABILITY_TUNING.auraBreakScalar },
    },
    'Beads of Ruin': {
        name: 'Beads of Ruin',
        description: RUIN_LINE('the Special Defense the hit strikes', 'Beads of Ruin'),
        mechanic: { kind: 'ruin', stat: 'spd', scalar: ABILITY_TUNING.ruinStatScalar },
    },
    'Sword of Ruin': {
        name: 'Sword of Ruin',
        description: RUIN_LINE('the Defense the hit strikes, or strikes with as Body Press does', 'Sword of Ruin'),
        mechanic: { kind: 'ruin', stat: 'def', scalar: ABILITY_TUNING.ruinStatScalar },
    },
    'Tablets of Ruin': {
        name: 'Tablets of Ruin',
        description: RUIN_LINE('the Attack the hit strikes with', 'Tablets of Ruin'),
        mechanic: { kind: 'ruin', stat: 'atk', scalar: ABILITY_TUNING.ruinStatScalar },
    },
    'Vessel of Ruin': {
        name: 'Vessel of Ruin',
        description: RUIN_LINE('the Special Attack the hit strikes with', 'Vessel of Ruin'),
        mechanic: { kind: 'ruin', stat: 'spa', scalar: ABILITY_TUNING.ruinStatScalar },
    },
    'Prism Armor': {
        name: 'Prism Armor',
        // The calc's own rule: ×0.75 on a hit its type chart makes super
        // effective, which the PMD chart's swap keeps (pmd-damage.ts).
        description: 'A hit the type chart makes super effective deals it three quarters of its damage. The regular attack has no type, so it never is. Mold Breaker turns it off, as it turns off every ability of the Pokémon it hits.',
        mechanic: { kind: 'smogonDamage' },
    },
    'Shadow Shield': {
        name: 'Shadow Shield',
        // The calc's own rule, off the HP fraction the strike passes in.
        description: 'While its HP is full, a hit on it deals half its damage. Mold Breaker turns it off, as it turns off every ability of the Pokémon it hits.',
        mechanic: { kind: 'smogonDamage' },
    },
    Teravolt: {
        name: 'Teravolt',
        description: MOLD_BREAKER_LINE,
        mechanic: { kind: 'moldBreaker' },
    },
    Turboblaze: {
        name: 'Turboblaze',
        description: MOLD_BREAKER_LINE,
        mechanic: { kind: 'moldBreaker' },
    },
    Schooling: {
        name: 'Schooling',
        description: FORME_HP_LINE(
            'a Wishiwashi',
            'its School Form',
            'its Solo Form',
            ABILITY_TUNING.schoolingHpFraction,
            ' School Form is far stronger in every stat but Speed.',
        ),
        mechanic: { kind: 'formeChange', when: 'hpAbove', fraction: ABILITY_TUNING.schoolingHpFraction },
    },
    'Shields Down': {
        name: 'Shields Down',
        description: FORME_HP_LINE(
            'a Minior',
            'its Meteor Form',
            'its Core Form',
            ABILITY_TUNING.shieldsDownHpFraction,
            ' In Meteor Form no harmful status lands on it: it cannot be put to sleep, made drowsy, poisoned, badly poisoned, burned, paralyzed, frozen or petrified, or given a nightmare, and Rest fails for it. Core Form hits harder and is faster, Meteor Form is sturdier.',
        ),
        mechanic: { kind: 'formeChange', when: 'hpAbove', fraction: ABILITY_TUNING.shieldsDownHpFraction },
        also: [{ kind: 'statusImmunity', statuses: [...MAJOR_STATUSES_AND_DROWSY], forme: 'Minior-Meteor' }],
    },
    // Only while `BALANCE.zygardeComplete` is on does anyone hold it (`eosAbilities`).
    'Power Construct': {
        name: 'Power Construct',
        description: `At the end of one of its turns with ${shareText(ABILITY_TUNING.powerConstructHpFraction)} of its maximum HP or less, a Zygarde takes its Complete Forme and keeps it until the floor ends, however much it heals. When the next floor begins it is in its own form again, unless it still has ${shareText(ABILITY_TUNING.powerConstructHpFraction)} of its maximum HP or less. Complete Forme has far more HP. ${FORME_KEEPS} ${FORME_WHO}`,
        mechanic: { kind: 'formeChange', when: 'hpAtOrBelow', fraction: ABILITY_TUNING.powerConstructHpFraction },
    },
    'Hunger Switch': {
        name: 'Hunger Switch',
        description: `At the end of each of its turns, a Morpeko switches between its Full Belly Mode and its Hangry Mode, without a word in the log. The two modes have the same stats; its Aura Wheel is an Electric-type move in Full Belly Mode and a Dark-type move in Hangry Mode. ${FORME_WHO}`,
        mechanic: { kind: 'formeChange', when: 'eachTurn' },
    },
    'Zero to Hero': {
        name: 'Zero to Hero',
        description: `The first time a Palafin leaves the fight, by leaving a floor through the stairs or a pitfall, or as a team leader by handing the lead to a teammate, it takes its Hero Form and keeps it for the rest of the exploration, so from its second floor on it fights as a Hero. Hero Form is far stronger. ${FORME_KEEPS} ${FORME_WHO}`,
        mechanic: { kind: 'formeChange', when: 'leavingFloor' },
    },
    'Stance Change': {
        name: 'Stance Change',
        description: `Just before an Aegislash uses a damaging move or its regular attack, it takes its Blade Forme, and just before it uses King's Shield, its Shield Forme, so the move is worked out in the new forme. Blade Forme trades the Shield Forme's Defense and Special Defense for Attack and Special Attack. ${FORME_KEEPS} ${FORME_WHO}`,
        mechanic: { kind: 'formeChange', when: 'stance', baseMove: "King's Shield" },
    },
    'Tera Shift': {
        name: 'Tera Shift',
        description: `As a floor begins with it there, a Terapagos takes its Terastal Form, and keeps it for the rest of the exploration. Terastal Form is stronger in every stat, and its ability is Tera Shell in place of Tera Shift. ${FORME_KEEPS} ${FORME_WHO}`,
        mechanic: { kind: 'formeChange', when: 'floorEntry' },
    },
    Illusion: {
        name: 'Illusion',
        description: `A wild Zorua or Zoroark appears as some other Pokémon that lives on its floor: it is drawn as that Pokémon, and the log calls it by that name. On a player's team it appears to the other players of a party as the last other member of its team, and the log they read calls it so; its own player always sees it as it is. Its types, moves and stats stay its own, so a move can hit it far harder or softer than the disguise suggests. The first move or regular attack that takes HP off it ends the illusion, which a team's holder puts on again as each new floor begins.`,
        mechanic: { kind: 'illusion' },
    },
    Disguise: {
        name: 'Disguise',
        description: `The first time on a floor that a move or a regular attack would damage a Mimikyu, its disguise takes the blow: the hit deals no damage and does nothing else, and Mimikyu loses ${shareText(ABILITY_TUNING.disguiseChipFraction)} of its maximum HP in its place. The disguise stays busted until the next floor. ${SHIELD_MOLD} ${SHIELD_LOOK('Busted Form')}`,
        mechanic: {
            kind: 'hitShield',
            on: 'any',
            chipFraction: ABILITY_TUNING.disguiseChipFraction,
            brokenForme: 'Mimikyu-Busted',
        },
    },
    'Ice Face': {
        name: 'Ice Face',
        description: `The first time on a floor that a physical move or a regular attack would damage an Eiscue, its block of ice takes the blow: the hit deals no damage and does nothing else. The ice is then gone and it fights bare-faced, faster but far less sturdy, until the next floor, or until the end of one of its turns in hail, which freezes a new block on. Special moves are not stopped. ${SHIELD_MOLD} On a player's team its stats and its look change with the ice; a wild one keeps the stats and look it appeared with, though its ice still breaks.`,
        mechanic: { kind: 'hitShield', on: 'physical', restoredIn: 'hail', brokenForme: 'Eiscue-Noice' },
    },
    'Gulp Missile': {
        name: 'Gulp Missile',
        description: `Each time a Cramorant uses Surf or Dive, it comes away with a catch in its mouth: an Arrokuda while its HP is above ${shareText(ABILITY_TUNING.gulpMissileGorgingHpFraction)} its maximum, a Pikachu at ${shareText(ABILITY_TUNING.gulpMissileGorgingHpFraction)} or below. The next time another Pokémon's move or regular attack damages it and it is still standing, it spits the catch at that Pokémon, which loses ${shareText(ABILITY_TUNING.gulpMissileDamageFraction)} of its own maximum HP and then has its Defense lowered one stage (the Arrokuda) or is paralyzed (the Pikachu). Magic Guard keeps the HP loss off. A catch not spat is gone at the end of the floor. ${SHIELD_LOOK('Gulping or Gorging Form')}`,
        mechanic: {
            kind: 'gulpMissile',
            moves: ['Surf', 'Dive'],
            damageFraction: ABILITY_TUNING.gulpMissileDamageFraction,
            gorgingAtOrBelow: ABILITY_TUNING.gulpMissileGorgingHpFraction,
            catches: { high: 'Cramorant-Gulping', low: 'Cramorant-Gorging' },
        },
    },
    Stakeout: {
        name: 'Stakeout',
        description: `Its moves and regular attack deal ${factorText(ABILITY_TUNING.stakeoutScalar)} damage to a Pokémon in the turn it arrives where it stands: everyone on a floor in that floor's first turn, a Pokémon that turns up partway through a floor in its first turn there, and a Pokémon warped to a new spot in the turn it lands.`,
        mechanic: { kind: 'freshTargetPower', scalar: ABILITY_TUNING.stakeoutScalar },
    },
    // Ability swaps (#6486, part 17): see that section of the header. Trace
    // is in its old place above.
    Mummy: {
        name: 'Mummy',
        description: GIVES_LINE('Mummy'),
        mechanic: { kind: 'contactGivesAbility' },
    },
    'Lingering Aroma': {
        name: 'Lingering Aroma',
        description: GIVES_LINE('Lingering Aroma'),
        mechanic: { kind: 'contactGivesAbility' },
    },
    'Wandering Spirit': {
        name: 'Wandering Spirit',
        description: `When a contact move or the regular attack of another Pokémon damages it, the two trade abilities ${UNTIL_FLOOR_ENDS}: it takes the attacker's first ability that can be traded, in place of both of its own, and the attacker takes Wandering Spirit in place of both of its own. Nothing is traded with an attacker that has no ability working, or one ${SWAP_FIXED}. On a party floor, a Pokémon of a player who is not the floor host trades only when its own hit sets this off.`,
        mechanic: { kind: 'contactSwapsAbility' },
    },
    Receiver: {
        name: 'Receiver',
        description: `When a teammate within ${TEAM_RADIUS} tiles of it faints, it takes that teammate's ability in place of both of its own ${UNTIL_FLOOR_ENDS}, giving up Receiver. ${COPY_REFUSED} ${LEADER_FALL_UNCOUNTED}`,
        mechanic: { kind: 'inheritsFaintedAbility', radius: TEAM_RADIUS },
    },
    // Terrain and weather setters (#6486, part 16): see that section of the header.
    'Electric Surge': {
        name: 'Electric Surge',
        description: TERRAIN_SETTER_LINE('electricTerrain'),
        mechanic: { kind: 'terrainSetter', terrain: 'electricTerrain' },
    },
    'Grassy Surge': {
        name: 'Grassy Surge',
        description: TERRAIN_SETTER_LINE('grassyTerrain'),
        mechanic: { kind: 'terrainSetter', terrain: 'grassyTerrain' },
    },
    'Misty Surge': {
        name: 'Misty Surge',
        description: TERRAIN_SETTER_LINE('mistyTerrain'),
        mechanic: { kind: 'terrainSetter', terrain: 'mistyTerrain' },
    },
    'Psychic Surge': {
        name: 'Psychic Surge',
        description: TERRAIN_SETTER_LINE('psychicTerrain'),
        mechanic: { kind: 'terrainSetter', terrain: 'psychicTerrain' },
    },
    'Hadron Engine': {
        name: 'Hadron Engine',
        description: TERRAIN_SETTER_LINE(
            'electricTerrain',
            ` On Electric Terrain, however it came, its Special Attack is ${raiseText(ABILITY_TUNING.fieldStatScalar)}, so its special moves deal ${moreText(ABILITY_TUNING.fieldStatScalar)} damage. It need not be touching the ground.`,
        ),
        mechanic: { kind: 'terrainSetter', terrain: 'electricTerrain' },
        also: [{ kind: 'fieldStatBoost', stat: 'spa', terrain: 'electricTerrain', scalar: ABILITY_TUNING.fieldStatScalar }],
    },
    'Orichalcum Pulse': {
        name: 'Orichalcum Pulse',
        description: `${WEATHER_SETTER_LINE('the sun shines for the whole floor.')} In sun, however it came, its Attack is ${raiseText(ABILITY_TUNING.fieldStatScalar)}, so its physical moves and its regular attack deal ${moreText(ABILITY_TUNING.fieldStatScalar)} damage. Body Press and Foul Play, which strike with another stat, do not.`,
        mechanic: { kind: 'weatherSetter', weather: 'sun' },
        also: [{ kind: 'fieldStatBoost', stat: 'atk', weather: 'sunny', scalar: ABILITY_TUNING.fieldStatScalar }],
    },
    'Delta Stream': {
        name: 'Delta Stream',
        description: `${WEATHER_SETTER_LINE(CLEAR_SKY)} While it is on the floor, no move is super effective on a Pokémon for being Flying-type: Electric-, Ice- and Rock-type moves hit the Flying type as a neutral hit, and a second type still counts as usual.`,
        mechanic: { kind: 'weatherSetter', weather: 'clear' },
        also: [{ kind: 'strongWinds' }],
    },
    'Primordial Sea': {
        name: 'Primordial Sea',
        description: `${WEATHER_SETTER_LINE('rain falls for the whole floor.')} ${SMOTHERS_LINE('Fire', 'rains')}`,
        mechanic: { kind: 'weatherSetter', weather: 'rain' },
        also: [{ kind: 'skySmothersType', weather: 'rain', type: 'Fire' }],
    },
    'Desolate Land': {
        name: 'Desolate Land',
        description: `${WEATHER_SETTER_LINE('the sun shines for the whole floor.')} ${SMOTHERS_LINE('Water', 'is sunny')}`,
        mechanic: { kind: 'weatherSetter', weather: 'sun' },
        also: [{ kind: 'skySmothersType', weather: 'sunny', type: 'Water' }],
    },
    'Sand Spit': {
        name: 'Sand Spit',
        description: `When ${HIT_SURVIVED}, a sandstorm starts blowing for ${BALANCE.damagingWeatherTurns} turns, unless one already is. On a party floor the floor host's game starts it, and every player's sky follows.`,
        mechanic: { kind: 'hitSetsField', weather: 'sandstorm' },
    },
    'Seed Sower': {
        name: 'Seed Sower',
        description: `In a solo run, when ${HIT_SURVIVED}, Grassy Terrain covers the floor for ${BALANCE.floorConditionTurns.grassyTerrain} turns, as the move Grassy Terrain would, unless it already does. ${TERRAIN_SOLO_ONLY}`,
        mechanic: { kind: 'hitSetsField', terrain: 'grassyTerrain' },
    },
    'Wind Power': {
        name: 'Wind Power',
        description: `When a wind move, such as Gust, Air Slash or Hurricane, damages it and it survives, it becomes Charged. ${CHARGED_LINE}`,
        mechanic: { kind: 'hitCharges', on: 'wind' },
    },
    Electromorphosis: {
        name: 'Electromorphosis',
        description: `When another Pokémon's move or regular attack damages it and it survives, it becomes Charged. ${CHARGED_LINE}`,
        mechanic: { kind: 'hitCharges', on: 'any' },
    },
    Dancer: {
        name: 'Dancer',
        description: `In a solo run, when another Pokémon within ${ABILITY_TUNING.dancerRadius} tiles of it uses a dance move, such as Swords Dance, Quiver Dance or Fiery Dance, it uses the same move straight after, once a turn, for no PP and at the move's first rank. It turns to face a foe that danced, and keeps its own facing for a teammate's dance. A dance it copied is never copied in turn. It does not copy a dance that costs HP, such as Clangorous Soul, nor one it could not use right now: while it cannot act, or a status dance under Taunt. On a party floor it does nothing.`,
        mechanic: { kind: 'copyDance', radius: ABILITY_TUNING.dancerRadius },
    },
    Commander: {
        name: 'Commander',
        description: `When a floor begins, or when it or a Dondozo turns up partway through one, a Dondozo on its side within ${TEAM_RADIUS} tiles of it has its Attack, Defense, Special Attack and Special Defense raised by ${stagesText(ABILITY_TUNING.commanderStages * BALANCE.pmdStagesPerMainlineStage)} and moves one level faster ${FOR_A_WHILE}, once a floor. It does not climb inside the Dondozo as in the main series: it stays where it is and acts as usual.`,
        mechanic: {
            kind: 'partnerStatRise',
            partner: 'Dondozo',
            stages: {
                atk: ABILITY_TUNING.commanderStages,
                def: ABILITY_TUNING.commanderStages,
                spa: ABILITY_TUNING.commanderStages,
                spd: ABILITY_TUNING.commanderStages,
                spe: ABILITY_TUNING.commanderStages,
            },
        },
    },
    'RKS System': {
        name: 'RKS System',
        description: "It has no effect in this game. In the main series it changes Silvally's type to match the Memory it holds, and no Memory exists here.",
        mechanic: {
            kind: 'declined',
            reason: 'Its type comes from a held Memory, and this game has no Memory items to hold. The damage calculator also types a body from its species, so a held type could not reach a damage roll.',
        },
    },    // ─── Neutralizing Gas (#7033): Koffing and Weezing's second ability ───
    'Neutralizing Gas': {
        name: 'Neutralizing Gas',
        description:
            "While it is anywhere on the floor, the abilities of every other Pokémon there, on both sides, do nothing: a foe's Intimidate no longer weakens a physical hit, and a Pokémon with Levitate is hit by Ground-type moves. Its own abilities still work, and so does an ability that belongs to a species or form, such as Stance Change, Schooling or Disguise. When it faints or leaves the floor, the others' abilities work again at once. When a floor begins with it there, the others' weather and terrain abilities, such as Drizzle or Electric Surge, set nothing; when it turns up partway through a floor, the weather and terrain already there stay. What a Pokémon's abilities did as it was built stays as it was: Levitate still carries it over water and lava. On a party floor it works the same way, on any player's team or on the wild side: each player's game reads it from the Pokémon it sees.",
        mechanic: { kind: 'suppressOtherAbilities' },
    },
};

/**
 * Liquid Voice and Galvanize, which convert a move's type as Refrigerate does
 * but have no row above: the calculator converted for them by itself, and
 * the dex's own line already says what they do. Liquid Voice turns every sound
 * move Water, whatever type it was, and adds no power.
 */
const CALC_TYPE_CONVERSIONS: Readonly<Partial<Record<string, { readonly from: TypeName | 'sound'; readonly to: TypeName }>>> = {
    Galvanize: { from: 'Normal', to: 'Electric' },
    'Liquid Voice': { from: 'sound', to: 'Water' },
};

/** A move's type as an ability converted it. `stronger`: with the fifth more power Liquid Voice alone does not add. */
export interface ConvertedMoveType {
    readonly type: TypeName;
    readonly ability: string;
    readonly stronger: boolean;
}

/**
 * The type `abilities` make a move of `type` this use (`convertMoveType`):
 * Refrigerate's Ice for a Normal move. Undefined when none converts it: no
 * such ability, a move of another type, or one whose type comes from
 * something else (`TYPE_CONVERSION_EXEMPT_MOVES`). The turn engine
 * (`abilityConvertedMoveType`) and pmd-damage both ask here, so the two agree.
 * `old` leaves out `CALC_TYPE_CONVERSIONS` (`DungeonEntity.oldMoveTypes`).
 */
export function convertedMoveType(
    abilities: readonly string[],
    moveId: string,
    type: string | undefined,
    old = false,
): ConvertedMoveType | undefined {
    if (type === undefined || TYPE_CONVERSION_EXEMPT_MOVES.has(moveId)) return undefined;
    for (const ability of abilities) {
        for (const mechanic of getPMDAbilityMechanics(ability)) {
            if (mechanic.kind === 'convertMoveType' && mechanic.from === type) return { type: mechanic.to, ability, stronger: true };
        }
        const calc = old ? undefined : CALC_TYPE_CONVERSIONS[ability];
        if (!calc) continue;
        if (calc.from === type) return { type: calc.to, ability, stronger: true };
        if (calc.from === 'sound' && pmdGenerations.get(9).moves.get(moveId)?.flags.sound) return { type: calc.to, ability, stronger: false };
    }
    return undefined;
}

/** Does `ability` convert a move's type (`convertedMoveType`, `old` as there)? */
export function convertsMoveType(ability: string, old = false): boolean {
    return (!old && !!CALC_TYPE_CONVERSIONS[ability]) ||
        getPMDAbilityMechanics(ability).some(mechanic => mechanic.kind === 'convertMoveType');
}

/** The order `highestStatOf` reads a body's stats in: the first wins a tie. */
export const HIGHEST_STAT_ORDER: readonly HitStat[] = ['atk', 'def', 'spa', 'spd', 'spe'];

/**
 * A body's highest stat, as it is, without stages: the first of
 * `HIGHEST_STAT_ORDER` on a tie. Beast Boost's rise and Protosynthesis's
 * and Quark Drive's boost read this one rule.
 */
export function highestStatOf(stats: Readonly<Record<HitStat, number>>): HitStat {
    let best: HitStat = HIGHEST_STAT_ORDER[0];
    for (const stat of HIGHEST_STAT_ORDER) {
        if (stats[stat] > stats[best]) best = stat;
    }
    return best;
}

/** What `highestStatBoost` raises right now: the ability, the stat, and by how much. */
export interface HighestStatBoost {
    ability: string;
    stat: HitStat;
    /** The factor on a battle stat (Attack to Special Defense). */
    scalar: number;
    /** The movement-speed levels a Speed that is highest gives instead. */
    speedLevels: number;
    /** The sky or the terrain that switched it on: the store's own token. */
    when: string;
}

/**
 * Protosynthesis, Quark Drive: the boost `abilities` give a body with
 * `stats` under the floor's `weather` and `terrain`, or undefined when none
 * is on. Read by pmd-damage for the four battle stats and by the turn
 * system for Speed (`abilityHighestStatSpeed`), so the two agree.
 */
export function highestStatBoost(
    abilities: readonly string[],
    weather: string | null | undefined,
    terrain: string | null | undefined,
    stats: Readonly<Record<HitStat, number>>,
): HighestStatBoost | undefined {
    for (const ability of abilities) {
        for (const mechanic of getPMDAbilityMechanics(ability)) {
            if (mechanic.kind !== 'highestStatBoost') continue;
            const when = mechanic.weather !== undefined && mechanic.weather === weather
                ? mechanic.weather
                : mechanic.terrain !== undefined && mechanic.terrain === terrain
                    ? mechanic.terrain
                    : undefined;
            if (when === undefined) continue;
            return { ability, stat: highestStatOf(stats), scalar: mechanic.scalar, speedLevels: mechanic.speedLevels, when };
        }
    }
    return undefined;
}

/**
 * The kinds a body near a hit lends it (#6486, part 20): Dark Aura, Fairy
 * Aura, Aura Break and the Ruin four, which act on every hit in reach of
 * their holder (`abilityFieldAurasAround`, `PMDDamageContext.fieldAbilities`).
 */
export const FIELD_AURA_KINDS: ReadonlySet<PMDAbilityMechanic['kind']> = new Set(['typeAura', 'auraBreak', 'ruin']);

/** Does `ability` give one of `kinds` (`getPMDAbilityMechanics`)? */
export function abilityHasKind(ability: string, kinds: ReadonlySet<PMDAbilityMechanic['kind']>): boolean {
    return getPMDAbilityMechanics(ability).some(mechanic => kinds.has(mechanic.kind));
}

/** The first mechanic of `kind` among `abilities`, with the ability that gives it, or undefined. */
export function firstMechanicOf<K extends PMDAbilityMechanic['kind']>(
    abilities: readonly string[],
    kind: K,
    accept: (mechanic: Extract<PMDAbilityMechanic, { kind: K }>, ability: string) => boolean = () => true,
): { ability: string; mechanic: Extract<PMDAbilityMechanic, { kind: K }> } | undefined {
    for (const ability of abilities) {
        for (const mechanic of getPMDAbilityMechanics(ability)) {
            if (mechanic.kind !== kind) continue;
            const typed = mechanic as Extract<PMDAbilityMechanic, { kind: K }>;
            if (accept(typed, ability)) return { ability, mechanic: typed };
        }
    }
    return undefined;
}

/** What `fieldStatBoost` raises right now: the ability, the stat, and by how much. */
export interface FieldStatBoost {
    ability: string;
    stat: 'atk' | 'spa';
    scalar: number;
    /** The sky or the terrain that switched it on: the store's own token. */
    when: string;
}

/**
 * Orichalcum Pulse, Hadron Engine: the stat `abilities` raise under the
 * floor's `weather` and `terrain`, or undefined when none is on. Read by
 * pmd-damage, on the hits the holder strikes with that stat.
 */
export function fieldStatBoost(
    abilities: readonly string[],
    weather: string | null | undefined,
    terrain: string | null | undefined,
): FieldStatBoost | undefined {
    for (const ability of abilities) {
        for (const mechanic of getPMDAbilityMechanics(ability)) {
            if (mechanic.kind !== 'fieldStatBoost') continue;
            const when = mechanic.weather !== undefined && mechanic.weather === weather
                ? mechanic.weather
                : mechanic.terrain !== undefined && mechanic.terrain === terrain
                    ? mechanic.terrain
                    : undefined;
            if (when !== undefined) return { ability, stat: mechanic.stat, scalar: mechanic.scalar, when };
        }
    }
    return undefined;
}

/** Does one of `abilities` hold the strong winds (`strongWinds`, Delta Stream)? */
export function holdsStrongWinds(abilities: readonly string[]): boolean {
    return abilities.some(ability => getPMDAbilityMechanics(ability).some(mechanic => mechanic.kind === 'strongWinds'));
}

/** The factor `abilities` put on their holder's weight (`weightScalar`): 1 for none. */
export function abilityWeightScalar(abilities: readonly string[]): number {
    let scalar = 1;
    for (const ability of abilities) {
        for (const mechanic of getPMDAbilityMechanics(ability)) {
            if (mechanic.kind === 'weightScalar') scalar *= mechanic.scalar;
        }
    }
    return scalar;
}

/** This game's description of an ability, or undefined to fall back to @pkmn. */
export function getPMDAbilityDesc(abilityName: string | undefined | null): string | undefined {
    if (!abilityName) return undefined;
    return PMD_ABILITY_EFFECTS[abilityName]?.description;
}

/** Every mechanic an ability gives (`mechanic`, then `also`); empty when not in the table. */
export function getPMDAbilityMechanics(abilityName: string | undefined | null): readonly PMDAbilityMechanic[] {
    if (!abilityName) return [];
    const effect = PMD_ABILITY_EFFECTS[abilityName];
    return effect ? [effect.mechanic, ...(effect.also ?? [])] : [];
}

/** Structured mechanic for an ability, or undefined if not in the PMD table. */
export function getPMDAbilityMechanic(
    abilityName: string | undefined | null,
): PMDAbilityMechanic | undefined {
    if (!abilityName) return undefined;
    return PMD_ABILITY_EFFECTS[abilityName]?.mechanic;
}
