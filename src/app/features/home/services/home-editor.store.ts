import { reconcileRooms } from '../lib/layout-reconcile';
import { growHomeRooms } from '../../../shared/lib/home-layout/home-growth';
import { Injectable, computed, inject, signal } from '@angular/core';
import { DailyCycleService } from '../../../core/services/daily-cycle/daily-cycle.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { HomeService } from './home.service';
import { HomeVisitStore } from './home-visit.store';
import { FurnitureTransferRecovery } from './furniture-transfer.recovery';
import { PlotLoansService } from './plot-loans.service';
import { View2dOnlyService } from './view-2d-only.service';
import { availableFurniture } from '../lib/plot-loans';
import { DECORATE_BLOCK_KEYS, decorateEntry, sameHouseDoor, type DecorateEntry, type HouseDoor } from '../lib/decorate-entry';
import {
    FURNITURE_REGISTRY,
    getFurnitureDef,
    nextRotation,
} from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { isConvertedPiece } from '../../../shared/config/furniture-old.config';
import { sanitizeSwatchRef } from '../../../shared/config/swatch-registry';
import { SHOVEL_ITEM_ID, isFlowerRow } from '../../../shared/config/flower-genetics';
import { sanitizeFlowerState, sownBedState } from '../../../shared/lib/garden/garden';
import { headingPose, placementCoord } from '../../../shared/lib/home-snapshot/placement-pose';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import {
    EXTERIOR_ID,
    footprintCells,
    PERCH_RULES,
    isNewerLayoutRules,
    itemAt,
    layerAllowed,
    perchedPlacement,
    refusalKey,
    roomSlotCap,
    roomsForTier,
    savedSize,
    surfaceHostAt,
    validatePlacement,
    yardShape,
} from '../../../shared/lib/home-layout/placement';
import type {
    Cell,
    PlacedItem,
    PlacementResult,
    RoomLayout,
} from '../../../shared/lib/home-layout/placement';

/**
 * The home as it was saved before the art packs' rooms: the rooms and the yard
 * of `pmdHome`, and the few moves the garden beds still need (design doc 22
 * §5.4, §6.1). The rooms' own editor is gone; what is left reads and repairs
 * an old save (`loadForView`), says where Decorate stands (`entry`), writes
 * what the garden changes (`applyRooms`), and takes up, turns, puts down and
 * puts away one piece for `YardBedsService`.
 *
 * Every commit writes `pmdHome` immediately and marks the sync throttle
 * dirty: there is no Save button to forget, and a closed tab loses nothing.
 */

/** A piece you own, and how many of it. */
export interface CatalogueRow {
    furnitureId: string;
    def: FurnitureDef;
    /** Copies in storage + bag that are NOT already placed. */
    owned: number;
}

/** A line for the player: a key, not prose. Whoever shows it translates it. */
export interface EditorNotice {
    key: string;
    params?: Record<string, string>;
    /** i18n key for the piece the line is ABOUT, when it names one: `{{item}}`. */
    itemKey?: string;
}

/** A placed piece and the room it stands in — where a lifted piece came from. */
interface Placement {
    roomId: string;
    item: PlacedItem;
}

/** The single reversible step "undo" walks back (doc 22 §5.4). */
type UndoStep =
    | { kind: 'place'; roomId: string; item: PlacedItem }
    | { kind: 'pick-up'; roomId: string; item: PlacedItem }
    /** A lifted piece set down somewhere new: `from` is where it stood. */
    | { kind: 'move'; from: Placement; instanceId: string };

@Injectable({ providedIn: 'root' })
export class HomeEditorStore {
    private readonly save = inject(SaveService);
    private readonly daily = inject(DailyCycleService);
    private readonly clock = inject(ServerClock);
    private readonly sync = inject(SyncService);
    private readonly homes = inject(HomeService);
    private readonly visits = inject(HomeVisitStore);
    private readonly recovery = inject(FurnitureTransferRecovery);
    private readonly loans = inject(PlotLoansService);
    /** 2D-only mode (owner 2026-12-21): nothing is customizable while the camp or the room is drawn in 2D only. */
    private readonly view2d = inject(View2dOnlyService);

    // ─── state ───

    private readonly _tier = signal(0);
    readonly tier = this._tier.asReadonly();

    private readonly _rooms = signal<RoomLayout[]>([]);
    readonly rooms = this._rooms.asReadonly();

    /**
     * Yard cells the TERRAIN refuses (doc 33 §3, W5a) — `"x,y"` keys.
     *
     * Published by the plot scene, which is the only thing that knows what
     * the ground under the yard grid actually is; empty everywhere else, so
     * a spec, a headless commit and every interior room behave as they did.
     */
    private readonly _blockedGround = signal<ReadonlySet<string>>(new Set());
    readonly blockedGround = this._blockedGround.asReadonly();

    /** The scene handing over what it flooded. Cheap and idempotent. */
    setBlockedGround(cells: ReadonlySet<string>): void {
        this._blockedGround.set(cells);
    }

    /** Yard cells under the art packs' pieces, which are no part of the room's layout. */
    private readonly _coveredGround = signal<ReadonlySet<string>>(new Set());
    private readonly _coveredSpots = signal<readonly Cell[]>([]);
    /** And their middles: the one place among them a bed may not be. */
    readonly coveredSpots = this._coveredSpots.asReadonly();

    setCoveredGround(cells: ReadonlySet<string>, spots: readonly Cell[]): void {
        this._coveredGround.set(cells);
        this._coveredSpots.set(spots);
    }

    /** The cells of the yard nothing new goes on by itself: the terrain's, and the covered. What stands there already stays. */
    readonly closedGround = computed<ReadonlySet<string>>(() => new Set([...this._blockedGround(), ...this._coveredGround()]));

    private readonly _activeRoom = signal(0);
    readonly activeRoomIndex = this._activeRoom.asReadonly();

    readonly room = computed<RoomLayout | undefined>(
        () => this._rooms()[this._activeRoom()],
    );

    /** The cell the next lift, placement or put away is about. */
    private readonly _cursor = signal<Cell>({ x: 0, y: 0 });

    private readonly _rot = signal(0);

    /**
     * The piece in hand's free heading in degrees (doc 73 §2.2), or null
     * when it faces a quarter-turn and `rot` says it all. Only a piece that
     * was saved with one has one: it keeps it until it is turned.
     */
    private readonly _heading = signal<number | null>(null);

    /** The piece in hand, or null with empty hands. */
    private readonly _held = signal<string | null>(null);

    /**
     * The placed piece in hand, when what is carried was LIFTED off the floor
     * rather than taken out of storage, and the room and cell it was
     * lifted from.
     *
     * While it is set the piece is out of `_rooms` (so validity and the slot count
     * see the room without it) but NOT out of the save: `homePatch` writes it
     * back at this origin on every persist that is not the move or the
     * put-away itself. A garden roll or anything else saved
     * mid-carry therefore writes the room as it was, never a room with a
     * hole where the player's furniture stood. Nothing is debited or credited
     * by a lift, so there is nothing to journal: a closed tab simply reloads
     * the piece where it was.
     */
    private readonly _lifted = signal<Placement | null>(null);
    /**
     * Does the bag hold a Shovel (v2)? Read with the catalogue
     * (`refreshCatalogue`), because `lift` is sync: moving a flower whole
     * takes a Shovel, and without one a flower is refused (Pick it, or Store
     * it, instead). With one, the lift below already keeps the flower's
     * state, which IS the transplant.
     */
    private readonly _hasShovel = signal(false);

    /** The placed piece in hand when it was lifted, its own state and all (a bed's flower), or null. */
    readonly liftedItem = computed<PlacedItem | null>(() => this._lifted()?.item ?? null);
    readonly heldFurnitureId = this._held.asReadonly();
    private readonly heldDef = computed(() => {
        const id = this._held();
        return id ? getFurnitureDef(id) : undefined;
    });

    private readonly _catalogue = signal<CatalogueRow[]>([]);
    readonly catalogue = this._catalogue.asReadonly();

    private readonly _refusal = signal<EditorNotice | null>(null);
    /** What was refused last, for whoever asked to say in words. */
    readonly refusal = this._refusal.asReadonly();

    private readonly _reconciliationNotice = signal<EditorNotice | null>(null);
    readonly reconciliationNotice = this._reconciliationNotice.asReadonly();

    private readonly _undo = signal<UndoStep | null>(null);
    readonly canUndo = computed(() => this._undo() !== null);

    /** Monotonic instance counter — never Date.now() (doc 22 §4). */
    private instanceCounter = 0;

    private readonly _saving = signal(false);
    readonly saving = this._saving.asReadonly();

    // ─── derived ───

    /** May the carried piece stand at the cursor, and if not, why. */
    readonly validity = computed<PlacementResult | null>(() => {
        const held = this._held();
        const room = this.room();
        if (!held || !room) return null;
        const def = getFurnitureDef(held);
        if (!def) return null;
        return validatePlacement(this.contextFor(room), this.heldCandidate(def));
    });

    /** The piece in hand as it would be put down where it is held now. */
    readonly heldItem = computed<PlacedItem | null>(() => {
        const def = this.heldDef();
        return def && this.room() ? this.heldCandidate(def) : null;
    });

    /** The placed piece under the cursor — what Lift or Put away would take. */
    readonly itemUnderCursor = computed<PlacedItem | undefined>(() => {
        const room = this.room();
        const { x, y } = this._cursor();
        // A piece lifted from between two cells leaves the cursor there.
        return room ? itemAt(room, { x: Math.floor(x), y: Math.floor(y) }) : undefined;
    });

    // ─── lifecycle ───

    /**
     * Load the home. The plot scene needs the rooms to draw the yard whether
     * or not anyone is furnishing it, and having one loader means the picture
     * and the beds (`YardBedsService`) can never disagree about what is
     * placed where.
     */
    async loadForView(): Promise<boolean> {
        if (this.refuseWhileSaving()) return false;
        return this.load();
    }

    private async load(): Promise<boolean> {
        // Before the first await: the save already has a lifted piece at its
        // origin, so the memory copy goes back there too — whether this load
        // then succeeds, fails or throws, no room is left with a hole in it.
        this.putLiftedBack();
        this._saving.set(true);
        try {
            // Before the layout and the catalogue are read, not after: both are
            // built from the same two collections an interrupted transfer left
            // disagreeing, and this is the single loader (doc 22 §5.4).
            await this.recovery.recover();
            const home = await this.save.getHome();
            const tier = home.tier ?? 0;
            const shapes = roomsForTier(tier);
            this._tier.set(tier);
            if (shapes.length === 0) {
                this._rooms.set([]);
                return false;
            }
            this._rooms.set(this.hydrateRooms(home, shapes));
            if (!this.visits.readOnly()) await this.reconcile(home);
            this._activeRoom.set(0);
            this._cursor.set(this.clamp({ x: 1, y: 1 }));
            this.setTurn(0);
            this._held.set(null);
            this._undo.set(null);
            this.instanceCounter = this.highestCounter() + 1;
            await this.refreshCatalogue();
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    /** Repair the rendered layout without turning hydration omissions into transfers. */
    private async reconcile(home: Awaited<ReturnType<SaveService['getHome']>>): Promise<void> {
        const original = this._rooms();
        const result = reconcileRooms(original, this._tier());
        if (result.rooms === original) return;
        // Hydration can synthesize an id, and the journal sees ids as a SET.
        // Require one real persisted identity and one rendered placement before
        // repairing anything; otherwise one credit could remove several pieces.
        const rawCounts = new Map<string, number>();
        const persistedIds = new Set<string>();
        for (const room of home.rooms ?? []) {
            if (!Array.isArray(room['placed'])) continue;
            for (const item of room['placed'] as Record<string, unknown>[]) {
                const id = String(item?.['instanceId'] ?? `${String(item?.['furnitureId'])}-0`);
                rawCounts.set(id, (rawCounts.get(id) ?? 0) + 1);
                if (typeof item?.['instanceId'] === 'string' && item['instanceId'].length > 0) {
                    persistedIds.add(item['instanceId']);
                }
            }
        }
        const hydratedCounts = new Map<string, number>();
        for (const item of original.flatMap(room => room.placed)) {
            hydratedCounts.set(item.instanceId, (hydratedCounts.get(item.instanceId) ?? 0) + 1);
        }
        const corrections = new Map(result.rooms.flatMap(room => room.placed).filter(item =>
            original.some(room => room.placed.some(before =>
                before.instanceId === item.instanceId
                    && (before.rot !== item.rot || before.heading !== item.heading),
            )),
        ).map(item => [item.instanceId, { rot: item.rot, heading: item.heading }]));
        const ambiguous = [...result.evicted.map(item => item.instanceId), ...corrections.keys()]
            .some(id => !persistedIds.has(id) || rawCounts.get(id) !== 1 || hydratedCounts.get(id) !== 1);
        if (ambiguous) {
            this.refuse('story.home.editor.reconcile-refused');
            return;
        }
        let savedRooms = home.rooms ?? [];
        let returned = 0;
        let fromDoorway = 0;
        try {
            for (const eviction of result.evicted) {
                const rooms = savedRooms.map(room => ({
                    ...room,
                    placed: Array.isArray(room['placed'])
                        ? (room['placed'] as Record<string, unknown>[]).filter(
                            item => item?.['instanceId'] !== eviction.instanceId,
                        )
                        : room['placed'],
                }));
                if (!(await this.returnToInventory(eviction.furnitureId, this._rooms(), { rooms }))) {
                    this.refuse('story.home.editor.no-storage-room', getFurnitureDef(eviction.furnitureId)?.nameKey);
                    break;
                }
                savedRooms = rooms;
                this._rooms.update(current => current.map(room => ({
                    ...room,
                    placed: room.placed.filter(item => item.instanceId !== eviction.instanceId),
                })));
                returned++;
                if (result.doorway.has(eviction.instanceId)) fromDoorway++;
                this.repairCommitted();
            }
        } finally {
            if (returned > 0) {
                this._reconciliationNotice.set({
                    // A piece that stood where the back room's door now is
                    // says so: "no longer fit" would read as a lost piece.
                    key: fromDoorway > 0 ? 'story.home.editor.reconciled-doorway' : 'story.home.editor.reconciled',
                    params: { count: String(returned) },
                });
            }
        }
        // Only accepted turns change here; refused/pending evictions keep their originals.
        let changed = false;
        const rooms = savedRooms.map(room => ({
            ...room,
            placed: Array.isArray(room['placed'])
                ? (room['placed'] as Record<string, unknown>[]).map(item => {
                    const turn = corrections.get(String(item?.['instanceId']));
                    if (!turn || (turn.rot === item['rot'] && turn.heading === item['heading'])) return item;
                    changed = true;
                    return withTurn(item, turn);
                })
                : room['placed'],
        }));
        if (changed) {
            await this.save.updateHome({ rooms });
            this._rooms.update(current => current.map(room => ({
                ...room,
                placed: room.placed.map(item => {
                    const turn = corrections.get(item.instanceId);
                    return turn ? withTurn(item, turn) : item;
                }),
            })));
            this.repairCommitted();
        }
    }

    private repairCommitted(): void {
        this.sync.markDirty();
        this.homes.markDirty();
        this.visits.notifyHomeChanged();
    }

    /**
     * The door the scene has published (`decorate-entry.ts`): where the
     * player stands on their own ground (the room or the yard) and whether
     * it may be decorated, or null where the ground is not theirs. The plot
     * scene sets it once the room or the yard is staged; `HomeEntryComponent`
     * reads it to offer Decorate and Residents.
     */
    private readonly _door = signal<HouseDoor | null>(null);
    readonly door = this._door.asReadonly();
    /** Whether the player is standing in a room of their own house right now. */
    readonly insideHouse = computed(() => {
        const door = this._door();
        return door?.place === 'room' && door.access === 'open';
    });
    /**
     * What the Decorate entry is (`decorateEntry`): the dock's button and the
     * key both read it. Hidden in 2D-only mode (`View2dOnlyService.locked`):
     * the 3D furniture has no 2D art, so there is nothing to decorate with.
     */
    readonly entry = computed<DecorateEntry>(() =>
        this.view2d.locked() ? { kind: 'hidden' } : decorateEntry(this._door()));
    /**
     * Which scene last set the door (`setHouseDoor`'s `owner`), so a scene
     * leaving late takes down only its own (`leaveHouse`). Null when nobody
     * in particular did (a spec, the test API, the store's own revoke).
     */
    private houseOwner: object | null = null;
    /** The yard's way in (`setHouseDoor`'s `walkIn`): the scene opens its furnishing. */
    private walkIn: (() => void) | null = null;
    /** The blocked entry's line, said where the player pressed it (the dock), until the door changes. */
    private readonly _doorNotice = signal<{ key: string; params?: Record<string, string>; seq: number } | null>(null);
    readonly doorNotice = this._doorNotice.asReadonly();

    /** The room's door as it always was: open, or no entry at all. */
    setInsideHouse(inside: boolean, owner: object | null = null): void {
        this.setHouseDoor(inside ? { place: 'room', access: 'open' } : null, owner);
    }

    setHouseDoor(door: HouseDoor | null, owner: object | null = null, walkIn: (() => void) | null = null): void {
        this.houseOwner = owner;
        this.walkIn = door?.place === 'yard' ? walkIn : null;
        if (!sameHouseDoor(this._door(), door)) this._doorNotice.set(null);
        this._door.set(door);
    }

    /**
     * A scene going away closes the door, unless ANOTHER scene has set it
     * since (owner 2026-11-20: stuck in the house with no Decorate, no
     * Residents and a dead F). Phaser shuts the outgoing scene down after
     * the incoming one has started, and with a 3D view parking the loop that
     * can be after the incoming room has staged and opened its door, so an
     * unconditional close there shut the room's door under the player.
     */
    leaveHouse(owner: object): void {
        if (this.houseOwner !== null && this.houseOwner !== owner) return;
        this.setHouseDoor(null);
    }

    /**
     * The Decorate entry, pressed (the dock's button, F, the pad's Y): the
     * camp's own way in, or why not. False when there is no entry here at all.
     */
    pressDecorate(): boolean {
        const entry = this.entry();
        switch (entry.kind) {
            case 'hidden':
                return false;
            case 'walk-in':
                this.walkIn?.();
                return true;
            case 'blocked':
                this._doorNotice.set({
                    key: DECORATE_BLOCK_KEYS[entry.block],
                    seq: (this._doorNotice()?.seq ?? 0) + 1,
                });
                return true;
        }
    }

    // ─── cursor and selection ───

    /** Point at a cell of the room, clamped to it. */
    setCursor(cell: Cell): void {
        if (this.refuseWhileSaving()) return;
        this._cursor.set(this.clamp(cell));
    }

    selectRoom(index: number): void {
        if (this.refuseWhileSaving()) return;
        if (index < 0 || index >= this._rooms().length) return;
        this._activeRoom.set(index);
        this._cursor.set(this.clamp({ x: 1, y: 1 }));
    }

    /** Take a piece out of storage or the bag to carry; null lets go of the one in hand. */
    select(furnitureId: string | null): void {
        if (this.refuseWhileSaving()) return;
        if (furnitureId === null) {
            this.putLiftedBack();
            this._held.set(null);
            return;
        }
        const def = getFurnitureDef(furnitureId);
        if (!def) return;
        const row = this._catalogue().find(r => r.furnitureId === furnitureId);
        if (!row || row.owned <= 0) {
            this.refuse('story.home.editor.none-left', def.nameKey);
            return;
        }
        // A take from storage swaps out a lifted piece: it goes back where it was.
        this.putLiftedBack();
        this._held.set(furnitureId);
        this.setTurn(0);
    }

    /**
     * Lift the placed piece under the cursor to move it. The piece itself is
     * carried, turned the way it stood, and the cursor jumps to its anchor.
     * Nothing is written: see `_lifted` for why a lift needs no save and
     * cannot leave a hole.
     *
     * Refused while something sits ON the piece: a table carried away from
     * its vase would leave the vase standing on nothing.
     */
    lift(): boolean {
        if (this.refuseWhileSaving()) return false;
        // Whatever is already in hand goes back first: a piece from storage never
        // left the storeroom, and a lifted one returns to its own cell.
        if (this._held()) {
            this.putLiftedBack();
            this._held.set(null);
            this.setTurn(0);
        }
        const room = this.room();
        const target = this.itemUnderCursor();
        if (!room || !target) {
            this.refuse('story.home.editor.nothing-here');
            return false;
        }
        const def = getFurnitureDef(target.furnitureId);
        if (this.refuseNewerRules(target)) return false;
        if (isFlowerRow(target.furnitureId) && !this._hasShovel()) {
            this.refuse('story.home.garden.refused.no-shovel');
            return false;
        }
        if (this.carriesLoad(room, target)) {
            this.refuse('story.home.editor.lift-loaded', def?.nameKey);
            return false;
        }
        this.mutateRoom(room.id, r => ({
            ...r,
            placed: r.placed.filter(p => p.instanceId !== target.instanceId),
        }));
        this._lifted.set({ roomId: room.id, item: target });
        this._held.set(target.furnitureId);
        this.setTurn(target.rot, target.heading ?? null);
        this._cursor.set({ x: target.x, y: target.y });
        return true;
    }

    rotate(): void {
        if (this.refuseWhileSaving()) return;
        const def = this.heldDef();
        if (!def) {
            this.refuse('story.home.editor.nothing-held');
            return;
        }
        if (def.rotations === 1) {
            this.refuse('story.home.editor.no-rotation', def.nameKey);
            return;
        }
        this.setTurn(nextRotation(def, this._rot()));
    }

    /** The turn in hand: a quarter-turn, and the free heading it rounds from (or none). */
    private setTurn(rot: number, heading: number | null = null): void {
        this._rot.set(rot);
        this._heading.set(heading);
    }

    // ─── the commits ───

    /** Place the carried piece at the cursor — or set a lifted one down there. */
    async place(): Promise<boolean> {
        if (this.refuseWhileSaving()) return false;
        const def = this.heldDef();
        if (!def || !this.room()) {
            this.refuse('story.home.editor.nothing-held');
            return false;
        }
        this._saving.set(true);
        try {
            const lifted = this._lifted();
            // Resolve the day BEFORE reading the room: a garden refresh can
            // land during that await. Input stays steady until the commit.
            // A lifted flower keeps the state it already has.
            if (!lifted && isFlowerRow(def.id)) await this.daily.resolve();
            const room = this.room()!;
            const candidate = lifted ? this.movedCandidate(lifted.item) : this.candidate(def);
            const result = validatePlacement(this.contextFor(room), candidate);
            if (!result.ok) {
                this.refuse(refusalKey(result.reason), def.nameKey);
                return false;
            }
            const rooms = this._rooms().map(r => r.id === room.id ? { ...room, placed: [...room.placed, candidate] } : r);
            if (lifted) {
                // A move is ONE layout write and no transfer: the piece was
                // never out of the save, it only changes cell. The new rooms
                // hold its instance, so `homePatch` does not add the origin.
                await this.save.updateHome(this.homePatch(rooms));
                this._rooms.set(rooms);
                this._lifted.set(null);
                this._held.set(null);
                this.setTurn(0);
                this._undo.set({ kind: 'move', from: lifted, instanceId: candidate.instanceId });
                this.sync.markDirty();
                return true;
            }
            const patch = this.homePatch(rooms);
            if (!(await this.save.placeHomeItem(def.id, patch))) {
                // The debit reads usable storage and the bag. A copy parked in
                // the locked over-cap bin is in neither, so the catalogue can
                // honestly say you own one while this refuses — heal that one
                // piece and try again rather than lying about the count.
                const unstuck = await this.unstickLockedCopy(def.id);
                if (unstuck === 'none') {
                    this.refuse('story.home.editor.none-left', def.nameKey);
                    // The count we offered was wrong; say what is really there.
                    await this.refreshCatalogue();
                    return false;
                }
                if (unstuck === 'stuck' || !(await this.save.placeHomeItem(def.id, patch))) {
                    this.refuse('story.home.editor.stuck-in-storage', def.nameKey);
                    return false;
                }
            }
            // No awaits between publishing the room, inventory count and hand.
            // A redraw observes one completed transfer, never an optimistic room.
            this._rooms.set(rooms);
            this.instanceCounter++;
            this._undo.set({ kind: 'place', roomId: room.id, item: candidate });
            this._catalogue.update(rows => rows.map(row => row.furnitureId === def.id
                ? { ...row, owned: Math.max(0, row.owned - 1) } : row)
                .filter(row => row.owned > 0));
            if (!this.ownedCount(def.id)) this._held.set(null);
            this.sync.markDirty();
            return true;
        } catch {
            this.refuse('story.home.editor.save-failed', def.nameKey);
            return false;
        } finally {
            this._saving.set(false);
        }
    }

    /**
     * Send a piece back to the storeroom: the lifted one in hand, otherwise
     * the one under the cursor. A piece just taken from storage never left
     * it, and stays in hand.
     */
    async putAway(): Promise<boolean> {
        if (this.refuseWhileSaving()) return false;
        const lifted = this._lifted();
        return lifted ? this.storeLifted(lifted) : this.storeUnderCursor();
    }

    /**
     * The lifted piece, into the storeroom. The rooms in memory already lack
     * it, and this is the one write allowed to persist them that way (the
     * explicit `null` origin); a refusal writes nothing and leaves it in
     * hand, so the save still has it where it stood.
     */
    private async storeLifted(lifted: Placement): Promise<boolean> {
        this._saving.set(true);
        try {
            const def = getFurnitureDef(lifted.item.furnitureId);
            const rooms = this._rooms();
            if (!(await this.returnToInventory(lifted.item.furnitureId, rooms, this.homePatch(rooms, null)))) {
                this.refuse('story.home.editor.no-storage-room', def?.nameKey);
                return false;
            }
            this._lifted.set(null);
            this._held.set(null);
            this.setTurn(0);
            this._undo.set({ kind: 'pick-up', roomId: lifted.roomId, item: lifted.item });
            this.sync.markDirty();
            await this.refreshCatalogue();
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    /** Take the piece under the cursor back into the storeroom. */
    private async storeUnderCursor(): Promise<boolean> {
        this._saving.set(true);
        try {
            const room = this.room();
            const target = this.itemUnderCursor();
            if (!room || !target) {
                this.refuse('story.home.editor.nothing-here');
                return false;
            }
            if (this.refuseNewerRules(target)) return false;
            const def = getFurnitureDef(target.furnitureId);
            // Drop the placement in MEMORY first, then hand the rooms-without-it
            // to the journalled transfer, which credits the player's things and
            // persists the layout as one recoverable write.
            //
            // The refusal is what keeps the old ordering's guarantee. Nowhere to
            // put the piece means `takeHomeItem` writes NO layout, so nothing is
            // persisted — and the snapshot below puts the piece back on the
            // floor in memory too. An interruption can still leave an extra
            // copy, never a hole where the player's furniture was.
            const before = this._rooms();
            this.mutateRoom(room.id, r => ({
                ...r,
                placed: r.placed.filter(p => p.instanceId !== target.instanceId),
            }));
            if (!(await this.returnToInventory(target.furnitureId, this._rooms()))) {
                this._rooms.set(before);
                this.refuse(
                    'story.home.editor.no-storage-room',
                    def?.nameKey,
                    def ? undefined : { item: target.furnitureId },
                );
                return false;
            }
            this._undo.set({ kind: 'pick-up', roomId: room.id, item: target });
            this.sync.markDirty();
            await this.refreshCatalogue();
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    /**
     * One level of undo (doc 22 §5.4): the last commit, kept as a reversible
     * diff. Deliberately single-level — furnishing a yard is dozens of
     * small commits, and a deep stack would need its own inventory ledger to
     * stay honest about where each piece went.
     */
    async undo(): Promise<boolean> {
        if (this.refuseWhileSaving()) return false;
        this._saving.set(true);
        try {
            const step = this._undo();
            if (!step) {
                this.refuse('story.home.editor.nothing-to-undo');
                return false;
            }
            this._undo.set(null);
            // Carrying is not a commit, so undo walks back the last one with
            // the room whole: a lifted piece goes back where it stood first.
            if (this.putLiftedBack()) {
                this._held.set(null);
                this.setTurn(0);
            }
            switch (step.kind) {
                case 'place': {
                    // Same shape as `storeUnderCursor`: drop the placement in memory,
                    // then let the journalled transfer credit and persist as
                    // one write. Refusing restores both the rooms and the undo
                    // step, so the player can make room and undo then.
                    const beforeUndo = this._rooms();
                    this.mutateRoom(step.roomId, r => ({
                        ...r,
                        placed: r.placed.filter(p => p.instanceId !== step.item.instanceId),
                    }));
                    if (!(await this.returnToInventory(step.item.furnitureId, this._rooms()))) {
                        this._rooms.set(beforeUndo);
                        this._undo.set(step);
                        this.refuse(
                            'story.home.editor.no-storage-room',
                            getFurnitureDef(step.item.furnitureId)?.nameKey,
                        );
                        return false;
                    }
                    break;
                }
                case 'pick-up': {
                    // Put it back exactly where it was — and take the copy the
                    // pick-up handed us back out of the storeroom again. Same
                    // transfer as `place()`, so it runs through the same call:
                    // the layout goes down first and is rolled back if the
                    // copy has since gone, and the room is only published
                    // once the transfer has actually happened.
                    const rooms = this._rooms().map(r => r.id === step.roomId
                        ? { ...r, placed: [...r.placed, step.item] } : r);
                    if (!(await this.save.placeHomeItem(
                        step.item.furnitureId, this.homePatch(rooms)))) {
                        this.refuse('story.home.editor.nothing-to-undo');
                        return false;
                    }
                    this._rooms.set(rooms);
                    this.sync.markDirty();
                    break;
                }
                case 'move': {
                    // Back to the cell (and room, and turn) it was lifted
                    // from: one layout write, as the move itself was.
                    const rooms = this._rooms()
                        .map(r => ({ ...r, placed: r.placed.filter(p => p.instanceId !== step.instanceId) }))
                        .map(r => r.id === step.from.roomId ? { ...r, placed: [...r.placed, step.from.item] } : r);
                    await this.save.updateHome(this.homePatch(rooms));
                    this._rooms.set(rooms);
                    this.sync.markDirty();
                    break;
                }
            }
            await this.refreshCatalogue();
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    // ─── inventory truth (doc 22 §4) ───

    /**
     * Give one copy back, as ONE journalled transfer.
     *
     * Two fixes written in parallel meet here. `takeHomeItem` (PR #187) makes
     * crediting the player's things and persisting the room a single recoverable
     * transfer, so a process that dies between them is finished on the next
     * load instead of leaving the piece in both places. The routing half lives
     * inside it: it credits `storeGranted` then `addToBag`, NOT `bankToStorage`,
     * because the loot path's over-cap surplus lands in the withdraw-only
     * locked bin that the placement debit cannot reach — which is what made a
     * picked-up piece unplaceable forever (owner report 2026-09-20). See
     * `SaveService.takeHomeItem` for the full note.
     *
     * Commits pass the layout without the placement. Load-time repairs
     * supply a raw persistence patch and publish the removal only after success.
     */
    private async returnToInventory(
        itemId: string,
        rooms: RoomLayout[],
        patch: Parameters<SaveService['takeHomeItem']>[1] = this.homePatch(rooms),
    ): Promise<boolean> {
        return this.save.takeHomeItem(itemId, patch);
    }

    /**
     * Make an already-stuck copy placeable again — the heal for saves the bug
     * above has already bitten (they exist: `lockedQty` persists).
     *
     * Deliberately narrow. It touches ONE furniture id, the one the player
     * just asked to place, and it only ever runs after the debit has actually
     * refused — there is no sweep over the storeroom and no rewrite of saved
     * state. Two steps, cheapest first:
     *
     *  1. `normalizeStorageOverflow()` — the storage dialog's own rebalance,
     *     which promotes locked rows into free space. If the storeroom has
     *     made room since, that alone unsticks the piece and moves nothing.
     *  2. otherwise route exactly one copy out through the bag, which the
     *     debit can reach. `place` empties that bag slot again in the same
     *     breath, so the bag is no fuller afterwards than it was before.
     *
     * `'stuck'` means both are full and the player has to make room; that is
     * said out loud rather than reported as "you own none of these".
     */
    private async unstickLockedCopy(itemId: string): Promise<'none' | 'freed' | 'stuck'> {
        const row = async () => (await this.save.getStorage()).find(e => e.itemId === itemId);
        if (((await row())?.lockedQty ?? 0) <= 0) return 'none';
        await this.save.normalizeStorageOverflow();
        const after = await row();
        if ((after?.qty ?? 0) > 0) return 'freed';
        if ((after?.lockedQty ?? 0) <= 0) return 'none';
        return (await this.save.withdrawLockedFromStorage(itemId, 1)) ? 'freed' : 'stuck';
    }

    private ownedCount(itemId: string): number {
        return this._catalogue().find(r => r.furnitureId === itemId)?.owned ?? 0;
    }

    async refreshCatalogue(): Promise<void> {
        const [storage, bag] = await Promise.all([this.save.getStorage(), this.save.getBag()]);
        const counts = new Map<string, number>();
        for (const entry of storage) {
            // Locked over-cap copies count as owned — because they ARE, and
            // because `unstickLockedCopy` can nearly always get one out. The
            // one case it cannot (bag and storeroom both full) is announced as
            // `stuck-in-storage`, not hidden: a list that quietly dropped
            // the row would leave the player with no way to ask why.
            counts.set(entry.itemId, (counts.get(entry.itemId) ?? 0) + entry.qty + entry.lockedQty);
        }
        for (const entry of bag) {
            counts.set(entry.itemId, (counts.get(entry.itemId) ?? 0) + entry.qty);
        }
        this._hasShovel.set(bag.some(entry => entry.itemId === SHOVEL_ITEM_ID && entry.qty > 0));
        // The loan (doc 22 §6.4): what stands on a friend's plot is still in
        // the storeroom, and is not free to place twice while its deed lasts.
        const available = availableFurniture(counts, this.loans.loaned());

        this._catalogue.set(
            [...available.entries()]
                .filter(([id]) => FURNITURE_REGISTRY[id])
                .map(([id, owned]) => ({
                    furnitureId: id,
                    def: FURNITURE_REGISTRY[id],
                    owned,
                }))
                .sort((a, b) => a.def.label.localeCompare(b.def.label)),
        );
    }

    // ─── the garden (doc 31 §2.1, D4) ───

    /**
     * Write one flower's state and save. Returns false when there is no such
     * flower — the caller has already resolved a target, so a miss here means
     * the layout moved under it (a bed put down, a visit ending) and the
     * honest answer is "that did not happen".
     *
     * Deliberately NOT routed through the undo stack: undo walks back a
     * piece put down or away (doc 22 §5.4), and watering is not one. Un-watering a
     * flower is not a thing a player can mean.
     */
    async setFlowerState(
        roomId: string,
        instanceId: string,
        state: FlowerState,
    ): Promise<boolean> {
        const room = this._rooms().find(r => r.id === roomId);
        if (!room?.placed.some(item => item.instanceId === instanceId)) return false;
        this.mutateRoom(roomId, r => ({
            ...r,
            placed: r.placed.map(item =>
                item.instanceId === instanceId ? { ...item, state } : item,
            ),
        }));
        await this.persist();
        return true;
    }

    /**
     * Replace whole rooms after the day roll (`GardenService`), in ONE write.
     *
     * A roll can grow a dozen flowers, wilt three and drop two seedlings; done
     * one `setFlowerState` at a time that is seventeen saves and seventeen
     * sync marks for a single morning. It also has to be atomic: a roll that landed half-applied would leave the yard drawn from
     * two different days.
     *
     * Rooms are matched by id and anything unrecognised is ignored, so a caller
     * holding a stale room list cannot delete a room by omitting it.
     */
    async applyRooms(rooms: readonly RoomLayout[]): Promise<void> {
        const byId = new Map(rooms.map(room => [room.id, room]));
        this._rooms.update(current =>
            current.map(room => byId.get(room.id) ?? room),
        );
        this.keepLiftedOutOfRooms();
        // A seedling is a placement nobody's hand made, so its instance
        // counter has to move too — otherwise the next piece placed by hand
        // could collide with a seed bred this morning.
        this.instanceCounter = Math.max(this.instanceCounter, this.highestCounter() + 1);
        await this.persist();
        // Visitors see stages (doc 31 §2.1), so a roll is a layout change like
        // any other, and says so to both visiting layers.
        this.homes.markDirty();
        this.visits.notifyHomeChanged();
    }

    // ─── persistence ───

    /**
     * Autosave on every commit + the sync throttle (doc 22 §5.4). The whole
     * home is one small doc, so a write per placement is cheap and there is
     * no half-committed state a crash can leave behind.
     */
    private async persist(): Promise<void> {
        await this.save.updateHome(this.homePatch(this._rooms()));
        this.sync.markDirty();
    }

    /**
     * The `pmdHome` patch for these rooms. A lifted piece is written back at
     * its origin unless the rooms already hold it (a move) — `origin` is
     * `null` only for the put-away that takes it out of the house for good.
     */
    private homePatch(rooms: RoomLayout[], origin: Placement | null = this._lifted()) {
        const laid = origin ? withPlacement(rooms, origin) : rooms;
        return {
            tier: this._tier(),
            rooms: laid.map(r => ({
                id: r.id,
                w: r.w,
                h: r.h,
                ...(r.wallpaper ? { wallpaper: r.wallpaper } : {}),
                ...(r.floor ? { floor: r.floor } : {}),
                placed: [...r.placed.map(p => ({ ...p })), ...(this.converted.get(r.id) ?? [])],
            })),
        };
    }

    private refuseWhileSaving(): boolean {
        if (!this._saving()) return false;
        this.refuse('story.home.editor.saving');
        return true;
    }

    // ─── internals ───

    /** Each room's converted furniture, as it is saved: neither drawn nor counted, and written back untouched. */
    private converted: ReadonlyMap<string, readonly Record<string, unknown>[]> = new Map();

    private hydrateRooms(
        home: { rooms?: Record<string, unknown>[] },
        shapes: { w: number; h: number }[],
    ): RoomLayout[] {
        const saved = new Map<string, Record<string, unknown>>();
        for (const raw of growHomeRooms(this._tier(), home.rooms)) {
            if (typeof raw?.['id'] === 'string') saved.set(raw['id'] as string, raw);
        }
        const converted = new Map<string, Record<string, unknown>[]>();
        for (const [id, raw] of saved) {
            const placed = Array.isArray(raw['placed']) ? (raw['placed'] as Record<string, unknown>[]) : [];
            const old = placed.filter(isConvertedPiece);
            if (!old.length) continue;
            converted.set(id, old);
            saved.set(id, { ...raw, placed: placed.filter(item => !isConvertedPiece(item)) });
        }
        this.converted = converted;
        const rooms: RoomLayout[] = shapes.map((shape, index) => {
            const id = index === 0 ? 'main' : 'ext';
            return this.roomFrom(saved.get(id), id, shape.w, shape.h);
        });
        // The yard is a ROOM, not doc 22 §4's separate `exterior[]` array.
        // One shape means one validator, one renderer and one cursor: the
        // yard's differences (no wall row, no door rule, `outdoors` only,
        // its own slot cap) are three lines in `validatePlacement` instead
        // of a parallel code path. `pmdHome.placed` therefore stays unused.
        // Everything outdoors lives here, and the four campsite slots do not
        // wait for tier 4's fence line (doc 22 §3.2).
        // …and its grid is the tier's radius around the door now (doc 33 §3,
        // W5a), not the painted 8×4 rectangle `plot.json` used to carry, or
        // the size the owner bought it up to (#4606, `yardShape`).
        const yard = yardShape(this._tier(), savedSize(saved.get(EXTERIOR_ID)));
        rooms.push(this.roomFrom(saved.get(EXTERIOR_ID), EXTERIOR_ID, yard.w, yard.h));
        return rooms;
    }

    private roomFrom(
        raw: Record<string, unknown> | undefined,
        id: string,
        w: number,
        h: number,
    ): RoomLayout {
        const placedRaw = Array.isArray(raw?.['placed']) ? (raw!['placed'] as unknown[]) : [];
        const placed: PlacedItem[] = [];
        for (const entry of placedRaw) {
            const item = entry as Partial<PlacedItem>;
            const def = item.furnitureId ? getFurnitureDef(item.furnitureId) : undefined;
            // A save from a build that knew a piece this build does not must
            // not crash the load; drop the row and keep the room.
            if (!def || typeof item.x !== 'number' || typeof item.y !== 'number') continue;
            // A row laid out under newer placement rules (#4859) is kept
            // exactly as stored: its layer, its height, every field this
            // build has never heard of. Normalizing it here is what would
            // undo a looser rule the next time this device saves. This store
            // refuses to lift or put one away (`refuseNewerRules`).
            if (isNewerLayoutRules(item) && typeof item.instanceId === 'string' && item.instanceId.length > 0) {
                placed.push(structuredClone(entry) as PlacedItem);
                continue;
            }
            // Per-instance state through the SAME clamp a peer's layout gets
            // (doc 31 §2.1, D4). Our own save is not more trustworthy than a
            // stranger's in the one way that matters here: it may have been
            // written by a build that knew a stage or a genotype encoding
            // this one does not.
            const state = sanitizeFlowerState(item.state, def.id);
            // The pose by the rule every layout reader shares (doc 73 §5,
            // H1): the anchor on the 1/16-tile quantum, a garden piece on its
            // cell, and `rot` written from a heading when there is one. A
            // `rot` with no heading is kept as saved, even a fraction: the
            // reconcile below refuses that one and returns the piece to
            // storage, where dropping the row here would lose it on the
            // next save.
            const turned = headingPose(def, item.heading);
            // The layer is the row's, except the one choice the rules give
            // a `perch` row: a host's top (#4859), stamped with the rules
            // it was laid out under. Whether a host is really under it is
            // the reconcile's question, like every other rule.
            const perched = def.perch === true && item.layer === 'surface' && layerAllowed(def, item.layer);
            placed.push({
                instanceId: String(item.instanceId ?? `${def.id}-0`),
                furnitureId: def.id,
                x: placementCoord(def, item.x),
                y: placementCoord(def, item.y),
                rot: turned ? turned.rot : (item.rot ?? 0) as 0 | 1 | 2 | 3,
                ...(turned ? { heading: turned.heading } : {}),
                // The height a later build stood the piece at (doc 73 §2.3),
                // kept so a save from here does not drop it to the floor.
                ...(typeof item.z === 'number' && Number.isFinite(item.z) ? { z: item.z } : {}),
                ...(perched ? { layer: 'surface' as const, rules: PERCH_RULES } : { layer: def.layer }),
                ...(state ? { state } : {}),
            });
        }
        return {
            id,
            w: typeof raw?.['w'] === 'number' ? raw['w'] : w,
            h: typeof raw?.['h'] === 'number' ? raw['h'] : h,
            // Read, never cast: since D3 a surface has two shapes (doc 31
            // §2.2) and a save written by a later build — or by a build
            // whose sheet row has since been retuned — must hydrate into
            // one of them or into nothing, not into a half-shaped object
            // the renderer then has to defend against.
            wallpaper: sanitizeSwatchRef(raw?.['wallpaper']),
            floor: sanitizeSwatchRef(raw?.['floor']),
            placed,
        };
    }

    private highestCounter(): number {
        let highest = 0;
        const placed = [...this._rooms().flatMap(room => room.placed.map(item => item.instanceId)), ...[...this.converted.values()].flat().map(item => String(item['instanceId']))];
        for (const id of placed) {
            const tail = Number(id.slice(id.lastIndexOf('-') + 1));
            if (Number.isFinite(tail)) highest = Math.max(highest, tail);
        }
        return highest;
    }

    /**
     * The piece in hand at the cursor, as `place()` would write it: a new
     * piece from storage or the lifted one, set on a host's top when it
     * is a `perch` row aimed at one (`perchedPlacement`, #4859).
     */
    private heldCandidate(def: FurnitureDef): PlacedItem {
        const lifted = this._lifted();
        return lifted ? this.movedCandidate(lifted.item) : this.candidate(def);
    }

    private candidate(def: FurnitureDef): PlacedItem {
        const cursor = this._cursor();
        // A bed the player plants goes in as a mound (#4607): a seed, unwatered,
        // planted now on the SERVER's clock, which grows it to bloom over its
        // row's hours. Untrusted, it waits for the first trusted settle to
        // set `plantedAt` (`GardenService`), so a device clock grows nothing.
        const state = sownBedState(
            def.id,
            this.clock.trusted() ? this.clock.now().getTime() : undefined,
            this.daily.current()?.dayKey ?? this.daily.localDay().dayKey,
        );
        return this.onTopIfAimed({
            instanceId: `${def.id}-${this.instanceCounter}`,
            furnitureId: def.id,
            x: placementCoord(def, cursor.x),
            y: placementCoord(def, cursor.y),
            ...this.turnInHand(def),
            layer: def.layer,
            ...(state ? { state } : {}),
        });
    }

    /** `perchedPlacement` in the room on screen: a `perch` row aimed at a top goes on it (#4859). */
    private onTopIfAimed(candidate: PlacedItem, movingInstanceId?: string): PlacedItem {
        const room = this.room();
        return room ? perchedPlacement(room, candidate, movingInstanceId) : candidate;
    }

    /** A lifted piece at the cursor, in hand's turn — same instance, same state. */
    private movedCandidate(item: PlacedItem): PlacedItem {
        const cursor = this._cursor();
        const def = getFurnitureDef(item.furnitureId);
        const { heading: _was, ...rest } = item;
        return this.onTopIfAimed({
            ...rest,
            x: def ? placementCoord(def, cursor.x) : cursor.x,
            y: def ? placementCoord(def, cursor.y) : cursor.y,
            ...(def ? this.turnInHand(def) : { rot: this._rot() as PlacedItem['rot'] }),
        }, item.instanceId);
    }

    /** The turn a placement is written with (`turnPose`). */
    private turnInHand(def: FurnitureDef): Pick<PlacedItem, 'rot' | 'heading'> {
        return turnPose(def, this._rot(), this._heading());
    }

    /**
     * Put a lifted piece back where it stood, in memory, and forget the lift.
     * The hand is the caller's to clear. Returns the piece, or null when
     * nothing was lifted.
     */
    private putLiftedBack(): PlacedItem | null {
        const lifted = this._lifted();
        if (!lifted) return null;
        this._lifted.set(null);
        this._rooms.set(withPlacement(this._rooms(), lifted));
        return lifted.item;
    }

    /**
     * Rooms handed in from outside (a garden roll replays a layout read
     * before the lift) may carry the lifted instance. It is in hand, not on
     * the floor, so the incoming copy becomes its origin and leaves the room.
     */
    private keepLiftedOutOfRooms(): void {
        const lifted = this._lifted();
        if (!lifted) return;
        const id = lifted.item.instanceId;
        const room = this._rooms().find(r => r.placed.some(p => p.instanceId === id));
        if (!room) return;
        this._lifted.set({ roomId: room.id, item: room.placed.find(p => p.instanceId === id)! });
        this.mutateRoom(room.id, r => ({ ...r, placed: r.placed.filter(p => p.instanceId !== id) }));
    }

    /**
     * A row laid out under newer placement rules (#4859) stays where it is:
     * lifting, turning or putting it away would judge it by this build's
     * rules and write it back in this build's shape. Refused, in words, with
     * the one thing the player can do about it: update the game.
     */
    private refuseNewerRules(target: PlacedItem): boolean {
        if (!isNewerLayoutRules(target)) return false;
        this.refuse('story.home.editor.newer-rules', getFurnitureDef(target.furnitureId)?.nameKey);
        return true;
    }

    /** Does anything sit ON this piece (a vase on a table)? */
    private carriesLoad(room: RoomLayout, target: PlacedItem): boolean {
        return room.placed.some(item => {
            if (item.layer !== 'surface' || item.instanceId === target.instanceId) return false;
            const def = getFurnitureDef(item.furnitureId);
            return !!def && footprintCells(def, item)
                .some(cell => surfaceHostAt(room, cell)?.instanceId === target.instanceId);
        });
    }

    private contextFor(room: RoomLayout) {
        const exterior = room.id === EXTERIOR_ID;
        const placedInBucket = this._rooms()
            .filter(r => (r.id === EXTERIOR_ID) === exterior)
            .reduce((sum, r) => sum + r.placed.length, 0);
        return {
            room,
            tier: this._tier(),
            placedInBucket,
            // The terrain's veto, for the yard only (doc 33 §3, W5a). The
            // scene floods its own map and publishes the answer here; with no
            // scene on screen the set is empty, which is the pre-W5a rule and
            // exactly right for a headless commit.
            ...(exterior ? { blockedGround: this._blockedGround(), coveredSpots: this._coveredSpots() } : {}),
            // The bucket's own cap: the yard's size can raise the yard's (#4606).
            cap: roomSlotCap(this._tier(), room),
        };
    }

    private mutateRoom(roomId: string, fn: (room: RoomLayout) => RoomLayout): void {
        this._rooms.update(rooms => rooms.map(r => (r.id === roomId ? fn(r) : r)));
    }

    private clamp(cell: Cell): Cell {
        const room = this.room();
        if (!room) return { x: 0, y: 0 };
        return {
            x: Math.max(0, Math.min(room.w - 1, cell.x)),
            y: Math.max(0, Math.min(room.h - 1, cell.y)),
        };
    }

    /** Say no, in words (WCAG 4.1.3): the key, and what fills it. */
    private refuse(key: string, itemKey?: string, params?: Record<string, string>): void {
        this._refusal.set({ key, params, ...(itemKey ? { itemKey } : {}) });
    }
}

/**
 * The turn a placement is written with: `rot`, and a `heading` only when
 * there is a free one (doc 73 §2.2), read by the same rule as a stored row
 * (`headingPose`). A quarter-turn writes no heading, so its rows are
 * exactly the rows every build before doc 73 wrote.
 */
function turnPose(def: FurnitureDef, rot: number, heading: number | null): Pick<PlacedItem, 'rot' | 'heading'> {
    const pose = heading === null ? null : headingPose(def, heading);
    if (!pose || pose.heading % 90 === 0) {
        return { rot: (pose ? pose.rot : rot) as PlacedItem['rot'] };
    }
    return { rot: pose.rot, heading: pose.heading };
}

/** `rooms` with the piece back in its room — unless some room already holds that instance. */
function withPlacement(rooms: RoomLayout[], placement: Placement): RoomLayout[] {
    const id = placement.item.instanceId;
    if (rooms.some(room => room.placed.some(item => item.instanceId === id))) return rooms;
    return rooms.map(room => room.id === placement.roomId
        ? { ...room, placed: [...room.placed, placement.item] }
        : room);
}

/** A row with a reconciled turn: its `rot`, and its `heading` set or, when it has none, removed. */
function withTurn<T extends Record<string, unknown> | PlacedItem>(
    item: T,
    turn: Pick<PlacedItem, 'rot' | 'heading'>,
): T {
    const { heading: _stale, ...rest } = item as Record<string, unknown>;
    return (turn.heading === undefined
        ? { ...rest, rot: turn.rot }
        : { ...rest, rot: turn.rot, heading: turn.heading }) as T;
}
