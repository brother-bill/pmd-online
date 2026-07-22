import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import type { TypeName } from '@pkmn/data';
import type { PMDStatStages } from '../../pokemon-data';
import type { TerrainTraversal } from './terrain-traversal';

export interface GridPosition {
    x: number;
    y: number;
}

/** The 10 launch status conditions (design doc 07 §1). */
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
    /** Arena Trap / Shadow Tag / Magnet Pull: briefly can't act (doc 16). */
    | 'immobilized';

export interface EntityStatus {
    type: StatusType;
    /** Turns until natural expiry; -1 = until cured / floor end. */
    turnsLeft: number;
    /** Per-status scratch data (e.g. damage-tick cadence counter). */
    data?: { tickCounter?: number };
}

export type TurnPhase = 'player' | 'ally' | 'enemy' | 'world' | 'idle';

export type EntityActionType =
    | 'move'
    | 'attack'
    | 'useItem'
    | 'throwItem'
    | 'giveItem'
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
    /** giveItem: entity id of the receiving party member ('player' or ally id). */
    targetId?: string;
    /**
     * MP world tick (doc 10 §3): an engine-injected wait that runs the
     * enemy/world phases for a completed round — never mirrored as an
     * intent and never counted as the player's own action.
     */
    synthetic?: boolean;
}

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
    /** IQ points (doc 16), plumbed from the roster for IQ-skill effects. */
    iq?: number;
    /** Resolved IQ group ('A'..'J') — gates which IQ skills are active. */
    iqGroup?: string;
    types: TypeName[];
    ability?: string;
    statStages: PMDStatStages;
    /** PMD travel speed: 0.5=half, 1=normal, 2=double, 3=triple, 4=quad */
    travelSpeed: number;
    /** Mid two-turn move (Solar Beam, Dig…): fires automatically next turn. */
    charging?: { moveName: string; direction: Direction8 };
    /** Most recent damage received this floor, by move category — the
     *  Counter / Mirror Coat payback memory. */
    lastDamageTaken?: { physical?: number; special?: number };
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
    /** Active status conditions; lazily initialized by the StatusEngine. */
    statuses?: EntityStatus[];
    /** Held item id (doc 06 §3.5) — stat/immunity/recruit hooks read this. */
    heldItem?: string | null;

    waitForAction(engine: TurnEngineContext, movementOnly?: boolean): Promise<EntityAction>;
    executeAction(action: EntityAction, engine: TurnEngineContext): Promise<void>;
    playFaint?(): Promise<void>;
    playDamageFlash?(): Promise<void>;
    /** Play the "Double" speed-up animation if available. */
    playSpeedUpAnim?(): Promise<void>;
    /** Time in ms from attack animation start to the hitFrame (moment of impact). */
    getAttackHitDelayMs?(): number;
    /** Return the entity to its idle animation (e.g. after movement/attack phase ends). */
    returnToIdle?(): void;
    /** Refresh the floating status glyph shown above the sprite. */
    updateStatusIndicator?(statuses: EntityStatus[]): void;
    destroy(): void;
}

export interface TurnEngineContext {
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
    /** An ARMED (unsprung) Monster House tile — House Avoider routes around it. */
    isArmedMonsterHouseAt?(pos: GridPosition): boolean;
    /** Run the full defeat pipeline (XP, Aftermath, faint, removal, recruit).
     *  Lets thrown-item kills end combat exactly like a move kill. */
    defeatEntity?(defeated: DungeonEntity, killer?: DungeonEntity): Promise<void>;
    getTurnNumber(): number;
    getPhase(): TurnPhase;
    addMessage(msg: string): void;
    removeEntity(entity: DungeonEntity): void;
    canEntityUseMove?(entityId: string, moveName: string): boolean;
    getWeather?(): string | null;
    getEntitiesById?(id: string): DungeonEntity | undefined;
    /** Whether the player is holding the run button (B key) */
    isRunning?(): boolean;
    /** Get the room index for a tile (0xFF = hallway, other = room id) */
    getRoomIndex?(pos: GridPosition): number;
    /** Current dungeon level (DL) — drives the enemy AI base-power cap. */
    getDungeonLevel?(): number;
    /** Ground-menu Party tactic: allies fall back from foes when 'retreat'. */
    getAllyTactic?(): 'normal' | 'retreat';
    /** Dev-only: record a per-hit damage trace for the tuning overlay. */
    addDamageTrace?(trace: DamageTrace): void;
    /** Apply a status condition through the StatusEngine (immunities, messages). */
    applyStatusToEntity?(target: DungeonEntity, status: StatusType): boolean;
    /** All living hostile entities (orb room effects). */
    getAllEnemies?(): DungeonEntity[];
    /** Living local allies, remote-peer mirrors excluded (team orb effects). */
    getAllAllies?(): DungeonEntity[];
    /** Teleport an entity to a random walkable tile (warp seeds/orbs/traps). */
    warpEntity?(entity: DungeonEntity): boolean;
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
}

export interface TurnMessage {
    text: string;
    turn: number;
}
