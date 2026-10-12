import { reconcileRooms } from '../../../shared/lib/home/layout-reconcile';
import { growHomeRooms } from '../../../shared/lib/home/home-growth';
import { Injectable, computed, inject, signal } from '@angular/core';
import { DailyCycleService } from '../daily/daily-cycle.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { HomeService } from './home.service';
import { HomeVisitStore } from './home-visit.store';
import { FurnitureTransferRecovery } from './furniture-transfer.recovery';
import {
    FURNITURE_REGISTRY,
    getFurnitureDef,
    nextRotation,
} from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import {
    getSwatchDef,
    sanitizeSwatchRef,
    swatchRef,
} from '../../../shared/config/swatch-registry';
import type { SwatchDef, SwatchRef } from '../../../shared/config/swatch-registry';
import { isFlowerRow } from '../../../shared/config/flower-genetics';
import { initialFlowerState, sanitizeFlowerState } from '../../../shared/lib/home/garden';
import type { FlowerState } from '../../../shared/lib/home/garden';
import { furnitureSetsIn } from '../../../shared/lib/home/furniture-sets';
import type { FurnitureSetProgress } from '../../../shared/lib/home/furniture-sets';
import {
    EXTERIOR_ID,
    exteriorSize,
    footprintCells,
    itemAt,
    refusalKey,
    roomsForTier,
    slotCap,
    surfaceHostAt,
    validatePlacement,
} from '../../../shared/lib/home/placement';
import type {
    Cell,
    PlacedItem,
    PlacementResult,
    RoomLayout,
} from '../../../shared/lib/home/placement';

/**
 * The home placement editor's state (design doc 22 §5.4, T2b).
 *
 * The palette (Angular) and the cursor (Phaser) are two VIEWS of this one
 * store — neither owns state, so keyboard, gamepad and touch all drive the
 * same six operations and no input world can do something another cannot.
 * That is what makes "a full place/rotate/undo/done cycle by keyboard alone
 * and by pad alone" a unit test rather than a manual pass.
 *
 * Every commit writes `pmdHome` immediately and marks the sync throttle
 * dirty: there is no Save button to forget, and a closed tab loses nothing.
 */

/** One row of the palette: a piece you own, and how many of it. */
export interface CatalogueRow {
    furnitureId: string;
    def: FurnitureDef;
    /** Copies in storage + bag that are NOT already placed. */
    owned: number;
}

/** A wallpaper/floor you own, offered by the swatch picker. */
export interface SwatchRow {
    swatchId: string;
    def: SwatchDef;
}

/** Announcements are keys, not prose — the overlay translates and speaks. */
export interface EditorAnnouncement {
    key: string;
    params?: Record<string, string>;
    /** Bumped on every announcement so a repeated message still re-reads. */
    seq: number;
    /**
     * i18n key for the piece the message is ABOUT, when it names one.
     *
     * Not the name itself: `{{item}}` used to be filled with `def.label`,
     * which is the registry's English fallback, so "Table placed." was
     * English inside a Japanese sentence. That was survivable while this
     * channel was `sr-only` and is not now that it is a line on screen
     * (CLAUDE.md: story text is keyed, never inlined). The overlay resolves
     * this into `params.item` with the same translator it renders with.
     */
    itemKey?: string;
    /**
     * Params whose VALUES are i18n keys — a set's name and what it gives the
     * room (doc 58 §4.2.1) — resolved by the overlay with the same translator
     * as `itemKey`, for the same reason: a name resolved here would be
     * English inside every other language's sentence.
     */
    paramKeys?: Record<string, string>;
    /**
     * Whether this is the editor saying NO.
     *
     * Carried as a flag rather than sniffed out of the key prefix by the
     * overlay, because it decides how the line is drawn and "does the key
     * start with `blocked.`" is the kind of string test that is true until
     * somebody adds a refusal that does not (`none-left`, `nothing-here`,
     * `swatch-locked` — three that already do not). Every refusal goes
     * through `refuse()`; `announce()` is for everything else.
     */
    tone: 'info' | 'refusal';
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
    | { kind: 'move'; from: Placement; instanceId: string }
    | { kind: 'swatch'; roomId: string; section: 'wall' | 'floor'; previous?: SwatchRef };

/** Re-exported for the T2b call sites; the rule lives in `placement`. */
export { exteriorSize } from '../../../shared/lib/home/placement';

@Injectable({ providedIn: 'root' })
export class HomeEditorStore {
    private readonly save = inject(SaveService);
    private readonly daily = inject(DailyCycleService);
    private readonly sync = inject(SyncService);
    private readonly homes = inject(HomeService);
    private readonly visits = inject(HomeVisitStore);
    private readonly recovery = inject(FurnitureTransferRecovery);

    // ─── state ───

    private readonly _open = signal(false);
    /** The plot scene reads this as the third `isUiCaptured` term. */
    readonly open = this._open.asReadonly();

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

    private readonly _activeRoom = signal(0);
    readonly activeRoomIndex = this._activeRoom.asReadonly();

    readonly room = computed<RoomLayout | undefined>(
        () => this._rooms()[this._activeRoom()],
    );

    private readonly _cursor = signal<Cell>({ x: 0, y: 0 });
    readonly cursor = this._cursor.asReadonly();

    private readonly _rot = signal(0);
    readonly rot = this._rot.asReadonly();

    /** The piece the cursor is carrying, or null when browsing/picking up. */
    private readonly _held = signal<string | null>(null);

    /**
     * The placed piece in hand, when what is carried was LIFTED off the floor
     * rather than taken from the palette — and the room and cell it was
     * lifted from.
     *
     * While it is set the piece is out of `_rooms` (so validity, the slot
     * count and both renderers see the room without it, and the ghost is the
     * only place it is drawn) but NOT out of the save: `homePatch` writes it
     * back at this origin on every persist that is not the move or the
     * put-away itself. A swatch, a garden roll or anything else saved
     * mid-carry therefore writes the room as it was, never a room with a
     * hole where the player's furniture stood. Nothing is debited or credited
     * by a lift, so there is nothing to journal: a closed tab simply reloads
     * the piece where it was.
     */
    private readonly _lifted = signal<Placement | null>(null);
    /** Is the piece in hand one lifted off the floor (a move), not a palette take? */
    readonly lifting = computed(() => this._lifted() !== null);
    readonly heldFurnitureId = this._held.asReadonly();
    readonly heldDef = computed(() => {
        const id = this._held();
        return id ? getFurnitureDef(id) : undefined;
    });

    private readonly _catalogue = signal<CatalogueRow[]>([]);
    readonly catalogue = this._catalogue.asReadonly();

    private readonly _swatches = signal<SwatchRow[]>([]);
    readonly swatches = this._swatches.asReadonly();

    private readonly _announcement = signal<EditorAnnouncement | null>(null);
    readonly announcement = this._announcement.asReadonly();

    private readonly _reconciliationNotice = signal<EditorAnnouncement | null>(null);
    readonly reconciliationNotice = this._reconciliationNotice.asReadonly();
    private announceSeq = 0;

    private readonly _undo = signal<UndoStep | null>(null);
    readonly canUndo = computed(() => this._undo() !== null);

    /**
     * Sets already complete, or already announced, this editor session —
     * `"<room>:<set>"` keys (doc 58 §4.2.1). A completion is said ONCE: a set
     * the room already had when the editor opened is not news, and neither is
     * the same set re-completed after an undo or a pick-up broke it. Seeded
     * on every load, so nothing here is saved; a set is derived from the
     * placements and so is whether it has been heard.
     */
    private announcedSets = new Set<string>();

    /** Monotonic instance counter — never Date.now() (doc 22 §4). */
    private instanceCounter = 0;

    private readonly _saving = signal(false);
    readonly saving = this._saving.asReadonly();

    // ─── derived ───

    /**
     * Live validity of the carried piece at the cursor. The overlay renders
     * this as BOTH a tint and the words "fits"/"blocked", never colour alone
     * (doc 22 §10 / WCAG 1.4.1).
     */
    readonly validity = computed<PlacementResult | null>(() => {
        const held = this._held();
        const room = this.room();
        if (!held || !room) return null;
        const def = getFurnitureDef(held);
        if (!def) return null;
        return validatePlacement(this.contextFor(room), this.candidate(def));
    });

    readonly validityKey = computed(() => {
        const result = this.validity();
        if (!result) return null;
        return result.ok ? 'story.home.editor.fits' : refusalKey(result.reason);
    });

    /** The placed piece under the cursor — what Lift or Put away would take. */
    readonly itemUnderCursor = computed<PlacedItem | undefined>(() => {
        const room = this.room();
        return room ? itemAt(room, this._cursor()) : undefined;
    });

    /** Interior rooms share one cap; the yard has its own (doc 22 §9). */
    readonly slotsUsed = computed(() => {
        const rooms = this._rooms();
        const exterior = this.room()?.id === EXTERIOR_ID;
        return rooms
            .filter(r => (r.id === EXTERIOR_ID) === exterior)
            .reduce((sum, r) => sum + r.placed.length, 0);
    });

    readonly slotsTotal = computed(() =>
        slotCap(this._tier(), this.room()?.id === EXTERIOR_ID),
    );

    /**
     * The active room's furniture sets, every one in table order with its
     * progress — the Sets pane's rows (doc 58 §4.2.1). Derived from the
     * placements, like the room's effects, so it can never disagree with
     * what is on the floor.
     */
    readonly sets = computed<FurnitureSetProgress[]>(() => furnitureSetsIn(this.room()));

    // ─── lifecycle ───

    /**
     * Load the saved home and open the editor. Refuses at tier 0: a tent has
     * no grid to place anything on, and saying so is friendlier than an
     * editor with nowhere to put a chair.
     */
    async openEditor(): Promise<boolean> {
        if (this.refuseWhileSaving()) return false;
        // MP-1 (doc 22 §6): a visitor renders, never writes. The visit store
        // has no write path at all, so this refusal is not the guard — it is
        // the *explanation*, said out loud instead of a dead button.
        if (this.visits.readOnly()) {
            this.refuse('story.home.visit.read-only');
            return false;
        }
        const beforeLoad = this._announcement();
        if (!(await this.load())) {
            this.refuse('story.home.editor.no-room');
            return false;
        }
        // The storage dialog's own rebalance, run once on open: it promotes
        // over-cap deliveries back into usable storage when the storeroom has
        // room for them. A locked copy is one the editor cannot debit, so
        // healing what the cap already allows before drawing the palette beats
        // refusing at the commit. Idempotent, deterministic, and it changes
        // only the usable/locked split — never what the player owns.
        await this.save.normalizeStorageOverflow();
        this._open.set(true);
        if (this._announcement() === beforeLoad || this._announcement()?.tone !== 'refusal') {
            this.announce('story.home.editor.opened');
        }
        return true;
    }

    /**
     * Load the home WITHOUT opening the editor. The plot scene needs the
     * rooms to draw the house whether or not anyone is decorating it, and
     * having one loader means the picture and the editor can never disagree
     * about what is placed where.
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
            // Before the layout and the palette are read, not after: both are
            // built from the same two collections an interrupted transfer left
            // disagreeing, and this is the single loader the plot scene and the
            // editor both come through (doc 22 §5.4).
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
            this._rot.set(0);
            this._held.set(null);
            this._undo.set(null);
            this.instanceCounter = this.highestCounter() + 1;
            this.announcedSets = new Set(this._rooms().flatMap(room => this.completeSetKeys(room)));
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
                before.instanceId === item.instanceId && before.rot !== item.rot,
            )),
        ).map(item => [item.instanceId, item.rot]));
        const ambiguous = [...result.evicted.map(item => item.instanceId), ...corrections.keys()]
            .some(id => !persistedIds.has(id) || rawCounts.get(id) !== 1 || hydratedCounts.get(id) !== 1);
        if (ambiguous) {
            this.refuse('story.home.editor.reconcile-refused');
            return;
        }
        let savedRooms = home.rooms ?? [];
        let returned = 0;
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
                this.repairCommitted();
            }
        } finally {
            if (returned > 0) {
                this._reconciliationNotice.set({
                    key: 'story.home.editor.reconciled',
                    params: { count: String(returned) },
                    tone: 'info',
                    seq: ++this.announceSeq,
                });
            }
        }
        // Only accepted rotations change here; refused/pending evictions keep their originals.
        let changed = false;
        const rooms = savedRooms.map(room => ({
            ...room,
            placed: Array.isArray(room['placed'])
                ? (room['placed'] as Record<string, unknown>[]).map(item => {
                    const rot = corrections.get(String(item?.['instanceId']));
                    if (rot === undefined || rot === item['rot']) return item;
                    changed = true;
                    return { ...item, rot };
                })
                : room['placed'],
        }));
        if (changed) {
            await this.save.updateHome({ rooms });
            this._rooms.update(current => current.map(room => ({
                ...room,
                placed: room.placed.map(item => corrections.has(item.instanceId)
                    ? { ...item, rot: corrections.get(item.instanceId)! } : item),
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
     * Whether the player is standing in the house right now. The plot scene
     * sets it; the overlay reads it to offer "Decorate" — which is how the
     * editor is opened by tap, since a touch device has no F key and no
     * face buttons (doc 22 §5.5).
     */
    private readonly _insideHouse = signal(false);
    readonly insideHouse = this._insideHouse.asReadonly();

    setInsideHouse(inside: boolean): void {
        this._insideHouse.set(inside);
        if (!inside && this._open()) this.close();
    }

    /**
     * Done. Everything is already saved locally; this drops the overlay and
     * offers the finished house to the two visiting layers (doc 22 §6.2):
     * the server copy through the publish throttle — Done, never a placement
     * — and any live visitor standing in the room right now.
     */
    close(): void {
        if (this.refuseWhileSaving()) return;
        this.putLiftedBack();
        this._open.set(false);
        this._held.set(null);
        this._undo.set(null);
        this.homes.markDirty();
        this.visits.notifyHomeChanged();
        this.announce('story.home.editor.closed');
    }

    // ─── cursor and selection ───

    moveCursor(dx: number, dy: number): void {
        if (this.refuseWhileSaving()) return;
        const before = this._cursor();
        const next = this.clamp({ x: before.x + dx, y: before.y + dy });
        if (next.x === before.x && next.y === before.y) return;
        this._cursor.set(next);
    }

    /** Touch: tap a cell to move the cursor there (no drag-only ops, 2.5.7). */
    setCursor(cell: Cell): void {
        if (this.refuseWhileSaving()) return;
        this._cursor.set(this.clamp(cell));
    }

    /** Hover previews the actual pointed cell, including refused room edges. */
    previewAt(cell: Cell): void {
        if (this._saving() || !this._held()) return;
        this._cursor.set(cell);
    }

    selectRoom(index: number): void {
        if (this.refuseWhileSaving()) return;
        if (index < 0 || index >= this._rooms().length) return;
        this._activeRoom.set(index);
        this._cursor.set(this.clamp({ x: 1, y: 1 }));
    }

    /**
     * The next room, wrapping — the pad's and the keyboard's route to the
     * yard, which used to be reachable only by tapping or tabbing to a room
     * button. It says where it went because the canvas changing under a
     * screen reader says nothing; `selectRoom` does not, because the plot
     * scene also calls it for every door the player walks through.
     */
    nextRoom(): boolean {
        if (this.refuseWhileSaving()) return false;
        const rooms = this._rooms();
        if (rooms.length < 2) return false;
        const next = (this._activeRoom() + 1) % rooms.length;
        this.selectRoom(next);
        this.announce('story.home.editor.room-shown', `story.home.room.${rooms[next].id}`);
        return true;
    }

    /** Pick a piece out of the palette; the cursor starts carrying it. */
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
        // A palette take swaps out a lifted piece: it goes back where it was.
        this.putLiftedBack();
        this._held.set(furnitureId);
        this._rot.set(0);
        this.announce('story.home.editor.selected', def.nameKey);
    }

    /**
     * A Sets row's "yes" (doc 58 §4.2.1): pick up the first piece the set is
     * still missing from this room that the player owns, in the set's own
     * order — the panel is the shopping list, and this is the shortcut from
     * the list to the floor. One route for Enter, pad A and a tap, ending in
     * `select`, so it is the palette's take and nothing else.
     *
     * Says why when there is nothing to take: every member already placed,
     * or none of the missing ones in the storeroom or the bag.
     */
    takeFromSet(setId: string): boolean {
        if (this.refuseWhileSaving()) return false;
        const progress = this.sets().find(entry => entry.set.id === setId);
        if (!progress) return false;
        const set = { set: progress.set.nameKey };
        if (progress.missing.length === 0) {
            this.refuse('story.home.editor.sets.all-placed', undefined, undefined, set);
            return false;
        }
        const owned = this.takeableFrom(progress);
        if (!owned) {
            this.refuse('story.home.editor.sets.none-owned', undefined, undefined, set);
            return false;
        }
        this.select(owned);
        return this._held() === owned;
    }

    /**
     * The piece `takeFromSet` would pick up for this row, or undefined when
     * it would refuse. The row names it before the press ("Place Honey
     * Pot"), so a piece landing in hand is never a surprise; one rule here
     * keeps the words and the take from disagreeing.
     */
    takeableFrom(progress: FurnitureSetProgress): string | undefined {
        return progress.missing.find(id => this.ownedCount(id) > 0);
    }

    /**
     * Put the carried piece back without placing it — the "cancel" half of
     * the editor's back button. Nothing is committed, so this is only the
     * held state plus the words for it (the palette row's `aria-pressed`
     * follows `heldFurnitureId` and un-presses itself). A LIFTED piece goes
     * back to the cell it was lifted from, turned the way it was; the save
     * never stopped having it there, so that is memory only too.
     */
    cancelHeld(): void {
        if (this.refuseWhileSaving()) return;
        if (!this._held()) return;
        const lifted = this.putLiftedBack();
        this._held.set(null);
        this._rot.set(0);
        if (lifted) {
            this.announce('story.home.editor.lift-cancelled', getFurnitureDef(lifted.furnitureId)?.nameKey);
            return;
        }
        this.announce('story.home.editor.empty-hands');
    }

    /**
     * Lift the placed piece under the cursor to move it — Enter / pad A /
     * the action bar's "Lift" with empty hands (`confirm`).
     *
     * Moving used to be put away → find it in the palette → take it (which
     * forgot its rotation) → turn it again → place. Now the piece itself is
     * carried, turned the way it stood, and the cursor jumps to its anchor so
     * the ghost starts exactly where the piece was. Nothing is written: see
     * `_lifted` for why a lift needs no save and cannot leave a hole.
     *
     * Refused while something sits ON the piece: a table carried away from
     * its vase would leave the vase standing on nothing.
     */
    lift(): boolean {
        if (this.refuseWhileSaving()) return false;
        // Whatever is already in hand goes back first: a palette piece never
        // left the storeroom, and a lifted one returns to its own cell.
        if (this._held()) {
            this.putLiftedBack();
            this._held.set(null);
            this._rot.set(0);
        }
        const room = this.room();
        const target = this.itemUnderCursor();
        if (!room || !target) {
            this.refuse('story.home.editor.nothing-here');
            return false;
        }
        const def = getFurnitureDef(target.furnitureId);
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
        this._rot.set(target.rot);
        this._cursor.set({ x: target.x, y: target.y });
        this.announce('story.home.editor.lifted', def?.nameKey);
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
        this._rot.set(nextRotation(def, this._rot()));
        this.announce('story.home.editor.rotated', def.nameKey);
    }

    // ─── the four commits ───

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
            const placedRoom = { ...room, placed: [...room.placed, candidate] };
            const rooms = this._rooms().map(r => r.id === room.id ? placedRoom : r);
            this.announce('story.home.editor.saving');
            if (lifted) {
                // A move is ONE layout write and no transfer: the piece was
                // never out of the save, it only changes cell. The new rooms
                // hold its instance, so `homePatch` does not add the origin.
                await this.save.updateHome(this.homePatch(rooms));
                this._rooms.set(rooms);
                this._lifted.set(null);
                this._held.set(null);
                this._rot.set(0);
                this._undo.set({ kind: 'move', from: lifted, instanceId: candidate.instanceId });
                this.sync.markDirty();
                if (!this.announceSetCompleted(placedRoom)) {
                    this.announce('story.home.editor.moved', def.nameKey);
                }
                return true;
            }
            const patch = this.homePatch(rooms);
            if (!(await this.save.placeHomeItem(def.id, patch))) {
                // The debit reads usable storage and the bag. A copy parked in
                // the locked over-cap bin is in neither, so the palette can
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
            if (!this.announceSetCompleted(placedRoom)) {
                this.announce('story.home.editor.placed', def.nameKey);
            }
            return true;
        } catch {
            this.refuse('story.home.editor.save-failed', def.nameKey);
            return false;
        } finally {
            this._saving.set(false);
        }
    }

    /**
     * Aim and place in ONE gesture — the pointer's route (playtest
     * 2026-09-15: "when I pick a piece, it's hard to place it down after
     * picking it up. It just dead clicks a lot").
     *
     * A click on the room used to do nothing but move the cursor, so with a
     * chair in hand the player clicked the floor, watched an outline move,
     * and clicked again. Nothing refused it and nothing said so, which is
     * exactly what a dead click is. The pointer now means what it looks like
     * it means, and it is still ONE commit path: this moves the cursor and
     * calls `place()`, so a mouse cannot do anything Enter and pad A cannot.
     *
     * Out of the room is REFUSED OUT LOUD rather than ignored. `setCursor`
     * clamps, so a click past the edge would otherwise place the piece at the
     * nearest legal cell — a silent placement somewhere the player did not
     * point — and swallowing it instead is the dead click again.
     */
    async placeAt(cell: Cell): Promise<boolean> {
        if (this.refuseWhileSaving()) return false;
        const def = this.heldDef();
        const room = this.room();
        if (!def || !room) {
            this.refuse('story.home.editor.nothing-held');
            return false;
        }
        if (cell.x < 0 || cell.y < 0 || cell.x >= room.w || cell.y >= room.h) {
            this.refuse(refusalKey('out-of-bounds'), def.nameKey);
            return false;
        }
        this._cursor.set(cell);
        return this.place();
    }

    /**
     * "Put away" (the action bar, Delete): send a piece back to the
     * storeroom. A lifted piece in hand goes; otherwise the piece under the
     * cursor does, as "Pick up" always did — with a palette piece still in
     * hand, which never left the storeroom and stays in hand for the next
     * placement.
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
            this._rot.set(0);
            this._undo.set({ kind: 'pick-up', roomId: lifted.roomId, item: lifted.item });
            this.sync.markDirty();
            await this.refreshCatalogue();
            this.announce('story.home.editor.picked-up', def?.nameKey);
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
            this.announce(
                'story.home.editor.picked-up',
                def?.nameKey,
                def ? undefined : { item: target.furnitureId },
            );
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    /**
     * Enter / pad A: places the carried piece; with empty hands it LIFTS the
     * piece under the cursor to move it (the Animal Crossing convention).
     * Storing one is Put away's job, one press away.
     */
    async confirm(): Promise<boolean> {
        return this._held() ? this.place() : this.lift();
    }

    /** Re-skin the active room from an owned swatch (doc 22 §5.3). */
    async applySwatch(swatchId: string): Promise<boolean> {
        if (this.refuseWhileSaving()) return false;
        this._saving.set(true);
        try {
            const room = this.room();
            const def = getSwatchDef(swatchId);
            if (!room || !def) return false;
            if (room.id === EXTERIOR_ID) {
                this.refuse('story.home.editor.no-swatch-outdoors');
                return false;
            }
            if (!this._swatches().some(s => s.swatchId === swatchId)) {
                this.refuse('story.home.editor.swatch-locked', undefined, { item: def.themeName });
                return false;
            }
            const previous = def.section === 'wall' ? room.wallpaper : room.floor;
            this.mutateRoom(room.id, r =>
                def.section === 'wall'
                    ? { ...r, wallpaper: swatchRef(def) }
                    : { ...r, floor: swatchRef(def) },
            );
            this._undo.set({ kind: 'swatch', roomId: room.id, section: def.section, previous });
            await this.persist();
            this.announce(
                def.section === 'wall'
                    ? 'story.home.editor.wallpaper-set'
                    : 'story.home.editor.floor-set',
                // A swatch's display name is not keyed anywhere yet (the palette
                // renders `def.themeName` raw too), so this one still passes the
                // string. It is the same gap, recorded rather than widened.
                undefined,
                { item: def.themeName },
            );
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    /**
     * One level of undo (doc 22 §5.4): the last commit, kept as a reversible
     * diff. Deliberately single-level — a decorating session is dozens of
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
                this._rot.set(0);
            }
            // Undoing a place or a pick-up IS a transfer, so those two cases
            // commit through the journalled paths themselves — which also
            // write the layout. Only the swatch case still needs the blanket
            // persist below; writing the same rooms twice would be harmless
            // but would open a second transfer-shaped window for nothing.
            let committed = false;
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
                    committed = true;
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
                    committed = true;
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
                    committed = true;
                    break;
                }
                case 'swatch': {
                    this.mutateRoom(step.roomId, r =>
                        step.section === 'wall'
                            ? { ...r, wallpaper: step.previous }
                            : { ...r, floor: step.previous },
                    );
                    break;
                }
            }
            if (!committed) await this.persist();
            await this.refreshCatalogue();
            this.announce('story.home.editor.undone');
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    // ─── inventory truth (doc 22 §4) ───

    /**
     * Take one copy out of the player's things. The storeroom comes first —
     * furniture is bulky and that is where the wares counter's deliveries
     * settle — and the bag is the fallback for a piece just bought.
     */
    private async takeFromInventory(itemId: string): Promise<boolean> {
        if (await this.save.consumeFromStorage(itemId, 1)) return true;
        return this.save.removeFromBag(itemId, 1);
    }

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
     * Editor commands pass the layout without the placement. Load-time repairs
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
            // `stuck-in-storage`, not hidden: a palette that quietly dropped
            // the row would leave the player with no way to ask why.
            counts.set(entry.itemId, (counts.get(entry.itemId) ?? 0) + entry.qty + entry.lockedQty);
        }
        for (const entry of bag) {
            counts.set(entry.itemId, (counts.get(entry.itemId) ?? 0) + entry.qty);
        }

        this._catalogue.set(
            [...counts.entries()]
                .filter(([id]) => FURNITURE_REGISTRY[id])
                .map(([id, owned]) => ({
                    furnitureId: id,
                    def: FURNITURE_REGISTRY[id],
                    owned,
                }))
                .sort((a, b) => a.def.label.localeCompare(b.def.label)),
        );

        this._swatches.set(
            [...counts.keys()]
                .map(id => ({ id, def: getSwatchDef(id) }))
                .filter((row): row is { id: string; def: SwatchDef } => !!row.def)
                .map(row => ({ swatchId: row.id, def: row.def }))
                .sort((a, b) => a.def.id.localeCompare(b.def.id)),
        );
    }

    // ─── the garden (doc 31 §2.1, D4) ───

    /**
     * Write one flower's state and save. Returns false when there is no such
     * flower — the caller has already resolved a target, so a miss here means
     * the layout moved under it (an editor commit, a visit ending) and the
     * honest answer is "that did not happen".
     *
     * Deliberately NOT routed through the undo stack: undo walks back the
     * EDITOR's commits (doc 22 §5.4), and watering is not one. Un-watering a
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
     * sync marks for a single morning. It also has to be atomic against the
     * editor: a roll that landed half-applied would leave the yard drawn from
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
        // A seedling is a placement the editor did not make, so its instance
        // counter has to move too — otherwise the next piece placed by hand
        // could collide with a seed bred this morning.
        this.instanceCounter = Math.max(this.instanceCounter, this.highestCounter() + 1);
        await this.persist();
        // Visitors see stages (doc 31 §2.1), so a roll is a layout change like
        // any other: the same two notifications an editor commit sends.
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
                placed: r.placed.map(p => ({ ...p })),
            })),
        };
    }

    private refuseWhileSaving(): boolean {
        if (!this._saving()) return false;
        this.refuse('story.home.editor.saving');
        return true;
    }

    // ─── internals ───

    private hydrateRooms(
        home: { rooms?: Record<string, unknown>[] },
        shapes: { w: number; h: number }[],
    ): RoomLayout[] {
        const saved = new Map<string, Record<string, unknown>>();
        for (const raw of growHomeRooms(this._tier(), home.rooms)) {
            if (typeof raw?.['id'] === 'string') saved.set(raw['id'] as string, raw);
        }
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
        // W5a), not the painted 8×4 rectangle `plot.json` used to carry.
        const yard = exteriorSize(this._tier());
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
            // not crash the editor; drop the row and keep the room.
            if (!def || typeof item.x !== 'number' || typeof item.y !== 'number') continue;
            // Per-instance state through the SAME clamp a peer's layout gets
            // (doc 31 §2.1, D4). Our own save is not more trustworthy than a
            // stranger's in the one way that matters here: it may have been
            // written by a build that knew a stage or a genotype encoding
            // this one does not.
            const state = sanitizeFlowerState(item.state, def.id);
            placed.push({
                instanceId: String(item.instanceId ?? `${def.id}-0`),
                furnitureId: def.id,
                x: item.x,
                y: item.y,
                rot: (item.rot ?? 0) as 0 | 1 | 2 | 3,
                layer: def.layer,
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
        for (const room of this._rooms()) {
            for (const item of room.placed) {
                const tail = Number(item.instanceId.slice(item.instanceId.lastIndexOf('-') + 1));
                if (Number.isFinite(tail)) highest = Math.max(highest, tail);
            }
        }
        return highest;
    }

    private candidate(def: FurnitureDef): PlacedItem {
        const cursor = this._cursor();
        // Bought flowers arrive watered on the same game day as the garden.
        const state = initialFlowerState(def.id, this.daily.current()?.dayKey ?? this.daily.localDay().dayKey);
        return {
            instanceId: `${def.id}-${this.instanceCounter}`,
            furnitureId: def.id,
            x: cursor.x,
            y: cursor.y,
            rot: this._rot() as 0 | 1 | 2 | 3,
            layer: def.layer,
            ...(state ? { state } : {}),
        };
    }

    /** A lifted piece at the cursor, in hand's turn — same instance, same state. */
    private movedCandidate(item: PlacedItem): PlacedItem {
        const cursor = this._cursor();
        return { ...item, x: cursor.x, y: cursor.y, rot: this._rot() as 0 | 1 | 2 | 3 };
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
            ...(exterior ? { blockedGround: this._blockedGround() } : {}),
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

    /** `"<room>:<set>"` for every set the room completes (see `announcedSets`). */
    private completeSetKeys(room: RoomLayout): string[] {
        return furnitureSetsIn(room)
            .filter(progress => progress.complete)
            .map(progress => `${room.id}:${progress.set.id}`);
    }

    /**
     * Say "Set complete" for a set this placement completed and that has not
     * been said this session. A piece is in at most one set
     * (`furniture-sets.config.spec.ts`), so one placement completes at most
     * one, and the line replaces "placed" rather than queueing behind it —
     * the live region is one line, and the piece is on the floor either way.
     */
    private announceSetCompleted(room: RoomLayout): boolean {
        const fresh = furnitureSetsIn(room).find(
            progress => progress.complete && !this.announcedSets.has(`${room.id}:${progress.set.id}`),
        );
        if (!fresh) return false;
        this.announcedSets.add(`${room.id}:${fresh.set.id}`);
        this.announce('story.home.editor.set-complete', undefined, undefined, {
            set: fresh.set.nameKey,
            effect: fresh.set.effectKey,
        });
        return true;
    }

    private announce(
        key: string,
        itemKey?: string,
        params?: Record<string, string>,
        paramKeys?: Record<string, string>,
    ): void {
        this._announcement.set({
            key,
            params,
            ...(itemKey ? { itemKey } : {}),
            ...(paramKeys ? { paramKeys } : {}),
            seq: ++this.announceSeq,
            tone: 'info',
        });
    }

    /**
     * The editor saying no, in words (doc 22 §10 / WCAG 4.1.3).
     *
     * Same channel as `announce`, one flag apart — the overlay draws a
     * refusal differently and must not have to recognise one by its key.
     */
    private refuse(
        key: string,
        itemKey?: string,
        params?: Record<string, string>,
        paramKeys?: Record<string, string>,
    ): void {
        this._announcement.set({
            key,
            params,
            ...(itemKey ? { itemKey } : {}),
            ...(paramKeys ? { paramKeys } : {}),
            seq: ++this.announceSeq,
            tone: 'refusal',
        });
    }
}

/** `rooms` with the piece back in its room — unless some room already holds that instance. */
function withPlacement(rooms: RoomLayout[], placement: Placement): RoomLayout[] {
    const id = placement.item.instanceId;
    if (rooms.some(room => room.placed.some(item => item.instanceId === id))) return rooms;
    return rooms.map(room => room.id === placement.roomId
        ? { ...room, placed: [...room.placed, placement.item] }
        : room);
}
