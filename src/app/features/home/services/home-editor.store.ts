import { reconcileRooms } from '../lib/layout-reconcile';
import { growHomeRooms } from '../../../shared/lib/home-layout/home-growth';
import { Injectable, computed, inject, signal } from '@angular/core';
import { FRIEND_PLOT_CONFIG } from '@singularity/pmd-contracts';
import type { FriendPlot } from '@singularity/pmd-contracts';
import { DailyCycleService } from '../../../core/services/daily-cycle/daily-cycle.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { HomeService } from './home.service';
import { HomeVisitStore } from './home-visit.store';
import { FurnitureTransferRecovery } from './furniture-transfer.recovery';
import { FriendPlotsService } from './friend-plots.service';
import { PlotLoansService } from './plot-loans.service';
import { View2dOnlyService } from './view-2d-only.service';
import { friendLotRoom } from '../config/friend-plots';
import { addCounts, availableFurniture, loanedCounts, placedCounts } from '../lib/plot-loans';
import { plotEditTarget, sameDeed } from '../lib/plot-edit-gate';
import { DECORATE_BLOCK_KEYS, decorateEntry, sameHouseDoor, type DecorateEntry, type HouseDoor } from '../lib/decorate-entry';
import type { PlotEditTarget } from '../lib/plot-edit-gate';
import {
    FURNITURE_REGISTRY,
    getFurnitureDef,
    nextRotation,
} from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { isConvertedPiece } from '../../../shared/config/furniture-old.config';
import {
    getSwatchDef,
    sanitizeSwatchRef,
    swatchRef,
} from '../../../shared/config/swatch-registry';
import type { SwatchDef, SwatchRef } from '../../../shared/config/swatch-registry';
import { compareSwatchFit, swatchOffered } from '../../../shared/config/swatch-fit.config';
import { hiddenIn3d } from '../../../shared/config/flat-furniture-3d.config';
import { SWATCH_FIT_TABLE } from '../../../shared/lib/home-layout/swatch-fit.token';
import { SHOVEL_ITEM_ID, isFlowerRow } from '../../../shared/config/flower-genetics';
import { sanitizeFlowerState, sownBedState } from '../../../shared/lib/garden/garden';
import { headingPose, isGardenPiece, placementCoord, quantizeTile } from '../../../shared/lib/home-snapshot/placement-pose';
import { headingToQuarterTurn, normalizeHeading } from '../../../shared/lib/grid/heading';
import { BALANCE } from '../../../shared/config/balance.config';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import { compareBySet, furnitureSetsIn } from '../lib/furniture-sets';
import type { FurnitureSetProgress } from '../lib/furniture-sets';
import {
    EXTERIOR_ID,
    footprintBox,
    footprintCells,
    PERCH_RULES,
    isNewerLayoutRules,
    isPerched,
    itemAt,
    layerAllowed,
    perchedPlacement,
    refusalKey,
    roomSlotCap,
    roomsForTier,
    savedSize,
    slotCap,
    surfaceHostAt,
    validatePlacement,
    yardShape,
} from '../../../shared/lib/home-layout/placement';
import { snapFreePose } from '../../../shared/lib/home-layout/snap';
import type {
    Cell,
    FootprintBox,
    PlacedItem,
    PlacementResult,
    RoomLayout,
} from '../../../shared/lib/home-layout/placement';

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
 *
 * **Plot mode** (doc 22 §6.4) is the same editor on a friend-plot deed: the
 * viewer's OWN slot, opened from that slot's view on somebody else's road.
 * The rooms become the one lot (clamped to `FRIEND_PLOT_LOT`), the cap is
 * the plot's, the palette is what is not already placed at home or on a
 * deed (`plot-loans.ts`), and every commit is a
 * `PUT /pmd/homes/:host/plots/:slot/layout` instead of a save write — the
 * home's own rooms are set aside untouched and come back on close. Nothing
 * the host owns is ever written, by construction: no plot-mode path reaches
 * `SaveService`.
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
export { exteriorSize } from '../../../shared/lib/home-layout/placement';

/**
 * A deed being decorated, or the last one that was: the server's copy of the
 * lot (what a closed editor still shows) and the version it was read at.
 */
interface PlotSession {
    target: PlotEditTarget;
    room: RoomLayout;
    version: number;
}

/** The home's own editor state, set aside while a plot is being decorated. */
interface HomeStash {
    rooms: RoomLayout[];
    activeRoom: number;
    instanceCounter: number;
}

type WirePlacement = FriendPlot['placed'][number];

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
    /** The network half of plot mode: only a plot editor talks to the plot routes. */
    private readonly plots = inject(FriendPlotsService);
    /** What the editor offers of the owned swatches (#4727). */
    private readonly swatchFit = inject(SWATCH_FIT_TABLE);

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

    /** Yard cells under the art packs' pieces, which are no part of the room's layout. */
    private readonly _coveredGround = signal<ReadonlySet<string>>(new Set());
    readonly coveredGround = this._coveredGround.asReadonly();

    setCoveredGround(cells: ReadonlySet<string>): void {
        this._coveredGround.set(cells);
    }

    /** The cells of the yard nothing new goes on: the terrain's, and the covered. What stands there already stays. */
    readonly closedGround = computed<ReadonlySet<string>>(() => new Set([...this._blockedGround(), ...this._coveredGround()]));

    private readonly _activeRoom = signal(0);
    readonly activeRoomIndex = this._activeRoom.asReadonly();

    readonly room = computed<RoomLayout | undefined>(
        () => this._rooms()[this._activeRoom()],
    );

    private readonly _cursor = signal<Cell>({ x: 0, y: 0 });
    readonly cursor = this._cursor.asReadonly();
    /** The cursor exactly as a pointer last put it (`pointTo`), the very object; null before any. */
    private readonly _pointerCursor = signal<Cell | null>(null);
    /**
     * Is the cursor where a pointer put it (a hover's preview, a tap, a
     * placement), with no key, pad, room switch or other write since? A 3D
     * view holds its camera still while it is (`Camp3dScene.setCursor`):
     * a camera that follows a pointed cursor moves the room under the
     * pointer, and the next click lands a cell off the ghost.
     */
    readonly cursorByPointer = computed(() => {
        const pointed = this._pointerCursor();
        return pointed !== null && pointed === this._cursor();
    });

    private readonly _rot = signal(0);
    readonly rot = this._rot.asReadonly();

    /**
     * The piece in hand's free heading in degrees (doc 73 §2.2), or null
     * when it faces a quarter-turn and `rot` says it all. Set by a Free turn
     * and by lifting a piece that has one; a Snap turn clears it, so Snap
     * writes a placement exactly as it did before doc 73.
     */
    private readonly _heading = signal<number | null>(null);

    /**
     * Free placement (doc 73 §6, owner 2026-11-06): arrows nudge the piece
     * in hand by `BALANCE.homeFreeNudgeTiles`, a turn adds
     * `BALANCE.homeFreeTurnDegrees`, and the pointer places where it points
     * rather than on a cell. Snap is the default and is the editor as it
     * was. Lasts until the editor closes, and is never saved.
     */
    private readonly _free = signal(false);
    readonly freePlacement = this._free.asReadonly();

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
    /**
     * Does the bag hold a Shovel (v2)? Read with the palette
     * (`refreshCatalogue`), because `lift` is sync: moving a flower whole
     * takes a Shovel, and without one a flower is refused (Pick it, or Store
     * it, instead). With one, the lift below already keeps the flower's
     * state, which IS the transplant.
     */
    private readonly _hasShovel = signal(false);
    readonly hasShovel = this._hasShovel.asReadonly();

    /**
     * The Bag drawer (#4474 part 3): the editor's one panel of things to
     * put down, with Furniture, Sets and Wall & floor as its tabs. Open
     * while the editor opens with empty hands; a piece taken into hand
     * closes it (the room is where it goes next), and the Bag button or
     * Back opens it again. Shared by the 2D editor and the docked one, so
     * a switch of view keeps it as it was.
     *
     * The value is a fresh object per opening: `row` is the Furniture row
     * it should land on (the piece just put back), and a reopening while
     * already open is still a change the views can focus on.
     */
    private readonly _bag = signal<{ readonly row: string | null } | null>(null);
    /** Is the Bag drawer open? Never while the editor is closed. */
    readonly bagOpen = computed(() => this._open() && this._bag() !== null);
    /** Each opening of the drawer (a new object), or null while it is shut. */
    readonly bagOpening = computed(() => (this._open() ? this._bag() : null));

    /** Is the piece in hand one lifted off the floor (a move), not a palette take? */
    readonly lifting = computed(() => this._lifted() !== null);
    /** The placed piece in hand when it was lifted, its own state and all (a bed's flower), or null: what the 3D ghost is drawn as. */
    readonly liftedItem = computed<PlacedItem | null>(() => this._lifted()?.item ?? null);
    readonly heldFurnitureId = this._held.asReadonly();
    readonly heldDef = computed(() => {
        const id = this._held();
        return id ? getFurnitureDef(id) : undefined;
    });

    /**
     * Does the piece in hand move and turn in Free steps right now? Free
     * placement is on, a piece is held, and it is not a garden piece: beds
     * and crops always sit on their cell (doc 73 §6, `isGardenPiece`).
     * Empty hands browse by whole tiles in either mode, because what the
     * cursor points at then is a cell.
     */
    readonly fineSteps = computed(() => {
        const def = this.heldDef();
        return this._free() && !!def && !isGardenPiece(def.id);
    });

    /**
     * The held piece's heading in whole degrees, for the HUD line that
     * keeps a free heading visible while 2D draws its nearest quarter-turn
     * (doc 73 §6). Null with empty hands.
     */
    readonly heldHeading = computed<number | null>(() => {
        if (!this._held()) return null;
        return this._heading() ?? this._rot() * 90;
    });

    /** The cell under the cursor: the cursor itself in Snap, the cell its point is in in Free. */
    readonly cursorCell = computed<Cell>(() => {
        const cursor = this._cursor();
        return { x: Math.floor(cursor.x), y: Math.floor(cursor.y) };
    });

    /**
     * Where the piece in hand would stand and how much floor it takes: the
     * candidate's own anchor (a garden piece on its cell, anything else on
     * the 1/16-tile quantum) and its footprint box at its heading, which is
     * what the rules test. Null with empty hands. The plot scene draws the
     * cursor from this, so the outline is the box that is checked.
     */
    readonly heldBox = computed<FootprintBox | null>(() => {
        const def = this.heldDef();
        if (!def) return null;
        const cursor = this._cursor();
        const heading = this._heading();
        return footprintBox(def, {
            x: placementCoord(def, cursor.x),
            y: placementCoord(def, cursor.y),
            rot: this._rot() as PlacedItem['rot'],
            ...(heading !== null ? { heading } : {}),
        });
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
     * The placed piece whose actions are open (#4474's toolbar): the room
     * and instance it was opened on, or null. Read through `pieceMenu`,
     * never directly, because a raw id can outlive its piece.
     */
    private readonly _pieceMenu = signal<{ roomId: string; instanceId: string } | null>(null);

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

    // ─── plot mode (doc 22 §6.4) ───

    /** The deed the slot view on screen belongs to the viewer by, or null. */
    private readonly _plotTarget = signal<PlotEditTarget | null>(null);
    readonly plotTarget = this._plotTarget.asReadonly();
    private readonly _plot = signal<PlotSession | null>(null);
    private readonly _plotEditing = signal(false);
    /** True while the open editor is decorating a friend plot, not the home. */
    readonly plotMode = this._plotEditing.asReadonly();
    private homeStash: HomeStash | null = null;

    /**
     * The lot this deed should be drawn as: the working copy while the
     * editor is open on it, the server's last copy after — so a save made
     * here shows at once, without waiting on anyone's re-read.
     */
    readonly plotView = computed<{ host: number; slot: number; room: RoomLayout } | null>(() => {
        const plot = this._plot();
        if (!plot) return null;
        const room = this._plotEditing() ? this._rooms()[0] ?? plot.room : plot.room;
        return { host: plot.target.host, slot: plot.target.slot, room };
    });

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
        return validatePlacement(this.contextFor(room), this.heldCandidate(def));
    });

    /**
     * Would the piece in hand go on a host's top here (#4859)? A `perch` row
     * aimed inside a host with a free slot; false for anything else, and
     * with empty hands.
     */
    readonly heldOnTop = computed<boolean>(() => {
        const def = this.heldDef();
        if (!def?.perch || !this.room()) return false;
        return isPerched(def, this.heldCandidate(def));
    });

    readonly validityKey = computed(() => {
        const result = this.validity();
        if (!result) return null;
        // Said, not only drawn: a perch piece over a table goes on its top.
        if (result.ok) return this.heldOnTop() ? 'story.home.editor.fits-on-top' : 'story.home.editor.fits';
        return refusalKey(result.reason);
    });

    /** The placed piece under the cursor — what Lift or Put away would take. */
    readonly itemUnderCursor = computed<PlacedItem | undefined>(() => {
        const room = this.room();
        return room ? itemAt(room, this.cursorCell()) : undefined;
    });

    /**
     * The instance id the piece toolbar is open on, or null. VISIBLE, not
     * stored: it is the open menu's piece only while that piece is still
     * the one under the cursor, in the room on screen, with empty hands. A
     * piece put away, undone, packed up, re-read off a plot or lifted can
     * therefore never leave a toolbar pointing at nothing.
     */
    readonly pieceMenu = computed<string | null>(() => {
        const menu = this._pieceMenu();
        if (!menu || !this._open() || this._held()) return null;
        if (this.room()?.id !== menu.roomId) return null;
        return this.itemUnderCursor()?.instanceId === menu.instanceId ? menu.instanceId : null;
    });

    /**
     * Can "Place another" carry one more of the piece under the cursor? It
     * reads the palette's count, so a piece whose last copy stands here (or
     * on a deed) says no before it is pressed.
     */
    readonly canPlaceAnother = computed(() => {
        const target = this.itemUnderCursor();
        return !!target && this.ownedCount(target.furnitureId) > 0;
    });

    /** Interior rooms share one cap; the yard has its own (doc 22 §9). */
    readonly slotsUsed = computed(() => {
        const rooms = this._rooms();
        const exterior = this.room()?.id === EXTERIOR_ID;
        return rooms
            .filter(r => (r.id === EXTERIOR_ID) === exterior)
            .reduce((sum, r) => sum + r.placed.length, 0);
    });

    /**
     * The active bucket's cap (`roomSlotCap`). The yard's is `exteriorSlotCap`
     * over the yard as it stands (#4606): a bought size can raise it above
     * the tier's own.
     */
    readonly slotsTotal = computed(() => {
        if (this._plotEditing()) return FRIEND_PLOT_CONFIG.maxPlacedPerPlot;
        const room = this.room();
        return room ? roomSlotCap(this._tier(), room) : slotCap(this._tier(), false);
    });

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
        // 2D-only mode offers no Decorate (`entry`), and no other way in opens it either.
        if (this.view2d.locked()) return false;
        if (this.refuseWhileSaving()) return false;
        // The one door through MP-1 (doc 22 §6.4): standing in your OWN
        // slot's view on a friend's road. The scene hands the target over
        // only there, so everything else on a visit still refuses below.
        const target = this._plotTarget();
        if (target) return this.openPlot(target);
        // MP-1 (doc 22 §6): a visitor renders, never writes. The visit store
        // has no write path at all, so this refusal is not the guard — it is
        // the *explanation*, said out loud instead of a dead button.
        if (this.visits.readOnly()) {
            this.refuse('story.home.visit.read-only');
            return false;
        }
        const beforeLoad = this._announcement();
        const door = this.doorEpoch;
        if (!(await this.load())) {
            this.refuse('story.home.editor.no-room');
            return false;
        }
        // The player left the room while the home was read: the editor would
        // open with no room under it (`doorEpoch`).
        if (door !== this.doorEpoch) return false;
        // The storage dialog's own rebalance, run once on open: it promotes
        // over-cap deliveries back into usable storage when the storeroom has
        // room for them. A locked copy is one the editor cannot debit, so
        // healing what the cap already allows before drawing the palette beats
        // refusing at the commit. Idempotent, deterministic, and it changes
        // only the usable/locked split — never what the player owns.
        await this.save.normalizeStorageOverflow();
        if (door !== this.doorEpoch) return false;
        // Every session opens in Snap (doc 73 §6): Free is never saved.
        this._free.set(false);
        this._bag.set(this._held() === null ? { row: null } : null);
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
        // The home is being drawn, so no slot view owns the editor now; a
        // lot's mount hands its deed back over after this (doc 22 §6.4).
        this.setPlotTarget(null);
        return this.load();
    }

    private async load(): Promise<boolean> {
        // A load is the home's: a plot left open is put away first, so the
        // rooms read below can never be mistaken for the lot or vice versa.
        this.exitPlot();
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
            this.setTurn(0);
            this._held.set(null);
            this._undo.set(null);
            this._pieceMenu.set(null);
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
                    tone: 'info',
                    seq: ++this.announceSeq,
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
     * the editor may open there, or null where the ground is not theirs to
     * decorate. The plot scene sets it once the room or the yard is staged;
     * the overlay reads it to offer "Decorate" — which is how the editor is
     * opened by tap, since a touch device has no F key and no face buttons
     * (doc 22 §5.5).
     */
    private readonly _door = signal<HouseDoor | null>(null);
    readonly door = this._door.asReadonly();
    /** Whether the player is standing in a room the editor may open on right now. */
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
        this.view2d.locked() ? { kind: 'hidden' } : decorateEntry(this._door(), this._open()));
    /**
     * Which scene last set the door (`setHouseDoor`'s `owner`), so a scene
     * leaving late takes down only its own (`leaveHouse`). Null when nobody
     * in particular did (a spec, the test API, the store's own revoke).
     */
    private houseOwner: object | null = null;
    /** The yard's way in (`setHouseDoor`'s `walkIn`): the scene walks the player through its door. */
    private walkIn: (() => void) | null = null;
    /**
     * Counts doors shut under the player. An `openEditor` whose load spans
     * one does not open: pressed F, then walked out before the save read
     * came back, the editor used to open over the camp outside, with no
     * room under it and the walker held.
     */
    private doorEpoch = 0;
    /**
     * What the player's own close does next (`whenClosed`), once: the yard's
     * Decorate walks them back out to where they stood (`decorate-return.ts`).
     * `owner` is the scene that armed it, so a scene going away late drops
     * only its own (`forgetWhenClosed`).
     */
    private closeReturn: { readonly then: () => void; readonly owner: object | null } | null = null;
    /** The blocked entry's line, said where the player pressed it (the dock), until the door changes. */
    private readonly _doorNotice = signal<{ key: string; params?: Record<string, string>; seq: number } | null>(null);
    readonly doorNotice = this._doorNotice.asReadonly();

    /** The room's door as it always was: open, or no entry at all. */
    setInsideHouse(inside: boolean, owner: object | null = null): void {
        this.setHouseDoor(inside ? { place: 'room', access: 'open' } : null, owner);
    }

    setHouseDoor(door: HouseDoor | null, owner: object | null = null, walkIn: (() => void) | null = null): void {
        const wasInside = this.insideHouse();
        this.houseOwner = owner;
        this.walkIn = door?.place === 'yard' ? walkIn : null;
        if (!sameHouseDoor(this._door(), door)) this._doorNotice.set(null);
        this._door.set(door);
        if (wasInside && !this.insideHouse()) this.doorEpoch++;
        if (!this.insideHouse() && this._open()) {
            // A door shut under the editor is the scene's own way out, never
            // the player's close: whatever it leads to is that scene's.
            this.closeReturn = null;
            this.close();
        }
    }

    /**
     * The player's next close of the editor (Done, the last Back: `close`)
     * runs `then` once it is put away, and only then. A door shut under the
     * editor (`setHouseDoor`) drops it, as does `forgetWhenClosed`. The yard's
     * Decorate arms it, so closing the editor walks the player back out to
     * the spot they pressed it on (owner playtest 2026-11-21).
     */
    whenClosed(then: () => void, owner: object | null = null): void {
        this.closeReturn = { then, owner };
    }

    /** Drop what `whenClosed` armed: `owner`'s only, or whatever is armed with no owner given. */
    forgetWhenClosed(owner?: object): void {
        if (owner !== undefined && this.closeReturn && this.closeReturn.owner !== owner) return;
        this.closeReturn = null;
    }

    /** The door changes under an editor the caller puts away itself. The owner stays. */
    private shutDoor(door: HouseDoor | null): void {
        const wasInside = this.insideHouse();
        if (!sameHouseDoor(this._door(), door)) this._doorNotice.set(null);
        this._door.set(door);
        if (wasInside && !this.insideHouse()) this.doorEpoch++;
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
     * The Decorate entry, pressed (the dock's button, F, the pad's Y): open
     * the editor in the room, walk in from the yard, or say why not. False
     * when there is no entry here at all.
     */
    pressDecorate(): boolean {
        const entry = this.entry();
        switch (entry.kind) {
            case 'hidden':
                return false;
            case 'open':
                void this.openEditor();
                return true;
            case 'walk-in':
                this.walkIn?.();
                return true;
            case 'blocked': {
                const team = this._plotTarget()?.hostName ?? '';
                this._doorNotice.set({
                    key: DECORATE_BLOCK_KEYS[entry.block],
                    ...(entry.block === 'frozen' ? { params: { team } } : {}),
                    seq: (this._doorNotice()?.seq ?? 0) + 1,
                });
                return true;
            }
        }
    }

    /**
     * Open the editor on the Yard: the yard's Decorate walked the player in
     * (`walk-in`), and the room the door led to calls this once it stands.
     */
    async openOnYard(): Promise<boolean> {
        if (!(await this.openEditor())) return false;
        const yard = this._rooms().findIndex(room => room.id === EXTERIOR_ID);
        if (yard >= 0 && this._activeRoom() !== yard) {
            this.selectRoom(yard);
            this.announce('story.home.editor.room-shown', `story.home.room.${EXTERIOR_ID}`);
        }
        return true;
    }

    /**
     * Done. Everything is already saved locally; this drops the overlay and
     * offers the finished house to the two visiting layers (doc 22 §6.2):
     * the server copy through the publish throttle — Done, never a placement
     * — and any live visitor standing in the room right now.
     */
    close(): void {
        if (this.refuseWhileSaving()) return;
        if (this._plotEditing()) {
            // Every plot commit is already on the server, and the host's
            // house did not change, so there is nothing to publish here.
            this.exitPlot();
            this._pieceMenu.set(null);
            this._free.set(false);
            this._open.set(false);
            this.closeReturn = null;
            this.announce('story.home.editor.closed');
            return;
        }
        this._pieceMenu.set(null);
        this.putLiftedBack();
        this._free.set(false);
        this._open.set(false);
        this._held.set(null);
        this._undo.set(null);
        this.homes.markDirty();
        this.visits.notifyHomeChanged();
        this.announce('story.home.editor.closed');
        const after = this.closeReturn;
        this.closeReturn = null;
        after?.then();
    }

    // ─── cursor and selection ───

    /**
     * Arrow presses, `dx`/`dy` of them (one, from a key): whole tiles in
     * Snap, nudges (`BALANCE.homeFreeNudgeTiles`) when the piece in hand
     * moves in Free steps (`fineSteps`).
     *
     * Snap from a point between grid lines — a piece lifted where Free put
     * it, or a cursor Free left there — goes to the next grid line in the
     * direction pressed, so one press in Snap always lands back on the grid.
     * On a whole tile that is the tile beside it, which is the editor as it
     * always was.
     */
    moveCursor(dx: number, dy: number): void {
        if (this.refuseWhileSaving()) return;
        const before = this._cursor();
        const fine = this.fineSteps();
        const step = (at: number, d: number): number => {
            if (d === 0) return at;
            if (fine) return quantizeTile(at + d * BALANCE.homeFreeNudgeTiles);
            return d > 0 ? Math.floor(at) + d : Math.ceil(at) + d;
        };
        const next = this.clamp({ x: step(before.x, dx), y: step(before.y, dy) });
        if (next.x === before.x && next.y === before.y) return;
        this._cursor.set(next);
        this.closeMenuOffPiece();
    }

    /**
     * Touch: tap a cell to move the cursor there (no drag-only ops, 2.5.7).
     * In Free the scene hands over a point rather than a cell, and it lands
     * on the placement quantum.
     */
    setCursor(cell: Cell): void {
        if (this.refuseWhileSaving()) return;
        this.pointTo(this.clamp(this.onQuantum(cell)));
        this.closeMenuOffPiece();
    }

    /**
     * Hover previews the actual pointed cell (or Free's point), including
     * refused room edges. The cell the pointer already holds writes nothing,
     * so a view may ask every frame (`Camp3dViewComponent.framed`).
     */
    previewAt(cell: Cell): void {
        if (this._saving() || !this._held()) return;
        const next = this.onQuantum(cell);
        const now = this._cursor();
        if (this.cursorByPointer() && now.x === next.x && now.y === next.y) return;
        this.pointTo(next);
        this.closeMenuOffPiece();
    }

    /** The cursor, moved by a pointer: `cursorByPointer` holds until anything else moves it. */
    private pointTo(cell: Cell): void {
        this._cursor.set(cell);
        this._pointerCursor.set(cell);
    }

    /**
     * Free placement on or off (doc 73 §6): the editor's key, its pad
     * button and the HUD's toggle all come here, and so does the line a
     * screen reader hears. Nothing in hand moves or turns: the next press
     * steps in the new mode, and a piece already standing between grid
     * lines stays there until it is moved.
     */
    toggleFreePlacement(): void {
        const on = !this._free();
        this._free.set(on);
        this.announce(on ? 'story.home.editor.free-on' : 'story.home.editor.free-off');
    }

    selectRoom(index: number): void {
        if (this.refuseWhileSaving()) return;
        if (index < 0 || index >= this._rooms().length) return;
        this._pieceMenu.set(null);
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
            this._pieceMenu.set(null);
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
        this._pieceMenu.set(null);
        this._held.set(furnitureId);
        this._bag.set(null);
        this.setTurn(0);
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
     * "Place another" (#4474): carry one more of the piece under the
     * cursor, from the storeroom or the bag. It is the palette's take of
     * that row (`select`), so it refuses the same way when none is left
     * (`canPlaceAnother` says so before the press) and a copy taken here is
     * debited only when it is placed.
     */
    placeAnother(): boolean {
        if (this.refuseWhileSaving()) return false;
        const target = this.itemUnderCursor();
        if (!target) {
            this.refuse('story.home.editor.nothing-here');
            return false;
        }
        this.select(target.furnitureId);
        return this._held() === target.furnitureId;
    }

    // ─── the piece toolbar's state (#4474) ───

    /**
     * Open the actions of the placed piece under the cursor — what the
     * toolbar is drawn for. Empty hands only: with a piece in hand the bar
     * is that piece's, and needs no opening. Says why when there is no
     * piece to open it on, in the words Lift and Put away already use.
     */
    openPieceMenu(): boolean {
        if (this.refuseWhileSaving()) return false;
        const room = this.room();
        const target = this.itemUnderCursor();
        if (!this._open() || this._held() || !room || !target) {
            this.refuse('story.home.editor.nothing-here');
            return false;
        }
        this._pieceMenu.set({ roomId: room.id, instanceId: target.instanceId });
        return true;
    }

    /** The toolbar's Close (or Escape): the actions go, the piece stays. */
    closePieceMenu(): void {
        this._pieceMenu.set(null);
    }

    /**
     * Open the Bag drawer (the Bag button, Back with empty hands), landing
     * on `row` in Furniture when it is given. Nothing while the editor is
     * closed.
     */
    openBag(row: string | null = null): void {
        if (!this._open()) return;
        this._bag.set({ row });
    }

    /** Shut the Bag drawer (the Bag button again): the room has the whole view. */
    closeBag(): void {
        this._bag.set(null);
    }

    /**
     * The cursor moved: a menu whose piece it no longer covers closes for
     * good, so walking back onto the piece does not reopen it by surprise.
     */
    private closeMenuOffPiece(): void {
        const menu = this._pieceMenu();
        if (menu && this.itemUnderCursor()?.instanceId !== menu.instanceId) this._pieceMenu.set(null);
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
        const held = this._held();
        const lifted = this.putLiftedBack();
        this._held.set(null);
        this.setTurn(0);
        if (lifted) {
            this.announce('story.home.editor.lift-cancelled', getFurnitureDef(lifted.furnitureId)?.nameKey);
            return;
        }
        // A palette piece goes back into the Bag, so the Bag opens on its row.
        this._bag.set({ row: held });
        this.announce('story.home.editor.empty-hands');
    }

    /**
     * The 3D view's rule for the hand (#4720): a piece 3D draws nothing for
     * (`hiddenIn3d`) cannot be taken from the palette there, so one in hand
     * goes back into the Bag, as `cancelHeld` puts it, and the line says
     * why. A LIFTED one stays in hand: it is already placed, its cells are
     * still its own and the 3D cell pick lifts it, so it can be moved or
     * stored there (the cursor shows its footprint's fill only). Nothing
     * while a save is in flight: the docked editor asks again once it
     * lands. Returns whether a piece went back.
     */
    putBackHiddenIn3d(): boolean {
        const held = this._held();
        if (this._saving() || !held || this._lifted() || !hiddenIn3d({ id: held })) return false;
        this._held.set(null);
        this._pieceMenu.set(null);
        this.setTurn(0);
        this._bag.set({ row: held });
        this.announce('story.home.editor.2d-only');
        return true;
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
        this._pieceMenu.set(null);
        this._lifted.set({ roomId: room.id, item: target });
        this._held.set(target.furnitureId);
        this._bag.set(null);
        this.setTurn(target.rot, target.heading ?? null);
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
        if (this.fineSteps()) {
            const heading = nextFreeHeading(def, this._heading() ?? this._rot() * 90);
            this.setTurn(headingToQuarterTurn(heading), heading);
            // The degrees, because 2D draws only the nearest quarter-turn and
            // the turn would otherwise be invisible as well as unspoken.
            this.announce('story.home.editor.rotated-free', def.nameKey, { degrees: String(heading) });
            return;
        }
        this.setTurn(nextRotation(def, this._rot()));
        this.announce('story.home.editor.rotated', def.nameKey);
    }

    /**
     * Turn the placed piece under the cursor where it stands (#4474's
     * Rotate with empty hands): the next quarter-turn in Snap, the next
     * Free heading step in Free — `rotate`'s rule, from the pose the piece
     * stands at. It is ONE layout write, recorded as a 'move' so undo turns
     * it back, and no inventory transfer; on a deed it is one layout PUT.
     *
     * Never a lift and a place: a turn that does not fit is refused with
     * the placement's own reason and the piece never leaves its cell, so
     * there is no lift to cancel and nothing to say about one. With a
     * piece in hand the turn is that piece's (`rotate`).
     */
    async rotatePlaced(): Promise<boolean> {
        if (this.refuseWhileSaving()) return false;
        if (this._held()) {
            const before = this.heldHeading();
            this.rotate();
            return this.heldHeading() !== before;
        }
        const room = this.room();
        const target = this.itemUnderCursor();
        const def = target ? getFurnitureDef(target.furnitureId) : undefined;
        if (!room || !target || !def) {
            this.refuse('story.home.editor.nothing-here');
            return false;
        }
        if (this.refuseNewerRules(target)) return false;
        if (def.rotations === 1) {
            this.refuse('story.home.editor.no-rotation', def.nameKey);
            return false;
        }
        if (this.carriesLoad(room, target)) {
            this.refuse('story.home.editor.lift-loaded', def.nameKey);
            return false;
        }
        const free = this._free() && !isGardenPiece(def.id);
        const stood = target.heading ?? target.rot * 90;
        const heading = free ? nextFreeHeading(def, stood) : null;
        const { heading: _was, ...rest } = target;
        const turned: PlacedItem = {
            ...rest,
            ...(heading === null
                ? { rot: nextRotation(def, target.rot) as PlacedItem['rot'] }
                : turnPose(def, headingToQuarterTurn(heading), heading)),
        };
        const fits = (lot: RoomLayout) =>
            validatePlacement({ ...this.contextFor(lot), movingInstanceId: target.instanceId }, turned);
        const result = fits(room);
        if (!result.ok) {
            this.refuse(refusalKey(result.reason), def.nameKey);
            return false;
        }
        const say = (saved: 'saved' | 'reapplied' = 'saved') => {
            if (saved === 'reapplied') this.announce('story.home.plots.editor.reapplied', def.nameKey);
            else if (heading !== null) this.announce('story.home.editor.rotated-free', def.nameKey, { degrees: String(heading) });
            else this.announce('story.home.editor.rotated', def.nameKey);
        };
        const swap = (placed: PlacedItem[]) =>
            placed.map(item => item.instanceId === target.instanceId ? turned : item);
        const undo: UndoStep = { kind: 'move', from: { roomId: room.id, item: target }, instanceId: target.instanceId };
        this._saving.set(true);
        try {
            if (this._plotEditing()) {
                const saved = await this.commitPlot(placed => {
                    // Turned where it stands: a piece moved or turned since
                    // (another tab) is not standing there any more.
                    const there = placed.find(item => item.instanceId === target.instanceId);
                    if (!there || there.x !== target.x || there.y !== target.y
                        || there.rot !== target.rot || there.heading !== target.heading) return null;
                    return fits({ ...room, placed }).ok ? swap(placed) : null;
                });
                if (!saved) return false;
                this._undo.set(undo);
                this.keepCursorOn(turned);
                say(saved);
                return true;
            }
            const rooms = this._rooms().map(r => r.id === room.id ? { ...r, placed: swap(r.placed) } : r);
            await this.save.updateHome(this.homePatch(rooms));
            this._rooms.set(rooms);
            this._undo.set(undo);
            this.sync.markDirty();
            this.keepCursorOn(turned);
            say();
            return true;
        } catch {
            this.refuse('story.home.editor.save-failed', def.nameKey);
            return false;
        } finally {
            this._saving.set(false);
        }
    }

    /**
     * A turn can swing a long piece off the cell the cursor was on. The
     * cursor follows it to a cell it still covers, so the turned piece is
     * still the one under the cursor and its toolbar stays open on it.
     */
    private keepCursorOn(item: PlacedItem): void {
        const room = this.room();
        const def = getFurnitureDef(item.furnitureId);
        if (!room || !def || this.itemUnderCursor()?.instanceId === item.instanceId) return;
        const cell = footprintCells(def, item).find(at => itemAt(room, at)?.instanceId === item.instanceId);
        if (cell) this._cursor.set(this.clamp(cell));
    }

    /** The turn in hand: a quarter-turn, and the free heading it rounds from (or none). */
    private setTurn(rot: number, heading: number | null = null): void {
        this._rot.set(rot);
        this._heading.set(heading);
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
        if (this._plotEditing()) return this.placeOnPlot(def);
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
                this.setTurn(0);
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
        this.pointTo(this.onQuantum(cell));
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
        const stored = this._plotEditing()
            ? await this.takeOffPlot(lifted)
            : lifted ? await this.storeLifted(lifted) : await this.storeUnderCursor();
        if (stored) this._pieceMenu.set(null);
        return stored;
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
                this.refuse('story.home.editor.swatch-locked', def.themeKey);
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
                def.themeKey,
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
        const undone = this._plotEditing() ? await this.undoOnPlot() : await this.undoAtHome();
        if (undone) this._pieceMenu.set(null);
        return undone;
    }

    private async undoAtHome(): Promise<boolean> {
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

    // ─── plot mode: decorating my deed on a friend's road (doc 22 §6.4) ───

    /**
     * The scene says whose slot view is on screen: the viewer's own deed
     * (`plotEditTarget`), or null for anything else. Moving to a different
     * deed, or to none, puts an open plot editor away; the same deed with
     * "May decorate" taken away freezes it (`revokePlot`).
     */
    setPlotTarget(target: PlotEditTarget | null): void {
        const previous = this._plotTarget();
        this._plotTarget.set(target);
        if (!sameDeed(previous, target)) {
            if (this._plotEditing() && !this._saving()) {
                this.exitPlot();
                this._open.set(false);
            }
            this._plot.set(null);
            return;
        }
        // Said once, when it changes — not again on every re-read that agrees.
        if (target && !target.mayDecorate && (previous?.mayDecorate || this._plotEditing())) this.revokePlot();
    }

    /**
     * "May decorate" is gone (a refused save, a re-read, or the host's next
     * `homeSnap`): the editor closes, the pieces stay exactly where they
     * stand, and the "Decorate" door shuts. Pack up needs no permission and
     * lives on the sign and in My deeds, so it is untouched.
     */
    revokePlot(): void {
        const target = this._plotTarget();
        if (target?.mayDecorate) this._plotTarget.set({ ...target, mayDecorate: false });
        // The lot is still the player's own: the entry stays, frozen, and says so.
        // Set in place, not through `setHouseDoor`: the editor is put away
        // below without the saving refusal a `close()` mid-save would say.
        if (this._door()?.place === 'room') this.shutDoor({ place: 'room', access: 'frozen' });
        if (this._plotEditing()) {
            this.exitPlot();
            this._open.set(false);
        }
        this.refuse('story.home.plots.editor.frozen', undefined, { team: target?.hostName ?? '' });
    }

    /**
     * Open the editor on my deed. The slot is re-read first, whatever the
     * view was drawn from: the save needs the server's version, and the
     * gate is asked again against the server's answer rather than a copy a
     * peer sent.
     */
    private async openPlot(target: PlotEditTarget): Promise<boolean> {
        if (!target.mayDecorate) {
            this.refuse('story.home.plots.editor.frozen', undefined, { team: target.hostName });
            return false;
        }
        this._saving.set(true);
        try {
            const plots = this.plots;
            const read = await plots.plots(target.host);
            // A re-sent snapshot may have re-issued the same deed meanwhile;
            // only a different deed (or none) means the player moved on.
            if (!sameDeed(this._plotTarget(), target)) return false;
            if (!read.ok) {
                this.refuse(read.outcome.key);
                return false;
            }
            const row = read.plots.find(plot => plot.slot === target.slot) ?? null;
            const fresh = plotEditTarget({
                viewerUserId: plots.viewerId(),
                hostUserId: target.host,
                hostName: target.hostName,
                slot: target.slot,
                plot: row,
            });
            if (!fresh || !row) {
                this.refuse('story.home.plots.editor.not-yours');
                return false;
            }
            this._plotTarget.set(fresh);
            if (!fresh.mayDecorate) {
                this.revokePlot();
                return false;
            }
            this.enterPlot(fresh, friendLotRoom(fresh.slot, row), row.version);
        } finally {
            this._saving.set(false);
        }
        await this.refreshCatalogue();
        this._free.set(false);
        this._bag.set(this._held() === null ? { row: null } : null);
        this._open.set(true);
        this.announce('story.home.plots.editor.opened', undefined, { team: target.hostName });
        return true;
    }

    /** Set the home aside and put the lot in its place, editor state and all. */
    private enterPlot(target: PlotEditTarget, room: RoomLayout, version: number): void {
        if (!this._plotEditing()) {
            this.putLiftedBack();
            this.homeStash = {
                rooms: this._rooms(),
                activeRoom: this._activeRoom(),
                instanceCounter: this.instanceCounter,
            };
        }
        this._plot.set({ target, room, version });
        this._plotEditing.set(true);
        this._rooms.set([room]);
        this._activeRoom.set(0);
        this._cursor.set(this.clamp({ x: Math.floor(room.w / 2), y: Math.floor(room.h / 2) }));
        this.setTurn(0);
        this._held.set(null);
        this._undo.set(null);
        this._pieceMenu.set(null);
        this.instanceCounter = this.highestCounter() + 1;
        this.announcedSets = new Set(this.completeSetKeys(room));
    }

    /** Put the lot away and give the home its own state back. Memory only. */
    private exitPlot(): void {
        if (!this._plotEditing()) return;
        // A lifted piece never left the server's copy, so it goes back to
        // its cell here exactly as it would at home.
        this.putLiftedBack();
        this._plotEditing.set(false);
        const stash = this.homeStash;
        this.homeStash = null;
        this._rooms.set(stash?.rooms ?? []);
        this._activeRoom.set(stash?.activeRoom ?? 0);
        this.instanceCounter = stash?.instanceCounter ?? this.instanceCounter;
        this._held.set(null);
        this._undo.set(null);
        this._pieceMenu.set(null);
        this.setTurn(0);
        void this.refreshCatalogue();
    }

    /** `place()` on the lot: one layout PUT; the piece itself never moves. */
    private async placeOnPlot(def: FurnitureDef): Promise<boolean> {
        this._saving.set(true);
        try {
            const lifted = this._lifted();
            const room = this.room()!;
            if (!lifted && this.ownedCount(def.id) <= 0) {
                this.refuse('story.home.editor.none-left', def.nameKey);
                return false;
            }
            if (!lifted && isFlowerRow(def.id)) await this.daily.resolve();
            const candidate = lifted ? this.movedCandidate(lifted.item) : this.candidate(def);
            const result = validatePlacement(this.contextFor(room), candidate);
            if (!result.ok) {
                this.refuse(refusalKey(result.reason), def.nameKey);
                return false;
            }
            this.announce('story.home.editor.saving');
            const saved = await this.commitPlot(placed => {
                const without = placed.filter(item => item.instanceId !== candidate.instanceId);
                // A move whose piece has gone (packed up elsewhere) is not a
                // move any more; a new piece whose id is taken is not new.
                if (lifted ? without.length === placed.length : without.length !== placed.length) return null;
                const lot = { ...room, placed: without };
                return validatePlacement(this.contextFor(lot), candidate).ok ? [...without, candidate] : null;
            });
            if (!saved) return false;
            if (lifted) {
                this._lifted.set(null);
                this._held.set(null);
                this.setTurn(0);
                this._undo.set({ kind: 'move', from: lifted, instanceId: candidate.instanceId });
                this.announcePlotSaved(saved, 'story.home.editor.moved', def.nameKey);
                return true;
            }
            this.instanceCounter++;
            this._undo.set({ kind: 'place', roomId: room.id, item: candidate });
            this._catalogue.update(rows => rows.map(row => row.furnitureId === def.id
                ? { ...row, owned: Math.max(0, row.owned - 1) } : row)
                .filter(row => row.owned > 0));
            if (!this.ownedCount(def.id)) this._held.set(null);
            if (saved === 'reapplied' || !this.announceSetCompleted(this.room()!)) {
                this.announcePlotSaved(saved, 'story.home.editor.placed', def.nameKey);
            }
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    /**
     * Put away, on the lot: the piece comes off the plot and that is all —
     * it never left the storeroom, so the palette's count comes back by
     * itself (`plot-loans.ts`).
     */
    private async takeOffPlot(lifted: Placement | null): Promise<boolean> {
        this._saving.set(true);
        try {
            const target = lifted?.item ?? this.itemUnderCursor();
            const room = this.room();
            if (!room || !target) {
                this.refuse('story.home.editor.nothing-here');
                return false;
            }
            if (this.refuseNewerRules(target)) return false;
            const def = getFurnitureDef(target.furnitureId);
            if (!lifted && this.carriesLoad(room, target)) {
                this.refuse('story.home.editor.lift-loaded', def?.nameKey);
                return false;
            }
            const saved = await this.commitPlot(placed => {
                const without = placed.filter(item => item.instanceId !== target.instanceId);
                return without.length === placed.length ? null : without;
            });
            if (!saved) return false;
            this._lifted.set(null);
            if (lifted) {
                this._held.set(null);
                this.setTurn(0);
            }
            this._undo.set({ kind: 'pick-up', roomId: lifted?.roomId ?? room.id, item: target });
            await this.refreshCatalogue();
            this.announcePlotSaved(saved, 'story.home.editor.picked-up', def?.nameKey);
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    /** One level of undo on the lot, each step one layout PUT. */
    private async undoOnPlot(): Promise<boolean> {
        this._saving.set(true);
        try {
            const step = this._undo();
            if (!step || step.kind === 'swatch') {
                this.refuse('story.home.editor.nothing-to-undo');
                return false;
            }
            if (this.putLiftedBack()) {
                this._held.set(null);
                this.setTurn(0);
            }
            const id = step.kind === 'move' ? step.instanceId : step.item.instanceId;
            if (step.kind === 'pick-up' && this.ownedCount(step.item.furnitureId) <= 0) {
                this.refuse('story.home.editor.nothing-to-undo');
                return false;
            }
            const saved = await this.commitPlot(placed => {
                const without = placed.filter(item => item.instanceId !== id);
                if (step.kind === 'place') return without.length === placed.length ? null : without;
                const back = step.kind === 'move' ? step.from.item : step.item;
                if (step.kind === 'move' ? without.length === placed.length : without.length !== placed.length) return null;
                const lot = { ...this.room()!, placed: without };
                return validatePlacement(this.contextFor(lot), back).ok ? [...without, back] : null;
            });
            if (!saved) return false;
            this._undo.set(null);
            await this.refreshCatalogue();
            this.announcePlotSaved(saved, 'story.home.editor.undone');
            return true;
        } finally {
            this._saving.set(false);
        }
    }

    /**
     * Send one change to my deed (`FriendPlotsService.saveLayout`) and make
     * the lot on screen the server's answer.
     *
     * `apply` is the change as a function of the pieces it lands on, so a
     * 409 is re-read and the SAME change reapplied on the newer copy; a
     * change that no longer fits there is refused out loud and the newer
     * copy is shown instead. A refused permission freezes the plot. After
     * a save, a live host is told (`plotDirty`) so its next `homeSnap` —
     * the only thing other peers draw — carries the change.
     */
    private async commitPlot(apply: (placed: PlacedItem[]) => PlacedItem[] | null): Promise<'saved' | 'reapplied' | false> {
        const plot = this._plot();
        if (!plot) return false;
        const { target } = plot;
        let sent: PlacedItem[] | null = null;
        const result = await this.plots.saveLayout(
            target.host,
            target.slot,
            { placed: plot.room.placed.map(toWire), version: plot.version },
            placed => {
                sent = apply(lotFromWire(target.slot, placed).placed);
                return sent ? sent.map(toWire) : null;
            },
        );
        // The deed or the editor moved on while the request was out.
        if (this._plot()?.target !== target || !this._plotEditing()) return false;
        const outcome = result.outcome;
        if (outcome.code === 'success') {
            const room = result.plot ? lotFromWire(target.slot, result.plot.placed) : { ...plot.room, placed: sent ?? [] };
            // A failed deeds re-read leaves the new version unknown. Guess
            // the next one: a wrong guess is a 409, and a 409 heals itself.
            const version = result.plot?.version ?? plot.version + 1;
            this._plot.set({ target, room, version });
            // The caller clears the hand in the same tick: every commit made
            // while carrying is the move or the put-away of that very piece.
            this._rooms.set([room]);
            this.visits.notifyPlotSaved(target.slot, version);
            return result.reapplied ? 'reapplied' : 'saved';
        }
        if (outcome.code === 'decoration-forbidden' || result.plot?.mayDecorate === false) {
            if (result.plot) this.showServerPlot(target, result.plot.placed, result.plot.version);
            this.revokePlot();
            return false;
        }
        if (result.conflict && result.plot) {
            this.showServerPlot(target, result.plot.placed, result.plot.version);
            this.refuse('story.home.plots.editor.conflict');
            return false;
        }
        if (outcome.code === 'not-plot-owner' || outcome.code === 'plot-gone') {
            // The deed is gone (evicted, given up elsewhere): nothing here is mine.
            this.refuse(outcome.key);
            this.exitPlot();
            this._open.set(false);
            this.shutDoor(null);
            return false;
        }
        this.refuse(outcome.code === 'stale' ? 'story.home.plots.outcome.offline' : outcome.key);
        return false;
    }

    /** Show the server's copy of my lot — what is there, not what I meant. */
    private showServerPlot(target: PlotEditTarget, placed: FriendPlot['placed'], version: number): void {
        const room = lotFromWire(target.slot, placed);
        this._plot.set({ target, room, version });
        this._lifted.set(null);
        this._held.set(null);
        this.setTurn(0);
        this._undo.set(null);
        this._rooms.set([room]);
        void this.refreshCatalogue();
    }

    /** The commit's own line, or the one that says it landed on a newer copy. */
    private announcePlotSaved(saved: 'saved' | 'reapplied', key: string, itemKey?: string): void {
        if (saved === 'reapplied') this.announce('story.home.plots.editor.reapplied', itemKey);
        else this.announce(key, itemKey);
    }

    /**
     * Pieces standing on deeds right now: the loan list, with the deed under
     * edit counted from the working copy (and the piece in hand, which never
     * left it) rather than from the list's older copy.
     */
    private piecesOnDeeds(): Map<string, number> {
        const plot = this._plotEditing() ? this._plot() : null;
        if (!plot) return this.loans.loaned();
        const lot = this._rooms()[0]?.placed ?? [];
        const lifted = this._lifted()?.item;
        return addCounts(
            loanedCounts(this.loans.deeds(), { host: plot.target.host, slot: plot.target.slot }),
            placedCounts(lifted ? [...lot, lifted] : lot),
        );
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
        const plotting = this._plotEditing();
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
        this._hasShovel.set(bag.some(entry => entry.itemId === SHOVEL_ITEM_ID && entry.qty > 0));
        // The loan (doc 22 §6.4): what stands on a friend's plot is still in
        // the storeroom, and is not free to place twice. A plot editor counts
        // its own deed from the working copy, which is newer than the list.
        const available = availableFurniture(counts, this.piecesOnDeeds());
        // The mode may have changed while the save was read; the catalogue
        // is the one the editor is in now, so a stale read is dropped.
        if (plotting !== this._plotEditing()) return;

        this._catalogue.set(
            [...available.entries()]
                .filter(([id]) => FURNITURE_REGISTRY[id])
                .map(([id, owned]) => ({
                    furnitureId: id,
                    def: FURNITURE_REGISTRY[id],
                    owned,
                }))
                // Grouped by set, in the sets table's order, so a set's
                // pieces sit together; then by label, and the pieces in no
                // set last (#4820 part 5). One flat list still: the cursor
                // walks it row by row, and each row names its set in words.
                .sort((a, b) => compareBySet(a.furnitureId, b.furnitureId) || a.def.label.localeCompare(b.def.label)),
        );

        // What the fit table does not offer (#4727) is left out, so it cannot
        // be applied; it stays owned (and sells back at the Wares counter),
        // and a room already wearing one keeps it, undo included.
        this._swatches.set(plotting ? [] :
            [...counts.keys()]
                .map(id => ({ id, def: getSwatchDef(id) }))
                .filter((row): row is { id: string; def: SwatchDef } => !!row.def)
                .filter(row => swatchOffered(row.def, this.swatchFit))
                .map(row => ({ swatchId: row.id, def: row.def }))
                .sort((a, b) => compareSwatchFit(a.def, b.def, this.swatchFit)),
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
        // A flower on a friend's plot is not the home's garden to water.
        if (this._plotEditing()) return false;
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
        // The garden refuses while visiting, and plot mode only exists on a
        // visit; were a roll ever to land here anyway, the lot is not the
        // yard it was rolled for, and writing it into `pmdHome` would be.
        if (this._plotEditing()) return;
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
        // The rooms are the lot in plot mode, never the home (see the header).
        if (this._plotEditing()) return;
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
            // not crash the editor; drop the row and keep the room.
            if (!def || typeof item.x !== 'number' || typeof item.y !== 'number') continue;
            // A row laid out under newer placement rules (#4859) is kept
            // exactly as stored: its layer, its height, every field this
            // build has never heard of. Normalizing it here is what would
            // undo a looser rule the next time this device saves. The editor
            // refuses to lift, turn or put one away (`refuseNewerRules`).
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
     * piece from the palette or the lifted one, set on a host's top when it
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

    /**
     * The turn a placement is written with: `rot`, and a `heading` only
     * when the hand has a free one (doc 73 §2.2), read by the same rule as
     * a stored row (`headingPose`). A quarter-turn writes no heading, so
     * Snap's rows are exactly the rows every build before doc 73 wrote.
     */
    private turnInHand(def: FurnitureDef): Pick<PlacedItem, 'rot' | 'heading'> {
        return turnPose(def, this._rot(), this._heading());
    }

    /**
     * A pointed point on the placement quantum in Free, pulled flush onto a
     * room edge, the back wall line or a neighbor's edge within
     * `BALANCE.homeFreeSnapTiles` when the rules accept it there
     * (`snapFreePose`, #4859); a cell (already whole) as it is in Snap.
     *
     * Only a POINTED position comes here (`setCursor`, `previewAt`,
     * `placeAt`: pointer, touch and the 3D drag). `moveCursor`'s nudges stay
     * exact 1/16 steps, so a key or pad press moves exactly what it says.
     */
    private onQuantum(cell: Cell): Cell {
        if (!this.fineSteps()) return cell;
        const point = { x: quantizeTile(cell.x), y: quantizeTile(cell.y) };
        const def = this.heldDef();
        const room = this.room();
        if (!def || !room) return point;
        const { room: _room, ...rules } = this.contextFor(room);
        const snapped = snapFreePose(room, def, { ...point, ...this.turnInHand(def) }, this._lifted()?.item.instanceId, rules);
        return { x: snapped.x, y: snapped.y };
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
        if (this._plotEditing()) {
            // The lot is its own bucket at the plot's cap, on plain ground:
            // the home yard's terrain veto is about a different piece of map.
            return { room, tier: this._tier(), placedInBucket: room.placed.length, cap: FRIEND_PLOT_CONFIG.maxPlacedPerPlot };
        }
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
            ...(exterior ? { blockedGround: this._blockedGround(), coveredGround: this._coveredGround() } : {}),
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

/**
 * The next Free heading clockwise from `from`: `BALANCE.homeFreeTurnDegrees`
 * on, past any heading whose nearest quarter-turn the piece has no art for
 * (a two-way fence skips its back), because a placement's `rot` must be one
 * of its `rotations` and `rot` is the heading's quarter-turn. One rule for
 * the piece in hand and the piece turned where it stands.
 */
function nextFreeHeading(def: FurnitureDef, from: number): number {
    let heading = from;
    for (let turn = 0; turn < 360; turn += BALANCE.homeFreeTurnDegrees) {
        heading = normalizeHeading(heading + BALANCE.homeFreeTurnDegrees);
        if (headingToQuarterTurn(heading) < def.rotations) return heading;
    }
    return 0;
}

/**
 * The turn a placement is written with: `rot`, and a `heading` only when
 * there is a free one (doc 73 §2.2), read by the same rule as a stored row
 * (`headingPose`). A quarter-turn writes no heading, so Snap's rows are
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

/** A wire layout as the lot it is drawn on: sanitised and clamped like any other player's. */
function lotFromWire(slot: number, placed: FriendPlot['placed']): RoomLayout {
    // `friendLotRoom` is the one reader; the owner only says "sold".
    return friendLotRoom(slot, { owner: SOLD, placed });
}

/** `friendLotRoom` reads a sold lot by its owner being present, never by who. */
const SOLD = { userId: 0, teamName: '', alias: '', aliasAvatar: '', leaderSpecies: null, rankTier: 1 };

/** A placed piece in the wire's shape: state only when it is a whole state. */
function toWire(item: PlacedItem): WirePlacement {
    const { state, ...rest } = item;
    return state?.genes !== undefined && state.stage !== undefined
        ? { ...rest, state: { ...state, genes: state.genes, stage: state.stage } }
        : rest;
}
