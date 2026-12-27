import Phaser from 'phaser';
import { inject, signal } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from '../../town/scenes/district/district.scene';
import { dir8ToHeading } from '../../../shared/lib/grid/heading';
import type { DistrictStationDef } from '../../../core/scenes/district-kit/district-stations';
import type { DistrictDescriptor } from '../../../core/scenes/district-kit/district-descriptor';
import { districtCacheKey } from '../../../core/scenes/district-kit/district-descriptor';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';
import { TableProp } from '../../../core/scenes/hub-props/table-prop';
import { INTERIOR_DEPTHS } from '../../home/scenes/interior-set';
import { DISTRICT_DEPTHS, districtPropDepth } from '../../../core/scenes/district-kit/district-plumbing';
import { queueKitchenSfx } from '../config/kitchen-sfx.config';
import {
    CAFE_ATLAS,
    CAFE_STOVE_FPS,
    CAFE_STOVE_FRAMES,
    CAFE_SURFACE_LIFT,
} from '../config/restaurant/cafe-furniture';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import type { CellKind } from '../config/restaurant/blueprints';
import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../config/restaurant/blueprints';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { activeGamepad, padButtonPressed, padVector } from '../../../shared/lib/input/gamepad-poll';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { gridOf, kitchenHash } from '../lib/kitchen/kitchen-machine';
import type { KitchenAssists, KitchenSetup, KitchenState } from '../lib/kitchen/kitchen-machine';
import { chefCell } from '../lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenHostInput, KitchenIntent } from '../lib/kitchen/kitchen-protocol';
import type { KitchenRunSetup } from '../lib/kitchen/kitchen-machine';
import { kitchenRunId } from '../lib/kitchen/kitchen-protocol';
import { parseKitchenIntent, parseRestaurantCheckpoint, parseTickInput } from '../lib/kitchen/kitchen-parse';
import { KitchenAutopilot } from '../lib/kitchen/kitchen-autopilot';
import { botWonCheckpoint } from '../lib/kitchen/kitchen-bot';
import { DEV_TOOLS } from '../../../core/services/dev-state/dev-tools';
import {
    CAFE_DEV_DAYS,
    devRunCheckpoint,
    sendCafeServiceAction,
    type CafeDevAction,
    type CafeDevRefusal,
} from '../../dev-tools/services/cafe-dev-actions';
import { checkpointOf } from '../lib/kitchen/kitchen-run';
import type { CheckpointMeta } from '../lib/kitchen/kitchen-run';
import type { RestaurantCheckpoint } from '../lib/kitchen/kitchen-run';
import { cafeLevel, runPayFor, unlockedDishes, weeklyBestOf, weeklyServiceKey } from '../lib/economy/restaurant-records';
import type { RestaurantPayout } from '../lib/economy/restaurant-records';
import type { PmdRestaurantRecord } from '../lib/economy/restaurant-records';
import { cafeStyle } from '../lib/economy/restaurant-rewards';
import type { CafeCosmeticDef } from '../config/restaurant-quests.config';
import { SpindaShopComponent } from '../ui/spinda-shop/spinda-shop.component';
import type { SpindaShopChoice } from '../ui/spinda-shop/spinda-shop.component';
import { RestaurantSummaryComponent } from '../ui/summary/restaurant-summary.component';
import { runSummaryOf } from '../ui/summary/restaurant-summary.model';
import type {
    RestaurantSummaryData,
    RestaurantSummaryPay,
} from '../ui/summary/restaurant-summary.model';
import { RestaurantHudStore } from '../ui/hud/restaurant-hud.store';
import { RestaurantResultsComponent } from '../ui/results/restaurant-results.component';
import { resultsSummary } from '../ui/results/restaurant-results.model';
import type {
    RestaurantResultsChoice,
    RestaurantResultsData,
} from '../ui/results/restaurant-results.model';
import { CafeWeeklyService } from '../services/cafe-weekly.service';
import { RestaurantRecordsService } from '../services/restaurant-records.service';
import { WardrobeOwnershipService } from '../../../core/services/wardrobe/wardrobe-ownership.service';
import { parseAccessoryLook, type AccessoryLook } from '../../../shared/config/accessories.config';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { GUILD_NIGHT_REPORT } from '../../multiplayer/services/guild-night-report';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import type { RestaurantStart } from '../services/restaurant-lobby';
import { checkpointEntriesOf, unlocksOfRecord } from '../services/restaurant-lobby';
import { RestaurantLobbyDialogComponent } from '../ui/restaurant-lobby/restaurant-lobby-dialog.component';
import { SETTINGS_DIALOG } from '../../../core/dialogs/settings.dialog';
import { RestaurantTitleComponent } from '../ui/title/restaurant-title.component';
import { JuiceBarDialogComponent } from '../ui/dialog/juice-bar/juice-bar-dialog.component';
import { WeeklyShiftDialogComponent } from '../ui/dialog/weekly-shift/weekly-shift-dialog.component';
import type { WeeklyShiftDialogData } from '../ui/dialog/weekly-shift/weekly-shift-dialog.component';
import { weeklyShiftFor } from '../config/weekly-shift.config';
import { weeklyShiftSetup } from '../lib/kitchen/weekly-shift';
import { nextGameWeekRollover } from '../../../shared/lib/time/game-week';
import { titleDataOf } from '../ui/title/restaurant-title.model';
import type {
    RestaurantTitleChoice,
    RestaurantTitleData,
} from '../ui/title/restaurant-title.model';
import { RestaurantDayCardComponent } from '../ui/day-card/restaurant-day-card.component';
import { dayCardOf } from '../ui/day-card/restaurant-day-card.model';
import type { DayCardView } from '../ui/day-card/restaurant-day-card.model';
import type { DayCardDialogData } from '../ui/day-card/restaurant-day-card.component';
import { RestaurantRecordsBoardComponent } from '../ui/records/restaurant-records-board.component';
import { recordsBoardOf } from '../ui/records/restaurant-records-board.model';
import type { RecordsBoardView } from '../ui/records/restaurant-records-board.model';
import { RestaurantPauseComponent } from '../ui/pause/restaurant-pause.component';
import { RestaurantRecipesComponent } from '../ui/recipes/restaurant-recipes.component';
import { pauseRecipesOf, titleRecipesOf } from '../ui/recipes/restaurant-recipes.model';
import type { RestaurantRecipesData } from '../ui/recipes/restaurant-recipes.model';
import { pauseConfirmOf, pauseDataOf } from '../ui/pause/restaurant-pause.model';
import type {
    RestaurantPauseChoice,
    RestaurantPauseData,
} from '../ui/pause/restaurant-pause.model';
import type { RestaurantLobbyDialogData } from '../ui/restaurant-lobby/restaurant-lobby-dialog.component';
import { dailySpecial } from './daily-special';
import { KitchenLink } from './kitchen-link';
import { RestaurantSessionService } from '../services/restaurant-session.service';
import { framesFlow } from '../services/restaurant-session';
import { RestaurantLobbyService } from '../services/restaurant-lobby.service';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';
import { TownLightingService } from '../../../core/services/scene-lighting/town-lighting.service';
import { lightingPhaseAtTime } from '../../../shared/lib/lighting/lighting-clock';
import { CafeAmbience } from './ambience/cafe-ambience';
import type { CafeRoomMode } from './ambience/cafe-ambience';
import { BALANCE } from '../../../shared/config/balance.config';
import { FACING_IDLE, keyVector, moveDirFor, steerFacing, stickDirFor } from './kitchen-move-input';
import type { FacingLatch, KeyReleaseStamps } from './kitchen-move-input';
import { KitchenClickControl } from './kitchen-click';
import { TOUCH_PAD_ID } from './input/kitchen-bindings';
import { HeldInputService } from '../../../core/services/input/held-input.service';
import { INPUT_ACTIONS, type InputAction } from '../../../shared/config/input-bindings.config';
import { KitchenView } from './kitchen-view';
import {
    peerSpriteVariant,
    spriteVariantFor,
} from '../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { KitchenLayer, KitchenLayerContext } from './kitchen-layers';
import type { KitchenGrid } from '../lib/kitchen/kitchen-grid';
import { isChefWay } from '../lib/kitchen/kitchen-grid';
import { drawStationArt } from './stations/station-art';
import { createStationsLayer } from './stations';
import { createCustomersLayer } from './customers';
import { createPlanningLayer } from './planning';
import { TouchDeckService } from '../../../core/services/touch-device/touch-deck.service';
import { RestaurantPlanningService } from '../services/restaurant-planning.service';
import { needsTutorial, tutorialSetup, TUTORIAL_PITCH } from './tutorial/tutorial-shift';
import { createTutorialLayer } from './tutorial/tutorial-layer';
import { RestaurantTutorialCoachStore } from '../ui/tutorial-coach/restaurant-tutorial-coach.store';
import { createRadioLayer } from './radio';
import { createCosmeticsLayer } from './cosmetics';
import { createFxLayer } from './fx';
import { lobbyTrack, runPlaylist } from './radio/radio-track';
import { chatBubbleLifetimeMs } from '../../multiplayer/lib/chat/chat-bubbles';
import { CafeSongDirector } from './radio/cafe-song-director';
import type { RadioSongs } from './radio';
import {
    SongListDialogComponent,
    type SongListDialogData,
    type SongListView,
} from '../ui/dialog/song-list/song-list-dialog.component';
import type { SceneChatBody } from '../../multiplayer/lib/chat/scene-chat-layer';
import { createDayCoachLayer, createModifiersLayer } from './modifiers';
import {
    DEFAULT_PALETTE_DUNGEON,
    ROOM_CELL_PX,
    paletteFor,
    paletteSwatch,
    restaurantDescriptor,
    restaurantLayout,
    restaurantMap,
    nearestLobbyCell,
    recordsBoardWall,
    restaurantStations,
    roomShape,
    cellCentre,
    chefTablePiece,
    standOnCell,
    WALL_ROWS_ABOVE,
} from './restaurant-map';
import { backWallDecor, recordsPlaque, roomArt, thresholdRules } from './room/room-art';
import { CafeDaylight, cafeDayProgress } from './room/cafe-daylight';
import type { CafeLightReport } from './room/cafe-daylight';
import type { RoomBand, RoomPiece } from './room/room-art';
import { CafeCamera } from './room/cafe-camera';
import { playCafeLoop } from './room/cafe-anim';
import type { RestaurantLayout, RestaurantPalette, RestaurantStationKey } from './restaurant-map';
import { ZOSMA_COUNTER_KEY, ZOSMA_COUNTER_LABEL_KEY } from './restaurant-map';

/** The radio's walk-up between services (owner 2026-11-26): the song list. */
const RADIO_WALKUP_KEY = 'cafe-radio';
/** How near the set its walk-up offers itself: a chef standing beside it, never across the room. */
const RADIO_REACH_PX = 30;
/** Chat bubbles in the café: over the chefs, under the kitchen's prompts and rings (`stationLabel - 1`). */
const CHAT_BUBBLE_DEPTH = DISTRICT_DEPTHS.stationLabel - 2;
import { ZosmaCafeService } from '../services/zosma-cafe.service';
import { ZosmaCafePromptsService } from '../services/zosma-cafe-prompts.service';
import { ZosmaCafeMealService } from '../services/zosma-cafe-meal.service';
import { ZosmaCafeKitchenService } from '../services/zosma-cafe-kitchen.service';
import { FeatureGateService } from '../../town/services/feature-gate.service';
import {
    ZosmaCafeDialogComponent,
    type ZosmaCafeDialogData,
} from '../ui/dialog/zosma-cafe/zosma-cafe-dialog.component';
import { cafeIsServing, cafeSignName } from '../lib/kitchen/zosma-cafe-view';
import { zosmaThemeAwning, zosmaThemeCloth } from '../config/zosma-cafe.config';
import { makeWorldTextReadable } from '../../../shared/lib/canvas-text/screen-text-size';
import { ServerClock } from '../../../core/services/clock/server-clock.service';

/** An i18n line's params, as the strings `storyText` takes. */
function stringParams(params: Record<string, string | number>): Record<string, string> {
    return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)]));
}

/** Scene data: which room to draw. Everything is optional — the Grounds' door passes only `from`. */
export interface RestaurantSceneData {
    from?: string;
    /** Layout to stand in (R3's lobby picks it). Default: the Open Kitchen (`DEFAULT_BLUEPRINT_ID`). */
    blueprintId?: string;
    /** Dungeon whose townsfolk come in as customers. Default: Tiny Woods. */
    paletteDungeon?: string;
    /**
     * A service for a DIFFERENT room than the one on screen — the lobby's
     * dealt start (R3), or Spinda's tutorial shift on its own layout: the
     * scene rebuilds in that layout and palette, then starts it.
     */
    pendingStart?: KitchenSetup;
    /** `pendingStart` is Spinda's tutorial shift (§5.3), which runs on its own layout. */
    pendingTutorial?: boolean;
    /** `pendingStart` is the Weekly Shift (doc 45 §20), on the week's own layout. */
    pendingWeekly?: WeeklyShiftMode;
    /**
     * A party's service already running, to spectate once the room is
     * rebuilt in its layout (§1.2, §3.6) — the run id the chefs answered with.
     */
    pendingWatch?: string;
}

/** The Weekly Shift a service is, for as long as it runs: across a room rebuild and a restart. */
export interface WeeklyShiftMode {
    /** The game week it was dealt for. */
    week: string;
    /**
     * The layout the room had before. The week's own is lent (a player may
     * not have unlocked it), so the room goes back to this one afterwards:
     * *New run* and the chef's table both start from the room on screen.
     */
    home: string;
}

/** What kind of one-day service `startService` starts; neither field: an ordinary one, or a run. */
interface ServiceMode {
    tutorial?: boolean;
    weekly?: WeeklyShiftMode;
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
    /**
     * The café's song (owner 2026-11-26): who the head chef is, their pick
     * between services, the track the music is on, and whether the song list
     * is open.
     */
    song: { headChef: string; isHeadChef: boolean; pick: string; playing: string | null; listOpen: boolean };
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
 * The room's stand-ins while the café atlas is not in (a first visit's
 * first frames, an offline CDN): each piece's footprint in the art's own
 * palette (`docs/design/cafe-art/style-guide.md`), keyed by its frame's
 * name or that name's first word — so the Diner still reads as a tiled
 * kitchen behind a counter and a boarded dining room, not a void.
 */
const FLAT_FILL: Readonly<Record<string, number>> = {
    floor: 0xd09858,
    floor_kitchen: 0xf0d898,
    rug: 0xa83830,
    wall: 0x583818,
    wall_back: 0xf8f0c8,
    counter: 0xa87038,
    station_stove: 0x384050,
    station_sink: 0x98a8b8,
    station_pass: 0xd85848,
    station_hatch: 0xd85848,
    station_bin: 0x805020,
    station_radio: 0xa87038,
    crate: 0x805020,
    table: 0xf0d898,
    stool: 0xa83830,
    door: 0xa83830,
    plant: 0x308848,
};
const FLAT_EDGE = 0x282018;
/** Round the room: the HUD mockup's dark walnut, so the bars and the room's edge are one backdrop. */
const VOID_COLOUR = 0x241c16;

/** Where each non-standing band of the room draws (props y-sort with the Pokémon instead). */
const ROOM_BAND_DEPTH: Readonly<Record<Exclude<RoomBand, 'prop'>, number>> = {
    floor: INTERIOR_DEPTHS.floorSkin,
    threshold: INTERIOR_DEPTHS.threshold,
    rug: INTERIOR_DEPTHS.floorSkin + 0.75,
    wall: INTERIOR_DEPTHS.wallSkin,
    decor: INTERIOR_DEPTHS.wallSkin + 0.5,
};

/** The door's warm spill on the boards (the style guide's flame brass, faint). */
const DOOR_LIGHT = { colour: 0xf8e070, alpha: 0.22 } as const;

/**
 * A café tablecloth (§16.4) over a round table's top, centred on (`cx`,
 * `cy`): a palette choice laid on the approved table, with a hem so it reads
 * as cloth on wood. The top is 17×9 world px (`table_flower`, 19×20).
 */
function drawTablecloth(g: Phaser.GameObjects.Graphics, cx: number, cy: number, cloth: CafeCosmeticDef): void {
    const [base, mark] = cloth.colours;
    const rx = 8;
    const ry = 4.5;
    g.fillStyle(base, 1).fillEllipse(cx, cy, rx * 2, ry * 2);
    if (cloth.pattern === 'check') {
        for (let i = -3; i <= 2; i++) {
            for (let j = -2; j <= 1; j++) {
                const x = cx + i * 2.5;
                const y = cy + j * 2.5;
                const inside = ((x + 1.25 - cx) / rx) ** 2 + ((y + 1.25 - cy) / ry) ** 2 < 0.8;
                if ((i + j) % 2 === 0 && inside) g.fillStyle(mark, 0.8).fillRect(x, y, 2.5, 2.5);
            }
        }
    } else if (cloth.pattern === 'berry') {
        for (const [dx, dy] of [[-4, -1], [3, -2], [-1, 2], [5, 1]] as const) {
            g.fillStyle(mark, 1).fillCircle(cx + dx, cy + dy, 1.2);
        }
    }
    g.lineStyle(1, mark, 1).strokeEllipse(cx, cy, rx * 2, ry * 2);
}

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
 * (`RestaurantRecordsService.settle` — paid now, in a run too) and the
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

    private readonly hud = inject(RestaurantHudStore);
    private readonly records = inject(RestaurantRecordsService);
    private readonly cafeWeekly = inject(CafeWeeklyService);
    private readonly serverClock = inject(ServerClock);
    private readonly wardrobeOwnership = inject(WardrobeOwnershipService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly planning = inject(RestaurantPlanningService);
    private readonly deck = inject(TouchDeckService);
    private readonly kitchenSession = inject(RestaurantSessionService);
    /** Hears of each day the party closed (doc 107 §2). */
    private readonly guildNight = inject(GUILD_NIGHT_REPORT);
    /** Sprint (`INPUT_ACTIONS.SPRINT`), read as the walker reads it: the player's binding, held. */
    private readonly heldInput = inject(HeldInputService);
    /**
     * Click (or tap) to walk the chef and use a station during a service
     * (`kitchen-click.ts`, owner 2026-11-26). Between services the café is a
     * district, and the square's own click walk walks the walker.
     */
    private readonly clickControl = new KitchenClickControl(this, {
        clickableKitchen: () => this.clickableKitchen(),
        refusal: () => this.clickRefusal(),
        reducedMotion: () => prefersReducedMotion(),
    });
    private readonly lobby = inject(RestaurantLobbyService);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly tutorialCoach = inject(RestaurantTutorialCoachStore);
    private readonly townClock = inject(TownLightingService);
    /** The Zosma café (doc 75 §6.2): `null` unless the relay sent this room one. */
    private readonly zosmaCafe = inject(ZosmaCafeService);
    /** Built here, as the café room is the only place its offer and idle prompts can come from. */
    private readonly zosmaPrompts = inject(ZosmaCafePromptsService);
    /** Built here too: a served order (the visitor's meal, the crew's wage) only arrives in this room (doc 75 §2.6). */
    private readonly zosmaMeals = inject(ZosmaCafeMealService);
    /** Built here as well: the crew's kitchen cooks the café's orders, and only from this room (doc 75 §3.5). */
    private readonly zosmaKitchen = inject(ZosmaCafeKitchenService);
    private readonly featureGate = inject(FeatureGateService);
    /** Dev tools → Café's gate (`cafeDevAction`); `DistrictScene` keeps its own private one. */
    private readonly devTools = inject(DEV_TOOLS);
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
    /** That service is Spinda's tutorial shift (`RestaurantSceneData.pendingTutorial`). */
    private pendingTutorial = false;
    /** That service is the Weekly Shift (`RestaurantSceneData.pendingWeekly`). */
    private pendingWeekly?: WeeklyShiftMode;
    /** A running service to spectate once the rebuilt room is ready (`RestaurantSceneData.pendingWatch`). */
    private pendingWatch?: string;
    /** The run whose snapshot this client is waiting on, to spectate it. */
    private joiningRun?: string;
    /** The title card while it is up — a running service found on walking in closes it. */
    private titleRef?: DialogRef<unknown, RestaurantTitleComponent>;

    private roomObjects: Phaser.GameObjects.GameObject[] = [];
    private recordsBoard?: Phaser.GameObjects.Graphics | Phaser.GameObjects.Image;
    private chefTable?: TableProp | Phaser.GameObjects.Image;
    private cafeCamera?: CafeCamera;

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
    /** Stop recording `__pmdTestApi.restaurantChefTrail(true)`. */
    private detachChefTrail?: () => void;
    /** What the crew bot did this visit — the probe's evidence that both clients cooked. */
    private autopilotTally = { states: 0, pressed: 0 };
    /** The crew bot riding this service, if any — its jobs are the probe's diagnosis of a stall. */
    private pilot?: KitchenAutopilot;
    /** The room's light, following the service day (`room/cafe-daylight.ts`). */
    private daylight?: CafeDaylight;
    /** The move, facing and sprint last handed to the kitchen: only a change is sent. */
    private lastMove: { d: KitchenDir; face: KitchenDir; run: boolean } = { d: 0, face: 0, run: false };
    /** The move filter's facing latch (`steerFacing`) and the stick's octant (`stickDirFor`). */
    private facing: FacingLatch = FACING_IDLE;
    private stickDir: KitchenDir = 0;
    /** Which input moved the chef last, so a stop is timed on that input's clock. */
    private moveSource: 'keys' | 'stick' = 'keys';
    /** The one-day service's pay-once id (`kitchenRunId(seed)`); a run keys itself per day. */
    private serviceKey = '';
    /** The running service is Spinda's tutorial shift. */
    private tutorialShift = false;
    /** The running service is the Weekly Shift. */
    private weeklyShift?: WeeklyShiftMode;
    /** `__pmdTestApi.restaurantTutorialSeconds`: this visit's tutorial length, when a spec shortened it. */
    private debugTutorialSeconds?: number;
    /** The day already settled (a service key or `runId:day`), so a frozen `ended` settles once. */
    private settledKey?: string;
    /** The day being settled, by the same key: the results wait for the one payment (`settleClosedDay`). */
    private dayPay?: { key: string; payout: Promise<RestaurantPayout> };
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
     * whether the doors then open straight away, and what kind of service it is.
     */
    private restartFrom?: { setup: KitchenSetup; open: boolean; mode: ServiceMode };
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
    /** Who picks the song and what plays (`radio/cafe-song-director.ts`), per visit. */
    private songs?: CafeSongDirector;
    /** The song list, while it is open, and the live view it reads. */
    private songListRef?: DialogRef<unknown, SongListDialogComponent>;
    private readonly songView = signal<SongListView>({ rows: [], chosen: -1, headChef: { self: true, name: '' } });
    private songViewKey = '';
    /** The Zosma café's counter board and its sign line, while a café exists (`syncZosmaCounter`). */
    private zosmaBoard?: Phaser.GameObjects.Graphics;
    private zosmaSign?: Phaser.GameObjects.Text;
    /** What the sign line says now, so it is re-rastered only on a change. */
    private zosmaSignText = '';
    /** The awning row the counter's board was drawn under (`CAFE_COSMETICS`). */
    private zosmaAwning = '';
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
        this.pendingTutorial = visit.pendingTutorial === true;
        this.pendingWeekly = visit.pendingWeekly;
        this.pendingWatch = visit.pendingWatch;
    }

    /** The café's art is its own atlas, outside the map's namespace (`CAFE_ATLAS`). */
    protected override extraTexturePrefixes(): readonly string[] {
        return [CAFE_ATLAS.key];
    }

    protected override onDistrictPreload(): void {
        // The kitchen's ten sounds (doc 45 §5.4), into the game-wide audio cache.
        queueKitchenSfx(
            this.load,
            path => this.assetService.getAssetUrl(path),
            key => this.cache.audio.exists(key),
        );
    }

    protected override resetVisitState(): void {
        this.roomObjects = [];
        this.recordsBoard = undefined;
        this.chefTable = undefined;
        this.cafeCamera = undefined;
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
        this.resetMoveFilter();
        this.serviceKey = '';
        this.tutorialShift = false;
        this.weeklyShift = undefined;
        this.debugTutorialSeconds = undefined;
        this.settledKey = undefined;
        this.dayPay = undefined;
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
        this.songs = undefined;
        this.songListRef = undefined;
        this.songViewKey = '';
        this.zosmaBoard = undefined;
        this.zosmaSign = undefined;
        this.zosmaSignText = '';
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

    /** Our chef wears the Town look's body: the café is town. */
    protected override onLeaderResolved(walkerDexId: string, walker?: PmdRosterEntry): void {
        this.leaderDexId = walkerDexId;
        this.leaderVariant = spriteVariantFor(walker, 'held-stone');
    }

    /**
     * A chef's coat: ours off the roster, a teammate's off their presence —
     * town rules both ways: the shiny, and the forme a held stone shows
     * (`MegaRule`), never the forme last fought in.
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
        this.chefTable?.destroy();
        // The approved chef's table (a ledger on a runner, two cells), feet on
        // its cells' bottom edge, over the rect the walker collides with
        // (`chefTablePiece`); the hub's drawn table until the atlas is in.
        if (this.textures.exists(CAFE_ATLAS.key)) {
            const piece = chefTablePiece(this.layout);
            this.chefTable = this.add
                .image(piece.x, piece.y, CAFE_ATLAS.key, piece.frame)
                .setOrigin(piece.originX, piece.originY)
                .setDepth(districtPropDepth(piece.feetY ?? piece.y));
        } else {
            this.chefTable = new TableProp(this, point.x, point.y);
        }
    }

    /**
     * The records board (§16.5) on the wall beside its walk-up: the approved
     * brass plaque with its gold cup, or until the atlas is in a cork panel in
     * a wooden frame with a cup pinned to it, from primitives.
     */
    private drawRecordsBoard(): void {
        const cell = recordsBoardWall(this.layout);
        const x = (cell % this.layout.w) * ROOM_CELL_PX;
        const y = Math.floor(cell / this.layout.w) * ROOM_CELL_PX;
        this.recordsBoard?.destroy();
        if (this.textures.exists(CAFE_ATLAS.key)) {
            const plaque = recordsPlaque(this.layout.w, cell);
            this.recordsBoard = this.add
                .image(plaque.x, plaque.y, CAFE_ATLAS.key, plaque.frame)
                .setOrigin(plaque.originX, plaque.originY)
                .setDepth(ROOM_BAND_DEPTH.decor);
            return;
        }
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
                if (this.scene.isActive() && this.roomCloth(record).id !== this.drawnCloth) this.drawRoom();
            })
            .catch(() => undefined);
        this.frameRoom();
        await this.createStations();
        // The palette's atlas and the furniture sheets LAST and un-awaited:
        // the room is complete in flat colour, and each is a real download
        // (the plot's `loadSwatchAtlases` rule). Each redraws in place when it lands.
        this.loadCafeArt();
    }

    protected override async onDistrictReady(): Promise<void> {
        this.installStationInput();
        this.installMoveKeys();
        this.clickControl.install();
        this.installPauseKey();
        // A hidden tab is the session's (§3.2): a party host hands off, solo
        // pauses — and a solo pause the day card or the menu holds stays held.
        this.ambience = this.createAmbience();
        this.songs = this.createSongs();
        const tick = (_time: number, delta: number) => {
            this.tickService();
            this.followSong();
            this.syncZosmaCounter();
            this.notePadActivity();
            this.ambience?.update(delta, this.roomMode());
            this.cafeCamera?.update();
            this.daylight?.update(this.time.now);
        };
        this.onFrame('update', tick);
        const pending = this.pendingStart;
        const tutorial = this.pendingTutorial;
        const weekly = this.pendingWeekly;
        const watch = this.pendingWatch;
        this.pendingStart = undefined;
        this.pendingTutorial = false;
        this.pendingWeekly = undefined;
        this.pendingWatch = undefined;
        if (pending) await this.startService(pending, { tutorial, weekly });
        else if (watch) await this.watchService(watch);
        else if (this.mapPreview.active()) {
            // A developer map preview (Dev tools → Maps → Map browser)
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

    // ─── the song (owner 2026-11-26: the head chef picks it for everyone) ───

    private createSongs(): CafeSongDirector {
        return new CafeSongDirector({
            selfId: () => this.session.selfId,
            peersHere: () => this.cafePartyPeers(),
            cafeHeadChef: () => this.zosmaKitchen.headChefPeer(),
            // A watcher's link has no state until its snapshot; the scene
            // holds a link only once it has one.
            kitchen: () => this.kitchen ?? null,
            publish: pick => this.session.updateLocalStatus({ cs: pick }),
            music: this.musicService,
            earnedRecords: () => this.records.record().records ?? [],
        });
    }

    /**
     * The party standing in the café, ours excluded — during a service too,
     * when `peersHere` draws nobody. Presence's own records, so a teammate's
     * `cs` is read where it was sent; a stranger in a world is not part of
     * the party's café song.
     */
    private cafePartyPeers(): PeerPresence[] {
        if (!this.session.isActive()) return [];
        const self = this.session.selfId;
        return this.session.peers().filter(peer => peer.peerId !== self && peer.location === this.descriptor.presence);
    }

    /** What the radio layer reads off the director. */
    private radioSongs(): RadioSongs {
        return {
            lobbyTrack: () => this.songs?.lobbyTrack() ?? lobbyTrack(''),
            servicePick: () => this.songs?.servicePick() ?? '',
        };
    }

    /** Once a frame: the director's turn, and the open list kept true to the room. */
    private followSong(): void {
        const songs = this.songs;
        if (!songs) return;
        songs.update();
        const ref = this.songListRef;
        if (!ref) return;
        // A day's results (or a run's end) take the room: the list gives way.
        if (this.kitchen?.ended) {
            ref.close();
            return;
        }
        this.refreshSongView();
    }

    /** Re-derive the list's view, setting the signal only when something it shows changed. */
    private refreshSongView(force = false): void {
        const songs = this.songs;
        if (!songs) return;
        const snap = songs.snapshot();
        const name = snap.isHeadChef ? '' : this.headChefName(snap.headChef);
        const key = `${snap.headChef}|${name}|${snap.chosen}|${snap.rows.map(row => row.id).join(',')}`;
        if (!force && key === this.songViewKey) return;
        this.songViewKey = key;
        this.songView.set({ rows: snap.rows, chosen: snap.chosen, headChef: { self: snap.isHeadChef, name } });
    }

    private headChefName(peer: string): string {
        return this.session.peers().find(entry => entry.peerId === peer)?.name ?? peer.slice(0, 6);
    }

    /**
     * The song list: from the radio (its walk-up between services, the
     * chef's press on it during one), the planning panel and the chef's
     * table. Everyone may open it; only the head chef's picks land.
     * A service runs on under it, solo too: a pick is a host input that
     * lands on the next tick, so the room plays it while the list is still
     * open (the solo pause is a press away for a chef who wants to stop).
     */
    async openSongList(options: { over?: boolean } = {}): Promise<void> {
        if (!this.songs || this.songListRef || !this.scene.isActive()) return;
        const kitchen = this.kitchen;
        // Between services it is one walk-up among the others, unless a
        // dialog that already holds the room (the chef's table) opens it.
        const lobby = !kitchen && options.over !== true;
        if (lobby && this.dialogBusy) return;
        this.refreshSongView(true);
        if (lobby) this.dialogBusy = true;
        const ref = this.dialogService.open<SongListDialogComponent, SongListDialogData>(SongListDialogComponent, {
            data: {
                view: this.songView.asReadonly(),
                choose: choice => this.songs?.choose(choice) ?? false,
            },
        });
        this.songListRef = ref;
        try {
            await firstValueFrom(ref.closed);
        } finally {
            if (this.songListRef === ref) this.songListRef = undefined;
            if (lobby) this.dialogBusy = false;
        }
    }

    /**
     * Chat bubbles over the chefs during a service (owner 2026-11-26): the
     * walker and the ghosts are put away then, and the room is the kitchen's
     * bodies. Between services, the district's walker and ghosts.
     */
    protected override chatBody(key: string): SceneChatBody | null {
        const kitchen = this.kitchen;
        if (!kitchen) return super.chatBody(key);
        const index = key === 'self' ? kitchen.self : kitchen.state.chefs.findIndex(chef => chef.peer === key);
        if (index < 0) return null;
        const sprite = this.view?.spriteOf(index) ?? null;
        return sprite ? { sprite, driver: this.view?.driverOf(index) ?? null } : null;
    }

    /**
     * Under the kitchen's own marks (prompts, doneness rings and order
     * bubbles sit at `stationLabel` and over), and short in a service, so a
     * line never hides what a chef is cooking.
     */
    protected override chatLayerTuning(): { depth?: number; lifetimeMs?: (text: string) => number | undefined } {
        return {
            depth: CHAT_BUBBLE_DEPTH,
            lifetimeMs: text =>
                this.kitchen ? Math.min(BALANCE.restaurant.chatBubbleServiceMaxMs, chatBubbleLifetimeMs(text)) : undefined,
        };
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

    /** The lobby spins and naps like any town map; a service never does (owner 2026-12-19). */
    protected override idleEmotesAllowed(): boolean {
        return !this.inService && super.idleEmotesAllowed();
    }

    // ─── the room ───

    /**
     * The camera (§4.4, and the phone brief of 2026-11-06): the whole room
     * framed between the HUD's bands wherever that is legible, or on a
     * small screen a closer camera that follows the local chef
     * (`room/cafe-camera.ts`). Re-decided when the canvas changes size.
     */
    private frameRoom(): void {
        this.cafeCamera ??= new CafeCamera({
            scene: this,
            layout: this.layout,
            target: () => this.cameraTarget(),
            glance: () => this.hud.glance(),
            onZoom: zoom => this.setWorldTextZoom(zoom),
            onCompact: compact => this.hud.setCompact(compact),
        });
        this.cafeCamera.reframe();
    }

    /** Who the close camera follows: the layout editor's cursor while one edits, the local chef on shift, the walker in the lobby. */
    private cameraTarget(): MapPoint | null {
        const draft = this.planning.draft();
        if (draft) {
            const { w } = this.layout;
            return {
                x: ((draft.cursor % w) + 0.5) * ROOM_CELL_PX,
                y: (Math.floor(draft.cursor / w) + 0.5) * ROOM_CELL_PX,
            };
        }
        if (this.kitchen && this.view) {
            const at = this.view.bodyAt(this.kitchen.self);
            if (at) return at;
        }
        const sprite = this.player?.sprite;
        return sprite?.visible ? { x: sprite.x, y: sprite.y } : null;
    }

    /**
     * The room in the approved café art (`room/room-art.ts`): floors, the
     * runner, walls, the plaster row above the grid, and every piece of
     * furniture feet-on-its-cell, y-sorted with the Pokémon. Until the café
     * atlas is in, the same cells are flat colour in the art's own palette and
     * each station shows its primitive (`station-art.ts`).
     */
    private drawRoom(): void {
        for (const object of this.roomObjects) object.destroy();
        this.roomObjects = [];
        const { w, h } = this.layout;
        const kinds = this.roomKinds ?? this.layout.kinds;
        const px = ROOM_CELL_PX;
        const shape = { ...roomShape(this.layout), kinds };
        const atlas = this.textures.exists(CAFE_ATLAS.key);

        // The dark round the room, past any view's edge (a phone's close
        // camera can look beyond a wall), so the Grounds never show through.
        const top = -WALL_ROWS_ABOVE * px;
        this.mountDaylight(top);
        this.roomObjects.push(
            this.add
                .rectangle((w * px) / 2, (top + h * px) / 2, w * px * 4, (h * px - top) * 4, VOID_COLOUR)
                .setDepth(INTERIOR_DEPTHS.floorSkin - 1),
        );
        const cloth = this.roomCloth();
        this.drawnCloth = cloth.id;
        const flat = this.add.graphics().setDepth(INTERIOR_DEPTHS.floorSkin);
        const rules = this.add.graphics().setDepth(INTERIOR_DEPTHS.threshold);
        this.roomObjects.push(flat, rules);
        for (const rule of thresholdRules(shape, kinds)) rules.fillStyle(rule.colour, 1).fillRect(rule.x, rule.y, rule.w, rule.h);
        this.drawDoorLight(rules);

        for (const piece of roomArt(shape, kinds)) {
            if (!atlas) {
                this.drawFlatPiece(flat, piece);
                continue;
            }
            const object = this.addRoomPiece(piece);
            this.roomObjects.push(object);
        }
        // Each kitchen station's appliance primitive, while the atlas is not in (R23).
        if (!atlas) {
            const appliances = this.add.graphics().setDepth(INTERIOR_DEPTHS.floorLayer + 0.25);
            this.roomObjects.push(appliances);
            kinds.forEach((kind, c) => drawStationArt(appliances, kind, (c % w) * px, Math.floor(c / w) * px));
        }
        // Over each table's top (its round top's middle is 6 px above the cell's).
        if (cloth.pattern) {
            kinds.forEach((kind, c) => {
                if (kind !== 'table') return;
                const g = this.add.graphics().setDepth(districtPropDepth((Math.floor(c / w) + 1) * px) + 0.0002);
                drawTablecloth(g, (c % w) * px + px / 2, Math.floor(c / w) * px + px / 2 - CAFE_SURFACE_LIFT, cloth);
                this.roomObjects.push(g);
            });
        }
    }

    /**
     * The room's light for this layout: the back wall's sconces and the
     * stoves are its lamps. Rebuilt with the room; the hour it shows follows
     * the running service (`cafeDayProgress`), or stays the day without one.
     */
    private mountDaylight(top: number): void {
        const { w, h } = this.layout;
        const px = ROOM_CELL_PX;
        const pinned = this.daylightPin;
        this.daylight?.destroy();
        this.daylight = new CafeDaylight(this, {
            width: w * px,
            top,
            height: h * px - top,
            sconces: backWallDecor(w)
                .filter(piece => piece.frame === 'sconce')
                .map(piece => ({ x: piece.x, y: piece.y + piece.h / 2 })),
            stoves: (this.roomKinds ?? this.layout.kinds).flatMap((kind, c) => (kind === 'stove' ? [cellCentre(w, c)] : [])),
            progress: () => (this.kitchen ? cafeDayProgress(this.kitchen.state) : null),
            alwaysDaytime: () => this.townClock.profile({}).alwaysDaytime === true,
            reducedMotion: () => prefersReducedMotion(),
        });
        if (pinned !== undefined) this.daylight.pin(pinned);
    }

    /** A probe's pinned day progress (`debugCafeLight`), kept across a room rebuild. */
    private daylightPin: number | null | undefined;

    /**
     * `__pmdTestApi.restaurantLight`: the room's light now. A number pins the
     * day's progress (0 morning … 1 night) for a still, `null` pins the plain
     * day, `'follow'` lets the service drive it again; no argument only reads.
     */
    debugCafeLight(progress?: number | null | 'follow'): CafeLightReport | null {
        if (progress !== undefined) {
            this.daylightPin = progress === 'follow' ? undefined : progress === null ? null : Math.min(1, Math.max(0, progress));
            this.daylight?.pin(this.daylightPin);
            this.daylight?.update(this.time.now);
        }
        return this.daylight?.report() ?? null;
    }

    /** One piece of the room, from the café atlas, at its band (or y-sorted, for a prop). */
    private addRoomPiece(piece: RoomPiece): Phaser.GameObjects.Image | Phaser.GameObjects.Sprite {
        // An appliance standing on a counter sorts with the counter's row, a hair above the block.
        const feetY = piece.feetY ?? piece.y;
        const depth = piece.band === 'prop' ? districtPropDepth(feetY) + (piece.y < feetY ? 0.0001 : 0) : ROOM_BAND_DEPTH[piece.band];
        if (piece.frame === CAFE_STOVE_FRAMES[0]) {
            const sprite = this.add.sprite(piece.x, piece.y, CAFE_ATLAS.key, piece.frame).setOrigin(piece.originX, piece.originY).setDepth(depth);
            playCafeLoop(this, sprite, CAFE_STOVE_FRAMES, CAFE_STOVE_FPS, piece.cell);
            return sprite;
        }
        return this.add.image(piece.x, piece.y, CAFE_ATLAS.key, piece.frame).setOrigin(piece.originX, piece.originY).setDepth(depth);
    }

    /** The warm spill inside the door, on the boards, under everything that stands. */
    private drawDoorLight(g: Phaser.GameObjects.Graphics): void {
        const { x, y } = cellCentre(this.layout.w, this.layout.door);
        const [dx, dy] = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }[this.layout.doorSide];
        g.fillStyle(DOOR_LIGHT.colour, DOOR_LIGHT.alpha);
        g.fillEllipse(x + dx * ROOM_CELL_PX, y + dy * ROOM_CELL_PX, dx ? 30 : 22, dy ? 30 : 22);
    }

    /** A piece's flat stand-in while the café atlas is still loading (or never came). */
    private drawFlatPiece(g: Phaser.GameObjects.Graphics, piece: RoomPiece): void {
        // The plaster row's bunting, windows and menu and the door's posts are detail, not footprint.
        if (piece.band === 'decor') return;
        const fill = FLAT_FILL[piece.frame.replace(/_\d+$/, '')] ?? FLAT_FILL[piece.frame.split('_')[0]];
        if (!fill) return;
        const x = piece.x - piece.w * piece.originX;
        const y = piece.y - piece.h * piece.originY;
        g.fillStyle(fill, 1).fillRect(x, y, piece.w, piece.h);
        if (piece.band === 'prop') g.lineStyle(1, FLAT_EDGE, 1).strokeRect(x + 0.5, y + 0.5, piece.w - 1, piece.h - 1);
    }

    /**
     * Queue the café atlas (one PNG and its frames, `CAFE_ATLAS`) and redraw
     * once it lands. Un-awaited: the room is complete in flat colour first.
     * A miss (an offline CDN) keeps the stand-ins; nothing retries.
     */
    private loadCafeArt(): void {
        if (this.textures.exists(CAFE_ATLAS.key)) return;
        this.load.atlas(CAFE_ATLAS.key, this.assetService.getAssetUrl(CAFE_ATLAS.image), this.assetService.getAssetUrl(CAFE_ATLAS.json));
        this.load.once(Phaser.Loader.Events.COMPLETE, () => {
            if (!this.scene.isActive() || !this.textures.exists(CAFE_ATLAS.key)) return;
            this.drawRoom();
            this.drawRecordsBoard();
            const station = this.districtStations().find(row => row.key === 'chef-table');
            if (station && this.chefTable) this.decorateStation(station, this.stationPoint(station));
        });
        this.load.start();
    }

    // ─── the walk-ups ───

    protected override async openStation(key: string): Promise<void> {
        if (this.inService) return;
        if (key === RADIO_WALKUP_KEY) {
            await this.openSongList();
            return;
        }
        if (key === ZOSMA_COUNTER_KEY) {
            await this.openZosmaCounter();
            return;
        }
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
     * *Weekly Shift*, *Recipes*, *Juice Bar*, *Records*, *Settings*. Closing it leaves the player in the café, where
     * the chef's table and Spinda are still a walk-up away.
     */
    private async openTitle(): Promise<void> {
        if (this.inService || this.dialogBusy || !this.scene.isActive()) return;
        // What the save is still owed pays here (§16.4): said, never silent.
        const owed = await this.records.payOwed().catch((error: unknown) => {
            this.crashReports.reportRejection('restaurant/pay-owed')(error);
            return 0;
        });
        // A Weekly Shift best api-time has not answered for goes again.
        void this.cafeWeekly.sendBest();
        const record = await this.records.load().catch(() => this.records.record());
        if (this.inService || this.dialogBusy || !this.scene.isActive()) return;
        if (owed > 0) {
            this.dialogBusy = true;
            await this.sayStory([this.storyText('story.restaurant.title.owedPaid', { money: String(owed) })]);
            this.dialogBusy = false;
            if (this.inService || this.dialogBusy || !this.scene.isActive()) return;
        }
        // Between runs the sign is this save's own again (R18).
        this.records.showRunSign(undefined);
        this.dialogBusy = true;
        const newest = record.runs?.[0];
        const ref = this.dialogService.open<RestaurantTitleComponent, RestaurantTitleData>(RestaurantTitleComponent, {
            data: titleDataOf(record.runs, record.tutorialDone === true, newest ? (runPayFor(record, newest.runId)?.earned ?? 0) : 0),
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
            case 'weekly':
                if (await this.offerTutorialFirst()) return;
                await this.openWeeklyShift();
                return;
            case 'recipes':
                this.dialogBusy = true;
                await this.openRecipes(titleRecipesOf(record));
                this.dialogBusy = false;
                await this.openTitle();
                return;
            case 'juiceBar':
                // Not cooking: the kitchen's tutorial does not gate it.
                await this.openJuiceBar();
                await this.openTitle();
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

    /**
     * The Weekly Shift's card (doc 45 §20.3): what this week fixes, your best
     * at it, and the assists to take in. *Start* deals it; anything else is
     * the title card again. Its layout may be another room's, or one this
     * café has not unlocked: `startService` rebuilds the room for it, and
     * `WeeklyShiftMode.home` brings this one back.
     */
    private async openWeeklyShift(): Promise<void> {
        const week = this.serverClock.gameWeek();
        const shift = weeklyShiftFor(week);
        if (!shift) return;
        const record = await this.records.load().catch(() => this.records.record());
        if (!this.scene.isActive() || this.inService || this.dialogBusy) return;
        const now = this.serverClock.now();
        this.dialogBusy = true;
        const ref = this.dialogService.open<WeeklyShiftDialogComponent, WeeklyShiftDialogData, KitchenAssists>(WeeklyShiftDialogComponent, {
            data: {
                shift,
                best: weeklyBestOf(record, week),
                paid: record.weekly?.week === week && record.weekly.paid,
                msLeft: nextGameWeekRollover(now).getTime() - now.getTime(),
            },
        });
        const assists = await firstValueFrom(ref.closed);
        this.dialogBusy = false;
        if (!this.scene.isActive() || this.inService) return;
        if (!assists) {
            await this.openTitle();
            return;
        }
        const chef = { peer: this.session.selfId, species: this.leaderDexId };
        await this.startService(weeklyShiftSetup(shift, chef, assists), { weekly: { week, home: this.blueprintId } });
    }

    /** The Weekly Shift is over: the room it was started from, and the title card. */
    private async leaveWeeklyRoom(weekly: WeeklyShiftMode): Promise<void> {
        if (weekly.home === this.blueprintId) {
            await this.openTitle();
            return;
        }
        // The rebuilt room opens the title card itself (`onDistrictReady`).
        this.restartVisit({ blueprintId: weekly.home, paletteDungeon: this.palette.dungeonId } satisfies RestaurantSceneData);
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
            { data: recordsBoardOf(record, this.serverClock.gameWeek()) },
        );
        await firstValueFrom(ref.closed);
        this.dialogBusy = false;
    }

    /**
     * The juice bar (#6030): a vitamin, Life Seed, Joy or Golden Seed fed to
     * a roster Pokémon (`JuiceBarDialogComponent`). Reached from the title
     * card for now, so no tutorial gate.
     */
    private async openJuiceBar(): Promise<void> {
        this.dialogBusy = true;
        try {
            const ref = this.dialogService.open<JuiceBarDialogComponent, never, void>(JuiceBarDialogComponent);
            await firstValueFrom(ref.closed);
        } finally {
            this.dialogBusy = false;
        }
    }

    private async openSettings(): Promise<void> {
        this.dialogBusy = true;
        const ref = this.dialogService.openDialog(SETTINGS_DIALOG);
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
                    openSongs: () => void this.openSongList({ over: true }),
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
        if (this.roomCloth().id !== this.drawnCloth) this.drawRoom();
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

    /**
     * No walk-up prompt over a running kitchen: E and Space belong to the
     * stations then. Between services the Zosma café's counter joins the
     * walk-ups while the relay has sent this room a café (doc 75 §2.7: no
     * snapshot, no café UI).
     */
    protected override promptTargets() {
        if (this.kitchen) return [];
        const radio = this.layout.kinds.indexOf('radio');
        const targets = [
            ...super.promptTargets(),
            // The radio's song list between services: a walk-up right at the
            // set (`RADIO_REACH_PX`), so arriving by a door beside it never
            // offers it.
            ...(radio >= 0 ? [{ key: RADIO_WALKUP_KEY, ...cellCentre(this.layout.w, radio), reachPx: RADIO_REACH_PX }] : []),
        ];
        if (this.zosmaCafe.cafe() === null) return targets;
        return [...targets, { key: ZOSMA_COUNTER_KEY, ...this.layout.zosmaCounter }];
    }

    protected override promptLabel(key: string): string {
        if (key === RADIO_WALKUP_KEY) return this.storyText('story.restaurant.radio.name');
        return key === ZOSMA_COUNTER_KEY ? this.storyText(ZOSMA_COUNTER_LABEL_KEY) : super.promptLabel(key);
    }

    // ─── the Zosma café (doc 75 §6.2) ───

    /**
     * The tablecloth on the room's tables: the Zosma café's theme while a
     * head chef runs it (doc 75 §2.4.1), else this player's own choice at
     * Spinda's shop (§16.4).
     */
    private roomCloth(record = this.records.record()): CafeCosmeticDef {
        const cafe = this.zosmaCafe.cafe();
        return (cafe?.chef ? zosmaThemeCloth(cafe.settings.theme) : undefined) ?? cafeStyle(record).cloth;
    }

    /**
     * The counter, everyone's walk-up into the Zosma café: the sign, the
     * hand-over, the head chef's panel, the order board
     * (`ZosmaCafeDialogComponent`). Cooking at all (Volunteer, Ask to cook)
     * needs the café's Charter row remembered and Spinda's tutorial done
     * (§2.3); ordering needs neither.
     */
    private async openZosmaCounter(): Promise<void> {
        if (this.zosmaCafe.cafe() === null) return;
        this.dialogBusy = true;
        try {
            const [remembered, record] = await Promise.all([
                this.featureGate.isRemembered('restaurant'),
                this.records.load().catch(() => this.records.record()),
            ]);
            if (!this.scene.isActive() || this.inService || this.zosmaCafe.cafe() === null) return;
            const ref = this.dialogService.open<ZosmaCafeDialogComponent, ZosmaCafeDialogData>(ZosmaCafeDialogComponent, {
                data: { eligible: remembered && record.tutorialDone === true },
            });
            await firstValueFrom(ref.closed);
        } finally {
            this.dialogBusy = false;
        }
    }

    /**
     * The counter on the floor while a café exists: a small menu board (from
     * primitives, until the café atlas draws one) at the counter's walk-up,
     * under the theme's awning, and over it a readable line with the café's name and Open or Closed in
     * words. Gone with the café (leaving the world, the flag off, a relay
     * with no café) and during a service, when the room is the kitchen's.
     */
    private syncZosmaCounter(): void {
        // The head chef's theme is on the tables for everyone in the room (§2.4.1).
        if (this.roomCloth().id !== this.drawnCloth) this.drawRoom();
        const cafe = this.kitchen ? null : this.zosmaCafe.cafe();
        if (cafe === null) {
            this.zosmaBoard?.destroy();
            this.zosmaBoard = undefined;
            this.zosmaSign?.destroy();
            this.zosmaSign = undefined;
            this.zosmaSignText = '';
            return;
        }
        const at = this.layout.zosmaCounter;
        const awning = zosmaThemeAwning(cafe.settings.theme);
        if (this.zosmaBoard && this.zosmaAwning !== awning.id) {
            this.zosmaBoard.destroy();
            this.zosmaBoard = undefined;
        }
        if (!this.zosmaBoard) {
            this.zosmaAwning = awning.id;
            const g = this.add.graphics().setDepth(districtPropDepth(at.y + ROOM_CELL_PX / 2));
            g.fillStyle(0x5a3521, 1).fillRect(at.x - 6, at.y - 10, 12, 10);
            g.fillStyle(0x2f3b33, 1).fillRect(at.x - 5, at.y - 9, 10, 8);
            g.fillStyle(0xf2f2e8, 1).fillRect(at.x - 3, at.y - 7, 6, 1).fillRect(at.x - 3, at.y - 5, 4, 1).fillRect(at.x - 3, at.y - 3, 5, 1);
            g.fillStyle(0x5a3521, 1).fillRect(at.x - 5, at.y, 1, 6).fillRect(at.x + 4, at.y, 1, 6);
            // The theme's awning over the board, in its two stripe colours.
            for (let i = 0; i < 8; i++) g.fillStyle(awning.colours[i % 2], 1).fillRect(at.x - 8 + i * 2, at.y - 14, 2, 4);
            g.fillStyle(0x5a3521, 1).fillRect(at.x - 8, at.y - 15, 16, 1);
            this.zosmaBoard = g;
        }
        const sign = cafeSignName(cafe);
        const name = 'name' in sign ? sign.name : this.storyText(sign.defaultKey);
        const text = this.storyText(cafeIsServing(cafe) ? 'story.zosma.cafe.board.signOpen' : 'story.zosma.cafe.board.signClosed', {
            name,
        });
        if (!this.zosmaSign) {
            this.zosmaSign = makeWorldTextReadable(this.addDistrictText(at.x, at.y - 16, '', 6, { color: '#fff3d6', align: 'center' }))
                .setOrigin(0.5, 1)
                .setDepth(districtPropDepth(at.y + ROOM_CELL_PX));
        }
        if (text !== this.zosmaSignText) {
            this.zosmaSign.setText(text);
            this.zosmaSignText = text;
        }
    }

    /**
     * A pad press counts as the head chef being here (doc 75 §2.2): the
     * café's heartbeat hears keys and pointers on `window` itself, and the
     * pad only through this. `noteActivity` sends nothing unless this player
     * is the head chef, and no more often than the relay counts.
     */
    private notePadActivity(): void {
        if (this.zosmaCafe.cafe() === null) return;
        const pad = activeGamepad();
        if (!pad) return;
        const stick = padVector(pad);
        if (pad.buttons.some(button => button.pressed) || stick.x !== 0 || stick.y !== 0) this.zosmaCafe.noteActivity();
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

    /**
     * During a service the walker is hidden and only dragged along with the
     * chef (`tickService`): its velocity is zero and its heading is the one it
     * had when the doors opened. Presence reports the chef's body instead, so
     * whoever stands in the café without cooking in this service (a Zosma
     * visitor in the lobby, a teammate while Spinda's shift runs solo) sees
     * the cook walk and turn, not glide in an idle pose facing one way (owner
     * 2026-12-19). A watcher has no chef, and reports its standing walker.
     */
    protected override presencePose(): { x: number; y: number; heading: number; moving: boolean } | null {
        const kitchen = this.kitchen;
        const chef = kitchen ? this.view?.poseOf(kitchen.self) : null;
        if (!chef) return super.presencePose();
        return { x: chef.x, y: chef.y, heading: dir8ToHeading(chef.facing), moving: chef.walking };
    }

    protected override canDepart(_name: string): boolean {
        return !this.kitchen;
    }

    /** Between services the planning dock's Decorate is the editor's binding (Ⓨ, F); the turn-in-place hold leaves it. */
    protected override faceInPlaceTakenBy(): readonly InputAction[] {
        return [INPUT_ACTIONS.HOME_EDITOR];
    }

    /** The door offers itself only between services, as it opens only then (`canDepart`). */
    protected override exitPromptsShown(): boolean {
        return !this.kitchen;
    }

    /** In a service, Esc / START is the solo pause (§12), not the town menu. */
    protected override hubMenuAllowed(): boolean {
        return super.hubMenuAllowed() && !this.kitchen;
    }

    /**
     * Click to walk between services, as on every outdoor map (owner
     * 2026-11-26: "it would be nice if movement controls are the same in the
     * hub world and in the cafe"): the walker walks the lobby, and up to the
     * chef's table, the records board or the door. During a service a press
     * is the kitchen's instead (`kitchen-click.ts`): the chef, not the
     * hidden walker, walks to it.
     */
    protected override clickWalkAllowed(): boolean {
        return !this.kitchen && super.clickWalkAllowed();
    }

    /**
     * The service on screen when a click or tap may walk its chef now: a
     * seated chef, the lights up (never the 3-2-1, nor a closed day), no
     * dialog or menu holding input, and not while the host's layout editor
     * reads presses on the room (`planning/`).
     */
    private clickableKitchen(): KitchenLink | null {
        return this.clickRefusal() === null ? this.kitchen! : null;
    }

    /**
     * Why a press may not walk the chef now, or null when it may. The SAME
     * gate the keys meet (`readMove`: a dialog or menu holding input), plus
     * what only a press has to ask. Not `dialogBusy`: that is the lobby's
     * walk-up flag, held across a dialog's async open and close, and the
     * keys never read it on shift, so a press refused by it found the chef
     * walking to the keys and deaf to the mouse (e2e, 2026-11-26).
     */
    private clickRefusal(): string | null {
        const kitchen = this.kitchen;
        if (!kitchen) return 'no service';
        if (kitchen.watching) return `watching (${kitchen.watching})`;
        if (kitchen.ended) return 'the day is closed';
        if (this.departing) return 'leaving';
        if (kitchen.state.phase === 'countdown') return 'the countdown';
        if (this.isUiCaptured()) return 'a dialog or menu holds input';
        if (this.planning.draft() !== null) return 'the layout editor';
        return null;
    }

    /**
     * Sprint held, as the walker reads it (`HubWorldPlayer`): Shift or a
     * pad's Ⓑ by default, the player's own remap otherwise. Not the touch
     * deck's B, which is the kitchen's Work button (`kitchen-bindings.ts`).
     */
    private sprintHeld(): boolean {
        if (this.isUiCaptured()) return false;
        const pad = activeGamepad();
        return this.heldInput.isHeld(INPUT_ACTIONS.SPRINT, pad?.id === TOUCH_PAD_ID ? null : pad);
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
        options: ServiceMode = {},
    ): Promise<void> {
        if (this.inService || !this.player?.sprite) return;
        // A service runs in the room on screen, or not at all: the walker's
        // colliders, the drawn room and the machine's grid are one layout
        // (owner playtest 2026-11-13 — Spinda's tutorial shift ran the
        // Diner's grid under the Open Kitchen's art, so chefs bumped into
        // counters nobody could see and walked through the ones they could).
        // Another layout rebuilds the room first, as a dealt start does, and
        // the service starts once it stands (`pendingStart`).
        if (setup.blueprintId !== this.blueprintId) {
            this.restartVisit({
                blueprintId: setup.blueprintId,
                paletteDungeon: this.palette.dungeonId,
                pendingStart: setup,
                pendingTutorial: options.tutorial === true,
                ...(options.weekly ? { pendingWeekly: options.weekly } : {}),
            } satisfies RestaurantSceneData);
            return;
        }
        // Spinda's shift and the Weekly Shift are always a room of one, party or not.
        const alone = options.tutorial === true || options.weekly !== undefined;
        const solo = alone || (soloSetup(setup, this.session.selfId) && !this.cooksForZosma(setup));
        const kitchen = KitchenLink.start(this.kitchenSession, setup, solo);
        this.restartFrom = { setup, open: setup.resume !== undefined, mode: options };
        if (setup.resume) this.savedCheckpoint = setup.resume;
        else if (setup.run) this.savedCheckpoint = undefined;
        const serviceKey = options.weekly ? weeklyServiceKey(options.weekly.week) : kitchenRunId(setup.seed);
        await this.enterService(kitchen, serviceKey, options.tutorial === true, options.weekly);
    }

    /**
     * This shift is the Zosma café's: dealt under its card, in the crew's
     * room (doc 75 §3.6). It runs over that room even with one chef in it,
     * because the visitors' orders only reach a party's kitchen
     * (`ZosmaCafeKitchenService`), and a cook who joins mid-shift finds it
     * there. A run is never the café's: it takes no guests (§3.5).
     */
    private cooksForZosma(setup: KitchenSetup): boolean {
        return this.lobby.cafeCard() !== null && setup.run === undefined;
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
    private async enterService(kitchen: KitchenLink, serviceKey: string, tutorial: boolean, weekly?: WeeklyShiftMode): Promise<void> {
        // Before the link is the room's: the pick the café had between services.
        this.songs?.serviceStarting();
        this.kitchen = kitchen;
        this.deck.setEightDirections(true);
        if (this.autopilot) this.attachAutopilot();
        this.resetMoveFilter();
        this.serviceKey = serviceKey;
        this.tutorialShift = tutorial;
        this.weeklyShift = weekly;
        this.settledKey = undefined;
        this.dayPay = undefined;
        this.payEveryClosedDay(kitchen);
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
        // The room is drawn from the grid the machine walks, from the first
        // frame: a resumed run's re-organised room (§13.4), a slot that is a
        // stove, the potted plants — whatever a chef collides with is drawn.
        this.roomKinds = grid.kinds;
        this.drawRoom();
        this.radio = createRadioLayer(context, this.musicService, this.radioSongs());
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
            compact: () => this.hud.compact(),
            glance: () => this.hud.compact() && this.hud.glance(),
            announceFacing: name => this.hud.setFacing(name),
            announcePrompt: prompt => this.hud.setFacingPrompt(prompt),
            pointer: this.clickControl.pointer,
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
        this.layers = this.buildLayers(kitchen, context, this.radio ?? createRadioLayer(context, this.musicService, this.radioSongs()));
    }

    /**
     * What a chef wears in the wardrobe, nudges and all (doc 45 §16.7): the
     * walker's own for this client, presence for a peer.
     */
    private chefWears(kitchen: KitchenLink, index: number): AccessoryLook {
        if (index === kitchen.self) {
            const driver = this.player?.driver;
            return { ids: driver?.getAccessories() ?? [], fit: driver?.getAccessoryFit() ?? {} };
        }
        const peer = kitchen.state.chefs[index]?.peer;
        return parseAccessoryLook(this.session.peers().find(p => p.peerId === peer)?.accessories);
    }

    /** One of the local chef's intents, as if pressed (`__pmdTestApi.restaurantIntent`). */
    submitIntent(intent: KitchenIntent): boolean {
        if (!this.kitchen || this.kitchen.ended) return false;
        // The radio is the head chef's song list now (owner 2026-11-26), not
        // a dial any chef turns: the press opens the list, and never goes out
        // as an `ia`. (An older build's chef still turns it; every client
        // reduces that the same.)
        if (intent.kind === 'ia' && gridOf(this.kitchen.state).stations.some(s => s.kind === 'radio' && s.c === intent.c)) {
            void this.openSongList();
            return true;
        }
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
        if (!kitchen) {
            // Between services Escape is the town menu's (`escOpensMenu`):
            // consume it here too, or the first frame of the next service
            // would read that press as a pause.
            if (this.pauseKey) Phaser.Input.Keyboard.JustDown(this.pauseKey);
            return;
        }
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

    /**
     * The café's name on every surface while this shift runs: the run's sign,
     * the host's (R18); in the Zosma crew's kitchen the name its head chef
     * hung, for every cook. `null` is Spinda's own, `undefined` this save's.
     */
    private shiftSign(state: KitchenState): string | null | undefined {
        if (state.run) return state.run.sign ?? null;
        const cafe = this.zosmaKitchen.inCrewKitchen() ? this.zosmaCafe.cafe() : null;
        if (cafe === null) return undefined;
        const sign = cafeSignName(cafe);
        return 'name' in sign ? sign.name : null;
    }

    /**
     * The chef the bar tags "Head chef": the shift's host, or in the Zosma
     * crew's kitchen whoever runs the café (-1 while they are not cooking).
     */
    private headChefIndex(kitchen: KitchenLink): number {
        if (!this.zosmaKitchen.inCrewKitchen()) return kitchen.hostIndex;
        const chef = this.zosmaKitchen.headChefPeer();
        return kitchen.state.chefs.findIndex(seat => seat.peer === chef);
    }

    /** Hand the HUD the state just applied — once per tick, never per frame. */
    private publishHud(kitchen: KitchenLink): void {
        const state = kitchen.state;
        if (state === this.publishedState) return;
        this.publishedState = state;
        this.records.showRunSign(this.shiftSign(state));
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
            host: this.headChefIndex(kitchen),
            tutorial: this.tutorialShift,
            watching: kitchen.watching ?? undefined,
            // The HUD's menu button is the solo pause's, as Esc and START are (§12).
            pausable: kitchen.pausable,
            // The sync chip (doc 39 §2.12) is a party's: a chef alone has nobody to be out of step with.
            sync: kitchen.pausable || !stats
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
            // A spectator earned nothing in this run: no summary of somebody else's pay.
            if (run?.status === 'retired' && this.summaryShownFor !== run.id && kitchen.self >= 0) {
                this.summaryShownFor = run.id;
                void this.closeRetiredRun(state);
            }
            this.endService();
        }
    }

    /**
     * Pay each day off the applied state, not off a drawn frame: a guest
     * whose tab is hidden draws nothing, and the host can be on the next day
     * before it is shown again. That day used to go unpaid. The session drops
     * the hook when the service stops.
     */
    private payEveryClosedDay(kitchen: KitchenLink): void {
        this.kitchenSession.onEveryApplied(state => {
            if (this.kitchen === kitchen && state.phase === 'ended' && kitchen.self >= 0) void this.settleClosedDay(state);
        });
    }

    /** Pay the local chef for the day `state` closed, once however often it is asked. */
    private settleClosedDay(state: KitchenState): Promise<RestaurantPayout> {
        const key = state.run ? `${state.run.id}:${state.run.day}` : this.serviceKey;
        if (this.dayPay?.key !== key) this.dayPay = { key, payout: this.payClosedDay(state) };
        return this.dayPay.payout;
    }

    private async payClosedDay(state: KitchenState): Promise<RestaurantPayout> {
        const tutorial = this.tutorialShift;
        const weekly = this.weeklyShift;
        // Read now: the link may be another service's by the time the day is settled.
        // A head chef cooking the Zosma café alone is on the crew's room, with nobody in it.
        const crewOfOne = state.run === undefined && state.chefs.length <= 1;
        const together = !tutorial && !weekly && this.kitchen?.solo === false && !crewOfOne;
        const payout = await this.records.settle(
            state,
            tutorial ? `tutorial:${this.serviceKey}` : this.serviceKey,
            weekly && { week: weekly.week, devTouched: this.kitchenSession.devTouched },
        );
        // A day settled before (the room was left and entered again over its results) is not another shift.
        if (together && payout.fresh) this.guildNight.did('cafe');
        if (tutorial) await this.records.completeTutorial().catch(this.crashReports.reportRejection('restaurant/complete-tutorial'));
        // Nobody waits on it: the results open whatever the server says.
        if (weekly) void this.cafeWeekly.sendBest();
        return payout;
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
        const weekly = this.weeklyShift;
        const payout = await this.settleClosedDay(state);
        if (!this.scene.isActive() || this.kitchen !== kitchen) return;

        this.dialogBusy = true;
        this.readingResults = true;
        const ref = this.dialogService.open<RestaurantResultsComponent, RestaurantResultsData>(
            RestaurantResultsComponent,
            {
                data: {
                    mode: tutorial ? 'tutorial' : weekly ? 'weekly' : state.run ? 'run' : 'service',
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
                total: payout.run?.total ?? 0,
                earned: payout.run?.earned ?? 0,
                newBestRun: payout.run?.newBestRun ?? false,
                ...(payout.late ? { late: payout.paid } : {}),
            });
            if (!this.scene.isActive()) return;
        }
        if (choice === 'leave') {
            this.walkOut();
            return;
        }
        if (weekly) {
            await this.leaveWeeklyRoom(weekly);
            return;
        }
        // A run that is over goes back to the title card (§13.1), after the run summary above.
        if (run) await this.openTitle();
    }

    /** *Close the café* (§13.1): the run is over, its days already paid; then the summary. */
    private async closeRetiredRun(state: KitchenState): Promise<void> {
        let pay: RestaurantSummaryPay = { total: 0, earned: 0, newBestRun: false };
        try {
            const paid = await this.records.settleRetired(state);
            pay = { total: paid.total, earned: paid.earned, newBestRun: paid.newBestRun };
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
            if (this.restartFrom) this.restartFrom = { ...this.restartFrom, setup: { ...this.restartFrom.setup, resume: checkpoint }, open: true };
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
        return {
            savedAt: Date.now(),
            palette: paletteSwatch(this.palette.dungeonId),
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
     * Esc / START / the deck's START / the HUD's menu button open the solo pause (§12) — never over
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
        // The HUD's coffee-cup button (taken every frame, like Escape, so a stale press never fires later).
        const menuPressed = this.hud.takeMenuRequest();
        const now = performance.now();
        if (this.holdRunner || this.dialogBusy || this.isUiCaptured()) {
            this.pauseClosedAt = now;
            return;
        }
        if (!startPressed && !escPressed && !menuPressed) return;
        if (!kitchen.pausable || kitchen.ended || now - this.pauseClosedAt < 250) return;
        void this.openPause(kitchen);
    }

    /**
     * The pause menu: the runner stops (no frames, so the state does not
     * move — pause is a runner flag, never a machine field), and every choice
     * but *Recipes* and *Settings* ends it. The two destructive ones ask first, with the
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
                if (choice === 'recipes') {
                    await this.openRecipes(pauseRecipesOf(kitchen.state, this.records.record()));
                    if (!this.scene.isActive() || this.kitchen !== kitchen) return;
                    continue;
                }
                if (choice === 'settings') {
                    const settings = this.dialogService.openDialog(SETTINGS_DIALOG);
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

    /** The Recipes page, until it is closed. The menu it came from holds `dialogBusy` and opens again after. */
    private async openRecipes(data: RestaurantRecipesData): Promise<void> {
        await firstValueFrom(
            this.dialogService.open<RestaurantRecipesComponent, RestaurantRecipesData>(RestaurantRecipesComponent, { data }).closed,
        );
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
     * restart cannot reroll a bad day (§13.4). Spinda's shift and the Weekly
     * Shift restart as themselves.
     */
    private async restartDay(): Promise<void> {
        const from = this.restartFrom;
        if (!from) return;
        this.endService();
        await this.startService(from.setup, from.mode);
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

    /**
     * Arrows / WASD, then the stick (pad or touch deck) — the walker's own
     * precedence — and the facing sent beside it (owner 2026-11-26).
     *
     * The direction goes out the frame it is read: nothing waits to see
     * whether a second key follows, a diagonal is simply both keys held, and
     * letting go turns or stops the chef at once. Only the FACING forgives a
     * release (`steerFacing`): a diagonal let go one key at a time inside
     * `diagonalFacingWindowMs` is still faced, timed on the key events' own
     * stamps. The stick snaps to eight ways with hysteresis (`stickDirFor`).
     */
    private readMove(kitchen: KitchenLink): void {
        let dir: KitchenDir = 0;
        // A spectator has no chef to move, and a parked one's `mv` lands nowhere.
        if (kitchen.watching) {
            this.clickControl.cancel();
            return;
        }
        const now = performance.now();
        let changedAt = now;
        let release: KeyReleaseStamps | undefined;
        if (!this.isUiCaptured() && this.moveKeys) {
            const keys = this.moveKeys;
            const held = (group: Phaser.Input.Keyboard.Key[]) => group.some(key => key.isDown);
            const v = keyVector({ left: held(keys.left), right: held(keys.right), up: held(keys.up), down: held(keys.down) });
            // When the keys took the state they are in: the newest key event among them.
            const keysAt = Math.max(
                0,
                ...[...keys.left, ...keys.right, ...keys.up, ...keys.down].map(key => (key.isDown ? key.timeDown : key.timeUp)),
            );
            if (v.x !== 0 || v.y !== 0) {
                dir = moveDirFor(v.x, v.y);
                changedAt = keysAt;
                this.moveSource = 'keys';
                this.stickDir = 0;
            } else {
                const stick = padVector(activeGamepad());
                this.stickDir = stickDirFor(stick.x, stick.y, this.stickDir, BALANCE.restaurant.stickHysteresisDeg);
                dir = this.stickDir;
                if (dir !== 0) this.moveSource = 'stick';
                else if (this.moveSource === 'keys') {
                    changedAt = keysAt;
                    // Which axis let go last, for a diagonal released whole
                    // between two frames (`steerFacing`'s `release`). Only
                    // with every key up: opposite keys held cancel to a stop
                    // too, and their stamps say nothing about a release.
                    const upAt = (group: Phaser.Input.Keyboard.Key[]) => Math.max(0, ...group.map(key => key.timeUp));
                    if (!held(keys.left) && !held(keys.right) && !held(keys.up) && !held(keys.down)) {
                        release = {
                            xUpAt: Math.max(upAt(keys.left), upAt(keys.right)),
                            yUpAt: Math.max(upAt(keys.up), upAt(keys.down)),
                        };
                    }
                }
            }
        } else {
            this.stickDir = 0;
        }
        const sprint = this.sprintHeld();
        // A key or the stick takes the chef back from a click walk at once;
        // with neither held, the walk steers (`kitchen-click.ts`). Its
        // directions are not keys, so the knife's ↑↓ filter leaves them be:
        // a walk off a board lets go of the knife, as walking always does.
        let clicked: ReturnType<KitchenClickControl['steer']> = null;
        if (dir !== 0) this.clickControl.cancel();
        else clicked = this.clickControl.steer(kitchen, sprint, now);
        if (clicked?.kind === 'walk') dir = clicked.dir;
        else for (const layer of this.layers) dir = layer.filterMove?.(dir) ?? dir;
        if (clicked?.kind === 'stop' && clicked.face !== 0) {
            // Arrived at a station: stop facing it. The press that uses it goes
            // out after this, from the stations layer's input this frame.
            this.facing = { ...FACING_IDLE, face: clicked.face };
            this.sendMove(kitchen, 0, clicked.face, false);
            return;
        }
        const steer = steerFacing(this.facing, dir, changedAt, now, BALANCE.restaurant.diagonalFacingWindowMs, release);
        this.facing = steer.state;
        this.sendMove(kitchen, dir, steer.face, sprint && dir !== 0);
    }

    /**
     * `mv` is superseded — only a CHANGE is worth a message (§3.3), and only
     * this scene's own change: a bot's or the test API's `mv` holds until the
     * keys say otherwise.
     */
    private sendMove(kitchen: KitchenLink, dir: KitchenDir, face: KitchenDir, run: boolean): void {
        const last = this.lastMove;
        if ((dir === last.d && face === last.face && run === last.run) || kitchen.ended) return;
        this.lastMove = { d: dir, face, run };
        kitchen.move(dir, face, run);
    }

    /** A new service (or none): nothing held, nothing latched. */
    private resetMoveFilter(): void {
        this.clickControl.reset();
        this.lastMove = { d: 0, face: 0, run: false };
        this.facing = FACING_IDLE;
        this.stickDir = 0;
        this.moveSource = 'keys';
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
        this.clickControl.reset();
        kitchen.stop();
        this.lastKitchen = kitchen;
        this.kitchen = undefined;
        // A one-day service's sign goes with it (the Zosma café's); a run's stays for its summary.
        if (kitchen.state.run === undefined) this.records.showRunSign(undefined);
        this.deck.setEightDirections(false);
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
            song: {
                headChef: this.songs?.headChef() ?? '',
                isHeadChef: this.songs?.isHeadChef() ?? false,
                pick: this.songs?.pick() ?? '',
                playing: this.musicService.current(),
                listOpen: this.songListRef !== undefined,
            },
            blueprintId: state?.blueprintId ?? this.blueprintId,
            palette: this.palette.dungeonId,
            chefs: state?.chefs ?? [],
            /** Each chef's body as the kitchen view draws it: walking, facing, the playing animation key. */
            chefBodies: this.view?.snapshot() ?? [],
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

    /**
     * `__pmdTestApi.restaurantGrid()`: the live service's room as a click
     * sees it (`kitchen-click.ts`), so a spec can put a real press on a
     * station: the grid's width and height in cells, the room's cell size in
     * world px, every station with its cell, kind, crate and what it holds,
     * where the click walk under way ends (-1 for none), the floor a chef
     * may stand on (`way`, one character a cell) and the click walk's last
     * few presses and ends (`clickTrace`). Null with no service on screen.
     */
    debugRestaurantGrid(): {
        w: number;
        h: number;
        cellPx: number;
        stations: { c: number; kind: string; crate: string; holds: number[] }[];
        walkGoal: number;
        way: string;
        clickTrace: string[];
    } | null {
        const state = this.kitchen?.state;
        if (!state) return null;
        const grid = gridOf(state);
        return {
            w: grid.w,
            h: grid.h,
            cellPx: ROOM_CELL_PX,
            stations: grid.stations.map((station, at) => ({
                c: station.c,
                kind: station.kind,
                crate: station.crate,
                holds: [...(state.cells[at]?.holds ?? [])],
            })),
            walkGoal: this.clickControl.goal,
            // One character a cell, row by row: '.' a chef may stand there, '#' not (`isChefWay`).
            way: grid.kinds.map(kind => (isChefWay(kind) ? '.' : '#')).join(''),
            clickTrace: [...this.clickControl.trace],
        };
    }

    /**
     * `__pmdTestApi.restaurantChefTrail(on)`: record the local chef on EVERY
     * tick the machine applies, from now until `false` or the service's end.
     * Returns the live list, which grows as ticks land, or null with no
     * service (or when turned off). `restaurantState()` read once a frame
     * misses ticks: a late frame applies up to `maxCatchUpTicks` at once.
     */
    debugRestaurantChefTrail(on: boolean): { tick: number; x: number; move: number; run: boolean }[] | null {
        this.detachChefTrail?.();
        this.detachChefTrail = undefined;
        if (!on || !this.kitchen) return null;
        const trail: { tick: number; x: number; move: number; run: boolean }[] = [];
        const session = this.kitchenSession;
        this.detachChefTrail = session.onEveryApplied(state => {
            const chef = state.chefs[session.me];
            if (chef) trail.push({ tick: state.tick, x: chef.x, move: chef.move, run: chef.run === 1 });
        });
        return trail;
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
    /** `__pmdTestApi.restaurantRoom(id)`: the lobby again, in another layout. */
    debugEnterLayout(blueprintId: string): boolean {
        if (this.inService || !getBlueprint(blueprintId)) return false;
        this.restartVisit({ blueprintId, paletteDungeon: this.palette.dungeonId } satisfies RestaurantSceneData);
        return true;
    }

    /** `__pmdTestApi.restaurantCamera()`: the camera's mode and zoom (`CafeCamera`). */
    debugCafeCamera(): { mode: 'room' | 'close'; zoom: number; artCssPx: number; glance: boolean } | null {
        const frame = this.cafeCamera?.current;
        if (!frame) return null;
        return { mode: frame.mode, zoom: this.cameras.main.zoom, artCssPx: frame.artCssPx, glance: this.hud.glance() };
    }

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
        const checkpoint = await this.plantRun(setup);
        return checkpoint ? { runId: checkpoint.runId, day: checkpoint.day } : null;
    }

    /**
     * `debugPlantRun`'s planting, for any run setup: day 1 cooked by the crew
     * bot on fresh seeds until one is won, `retarget` applied to that run's
     * day-2 checkpoint (Dev tools → Café moves it to another day with every
     * upgrade bought), and the result kept on this save. Null when no seed
     * tried is won, or the retargeted checkpoint would not load.
     */
    private async plantRun(
        setup: KitchenSetup,
        retarget?: (won: RestaurantCheckpoint) => RestaurantCheckpoint,
    ): Promise<RestaurantCheckpoint | null> {
        const seeds = Array.from({ length: PLANT_SEEDS }, (_, i) => (setup.seed + 1 + i) | 0);
        const won = botWonCheckpoint(setup, this.checkpointMeta(), seeds);
        // A retargeted checkpoint is re-read as Continue reads it, so one the
        // edit broke is refused here rather than dropped at Continue.
        const checkpoint = won && retarget ? parseRestaurantCheckpoint(retarget(won)) : won;
        if (!checkpoint) return null;
        await this.records.saveCheckpoint(checkpoint);
        return checkpoint;
    }

    /**
     * Dev tools → Café (`cafe-dev-actions.ts`, #4264 item 13), behind the
     * Dev tools gate. *Start a run on day N*: a fresh run from this save
     * (`runSetup`, so its dishes and records are the save's), planted through
     * `plantRun` at day N's planning with every upgrade bought, then
     * continued as *Continue* continues one — so the checkpoint is also the
     * title card's Continue row. *Wear*: `wearCosmetic`, the room's
     * tablecloth redrawn at once, as after Spinda's board.
     */
    async cafeDevAction(action: CafeDevAction): Promise<CafeDevRefusal | null> {
        if (!this.devTools.canUseDevTools()) return 'gate';
        if (!this.scene.isActive() || this.mapPreview.active()) return 'not-in-cafe';
        // Spawn group / End service: host inputs into the next frame, from the host only.
        if (action.kind === 'spawn' || action.kind === 'close') return sendCafeServiceAction(this.kitchen ?? null, action);
        if (action.kind === 'wear') {
            const result = await this.records.wearCosmetic(action.id);
            if (!result.ok) {
                if (result.reason === 'unknown') return 'unknown-cosmetic';
                if (result.reason === 'not-owned') return 'not-owned';
                return 'failed';
            }
            if (this.scene.isActive() && !this.inService && this.roomCloth().id !== this.drawnCloth) {
                this.drawRoom();
            }
            return null;
        }
        if (!Number.isInteger(action.day) || action.day < 1 || action.day > CAFE_DEV_DAYS) return 'bad-day';
        if (this.inService || !this.player?.sprite) return 'in-service';
        // The title card is the lobby's own front door, and gives way (as a
        // running service found on walking in does); any other dialog is
        // the player's to close.
        if (this.dialogBusy && !this.titleRef) return 'busy';
        const record = await this.records.load().catch(() => this.records.record());
        const setup = this.runSetup(record);
        let checkpoint: RestaurantCheckpoint | null;
        try {
            checkpoint = await this.plantRun(setup, won => devRunCheckpoint(won, action.day, Date.now()));
        } catch (error) {
            this.crashReports.reportRejection('restaurant/dev-plant-run')(error);
            return 'failed';
        }
        if (!checkpoint) return 'no-win';
        if (!this.scene.isActive() || this.inService) return 'in-service';
        this.titleRef?.close();
        await this.startService({ ...setup, blueprintId: checkpoint.blueprintId, menu: [...checkpoint.menu], resume: checkpoint });
        return null;
    }

    private attachAutopilot(): void {
        const pilot = new KitchenAutopilot();
        this.pilot = pilot;
        const session = this.kitchenSession;
        session.noteAutopilot();
        const tally = this.autopilotTally;
        this.detachAutopilot = session.onEveryApplied(state => {
            tally.states += 1;
            tally.pressed += pilot.applied(state, session).length;
        });
    }

    protected override onShutdown(): void {
        this.ambience?.destroy();
        this.ambience = undefined;
        this.songListRef?.close();
        this.songListRef = undefined;
        this.songs?.destroy();
        this.songs = undefined;
        this.hud.clear();
        // The store outlives the café: the next room decides its camera afresh.
        this.hud.setCompact(false);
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
        this.deck.setEightDirections(false);
        this.chefTable?.destroy();
        this.chefTable = undefined;
        this.zosmaBoard?.destroy();
        this.zosmaBoard = undefined;
        this.zosmaSign?.destroy();
        this.zosmaSign = undefined;
        this.zosmaSignText = '';
        this.moveKeys = undefined;
        this.clickControl.uninstall();
        super.onShutdown();
    }
}
