import { inject } from '@angular/core';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { firstValueFrom } from 'rxjs';
import { utcDayKey } from '@singularity/pmd-contracts';
import { DistrictScene } from '../district/district.scene';
import type { DistrictStationDef } from '../district/district-stations';
import type { DistrictDescriptor } from '../district/district-descriptor';
import { districtCacheKey } from '../district/district-descriptor';
import type { MapPoint } from '../district/district-map';
import { TableProp } from '../hub-world/table-prop';
import { buildInteriorSet, INTERIOR_DEPTHS } from '../plot/interior-set';
import type { InteriorSet } from '../plot/interior-set';
import { atlasSwatch } from '../../../shared/config/swatch-registry';
import type { SwatchRef } from '../../../shared/config/swatch-registry';
import { DUNGEON_SPAWN_TABLES } from '../../../shared/config/dungeon-spawn-tables.generated';
import type { CellKind } from '../../../shared/config/restaurant/blueprints';
import { DungeonLoaderService } from '../../../shared/lib/dungeon/dungeon-renderer/dungeon-loader.service';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { activeGamepad, padButtonPressed, padVector } from '../../../shared/lib/input/gamepad-poll';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { gridOf, initKitchen, kitchenHash, stepKitchen } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenSetup, KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import { chefCell } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../../../shared/lib/kitchen/kitchen-protocol';
import { kitchenRunId } from '../../../shared/lib/kitchen/kitchen-protocol';
import { parseKitchenIntent, parseRestaurantCheckpoint, parseTickInput } from '../../../shared/lib/kitchen/kitchen-parse';
import { checkpointOf } from '../../../shared/lib/kitchen/kitchen-run';
import type { RestaurantCheckpoint } from '../../../shared/lib/kitchen/kitchen-run';
import { cafeLevel, unlockedDishes } from '../../../shared/lib/economy/restaurant-records';
import type { PmdRestaurantRecord, RestaurantPayout } from '../../../shared/lib/economy/restaurant-records';
import { cafeStyle } from '../../../shared/lib/economy/restaurant-rewards';
import type { CafeCosmeticDef } from '../../../shared/config/restaurant-quests.config';
import { SpindaShopComponent } from '../../../shared/components/overlays/restaurant/spinda-shop/spinda-shop.component';
import type { SpindaShopChoice } from '../../../shared/components/overlays/restaurant/spinda-shop/spinda-shop.component';
import { RestaurantSummaryComponent } from '../../../shared/components/overlays/restaurant/summary/restaurant-summary.component';
import { runSummaryOf } from '../../../shared/components/overlays/restaurant/summary/restaurant-summary.model';
import type {
    RestaurantSummaryData,
    RestaurantSummaryPay,
} from '../../../shared/components/overlays/restaurant/summary/restaurant-summary.model';
import { RestaurantHudStore } from '../../../shared/components/overlays/restaurant/hud/restaurant-hud.store';
import { RestaurantResultsComponent } from '../../../shared/components/overlays/restaurant/results/restaurant-results.component';
import { resultsSummary } from '../../../shared/components/overlays/restaurant/results/restaurant-results.model';
import type {
    RestaurantResultsChoice,
    RestaurantResultsData,
} from '../../../shared/components/overlays/restaurant/results/restaurant-results.model';
import { RestaurantRecordsService } from '../../services/restaurant/restaurant-records.service';
import { WardrobeOwnershipService } from '../../services/wardrobe/wardrobe-ownership.service';
import { parseAccessoryIds } from '../../../shared/config/accessories.config';
import type { PmdRosterEntry } from '../../services/database/database.service';
import type { PeerPresence } from '../../services/party/party-session.service';
import type { RestaurantStart } from '../../services/restaurant/restaurant-lobby';
import { checkpointEntriesOf, unlocksOfRecord } from '../../services/restaurant/restaurant-lobby';
import { RestaurantLobbyService } from '../../services/restaurant/restaurant-lobby.service';
import { RestaurantLobbyDialogComponent } from '../../../shared/components/restaurant-lobby/restaurant-lobby-dialog.component';
import { AudioSettingsDialogComponent } from '../../../shared/components/dialog/audio-settings-dialog/audio-settings-dialog.component';
import { RestaurantTitleComponent } from '../../../shared/components/overlays/restaurant/title/restaurant-title.component';
import { titleDataOf } from '../../../shared/components/overlays/restaurant/title/restaurant-title.model';
import type {
    RestaurantTitleChoice,
    RestaurantTitleData,
} from '../../../shared/components/overlays/restaurant/title/restaurant-title.model';
import { RestaurantDayCardComponent } from '../../../shared/components/overlays/restaurant/day-card/restaurant-day-card.component';
import { dayCardOf } from '../../../shared/components/overlays/restaurant/day-card/restaurant-day-card.model';
import type { DayCardView } from '../../../shared/components/overlays/restaurant/day-card/restaurant-day-card.model';
import { RestaurantRecordsBoardComponent } from '../../../shared/components/overlays/restaurant/records/restaurant-records-board.component';
import { recordsBoardOf } from '../../../shared/components/overlays/restaurant/records/restaurant-records-board.model';
import type { RecordsBoardView } from '../../../shared/components/overlays/restaurant/records/restaurant-records-board.model';
import { RestaurantPauseComponent } from '../../../shared/components/overlays/restaurant/pause/restaurant-pause.component';
import { pauseConfirmOf, pauseDataOf } from '../../../shared/components/overlays/restaurant/pause/restaurant-pause.model';
import type {
    RestaurantPauseChoice,
    RestaurantPauseData,
} from '../../../shared/components/overlays/restaurant/pause/restaurant-pause.model';
import type {
    RestaurantLobbyDialogData,
    RestaurantLobbyResult,
} from '../../../shared/components/restaurant-lobby/restaurant-lobby-dialog.component';
import { dailySpecial } from './daily-special';
import { KitchenLoopback } from './kitchen-loopback';
import type { KitchenDriver } from './kitchen-driver';
import { PartyKitchen } from './kitchen-driver';
import { RestaurantSessionService } from '../../services/restaurant/restaurant-session.service';
import { keyVector, moveDirFor } from './kitchen-move-input';
import { KitchenView } from './kitchen-view';
import type { KitchenLayer, KitchenLayerContext } from './kitchen-layers';
import type { KitchenGrid } from '../../../shared/lib/kitchen/kitchen-grid';
import { createStationsLayer } from './stations';
import { createCustomersLayer } from './customers';
import { createPlanningLayer } from './planning';
import { RestaurantPlanningService } from '../../services/restaurant/restaurant-planning.service';
import { needsTutorial, tutorialSetup, TUTORIAL_PITCH } from './tutorial/tutorial-shift';
import { createRadioLayer } from './radio';
import { createCosmeticsLayer } from './cosmetics';
import { createFxLayer } from './fx';
import { runPlaylist } from './radio/radio-track';
import { createModifiersLayer } from './modifiers';
import {
    DEFAULT_PALETTE_DUNGEON,
    ROOM_CELL_PX,
    paletteFor,
    restaurantDescriptor,
    restaurantLayout,
    restaurantMap,
    nearestLobbyCell,
    recordsBoardWall,
    restaurantStations,
    standOnCell,
} from './restaurant-map';
import type { RestaurantLayout, RestaurantPalette, RestaurantStationKey } from './restaurant-map';

/** An i18n line's params, as the strings `storyText` takes. */
function stringParams(params: Record<string, string | number>): Record<string, string> {
    return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)]));
}

/** The results of a day nobody here is paid for: a spectator's, or one whose save would not write. */
const UNPAID: RestaurantPayout = {
    share: 0,
    capped: 0,
    fresh: false,
    paid: 0,
    bank: null,
    run: null,
    stale: 0,
    starItem: null,
    levelBefore: 0,
    levelAfter: 0,
    newBest: false,
};

/** Scene data: which room to draw. Everything is optional — the Grounds' door passes only `from`. */
export interface RestaurantSceneData {
    from?: string;
    /** Layout to stand in (R3's lobby picks it). Default: the Diner. */
    blueprintId?: string;
    /** Dungeon whose walls and floor paint the room. Default: Tiny Woods. */
    paletteDungeon?: string;
    /**
     * A service the lobby dealt for a DIFFERENT room than the one on screen
     * (R3): the scene rebuilds in the chosen layout and palette, then starts it.
     */
    pendingStart?: KitchenSetup;
    /** `pendingStart` came off the chef's table: the table host frames it (§3.8). */
    pendingParty?: KitchenParty;
}

/** A service dealt at the shared table rather than Solo: synced, framed by `hostId` from tick 0. */
export interface KitchenParty {
    hostId: string;
}

/** What `__pmdTestApi.restaurantState()` returns — a copy, never the live state (doc 45 §8.5). */
export interface RestaurantStateSnapshot {
    phase: KitchenState['phase'] | 'lobby';
    tick: number;
    hash: number;
    desyncs: number;
    isHost: boolean;
    /** The loopback (Solo, the tutorial) rather than a party's synced session. */
    solo: boolean;
    blueprintId: string;
    palette: string;
    chefs: KitchenState['chefs'];
    orders: KitchenState['orders'];
    score: KitchenState['score'];
    served: number;
    lost: number;
    /** Customers the machine is simulating right now (drawn by R5). */
    customers: number;
    /** The run's day and status and the radio's dial (§13, §16.1) — null outside a run. */
    run: { id: string; day: number; status: string; radioAt: number } | null;
}

const DEFAULT_BLUEPRINT = 'diner';

/**
 * The blueprint's static cells, as flat colour — what the room IS before
 * anything is on its counters. R4's `stations/` layer draws the real station
 * art over these; until it lands they are what makes the Diner read as a
 * kitchen and a dining room rather than a floor with walls.
 */
const CELL_FILL: Partial<Record<CellKind, { fill: number; edge: number }>> = {
    counter: { fill: 0xb88a5a, edge: 0x6e4a2a },
    stoveSlot: { fill: 0xb88a5a, edge: 0x6e4a2a },
    boardSlot: { fill: 0xb88a5a, edge: 0x6e4a2a },
    pass: { fill: 0xc9a06a, edge: 0x6e4a2a },
    crate: { fill: 0x9a6b3e, edge: 0x4f3219 },
    stove: { fill: 0x3d3f46, edge: 0x1d1e22 },
    board: { fill: 0xe0c89a, edge: 0x6e4a2a },
    rack: { fill: 0xd7dde2, edge: 0x6c747a },
    sink: { fill: 0x7fa6c2, edge: 0x3b5566 },
    bin: { fill: 0x55605a, edge: 0x2a302c },
    press: { fill: 0xe6b64a, edge: 0x7a5a1a },
    table: { fill: 0x8d6e4a, edge: 0x53381f },
};
const WALL_FLAT = 0x6b5a48;

/**
 * A café tablecloth (§16.4) over a table cell: a palette choice on the
 * block the room already draws, with a hem so it reads as cloth on wood.
 */
function drawTablecloth(g: Phaser.GameObjects.Graphics, x: number, y: number, cloth: CafeCosmeticDef): void {
    const [base, mark] = cloth.colours;
    const inset = 1.5;
    const size = ROOM_CELL_PX - inset * 2;
    g.fillStyle(base, 1).fillRect(x + inset, y + inset, size, size);
    if (cloth.pattern === 'check') {
        const step = size / 4;
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 4; j++) {
                if ((i + j) % 2 === 0) g.fillStyle(mark, 0.8).fillRect(x + inset + i * step, y + inset + j * step, step, step);
            }
        }
    } else if (cloth.pattern === 'berry') {
        for (const [dx, dy] of [[4, 4], [11, 5], [6, 11], [12, 12]] as const) {
            g.fillStyle(mark, 1).fillCircle(x + dx, y + dy, 1.4);
        }
    }
    g.lineStyle(1, mark, 1).strokeRect(x + inset + 0.5, y + inset + 0.5, size - 1, size - 1);
}
const PATH_TINT = { colour: 0x5a3a28, alpha: 0.18 };
const SEAT_COLOUR = 0x7a5536;
const DOORMAT_COLOUR = 0x3a2c20;

/**
 * Spinda's Café (doc 45 §4.1) — one scene, two modes.
 *
 * **Lobby.** The ordinary district walker in a generated room: the chosen
 * blueprint drawn in a cleared dungeon's walls and floor, Spinda at the
 * front of the room, the chef's table at the back, presence ghosts for
 * anybody else in the party who walked in, and the door out onto the Guild
 * Grounds. The district plumbing does all of it; this file states the room
 * (`restaurant-map.ts`) and what the two walk-ups do.
 *
 * **Service.** The walker's body and the presence ghosts are SUSPENDED —
 * presence at a 3 s cadence is far too slow to draw a teammate chopping —
 * and every chef, own included, is drawn by `KitchenView` from the
 * machine's state. The machine is driven through a `KitchenDriver`: solo,
 * `KitchenLoopback` (this client hosts, the wire is a queue in memory); a
 * start dealt at the shared table, `PartyKitchen` over R6's synced session.
 * Moving is the walker's own three input worlds reduced to the wire's `mv`
 * (`kitchen-move-input.ts`); the layers (`kitchen-layers.ts` — stations,
 * customers, radio, planning, modifiers, fx, cosmetics) are built here and
 * handed the same frames. At `ended` the walker is put back where the
 * machine left the chef.
 *
 * The title card starts a solo run directly; the chef's table is the lobby
 * (R3), Solo or together.
 *
 * **Doors closed (R7).** At `ended` the local chef's day is settled
 * (`RestaurantRecordsService.settle` — paid now, or banked in a run) and the
 * results dialog opens over the final state. *Continue* is the lobby, or in
 * a live run the host's `next` into planning (where the checkpoint is
 * saved); *Leave* walks out of the door — after the checkpoint, in a run.
 * The DOM HUD reads what this scene publishes to `RestaurantHudStore`.
 *
 * **Spinda's tutorial shift** (§5.3) is the kitchen's gate: until it is
 * worked, both walk-ups offer it instead, and finishing it writes the
 * café's beat.
 */
export class RestaurantScene extends DistrictScene {
    protected override readonly resolvesDescriptorLate = true;

    private readonly dungeonLoader = inject(DungeonLoaderService);
    private readonly hud = inject(RestaurantHudStore);
    private readonly records = inject(RestaurantRecordsService);
    private readonly wardrobeOwnership = inject(WardrobeOwnershipService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly planning = inject(RestaurantPlanningService);
    private readonly lobby = inject(RestaurantLobbyService);
    private readonly kitchenSession = inject(RestaurantSessionService);

    private blueprintId = DEFAULT_BLUEPRINT;
    private palette: RestaurantPalette = paletteFor(DEFAULT_PALETTE_DUNGEON);
    private layout: RestaurantLayout = restaurantLayout(DEFAULT_BLUEPRINT);
    private leaderDexId = '0001';
    /** A service to start as soon as the rebuilt room is ready (`RestaurantSceneData.pendingStart`). */
    private pendingStart?: KitchenSetup;
    private pendingParty?: KitchenParty;

    private roomSet?: InteriorSet;
    private roomObjects: Phaser.GameObjects.GameObject[] = [];
    private chefTable?: TableProp;

    /** The running service, if any. */
    private kitchen?: KitchenDriver;
    /** The last service to end, kept so its final state stays readable (results, tests). */
    private lastKitchen?: KitchenDriver;
    private view?: KitchenView;
    private layers: KitchenLayer[] = [];
    /** The radio among `layers` — kept across a grid rebuild (`buildLayers`). */
    private radio?: KitchenLayer;
    /** The grid the room and the grid-bound layers were drawn for — a buy or a layout commit replaces it. */
    private layerGrid?: KitchenGrid;
    /** The cells the room's flat colour is drawn from: the blueprint's, or a run's re-organised room. */
    private roomKinds?: readonly CellKind[];
    /** Detach the planning seam's host-input sink. */
    private detachPlanning?: () => void;
    private lastMove: KitchenDir = 0;
    /** The one-day service's pay-once id (`kitchenRunId(seed)`); a run keys itself per day. */
    private serviceKey = '';
    /** The running service is Spinda's tutorial shift. */
    private tutorialShift = false;
    /** The day already settled (a service key or `runId:day`), so a frozen `ended` settles once. */
    private settledKey?: string;
    /** The run day whose planning checkpoint is saved. */
    private checkpointKey?: string;
    /** *Leave* on a live run's results: walk out once planning's checkpoint is saved. */
    private leaveAtPlanning = false;
    /** The run whose summary has opened, so a frozen `over` shows it once. */
    private summaryShownFor?: string;
    /** The tablecloth the room was last drawn in (§16.4) — redrawn when Spinda's shop changes it. */
    private drawnCloth = '';
    /** The state last handed to the HUD — it publishes on a new tick, not on every frame. */
    private publishedState?: KitchenState;
    /**
     * How to rebuild the day on screen (*Restart the day*, §12): the setup
     * the kitchen was built from — a planning checkpoint once one is saved —
     * and whether the doors then open straight away.
     */
    private restartFrom?: { setup: KitchenSetup; open: boolean };
    /** The run day whose intro card has been shown (`runId:day`): a restart does not show it twice. */
    private dayCardKey?: string;
    /** The day card or the pause menu is holding the runner — a tab coming back must not release it. */
    private holdRunner = false;
    /** The newest checkpoint of the run on screen — what *Save & leave* mid-service leaves on (§13.4). */
    private savedCheckpoint?: RestaurantCheckpoint;
    private pauseKey?: Phaser.Input.Keyboard.Key;
    private padStartWasDown = false;
    /** The last frame a dialog held input: the Escape that closed one must not open the pause. */
    private pauseClosedAt = 0;
    private moveKeys?: {
        left: Phaser.Input.Keyboard.Key[];
        right: Phaser.Input.Keyboard.Key[];
        up: Phaser.Input.Keyboard.Key[];
        down: Phaser.Input.Keyboard.Key[];
    };
    private readonly onVisibility = () => {
        if (!this.kitchen) return;
        if (document.visibilityState === 'hidden') this.kitchen.pause();
        else if (!this.holdRunner) this.kitchen.resume();
    };

    constructor() {
        super(restaurantDescriptor(restaurantLayout(DEFAULT_BLUEPRINT)));
    }

    protected override onInit(data?: object): void {
        const visit = (data ?? {}) as RestaurantSceneData;
        this.blueprintId = visit.blueprintId ?? DEFAULT_BLUEPRINT;
        this.palette = paletteFor(visit.paletteDungeon ?? DEFAULT_PALETTE_DUNGEON);
        this.pendingStart = visit.pendingStart;
        this.pendingParty = visit.pendingParty;
    }

    protected override resetVisitState(): void {
        this.roomSet = undefined;
        this.roomObjects = [];
        this.chefTable = undefined;
        this.kitchen = undefined;
        this.view = undefined;
        this.layers = [];
        this.layerGrid = undefined;
        this.roomKinds = undefined;
        this.detachPlanning = undefined;
        this.lastMove = 0;
        this.serviceKey = '';
        this.tutorialShift = false;
        this.settledKey = undefined;
        this.checkpointKey = undefined;
        this.leaveAtPlanning = false;
        this.summaryShownFor = undefined;
        this.drawnCloth = '';
        this.publishedState = undefined;
        this.restartFrom = undefined;
        this.dayCardKey = undefined;
        this.holdRunner = false;
        this.savedCheckpoint = undefined;
        this.pauseKey = undefined;
        this.padStartWasDown = false;
        this.pauseClosedAt = 0;
    }

    /**
     * The room is generated, not fetched: compile the blueprint, put its map
     * in the tilemap cache under the layout's own key, and hand the district
     * the descriptor. The base class then finds the map already cached and
     * queues nothing.
     */
    protected override async resolveDescriptor(): Promise<DistrictDescriptor> {
        this.layout = restaurantLayout(this.blueprintId);
        const descriptor = restaurantDescriptor(this.layout);
        this.cache.tilemap.add(districtCacheKey(descriptor), { data: restaurantMap(this.layout) });
        return descriptor;
    }

    protected override onLeaderResolved(leaderDexId: string, _leader?: PmdRosterEntry): void {
        this.leaderDexId = leaderDexId;
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        return restaurantStations(this.layout);
    }

    protected override decorateStation(station: DistrictStationDef, point: MapPoint): void {
        if (station.key === 'records') {
            this.drawRecordsBoard();
            return;
        }
        if (station.key !== 'chef-table') return;
        this.chefTable = new TableProp(this, point.x, point.y);
    }

    /**
     * The records board (§16.5) on the wall beside its walk-up: a cork panel
     * in a wooden frame with a gold cup pinned to it, from primitives like
     * the rest of the room's flat art.
     */
    private drawRecordsBoard(): void {
        const cell = recordsBoardWall(this.layout);
        const x = (cell % this.layout.w) * ROOM_CELL_PX;
        const y = Math.floor(cell / this.layout.w) * ROOM_CELL_PX;
        const g = this.add.graphics().setDepth(INTERIOR_DEPTHS.wallSkin + 0.5);
        g.fillStyle(0x6e4a2a, 1).fillRect(x + 1, y + 2, ROOM_CELL_PX - 2, ROOM_CELL_PX - 4);
        g.fillStyle(0xc9985a, 1).fillRect(x + 2, y + 3, ROOM_CELL_PX - 4, ROOM_CELL_PX - 6);
        g.fillStyle(0xf8d030, 1).fillRect(x + 6, y + 5, 4, 3).fillRect(x + 7, y + 8, 2, 2).fillRect(x + 6, y + 10, 4, 1);
        g.fillStyle(0xffffff, 0.9).fillRect(x + 3, y + 5, 2, 2).fillRect(x + 11, y + 6, 2, 3);
        this.roomObjects.push(g);
    }

    protected override async onDistrictCreate(): Promise<void> {
        this.drawRoom();
        // The record may not be read yet on a first visit; the tablecloth
        // (§16.4) catches up the moment it is.
        void this.records
            .load()
            .then(record => {
                if (this.scene.isActive() && cafeStyle(record).cloth.id !== this.drawnCloth) this.drawRoom();
            })
            .catch(() => undefined);
        this.frameRoom();
        await this.createStations();
        // The palette's atlas LAST and un-awaited: the room is complete in
        // flat colour, and a dungeon atlas is a real download (the plot's
        // `loadSwatchAtlases` rule). It redraws in place when it lands.
        void this.loadPalette();
    }

    protected override async onDistrictReady(): Promise<void> {
        this.installStationInput();
        this.installMoveKeys();
        this.installPauseKey();
        const tick = () => this.tickService();
        this.events.on('update', tick);
        document.addEventListener('visibilitychange', this.onVisibility);
        this.events.once('shutdown', () => {
            this.events.off('update', tick);
            document.removeEventListener('visibilitychange', this.onVisibility);
        });
        const pending = this.pendingStart;
        const party = this.pendingParty;
        this.pendingStart = undefined;
        this.pendingParty = undefined;
        if (pending) await this.startService(pending, { party });
        // Walking in is the title card (§16.5); a room rebuilt for a dealt
        // service went straight to it instead.
        else void this.openTitle();
    }

    // ─── the room ───

    /**
     * Fixed camera framing the whole room (§4.4): the district camera
     * follows the walker inside its bounds, so bounds exactly one viewport
     * big, centred on the room, pin it — the room sits in the middle of the
     * screen whatever the walker does.
     */
    private frameRoom(): void {
        const camera = this.cameras.main;
        const viewW = camera.width / this.layout.zoom;
        const viewH = camera.height / this.layout.zoom;
        const roomW = this.layout.w * ROOM_CELL_PX;
        const roomH = this.layout.h * ROOM_CELL_PX;
        camera.setBounds(
            (roomW - Math.max(viewW, roomW)) / 2,
            (roomH - Math.max(viewH, roomH)) / 2,
            Math.max(viewW, roomW),
            Math.max(viewH, roomH),
        );
    }

    /**
     * Walls and floor through `interior-set.ts` (the palette's swatches),
     * then the blueprint over it: the interior set knows one shape of room —
     * a back wall on row 0 and a door at the bottom middle — so the rest of
     * a blueprint's walls, its real door, the aisle and the station blocks
     * are drawn here from the same swatch.
     */
    private drawRoom(): void {
        this.roomSet?.destroy();
        for (const object of this.roomObjects) object.destroy();
        this.roomObjects = [];
        const { w, h, door } = this.layout;
        const kinds = this.roomKinds ?? this.layout.kinds;
        this.roomSet = buildInteriorSet({
            scene: this,
            room: {
                id: `restaurant-${this.blueprintId}`,
                w,
                h,
                wallpaper: this.palette.wallpaper,
                floor: this.palette.floor,
                placed: [],
            },
            originX: 0,
            originY: 0,
            debug: false,
            text: (x, y, text, size, overrides) => this.addDistrictText(x, y, text, size, overrides),
            nameOf: def => this.storyText(def.nameKey),
            atlasKey: tileset => this.dungeonLoader.atlasKey(tileset),
            reducedMotion: prefersReducedMotion(),
        });

        const wallFrame = this.atlasFrame(this.palette.wallpaper, 'wall');
        // The tablecloth is this player's own choice at Spinda's shop (§16.4).
        const cloth = cafeStyle(this.records.record()).cloth;
        this.drawnCloth = cloth.id;
        const blocks = this.add.graphics().setDepth(INTERIOR_DEPTHS.floorLayer);
        this.roomObjects.push(blocks);
        kinds.forEach((kind, c) => {
            const x = (c % w) * ROOM_CELL_PX;
            const y = Math.floor(c / w) * ROOM_CELL_PX;
            if (kind === 'wall') {
                // Row 0 is the interior set's own back wall.
                if (y === 0) return;
                this.roomObjects.push(
                    wallFrame
                        ? this.add
                              .image(x, y, wallFrame.key, wallFrame.frame)
                              .setOrigin(0)
                              .setDisplaySize(ROOM_CELL_PX, ROOM_CELL_PX)
                              .setDepth(INTERIOR_DEPTHS.wallSkin)
                        : this.add
                              .rectangle(x, y, ROOM_CELL_PX, ROOM_CELL_PX, WALL_FLAT)
                              .setOrigin(0)
                              .setDepth(INTERIOR_DEPTHS.wallSkin),
                );
                return;
            }
            if (c === door) {
                blocks.fillStyle(DOORMAT_COLOUR, 1).fillRect(x, y + 2, ROOM_CELL_PX, ROOM_CELL_PX - 4);
                return;
            }
            if (kind === 'path') {
                blocks.fillStyle(PATH_TINT.colour, PATH_TINT.alpha).fillRect(x, y + 3, ROOM_CELL_PX, ROOM_CELL_PX - 6);
                return;
            }
            if (kind === 'seat') {
                blocks.fillStyle(SEAT_COLOUR, 1).fillCircle(x + 8, y + 8, 4.5);
                return;
            }
            const fill = CELL_FILL[kind];
            if (!fill) return;
            blocks.fillStyle(fill.fill, 1).fillRect(x, y, ROOM_CELL_PX, ROOM_CELL_PX);
            // A highlight edge along the top, the §4.5 primitive idiom, so a
            // row of counters reads as a row of counters and not one slab.
            blocks.lineStyle(1, fill.edge, 1).strokeRect(x + 0.5, y + 0.5, ROOM_CELL_PX - 1, ROOM_CELL_PX - 1);
            blocks.fillStyle(0xffffff, 0.18).fillRect(x + 1, y + 1, ROOM_CELL_PX - 2, 2);
            if (kind === 'table' && cloth.pattern) drawTablecloth(blocks, x, y, cloth);
        });
        // The interior set painted ITS door at the bottom middle; on a layout
        // whose door is elsewhere that cell is wall, and was just redrawn as
        // one above. On the Terrace the two agree.
    }

    /** The still atlas frame a swatch draws from, if its atlas is in — `interior-set.ts`'s own rule. */
    private atlasFrame(
        ref: SwatchRef | undefined,
        section: 'wall' | 'floor',
    ): { key: string; frame: string } | null {
        const atlas = atlasSwatch(ref);
        if (!atlas) return null;
        const key = this.dungeonLoader.atlasKey(atlas.tileset);
        if (!this.textures.exists(key)) return null;
        const frame = `tileset_${atlas.variant}_${section}_0`;
        return this.textures.get(key).has(frame) ? { key, frame } : null;
    }

    /** Fetch the palette's atlas (one per dungeon) and redraw in it when it lands. */
    private async loadPalette(): Promise<void> {
        const tileset = atlasSwatch(this.palette.wallpaper ?? this.palette.floor)?.tileset;
        if (!tileset) return;
        if (this.textures.exists(this.dungeonLoader.atlasKey(tileset))) return;
        if (this.dungeonLoader.get(tileset)?.state === 'error') return;
        const loaded = await this.dungeonLoader.load(this, tileset).catch(() => undefined);
        if (!loaded || !this.scene.isActive()) return;
        this.drawRoom();
    }

    // ─── the walk-ups ───

    protected override async openStation(key: string): Promise<void> {
        if (this.kitchen) return;
        switch (key as RestaurantStationKey) {
            case 'chef-table':
                await this.openChefTable();
                return;
            case 'spinda':
                await this.openSpinda();
                return;
            case 'records':
                await this.openRecordsBoard();
                return;
        }
    }

    // ─── the title card (§13.1, §16.5) ───

    /**
     * What walking in shows: *Continue — Day N*, *New run*, *Cook together*,
     * *Records*, *Settings*. Closing it leaves the player in the café, where
     * the chef's table and Spinda are still a walk-up away.
     */
    private async openTitle(): Promise<void> {
        if (this.kitchen || this.dialogBusy || !this.scene.isActive()) return;
        const record = await this.records.load().catch(() => this.records.record());
        if (this.kitchen || this.dialogBusy || !this.scene.isActive()) return;
        this.dialogBusy = true;
        const ref = this.dialogService.open<RestaurantTitleComponent, RestaurantTitleData>(RestaurantTitleComponent, {
            data: titleDataOf(record.runs, record.tutorialDone === true),
        });
        const choice = (await firstValueFrom(ref.closed)) as RestaurantTitleChoice | undefined;
        this.dialogBusy = false;
        if (!choice || !this.scene.isActive()) return;
        switch (choice) {
            case 'new':
                if (await this.offerTutorialFirst()) return;
                await this.startService(this.runSetup(record));
                return;
            case 'continue':
                await this.continueRun(record);
                return;
            case 'together':
                await this.openChefTable();
                return;
            case 'records':
                await this.openRecordsBoard();
                await this.openTitle();
                return;
            case 'settings':
                await this.openSettings();
                await this.openTitle();
                return;
        }
    }

    /** A fresh solo run of up to ten days (§13) on the room on screen. */
    private runSetup(record: PmdRestaurantRecord): KitchenSetup {
        return {
            ...this.quickStartSetup(),
            run: { dishes: unlockedDishes(record), playlist: runPlaylist(record.records ?? []) },
        };
    }

    /**
     * *Continue — Day N*: the newest checkpoint on this save, re-validated
     * (§13.4 — one that fails is dropped with a line, never half-loaded). It
     * lands in that day's planning with the same RNG; a checkpoint for a
     * different layout rebuilds the room first, as a dealt start does.
     */
    private async continueRun(record: PmdRestaurantRecord): Promise<void> {
        const checkpoint = parseRestaurantCheckpoint(record.runs?.[0]);
        if (!checkpoint) {
            this.dialogBusy = true;
            await this.sayStory([this.storyText('story.restaurant.title.badCheckpoint')]);
            this.dialogBusy = false;
            return;
        }
        const setup: KitchenSetup = {
            ...this.runSetup(record),
            blueprintId: checkpoint.blueprintId,
            menu: [...checkpoint.menu],
            resume: checkpoint,
        };
        if (checkpoint.blueprintId !== this.blueprintId) {
            const data: RestaurantSceneData = {
                blueprintId: checkpoint.blueprintId,
                paletteDungeon: this.palette.dungeonId,
                pendingStart: setup,
            };
            this.scene.restart(data);
            return;
        }
        await this.startService(setup);
    }

    /** The records board (§16.5): the café's bests, off the save. */
    private async openRecordsBoard(): Promise<void> {
        const record = await this.records.load().catch(() => this.records.record());
        if (!this.scene.isActive()) return;
        this.dialogBusy = true;
        const ref = this.dialogService.open<RestaurantRecordsBoardComponent, RecordsBoardView>(
            RestaurantRecordsBoardComponent,
            { data: recordsBoardOf(record) },
        );
        await firstValueFrom(ref.closed);
        this.dialogBusy = false;
    }

    private async openSettings(): Promise<void> {
        this.dialogBusy = true;
        const ref = this.dialogService.open(AudioSettingsDialogComponent);
        await firstValueFrom(ref.closed);
        this.dialogBusy = false;
    }

    /**
     * The chef's table (R3): the lobby dialog — Solo, or sit with the party,
     * pick, veto, ready — closes with the start payload every chef read off
     * the same `started`, and the room deals it.
     */
    private async openChefTable(): Promise<void> {
        if (await this.offerTutorialFirst()) return;
        // The lobby offers from this save's café: its level, prizes and
        // playlist, and its checkpoints for the Continue tab.
        const record = await this.records.load().catch(() => this.records.record());
        if (!this.scene.isActive()) return;
        this.lobby.setUnlocks(unlocksOfRecord(record));
        this.lobby.setCheckpoints(checkpointEntriesOf(record.runs, this.palette.dungeonId));
        this.dialogBusy = true;
        const ref = this.dialogService.open<RestaurantLobbyDialogComponent, RestaurantLobbyDialogData>(
            RestaurantLobbyDialogComponent,
            {
                data: {
                    selfSpecies: this.leaderDexId,
                    blueprintId: this.blueprintId,
                    palette: this.palette.dungeonId,
                },
            },
        );
        const result = (await firstValueFrom(ref.closed)) as RestaurantLobbyResult | undefined;
        this.dialogBusy = false;
        if (!result || !this.scene.isActive()) return;
        // A start read off the table's `started` is a party's, and the table
        // host frames it; Solo's is this client's alone.
        await this.dealStart(result.start, result.tableHost ? { hostId: result.tableHost } : undefined);
    }

    /**
     * Start what the lobby dealt. A spectator at the table (not in the
     * roster) watches the same synced service with no chef of its own; with
     * no table there is nothing to watch. A card for a different layout or
     * palette rebuilds the room first — the district is generated from the
     * layout, so a restart IS the redraw — and the service starts once the
     * new room is standing (`pendingStart`).
     */
    private async dealStart(start: RestaurantStart, party?: KitchenParty): Promise<void> {
        const { setup } = start;
        if (!party && !setup.chefs.some(chef => chef.peer === this.session.selfId)) return;
        if (setup.blueprintId !== this.blueprintId || start.palette !== this.palette.dungeonId) {
            const data: RestaurantSceneData = {
                blueprintId: setup.blueprintId,
                paletteDungeon: start.palette,
                pendingStart: setup,
                pendingParty: party,
            };
            this.scene.restart(data);
            return;
        }
        await this.startService(setup, { party });
    }

    /**
     * Spinda: the tutorial shift until it is worked, then her board (R14,
     * §16.4) — today's quests, the milestones and the café cosmetics shop —
     * with the café's records one button away. Appliances are not hers to
     * sell any more (D4: upgrades are per run, from the till).
     */
    private async openSpinda(): Promise<void> {
        if (await this.offerTutorialFirst()) return;
        this.dialogBusy = true;
        const ref = this.dialogService.open<SpindaShopComponent>(SpindaShopComponent, {});
        const choice = (await firstValueFrom(ref.closed)) as SpindaShopChoice | undefined;
        this.dialogBusy = false;
        if (!this.scene.isActive()) return;
        // A tablecloth bought or worn at her board shows on the tables at once.
        if (cafeStyle(this.records.record()).cloth.id !== this.drawnCloth) this.drawRoom();
        if (choice === 'records') await this.openRecordsBoard();
    }

    /**
     * The kitchen's gate (§5.3): until Spinda's shift is worked, both
     * walk-ups are her asking for a hand. True when it handled the walk-up
     * (offered the shift, taken or not).
     */
    private async offerTutorialFirst(): Promise<boolean> {
        const record = await this.records.load().catch(() => this.records.record());
        if (!needsTutorial(record) || !this.scene.isActive()) return false;
        this.dialogBusy = true;
        await this.sayStory(TUTORIAL_PITCH.map(key => this.storyText(key)));
        const yes = await this.dialogService.confirm(
            {
                title: this.storyText('story.restaurant.tutorial.title'),
                body: this.storyText('story.restaurant.tutorial.body'),
                confirmLabel: this.storyText('story.restaurant.tutorial.yes'),
                cancelLabel: this.storyText('story.restaurant.tutorial.no'),
            },
            { disableClose: false },
        );
        this.dialogBusy = false;
        if (!yes || !this.scene.isActive()) return true;
        const quick = this.quickStartSetup();
        await this.startService(
            tutorialSetup(quick.chefs[0], quick.seed, quick.species ?? []),
            { tutorial: true },
        );
        return true;
    }

    /** No walk-up prompt over a running kitchen: E and Space belong to the stations then. */
    protected override promptTargets() {
        return this.kitchen ? [] : super.promptTargets();
    }

    /** Ghosts are presence-driven, and presence is far too slow for a service (§4.1). */
    protected override peersHere(): PeerPresence[] {
        return this.kitchen ? [] : super.peersHere();
    }

    protected override canDepart(_name: string): boolean {
        return !this.kitchen;
    }

    /** In a service, Tab / START is the solo pause (§12), not the town menu. */
    protected override hubMenuAllowed(): boolean {
        return super.hubMenuAllowed() && !this.kitchen;
    }

    // ─── the service ───

    /** The setup a solo quick-start sends (§3.8's `start`, with one chef). */
    private quickStartSetup(): KitchenSetup {
        const blueprint = this.layout.blueprint;
        const special = dailySpecial(utcDayKey(new Date())).id;
        const species = (DUNGEON_SPAWN_TABLES[this.palette.dungeonId] ?? []).map(entry => entry.species);
        return {
            // Outside the machine, so a wall-clock seed is fine: it is sent
            // (or, solo, handed) to every reducer once and never re-derived.
            seed: (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0,
            blueprintId: blueprint.id,
            menu: [...blueprint.defaultMenu],
            chefs: [{ peer: this.session.selfId, species: this.leaderDexId }],
            special: blueprint.defaultMenu.includes(special) ? special : undefined,
            species,
        };
    }

    /** Start a service from a setup. Public for the lobby (R3) to call with its own. */
    async startService(
        setup: KitchenSetup = this.quickStartSetup(),
        options: { tutorial?: boolean; party?: KitchenParty } = {},
    ): Promise<void> {
        if (this.kitchen || !this.player?.sprite) return;
        const kitchen: KitchenDriver = options.party
            ? new PartyKitchen(this.kitchenSession, setup, options.party.hostId)
            : new KitchenLoopback(setup, () => performance.now());
        this.kitchen = kitchen;
        this.lastMove = 0;
        this.serviceKey = kitchenRunId(setup.seed);
        this.tutorialShift = options.tutorial === true;
        this.settledKey = undefined;
        this.checkpointKey = undefined;
        this.leaveAtPlanning = false;
        this.publishedState = undefined;
        this.holdRunner = false;
        this.restartFrom = { setup, open: setup.resume !== undefined };
        if (setup.resume) this.savedCheckpoint = setup.resume;
        else if (setup.run) this.savedCheckpoint = undefined;
        this.enterServiceMode();

        const view = new KitchenView(this, this.pokemonLoader);
        this.view = view;
        // The planning panel's actions are the host's inputs (ignored on a guest).
        this.detachPlanning = this.planning.attach(input => this.kitchen?.host(input));
        const grid = gridOf(kitchen.state);
        const context = this.layerContext(kitchen, grid);
        this.layerGrid = grid;
        // A resumed run may stand in a re-organised room (§13.4).
        if (kitchen.state.layout) {
            this.roomKinds = grid.kinds;
            this.drawRoom();
        }
        this.radio = createRadioLayer(context, this.musicService);
        this.layers = this.buildLayers(kitchen, context, this.radio);
        await view.mount(kitchen.state);
    }

    /**
     * Every layer, in draw-call order — ONE list, for the service's start and
     * for every rebuild on a new grid. The radio is handed in rather than
     * built: it follows the grid itself (`place`), and rebuilding it would
     * hand the music back to the lobby and restart the day's track on every
     * planning buy or layout commit.
     */
    private buildLayers(kitchen: KitchenDriver, context: KitchenLayerContext, radio: KitchenLayer): KitchenLayer[] {
        return [
            createStationsLayer(context),
            createCustomersLayer(context),
            radio,
            createPlanningLayer(context, this.planning),
            createModifiersLayer(context),
            createFxLayer(context, (key, volume) => this.soundFx.play(key, { volume })),
            createCosmeticsLayer(context, {
                self: kitchen.self,
                chefDriver: index => this.view!.driverOf(index),
                chefWears: index => this.chefWears(kitchen, index),
                ownership: this.wardrobeOwnership,
            }),
        ];
    }

    private layerContext(kitchen: KitchenDriver, grid: KitchenGrid): KitchenLayerContext {
        return {
            scene: this,
            grid,
            layout: this.layout,
            self: kitchen.self,
            reducedMotion: prefersReducedMotion(),
            text: (x, y, text, size, overrides) => this.addDistrictText(x, y, text, size, overrides),
            storyText: (key, params) => this.storyText(key, params),
            submit: intent => this.submitIntent(intent),
            inputCaptured: () => this.isUiCaptured(),
        };
    }

    /**
     * The room changed shape under the service — a planning buy (a slot
     * became a stove), a layout commit, a menu change moving the crates, or
     * the day's off-menu request (§14 day 9). The machine's grid is the
     * truth, so the flat room and every layer bound to a grid are rebuilt on
     * it. It only happens between shifts or at the doors' opening, when no
     * customer is in the room.
     */
    private followGrid(kitchen: KitchenDriver): void {
        const grid = gridOf(kitchen.state);
        if (grid === this.layerGrid) return;
        this.layerGrid = grid;
        this.roomKinds = grid.kinds;
        this.drawRoom();
        const context = this.layerContext(kitchen, grid);
        for (const layer of this.layers) if (layer !== this.radio) layer.destroy();
        this.layers = this.buildLayers(kitchen, context, this.radio ?? createRadioLayer(context, this.musicService));
    }

    /** What a chef wears in the wardrobe (doc 45 §16.7): the walker's own for this client, presence for a peer. */
    private chefWears(kitchen: KitchenDriver, index: number): readonly string[] {
        if (index === kitchen.self) return this.player?.driver?.getAccessories() ?? [];
        const peer = kitchen.state.chefs[index]?.peer;
        return parseAccessoryIds(this.session.peers().find(p => p.peerId === peer)?.accessories);
    }

    /** One of the local chef's intents, as if pressed (`__pmdTestApi.restaurantIntent`). */
    submitIntent(intent: KitchenIntent): boolean {
        if (!this.kitchen || this.kitchen.ended) return false;
        this.kitchen.submit(intent);
        return true;
    }

    /** Walker off, ghosts gone, the chef's table put away: the machine owns the room now. */
    private enterServiceMode(): void {
        const body = this.player.sprite.body as Phaser.Physics.Arcade.Body | undefined;
        body?.setVelocity(0, 0);
        if (body) body.enable = false;
        this.player.inputLocked = true;
        this.setPlayerVisible(false);
        this.destroyGhosts();
        this.chefTable?.destroy();
        this.chefTable = undefined;
        this.interactPrompt?.setVisible(false);
    }

    /** Once a frame: read the stick, step the machine, draw it. */
    private tickService(): void {
        const kitchen = this.kitchen;
        if (!kitchen) return;
        this.readPause(kitchen);
        this.readMove(kitchen);
        kitchen.advance();
        this.followGrid(kitchen);
        const alpha = kitchen.alpha();
        const own = kitchen.drawnSelf();
        this.view?.render(kitchen.state, kitchen.prev, alpha, own ? { index: kitchen.self, at: own } : null);
        for (const layer of this.layers) layer.render(kitchen.state, kitchen.prev, alpha);
        // The hidden walker rides along with the chef, so presence, the
        // camera follow and anything else that asks "where is the player"
        // keep a true answer through the service.
        const at = this.view?.bodyAt(kitchen.self);
        if (at) this.player.sprite.setPosition(at.x, at.y);
        this.publishHud(kitchen);
        this.followPhase(kitchen);
    }

    /** Hand the HUD the state just applied — once per tick, never per frame. */
    private publishHud(kitchen: KitchenDriver): void {
        const state = kitchen.state;
        if (state === this.publishedState) return;
        this.publishedState = state;
        const names: Record<string, string> = {};
        if (this.session.isActive()) {
            for (const peer of this.session.peers()) names[peer.peerId] = peer.name;
        }
        this.hud.publish({
            state,
            self: kitchen.self,
            tables: gridOf(state).tables,
            names,
            host: kitchen.hostIndex,
            tutorial: this.tutorialShift,
        });
    }

    /**
     * What the machine's phase asks of the scene: settle and show a closed
     * day once; save a run's checkpoint on reaching planning (§13.4); and
     * leave service mode when a run is over.
     */
    private followPhase(kitchen: KitchenDriver): void {
        const state = kitchen.state;
        const run = state.run;
        if (state.phase !== 'planning' && this.planning.state()) this.planning.clear();
        if (state.phase === 'countdown' && run) {
            const key = `${run.id}:${run.day}`;
            if (this.dayCardKey !== key) {
                this.dayCardKey = key;
                const card = dayCardOf(state);
                if (card) void this.showDayCard(kitchen, card);
            }
            return;
        }
        if (state.phase === 'ended') {
            const key = run ? `${run.id}:${run.day}` : this.serviceKey;
            if (this.settledKey === key) return;
            this.settledKey = key;
            void this.closeDay(kitchen);
            return;
        }
        if (state.phase === 'planning' && run) {
            // Once per applied tick, like the HUD: the panel derives every row
            // from it. Not on the way out (Save & leave): nobody is planning.
            if (this.planning.state() !== state && !this.leaveAtPlanning) {
                this.planning.publish({
                    state,
                    host: kitchen.isHost,
                    cafeLevel: cafeLevel(this.records.record().xp),
                });
            }
            const key = `${run.id}:${run.day}`;
            if (this.checkpointKey === key) return;
            this.checkpointKey = key;
            void this.savePlanningCheckpoint(kitchen);
            return;
        }
        if (state.phase === 'over') {
            if (run?.status === 'retired' && this.summaryShownFor !== run.id) {
                this.summaryShownFor = run.id;
                void this.closeRetiredRun(state);
            }
            this.endService();
        }
    }

    /** Settle the local chef's day, then the results; then the lobby, planning or the door. */
    private async closeDay(kitchen: KitchenDriver): Promise<void> {
        const state = kitchen.state;
        const tutorial = this.tutorialShift;
        let payout = UNPAID;
        // A spectator watched: there is no chef of theirs to pay.
        if (kitchen.self >= 0) {
            try {
                payout = await this.records.settle(state, tutorial ? `tutorial:${this.serviceKey}` : this.serviceKey);
                if (tutorial) await this.records.completeTutorial();
            } catch (error) {
                // An unwritable save must not strand the player behind a closed
                // door: the results still open, saying nothing was paid.
                console.error('[restaurant] settling the day failed', error);
            }
        }
        if (!this.scene.isActive() || this.kitchen !== kitchen) return;

        this.dialogBusy = true;
        const ref = this.dialogService.open<RestaurantResultsComponent, RestaurantResultsData>(
            RestaurantResultsComponent,
            {
                data: {
                    mode: tutorial ? 'tutorial' : state.run ? 'run' : 'service',
                    summary: resultsSummary(state, gridOf(state).blueprint.nameKey),
                    payout,
                    host: kitchen.isHost,
                },
                disableClose: true,
            },
        );
        const choice = ((await firstValueFrom(ref.closed)) as RestaurantResultsChoice | undefined) ?? 'continue';
        this.dialogBusy = false;
        if (!this.scene.isActive() || this.kitchen !== kitchen) return;

        const run = state.run;
        if (run && run.status === 'on') {
            // Planning saves the checkpoint (followPhase), and a Leave walks
            // out once it has — so a run left here resumes at that planning.
            this.leaveAtPlanning = choice === 'leave';
            kitchen.host({ kind: 'next' });
            return;
        }
        this.endService();
        if (tutorial) {
            await this.sayStory([this.storyText('story.restaurant.tutorial.thanks')]);
            return;
        }
        if (run && (run.status === 'lost' || run.status === 'complete') && this.summaryShownFor !== run.id) {
            this.summaryShownFor = run.id;
            await this.showRunSummary(state, {
                pay: payout.run?.pay ?? 0,
                banked: payout.run?.banked ?? 0,
                mult: payout.run?.mult ?? 1,
                newBestRun: payout.run?.newBestRun ?? false,
            });
            if (!this.scene.isActive()) return;
        }
        if (choice === 'leave') {
            this.walkOut();
            return;
        }
        // A run that is over goes back to the title card (§13.1), after the run summary above.
        if (run) await this.openTitle();
    }

    /** *Close the café* (§13.1): pay the bank for the days served, then the summary. */
    private async closeRetiredRun(state: KitchenState): Promise<void> {
        let pay: RestaurantSummaryPay = { pay: 0, banked: 0, mult: 1, newBestRun: false };
        try {
            const paid = await this.records.settleRetired(state);
            pay = { pay: paid.pay, banked: paid.banked, mult: paid.mult, newBestRun: paid.newBestRun };
        } catch (error) {
            console.error('[restaurant] settling the retired run failed', error);
        }
        if (!this.scene.isActive()) return;
        await this.showRunSummary(state, pay);
    }

    /** The run summary (§16.5) — the whole run, your pay, its quests and milestones. */
    private async showRunSummary(state: KitchenState, pay: RestaurantSummaryPay): Promise<void> {
        const run = state.run;
        if (!run) return;
        const data = runSummaryOf(
            state,
            pay,
            this.records.runNotesFor(run.id),
            this.records.record(),
            utcDayKey(new Date()),
        );
        if (!data) return;
        this.dialogBusy = true;
        const ref = this.dialogService.open<RestaurantSummaryComponent, RestaurantSummaryData>(
            RestaurantSummaryComponent,
            { data, disableClose: true },
        );
        await firstValueFrom(ref.closed);
        this.dialogBusy = false;
    }

    /** A run reached planning: keep its checkpoint on this player's save (§13.4). */
    private async savePlanningCheckpoint(kitchen: KitchenDriver): Promise<void> {
        const checkpoint = kitchen.self < 0 ? null : checkpointOf(kitchen.state, {
            savedAt: Date.now(),
            palette: {
                tileset: atlasSwatch(this.palette.wallpaper ?? this.palette.floor)?.tileset ?? '',
                variant: atlasSwatch(this.palette.wallpaper ?? this.palette.floor)?.variant ?? '',
            },
            names: { [this.session.selfId]: this.storyText('story.restaurant.hud.you') },
        });
        if (checkpoint) {
            this.savedCheckpoint = checkpoint;
            if (this.restartFrom) this.restartFrom = { setup: { ...this.restartFrom.setup, resume: checkpoint }, open: true };
            await this.records.saveCheckpoint(checkpoint).catch(error => {
                console.error('[restaurant] saving the checkpoint failed', error);
            });
        }
        if (this.leaveAtPlanning && this.kitchen === kitchen && this.scene.isActive()) {
            this.leaveAtPlanning = false;
            this.endService();
            this.walkOut();
        }
    }

    // ─── the day card and the solo pause (§12, §13.2) ───

    /**
     * The day's intro card, before the 3-2-1: the runner is held while it is
     * up, so the countdown starts when the player has read it (any input
     * dismisses it). The rule stays on the HUD badge all day.
     */
    private async showDayCard(kitchen: KitchenDriver, card: DayCardView): Promise<void> {
        this.holdRunner = true;
        kitchen.pause();
        this.dialogBusy = true;
        const ref = this.dialogService.open<RestaurantDayCardComponent, DayCardView>(RestaurantDayCardComponent, {
            data: card,
        });
        await firstValueFrom(ref.closed);
        this.dialogBusy = false;
        this.holdRunner = false;
        if (this.kitchen === kitchen && document.visibilityState !== 'hidden') kitchen.resume();
    }

    /** Escape — the pad's and the touch deck's START are polled in `readPause`. */
    private installPauseKey(): void {
        const kb = this.input.keyboard;
        if (!kb) return;
        // Not captured: Escape is every dialog's close key, and a captured
        // key would cancel the browser's own handling of it for the pane.
        this.pauseKey = kb.addKey(Phaser.Input.Keyboard.KeyCodes.ESC, false);
    }

    /**
     * Esc / START / the deck's START open the solo pause (§12) — never over
     * a dialog, never in the frame after one closed on that same Escape, and
     * never over the results (the doors are already shut).
     */
    private readPause(kitchen: KitchenDriver): void {
        const pad = activeGamepad();
        const startDown = padButtonPressed(pad, LibGamepadButton.START);
        const startPressed = startDown && !this.padStartWasDown;
        this.padStartWasDown = startDown;
        // Read (and so consume) Escape every frame, captured or not: a
        // JustDown left over from the Escape that closed a dialog would
        // otherwise open the pause the frame after.
        const escPressed = this.pauseKey ? Phaser.Input.Keyboard.JustDown(this.pauseKey) : false;
        const now = performance.now();
        if (this.holdRunner || this.dialogBusy || this.isUiCaptured()) {
            this.pauseClosedAt = now;
            return;
        }
        if (!startPressed && !escPressed) return;
        if (kitchen.ended || now - this.pauseClosedAt < 250) return;
        void this.openPause(kitchen);
    }

    /**
     * The pause menu: the runner stops (no frames, so the state does not
     * move — pause is a runner flag, never a machine field), and every choice
     * but *Settings* ends it. The two destructive ones ask first, with the
     * safe answer as the default.
     */
    private async openPause(kitchen: KitchenDriver): Promise<void> {
        this.holdRunner = true;
        kitchen.pause();
        this.dialogBusy = true;
        try {
            for (;;) {
                const paused = pauseDataOf(kitchen.state, this.savedDay(kitchen.state));
                // A party's day belongs to everyone at the table: only solo restarts it.
                const data = { ...paused, canRestart: paused.canRestart && kitchen.solo };
                const ref = this.dialogService.open<RestaurantPauseComponent, RestaurantPauseData>(
                    RestaurantPauseComponent,
                    { data },
                );
                const choice = ((await firstValueFrom(ref.closed)) as RestaurantPauseChoice | undefined) ?? 'resume';
                if (!this.scene.isActive() || this.kitchen !== kitchen) return;
                if (choice === 'resume') return;
                if (choice === 'settings') {
                    const settings = this.dialogService.open(AudioSettingsDialogComponent);
                    await firstValueFrom(settings.closed);
                    continue;
                }
                const ask = pauseConfirmOf(choice, data);
                const yes = await this.dialogService.confirm(
                    {
                        title: this.storyText(ask.titleKey),
                        body: this.storyText(ask.bodyKey, stringParams(ask.params)),
                        confirmLabel: this.storyText(ask.confirmKey),
                        cancelLabel: this.storyText('story.restaurant.pause.no'),
                        defaultTo: 'cancel',
                    },
                    { disableClose: false },
                );
                if (!this.scene.isActive() || this.kitchen !== kitchen) return;
                if (!yes) continue;
                if (choice === 'restart') await this.restartDay();
                else await this.saveAndLeave(kitchen);
                return;
            }
        } finally {
            this.pauseClosedAt = performance.now();
            this.dialogBusy = false;
            if (this.kitchen === kitchen) {
                this.holdRunner = false;
                if (document.visibilityState !== 'hidden') kitchen.resume();
            }
        }
    }

    /** The day a *Save & leave* resumes at — this run's newest checkpoint, if it has one. */
    private savedDay(state: KitchenState): number | null {
        const run = state.run;
        const saved = this.savedCheckpoint;
        return run && saved && saved.runId === run.id ? saved.day : null;
    }

    /**
     * *Restart the day* (§12): rebuild the day from where it began — the run's
     * first setup on day 1, its planning checkpoint after — and open the
     * doors on it. The same RNG, so the same customers in the same order: a
     * restart cannot reroll a bad day (§13.4).
     */
    private async restartDay(): Promise<void> {
        const from = this.restartFrom;
        if (!from) return;
        this.endService();
        await this.startService(from.setup);
        const kitchen = this.kitchen;
        if (from.open && kitchen) {
            kitchen.host({ kind: 'open', roster: from.setup.chefs.map(chef => ({ ...chef })) });
        }
    }

    /**
     * *Save & leave*: in planning, save this planning's checkpoint and go; mid
     * service, keep the last one (§13.4 — the day restarts from its planning
     * on the way back in) and go.
     */
    private async saveAndLeave(kitchen: KitchenDriver): Promise<void> {
        if (kitchen.state.phase === 'planning') {
            this.leaveAtPlanning = true;
            await this.savePlanningCheckpoint(kitchen);
            return;
        }
        this.endService();
        this.walkOut();
    }

    /** Out of the door onto the Guild Grounds, as walking into it would. */
    private walkOut(): void {
        const exit = this.descriptor.exits['door'];
        if (!exit || this.departing) return;
        this.departing = true;
        this.player.inputLocked = true;
        this.cameras.main.fadeOut(300, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            void this.departTo(exit);
        });
    }

    /** Arrows / WASD, then the stick (pad or touch deck) — the walker's own precedence. */
    private readMove(kitchen: KitchenDriver): void {
        let dir: KitchenDir = 0;
        if (!this.isUiCaptured() && this.moveKeys) {
            const held = (keys: Phaser.Input.Keyboard.Key[]) => keys.some(key => key.isDown);
            const v = keyVector({
                left: held(this.moveKeys.left),
                right: held(this.moveKeys.right),
                up: held(this.moveKeys.up),
                down: held(this.moveKeys.down),
            });
            if (v.x === 0 && v.y === 0) {
                const stick = padVector(activeGamepad());
                dir = moveDirFor(stick.x, stick.y);
            } else {
                dir = moveDirFor(v.x, v.y);
            }
        }
        for (const layer of this.layers) dir = layer.filterMove?.(dir) ?? dir;
        // `mv` is superseded — only a CHANGE is worth a message (§3.3).
        if (dir === this.lastMove) return;
        this.lastMove = dir;
        const chef = kitchen.state.chefs[kitchen.self];
        if (!chef) return;
        kitchen.submit({ kind: 'mv', d: dir, x: chef.x, y: chef.y });
    }

    /**
     * The same keys the walker reads. `addKey` hands back the walker's own
     * `Key` objects (Phaser keeps one per code), so this captures nothing the
     * walker had not already captured.
     */
    private installMoveKeys(): void {
        const kb = this.input.keyboard;
        if (!kb) return;
        const K = Phaser.Input.Keyboard.KeyCodes;
        this.moveKeys = {
            left: [kb.addKey(K.LEFT), kb.addKey(K.A)],
            right: [kb.addKey(K.RIGHT), kb.addKey(K.D)],
            up: [kb.addKey(K.UP), kb.addKey(K.W)],
            down: [kb.addKey(K.DOWN), kb.addKey(K.S)],
        };
    }

    /**
     * Doors closed: the walker comes back on the cell the machine left the
     * chef on — a chef cell is always chef floor, which the lobby walks, and
     * the walker's 16 px feet fill it exactly.
     */
    private endService(): void {
        const kitchen = this.kitchen;
        if (!kitchen) return;
        this.lastKitchen = kitchen;
        this.kitchen = undefined;
        kitchen.dispose();
        this.hud.clear();
        this.planning.clear();
        this.detachPlanning?.();
        this.detachPlanning = undefined;
        this.publishedState = undefined;
        const chef = kitchen.state.chefs[kitchen.self];
        for (const layer of this.layers) layer.destroy();
        this.layers = [];
        this.radio = undefined;
        this.layerGrid = undefined;
        this.view?.destroy();
        this.view = undefined;
        // The lobby walks the room as authored (its colliders are the blueprint's).
        if (this.roomKinds) {
            this.roomKinds = undefined;
            this.drawRoom();
        }

        const sprite = this.player?.sprite;
        const body = sprite?.body as Phaser.Physics.Arcade.Body | undefined;
        if (sprite && body && chef) {
            const cell = nearestLobbyCell(this.layout, chefCell({ w: this.layout.w }, chef));
            const at = standOnCell(this.layout.w, cell);
            body.enable = true;
            body.reset(at.x, at.y);
        }
        this.setPlayerVisible(true);
        this.player.inputLocked = false;
        const station = this.districtStations().find(row => row.key === 'chef-table');
        if (station) this.decorateStation(station, this.stationPoint(station));
    }

    // ─── debug hooks (doc 45 §8.5) ───

    /** `__pmdTestApi.restaurantState()`: a copy of the service on screen, or the lobby. */
    debugRestaurantState(): RestaurantStateSnapshot {
        const kitchen = this.kitchen ?? this.lastKitchen;
        const state = kitchen?.state;
        return structuredClone({
            phase: state ? state.phase : 'lobby',
            tick: state?.tick ?? 0,
            hash: state ? kitchenHash(state) : 0,
            desyncs: kitchen?.desyncs ?? 0,
            isHost: kitchen?.isHost ?? true,
            solo: kitchen?.solo ?? true,
            blueprintId: state?.blueprintId ?? this.blueprintId,
            palette: this.palette.dungeonId,
            chefs: state?.chefs ?? [],
            orders: state?.orders ?? [],
            score: state?.score ?? {
                takings: 0,
                tips: 0,
                combo: 0,
                bestCombo: 0,
                served: 0,
                lost: 0,
                burnt: 0,
                perDish: {},
                stars: 0,
                tally: { species: {}, strokes: 0, bussed: 0, courses: 0, critic: 0 },
            },
            served: state?.score.served ?? 0,
            lost: state?.score.lost ?? 0,
            customers: state?.customers.length ?? 0,
            run: state?.run
                ? { id: state.run.id, day: state.run.day, status: state.run.status, radioAt: state.radio?.at ?? 0 }
                : null,
        });
    }

    /**
     * `__pmdTestApi.restaurantHostInput()`: one HOST input (§16.6), parsed
     * like a frame's, through the same sink the planning panel uses. False
     * when it is malformed, nothing is running, or this client does not host.
     */
    debugRestaurantHostInput(raw: unknown): boolean {
        const input = parseTickInput({ h: raw });
        const kitchen = this.kitchen;
        if (!input || !('h' in input) || !kitchen || !kitchen.isHost) return false;
        kitchen.host(input.h);
        return true;
    }

    /**
     * `__pmdTestApi.restaurantPlantCheckpoint()`: put a WON day 1 on this
     * save — the run golden's card (`kitchen-run.golden.spec.ts`), cooked by
     * `KitchenBot` in the pure machine, saved at its planning — so a probe
     * can reach a planning phase without having to win a day on a real
     * link. The bot is fetched here, never in the café's own chunk.
     */
    async debugPlantCheckpoint(): Promise<string | null> {
        const { KitchenBot } = await import('../../../shared/lib/kitchen/kitchen-bot');
        const self = { peer: this.session.selfId, species: this.leaderDexId };
        let state = initKitchen({
            seed: 6,
            blueprintId: 'diner',
            menu: ['apple_slices', 'sitrus_sizzle'],
            chefs: [self],
            assists: { patience: 3, speed: 0, burn: 0 },
            species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage'],
            run: { dishes: unlockedDishes(this.records.record()), playlist: runPlaylist() },
        });
        const bot = new KitchenBot();
        while (state.phase !== 'ended') state = stepKitchen(state, bot.plan(state));
        state = stepKitchen(state, [{ h: { kind: 'next' } }]);
        const checkpoint = checkpointOf(state, {
            savedAt: Date.now(),
            palette: {
                tileset: atlasSwatch(this.palette.wallpaper ?? this.palette.floor)?.tileset ?? '',
                variant: atlasSwatch(this.palette.wallpaper ?? this.palette.floor)?.variant ?? '',
            },
            names: { [self.peer]: this.storyText('story.restaurant.hud.you') },
        });
        if (!checkpoint) return null;
        await this.records.saveCheckpoint(checkpoint);
        return checkpoint.runId;
    }

    /** `__pmdTestApi.restaurantIntent()`: untrusted input, parsed like a wire payload. */
    debugRestaurantIntent(raw: unknown): boolean {
        const intent = parseKitchenIntent(raw);
        return intent ? this.submitIntent(intent) : false;
    }

    protected override onShutdown(): void {
        this.hud.clear();
        this.planning.clear();
        this.detachPlanning?.();
        this.detachPlanning = undefined;
        for (const layer of this.layers) layer.destroy();
        this.layers = [];
        this.radio = undefined;
        this.view?.destroy();
        this.view = undefined;
        this.kitchen?.dispose();
        this.kitchen = undefined;
        this.roomSet?.destroy();
        this.roomSet = undefined;
        this.chefTable?.destroy();
        this.chefTable = undefined;
        this.moveKeys = undefined;
        super.onShutdown();
    }
}
