import Phaser from 'phaser';
import { inject } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from '../district/district.scene';
import type { DistrictStationDef } from '../district/district-stations';
import type { DistrictDescriptor } from '../district/district-descriptor';
import { districtCacheKey } from '../district/district-descriptor';
import type { MapPoint } from '../district/district-map';
import { TableProp } from '../hub-world/table-prop';
import { INTERIOR_DEPTHS, propKey } from '../plot/interior-set';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { queueKitchenSfx } from '../../../shared/config/kitchen-sfx.config';
import {
    CAFE_ART_TEXTURES,
    CAFE_FURNITURE,
    CAFE_FURNITURE_IDS,
    CAFE_STATION_ART,
    CAFE_STATION_STRIPS,
    CAFE_STRIP_TEXTURES,
    cafeCounterArt,
} from '../../../shared/config/restaurant/cafe-furniture';
import { atlasSwatch } from '../../../shared/config/swatch-registry';
import type { SwatchRef } from '../../../shared/config/swatch-registry';
import { DUNGEON_SPAWN_TABLES } from '../../../shared/config/dungeon-spawn-tables.generated';
import type { CellKind } from '../../../shared/config/restaurant/blueprints';
import { DEFAULT_BLUEPRINT_ID } from '../../../shared/config/restaurant/blueprints';
import { DungeonLoaderService } from '../../../shared/lib/dungeon/dungeon-renderer/dungeon-loader.service';
import { SheetLoaderService } from '../../../shared/lib/dungeon/sheets/sheet-loader.service';
import {
    animatedPropHandle,
    cellPhase,
    ensureAnimatedProp,
    playAnimatedProp,
} from '../../../shared/lib/dungeon/sheets/animated-prop';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { activeGamepad, padButtonPressed, padVector } from '../../../shared/lib/input/gamepad-poll';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { gridOf, kitchenHash } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenSetup, KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import { chefCell } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenHostInput, KitchenIntent } from '../../../shared/lib/kitchen/kitchen-protocol';
import type { KitchenRunSetup } from '../../../shared/lib/kitchen/kitchen-machine';
import { kitchenRunId } from '../../../shared/lib/kitchen/kitchen-protocol';
import { parseKitchenIntent, parseRestaurantCheckpoint, parseTickInput } from '../../../shared/lib/kitchen/kitchen-parse';
import { KitchenAutopilot } from '../../../shared/lib/kitchen/kitchen-autopilot';
import { botWonCheckpoint } from '../../../shared/lib/kitchen/kitchen-bot';
import { checkpointOf } from '../../../shared/lib/kitchen/kitchen-run';
import type { CheckpointMeta, RestaurantCheckpoint } from '../../../shared/lib/kitchen/kitchen-run';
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
import type { DayCardDialogData } from '../../../shared/components/overlays/restaurant/day-card/restaurant-day-card.component';
import { RestaurantRecordsBoardComponent } from '../../../shared/components/overlays/restaurant/records/restaurant-records-board.component';
import { recordsBoardOf } from '../../../shared/components/overlays/restaurant/records/restaurant-records-board.model';
import type { RecordsBoardView } from '../../../shared/components/overlays/restaurant/records/restaurant-records-board.model';
import { RestaurantPauseComponent } from '../../../shared/components/overlays/restaurant/pause/restaurant-pause.component';
import { pauseConfirmOf, pauseDataOf } from '../../../shared/components/overlays/restaurant/pause/restaurant-pause.model';
import type {
    RestaurantPauseChoice,
    RestaurantPauseData,
} from '../../../shared/components/overlays/restaurant/pause/restaurant-pause.model';
import type { RestaurantLobbyDialogData } from '../../../shared/components/restaurant-lobby/restaurant-lobby-dialog.component';
import { dailySpecial } from './daily-special';
import { KitchenLink } from './kitchen-link';
import { RestaurantSessionService } from '../../services/restaurant/restaurant-session.service';
import { framesFlow } from '../../services/restaurant/restaurant-session';
import { RestaurantLobbyService } from '../../services/restaurant/restaurant-lobby.service';
import { MapPreviewStateService } from '../../services/map-preview/map-preview-state.service';
import { TownLightingService } from '../../services/town-lighting/town-lighting.service';
import { lightingPhaseAtTime } from '../../../shared/lib/lighting/lighting-clock';
import { CafeAmbience } from './ambience/cafe-ambience';
import type { CafeRoomMode } from './ambience/cafe-ambience';
import { keyVector, moveDirFor } from './kitchen-move-input';
import { KitchenView } from './kitchen-view';
import {
    peerSpriteVariant,
    spriteVariantFor,
} from '../../../shared/lib/dungeon/dungeon-player/sprite-variant';
import type { SpriteVariant } from '../../../shared/lib/dungeon/dungeon-player/sprite-variant';
import type { KitchenLayer, KitchenLayerContext } from './kitchen-layers';
import type { KitchenGrid } from '../../../shared/lib/kitchen/kitchen-grid';
import { drawStationArt } from './stations/station-art';
import { createStationsLayer } from './stations';
import { createCustomersLayer } from './customers';
import { createPlanningLayer } from './planning';
import { RestaurantPlanningService } from '../../services/restaurant/restaurant-planning.service';
import { needsTutorial, tutorialSetup, TUTORIAL_PITCH } from './tutorial/tutorial-shift';
import { createTutorialLayer } from './tutorial/tutorial-layer';
import { RestaurantTutorialCoachStore } from '../../../shared/components/overlays/restaurant/tutorial-coach/restaurant-tutorial-coach.store';
import { createRadioLayer } from './radio';
import { createCosmeticsLayer } from './cosmetics';
import { createFxLayer } from './fx';
import { runPlaylist } from './radio/radio-track';
import { createDayCoachLayer, createModifiersLayer } from './modifiers';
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
    roomTiles,
    standOnCell,
} from './restaurant-map';
import type { RestaurantLayout, RestaurantPalette, RestaurantStationKey } from './restaurant-map';
import { ServerClock } from '../../services/clock/server-clock.service';

/** An i18n line's params, as the strings `storyText` takes. */
function stringParams(params: Record<string, string | number>): Record<string, string> {
    return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)]));
}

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
    /**
     * A party's service already running, to spectate once the room is
     * rebuilt in its layout (§1.2, §3.6) — the run id the chefs answered with.
     */
    pendingWatch?: string;
}

/** A room of one — this client the only chef — runs on the loopback (§3.6, §12). */
function soloSetup(setup: KitchenSetup, selfId: string): boolean {
    return setup.chefs.length <= 1 && setup.chefs.every(chef => chef.peer === selfId);
}

/** What `__pmdTestApi.restaurantState()` returns — a copy, never the live state (doc 45 §8.5). */
export interface RestaurantStateSnapshot {
    phase: KitchenState['phase'] | 'lobby';
    tick: number;
    hash: number;
    desyncs: number;
    isHost: boolean;
    /** The local chef's roster index (-1 in the lobby, or spectating). */
    self: number;
    /** Only watching (§3.6): a spectator waiting for a seat, or this client's chef parked. */
    watching: 'spectator' | 'parked' | null;
    /** A room of one (the loopback), or a party service over `ck*`. */
    solo: boolean;
    /** Frames applied, own intents not yet acked, the sync chip, the round trip (doc 45 §3.4). */
    frameSeq: number;
    pending: number;
    syncTrouble: boolean;
    rttMs: number | null;
    /** A run's day, status and till; null for a one-day service (§13). */
    run: { day: number; status: string; till: number } | null;
    /** The radio's track index (§16.1) and the room's layout rows (§15.2) — what planning changes. */
    radioAt: number | null;
    layout: { rows: readonly string[]; vessels: Readonly<Record<string, 'pot' | 'pan'>> } | null;
    /** The crew bot (`restaurantBot`): on, riding this service, states it read, intents it pressed. */
    bot: { on: boolean; attached: boolean; states: number; pressed: number; crew: string[] };
    /** The chef's table this client sits at (doc 45 §3.8): seats in order, who hosts it, a live card. */
    lobby: { seats: string[]; ready: boolean[]; host: string; proposed: boolean } | null;
    blueprintId: string;
    palette: string;
    chefs: KitchenState['chefs'];
    orders: KitchenState['orders'];
    score: KitchenState['score'];
    served: number;
    lost: number;
    /** Customers the machine is simulating right now (drawn by R5). */
    customers: number;
}

const DEFAULT_BLUEPRINT = DEFAULT_BLUEPRINT_ID;

/** The roster as the chef bodies were loaded for it. */
function rosterKey(state: KitchenState): string {
    return state.chefs.map(chef => `${chef.peer}:${chef.species}`).join(',');
}

/**
 * Walking in, how long to wait for a running service to answer the café's
 * "is anybody cooking?" — a data-channel round trip, with room for a busy
 * host. The title card is up meanwhile; an answer closes it.
 */
const WALK_IN_ASK_MS = 3000;
/** How long a spectator waits for the host's snapshot before giving up on the run. */
const WATCH_SNAPSHOT_MS = 8000;

/** Fresh seeds `debugPlantRun` tries for a won day 1 — the bot wins the probe's card on every one tried. */
const PLANT_SEEDS = 8;

/**
 * `kitchenHash` per applied state: the test API is polled every animation
 * frame by the two-client probe, and hashing the whole kitchen 60 times a
 * second per page was load enough to show up in the round trip it measures.
 */
const HASHES = new WeakMap<KitchenState, number>();
function hashOf(state: KitchenState): number {
    let hash = HASHES.get(state);
    if (hash === undefined) {
        hash = kitchenHash(state);
        HASHES.set(state, hash);
    }
    return hash;
}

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
/** `interior-set.ts`'s flat floor and void, for a room whose atlas is not in yet. */
const FLOOR_FLAT = 0xd9b06a;
const VOID_COLOUR = 0x0a0c14;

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
 * machine's state. The machine is stepped by the café's session
 * (`RestaurantSessionService`, through `KitchenLink`): solo on the loopback
 * with this client the host, in a party over the `ck*` channels with the
 * table host framing and every client reducing the same frames (§3).
 * Moving is the walker's own three input worlds reduced to the wire's `mv`
 * (`kitchen-move-input.ts`); the two layer slots R4 and R5 fill
 * (`stations/`, `customers/`) are built here and handed the same frames.
 * At `ended` the walker is put back where the machine left the chef.
 *
 * R2's chef's table starts a solo quick-start service directly; R3's lobby
 * dialog replaces that one call.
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

    /** An interior: `frameRoom` centres the room at its own zoom. */
    protected override letterboxesSmallMap(): boolean {
        return false;
    }

    private readonly dungeonLoader = inject(DungeonLoaderService);
    private readonly sheetLoader = inject(SheetLoaderService);
    private readonly hud = inject(RestaurantHudStore);
    private readonly records = inject(RestaurantRecordsService);
    private readonly serverClock = inject(ServerClock);
    private readonly wardrobeOwnership = inject(WardrobeOwnershipService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly planning = inject(RestaurantPlanningService);
    private readonly kitchenSession = inject(RestaurantSessionService);
    private readonly lobby = inject(RestaurantLobbyService);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly tutorialCoach = inject(RestaurantTutorialCoachStore);
    private readonly townClock = inject(TownLightingService);
    /** The hub clock's phase reads through the player's profile, so always-daytime keeps the café's day crowd. */
    private readonly townProfile = this.townClock.profile({});

    private blueprintId = DEFAULT_BLUEPRINT;
    private palette: RestaurantPalette = paletteFor(DEFAULT_PALETTE_DUNGEON);
    private layout: RestaurantLayout = restaurantLayout(DEFAULT_BLUEPRINT);
    private leaderDexId = '0001';
    /** The leader's coat, for our own chef (`chefVariant`). */
    private leaderVariant: SpriteVariant = {};
    /** A service to start as soon as the rebuilt room is ready (`RestaurantSceneData.pendingStart`). */
    private pendingStart?: KitchenSetup;
    /** A running service to spectate once the rebuilt room is ready (`RestaurantSceneData.pendingWatch`). */
    private pendingWatch?: string;
    /** The run whose snapshot this client is waiting on, to spectate it. */
    private joiningRun?: string;
    /** The title card while it is up — a running service found on walking in closes it. */
    private titleRef?: DialogRef<unknown, RestaurantTitleComponent>;

    private roomObjects: Phaser.GameObjects.GameObject[] = [];
    private recordsBoard?: Phaser.GameObjects.Graphics;
    private chefTable?: TableProp;

    /** The running service, if any. */
    private kitchen?: KitchenLink;
    /** The last service to end, kept so its final state stays readable (results, tests). */
    private lastKitchen?: KitchenLink;
    private view?: KitchenView;
    private layers: KitchenLayer[] = [];
    /** The radio among `layers` — kept across a grid rebuild (`buildLayers`). */
    private radio?: KitchenLayer;
    /** The grid the room and the grid-bound layers were drawn for — a buy or a layout commit replaces it. */
    private layerGrid?: KitchenGrid;
    /** The local chef index the layers were built for — a watcher seated at *Open the doors* changes it. */
    private layerSelf = -1;
    /** The roster the chef bodies were loaded for (peer ids) — a day's roster may differ (§13.3). */
    private viewRoster = '';
    /** The cells the room's flat colour is drawn from: the blueprint's, or a run's re-organised room. */
    private roomKinds?: readonly CellKind[];
    /** Detach the planning seam's host-input sink. */
    private detachPlanning?: () => void;
    /** `__pmdTestApi.restaurantBot(true)`: every service this visit is cooked by the crew bot. */
    private autopilot = false;
    private detachAutopilot?: () => void;
    /** What the crew bot did this visit — the probe's evidence that both clients cooked. */
    private autopilotTally = { states: 0, pressed: 0 };
    /** The crew bot riding this service, if any — its jobs are the probe's diagnosis of a stall. */
    private pilot?: KitchenAutopilot;
    private lastMove: KitchenDir = 0;
    /** The one-day service's pay-once id (`kitchenRunId(seed)`); a run keys itself per day. */
    private serviceKey = '';
    /** The running service is Spinda's tutorial shift. */
    private tutorialShift = false;
    /** `__pmdTestApi.restaurantTutorialSeconds`: this visit's tutorial length, when a spec shortened it. */
    private debugTutorialSeconds?: number;
    /** The day already settled (a service key or `runId:day`), so a frozen `ended` settles once. */
    private settledKey?: string;
    /** The run day whose planning checkpoint is saved. */
    private checkpointKey?: string;
    /** *Leave* on a live run's results: walk out once planning's checkpoint is saved. */
    private leaveAtPlanning = false;
    /**
     * This client's results are still open. A guest reads them at their own
     * pace, and the host's `next` can put the run in planning first — the
     * planning panel waits for them to be closed rather than opening over
     * them (the dock opens it once, as planning is published).
     */
    private readingResults = false;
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
    /** The open day card — closed for the player when the countdown ends, solo or party (R20). */
    private dayCardRef?: DialogRef<unknown, RestaurantDayCardComponent>;
    /** The day card or the pause menu is holding the runner — a tab coming back must not release it. */
    private holdRunner = false;
    /** The newest checkpoint of the run on screen — what *Save & leave* mid-service leaves on (§13.4). */
    private savedCheckpoint?: RestaurantCheckpoint;
    private pauseKey?: Phaser.Input.Keyboard.Key;
    private padStartWasDown = false;
    /** The last frame a dialog held input: the Escape that closed one must not open the pause. */
    private pauseClosedAt = 0;
    /** The room while nobody is cooking: the idle crowd and Spinda's rounds (owner 2026-11-06). */
    private ambience?: CafeAmbience;
    private moveKeys?: {
        left: Phaser.Input.Keyboard.Key[];
        right: Phaser.Input.Keyboard.Key[];
        up: Phaser.Input.Keyboard.Key[];
        down: Phaser.Input.Keyboard.Key[];
    };
    constructor() {
        super(restaurantDescriptor(restaurantLayout(DEFAULT_BLUEPRINT)));
    }

    protected override onInit(data?: object): void {
        const visit = (data ?? {}) as RestaurantSceneData;
        this.blueprintId = visit.blueprintId ?? DEFAULT_BLUEPRINT;
        this.palette = paletteFor(visit.paletteDungeon ?? DEFAULT_PALETTE_DUNGEON);
        this.pendingStart = visit.pendingStart;
        this.pendingWatch = visit.pendingWatch;
    }

    /** The café's furniture is the plot's catalogue, under the same keys. */
    protected override extraTexturePrefixes(): readonly string[] {
        return ['furniture-'];
    }

    protected override onDistrictPreload(): void {
        // The stove's animated strip is an `objects/` atlas (404-tolerant).
        this.sheetLoader.preloadManifests(this, ['objects']);
        // The kitchen's nine sounds (doc 45 §5.4), into the game-wide audio cache.
        queueKitchenSfx(
            this.load,
            path => this.assetService.getAssetUrl(path),
            key => this.cache.audio.exists(key),
        );
    }

    protected override resetVisitState(): void {
        this.sheetLoader.initFromCache(this, ['objects']);
        this.roomObjects = [];
        this.recordsBoard = undefined;
        this.chefTable = undefined;
        this.kitchen = undefined;
        this.view = undefined;
        this.layers = [];
        this.radio = undefined;
        this.layerGrid = undefined;
        this.layerSelf = -1;
        this.viewRoster = '';
        this.joiningRun = undefined;
        this.titleRef = undefined;
        this.roomKinds = undefined;
        this.detachPlanning = undefined;
        this.detachAutopilot = undefined;
        this.lastMove = 0;
        this.serviceKey = '';
        this.tutorialShift = false;
        this.debugTutorialSeconds = undefined;
        this.settledKey = undefined;
        this.checkpointKey = undefined;
        this.leaveAtPlanning = false;
        this.readingResults = false;
        this.summaryShownFor = undefined;
        this.drawnCloth = '';
        this.publishedState = undefined;
        this.restartFrom = undefined;
        this.dayCardKey = undefined;
        this.dayCardRef = undefined;
        this.holdRunner = false;
        this.savedCheckpoint = undefined;
        this.pauseKey = undefined;
        this.padStartWasDown = false;
        this.pauseClosedAt = 0;
        this.ambience = undefined;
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

    protected override onLeaderResolved(leaderDexId: string, leader?: PmdRosterEntry): void {
        this.leaderDexId = leaderDexId;
        this.leaderVariant = spriteVariantFor(leader);
    }

    /**
     * A chef's coat: ours off the roster, a teammate's off their presence —
     * town rules both ways, so shiny and never mega (`MegaRule`).
     */
    private chefVariant(peer: string): SpriteVariant {
        if (peer === this.session.selfId) return this.leaderVariant;
        const presence = this.session.peers().find(p => p.peerId === peer);
        return presence ? peerSpriteVariant(presence, 'town') : {};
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
        this.recordsBoard?.destroy();
        const g = this.add.graphics().setDepth(INTERIOR_DEPTHS.wallSkin + 0.5);
        g.fillStyle(0x6e4a2a, 1).fillRect(x + 1, y + 2, ROOM_CELL_PX - 2, ROOM_CELL_PX - 4);
        g.fillStyle(0xc9985a, 1).fillRect(x + 2, y + 3, ROOM_CELL_PX - 4, ROOM_CELL_PX - 6);
        g.fillStyle(0xf8d030, 1).fillRect(x + 6, y + 5, 4, 3).fillRect(x + 7, y + 8, 2, 2).fillRect(x + 6, y + 10, 4, 1);
        g.fillStyle(0xffffff, 0.9).fillRect(x + 3, y + 5, 2, 2).fillRect(x + 11, y + 6, 2, 3);
        // Not one of `roomObjects`: the room redraws when its atlas and
        // furniture land, and the board is drawn once, with the stations.
        this.recordsBoard = g;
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
        // The palette's atlas and the furniture sheets LAST and un-awaited:
        // the room is complete in flat colour, and each is a real download
        // (the plot's `loadSwatchAtlases` rule). Each redraws in place when it lands.
        this.loadFurniture();
        void this.loadPalette();
    }

    protected override async onDistrictReady(): Promise<void> {
        this.installStationInput();
        this.installMoveKeys();
        this.installPauseKey();
        // A hidden tab is the session's (§3.2): a party host hands off, solo
        // pauses — and a solo pause the day card or the menu holds stays held.
        this.ambience = this.createAmbience();
        const tick = (_time: number, delta: number) => {
            this.tickService();
            this.ambience?.update(delta, this.roomMode());
        };
        this.events.on('update', tick);
        this.events.once('shutdown', () => {
            this.events.off('update', tick);
        });
        const pending = this.pendingStart;
        const watch = this.pendingWatch;
        this.pendingStart = undefined;
        this.pendingWatch = undefined;
        if (pending) await this.startService(pending);
        else if (watch) await this.watchService(watch);
        else if (this.mapPreview.active()) {
            // A developer map preview (Settings → Developer → Map browser)
            // shows the dining room only: no title card, no service.
        } else {
            // Walking in is the title card (§16.5); a room rebuilt for a dealt
            // service went straight to it instead. In a party the room is
            // asked meanwhile whether a service is running — walking in on
            // one is watching it (§1.2), so an answer closes the card.
            void this.openTitle();
            void this.watchRunningOnWalkIn();
        }
    }

    /**
     * A chef who walks in mid-service — a party member arriving late, a
     * reload, one who dropped and came back — spectates it (§1.2, §3.6)
     * rather than standing in an empty lobby while the team cooks. Not over
     * anything but the title card: a player already busy at a walk-up keeps
     * it, and the chef's table offers the same service when they get there.
     */
    private async watchRunningOnWalkIn(): Promise<void> {
        const run = await this.kitchenSession.findRunning(WALK_IN_ASK_MS);
        if (!run || !this.scene.isActive() || this.inService) return;
        if (this.dialogBusy && !this.titleRef) return;
        this.titleRef?.close();
        await this.watchService(run);
    }

    // ─── the room while nobody is cooking ───

    private createAmbience(): CafeAmbience {
        const blueprint = this.layout.blueprint;
        const special = dailySpecial(this.serverClock.gameDay()).id;
        return new CafeAmbience({
            scene: this,
            layout: this.layout,
            speciesPool: (DUNGEON_SPAWN_TABLES[this.palette.dungeonId] ?? []).map(entry => entry.species),
            // The lobby's quick-start menu, the day's special on it when it fits (`quickStartSetup`).
            lobbyMenu: blueprint.defaultMenu.includes(special) ? [...blueprint.defaultMenu, special] : [...blueprint.defaultMenu],
            storyText: key => this.storyText(key),
            reducedMotion: prefersReducedMotion(),
            phase: () => lightingPhaseAtTime(this.townClock.now(), this.townProfile),
            walkerAt: () => {
                const sprite = this.player?.sprite;
                return sprite?.visible ? { x: sprite.x, y: sprite.y } : null;
            },
            spinda: {
                body: () => this.stationNpcs.get('spinda') ?? null,
                moveStation: point => this.stationPoints.set('spinda', { x: point.x, y: point.y }),
            },
            busy: () => this.dialogBusy || this.cutsceneActive || this.isUiCaptured(),
        });
    }

    /** Which room the ambience is in: the lobby, between two days, or a shift (`CafeRoomMode`). */
    private roomMode(): CafeRoomMode {
        if (this.joiningRun !== undefined) return { kind: 'shift' };
        if (!this.kitchen) return { kind: 'lobby' };
        const state = this.kitchen.state;
        return state.phase === 'planning' ? { kind: 'planning', state } : { kind: 'shift' };
    }

    /** `__pmdTestApi.cafeCrowd()`: the idle guests in the room and Spinda's spot. */
    debugCafeCrowd(): { guests: number; spinda: MapPoint | null } | null {
        return this.ambience?.snapshot() ?? null;
    }

    /** A service runs here, or this client is fetching one to spectate. */
    private get inService(): boolean {
        return this.kitchen !== undefined || this.joiningRun !== undefined;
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
     * Walls and floor, AUTOTILED (R21): `roomTiles` resolves every cell's
     * 8-neighbour mask to its DTEF frame through the dungeon renderer's own
     * rule, drawn from the palette's atlas — so the outer walls, the inside
     * walls, the corners and the doorway join the way a dungeon's do. Until
     * that atlas lands the same cells are flat colour.
     *
     * Then the furniture: each station, table and seat is a real object
     * sheet from the home catalogue (`cafe-furniture.ts`), feet on its cell,
     * with the flat block as its stand-in until the sheet is in; and on each
     * kitchen station's counter block, its appliance (`station-art.ts`, R23).
     */
    private drawRoom(): void {
        for (const object of this.roomObjects) object.destroy();
        this.roomObjects = [];
        const { w, h } = this.layout;
        const kinds = this.roomKinds ?? this.layout.kinds;
        const px = ROOM_CELL_PX;

        // The void beyond the walls, so the Grounds never show through.
        this.roomObjects.push(
            this.add
                .rectangle((w * px) / 2, (h * px) / 2, w * px + 64, h * px + 64, VOID_COLOUR)
                .setDepth(INTERIOR_DEPTHS.floorSkin - 1),
        );
        roomTiles(w, h, kinds).forEach((tile, c) => {
            const x = (c % w) * px;
            const y = Math.floor(c / w) * px;
            const swatch = tile.section === 'wall' ? this.palette.wallpaper : this.palette.floor;
            const frame = this.atlasFrame(swatch, tile.section, tile.index);
            const depth = tile.section === 'wall' ? INTERIOR_DEPTHS.wallSkin : INTERIOR_DEPTHS.floorSkin;
            this.roomObjects.push(
                frame
                    ? this.add.image(x, y, frame.key, frame.frame).setOrigin(0).setDisplaySize(px, px).setDepth(depth)
                    : this.add
                          .rectangle(x, y, px, px, tile.section === 'wall' ? WALL_FLAT : FLOOR_FLAT)
                          .setOrigin(0)
                          .setDepth(depth),
            );
        });

        // The tablecloth is this player's own choice at Spinda's shop (§16.4).
        const cloth = cafeStyle(this.records.record()).cloth;
        this.drawnCloth = cloth.id;
        const blocks = this.add.graphics().setDepth(INTERIOR_DEPTHS.floorLayer);
        const cloths = this.add.graphics().setDepth(INTERIOR_DEPTHS.floorLayer + 0.5);
        // Each kitchen station's appliance, on its counter block (R23) — over every sheet, under the cloths.
        const appliances = this.add.graphics().setDepth(INTERIOR_DEPTHS.floorLayer + 0.25);
        this.roomObjects.push(blocks, cloths, appliances);
        kinds.forEach((kind, c) => {
            const x = (c % w) * px;
            const y = Math.floor(c / w) * px;
            if (kind === 'path') {
                blocks.fillStyle(PATH_TINT.colour, PATH_TINT.alpha).fillRect(x, y + 3, px, px - 6);
                return;
            }
            const art = CAFE_FURNITURE[kind];
            const counterArt = cafeCounterArt(kinds, c, w);
            const def = art && getFurnitureDef(art.furniture);
            const prop = def ? { texture: propKey(def), w: art!.w, h: art!.h } : undefined;
            const base = counterArt && this.textures.exists(counterArt.texture) ? counterArt : prop;
            const sprite = base !== undefined && this.textures.exists(base.texture);
            if (base && sprite) {
                this.roomObjects.push(
                    this.add
                        .image(x + px / 2, y + px, base.texture)
                        .setOrigin(0.5, 1)
                        .setDisplaySize(base.w, base.h)
                        // Lower rows over upper ones, so a table's overhang sits behind the row below.
                        .setDepth(INTERIOR_DEPTHS.floorLayer + (c / w) * 0.001),
                );
            } else {
                this.drawFlatPiece(blocks, kind, x, y);
            }
            const stationSheet = this.drawStationSheet(kind, c, x, y);
            if (stationSheet) this.roomObjects.push(stationSheet);
            else drawStationArt(appliances, kind, x, y);
            // Over the table's top, which on the stump stands a quarter cell up.
            if (kind === 'table' && cloth.pattern) drawTablecloth(cloths, x, sprite ? y - 4 : y, cloth);
        });
    }

    /**
     * A kitchen station's published sheet on its counter block, feet on the
     * cell's bottom edge: a still `Cafe_*` image, or the stove's animated
     * strip. Null while neither is in, and the primitive stands in.
     */
    private drawStationSheet(
        kind: CellKind,
        c: number,
        x: number,
        y: number,
    ): Phaser.GameObjects.Image | Phaser.GameObjects.Sprite | null {
        const { w } = this.layout;
        const px = ROOM_CELL_PX;
        const depth = INTERIOR_DEPTHS.floorLayer + (c / w) * 0.001 + 0.0001;
        const still = CAFE_STATION_ART[kind];
        if (still && this.textures.exists(still.texture)) {
            return this.add
                .image(x + px / 2, y + px, still.texture)
                .setOrigin(0.5, 1)
                .setDisplaySize(still.w, still.h)
                .setDepth(depth);
        }
        const strip = CAFE_STATION_STRIPS[kind];
        const handle = strip && animatedPropHandle(this, this.sheetLoader, strip.texture);
        if (!strip || !handle) return null;
        const sprite = this.add
            .sprite(x + px / 2, y + px, handle.texture, handle.stillFrame)
            .setOrigin(0.5, 1)
            .setDisplaySize(strip.w, strip.h)
            .setDepth(depth);
        // Phased by cell, so a row of stoves does not flicker in lockstep.
        playAnimatedProp(sprite, handle, {
            phase: cellPhase(c % w, Math.floor(c / w)),
            reducedMotion: prefersReducedMotion(),
        });
        return sprite;
    }

    /** A piece's flat stand-in while its object sheet is still loading (or has none). */
    private drawFlatPiece(g: Phaser.GameObjects.Graphics, kind: CellKind, x: number, y: number): void {
        const px = ROOM_CELL_PX;
        if (kind === 'door') {
            g.fillStyle(DOORMAT_COLOUR, 1).fillRect(x, y + 2, px, px - 4);
            return;
        }
        if (kind === 'seat') {
            g.fillStyle(SEAT_COLOUR, 1).fillCircle(x + 8, y + 8, 4.5);
            return;
        }
        const fill = CELL_FILL[kind];
        if (!fill) return;
        g.fillStyle(fill.fill, 1).fillRect(x, y, px, px);
        // A highlight edge along the top, the §4.5 primitive idiom, so a
        // row of counters reads as a row of counters and not one slab.
        g.lineStyle(1, fill.edge, 1).strokeRect(x + 0.5, y + 0.5, px - 1, px - 1);
        g.fillStyle(0xffffff, 0.18).fillRect(x + 1, y + 1, px - 2, 2);
    }

    /** One DTEF frame of a swatch's atlas, if the atlas is in and has it. */
    private atlasFrame(
        ref: SwatchRef | undefined,
        section: 'wall' | 'floor',
        index: number,
    ): { key: string; frame: string } | null {
        const atlas = atlasSwatch(ref);
        if (!atlas) return null;
        const key = this.dungeonLoader.atlasKey(atlas.tileset);
        if (!this.textures.exists(key)) return null;
        const frame = `tileset_${atlas.variant}_${section}_${index}`;
        return this.textures.get(key).has(frame) ? { key, frame } : null;
    }

    /**
     * Queue the café's furniture sheets (`objects/<Name>.png`, under the home
     * editor's own texture keys, so a room already visited costs nothing)
     * and redraw once they land. Un-awaited, like the palette.
     */
    private loadFurniture(): void {
        let queued = false;
        for (const id of CAFE_FURNITURE_IDS) {
            const def = getFurnitureDef(id);
            if (!def?.baseTexture || def.animated || this.textures.exists(propKey(def))) continue;
            this.load.image(propKey(def), this.assetService.getAssetUrl(`objects/${def.baseTexture}.png`));
            queued = true;
        }
        for (const texture of CAFE_ART_TEXTURES) {
            if (this.textures.exists(texture)) continue;
            this.load.image(texture, this.assetService.getAssetUrl(`objects/${texture}.png`));
            queued = true;
        }
        void this.loadStationStrips();
        if (!queued) return;
        this.load.once(Phaser.Loader.Events.COMPLETE, () => {
            if (this.scene.isActive()) this.drawRoom();
        });
        this.load.start();
    }

    /**
     * The animated station strips (the stove), as atlases through the sheet
     * loader at their `ANIMATED_OBJECTS` rate, then a redraw. A miss (no
     * manifest, a 404) is remembered by the loader and keeps the primitive.
     */
    private async loadStationStrips(): Promise<void> {
        let loaded = false;
        for (const key of CAFE_STRIP_TEXTURES) {
            if (this.sheetLoader.isLoaded('objects', key)) continue;
            // A scene that left while one strip was in flight must not queue the next.
            if (!this.scene.isActive()) return;
            loaded = (await ensureAnimatedProp(this, this.sheetLoader, key)) || loaded;
        }
        if (loaded && this.scene.isActive()) this.drawRoom();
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
        if (this.inService) return;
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
        if (this.inService || this.dialogBusy || !this.scene.isActive()) return;
        const record = await this.records.load().catch(() => this.records.record());
        if (this.inService || this.dialogBusy || !this.scene.isActive()) return;
        // Between runs the sign is this save's own again (R18).
        this.records.showRunSign(undefined);
        this.dialogBusy = true;
        const ref = this.dialogService.open<RestaurantTitleComponent, RestaurantTitleData>(RestaurantTitleComponent, {
            data: titleDataOf(record.runs, record.tutorialDone === true),
        });
        this.titleRef = ref;
        const choice = (await firstValueFrom(ref.closed)) as RestaurantTitleChoice | undefined;
        if (this.titleRef === ref) this.titleRef = undefined;
        this.dialogBusy = false;
        if (!choice || !this.scene.isActive() || this.inService) return;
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
        return { ...this.quickStartSetup(), run: this.runFacts(record) };
    }

    /**
     * What a run fixes at its start from THIS save (§13, §16.1): the café's
     * unlocked dishes, the radio's playlist with its earned records, and the
     * name on its sign (R18). The lobby's start carries the host's (it is
     * their café, §1.2) — the lobby reads the sign again as it deals, since
     * its Blueprint tab can rename the café after this was taken.
     */
    private runFacts(record: PmdRestaurantRecord): KitchenRunSetup {
        const facts: KitchenRunSetup = { dishes: unlockedDishes(record), playlist: runPlaylist(record.records ?? []) };
        if (record.cafeName) facts.sign = record.cafeName;
        return facts;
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
            this.restartVisit(data);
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
        const record = await this.records.load().catch(() => this.records.record());
        if (!this.scene.isActive()) return;
        // The lobby offers from this save's café: its level and prizes on the
        // menu and layout tabs, its checkpoints on the Continue tab.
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
                    run: this.runFacts(record),
                },
            },
        );
        const start = (await firstValueFrom(ref.closed)) as RestaurantStart | undefined;
        this.dialogBusy = false;
        if (!start || !this.scene.isActive()) return;
        await this.dealStart(start);
    }

    /**
     * Start what the lobby dealt — a run (§12, §13.1), solo on the loopback or
     * a party's over the `ck*` channels, which the roster decides. A chef the
     * roster does not name — a spectator at the table, or one who came to it
     * after the start — watches the service instead (§1.2) and is seated at
     * the next *Open the doors*. A card for a different layout or palette
     * rebuilds the room first — the district is generated from the layout,
     * so a restart IS the redraw — and the service starts once the new room
     * is standing (`pendingStart`).
     */
    private async dealStart(start: RestaurantStart): Promise<void> {
        const { setup } = start;
        if (!setup.chefs.some(chef => chef.peer === this.session.selfId)) {
            await this.watchService(kitchenRunId(setup.seed), start.palette);
            return;
        }
        if (setup.blueprintId !== this.blueprintId || start.palette !== this.palette.dungeonId) {
            const data: RestaurantSceneData = {
                blueprintId: setup.blueprintId,
                paletteDungeon: start.palette,
                pendingStart: setup,
            };
            this.restartVisit(data);
            return;
        }
        await this.startService(setup);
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
        const ref = this.dialogService.open<SpindaShopComponent, never, SpindaShopChoice>(SpindaShopComponent);
        const choice = await firstValueFrom(ref.closed);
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
        const setup = tutorialSetup(quick.chefs[0], quick.seed, quick.species ?? []);
        if (this.debugTutorialSeconds !== undefined) setup.serviceSeconds = this.debugTutorialSeconds;
        await this.startService(setup, { tutorial: true });
        return true;
    }

    /** No walk-up prompt over a running kitchen: E and Space belong to the stations then. */
    protected override promptTargets() {
        return this.kitchen ? [] : super.promptTargets();
    }

    /**
     * The lobby draws everyone standing in the café, strangers in a world
     * included (doc 50 §7.1). Ghosts are presence-driven, and presence is far
     * too slow for a service (§4.1), so a running kitchen draws none: its
     * chefs are the party's, over the kitchen transport.
     */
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
        const special = dailySpecial(this.serverClock.gameDay()).id;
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
        options: { tutorial?: boolean } = {},
    ): Promise<void> {
        if (this.inService || !this.player?.sprite) return;
        // Spinda's shift is always a room of one, party or not.
        const solo = options.tutorial === true || soloSetup(setup, this.session.selfId);
        const kitchen = KitchenLink.start(this.kitchenSession, setup, solo);
        this.restartFrom = { setup, open: setup.resume !== undefined };
        if (setup.resume) this.savedCheckpoint = setup.resume;
        else if (setup.run) this.savedCheckpoint = undefined;
        await this.enterService(kitchen, kitchenRunId(setup.seed), options.tutorial === true);
    }

    /**
     * Spectate a party's service already running (§1.2, §3.6): the host's
     * snapshot, then the same room every chef sees, with no chef of this
     * client's in it — until *Open the doors* seats one (`seatWaiting`). A run
     * in a different layout or palette rebuilds the room first, as a dealt
     * start does (`pendingWatch`). Nobody answering in time is no service to
     * watch: the café stays the lobby.
     */
    private async watchService(runId: string, palette?: string): Promise<void> {
        if (this.inService || !this.player?.sprite || !this.session.isActive()) return;
        this.joiningRun = runId;
        const kitchen = KitchenLink.watch(this.kitchenSession, runId);
        const state = await kitchen.firstState(WATCH_SNAPSHOT_MS);
        if (this.joiningRun !== runId) {
            // The visit ended (or the room was rebuilt) while the snapshot was on its way.
            kitchen.stop();
            return;
        }
        this.joiningRun = undefined;
        if (!state || !this.scene.isActive() || !framesFlow(state)) {
            kitchen.stop();
            if (this.scene.isActive()) void this.openTitle();
            return;
        }
        const paletteDungeon = palette ?? this.palette.dungeonId;
        if (state.blueprintId !== this.blueprintId || paletteDungeon !== this.palette.dungeonId) {
            kitchen.stop();
            const data: RestaurantSceneData = { blueprintId: state.blueprintId, paletteDungeon, pendingWatch: runId };
            this.restartVisit(data);
            return;
        }
        // Nothing to restart or leave on: the run is somebody else's.
        this.restartFrom = undefined;
        this.savedCheckpoint = undefined;
        await this.enterService(kitchen, runId, false);
    }

    /** Service mode on a live link: the machine owns the room, drawn and published from its state. */
    private async enterService(kitchen: KitchenLink, serviceKey: string, tutorial: boolean): Promise<void> {
        this.kitchen = kitchen;
        if (this.autopilot) this.attachAutopilot();
        this.lastMove = 0;
        this.serviceKey = serviceKey;
        this.tutorialShift = tutorial;
        this.settledKey = undefined;
        this.checkpointKey = undefined;
        this.leaveAtPlanning = false;
        this.readingResults = false;
        this.publishedState = undefined;
        this.holdRunner = false;
        this.enterServiceMode();

        // The planning panel's actions are host inputs: the next frame on the
        // host, refused on a guest (whose panel mirrors the host's, §13.3).
        this.detachPlanning = this.planning.attach(input => this.kitchen?.host(this.seatWaiting(input)));
        const grid = gridOf(kitchen.state);
        const context = this.layerContext(kitchen, grid);
        this.layerGrid = grid;
        this.layerSelf = kitchen.self;
        // A resumed run may stand in a re-organised room (§13.4).
        if (kitchen.state.layout) {
            this.roomKinds = grid.kinds;
            this.drawRoom();
        }
        this.radio = createRadioLayer(context, this.musicService);
        this.layers = this.buildLayers(kitchen, context, this.radio);
        await this.mountChefs(kitchen.state);
    }

    /** A body per chef on the roster — again whenever a day's roster differs (§13.3). */
    private async mountChefs(state: KitchenState): Promise<void> {
        this.view?.destroy();
        const view = new KitchenView(this, this.pokemonLoader, peer => this.chefVariant(peer));
        this.view = view;
        this.viewRoster = rosterKey(state);
        await view.mount(state);
    }

    /**
     * *Open the doors* carries who sits for the day (§13.3): in a party, the
     * chefs still here and then whoever is spectating for a seat — a late
     * joiner's wait ends at the next planning, and a chef who left is not
     * scaled for. Solo, and every other input, as given.
     */
    private seatWaiting(input: KitchenHostInput): KitchenHostInput {
        if (input.kind !== 'open' || !this.kitchen || this.kitchen.solo) return input;
        const roster = this.kitchenSession.openRoster(peer => this.lobby.seatFor(peer, this.leaderDexId));
        return roster.length > 0 ? { ...input, roster } : input;
    }

    /**
     * Every layer, in draw-call order — ONE list, for the service's start and
     * for every rebuild on a new grid. The radio is handed in rather than
     * built: it follows the grid itself (`place`), and rebuilding it would
     * hand the music back to the lobby and restart the day's track on every
     * planning buy or layout commit.
     */
    private buildLayers(kitchen: KitchenLink, context: KitchenLayerContext, radio: KitchenLayer): KitchenLayer[] {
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
            // Spinda's coach (R20): the tutorial shift's one step at a time; in
            // a run, one card for each new mechanic as it first happens.
            this.tutorialShift
                ? createTutorialLayer(context, this.tutorialCoach)
                : createDayCoachLayer(context, this.tutorialCoach),
        ];
    }

    private layerContext(kitchen: KitchenLink, grid: KitchenGrid): KitchenLayerContext {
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
    private followGrid(kitchen: KitchenLink): void {
        const grid = gridOf(kitchen.state);
        const self = kitchen.self;
        if (rosterKey(kitchen.state) !== this.viewRoster) void this.mountChefs(kitchen.state);
        if (grid === this.layerGrid && self === this.layerSelf) return;
        // The layers are also bound to the local chef, which a day's roster
        // can move — or give one, to a spectator seated at the doors (§13.3).
        if (grid !== this.layerGrid) {
            this.roomKinds = grid.kinds;
            this.drawRoom();
        }
        this.layerGrid = grid;
        this.layerSelf = self;
        const context = this.layerContext(kitchen, grid);
        for (const layer of this.layers) if (layer !== this.radio) layer.destroy();
        this.layers = this.buildLayers(kitchen, context, this.radio ?? createRadioLayer(context, this.musicService));
    }

    /** What a chef wears in the wardrobe (doc 45 §16.7): the walker's own for this client, presence for a peer. */
    private chefWears(kitchen: KitchenLink, index: number): readonly string[] {
        if (index === kitchen.self) return this.player?.driver?.getAccessories() ?? [];
        const peer = kitchen.state.chefs[index]?.peer;
        return parseAccessoryIds(this.session.peers().find(p => p.peerId === peer)?.accessories);
    }

    /** One of the local chef's intents, as if pressed (`__pmdTestApi.restaurantIntent`). */
    submitIntent(intent: KitchenIntent): boolean {
        if (!this.kitchen || this.kitchen.ended) return false;
        this.kitchen.submit(intent);
        for (const layer of this.layers) layer.submitted?.(intent);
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

    /**
     * Once a frame: read the stick, draw what the session last applied. The
     * session steps itself (its own frame loop: the host frames, everyone
     * reduces), so nothing here advances the machine.
     */
    private tickService(): void {
        const kitchen = this.kitchen;
        if (!kitchen) return;
        this.readPause(kitchen);
        this.readMove(kitchen);
        this.followGrid(kitchen);
        const { prev, cur, alpha } = kitchen.frame();
        this.view?.render(cur, prev, alpha);
        for (const layer of this.layers) layer.render(cur, prev, alpha);
        // The hidden walker rides along with the chef, so presence, the
        // camera follow and anything else that asks "where is the player"
        // keep a true answer through the service.
        const at = this.view?.bodyAt(kitchen.self);
        if (at) this.player.sprite.setPosition(at.x, at.y);
        this.publishHud(kitchen);
        this.followPhase(kitchen);
    }

    /** Hand the HUD the state just applied — once per tick, never per frame. */
    private publishHud(kitchen: KitchenLink): void {
        const state = kitchen.state;
        if (state === this.publishedState) return;
        this.publishedState = state;
        // The café's name on every surface is the run's sign — the host's (R18).
        this.records.showRunSign(state.run ? (state.run.sign ?? null) : undefined);
        const names: Record<string, string> = {};
        if (this.session.isActive()) {
            for (const peer of this.session.peers()) names[peer.peerId] = peer.name;
        }
        const stats = kitchen.stats();
        this.hud.publish({
            state,
            self: kitchen.self,
            tables: gridOf(state).tables,
            names,
            host: kitchen.hostIndex,
            tutorial: this.tutorialShift,
            watching: kitchen.watching ?? undefined,
            // The sync chip (doc 39 §2.12) is a party's: solo has nobody to be out of step with.
            sync: kitchen.solo || !stats
                ? undefined
                : { trouble: stats.syncTrouble, desyncs: stats.desyncs, rttMs: stats.rttMs },
        });
    }

    /**
     * What the machine's phase asks of the scene: settle and show a closed
     * day once; save a run's checkpoint on reaching planning (§13.4); and
     * leave service mode when a run is over.
     */
    private followPhase(kitchen: KitchenLink): void {
        const state = kitchen.state;
        const run = state.run;
        if (state.phase !== 'planning' && this.planning.state()) this.planning.clear();
        if (state.phase !== 'countdown') this.closeDayCard();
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
            // Not over this client's own results either, until they close.
            if (this.planning.state() !== state && !this.leaveAtPlanning && !this.readingResults) {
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
            // A spectator banked nothing in this run: no summary of somebody else's pay.
            if (run?.status === 'retired' && this.summaryShownFor !== run.id && kitchen.self >= 0) {
                this.summaryShownFor = run.id;
                void this.closeRetiredRun(state);
            }
            this.endService();
        }
    }

    /** Settle the local chef's day, then the results; then the lobby, planning or the door. */
    private async closeDay(kitchen: KitchenLink): Promise<void> {
        const state = kitchen.state;
        if (kitchen.self < 0) {
            // A spectator cooked nothing and is paid nothing: a live run goes
            // on to planning, where the doors seat them; anything else ends here.
            if (state.run?.status !== 'on') this.endService();
            return;
        }
        const tutorial = this.tutorialShift;
        let payout: RestaurantPayout;
        try {
            payout = await this.records.settle(state, tutorial ? `tutorial:${this.serviceKey}` : this.serviceKey);
            if (tutorial) await this.records.completeTutorial();
        } catch (error) {
            // An unwritable save must not strand the player behind a closed
            // door: the results still open, saying nothing was paid.
            this.crashReports.reportRejection('restaurant/settle-day')(error);
            payout = {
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
        }
        if (!this.scene.isActive() || this.kitchen !== kitchen) return;

        this.dialogBusy = true;
        this.readingResults = true;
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
        this.readingResults = false;
        if (!this.scene.isActive() || this.kitchen !== kitchen) return;

        const run = state.run;
        if (run && run.status === 'on') {
            // Planning saves the checkpoint (followPhase), and a Leave walks
            // out once it has — so a run left here resumes at that planning.
            // Only the host's Continue moves the run on (§16.6); a guest's
            // closes the dialog, and the host's `next` arrives in a frame.
            this.leaveAtPlanning = choice === 'leave';
            kitchen.host({ kind: 'next' });
            // A guest who read slower than the host may already stand in
            // planning, its checkpoint saved: then Leave goes now.
            if (this.leaveAtPlanning && kitchen.state.phase === 'planning' && this.checkpointKey === `${run.id}:${run.day + 1}`) {
                this.leaveAtPlanning = false;
                this.endService();
                this.walkOut();
            }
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
            this.crashReports.reportRejection('restaurant/settle-retired-run')(error);
        }
        if (!this.scene.isActive()) return;
        await this.showRunSummary(state, pay);
    }

    /** The run summary (§16.5) — the whole run, your pay, its quests and milestones. */
    private async showRunSummary(state: KitchenState, pay: RestaurantSummaryPay): Promise<void> {
        const run = state.run;
        if (!run) return;
        this.records.showRunSign(run.sign ?? null);
        const data = runSummaryOf(
            state,
            pay,
            this.records.runNotesFor(run.id),
            this.records.record(),
            this.serverClock.gameDay(),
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
    private async savePlanningCheckpoint(kitchen: KitchenLink): Promise<void> {
        // A spectator has not cooked in this run: it is not theirs to continue.
        const checkpoint = kitchen.self < 0 ? null : checkpointOf(kitchen.state, this.checkpointMeta());
        if (checkpoint) {
            this.savedCheckpoint = checkpoint;
            if (this.restartFrom) this.restartFrom = { setup: { ...this.restartFrom.setup, resume: checkpoint }, open: true };
            await this.records.saveCheckpoint(checkpoint).catch(this.crashReports.reportRejection('restaurant/save-checkpoint'));
        }
        if (this.leaveAtPlanning && this.kitchen === kitchen && this.scene.isActive()) {
            this.leaveAtPlanning = false;
            this.endService();
            this.walkOut();
        }
    }

    /** What a checkpoint saved from this room knows that the machine does not: when, the palette, our name. */
    private checkpointMeta(): CheckpointMeta {
        const swatch = atlasSwatch(this.palette.wallpaper ?? this.palette.floor);
        return {
            savedAt: Date.now(),
            palette: { tileset: swatch?.tileset ?? '', variant: swatch?.variant ?? '' },
            names: { [this.session.selfId]: this.storyText('story.restaurant.hud.you') },
        };
    }

    // ─── the day card and the solo pause (§12, §13.2) ───

    /**
     * The day's intro card, before the 3-2-1: solo, the runner is held while
     * it is up, so the countdown starts when the player has read it (any input
     * dismisses it). A party cannot hold its countdown, so there the card is
     * read during it and closes when it ends (`followPhase`). Either way the
     * card is gone when play starts — it sits over the room, and the top
     * counters are the kitchen (R20) — and the rule stays on the HUD badge
     * all day.
     */
    private async showDayCard(kitchen: KitchenLink, card: DayCardView): Promise<void> {
        const party = !kitchen.solo;
        if (!party) {
            this.holdRunner = true;
            kitchen.pause();
        }
        this.dialogBusy = true;
        const ref = this.dialogService.open<RestaurantDayCardComponent, DayCardDialogData>(RestaurantDayCardComponent, {
            data: { ...card, party },
        });
        this.dayCardRef = ref;
        await firstValueFrom(ref.closed);
        if (this.dayCardRef === ref) this.dayCardRef = undefined;
        this.dialogBusy = false;
        if (party) return;
        this.holdRunner = false;
        if (this.kitchen === kitchen) kitchen.resume();
    }

    /**
     * The day card closes itself when the doors open: nobody's key holds a
     * party's countdown (§12), and a solo card that outlived its hold (a
     * restart, a resume) must not either — a card left up would sit over the
     * room, and over this chef's input, through the service it announced.
     */
    private closeDayCard(): void {
        this.dayCardRef?.close();
        this.dayCardRef = undefined;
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
     * never over the results (the doors are already shut). Solo only: a
     * party's room cannot stop for one chef (§12).
     */
    private readPause(kitchen: KitchenLink): void {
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
        if (!kitchen.solo || kitchen.ended || now - this.pauseClosedAt < 250) return;
        void this.openPause(kitchen);
    }

    /**
     * The pause menu: the runner stops (no frames, so the state does not
     * move — pause is a runner flag, never a machine field), and every choice
     * but *Settings* ends it. The two destructive ones ask first, with the
     * safe answer as the default.
     */
    private async openPause(kitchen: KitchenLink): Promise<void> {
        this.holdRunner = true;
        kitchen.pause();
        this.dialogBusy = true;
        try {
            for (;;) {
                const data = pauseDataOf(kitchen.state, this.savedDay(kitchen.state));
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
                kitchen.resume();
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
    private async saveAndLeave(kitchen: KitchenLink): Promise<void> {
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
        // The settling fade: a bare FADE_OUT_COMPLETE wait never fires if the
        // arrival fade-in takes the effect over, and the player is locked.
        void this.fadeOut(300).then(() => this.departTo(exit));
    }

    /** Arrows / WASD, then the stick (pad or touch deck) — the walker's own precedence. */
    private readMove(kitchen: KitchenLink): void {
        let dir: KitchenDir = 0;
        // A spectator has no chef to move, and a parked one's `mv` lands nowhere.
        if (kitchen.watching) return;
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
        // `mv` is superseded — only a CHANGE is worth a message (§3.3), and
        // only this scene's own change: a bot's or the test API's `mv` holds
        // until the keys say otherwise.
        if (dir === this.lastMove || kitchen.ended) return;
        this.lastMove = dir;
        kitchen.move(dir);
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
     * chef on — a chef cell is always one the lobby walks (bar the doorway
     * and the chef's table: `nearestLobbyCell`), and the walker's 16 px feet
     * fill it exactly.
     */
    private endService(): void {
        const kitchen = this.kitchen;
        if (!kitchen) return;
        this.detachAutopilot?.();
        this.detachAutopilot = undefined;
        this.closeDayCard();
        kitchen.stop();
        this.lastKitchen = kitchen;
        this.kitchen = undefined;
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
        this.layerSelf = -1;
        this.view?.destroy();
        this.view = undefined;
        this.viewRoster = '';
        // The lobby walks the room as authored (its colliders are the blueprint's).
        if (this.roomKinds) {
            this.roomKinds = undefined;
            this.drawRoom();
        }

        const sprite = this.player?.sprite;
        const body = sprite?.body as Phaser.Physics.Arcade.Body | undefined;
        if (body) body.enable = true;
        // A spectator had no chef: the walker is still where it walked in.
        if (sprite && body && chef) {
            const cell = nearestLobbyCell(this.layout, chefCell({ w: this.layout.w }, chef));
            const at = standOnCell(this.layout.w, cell);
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
        const stats = kitchen?.stats() ?? null;
        return structuredClone({
            phase: state ? state.phase : 'lobby',
            tick: state?.tick ?? 0,
            hash: state ? hashOf(state) : 0,
            desyncs: stats?.desyncs ?? 0,
            isHost: kitchen ? kitchen.isHost : true,
            self: kitchen ? kitchen.self : -1,
            watching: this.kitchen?.watching ?? null,
            solo: kitchen?.solo ?? true,
            frameSeq: kitchen?.frameSeq ?? 0,
            pending: stats?.pending ?? 0,
            syncTrouble: stats?.syncTrouble ?? false,
            rttMs: stats?.rttMs ?? null,
            run: state?.run ? { day: state.run.day, status: state.run.status, till: state.run.till } : null,
            radioAt: state?.radio?.at ?? null,
            layout: state?.layout ?? null,
            bot: {
                on: this.autopilot,
                attached: this.detachAutopilot !== undefined,
                ...this.autopilotTally,
                crew: this.pilot?.describe() ?? [],
            },
            lobby: this.lobby.atTable()
                ? {
                      seats: this.lobby.seats().map(seat => seat.id),
                      ready: this.lobby.seats().map(seat => seat.ready),
                      host: this.lobby.state()?.hostId ?? '',
                      proposed: this.lobby.proposal() !== null,
                  }
                : null,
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
        });
    }

    /** `__pmdTestApi.restaurantIntent()`: untrusted input, parsed like a wire payload. */
    debugRestaurantIntent(raw: unknown): boolean {
        const intent = parseKitchenIntent(raw);
        return intent ? this.submitIntent(intent) : false;
    }

    /**
     * `__pmdTestApi.restaurantHost()`: one HOST input (doc 45 §16.6) —
     * `{ kind: 'layout', rows, vessels }`, `{ kind: 'radio', at }`,
     * `{ kind: 'open', roster }`, `{ kind: 'next' }` … — parsed like a frame's
     * `h`, and handed to the sink the planning panel and the results use.
     * False when malformed, when no service runs, or on a guest (only the
     * host frames; a guest's panel mirrors).
     */
    debugRestaurantHost(raw: unknown): boolean {
        const input = parseTickInput({ h: raw });
        if (!input || !('h' in input) || !this.kitchen) return false;
        return this.kitchen.host(this.seatWaiting(input.h));
    }

    /**
     * `__pmdTestApi.restaurantBot(on)`: the crew bot cooks this client's chef
     * in every service from now on (the running one included) — through the
     * session like a press, so a party's bots put real intents on the wire
     * (`KitchenAutopilot`; doc 45 §8.3's probe). Every client of a party
     * must turn it on before the doors open, so their crews start alike.
     */
    /**
     * `__pmdTestApi.restaurantTutorialSeconds(s)`: Spinda's shift lasts `s`
     * seconds this visit instead of `BALANCE.restaurant.tutorial.seconds`.
     * The machine still clamps it to `serviceSecondsFloor`, so it is the
     * same service on the same clock, only shorter: the café's e2e waits
     * the shift out on the real clock and needs no full minute of it.
     */
    debugTutorialLength(seconds: number): boolean {
        if (!Number.isFinite(seconds) || seconds <= 0) return false;
        this.debugTutorialSeconds = Math.round(seconds);
        return true;
    }

    debugRestaurantBot(on: boolean): boolean {
        this.autopilot = on;
        this.detachAutopilot?.();
        this.detachAutopilot = undefined;
        if (on && this.kitchen) this.attachAutopilot();
        return true;
    }

    /**
     * `__pmdTestApi.restaurantPlantRun()`: day 1 of the last run on screen
     * (its card, its chefs, its café's dishes and playlist) cooked again by
     * the crew bot in the pure machine on a fresh seed until one is WON, and
     * that run's day-2 checkpoint kept on this save — the Continue tab's row
     * (`botWonCheckpoint`). The run lost here keeps its own id and its payout;
     * the planted one is a different run. Null without a run to copy, or when
     * no seed tried is won.
     */
    async debugPlantRun(): Promise<{ runId: string; day: number } | null> {
        const state = (this.kitchen ?? this.lastKitchen)?.state;
        const run = state?.run;
        if (!state || !run) return null;
        const setup: KitchenSetup = {
            seed: run.seed,
            blueprintId: state.blueprintId,
            menu: [...state.menu],
            chefs: state.chefs.map(chef => ({ peer: chef.peer, species: chef.species })),
            assists: { ...state.assists },
            species: [...run.species],
            run: { remix: run.remix, dishes: [...run.dishes], playlist: [...(state.radio?.playlist ?? [])] },
        };
        if (run.sign) setup.run!.sign = run.sign;
        if (state.special) setup.special = state.special;
        const seeds = Array.from({ length: PLANT_SEEDS }, (_, i) => (run.seed + 1 + i) | 0);
        const checkpoint = botWonCheckpoint(setup, this.checkpointMeta(), seeds);
        if (!checkpoint) return null;
        await this.records.saveCheckpoint(checkpoint);
        return { runId: checkpoint.runId, day: checkpoint.day };
    }

    private attachAutopilot(): void {
        const pilot = new KitchenAutopilot();
        this.pilot = pilot;
        const session = this.kitchenSession;
        const tally = this.autopilotTally;
        this.detachAutopilot = session.onEveryApplied(state => {
            tally.states += 1;
            tally.pressed += pilot.applied(state, session).length;
        });
    }

    protected override onShutdown(): void {
        this.ambience?.destroy();
        this.ambience = undefined;
        this.hud.clear();
        this.planning.clear();
        this.records.showRunSign(undefined);
        this.detachPlanning?.();
        this.detachPlanning = undefined;
        for (const layer of this.layers) layer.destroy();
        this.layers = [];
        this.radio = undefined;
        this.view?.destroy();
        this.view = undefined;
        this.detachAutopilot?.();
        this.detachAutopilot = undefined;
        this.kitchen?.stop();
        this.kitchen = undefined;
        this.chefTable?.destroy();
        this.chefTable = undefined;
        this.moveKeys = undefined;
        super.onShutdown();
    }
}
