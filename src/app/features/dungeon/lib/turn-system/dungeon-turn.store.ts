import type { StrikeFloor } from './strike-inputs';
import type { WeatherType } from './weather-type';
import type { FatalDamage } from './defeat-report';
import { BALANCE } from '../../../../shared/config/balance.config';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { computed, inject } from '@angular/core';
import { isEnemy } from './entity-queries';
import { randInt } from '../../../../shared/lib/util/rng';
import { signalStore, withState, withComputed, withMethods, patchState } from '@ngrx/signals';
import { DEFAULT_ALLY_TACTIC, type AllyTactic } from './ally-tactics';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { DarknessLevel } from '../../../../shared/config/dungeon-registry';
import type { TerrainType } from '../../../../shared/lib/floor-generator';
import type { TurnPhase, DungeonEntitySnapshot, DamageTrace } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import type { TurnMessage } from '../../../../shared/types/turn-message';
import {
    addStacked,
    bagSlotDepth,
    mergeLooseStacks,
    slotsUsed,
    spendStacks,
} from '../../../../shared/lib/items/item-stacking';
import { isBagSorted, sortBagRows } from '../../../../shared/lib/items/bag-sort';
import { isHeldForClient } from '../../../../shared/lib/items/stays-in-bag';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { foldedMessages } from '../../../../shared/lib/log-line/fold-ticks';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { splitCarriedSpend } from '../carried-money';
import { CARRIED_WALLET } from '../carried-wallet';
import { RUN_NOTES } from '../../../../core/services/play-numbers/run-notes';
import type { CarriedItemCounts } from '../floor-gains';
import { takeOneStacked } from '../missions/treasure-hunts';
import type { ExclusiveTeamMember } from '../exclusive/exclusive-bag-hook';
import type { ExclusiveBagEntry } from '../../../../shared/lib/items/exclusive-bag-set';

/**
 * What the bag hook last worked out its grants from (doc 88 §6, EX-1f): the
 * player's exclusive set and the team it reached. `TurnEngine.syncExclusiveGrants`
 * publishes it, so the bag's "Helps:" line names exactly the bodies the hook
 * reaches, egg bindings and all.
 */
export interface ExclusiveTeamView {
    readonly set: readonly ExclusiveBagEntry[];
    readonly members: readonly ExclusiveTeamMember[];
    /** The items of `set` that are in another player's bag and not in this one's. Absent when there are none. */
    readonly lent?: readonly string[];
}

/** The hook is off (a dojo bout, a spar) or has not run yet: it reaches nobody. */
export const NO_EXCLUSIVE_TEAM: ExclusiveTeamView = { set: [], members: [] };

/**
 * One bag SLOT, not one item id (doc 30 §1.4). The same `itemKey` may hold
 * several entries: a stackable overflows into a new stack past
 * `bagSlotDepth`, a non-stackable takes a slot per copy, and a
 * sticky pile never merges with a clean one. Address a slot by INDEX —
 * `find(i => i.itemKey === k)` now means "the first pile of", which is
 * usually not what a UI meant.
 */
export interface InventoryItem {
    itemKey: string;
    count: number;
    /**
     * Sticky: the pile is glued to the bag. The Sticky Trap sets it (doc 30
     * §1.2) and this owns what it MEANS (doc 30 §1.4) — the pile cannot be
     * used, thrown, given, dropped or sold, and a Cleanse Orb is the only
     * way out. Absent means clean; never write `sticky: false` into a slot,
     * or two halves of the same clean pile stop merging.
     */
    sticky?: boolean;
}

/**
 * The bag slots a Sticky Trap may glue down, by INDEX: clean and non-empty,
 * so a second trap can't "miss" by re-sticking what is already stuck.
 *
 * A free function rather than a store method because the trap's roll spans
 * two inventories now (doc 30 §1.4) — the bag AND the stepper's held item —
 * and the store methods below both need the same answer without one of them
 * calling the other through `this`.
 */
function stickableSlotIndices(inventory: readonly InventoryItem[]): number[] {
    return inventory.flatMap((slot, index) =>
        !slot.sticky && slot.count > 0 ? [index] : [],
    );
}

/**
 * A ware carried off Kecleon's carpet but not yet paid for (doc 30 §1.3).
 * It IS in the bag — that is how you carry it to the counter — but it is not
 * yours: stepping off the carpet with one opens the pay-up sheet, and
 * leaving the floor with one makes every Kecleon on it hostile.
 */
export interface UnpaidItem {
    itemKey: string;
    count: number;
    /** Kecleon's price for this whole stack. */
    price: number;
    /** The carpet tile it came off, so a put-back goes back where it was. */
    from: { x: number; y: number };
}

export interface StatusEffect {
    type: 'poison';
    remainingTurns: number;
    damagePerTurn: number;
}

export type { WeatherType } from './weather-type';

export type DungeonEndReason = 'defeat' | 'clear' | 'escape';

/**
 * What ended a run when its reason alone does not say. `'wind'` is the floor
 * clock's eject (doc 30 §1.3): a `'defeat'` the team was KICKED into, not a
 * faint. Everywhere but a raid it settles as the collapse it always was; a
 * raid kicked by it never pays the faint penalty (owner, dec7 2026-12-06).
 */
export type DungeonEndCause = 'wind';

export interface WeatherState {
    type: WeatherType;
    remainingTurns: number;
}

/**
 * One floor condition (dungeon moves 2/2, `FLOOR_CONDITION_MOVES`): Mud
 * Sport, Gravity, a room, a terrain. `remainingTurns: null` lasts the floor
 * (Gravity, EoS). Kept beside the weather and cleared with it on a new floor.
 */
export interface FloorConditionState {
    type: FloorConditionType;
    remainingTurns: number | null;
}

/** A stairs marker on the minimap; `hidden` draws the secret-room one. */
export interface MinimapStair {
    x: number;
    y: number;
    hidden: boolean;
}

/**
 * A trap the floor has already given up (doc 30 §1.2). Only REVEALED hazards
 * reach this list — the engine filters, so the minimap cannot accidentally
 * draw a hidden one, and `trapType` rides along for the test API rather than
 * for the canvas (every trap marker is drawn identically; the map says
 * "something bites here", not which thing).
 */
export interface MinimapTrap {
    x: number;
    y: number;
    trapType: string;
}

/** An item lying on the floor, for the minimap. */
export interface MinimapItem {
    x: number;
    y: number;
    /**
     * It would give a surprise away (`TurnEngine.minimapItems`): it lies in
     * a Monster House nobody has set off, or in a room closed off from the
     * stairs. Frisk does not show one; walked-to ground and the X-Ray Specs
     * do.
     */
    surprise?: true;
}

/**
 * A tile picked on the minimap for the leader to walk to (`requestMapWalk`).
 * Every ask is a new object, so two in a row for one tile are two.
 */
export interface MapWalkRequest {
    readonly x: number;
    readonly y: number;
}

/**
 * A teammate who is DOWN on this floor, awaiting a Reviver Seed (doc 10 §5).
 *
 * The store carries it because three unrelated surfaces have to agree about
 * the same bodies and only the dungeon scene can see the shared floor state:
 * the minimap marker, the bag's revive picker, and the party rail's chip.
 * Written by the scene's presence tick from the HOST-ordered `downed` list
 * (never from raw presence, which samples hp<=0 a beat early), and empty on
 * every solo run.
 */
export interface DownedTeammate {
    peerId: string;
    name: string;
    /** The tile the body is lying on — the marker and the picker's distance. */
    x: number;
    y: number;
}

/**
 * A teammate on their feet on this floor, for the minimap's marker. The
 * engine's snapshot leaves other players out (`snapshotEntities`), so the
 * scene publishes them beside `DownedTeammate`, in the same tick: a teammate
 * is on exactly one of the two lists.
 */
export interface StandingTeammate {
    peerId: string;
    x: number;
    y: number;
}

/** The same teammates on the same tiles: nothing for a reader to redraw. */
function sameTeammates(
    a: readonly (StandingTeammate & { name?: string })[],
    b: readonly (StandingTeammate & { name?: string })[],
): boolean {
    return (
        a.length === b.length &&
        a.every((mate, i) => mate.peerId === b[i].peerId && mate.x === b[i].x && mate.y === b[i].y && mate.name === b[i].name)
    );
}

export interface DungeonTurnState {
    turnNumber: number;
    phase: TurnPhase;
    entities: DungeonEntitySnapshot[];
    messages: TurnMessage[];
    belly: number;
    maxBelly: number;
    /**
     * Max belly this run gained from apples eaten with the belly full
     * (`raiseMaxBelly`), on top of what `setMaxBelly` is given. Run-scoped:
     * `startDungeon` zeroes it, a quicksave parks it, a resume restores it.
     */
    maxBellyRaise: number;
    dungeonActive: boolean;
    floorNumber: number;
    inventory: InventoryItem[];
    /**
     * The clients' boxes in the bag, one item id per open treasure hunt.
     * `TreasureHunts` keeps it; `staysInBag` reads it.
     */
    clientBoxes: readonly string[];
    statusEffects: StatusEffect[];
    weather: WeatherState | null;
    floorConditions: FloorConditionState[];
    /** The dungeon the floor is in (`TurnEngine.setDungeonId`): Hidden Power's type is the dungeon's. */
    dungeonId: string | undefined;
    endReason: DungeonEndReason | null;
    /** Set with `endReason` (see `DungeonEndCause`); null for every other end. */
    endCause: DungeonEndCause | null;
    fatalDamage: FatalDamage | null;
    defeatMessages: TurnMessage[];
    exploredTiles: string[];
    /** Minimap POIs (engine-synced): stairs + uncollected floor items.
     *  `hidden` marks the secret-room staircase (doc 30 §1.3), which only
     *  reaches this list once the player has actually seen it. */
    minimapStairs: MinimapStair[];
    minimapItems: MinimapItem[];
    /**
     * Items still buried in this floor's walls (`getBuriedItemLocations`).
     * Every one, whatever the leader holds: the minimap draws them only
     * when the leader's reveals include `buried` (X-Ray Specs).
     */
    minimapBuried: { x: number; y: number }[];
    /** Revealed traps, remembered for the rest of the floor (doc 30 §1.2). */
    minimapTraps: MinimapTrap[];
    /**
     * Hazard traps nobody has found yet (doc 06 §3.14). Every one, whatever
     * the leader holds, as `minimapBuried` is: the minimap draws them only
     * while the leader's reveals include `traps` (Goggle Specs). A trap
     * leaves this list for `minimapTraps` the moment it is revealed.
     */
    minimapHiddenTraps: { x: number; y: number }[];
    terrainData: number[][] | null;
    /**
     * This floor's visibility level (doc 30 §1.3), set by the scene on every
     * floor build from `darknessForFloor`. The store holds it because three
     * unrelated things have to agree about it — the mask over the field, the
     * engine's exploration marking and the Z-target list — and only one of
     * them has the registry in reach.
     */
    floorDarkness: DarknessLevel;
    /**
     * A Luminous Orb has lit this floor for the rest of it. Floor-scoped, and
     * meaningless on a floor whose `floorDarkness` is `none`.
     */
    floorLit: boolean;
    /** Dev-only damage tuning traces (doc 01 tuning workflow). */
    damageTraces: DamageTrace[];
    /** Distinct-item bag slots allowed (team rank, doc 04). */
    bagCap: number;
    /** True while the ground menu owns input — gameplay polling must pause. */
    groundMenuOpen: boolean;
    /** The round has run longer than `BALANCE.roundHoldMenuMs` (`TurnEngine.watchRound`). */
    roundHeld: boolean;
    /**
     * True while the HUD focus mode owns input (doc 69 §6.2, ticket H7: F6
     * or pad R3 puts focus on the HUD's toolbar). Same suppression as the
     * ground menu: the walker, the menu's openers, the wheel and the chat's
     * keys all stand down, so a key never both moves the HUD's cursor and
     * walks.
     */
    hudFocusActive: boolean;
    /**
     * The HUD toolbar's "Face in place" toggle (doc 69 §3 [E]): while on,
     * the leader turns instead of walking, as if Z (pad Y) were held. The
     * dungeon player reads it each frame (`isFaceToggled`).
     */
    faceInPlaceToggled: boolean;
    /**
     * The level-up panel is up and the next key, click or pad button puts it
     * away (`LevelUpPanelComponent`, past its intro). The panel hears a press
     * on `document:pointerdown`, which a browser fires BEFORE the mousedown
     * or touchstart Phaser reads, so the dungeon's click walk reads this in
     * its own capture-phase listener: a press that dismisses the panel never
     * also walks (#4540).
     */
    levelUpDismissible: boolean;
    /**
     * Bumped to ask the move wheel to open, latched, from the HUD (doc 69 §7:
     * the phone bar's "More" card). A counter, so two asks in a row are two.
     */
    moveWheelRequests: number;
    /**
     * A tile picked on the minimap for the leader to walk to (owner
     * 2026-12-04: a click or tap on the map, or its cursor and Enter or Ⓐ),
     * until the scene takes it (`takeMapWalkRequest`). Null when nothing is
     * asked.
     */
    mapWalkRequest: MapWalkRequest | null;
    /**
     * The share of the view's height the HUD's bottom bar covers (doc 69
     * §12 risk 1): 0 when folded. The overlay measures it; the dungeon
     * camera follows the leader that much higher (`hud-bar-framing.ts`).
     */
    hudBarCover: number;
    /**
     * The same up to the top of the log on the picture, two lines or open
     * (a phone held upright, `PictureLogService`): 0 anywhere else.
     */
    hudLogCover: number;
    /** The same for the HP bar at the top of the view, which a mini boss's arena is framed under (`arenaZoom`). */
    hudTopCover: number;
    /** Where the arena's fight is stood so the floor pill hides none of it, off the view's middle (`hudTopLane`). */
    hudTopLane: number;
    /**
     * Per-ally AI orders from the ground-menu Party page (doc 30 §1.5),
     * keyed by the ally's roster id: a floor rebuild and a mid-dungeon
     * leader switch both re-spawn allies under the same ids, so the orders
     * survive both. Missing entry = DEFAULT_ALLY_TACTIC.
     *
     * They outlive the run too (owner 2026-12-04): a new run starts empty
     * here and `AllyOrdersSaveService` seeds it from the save
     * (`ally-tactics-save.ts`), then writes each change back.
     */
    allyTactics: Record<string, AllyTactic>;
    /**
     * Per-ally moves the player has switched OFF from the ground-menu Party
     * page (`ally-move-switch.ts`), by move name, keyed by roster id like
     * `allyTactics`, so they survive a floor rebuild and a leader switch. The
     * AI leaves a switched-off move alone; the leader's own casts never read
     * it. Missing entry = every move on.
     *
     * Like the tactics they outlive the run: a new run starts empty here
     * and `AllyOrdersSaveService` seeds it from the save
     * (`ally-move-switch-save.ts`), then writes each change back.
     */
    allyMovesOff: Record<string, readonly string[]>;
    /**
     * Bumped by every `startDungeon`: the one signal that a NEW run (or a
     * quicksave resume) began, which `AllyOrdersSaveService` seeds on.
     * `dungeonActive` cannot say it, because one run can start while the last
     * is still marked active.
     */
    runStarts: number;
    /**
     * The leader switch is off the table: a boss cutscene owns the floor, or
     * the run's party members aren't real roster entries (pit/dojo copies),
     * or an MP session with peers is live (party runs are leader-only, and a
     * peer mirror is never ours to drive). Set by the dungeon scene, which
     * is the only thing that knows; the foe-adjacency half of the EoS rule
     * is computed from the entity snapshot instead (see `canSwitchLeader`).
     */
    leaderSwitchLocked: boolean;
    /** True while the Q-hold move wheel is open — same input suppression. */
    moveWheelOpen: boolean;
    /**
     * True while a scripted dungeon cutscene owns the screen (boss intro /
     * outro). The dungeon scene already tracked this privately for the round
     * auto-pass; it lives here too because screen-space overlays that are NOT
     * design-space children of the canvas — the chat widget above all — have
     * no other way to know a cinematic is playing, and a combat log floating
     * over a boss intro is exactly what doc 23 §4 did not intend (owner,
     * 2026-09-20: "the chat also shouldn't be visible during cutscenes like
     * that. Unless in the hub world"). Districts keep their own field: chat
     * stays up there on purpose.
     */
    cutsceneActive: boolean;
    /** Accepted missions targeting THIS dungeon — the HUD job tracker. */
    missionObjectives: { label: string; done: boolean }[];
    /**
     * Money found DURING the run (chests etc.) — locked to the run like
     * items: credited to the profile only on a successful exit, carried in
     * the quicksave while parked (never Persian-Bank-depositable mid-run),
     * lost with the collapse.
     */
    runMoney: number;
    /**
     * The home wallet (`profile.money`) as this floor last read it, less
     * what the run has spent from it since (owner 2026-12-06: Poké CAN be
     * carried into a dungeon). A collapse already takes it, so a Kecleon
     * shop or a bazaar keeper takes it too, run money first
     * (`spendCarriedMoney`). The scene reads it on each floor and writes
     * every debit back to the save; 0 wherever nothing bound it.
     */
    walletMoney: number;
    /** Wares held for purchase from this floor's Kecleon shop (doc 30 §1.3). */
    unpaidItems: UnpaidItem[];
    /**
     * Item keys Ursaring has already sold off this floor's Secret Bazaar
     * shelf (doc 30 §1.3.2). Each shelf row is one stack, sold once, the way
     * a Kecleon ware on its tile is picked up once (Discord 2026-12-09: a
     * row that never ran out sold Leppa Berries without end). Floor-scoped,
     * and this client's own: a bazaar purchase is resolved on the buyer's
     * client and nowhere else (`secret-bazaar.ts`).
     */
    bazaarWaresSold: string[];
    /** The shop brothers have turned on the party (theft, this floor). */
    shopHostile: boolean;
    /** The leader is standing on shop carpet — the ground menu's Sell entry. */
    onShopCarpet: boolean;
    /**
     * Total Poké value of goods stolen THIS RUN. Survives the floor the
     * theft happened on, because the rank penalty is settled at run end.
     */
    shopTheftValue: number;
    /**
     * What the team carried (bag and held slots, by item id) when it arrived
     * on this floor: the baseline a Save & leave measures the floor's gains
     * against (`floor-gains.ts`, owner ruling 2026-12-09/10). Null until the
     * floor is built, and again from the stairs until the next one is.
     */
    floorArrivalItems: CarriedItemCounts | null;
    /**
     * Transient HUD banner (doc 30 §1.3 wind warnings): the i18n KEY, not
     * prose — the overlay owns the lookup, so the banner speaks the player's
     * language while the message log keeps the engine's own copy. `seq`
     * bumps on every push so two identical warnings still re-show.
     *
     * `params` rides along for the same reason the log lines carry theirs: a
     * teammate-down notice names the teammate, and resolving that name here
     * would freeze it in whatever language was loaded at the time.
     */
    floorBanner: { key: string; params?: Record<string, string | number>; holdMs?: number; seq: number } | null;
    /** Teammates lying down on this floor (doc 10 §5) — MP only. */
    downedTeammates: DownedTeammate[];
    /** Teammates on their feet on this floor, for the minimap. MP only. */
    standingTeammates: StandingTeammate[];
    /**
     * The dungeon this run is in, as the registry names it — the heading of
     * the hub's "Last Expedition" page. Null for a run with no dungeon def.
     * Held here because `DungeonRunService.endRun()` has usually forgotten
     * the def by the time the run's close reaches `endDungeon`.
     */
    runDungeonName: string | null;
    /**
     * The bag hook's last inputs (`ExclusiveTeamView`), for the bag's
     * "Helps:" line. Not saved: the hook publishes it again as the next
     * floor starts.
     */
    exclusiveTeam: ExclusiveTeamView;
}

const initialState: DungeonTurnState = {
    turnNumber: 0,
    phase: 'idle' as TurnPhase,
    entities: [],
    messages: [],
    belly: 100,
    maxBelly: 100,
    maxBellyRaise: 0,
    dungeonActive: false,
    floorNumber: 1,
    inventory: [],
    clientBoxes: [],
    statusEffects: [],
    weather: null,
    floorConditions: [],
    dungeonId: undefined,
    endReason: null,
    endCause: null,
    fatalDamage: null,
    defeatMessages: [],
    exploredTiles: [],
    minimapStairs: [] as MinimapStair[],
    minimapItems: [] as MinimapItem[],
    minimapBuried: [] as { x: number; y: number }[],
    minimapTraps: [] as MinimapTrap[],
    minimapHiddenTraps: [] as { x: number; y: number }[],
    terrainData: null,
    floorDarkness: 'none' as DarknessLevel,
    floorLit: false,
    damageTraces: [],
    bagCap: RANK_TIERS[0].bagSlots,
    groundMenuOpen: false,
    roundHeld: false,
    hudFocusActive: false,
    faceInPlaceToggled: false,
    levelUpDismissible: false,
    moveWheelRequests: 0,
    mapWalkRequest: null as MapWalkRequest | null,
    hudBarCover: 0,
    hudLogCover: 0,
    hudTopCover: 0,
    hudTopLane: 0,
    allyTactics: {} as Record<string, AllyTactic>,
    allyMovesOff: {} as Record<string, readonly string[]>,
    runStarts: 0,
    leaderSwitchLocked: false,
    moveWheelOpen: false,
    cutsceneActive: false,
    missionObjectives: [],
    runMoney: 0,
    walletMoney: 0,
    unpaidItems: [],
    bazaarWaresSold: [],
    shopHostile: false,
    onShopCarpet: false,
    shopTheftValue: 0,
    floorArrivalItems: null,
    floorBanner: null,
    downedTeammates: [] as DownedTeammate[],
    standingTeammates: [] as StandingTeammate[],
    runDungeonName: null,
    exclusiveTeam: NO_EXCLUSIVE_TEAM,
};

/** Keep only the most recent traces on screen. */
const MAX_DAMAGE_TRACES = 12;

/** One shared empty answer, so an ally with every move on reads a stable array. */
const NO_MOVES_OFF: readonly string[] = [];

export const DungeonTurnStore = signalStore(
    { providedIn: 'root' },
    withState(initialState),

    withComputed(store => ({
        /** Everything spendable down here: run money plus the wallet brought in. */
        carriedMoney: computed(() => store.runMoney() + store.walletMoney()),
        playerEntity: computed(() => store.entities().find(e => e.isPlayer)),
        allyEntities: computed(() => store.entities().filter(e => e.isAlly && !e.isPlayer)),
        enemyCount: computed(() => store.entities().filter(isEnemy).length),
        isPlayerTurn: computed(
            () =>
                store.phase() === 'player' &&
                // A downed spectator (MP, doc 10 §5) can't act — the ground
                // menu gates on this so it can't open to submit moves
                (store.entities().find(e => e.isPlayer)?.stats.hp ?? 1) > 0,
        ),
        /**
         * The ground menu opens although it is not the player's turn: the
         * round is held up, and only the phase was in the way (Discord
         * 2026-12-24). What is picked there is buffered for the next prompt,
         * as in a menu left open across a co-op round. Never over a
         * cutscene, and never for a leader who is down.
         */
        menuOpensInHold: computed(
            () =>
                store.roundHeld() &&
                store.dungeonActive() &&
                !store.cutsceneActive() &&
                (store.entities().find(e => e.isPlayer)?.stats.hp ?? 1) > 0,
        ),
        latestMessages: computed(() => store.messages().slice(-5)),
        /** What the party owes Kecleon right now (0 = nothing held). */
        shopDebt: computed(() => store.unpaidItems().reduce((sum, i) => sum + i.price, 0)),
        isBellyEmpty: computed(() => store.belly() <= 0),
        bellyPercent: computed(() => Math.round((store.belly() / store.maxBelly()) * 100)),
        inventoryCount: computed(() =>
            store.inventory().reduce((sum, item) => sum + item.count, 0),
        ),
        /** Bag slots in use — one per stack, which is what `bagCap` limits. */
        inventorySlots: computed(() => slotsUsed(store.inventory())),
        /** True while any pile is stuck (drives the HUD's bag marker). */
        hasStickyItems: computed(() => store.inventory().some(i => i.sticky)),
        currentWeather: computed(() => store.weather()?.type ?? null),
        /** The floor as a move's type reads it (`liveMoveUser`). */
        strikeFloor: computed(
            (): StrikeFloor => ({
                weather: store.weather()?.type ?? null,
                conditions: store.floorConditions().map(condition => condition.type),
                dungeonId: store.dungeonId(),
            }),
        ),
        /**
         * The EoS leader-switch rule, in one place: never while a hostile
         * stands next to the leader, and never while the scene says the swap
         * is off the table (cutscene / pit / dojo / MP). The menu greys the
         * entry out on this and the scene refuses on it, so the two can't
         * disagree about what the player is allowed to do.
         */
        canSwitchLeader: computed(() => {
            if (store.leaderSwitchLocked() || !store.dungeonActive()) return false;
            const entities = store.entities();
            const leader = entities.find(e => e.isPlayer);
            if (!leader || leader.stats.hp <= 0) return false;
            return !entities.some(
                e =>
                    isEnemy(e) &&
                    e.stats.hp > 0 &&
                    chebyshev(e.position, leader.position) <= 1,
            );
        }),
    })),

    // The wallet brought in (owner 2026-12-06): read through the
    // CARRIED_WALLET seam when a run starts, spent after run money, and
    // every debit handed back to it. Before the run's own methods, so
    // `startDungeon` can ask for the read.
    withMethods((store, wallet = inject(CARRIED_WALLET)) => {
        let walletDebit: ((amount: number) => void) | null = null;
        /** Purchases paid from the wallet so far: a read that saw one land under it is stale. */
        let walletSpends = 0;
        const bindWallet = (walletMoney: number, debit: ((amount: number) => void) | null) => {
            walletDebit = debit;
            patchState(store, { walletMoney: debit ? Math.max(0, Math.floor(walletMoney)) : 0 });
        };
        const readWallet = (): Promise<void> => {
            const run = store.runStarts();
            const spends = walletSpends;
            return wallet.read().then(
                money => {
                    if (store.runStarts() !== run || !store.dungeonActive()) return;
                    // A purchase from the wallet while the read was out: the
                    // figure here already took it, the read may not have.
                    // The next shop reads again.
                    if (walletSpends !== spends) return;
                    bindWallet(money, amount => wallet.debit(amount));
                },
                () => undefined,
            );
        };
        return {
            /**
             * The wallet as the save holds it now, and where a debit from it
             * goes; with no debit the wallet is never spent, whatever it
             * says. `refreshWallet` / `rereadWallet` are the live callers; a
             * spec may bind one.
             */
            bindWallet,
            /**
             * Read the wallet for the run that is starting (a dojo bout
             * reads 0: `CarriedWallet.read`). A read that answers after
             * another run has started, or this one has closed, binds nothing.
             */
            refreshWallet(): Promise<void> {
                bindWallet(0, null);
                return readWallet();
            },
            /**
             * Read the wallet again as a shop opens (a Kecleon pay-up sheet, a
             * bazaar stall), keeping what is bound until the answer arrives.
             * The figure the shop counts is then the one the ground menu shows
             * (it reads the save each time it opens), not only the one the run
             * started with: mission money paid into the wallet mid-run, or a
             * first read that failed or came back before the save was ready,
             * left a shop counting the Poké found on the floor alone (Discord
             * #bugs, 2026-12-08). Resolves after `BALANCE.shopWalletReadMs` at
             * most, so a save that never answers cannot hold the shop shut;
             * a late answer still binds.
             */
            rereadWallet(): Promise<void> {
                const read = readWallet();
                let timer: ReturnType<typeof setTimeout> | undefined;
                const bound = new Promise<void>(resolve => {
                    timer = setTimeout(resolve, BALANCE.shopWalletReadMs);
                });
                return Promise.race([read, bound]).finally(() => clearTimeout(timer));
            },
            /**
             * Pay `amount` out of what the party carries, run money first and
             * then the wallet (`splitCarriedSpend`). False, and nothing
             * changed, when the two together fall short.
             */
            spendCarriedMoney(amount: number): boolean {
                const spend = splitCarriedSpend(store.runMoney(), store.walletMoney(), amount);
                if (!spend) return false;
                if (spend.fromWallet > 0 && !walletDebit) return false;
                patchState(store, s => ({
                    runMoney: s.runMoney - spend.fromRun,
                    walletMoney: s.walletMoney - spend.fromWallet,
                }));
                if (spend.fromWallet > 0) {
                    walletSpends++;
                    walletDebit?.(spend.fromWallet);
                }
                return true;
            },
        };
    }),

    // The bag stack the player picked for the item action being resolved
    // (player report 2026-12-17). The action names an item key, because that
    // is what every downstream path and the party wire speak; the index rides
    // beside it only for `removeFromInventory`, which is the one place that
    // turns a key into a stack. Held in a closure, never in state: it lives
    // for one action, is never saved and never synced.
    withMethods(() => {
        let chosen: { itemKey: string; index: number } | null = null;
        return {
            /**
             * The next spend of `itemKey` comes off the stack at `index`
             * first (`spendStacks`). The turn engine sets it around the
             * player's item action and clears it after, so a refused action
             * leaves nothing behind for a later removal.
             */
            chooseStack(itemKey: string, index: number | undefined): void {
                chosen = index === undefined ? null : { itemKey, index };
            },
            clearChosenStack(): void {
                chosen = null;
            },
            /** The picked index for `itemKey`, left in place (a check on a copy). */
            peekChosenStack(itemKey: string): number | undefined {
                return chosen?.itemKey === itemKey ? chosen.index : undefined;
            },
            /** The picked index for `itemKey`, used up: one action spends from it once. */
            takeChosenStack(itemKey: string): number | undefined {
                if (chosen?.itemKey !== itemKey) return undefined;
                const index = chosen.index;
                chosen = null;
                return index;
            },
        };
    }),

    withMethods((store, runs = inject(DungeonRunService), runNotes = inject(RUN_NOTES)) => ({
        startDungeon(runDungeonName: string | null = null) {
            patchState(store, {
                runDungeonName,
                dungeonActive: true,
                cutsceneActive: false,
                turnNumber: 0,
                phase: 'player' as TurnPhase,
                // Root singleton: without this reset, a SECOND run in one
                // session briefly shows the previous run's entities (stale
                // HUD, and "player is live" reads true before the engine is)
                entities: [],
                messages: [],
                belly: 100,
                maxBelly: 100,
                maxBellyRaise: 0,
                floorNumber: 1,
                inventory: [],
                clientBoxes: [],
                statusEffects: [],
                weather: null,
                floorConditions: [],
                endReason: null,
                endCause: null,
                fatalDamage: null,
                defeatMessages: [],
                exploredTiles: [],
    minimapStairs: [] as MinimapStair[],
    minimapItems: [] as MinimapItem[],
    minimapBuried: [] as { x: number; y: number }[],
    minimapTraps: [] as MinimapTrap[],
    minimapHiddenTraps: [] as { x: number; y: number }[],
                terrainData: null,
                floorDarkness: 'none' as DarknessLevel,
                floorLit: false,
                damageTraces: [],
                missionObjectives: [],
                runMoney: 0,
                walletMoney: 0,
                unpaidItems: [],
                bazaarWaresSold: [],
                shopHostile: false,
                onShopCarpet: false,
                shopTheftValue: 0,
                floorArrivalItems: null,
                // Tactics and switched-off moves start empty and are seeded
                // from the save (`AllyOrdersSaveService`), which keeps them
                // between runs.
                allyTactics: {} as Record<string, AllyTactic>,
                allyMovesOff: {} as Record<string, readonly string[]>,
                runStarts: store.runStarts() + 1,
                leaderSwitchLocked: false,
                floorBanner: null,
                downedTeammates: [] as DownedTeammate[],
                standingTeammates: [] as StandingTeammate[],
                exclusiveTeam: NO_EXCLUSIVE_TEAM,
            });
            // The wallet the party brings in, read once the run is live.
            void store.refreshWallet();
        },
        /** This ally's standing order, or the default when none was given. */
        allyTacticFor(allyId: string): AllyTactic {
            return store.allyTactics()[allyId] ?? DEFAULT_ALLY_TACTIC;
        },
        /** The moves the player switched off for this ally (empty: all on). */
        allyMovesOffFor(allyId: string): readonly string[] {
            return store.allyMovesOff()[allyId] ?? NO_MOVES_OFF;
        },
        /** Did the player switch this ally's move off (ground menu → Party → Moves)? */
        isAllyMoveOff(allyId: string, moveName: string): boolean {
            return store.allyMovesOff()[allyId]?.includes(moveName) === true;
        },
        setMissionObjectives(missionObjectives: { label: string; done: boolean }[]) {
            patchState(store, { missionObjectives });
        },
        /** Money found mid-run — run-locked until a successful exit. */
        earnRunMoney(amount: number) {
            // Negative = refund (MP claim-race rollback of a Poké pile);
            // clamp so a stale rollback can never go below zero
            if (amount !== 0) {
                patchState(store, s => ({ runMoney: Math.max(0, s.runMoney + amount) }));
            }
        },
        addDamageTrace(trace: DamageTrace) {
            patchState(store, s => ({
                damageTraces: [...s.damageTraces, trace].slice(-MAX_DAMAGE_TRACES),
            }));
        },
        advanceTurn() {
            patchState(store, s => ({ turnNumber: s.turnNumber + 1 }));
        },
        setPhase(phase: TurnPhase) {
            patchState(store, { phase });
        },
        syncEntities(snapshots: DungeonEntitySnapshot[]) {
            patchState(store, { entities: snapshots });
        },
        /**
         * Log one line as a `dungeon.log.*` key + params (doc 30 §1.7). The
         * HUD translates at render, so scrollback follows a language switch.
         */
        addMessage(key: string | LogLine, params?: LogParams) {
            const line = toLogLine(key, params);
            patchState(store, s => ({
                messages: [...s.messages, { ...line, turn: s.turnNumber }],
            }));
        },
        depleteBelly(amount: number) {
            patchState(store, s => ({
                belly: Math.max(0, s.belly - amount),
            }));
        },
        /** Fills the belly up to its cap; returns what it actually gained. */
        restoreBelly(amount: number): number {
            const before = store.belly();
            patchState(store, s => ({
                belly: Math.min(s.maxBelly, s.belly + amount),
            }));
            return store.belly() - before;
        },
        /**
         * Belly ceiling for this run (Survivalist IQ, doc 16). Raising the
         * cap never feeds the belly; lowering it (mid-run leader swap to a
         * non-Survivalist) clamps current belly down to the new cap.
         */
        setMaxBelly(maxBelly: number) {
            patchState(store, s => ({
                maxBelly,
                belly: Math.min(s.belly, maxBelly),
            }));
        },
        /**
         * An apple eaten with the belly full (owner 2026-12-06), or a Huge or
         * Golden Apple eaten at all (#6317): the max grows by `amount`, never past `BALANCE.maxBellyCeiling`, and the
         * belly fills to the new max. Returns the raise actually granted
         * (0 at the ceiling). Remembered in `maxBellyRaise` so the next
         * floor's `setMaxBelly` (through `floorMaxBelly`) keeps it.
         */
        raiseMaxBelly(amount: number): number {
            const granted = Math.max(0, Math.min(Math.floor(amount), BALANCE.maxBellyCeiling - store.maxBelly()));
            if (granted === 0) return 0;
            patchState(store, s => ({
                maxBelly: s.maxBelly + granted,
                maxBellyRaise: s.maxBellyRaise + granted,
                belly: s.maxBelly + granted,
            }));
            return granted;
        },
        /** A resumed run's parked raise (the quicksave's `maxBellyRaise`). */
        restoreMaxBellyRaise(raise: number) {
            patchState(store, { maxBellyRaise: Number.isFinite(raise) ? Math.max(0, Math.floor(raise)) : 0 });
        },
        /** Down one floor, or to `to`, where a shortcut comes out (doc 105). */
        advanceFloor(to = store.floorNumber() + 1) {
            patchState(store, { floorNumber: to });
        },
        /** Debug floor-skip: land on an exact floor (G hotkey boss jump). */
        jumpToFloor(floorNumber: number) {
            patchState(store, { floorNumber });
        },
        /** Jump a fresh run onto a quicksaved floor (doc 05 §4 resume). */
        resumeRunState(
            floorNumber: number,
            belly: number,
            inventory: InventoryItem[],
            turnNumber = 0,
            runMoney = 0,
            shopHostile = false,
            shopTheftValue = 0,
        ) {
            patchState(store, {
                floorNumber, belly, inventory, turnNumber, runMoney, shopHostile, shopTheftValue,
            });
        },
        setBagCap(cap: number) {
            patchState(store, { bagCap: cap });
        },
        /** The bag hook's last inputs (`TurnEngine.syncExclusiveGrants`, doc 88 §6). */
        setExclusiveTeam(exclusiveTeam: ExclusiveTeamView) {
            patchState(store, { exclusiveTeam });
        },
        /**
         * Put the run bag back to a layout it held before (#6007): a carry
         * whose entry save failed went home, so it leaves the run bag too
         * (`CarriedBag`). Stack for stack, sticky flags as given.
         */
        restoreInventory(inventory: InventoryItem[]) {
            patchState(store, { inventory: inventory.map(stack => ({ ...stack })) });
        },
        setMoveWheelOpen(open: boolean) {
            patchState(store, { moveWheelOpen: open });
        },
        setMinimapPois(
            stairs: MinimapStair[],
            items: MinimapItem[],
            traps: MinimapTrap[] = [],
            buried: { x: number; y: number }[] = [],
            hiddenTraps: { x: number; y: number }[] = [],
        ) {
            patchState(store, {
                minimapStairs: stairs,
                minimapItems: items,
                minimapTraps: traps,
                minimapBuried: buried,
                minimapHiddenTraps: hiddenTraps,
            });
        },
        setGroundMenuOpen(open: boolean) {
            patchState(store, { groundMenuOpen: open });
        },
        setRoundHeld(held: boolean) {
            patchState(store, { roundHeld: held });
        },
        setHudFocusActive(active: boolean) {
            patchState(store, { hudFocusActive: active });
        },
        setFaceInPlaceToggled(on: boolean) {
            patchState(store, { faceInPlaceToggled: on });
        },
        setLevelUpDismissible(on: boolean) {
            patchState(store, { levelUpDismissible: on });
        },
        setHudBarCover(cover: number) {
            patchState(store, { hudBarCover: cover });
        },
        setHudLogCover(hudLogCover: number) {
            patchState(store, { hudLogCover });
        },
        setHudTop(hudTopCover: number, hudTopLane: number) {
            patchState(store, { hudTopCover, hudTopLane });
        },
        /** Ask for a walk to a tile picked on the minimap; the scene takes it. */
        requestMapWalk(tile: { x: number; y: number }) {
            patchState(store, { mapWalkRequest: { x: tile.x, y: tile.y } });
        },
        /** The scene takes the minimap's ask: the tile, or null when none is waiting. */
        takeMapWalkRequest(): MapWalkRequest | null {
            const request = store.mapWalkRequest();
            if (request) patchState(store, { mapWalkRequest: null });
            return request;
        },
        /** Ask the move wheel to open, latched (the phone bar's "More" card). */
        requestMoveWheel() {
            patchState(store, { moveWheelRequests: store.moveWheelRequests() + 1 });
        },
        /** Mirrors the dungeon scene's own cutscene flag (see the state doc). */
        setCutsceneActive(active: boolean) {
            if (store.cutsceneActive() !== active) {
                patchState(store, { cutsceneActive: active });
            }
        },
        /** Give one ally its standing order (ground menu → Party → Tactics). */
        setAllyTactic(allyId: string, tactic: AllyTactic) {
            patchState(store, s => ({ allyTactics: { ...s.allyTactics, [allyId]: tactic } }));
        },
        /** Switch one of an ally's moves off (or back on) for its AI. */
        setAllyMoveOff(allyId: string, moveName: string, off: boolean) {
            const current = store.allyMovesOff()[allyId] ?? NO_MOVES_OFF;
            if (current.includes(moveName) === off) return;
            const next = off ? [...current, moveName] : current.filter(name => name !== moveName);
            patchState(store, s => ({ allyMovesOff: { ...s.allyMovesOff, [allyId]: next } }));
        },
        /**
         * The run's switches as the save holds them (`AllyOrdersSaveService`).
         * An ally the player already switched something for in THIS run keeps
         * what they chose: the save read lands a moment after the run began.
         */
        seedAllyMovesOff(movesOff: Readonly<Record<string, readonly string[]>>) {
            const current = store.allyMovesOff();
            const fresh = Object.entries(movesOff).filter(([id, moves]) => !(id in current) && moves.length > 0);
            if (fresh.length === 0) return;
            patchState(store, s => ({
                allyMovesOff: { ...Object.fromEntries(fresh.map(([id, moves]) => [id, [...moves]])), ...s.allyMovesOff },
            }));
        },
        /**
         * The run's tactics as the save holds them (`AllyOrdersSaveService`).
         * An ally the player already gave an order in THIS run keeps it: the
         * save read lands a moment after the run began.
         */
        seedAllyTactics(tactics: Readonly<Record<string, AllyTactic>>) {
            const current = store.allyTactics();
            const fresh = Object.entries(tactics).filter(([id]) => !(id in current));
            if (fresh.length === 0) return;
            patchState(store, s => ({ allyTactics: { ...Object.fromEntries(fresh), ...s.allyTactics } }));
        },
        /** The dungeon scene's verdict on whether a swap is possible at all. */
        setLeaderSwitchLocked(locked: boolean) {
            if (store.leaderSwitchLocked() !== locked) {
                patchState(store, { leaderSwitchLocked: locked });
            }
        },
        /**
         * Pick items up under the stacking rules (doc 30 §1.4).
         *
         * Partial CLEAN stacks of the same item top up to
         * `bagSlotDepth` for free; the rest opens new stacks, and
         * each of those costs a bag slot. False means not all of it fit —
         * the caller runs the full-bag swap/leave prompt (doc 06 §3.1)
         * rather than dropping the remainder on the floor of the function.
         *
         * All-or-nothing on purpose: a half-taken pile would leave the tile
         * holding a count nobody re-rendered, and the swap prompt has no way
         * to say "you already got 40 of these".
         *
         * `returned` is for copies that left this bag and are coming back (a
         * throw the host refused, a swap that fell through). With bag limits
         * on they always fit: a bag from before the limits may need more
         * slots than it has (doc 104 §7), and would refuse its own item.
         *
         * `unused` is a use that never happened (the floor host refused
         * it): the player numbers take back the one they counted.
         */
        addToInventory(itemKey: string, count = 1, opts: { returned?: boolean; unused?: boolean } = {}): boolean {
            const slotCap = opts.returned && BALANCE.bagLimits.enabled ? Infinity : store.bagCap();
            const result = addStacked(store.inventory(), itemKey, count, slotCap);
            if (result.added < count) return false;
            patchState(store, { inventory: result.stacks });
            if (opts.unused) runNotes.itemReturned(itemKey);
            return true;
        },
        /**
         * Would `addToInventory(itemKey, count, opts)` succeed? The same stacking
         * rules, run on a copy, so the bag is never touched: a stackable item
         * can still top up a partial stack in a full bag. Take (ticket #3111)
         * asks this before it lifts a held item, so a refusal costs nothing.
         */
        hasRoomFor(itemKey: string, count = 1, opts: { returned?: boolean } = {}): boolean {
            const slotCap = opts.returned && BALANCE.bagLimits.enabled ? Infinity : store.bagCap();
            return addStacked(store.inventory(), itemKey, count, slotCap).added >= count;
        },
        /**
         * Receive the one physical copy of a teammate-found mission item.
         * The picker already made room for it; transfer must not destroy it
         * merely because the owner's bag filled meanwhile. Any excess slot
         * is resolved by the ordinary run-end bag/storage/grant split.
         */
        receiveMissionItem(itemKey: string, count = 1): void {
            const result = addStacked(
                store.inventory(),
                itemKey,
                count,
                Number.MAX_SAFE_INTEGER,
            );
            patchState(store, { inventory: result.stacks });
        },
        /** The clients' boxes the bag now holds (`TreasureHunts`). */
        setClientBoxes(clientBoxes: readonly string[]) {
            patchState(store, { clientBoxes });
        },
        /**
         * A client's box leaves the bag (`treasure-hunts.ts`): one of them,
         * a stuck one when that is all there is. False when it holds none.
         */
        takeMissionItem(itemKey: string): boolean {
            const left = takeOneStacked(store.inventory(), itemKey);
            if (!left) return false;
            patchState(store, { inventory: left });
            return true;
        },
        /**
         * Put a PREPARED stack in the bag — the home bag being carried into
         * a run, where the sticky flag is already decided (doc 30 §1.4). A
         * clean stack merges like a pickup; a sticky one always takes its
         * own slot, because merging it would glue a loose pile down.
         * False when the slot cap left no room.
         */
        addInventoryStack(itemKey: string, count: number, sticky = false): boolean {
            if (count <= 0) return true;
            if (!sticky) {
                const result = addStacked(store.inventory(), itemKey, count, store.bagCap());
                if (result.added < count) return false;
                patchState(store, { inventory: result.stacks });
                return true;
            }
            if (slotsUsed(store.inventory()) + 1 > store.bagCap()) return false;
            patchState(store, s => ({
                inventory: [...s.inventory, { itemKey, count, sticky: true }],
            }));
            return true;
        },
        /**
         * How many of this item are actually SPENDABLE — sticky piles don't
         * count. Callers that must not half-complete (putting Kecleon's
         * wares back on the carpet) check this before they commit.
         */
        looseCount(itemKey: string): number {
            return store
                .inventory()
                .reduce((n, i) => (i.itemKey === itemKey && !i.sticky ? n + i.count : n), 0);
        },
        /**
         * Spend `count` of an item under `spendStacks`' rule: the stack the
         * player picked for this action first (`chooseStack`), then the
         * smallest loose stacks, then the item's partial stacks merge
         * (player report 2026-12-17). Sticky piles are skipped — they cannot
         * be used, thrown or given. Emptied stacks free their slot.
         *
         * Returns how many it actually removed, which is less than `count`
         * when the loose piles ran out. Most callers have already checked
         * and ignore it; the ones that can't afford to guess don't.
         *
         * `used` is for an item eaten, thrown or spent on a revive, not one
         * sold, given or put down: the player numbers count it (`RunNotes`),
         * in memory.
         */
        removeFromInventory(itemKey: string, count = 1, opts: { used?: boolean } = {}): number {
            const fromIndex = store.takeChosenStack(itemKey);
            let removed = 0;
            patchState(store, s => {
                const spent = spendStacks(s.inventory, itemKey, count, fromIndex);
                removed = spent.removed;
                return { inventory: spent.stacks };
            });
            if (opts.used && removed > 0) runNotes.itemUsed(itemKey);
            return removed;
        },
        /**
         * Would one `returnedKey` fit once one loose `givenKey` has left the
         * bag? A Give's swap, asked on a copy before anything moves. A
         * single given frees its own slot; one off a stack (Apple x5) frees
         * nothing, so in a full bag the held item coming off had nowhere to
         * go and was destroyed (Discord, 2026-12-13). `fromIndex` is the
         * slot that pays, for a caller that takes it by index (Swalot's
         * swap); a Give's is the stack picked for the action.
         */
        hasRoomForSwap(givenKey: string, returnedKey: string, fromIndex = store.peekChosenStack(givenKey)): boolean {
            const after = spendStacks(store.inventory(), givenKey, 1, fromIndex).stacks;
            return addStacked(after, returnedKey, 1, store.bagCap()).added >= 1;
        },
        /**
         * Remove from ONE slot by index — the bag UI's own verb, since an
         * itemKey no longer names a single pile. Sticky slots are refused
         * here too; `count` defaults to the whole stack (the full-bag swap
         * trades a stack, not an item). What is left of the item's split
         * stacks merges after (`mergeLooseStacks`).
         */
        removeInventorySlot(index: number, count?: number): InventoryItem | null {
            const slot = store.inventory()[index];
            if (!slot || slot.sticky) return null;
            const take = Math.min(slot.count, count ?? slot.count);
            patchState(store, s => ({
                inventory: mergeLooseStacks(
                    s.inventory
                        .map((i, idx) => (idx === index ? { ...i, count: i.count - take } : i))
                        .filter(i => i.count > 0),
                    slot.itemKey,
                ),
            }));
            return { ...slot, count: take };
        },
        /**
         * The bag's Sort command (doc 85 §9 Q1, owner 2026-12-06): reorder
         * the stacks by category, then registry order (`sortBagRows`), in
         * ONE write. Order only — the same stack objects, so counts, sticky
         * flags and the slots used are untouched, and nothing merges.
         *
         * Free, local and never on the wire: no party message names a bag
         * INDEX (every item action and floor message carries an `itemKey`),
         * so a peer's bag order is nobody else's business, and the quick
         * slots name items, not stacks (`resolveQuickSlots`). A local
         * action's `bagIndex` is checked against its item when it is spent
         * (`spendStacks`), so a sort under a waiting action is harmless. The
         * order reaches the save with the bag at the next quicksave
         * (`RunResume.inventory` keeps stack order). Returns false when the
         * bag was already in order.
         */
        sortInventory(): boolean {
            const inventory = store.inventory();
            if (isBagSorted(inventory, stack => stack.itemKey)) return false;
            patchState(store, { inventory: sortBagRows(inventory, stack => stack.itemKey) });
            return true;
        },
        /**
         * The bag slots a Sticky Trap is allowed to glue down, by INDEX:
         * clean and non-empty, so a second trap can't "miss" by re-sticking
         * what is already stuck.
         *
         * Exposed rather than kept inside `makeRandomItemSticky` because the
         * trap's roll is no longer bag-only (doc 30 §1.4): the stepper's HELD
         * item is a candidate too, and the two have to share ONE seeded draw
         * or the stream advances differently depending on what the party was
         * carrying. The caller counts these, adds the held weight, draws
         * once, and comes back to `makeInventorySlotSticky` only if the roll
         * landed in the bag.
         */
        stickableSlots(): number[] {
            return stickableSlotIndices(store.inventory());
        },
        /**
         * Glue ONE slot down and report what it ruined (null for an index
         * that is out of range or already stuck).
         *
         * One SLOT, not every pile of that item (doc 30 §1.4): with a stack
         * of 99 Oran Berries and an overflow stack of 21, the trap takes one
         * of them. The slot turns sticky in place, so the slots used do not
         * change here. The room it costs comes after: a stuck pile is never
         * topped up, so the next pickup of that item opens a slot of its own
         * — deliberate: the trap is supposed to cost you room.
         */
        makeInventorySlotSticky(index: number): string | null {
            const slot = store.inventory()[index];
            if (!slot || slot.sticky || slot.count <= 0) return null;
            patchState(store, s => ({
                inventory: s.inventory.map((i, idx) =>
                    idx === index ? { ...i, sticky: true } : i,
                ),
            }));
            return slot.itemKey;
        },
        /**
         * Glue one random BAG pile down — the debug hook's Sticky Trap
         * (`__pmdTestApi.stickRandomItem`), and the shape the real trap had
         * before held items joined its roll.
         *
         * `randInt`, not `Math.random` — every gameplay roll rides the
         * seeded stream (doc 10 §2), and the trap rolls are drained at one
         * fixed point per round so the stream advances identically on every
         * peer. An unseeded draw here would desync a party the moment
         * someone stepped on one.
         */
        makeRandomItemSticky(): string | null {
            const inventory = store.inventory();
            const slots = stickableSlotIndices(inventory);
            if (slots.length === 0) return null;
            const index = slots[randInt(slots.length)];
            patchState(store, s => ({
                inventory: s.inventory.map((i, idx) =>
                    idx === index ? { ...i, sticky: true } : i,
                ),
            }));
            return inventory[index].itemKey;
        },
        /**
         * Cleanse Orb: unstick the whole bag and re-merge what the split
         * left behind, so a cleansed 40+50 Oran pile is one stack of 90
         * again rather than two slots (40+60 is 100, so 99 and 1). Returns how many piles came
         * unstuck (0 = the orb was wasted).
         */
        cleanseStickyItems(): number {
            const stuck = store.inventory().filter(i => i.sticky).length;
            if (stuck === 0) return 0;
            patchState(store, s => {
                const merged: InventoryItem[] = [];
                for (const slot of s.inventory) {
                    const cap = bagSlotDepth(slot.itemKey);
                    let left = slot.count;
                    for (const target of merged) {
                        if (left <= 0) break;
                        if (target.itemKey !== slot.itemKey) continue;
                        const room = cap - target.count;
                        if (room <= 0) continue;
                        const take = Math.min(room, left);
                        target.count += take;
                        left -= take;
                    }
                    if (left > 0) merged.push({ itemKey: slot.itemKey, count: left });
                }
                return { inventory: merged };
            });
            return stuck;
        },

        // ─── Kecleon shop (doc 30 §1.3) ───

        /**
         * Carry a ware off the carpet without owning it. The item is already
         * in the bag (the caller added it) — this is the ledger that says it
         * still belongs to Kecleon.
         */
        holdForPurchase(entry: UnpaidItem) {
            patchState(store, s => ({ unpaidItems: [...s.unpaidItems, entry] }));
        },
        /** Drop one held ware from the ledger (paid, put back, or rolled back). */
        releaseUnpaid(itemKey: string, from?: { x: number; y: number }) {
            patchState(store, s => {
                const index = s.unpaidItems.findIndex(
                    i =>
                        i.itemKey === itemKey &&
                        (!from || (i.from.x === from.x && i.from.y === from.y)),
                );
                if (index < 0) return {};
                return { unpaidItems: s.unpaidItems.filter((_, i) => i !== index) };
            });
        },
        /** Settle up (paid in full, or the wares went back on the carpet). */
        clearUnpaid() {
            patchState(store, { unpaidItems: [] });
        },
        /** Ursaring sold this shelf row: it is gone for the rest of the floor. */
        markBazaarWareSold(itemKey: string) {
            patchState(store, s =>
                s.bazaarWaresSold.includes(itemKey)
                    ? {}
                    : { bazaarWaresSold: [...s.bazaarWaresSold, itemKey] },
            );
        },
        /**
         * The theft is committed: the ledger empties, its value is remembered
         * for the run-end rank penalty, and the brothers turn hostile. Idempotent
         * in the sense that a second theft on the same floor just adds value.
         */
        commitShopTheft(): number {
            const value = store.unpaidItems().reduce((sum, i) => sum + i.price, 0);
            patchState(store, s => ({
                unpaidItems: [],
                shopHostile: true,
                shopTheftValue: s.shopTheftValue + value,
            }));
            return value;
        },
        /**
         * A ware taken off the carpet of a shop already hostile (a struck or
         * robbed Kecleon): nobody is left to charge for it, but it is still
         * stolen, so its price joins the run's stolen total and the rank
         * penalty at run end. Before, beating Kecleon first made every ware
         * free (Discord 2026-12-09).
         */
        bookStolenWare(price: number) {
            if (!Number.isFinite(price) || price <= 0) return;
            patchState(store, s => ({ shopTheftValue: s.shopTheftValue + Math.floor(price) }));
        },
        /** This floor's arrival baseline (`floorArrivalItems`), counted by the scene. */
        markFloorArrival(counts: CarriedItemCounts) {
            patchState(store, { floorArrivalItems: { ...counts } });
        },
        /** Mark the shop hostile without a theft (a peer's theft, a struck shopkeeper). */
        setShopHostile(hostile: boolean) {
            patchState(store, { shopHostile: hostile });
        },
        /** Leader stepped onto (or off) the carpet — drives the Sell entry. */
        setOnShopCarpet(on: boolean) {
            if (store.onShopCarpet() !== on) patchState(store, { onShopCarpet: on });
        },
        addStatusEffect(effect: StatusEffect) {
            patchState(store, s => ({
                statusEffects: [...s.statusEffects, effect],
            }));
        },
        tickStatusEffects(): { totalDamage: number } {
            let totalDamage = 0;
            patchState(store, s => {
                const updated: StatusEffect[] = [];
                for (const effect of s.statusEffects) {
                    totalDamage += effect.damagePerTurn;
                    const remaining = effect.remainingTurns - 1;
                    if (remaining > 0) {
                        updated.push({ ...effect, remainingTurns: remaining });
                    }
                }
                return { statusEffects: updated };
            });
            return { totalDamage };
        },
        /**
         * Trip trap scatter: one item off a random CLEAN pile — a sticky
         * pile cannot be dropped, which is the point of it being sticky.
         *
         * `randInt`, not `Math.random`, for the same reason its two
         * neighbours say so: this is a gameplay roll, drawn from the seeded
         * stream at the one point per round the trap steps are drained
         * (doc 10 §2). It was the last raw `Math.random` left anywhere under
         * `lib/dungeon/`, and it meant a party that walked over a Trip Trap
         * scattered a DIFFERENT item on every client — the floor and the
         * bags then disagreed about what was on the ground, with nothing in
         * the state hash able to see it.
         *
         * Never a client's box, which a teammate could pick up and keep. The
         * Egg can fall (owner, doc 91 §2.4).
         */
        dropRandomItem(canDrop: (itemKey: string) => boolean = () => true): string | null {
            const droppable = store
                .inventory()
                .map((slot, index) => ({ slot, index }))
                .filter(e => !e.slot.sticky && !isHeldForClient(e.slot.itemKey, store.inventory(), store.clientBoxes()))
                .filter(e => canDrop(e.slot.itemKey));
            if (droppable.length === 0) return null;
            const { slot: dropped, index: idx } = droppable[randInt(droppable.length)];
            patchState(store, s => {
                const updated = s.inventory
                    .map((item, i) => (i === idx ? { ...item, count: item.count - 1 } : item))
                    .filter(item => item.count > 0);
                return { inventory: updated };
            });
            return dropped.itemKey;
        },
        /**
         * Grimy Trap (doc 30 §1.2): swap one unit of a random bag stack for
         * one unit of `toItemKey`, and report what was spoiled. Seeded RNG,
         * like every other gameplay roll — the bag is the leader's own, but
         * a replayed run must spoil the same Apple.
         *
         * Picks a SLOT, not an item id (doc 30 §1.4): with two stacks of
         * Apples, spoiling "the Apples" used to take one off BOTH.
         *
         * A stuck pile is fair game, and what it spoils into is stuck too —
         * stickiness means you can't get the item OUT of the bag, and
         * nothing leaves here. Letting Grimy skip stuck piles would make a
         * Sticky Trap into armour against the next trap.
         *
         * `canConvert` narrows the pool: the Grimy Trap spoils only food
         * (EoS: "No seed, berry, or drink may be affected by Grimy Trap"),
         * so the predicate is the trap's rule and the store stays generic.
         */
        convertRandomItem(
            toItemKey: string,
            canConvert: (itemKey: string) => boolean = () => true,
        ): string | null {
            const candidates = store
                .inventory()
                .map((slot, index) => ({ slot, index }))
                .filter(
                    e => e.slot.itemKey !== toItemKey && e.slot.count > 0 && canConvert(e.slot.itemKey),
                );
            if (candidates.length === 0) return null;
            const victim = candidates[randInt(candidates.length)];
            patchState(store, s => {
                const updated = s.inventory
                    .map((i, idx) => (idx === victim.index ? { ...i, count: i.count - 1 } : i))
                    .filter(i => i.count > 0);
                // Merge into a pile of matching stickiness with room, else
                // open a new one. Slot-cap-exempt: a trap's consequence must
                // not be voided by a full bag, and at worst this is +1 slot.
                const sticky = victim.slot.sticky === true;
                const cap = bagSlotDepth(toItemKey);
                const target = updated.find(
                    i => i.itemKey === toItemKey && i.sticky === true === sticky && i.count < cap,
                );
                if (target) {
                    return {
                        inventory: updated.map(i =>
                            i === target ? { ...i, count: i.count + 1 } : i,
                        ),
                    };
                }
                return {
                    inventory: [
                        ...updated,
                        sticky
                            ? { itemKey: toItemKey, count: 1, sticky: true }
                            : { itemKey: toItemKey, count: 1 },
                    ],
                };
            });
            return victim.slot.itemKey;
        },
        resetForNewFloor() {
            // A new floor is a new (or no) stall: the ledger and the
            // brothers' mood are floor-scoped. `shopTheftValue` is NOT —
            // the rank penalty is settled once, at run end. Every path that
            // leaves a floor commits the theft BEFORE this runs (the stairs
            // branch in tile-interaction-handler, the escape/warp paths in
            // the engine), so this can never launder unpaid goods.
            patchState(store, {
                statusEffects: [],
                weather: null,
                floorConditions: [],
                exploredTiles: [],
                // Darkness is re-declared by the scene on every floor build
                // (and a lit floor's light does not travel down the stairs).
                floorDarkness: 'none' as DarknessLevel,
                floorLit: false,
                // Minimap POIs are DERIVED from the floor's own state and
                // rebuilt on the first step of the new one. Clearing them
                // here is what makes "a revealed trap shows until the floor
                // changes" a promise rather than an accident of timing.
                minimapStairs: [] as MinimapStair[],
                minimapItems: [] as MinimapItem[],
                minimapBuried: [] as { x: number; y: number }[],
                minimapTraps: [] as MinimapTrap[],
                minimapHiddenTraps: [] as { x: number; y: number }[],
                // A tile picked on the old floor's map means nothing here.
                mapWalkRequest: null,
                unpaidItems: [],
                // A new floor is a new bazaar, or none: a fresh shelf.
                bazaarWaresSold: [],
                shopHostile: false,
                onShopCarpet: false,
                // The floor left by the stairs is kept whole: the next
                // floor's arrival is the new baseline (`floor-gains.ts`)
                floorArrivalItems: null,
                // The new floor's clock starts at zero, so the old floor's
                // last wind warning must not still be on screen
                floorBanner: null,
                // Reaching the next floor is the OTHER way a body gets up
                // (doc 10 §5), so no marker survives the stairs. The scene
                // republishes this from shared state every tick anyway —
                // clearing it here is what makes the empty moment honest.
                downedTeammates: [] as DownedTeammate[],
                standingTeammates: [] as StandingTeammate[],
            });
        },
        /**
         * Flash an i18n-keyed line across the HUD (doc 30 §1.3 wind
         * warnings, doc 10 §5 teammate-down notice). The overlay translates
         * it — with `params`, if the line names somebody — and clears itself,
         * after `holdMs` for a line too long for the usual hold.
         */
        showFloorBanner(key: string, params?: Record<string, string | number>, holdMs?: number) {
            patchState(store, s => ({
                floorBanner: { key, params, ...(holdMs !== undefined ? { holdMs } : {}), seq: (s.floorBanner?.seq ?? 0) + 1 },
            }));
        },
        /**
         * Publish the floor's fallen teammates (doc 10 §5). Written by the
         * dungeon scene's presence tick from the host-ordered `downed` list;
         * read by the minimap, the bag's revive picker and the party rail.
         *
         * Identity-stable when nothing changed: this runs every 100ms tick
         * and a fresh array each time would re-render three surfaces (one of
         * them a canvas) for no news.
         */
        setDownedTeammates(downed: DownedTeammate[]) {
            if (sameTeammates(store.downedTeammates(), downed)) return;
            patchState(store, { downedTeammates: downed });
        },
        /** Publish the teammates still on their feet, identity-stable as `setDownedTeammates` is. */
        setStandingTeammates(standing: StandingTeammate[]) {
            if (sameTeammates(store.standingTeammates(), standing)) return;
            patchState(store, { standingTeammates: standing });
        },
        setDungeonId(dungeonId: string | undefined) {
            patchState(store, { dungeonId });
        },
        setWeather(type: WeatherType, turns: number) {
            patchState(store, { weather: { type, remainingTurns: turns } });
        },
        /**
         * One turn off the sky; at none left it clears and the type of the
         * sky that turn still had is returned. `expire: false` is a party
         * guest's tick (the floor host's `weatherSet` ends a sky there): the
         * count still runs down, so a guest promoted to host goes on from
         * the right number, but it never ends the sky on its own.
         */
        tickWeather(options: { expire?: boolean } = {}): WeatherType | null {
            const weather = store.weather();
            if (!weather) return null;
            const remaining = weather.remainingTurns - 1;
            if (remaining <= 0 && options.expire === false) {
                patchState(store, { weather: { ...weather, remainingTurns: 1 } });
            } else if (remaining <= 0) {
                patchState(store, { weather: null });
            } else {
                patchState(store, { weather: { ...weather, remainingTurns: remaining } });
            }
            return weather.type;
        },
        clearWeather() {
            patchState(store, { weather: null });
        },
        /**
         * Lay a floor condition for `turns` (null = the rest of the floor).
         * A terrain replaces any other terrain; recasting a condition that
         * stands refreshes it.
         */
        setFloorCondition(
            type: FloorConditionType,
            turns: number | null,
            replaces: readonly FloorConditionType[] = [],
        ): void {
            const kept = store.floorConditions().filter(c => c.type !== type && !replaces.includes(c.type));
            patchState(store, { floorConditions: [...kept, { type, remainingTurns: turns }] });
        },
        /** Take one condition off the floor (a room cast again). */
        clearFloorCondition(type: FloorConditionType): void {
            patchState(store, { floorConditions: store.floorConditions().filter(c => c.type !== type) });
        },
        /**
         * One world turn off every timed condition. Returns the conditions
         * that ran out this turn, for their lines.
         */
        tickFloorConditions(): FloorConditionType[] {
            const ended: FloorConditionType[] = [];
            const next: FloorConditionState[] = [];
            for (const condition of store.floorConditions()) {
                if (condition.remainingTurns === null) {
                    next.push(condition);
                } else if (condition.remainingTurns - 1 <= 0) {
                    ended.push(condition.type);
                } else {
                    next.push({ ...condition, remainingTurns: condition.remainingTurns - 1 });
                }
            }
            if (ended.length > 0 || next.length > 0) patchState(store, { floorConditions: next });
            return ended;
        },
        setEndReason(reason: DungeonEndReason, fatalDamage: FatalDamage | null = null, cause: DungeonEndCause | null = null) {
            patchState(store, { endReason: reason, fatalDamage, endCause: cause });
        },
        /** MP co-op revive (doc 10 §5): cancel a defeat and rejoin the floor. */
        resumeDungeon() {
            patchState(store, { dungeonActive: true, endReason: null, endCause: null, fatalDamage: null, defeatMessages: [], phase: 'player' as TurnPhase });
            runNotes.reopened();
        },
        markExplored(tiles: { x: number; y: number }[]) {
            patchState(store, s => {
                const existing = new Set(s.exploredTiles);
                for (const t of tiles) {
                    existing.add(`${t.x},${t.y}`);
                }
                // Nothing new (the engine re-marks the room you stand in every
                // turn): keep the SAME array, so the minimap's wall layer, keyed
                // on it, is not rebuilt for a turn that revealed nothing.
                if (existing.size === s.exploredTiles.length) return {};
                return { exploredTiles: [...existing] };
            });
        },
        setTerrainData(terrain: number[][]) {
            patchState(store, { terrainData: terrain });
        },
        /**
         * One cell's terrain changed mid-floor (a broken wall,
         * `lib/wall-break`). Patches a NEW `terrainData` (a new outer array
         * and a new column), never the old one in place: the minimap's wall
         * layer is cached on the array's identity, and an in-place write
         * would never redraw it. A no-op (same array) when there is no
         * terrain, the cell is off the map or the terrain is unchanged.
         */
        setTerrainAt(x: number, y: number, terrainType: TerrainType) {
            patchState(store, s => {
                const terrain = s.terrainData;
                const column = terrain?.[x];
                if (!terrain || !column || y < 0 || y >= column.length) return {};
                if (column[y] === terrainType) return {};
                const next = [...terrain];
                next[x] = [...column];
                next[x][y] = terrainType;
                return { terrainData: next };
            });
        },
        /** Declare this floor's darkness (doc 30 §1.3) — scene, per build. */
        setFloorDarkness(level: DarknessLevel) {
            patchState(store, { floorDarkness: level, floorLit: false });
        },
        /**
         * Luminous Orb: the floor is lit for the rest of it. Returns false
         * when there was no darkness to burn off, so the caller can say so
         * instead of claiming an effect the player cannot see.
         */
        lightFloor(): boolean {
            if (store.floorDarkness() === 'none' || store.floorLit()) return false;
            patchState(store, { floorLit: true });
            return true;
        },
        endDungeon() {
            // Every exit calls this, and several call it twice (the engine's
            // stop, then the scene's shutdown) — only the close of a LIVE
            // run is a run's end, so only that one replaces the hub's copy.
            if (store.dungeonActive()) {
                runs.recordLastRun(
                    {
                        dungeonName: store.runDungeonName(),
                        outcome: store.endReason() ?? 'left',
                        floor: store.floorNumber(),
                    },
                    store.messages(),
                );
                const cause = store.endCause();
                runNotes.closed(store.endReason(), store.floorNumber(), cause ? { source: cause } : store.fatalDamage());
            }
            // Combat messages are synchronous; capture only after the final faint line.
            patchState(store, {
                dungeonActive: false,
                cutsceneActive: false,
                hudFocusActive: false,
                faceInPlaceToggled: false,
                mapWalkRequest: null,
                phase: 'idle' as TurnPhase,
                defeatMessages: store.endReason() === 'defeat'
                    ? foldedMessages(store.messages()).slice(-BALANCE.defeatLogLines)
                    : [],
            });
        },
    })),
);

export type DungeonTurnStore = InstanceType<typeof DungeonTurnStore>;
