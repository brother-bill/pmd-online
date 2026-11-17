import type { DamageSource } from './defeat-report';
import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import type { TypeName } from '@pkmn/data';
import type { PMDStatStages } from '../../../../shared/lib/pokemon-data';
import type { TerrainTraversal } from './terrain-traversal';
import type { AllyTactic } from './ally-tactics';
import type { LogLine, LogParams } from '../../../../shared/lib/log-line/log-line';
import type { AppEvents, EventMap } from '../../../../shared/events/event-types';
import type { CombatResult } from './combat-resolver';

export interface GridPosition {
    x: number;
    y: number;
}

/**
 * The status conditions the engine models (design doc 07 §1, doc 30 §1.1).
 *
 * The first block is the AFFLICTION half — things done TO an entity. The
 * second is the DEFENSIVE half (G4a): states an entity puts on ITSELF, which
 * is why `STATUS_META[...].beneficial` exists — "is this Pokémon statused?"
 * means the afflictions only, and asking it of the whole array would make a
 * Reflect read as a debuff to the AI and the HUD. The third is the UTILITY
 * half (G4b): afflictions again, but ones that need to remember WHO did them
 * (or WHAT was locked), which is what `EntityStatus.data` carries. The fourth
 * (G4c) is the four the DEX could already describe — their volatiles were
 * mapped by nothing, so `move-support.ts` hid their moves; see `mapDexStatus`
 * for why that switch stays a whitelist now that they are in it.
 *
 * The fifth (G4d) is the EXOTIC half of doc 30 §1.1's "not in StatusType"
 * list: states with no dex volatile to whitelist, so each needed its own
 * producer as well as its own state. Three ride a dex volatile after all
 * (`nightmare`, `foresight`, `magnetrise` — they were simply unmapped), one
 * is a move the resolver branches by name (Rest → `napping`), and the rest
 * are produced by ITEMS and ABILITIES this ticket wired: a Blinker Seed, an
 * Invisify Orb, Grimy Food, Run Away and Stench. Two of doc 30's ten are
 * still absent on purpose — see `UNMODELLED_STATUSES` in the wiki for which
 * and why.
 *
 * The sixth is the three G4d's audit of the shipped move descriptions named
 * and left unbuilt: Whiffer, Sleepless and Embargo. Each has a MOVE for a
 * producer — Embargo off its dex volatile, the other two off
 * `MOVE_INFLICTED_STATUSES` in move-support.ts, because Smokescreen's dex
 * entry is a stat drop, Uproar's is an attack and Worry Seed's is an
 * ability swap, and none of those is what Explorers of Sky does.
 */
export type StatusType =
    | 'sleep'
    | 'poison'
    | 'badPoison'
    | 'burn'
    | 'paralysis'
    | 'freeze'
    | 'confusion'
    | 'yawn'
    | 'cringe'
    | 'recharging'
    | 'petrified'
    /**
     * Held in place (Bind, Wrap, Sand Tomb, Spider Web, Arena Trap …): cannot
     * WALK. Attacks, moves, items and throws all still work (EoS).
     */
    | 'immobilized'
    /** Protect family: no damage and no move-inflicted status, 1-2 turns. */
    | 'protect'
    /** Physical damage taken is halved. */
    | 'reflect'
    /** Special damage taken is halved. */
    | 'lightScreen'
    /** No NEW major status may be applied. */
    | 'safeguard'
    /** Foes cannot lower the holder's stat stages. */
    | 'mist'
    /** Leech Seed: HP bleeds to the seeder while it stays close (`sourceId`). */
    | 'leechSeed'
    /** Ghost Curse: a timed bleed the caster paid its own HP to lay. */
    | 'curse'
    /** Taunt: damaging moves only — every status move is refused. */
    | 'taunt'
    /** Encore: forced to repeat `data.moveName` until it expires. */
    | 'encore'
    /** Infatuation: an opposite-gender foe skips half its turns (`sourceId`). */
    | 'infatuation'
    /** Ingrain: rooted to the tile — cannot walk or be warped, regains HP. */
    | 'ingrain'
    /** Perish Song: a countdown every hearer shares; at zero, it faints. */
    | 'perishSong'
    /** Torment: whatever the holder last cast is refused — never twice running. */
    | 'torment'
    /** Disable: one named move (`data.moveName`) sealed for a few turns. */
    | 'disable'
    /** Napping (Rest): asleep, and wakes whole — full HP, nothing wrong. */
    | 'napping'
    /** Nightmare: asleep and bleeding; it does not wake until the dream ends. */
    | 'nightmare'
    /** Blinker: sees one tile around itself, and no map at all. */
    | 'blinker'
    /** Terrified: too frightened to attack — status moves only. */
    | 'terrified'
    /** Muzzled: cannot eat. Belly keeps falling; the bag's food is no answer. */
    | 'muzzled'
    /** Exposed: a Ghost that has been seen — no more walking through walls. */
    | 'exposed'
    /** Invisible: enemies cannot pick this one as a target. */
    | 'invisible'
    /** Magnet Rise: levitating — Ground-type moves pass underneath. */
    | 'magnetRise'
    /** Whiffer (Smokescreen): the holder's moves and swings mostly miss. */
    | 'whiffer'
    /** Sleepless (Uproar, Worry Seed): cannot fall asleep or grow drowsy. */
    | 'sleepless'
    /** Embargo: cannot use or throw items. Held items keep working. */
    | 'embargo'
    /** Counter (EoS): a physical move's damage goes back at its user. */
    | 'counter'
    /** Mirror Coat (EoS): an adjacent foe's special move comes back at it. */
    | 'mirrorCoat'
    /** Metal Burst (EoS): half of any adjacent hit goes back at the attacker. */
    | 'metalBurst';

/**
 * One timed travel-speed change (`EntityStats.travelSpeedChanges`). Plain
 * JSON, like `EntityStatus`, because stats survive a quicksave.
 */
export interface TravelSpeedChange {
    /** Signed steps on the level ladder 0.5 / 1 / 2 / 3 / 4 (−1 = one slower). */
    stages: number;
    /** The holder's world ticks left before this change wears off. */
    turnsLeft: number;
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
    };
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
    | 'useMove';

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
     * MP world tick (doc 10 §3): an engine-injected wait that runs the
     * enemy/world phases for a completed round — never mirrored as an
     * intent and never counted as the player's own action.
     */
    synthetic?: boolean;
    /**
     * Confusion (doc 07 §1) rewrote this action's direction. Carried so the
     * resolver knows the swing is a flailing one: a confused attack ignores
     * the move's own side filter and hits whoever is standing there,
     * teammates included.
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
     * The swing was committed without its animation (`SwingGate` 'defer'):
     * the floor host rolls where it goes, and the leader plays it when the
     * outcome arrives (doc 55 §4.4).
     */
    deferredSwing?: boolean;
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
    types: TypeName[];
    ability?: string;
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
    /** Flat combat-stat bonuses from vitamins + held bands. The damage calc
     *  rebuilds base stats from species+level, so raw entity.stats
     *  mutations are invisible to it — these tracked amounts are threaded
     *  into the calc explicitly (pmd-damage raw-stat channel). */
    combatBonuses?: Partial<Record<'atk' | 'def' | 'spAtk' | 'spDef', number>>;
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
     * Moves a Seal Trap has shut (doc 30 §1.2) — a set by contract, an array
     * by type: stats cross the MP wire and survive a quicksave, and a `Set`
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
     * Protect-family consecutive-use decay (EoS): the first use always works,
     * each immediate repeat is halved (BALANCE.protect*). `lastTurn` is the
     * engine turn the last ATTEMPT happened on, so walking away for a couple
     * of turns resets the streak rather than the guard staying cheap forever.
     * Plain data by contract — stats cross the MP wire and survive a save.
     */
    protectGuard?: { streak: number; lastTurn: number };
    /**
     * The last move this entity actually CAST (the regular attack is not a
     * move and never lands here). Encore reads it at application time — a
     * target that hasn't cast anything yet can't be locked into repeating
     * anything, which is the mainline `failencore` rule. Plain data by
     * contract, like everything else on stats.
     */
    lastMoveUsed?: string;
    /**
     * Stockpile's stocks (0–3), spent whole by Spit Up. Plain data like the
     * rest of stats; on a shared floor the owner's sheet carries it to the
     * host and the strike's `self` carries the spent count back.
     */
    stockpile?: number;
}

export interface DungeonEntity {
    readonly id: string;
    readonly speciesName: string;
    readonly pokemonId: string;
    position: GridPosition;
    direction: Direction8;
    stats: EntityStats;
    moves: string[];
    isPlayer: boolean;
    isAlly: boolean;
    /** Boss-floor entities take the bossDamageScalar instead of the mob scalar. */
    isBoss?: boolean;
    /** Weekly raid boss — harder scalar, wider BP cap, and an enrage phase. */
    isRaidBoss?: boolean;
    /** Wears the shiny coat (BALANCE.shiny* rolls); recruits keep it. */
    isShiny?: boolean;
    /**
     * Mega forme suffix ('Mega' | 'Mega-X' | 'Mega-Y') when the holder is
     * mega-evolved via a held stone (2026-07-16). Drives the sprite variant
     * and the HUD badge; stats/types/ability already reflect the mega.
     */
    megaForme?: string;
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
     * Stands where it is and takes no turn (doc 30 §1.3): the Kecleon
     * shopkeeper minding his carpet. Still solid (the grid holds it), still
     * targetable by the player, but ignored by AI until provoked. Hitting
     * one is what makes the brothers hostile, and the
     * flag comes off the moment it does.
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
     * Decoy (Substitute / PMD's Decoy Maker, doc 30 §1.1): a bait body on
     * the caster's side that foes aggro onto instead of the real target.
     * It stands on the grid and it can be hit, and that is ALL it is — it
     * takes no turn, holds no PP, grants no XP, is never recruited and never
     * counts as a party member. `EntityGrid` keeps it out of getAllAllies /
     * getAllEnemies for exactly that reason, so the ~20 loops that mean "the
     * living party" or "the enemies left on the floor" need no decoy branch.
     */
    isDecoy?: boolean;

    waitForAction(engine: TurnEngineContext, movementOnly?: boolean): Promise<EntityAction>;
    executeAction(action: EntityAction, engine: TurnEngineContext): Promise<void>;
    playFaint?(): Promise<void>;
    playDamageFlash?(): Promise<void>;
    /** Play the "Double" speed-up animation if available. */
    playSpeedUpAnim?(): Promise<void>;
    /** Time in ms from attack animation start to the hitFrame (moment of impact). */
    getAttackHitDelayMs?(): number;
    /** Length in ms of the attack animation now playing, start to end. */
    getAttackAnimMs?(): number;
    /** Return the entity to its idle animation (e.g. after movement/attack phase ends). */
    returnToIdle?(): void;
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
     * The Colosseum (doc 64 §3.2): two AI sides that fight as equals. Set,
     * the resolver treats BOTH sides as team members for the damage calc
     * (no non-team divisor), skips the enemy tuning layer, and the AI drops
     * ally standing orders and fog-scaled sight for `BALANCE.colosseum.sight`.
     * Pair it with a `getDungeonLevel` past the BP-cap table, which lifts the
     * enemy BP cap. Absent on every dungeon path, so no shipped number moves.
     */
    neutralSides?: boolean;
    getEntityAt(pos: GridPosition): DungeonEntity | undefined;
    canMoveTo(entity: DungeonEntity, pos: GridPosition): boolean;
    isWalkable(pos: GridPosition): boolean;
    /** Per-entity walkability (type-based terrain: water/lava/ghost-walls).
     *  Fall back to isWalkable when absent. */
    isWalkableFor?(entity: DungeonEntity, pos: GridPosition): boolean;
    /** A trap sits on this tile (for the Trap Avoider IQ ally-pathing skill). */
    hasTrapAt?(pos: GridPosition): boolean;
    /** This tile is lava (for the Lava Evader IQ ally-pathing skill). */
    isLavaAt?(pos: GridPosition): boolean;
    /** MP: replicate an ITEM-inflicted enemy status (sleep seed, orbs) —
     *  without this a non-host's thrown seed slept the enemy on their
     *  screen only while the host's authoritative AI kept attacking. */
    reportEnemyItemEffect?(enemyId: string, statuses: string[]): void;
    /** MP: true on a non-host client (enemy state is host-authoritative). */
    isMpPuppet?(): boolean;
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
    ): boolean;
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
     * the `floor` RANGE, which `RangeResolver` deliberately cannot answer
     * (it enumerates tiles, and the floor is not a tile list). Perish Song
     * is the one move that needs it, and it needs both sides because who
     * counts as "the enemies on the floor" depends on who sang.
     *
     * Decoys and remote-peer mirrors are out: a decoy is not a combatant
     * (see `EntityGrid.getAllEnemies`), and a peer's leader is its own
     * client's to tick (doc 10 §2).
     */
    getAllCombatants?(): DungeonEntity[];
    /** Living local allies, remote-peer mirrors excluded (team orb effects). */
    getAllAllies?(): DungeonEntity[];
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
     * Trump Card: the PP `entity` has left of `moveName` as a fraction of
     * its max, read after this use paid. Undefined when nothing tracks that
     * body's PP, which the damage rule reports as missing context.
     */
    movePpFraction?(entity: DungeonEntity, moveName: string): number | undefined;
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
}

export interface DungeonEntitySnapshot {
    id: string;
    speciesName: string;
    pokemonId: string;
    position: GridPosition;
    direction: Direction8;
    stats: EntityStats;
    moves: string[];
    moveSlots?: MoveSlotSnapshot[];
    isPlayer: boolean;
    isAlly: boolean;
    isShiny?: boolean;
    /** Mega forme suffix when mega-evolved (HUD badge). */
    megaForme?: string;
    statuses?: EntityStatus[];
    heldItem?: string | null;
    /** The held item is stuck (doc 30 §1.4) — the menus mark it and refuse. */
    heldItemSticky?: boolean;
}

/**
 * A logged line, as the store keeps it: the i18n key and its params (doc 30
 * §1.7), never a finished sentence. Translation happens in the HUD at render
 * time — see `log-line.ts` for why.
 */
export interface TurnMessage extends LogLine {
    turn: number;
}
