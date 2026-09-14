import { computed } from '@angular/core';
import { isEnemy } from './entity-queries';
import { signalStore, withState, withComputed, withMethods, patchState } from '@ngrx/signals';
import type { TurnPhase, DungeonEntitySnapshot, TurnMessage, DamageTrace } from './entity-types';
import { addStacked, slotsUsed, stackCapFor } from '../../items/item-stacking';

/**
 * One bag SLOT, not one item id (doc 30 §1.4). The same `itemKey` may hold
 * several entries: a stackable overflows into a new stack past
 * `BALANCE.itemStackCap`, a non-stackable takes a slot per copy, and a
 * sticky pile never merges with a clean one. Address a slot by INDEX —
 * `find(i => i.itemKey === k)` now means "the first pile of", which is
 * usually not what a UI meant.
 */
export interface InventoryItem {
    itemKey: string;
    count: number;
    /**
     * Sticky (Sticky Trap, doc 30 §1.4): the pile is glued to the bag. It
     * cannot be used, thrown, given, dropped or sold — a Cleanse Orb (or a
     * trip home to Kangaskhan's, once storage takes it) is the only way out.
     * Absent means clean; never write `sticky: false` into a slot, or two
     * halves of the same clean pile stop merging.
     */
    sticky?: boolean;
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
    /** Ally AI tactic (ground menu Party option): fight freely, or fall
     *  back from enemies (still fighting when cornered). */
    allyTactic: 'normal' | 'retreat';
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
    allyTactic: 'normal' as 'normal' | 'retreat',
    moveWheelOpen: false,
    missionObjectives: [],
    runMoney: 0,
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
            });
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
        setAllyTactic(tactic: 'normal' | 'retreat') {
            patchState(store, { allyTactic: tactic });
        },
        /**
         * Pick items up under the stacking rules (doc 30 §1.4).
         *
         * Partial CLEAN stacks of the same item top up to
         * `BALANCE.itemStackCap` for free; the rest opens new stacks, and
         * each of those costs a bag slot. False means not all of it fit —
         * the caller runs the full-bag swap/leave prompt (doc 06 §3.1)
         * rather than dropping the remainder on the floor of the function.
         *
         * All-or-nothing on purpose: a half-taken pile would leave the tile
         * holding a count nobody re-rendered, and the swap prompt has no way
         * to say "you already got 40 of these".
         */
        addToInventory(itemKey: string, count = 1): boolean {
            const result = addStacked(store.inventory(), itemKey, count, store.bagCap());
            if (result.added < count) return false;
            patchState(store, { inventory: result.stacks });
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
         * Spend `count` of an item, walking stacks in order. Sticky piles are
         * skipped — they cannot be used, thrown or given, so a Reviver Seed
         * stuck to your paws must not quietly satisfy the seed you meant to
         * spend. Emptied stacks free their slot.
         */
        removeFromInventory(itemKey: string, count = 1) {
            patchState(store, s => {
                let left = count;
                const updated: InventoryItem[] = [];
                for (const slot of s.inventory) {
                    if (left <= 0 || slot.itemKey !== itemKey || slot.sticky) {
                        updated.push(slot);
                        continue;
                    }
                    const take = Math.min(slot.count, left);
                    left -= take;
                    if (slot.count > take) updated.push({ ...slot, count: slot.count - take });
                }
                return { inventory: updated };
            });
        },
        /**
         * Remove from ONE slot by index — the bag UI's own verb, since an
         * itemKey no longer names a single pile. Sticky slots are refused
         * here too; `count` defaults to the whole stack (the full-bag swap
         * trades a stack, not an item).
         */
        removeInventorySlot(index: number, count?: number): InventoryItem | null {
            const slot = store.inventory()[index];
            if (!slot || slot.sticky) return null;
            const take = Math.min(slot.count, count ?? slot.count);
            patchState(store, s => ({
                inventory: s.inventory
                    .map((i, idx) => (idx === index ? { ...i, count: i.count - take } : i))
                    .filter(i => i.count > 0),
            }));
            return { ...slot, count: take };
        },
        /**
         * Glue one random pile to the bag (Sticky Trap, doc 30 §1.4 — G1
         * wires the trap itself). Returns the item that stuck, or null when
         * there was nothing left to ruin. Picks among CLEAN piles so a
         * second trap can't "miss" by re-sticking what is already stuck.
         *
         * A stuck pile that shares an item with a clean one stays its own
         * slot; the split can push the bag one slot over its cap, which is
         * deliberate — the trap is supposed to cost you room.
         */
        makeRandomItemSticky(): string | null {
            const clean = store
                .inventory()
                .map((slot, index) => ({ slot, index }))
                .filter(e => !e.slot.sticky);
            if (clean.length === 0) return null;
            const pick = clean[Math.floor(Math.random() * clean.length)];
            patchState(store, s => ({
                inventory: s.inventory.map((i, idx) =>
                    idx === pick.index ? { ...i, sticky: true } : i,
                ),
            }));
            return pick.slot.itemKey;
        },
        /**
         * Cleanse Orb: unstick the whole bag and re-merge what the split
         * left behind, so a cleansed 40+60 Oran pile is one stack again
         * rather than two slots of dead weight. Returns how many piles came
         * unstuck (0 = the orb was wasted).
         */
        cleanseStickyItems(): number {
            const stuck = store.inventory().filter(i => i.sticky).length;
            if (stuck === 0) return 0;
            patchState(store, s => {
                const merged: InventoryItem[] = [];
                for (const slot of s.inventory) {
                    const cap = stackCapFor(slot.itemKey);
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
        /** Trip trap scatter: one item off a random CLEAN pile — a sticky
         *  pile cannot be dropped, which is the point of it being sticky. */
        dropRandomItem(): string | null {
            const droppable = store
                .inventory()
                .map((slot, index) => ({ slot, index }))
                .filter(e => !e.slot.sticky);
            if (droppable.length === 0) return null;
            const { slot: dropped, index: idx } = droppable[
                Math.floor(Math.random() * droppable.length)
            ];
            patchState(store, s => {
                const updated = s.inventory
                    .map((item, i) => (i === idx ? { ...item, count: item.count - 1 } : item))
                    .filter(item => item.count > 0);
                return { inventory: updated };
            });
            return dropped.itemKey;
        },
        resetForNewFloor() {
            patchState(store, { statusEffects: [], weather: null, exploredTiles: [] });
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
