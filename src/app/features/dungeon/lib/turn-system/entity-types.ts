import type { DamageSource } from './defeat-report';
import type { Direction8 } from '../../../../shared/types/grid';
import type { TypeName } from '@pkmn/data';
import type { MinimapReveal } from '../../../../shared/config/item-registry';
import type { ExclusiveType } from '../../../../shared/config/exclusive-items/exclusive-effects';
import type { PMDStatStages } from '../../../../shared/lib/pokemon-data';
import type { MoveHeldItemEffect } from '../../../../shared/lib/pokemon-data/move-rules/mechanics-types';
import type { PMDTerrain } from '../../../../shared/lib/pokemon-data/pmd-types';
import type { PermanentBoosts } from '../../../../shared/lib/permanent-boosts/boost-limits';
import type { TerrainTraversal } from './terrain-traversal';
import type { AllyTactic } from './ally-tactics';
import type { AddMessage, LogLine, LogParams } from '../../../../shared/lib/log-line/log-line';
import type { AppEvents, EventMap } from '../../../../shared/events/event-types';
import type { CombatResult } from './combat-result';
import type { GridPosition } from '../../../../shared/types/grid';
import type { StatusType } from '../../../../shared/types/status';
import type { PortraitLooks } from '../../../../shared/lib/portraits/species-portrait';
import type { FloorConditionType } from './floor-condition-type';
import type { LeaderStep } from '../grid-walk';
import type { WallBreakOptions } from '../wall-break/wall-break';
import type { NeutralizingGasCloud } from './held-abilities';

/** What a floor makes of a foe of its own (doc 106 §3): 1 leaves it as its species is. */
export interface FoeStrength {
    /** The factor on what its species gives each stat; its level's share stays (`applyFoeStrength`). */
    readonly stats: number;
    /** The factor on what it is worth in EXP. */
    readonly exp: number;
}

/** A foe as an EXP award reads it. */
export interface FoeWorth {
    speciesName: string;
    level: number;
    /** The factor its floor puts on the award (`FoeStrength.exp`), off this client's own body of it. Absent: 1. */
    expFactor?: number;
}

/**
 * One timed travel-speed change (`EntityStats.travelSpeedChanges`). Plain
 * JSON, like `EntityStatus`, because stats survive a quicksave.
 */
export interface TravelSpeedChange {
    /** Signed steps on the level ladder 0.5 / 1 / 2 / 3 / 4 (−1 = one slower). */
    stages: number;
    /** The holder's world ticks left before this change wears off. */
    turnsLeft: number;
    /**
     * The ability that laid it (#6486, part 10): Slow Start's timed slow, so
     * it can be told from the rest, or Quick Feet's held rise.
     */
    ability?: string;
    /**
     * Never counts down (`turnsLeft` is not read): it lasts until its
     * ability lifts it (`holdTravelSpeed`), or a wipe takes every change.
     * Quick Feet's, for as long as the holder has a harmful status.
     */
    held?: boolean;
}

export interface EntityStatus {
    type: StatusType;
    /** Turns until natural expiry; -1 = until cured / floor end. */
    turnsLeft: number;
    /**
     * Per-status scratch data. Plain JSON by contract — statuses ride the MP
     * wire and survive a quicksave, so this holds ids and names, never
     * entity references (a resolved `DungeonEntity` here would serialise to
     * a dead copy of the whole board).
     */
    data?: {
        /** Damage-tick cadence counter (DoT, Leech Seed, Curse, Bind). */
        tickCounter?: number;
        /**
         * Who did this: the seeder for Leech Seed, the binder for a Bind /
         * Wrap `immobilized`, the charmer for Infatuation. Its absence is
         * meaningful — an `immobilized` with no source is Arena Trap's
         * ability-inflicted version, which has no constrictor to walk away.
         */
        sourceId?: string;
        /**
         * The move this state names: the one Encore locks the holder INTO,
         * and the one Disable locks it OUT of. One field rather than two
         * because the two states can never disagree about which move they
         * mean — each carries its own, in its own row of `statuses`.
         */
        moveName?: string;
        /**
         * Paralysis: the holder's last turn was the one it skipped, so the
         * next is never skipped (doc 83 §5.1, `StatusEngine.canAct`).
         */
        skippedLastTurn?: boolean;
    };
}

/** How a status is laid, beyond who laid it and its payload (`StatusEngine.apply`). */
export interface ApplyStatusOptions {
    /**
     * The move's own length for it, both ends included (a trapping move's
     * `MoveTrap.turns`), in place of the table's `duration`. Still one draw,
     * still halved for a boss.
     */
    readonly turns?: readonly [number, number];
}

export type TurnPhase = 'player' | 'ally' | 'enemy' | 'world' | 'idle';

/**
 * Entity-id prefixes for the hostile side of the board — every one of these is
 * a host-replicated enemy in multiplayer (doc 10 §2), so a non-host's damage
 * and KO reports MUST cover all of them.
 *
 * Generated by: `enemy-*` (EnemySpawner: floor spawns, monster houses,
 * reinforcements), `boss-*` (boss arena), `outlaw-*` (mission outlaws),
 * `kecleon-*` (shopkeeper and theft posse).
 * Deliberately NOT here: `escort-*` — escorts are protected allies, not foes.
 *
 * ANY new hostile spawner must use one of these prefixes (or be added here),
 * otherwise its kills silently fail to replicate: they die on the killer's
 * screen and live forever on everyone else's.
 */
export const REPLICATED_ENEMY_ID_PREFIXES = ['enemy-', 'boss-', 'outlaw-', 'kecleon-'] as const;

/** Is this entity id a host-replicated enemy? (see the prefix list above) */
export function isReplicatedEnemyId(entityId: string): boolean {
    return REPLICATED_ENEMY_ID_PREFIXES.some(prefix => entityId.startsWith(prefix));
}

export type EntityActionType =
    | 'move'
    | 'attack'
    | 'useItem'
    | 'throwItem'
    | 'giveItem'
    /**
     * Put a bag item down on the leader's own tile (`place-item.ts`), the
     * whole first loose stack of `itemKey`. One turn; refused for free on
     * the stairs or a tile that already holds an item.
     */
    | 'placeItem'
    /**
     * Take a party member's held item back into the bag (ticket #3111), the
     * mirror of giveItem. `targetId` is the holder; the engine reads its live
     * `heldItem`, so `itemKey` is never what gets taken (a menu may set it to
     * name the queued action, nothing more).
     */
    | 'takeItem'
    /** Lay a bag item on a Kecleon shop's carpet and take his offer (doc 30 §1.3). */
    | 'sellItem'
    | 'wait'
    | 'megaEvolve'
    /**
     * Cast into the water beside the leader (doc 27 §2.3). One turn; refused
     * for free with no water beside it (`fishable-water.ts`), or when the
     * scene's `onFish` turns the cast away.
     */
    | 'fish'
    /**
     * Unstuck's last step (owner 2027-01-02): nobody on the team has any way
     * to the stairs, so the leader is set down on the nearest ground that has
     * one. One turn; refused for free when there is a way after all. The
     * engine fills `targetPosition` in (`TurnEngine.ashoreTile`).
     */
    | 'comeAshore'
    | 'useMove'
    /**
     * Break the wall at `targetPosition` without stepping onto it: an
     * Absolute Mover ally opening the wall a foe stands in, so its next
     * swing reaches (owner 2026-12-06). AI only.
     */
    | 'breakWall';

export interface EntityAction {
    type: EntityActionType;
    direction?: Direction8;
    targetPosition?: GridPosition;
    moveName?: string;
    itemKey?: string;
    /** Auto-fired release of a two-turn charge move — PP was paid on the
     *  charge turn, so every PP check/deduction is skipped. */
    chargedRelease?: boolean;
    /**
     * A `wait` that is a lost turn, and a two-turn move lost with it
     * (`TurnEngine.canTakeTurn`). The floor host's copy of a guest holds that
     * charge too, and no other wait says it is gone: a slow guest's off turn
     * keeps it.
     */
    chargeLost?: true;
    /**
     * The party member this action lands on ('player' or an ally id):
     * giveItem's receiver, takeItem's HOLDER (whose held item comes back to
     * the bag), and useItem's EATER for the items that take a
     * per-Pokémon target (`itemNeedsPartyTarget`). Absent on useItem means
     * the user, which is every flow that predates the bag's target picker.
     */
    targetId?: string;
    /**
     * useItem: the MOVE this use is aimed at (owner, 2026-09-22) — set by the
     * bag's "Restore which move?" picker for a single-move PP item (an Elixir,
     * a Leppa Berry). Absent means nobody chose, and the effect executor keeps
     * its automatic first-depleted pick, which is what an AI ally's use and a
     * thrown berry still take.
     *
     * Carried ON the action rather than asked for while the turn resolves, so
     * an item use stays ONE committed action for turn order — picking is
     * menu-time, like the target above it and like confusion's redirect at
     * commit time. `moveName` is deliberately not reused: that field is the
     * move being CAST, and a `useItem` carrying one would read as an attack to
     * everything downstream of the action.
     */
    targetMove?: string;
    /**
     * useItem: the MP teammate this use is aimed at (doc 10 §5) — set by the
     * bag's target picker when the row picked is a fallen teammate, where a
     * Reviver Seed is spent on a chosen body instead of on the user. A peer
     * id, not an entity id: a downed teammate has no grid mirror to name (the
     * scene drops it the moment the host orders the faint), which is the
     * whole reason this field is not `targetId`. The two are never both set —
     * one picker, and a row is one flavour or the other.
     */
    targetPeerId?: string;
    /**
     * useItem / throwItem / giveItem / sellItem / placeItem: the bag stack the player
     * picked, by index (player report 2026-12-17). The item is still named by
     * `itemKey`; this only says which of its stacks pays, and the store's
     * `spendStacks` ignores it when it no longer names a loose stack of that
     * item (the bag was sorted or spent while the action waited). Local
     * only: bag order is nobody else's business, so it never goes on the
     * party wire or into the input log.
     */
    bagIndex?: number;
    /**
     * MP world tick (doc 10 §3): an engine-injected wait that runs the
     * enemy/world phases for a completed round — never mirrored as an
     * intent and never counted as the player's own action.
     */
    synthetic?: boolean;
    /**
     * Confusion (doc 07 §1) rewrote this action's direction. Carried so the
     * resolver knows the swing is a flailing one: a confused attack ignores
     * the move's own side filter and hits whoever is standing there,
     * teammates included. A blinkered Pokémon's swing at whatever stopped
     * its walk carries it too (`EnemyAI.blinkeredTurn`, #6643): it cannot
     * see whose side the body in its way is on, so it treats it as a foe.
     */
    confused?: boolean;
    /**
     * Multiplier on this cast's move accuracy, before the stage/IQ math
     * (doc 30 §1.6). Set only by a LINKED chain, which taxes every move in
     * it (`BALANCE.linkedMoveAccuracyScale`); absent means 1, and that is
     * every other cast in the game.
     *
     * Deliberately a scale on the move's own accuracy rather than a stage
     * change or a second roll: an accuracy of 0 means "sure hit" in PMD and
     * scaling leaves a 0 at 0 — linking Aerial Ace does not make it
     * missable, which is Sky's behaviour and also the only reading that
     * draws no extra number from the seeded RNG stream.
     */
    accuracyScale?: number;
    /**
     * Me First's boost (dungeon moves 2/2): a factor on the damage this cast
     * deals, set by the resolver when one move calls another. Never sent:
     * the caller is what goes on the wire, and the host calls it again.
     */
    damageScale?: number;
    /**
     * This cast was called by another move (Metronome, Assist, Copycat,
     * Mimic, Me First: `MOVE_CALLERS`), set by the resolver when it calls
     * one. A called move fights at rank 1 (doc 87 §4), whatever the team's
     * rank in it. Never sent, for the same reason as `damageScale`.
     */
    calledMove?: boolean;
    /**
     * Shell Trap's blast (doc 83 §3.15): the holder's out-of-turn use of the
     * move whose trap a physical hit sprang (`TurnEngine.answerTraps`). The
     * cast laid the trap and paid the PP; this one strikes. Never sent: traps
     * are laid on solo floors only.
     */
    sprungTrap?: boolean;
    /**
     * A sleeper's Snore (doc 83 §3.18): used out of its turn, turned to the
     * foe that struck it (`TurnEngine.answerTraps`). Never sent, for `sprungTrap`'s
     * reason.
     */
    asleep?: boolean;
    /**
     * The swing was committed without its animation (`SwingGate` 'defer'):
     * the floor host rolls where it goes, and the leader plays it when the
     * outcome arrives (doc 55 §4.4).
     */
    deferredSwing?: boolean;
    /**
     * How fast the swing plays: 2 is twice as fast, absent the usual speed.
     * Set only on the copy a body plays late in a long partner phase
     * (`TurnEngine.startSwing`). A picture's speed: no rule reads it and it
     * is never sent.
     */
    pace?: number;
}

/**
 * Confusion redirect decision, asked of the turn engine at the moment an
 * action commits.
 *
 *  - `null`      — not confused (or the roll passed): act as intended
 *  - Direction8  — flail in this direction instead
 *  - `'hold'`    — the turn is spent going nowhere (redirected into a wall,
 *                  or Nontraitor IQ boxed in by teammates)
 *
 * The player asks this BEFORE its sprite commits, because a leader's step
 * and swing animate straight off the input — redirecting afterwards would
 * desync the sprite from the grid.
 */
export type ConfusionRedirect = (
    kind: 'move' | 'attack',
    intended: Direction8,
) => Direction8 | 'hold' | null;

/**
 * May the leader swing right now, and how (doc 55 §4.4)? Asked when an attack
 * commits — the spacebar's, a move picked in the menu — before its sprite
 * plays anything:
 *
 *  - `'swing'`  — play it now, as ever
 *  - `'defer'`  — commit the attack, but play nothing yet: on a host-combat
 *                 floor a confused swing's direction is the floor host's
 *                 roll, so it swings when the outcome arrives
 *  - `'refuse'` — ignore the input: the strike could not reach the host
 *                 (the floor is recovering or catching up), and a swing with
 *                 no outcome coming is one nobody else will ever see
 */
export type SwingGate = 'swing' | 'defer' | 'refuse';

export interface EntityStats {
    hp: number;
    maxHp: number;
    atk: number;
    def: number;
    spAtk: number;
    spDef: number;
    speed: number;
    level: number;
    /** Total accumulated experience; lazily seeded from level (doc 03 §5). */
    xp?: number;
    /**
     * First-clear level cap (doc 02 §3.1, `progression/first-clear-cap.ts`):
     * present only on a party body entered BELOW its real level. `level` is
     * then the cap it fights at, while `xp` is still the Pokémon's REAL total
     * — earned XP banks there and the body does not level mid-run. Absent on
     * everything else, which is every enemy and every uncapped ally.
     */
    levelCap?: number;
    /** IQ points (doc 16), plumbed from the roster for IQ-skill effects. */
    iq?: number;
    /**
     * 'M'/'F' for gendered species; absent means "not resolved yet", NOT
     * genderless — `genderOf()` (gender.ts) is the one reader, and it
     * backfills this from the roster value for party members or from a
     * deterministic per-id roll against the species ratio for everyone else.
     * Genderless species resolve to `null` there and are never written here.
     * Only Infatuation asks; nothing else in the engine has a gender rule.
     */
    gender?: 'M' | 'F';
    /** Resolved IQ group ('A'..'J') — gates which IQ skills are active. */
    iqGroup?: string;
    /**
     * The active IQ skills BY NAME, replacing the `iq` + `iqGroup` derivation.
     * Set only on a teammate's mirror from its `CombatSheet` (doc 55 §4.2):
     * the owner says which skills its body has, and the host resolves with
     * exactly those. Absent everywhere else, so nothing local changes.
     */
    iqSkills?: string[];
    /**
     * Skills the player switched off for this Pokémon (its roster entry's
     * `iqSkillsOff`, owner 2026-12-10): still learned, but no effect while
     * named here. Read only with `iq` + `iqGroup`; an explicit `iqSkills`
     * list above already leaves them out (`combatSheetOf` builds it from
     * the owner's active skills). Absent = every learned skill on.
     */
    iqSkillsOff?: string[];
    types: TypeName[];
    /** The species' first ability (the one a single-ability line names). */
    ability?: string;
    /**
     * The species' second ability, when it has one. Explorers of Sky gives a
     * Pokémon BOTH, active at once (`eosAbilities`), so every rule asks
     * `activeAbilities` (ability-engine.ts) rather than reading `ability`
     * alone. Absent for a one-ability species and for a Mega forme.
     */
    secondAbility?: string;
    statStages: PMDStatStages;
    /** PMD travel speed: 0.5=half, 1=normal, 2=double, 3=triple, 4=quad */
    travelSpeed: number;
    /**
     * The timed speed changes still running on this body, one counter each
     * (EoS). `travelSpeed` stays the value everything reads. These two
     * fields only say how to work it out again when a counter ends. Absent
     * when nothing timed is running. Written only through `travel-speed.ts`.
     */
    travelSpeedChanges?: TravelSpeedChange[];
    /**
     * The level with every timed change taken away: the permanent sources
     * (Time Tripper, Unburden, a shopkeeper). Set while `travelSpeedChanges`
     * is non-empty, absent otherwise.
     */
    travelSpeedBase?: number;
    /** Mid two-turn move (Solar Beam, Dig…): fires automatically next turn. */
    charging?: { moveName: string; direction: Direction8 };
    /**
     * Damage memory this floor (`noteDamageTaken`, the one writer): the most
     * recent hit by move category (Comeuppance's payback), and Bide's running
     * store while the body is biding (`bide`). It crosses the wire on the
     * combat sheet, which is how a floor host resolving a teammate's Bide
     * release knows what that body stored.
     */
    lastDamageTaken?: { physical?: number; special?: number; bide?: number };
    /**
     * The hits this body has taken on this floor (`noteDamageTaken`, the one
     * writer): every landed hit that took HP, a flat one (Fling, a payback)
     * included, and nothing else (no recoil, weather, poison or trap). Rage
     * Fist's power (`hits-taken`, doc 83 §3.2) reads it: the main series'
     * "during the battle" read as the floor, by §4.2's conversion. Absent
     * before the first hit. The stairs clear it (`statsAfterRebuild`), as
     * does a new spar game; a leader switch keeps it. It crosses the wire on
     * the combat sheet, so a floor host resolving a teammate's Rage Fist
     * knows how hard that body has been hit.
     */
    hitsTaken?: number;
    /**
     * The flat bonuses from vitamins and held items that are already IN
     * `atk` / `def` / `spAtk` / `spDef`, kept apart as a record. The damage
     * calc does not read them (it reads the four stats themselves, since
     * 2026-12-07); a floor host reads them to rebuild a teammate's body at a
     * lower level (`applyCombatSheet`'s cap) without losing what was drunk
     * and held.
     */
    combatBonuses?: Partial<Record<'atk' | 'def' | 'spAtk' | 'spDef', number>>;
    /**
     * The permanent boosts that count on this body, already IN its stats:
     * the saved ones it was built with and what it ate since
     * (`raisePermanently`, the one writer). What a vitamin or a Life Seed
     * reads to know whether it would still do something. Absent when none.
     */
    permanentBoosts?: PermanentBoosts;
    /**
     * Max HP this body would have past the most a Pokémon has
     * (`moveMaxHp`, its one writer): a Complete Zygarde's, mostly, which
     * comes off again with the forme (doc 114 §3.3). Absent when none.
     */
    maxHpCut?: number;
    /**
     * What the bag's exclusive items give this body now (doc 88 §3, EX-1b),
     * already IN the stats it names (`atk`…`spDef` and `combatBonuses`,
     * `maxHp`). Written only by `applyExclusiveGrant`, which applies the bag
     * hook's answer as a difference from this record: applying twice is a
     * no-op, and an item leaving the bag comes off exactly. It sits on the
     * stats it changed, so a carry that copies them (the stairs, a leader
     * switch, `reformStats`) copies it too, and a body rebuilt from its
     * species has neither. Absent when the bag gives nothing.
     *
     * `mechanics` (EX-1c) names the items, by registry id, whose effect is an
     * ability mechanic (`exclusive-mechanics.ts`: a type absorbed, a status,
     * a critical hit or a stat drop refused, Pressure's extra PP, and since
     * EX-1d evasion or a second strike in a weather), and the `ppSaver` items
     * (EX-1d), and EX-6a's kinds (weather chip and Clear status immunity,
     * screens pierced, damage dealt or taken scaled, a physical counter),
     * and EX-3a's (a type's moves stopped, status immunity or a held speed
     * level in a weather), and EX-6b's statuses laid on an attacker
     * (`exclusiveCounterStatuses`), and EX-4c's better Treasure Box chance
     * (`exclusiveBoxDropScalar`), and EX-6e's PP, floor-entry, water and
     * eating kinds (`exclusiveItemOfKind`, `exclusiveAmountOfKind`), and
     * EX-6f's combat-path kinds (those two and `exclusiveExplosionGuard`),
     * and EX-6g's Exp., Poké and type kinds.
     * Nothing in the stats moves for those; `mechanicsOf` in
     * `ability-engine.ts` reads them off here, after the body's abilities,
     * `iqPpSaver` reads PP Saver (`exclusivePpSaver`), EX-6a's readers
     * theirs (`exclusive-mechanics.ts`), and `StatusEngine.syncHeldSpeed`
     * the speed (`exclusiveWeatherSpeeds`).
     */
    exclusiveGrant?: Partial<Record<'atk' | 'spAtk' | 'def' | 'spDef' | 'maxHp', number>> & {
        mechanics?: readonly string[];
    };
    /**
     * The strength its floor gave this foe (`applyFoeStrength`), already IN the
     * stats above. It sits on them so that a change of forme scales the new
     * forme's share as it did the old one's (`reformStats`), and so that its
     * defeat pays by it. Absent on every body but a Pit floor's own.
     */
    strength?: FoeStrength;
    /** Terrain rules derived from types/ability (terrain-traversal.ts);
     *  lazily backfilled for stats resumed from older snapshots. */
    traversal?: TerrainTraversal;
    /**
     * Practice Swinger IQ transient: the atk/spAtk stage boost granted on a
     * miss, and how many end-turn ticks remain before it is undone. Owner-local
     * (feeds only the holder's own damage), so it never crosses the wire.
     */
    practiceSwinger?: { atk: number; spAtk: number; turns: number };
    /** Wary Fighter IQ: set on a miss so the AI backs off on its next turn. */
    waryRetreat?: boolean;
    /**
     * Moves shut by a Seal Trap (doc 30 §1.2) or by a bag item of a body it
     * hit (doc 88 §8 EX-6b), both through `seal-move.ts`. A set by contract,
     * an array by type: stats cross the MP wire and survive a quicksave, and a `Set`
     * serialises to `{}`. Cleared with the rest of the floor state on the
     * stairs. `canEntityUseMove` is the one gate that reads it.
     */
    sealedMoves?: string[];
    /**
     * Grudge (doc 30 §1.2, the Grudge Trap): the holder's death takes the
     * move that killed it with it — the KO'ing move is drained to 0 PP.
     *
     * A plain flag on `stats` rather than a `StatusType`, for the same two
     * reasons `sealedMoves` is: stats already cross the MP wire and survive
     * a quicksave, so the spite replicates and resumes with no schema to
     * teach, and it is cleared with the rest of the floor state on the
     * stairs. It is also not an affliction anything can act on — nothing
     * cures it, no AI scores against it, and it does nothing at all until
     * the holder falls — so a `STATUS_META` row would buy a HUD badge for a
     * state with no turn counter and no counterplay.
     */
    grudge?: boolean;
    /**
     * Emergency Exit / Wimp Out (#6486, part 7): set once the ability has
     * fired on this floor (`abilityPinchWarp`), so it fires only the first
     * time a hit takes the holder to half its HP. On stats rather than the
     * body because a leader switch rebuilds every body on the same floor and
     * keeps their stats (`statsAfterRebuild` with a `board`); the stairs
     * clear it with the rest of the floor state.
     */
    pinchWarped?: boolean;
    /**
     * Ball Fetch (#6486, part 13): set once the holder has brought a missed
     * throw back on this floor (`abilityFetchesMissedThrow`), so it does so
     * once a floor. On stats for `pinchWarped`'s reason: a leader switch
     * keeps it, and the stairs clear it.
     */
    ballFetched?: boolean;
    /**
     * Berry Booster IQ (doc 112): set once a berry has raised the holder's
     * stats on this floor, so a second one does not. Kept and cleared with
     * the stat stages it raised.
     */
    berryBoosted?: boolean;
    /**
     * Ability swaps (#6486, part 17): the one ability this body holds in
     * place of both of its own (`ability`, `secondAbility`) for the rest of
     * the floor, which Mummy, Lingering Aroma, Wandering Spirit, Receiver
     * or Trace gave it. `activeAbilities` reads it, so every ability rule
     * and the damage context do too, and Gastro Acid still switches it off.
     * Set only through the engine's `changeAbilities`. On stats for
     * `pinchWarped`'s reason: a leader switch keeps it, and the stairs clear
     * it (`statsAfterRebuild`). It reaches the party on the combat sheet
     * (`CombatSheet.abilityOverride`) and in presence (`ab`).
     */
    abilityOverride?: string;
    /**
     * AI Brooch (doc 88 §8 EX-6g): the one type a hit turned this body into,
     * already IN `types`, and the types it had before (`own`), which come back
     * when the item leaves the bag or the floor ends. Written only by
     * `shiftBodyType`. On stats for `pinchWarped`'s reason: a leader switch
     * keeps it, and the stairs clear it (`statsAfterRebuild`). `to` reaches
     * the party on the combat sheet (`CombatSheet.typeShift`) and in presence
     * (`ty`), and the damage calc through `retypedContext` (`live-types.ts`,
     * which also says how it meets a Soak: the latest change wins).
     */
    typeShift?: { readonly to: ExclusiveType; readonly own: readonly TypeName[] };
    /**
     * Commander (#6486, part 21): set once a Commander holder near this
     * Dondozo has raised its stats on this floor (`abilityCommandedPartner`),
     * so it does so once a floor. On stats for `pinchWarped`'s reason: a
     * leader switch keeps it, and the stairs clear it.
     */
    commanded?: boolean;
    /**
     * Disguise / Ice Face (#6486, part 19): the holder's shield took a hit
     * on this floor (`abilityShieldsHit`), so the next hit lands. On stats
     * for `pinchWarped`'s reason; the stairs clear it, and so does Ice
     * Face's hail (`abilityShieldRestores`).
     */
    shieldBroken?: boolean;
    /**
     * Gulp Missile (#6486, part 19): the forme species of what the holder
     * caught with Surf or Dive ('Cramorant-Gulping' or 'Cramorant-Gorging'),
     * spat at the next Pokémon that damages it (`reactToHit`). The
     * stairs clear it.
     */
    gulpMissile?: string;
    /**
     * Illusion (#6486, part 19): who this body appears as
     * (`illusion.ts`): the species it is drawn as, and the name the log
     * calls it by. Cleared when a hit takes HP off it (`dropIllusion`).
     */
    illusion?: IllusionGuise;
    /**
     * The guard chain (EoS, doc 83 §3.14): how many guards in a row this
     * body has put up, each lowering the next one's odds (BALANCE.protect*,
     * `CombatResolver.rollProtectGuard`). `lastTurn` is the
     * engine turn the last ATTEMPT happened on, so walking away for a couple
     * of turns resets the streak rather than the guard staying cheap forever.
     * Plain data by contract — stats cross the MP wire and survive a save.
     */
    protectGuard?: { streak: number; lastTurn: number };
    /**
     * Chain-disable guard (doc 83 §5.1): the states this body cannot be given
     * again until it starts a turn of its own, set when a sleep or a
     * paralysis comes off it (`RECOVERY_GUARDS` in status-engine.ts) and
     * cleared by `StatusEngine.canAct`. So a body that wakes always gets a
     * turn before anything can put it back to sleep. Plain data by contract,
     * like `protectGuard`.
     */
    statusRecovery?: StatusType[];
    /**
     * The last move this entity actually CAST (the regular attack is not a
     * move and never lands here). Encore reads it at application time — a
     * target that hasn't cast anything yet can't be locked into repeating
     * anything, which is the mainline `failencore` rule. Plain data by
     * contract, like everything else on stats.
     */
    lastMoveUsed?: string;
    /**
     * The moves this body has cast on this floor, by name, each once
     * (`noteMoveUsed`, the one writer): what Last Resort and, by its first
     * entry, Gorilla Tactics ask for (doc 83
     * §3.18, the main series' "each other move has been used"). Kept as
     * `hitsTaken` is: the stairs clear it (`statsAfterRebuild`), as does a new
     * spar game, a leader switch keeps it, and the combat sheet carries it to
     * the floor host. Absent before the first cast.
     */
    movesUsed?: string[];
    /**
     * The last move this entity cast FAILED: it missed every target, or did
     * nothing (`move-outcome.ts` says exactly what counts). Stomping Tantrum
     * hits harder while it is set (`BALANCE.stompingTantrumFailedScalar`).
     * The regular attack and a charge turn leave it as it was. Absent when
     * the last move worked. Plain data like the rest of stats; on a shared
     * floor the owner's sheet carries it to the host and the strike's `self`
     * carries the new value back.
     */
    lastMoveFailed?: boolean;
    /**
     * Stockpile's stocks (0–3), spent whole by Spit Up. Plain data like the
     * rest of stats; on a shared floor the owner's sheet carries it to the
     * host and the strike's `self` carries the spent count back.
     */
    stockpile?: number;
    /**
     * The engine turn a raid boss last cleared a boosted foe's stages with
     * Haze's effect (`EnemyAI.raidStageReset`), for its cooldown
     * (`BALANCE.raidBossResetCooldownTurns`). Only a raid boss writes it.
     * Plain data like the rest of stats, so it survives a quicksave.
     */
    stageResetTurn?: number;
    /**
     * A wild Pokémon that runs from the team instead of fighting it: while it
     * sees a foe it steps away, over tiles that foe could stand on too
     * (`EnemyAI.decide`). It fights when it has no step to take, and out of
     * sight it behaves as any wild Pokémon. It never leaves the floor. Read
     * on an enemy only. On stats for `pinchWarped`'s reason: a leader switch
     * rebuilds every foe and keeps its stats (`captureEnemyCarry`). Absent
     * on every ordinary foe.
     */
    runsFromFoes?: boolean;
}

/**
 * Who an Illusion holder appears as (#6486, part 19): the `species` it is
 * drawn as, and the `name` the log calls it by (a teammate's nickname, or
 * the species). Plain data: it rides the stats.
 */
export interface IllusionGuise {
    species: string;
    name: string;
}

export interface DungeonEntity {
    readonly id: string;
    readonly speciesName: string;
    /**
     * What the player named this Pokémon (`PmdRosterEntry.nickname`), on
     * this client's own leader and party only; never on a foe or a peer's
     * marker, and never sent over the wire. Words only: the log (`who`) and
     * the HUD (`entityName`) read it, and nothing in combat does, so it can
     * never change an outcome. `speciesName` stays the identity.
     */
    nickname?: string;
    /**
     * A partner off the player's own roster, set where the scene fields it.
     * Its EXP total is the save's, so the HUD can draw it. Absent on an
     * escort's client and a story guest, which are allies too but whose EXP
     * nobody keeps. Words and pictures only: nothing in combat reads it.
     */
    isRosterMember?: boolean;
    readonly pokemonId: string;
    position: GridPosition;
    direction: Direction8;
    stats: EntityStats;
    moves: string[];
    /**
     * The team's move ranks this body fights with (doc 87 §3, §4), by move
     * dex id (`moveRankKey`): 2 to 5. A move that is absent is rank 1, and
     * so is every move of a body with no record, which is every body but a
     * roster Pokémon on the player's team (a wild body, a boss, a story
     * guest, an escort, a Colosseum fighter, a dojo spar's seat). Read only
     * through `body-move-ranks.ts`, which also holds a called move and any
     * body off the player's team at rank 1, whatever this says.
     */
    moveRanks?: Readonly<Record<string, number>>;
    isPlayer: boolean;
    isAlly: boolean;
    /** Boss-floor entities take the bossDamageScalar instead of the mob scalar. */
    isBoss?: boolean;
    /**
     * A boss that Perish Song reaches (owner 2026-12-07: bosses resist it by
     * default). Set only from its `BossDef.hearsPerishSong` when the boss
     * floor builds the body, which every client of a party does from the
     * same dungeon data, so every copy refuses or admits the song alike.
     * Read only through `statusRefused`; meaningless without `isBoss`.
     */
    hearsPerishSong?: boolean;
    /**
     * A boss fighting with the attacks its registry row names
     * (`BossDef.attackKit`): the AI may pick them whatever their power. Set
     * by the boss floor on every client from the same dungeon data; absent
     * on every other body, which the enemy and boss power caps bind.
     */
    ignoresPowerCap?: boolean;
    /**
     * A boss body's own factor on `BALANCE.bossDamageScalar`
     * (`bossAttackKitDamageScale`: Deoxys's Attack Forme is eased). Set by
     * the boss floor on every client from the same dungeon data; absent or 1
     * on every other body.
     */
    bossDamageScale?: number;
    /**
     * Entity ids this body never attacks (doc 68 §2.4: Nib never targets
     * the Partner). The AI's target search walks past them and refuses any
     * move that would catch one (`EnemyAI.findTarget`, `wouldHitOwnSide`).
     * Set by the boss floor on a story crew member; absent on everything
     * else, which therefore decides exactly as before.
     */
    spares?: ReadonlySet<string>;
    /**
     * Weekly raid boss — harder scalar, wider BP cap, an enrage phase, and a
     * Haze-effect reset of a heavily boosted foe (`EnemyAI.raidStageReset`).
     */
    isRaidBoss?: boolean;
    /** Wears the shiny coat (BALANCE.shiny* rolls); recruits keep it. */
    isShiny?: boolean;
    /**
     * What its roster entry draws beyond species, coat and forme (the form
     * it arrived as, its look, a Spinda's spots), for the HUD's faces.
     * Pictures only: nothing in combat reads it, and it is never sent.
     */
    looks?: PortraitLooks;
    /** The floor's coat draw that made it shiny (`EnemyEntity.coatDraw`), which names it on this run. */
    coatDraw?: number;
    /**
     * A wild Spinda's spot seed (doc 94 §7, `wildSpotSeed`), off the floor's
     * seed and its id; a recruit keeps it as its roster `spotSeed`. Absent
     * for every other body, and for a Spinda on a floor with no seed (stock
     * spots). An ally's spots come from its roster entry (`spriteVariantFor`).
     */
    spotSeed?: number;
    /**
     * Mega forme suffix ('Mega' | 'Mega-X' | 'Mega-Y') when the holder is
     * mega-evolved via a held stone (2026-07-16). Drives the sprite variant
     * and the HUD badge; stats/types/ability already reflect the mega.
     */
    megaForme?: string;
    /**
     * The dex species of the forme this body fights in when a move switched
     * it (`battle-formes.ts`: Relic Song takes Meloetta to
     * 'Meloetta-Pirouette'), or its ability did (Schooling takes Wishiwashi
     * to 'Wishiwashi-School'), absent for the base forme. Stats, types and
     * ability already reflect it (`reformStats`); `speciesName` stays the
     * identity, as with `megaForme`. Set only through the engine's
     * `changeForme`, on a party-side body.
     */
    formeSpecies?: string;
    /**
     * A Colosseum fighter of a bout sealed under rules 1 or 2
     * (`colosseum-rules.ts`): its moves keep the types they had then, and the
     * 1 damage of a move the calculator had no data for or whose condition
     * was not met (`moveFailsOn`), so the bout replays to the blow. Set by the Colosseum sim and nothing else.
     */
    oldMoveTypes?: true;
    /**
     * MP: a sprite-less grid marker mirroring a remote teammate (doc 10 §2).
     * Targetable by enemy AI, but its real damage/faints resolve on the
     * owning client — the engine must never award it XP, process its turn,
     * or remove it on local hp<=0.
     */
    isRemotePeer?: boolean;
    /**
     * MP: the mirrored teammate is mid-step on their own screen (presence
     * `mv`). A moving body is SOLID — the leader waits on it the way it
     * waits on an enemy, instead of swapping with it: swapping a walker is
     * the host yanking them to a tile they never chose, which is the
     * "teleporting to the nearest available" of the 2026-09-22 owner
     * report. A standing teammate still swaps (the PMD rule).
     */
    midStep?: boolean;
    /** Active status conditions; lazily initialized by the StatusEngine. */
    statuses?: EntityStatus[];
    /** Held item id (doc 06 §3.5) — stat/immunity/recruit hooks read this. */
    heldItem?: string | null;
    /**
     * The held item is STUCK (Sticky Trap, doc 30 §1.4): it cannot be taken
     * back, swapped, given away, shaken loose by a Trip Trap, or sold — the
     * Cleanse Orb is the only way off. The item still WORKS while stuck;
     * being glued to a Pokémon is not the same as being unusable in a bag,
     * which is the EoS rule and the reason this is a separate flag rather
     * than a second `sticky` on the bag slot it came from.
     *
     * Absent means clean, and it is never written as `false` on an entity
     * that holds nothing — the same convention `InventoryItem.sticky` uses,
     * so "does this need a cleanse?" is one truthiness test everywhere.
     * Enemies never carry it (doc 30 §1.4: their held items are out of
     * scope); the flag lives on the type because allies are `EnemyEntity`s.
     */
    heldItemSticky?: boolean;
    /**
     * Cud Chew (#6486): the berry this body ate, waiting to work again, and
     * how many of its own turn ends are left until it does, the current one
     * included. Booked and spent by `ItemUseHandler` (`chewCud`, ticked by
     * the turn engine beside the status tick); absent when nothing waits.
     * Owner-local, like the statuses it ticks beside: never on the wire.
     */
    cudChew?: { itemKey: string; turnsLeft: number };
    /**
     * Neutralizing Gas: the cloud of the floor this body stands on, which
     * names the bodies there that hold the ability (`held-abilities.ts`).
     * The turn engine owns one per floor and hands it to every body on the
     * floor (`TurnEngine.settleNeutralizingGas`), so the state is the
     * floor's, never a module's. `activeAbilities` reads it. Absent on a
     * body no engine has settled: nothing is suppressed. Every screen works
     * it out from the bodies it sees: never on the wire.
     */
    neutralizingGas?: NeutralizingGasCloud;
    /**
     * Stands where it is and takes no turn (doc 30 §1.3): the Kecleon
     * shopkeeper minding his carpet. Still solid (the grid holds it), but
     * nobody's target (`RangeResolver`). A theft makes the brothers hostile,
     * and the flag comes off the moment it does.
     */
    isPassive?: boolean;
    /**
     * The shopkeeper's own tile (doc 30 §1.3): the ring tile he stood on when
     * the shop opened. A walk past him trades places (owner 2026-10-05), and
     * on his next turn of nobody doing so he steps back toward it
     * (`TurnEngine.shopkeeperReturnStep`). Unset on a copy built from the
     * host's roster, where the nearest ring tile stands in.
     */
    shopPost?: GridPosition;
    /**
     * It guards the tile it stands on (a Pit mini boss by the stairs, doc 103
     * §2.1): with nobody in sight and nobody to remember it waits, where any
     * other wild Pokémon wanders. It still fights and chases as they do.
     */
    holdsPost?: boolean;
    /**
     * Decoy (Substitute / PMD's Decoy Maker, doc 30 §1.1): a bait body on
     * the caster's side that foes aggro onto instead of the real target.
     * It stands on the grid and it can be hit, and that is ALL it is — it
     * takes no turn, holds no PP, grants no XP, is never recruited and never
     * counts as a party member. `EntityGrid` keeps it out of getAllAllies /
     * getAllEnemies for exactly that reason, so the ~20 loops that mean "the
     * living party" or "the enemies left on the floor" need no decoy branch.
     */
    isDecoy?: boolean;
    /**
     * Blinker (#6643): this AI-driven body's last turn was the swing at
     * whatever stopped its straight walk, so its next walk sets off in a
     * new random direction (`EnemyAI.blinkeredTurn`). Owner-local AI
     * memory, like `lastKnownPlayerPos`: never on the wire.
     */
    blinkerSwung?: boolean;

    waitForAction(engine: TurnEngineContext, movementOnly?: boolean): Promise<EntityAction>;
    executeAction(action: EntityAction, engine: TurnEngineContext): Promise<void>;
    /**
     * Stand on `pos` at once, grid position and sprite together: a warp, a
     * placement, a drift resync. A body that draws something has one, and
     * `TurnEngine.relocateEntity` calls it. Without it a warped foe's sprite
     * stayed on the tile it left while the grid had it somewhere else, the
     * "invisible enemy" of the 2026-12-05 and 2026-12-06 player reports.
     * A body with nothing to draw (a teammate's mirror) leaves it out.
     */
    warpTo?(pos: GridPosition, direction?: Direction8): void;
    /** `pace` (here and on the flash): how fast it plays, 1 when absent (`partner-pace.ts`). */
    playFaint?(pace?: number): Promise<void>;
    /**
     * The leader's turn on the spot as it goes down (`faint-spin.ts`). Its
     * body stays up, so it has no `playFaint`; nothing waits for this.
     */
    playFaintSpin?(): void;
    playDamageFlash?(pace?: number): Promise<void>;
    /** Play the "Double" speed-up animation if available. */
    playSpeedUpAnim?(): Promise<void>;
    /** Time in ms from attack animation start to the hitFrame (moment of impact). */
    getAttackHitDelayMs?(): number;
    /** Length in ms of the attack animation now playing, start to end. */
    getAttackAnimMs?(): number;
    /**
     * Return the entity to its idle animation (e.g. after movement/attack
     * phase ends). A walking body finishes its walk cycle first, and while
     * `holdWhile` answers true (the party walks on) it keeps walking.
     */
    returnToIdle?(holdWhile?: () => boolean): void;
    /** Refresh the row of status badges shown above the sprite. */
    updateStatusIndicator?(statuses: EntityStatus[]): void;
    /**
     * Pop one rising arrow per stat stage that just moved (doc 30 §3.1).
     * Keyed like `stats.statStages` plus `'speed'` for the travel level, and
     * valued with the APPLIED delta — a stage that clamped contributes
     * nothing, so a "won't go lower!" never draws an arrow.
     */
    showStatStageChange?(changes: Record<string, number>): void;
    /**
     * What the persistent stat-stage arrows read: a held reading while an
     * area move's hit on this body has not landed yet (doc 07 §3.5), null
     * to read the live `stats` again.
     */
    showStatStages?(reading: ShownStatStages | null): void;
    destroy(): void;
}

/** The part of a body's stats its persistent stat-stage arrows read. */
export type ShownStatStages = Pick<EntityStats, 'statStages' | 'travelSpeed'>;

/** The EventBus events combat resolution raises: a hit, a faint, the blast flash. */
type CombatEventKey =
    | typeof AppEvents.ENTITY_DAMAGED
    | typeof AppEvents.ENTITY_DEFEATED
    | typeof AppEvents.SCREEN_FLASH;

/** One of them, with its payload — what `captureCombatEvent` receives. */
export type CombatEvent = {
    [K in CombatEventKey]: { event: K; payload: EventMap[K] };
}[CombatEventKey];

/**
 * What an ability's hit changes on the floor (`hitSetsField`: Sand Spit,
 * Seed Sower): a sky, by the store's token, or a terrain.
 */
export type AbilityField = { weather: 'sandstorm' } | { terrain: PMDTerrain };

export interface TurnEngineContext {
    /**
     * Host-resolved party strike (doc 55 §4.3): when set, `CombatResolver`
     * hands every event it would have emitted on the EventBus to this hook
     * INSTEAD, so a teammate's resolution draws nothing on the host's screen
     * at resolve time — its numbers, flashes and faints travel in the outcome
     * event and play on the timeline every screen shares. Solo never sets it.
     */
    captureCombatEvent?(combatEvent: CombatEvent): void;
    /**
     * Destiny Bond dealt `damage` to a linked `body`, whose HP is already
     * down by it (0 or below when the share felled it). The strike may never
     * have hit that body, so no `CombatResult` names it: a host resolving a
     * teammate's strike sends it on as a hit of its own
     * (`resolvePartyStrike`), and the Colosseum logs it (`ColosseumSim`).
     * Nobody else sets it. The foe a Vital Throw's attacker is thrown into
     * comes through here too, for the same reason.
     */
    noteBondShare?(body: DungeonEntity, damage: number): void;
    /**
     * The Colosseum (doc 64 §3.2): two AI sides that fight as equals. Set,
     * the resolver treats BOTH sides as team members for the damage calc
     * (no non-team divisor), skips the enemy tuning layer, and the AI drops
     * ally standing orders and fog-scaled sight for `BALANCE.colosseum.sight`.
     * Pair it with a `getDungeonLevel` past the BP-cap table, which lifts the
     * enemy BP cap. Absent on every dungeon path, so no shipped number moves.
     */
    neutralSides?: boolean;
    /**
     * How a wild Pokémon picks its move. Absent or `'eos-draw'`: Explorers of
     * Sky's draw over its moves and the regular attack (`EnemyAI.eosMoveDraw`,
     * owner 2026-12-09). `'tuned'`: the picker bosses keep (base power × type,
     * status moves as shares, the first ranged move that reaches). No floor
     * sets it. A harness that measures the TEAM against a fixed foe AI does
     * (the partner fight sim, whose before-and-after table was measured on
     * the tuned picker), and so do the specs of that picker's scoring rows.
     */
    enemyMovePicker?: 'eos-draw' | 'tuned';
    getEntityAt(pos: GridPosition): DungeonEntity | undefined;
    canMoveTo(entity: DungeonEntity, pos: GridPosition): boolean;
    isWalkable(pos: GridPosition): boolean;
    /** Per-entity walkability (type-based terrain: water/lava/ghost-walls).
     *  Fall back to isWalkable when absent. */
    isWalkableFor?(entity: DungeonEntity, pos: GridPosition): boolean;
    /**
     * Would this entity's step onto `pos` break the wall there (Absolute
     * Mover)? Movement only: sight and attack reach never read it. Absent →
     * nobody breaks walls.
     */
    breaksInto?(entity: DungeonEntity, pos: GridPosition): boolean;
    /**
     * A request client stands here. `canMoveTo` refuses the tile, since no
     * step may end on it; a party ally's pathing steps past it
     * (`EnemyAI.stepPastClient`). Absent → nobody does.
     */
    isMissionClientAt?(pos: GridPosition): boolean;
    /**
     * A trap record sits on this tile, Wonder Tile included: whether a step
     * here gets a trap check. Partner pathing reads `hasTrapHazardAt`.
     */
    hasTrapAt?(pos: GridPosition): boolean;
    /**
     * A HAZARD sits on this tile: a trap record whose row is not a boon tile
     * (`trapIsHazard`, so a Wonder Tile answers false), hidden or revealed.
     * What Trap Avoider keeps off, what a trailing partner will not step onto
     * and what a coasting sprite will not lean toward. A context without it
     * falls back to `hasTrapAt`.
     */
    hasTrapHazardAt?(pos: GridPosition): boolean;
    /**
     * A hazard the team can SEE sits on this tile (its trap record is
     * `revealed`, and `trapIsHazard`: never a Wonder Tile). Partners route
     * around these by default, Trap Avoider or not; a partner whose only way
     * to the leader crosses one still takes it as a last resort
     * (`EnemyAI.decide`). Hidden hazards stay `hasTrapHazardAt`'s alone.
     */
    hasRevealedTrapAt?(pos: GridPosition): boolean;
    /** This tile is lava (for the Lava Evader IQ ally-pathing skill). */
    isLavaAt?(pos: GridPosition): boolean;
    /** MP: replicate an ITEM-inflicted enemy status (sleep seed, orbs) —
     *  without this a non-host's thrown seed slept the enemy on their
     *  screen only while the host's authoritative AI kept attacking. Also
     *  the type a wild Pokémon's own move spent (Double Shock, doc 98). */
    reportEnemyItemEffect?(enemyId: string, statuses: string[]): void;
    /**
     * MP: replicate stat changes an ABILITY put on an enemy that was not
     * the strike's target (Cotton Down's reach, #6486 part 8): the target's
     * own ride the hit's result.
     */
    reportEnemyBoosts?(enemyId: string, boosts: Record<string, number>): void;
    /**
     * Moxie and its kin (#6486, part 9): `knocker`'s strike knocked
     * `defeated` out, so its knockout abilities raise its stats
     * (`TurnEngine.creditKnockout`). The faint handler calls it for our own
     * strikes; `resolvePartyStrike` for a party member's mirror.
     */
    creditKnockout?(knocker: DungeonEntity, defeated: DungeonEntity): void;
    /**
     * Supreme Overlord (#6486, part 9): how many bodies on `entity`'s side
     * have fainted on this floor (`TurnEngine.faintedTeammates`). Absent in
     * a context with no floor (the Colosseum's pit): 0.
     */
    faintedTeammates?(entity: DungeonEntity): number;
    /**
     * Stakeout (#6486, part 14): did `entity` arrive where it stands this
     * turn (as the floor began, turning up partway through, or warped:
     * `TurnEngine.arrivedThisTurn`)? Absent in a context with no floor: no.
     */
    arrivedThisTurn?(entity: DungeonEntity): boolean;
    /**
     * Core Enforcer (doc 83 §3.11): `entity` has used a move or the regular
     * attack this turn. The resolver tells it at the top of every strike it
     * resolves (`resolveStrike`); the turn engine keeps the record until
     * the round's world phase (`TurnEngine.actedThisTurn`). Absent in a
     * context with no turn: nothing is recorded.
     */
    noteActed?(entity: DungeonEntity): void;
    /**
     * Core Enforcer (doc 83 §3.11): has `entity` already used a move or the
     * regular attack this turn (`noteActed`)? A step or an item is not a
     * move. Absent in a context with no turn: no, so the move lays nothing.
     */
    hasActedThisTurn?(entity: DungeonEntity): boolean;
    /**
     * Alluring Voice and Burning Jealousy (doc 83 §3.11, #7114): did one of
     * `entity`'s stats rise this turn (`TurnEngine.statsRoseThisTurn`, kept
     * by `noteStatsRose`)? Absent in a context with no turns: no.
     */
    statsRoseThisTurn?(entity: DungeonEntity): boolean;
    /**
     * A stage or travel-speed raise just landed on `entity`
     * (`noteStageRaises` in `stats-rose.ts`, the one caller). No draws.
     */
    noteStatsRose?(entity: DungeonEntity): void;
    /** MP: true on a non-host client (enemy state is host-authoritative). */
    isMpPuppet?(): boolean;
    /**
     * MP: true on a party floor, on the floor host's game as on the others
     * (`isMpPuppet` is the non-host half). Opportunist (#6486, part 12)
     * reads it: a raise worked out on one game reaches the others as a
     * number, which a holder there never sees. Absent: a solo floor.
     */
    partyFloor?(): boolean;
    /**
     * Shell Trap (doc 83 §3.15): can a trap laid here be sprung, with its
     * holder striking out of its own turn (`springTrap`)? True only on the
     * dungeon engine of a solo floor (`TurnEngine.trapsSpring`). Absent or
     * false: a party floor, whose wire has no out-of-turn strike, and the
     * Colosseum, so the move is the plain strike on its own turn there.
     */
    trapsSpring?(): boolean;
    /**
     * Shell Trap (doc 83 §3.15): a physical hit sprang `holder`'s striking
     * reactive `state` (`CombatResolver.reflectDamage`). The engine spends
     * the state and has the holder use the move that laid it once the
     * strike that sprang it has resolved (`TurnEngine.answerTraps`).
     */
    springTrap?(holder: DungeonEntity, state: StatusType): void;
    /**
     * `attacker` just hurt `sleeper`, which may use a move of its own on it
     * once the strike has resolved, if it is still asleep then (Snore, doc 83
     * §3.18, `TurnEngine.answerTraps`). Absent where nothing can strike out
     * of its turn.
     */
    answerAsleep?(sleeper: DungeonEntity, attacker: DungeonEntity): void;
    /**
     * A mission objective staged on THIS floor is still unfinished, so its
     * exit staircase asks before leaving (owner 2026-10-05).
     */
    floorMissionPending?(): boolean;
    /** An ARMED (unsprung) Monster House tile — House Avoider routes around it. */
    isArmedMonsterHouseAt?(pos: GridPosition): boolean;
    /** Run the full defeat pipeline (XP, Aftermath, faint, removal, recruit).
     *  Lets thrown-item kills end combat exactly like a move kill. */
    defeatEntity?(defeated: DungeonEntity, killer?: DungeonEntity): Promise<void>;
    getTurnNumber(): number;
    getPhase(): TurnPhase;
    /**
     * Log one line: a `dungeon.log.*` key plus its params, or a prebuilt
     * `LogLine`. Never a finished sentence — see `log-line.ts`.
     */
    addMessage(key: string | LogLine, params?: LogParams): void;
    /**
     * Party floors (doc 100 §4.8): the line that says why the leader may not
     * take what lies on `at`, or null when they may. Only another player's
     * goods past the daily limit are ever refused. Absent solo.
     */
    floorItemRefusal?(at: GridPosition): LogLine | null;
    /**
     * Does this floor keep `itemKey`, lying on `at`, for the leader, so an
     * ally with Item Gatherer walks over it (`ally-pickup.ts`)?
     */
    allyLeavesFloorItem?(at: GridPosition, itemKey: string): boolean;
    /**
     * An area move resolves its targets one at a time (doc 07 §3.5). Called
     * just before target `index` (0-based, the strike's order) is announced
     * and hit, so a caller can tag the log lines and events that follow as
     * that hit's. Never changes combat or RNG.
     */
    beginTargetHit?(index: number, target: DungeonEntity): void;
    /**
     * After target `index` is resolved, before the next one: what that hit
     * did is settled. The Colosseum holds its Focus Sash here, so a body the
     * hit would have knocked out stands at 1 HP for the next hit. A floor
     * host marks where that target's log lines end (`HitLogEnds`, doc 55
     * §4.2), so every other screen prints them when the hit lands.
     */
    endTargetHit?(index: number, target: DungeonEntity, result: CombatResult): void;
    /**
     * How much later than a first target's the hit resolving now shows
     * (doc 07 §3.5): `aoeHitStaggerMs(index)` while the engine plays an
     * area move's later target, 0 or absent otherwise. The resolver adds it
     * to every `ENTITY_DAMAGED.visualDelayMs` it raises. Presentation only.
     */
    hitStaggerMs?(): number;
    /**
     * How fast the strike resolving now plays (`partner-pace.ts`); 1 or
     * absent is the usual speed. The resolver divides a projectile's flight
     * by it in `ENTITY_DAMAGED.visualDelayMs`. Presentation only.
     */
    hitPace?(): number;
    /**
     * Pop the arrows for a stage change the resolver just applied to
     * `target` (`DungeonEntity.showStatStageChange`). The engine holds an
     * area move's later target's until its hit lands (doc 07 §3.5); absent,
     * the resolver draws them on the body at once. Presentation only.
     */
    showStatStageChange?(target: DungeonEntity, changes: Record<string, number>): void;
    /** Observe a hit BEFORE changing HP; never changes combat or RNG. */
    recordFatalDamage?(target: DungeonEntity, hit: DamageSource): void;
    removeEntity(entity: DungeonEntity): void;
    canEntityUseMove?(entityId: string, moveName: string): boolean;
    getWeather?(): string | null;
    /**
     * The floor conditions standing on this floor (dungeon moves 2/2:
     * Mud Sport, Gravity, the rooms, the terrains), beside the weather.
     * Absent or empty is a floor without them.
     */
    getFloorConditions?(): readonly FloorConditionType[];
    getEntitiesById?(id: string): DungeonEntity | undefined;
    /** Whether the player is holding the run button (B key) */
    isRunning?(): boolean;
    /**
     * How long THIS round's grid step should take, in ms — what the leader
     * has left of his own step, or one orthogonal tile when he is not
     * stepping. Followers size their walk tween from it so the party lands
     * together instead of darting ahead and waiting (see grid-walk.ts).
     */
    stepDurationMs?(): number;
    /**
     * The step the leader is walking right now — how long he has been in it
     * and how long it takes in all — or null when he is not stepping. A
     * follower's walk is entered at that point and lasts that long, so the
     * party lands in one frame (`followerWalkPlan`, grid-walk.ts).
     */
    leaderStep?(): LeaderStep | null;
    /**
     * The leader's landing frame, when it was drawn past his tile because
     * the held direction carries on: how much of the frame that was, and the
     * tile he landed on. A partner landing with him draws the same.
     */
    leaderOvershoot?(): { carryMs: number; tile: GridPosition } | null;
    /**
     * The tile the leader walked off this round, or null when he did not
     * walk (or on a co-op floor, where partners move on the shared world
     * round and not in his). A partner with nothing to fight steps onto it
     * (`EnemyAI.trailLeader`).
     */
    leaderVacatedTile?(): GridPosition | null;
    /**
     * Has the leader taken a step since the partners last had their turn?
     * Unlike `leaderVacatedTile` it answers on a co-op floor too, where a
     * null tile says nothing about whether he walked. A partner shoots at a
     * foe outside its engagement set only while this is false
     * (`EnemyAI.standingShot`); a context without it never says he stood.
     */
    leaderWalked?(): boolean;
    /**
     * The tiles the leader walked off on this floor, oldest first, the last
     * one the tile he most recently left: the route a partner that lost him
     * walks back along (`EnemyAI.leashStep`). At most
     * `BALANCE.allyLeaderRouteTiles` long, and contiguous (each tile one
     * step from the next): a warp or a knockback starts it over.
     */
    leaderRoute?(): readonly GridPosition[];
    /**
     * The teammate a shared mission escort follows on a co-op floor, in
     * place of the leader (`getEntitiesById('player')`). Only the floor
     * host answers it, and only for an `escort-` body in round mode while a
     * teammate's mirror stands on the floor: it is the host's own leader or
     * a peer's mirror (`EscortFollowTargets`). Undefined everywhere else,
     * so a solo partner or escort follows the leader exactly as before.
     */
    followTargetFor?(entity: DungeonEntity): DungeonEntity | undefined;
    /** Get the room index for a tile (0xFF = hallway, other = room id) */
    getRoomIndex?(pos: GridPosition): number;
    /** Current dungeon level (DL) — drives the enemy AI base-power cap. */
    getDungeonLevel?(): number;
    /** The dungeon this floor belongs to (registry id) — Hidden Power's type and power. */
    getDungeonId?(): string | undefined;
    /**
     * This ally's standing order from the ground-menu Party page (doc 30
     * §1.5). Per-ally, so it takes the entity id; absent (or undefined for
     * an unknown id) means DEFAULT_ALLY_TACTIC.
     */
    getAllyTactic?(entityId: string): AllyTactic | undefined;
    /**
     * Did the player switch this move OFF for this ally's AI
     * (`ally-move-switch.ts`)? Already folded into `canEntityUseMove`; the
     * AI asks it directly only to turn "every move is off" into the regular
     * attack. False for the leader, an enemy, a peer mirror and an escort.
     */
    isMoveSwitchedOff?(entityId: string, moveName: string): boolean;
    /** Dev-only: record a per-hit damage trace for the tuning overlay. */
    addDamageTrace?(trace: DamageTrace): void;
    /**
     * Apply a status condition through the StatusEngine (immunities, messages).
     * `source` is whoever inflicted it — the seeder, the binder, the charmer.
     * The G4b states that remember their author are the only ones that read
     * it, but it is threaded from every call site rather than a second hook,
     * so a new "who did this" state never needs a new plumbing pass.
     */
    applyStatusToEntity?(
        target: DungeonEntity,
        status: StatusType,
        source?: DungeonEntity,
        data?: EntityStatus['data'],
        options?: ApplyStatusOptions,
    ): boolean;
    /**
     * Take every AFFLICTION off `target` (`StatusEngine.cureAfflictions`):
     * the team cures of dungeon moves 1/2. Returns what came off; its lines
     * go to `addMessage` (the engine's log when absent).
     */
    cureAfflictions?(target: DungeonEntity, addMessage?: AddMessage): StatusType[];
    /** Take one named status off `target` (a replicated cure), `quiet` without its line. True if it was there. */
    cureStatusOnEntity?(target: DungeonEntity, status: StatusType, quiet?: boolean): boolean;
    /**
     * Belly Drum's price (move-support `BELLY_DRUM_MOVE`): set `entity`'s
     * Belly to `keep`. `'paid'` when it had more than that, `'short'` when it
     * did not (the drum fails), `'none'` for a body that carries no Belly —
     * only the team does — which pays in HP instead.
     */
    payBelly?(entity: DungeonEntity, keep: number): 'paid' | 'short' | 'none';
    /**
     * Stand a decoy up next to `owner` (Substitute / Decoy Maker). Returns
     * the decoy, or null when there is no free adjacent tile — the caller
     * prints the failure, so the engine never has to know the move's wording.
     */
    spawnDecoy?(owner: DungeonEntity): DungeonEntity | null;
    /** All living hostile entities (orb room effects). */
    getAllEnemies?(): DungeonEntity[];
    /**
     * Everyone still standing on the floor, both sides, leader included —
     * the bodies of the `floor` RANGE, which `RangeResolver.findTargetsInRange`
     * reads here because the floor is not a tile list. It needs both sides
     * because who counts as "the foes on the floor" (Perish Song) or "the
     * team on the floor" (Moonlight) depends on who cast it.
     *
     * Decoys and remote-peer mirrors are out: a decoy is not a combatant
     * (see `EntityGrid.getAllEnemies`), and a peer's leader is its own
     * client's to tick (doc 10 §2).
     */
    getAllCombatants?(): DungeonEntity[];
    /** Living local allies, remote-peer mirrors excluded (team orb effects). */
    getAllAllies?(): DungeonEntity[];
    /**
     * Everyone standing on the floor, both sides, a party member's mirror
     * included and decoys out: what the team abilities read to find the
     * teammates near a holder (`teammatesNear`: Healer, the three veils,
     * Victory Star, Hospitality). Unlike `getAllCombatants` it keeps the
     * mirrors, because a peer's Sweet Veil guards the host's leader, and
     * reading its ability writes nothing to it.
     */
    getFloorBodies?(): DungeonEntity[];
    /**
     * Toxic Debris (#6486, part 11): lay a seen `trapType` on `at`. True when
     * it was laid; false on a party floor (a laid trap has no party wire
     * field) or a tile that cannot take a trap.
     */
    layAbilityTrap?(at: GridPosition, trapType: string): boolean;
    /**
     * Magician and Pickpocket (#6486, part 13): move `loser`'s held item
     * into `taker`'s empty hands by `ability`, printing the line. True when
     * it moved; false where `abilityTheftRefusal` refuses (a party
     * member's body, a puppet's game, full hands, a stuck item, Sticky
     * Hold).
     */
    takeItemByAbility?(taker: DungeonEntity, loser: DungeonEntity, ability: string): boolean;
    /**
     * Thief, Covet, Knock Off, Bug Bite, Pluck (`MoveMechanicFields.heldItem`):
     * the one door for a move that reaches for its target's item, printing
     * its line. True when the item left the target, or will on its owner's
     * game (a teammate player's Knocked Off item). Absent where no item can
     * move (the Colosseum's pit).
     */
    moveHeldItem?(effect: MoveHeldItemEffect, user: DungeonEntity, target: DungeonEntity): boolean;
    /**
     * Ability swaps (#6486, part 17): give each body in `changes` its new
     * ability for the rest of the floor (`EntityStats.abilityOverride`).
     * All of them or none: true when every body is one this game may
     * change (living, no decoy, not a body whose ability belongs to its
     * species or form; a foe only on the floor's authority; a teammate
     * player's mirror only when it is `resolving`, the mirror whose own
     * strike the floor host is resolving, which reports it in `self`).
     * Prints nothing: the caller says which ability did it.
     */
    changeAbilities?(changes: readonly { body: DungeonEntity; ability: string }[], resolving?: DungeonEntity): boolean;
    /**
     * Sand Spit and Seed Sower (#6486, part 16): `holder`'s `ability` starts
     * `field`'s sky or lays its terrain, printing the lines. True when the
     * floor changed; false when it already had it, when this game does not
     * own the sky (a party guest), or for a terrain on a party floor.
     */
    setFieldByAbility?(holder: DungeonEntity, field: AbilityField, ability: string): boolean;
    /**
     * Ball Fetch (#6486, part 13): `thrower`'s `itemKey` reached no body and
     * would come down at `at`; an empty-handed holder on the thrower's team
     * that this game owns takes it into its hands instead, once a floor.
     * True when one did (it printed the line), and the item is no longer
     * the floor's.
     */
    fetchMissedThrow?(itemKey: string, thrower: DungeonEntity, at: GridPosition): boolean;
    /**
     * Where an item `dropper` let go of inside the wall at `from` comes
     * down: the nearest free floor tile the leader can walk to
     * (`wall-drop.ts`). Null when nothing on the floor can hold it.
     */
    wallDropTile?(from: GridPosition, dropper: DungeonEntity): GridPosition | null;
    /**
     * The team LEADER. Deliberately separate from `getAllAllies`, which
     * excludes them: anything that asks "who else is on my side of the floor"
     * (Plus/Minus's pairing, Damp's presence check) means the whole party,
     * leader included, and would otherwise be subtly asymmetric — the leader
     * would see the ally and never the other way round.
     */
    getTeamLeader?(): DungeonEntity | undefined;
    /**
     * Pressure: charge `entity` `amount` further PP of `moveName`, beyond the
     * one its cast already cost. The PP tracker lives on the turn engine and
     * the resolver has never owned it; a hook keeps it that way. Spending
     * past empty is a no-op, not a negative.
     */
    spendExtraPp?(entity: DungeonEntity, moveName: string, amount: number): void;
    /**
     * `body` lost HP to damage: its `ppOnDamage` bag item may give one of its
     * moves a PP back (doc 88 §8 EX-6f). Does nothing, and draws nothing, for
     * a body without the item, one that fell, or one whose PP this client does
     * not keep.
     */
    restorePpFromDamage?(body: DungeonEntity): void;
    /**
     * Trump Card: the PP `entity` has left of `moveName` as a fraction of
     * its max, read after this use paid. Undefined when nothing tracks that
     * body's PP, which the damage rule reports as missing context.
     */
    movePpFraction?(entity: DungeonEntity, moveName: string): number | undefined;
    /**
     * Break the breakable wall at `at` through the engine's one break path
     * (`TurnEngine.breakWallAt`, which ends in `onWallBroken`, so a party
     * floor shares it as the `breakWall` intent). True when it broke; false,
     * touching nothing, for open ground, an unbreakable, impassable or border
     * wall, or where no break hook is wired (the Colosseum, a headless run).
     * Rock Smash and the Tunnel Wand call it (`wall-dig.ts`).
     */
    breakWallAt?(at: GridPosition, breaker: DungeonEntity, options?: WallBreakOptions): boolean;
    /**
     * An explosion's blast (doc 83 §3.16): destroy the ground items in the
     * square of `radius` around `center`, a shop's priced stock and a
     * find-item mission's item excepted, through the floor's one
     * consumed-item path (`FLOOR_ITEMS_CONSUMED`, claimed in a party). The
     * count destroyed; absent where the floor has no items (the Colosseum).
     */
    destroyFloorItemsAround?(center: GridPosition, radius: number): number;
    /** Teleport an entity to a random walkable tile (warp seeds/orbs/traps). */
    warpEntity?(entity: DungeonEntity): boolean;
    /**
     * Move an entity onto one chosen tile — Beat Up's summons and a Fling's
     * landing. The same anchors as `warpEntity` hold (Ingrain, Suction
     * Cups), and the same announcement keeps a puppet's copy on the tile.
     * `quiet` skips the warp columns, for a body that visibly flew there.
     */
    placeEntity?(entity: DungeonEntity, pos: GridPosition, opts?: { quiet?: boolean }): boolean;
    /**
     * The tiles a team member may be thrown or summoned onto: those it can
     * walk to the stairs from (`cutOffFromStairs`), so nobody is left on an
     * island. Undefined for a foe, which lands anywhere it can stand.
     */
    footingFor?(entity: DungeonEntity): ((pos: GridPosition) => boolean) | undefined;
    /**
     * Volt Switch: `user` and `mate`, two bodies on one side, trade tiles.
     * The resolver has already judged that they may (neighbours, alive,
     * neither anchored); the engine says whether the trade can be made here.
     * A player's tile on a shared floor is the floor host's to order, so
     * there the trade is recorded for the strike's outcome rather than made.
     */
    swapTeammates?(user: DungeonEntity, mate: DungeonEntity): boolean;
    /**
     * A move switched `body`'s forme (Relic Song, `formeAfterMove`): the
     * engine re-forms its stats, types and ability into `formeSpecies`
     * (`reformStats`), records it on `formeSpecies`, logs it and tells the
     * scene, which redraws the sprite. True when the body changed. Only a
     * party-side body changes; the engine refuses an enemy and a teammate
     * player's mirror. Absent (the Colosseum, a headless run): no change.
     * An ability's forme comes through here too (#6486, part 18: Stance
     * Change before a use); `quiet` prints no line (Hunger Switch's flip).
     */
    changeForme?(body: DungeonEntity, formeSpecies: string, quiet?: boolean): boolean;
    /**
     * Illusion (#6486, part 19): `body` took a hit that cost it HP, so its
     * guise (`EntityStats.illusion`) is gone: the engine clears it and the
     * scene redraws the body as itself. The resolver prints the line.
     * Absent (the Colosseum, a headless run): the guise is cleared in place.
     */
    dropIllusion?(body: DungeonEntity): void;
    /**
     * Confusion on a throw: the direction a confused thrower's item really
     * flies, or null for a straight throw. Rolled by the THROWER's engine
     * before the flight is worked out, so a co-op floor host is sent the
     * direction it flew and never rolls it again. Absent = never confused.
     */
    confusedThrowDirection?(entity: DungeonEntity): Direction8 | null;
    /** Consume a Reviver Seed to cancel a player-side faint (doc 06 §3.4). */
    tryReviverIntercept?(target: DungeonEntity): boolean;
    /**
     * Mercy rule (doc 01, BALANCE.minPlayerHpAfterFullHit): consume the
     * once-per-floor endure. True = the leader survives this lethal hit.
     */
    tryMercyEndure?(): boolean;
    /**
     * Keep-4 flow (doc 03 §5): ask which move to forget for `newMove`.
     * Resolves with the forgotten move's name, or null to skip learning.
     */
    promptMoveReplace?(entity: DungeonEntity, newMove: string): Promise<string | null>;
    /**
     * Learn the level-up moves of every level from `oldLevel + 1` to
     * `newLevel`, keep-4 prompt included (`move-learn.ts`). The XP path
     * and a level-raising item (Joy Seed, Golden Seed) share it, so a level
     * learns the same moves however it was gained.
     */
    learnLevelUpMoves?(entity: DungeonEntity, oldLevel: number, newLevel: number): Promise<void>;
    /**
     * A TM taught `entity` a move and the disc is spent (doc 03 §5). The
     * scene writes the new moveset to the roster at once, as the relearner
     * does, rather than at the next checkpoint (`persistLeader`).
     */
    moveTaught?(entity: DungeonEntity): void;
    /**
     * The player's side ate a Dough Seed (#6643): arm the run's extra Poké
     * piles for the next floor. False when it does nothing here (an Aegis
     * Cave) or nothing listens, and the item says so.
     */
    eatDoughSeed?(): boolean;
    /**
     * A TM is about to teach `entity` `move`, the body's own side already
     * settled and the disc not yet spent. A run copy (the Pit) asks the
     * roster member it copies here, so the move outlasts the run: false =
     * the player kept that member's own moves, and nothing is taught or
     * spent. Absent, or a body that is no copy: true.
     */
    stageRosterTeach?(entity: DungeonEntity, move: string): Promise<boolean>;
    /** Notify the StatusEngine an entity took a hit (wake rolls, thaw, petrify break). */
    notifyEntityDamaged?(target: DungeonEntity, moveType?: string): void;
    /**
     * True in modes where nothing may gain experience — the Marowak Dojo
     * (dojo-config), whose entrants are discarded level-capped copies. It
     * has to be asked HERE and not only at the kill site, because XP also
     * arrives from held items (Joy Ribbon) that never touch awardExperience.
     */
    isXpDisabled?(): boolean;
}

/** One resolved hit, before/after the enemy tuning layer (doc 01 tuning workflow). */
export interface DamageTrace {
    attacker: string;
    target: string;
    moveName: string;
    /** Raw @smogon/calc roll before the tuning layer. */
    rawDamage: number;
    /** Damage actually applied after scalar/ranged penalty (equals raw for player hits). */
    tunedDamage: number;
    targetHpAfter: number;
    targetMaxHp: number;
    turn: number;
}

/** Why a status shuts one move slot (`MoveSlotSnapshot.lockedBy`). */
export type MoveLockReason =
    | 'taunt'
    | 'terrified'
    | 'torment'
    | 'disable'
    | 'encore'
    | 'healBlock'
    /** Blood Moon, Gigaton Hammer: used last, and that use did not fail (doc 83 §3.8). */
    | 'repeatLockout'
    /** Gorilla Tactics: not the first move it used on this floor. */
    | 'firstMoveOnly'
    /** Throat Chop: a move the dex flags as sound (doc 83 §3.11). */
    | 'throatChop';

export interface MoveSlotSnapshot {
    name: string;
    currentPp: number;
    maxPp: number;
    /**
     * Move data says this one hits every non-user in range, teammates
     * included (Surf, Explosion — doc 07 §3.5). Drives the menu warning.
     */
    hitsAllies?: boolean;
    /**
     * Living teammates standing in that blast RIGHT NOW, from the leader's
     * current tile and facing. Computed engine-side (it needs the grid and
     * room flood-fill) so the UI can just confirm before casting.
     */
    alliesInBlast?: number;
    /** Shut by a Seal Trap — the menu greys it out, the engine refuses it. */
    sealed?: boolean;
    /**
     * Shut by a status on the leader, and which one: Taunt and Terrified
     * judge the move's category, Torment the move last used, Disable one
     * named move, Heal Block a heal move, and Encore every move but the one
     * it locked. Not a status: Blood Moon and Gigaton Hammer shut themselves
     * the turn after a use that did not fail (`repeatLockout`), and Gorilla
     * Tactics shuts every move but the first one used (`firstMoveOnly`). The menus
     * gray the slot and say this reason in words; the engine refuses the
     * same casts (`TurnEngine.moveLockReason`), so the player learns it
     * before casting, not from the log after.
     */
    lockedBy?: MoveLockReason;
    /**
     * Move linking (doc 30 §1.6): this slot chains into the NEXT one, so
     * casting it spends both on one turn. Player-only today — the engine
     * carries link flags for the leader, and nobody else has a menu to
     * arrange them in.
     *
     * Published on the snapshot so every chooser can draw the chain without
     * reaching into the engine: the ground menu's bracket, and the move
     * wheel's (#471 owns the wheel's rendering — this is the state it reads).
     */
    linkedToNext?: boolean;
    /**
     * The team's rank points for this move (doc 87 §7, MR-6): banked and
     * earned this run, off the run's ledger, so the move lists draw its rank
     * chip and exp bar live. Set on the leader's and a roster partner's
     * slots only, the bodies that carry the team's ranks; absent on a story
     * guest's, an escort's and a foe's, and on every slot when the run keeps
     * no ledger (a dojo bout, a spar), where no row shows a rank.
     */
    rankPoints?: number;
}

export interface DungeonEntitySnapshot {
    id: string;
    speciesName: string;
    /** The player's own name for it (`DungeonEntity.nickname`); the HUD reads `entityName`. */
    nickname?: string;
    /** An ally off the player's own roster (`DungeonEntity.isRosterMember`): the HUD rings its EXP. */
    isRosterMember?: boolean;
    pokemonId: string;
    position: GridPosition;
    direction: Direction8;
    stats: EntityStats;
    moves: string[];
    moveSlots?: MoveSlotSnapshot[];
    isPlayer: boolean;
    isAlly: boolean;
    isShiny?: boolean;
    /** What its face shows beyond that (`DungeonEntity.looks`). */
    looks?: PortraitLooks;
    /** Mega forme suffix when mega-evolved (HUD badge). */
    megaForme?: string;
    /**
     * The forme a move switched the body into (`DungeonEntity.formeSpecies`,
     * Relic Song's 'Meloetta-Pirouette'), absent for its base forme. The
     * HUD's faces are drawn in it (`currentFormeSpecies`).
     */
    formeSpecies?: string;
    statuses?: EntityStatus[];
    heldItem?: string | null;
    /** The floor's Neutralizing Gas (`DungeonEntity.neutralizingGas`), for a team body: its moves keep their own type under one. */
    neutralizingGas?: NeutralizingGasCloud;
    /** The held item is stuck (doc 30 §1.4) — the menus mark it and refuse. */
    heldItemSticky?: boolean;
    /**
     * What this body's ability shows on its own player's minimap
     * (`abilityMapReveals`, Frisk), absent for none. Worked out here and not
     * by the minimap, because only the live body knows whether a
     * Neutralizing Gas has its abilities off.
     */
    mapReveals?: readonly MinimapReveal[];
}

