import { computed } from '@angular/core';
import { isEnemy } from './entity-queries';
import { randInt } from '../rng';
import { signalStore, withState, withComputed, withMethods, patchState } from '@ngrx/signals';
import { DEFAULT_ALLY_TACTIC, type AllyTactic } from './ally-tactics';
import { chebyshev } from '../grid-util';
import type { TurnPhase, DungeonEntitySnapshot, TurnMessage, DamageTrace } from './entity-types';

export interface InventoryItem {
    itemKey: string;
    count: number;
    /**
     * Stuck to the bag by a Sticky Trap (doc 30 §1.2). The flag is produced
     * here; what it PREVENTS (use, throw, sell, drop) and the Cleanse Orb
     * that removes it are G5's, which owns sticky items end to end.
     */
    sticky?: boolean;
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

export type WeatherType = 'sunny' | 'rain' | 'sandstorm' | 'hail' | 'fog';

export type DungeonEndReason = 'defeat' | 'clear' | 'escape';

export interface WeatherState {
    type: WeatherType;
    remainingTurns: number;
}

export interface DungeonTurnState {
    turnNumber: number;
    phase: TurnPhase;
    entities: DungeonEntitySnapshot[];
    messages: TurnMessage[];
    belly: number;
    maxBelly: number;
    dungeonActive: boolean;
    floorNumber: number;
    inventory: InventoryItem[];
    statusEffects: StatusEffect[];
    weather: WeatherState | null;
    endReason: DungeonEndReason | null;
    exploredTiles: string[];
    /** Minimap POIs (engine-synced): stairs + uncollected floor items. */
    minimapStairs: { x: number; y: number }[];
    minimapItems: { x: number; y: number }[];
    terrainData: number[][] | null;
    /** Dev-only damage tuning traces (doc 01 tuning workflow). */
    damageTraces: DamageTrace[];
    damageTraceEnabled: boolean;
    /** Distinct-item bag slots allowed (team rank, doc 04). */
    bagCap: number;
    /** True while the ground menu owns input — gameplay polling must pause. */
    groundMenuOpen: boolean;
    /**
     * Per-ally AI orders from the ground-menu Party page (doc 30 §1.5),
     * keyed by the ally's roster id. Persists for the RUN: a floor rebuild
     * and a mid-dungeon leader switch both re-spawn allies under the same
     * ids, so the orders survive both. Missing entry = DEFAULT_ALLY_TACTIC.
     */
    allyTactics: Record<string, AllyTactic>;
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
    /** Accepted missions targeting THIS dungeon — the HUD job tracker. */
    missionObjectives: { label: string; done: boolean }[];
    /**
     * Money found DURING the run (chests etc.) — locked to the run like
     * items: credited to the profile only on a successful exit, carried in
     * the quicksave while parked (never Persian-Bank-depositable mid-run),
     * lost with the collapse.
     */
    runMoney: number;
    /** Wares held for purchase from this floor's Kecleon shop (doc 30 §1.3). */
    unpaidItems: UnpaidItem[];
    /** The shop brothers have turned on the party (theft, this floor). */
    shopHostile: boolean;
    /** The leader is standing on shop carpet — the ground menu's Sell entry. */
    onShopCarpet: boolean;
    /**
     * Total Poké value of goods stolen THIS RUN. Survives the floor the
     * theft happened on, because the rank penalty is settled at run end.
     */
    shopTheftValue: number;
}

const initialState: DungeonTurnState = {
    turnNumber: 0,
    phase: 'idle' as TurnPhase,
    entities: [],
    messages: [],
    belly: 100,
    maxBelly: 100,
    dungeonActive: false,
    floorNumber: 1,
    inventory: [],
    statusEffects: [],
    weather: null,
    endReason: null,
    exploredTiles: [],
    minimapStairs: [] as { x: number; y: number }[],
    minimapItems: [] as { x: number; y: number }[],
    terrainData: null,
    damageTraces: [],
    damageTraceEnabled: false,
    bagCap: 16,
    groundMenuOpen: false,
    allyTactics: {} as Record<string, AllyTactic>,
    leaderSwitchLocked: false,
    moveWheelOpen: false,
    missionObjectives: [],
    runMoney: 0,
    unpaidItems: [],
    shopHostile: false,
    onShopCarpet: false,
    shopTheftValue: 0,
};

/** Keep only the most recent traces on screen. */
const MAX_DAMAGE_TRACES = 12;

export const DungeonTurnStore = signalStore(
    { providedIn: 'root' },
    withState(initialState),

    withComputed(store => ({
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
        latestMessages: computed(() => store.messages().slice(-5)),
        /** What the party owes Kecleon right now (0 = nothing held). */
        shopDebt: computed(() => store.unpaidItems().reduce((sum, i) => sum + i.price, 0)),
        isBellyEmpty: computed(() => store.belly() <= 0),
        bellyPercent: computed(() => Math.round((store.belly() / store.maxBelly()) * 100)),
        inventoryCount: computed(() =>
            store.inventory().reduce((sum, item) => sum + item.count, 0),
        ),
        currentWeather: computed(() => store.weather()?.type ?? null),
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

    withMethods(store => ({
        startDungeon() {
            patchState(store, {
                dungeonActive: true,
                turnNumber: 0,
                phase: 'player' as TurnPhase,
                // Root singleton: without this reset, a SECOND run in one
                // session briefly shows the previous run's entities (stale
                // HUD, and "player is live" reads true before the engine is)
                entities: [],
                messages: [],
                belly: 100,
                maxBelly: 100,
                floorNumber: 1,
                inventory: [],
                statusEffects: [],
                weather: null,
                endReason: null,
                exploredTiles: [],
    minimapStairs: [] as { x: number; y: number }[],
    minimapItems: [] as { x: number; y: number }[],
                terrainData: null,
                damageTraces: [],
                missionObjectives: [],
                runMoney: 0,
                unpaidItems: [],
                shopHostile: false,
                onShopCarpet: false,
                shopTheftValue: 0,
                // Orders are RUN-scoped (doc 30 §1.5) — a new expedition
                // starts everyone back on "Let's go together".
                allyTactics: {} as Record<string, AllyTactic>,
                leaderSwitchLocked: false,
            });
        },
        /** This ally's standing order, or the default when none was given. */
        allyTacticFor(allyId: string): AllyTactic {
            return store.allyTactics()[allyId] ?? DEFAULT_ALLY_TACTIC;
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
        toggleDamageTrace() {
            patchState(store, s => ({ damageTraceEnabled: !s.damageTraceEnabled }));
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
        addMessage(text: string) {
            patchState(store, s => ({
                messages: [...s.messages, { text, turn: s.turnNumber }],
            }));
        },
        depleteBelly(amount: number) {
            patchState(store, s => ({
                belly: Math.max(0, s.belly - amount),
            }));
        },
        restoreBelly(amount: number) {
            patchState(store, s => ({
                belly: Math.min(s.maxBelly, s.belly + amount),
            }));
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
        advanceFloor() {
            patchState(store, s => ({ floorNumber: s.floorNumber + 1 }));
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
        ) {
            patchState(store, { floorNumber, belly, inventory, turnNumber, runMoney });
        },
        setBagCap(cap: number) {
            patchState(store, { bagCap: cap });
        },
        setMoveWheelOpen(open: boolean) {
            patchState(store, { moveWheelOpen: open });
        },
        setMinimapPois(stairs: { x: number; y: number }[], items: { x: number; y: number }[]) {
            patchState(store, { minimapStairs: stairs, minimapItems: items });
        },
        setGroundMenuOpen(open: boolean) {
            patchState(store, { groundMenuOpen: open });
        },
        /** Give one ally its standing order (ground menu → Party → Tactics). */
        setAllyTactic(allyId: string, tactic: AllyTactic) {
            patchState(store, s => ({ allyTactics: { ...s.allyTactics, [allyId]: tactic } }));
        },
        /** The dungeon scene's verdict on whether a swap is possible at all. */
        setLeaderSwitchLocked(locked: boolean) {
            if (store.leaderSwitchLocked() !== locked) {
                patchState(store, { leaderSwitchLocked: locked });
            }
        },
        /** False when a NEW item would exceed the bag's slot cap (doc 06 §3.1). */
        addToInventory(itemKey: string, count = 1): boolean {
            const existing = store.inventory().find(i => i.itemKey === itemKey);
            if (!existing && store.inventory().length >= store.bagCap()) {
                return false;
            }
            patchState(store, s => {
                const slot = s.inventory.find(i => i.itemKey === itemKey);
                if (slot) {
                    return {
                        inventory: s.inventory.map(i =>
                            i.itemKey === itemKey ? { ...i, count: i.count + count } : i,
                        ),
                    };
                }
                return { inventory: [...s.inventory, { itemKey, count }] };
            });
            return true;
        },
        removeFromInventory(itemKey: string, count = 1) {
            patchState(store, s => {
                const updated = s.inventory
                    .map(i => (i.itemKey === itemKey ? { ...i, count: i.count - count } : i))
                    .filter(i => i.count > 0);
                return { inventory: updated };
            });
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
        dropRandomItem(): string | null {
            const inv = store.inventory();
            if (inv.length === 0) return null;
            const idx = Math.floor(Math.random() * inv.length);
            const dropped = inv[idx];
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
         */
        convertRandomItem(toItemKey: string): string | null {
            const inv = store.inventory().filter(i => i.itemKey !== toItemKey && i.count > 0);
            if (inv.length === 0) return null;
            const victim = inv[randInt(inv.length)].itemKey;
            patchState(store, s => {
                const updated = s.inventory
                    .map(i => (i.itemKey === victim ? { ...i, count: i.count - 1 } : i))
                    .filter(i => i.count > 0);
                const slot = updated.find(i => i.itemKey === toItemKey);
                return {
                    inventory: slot
                        ? updated.map(i =>
                              i.itemKey === toItemKey ? { ...i, count: i.count + 1 } : i,
                          )
                        : [...updated, { itemKey: toItemKey, count: 1 }],
                };
            });
            return victim;
        },
        /** Sticky Trap: stick one random non-sticky stack; reports which. */
        makeRandomItemSticky(): string | null {
            const inv = store.inventory().filter(i => !i.sticky && i.count > 0);
            if (inv.length === 0) return null;
            const victim = inv[randInt(inv.length)].itemKey;
            patchState(store, s => ({
                inventory: s.inventory.map(i =>
                    i.itemKey === victim ? { ...i, sticky: true } : i,
                ),
            }));
            return victim;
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
                exploredTiles: [],
                unpaidItems: [],
                shopHostile: false,
                onShopCarpet: false,
            });
        },
        setWeather(type: WeatherType, turns: number) {
            patchState(store, { weather: { type, remainingTurns: turns } });
        },
        tickWeather(): WeatherType | null {
            const weather = store.weather();
            if (!weather) return null;
            const remaining = weather.remainingTurns - 1;
            if (remaining <= 0) {
                patchState(store, { weather: null });
            } else {
                patchState(store, { weather: { ...weather, remainingTurns: remaining } });
            }
            return weather.type;
        },
        clearWeather() {
            patchState(store, { weather: null });
        },
        setEndReason(reason: DungeonEndReason) {
            patchState(store, { endReason: reason });
        },
        /** MP co-op revive (doc 10 §5): cancel a defeat and rejoin the floor. */
        resumeDungeon() {
            patchState(store, { dungeonActive: true, endReason: null, phase: 'player' as TurnPhase });
        },
        markExplored(tiles: { x: number; y: number }[]) {
            patchState(store, s => {
                const existing = new Set(s.exploredTiles);
                for (const t of tiles) {
                    existing.add(`${t.x},${t.y}`);
                }
                return { exploredTiles: [...existing] };
            });
        },
        setTerrainData(terrain: number[][]) {
            patchState(store, { terrainData: terrain });
        },
        endDungeon() {
            patchState(store, { dungeonActive: false, phase: 'idle' as TurnPhase });
        },
    })),
);

export type DungeonTurnStore = InstanceType<typeof DungeonTurnStore>;
