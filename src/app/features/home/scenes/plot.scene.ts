import { yardGroundSupportTiles } from '../../../shared/lib/home-draw/yard-ground';
import Phaser from 'phaser';
import { HomeDeedsService } from '../services/home-deeds.service';
import { HOME_ARRIVAL_BEAT } from '../../story/lib/home-arrival';
import { playHomeArrival, homeArrivalAnimations } from '../../story/lib/home-arrival-cutscene';
import { playTutorialThanks, tutorialThanksAnimations } from './tutorial-thanks-cutscene';
import { TutorialRewardService } from '../../story/services/tutorial-reward.service';
import { REWARD_SCENE_SOUNDS } from '../../story/services/reward-scene.service';
import { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import { TUTORIAL_BEAT } from '../../story/scenes/beach-intro/intro-owed';
import { tutorialCast } from '../../story/config/tutorial.config';
import { TUTORIAL_LINES } from '../../story/config/tutorial-lines';
import { rankBadgeView } from '../../../shared/config/rank.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { Injector, effect, inject, signal, untracked } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import type { EffectRef } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SceneLoadCancelled } from '../../../core/scenes/base/scene-load-visit';
import type { DialogRef } from '@angular/cdk/dialog';
import {
    DoorHandoffRefused, boundDoorStep, doorPressRefusal, doorRefusalBreadcrumb, handoffRoom, interactInRoom, roomInteractionCell,
    type DoorPressGuard,
} from './room-input';
import { groundMove, visitGround } from './visit-ground';
import { Scenes } from '../../../shared/enums/scenes';
import { HOME_3D_WALK } from '../config/home-3d-walk.config';
import {
    ROOM_ORIGIN,
    atRoomDoor,
    besideRoomDoor,
    houseHasBackRoom,
    innerDoorOf,
    onInnerDoor,
    roomCameraBounds,
    roomColliders,
    roomDescriptor,
    roomMap,
    roomWalkBounds,
    safeRoomCell,
} from './room-map';
import type { InnerDoor } from './room-map';
import { roomFrame, roomPeers } from './room-frame';
import type { RoomFrameInput, RoomPeerFilter, WorldActor } from './room-frame';
import { cameraShade } from './camera-shade';
import { plotFrame } from './plot-frame';
import { spriteVariantFor, type SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { buildColliders, followWithFixedZoom, obstacleShapes } from '../../../core/scenes/district-kit/district-plumbing';
import { interactCells } from '../lib/home-interact';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { DistrictScene } from '../../town/scenes/district/district.scene';
import type { DistrictPromptTarget } from '../../town/scenes/district/district.scene';
import type { GhostLabelView } from '../../town/scenes/district/town-peers';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import { PMD_INFO } from '../../../shared/config/ui-colours.config';
import { belowTextureKey, districtCacheKey } from '../../../core/scenes/district-kit/district-descriptor';
import type { DistrictExit } from '../../../core/scenes/district-kit/district-descriptor';
import type { DistrictDescriptor } from '../../../core/scenes/district-kit/district-descriptor';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { DistrictMapData, MapPoint, MapRect, TiledMapJson } from '../../../core/scenes/district-kit/district-map';
import type { DistrictPropSet } from '../../town/scenes/district/district-props';
import { mountMapDecorations } from '../../town/scenes/district/district-props';
import { DISTRICT_DEPTHS } from '../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../shared/config/balance.config';
import type { MountedAnimLayer } from '../../../core/scenes/district-kit/district-anim-layer';
import { mountAnimLayer } from '../../../core/scenes/district-kit/district-anim-layer';
import { campScenery } from './camp-scenery';
import { campWalls } from './camp-walls';
import { HomeTerrainService } from '../services/home-terrain.service';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';
import { DEFAULT_TERRAIN, terrainFor } from '../../../shared/config/terrain-registry';
import type { TerrainDef } from '../../../shared/config/terrain-registry';
import { drawableHouse, houseDoorX, houseForTier } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { camp3dHouseModelId } from '../lib/camp-model-ids';
import { houseModelFootprintPx } from '../lib/house-model-footprint';
import { packHouseFor } from '../config/pack-houses.config';
import {
    confirmHouseVisual, houseFrameName, houseSheetUsable, resolveHouseVisual,
} from '../lib/house-visual';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import { HouseVisualController } from './house-visual-controller';
import { HOME_STYLES, ambientAtHour, homeStyleAmbient, roomSurfaces } from '../../../shared/config/home/home-style.config';
import type { HomeStyleDef } from '../../../shared/config/home/home-style.config';
import {
    blockedYardCells,
    footprintYardCells,
    seedYardPlacements,
    starterGardenPlacements,
    yardOrigin,
} from './base-ground';
import { lotCampFacts, lotCampFrame, lotCampToRoom } from './lot-camp-view';
import { campDoor, campExitFacts, campPlotFacts, campStations, yardCampFacts } from './yard-camp-view';
import type { CampHouse } from './yard-camp-view';
import type { LotCamp } from './lot-camp-view';
import { campDressingItems } from '../config/camp-dressing.config';
import { PlacedArtLoader } from './placed-art';
import { drawPlacedItem } from './placed-props';
import { fitHouseModel, liesFlat, plotPropColliders, scaleHouseModel, type PlotHouse } from './plot-prop-colliders';
import { yardCellsWalkable, type YardCell } from './yard-walkable';
import { hasPlotPropColliders } from '../../../shared/config/camp-3d-pilot.config';
import { releaseCollider } from '../../../core/scenes/district-kit/collider-swap';
import { activeGamepad, padButtonPressed, padDirection } from '../../../shared/lib/input/gamepad-poll';
import { domOwnsKey } from '../../../shared/lib/input/scope-phaser-keyboard';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { CAMP_3D_CAMERA_ACTIONS, INPUT_ACTIONS, PLOT_ACTIONS, type InputAction } from '../../../shared/config/input-bindings.config';
import { Home3dWalkService } from '../services/home-3d-walk.service';
import { Camp3dWalkService } from '../services/camp-3d-walk.service';
import { View2dOnlyService, plainRoom } from '../services/view-2d-only.service';
import { View3dHandoverService } from '../services/view-3d-handover.service';
import type { PlotFacts, PlotFrame, PlotSceneSource, PlotTap } from '../services/camp-3d-walk.service';
import type { RoomTap } from '../services/plot-scene-source';
import type { ClickWalkEnd } from '../../../core/scenes/district-kit/click-walk';
import { faceTowardPointer } from '../../dungeon/lib/click-walk/pointer-face';
import { pieceCellInReach, pieceWalkTarget, roomCellCentre, roomTileToWorld, type PieceWalkTarget } from './walk-3d-click';
import { exitNameOfPromptKey } from '../../../core/scenes/district-kit/district-exit-signs';
import { HomeEditorStore } from '../services/home-editor.store';
import { HomePieceToolbarService, samePieceToolbarAnchor, type PieceToolbarAnchor } from '../services/home-piece-toolbar.service';
import { pieceArtEdges, pieceToolbarBox2d, roomBoxToClient, type Edges2d } from '../lib/piece-toolbar-anchor-2d';
import type { HomeStay } from '../ui/dialog/pack-room-dialog/pack-room-dialog.component';
import { YardPiecesService } from '../services/yard-pieces.service';
import { coveredCells, takenGround } from '../view-3d/rooms/pack-yard';
import type { YardPiece, YardPlot } from '../view-3d/rooms/pack-yard-plot';
import type { RoomBody } from '../view-3d/rooms/pack-room';
import { clampHomeTier } from '../../../shared/config/home.config';
import { furnitureConverts, packsOn, yardPiecesOn } from '../../../shared/config/pack-assets';
import { WARES_SHOP } from '../../../core/dialogs/wares-shop';
import { HomeResidentsDialogComponent } from '../ui/dialog/home-residents-dialog/home-residents-dialog.component';
import { HomeResidentsService } from '../services/home-residents.service';
import { Home3dOverlayService, home3dYardHouse } from '../services/home-3d-overlay.service';
import { HomeVisitStore } from '../services/home-visit.store';
import type { VisitTarget } from '../services/home-visit.store';
import { HomeVisitRequestService } from '../services/home-visit-request.service';
import { HomeVisitDialogComponent } from '../ui/dialog/home-visit-dialog/home-visit-dialog.component';
import { FRIEND_AREAS_DIALOG } from '../../../core/dialogs/friend-areas.dialog';
import type { FriendAreasResult } from '../../../core/dialogs/friend-areas.dialog';
import {
    TerrainPickerDialogComponent,
    type TerrainPickerData,
} from '../ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component';
import type { BaseTerrainId } from '../../../shared/config/terrain-registry';
import type { FriendAreaSlug } from '../../../shared/lib/camp-housing/camps.config';
import type { ZoneSceneData } from '../../../core/scenes/district-kit/zone-scene-data';
import type { HomeVisitResult } from '../ui/dialog/home-visit-dialog/home-visit-dialog.component';
import { visitedHome } from '../view-3d/rooms/pack-home-visit';
import { residentLook, type HomeResidentSnap } from '../../../shared/lib/home-snapshot/home-snapshot';
import type { AccessoryLook } from '../../../shared/config/accessories.config';
import { SheetLoaderService } from '../../../core/services/sheet-loader/sheet-loader.service';
import { ParticleLoaderService } from '../../dungeon/lib/particle/particle-loader.service';
import type { ParticleInstance } from '../../dungeon/lib/particle/particle-loader.service';
import {
    animatedPropHandle,
    ensureAnimatedProp,
    ensureSheetStrip,
    playUsedStrip,
    sheetStripHandle,
    usedStripMs,
} from '../../dungeon/lib/sheets/animated-prop';
import type { AnimatedPropHandle, UsedStripMotion } from '../../dungeon/lib/sheets/animated-prop';
import { atlasSwatch, isSheetSwatch } from '../../../shared/config/swatch-registry';
import { DungeonLoaderService } from '../../dungeon/lib/dungeon-renderer/dungeon-loader.service';
import type { SheetSwatchRef, SwatchRef } from '../../../shared/config/swatch-registry';
import {
    AMBIENCE_PARTICLE,
    AMBIENCE_SCALE,
    LIGHT_TINT,
    moodBehaviour,
} from '../../../shared/config/room-effects.config';
import type { RoomEffects } from '../../../shared/config/room-effects.config';
import { ambienceEmitterCells, sameRoomEffects } from '../lib/room-effects';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
// `idleResident` has named this type since D3 and never imported it — a
// pre-existing `tsc -p tsconfig.app.json` failure on `main`, fixed here
// because this ticket edits the file and cannot verify itself around it.
import type { Direction8 } from '../../../shared/types/grid';
import {
    HUB_NPC_ANIMATIONS,
    HUB_PLAYER_ANIMATIONS,
    HUB_STATION_ANIMATIONS,
    animationsForMoves,
} from '../../../shared/config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { furnitureAnimation, getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import {
    EXTERIOR_ID,
    MAIN_ROOM_ID,
    TENT_ROOM_ID,
    blockedCells,
    footprintBox,
    footprintSize,
    itemAt,
    roomDoor,
    roomSlotCap,
    tentRoom,
    cellKey,
    yardDoorCell,
    yardShape,
} from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { yardWithinLimit } from '../../../shared/lib/home-layout/camp-yard-limit';
import { campYardLimit } from '../../../shared/config/home/yard-plots.config';
import {
    HOME_INTERACT,
    VISITOR_REFUSAL_KEY,
    homeCraftingOpening,
    homeTableOpening,
    resolveHomeInteract,
    seatCell,
    visitorRefusal,
} from '../lib/home-interact';
import type { HomeInteraction, InteractTarget } from '../lib/home-interact';
import {
    CELL_PX,
    INTERIOR_DEPTHS,
    INTERIOR_DEPTH,
    buildInteriorSet,
    cellToWorld,
    propKey,
    residentDepth,
    worldToCell,
} from './interior-set';
import type { InteriorSet, YardGroundArt } from './interior-set';
import { isOutdoorRoom, yardGroundCut } from '../../../shared/lib/home-draw/yard-ground';
import type { Home3dLotSign, Home3dRoomFrame, Home3dYardFacts, Home3dYardHouse } from '../services/home-3d-overlay.service';
import { buildYardSet, yardPropDepth, yardStructureDepth, yardWalkerDepth } from './yard-set';
import { FlowerStripSway } from './flower-strip-sway';
import { placedPropName } from './placed-props';
import { WalkEffectLog } from './walk-effects';
import type { WalkDigFrame, WalkEffectKind, WalkPromptTarget } from '../services/walk-frame';
import { walkFrameAnimation } from '../services/walk-frame';
import { bellSwayAngle, bellSwayMs } from '../lib/bell-sway';
import type { YardSet } from './yard-set';
import type { ShadowArt, SparkleArt } from './placed-props';
import { SHADOW_SHEET, WALL_FACE_PX, worldToTile } from '../../../shared/lib/home-draw/furniture-draw';
import { stillFrameName } from '../../dungeon/lib/sheets/animated-prop';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { asCrop, asFlower, CROP_RIPE_STAGE, plantedFlower } from '../../../shared/lib/garden/garden';
import { LUCKY_CLOVER_ITEM_ID } from '../../../shared/config/flower-genetics';
import {
    DIG_MARKER_COLOUR,
    FLOWER_VERB_DONE_KEYS,
    FLOWER_VERB_KEYS,
    digTargetCell,
    flowerVerbs,
    gardenRefusalKey,
} from '../lib/garden-verbs';
import type { FlowerVerb } from '../lib/garden-verbs';
import { gardenStatusLine, gardenStatusPlant, gardenWaterPrompt, renderGardenPhrase, renderGardenStatus } from '../lib/garden-status';
import { WATERING, WATERING_SPAN_MS, wateringPlays } from '../lib/watering';
import { GardenService, isFlowerPlacement } from '../services/garden.service';
import type { GardenRollReport, GardenToolResult, WaterRefusal } from '../services/garden.service';
import { CampPickupsService } from '../services/camp-pickups.service';
import { PlantingGuideService } from '../services/planting-guide.service';
import type { PickupTakeResult } from '../services/camp-pickups.service';
import { CAMP_PICKUP_ITEMS, CAMP_PICKUP_KEYS } from '../../../shared/config/camp/camp-pickups.config';
import type { CampPickupNode } from '../../../shared/config/camp/camp-pickups.config';
import { pickupSfxFor } from '../../../shared/config/pickup-sfx.config';
import type { WalkPickupFrame } from '../services/walk-frame';
import { STORAGE_DIALOG } from '../../../core/dialogs/storage.dialog';
import { TeamLogDialogComponent } from '../../story/ui/dialog/team-log-dialog/team-log-dialog.component';
import { TABLE_DIALOG } from '../../../core/dialogs/table.dialog';
import { CRAFTING_DIALOG } from '../../../core/dialogs/crafting.dialog';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { districtArtVisit } from '../../../core/scenes/district-kit/district-lighting';
import { PLOT_LIGHTING, litPlotDescriptor, plotStructureTarget } from './plot-lighting';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { FriendPlotsService } from '../services/friend-plots.service';
import type { FriendLotView, FriendPlotsRead } from '../services/friend-plots.service';
import { plotEditTarget } from '../lib/plot-edit-gate';
import type { PlotEditTarget } from '../lib/plot-edit-gate';
import { houseDoor, type HouseDoor } from '../lib/decorate-entry';
import { parseYardSpot, readDecorateWalkIn, type YardSpot } from '../lib/decorate-return';
import type { FriendPlot, FriendPlotsResponse } from '@singularity/pmd-contracts';
import { FriendPlotSignDialogComponent } from '../ui/dialog/friend-plot-sign-dialog/friend-plot-sign-dialog.component';
import type {
    FriendPlotHost,
    FriendPlotSignData,
    FriendPlotSignResult,
} from '../ui/dialog/friend-plot-sign-dialog/friend-plot-sign-dialog.component';
import { makeWorldTextReadable } from '../../../shared/lib/canvas-text/screen-text-size';
import { friendCardName } from '../../multiplayer/ui/dialog/friend-action/friend-action.component';
import { FRIEND_PLOT_SLOTS, PLOT_SIGN_ART, friendLotRoom, showHouseFor } from '../config/friend-plots';
import { WARES_KEEPER, WARES_PROMPT_LIFT_WORLD, WARES_STALL_ART, waresKeeper3dPoint, waresStallCollider, waresStallFor, waresStandPoint } from '../config/wares-stall';
import { SHOP_DIALOG } from '../../../core/dialogs/shop.dialog';
import { pokemonName } from '../../../shared/lib/team/pokemon-nickname';

/** How a dialog opens over the plot: the yard stays visible behind it. */
/** The bell a `ring` sounds: the guild's assembly bell (`act4-square-cutscenes`, the café's order bell). */
const HOME_BELL_SFX = 'EVT_Assembly_Bell';
/** Where a rung piece keeps its running rock, so a second ring restarts it. */
const BELL_SWAY_DATA = 'bell-sway';
/** How near one of the packs' seats is sat on from, cells of the yard. */
const YARD_SEAT_REACH = 0.9;

const HOME_DIALOG = { backdropClass: 'cdk-overlay-transparent-backdrop' } as const;

/** Sudowoodo's stall sheets, in the texture cache (`onDistrictPreload`). */
const WARES_STALL_TEXTURES = { back: 'plot-wares-stall-back', counter: 'plot-wares-stall-counter' } as const;

/**
 * How far under a walker on its own foot row a stall piece sorts: a walker
 * carries `yardWalkerDepth`'s tie break (0.002), so a piece takes a bit
 * more off and a walker standing on its row draws in front of it.
 */
const WARES_STALL_UNDER_WALKER = 0.003;

/** Sudowoodo's stall as the plot drew it (`createWaresStall`); a piece is null while its art is missing. */
interface WaresStallDrawn {
    readonly back: Phaser.GameObjects.Image | null;
    readonly counter: Phaser.GameObjects.Image | null;
    keeper: { readonly sprite: Phaser.GameObjects.Sprite; readonly shadow: Phaser.GameObjects.Sprite } | null;
    destroy(): void;
}

/** The road sign's question (doc 65): Friend Areas, friends' homes or the friend plots. */
const CAMP_SIGN_CHOICE = 'camp-sign';
/** The road sign's Friend plots list (owner 2026-11-24): one row per slot, and Back. */
const PLOT_LIST_CHOICE = 'plot-list';
/** The Friend plots list's row that goes back to the road sign's question. */
const PLOT_LIST_BACK = 'back';
/** The flower bed's verb choice and the carried flower's set-down choice (v2). */
const FLOWER_VERB_CHOICE = 'flower-verb';
const FLOWER_DIG_CHOICE = 'flower-dig';
/** A crop bed's choice (#4607): Water while it grows, Harvest once ripe. */
const CROP_VERB_CHOICE = 'crop-verb';

/**
 * Is the camera following something (`startFollow`), or has a cutscene's
 * pan parked it? Phaser keeps the target in `_follow` with no public
 * getter; `test-api.service.ts` reads it the same way.
 */
function cameraFollowing(camera: Phaser.Cameras.Scene2D.Camera): boolean {
    return !!(camera as unknown as { _follow?: object | null })._follow;
}

/**
 * The world point at the centre of `camera`, as its scroll stands now. Not
 * `midPoint`: Phaser sets that in `preRender`, which a headless step (the
 * camp's 3D view simulating the plot, B3D-12) never runs, so mid-pan it
 * would hold where the pan began. A pan writes the scroll every update, and
 * the centre is the scroll plus half the viewport, as `preRender` adds it.
 */
function cameraCentre(camera: Phaser.Cameras.Scene2D.Camera): { x: number; y: number } {
    return { x: camera.scrollX + camera.width / 2, y: camera.scrollY + camera.height / 2 };
}

/**
 * Where the west road goes before anybody has said (doc 33 §3, W5a).
 *
 * The scene is CONSTRUCTED with this — a Phaser scene needs a key and a
 * descriptor in its constructor, and the player's own camp is an RxDB read —
 * and then replaces it in `resolveDescriptor` on every entry. It is only ever
 * what a save that has never picked stands on, which is also what the picker
 * offers first.
 */
const DEFAULT_DESCRIPTOR: DistrictDescriptor = terrainFor(DEFAULT_TERRAIN).descriptor;

/** Residents drift one cell at a time on a slow, reduced-motion-safe timer. */
const RESIDENT_WANDER_MS = 4200;

/**
 * The two grace windows that stop ONE press from meaning two things: the
 * keypress that opened the door must not instantly close it, and the keypress
 * that sat the leader down is still being delivered to the other listeners
 * when they would otherwise stand straight back up.
 *
 * Named rather than inline because `interactSwallowed` reports them to a
 * probe: a spec waits for the key to mean something instead of sleeping past
 * a number it cannot see.
 */
const INTERIOR_DOOR_GUARD_MS = 400;

/**
 * Does this pad stand a seated leader up? Any button, or the stick (or
 * d-pad) held past `padDirection`'s deadzone: the touch deck walks by its
 * stick alone, so a stick that did nothing kept a phone player in the chair.
 */
export function padStandsUp(pad: Gamepad | null): boolean {
    if (!pad) return false;
    const { dx, dy } = padDirection(pad);
    return pad.buttons.some(button => button.pressed) || dx !== 0 || dy !== 0;
}

/** A 3D tap's walk to the inner door (`roomWalkTap`): the one click walk that may go through it. */
const INNER_DOOR_WALK_KEY = 'room-inner-door';
const STAND_UP_GRACE_MS = 250;

/** Each refusal's line — the union is exhaustive, so none can ship mute. */
const WATER_REFUSAL_KEYS: Record<WaterRefusal, string> = {
    visiting: 'story.home.visit.read-only',
    'no-can': 'story.home.garden.water.no-can',
    'not-a-flower': 'story.home.interact.nothing-to-water',
    'already-watered': 'story.home.garden.water.already',
};

/** A resident standing in the house (doc 22 §7). */
interface ResidentSprite {
    id: string;
    /** Species name — the sprite and the `.species_<slug>` variant key. */
    name: string;
    /**
     * The cursor's label: the owner's nickname for one of their own
     * residents, else the species. A visited house's residents arrive as
     * species only (doc 22 §6.2), so theirs is always the species.
     */
    label: string;
    /** The coat it was loaded in — the 3D view draws the same one. */
    shiny: boolean;
    /**
     * Its whole coat (`spriteVariantFor`): the shiny, and for one of the
     * owner's own the forme it is kept in (a Meloetta kept in Pirouette).
     * The 2D body was loaded in it and the 3D view draws the same.
     */
    coat: SpriteVariant;
    cell: { x: number; y: number };
    /** The way it last turned — the 3D view faces its billboard the same way. */
    dir: Direction8;
    sprite: Phaser.GameObjects.Sprite;
    /** The driver's own shadow sprite — re-sorted with the resident (D2). */
    shadow: Phaser.GameObjects.Sprite;
    driver: PMDAnimationDriver;
    destroy(): void;
}

/**
 * A visited house's resident, given a stable synthetic id so the wander
 * timer and the mood line have something to key off. The species IS the
 * identity here — that is all the snapshot carries, by design (MP-1).
 */
function residentFromSnap(
    snap: HomeResidentSnap,
    index: number,
): { id: string; species: string; shiny: boolean } {
    return { id: `guest-${index}-${snap.species}`, species: snap.species, shiny: snap.shiny };
}

/**
 * Named walk-up anchors, all three off the terrain map's own "Stations" layer
 * (doc 33 §3, W5a — `terrain-registry.ts` documents the contract).
 *
 * `door` reads the map's `house` point: the structure's bottom-centre cell.
 * `pond` only exists on a camp with water in it; on the other five it is
 * absent and Whiscash keeps his pier on the Landing.
 *
 * `wares` is Sudowoodo's stall (owner playtest 2026-11-21): the furniture,
 * decor and Change of Ground counter, on the ground the west road arrives on,
 * outside the yard. It is not on the maps: `wares-stall.ts` holds each camp's
 * point, picked against the shipped collision and held to it by
 * `wares-stall-reach.spec.ts`. It stands on the owner's own base only, never
 * on a visit. (Kecleon kept a furniture stall here once, doc 32 §3's H4,
 * until the owner moved the shop to Sudowoodo on the square on 2026-10-13;
 * this is that shop coming back to the base with its new keeper.)
 *
 * The friend-plot slots (doc 22 §6.4, ticket #2018) are no walk-up of their
 * own: they are rows of the road sign's menu (owner 2026-11-24,
 * `openPlotList`), so a camp stands one signpost, not four.
 *
 * `pickup:<id>` are the camp's ground pickups (ticket #3303, step 6), one per
 * node `CampPickupsService.available()` lists and the scene has drawn. They
 * are not on the maps either: `camp-pickups.config.ts` authors them, held a
 * prompt radius clear of every other anchor by its own spec.
 */
type PlotAnchorKey = 'door' | 'sign' | 'pond' | 'wares' | PickupAnchorKey;

/** A ground pickup's walk-up anchor key: `pickup:<node id>`. */
type PickupAnchorKey = `pickup:${string}`;

const PICKUP_ANCHOR_PREFIX = 'pickup:';

function pickupAnchorKey(nodeId: string): PickupAnchorKey {
    return `${PICKUP_ANCHOR_PREFIX}${nodeId}`;
}

/** The node id a `pickup:<id>` anchor names, or null for any other key. */
function pickupNodeOf(key: string): string | null {
    return key.startsWith(PICKUP_ANCHOR_PREFIX) ? key.slice(PICKUP_ANCHOR_PREFIX.length) : null;
}

/**
 * What a walk-up anchor's prompt is about, for a 3D view's outline: the
 * house for its door, the road sign, Sudowoodo's stand, a pickup. The pond and
 * the road home are not one object a view draws, so they have none.
 */
function anchorPromptTarget(key: string): WalkPromptTarget | null {
    if (key === 'door') return { kind: 'house' };
    if (key === 'sign') return { kind: 'sign' };
    if (key === 'wares') return { kind: 'wares' };
    const pickup = pickupNodeOf(key);
    return pickup !== null ? { kind: 'pickup', id: pickup } : null;
}

/**
 * A pickup lies ON the ground: drawn just under a walker standing on the
 * same row, so stepping onto it never hides the walker's feet.
 */
const PICKUP_UNDER_WALKER = 0.001;
/** The stand-in disc for a pickup whose item sprite did not load. */
const PICKUP_STAND_IN = { radius: 5, colour: 0x9a6b3f } as const;

/** A drawn pickup: its item sprite, or the stand-in disc. */
type PickupSprite = Phaser.GameObjects.Image | Phaser.GameObjects.Arc;

/**
 * Which staging a continuation belongs to: the scene generation (a restart
 * on the same instance) AND the visit operation the stage was reset under
 * (a visit begun or ended while the stage was still in flight).
 */
/**
 * How a `createStructure` call ended: still loading its sheets, drawn, or
 * which guard stopped it (no door anchor, no sheet in the manifest, a sheet
 * that failed to load, a visit or a newer draw that took over, a stage that
 * moved, or a texture gone from the registry).
 */
type StructureOutcome = 'loading' | 'drawn' | 'no-door' | 'no-sheet' | 'load-failed' | 'left' | 'stage-moved' | 'no-texture';

interface StagingTicket {
    readonly generation: number;
    readonly owner: number;
}

/**
 * A selected structure as this CDN can draw it. The accepted V2 house is
 * drawn only on the grid it was accepted on; anything else is its legacy
 * painting (`houseSheetUsable`).
 */
function drawableOnCdn(house: HouseDef, loader: Pick<SheetLoaderService, 'get'>): HouseDef {
    return drawableHouse(house, sheet => houseSheetUsable(house, sheet, key => loader.get('objects', key)));
}

/**
 * Where a 3D click walk goes and what it does there (`PlotScene.walk3dTo`):
 * a walk-up's key (a piece, the door, an anchor) and point, used by
 * `arrive` once the walk ends; a null key is a bare point, walked to and no
 * more.
 */
interface Walk3dUse {
    readonly key: string | null;
    readonly point: MapPoint;
    arrive(end: ClickWalkEnd): void;
}

/**
 * The base, on real ground (doc 33 §3, W5a) — what T2a called "the west-road
 * plot" and doc 33 re-founded on one of PMD's friend-area camps.
 *
 * The scene key and presence tag are still the plot's: there is ONE west
 * road, and where it leads is the owner's choice out of seven camps. So the
 * descriptor is resolved per visit (`resolveDescriptor`), the three anchors
 * come off that camp's own map, and the yard is the ground within
 * `yardRadiusByTier` cells of the door instead of a painted 8×4 rectangle.
 *
 * What is NOT here any more: `plot.json`, its fence runs, its three model-home
 * silhouettes and the tent drawn 10px above a hardcoded door. The model homes
 * live on as the offline face of the visiting directory (`model-homes.ts`,
 * doc 19 §7) — they were only ever silhouettes on this map, and the map is
 * gone.
 *
 * The map, the colliders, the camera, the walker, the `[E]` prompt, the way
 * home, presence and the ghosts remain the base class's (doc 32 §6 H1).
 */
export class PlotScene extends DistrictScene {
    /** Scene activity alone cannot distinguish a restart on the same instance. */
    private stagingGeneration = 0;
    /**
     * The visit operation this staging was reset under
     * (`HomeVisitStore.operation`). Captured once, in `resetVisitState`,
     * before the descriptor or any asset is awaited, and never re-read: a
     * visit begun or ended mid-stage retires the stage rather than handing
     * it the new visit to finish.
     */
    private stagingOwner = 0;
    /** True once `onDistrictReady` has run to the end for this staging. */
    private stagingSettled = false;
    /**
     * The narration that holds `dialogBusy`. A line retired by a restart, or
     * overtaken by a newer line, must not unlock the dialog that replaced it.
     */
    private narration?: object;
    private homeWelcome?: object;
    private rescueThanks?: object;
    private groundOffer?: object;
    private readonly homeDeeds = inject(HomeDeedsService);
    private readonly tutorialReward = inject(TutorialRewardService);
    private readonly battleSfx = inject(BattleSfxService);
    private readonly editor = inject(HomeEditorStore);
    /** The piece toolbar (#4474): this scene draws its anchor over the 2D room while the editor is open here. */
    private readonly pieceToolbar = inject(HomePieceToolbarService);
    /** Set while this scene is a view that draws the bar (`HomePieceToolbarService.attachView`). */
    private undrawPieceToolbar: (() => void) | null = null;
    /** The anchor this scene last published, so taking it down never clears another view's. */
    private publishedToolbarAnchor: PieceToolbarAnchor | null = null;
    private readonly home3dWalk = inject(Home3dWalkService);
    private readonly home3d = inject(Home3dOverlayService);
    private readonly camp3dWalk = inject(Camp3dWalkService);
    private readonly yardPieces = inject(YardPiecesService);
    /** 2D-only mode (owner 2026-12-21): the one default camp and room, nothing customizable. */
    private readonly view2d = inject(View2dOnlyService);
    private readonly waresShop = inject(WARES_SHOP);
    private readonly handover = inject(View3dHandoverService);
    private readonly residentsService = inject(HomeResidentsService);
    private readonly visits = inject(HomeVisitStore);
    /** A visit asked for from the Escape menu's Friends list (`visitFromMenu`). */
    private readonly visitRequests = inject(HomeVisitRequestService);
    private releaseVisitDoor?: () => void;
    private readonly bindings = inject(InputBindingsService);
    private readonly sheetLoader = inject(SheetLoaderService);
    /**
     * Read-only here: the plot never BUILDS a dungeon, it only borrows a
     * dungeon's atlas to skin a wallpaper or a floor (`loadSwatchAtlases`).
     * Sharing the dungeon's loader rather than keeping a second cache is
     * what makes re-entering the house free, and what makes a dungeon run
     * sweeping its atlases (`unloadAllExcept`) something the house notices.
     */
    private readonly dungeonLoader = inject(DungeonLoaderService);
    private readonly particles = inject(ParticleLoaderService);
    private readonly records = inject(TownRecordsService);
    private readonly serverClock = inject(ServerClock);
    private readonly garden = inject(GardenService);
    private readonly plantingGuide = inject(PlantingGuideService);
    private readonly terrains = inject(HomeTerrainService);
    /** A developer map preview: the plot is shown, its day roll and seeding are not run. */
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly injector = inject(Injector);
    private readonly friendPlots = inject(FriendPlotsService);
    private readonly campPickups = inject(CampPickupsService);

    /** The plot's ground is a save read, so `preload` cannot know it. */
    protected override readonly resolvesDescriptorLate = true;

    /**
     * The three walk-up points, as the camp's map states them.
     *
     * Populated entirely by `onMapRead`; an anchor the map does not carry is
     * simply absent, which is how `pond` disappears on a camp with no water
     * rather than sitting at a fallback coordinate in the trees. That makes
     * this the one district table with NO hardcoded coordinates in it, which
     * is the point of authoring the points onto the maps.
     */
    private anchors: Partial<Record<PlotAnchorKey, MapPoint>> = {};
    /** Which camp this visit is standing on — the descriptor's own row. */
    private terrain: TerrainDef = terrainFor(DEFAULT_TERRAIN);
    /** The structure on the plot this visit (tier 0 is always a tent). */
    private structure?: HouseDef;
    private structureSprite?: Phaser.GameObjects.Sprite;
    /**
     * This staging's house controller (`house-visual-controller.ts`): the
     * authored door and night flicker for the structure on the camp and the
     * yard pane's facade alike. A new one per staging (`resetVisitState`);
     * the scene's shutdown disposes it, settling any door swing in flight.
     */
    private houseVisuals?: HouseVisualController;
    private structureLoad = 0;
    /** How the latest `createStructure` ended, for the probe (`debugBase().houseOutcome`). */
    private structureOutcome: StructureOutcome | 'none' = 'none';
    /** The camp's own scenery — PMDO's `Decorations`, minus what the yard took. */
    private campProps?: DistrictPropSet;
    /** The camp's animated layer, where it has one (the spring's pool). */
    private campWater?: MountedAnimLayer;
    /**
     * Top-left of the yard grid in world px. Derived from the door and the
     * tier (doc 33 §3): the yard is the ground around the house, so the
     * house's own door cell is the middle of it.
     */
    private yardOrigin: MapPoint = { x: 0, y: 0 };
    /**
     * True while the scene is restarting itself onto another camp (a visit
     * begun, or a visit ended). `onShutdown` reads it — see `restageForTerrain`.
     */
    private restaging = false;
    /**
     * One line owed to the NEXT staging of this scene.
     *
     * A move between camps is a scene restart (`restageForTerrain`), and the
     * line that explains it — "you are at somebody's house", "you are home"
     * — has to be read on the ground it is about. Deliberately NOT cleared by
     * `resetVisitState`: it is the one piece of state that is supposed to
     * cross a restart, which is why it is written immediately before one and
     * spent immediately after.
     */
    private pendingLineKey?: string;

    /** Interior state (tent at tier 0, a real room from tier 1 — doc 22 §3.3). */
    private interiorOpen = false;
    private interiorEnteredAt = 0;
    private houseSet?: InteriorSet;
    private houseOrigin = { ...ROOM_ORIGIN };
    /**
     * The SHAPE the staged geometry belongs to — `houseOrigin`, the grid and
     * the cursor are all derived from it. Kept so the room watcher can tell a
     * commit (refresh in place) from a room switch (restage: a 12x8 cabin and
     * an 8x4 yard do not share an origin).
     */
    private stagedRoom?: { id: string; w: number; h: number };
    /** Redraws the room when an editor commit changes it. */
    private roomWatcher?: EffectRef;

    // ─── room effects (doc 31 §2.2, D3) ───
    /** What the room on screen currently DOES; `{}` outside a house. */
    private roomEffects: RoomEffects = {};
    /** Looping ambience emitters, owned by the interior and torn down with it. */
    private ambience: ParticleInstance[] = [];
    /**
     * Bumped every time the ambience is (re)built. The particle loader is
     * async, so a second commit lands while the first one's sprites are still
     * being fetched — the token is how the older mount knows to throw its own
     * sprites away instead of leaving them drifting over the new room.
     */
    private ambienceToken = 0;
    /** The ambient tint, laid over the room (doc 31 §2.2's `light`). */
    private lightOverlay?: Phaser.GameObjects.Rectangle;
    /** True while a room's `bgm` has displaced the plot's own theme. */
    private roomBgmPlaying = false;

    // ─── the yard, on the outdoor map (doc 31 §2.3, D2) ───
    private yardSet?: YardSet;
    /** Redraws the yard when an editor commit — or a visit — changes it. */
    private yardWatcher?: EffectRef;
    /** Publishes the yard's Decorate door (`publishYardDoor`) as the visit and the tier change. */
    private yardDoorWatcher?: EffectRef;
    /** The packs' pieces out here as they come to stand (`YardPiecesService`). */
    private yardPiecesWatcher?: EffectRef;
    /**
     * This room was walked into by the yard's Decorate (`decorateFromYard`):
     * the editor opens on the Yard once the room stands. Read from this
     * visit's scene data, so it can never outlive the one walk.
     */
    private decorateOnArrival = false;
    /**
     * Where on the camp that Decorate was pressed (`decorate-return.ts`):
     * the editor's close walks the player back out to it. Null for a
     * Decorate pressed in the house, which stays in the house.
     */
    private decorateBack: YardSpot | null = null;
    /** Lets the room's walk mode up again once the yard's Decorate is done with it (`Home3dWalkService.holdForEditor`). */
    private releaseWalkForEditor?: () => void;
    /**
     * Back on the camp from the yard's Decorate: the spot the walker is
     * stood on, facing as they were, and the 3D camera's framing. Null for
     * every other arrival.
     */
    private returnSpot: YardSpot | null = null;
    /** The return spot is to be checked against the yard's solid pieces once they stand (`refreshPropColliders`). */
    private returnSpotUnchecked = false;
    /** The blob under a standing prop; null until (and unless) the art lands. */
    private shadowArt: ShadowArt | null = null;
    /**
     * The pilot camp's solid props (ticket #3303 step 3,
     * `plot-prop-colliders.ts`): the house's foot box and every standing yard
     * piece, in a static group of their own beside the map's `obstacles`, so
     * a yard edit rebuilds them without touching the camp's own collision.
     * Undefined off the pilot, in the room, and with nothing solid to stand.
     */
    private propObstacles?: Phaser.Physics.Arcade.StaticGroup;
    /** The walker against `propObstacles`; off while the walker sits. */
    private propCollider?: Phaser.Physics.Arcade.Collider;
    /**
     * The camp's own pieces that stand (`camp-dressing.config.ts`, the
     * Forest's campfire), as `plotPropColliders` kept them: drawn here, solid
     * in `propObstacles`, and handed to the 3D view in `campFacts`.
     */
    private dressingStanding: PlacedItem[] = [];
    /** Sudowoodo's stall as drawn on the owner's base (`createWaresStall`); undefined anywhere else. */
    private waresStall?: WaresStallDrawn;
    private dressingObjects: Phaser.GameObjects.GameObject[] = [];

    // ─── the garden (doc 31 §2.1, D4) ───
    /**
     * The garden's day pointer as of the last roll — what the flowers are
     * drawn against, and what a watering stamps. Undefined until the roll has
     * run, which is a state the renderer handles (nothing watered) rather than a
     * state anything waits on.
     */
    private gardenDay?: string;
    /** The watered bed's twinkling sparkle (`WATERING.sparkleParticle`); null until the sheet lands. */
    private sparkleArt: SparkleArt | null = null;
    /**
     * The strip beds' sway (`flower-strip-sway.ts`): one for the scene's
     * life, so a bake made on one visit serves the next. Its rows leave it
     * as their images are destroyed; `onDistrictReady` drives it.
     */
    private readonly flowerSway = new FlowerStripSway(this, () => prefersReducedMotion());
    /**
     * The one-shot effects the 3D frames list (a ring, a watering), each for
     * its 2D span. Made on first use, so a frame built off a bare prototype
     * (the scene specs' `Object.create`) still has one.
     */
    private walkEffectLog?: WalkEffectLog;
    private get walkEffects(): WalkEffectLog {
        return this.walkEffectLog ??= new WalkEffectLog();
    }
    /** True while the watering animation owns the scene (one can, one flower). */
    private wateringBusy = false;
    /**
     * A flower dug up with the Shovel and not yet set down (v2): which bed,
     * in which room, and whether it was dug up indoors. Nothing has moved in
     * the save while it is carried — `GardenService.transplant` moves it in
     * one write when it is set down — so dropping this is the whole of a
     * cancel. The marker is the cell outline where it would go.
     */
    private digging?: { roomId: string; instanceId: string; furnitureId: string; interior: boolean };
    private digMarker?: Phaser.GameObjects.Rectangle;
    /**
     * The ground pickups standing on this camp, by node id (ticket #3303,
     * step 6): what `syncPickups` drew from `CampPickupsService.available()`,
     * and so exactly the `pickup:<id>` anchors the prompt can offer.
     */
    private pickupSprites = new Map<string, { node: CampPickupNode; sprite: PickupSprite }>();
    /** True while a take is in flight: one press, one take. */
    private pickupBusy = false;
    /**
     * What the last roll did — `__pmdTestApi.gardenState()` reads it. The
     * stage's roll, or the last one since that moved the pointer: the day
     * timer's no-op roll (`rollGardenDay`) never overwrites it.
     */
    private lastRoll?: GardenRollReport;

    // ─── walk-up verbs (doc 31 §2.3, D2) ───
    /** The yard piece the leader is standing next to, recomputed per frame. */
    private yardInteraction?: HomeInteraction;
    /** The seat of the packs' the key reaches, when nothing else does. */
    private yardSeat?: YardPiece;
    /** What the walk-up prompt is about now (`updatePrompt`), for a 3D view's outline; null for nothing drawn as one object. */
    private promptTarget: WalkPromptTarget | null = null;
    /**
     * Where the leader was before they sat down, and what they looked like.
     * Sitting is the one verb that moves the walker, so standing up has to
     * put every one of those back — including the depth, which the yard's
     * y-sorting owns while the leader is outside.
     */
    private sitting?: {
        x: number;
        y: number;
        depth: number;
        shadowDepth: number;
        visible: boolean;
        at: number;
        /** On a seat of the packs' in the yard: how high (`YardSeat.lift`). */
        lift?: number;
    };

    // ─── the editor cursor + residents (T2b) ───
    private cursorRect?: Phaser.GameObjects.Rectangle;
    /** A Free press is down on the room: its release places (see the pointer handlers). */
    private freeDragArmed = false;
    private cursorLabel?: Phaser.GameObjects.Text;
    /** Placement cells, shown only while the editor owns the room. */
    private gridLines?: Phaser.GameObjects.Graphics;
    private residentSprites = new Map<string, ResidentSprite>();
    private residentTimer?: Phaser.Time.TimerEvent;
    private residentTalkBusy = false;
    /** Withdraws this room from the home's 3D view (`Home3dOverlayService.attachScene`). */
    private detachHome3d?: () => void;
    /** Withdraws this camp from the camp's 3D view (`Camp3dWalkService.attachSource`, ticket #3303). */
    private detachCamp3d?: () => void;
    /** What this scene last attached to `Camp3dWalkService`: its shutdown leaves only its own view. */
    private camp3dSource?: PlotSceneSource;
    /**
     * Withdraws the camp under the yard from the docked editor
     * (`Home3dOverlayService.attachYardCamp`, doc 77 §2.2, A4): set while the
     * editor is open in this room scene on a camp the 3D view draws.
     */
    private detachYardCamp?: () => void;
    /** Follows the editor opening and closing, and publishes the yard's camp while it is open (`syncYardCamp`). */
    private yardCampWatcher?: EffectRef;

    // ─── friend plots (doc 22 §6.4, ticket #2018) ───
    /** The three slots of the road on screen as last read; null where none can be. */
    private plotRead: FriendPlotsRead | null = null;
    /** Bumped per read, so an older answer never overwrites a newer one. */
    private plotReadTicket = 0;
    /**
     * In a sold slot's view, its holder's card name once read, for the slot
     * it was read for: the plot scene's read stayed with that scene, and the
     * 3D view's sign names them (`home3dLot`). A signal, because the view may
     * be up before it lands; keyed on the slot view, because this scene is
     * reused for the next one.
     */
    private readonly lotHolder = signal<{ readonly lot: FriendLotView; readonly name: string | null } | null>(null);
    /**
     * The visit operation whose arrival at the deed holder's own sign has
     * been spent. NOT reset per staging: a restart onto the host's ground is
     * the arrival, and coming back out of the host's house is not another.
     */
    private plotArrivalOperation = -1;
    /**
     * The server's `viewer` block for a live host's road, once per visit:
     * the slots themselves come from `homeSnap` (the only thing a peer
     * draws), but who may buy one is still api-time's to say.
     */
    private liveViewer: { operation: number; viewer: FriendPlotsResponse['viewer'] } | null = null;
    /** Follows a live host's re-sent plots for "May decorate" while a lot view is up. */
    private plotPermissionWatcher?: EffectRef;
    /** The last live slot drawn as a lot, so a redraw reuses one room object per copy. */
    private liveLotMemo: { plot: FriendPlot; room: RoomLayout } | null = null;
    /** The live host's plots the signs were last stood up from (see `followLivePlots`). */
    private signedLivePlots: unknown = undefined;

    // ─── visiting (T2c) ───
    /** True while the visit dialog / a visit transition owns the scene. */
    private visitBusy = false;
    /** The pointing hand in a VISITED house (the editor's cursor is ours). */
    private visitCursor = { x: 1, y: 1 };
    private readonly visitedRoomId = signal(MAIN_ROOM_ID);
    /**
     * The room the walker is standing in (owner playtest 2026-11-21): the
     * one the front door or an inner door last put them in. The editor's
     * room tabs may show another while Decorate is open; when it closes,
     * the player is back in this one, where they stood (`standingCell`),
     * not teleported to whichever room the editor was left on.
     */
    private standingRoomId: string = MAIN_ROOM_ID;
    /** Where the walker stood in `standingRoomId` when the editor showed another room. */
    private standingCell?: { x: number; y: number };
    /**
     * Where the next restage puts the walker, once (`refreshRoomPhysics`):
     * the other side of an inner door, or the spot the editor took them from.
     * Absent, a restage puts them on the room's front door.
     */
    private pendingRoomSpawn?: { cell: { x: number; y: number }; face?: 'up' | 'down' };
    /** The room visit (`stagingGeneration`) a refused door press was recorded for (`noteRefusedDoorPress`). */
    private doorRefusalNoted?: number;
    /** Bumped per inner-door walk: only the latest one's reveal gives the walker back (`walkThroughInnerDoor`). */
    private innerDoorWalk = 0;
    /**
     * Where the last inner door gave the walker back: the room and the cell
     * they stood on at the moment they were unlocked (`walkThroughInnerDoor`),
     * cleared as the next walk starts and on every visit (`onInit`). A probe asserts the arrival on this
     * (`homeInteract().doorArrival`): a key still held at the unlock walks
     * them on into the room by design, so the cell they stand on a round trip
     * later says how slow the round trip was, not where the door put them.
     */
    private innerDoorArrival: { roomId: string; cell: { x: number; y: number } } | null = null;
    /** Says which room an inner door led to (`walkThroughInnerDoor`): the canvas changing says nothing to a screen reader. */
    private readonly roomAnnouncer = inject(LiveAnnouncer);

    /** Room prompts share the interior label band; yard prompts use district depth. */
    protected override promptDepth = INTERIOR_DEPTH + 20;

    constructor(protected readonly roomScene = false) {
        super(roomScene ? roomDescriptor(tentRoom()) : DEFAULT_DESCRIPTOR);
        this.promptDepth = roomScene ? INTERIOR_DEPTHS.label : DISTRICT_DEPTHS.ghostLabel;
    }

    /** The yard letterboxes like any outdoor map; a room frames itself. */
    protected override letterboxesSmallMap(): boolean {
        return !this.roomScene;
    }

    /**
     * Which camp the base is on, this visit (doc 33 §3, W5a).
     *
     * `HomeTerrainService.load()` is one RxDB read, awaited here rather than
     * taken off its signal, so a cold boot that lands straight on the plot
     * draws the right ground rather than the default one. The base class runs
     * this before it loads, zooms, plays music or draws anything.
     */
    protected override async resolveDescriptor(): Promise<DistrictDescriptor> {
        const stage = this.stagingTicket();
        if (this.roomScene) {
            this.visitedRoomId.set(MAIN_ROOM_ID);
            await this.editor.loadForView();
            try {
                // Which structure we are inside decides the room's default
                // skin (`homeStyle()`); the plot has usually read it already.
                await this.terrains.load();
            } catch {
                // An unreadable save draws the plain house's planks.
            }
            if (!this.stageOwns(stage)) throw new SceneLoadCancelled();
            const room = this.viewRoom() ?? tentRoom();
            const descriptor = roomDescriptor(room);
            this.cache.tilemap.add(descriptor.key, { data: roomMap(room) });
            return descriptor;
        }
        try {
            await this.terrains.load();
        } catch {
            // An unreadable save is a forest, not a black screen.
        }
        // The layout is chosen for the visit this stage was reset under, or
        // not at all: a visit begun during the read is the next stage's.
        if (!this.stageOwns(stage)) throw new SceneLoadCancelled();
        this.terrain = this.viewTerrain();
        return litPlotDescriptor(this.terrain);
    }

    /**
     * WHOSE camp is on screen — the twin of `viewRoom()` and `yardRoom()`,
     * for the same reason (doc 22 §6, MP-1): the painting, the house and the
     * yard must never disagree about whose base they are standing in.
     *
     * A visitor stands on the HOST's ground, clamped to this build's registry
     * like every other field of their snapshot. That is what makes visiting a
     * base mean anything now that a base is a place rather than a layout.
     *
     * In 2D-only mode (`View2dOnlyService.camp`) every camp is the one
     * default camp (`DEFAULT_TERRAIN`), ours or a host's: the saved ground is
     * not touched, only not drawn.
     */
    private viewTerrain(): TerrainDef {
        if (this.view2d.camp()) return terrainFor(DEFAULT_TERRAIN);
        return visitGround(this.visits.snapshot(), this.terrains.def());
    }

    /**
     * The structure on screen: the host's while visiting, ours at home. A
     * starter's tent is the plain tent and their house the plain house, for
     * everyone (owner 2026-12-21, `drawableHouse`).
     */
    private viewStructure(): HouseDef {
        return drawableOnCdn(this.standingStructure(), this.sheetLoader);
    }

    /**
     * The structure the plot stands, before what 2D draws for it: the host's
     * while visiting, ours at home. The camp's 3D view asks for its model,
     * which a starter line has its own of (`camp3dHouseModelIds`).
     */
    private standingStructure(): HouseDef {
        const snapshot = this.visits.snapshot();
        return snapshot
            ? houseForTier(snapshot.house, snapshot.tier)
            : this.terrains.structureFor(this.editor.tier());
    }

    /** The level of the home that stands here, the host's while visiting: what the packs' house goes by. */
    private homeLevel(): number {
        if (!packsOn()) return 0;
        return this.visits.snapshot()?.tier ?? this.editor.tier();
    }

    /**
     * The manifest-checked night sheet loaded beside the day sheet, and both
     * atlases held to the accepted grid (`confirmHouseVisual`). Null for a
     * structure with no authored sheets; `night` null when the night sheet is
     * absent, malformed or fails to load — a daytime house either way.
     */
    private async loadHouseVisual(house: HouseDef): Promise<ResolvedHouseVisual | null> {
        const night = resolveHouseVisual(house, key => this.sheetLoader.get('objects', key))?.night;
        if (night) await this.sheetLoader.ensureLoaded(this, 'objects', night, 1, 0);
        return this.loadedHouseVisual(house);
    }

    /** The authored sheets as far as the texture registry holds them right now. */
    private loadedHouseVisual(house: HouseDef): ResolvedHouseVisual | null {
        return confirmHouseVisual(resolveHouseVisual(house, key => this.sheetLoader.get('objects', key)), (key, name) => {
            const texture = this.sheetLoader.textureKey('objects', key);
            if (!this.textures.exists(texture)) return undefined;
            const atlas = this.textures.get(texture);
            if (!atlas.has(name)) return undefined;
            const frame = atlas.get(name);
            return { width: frame.width, height: frame.height };
        });
    }

    /**
     * The interior skin of the structure on screen (ticket #1583) — what a
     * room with no wallpaper or floor of its own draws. Off `viewStructure()`,
     * so a visitor stands on the host's canvas or planks, not their own.
     */
    private homeStyle(): HomeStyleDef {
        return HOME_STYLES[this.viewStructure().style];
    }

    /**
     * Walking into (or out of) a base on a DIFFERENT camp.
     *
     * A visit used to cost one dialog and a layout, because the outside was
     * the same authored west road either way (doc 22 §3.1). It is not any
     * more: the host's base stands on the host's ground, which is a different
     * map, a different painting and a different set of anchors. So the scene
     * restarts — the one thing that re-runs `resolveDescriptor`, and
     * therefore the only honest way to put somebody else's camp on screen.
     *
     * `restaging` is what stops `onShutdown` from ending the visit it was
     * started for: a restart fires SHUTDOWN, and `leftPlot()` there would
     * hand presence back to our own plot between the two halves of one move.
     *
     * Two callers ask, and `groundMove` keeps them from both acting. The
     * visit asks after its fade, and the yard watcher asks whenever the
     * snapshot or the save moves. The watcher defers to a visit in flight
     * (`visitBusy`), and nobody queues a second restart behind the first.
     * Without both rules, the watcher restarted the scene under the visit's
     * fade, or the two queued a restart each in one frame. The second stop
     * then ended the visit, and the visitor came back up on their own camp
     * (base-terrain e2e, red from #572 until this).
     *
     * True means "the ground on screen is the wrong ground, draw nothing".
     */
    private restageForTerrain(caller: 'visit' | 'watcher'): boolean {
        const move = groundMove({
            onScreen: this.terrain.id,
            wanted: this.viewTerrain().id,
            leaving: this.restaging,
            heldByVisit: caller === 'watcher' && this.visitBusy,
            retired: this.stageRetired(),
        });
        if (move === 'stay') return false;
        // Leaving already (a map preview's next stop, the road home): the
        // ground is about to go with the scene, and a restart now would undo
        // the handoff (`BaseScene.handingOff`). Draw nothing new.
        if (move === 'restart' && this.handingOff) return true;
        if (move === 'restart') {
            this.restaging = true;
            this.destroyGhosts();
            // A restart is synchronous, so the camp's 3D view cannot be
            // awaited here; it goes with the ghosts, and the shutdown it
            // fires takes the source down again (ticket #3303).
            void this.camp3dWalk.leavePlot();
            this.restartVisit({ from: this.arrivedFrom });
        }
        return true;
    }

    /** This staging's identity, taken at the start of a staging step. */
    private stagingTicket(): StagingTicket {
        return { generation: this.stagingGeneration, owner: this.stagingOwner };
    }

    /**
     * Does the staging `ticket` names still own the scene? Its scene is up,
     * not restarted, and no visit has begun or ended since it was reset.
     */
    private stageOwns(ticket: StagingTicket): boolean {
        return this.scene.isActive() &&
            ticket.generation === this.stagingGeneration &&
            ticket.owner === this.visits.operation();
    }

    /**
     * The check between two staging awaits. A stopped or restarted scene just
     * stops: its replacement owns everything. A stage whose visit owner moved
     * is cancelled through the base class's silent scene-load path, so it
     * neither reveals nor narrates a home that is no longer the one being
     * staged. The visit handler that moved it restages (`restageForTerrain`).
     */
    private stillStaging(ticket: StagingTicket): boolean {
        if (!this.scene.isActive() || ticket.generation !== this.stagingGeneration) return false;
        if (ticket.owner !== this.visits.operation()) throw new SceneLoadCancelled();
        return true;
    }

    /**
     * A stage still in flight when its visit owner moved. Nothing will finish
     * it, so even a visit on the same ground has to restage. A settled stage
     * is never retired: there is nothing left in it to finish.
     */
    private stageRetired(): boolean {
        return !this.stagingSettled && this.stagingOwner !== this.visits.operation();
    }

    private placedArt?: PlacedArtLoader;

    /** The still pictures of the pieces standing here; true when one came that was not here. */
    private async loadPlacedArt(placed: readonly PlacedItem[]): Promise<boolean> {
        if (!placed.length) return false;
        this.placedArt ??= new PlacedArtLoader(this, path => this.assetService.getAssetUrl(path));
        return this.placedArt.load(placed);
    }

    /** The furniture this map loads (`loadPlacedArt`) counts against the texture budget. */
    protected override extraTexturePrefixes(): readonly string[] {
        return ['furniture-'];
    }

    protected override onDistrictPreload(): void {
        if (!this.roomScene) this.camp3dWalk.announce();
        // icon/objects/bg/beam registries (doc 30 §3), 404-tolerant — the
        // animated plot props (A6) and the structure sheet read their
        // geometry from here. The terrain's own map and painting are NOT
        // queued: they are the base class's, and it cannot know which camp
        // this is until `resolveDescriptor` has run (`resolvesDescriptorLate`).
        this.sheetLoader.preloadManifests(this);
        // The PARTICLE registry, for the same reason and in the same breath
        // (2026-09-20, ticket #437). Only HubWorldScene and DungeonScene
        // queued it, so every particle the plot asks for resolved against
        // whatever manifest a previous scene happened to leave in the
        // service — and `resolveParticleKey` answers `null` rather than
        // throwing, so the room's ambience, the watering drops and the
        // watered bed's sparkle all rendered NOTHING, silently, depending on
        // which scene you reached the plot from. Watering that plays no
        // splash is watering that looks like a dead key.
        this.particles.preloadManifest(this);
        this.load.image('plot-sign', this.assetService.getAssetUrl(PLOT_SIGN_ART.image));
        // Sudowoodo's stall (`wares-stall.ts`): the square's two sheets, a
        // few hundred bytes each, so every staging may queue them.
        this.load.image(WARES_STALL_TEXTURES.back, this.assetService.getAssetUrl(WARES_STALL_ART.back.image));
        this.load.image(WARES_STALL_TEXTURES.counter, this.assetService.getAssetUrl(WARES_STALL_ART.counter.image));
        // The ground pickups' materials (ticket #3303, step 6): three flat
        // `item/` PNGs, keyed by texture as the dungeon floor keys them.
        for (const itemId of CAMP_PICKUP_ITEMS) {
            const texture = getItemDef(itemId)?.texture;
            if (texture && !this.textures.exists(texture)) {
                this.load.image(texture, this.assetService.getAssetUrl(`item/${texture}.png`));
            }
        }

        // The furniture's own pictures are fetched for what stands here, once
        // the save says what does (`loadPlacedArt`).
    }

    protected override resetVisitState(): void {
        this.stagingGeneration++;
        this.homeWelcome = undefined;
        // Whose home this stage is for, decided BEFORE `resolveDescriptor`
        // awaits anything: a stage must never pick up a visit begun under it.
        this.stagingOwner = this.visits.operation();
        this.stagingSettled = false;
        // A picture that did not come on the last visit is asked for again.
        this.placedArt = undefined;
        this.narration = undefined;
        this.sheetLoader.initFromCache(this);
        // Hand the queued manifest to the service (the twin of the line
        // above — `preloadManifest` only fetches it; this is what makes
        // `resolveParticleKey` able to answer). Guarded on the cache
        // actually holding it: `initFromCache` ASSIGNS whatever it finds,
        // so calling it after a 404 would replace a manifest another scene
        // loaded successfully with `undefined`.
        if (this.cache.json.get('particle_manifest')) this.particles.initFromCache(this);
        this.restaging = false;
        this.anchors = {};
        this.structure = undefined;
        this.structureSprite = undefined;
        // The door and flicker belong to this staging; the last one's swing
        // (if any) settles here, and its scene listeners go with it.
        this.houseVisuals?.dispose();
        this.houseVisuals = new HouseVisualController({
            now: () => this.time.now,
            reducedMotion: prefersReducedMotion,
        });
        this.campProps = undefined;
        this.campWater = undefined;
        this.interiorOpen = false;
        this.visitBusy = false;
        this.visitCursor = { x: 1, y: 1 };
        this.sitting = undefined;
        this.yardInteraction = this.yardSeat = undefined;
        this.yardSet = undefined;
        // The garden's pointer belongs to whoever's plot this is: arriving at
        // a visited home must not draw THEIR flowers against OUR day (MP-1 —
        // a guest sees stages, and the stages they see are the owner's).
        this.gardenDay = undefined;
        this.lastRoll = undefined;
        this.wateringBusy = false;
        this.digging = undefined;
        this.digMarker = undefined;
        // The last staging's effects end here: a fresh log, and ids keep
        // rising across logs, so a stale timer's end finds nothing to end.
        this.walkEffectLog = undefined;
        this.plotRead = null;
        this.plotReadTicket++;
        // The stall went with the last staging's display list too.
        this.waresStall = undefined;
        // The last staging's sprites went with its display list.
        this.pickupSprites = new Map();
        this.pickupBusy = false;
    }

    /**
     * The camp's three walk-up points, off its own "Stations" layer.
     *
     * `house` becomes `door` — the name is PMDO-ish on the map (it is where
     * the structure stands) and a verb in here (it is what you press E on) —
     * and `pond` is only mounted on a camp the registry says has water, so a
     * stray point on a re-cut map cannot put Whiscash in a snowfield.
     *
     * `spawn` and the exit rect are the base class's: every outdoor map has
     * those. A missing anchor is said out loud: unlike the square, a painted
     * camp ships its points, so an absent one is a converter regression.
     */
    protected override onMapRead(map: DistrictMapData): void {
        if (this.roomScene) return;
        // A fresh map stands its own walls first (`standCampWalls`).
        this.standingWalls = undefined;
        this.anchors = {};
        for (const station of map.stations) {
            const point = { x: station.x, y: station.y };
            if (station.name === 'house') this.anchors.door = point;
            else if (station.name === 'sign') this.anchors.sign = point;
            else if (station.name === 'pond' && this.terrain.water) this.anchors.pond = point;
        }
        // Sudowoodo's stall, on the owner's own base only: a visit is a
        // look at someone else's camp, and Change of Ground there would move
        // the visitor's base, not the one on screen.
        const wares = this.visits.visit() ? null : waresStallFor(this.terrain.id);
        if (wares) this.anchors.wares = { ...wares };
        for (const required of ['door', 'sign'] as const) {
            if (this.anchors[required]) continue;
            console.warn(
                `[Plot] ${this.terrain.id}: ${this.terrain.descriptor.mapJson} has no ` +
                    `'${required === 'door' ? 'house' : required}' point — the base has no ` +
                    `${required}. Re-author it and re-run emit:map-obstacles.`,
            );
        }
        // The yard follows the door, and the door is on the map.
        this.yardOrigin = yardOrigin(this.doorPoint(), this.editor.tier(), this.yardSize());
    }

    /** Where the structure stands. The map's `house` point, or the spawn. */
    private doorPoint(): MapPoint {
        return this.anchors.door ?? this.spawnPoint;
    }

    /**
     * The third term is the placement editor (doc 22 §5.5): while it is open
     * the walker is frozen without a CDK dialog needing to exist.
     */
    protected override playerAnimations(leader?: PmdRosterEntry): readonly string[] {
        return animationsForMoves(leader?.moves, HUB_PLAYER_ANIMATIONS);
    }

    protected override isUiCaptured(): boolean {
        // A Decorate swap's held 3D picture ignores input (`View3dHandoverService`),
        // and so does the walk while the 3D camp's buttons hold focus (F6 / R↑).
        return super.isUiCaptured() || this.editor.open() || this.handover.holding() || this.camp3dWalk.hudFocus();
    }

    /**
     * …and the editor vetoes the town menu for the same reason: it owns the
     * keyboard and the pad while it is up (doc 22 §5.5), so a second menu
     * over it would answer the same arrows.
     */
    protected override hubMenuAllowed(): boolean {
        return super.hubMenuAllowed() && !this.editor.open() && !this.handover.holding() && !this.camp3dWalk.hudFocus();
    }

    /**
     * No click to walk on the plot (`DistrictScene.clickWalkEnabled`): its
     * canvas presses are the home editor's cells and a seated leader's
     * stand-up, and its walk-ups are its own anchors (`openAnchor`), not the
     * base class's prompt targets.
     */
    protected override clickWalkEnabled(): boolean {
        return false;
    }

    protected override async onDistrictCreate(): Promise<void> {
        const stage = this.stagingTicket();
        if (!this.stillStaging(stage)) return;
        if (this.roomScene) {
            this.cameras.main.setBackgroundColor('#0a0c14');
            await this.mountRoom();
            return;
        }
        // A return is a fresh outdoor visit; sample the local clock now.
        this.resumeOutdoorLighting();
        // The house's saved layout, loaded whether or not anyone decorates:
        // one loader for the picture and the editor (doc 22 §5.4). FIRST
        // now, because the tier it reads decides how big the yard is and
        // therefore where its grid sits on the camp.
        await this.editor.loadForView();
        if (!this.stillStaging(stage)) return;
        this.refreshYardGeometry();

        if (this.arrivedFrom === 'room' && this.returnSpot) {
            // Back from the yard's Decorate (`decorate-return.ts`): where the
            // player stood, facing as they were, and the 3D camera's framing
            // for the camp's view to mount on. They never walked through the
            // door, so the house stays shut.
            const spot = this.returnSpot;
            this.friendPlots.lot.set(null);
            this.placeLeader(spot.x, spot.y);
            this.player.face(spot.facing, spot.heading);
            this.camp3dWalk.resumeFraming(spot.camera);
            // The editor was left on the Yard; the house's own room is what
            // the next walk in through the door shows (the room did this
            // itself while the player stayed inside, `updateRoomWalker`).
            if (this.editor.room()?.id === EXTERIOR_ID && !this.editor.open()) this.editor.selectRoom(0);
        } else if (this.arrivedFrom === 'room') {
            // Out of a slot's view, the walker is back at the road sign, whose
            // menu it was entered from (`openPlotList`).
            const lot = this.friendPlots.lot();
            this.friendPlots.lot.set(null);
            const back = lot ? this.anchors.sign : undefined;
            const door = this.doorPoint();
            if (back) this.placeLeader(back.x, back.y + CELL_PX);
            else this.placeLeader(door.x, door.y + CELL_PX);
            this.player.face('down');
            // Just walked out of the house: it is revealed with its door still
            // open, and shuts once the fade-in is over (`onDistrictReady`). Out
            // of a slot's view the player stands at the road sign, so the
            // house never opened and stays shut.
            if (!lot) this.houseVisuals?.stage('open');
        }
        this.createSignpost();
        // Deliberately NOT awaited: a camp is a camp without a shopkeeper's
        // sprite on it, and his atlas is a CDN fetch that must not hold the
        // fade-in. The stall's sheets and its collider are up at once.
        void this.createWaresStall(stage);
        this.arriveAtPlotSign();
        // Back from a Friend Area (doc 65): the road there starts at the sign.
        if (this.arrivedFrom === 'camp' && this.anchors.sign && !this.visits.visit()) {
            this.placeLeader(this.anchors.sign.x, this.anchors.sign.y + CELL_PX);
            this.player.face('down');
        }
        // The house's foot box and the yard's solid pieces stand NOW, with
        // the walker placed, not first in the yard watcher (`watchYard`).
        // The walker takes input from here on, and the watcher is an Angular
        // effect: its first run waits for an app tick after
        // `onDistrictReady`'s CDN fetches, which on a slow page was seconds.
        // A walker that leaned on the house in that gap walked through it to
        // the trees behind (walker-wall-clearance, the forest's y 88). The
        // watcher's runs rebuild the same boxes, and draw the dressing again
        // once its shadow art is in.
        this.refreshPropColliders();
        await this.createStructure(stage);
    }

    /**
     * Back from the room, the house was staged with its door open
     * (`onDistrictCreate`). Once the base class's fade-in has revealed it, lit
     * as the clock says now, the door shuts: open, ajar, closed. Cosmetic, so
     * the walker is not held for it; a stage that has moved on plays nothing.
     * Every other arrival is closed from the first frame and registers nothing.
     */
    private shutDoorAfterReveal(stage: StagingTicket): void {
        if (this.roomScene || this.arrivedFrom !== 'room' || this.returnSpot) return;
        const visuals = this.houseVisuals;
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () => {
            if (!this.stageOwns(stage) || this.houseVisuals !== visuals) return;
            void visuals?.play('closed');
        });
    }

    /**
     * The first arrival's two scenes, in order: the family's thank-you while
     * it is owed, then the Partner's welcome. The welcome waits for a
     * thank-you that did not finish, so the next arrival plays them in the
     * same order again. After both, the free Change of Ground a save on an
     * old ground is owed (`maybeOfferNewGround`), and last the planting
     * guide for a save that has a watering can and has never seen it
     * (`maybeShowPlantingGuide`, #4607).
     */
    private async playHomeStory(stage: StagingTicket): Promise<void> {
        try {
            if (!(await this.maybeThankForRescue(stage))) return;
        } catch (error) {
            if (!(error instanceof SceneLoadCancelled)) this.crashReports.reportRejection('PlotScene.rescueThanks')(error);
            return;
        }
        await this.maybeWelcomeHome(stage).catch(error => {
            if (error instanceof SceneLoadCancelled) return;
            this.crashReports.reportRejection('PlotScene.homeArrival')(error);
        });
        await this.maybeOfferNewGround(stage).catch(this.crashReports.reportRejection('PlotScene.offerNewGround'));
        await this.maybeShowPlantingGuide(stage).catch(this.crashReports.reportRejection('PlotScene.plantingGuide'));
    }

    /**
     * The planting guide on arriving home (#4607): `PlantingGuideService`
     * decides whether it is owed (a can in the bag, never seen on this
     * save). Only on the owner's own plot, never a visitor's, a room's or a
     * preview's, and only while this stage still owns the plot. It is a
     * dialog, not a scene on the camp, so a 3D view up does not hold it. The
     * Kecleon shop asks the same question right after a can is bought.
     */
    private async maybeShowPlantingGuide(stage: StagingTicket): Promise<void> {
        if (!this.stageOwns(stage) || this.roomScene || this.visits.readOnly() || this.mapPreview.active()) return;
        await this.plantingGuide.maybeShow();
    }

    /**
     * A save that still stands on a ground no longer offered — a friend area,
     * from before only the seven camps were (owner 2026-11-05) — arrives on
     * the camp nearest it (`HomeTerrainService.stale`). Here, on the owner's
     * own plot and after the arrival scenes, it is offered ONE free Change
     * of Ground. Picking moves the base, and the yard watcher restages the
     * plot on the new camp; leaving the picker writes the camp it is
     * standing on. Either way the old ground is gone from the save, so the
     * offer is never made twice. The yard layout is not touched by either
     * (`HomeTerrainService.choose`).
     */
    private async maybeOfferNewGround(stage: StagingTicket): Promise<void> {
        if (this.groundOffer) return;
        const attempt = {};
        this.groundOffer = attempt;
        try {
            // No picker in 2D-only mode (`View2dOnlyService.camp`): the camp is not customizable there.
            const owned = () => this.groundOffer === attempt && this.stageOwns(stage) && !this.roomScene &&
                !this.visits.readOnly() && !this.mapPreview.active() && !this.roomIn3d() && !this.view2d.camp();
            if (!owned() || !this.terrains.stale()) return;
            const data: TerrainPickerData = { moved: true };
            const ref = this.dialogService.open<TerrainPickerDialogComponent, TerrainPickerData, BaseTerrainId | undefined>(
                TerrainPickerDialogComponent,
                { data, backdropClass: 'cdk-overlay-transparent-backdrop' },
            );
            await firstValueFrom(ref.closed, { defaultValue: undefined });
            // The offer was made, so it is spent whether or not this stage
            // still owns the plot: a no-op once a pick has landed.
            if (this.terrains.stale()) await this.terrains.settleStale();
        } finally {
            if (this.groundOffer === attempt) this.groundOffer = undefined;
        }
    }

    /**
     * Is a ROOM's 3D view up — the home overlay or the room walk? Either
     * refuses the arrival stories, which are staged on the camp and would
     * play behind it. The camp's own 3D view (`Camp3dWalkService`) is not
     * asked, on purpose (ticket #3303, B3D-12): it draws the story's cast
     * from the plot's frame and frames what the director's camera frames.
     */
    private roomIn3d(): boolean {
        return this.home3d.isOpen() || this.home3dWalk.isOpen();
    }

    /** Where the Partner stands for both arrival scenes: one cell below the hero. */
    private partnerMark(): MapPoint {
        return { x: this.player.sprite.x, y: this.player.sprite.y + CELL_PX };
    }

    /**
     * The tutorial rescue's thank-you (`tutorial-thanks-cutscene.ts`, owner
     * playtest 2026-10-17): the square used to play it in the plaza, and now
     * only sends the rescuers home, where the parent and child are waiting.
     * Owed from the moment the child is found until `act1.tutorial` is
     * recorded, which happens only once the family has walked off — so an
     * interrupted one plays again on the next arrival, and the reward's own
     * receipts (`TutorialRewardService`) keep the replay from paying twice.
     *
     * Resolves true when nothing is owed (any more), false while it still is.
     */
    private async maybeThankForRescue(stage: StagingTicket): Promise<boolean> {
        if (this.rescueThanks) return false;
        const attempt = {};
        this.rescueThanks = attempt;
        try {
            const generation = this.interactionDb.saveGeneration, account = this.interactionAuth.accountVersion;
            const signedIn = this.interactionAuth.isSignedIn();
            const owned = () => this.rescueThanks === attempt && this.stageOwns(stage) && !this.roomScene &&
                !this.visits.readOnly() && !this.roomIn3d() &&
                generation === this.interactionDb.saveGeneration && account === this.interactionAuth.accountVersion &&
                signedIn === this.interactionAuth.isSignedIn();
            if (!owned()) return false;
            const found = await this.save.getStoryFlag('tutorial-child-found');
            if (!owned()) return false;
            if (!found) return true;
            const settled = await this.storyState.hasBeat(TUTORIAL_BEAT);
            if (!owned()) return false;
            if (settled) return true;
            const script = await this.buildStoryScript();
            if (!script || !owned()) return false;
            const { parent, child } = tutorialCast();
            const playerSprite = this.player.sprite;
            const completed = await this.runStoryScene(
                script,
                [parent.dexNo, child.dexNo, script.cast.partner.dexNo],
                async () => {
                    if (!owned()) return false;
                    const cast = this.sceneStage!;
                    const director = this.sceneDirector!;
                    const ownsStage = () => owned() && this.sceneStage === cast &&
                        this.sceneDirector === director && this.player.sprite === playerSprite;
                    const road = this.exitRects.get('hub');
                    const finished = await playTutorialThanks({
                        script,
                        staging: {
                            stage: cast, director, playerSprite,
                            partnerMark: this.partnerMark(),
                            road: road
                                ? { x: road.x + road.w / 2, y: road.y + road.h / 2 }
                                : { x: playerSprite.x + 2 * CELL_PX, y: playerSprite.y },
                        },
                        say: lines => this.sayStory(lines),
                        hold: work => this.storySay.hold(work),
                        speaker: species => ({
                            species, dexNo: parent.dexNo, name: this.storyState.speciesName(species),
                        }),
                        itemName: itemId => this.itemText(itemId),
                        reducedMotion: this.ambienceSettings.reduceMotion(),
                        chime: last => {
                            const sound = last ? REWARD_SCENE_SOUNDS.jingle : REWARD_SCENE_SOUNDS.ding;
                            void this.battleSfx.playAsset(sound.key, sound.path, { volume: sound.volume });
                        },
                        pay: async () => {
                            const crossed = await this.tutorialReward.pay(ownsStage);
                            if (!crossed || !ownsStage()) return null;
                            return crossed.flatMap(tier => [
                                { text: script.t(TUTORIAL_LINES.rank.up, { rank: tier.name }) },
                                {
                                    text: script.t(TUTORIAL_LINES.rank.reward, {
                                        money: String(tier.rewardMoney), slots: String(tier.bagSlots),
                                    }),
                                    badge: rankBadgeView(tier.tier),
                                },
                            ]);
                        },
                    }, ownsStage);
                    // Reduced motion can finish within the same microtask as
                    // the last confirm. Close our box before recording the beat.
                    if (finished && ownsStage()) this.storySay.close();
                    return finished && ownsStage();
                },
                tutorialThanksAnimations(script),
            );
            if (completed !== true || !owned()) return false;
            const recorded = await this.interactionDb.withSaveMutation(generation, owned, async active => {
                await this.storyState.markBeat(TUTORIAL_BEAT, active);
                return active();
            });
            return recorded === true && owned();
        } finally {
            if (this.rescueThanks === attempt) this.rescueThanks = undefined;
        }
    }

    /** The grant gate also supports saves made before the tutorial handoff existed. */
    private async maybeWelcomeHome(stage: StagingTicket): Promise<void> {
        if (this.homeWelcome) return;
        const attempt = {};
        this.homeWelcome = attempt;
        try {
            const generation = this.interactionDb.saveGeneration, account = this.interactionAuth.accountVersion;
            const signedIn = this.interactionAuth.isSignedIn();
            const owned = () => this.homeWelcome === attempt && this.stageOwns(stage) && !this.roomScene && !this.visits.readOnly() &&
                !this.roomIn3d() &&
                generation === this.interactionDb.saveGeneration && account === this.interactionAuth.accountVersion &&
                signedIn === this.interactionAuth.isSignedIn();
            if (!owned()) return;
            const pendingSkip = await this.save.getStoryFlag('tutorial-skip-home-pending');
            if (!owned()) return;
            if (pendingSkip && ((await this.save.getHome()).tier === undefined || !owned())) return;
            const welcomed = await this.storyState.hasBeat(HOME_ARRIVAL_BEAT);
            if (!owned() || (welcomed && !pendingSkip)) return;
            if (!(await this.storyState.hasBeat('square.plot')) || !owned()) return;
            if (pendingSkip && (!(await this.storyState.hasBeat('act1.tutorial')) || !owned())) return;
            const script = await this.buildStoryScript('original');
            if (!script || !owned()) return;
            // The skip core has already granted the actual plot; do not replay healing writes.
            if (!pendingSkip) await this.homeDeeds.healGrantedPlot();
            if (!owned()) return;
            const road = this.exitRects.get('hub');
            if (!road) return;
            const eastRoad = { x: road.x - CELL_PX, y: road.y + road.h / 2 };
            await this.runStoryScene(
                script,
                [script.cast.hero.dexNo, script.cast.partner.dexNo],
                async () => {
                    if (!owned()) return;
                    await playHomeArrival({
                        stage: this.sceneStage!, director: this.sceneDirector!, script,
                        partnerStart: this.partnerMark(), eastRoad,
                        say: lines => {
                            if (!owned()) throw new SceneLoadCancelled();
                            return this.sayStory(lines);
                        },
                    });
                    if (!owned()) return;
                    if (!welcomed) await this.storyState.markBeat(HOME_ARRIVAL_BEAT, owned);
                    if (!owned() || !pendingSkip) return;
                    // Successful real presentation is the only consumer. Check again at
                    // both queue boundaries, so replacement cannot inherit this clear.
                    await this.interactionDb.withSaveMutation(generation, owned, active =>
                        this.save.mutateProfile(profile => active() ? {
                            patch: { storyFlags: { ...profile.storyFlags, 'tutorial-skip-home-pending': false } }, result: true,
                        } : { patch: {}, result: false }));
                },
                homeArrivalAnimations(script),
            );
        } finally {
            if (this.homeWelcome === attempt) this.homeWelcome = undefined;
        }
    }

    protected override async onDistrictReady(): Promise<void> {
        const stage = this.stagingTicket();
        if (!this.stillStaging(stage)) return;
        // The yard is the same layout drawn on the ground you are standing on
        // (doc 31 §2.3). Nothing gates it on the house being open: the yard IS
        // the outside. It stages here rather than in `onDistrictCreate` so the
        // walker, the prompt and the exits are already live — the yard's own
        // y-sorting (`updateYardWalkerDepth`) needs the leader to exist.
        await this.loadShadowArt();
        if (!this.stillStaging(stage)) return;
        await this.loadSparkleArt();
        if (!this.stillStaging(stage)) return;
        // The base class reveals the map AFTER this ready hook returns.
        this.shutDoorAfterReveal(stage);
        // Start the welcome only once the player's first view has faded in.
        // Tracked, as the square's story scenes are (`HubWorldScene.runStoryScene`),
        // so a shared e2e page's reset settles the thanks and the welcome
        // rather than spending its dialog-drain budget on a scene it cannot see.
        if (!this.roomScene && !this.visits.readOnly() && !this.mapPreview.active()) {
            this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () => {
                if (!this.stageOwns(stage)) return;
                void this.trackDebugLifecycle(this.playHomeStory(stage), false, 'home story');
            });
        }
        // The day roll BEFORE the first draw (doc 31 §2.1): walking onto the
        // plot is how a night passes for a garden, and a yard drawn first and
        // rolled second would show yesterday for a frame. Seeded on the plot
        // and the day, so arriving twice is arriving once.
        if (!this.mapPreview.active()) await this.rollGardenDay(report => void this.narrateRoll(report), stage);
        // Three awaits back — two CDN fetches and a save read — and any of
        // them is long enough to leave the plot (or begin a visit) in.
        // Everything below builds scene-owned state (a timer, a watcher, the
        // yard's sprites).
        if (!this.stillStaging(stage)) return;
        // Phaser owns this timer and destroys it on scene shutdown. Watering
        // also resolves the day immediately, so a press at midnight is safe.
        this.time.addEvent({
            delay: BALANCE.gardenDayCheckMs,
            loop: true,
            callback: () => {
                if (!this.editor.open() && !this.wateringBusy && !this.visitBusy && !this.mapPreview.active()) {
                    void this.rollGardenDay(report => void this.narrateRoll(report))
                        .catch(error => console.warn('[Garden] daily roll failed', error));
                }
            },
        });
        // The camp's own beds become the owner's BEFORE the first draw, or
        // the yard would paint without them and repaint a frame later.
        if (!this.roomScene) {
            // Never in 2D-only mode: the camp on screen is not the saved one,
            // and nothing may be written for it (owner 2026-12-21).
            if (!this.mapPreview.active() && !this.view2d.camp()) await this.seedCampFlowers();
            if (!this.stillStaging(stage)) return;
            await this.refreshYard(stage);
            if (!this.stillStaging(stage)) return;
            this.watchYard();
            this.watchYardPieces();
            // The yard's Decorate, now that the walker is the player's.
            this.watchYardDoor();
            // The camp's 3D view (ticket #3303): on a pilot camp only, and
            // only now that the walker, the yard and the sign are standing.
            this.attachCamp3d();
            // The camp's scenery and its water last and un-awaited: the painting
            // already has frame 0 of both composited (the Landing's rule, H3), so
            // holding the fade-in on two CDN fetches trades a visible delay for a
            // ripple and a flower.
            void this.createCampScenery().catch(this.crashReports.reportRejection('PlotScene.createCampScenery'));
            // The friend plots are a network read: the signs stand up when it
            // answers, and the fade-in never waits on it.
            void this.loadFriendPlots(stage).catch(this.crashReports.reportRejection('PlotScene.loadFriendPlots'));
            // The Escape menu's Friends list begins a visit here, in place,
            // as the road sign does (`HomeVisitRequestService`).
            this.releaseVisitDoor?.();
            this.releaseVisitDoor = this.visitRequests.setDoor(target => this.visitFromMenu(target));
            // A camp we arrived on by restarting the scene (a visit begun, or a
            // visit ended) owes the player the line that says where they are.
            // Then a visit picked from the menu away from home, which walked
            // the player here to begin it.
            void this.saySettledLine(stage)
                .then(() => this.beginOwedVisit(stage))
                .catch(this.crashReports.reportRejection('PlotScene.beginOwedVisit'));
        }

        // HubWorldPlayer owns movement. The placement overlay owns its
        // cursor; these listeners handle only the remappable home verbs.
        //
        // The editor key/button is NOT here. `HomeEditorComponent` owns it
        // for both worlds: this scene used to poll pad button 3 for "toggle
        // the editor" while the overlay treated the same button as "open /
        // next pane", so the two handlers raced on every press (doc 22 §5.5
        // already said the Phaser side must not poll while the editor owns
        // input — this is that line being true).
        this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
            // A focused control keeps the keys it acts on (`domOwnsKey`): a
            // text field every key, a button Enter and Space. Never every key
            // on a button: Decorate clicked with the mouse keeps focus, and
            // Done gives it back to that button, so E at the door did
            // nothing until a reload (in-game report 2026-12-19).
            if (domOwnsKey(event)) return;
            // Sitting is held by nothing but the absence of input: ANY key
            // stands the leader up, including the ones that mean something
            // else, and that press does nothing besides (doc 31 §2.3).
            const action = this.bindings.actionFor(event, PLOT_ACTIONS);
            if (this.standUpOnInput()) {
                if (action === INPUT_ACTIONS.HOME_INTERACT) this.noteRefusedDoorPress('sitting');
                return;
            }
            switch (action) {
                case INPUT_ACTIONS.HOME_INTERACT:
                    this.interact();
                    break;
                case INPUT_ACTIONS.HOME_VIEW_3D:
                    if (!event.repeat) this.try3dView();
                    break;
                case INPUT_ACTIONS.HOME_RESIDENTS:
                    this.openResidents();
                    break;
            }
        });
        let prevPadView = false;
        let prevPadInteract = false;
        const updatePadInteract = () => {
            // The overlay owns the pad while the editor is open
            if (this.editor.open()) {
                prevPadView = this.bindings.buttonsFor(INPUT_ACTIONS.HOME_VIEW_3D)
                    .some(button => padButtonPressed(activeGamepad(), button));
                prevPadInteract = false;
                return;
            }
            const pad = activeGamepad();
            const viewPressed = this.bindings.buttonsFor(INPUT_ACTIONS.HOME_VIEW_3D)
                .some(button => padButtonPressed(pad, button));
            if (viewPressed && !prevPadView) this.try3dView();
            prevPadView = viewPressed;
            // Any face/d-pad press stands a seated leader up, the same way
            // any key does — a pad player must not be stuck in a chair. So
            // does the stick, past its deadzone: the touch deck's only way
            // to walk is its stick, and a phone player sat down by a 3D tap
            // on a chair, then put into 2D, pushed it and stayed seated
            // (Discord pass 2026-12-06, "switching to 2D traps you").
            const pressed = this.bindings
                .buttonsFor(INPUT_ACTIONS.HOME_INTERACT)
                .some(button => padButtonPressed(pad, button));
            if (this.sitting && padStandsUp(pad)) {
                if (this.standUpOnInput()) {
                    if (pressed && !prevPadInteract) this.noteRefusedDoorPress('sitting');
                    prevPadInteract = true;
                    return;
                }
            }
            if (pressed && !prevPadInteract) this.interact();
            prevPadInteract = pressed;
        };
        this.onFrame('update', updatePadInteract);
        // Touch and mouse: a tap on a cell inside the house aims the cursor
        // there — every drag has a tap equivalent (WCAG 2.5.7) — and with a
        // piece in hand it PUTS IT DOWN, on the first click.
        //
        // It used to only ever move the cursor, which is the playtest's
        // "it just dead clicks a lot" (2026-09-15): with a chair in hand the
        // click looked like a placement, did not place, and said nothing.
        // The verdict comes back through `placeAt`, which announces its own
        // refusals, so the one thing that can no longer happen is silence.
        // The editor's cells are tapped on the canvas: the touch stick leaves them be
        this.holdCanvasTouches(() => this.houseOpen && this.editor.open());
        this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
            if (!this.houseOpen || !this.editor.open() || this.visits.readOnly()) return;
            this.editor.previewAt(this.editorPoint(pointer));
        });
        // Free placement (doc 73 §6): the piece follows a held pointer and
        // goes down where it is let go, so a finger can drag it as well as
        // tap. The press arms the drag and the release places, through the
        // same `placeAt` as a Snap tap; a press and release on one spot is
        // still a tap, and the arrows and the action bar still reach every
        // point a drag does (WCAG 2.5.7).
        this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
            if (!this.freeDragArmed) return;
            this.freeDragArmed = false;
            if (!this.houseOpen || !this.editor.open() || !this.editor.fineSteps()) return;
            void this.editor.placeAt(this.editorPoint(pointer)).catch(this.crashReports.reportRejection('PlotScene.placeAt'));
        });
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => this.onRoomPointerDown(pointer));
        // The camp's 3D camera turns the walker's keys and stick (doc 77
        // §6, W1). In PRE-update, so the walker's own update reads it the
        // same frame; 0 whenever the camp's view is down.
        this.onFrame('preupdate', () => this.syncWalkerInputYaw());
        const updateRoomWalker = () => this.updateRoomWalker();
        const updateCursorVisual = () => this.updateCursorVisual();
        this.onFrame('update', updateRoomWalker);
        this.onFrame('update', updateCursorVisual);
        // Y-sort the walker against the yard. The prompt, the postupdate glue
        // that keeps it on the sprite, and the presence tick are the base
        // class's — there is exactly one of each pipeline on this map.
        const updateYardWalkerDepth = () => this.updateYardWalkerDepth();
        this.onFrame('update', updateYardWalkerDepth);
        // A live visit ends when its host does (doc 22 §6.1)
        const watchVisitHost = () => this.watchVisitHost();
        this.onFrame('update', watchVisitHost);
        // The flower beds' sway, read off the scene clock (Reduce Motion: at rest).
        this.onFrame('update', (time: number) => this.flowerSway.update(time));
        // The authored house's door and night flicker (the camp's structure,
        // or the yard pane's facade), before the lighting's postupdate.
        this.houseVisuals?.listen(this.events);
        this.stagingSettled = true;
        this.decorateIfWalkedIn();
    }

    /**
     * Walked in by the yard's Decorate (`decorateFromYard`): open on the
     * Yard, the press the player would otherwise make again on arriving.
     * Once per walk in, and only through a door that opens (a frozen lot or
     * a tent never armed it, but a door can change on the way).
     */
    private decorateIfWalkedIn(): void {
        if (!this.roomScene || !this.decorateOnArrival) return;
        this.decorateOnArrival = false;
        if (!this.editor.insideHouse()) {
            this.endWalkForEditor();
            this.walkBackToYard();
            return;
        }
        const opening = this.editor.openOnYard();
        // The arrival's curtain lifts onto the docked editor's first 3D
        // frame, the Yard over its camp, never onto the 2D yard pane while
        // that view builds (owner playtest 2026-11-29). In 2D, or with no 3D
        // surface coming, it lifts once the editor has opened.
        this.hold3dReveal(
            opening.then(opened => (opened ? this.handover.whenIncomingDrawn() : undefined), () => undefined),
            HOME_3D_WALK.campDoorHoldMs,
        );
        void opening.then(opened => {
            // The player never asked to be in the house: an editor that did
            // not open (a save in flight, a door shut on the way) walks them
            // straight back out, and one that did, once it closes. Walk mode
            // comes back only for a player who stays in the house.
            if (!opened) {
                this.endWalkForEditor();
                this.walkBackToYard();
            } else {
                this.editor.whenClosed(() => {
                    if (this.decorateBack) this.walkBackToYard();
                    else this.endWalkForEditor();
                }, this);
            }
        }).catch(this.crashReports.reportRejection('PlotScene.openOnYard'));
    }

    /** The yard's Decorate is done with the room: its walk mode may come up again (`holdForEditor`). */
    private endWalkForEditor(): void {
        this.releaseWalkForEditor?.();
        this.releaseWalkForEditor = undefined;
    }

    /**
     * The yard's Decorate is over (owner playtest 2026-11-21: "when i leave
     * the 3d editor when outside, it puts me back in my house even though i
     * was never in there decorating"): out to the camp, onto the spot it was
     * pressed on, facing as they were, in the view they were in
     * (`decorate-return.ts`). Called inside the editor's close, before its
     * views come down, so the curtain is down before the room could show:
     * 2D or 3D, the house's inside is never on screen. Once per walk in.
     */
    private walkBackToYard(): void {
        const back = this.decorateBack;
        this.decorateBack = null;
        if (!back || !this.roomScene || !this.scene.isActive() || this.departing || !this.interiorOpen) return;
        void this.leaveInterior({ back }).catch(this.crashReports.reportRejection('PlotScene.walkBackToYard'));
    }

    protected override onInit(data?: object): void {
        super.onInit(data);
        const walkIn = this.roomScene ? readDecorateWalkIn(data) : { onYard: false, back: null };
        this.decorateOnArrival = walkIn.onYard;
        this.decorateBack = walkIn.back;
        const arrival = data as { from?: unknown; back?: unknown } | undefined;
        this.returnSpot = !this.roomScene && arrival?.from === 'room' ? parseYardSpot(arrival.back) : null;
        this.returnSpotUnchecked = this.returnSpot !== null;
        // The scene is reused across visits: an arrival is this visit's.
        this.innerDoorArrival = null;
    }

    // ─── the Decorate entry (decorate-entry.ts) ───

    /**
     * The door this room publishes: my own house (a tent's is blocked), my
     * own deed's lot (frozen without "May decorate"), or none — a visit, a
     * show home, another player's lot. `edit` is a lot's gate just re-read
     * from a live host (`watchPlotPermission`); otherwise the one the view
     * was entered with.
     */
    private roomDoor(edit?: PlotEditTarget | null): HouseDoor | null {
        if (!this.interiorOpen) return null;
        const lot = this.lotView();
        return houseDoor({
            place: 'room',
            visiting: this.visits.readOnly(),
            lot: lot ? { edit: edit !== undefined ? edit : lot.edit } : null,
            hasRooms: !!this.viewRoom(),
            preview: this.mapPreview.active(),
        });
    }

    /**
     * Keep the yard's Decorate door in step with the visit (somebody else's
     * camp has none) and the tier (a tent's is blocked), for as long as the
     * camp is up.
     */
    private watchYardDoor(): void {
        this.yardDoorWatcher?.destroy();
        this.yardDoorWatcher = this.sceneEffect(() => {
            this.visits.readOnly();
            this.editor.rooms();
            this.mapPreview.active();
            untracked(() => this.publishYardDoor());
        });
    }

    /**
     * The yard's door, unless this camp is on its way into the house: a room
     * the walk-in already reached owns the door then, and a re-publish from
     * here (an editor load changes `rooms`) would shut it under the player.
     */
    private publishYardDoor(): void {
        if (this.roomScene || this.departing || !this.scene.isActive()) return;
        const door = houseDoor({
            place: 'yard',
            visiting: this.visits.readOnly(),
            lot: null,
            hasRooms: this.editor.rooms().length > 0,
            preview: this.mapPreview.active(),
        });
        this.editor.setHouseDoor(door, this, () => void this.decorateFromYard().catch(this.crashReports.reportRejection('PlotScene.decorateFromYard')));
    }

    /**
     * The yard's Decorate, pressed: through the house's door, as the walk-up
     * would, and the room opens the editor on the Yard (`decorateOnArrival`).
     * The editor has always decorated the yard from inside the house (doc 77
     * §2.1); this only stops the player having to find the door first.
     * Nothing happens while the walker is not the player's (a line, a
     * dialog, a visit in flight), as with the walk-up.
     */
    private async decorateFromYard(): Promise<void> {
        if (this.roomScene || this.dialogBusy || this.departing || this.visitBusy || this.isUiCaptured()) return;
        if (!this.player?.sprite || this.player.inputLocked) return;
        this.friendPlots.lot.set(null);
        if (this.livesInPacks() && yardPiecesOn() && this.camp3dWalk.stage()) await this.enterPackHome('yard');
        else await this.decorateGarden();
    }

    /** The old editor, on the Yard: where its beds and the pieces from before the packs are moved. */
    private async decorateGarden(): Promise<void> {
        if (!this.player?.sprite) return;
        // Where the player is, so the editor's close puts them back here.
        const sprite = this.player.sprite;
        const back: YardSpot = {
            x: sprite.x,
            y: sprite.y,
            facing: this.player.direction,
            heading: this.player.heading,
            camera: this.camp3dWalk.framing(),
        };
        await this.enterInterior({ decorate: back });
        // Called off and still here: the yard's door stands again.
        if (this.scene.isActive() && !this.departing) this.publishYardDoor();
    }

    // ─── click to walk in the 3D views (walk-3d-click.ts, owner 2026-11-21) ───

    /**
     * A tap or a click on the camp's 3D canvas (doc 77 §6, W2): the 3D view
     * hides this scene's canvas, so its pointerdown above never fires, and
     * the view hands its taps here instead (`PlotSceneSource.tap`). A seated
     * leader stands up, and that press does nothing else, as with a key.
     * Otherwise the leader walks to what it landed on (owner 2026-11-21:
     * "Using left/right mouse click in 3D mode should also move my character
     * in 3D space"): a yard piece, then uses it as `[E]` would; a walk-up the
     * camp offers there (the door, a sign, a pickup, a road), then uses it;
     * or the ground. 2D keeps no click walk on the plot (`clickWalkEnabled`).
     */
    private campWalkTap(at: PlotTap | null): void {
        if (this.standUpOnInput() || !at) return;
        this.walk3dTo(this.campTapUse(at) ?? { key: null, point: at.point, arrive: () => undefined });
    }

    /**
     * What a 3D tap at `at` walks up to and uses: a yard piece, else the
     * walk-up or the way off the camp under it, by the 2D map's own click
     * test (`clickTargetAt`: a station's box or point, an exit's trigger or
     * road patch, which the camp's 3D pick already put a click on the road
     * mouth or the gold shaft onto, `camp3dExitAt`). Null for bare ground.
     * The tap and the pointing hand (`campWalkPointsAt`) read this one
     * answer.
     */
    private campTapUse(at: PlotTap): Walk3dUse | null {
        const yard = this.yardRoom();
        const piece = at.piece && yard && this.yardSet ? pieceWalkTarget(yard, this.yardOrigin, at.piece) : null;
        if (piece && yard) return this.pieceUse(piece, yard, this.yardOrigin, this.visits.readOnly());
        const target = this.clickTargetAt(at.point);
        return target ? { key: target.key, point: target.point, arrive: end => this.onClickWalkEnd(target, end) } : null;
    }

    /**
     * The pointing hand over the camp's 3D canvas (`PlotSceneSource.pointsAt`,
     * owner report 2026-12-06): over what a tap would walk up to and use, as
     * `DistrictScene.updateClickCursor` shows it over a walk-up on a 2D map,
     * and only while a tap may walk the leader at all.
     */
    private campWalkPointsAt(at: PlotTap | null): boolean {
        return !!at && this.walk3dAllowed() && this.campTapUse(at) !== null;
    }

    /**
     * Walk mode's tap or click in the room's 3D view (`Home3dSceneSource.tap`):
     * a sitter stands up; else the leader walks to the piece it landed on
     * and uses it, to the door and leaves by it, as `[E]` there would, or to
     * the floor point. Interact still reads the walker's own cell
     * (`roomInteractionCell`), so a use waits until the walk has put the
     * piece in reach.
     */
    private roomWalkTap(at: RoomTap | null): void {
        if (this.standUpOnInput() || !at) return;
        const room = this.walkRoom();
        if (!room) return;
        const origin = this.houseOrigin;
        const piece = at.piece ? pieceWalkTarget(room, origin, at.piece) : null;
        if (piece) {
            this.walk3dTo(this.pieceUse(piece, room, origin, this.visits.readOnly() || !!this.lotView()));
            return;
        }
        // The door to the other room (owner playtest 2026-11-21): a tap on it,
        // or on its step, walks there and through it, as walking into it does.
        const inner = this.innerDoor();
        if (inner && onInnerDoor(inner, at.cell)) {
            this.walk3dTo({
                key: INNER_DOOR_WALK_KEY,
                point: roomCellCentre(origin, inner.at),
                arrive: end => {
                    if (end !== 'stuck' && this.atInnerDoor()) {
                        void this.walkThroughInnerDoor().catch(this.crashReports.reportRejection('PlotScene.walkThroughInnerDoor'));
                    }
                },
            });
            return;
        }
        if (atRoomDoor(room, at.cell)) {
            this.walk3dTo({
                key: 'room-door',
                point: roomCellCentre(origin, at.cell),
                arrive: end => {
                    if (end !== 'stuck' && this.atDoor()) this.interact();
                },
            });
            return;
        }
        this.walk3dTo({ key: null, point: roomTileToWorld(origin, at.point), arrive: () => undefined });
    }

    /** A tap on a slot's lot drawn on its camp (`attachLotCamp3d`): the camp's point back in this room's world, then the room's walk. */
    private lotCampWalkTap(lot: FriendLotView, camp: LotCamp, at: PlotTap | null): void {
        if (this.standUpOnInput() || !at) return;
        const room = this.lotRoom(lot);
        const piece = at.piece ? pieceWalkTarget(room, this.houseOrigin, at.piece) : null;
        if (piece) {
            this.walk3dTo(this.pieceUse(piece, room, this.houseOrigin, true));
            return;
        }
        this.walk3dTo({ key: null, point: lotCampToRoom(at.point, camp, room), arrive: () => undefined });
    }

    /**
     * Walking up to a placed piece: the walk aims at its footprint's middle
     * and ends beside it, and if the piece is then in the interact key's
     * reach (`pieceCellInReach`) the leader faces it and uses it through
     * THE dispatcher, exactly as `[E]` from there would. A piece out of
     * reach (behind another), one with no verb, or a press the scene would
     * refuse anyway (a dialog, the editor, a dug flower in hand) is left be.
     */
    private pieceUse(target: PieceWalkTarget, room: RoomLayout, origin: MapPoint, readOnly: boolean): Walk3dUse {
        return {
            key: `piece:${target.instanceId}`,
            point: target.point,
            arrive: end => {
                const sprite = this.player?.sprite;
                if (end === 'stuck' || !sprite || !this.walk3dAllowed() || this.editor.open() || this.digging) return;
                const cell = pieceCellInReach(target, origin, sprite);
                if (!cell) return;
                this.faceToward(target.point);
                const interaction = resolveHomeInteract(room, cell, { readOnly });
                if (interaction?.target.item.instanceId === target.instanceId) this.dispatch(interaction, origin);
            },
        };
    }

    /**
     * Whether a 3D click may walk or face the leader now: never while the
     * leader is not the player's (seated, a line, a story, a departure, a
     * visit in flight) or the UI owns input (a dialog, the editor). The
     * walker drops a walk under way by the same gates (`HubWorldPlayer.update`).
     */
    private walk3dAllowed(): boolean {
        const player = this.player;
        return !!player?.sprite && !player.inputLocked && !this.cutsceneActive && !this.dialogBusy &&
            !this.departing && !this.visitBusy && !this.isUiCaptured();
    }

    /**
     * Start a 3D click walk: the outdoor maps' `ClickWalk`, over this
     * scene's own collision (`stageGround`), round what is in the way or to
     * the nearest spot that can be stood on. With a `use.key`, the walk
     * stops in reach of it and `arrive` uses it; a bare point just walks.
     * Replaces a walk under way. A key or the stick ends it, as on the hub.
     */
    private walk3dTo(use: Walk3dUse): void {
        if (!this.walk3dAllowed()) return;
        const ground = this.stageGround();
        if (!ground) return;
        const player = this.player;
        player.autoWalk = this.clickWalk;
        const from = { x: player.sprite.x, y: player.sprite.y };
        if (use.key === null) {
            this.clickWalk.start(ground, from, use.point);
            return;
        }
        this.clickWalk.start(ground, from, use.point, {
            target: { key: use.key, point: use.point },
            onEnd: end => use.arrive(end),
        });
    }

    /**
     * The right button held over a 3D walk view, at a scene point: the
     * leader turns to face it and takes no step, the dungeon's rule
     * (`faceTowardPointer`, which leaves the facing be with the pointer on
     * the leader itself). A click walk under way stops.
     */
    private walk3dFace(point: MapPoint): void {
        if (!this.walk3dAllowed()) return;
        this.clickWalk.cancel();
        this.faceToward(point);
    }

    private faceToward(point: MapPoint): void {
        const sprite = this.player?.sprite;
        if (!sprite) return;
        const direction = faceTowardPointer({ x: sprite.x, y: sprite.y }, point);
        if (direction) this.player.face(direction);
    }

    /**
     * A press on the room (the editor's tap): a free-placement drag arms,
     * a visitor points, a piece in hand goes down, and an empty hand moves
     * the cursor, opening the piece toolbar when it lands on a piece.
     */
    private onRoomPointerDown(pointer: { worldX: number; worldY: number }): void {
        this.freeDragArmed = false;
        // A tap is input too (WCAG 2.5.7: every gesture has a tap twin)
        if (this.standUpOnInput()) return;
        if (!this.houseOpen || !this.editor.open()) return;
        if (!this.visits.readOnly() && this.editor.fineSteps()) {
            this.freeDragArmed = true;
            this.editor.previewAt(this.editorPoint(pointer));
            return;
        }
        const cell = worldToCell(this.houseOrigin, pointer.worldX, pointer.worldY);
        const room = this.viewRoom();
        if (!room) return;
        // MP-1: a visitor renders, never writes — their cursor is a
        // pointing hand, and it stays inside the room it is pointing at.
        if (this.visits.readOnly()) {
            if (this.inRoom(room, cell)) this.visitCursor = cell;
            return;
        }
        if (this.editor.open() && this.editor.heldFurnitureId()) {
            void this.editor.placeAt(cell).catch(this.crashReports.reportRejection('PlotScene.placeAt'));
            return;
        }
        if (!this.inRoom(room, cell)) return;
        this.editor.setCursor(cell);
        // A tap on a piece also opens its toolbar (#4474), as a tap does
        // in 3D (`home3dTap`): the bar's buttons are the editor's verbs.
        if (this.pieceToolbar.drawable() && this.editor.itemUnderCursor()) this.editor.openPieceMenu();
    }

    /** Is this cell inside the room on screen? */
    private inRoom(room: RoomLayout, cell: { x: number; y: number }): boolean {
        return cell.x >= 0 && cell.y >= 0 && cell.x < room.w && cell.y < room.h;
    }

    // ─── the base: a house, a signpost, and the camp's own scenery ───

    /** The visiting signpost, at the road home. */
    private createSignpost(): void {
        const at = this.anchors.sign;
        if (!at || !this.textures.exists('plot-sign')) return;
        // Native size: squeezing the 40² frame into a 24px cell was a 0.6
        // scale, which NEAREST drew with dropped rows. The art hangs from the
        // frame's top and its posts meet their painted shadow on row 28 of 40,
        // so that row, not the frame's empty bottom, stands on the anchor.
        const sign = this.add
            .image(at.x, at.y, 'plot-sign')
            .setOrigin(0.5, PLOT_SIGN_ART.feetRow / PLOT_SIGN_ART.h)
            .setDepth(DISTRICT_DEPTHS.prop);
        // Wood grain, no lettering — a surface like the stall's pieces, so
        // it takes the dusk grade instead of standing in daylight at night.
        this.registerLightingArt({ sprite: sign, kind: 'surface' });
    }

    /**
     * Sudowoodo's stall (owner playtest 2026-11-21, `wares-stall.ts`): the
     * square's stall sheets on the camp's point, the awning and posts behind
     * him and the counter in front, and Sudowoodo standing between them,
     * facing the road over the counter. The label, the walk-up and the shop
     * are `anchorLabel`/`interact`'s, and the box round it is solid
     * (`refreshPropColliders`). A sheet or a sprite that does not load leaves
     * the stall walkable-up-to and the shop openable, the same bargain every
     * counter in town is on. Sorted against the walker by each piece's own
     * foot row (`layWaresStall`).
     */
    private async createWaresStall(stage: StagingTicket): Promise<void> {
        this.waresStall?.destroy();
        this.waresStall = undefined;
        const at = this.anchors.wares;
        if (!at) return;
        const piece = (texture: string, art: { readonly dx: number; readonly dy: number }) => {
            if (!this.textures.exists(texture)) return null;
            const image = this.add.image(at.x + art.dx, at.y + art.dy, texture).setOrigin(0, 0);
            this.registerLightingArt({ sprite: image, kind: 'surface' });
            return image;
        };
        const stall: WaresStallDrawn = {
            back: piece(WARES_STALL_TEXTURES.back, WARES_STALL_ART.back),
            counter: piece(WARES_STALL_TEXTURES.counter, WARES_STALL_ART.counter),
            keeper: null,
            destroy() {
                this.back?.destroy();
                this.counter?.destroy();
                this.keeper?.sprite.destroy();
                this.keeper?.shadow.destroy();
            },
        };
        this.waresStall = stall;
        this.layWaresStall();

        const info = getPMDSpriteInfo(WARES_KEEPER.species);
        // He stands behind his counter and never leaves it: the one-atlas,
        // Idle-only bargain every counter keeper in town is on. A failed load
        // is no failure: the keeper's sprite is flavor, the counter still opens.
        const manager = await this.pokemonLoader.loadPokemon(this, info.spriteId, WARES_KEEPER.species, {
            animations: HUB_STATION_ANIMATIONS,
        }).catch(() => null);
        if (!manager || !this.stageOwns(stage) || this.waresStall !== stall) return;
        const driver = new PMDAnimationDriver(this, manager);
        const sprites = driver.initSprites(at.x, at.y);
        driver.ensureAnimations();
        driver.setIdle('down');
        stall.keeper = { sprite: sprites.sprite, shadow: sprites.shadow };
        this.layWaresStall();
    }

    /**
     * The stall's depths, on the yard's walker scale (`yardWalkerDepth`, which
     * moves with the yard's origin, so this runs again whenever the yard is
     * re-laid): each sheet on its own foot row a hair under a walker on that
     * row, so the walker at the counter draws in front of it, and Sudowoodo
     * on his feet, between the awning and the counter.
     */
    private layWaresStall(): void {
        const stall = this.waresStall;
        const at = this.anchors.wares;
        if (!stall || !at) return;
        const depth = (footY: number) => yardWalkerDepth(this.yardOrigin.y, footY) - WARES_STALL_UNDER_WALKER;
        stall.back?.setDepth(depth(at.y + WARES_STALL_ART.back.footDy));
        stall.counter?.setDepth(depth(at.y + WARES_STALL_ART.counter.footDy));
        if (stall.keeper) {
            stall.keeper.sprite.setDepth(depth(at.y));
            stall.keeper.shadow.setDepth(depth(at.y) - 0.001);
        }
    }

    /**
     * The structure on the plot (doc 33 §3): a tent at tier 0, the house from
     * the deed on, the dome or the hut where the tier and the save say so.
     *
     * Feet-anchored on the map's `house` point, which IS the door — so the
     * cell under the drawn doorway (the bottom-centre cell, or `doorX`'s for
     * the dome and the hut) is the cell you press E on, and the yard is the
     * grid centred on it. Y-sorted against the walker like any
     * tall prop rather than given a collider: see `base-ground.ts` for why a
     * 112px solid box is a base with no way out on the narrow camps. On a
     * pilot camp (`PLOT_PROP_COLLIDER_TERRAINS`) its foot IS solid, with a
     * gap at the door: `refreshPropColliders`.
     *
     * The sheet is asked of the LIVE objects manifest (doc 30 §3): a house
     * the CDN does not carry costs no request and no 404, `houseForTier` has
     * already degraded an unavailable choice to the plain house, and
     * `viewStructure` a starter's tent to the plain tent — so the worst case
     * here is a base with no structure drawn on it, and the door still opens.
     */
    private async createStructure(stage?: StagingTicket): Promise<void> {
        const visit = districtArtVisit(this);
        const load = ++this.structureLoad;
        const note = (outcome: StructureOutcome) => { if (load === this.structureLoad) this.structureOutcome = outcome; };
        note('loading');
        // Destroying the sprite also releases it from the house controller.
        this.structureSprite?.destroy();
        this.structureSprite = undefined;
        const at = this.anchors.door;
        if (!at) return note('no-door');
        const house = this.viewStructure();
        this.structure = house;
        if (!this.sheetLoader.exists('objects', house.sheet)) {
            // A promised crop that has not landed. Say so under ?debug only —
            // a player should never read an asset note off the ground.
            if (this.debugMarkers) {
                this.addDistrictText(at.x, at.y - 8, `PLACEHOLDER — ${house.sheet}`, 8, {
                    color: '#8892a8',
                })
                    .setOrigin(0.5, 1)
                    .setDepth(50);
            }
            return note('no-sheet');
        }
        // One frame, held — unless the sheet is an authored one, whose frame
        // the house controller picks by name; nothing plays through `anims`.
        if (!(await this.sheetLoader.ensureLoaded(this, 'objects', house.sheet, 1, 0))) return note('load-failed');
        if (!this.scene.isActive() || !visit() || load !== this.structureLoad) return note('left');
        const visual = await this.loadHouseVisual(house);
        if (!this.scene.isActive() || !visit() || load !== this.structureLoad) return note('left');
        // Staged for a visit that has since been begun or ended: the house
        // read above is the old visit's, and the next stage draws its own.
        if (stage && !this.stageOwns(stage)) return note('stage-moved');
        const texture = this.sheetLoader.textureKey('objects', house.sheet);
        if (!this.textures.exists(texture)) return note('no-texture');
        note('drawn');
        this.structureSprite = this.add
            .sprite(at.x, at.y, texture, visual ? houseFrameName(visual, 0, 0) : stillFrameName(house.sheet))
            // Its drawn doorway on the door point, which is the middle for
            // every structure but the dome and the hut.
            .setOrigin(houseDoorX(house) / house.art.w, 1)
            .setDisplaySize(house.art.w, house.art.h)
            // Its feet are on the door cell — the middle of its own yard.
            .setDepth(yardStructureDepth(yardDoorCell(this.yardSize()).y));
        // The controller puts it on the staged pose (open, just back from the
        // room) BEFORE it is lit, so the lighting pairs that frame's night twin.
        if (visual) this.houseVisuals?.attach(this.structureSprite, visual);
        this.registerLightingArt(plotStructureTarget(house, this.structureSprite, visual?.night ? {
            visual, texture: this.sheetLoader.textureKey('objects', visual.night),
        } : undefined));
    }

    /**
     * The camp's own set dressing and its animated water.
     *
     * PMDO's `Decorations` are the camp's flower beds. The map draws the ones
     * OUTSIDE the yard grid; everything inside it is the owner's ground, and
     * the map draws none of it.
     *
     * "Inside the grid", not "still standing there": a bed handed over by
     * `seedCampFlowers` and then picked up has to STAY picked up. Keying this
     * on the placements would resurrect it as scenery the moment it was
     * sold — the same bed, in the same cell, that the owner just cleared, and
     * now not even something they can pick up again.
     */
    private async createCampScenery(): Promise<void> {
        const reducedMotion = prefersReducedMotion();
        const visit = districtArtVisit(this);
        const alive = () => visit() && this.scene.isActive();
        const size = this.yardSize();
        const scenery = campScenery(this.terrain.id, this.map);
        const decorations = scenery.decorations.filter(decoration => {
            const cx = Math.floor((decoration.x - this.yardOrigin.x) / CELL_PX);
            const cy = Math.floor((decoration.y - this.yardOrigin.y) / CELL_PX);
            return cx < 0 || cy < 0 || cx >= size.w || cy >= size.h;
        });
        const props = await mountMapDecorations(this, this.sheetLoader, decorations, {
            reducedMotion,
            stillAlive: alive,
        });
        if (!alive()) { props.destroy(); return; }
        this.campProps = props;
        for (const layer of scenery.animLayers) {
            const mounted = await mountAnimLayer(
                this,
                this.assetService,
                this.terrain.id,
                layer,
                {
                    fps: BALANCE.districtAnimLayerFps,
                    reducedMotion,
                    depth: DISTRICT_DEPTHS.animLayer,
                },
            );
            if (!mounted) continue;
            if (!alive()) {
                mounted.destroy();
                return;
            }
            this.campWater = mounted;
            // Animated strips carry the same grade as their underlying painting.
            this.registerLightingArt({ sprite: mounted.sprite as Phaser.GameObjects.Sprite, kind: 'surface' });
        }
    }

    // ─── the yard, drawn on the outdoor map (doc 31 §2.3, D2 / doc 33 §3) ───

    /** The yard grid this visit — the owner's tier, or the host's. */
    private yardSize(): { w: number; h: number } {
        const room = this.yardRoom();
        if (room) return { w: room.w, h: room.h };
        return yardShape(this.visits.snapshot()?.tier ?? this.editor.tier());
    }

    /**
     * Put the yard where the house is, and tell the editor which of its cells
     * are actually ground (doc 33 §3, W5a).
     *
     * Both answers move together and for the same three reasons — the door
     * moved (a new terrain), the tier moved (a deed), or the structure moved
     * (a bigger house covers more of its own yard) — so they are one call.
     */
    private refreshYardGeometry(): void {
        const tier = this.visits.snapshot()?.tier ?? this.editor.tier();
        const door = this.doorPoint();
        this.yardOrigin = yardOrigin(door, tier, this.yardSize());
        const house = this.viewStructure();
        this.structure = house;
        // The walker's depth scale moved with the origin; the stall's follows.
        this.layWaresStall();
        // A visitor's yard is the OWNER's, drawn on the owner's terrain: the
        // grid is theirs and so is the ground under it, which is exactly what
        // `blockedGround` describes — but a visitor never places, so the
        // editor is not told about it (MP-1: render, never write).
        if (this.visits.readOnly()) return;
        const blocked = blockedYardCells({
            size: this.yardSize(),
            origin: this.yardOrigin,
            door,
            house,
            // Sudowoodo's stall is solid ground too: on the one camp whose
            // bigger yards reach it (Spring), its cells are never the owner's.
            colliders: this.campColliders(),
            mapWidthPx: this.map.widthPx,
            mapHeightPx: this.map.heightPx,
            // A yard bigger than this camp holds builds only inside its limit (#6142).
            limit: campYardLimit(this.viewTerrain().id),
        });
        // The camp's own campfire's cells are never the owner's to build on.
        for (const cell of footprintYardCells(this.campDressing())) blocked.add(cell);
        this.editor.setBlockedGround(blocked);
    }

    /**
     * Hand the camp's own flower beds to the owner, once (doc 33 §2).
     *
     * A `Decorations` point inside the yard grid becomes an ordinary yard
     * placement: the owner can pick it up, move it or sell it, which is the
     * whole difference between "the camp has flowers on it" and "your yard
     * came with flowers in it". Stamped per terrain so clearing a bed and
     * walking out does not plant it again on the way back in, and never
     * while visiting — somebody else's camp hands nothing to us.
     */
    private async seedCampFlowers(): Promise<void> {
        const visit = this.stagingGeneration;
        if (this.visits.readOnly() || this.map.decorations.length === 0) return;
        const room = this.savedYardRoom();
        if (!room) return;
        try {
            if (await this.terrains.seeded(this.terrain.id)) return;
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
            const blocked = this.editor.blockedGround();
            const taken = footprintYardCells(room.placed);
            const seeds: PlacedItem[] = seedYardPlacements({
                decorations: this.map.decorations,
                size: { w: room.w, h: room.h },
                origin: this.yardOrigin,
                blocked,
                taken,
                freeSlots: roomSlotCap(this.editor.tier(), room) - room.placed.length,
            });
            // The day the beds are planted on: the pointer the roll just
            // resolved, asked of the service when the roll has not run.
            const day = this.gardenDay ?? (await this.garden.today());
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
            const planted = seeds.map(seed => plantedFlower(seed, day));
            await this.terrains.markSeeded(this.terrain.id);
            if (planted.length === 0 || !this.scene.isActive() || visit !== this.stagingGeneration) return;
            await this.editor.applyRooms([{ ...room, placed: [...room.placed, ...planted] }]);
        } catch (error) {
            // A camp that fails to hand over its flowers is a camp with
            // flowers painted on it — never a base that would not load.
            this.crashReports.reportRejection('PlotScene.seedCampFlowers')(error);
        }
    }

    /**
     * The yard on screen: a visitor's copy, or our own save.
     *
     * The twin of `viewRoom()`, and for the same reason — the picture, the
     * walk-up verbs and the presence of the set itself must never disagree
     * about whose yard they are standing in. A visitor sees the owner's yard
     * because the yard has always ridden the snapshot (`boundHomeSnapshot`
     * drops it FIRST under pressure, which only makes sense for something
     * that was meant to be drawn).
     */
    private yardRoom(): RoomLayout | undefined {
        const room = this.savedYardRoom();
        // 2D-only mode (`View2dOnlyService.camp`): the default camp, none of
        // the yard's pieces or beds drawn, ours or a host's. The save keeps them.
        if (room && this.view2d.camp()) return plainRoom(room);
        // A yard bigger than this camp holds (#6142) shows only the pieces
        // inside the camp's limit square: the rest stay in the save, neither
        // drawn nor solid, here, in the 3D frame and for a visitor alike.
        return room ? yardWithinLimit(room, campYardLimit(this.viewTerrain().id)) : undefined;
    }

    /**
     * The yard as saved, every piece in it: what a WRITE builds on, so a
     * piece kept out of sight on a camp that holds less (`yardRoom`) is never
     * dropped from the save by a commit made here.
     */
    private savedYardRoom(): RoomLayout | undefined {
        const snapshot = this.visits.snapshot();
        const rooms = snapshot ? snapshot.rooms : this.editor.rooms();
        return rooms.find(room => room.id === EXTERIOR_ID);
    }

    /**
     * The drop-shadow blob, if the operator has uploaded it (doc 31 §1).
     *
     * Asked of the live `objects/` manifest, so a key that is not there costs
     * nothing at all — no request, no 404, no console noise — and the
     * translucent ellipse in `placed-props.ts` stands in until it is.
     */
    private async loadShadowArt(): Promise<void> {
        const visit = this.stagingGeneration;
        if (this.shadowArt || !this.sheetLoader.exists('objects', SHADOW_SHEET)) return;
        // A blob does not animate; 1 fps is "there is one frame, hold it".
        const ok = await this.sheetLoader.ensureLoaded(this, 'objects', SHADOW_SHEET, 1, 0);
        if (!ok || !this.scene.isActive() || visit !== this.stagingGeneration) return;
        this.shadowArt = {
            texture: this.sheetLoader.textureKey('objects', SHADOW_SHEET),
            frame: stillFrameName(SHADOW_SHEET),
        };
    }

    // ─── the garden (doc 31 §2.1, D4) ───

    /**
     * The watered bed's sparkle (owner #4607): `WATERING.sparkleParticle`,
     * looped gently over every bed that drank today (`placed-props.ts`).
     * Asked of the live `particle/` manifest, so a build whose CDN lacks the
     * sheet requests nothing at all, and a watered bed still shows its wet
     * soil. The loader cuts the sheet's frames and builds its row's
     * animation (`ParticleLoaderService.animKey`); the bed takes that row's
     * frames, in order, and twinkles through them (`wateredSparkleAt`).
     */
    private async loadSparkleArt(): Promise<void> {
        const visit = this.stagingGeneration;
        if (this.sparkleArt) return;
        const sheet = this.particles.sheet(WATERING.sparkleParticle);
        if (!sheet) return;
        const key = sheet.key;
        if (!(await this.particles.ensureLoadedSafe(this, key))) return;
        if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
        if (!this.textures.exists(key)) return;
        const anim = this.particles.animKey(key, sheet.row_directions[0] ?? 'row0');
        if (!this.anims.exists(anim)) return;
        const frames = (this.anims.get(anim)?.frames ?? []).map(frame => String(frame.textureFrame));
        if (frames.length === 0) return;
        this.sparkleArt = { texture: key, frames };
    }

    /**
     * Run the day roll and remember where it landed.
     *
     * `onRolled` fires only when the pointer actually MOVED, so the arrival
     * line is said once a morning rather than on every scene entry. Refused
     * while visiting by the service itself (MP-1): somebody else's garden
     * grows on their clock, not on ours.
     */
    private async rollGardenDay(
        onRolled?: (report: GardenRollReport) => void,
        stage?: StagingTicket,
    ): Promise<void> {
        const visit = this.stagingGeneration;
        const report = await this.garden.rollToToday();
        if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
        // A roll the stage asked for is said on the plot it was asked on: a
        // visit begun while the roll was read is not the place to narrate
        // our garden. (The day timer's rolls are the settled scene's own.)
        if (stage && !this.stageOwns(stage)) return;
        this.gardenDay = report.dayKey;
        // The day timer rolls every `gardenDayCheckMs` and nearly always
        // finds the pointer already there. That no-op is not a morning, and
        // recording it erased the last roll that WAS one: a morning rolled
        // by sleep or the test API a moment before, its seedling on the
        // plot, read back as a garden that never rolled (garden-breeding on
        // the deploy runner, where a tick landed inside the roll's redraw).
        if (stage || report.rolled) this.lastRoll = report;
        // The pickups stand on the garden's day: read once when the plot
        // stages, and again whenever the day moved, which is regrowth.
        if (stage || report.rolled) {
            await this.refreshPickups();
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
            if (stage && !this.stageOwns(stage)) return;
        }
        if (report.rolled) {
            this.refreshInterior();
            await this.refreshYard(stage);
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
            if (stage && !this.stageOwns(stage)) return;
            onRolled?.(report);
        }
    }

    /**
     * What the morning did, said out loud once.
     *
     * A garden that changed while you were away has to TELL you, or the
     * feature is invisible: seedlings appear in cells you did not plant,
     * flowers you were growing are suddenly weeds, and nothing on screen
     * explains either. Each line is keyed and the set is small on purpose —
     * one for growth, one for the rain that did the watering, one for a loss,
     * and the two rewards, which are the only ones that interrupt with a
     * number.
     */
    private async narrateRoll(report: GardenRollReport): Promise<void> {
        const lines: { key: string; params?: Record<string, string> }[] = [];
        const say = (key: string, params?: Record<string, string>) => lines.push(params ? { key, params } : { key });
        if (report.rained) say('story.home.garden.roll.rain');
        if (report.events.some(event => event.kind === 'seeded')) {
            say('story.home.garden.roll.seeded');
        } else if (report.events.some(event => event.kind === 'bloomed')) {
            say('story.home.garden.roll.bloomed');
        } else if (report.events.some(event => event.kind === 'grew')) {
            say('story.home.garden.roll.grew');
        }
        if (report.events.some(event => event.kind === 'died')) {
            say('story.home.garden.roll.died');
        } else if (report.events.some(event => event.kind === 'wilted')) {
            say('story.home.garden.roll.wilted');
        }
        // v2 (doc 31 §2.4): weeds beside a dry flower, a resident's water,
        // a Combee's honey and the first radiant bloom of a species.
        if (report.events.some(event => event.kind === 'weeds')) say('story.home.garden.roll.weeds');
        const helper = report.events.find(event => event.kind === 'helped' && event.by)?.by;
        if (helper) say('story.home.garden.roll.helped', { name: this.storyState.speciesName(helper) });
        if (report.events.some(event => event.kind === 'honey')) say('story.home.garden.roll.honey');
        if (report.firstRadiant?.length) say('story.home.garden.roll.radiant');
        if (report.tickets > 0) say('story.home.garden.roll.hybrid');
        if (report.completed.length > 0) say('story.home.garden.roll.set-complete');
        // A morning where nothing happened is still a morning that HAPPENED,
        // and the day boundary is the single least visible thing in this
        // feature: an unwatered garden rolls over in total silence, which
        // reads as the roll not having run rather than as the roll having
        // found nothing to do. Said only on a plot that actually has flowers
        // — on a bare camp it would be a line about nothing, every morning.
        if (lines.length === 0) {
            if (this.garden.gardenState().length === 0) return;
            say('story.home.garden.roll.quiet');
        }
        await this.sayTexts(lines.map(line => this.storyText(line.key, line.params)));
    }

    // ─── v2 garden verbs (doc 31 §2.4) ───

    /** The room a walk-up verb happens in: the room on screen, or the yard. */
    private verbRoom(): RoomLayout | undefined {
        return this.interiorOpen ? this.viewRoom() : this.yardRoom();
    }

    /**
     * What a bed says when it is inspected (#4607): its name, its stage and
     * the time to its next one, and its water (`garden-status.ts`). The
     * prompt of every bed's choice list, a visitor's included. Empty for
     * anything that is not a bed.
     */
    private gardenStatusText(item: PlacedItem): string {
        const status = this.garden.growthStatus(item);
        const plant = gardenStatusPlant(item, getFurnitureDef(item.furnitureId)?.nameKey ?? '');
        if (!status || !plant) return '';
        const clock = { trusted: this.serverClock.trusted(), nowMs: this.serverClock.now().getTime() };
        return renderGardenStatus(gardenStatusLine(status, plant, clock), (key, params) => this.storyText(key, params));
    }

    /**
     * Ask what to do with a bed: its status line as the prompt, `verbs` in
     * order (the first is the one focused) and a way to leave it last.
     * Resolves the verb picked, or undefined for Leave or a scene gone.
     */
    private async askGardenVerb(
        item: PlacedItem,
        choiceId: string,
        verbs: readonly { key: string; labelKey: string }[],
    ): Promise<string | undefined> {
        let pick: string | undefined;
        this.dialogBusy = true;
        try {
            const answer = await this.sayStory([{
                text: this.gardenStatusText(item),
                choice: {
                    id: choiceId,
                    options: [
                        ...verbs.map(verb => ({ key: verb.key, label: this.storyText(verb.labelKey) })),
                        { key: 'leave', label: this.storyText('story.home.garden.verb.leave') },
                    ],
                },
            }]);
            pick = answer[choiceId];
        } finally {
            this.dialogBusy = false;
        }
        if (!this.scene.isActive() || !pick || pick === 'leave') return undefined;
        return pick;
    }

    /**
     * A flower bed's verbs: Water, Pick, Dig up or Put in a seed bag, and
     * Compost (`flowerVerbs`). Always asked as a choice (#4607), even when
     * Water is the only verb, because the choice's prompt is how the bed is
     * inspected: its stage, the time to its next one and its water.
     */
    private async tendFlower(target: InteractTarget, origin: { x: number; y: number }): Promise<void> {
        if (this.wateringBusy || this.dialogBusy) return;
        const flower = asFlower(target.item);
        if (!flower) return;
        const [shovel, compost] = await Promise.all([this.garden.hasShovel(), this.garden.hasCompost()]);
        if (!this.scene.isActive()) return;
        const verbs = flowerVerbs(flower.state.stage, { shovel, compost });
        const pick = await this.askGardenVerb(
            target.item,
            FLOWER_VERB_CHOICE,
            verbs.map(verb => ({ key: verb, labelKey: FLOWER_VERB_KEYS[verb] })),
        );
        if (!pick) return;
        await this.doFlowerVerb(pick as FlowerVerb, target, origin);
    }

    /**
     * A crop bed's choice (#4607), its status line as the prompt: Water while
     * it grows, Harvest once it is ripe (a ripe bed has nothing left to
     * drink for), and Leave it.
     */
    private async tendCrop(target: InteractTarget, origin: { x: number; y: number }): Promise<void> {
        if (this.wateringBusy || this.dialogBusy) return;
        const crop = asCrop(target.item);
        if (!crop) return;
        const ripe = crop.state.stage === CROP_RIPE_STAGE;
        const pick = await this.askGardenVerb(target.item, CROP_VERB_CHOICE, [ripe
            ? { key: 'harvest', labelKey: 'story.home.interact.verb.harvest' }
            : { key: 'water', labelKey: 'story.home.interact.verb.water' }]);
        if (pick === 'harvest') await this.harvestBed(target);
        else if (pick === 'water') await this.waterFlower(target, origin);
    }

    /**
     * A visitor inspecting a bed (#4607): its status line, read-only. On a
     * live visit a flower also offers the visitor's own Water
     * (`waterAsVisitor`); anything else is said with the refusal after it.
     */
    private async inspectAsVisitor(
        target: InteractTarget,
        lineKey: string,
        origin: { x: number; y: number },
    ): Promise<void> {
        if (this.wateringBusy || this.dialogBusy) return;
        if (this.canWaterAsVisitor(target)) {
            const pick = await this.askGardenVerb(target.item, FLOWER_VERB_CHOICE, [
                { key: 'water', labelKey: FLOWER_VERB_KEYS.water },
            ]);
            if (pick === 'water') await this.waterAsVisitor(target, origin);
            return;
        }
        await this.sayTexts([this.gardenStatusText(target.item), this.storyText(lineKey)]);
    }

    private async doFlowerVerb(verb: FlowerVerb, target: InteractTarget, origin: { x: number; y: number }): Promise<void> {
        const room = this.verbRoom();
        if (!room) return;
        const id = target.item.instanceId;
        switch (verb) {
            case 'water':
                await this.waterFlower(target, origin);
                return;
            case 'pick':
                await this.runGardenVerb(() => this.garden.pick(room.id, id), FLOWER_VERB_DONE_KEYS.pick);
                return;
            case 'bag':
                await this.runGardenVerb(() => this.garden.bagSeed(room.id, id), FLOWER_VERB_DONE_KEYS.bag);
                return;
            case 'compost':
                await this.runGardenVerb(() => this.garden.compost(room.id, id), FLOWER_VERB_DONE_KEYS.compost);
                return;
            case 'dig':
                await this.startDig(target, room);
                return;
        }
    }

    /**
     * One garden verb, its refusal or its line, then a redraw. Holds the
     * same lock as the watering can, so two presses never run two verbs.
     */
    private async runGardenVerb(
        work: () => Promise<GardenToolResult>,
        doneKey: string | ((result: GardenToolResult & { ok: true }) => string[]),
    ): Promise<boolean> {
        if (this.wateringBusy) return false;
        this.wateringBusy = true;
        try {
            const result = await work();
            if (!this.scene.isActive()) return false;
            if (!result.ok) {
                await this.sayLines([gardenRefusalKey(result.reason)]);
                return false;
            }
            this.gardenDay = result.dayKey;
            this.refreshInterior();
            await this.refreshYard();
            await this.sayLines(typeof doneKey === 'string' ? [doneKey] : doneKey(result));
            return true;
        } finally {
            this.wateringBusy = false;
        }
    }

    /** Pull a weed patch (the `pull` verb): Plant Fiber, and a Lucky Clover from a clover patch. */
    private async pullWeedsAt(target: InteractTarget): Promise<void> {
        const room = this.verbRoom();
        if (!room) return;
        await this.runGardenVerb(
            () => this.garden.pullWeeds(room.id, target.item.instanceId),
            result => {
                const items = (result as { items?: { itemId: string }[] }).items ?? [];
                return items.some(item => item.itemId === LUCKY_CLOVER_ITEM_ID)
                    ? ['story.home.garden.done.pull', 'story.home.garden.done.clover']
                    : ['story.home.garden.done.pull'];
            },
        );
    }

    /**
     * Dig up with the Shovel: the flower is carried, and the next press sets
     * it down in front of the walker (`setDownDug`). Nothing is written yet.
     */
    private async startDig(target: InteractTarget, room: RoomLayout): Promise<void> {
        if (!(await this.garden.hasShovel())) {
            await this.sayLines([gardenRefusalKey('no-shovel')]);
            return;
        }
        if (!this.scene.isActive()) return;
        this.digging = {
            roomId: room.id,
            instanceId: target.item.instanceId,
            furnitureId: target.item.furnitureId,
            interior: this.interiorOpen,
        };
        await this.sayLines(['story.home.garden.done.carrying']);
    }

    /** The anchor a carried flower would be planted at, and the origin its room is drawn from. */
    private digTarget(): { cell: { x: number; y: number }; origin: { x: number; y: number }; size: { w: number; h: number } } | null {
        const digging = this.digging;
        const sprite = this.player?.sprite;
        const def = digging ? getFurnitureDef(digging.furnitureId) : undefined;
        if (!digging || !sprite || !def) return null;
        const origin = this.interiorOpen ? this.houseOrigin : this.yardOrigin;
        const standing = this.interiorOpen ? this.cursorCell() : worldToCell(origin, sprite.x, sprite.y);
        const size = footprintSize(def, { rot: 0 });
        return { cell: digTargetCell(standing, this.player.direction, size), origin, size };
    }

    /**
     * The prompt and the target outline while a flower is carried. True
     * when it took the prompt. A carried flower is put down (in memory: it
     * never moved) if the view it was dug up in is gone.
     */
    private updateDigPrompt(): boolean {
        if (!this.digging) {
            this.digMarker?.setVisible(false);
            return false;
        }
        if (this.digging.interior !== this.interiorOpen || this.sitting) {
            this.digging = undefined;
            this.digMarker?.setVisible(false);
            return false;
        }
        const target = this.digTarget();
        if (!target) return false;
        if (!this.digMarker?.scene) {
            this.digMarker = this.add.rectangle(0, 0, CELL_PX, CELL_PX)
                .setOrigin(0, 0)
                .setStrokeStyle(1, DIG_MARKER_COLOUR, 0.95)
                .setName('garden-dig-target');
        }
        const at = cellToWorld(target.origin, target.cell.x, target.cell.y);
        this.digMarker
            .setPosition(at.x, at.y)
            .setSize(target.size.w * CELL_PX, target.size.h * CELL_PX)
            // On the ground: under whoever stands on it, like the editor's cursor.
            .setDepth(this.interiorOpen ? INTERIOR_DEPTHS.cursor : DISTRICT_DEPTHS.exitMarker)
            .setVisible(!this.isUiCaptured());
        this.interactPrompt
            ?.setText(this.interactionPrompt(this.storyText('story.home.garden.verb.set-down')))
            .setVisible(!this.isUiCaptured());
        return true;
    }

    /**
     * The press while carrying: plant it here, put it back, or keep looking.
     * Planting is ONE write (`GardenService.transplant`), and a refusal says
     * why in the editor's words ("Something is already there.").
     */
    private async setDownDug(): Promise<void> {
        const digging = this.digging;
        const target = this.digTarget();
        if (!digging || !target || this.dialogBusy || this.wateringBusy) return;
        let pick: string | undefined;
        this.dialogBusy = true;
        try {
            const answer = await this.sayStory([{
                text: this.storyText('story.home.garden.verb.set-down-prompt'),
                choice: {
                    id: FLOWER_DIG_CHOICE,
                    options: [
                        { key: 'plant', label: this.storyText('story.home.garden.verb.set-down') },
                        { key: 'back', label: this.storyText('story.home.garden.verb.put-back') },
                        { key: 'carry', label: this.storyText('story.home.garden.verb.keep-carrying') },
                    ],
                },
            }]);
            pick = answer[FLOWER_DIG_CHOICE];
        } finally {
            this.dialogBusy = false;
        }
        if (!this.scene.isActive() || this.digging !== digging) return;
        if (pick === 'back') {
            this.digging = undefined;
            await this.sayLines(['story.home.garden.done.put-back']);
            return;
        }
        if (pick !== 'plant') return;
        const room = this.verbRoom();
        if (!room) return;
        const planted = await this.runGardenVerb(
            () => this.garden.transplant(digging.roomId, digging.instanceId, room.id, target.cell),
            FLOWER_VERB_DONE_KEYS.dig,
        );
        if (planted && this.digging === digging) this.digging = undefined;
    }

    /**
     * A visitor may water a flower on a LIVE visit (v2): the owner is there
     * to apply it. Anything else a visitor presses stays refused.
     */
    private canWaterAsVisitor(target: InteractTarget): boolean {
        return target.verb.verb === 'water'
            && !!asFlower(target.item)
            && this.visits.visit()?.kind === 'live'
            && !this.lotView();
    }

    /**
     * A friend's water: the visitor's own can, the same drops and splash, and
     * a `gardenWater` request to the owner (`HomeVisitStore.sendGardenWater`).
     * Nothing of the owner's is written here (MP-1); the flower drinks on the
     * owner's client and comes back in their next `homeSnap`.
     */
    private async waterAsVisitor(target: InteractTarget, origin: { x: number; y: number }): Promise<void> {
        if (this.wateringBusy) return;
        const room = this.verbRoom();
        if (!room) return;
        this.wateringBusy = true;
        try {
            if (!(await this.garden.hasWateringCan())) {
                await this.sayLines(['story.home.garden.water.no-can']);
                return;
            }
            const world = cellToWorld(origin, target.item.x, target.item.y);
            await this.playWateringVfx(target.item.instanceId, world.x + CELL_PX / 2, world.y + CELL_PX / 2);
            if (!this.scene.isActive()) return;
            const sent = this.visits.sendGardenWater(room.id, target.item.instanceId);
            await this.sayLines([sent ? 'story.home.garden.done.visitor-sent' : 'story.home.visit.read-only']);
        } finally {
            this.wateringBusy = false;
        }
    }

    private async harvestBed(target: InteractTarget): Promise<void> {
        if (this.wateringBusy) return;
        const room = this.interiorOpen ? this.viewRoom() : this.yardRoom();
        if (!room) return;
        this.wateringBusy = true;
        try {
            const result = await this.garden.harvest(room.id, target.item.instanceId);
            if (!this.scene.isActive()) return;
            if (!result.ok) {
                const key = result.reason === 'visiting' ? 'story.home.visit.read-only'
                    : result.reason === 'daily-cap' ? 'story.home.garden.harvest.daily-cap'
                    : 'story.home.garden.harvest.not-ripe';
                await this.sayLines([key]);
                return;
            }
            this.gardenDay = result.dayKey;
            this.refreshInterior();
            await this.refreshYard();
            await this.sayLines(['story.home.garden.harvest.done']);
        } finally {
            this.wateringBusy = false;
        }
    }

    /**
     * The `water` verb (doc 31 §2.1) — D2 left this a stub that said what it
     * was waiting for, and this is the thing it was waiting for.
     *
     * The sequence is the doc's: `Water_Spout_Drop` three times, then
     * `Water_Spout_Splash`, then the state is written and the bed turns wet
     * and sparkles.
     * The VFX runs before the write rather than after, because the write is
     * what redraws the yard — a splash that played over the redraw would be
     * hidden behind the new sprite half the time.
     *
     * Every refusal has a line. A watering can you do not own, a flower
     * already watered today and somebody else's garden are three different
     * facts, and a key that silently does nothing tells you none of them.
     */
    private async waterFlower(target: InteractTarget, origin: { x: number; y: number }): Promise<void> {
        if (this.wateringBusy) return;
        const room = this.interiorOpen ? this.viewRoom() : this.yardRoom();
        if (!room) return;
        this.wateringBusy = true;
        try {
            // Asked BEFORE the animation: pouring from a can you do not have
            // and then being told so is a worse refusal than a plain one.
            if (!(await this.garden.hasWateringCan())) {
                await this.sayLines(['story.home.garden.water.no-can']);
                return;
            }
            const cell = { x: target.item.x, y: target.item.y };
            const world = cellToWorld(origin, cell.x, cell.y);
            await this.playWateringVfx(target.item.instanceId, world.x + CELL_PX / 2, world.y + CELL_PX / 2);
            if (!this.scene.isActive()) return;

            const result = await this.garden.water(room.id, target.item.instanceId);
            if (!this.scene.isActive()) return;
            if (!result.ok) {
                await this.sayLines([WATER_REFUSAL_KEYS[result.reason]]);
                return;
            }
            this.gardenDay = result.dayKey;
            // Redraw for the wet soil and sparkle (and for a wilted flower's colour coming
            // back at the next roll, which the player has now earned).
            this.refreshInterior();
            await this.refreshYard();
        } finally {
            this.wateringBusy = false;
        }
    }

    /**
     * Three drops and a splash (doc 31 §2.1). Nothing is awaited that could
     * strand the player: every play is fire-and-forget inside the loader's
     * own "a missing sheet renders nothing" contract, and the whole sequence
     * is bounded by its own timers rather than by the animations completing.
     *
     * The 3D frames list it as one `water` effect on the piece for the whole
     * drops-and-splash span (`WATERING_SPAN_MS`), whichever sheets resolved:
     * a view draws its own drops.
     */
    private async playWateringVfx(instanceId: string, worldX: number, worldY: number): Promise<void> {
        this.startWalkEffect('water', instanceId, { x: worldX, y: worldY }, WATERING_SPAN_MS);
        const drop = this.particles.resolveParticleKey(WATERING.dropParticle);
        const splash = this.particles.resolveParticleKey(WATERING.splashParticle);
        // The shared timeline (`wateringPlays`), which the camp's 3D view
        // plays again from the frame: each play waits out its own start.
        let elapsedMs = 0;
        for (const play of wateringPlays(!!drop)) {
            if (play.atMs > elapsedMs) {
                await this.wait(play.atMs - elapsedMs);
                elapsedMs = play.atMs;
            }
            if (!this.scene.isActive()) return;
            const key = play.sheet === 'drop' ? drop : splash;
            if (key) void this.particles.playOnceAt(this, key, worldX + play.dx, worldY + play.dy);
        }
        // The splash is the last play: it is given its own span before the line.
        await this.wait(WATERING.splashMs);
    }

    /**
     * List a one-shot effect in the 3D frames for `ms` of the scene's clock,
     * the clock its 2D effect runs on. A restaging starts a fresh log
     * (`resetVisitState`), so an end whose timer died with the scene is
     * never missed.
     */
    private startWalkEffect(kind: WalkEffectKind, instanceId: string, at: { x: number; y: number }, ms: number): void {
        const id = this.walkEffects.start({ kind, instanceId, x: at.x, y: at.y });
        this.time.delayedCall(ms, () => this.walkEffects.end(id));
    }

    /**
     * An emote's particle played over the walker or a ghost here (gap 5 of
     * the 2026-11-18 parity audit): listed in the 3D frames for the sheet's
     * one play, at the speaker's feet and as far over them as 2D plays it,
     * so both 3D views play the same sheet over the same body.
     */
    protected override onEmoteParticle(speakerId: string, sheetKey: string, at: { x: number; y: number }): void {
        const sprite = this.chatBody(speakerId)?.sprite;
        // A sheet the manifest lacks plays nothing in 2D either.
        const ms = this.particleSheetMs(sheetKey);
        if (!sprite || ms === null || !this.scene.isActive()) return;
        const id = this.walkEffects.start({ kind: 'emote', x: sprite.x, y: sprite.y, sheet: sheetKey, lift: sprite.y - at.y });
        this.time.delayedCall(ms, () => this.walkEffects.end(id));
    }

    /** A scene-clock delay that dies with the scene (never a bare setTimeout). */
    private wait(ms: number): Promise<void> {
        return new Promise(resolve => {
            this.time.delayedCall(ms, resolve);
        });
    }

    /** Re-draw the room on screen, if one is. */
    private refreshInterior(): void {
        const room = this.viewRoom();
        if (this.houseSet && room) this.houseSet.refresh(room);
    }

    /** (Re)draw the yard. Cheap: the yard is 8×4 and slot-capped by tier. */
    private async refreshYard(stage?: StagingTicket): Promise<void> {
        const generation = this.stagingGeneration;
        const visit = districtArtVisit(this);
        if (!this.scene.isActive()) return;
        const pending = this.yardRoom();
        if (!pending || pending.placed.length === 0) {
            this.yardSet?.destroy();
            this.yardSet = undefined;
            return;
        }
        // Atlases first, exactly as the interior does it: the set draws
        // synchronously, so a flower whose sheet has not landed would be a
        // labelled box until something else happened to redraw the yard.
        await this.loadAnimatedProps(pending);
        if (!this.scene.isActive() || !visit() || generation !== this.stagingGeneration) return;
        // The stage's own first draw publishes nothing for a visit that has
        // since been begun or ended; the stage that replaces it draws that.
        if (stage && !this.stageOwns(stage)) return;
        // Re-read AFTER the await: two commits in quick succession put two
        // calls in flight, and whichever resumes last must not paint the
        // older of the two yards.
        const room = this.yardRoom();
        if (!room) return;
        if (this.yardSet) {
            this.yardSet.refresh(room);
            return;
        }
        this.yardSet = buildYardSet({
            scene: this,
            room,
            originX: this.yardOrigin.x,
            originY: this.yardOrigin.y,
            debug: this.debugMarkers,
            text: (x, y, text, size, overrides) => this.addDistrictText(x, y, text, size, overrides),
            nameOf: (def: FurnitureDef) => this.storyText(def.nameKey),
            propKey,
            animatedProp: (def: FurnitureDef) =>
                animatedPropHandle(this, this.sheetLoader, def.baseTexture),
            reducedMotion: this.prefersReducedMotion,
            shadow: this.shadowArt,
            gardenDay: () => this.gardenDay,
            sparkleArt: () => this.sparkleArt,
            flowerSway: this.flowerSway,
        });
    }

    /**
     * Keep the yard in step with the save and with the visit.
     *
     * Scene-lifetime, unlike the interior's `roomWatcher`, because the yard
     * is on screen the whole time you are on the plot: an editor commit made
     * inside the house has to be visible the moment you walk out of it.
     */
    private watchYard(): void {
        this.yardWatcher?.destroy();
        this.yardWatcher = this.sceneEffect(() => {
            // Read both sources so the effect re-runs for either.
            this.visits.snapshot();
            this.editor.rooms();
            this.editor.tier();
            this.terrains.house();
            this.terrains.heroTheme();
            this.terrains.def();
            // 2D-only mode coming or going (a failed camp view, a retry)
            // moves the ground and the pieces on screen.
            this.view2d.camp();
            untracked(() => {
                if (this.restageForTerrain('watcher')) return;
                const changed = this.structure?.id !== this.viewStructure().id;
                const origin = this.yardOrigin;
                this.refreshYardGeometry();
                if (origin.x !== this.yardOrigin.x || origin.y !== this.yardOrigin.y) {
                    this.yardSet?.destroy();
                    this.yardSet = undefined;
                }
                if (changed) void this.createStructure().catch(this.crashReports.reportRejection('PlotScene.createStructure'));
                else this.structureSprite?.setDepth(yardStructureDepth(yardDoorCell(this.yardSize()).y));
                void this.refreshYard().catch(this.crashReports.reportRejection('PlotScene.refreshYard'));
                this.refreshPropColliders();
                // A visit begun or ended on this same ground: a guest has no
                // pickups (`available()` is empty), the owner has theirs back.
                this.syncPickups();
                this.followLivePlots();
            });
        });
    }

    /** What the player put out here from the packs is solid as soon as it stands; whoever is inside it steps out to the door. */
    private watchYardPieces(): void {
        this.yardPieces.load();
        let before = this.yardPieces.walls();
        this.yardPiecesWatcher?.destroy();
        this.yardPiecesWatcher = this.sceneEffect(() => {
            const walls = this.yardPieces.walls();
            untracked(() => this.editor.setCoveredGround(coveredCells(walls, this.yardSize())));
            if (walls === before) return;
            before = walls;
            untracked(() => {
                this.returnSpotUnchecked = true;
                this.refreshPropColliders();
            });
        });
    }

    /**
     * Stand the pilot camp's props up as solid (ticket #3303 step 3), again on
     * every yard change: the house, the tier, the terrain or a piece moved.
     *
     * The same static-group path as the room's colliders
     * (`refreshRoomPhysics`): the old group goes, `buildColliders` stands the
     * new one up, and the walker is re-collided against it. Live in both
     * views at once, because the 3D view draws this walker. The house is only
     * solid while it is DRAWN (`createStructure` draws nothing for a sheet the
     * CDN does not carry), and `plotPropColliders` leaves any box walk-through
     * that would cut the door, a sign or the road home.
     */
    private refreshPropColliders(): void {
        const stale = this.propCollider;
        this.propCollider = undefined;
        releaseCollider(stale);
        this.propObstacles?.destroy(true, true);
        this.propObstacles = undefined;
        if (this.roomScene || !this.scene.isActive() || !hasPlotPropColliders(this.terrain.id)) {
            this.drawDressing([]);
            return;
        }
        this.standCampWalls();
        const house = this.viewStructure();
        const props = plotPropColliders({
            door: this.doorPoint(),
            // With the ground its 3D model stands on, at the size the camp's view stands it (owner 2026-11-21).
            house: this.sheetLoader.exists('objects', house.sheet) ? this.fittedHouse(house).house : null,
            placed: this.yardRoom()?.placed ?? [],
            besides: this.yardPieces.walls().map(({ minX, minZ, maxX, maxZ }) => ({
                x: this.yardOrigin.x + (minX + this.yardSize().w / 2) * CELL_PX,
                y: this.yardOrigin.y + (minZ + this.yardSize().h / 2) * CELL_PX,
                w: (maxX - minX) * CELL_PX,
                h: (maxZ - minZ) * CELL_PX,
            })),
            origin: this.yardOrigin,
            // With Sudowoodo's stall in, so a piece never closes the way round it.
            map: { colliders: this.campColliders(this.standingWalls ?? this.map.colliders), widthPx: this.map.widthPx, heightPx: this.map.heightPx },
            // The road's own arrival point, whichever door this visit came in by.
            spawn: this.map.anchors.get('spawn') ?? this.spawnPoint,
            // The sign, the pond and the friend plots' signs; the door is its own.
            stations: Object.entries(this.anchors)
                .filter((entry): entry is [string, MapPoint] => entry[0] !== 'door' && !!entry[1])
                .map(([, point]) => point),
            exit: this.exitRects.get('hub'),
            dressing: this.campDressing(),
        });
        // The stall's box stands with the props: solid in either view.
        const solid = this.anchors.wares ? [...props.colliders, waresStallCollider(this.anchors.wares)] : props.colliders;
        if (solid.length > 0) this.propObstacles = buildColliders(this, solid);
        this.attachPropCollider();
        this.settleReturnSpot();
        const standing = new Set(props.dressing.map(piece => piece.instanceId));
        this.drawDressing(this.campDressing().filter(item => standing.has(item.instanceId)));
    }

    /**
     * Back from the yard's Decorate onto the spot it was pressed on: if the
     * editor stood a solid piece (or a bigger house) there, the walker would
     * be inside its box, so they come out at the door instead, the one place
     * `plotPropColliders` always keeps open. Checked once, against the first
     * set of boxes the arrival stands up.
     */
    private settleReturnSpot(): void {
        if (!this.returnSpotUnchecked) return;
        this.returnSpotUnchecked = false;
        const sprite = this.player?.sprite;
        if (!sprite || !this.propObstacles || !this.physics.overlap(sprite, this.propObstacles)) return;
        const door = this.doorPoint();
        this.placeLeader(door.x, door.y + CELL_PX);
        this.player.face('down');
    }

    /**
     * The house as it stands on this camp (owner playtest 2026-11-21): the
     * ground its 3D model stands on (`houseModelFootprintPx`), for the model
     * the camp's view will stand (the owner's own structure's first,
     * `camp3dHouseModelId`), at the size that keeps every route open
     * (`fitHouseModel`). The walker collides with that ground in either
     * view, and the camp's view stands the model at that `scale`. Worked out
     * once per camp, structure and door: it reads the map, never the yard.
     */
    private fittedHouse(drawn: HouseDef): { readonly house: PlotHouse; readonly scale: number } {
        const intended = this.standingStructure();
        const id = camp3dHouseModelId({ structure: drawn.id, packModel: packHouseFor(this.homeLevel()), ...(intended.id !== drawn.id ? { intended: intended.id } : {}) });
        const door = this.doorPoint();
        const key = `${this.terrain.id}|${drawn.id}|${id}|${door.x},${door.y}`;
        if (this.houseFit?.key === key) return this.houseFit;
        const house: PlotHouse = { ...drawn, model: houseModelFootprintPx(id) };
        // Fitted on the camp's own map only: a room scene's map is the room.
        // The camp's stall counts whether or not it stands on this staging
        // (a visit shows none), so the house stands at one size on the camp.
        const stall = waresStallFor(this.terrain.id);
        const scale = !this.roomScene && hasPlotPropColliders(this.terrain.id) ? fitHouseModel({
            door,
            house,
            map: { colliders: stall ? [...this.map.colliders, waresStallCollider(stall)] : this.map.colliders, widthPx: this.map.widthPx, heightPx: this.map.heightPx },
            spawn: this.map.anchors.get('spawn') ?? this.spawnPoint,
            // The map's own walk-ups: a ground pickup comes and goes, the house's size does not.
            stations: [
                ...Object.entries(this.anchors)
                    .filter((entry): entry is [string, MapPoint] => entry[0] !== 'door' && entry[0] !== 'wares' && !!entry[1] && pickupNodeOf(entry[0]) === null)
                    .map(([, point]) => point),
                ...(stall ? [stall] : []),
            ],
            exit: this.exitRects.get('hub'),
        }) : 1;
        this.houseFit = { key, house: scaleHouseModel(house, scale), scale };
        return this.houseFit;
    }

    /** `fittedHouse`'s last answer and what it was for. */
    private houseFit?: { readonly key: string; readonly house: PlotHouse; readonly scale: number };

    /** The camp's walls (the map's own unless named), with Sudowoodo's stall's box while it stands. */
    private campColliders(walls = this.map.colliders): DistrictMapData['colliders'] {
        const at = this.anchors.wares;
        return at ? [...walls, waresStallCollider(at)] : walls;
    }

    /** `campWalls` while they stand in the map's walls' place; undefined, the map's own do. */
    private standingWalls?: DistrictMapData['colliders'];

    /**
     * Stand the camp's walls as its 3D view draws them (`campWalls`, owner
     * 2026-12-21: through a bush, over a low rock, up to the bank's foot),
     * in place of the map's, which are the painting's. A 2D-only plot
     * (`View2dOnlyService`) shows the painting, so it keeps the map's. Runs
     * with every refresh of the props, and rebuilds only on a change of the
     * two: a camp that fell back to 2D under the walker puts one standing on
     * ground the painting covers in trees out at the door.
     */
    private standCampWalls(): void {
        const walls = this.view2d.camp() ? undefined : campWalls(this.terrain.id);
        if (!this.obstacles || !walls === !this.standingWalls) return;
        this.standingWalls = walls;
        this.obstacles.destroy(true, true);
        this.obstacles = buildColliders(this, walls ?? this.map.colliders);
        this.attachPlayerCollider();
        if (!walls && this.player?.sprite && this.physics.overlap(this.player.sprite, this.obstacles)) {
            const door = this.doorPoint();
            this.placeLeader(door.x, door.y + CELL_PX);
        }
    }

    /** This camp's own pieces on the yard's grid at today's tier (`campDressingItems`). */
    private campDressing(): PlacedItem[] {
        return campDressingItems(this.terrain.id, this.yardSize());
    }

    /**
     * Draw the camp's own pieces that stand, as the yard draws a piece
     * (`drawPlacedItem`, its depth band), replacing what was drawn before.
     */
    private drawDressing(items: readonly PlacedItem[]): void {
        for (const object of this.dressingObjects) object.destroy();
        this.dressingObjects = [];
        const standing = this.dressingStanding = [...items];
        // Drawn with what is here now, and again with the pictures that come.
        if (items.length) {
            void this.loadPlacedArt(items).then(came => {
                if (came && this.dressingStanding === standing) this.drawDressing(standing);
            }).catch(this.crashReports.reportRejection('PlotScene.drawDressing'));
        }
        for (const item of items) {
            this.dressingObjects.push(...drawPlacedItem(item, {
                scene: this,
                origin: this.yardOrigin,
                depthFor: (def, _item, bottomRow) => yardPropDepth(def, bottomRow),
                animatedProp: (def: FurnitureDef) => animatedPropHandle(this, this.sheetLoader, def.baseTexture),
                reducedMotion: this.prefersReducedMotion,
                shadow: this.shadowArt,
                debug: this.debugMarkers,
                text: (x, y, text, size, overrides) => this.addDistrictText(x, y, text, size, overrides),
                nameOf: (def: FurnitureDef) => this.storyText(def.nameKey),
                propKey,
                labelDepth: yardStructureDepth(item.y) + 10,
            }));
        }
    }

    /** The map's collider, then ours: a rebuilt walker sprite needs both. */
    protected override attachPlayerCollider(): void {
        super.attachPlayerCollider();
        this.attachPropCollider();
    }

    private attachPropCollider(): void {
        const stale = this.propCollider;
        this.propCollider = undefined;
        releaseCollider(stale);
        if (!this.player?.sprite || !this.propObstacles) return;
        this.propCollider = this.physics.add.collider(this.player.sprite, this.propObstacles);
        // A walker sat on a yard bench is on that bench's box.
        if (this.sitting) this.propCollider.active = false;
    }

    /**
     * An Angular `effect` that cannot outlive this Phaser scene.
     *
     * The two are on different clocks and neither knows about the other. An
     * effect is scheduled by a SIGNAL write and flushed by Angular on its own
     * microtask, so one dirtied on the way out of a scene runs AFTER Phaser
     * has shut that scene down — and a shut-down scene has had its plugins
     * torn out from under it (`ArcadePhysics.shutdown()` sets `this.add =
     * null`, so `buildColliders`'s `scene.physics.add.staticGroup()` throws
     * "Cannot read properties of null"). That is exactly how leaving the
     * house after decorating crashed: `teardownInterior` threw partway
     * through, never reached `roomWatcher.destroy()`, and the surviving
     * watcher redrew a room whose scene no longer existed.
     *
     * The guard is the file's own `this.scene.isActive()` idiom, plus the
     * half a plain guard cannot do: an effect that finds its scene gone is
     * wrong FOREVER, not just this once, so it retires itself rather than
     * waiting for a teardown that has already been and gone. `injector` is
     * the app's — nothing else would ever collect these.
     */
    private sceneEffect(body: () => void): EffectRef {
        // Annotated, not inferred: the body names `ref`, and an inferred type
        // would be circular. The closure only ever RUNS after the assignment.
        const ref: EffectRef = effect(
            () => {
                if (!this.scene.isActive()) {
                    ref.destroy();
                    return;
                }
                body();
            },
            { injector: this.injector },
        );
        return ref;
    }

    /**
     * The plot y-sorts the leader itself (`updateYardWalkerDepth`), against
     * the YARD's origin rather than the map's, and has to keep the walker
     * where a chair or an open interior put them. Two handlers writing one
     * sprite's depth is a flicker, so the base class's map-wide sort (W8)
     * stands down here.
     */
    protected override updateWalkerDepth(): void {}

    /**
     * Y-sort the walker against the yard (doc 31 §2.3's "hub ambient-prop
     * depth rules", one step further: the hub draws its flowers over the
     * player, which a yard full of hedges and a house cannot afford).
     *
     * Only while a yard is actually drawn — with nothing placed, the leader
     * keeps the depth `PMDAnimationDriver` gave them and nothing about the
     * plot changes.
     */
    private updateYardWalkerDepth(): void {
        const sprite = this.player?.sprite;
        if (!sprite || this.sitting || this.interiorOpen) return;
        // Always, now — not "only when the yard has something in it".
        // Before W5a the plot had nothing tall on it but a 48px tent, so an
        // empty yard could leave the walker on `PMDAnimationDriver`'s own
        // depth of 10 and nothing looked wrong. There is a house standing in
        // the middle of the yard now, drawn in this band, and a walker left
        // at 10 would be behind it from every direction — including standing
        // at its own front door.
        const depth = yardWalkerDepth(this.yardOrigin.y, sprite.y);
        sprite.setDepth(depth);
        this.player.shadow?.setDepth(depth - 0.001);
    }

    // ─── walk-up interactions ───

    private anchorLabel(key: PlotAnchorKey): string {
        switch (key) {
            case 'door': {
                // Somebody else's door while visiting; a tent at tier 0 and a
                // doorway from the cabin on, at home (doc 22 §1.1)
                const visit = this.visits.visit();
                if (visit) {
                    return this.storyText('story.home.visit.door', { team: visit.teamName });
                }
                return this.storyText(
                    this.editor.tier() > 0 ? 'story.home.plot.door' : 'story.home.plot.tent',
                );
            }
            case 'sign':
                return this.storyText('story.home.visit.sign.label');
            case 'pond':
                return this.storyText('story.home.plot.pond.label');
            case 'wares':
                return this.storyText('story.home.plot.wares.label');
            default:
                return pickupNodeOf(key) !== null ? this.storyText(HOME_INTERACT.pickup.nameKey ?? CAMP_PICKUP_KEYS.verb) : '';
        }
    }

    /**
     * The walk-up anchors the CAMP actually has; the base class picks the
     * nearest within `BALANCE.walkUpPromptRadiusPx` and labels it through
     * `promptLabel`. Two on a dry camp, three on one with water.
     *
     * The yard's own furniture is deliberately NOT in this list. Its verbs are
     * a FALLBACK, not a competitor: the door and the sign are the way into the
     * house and off the plot (doc 31 §2.3), so an anchor in reach keeps the
     * key unless the walker is nearer the piece than the anchor — standing
     * at the door always gives the door (`nearerThanAnchor`).
     */
    protected override promptTargets(): DistrictPromptTarget[] {
        return (Object.entries(this.anchors) as [PlotAnchorKey, MapPoint][])
            .filter(([, point]) => !!point)
            .map(([key, point]): DistrictPromptTarget => ({ key, ...point }))
            // A pickup is a walk-up while it lies drawn on the ground.
            .concat([...this.pickupSprites.values()].map(({ node }) => ({
                key: pickupAnchorKey(node.id),
                x: node.x,
                y: node.y,
            })));
    }

    protected override promptLabel(key: string): string {
        return this.anchorLabel(key as PlotAnchorKey);
    }

    protected override interactionPrompt(label: string): string {
        return this.inputDevice.boundWorldPrompt(label, INPUT_ACTIONS.HOME_INTERACT);
    }

    /**
     * The plot's three extra prompt states, around the shared walk-up pass:
     * seated, inside the house, and standing in the yard. Each one either
     * replaces that pass (the first two are not walk-ups at all) or extends it
     * (the yard answers only when no anchor is in reach).
     *
     * There is one prompt object and one postupdate glue for all of them —
     * both the base class's.
     */
    protected override updatePrompt(): void {
        // Two of the three extra states name no place on the map, so they
        // keep the prompt on the player (see `promptAnchor`). Cleared here
        // rather than in each branch: the shared pass below sets it again
        // when an anchor IS in reach.
        this.promptAnchor = null;
        this.promptTarget = null;
        const sprite = this.player?.sprite;
        if (!sprite || !this.interactPrompt) return;

        // Carrying a dug-up flower, the key plants it in front of the walker.
        if (this.updateDigPrompt()) return;

        // Seated, the only thing on offer is standing up again, and every
        // input does it — so say that and nothing else.
        if (this.sitting) {
            this.interactPrompt
                .setText(this.interactionPrompt(this.storyText('story.home.interact.stand')))
                .setVisible(true);
            return;
        }

        if (this.interiorOpen) {
            this.nearestTarget = null;
            this.yardInteraction = this.yardSeat = undefined;
            const verb = this.interiorInteraction();
            // The front door says Leave and leads outside, always; an inner
            // door names the room it leads to (owner playtest 2026-11-21).
            const inner = this.atInnerDoor();
            const label = inner ? this.storyText(`story.home.room.go.${inner.to}`)
                : this.atDoor() ? this.storyText('story.home.plot.leave')
                : this.nearbyResident()?.label ?? (verb ? this.interactionLabel(verb) : '');
            // The piece the key reaches is what a 3D room outlines; the doorway and a resident are not pieces.
            if (verb && !inner && !this.atDoor() && !this.nearbyResident()) this.promptTarget = { kind: 'piece', instanceId: verb.target.item.instanceId };
            this.interactPrompt.setText(this.interactionPrompt(label))
                .setVisible(!!label && !this.isUiCaptured());
            return;
        }

        // Outside: the shared nearest-within-radius pass over the anchors.
        super.updatePrompt();
        const yard = this.yardInteractionAt(sprite.x, sprite.y);
        const seat = yard ? undefined : this.yardSeatAt(sprite.x, sprite.y);
        this.yardSeat = undefined;
        if (this.nearestTarget) {
            // An anchor in reach keeps the key — unless the walker is plainly
            // at a yard piece instead. A tier-1 yard (7x7, door in the middle)
            // lies largely inside the door's walkUpPromptRadiusPx, so
            // "anchor always wins" left every yard piece dead there (#3590).
            // Standing nearer the door than the piece still gives the door.
            const at = yard ? this.yardCellMiddle(yard.target.cell) : seat && this.yardToWorld((seat.minX + seat.maxX) / 2, (seat.minZ + seat.maxZ) / 2);
            if (!at || !this.nearerThanAnchor(at, sprite.x, sprite.y)) {
                this.yardInteraction = undefined;
                this.promptTarget = anchorPromptTarget(this.nearestTarget);
                return;
            }
            this.nearestTarget = null;
            this.promptAnchor = null;
        }
        // Nothing authored within reach, or a yard piece nearer than it: the
        // yard's own furniture answers for the key.
        this.yardInteraction = yard;
        if (this.yardInteraction) {
            this.promptTarget = { kind: 'piece', instanceId: this.yardInteraction.target.item.instanceId };
            this.interactPrompt
                .setText(this.interactionPrompt(this.interactionLabel(this.yardInteraction)))
                .setVisible(true);
        } else if (seat) {
            this.yardSeat = seat;
            this.interactPrompt.setText(this.interactionPrompt(this.storyText('story.home.interact.verb.sit'))).setVisible(true);
        }
    }

    /**
     * The base as the scene built it, for a probe (`__pmdTestApi.plotBase()`,
     * doc 33 §3 W5a's verification).
     *
     * Reports the DECISIONS — which camp, where its three anchors landed, the
     * structure standing on it, and the yard's grid with how much of it the
     * ground refuses — rather than the picture. A Playwright spec asserting
     * "I picked the forest and arrived at its house" would otherwise have to
     * read a painting off a canvas and infer a terrain from its colours.
     */
    debugBase(): {
        terrain: string;
        bgm: string;
        water: boolean;
        house: string | null;
        houseDrawn: boolean;
        /**
         * How the latest structure draw ended (`createStructure`): why a
         * house is not standing, when it is not. A spec's failed
         * `houseDrawn` poll prints it with the rest of the base.
         */
        houseOutcome: StructureOutcome | 'none';
        door: MapPoint | null;
        /**
         * Where this camp DECLARES the player arrives, straight off the
         * descriptor.
         *
         * Exposed so a spec can assert "the player landed where this camp says"
         * instead of carrying a copy of the coordinate. Copies go stale: the
         * reciprocal-arrivals change moved every camp's spawn, the unit specs
         * moved with it, and the e2e spec kept asserting the old forest point
         * — which nothing noticed, because automated agent jobs do not run e2e.
         */
        spawn: MapPoint;
        anchors: Record<string, MapPoint>;
        /**
         * The camp's exit rects, straight off its map — `hub` being the road
         * home.
         *
         * Same reason `spawn` is here: a spec that carries a copy of where
         * the way out is goes stale the day the camps move, and this one did.
         * The e2e walk used to head SOUTH out of the forest camp; the road
         * home has been on its EAST side since the camps were re-cut, so the
         * walker spent its whole budget against the southern tree line while
         * every unit spec stayed green. Read the rect, walk at the rect.
         */
        exits: Record<string, MapRect>;
        yard: { origin: MapPoint; w: number; h: number; blocked: number; placed: number };
        /**
         * Sudowoodo's stall as drawn (`createWaresStall`): its point, and
         * which of its pieces are on the display list (the two sheets and
         * the keeper's sprite, a CDN fetch). Null where none stands.
         */
        wares: { at: MapPoint; back: boolean; counter: boolean; keeper: boolean } | null;
    } {
        const size = this.yardSize();
        return {
            terrain: this.terrain.id,
            bgm: this.descriptor.bgm,
            water: this.terrain.water,
            house: this.structure?.id ?? null,
            houseDrawn: !!this.structureSprite,
            houseOutcome: this.structureOutcome,
            door: this.anchors.door ? { ...this.anchors.door } : null,
            spawn: { ...this.descriptor.spawnDefault },
            anchors: Object.fromEntries(
                (Object.entries(this.anchors) as [PlotAnchorKey, MapPoint][])
                    .filter(([, point]) => !!point)
                    .map(([key, point]) => [key, { ...point }]),
            ),
            exits: Object.fromEntries(
                [...this.exitRects].map(([name, rect]) => [name, { ...rect }]),
            ),
            wares: this.anchors.wares ? {
                at: { ...this.anchors.wares },
                back: !!this.waresStall?.back?.scene,
                counter: !!this.waresStall?.counter?.scene,
                keeper: !!this.waresStall?.keeper?.sprite.scene,
            } : null,
            yard: {
                origin: { ...this.yardOrigin },
                w: size.w,
                h: size.h,
                blocked: this.editor.blockedGround().size,
                placed: this.yardRoom()?.placed.length ?? 0,
            },
        };
    }

    /**
     * Which yard cells (grid coordinates, off the grid allowed) the walker
     * can stand on, its feet box on the cell's centre, on ground joined to
     * where it stands now (`yardCellsWalkable`), against what it bumps into
     * here: the map's obstacles and the plot's prop boxes, the house and
     * every standing yard piece (`propObstacles`). For
     * `__pmdTestApi.plotYardWalkable` (#4606). Null with no map or walker.
     */
    debugYardWalkable(cells: readonly YardCell[]): boolean[] | null {
        const sprite = this.player?.sprite;
        if (!this.obstacles || !this.map || !sprite) return null;
        return yardCellsWalkable(cells, {
            origin: this.yardOrigin,
            colliders: [
                ...obstacleShapes(this.obstacles.getChildren()),
                ...obstacleShapes(this.propObstacles?.getChildren() ?? []),
            ],
            width: this.map.widthPx,
            height: this.map.heightPx,
            home: { x: sprite.x, y: sprite.y },
        });
    }

    /**
     * What the interact key would do right now, for a probe
     * (`__pmdTestApi.homeInteract()`, doc 11).
     *
     * Reports the RESOLVED verb rather than a screenshot of the prompt: a
     * Playwright spec asserting "pressing E here sits down" wants the
     * decision, and the prompt text is the same decision rendered.
     */
    debugHomeInteract(): {
        where: 'interior' | 'yard' | 'none';
        /** Whether a room is on screen at all — the first thing to check. */
        inside: boolean;
        /** The room the verbs are being resolved against, or null. */
        roomId: string | null;
        cursor: { x: number; y: number };
        verb: string | null;
        furnitureId: string | null;
        adjacent: boolean;
        refused: boolean;
        sitting: boolean;
        /** The interact key would be SWALLOWED right now — see the getter. */
        swallowed: boolean;
        /** Somebody is standing on the pointed cell and gets the key first. */
        residentUnderCursor: boolean;
        yardOrigin: { x: number; y: number };
        yardPieces: number;
        /**
         * The door to the other room (`innerDoorOf`): the step to stand on,
         * the way to walk into it, the back-wall cell it is drawn on (the
         * main room's) and the room it leads to. Null without one.
         */
        innerDoor: { at: { x: number; y: number }; intent: 'up' | 'down'; wall: { x: number; y: number } | null; to: string } | null;
        /** The cell the walker stands on in a room, or null outside. */
        walkerCell: { x: number; y: number } | null;
        /**
         * Where the last inner door gave the walker back (the room and the
         * cell at the unlock), or null before one has (`innerDoorArrival`).
         */
        doorArrival: { roomId: string; cell: { x: number; y: number } } | null;
    } {
        const interaction = this.interiorOpen
            ? this.interiorInteraction()
            : this.yardInteraction;
        const room = this.interiorOpen ? this.viewRoom() : this.yardRoom();
        const cursor = this.cursorCell();
        const inner = this.interiorOpen ? this.innerDoor() : null;
        return {
            where: interaction ? (this.interiorOpen ? 'interior' : 'yard') : 'none',
            inside: this.interiorOpen,
            roomId: room?.id ?? null,
            cursor: { ...cursor },
            verb: interaction?.target.verb.verb ?? null,
            furnitureId: interaction?.target.item.furnitureId ?? null,
            adjacent: interaction?.target.adjacent ?? false,
            refused: interaction?.kind === 'refused',
            sitting: !!this.sitting,
            swallowed: this.interactSwallowed,
            residentUnderCursor: this.houseOpen && !!this.nearbyResident(),
            yardOrigin: { ...this.yardOrigin },
            yardPieces: this.yardSet?.count() ?? 0,
            innerDoor: inner ? { at: { ...inner.at }, intent: inner.intent, wall: inner.wall ? { ...inner.wall } : null, to: inner.to } : null,
            walkerCell: this.interiorOpen && this.player?.sprite
                ? worldToCell(this.houseOrigin, this.player.sprite.x, this.player.sprite.y)
                : null,
            doorArrival: this.innerDoorArrival
                ? { roomId: this.innerDoorArrival.roomId, cell: { ...this.innerDoorArrival.cell } }
                : null,
        };
    }

    /**
     * True while a press of the interact key would be SWALLOWED rather than
     * acted on — every early return in `interact()`, plus the two grace
     * windows that exist so a press cannot both open a thing and close it.
     *
     * This is here so a probe can WAIT for the key to mean something instead
     * of sleeping for longer than the guard and hoping (doc 11). The guards
     * are wall-clock (`interiorEnteredAt`'s 400ms, `sitting.at`'s 250ms) but
     * they are measured from a moment a Playwright spec cannot see, so
     * "sleep 700ms and press" is a race against whatever else the loaded box
     * put between the door opening and the press — which is how
     * `furniture-anchoring`'s sit case failed at `--workers=4` and passed
     * alone.
     *
     * A room still to be staged counts as one. When the editor closes on
     * another room, `updateRoomWalker` picks the player's own again and the
     * room watcher restages it a beat later; between the two, `homeInteract()`
     * already names that room while the walker stands on the old one's
     * floor, where the key finds no door (`base-terrain`, nightly 2026-12-21).
     */
    private get interactSwallowed(): boolean {
        // Seated, the ONLY thing any key does is stand up, and the keydown
        // handler asks that first — so the seat grace is the whole answer.
        if (this.sitting) return Date.now() - this.sitting.at < STAND_UP_GRACE_MS;
        if (this.dialogBusy || this.departing || this.visitBusy || this.isUiCaptured()) return true;
        if (!this.interiorOpen) return false;
        return !this.sameShape(this.viewRoom() ?? tentRoom()) ||
            Date.now() - this.interiorEnteredAt <= INTERIOR_DOOR_GUARD_MS;
    }

    /**
     * The garden as the scene sees it, for a probe (doc 31 §2.1, D4).
     *
     * Reports the DECISIONS — the day pointer, every flower's genotype, stage
     * and watering, and what the last roll did — rather than the picture. A
     * Playwright spec asserting "the pair bred a seed" would otherwise have to
     * read a tint off a canvas and infer a genotype from it, which is a spec
     * about the renderer wearing a spec about genetics.
     */
    debugGarden(): {
        dayKey: string | null;
        flowers: ReturnType<GardenService['gardenState']>;
        lastRoll: {
            rolled: boolean;
            dayKey: string;
            events: { kind: string; species: string; colour: string | null }[];
            firstBlooms: { species: string; colour: string }[];
            tickets: number;
            completed: string[];
            rained: boolean;
        } | null;
    } {
        return {
            dayKey: this.gardenDay ?? null,
            flowers: this.garden.gardenState(),
            lastRoll: this.lastRoll
                ? {
                      rolled: this.lastRoll.rolled,
                      dayKey: this.lastRoll.dayKey,
                      events: this.lastRoll.events.map(event => ({
                          kind: event.kind,
                          species: event.species,
                          colour: event.colour ?? null,
                      })),
                      firstBlooms: this.lastRoll.firstBlooms.map(entry => ({ ...entry })),
                      tickets: this.lastRoll.tickets,
                      completed: [...this.lastRoll.completed],
                      rained: this.lastRoll.rained,
                  }
                : null,
        };
    }

    /**
     * The ground pickups as the scene drew them, for a probe
     * (`__pmdTestApi.campPickups()`, ticket #3303 step 6): each node's id,
     * material and point, the anchor a walk-up would press.
     */
    debugPickups(): (WalkPickupFrame & { qty: number; anchor: string })[] {
        return [...this.pickupSprites.values()].map(({ node }) => ({
            id: node.id,
            itemId: node.itemId,
            qty: node.qty,
            x: node.x,
            y: node.y,
            anchor: pickupAnchorKey(node.id),
        }));
    }

    /**
     * Press one pickup without walking to it (`__pmdTestApi.takeCampPickup`):
     * the real `takePickup`, so the same refusals, sound, line and redraw.
     * Resolves to the take's answer, or null when none was asked.
     */
    debugTakePickup(nodeId: string): Promise<PickupTakeResult | null> {
        return this.takePickup(nodeId);
    }

    /**
     * Sleep one night without the bed, the confirm dialog or the fade — the
     * probe's equivalent of `openHubStation` (doc 11). Stamps the day exactly
     * as `sleepHere` does and returns what the roll found, so a spec can
     * advance the garden in one call and assert on the result.
     */
    async debugSleep(): Promise<ReturnType<PlotScene['debugGarden']>> {
        const { advanced } = await this.records.recordHomeSleep();
        if (advanced) {
            const report = await this.garden.rollForSleep();
            this.gardenDay = report.dayKey;
            this.lastRoll = report;
            // Redraw, as `debugAdvanceGardenDay` does: a night that changed
            // the garden and left yesterday's picture on screen is a probe
            // (and a debug-menu click) that cannot see its own result.
            this.refreshInterior();
            await this.refreshYard();
            await this.refreshPickups();
        }
        return this.debugGarden();
    }

    /**
     * Plant the `?debug` starter garden in the yard (owner request
     * 2026-09-20) — the reachability half of "I cannot see the watering
     * mechanic".
     *
     * A fresh save's route to a flower is: earn the plot beat, buy four
     * deeds, buy beds at Wares, open the editor and place them, buy a can.
     * That is a long way to go to find out whether watering draws anything,
     * and the debug menu's Base-building block stopped one step short of it.
     * This puts `BALANCE.debugStarterGarden` into the first yard cells, in
     * reading order, that `validatePlacement` takes (`starterGardenPlacements`),
     * which — because `flowersTouch` is the 8-neighbourhood
     * — leaves each species' beds touching and therefore able to CROSS, not
     * merely clone.
     *
     * Everything else is the real path: `initialFlowerState` is the same
     * stamp a bought bed gets (bloomed, watered today, so they breed at the
     * FIRST roll after this one), `applyRooms` is the editor's own write, and
     * the slot cap is the tier's. Refuses on somebody else's plot (MP-1) and
     * when the yard is full, out loud, rather than silently planting nothing.
     */
    async debugPlantGarden(
        rows: readonly { furnitureId: string; count: number }[] = BALANCE.debugStarterGarden,
    ): Promise<{ planted: number; reason?: string }> {
        if (this.visits.readOnly()) return { planted: 0, reason: 'visiting' };
        if (!this.yardRoom()) return { planted: 0, reason: 'no-yard' };
        const day = this.gardenDay ?? (await this.garden.today());
        if (!this.scene.isActive()) return { planted: 0, reason: 'left-the-plot' };
        // The yard as it stands after the await, not as it stood before it.
        const room = this.savedYardRoom();
        if (!room) return { planted: 0, reason: 'no-yard' };
        // Through `validatePlacement`, like any placement: a bed the write
        // took and the validator refuses is one the next load evicts.
        const planted = starterGardenPlacements({
            room,
            tier: this.editor.tier(),
            blocked: this.editor.closedGround(),
            rows,
        }).map(bed => plantedFlower(bed, day));
        if (planted.length === 0) return { planted: 0, reason: 'no-room' };
        await this.editor.applyRooms([{ ...room, placed: [...room.placed, ...planted] }]);
        if (!this.scene.isActive()) return { planted: planted.length };
        await this.refreshYard();
        return { planted: planted.length };
    }

    /**
     * Redraw the garden after a write made behind the scene's back (the F3
     * Garden panel's water-all and reset go through `GardenService`), and
     * take a roll's report as the scene's own when one is handed in — the
     * same three refreshes `debugAdvanceGardenDay` makes.
     */
    async debugShowGarden(report?: GardenRollReport): Promise<ReturnType<PlotScene['debugGarden']>> {
        if (report) {
            this.gardenDay = report.dayKey;
            this.lastRoll = report;
        } else {
            this.gardenDay = await this.garden.today();
        }
        if (!this.scene.isActive()) return this.debugGarden();
        this.refreshInterior();
        await this.refreshYard();
        await this.refreshPickups();
        return this.debugGarden();
    }

    /** Advance a day for the ?debug probe without changing the real daily clock. */
    async debugAdvanceGardenDay(): Promise<ReturnType<PlotScene['debugGarden']>> {
        const report = await this.garden.debugAdvanceDay();
        this.gardenDay = report.dayKey;
        this.lastRoll = report;
        this.refreshInterior();
        await this.refreshYard();
        await this.refreshPickups();
        return this.debugGarden();
    }

    /**
     * "Sit", "Read" … — or the piece's name when the verb will refuse, or
     * when the verb has no name of its own (a game table: "Chess Table").
     */
    private interactionLabel(interaction: HomeInteraction): string {
        if (interaction.kind !== 'verb') return this.storyText(interaction.target.def.nameKey);
        const verb = interaction.target.verb;
        if (verb.verb === 'water' && verb.nameKey !== 'story.home.interact.verb.harvest') {
            return this.waterLabel(interaction.target.item);
        }
        return this.storyText(verb.nameKey ?? interaction.target.def.nameKey);
    }

    /**
     * What the prompt says over a flower — the cheapest legibility the
     * garden has, and the only one that reaches a screen reader's route
     * (the prompt is the one piece of garden state rendered as WORDS).
     *
     * Three states, because three different things happen if you press:
     * "Water" pours, "Watered" refuses with `already-watered`, and a wilting
     * bed is the one case where NOT pressing costs you the plant tomorrow
     * (`flowerDeathDays`). Reading them off `flowerLook` rather than off the
     * raw state keeps this and the on-screen mark answering out of one
     * function — a prompt that said "Watered" over a flower drawn dry would
     * be worse than either. Since #4607 it adds the stage ("Water · Sprout",
     * "Watered · In bloom"), and a crop bed reads its own water stamp
     * (`gardenWaterPrompt`).
     */
    private waterLabel(item: PlacedItem): string {
        const phrase = gardenWaterPrompt(item, this.gardenDay);
        if (!phrase) return this.storyText('story.home.interact.verb.water');
        return renderGardenPhrase(phrase, (key, params) => this.storyText(key, params));
    }

    /** A click or a tap on the prompt: what `HOME_INTERACT` does (`DistrictScene.pressPrompt`). */
    protected override pressPrompt(): void {
        if (!this.interactPrompt?.visible) return;
        this.interact();
    }

    private interact(): void {
        const refused = doorPressRefusal({
            departing: () => this.departing,
            dialogBusy: () => this.dialogBusy,
            // A visit in flight owns the scene; `sayLines` clears `dialogBusy`
            // between its own lines, so this is the term that actually holds.
            visitBusy: () => this.visitBusy,
            // While the editor owns input, Enter is the editor's (doc 22 §5.5)
            editorOpen: () => this.editor.open(),
            uiCaptured: () => this.isUiCaptured(),
        });
        if (refused) {
            this.noteRefusedDoorPress(refused);
            return;
        }
        // Carrying a dug-up flower (v2): the key sets it down, nothing else.
        if (this.digging) {
            void this.setDownDug();
            return;
        }
        if (this.interiorOpen) {
            // The keypress that opened the door must not instantly close it
            if (Date.now() - this.interiorEnteredAt <= INTERIOR_DOOR_GUARD_MS) return;
            const inner = this.atInnerDoor();
            interactInRoom({
                atDoor: !!inner || this.atDoor(),
                leave: () => {
                    if (inner) void this.walkThroughInnerDoor().catch(this.crashReports.reportRejection('PlotScene.walkThroughInnerDoor'));
                    else void this.leaveInterior().catch(this.crashReports.reportRejection('PlotScene.leaveInterior'));
                },
                talk: () => this.houseOpen && this.talkToResidentUnderCursor(),
                useFurniture: () => { if (this.houseOpen) this.dispatch(this.interiorInteraction(), this.houseOrigin); },
            });
            return;
        }
        if (this.nearestTarget && this.openAnchor(this.nearestTarget)) return;
        // Outside, with no anchor in reach: the yard's own furniture answers.
        if (this.yardSeat) {
            this.sitOutside(this.yardSeat);
            return;
        }
        this.dispatch(this.yardInteraction, this.yardOrigin);
    }

    /**
     * The interact key was refused by `guard`: when the walker stands on the
     * front door inside, that is a door that did not open, so it is recorded
     * for the next crash report, once per room visit (#6016, "sometimes
     * impossible to leave the house"). Nothing is said to the player.
     */
    private noteRefusedDoorPress(guard: DoorPressGuard): void {
        if (!this.interiorOpen || this.doorRefusalNoted === this.stagingGeneration || !this.atDoor()) return;
        this.doorRefusalNoted = this.stagingGeneration;
        this.crashReports.addBreadcrumb(doorRefusalBreadcrumb(guard, Date.now()));
    }

    /**
     * What walking up to one of the camp's own points and pressing E does —
     * `DistrictScene`'s hook, so `__pmdTestApi.openDistrictStation` runs the
     * plot's real handler instead of
     * the base class's no-op.
     */
    protected override async openStation(key: string): Promise<void> {
        this.openAnchor(key);
    }

    /** Open the anchor named `key`; false when it is not one of the camp's. */
    private openAnchor(key: string): boolean {
        // The road home, when it is the nearest walk-up (`DistrictScene.updatePrompt`).
        const exitName = exitNameOfPromptKey(key);
        if (exitName !== null) {
            this.leaveBy(exitName);
            return true;
        }
        switch (key) {
            case 'door':
                // The house's own door: no slot's view rides along (`enterLot`).
                this.friendPlots.lot.set(null);
                void (this.livesInPacks() ? this.enterPackHome() : this.visitsInPacks() ? this.visitPackHome() : this.enterInterior());
                return true;
            case 'sign':
                void this.openSign();
                return true;
            case 'pond':
                void this.sayLines(['story.home.plot.pond.1']);
                return true;
            case 'wares':
                // Sudowoodo's counter: the shop the square's `wareshop` row
                // opened until 2026-11-21, by its key (the dialog is the
                // town's), so the same shelves, stock, prices and ground.
                if (!this.anchors.wares) return false;
                void this.openWares().catch(this.crashReports.reportRejection('PlotScene.openWares'));
                return true;
        }
        const nodeId = pickupNodeOf(key);
        if (nodeId !== null) {
            void this.takePickup(nodeId).catch(this.crashReports.reportRejection('PlotScene.takePickup'));
            return true;
        }
        return false;
    }

    // ─── ground pickups (ticket #3303, step 6) ───

    /**
     * Re-read the stamps and the garden's day (`CampPickupsService.refresh`,
     * a read that writes nothing) and redraw. The plot stages with one and
     * every day roll ends in one, which is how a taken node grows back.
     */
    private async refreshPickups(): Promise<void> {
        if (this.roomScene || this.mapPreview.active()) return;
        const visit = this.stagingGeneration;
        await this.campPickups.refresh();
        if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
        this.syncPickups();
    }

    /**
     * Make the drawn pickups match `available()`: a node that went (taken,
     * or a visit begun) loses its sprite and with it its anchor, and a node
     * that came back (a new day, home again) is drawn. Idempotent.
     */
    private syncPickups(): void {
        if (this.roomScene || !this.scene.isActive()) return;
        // The saved camp's nodes lie on the saved camp only: in 2D-only mode
        // the ground on screen may be the default camp, where they do not.
        const nodes = this.view2d.camp() && this.terrain.id !== this.terrains.terrain() ? [] : this.campPickups.available();
        const lying = new Set(nodes.map(node => node.id));
        for (const [id, drawn] of this.pickupSprites) {
            if (lying.has(id)) continue;
            drawn.sprite.destroy();
            this.pickupSprites.delete(id);
        }
        for (const node of nodes) {
            if (!this.pickupSprites.has(node.id)) {
                this.pickupSprites.set(node.id, { node, sprite: this.drawPickup(node) });
            }
        }
    }

    /** One node on the ground: its material's `item/` sprite, or a disc when that did not load. */
    private drawPickup(node: CampPickupNode): PickupSprite {
        const depth = yardWalkerDepth(this.yardOrigin.y, node.y) - PICKUP_UNDER_WALKER;
        const texture = getItemDef(node.itemId)?.texture;
        if (texture && this.textures.exists(texture)) {
            return this.add.image(node.x, node.y, texture).setDepth(depth);
        }
        return this.add.circle(node.x, node.y, PICKUP_STAND_IN.radius, PICKUP_STAND_IN.colour).setDepth(depth);
    }

    /** The drawn pickups, as the camp's 3D view lists them (`PlotFrame.pickups`). */
    private drawnPickups(): WalkPickupFrame[] {
        return [...this.pickupSprites.values()].map(({ node }) => ({
            id: node.id,
            itemId: node.itemId,
            x: node.x,
            y: node.y,
        }));
    }

    /**
     * The `pickup` verb: take the node, play its sound, say what was
     * gathered, and the sprite goes. Resolves to what the take answered, or
     * null when nothing was asked of the service (a visitor, a take already
     * in flight, a plot left meanwhile).
     *
     * A visitor is refused out loud by `HOME_INTERACT.pickup`'s own rule
     * (MP-1): a guest is shown no pickups, but a stale prompt or a probe can
     * still press one, and a key that does nothing reads as a broken one. So
     * is a node that is not there to take (`regrowing`). The take's line is
     * said, not awaited: the dialog's own lock holds the next press.
     */
    private async takePickup(nodeId: string): Promise<PickupTakeResult | null> {
        const refusal = visitorRefusal('pickup', this.visits.readOnly());
        if (refusal) {
            void this.sayLines([refusal]);
            return null;
        }
        if (this.pickupBusy) return null;
        const visit = this.stagingGeneration;
        this.pickupBusy = true;
        try {
            const result = await this.campPickups.take(nodeId);
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return null;
            this.syncPickups();
            if (!result.ok) {
                void this.sayLines([result.reason === 'visiting' ? VISITOR_REFUSAL_KEY : CAMP_PICKUP_KEYS.regrowing]);
                return result;
            }
            const sound = pickupSfxFor(result.node.itemId);
            void this.battleSfx.play(sound.key, { volume: sound.volume });
            void this.sayTexts([this.storyText(CAMP_PICKUP_KEYS.taken, {
                item: this.itemText(result.node.itemId),
                qty: String(result.node.qty),
            })]);
            return result;
        } finally {
            this.pickupBusy = false;
        }
    }

    // ─── friend plots (doc 22 §6.4, ticket #2018) ───

    /**
     * Whose road the slots on screen belong to. At home they are mine — a
     * guest's too, whose sign then says to sign in. On an account visit they
     * are the host's, by account id. A live or model visit has no account
     * road behind it, so it shows no slots at all rather than signs that
     * could never be read.
     */
    private plotHost(): FriendPlotHost | null {
        const visit = this.visits.visit();
        if (!visit) return { mine: true };
        // A live host who is signed in sends its road with its house
        // (`homeSnap.plots`, doc 22 §6.4): the slots are on that account.
        if (visit.kind === 'live') {
            const plots = visit.snapshot?.plots;
            return plots ? { mine: false, userId: plots.host, teamName: visit.teamName } : null;
        }
        if (visit.kind !== 'async') return null;
        const userId = visit.owner?.userId ?? Number(visit.plotKey.replace(/^async:/, ''));
        if (!Number.isSafeInteger(userId) || userId <= 0) return null;
        return { mine: false, userId, teamName: visit.owner ? friendCardName(visit.owner) : visit.teamName };
    }

    /** Read the host's three slots, for the road sign's Friend plots list and a slot's sign. */
    private async loadFriendPlots(stage?: StagingTicket): Promise<void> {
        const host = this.plotHost();
        const ticket = ++this.plotReadTicket;
        // Once per staging, my deeds too — for the loan (doc 22 §6.4): what
        // stands on a friend's plot is not free to place at home, and the
        // list is kept offline for when this read cannot be made.
        if (stage) void this.friendPlots.refreshDeeds().catch(this.crashReports.reportRejection('PlotScene.refreshDeeds'));
        const live = this.livePlots();
        const read = !host ? null
            : live && !host.mine ? await this.livePlotRead(host.userId, live.plots)
                : await this.friendPlots.plots(host.mine ? 'mine' : host.userId);
        if (ticket !== this.plotReadTicket || !this.scene.isActive()) return;
        if (stage && !this.stageOwns(stage)) return;
        this.plotRead = read;
    }

    /** A live host's road as its latest `homeSnap` carried it; undefined on any other visit. */
    private livePlots() {
        const visit = this.visits.visit();
        return visit?.kind === 'live' ? visit.snapshot?.plots : undefined;
    }

    /**
     * A live host's slots as its `homeSnap` drew them, with the server's
     * `viewer` block beside them (read once per visit). Offline, the viewer
     * is what the slots themselves can say — which slot is mine — and
     * nobody is offered a purchase the server has not agreed to.
     */
    private async livePlotRead(host: number, plots: FriendPlot[]): Promise<FriendPlotsRead> {
        const operation = this.visits.operation();
        if (this.liveViewer?.operation !== operation) {
            const read = await this.friendPlots.plots(host);
            if (read.ok) this.liveViewer = { operation, viewer: read.viewer };
        }
        const me = this.friendPlots.viewerId();
        const viewer = this.liveViewer?.operation === operation ? this.liveViewer.viewer : {
            isFriend: false,
            canBuy: false,
            ownedSlot: plots.find(plot => plot.owner !== null && plot.owner.userId === me)?.slot ?? null,
        };
        return { ok: true, plots, viewer };
    }

    /**
     * A live host re-sent its road (a deed holder saved, a sign sold, a
     * permission changed): the list follows it. The first copy is the
     * staging's own read, so only a CHANGE reads it again.
     */
    private followLivePlots(): void {
        const plots = this.livePlots();
        const previous = this.signedLivePlots;
        this.signedLivePlots = plots;
        if (previous === undefined || previous === plots || this.roomScene) return;
        void this.loadFriendPlots().catch(this.crashReports.reportRejection('PlotScene.loadFriendPlots'));
    }

    /** The slot as last read; null when unsold or unknown. */
    private plotOwnerName(slot: number): string | null {
        const plot = this.plotRead?.ok ? this.plotRead.plots.find(row => row.slot === slot) : undefined;
        return plot?.owner ? friendCardName(plot.owner) : null;
    }

    private plotSignLabel(slot: number): string {
        const owner = this.plotOwnerName(slot);
        return owner
            ? this.storyText('story.home.plots.sign.owned', { team: owner })
            : this.storyText('story.home.plots.sign.for-sale', { slot: String(slot + 1) });
    }

    /**
     * The road sign's Friend plots list (owner 2026-11-24): the three slots
     * as rows of the sign's own story box, each saying what it is now ("For
     * sale: plot 2", or the holder's team), and Back. A row opens that slot's
     * sign (`openPlotSign`); a sign closed with nothing done (its X, B or
     * Escape) comes back to the list, read again, so a deed bought or an
     * eviction shows. Resolves true for Back, which returns to the road
     * sign's question, and false once anything else ended the list.
     *
     * A read that failed is retried first, so a list opened after signing in
     * (or after the network came back) says what is true now.
     */
    private async openPlotList(): Promise<boolean> {
        for (;;) {
            if (!this.plotHost() || this.visitBusy || this.dialogBusy) return false;
            this.dialogBusy = true;
            let pick: string | undefined;
            try {
                if (!this.plotRead?.ok) await this.loadFriendPlots();
                if (!this.scene.isActive()) return false;
                const answer = await this.sayStory([{
                    text: this.storyText('story.camp.sign.plots-prompt'),
                    choice: {
                        id: PLOT_LIST_CHOICE,
                        options: [
                            ...FRIEND_PLOT_SLOTS.map(slot => ({ key: String(slot), label: this.plotSignLabel(slot) })),
                            { key: PLOT_LIST_BACK, label: this.storyText('story.camp.sign.back') },
                        ],
                    },
                }]);
                pick = answer[PLOT_LIST_CHOICE];
            } finally {
                this.dialogBusy = false;
            }
            if (!this.scene.isActive() || pick === undefined) return false;
            if (pick === PLOT_LIST_BACK) return true;
            const slot = Number(pick);
            if (!FRIEND_PLOT_SLOTS.includes(slot)) return false;
            if (!(await this.openPlotSign(slot))) return false;
        }
    }

    /**
     * Read one slot's sign, from the road sign's Friend plots list. Anything
     * the sign changed is read back from the server, never patched in
     * locally. Resolves true when the sign was closed with nothing to do
     * after it (its X, B or Escape), which is the list's cue to come back.
     */
    private async openPlotSign(slot: number): Promise<boolean> {
        const host = this.plotHost();
        if (!host || this.visitBusy || this.dialogBusy) return false;
        this.dialogBusy = true;
        try {
            if (!this.plotRead?.ok) await this.loadFriendPlots();
            if (!this.scene.isActive()) return false;
            const ref = this.dialogService.open<FriendPlotSignDialogComponent, FriendPlotSignData, FriendPlotSignResult>(
                FriendPlotSignDialogComponent,
                { data: { host, slot, read: this.plotRead }, backdropClass: 'cdk-overlay-transparent-backdrop' },
            );
            // The X, B and Escape close with no result, and the CDK drops its
            // instance on close: hold the sign to ask it what moved.
            const sign = ref.componentInstance;
            const result = await firstValueFrom(ref.closed, { defaultValue: undefined });
            if (!this.scene.isActive()) return false;
            if (result?.changed || sign?.changed) await this.loadFriendPlots();
            if (!result) return this.scene.isActive();
            if (!this.scene.isActive()) return false;
            if (result.doneKey) await this.sayLines([result.doneKey]);
            else if (result.enter) {
                this.dialogBusy = false;
                await this.enterLot(slot);
            }
            return false;
        } finally {
            this.dialogBusy = false;
        }
    }

    /**
     * Walk into a slot's view (option A): the show home while it is for
     * sale, the holder's lot once sold. It is the house's own room scene,
     * handed the slot's ground instead of a room — read-only for everyone,
     * and its door leads back out to the road sign.
     */
    private async enterLot(slot: number): Promise<void> {
        if (this.roomScene || this.departing || !this.player?.sprite) return;
        const plot = this.plotRead?.ok ? this.plotRead.plots.find(row => row.slot === slot) ?? null : null;
        this.friendPlots.lot.set({
            slot,
            room: friendLotRoom(slot, plot),
            sold: !!plot?.owner,
            operation: this.visits.operation(),
            edit: this.plotEditGate(slot, plot),
            // The camp this road runs through: the slot's 3D view is drawn in
            // its theme (owner 2026-11-05), on camps the 3D view draws.
            ...(this.camp3dWalk.pilots(this.terrain.id) ? { camp: this.lotCamp() } : {}),
        });
        // Through the road sign, not the house: the house's door stays shut.
        await this.enterInterior({ door: false });
        // Still standing here, not on the way out (a handoff that failed, a
        // walk called off): the slot's view goes with it, or the house's
        // own door would lead into the show home next, with no Decorate.
        if (this.scene.isActive() && !this.departing && !this.roomScene) this.friendPlots.lot.set(null);
    }

    /** The camp on screen as a slot's 3D view borrows it (`lot-camp-view.ts`). */
    private lotCamp(): LotCamp {
        return { terrainId: this.terrain.id, painting: this.campFacts().painting, door: this.doorPoint() };
    }

    /**
     * The decorate gate for one slot of the road on screen: the viewer's
     * own deed (frozen or not), or null — every other slot, the host's own
     * road, a guest, a model home. MP-1 stays whole around it.
     */
    private plotEditGate(slot: number, plot: Pick<FriendPlot, 'owner' | 'mayDecorate'> | null): PlotEditTarget | null {
        const host = this.plotHost();
        return plotEditTarget({
            viewerUserId: this.friendPlots.viewerId(),
            hostUserId: host && !host.mine ? host.userId : null,
            hostName: host && !host.mine ? host.teamName : '',
            slot,
            plot,
        });
    }

    /**
     * The lot to draw for a slot view: my own deed as the editor holds it
     * (the working copy, or what my last save left), else a live host's
     * latest `homeSnap` copy, else the copy the view was entered with.
     */
    private lotRoom(lot: FriendLotView): RoomLayout {
        const mine = this.editor.plotView();
        if (mine && lot.edit && mine.host === lot.edit.host && mine.slot === lot.slot) return mine.room;
        const live = this.livePlots()?.plots.find(plot => plot.slot === lot.slot);
        if (!live) return lot.room;
        if (this.liveLotMemo?.plot !== live) this.liveLotMemo = { plot: live, room: friendLotRoom(lot.slot, live) };
        return this.liveLotMemo.room;
    }

    /**
     * On a live road, the host's re-sent plots are where "May decorate"
     * changes arrive: follow them into the editor's door, so a revoke
     * freezes an open editor and a grant opens the door, without a re-read.
     */
    private watchPlotPermission(lot: FriendLotView): void {
        this.plotPermissionWatcher?.destroy();
        this.plotPermissionWatcher = undefined;
        if (!lot.edit || this.visits.visit()?.kind !== 'live') return;
        this.plotPermissionWatcher = this.sceneEffect(() => {
            const live = this.livePlots()?.plots.find(plot => plot.slot === lot.slot) ?? null;
            untracked(() => {
                if (!live || !this.lotView()) return;
                const edit = this.plotEditGate(lot.slot, live);
                this.editor.setPlotTarget(edit);
                this.editor.setHouseDoor(this.roomDoor(edit), this);
            });
        });
    }

    /** The slot view this room scene is showing, if it is one. */
    private lotView() {
        const lot = this.friendPlots.lot();
        return this.roomScene && lot && lot.operation === this.visits.operation() ? lot : null;
    }

    /** The slot view as the 3D view names its sign (`Home3dSceneSource.lot`). */
    private home3dLot(): Home3dLotSign | null {
        const lot = this.lotView();
        if (!lot) return null;
        const holder = this.lotHolder();
        return { slot: lot.slot, sold: lot.sold, holder: lot.sold && holder?.lot === lot ? holder.name : null };
    }

    /**
     * Read whose a sold slot is, for its sign in 3D. The 2D road read it, but
     * in its own scene; this room reads the same slots again, and a failed
     * read leaves the sign saying "Sold" rather than a wrong name.
     */
    private async loadLotHolder(lot: FriendLotView): Promise<void> {
        await this.loadFriendPlots();
        if (!this.scene.isActive() || this.lotView() !== lot) return;
        this.lotHolder.set({ lot, name: this.plotOwnerName(lot.slot) });
    }

    /**
     * A slot's ground: plain grass (no camp is cut under it — it is not the
     * base's yard), with the show home standing on its centre cell while the
     * slot is for sale, exactly where the base's own house stands in its yard.
     */
    private lotGroundArt(slot: number, room: RoomLayout): YardGroundArt {
        if (this.lotView()?.sold) return { ground: null, supports: [], house: null };
        const door = yardDoorCell(room);
        return {
            ground: null,
            supports: [],
            house: this.yardHouseArt(drawableOnCdn(showHouseFor(slot), this.sheetLoader),
                { x: door.x * CELL_PX + CELL_PX / 2, y: door.y * CELL_PX + CELL_PX / 2 }),
        };
    }

    /** The show home's sheets; true when they landed and the view should redraw. */
    private async loadLotArt(slot: number): Promise<boolean> {
        if (this.lotView()?.sold) return false;
        const visit = this.stagingGeneration;
        const house = drawableOnCdn(showHouseFor(slot), this.sheetLoader);
        const had = this.yardHouseLevel(house);
        await this.loadYardHouse(house, () => this.scene.isActive() && visit === this.stagingGeneration);
        return this.yardHouseLevel(house) > had;
    }

    /**
     * A yard pane's structure (the base's own, or a slot's show home) off the
     * same resolved contract as the camp's: the confirmed sheets as the
     * registry holds them now, the night key only with them. Null with no
     * sheet loaded.
     */
    private yardHouseArt(house: HouseDef, door: { x: number; y: number }): NonNullable<YardGroundArt['house']> | null {
        const texture = this.sheetLoader.textureKey('objects', house.sheet);
        if (!this.textures.exists(texture)) return null;
        const visual = this.loadedHouseVisual(house);
        return {
            def: house,
            texture,
            frame: visual ? houseFrameName(visual, 0, 0) : stillFrameName(house.sheet),
            door,
            visual,
            ...(visual?.night ? { nightTexture: this.sheetLoader.textureKey('objects', visual.night) } : {}),
        };
    }

    /**
     * What a yard pane would draw of `house` now: nothing (0), a held or
     * day-only sheet (1), or the confirmed night pair (2). A step up is a redraw.
     */
    private yardHouseLevel(house: HouseDef): number {
        if (!this.textures.exists(this.sheetLoader.textureKey('objects', house.sheet))) return 0;
        return this.loadedHouseVisual(house)?.night ? 2 : 1;
    }

    /** The day sheet, then — by the camp structure's own tests — its night twin. */
    private async loadYardHouse(house: HouseDef, current: () => boolean): Promise<void> {
        if (!current() || !this.sheetLoader.exists('objects', house.sheet)) return;
        if (!(await this.sheetLoader.ensureLoaded(this, 'objects', house.sheet, 1, 0)) || !current()) return;
        await this.loadHouseVisual(house);
    }

    /**
     * Friends → My deeds → Visit puts the deed holder down at the host's
     * road sign (doc 19 §4), whose Friend plots list is the way into their
     * plot, once per visit, whichever way the visit arrived: a restart onto
     * the host's ground, or a fade on the same one.
     */
    private arriveAtPlotSign(): void {
        const slot = this.visits.visit()?.plotSlot;
        if (slot === undefined || this.roomScene || this.arrivedFrom === 'room') return;
        const operation = this.visits.operation();
        if (this.plotArrivalOperation === operation) return;
        const at = this.anchors.sign;
        if (!at) return;
        this.plotArrivalOperation = operation;
        this.placeLeader(at.x, at.y + CELL_PX);
        this.player.face('up');
    }

    // ─── the walk-up verbs (doc 31 §2.3, D2) ───

    /**
     * What the interact key means inside the house right now.
     *
     * The walker’s cell and its four neighbours resolve the same verbs as
     * the yard. Only the decoration editor uses a pointing cursor.
     */
    private interiorInteraction(): HomeInteraction | undefined {
        const room = this.viewRoom();
        if (!room) return undefined;
        return resolveHomeInteract(room, this.cursorCell(), {
            readOnly: this.visits.readOnly() || !!this.lotView(),
        });
    }

    /** The same question in the yard, asked from where the leader stands. */
    /**
     * Whether the yard piece `interaction` hit is nearer the walker than the
     * anchor the shared pass chose — the one case a piece outranks an anchor
     * (see `updatePrompt`). Measured to the centre of the cell the search hit.
     */
    private nearerThanAnchor(piece: MapPoint, worldX: number, worldY: number): boolean {
        // The winner may be the road home, which is not one of the camp's anchors.
        const anchor = this.promptTargets().find(target => target.key === this.nearestTarget) ??
            (this.exitSignFor(this.nearestTarget) ? this.nearestExitTarget(worldX, worldY) : null);
        if (!anchor) return true;
        return Math.hypot(piece.x - worldX, piece.y - worldY) < Math.hypot(anchor.x - worldX, anchor.y - worldY);
    }

    private yardCellMiddle(cell: MapPoint): MapPoint {
        const { x, y } = cellToWorld(this.yardOrigin, cell.x, cell.y);
        return { x: x + CELL_PX / 2, y: y + CELL_PX / 2 };
    }

    /** Meters from the yard's middle, as the packs' pieces out there are measured, as a point of the camp. */
    private yardToWorld(x: number, z: number): MapPoint {
        const { w, h } = this.yardSize();
        return { x: this.yardOrigin.x + (x + w / 2) * CELL_PX, y: this.yardOrigin.y + (z + h / 2) * CELL_PX };
    }

    private worldToYard({ x, y }: MapPoint): { x: number; z: number } {
        const { w, h } = this.yardSize();
        return { x: (x - this.yardOrigin.x) / CELL_PX - w / 2, z: (y - this.yardOrigin.y) / CELL_PX - h / 2 };
    }

    /** The nearest of the packs' seats out here that is within a step. */
    private yardSeatAt(worldX: number, worldY: number): YardPiece | undefined {
        const at = this.worldToYard({ x: worldX, y: worldY });
        let best: YardPiece | undefined;
        let least = YARD_SEAT_REACH;
        for (const piece of this.yardPieces.walls()) {
            if (!piece.seat) continue;
            const far = Math.hypot(Math.max(piece.minX - at.x, 0, at.x - piece.maxX), Math.max(piece.minZ - at.z, 0, at.z - piece.maxZ));
            if (far >= least) continue;
            least = far;
            best = piece;
        }
        return best;
    }

    /** Sit down on it where it is nearest, back to its back. */
    private sitOutside(piece: YardPiece): void {
        const sprite = this.player?.sprite;
        const spot = sprite && piece.seat?.(this.worldToYard(sprite));
        if (!spot) return;
        const at = this.yardToWorld(spot.x, spot.z);
        this.sitAt(at, yardWalkerDepth(this.yardOrigin.y, at.y), spot.lift);
        if (spot.faceX || spot.faceZ) this.faceToward({ x: at.x + spot.faceX * CELL_PX, y: at.y + spot.faceZ * CELL_PX });
    }

    private yardInteractionAt(worldX: number, worldY: number): HomeInteraction | undefined {
        const room = this.yardRoom();
        if (!room || !this.yardSet) return undefined;
        return resolveHomeInteract(room, worldToCell(this.yardOrigin, worldX, worldY), {
            readOnly: this.visits.readOnly(),
        });
    }

    /**
     * THE dispatcher (doc 31 §2.3: "one verb dispatcher in `plot.scene.ts`
     * keyed on the row's `interact`"). Returns true when the press was spent
     * here, so the caller knows not to fall through to its own meaning.
     *
     * A refusal counts as spent: MP-1 says a visitor may look and not touch,
     * and the honest way to ship that is to say so out loud rather than to
     * pretend the piece is scenery (doc 19 §7).
     */
    private dispatch(
        interaction: HomeInteraction | undefined,
        origin: { x: number; y: number },
    ): boolean {
        if (!interaction) return false;
        if (interaction.kind === 'refused') {
            // A visitor inspects a bed read-only (#4607), and with a can may
            // water a flower on a live visit (v2). It writes nothing here;
            // the owner applies it.
            const bed = interaction.target.item;
            if (interaction.target.verb.verb === 'water' && (asFlower(bed) || asCrop(bed))) {
                void this.inspectAsVisitor(interaction.target, interaction.lineKey, origin);
                return true;
            }
            void this.sayLines([interaction.lineKey]);
            return true;
        }
        const target = interaction.target;
        switch (target.verb.verb) {
            case 'sit':
                this.sitOn(target, origin);
                return true;
            case 'sleep':
                void this.sleepHere();
                return true;
            case 'read':
                // A piece with something written on it says it; the rest
                // (a bookshelf, the mission board) open the Team Log.
                if (target.def.readLines?.length) {
                    void this.sayLines([...target.def.readLines]);
                    return true;
                }
                this.openTeamLogAt(target, origin);
                return true;
            case 'chest':
            case 'storage':
                // A second door onto home storage only (doc 58 §3.2): Base &
                // garden, the home limit, no travelling Pokémon. Dungeon items
                // are Kangaskhan's, at the counter in town. The Kangaskhan
                // Rock in a yard is the same door, from a piece that is not a
                // chest.
                this.busyUntilClosed(this.dialogService.openDialog(STORAGE_DIALOG, { ...HOME_DIALOG, data: { scope: 'home' } }));
                return true;
            case 'ring':
                this.ringBell(target, origin);
                return true;
            case 'water':
                // D2 left this saying what it was waiting for; D4 is that.
                // A row carrying the verb that is neither a flower nor a crop
                // (the verb is declarable on any row) keeps D2's
                // honest line rather than pretending to pour.
                // A crop bed asks Water or Harvest, under its status line (#4607).
                if (asCrop(target.item)) {
                    void this.tendCrop(target, origin);
                    return true;
                }
                if (!isFlowerPlacement(target.item.furnitureId)) {
                    void this.sayLines(['story.home.interact.nothing-to-water']);
                    return true;
                }
                // A flower asks which verb (v2), under its status line (#4607).
                if (asFlower(target.item)) {
                    void this.tendFlower(target, origin);
                    return true;
                }
                void this.waterFlower(target, origin);
                return true;
            case 'pull':
                void this.pullWeedsAt(target);
                return true;
            case 'play': {
                // The Play Yard's own lobby, opened straight into this
                // table's game (doc 26 §5) — solo against the townsfolk, or
                // shared with everyone standing in this house, since the
                // table id is keyed on the house rather than on who pressed.
                const opening = homeTableOpening(target.def, target.item, this.visits.plotKey());
                if (!opening) return false;
                this.busyUntilClosed(this.dialogService.openDialog(TABLE_DIALOG, { ...HOME_DIALOG, data: opening }));
                return true;
            }
            case 'craft': {
                // The crafting dialog on this station's tab, with a tab for
                // every station kind on the plot (doc 53 §4.3): the house and
                // the yard, ours at home and the host's on a visit. What it
                // spends and makes is always the presser's own save.
                const opening = homeCraftingOpening(target.def);
                if (!opening) return false;
                this.busyUntilClosed(this.dialogService.openDialog(CRAFTING_DIALOG, { ...HOME_DIALOG, data: opening }));
                return true;
            }
            case 'pickup':
                // No furniture row declares it (`furniture-registry.spec.ts`
                // holds that), so `resolveHomeInteract` never hands one here:
                // a ground pickup is a walk-up anchor, and `openAnchor` takes
                // it (`takePickup`). Not spent, so the caller falls through.
                return false;
        }
    }

    /**
     * The Team Log, opened from a piece with nothing written on it (a
     * bookshelf, the mission board, a diary). A diary's strip is played by
     * use (`AnimatedObject.onUse`, doc 30 A6): the book opens as the log
     * does and shuts again as it closes. 2D runs the sprite
     * (`playUsedStrip`); the 3D frames list an `opening` effect on the piece
     * for as long as the log is up and a `closing` one for the strip's span
     * after, and the view plays the same strip from them (`usedStripFrame`).
     * It writes nothing, so a visitor's diary opens on their screen only.
     */
    private openTeamLogAt(target: InteractTarget, origin: { x: number; y: number }): void {
        const ref = this.dialogService.open(TeamLogDialogComponent, HOME_DIALOG);
        this.busyUntilClosed(ref);
        const spec = furnitureAnimation(target.def);
        if (!spec?.onUse) return;
        const { item, def } = target;
        const sprite = this.pieceStripSprite(item);
        const cell = cellToWorld(origin, item.x, item.y);
        const at = sprite ? { x: sprite.x, y: sprite.y } : { x: cell.x + CELL_PX / 2, y: cell.y + CELL_PX / 2 };
        this.walkEffects.endOn('closing', item.instanceId);
        this.walkEffects.endOn('opening', item.instanceId);
        const log = this.walkEffects;
        const opening = log.start({ kind: 'opening', instanceId: item.instanceId, x: at.x, y: at.y });
        this.playPieceStrip(item, def, 'opening');
        void firstValueFrom(ref.closed, { defaultValue: undefined }).then(() => {
            // A restaging cleared the log and redrew the room shut: nothing to close.
            if (!this.scene.isActive() || this.walkEffectLog !== log || !log.active().some(effect => effect.id === opening)) return;
            log.end(opening);
            const handle = this.playPieceStrip(item, def, 'closing');
            const closing = log.start({ kind: 'closing', instanceId: item.instanceId, x: at.x, y: at.y });
            this.time.delayedCall(usedStripMs(handle?.frames ?? 1, spec.fps), () => log.end(closing));
        });
    }

    /** Run a placed piece's used strip one way, if its sprite is drawn and its atlas in; the handle it ran on. */
    private playPieceStrip(item: PlacedItem, def: FurnitureDef, motion: UsedStripMotion): AnimatedPropHandle | null {
        const handle = animatedPropHandle(this, this.sheetLoader, def.baseTexture);
        const sprite = this.pieceStripSprite(item);
        if (handle && sprite) playUsedStrip(sprite, handle, motion, this.prefersReducedMotion);
        return handle;
    }

    /**
     * A placed piece's strip sprite, or null while it is drawn some other
     * way (its box, before the atlas is in). The room is redrawn after every
     * editor commit, so this is looked up by name at each use.
     */
    private pieceStripSprite(item: PlacedItem): Phaser.GameObjects.Sprite | null {
        const drawn = this.children.getByName(placedPropName(item)) as Partial<Phaser.GameObjects.Sprite> | null;
        return typeof drawn?.playReverse === 'function' ? (drawn as Phaser.GameObjects.Sprite) : null;
    }

    /**
     * Ring a bell piece (the Chimecho Bell Stand): the guild's bell sound,
     * and the piece rocks about its base and settles (`bell-sway.ts`). It is
     * the presser's own moment, written nowhere and sent to nobody, so a
     * visitor may ring it. Reduce Motion keeps the sound and drops the rock;
     * a ring while it still rocks starts the rock again.
     *
     * The 3D frames list the ring for the rock's span either way (a view
     * applies Reduce Motion itself), at the piece's feet, one per bell.
     */
    private ringBell(target: InteractTarget, origin: { x: number; y: number }): void {
        const sound = BALANCE.homeBellRing;
        void this.battleSfx.play(HOME_BELL_SFX, { volume: sound.volume });
        const sprite = this.children.getByName(placedPropName(target.item)) as Phaser.GameObjects.Image | null;
        const cell = cellToWorld(origin, target.item.x, target.item.y);
        this.walkEffects.endOn('ring', target.item.instanceId);
        this.startWalkEffect(
            'ring',
            target.item.instanceId,
            sprite ? { x: sprite.x, y: sprite.y } : { x: cell.x + CELL_PX / 2, y: cell.y + CELL_PX / 2 },
            bellSwayMs(),
        );
        if (!sprite || this.prefersReducedMotion) return;
        (sprite.getData(BELL_SWAY_DATA) as Phaser.Tweens.Tween | undefined)?.stop();
        const settle = () => { if (sprite.active) sprite.setAngle(0); };
        const rock = this.tweens.addCounter({
            from: 0,
            to: bellSwayMs(),
            duration: bellSwayMs(),
            onUpdate: tween => { if (sprite.active) sprite.setAngle(bellSwayAngle(tween.getValue() ?? 0)); },
            onComplete: settle,
            onStop: settle,
        });
        sprite.setData(BELL_SWAY_DATA, rock);
    }

    /**
     * Sit down: the leader on the seat, facing out, and the camera holding
     * still (doc 31 §2.3). Any input at all stands them back up.
     *
     * Returning from the chair restores the free cell the walker approached
     * it from, including the Arcade body and the follow camera.
     */
    private sitOn(target: InteractTarget, origin: { x: number; y: number }): void {
        const cell = seatCell(target);
        const world = cellToWorld(origin, cell.x, cell.y);
        const at = { x: world.x + CELL_PX / 2, y: world.y + CELL_PX / 2 };
        // Indoors a sitter is one of the room's people, so they sort exactly
        // like a resident — in front of the seat they are on, behind the
        // shelf on the row below it.
        this.sitAt(at, this.interiorOpen ? residentDepth(cell.y) : yardWalkerDepth(this.yardOrigin.y, at.y));
    }

    private sitAt(at: MapPoint, depth: number, lift?: number): void {
        const sprite = this.player?.sprite;
        if (!sprite || this.sitting) return;
        this.sitting = {
            x: sprite.x,
            y: sprite.y,
            depth: sprite.depth,
            shadowDepth: this.player.shadow?.depth ?? sprite.depth - 1,
            visible: sprite.visible,
            at: Date.now(),
            lift,
        };
        // The camera follows the leader; moving them onto a chair across the
        // room would pan the whole house. Doc 31 §2.3: "the camera holds".
        this.cameras.main.stopFollow();
        this.player.inputLocked = true;
        if (this.roomScene && this.playerCollider) this.playerCollider.active = false;
        // Outdoors the seat is a solid yard piece on a pilot camp.
        if (this.propCollider) this.propCollider.active = false;
        this.placeLeader(at.x, at.y);
        sprite.setDepth(depth).setVisible(true);
        this.player.shadow?.setDepth(depth - 0.001).setVisible(true);
        // Out of the screen is `down` everywhere in this game, and in an
        // interior it is also toward the door (`roomDoor` is on the bottom).
        this.player.face('down');
    }

    /**
     * Any input ends a sit. Returns true when it did, so the caller drops the
     * press rather than acting on it — standing up is what that press meant.
     *
     * The short grace window is the same idea as `interiorEnteredAt`: the
     * keypress that sat you down is still being delivered to the other
     * listeners, and without it the leader would stand up in the same frame.
     */
    private standUpOnInput(): boolean {
        if (!this.sitting || Date.now() - this.sitting.at < STAND_UP_GRACE_MS) return false;
        this.standUp();
        return true;
    }

    private standUp(): void {
        const seat = this.sitting;
        if (!seat) return;
        this.sitting = undefined;
        const sprite = this.player?.sprite;
        this.placeLeader(seat.x, seat.y);
        sprite?.setDepth(seat.depth).setVisible(seat.visible);
        this.player.shadow?.setDepth(seat.shadowDepth).setVisible(seat.visible);
        this.player.inputLocked = false;
        if (this.roomScene && this.playerCollider) this.playerCollider.active = true;
        if (this.propCollider) this.propCollider.active = true;
        if (sprite) this.cameras.main.startFollow(sprite, true, 0.1, 0.1);
    }

    /** Move the walker AND its Arcade body — a bare setPosition drifts back. */
    private placeLeader(x: number, y: number): void {
        const sprite = this.player?.sprite;
        if (!sprite) return;
        sprite.setPosition(x, y);
        const body = sprite.body as Phaser.Physics.Arcade.Body | undefined;
        body?.reset(x, y);
        this.player.shadow?.setPosition(x, y);
    }

    /**
     * Sleep (doc 31 §2.3): confirm, fade, and stamp the day.
     *
     * This is the ONLY in-home day advance. `homeSleptDay` is what D4's
     * growth tick reads to decide that a night has passed for this player —
     * the day key is the game day (#1453), and the stamp is idempotent
     * within a day, so a player who naps twice does not age their garden
     * twice and is told so.
     */
    private async sleepHere(): Promise<void> {
        if (this.refuseWhileVisiting()) return;
        this.dialogBusy = true;
        this.player.inputLocked = true;
        try {
            const ok = await this.dialogService.confirm({
                title: this.storyText('story.home.interact.sleep.title'),
                body: this.storyText('story.home.interact.sleep.confirm'),
                confirmLabel: this.storyText('story.home.interact.sleep.yes'),
                cancelLabel: this.storyText('story.home.interact.sleep.no'),
            });
            if (!ok || !this.scene.isActive()) return;
            await this.fadeOut(600);
            const { advanced } = await this.records.recordHomeSleep();
            // A night in a bed IS a day for the garden (doc 31 §2.3: "passes
            // the day → the flower timer ticks"), and only on a real advance:
            // `recordHomeSleep` is idempotent within a game day, so a second
            // nap reports `advanced: false` and the garden does not age twice.
            let report: GardenRollReport | undefined;
            if (advanced) {
                report = await this.garden.rollForSleep();
                this.gardenDay = report.dayKey;
                this.lastRoll = report;
                this.refreshInterior();
                await this.refreshYard();
                await this.refreshPickups();
            }
            if (!this.scene.isActive()) return;
            this.cameras.main.fadeIn(600, 0, 0, 0);
            // A real night also marked Well rested (doc 58 §4.2, item 5) —
            // `recordHomeSleep` wrote it in the same mutation — so say so.
            await this.sayLines(
                advanced
                    ? ['story.home.interact.slept', 'story.home.interact.well-rested']
                    : ['story.home.interact.slept-already'],
            );
            if (report?.rolled) await this.narrateRoll(report);
        } finally {
            this.dialogBusy = false;
            this.player.inputLocked = false;
        }
    }

    /** Whether the player's door and Sudowoodo's lead into the packs' rooms: where their art is, and 3D can be drawn. */
    private livesInPacks(): boolean {
        return packsOn() && !this.view2d.camp() && !this.visits.readOnly();
    }

    /** The same of a host's door, when they sent such a home and it can be drawn. */
    private visitsInPacks(): boolean {
        const pack = this.visits.snapshot()?.pack;
        return !!pack && packsOn() && !this.view2d.camp() && visitedHome(pack) !== null;
    }

    /** A host's home of the packs' furniture, to look at. */
    private async visitPackHome(): Promise<void> {
        if (this.dialogBusy || this.dialogService.hasOpenDialogs()) return;
        this.dialogBusy = true;
        try {
            const visit = this.visits.operation();
            const [{ PackVisitDialogComponent }, look] = await Promise.all([import('../ui/dialog/pack-visit-dialog/pack-visit-dialog.component'), this.packLook()]);
            if (!look || !this.scene.isActive() || visit !== this.visits.operation()) return;
            await firstValueFrom(this.dialogService.open(PackVisitDialogComponent, { data: { leader: look } }).closed, { defaultValue: undefined });
        } catch (error) {
            this.crashReports.reportRejection('PlotScene.visitPackHome')(error);
        } finally {
            this.dialogBusy = false;
        }
    }

    /** The Pokémon that walks the packs' rooms. */
    private async packLook(): Promise<RoomBody | null> {
        const { look } = await this.save.getTownLook();
        return look ? { species: look.species, variant: spriteVariantFor(look, 'held-stone') } : null;
    }

    /** Sudowoodo's shop to walk into, or his counter where there is none. */
    private async openWares(): Promise<void> {
        this.dialogBusy = true;
        try {
            const shop = this.livesInPacks() ? await this.waresShop() : null;
            this.busyUntilClosed(shop ?? this.dialogService.openDialog(SHOP_DIALOG, { ...HOME_DIALOG, data: { kind: 'wares' } }));
        } catch (error) {
            // The shop's own files did not come: the walker is let go, to try again.
            this.dialogBusy = false;
            throw error;
        }
    }

    /** The ground outside, to furnish: null where the camp is not drawn in 3D, or has no yard yet. */
    private async packYard(): Promise<YardPlot | null> {
        const around = await this.yardPieces.surroundings();
        const room = this.yardRoom();
        if (!around || !room) return null;
        const { w, h: d } = this.yardSize();
        // A path or a rug is stood on; the rest of the old pieces, and every bed, keep their ground.
        const solid = room.placed.filter(item => !liesFlat(item.furnitureId));
        // The doorstep stays free: whatever stood there would be walked through (`plotPropColliders`).
        const { x, y } = yardDoorCell(this.yardSize());
        return { w, d, taken: takenGround([...this.editor.blockedGround(), ...footprintYardCells(solid), cellKey(x, y), cellKey(x, y + 1)], { w, d }), around };
    }

    /** The home of the packs' furniture, over the camp; what it is left for is done out here. */
    private async enterPackHome(start: 'home' | 'yard' = 'home'): Promise<void> {
        if (this.dialogBusy || this.dialogService.hasOpenDialogs()) return;
        this.dialogBusy = true;
        try {
            const others = async (): Promise<RoomBody[]> => (await this.residentsService.residents()).map(entry => ({ species: entry.species, variant: spriteVariantFor(entry) }));
            const over = (ref: Pick<DialogRef<unknown>, 'closed'>): Promise<unknown> => firstValueFrom(ref.closed, { defaultValue: undefined });
            const [{ PackRoomDialogComponent }, leader, housemates, yard] = await Promise.all([import('../ui/dialog/pack-room-dialog/pack-room-dialog.component'), this.packLook(), others(), this.packYard()]);
            if (!leader || !this.scene.isActive()) return;
            const stay: HomeStay = {
                rooms: BALANCE.packHomeRoomsByTier[clampHomeTier(this.editor.tier())],
                key: this.visits.plotKey(),
                leader,
                others: housemates,
                ...(yard && { yard }),
                start,
                acts: [
                    { key: 'sleep', label: this.storyText('packRooms.stay.sleep'), icon: 'night' },
                    { key: 'storage', label: this.storyText('packRooms.stay.storage'), icon: 'save', run: async () => { await over(this.dialogService.openDialog(STORAGE_DIALOG, { data: { scope: 'home' } })); } },
                    { key: 'log', label: this.storyText('packRooms.stay.log'), icon: 'track', run: async () => { await over(this.dialogService.open(TeamLogDialogComponent)); } },
                    { key: 'residents', label: this.storyText('packRooms.stay.residents'), icon: 'talk', run: async () => { await over(this.dialogService.open(HomeResidentsDialogComponent)); return others(); } },
                    // Nothing is left in them once the old furniture is turned into the packs'.
                    ...(furnitureConverts() ? [] : [{ key: 'old', label: this.storyText('packRooms.stay.old'), icon: 'kind' as const }]),
                ],
            };
            const left = await over(this.dialogService.open(PackRoomDialogComponent, {
                data: stay,
                closePredicate: (_result, _config, instance) => !(instance instanceof PackRoomDialogComponent) || instance.mayClose(),
            }));
            if (!this.scene.isActive()) return;
            this.dialogBusy = false;
            if (left === 'sleep') await this.sleepHere();
            else if (left === 'old') await this.enterInterior();
            else if (left === 'garden') await this.decorateGarden();
        } catch (error) {
            this.crashReports.reportRejection('PlotScene.enterPackHome')(error);
        } finally {
            this.dialogBusy = false;
        }
    }

    /**
     * A verb that opened one of the existing dialogs over the plot (read,
     * chest, play, craft): the plot takes no input until it closes.
     */
    private busyUntilClosed(ref: Pick<DialogRef<unknown>, 'closed'>): void {
        this.dialogBusy = true;
        void firstValueFrom(ref.closed).then(() => {
            this.dialogBusy = false;
        });
    }

    /** Keyed, cast-less flavor lines through the story dialog. */
    private async sayLines(keys: string[]): Promise<void> {
        await this.sayTexts(keys.map(key => this.storyText(key)));
    }

    /** Lines already resolved (a keyed line with params), through the same dialog and lock. */
    private async sayTexts(lines: string[]): Promise<void> {
        const narration = {};
        this.narration = narration;
        this.dialogBusy = true;
        try {
            await this.storySay.say(lines, {
                disableClose: true,
                backdropClass: 'cdk-overlay-transparent-backdrop',
            });
        } finally {
            // Only the narration still holding the lock releases it. One
            // retired by a restart (`resetVisitState` drops the holder), or
            // overtaken by a newer line, closing late must not unlock the
            // dialog that replaced it.
            if (this.narration === narration) {
                this.narration = undefined;
                this.dialogBusy = false;
            }
        }
    }

    // ─── visiting (doc 22 §6, T2c) ───

    /**
     * The road sign. Picking a house fades the plot and swaps whose home
     * stands at the door anchor — the OUTSIDE is the same authored west road
     * either way (doc 22 §3.1), which is why a visit costs one dialog and a
     * layout rather than a second scene.
     */
    /**
     * The road sign's menu (doc 65; owner 2026-11-24). At home it points to
     * the Friend Areas your Pokémon live in, to friends' homes, and to the
     * three friend plots beside this home (`openPlotList`), which used to be
     * three signposts of their own. On a visit it is the host's sign: it goes
     * visiting, and shows the host's plots when their road can be read (an
     * account visit, or a live host who sent theirs); a visit with no road
     * behind it has nothing but visiting, so the visit dialog opens at once,
     * as it always has.
     *
     * The plots' Back returns to this question; every other row ends it.
     */
    private async openSign(): Promise<void> {
        if (this.visitBusy || this.dialogBusy) return;
        const visiting = !!this.visits.visit();
        const plots = this.plotHost() !== null;
        if (visiting && !plots) {
            await this.openVisitDialog();
            return;
        }
        for (;;) {
            if (this.visitBusy || this.dialogBusy) return;
            this.dialogBusy = true;
            let pick: string | undefined;
            try {
                const answer = await this.sayStory([{
                    text: this.storyText('story.camp.sign.prompt'),
                    choice: {
                        id: CAMP_SIGN_CHOICE,
                        options: [
                            ...(visiting ? [] : [{ key: 'camps', label: this.storyText('story.camp.sign.camps') }]),
                            { key: 'friends', label: this.storyText('story.camp.sign.friends') },
                            ...(plots ? [{ key: 'plots', label: this.storyText('story.camp.sign.plots') }] : []),
                            { key: 'stay', label: this.storyText('story.camp.sign.stay') },
                        ],
                    },
                }]);
                pick = answer[CAMP_SIGN_CHOICE];
            } finally {
                this.dialogBusy = false;
            }
            if (!this.scene.isActive()) return;
            if (pick === 'plots' && (await this.openPlotList())) continue;
            if (pick === 'friends') await this.openVisitDialog();
            else if (pick === 'camps') await this.openCampList();
            return;
        }
    }

    /** The owned camps; choosing one walks there (`visitCamp`). */
    private async openCampList(): Promise<void> {
        if (this.dialogBusy) return;
        this.dialogBusy = true;
        let slug: FriendAreasResult;
        try {
            const ref = this.dialogService.openDialog(FRIEND_AREAS_DIALOG, { ...HOME_DIALOG, data: { mode: 'visit' } });
            slug = await firstValueFrom(ref.closed, { defaultValue: undefined });
        } finally {
            this.dialogBusy = false;
        }
        if (slug && this.scene.isActive()) await this.visitCamp(slug);
    }

    /**
     * Walk into a Friend Area: the zone scene in camp mode, whose road out
     * comes back here, to the sign (`arrivedFrom === 'camp'`).
     */
    async visitCamp(slug: FriendAreaSlug): Promise<boolean> {
        if (this.departing || !this.player?.sprite) return false;
        this.departing = true;
        this.player.inputLocked = true;
        await this.coverBefore3dLeaves(Scenes.Zone, this.camp3dWalk.isOpen());
        await this.camp3dWalk.leavePlot();
        await this.fadeOut(300);
        if (!this.scene.isActive()) return false;
        const data: ZoneSceneData = { slug, camp: true, from: 'plot' };
        await this.transitionToLazy(Scenes.Zone, data);
        return true;
    }

    /**
     * A visit picked from the Escape menu's Friends list while standing here:
     * the road sign's own path (`beginVisit`), with the sign's busy flag held
     * so nothing else opens over the knock.
     */
    private async visitFromMenu(target: VisitTarget): Promise<void> {
        if (this.visitBusy || this.dialogBusy || this.departing) return;
        this.dialogBusy = true;
        try {
            await this.beginVisit(target);
        } finally {
            this.dialogBusy = false;
        }
    }

    /**
     * The visit the menu asked for elsewhere in town, which walked the player
     * home: begun once this stage has settled and said its line, and only if
     * this stage still owns the scene and no visit is up already.
     */
    private async beginOwedVisit(stage: StagingTicket): Promise<void> {
        if (!this.stageOwns(stage)) return;
        const owed = this.visitRequests.takeOwed();
        if (owed && !this.visits.visit()) await this.visitFromMenu(owed);
    }

    private async openVisitDialog(): Promise<void> {
        if (this.visitBusy) return;
        this.dialogBusy = true;
        try {
            const ref = this.dialogService.open<HomeVisitDialogComponent, void>(
                HomeVisitDialogComponent,
                { backdropClass: 'cdk-overlay-transparent-backdrop' },
            );
            const result = (await firstValueFrom(ref.closed)) as HomeVisitResult | undefined;
            if (!result) return;
            if (result.kind === 'home') {
                await this.returnToOwnPlot('story.home.visit.went-home');
                return;
            }
            await this.beginVisit(result);
        } finally {
            this.dialogBusy = false;
        }
    }

    /**
     * Walk into somebody's home. Every outcome is narrated: a house that
     * never arrives is "nobody seems to be home", never a spinner and never
     * an error dialog (doc 19 §7).
     */
    private async beginVisit(target: Parameters<HomeVisitStore['begin']>[0]): Promise<void> {
        // The scene stages asynchronously — the leader's sprite sheet is a
        // CDN fetch — and `openDebugVisit` can be called the moment the scene
        // key goes active. Bail rather than half-visit: the same guard, and
        // the same reason, as `enterInterior`'s. A caller that gets nothing
        // retries (doc 11's probes all do).
        if (!this.player?.sprite) return;
        this.visitBusy = true;
        this.player.inputLocked = true;
        try {
            if (this.interiorOpen) {
                // The room hands back to the plot, and the visit is the
                // plot's to begin: begun from a room on its way out, it would
                // retire the plot's stage with nobody left to restage it. The
                // caller asks again on the plot, the way every probe retries.
                await this.leaveInterior();
                return;
            }

            // Start asking BEFORE the fade. A live visit crosses a WebRTC
            // handshake and a 3s presence beat, so fading first would put a
            // black screen in front of the player for the whole wait — which
            // is a spinner wearing a hat. Instead: knock, read the line, and
            // the answer is usually there by the time the line is dismissed.
            const generation = this.stagingGeneration;
            const pending = this.visits.begin(target);
            const operation = this.visits.operation();
            // This call speaks for its own visit only. A newer visit (or a
            // return home) begun while we knocked or faded owns the scene now,
            // and so does a restart.
            const owns = () => this.scene.isActive() &&
                generation === this.stagingGeneration &&
                operation === this.visits.operation();
            if (target.kind === 'live') await this.sayLines(['story.home.visit.knocking']);
            const state = await pending;
            if (!owns()) return;

            if (state.status !== 'ready' || !state.snapshot) {
                // The owner never answered (offline, or still in a tent).
                // Undo the visit so presence goes back to our own plot. A
                // stage the visit retired restarts, and says the line itself.
                this.visits.end();
                this.pendingLineKey = 'story.home.visit.nobody-home';
                if (this.restageForTerrain('visit')) return;
                this.pendingLineKey = undefined;
                await this.sayLines(['story.home.visit.nobody-home']);
                return;
            }

            await this.fadeOut(300);
            if (!owns()) return;
            // Somebody else's base stands on somebody else's ground (doc 33
            // §3): if their camp is not the one we are standing on — or the
            // stage on screen was still in flight when the visit began — the
            // scene restarts onto it and everything below is that visit's own
            // arrival rather than this call's.
            if (this.restageForTerrain('visit')) return;
            this.destroyGhosts();
            this.arriveAtPlotSign();
            void this.loadFriendPlots().catch(this.crashReports.reportRejection('PlotScene.loadFriendPlots'));
            this.cameras.main.fadeIn(300, 0, 0, 0);
            await this.sayLines([this.visitArrivalKey(state.source)]);
        } finally {
            this.visitBusy = false;
            this.player.inputLocked = false;
        }
    }

    /**
     * The line a visit arrives on, said once the camp is on screen.
     *
     * Split out because a visit to another CAMP says it after the restart
     * rather than before it — the scene that greets you has to be the one you
     * are standing in, or the copy names a place the player cannot see yet.
     */
    private async sayVisitArrival(): Promise<void> {
        const visit = this.visits.visit();
        if (!visit) return;
        await this.sayLines([this.visitArrivalKey(visit.source)]);
    }

    /**
     * Say why we are standing here, once the camp is on screen.
     *
     * Only after a restart — an ordinary arrival down the west road is a walk
     * home and needs no announcement — and the visit's own arrival line takes
     * precedence over a pending one, because "you are at Team X's house" is
     * the more specific of the two things that could have just happened.
     */
    private async saySettledLine(stage: StagingTicket): Promise<void> {
        // A stage retired by a visit begun or ended under it says nothing:
        // the line belongs to the stage that replaces it.
        if (!this.stageOwns(stage)) return;
        const owed = this.pendingLineKey;
        this.pendingLineKey = undefined;
        if (this.visits.visit()) {
            await this.sayVisitArrival();
            return;
        }
        if (owed) await this.sayLines([owed]);
    }

    /**
     * Walk into a home without the sign (`__pmdTestApi.visitHome`, doc 11),
     * and walk back out of one (`leaveHomeVisit`).
     *
     * Both run the scene's REAL handlers rather than the store's, because
     * since W5a a visit can be a scene RESTART — the host's base stands on
     * the host's camp — and a probe that called `HomeVisitStore.begin()`
     * directly would leave the visited layout drawn on our own ground, which
     * is precisely the bug these hooks exist to catch.
     */
    async openDebugVisit(target: Parameters<HomeVisitStore['begin']>[0]): Promise<boolean> {
        if (!this.player?.sprite) return false;
        await this.beginVisit(target);
        return !!this.visits.visit();
    }

    async leaveDebugVisit(): Promise<boolean> {
        if (!this.player?.sprite) return false;
        await this.returnToOwnPlot();
        return !this.visits.visit();
    }

    /** A live visit is somebody's actual house; a copy says so honestly. */
    private visitArrivalKey(source: string): string {
        return source === 'peer'
            ? 'story.home.visit.arrived.live'
            : 'story.home.visit.arrived.copy';
    }

    /** Back to our own plot — from the sign, or because the owner left. */
    private async returnToOwnPlot(lineKey?: string): Promise<void> {
        if (!this.visits.visit()) return;
        if (this.roomScene) {
            this.visits.end();
            await this.leaveInterior();
            return;
        }
        // A visit transition like `beginVisit`'s: it owns the move between
        // camps, so the yard watcher waits for it (`restageForTerrain`).
        this.visitBusy = true;
        try {
            if (this.interiorOpen) await this.leaveInterior();
            await this.fadeOut(300);
            this.destroyGhosts();
            const generation = this.stagingGeneration;
            this.visits.end();
            const operation = this.visits.operation();
            await this.editor.loadForView();
            // A visit begun (or a restart) during the read owns the scene now.
            if (!this.scene.isActive() || generation !== this.stagingGeneration ||
                operation !== this.visits.operation()) return;
            // Home may be a different camp from the one we were visiting; the
            // line is said on the ground it is about, so it rides the restart.
            // So does a stage still in flight, which the return retired.
            this.pendingLineKey = lineKey;
            if (this.restageForTerrain('visit')) return;
            this.pendingLineKey = undefined;
            void this.loadFriendPlots().catch(this.crashReports.reportRejection('PlotScene.loadFriendPlots'));
            this.cameras.main.fadeIn(300, 0, 0, 0);
            if (lineKey) await this.sayLines([lineKey]);
        } finally {
            this.visitBusy = false;
        }
    }

    /**
     * The owner quit or the party dropped while we were inside (doc 22
     * §6.1: "fades the visitor back to their own plot with one authored
     * line"). Checked on the update tick, because there is no event for
     * "somebody closed their laptop".
     */
    private watchVisitHost(): void {
        if (this.visitBusy || this.dialogBusy) return;
        if (this.visits.checkHostStillPresent()) return;
        void this.returnToOwnPlot('story.home.visit.host-left');
    }

    /**
     * The room on screen: a visitor's copy, or our own save. One accessor,
     * so the interior, the residents and the cursor can never disagree
     * about whose house they are drawing.
     *
     * A tier-0 host's snapshot carries its tent (the contract's one room for
     * a campsite), and that is NOT a saved interior: it reads as none here,
     * so a visited tent is the same transient `tentRoom()` the host stands
     * in at home — never the visitor's own furnishings.
     */
    /** The tent's room, one object for the visit (`walkRoom`). */
    private readonly tentLayout = tentRoom();

    private viewRoom(): RoomLayout | undefined {
        const room = this.standingRoom();
        // 2D-only mode (`View2dOnlyService.room`): the default room, nothing
        // placed, ours, a host's or a slot's. The save keeps every piece.
        return room && this.view2d.room() ? plainRoom(room) : room;
    }

    /** The room on screen as saved (`viewRoom` before 2D-only mode). */
    private standingRoom(): RoomLayout | undefined {
        const lot = this.lotView();
        if (lot) return this.lotRoom(lot);
        const snapshot = this.visits.snapshot();
        if (snapshot) {
            const interiors = snapshot.rooms.filter(room => room.id !== EXTERIOR_ID && room.id !== TENT_ROOM_ID);
            return interiors.find(room => room.id === this.visitedRoomId()) ?? interiors[0];
        }
        return this.editor.room();
    }

    /** Read-only refusal, said out loud rather than shown as a dead key. */
    private refuseWhileVisiting(): boolean {
        if (!this.visits.readOnly()) return false;
        void this.sayLines(['story.home.visit.read-only']);
        return true;
    }

    // ─── the interior: a tent at tier 0, a room from tier 1 (doc 22 §3.3) ───

    /** True while a real ROOM (not the tent) is on screen. */
    private get houseOpen(): boolean {
        return this.interiorOpen && !!this.houseSet;
    }

    private async enterInterior({ door: throughDoor = true, decorate }: { door?: boolean; decorate?: YardSpot } = {}): Promise<void> {
        if (this.roomScene || this.departing || !this.player?.sprite) return;
        this.departing = true;
        this.player.inputLocked = true;
        // The door opens on the house the player can see — closed, ajar, open
        // — and only then the fade. A house with no authored door (or none
        // drawn), or a way in that is not its door (a slot's sign), skips
        // straight to the fade.
        //
        // The staging and the visit are read at the press, not off the stage
        // ticket: a settled stage keeps standing through a visit that changed
        // on the same ground, and its ticket's owner is then already stale.
        const generation = this.stagingGeneration, operation = this.visits.operation();
        const visuals = this.houseVisuals;
        const current = () => this.scene.isActive() && generation === this.stagingGeneration && this.houseVisuals === visuals;
        const door = visuals && throughDoor ? await visuals.play('open') : 'skipped';
        if (door === 'cancelled' || !current() || operation !== this.visits.operation()) {
            // Shut down, restarted or replaced: whoever owns the scene now owns
            // the walk. A visit that moved under the swing leaves this scene
            // standing, so it gets its walker and its closed door back.
            if (current()) {
                this.departing = false;
                this.player.inputLocked = false;
                visuals?.stage('closed');
            }
            return;
        }
        // The camp's 3D view goes before the fade and the hand-off, awaited
        // as the room's is on the way out (ticket #3303). A scene that shut
        // down meanwhile is somebody else's to walk. Walking it in 3D, the
        // curtain covers it FIRST, so the 2D camp it gives back is never on
        // screen (owner 2026-11-04), and the room opens in 3D too: the
        // choice crosses the door with the walker.
        const from3d = this.camp3dWalk.isOpen();
        if (from3d) this.home3dWalk.carryThroughDoor('3d');
        try {
            await this.coverBefore3dLeaves(Scenes.HomeRoom, from3d);
            // Bounded as the way out is (`leaveInterior`, #6016): the view
            // resolves only once its overlay has unmounted.
            await boundDoorStep('Camp3dWalkService.leavePlot', this.camp3dWalk.leavePlot(), HOME_3D_WALK.leaveViewMs);
        } catch (error) {
            // The camp stays up: the walker, the curtain, the closed door and
            // the camp's 3D view `leavePlot` took down all come back, and the
            // choice carried for the room goes, as a failed handoff's do.
            if (current()) {
                this.sceneLoading?.abandon(Scenes.HomeRoom);
                this.departing = false;
                this.player.inputLocked = false;
                visuals?.stage('closed');
                this.attachCamp3d();
                if (from3d) this.home3dWalk.leaveRoom(true).catch(() => undefined);
            }
            throw error;
        }
        if (!current()) {
            if (from3d) this.sceneLoading?.abandon(Scenes.HomeRoom);
            return;
        }
        try {
            await this.handoffInterior(
                () => this.fadeOut(BALANCE.homeRoomFadeMs),
                () => { this.restaging = true; },
                // The yard's Decorate (`decorateFromYard`) rides in the scene
                // data, so it belongs to this one walk in and nothing later,
                // and with it the spot the walk back out returns to.
                () => this.transitionToLazy(Scenes.HomeRoom, decorate ? { decorate: 'yard', back: decorate } : undefined),
            );
        } catch (error) {
            // `handoffInterior` has already given back the walker and the light.
            if (this.scene.isActive()) this.houseVisuals?.stage('closed');
            if (from3d) this.home3dWalk.leaveRoom(true).catch(() => undefined);
            throw error;
        }
    }

    private async mountRoom(): Promise<void> {
        const visit = this.stagingGeneration;
        this.suspendOutdoorLighting();
        this.player.inputLocked = true;
        try {
            const saved = this.viewRoom();
            const room = saved ?? tentRoom();
            // In through the front door: standing in the room it opens on.
            // The yard's Decorate opens the editor on the yard, but the
            // player is still in the house's own first room.
            this.standingRoomId = saved && !isOutdoorRoom(saved) ? saved.id : MAIN_ROOM_ID;
            this.standingCell = undefined;
            await this.loadShadowArt();
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
            // The yard's Decorate opens the editor on the Yard before the
            // curtain lifts, so this room's 2D walls, floor and animated
            // pieces would be fetched for a picture nobody sees: the Yard's
            // restage fetches its own, and a switch back to this room in the
            // editor fetches this one's (`buildHouse`'s watcher). In 3D they
            // are the 2D view's alone (owner playtest 2026-11-29: "it doesn't
            // need to load 2d sprites while 3d loads in").
            if (!this.decorateOnArrival) {
                await this.loadAnimatedProps(room);
                if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
            }
            this.interiorOpen = true;
            this.interiorEnteredAt = Date.now();
            this.buildHouse(room);
            // What the 3D view needs that only this scene knows: the room on
            // screen (the host's while visiting, doc 58 §1.6), the
            // structure's skin and where everybody is standing — once when
            // the view opens, and every frame while it draws (doc 58 §1.2).
            // A slot's view is somebody's lot or a show home: drawn in 3D
            // too, read-only (doc 58 §1.6), but no editor and no residents
            // (the editor and the residents are the house's).
            this.detachHome3d = this.home3d.attachScene({
                room: () => this.walkRoom(),
                facts: () => ({
                    style: this.homeStyle().id,
                    // The main room's door to the back room is drawn once the
                    // house has one (`backRoomDoor`); a slot's lot has none.
                    backRoom: !this.lotView() && houseHasBackRoom(this.interiorRooms()),
                    yard: this.home3dYardFacts(),
                    residents: [...this.residentSprites.values()].map(resident => ({
                        species: resident.name,
                        shiny: resident.shiny,
                        x: resident.cell.x,
                        y: resident.cell.y,
                    })),
                    // The day the 2D room draws its beds on (`interior-set`'s `gardenDay`).
                    ...(this.gardenDay ? { gardenDay: this.gardenDay } : {}),
                }),
                frame: () => this.home3dFrame(),
                lot: () => this.home3dLot(),
                tap: at => this.roomWalkTap(at),
                face: point => this.walk3dFace(roomTileToWorld(this.houseOrigin, point)),
            });
            this.watchYardCamp();
            const lot = this.lotView();
            if (lot?.sold) void this.loadLotHolder(lot).catch(this.crashReports.reportRejection('PlotScene.loadLotHolder'));
            this.applyRoomEffects();
            // The editor's door (`roomDoor`): my own house, or my own deed's
            // lot (frozen without "May decorate", doc 22 §6.4) — never
            // anything else on a visit. The target is set either way: the
            // house clears a lot's that a refused `loadForView` (a save in
            // flight) left standing, or Decorate in my own room would open
            // the lot and Residents would stay hidden.
            this.editor.setPlotTarget(lot ? lot.edit : null);
            if (lot) this.watchPlotPermission(lot);
            this.editor.setHouseDoor(this.roomDoor(), this);
            await this.spawnResidents(room);
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
            // Every room walks in 3D, the tent included (owner 2026-11-04:
            // "in the house, its only in 2d"): a tier-0 tent has no saved
            // room, and walk mode used to wait for one.
            if (!isOutdoorRoom(room) || this.lotView()) {
                // Walk mode would only be built behind the curtain for the
                // editor to take down: it waits until the editor is done.
                if (this.decorateOnArrival) {
                    this.releaseWalkForEditor?.();
                    this.releaseWalkForEditor = this.home3dWalk.holdForEditor();
                }
                this.enterWalk();
            }
        } catch (error) {
            if (visit !== this.stagingGeneration) throw error;
            this.teardownInterior();
            this.interiorOpen = false;
            throw error;
        } finally {
            if (this.scene.isActive() && visit === this.stagingGeneration) this.player.inputLocked = false;
        }
    }

    /** A failed fade/import/transition must not strand a graded, locked walker.
     * The room scene has no outdoor profile; only the surviving plot resumes.
     * A room that stays up also gets back the walk mode `leaveInterior`'s
     * `leaveRoom()` took down, on the terms `mountRoom` armed it.
     *
     * The lighting is suspended only once the fade has gone BLACK: suspending
     * restores every tint to daylight, so doing it first drew the camp (or the
     * yard pane) at noon for the whole fade at night (owner 2026-10-13).
     */
    private async handoffInterior(...[fade, ...rest]: Parameters<typeof handoffRoom>): Promise<void> {
        try {
            await handoffRoom(async () => {
                await fade();
                this.suspendOutdoorLighting();
            }, ...rest);
        } catch (error) {
            if (this.scene.isActive()) {
                this.departing = false;
                this.restaging = false;
                this.player.inputLocked = false;
                if (!this.roomScene) {
                    this.resumeOutdoorLighting();
                    // The camp's 3D view `enterInterior` took down, on the same terms.
                    this.attachCamp3d();
                } else {
                    // A failed handoff publishes nothing it held: the watcher
                    // hands the camp over again when the editor next opens.
                    this.leaveYardCamp();
                    // The same door `mountRoom` opened: my house, or my own deed's lot.
                    this.editor.setHouseDoor(this.roomDoor(), this);
                    const room = this.walkRoom();
                    if (room && (!isOutdoorRoom(room) || this.lotView()) && !this.attachLotCamp3d()) this.home3dWalk.enterRoom();
                }
                this.cameras.main.fadeIn(BALANCE.homeRoomFadeMs, 0, 0, 0);
            }
            throw error;
        }
    }

    /** The saved rooms a door can lead to; a visited tent is not one (`viewRoom()`). */
    private interiorRooms(): RoomLayout[] {
        return this.plotRooms().filter(room => room.id !== EXTERIOR_ID && room.id !== TENT_ROOM_ID);
    }

    /** Every room on the plot, the yard included: a visitor's copy, or our own save. */
    private plotRooms(): readonly RoomLayout[] {
        return this.visits.snapshot()?.rooms ?? this.editor.rooms();
    }

    /**
     * The door to the other room on screen, or null (owner playtest
     * 2026-11-21): the main room's in its back wall once the house has a
     * back room, and the back room's way back. Never a slot's lot, which is
     * one yard-shaped room, nor the tent.
     */
    private innerDoor(): InnerDoor | null {
        if (this.lotView()) return null;
        const room = this.viewRoom();
        return room ? innerDoorOf(room, this.interiorRooms()) : null;
    }

    /** The inner door the walker is standing at, or null. */
    private atInnerDoor(): InnerDoor | null {
        const door = this.innerDoor();
        if (!door) return null;
        const cell = this.cursorCell();
        return cell.x === door.at.x && cell.y === door.at.y ? door : null;
    }

    /**
     * Walking INTO the inner door goes through it, as a road out of a map
     * does (`DistrictScene.maybeDepart`): standing on its step never does,
     * only walking the way it opens. The intent is the held direction, not
     * the body's velocity, which the wall stops. A click walk goes through
     * only when it was sent to the door, and never in the door's own grace
     * after arriving, so the step you come in on does not send you back.
     */
    private maybeWalkIntoInnerDoor(): void {
        if (this.departing || this.dialogBusy || this.visitBusy || this.editor.open() || this.sitting) return;
        if (!this.player?.isMoving || this.isUiCaptured()) return;
        if (Date.now() - this.interiorEnteredAt <= INTERIOR_DOOR_GUARD_MS) return;
        const door = this.atInnerDoor();
        if (!door || !this.player.direction.includes(door.intent)) return;
        if (this.clickWalk.active && this.clickWalk.targetKey !== INNER_DOOR_WALK_KEY) return;
        void this.walkThroughInnerDoor().catch(this.crashReports.reportRejection('PlotScene.walkThroughInnerDoor'));
    }

    /**
     * Through the door to the other room (owner playtest 2026-11-21): the
     * curtain the front door uses comes down, the room changes behind it,
     * and the walker stands on the far side of the same door, facing on in.
     * No dialog, no choice: a door goes where it is. Both rooms keep their
     * own layouts; the 3D view is taken down and put up again on the new
     * room, keeping the renderer the visit is in (`leaveRoom()` without
     * `endVisit`), as a door between rooms always has.
     */
    private async walkThroughInnerDoor(): Promise<void> {
        const door = this.innerDoor();
        if (!door || !this.roomScene || this.departing || !this.player?.sprite) return;
        const index = this.editor.rooms().findIndex(room => room.id === door.to);
        if (!this.visits.readOnly() && index < 0) return;
        this.departing = true;
        this.player.inputLocked = true;
        this.innerDoorArrival = null;
        this.clickWalk.cancel();
        const curtain = this.sceneLoading;
        try {
            if (curtain) {
                curtain.begin(this.scene.key, { cover: true });
                await curtain.whenCoverPainted();
            } else {
                await this.fadeOut(BALANCE.homeRoomFadeMs);
            }
            if (!this.scene.isActive()) return;
            // The room ahead is drawn as it is staged: its pieces' pictures
            // come while the curtain is down. In 3D the view has its own.
            const ahead = (this.visits.snapshot()?.rooms ?? this.editor.rooms()).find(room => room.id === door.to);
            if (ahead?.placed.length && !this.home3dWalk.isOpen()) {
                await this.loadPlacedArt(ahead.placed);
                if (!this.scene.isActive()) return;
            }
            await this.home3dWalk.leaveRoom();
            if (!this.scene.isActive()) return;
            // Visitors only change a local view selection; no save write.
            if (this.visits.readOnly()) this.visitedRoomId.set(door.to);
            else this.editor.selectRoom(index);
            // The editor refuses a switch while a save is in flight: then the
            // door stays shut, and the curtain lifts on the room still here.
            if (this.viewRoom()?.id !== door.to) return;
            this.pendingRoomSpawn = { cell: door.arrive, face: door.face };
            this.standingRoomId = door.to;
            this.standingCell = undefined;
            // Restage now, under the curtain, rather than on the watcher's
            // next pass: the reveal must open on the room arrived in.
            const next = this.viewRoom();
            if (next && !this.sameShape(next)) {
                this.stageRoom(next);
                void this.respawnResidents(next);
                this.applyRoomEffects();
            }
            this.interiorEnteredAt = Date.now();
            void this.roomAnnouncer.announce(this.storyText(`story.home.room.${door.to}`), 'polite');
        } finally {
            if (this.scene.isActive()) {
                this.pendingRoomSpawn = undefined;
                this.departing = false;
                this.enterWalk();
                // The walker stays where the door put them until the room is
                // on screen: the arrow that walked them in is still held
                // when the room changes under the card, and unlocked here it
                // walked them on, unseen, a cell past the door they came in
                // by (home-back-room e2e, 2026-11-22). Once the card is up,
                // a key still held walks on into the room, in sight.
                const walk = ++this.innerDoorWalk;
                const unlock = () => {
                    if (!this.scene.isActive() || walk !== this.innerDoorWalk || this.departing) return;
                    this.player.inputLocked = false;
                    // Same tick as the unlock, so no frame has moved them yet.
                    const roomId = this.viewRoom()?.id;
                    const sprite = this.player.sprite;
                    this.innerDoorArrival = roomId && sprite
                        ? { roomId, cell: worldToCell(this.houseOrigin, sprite.x, sprite.y) }
                        : null;
                };
                if (curtain) void curtain.arrive(this.scene.key).finally(unlock);
                else {
                    this.cameras.main.fadeIn(BALANCE.homeRoomFadeMs, 0, 0, 0);
                    unlock();
                }
            }
        }
    }

    /**
     * Out of the house to the camp: at the door, or with `back`, the spot the
     * yard's Decorate was pressed on (`walkBackToYard`). That walk back is
     * always under the curtain, the editor's 3D view or the 2D yard pane
     * alike, since the room behind either was never the player's to see.
     */
    private async leaveInterior({ back }: { back?: YardSpot } = {}): Promise<void> {
        if (!this.roomScene || this.departing) return;
        this.departing = true;
        this.player.inputLocked = true;
        // Whatever fails on the way out gives back what this walk took
        // (#6016: "sometimes impossible to leave the house without
        // reloading"), unless the scene is no longer this walk's to give:
        // shut down, restarted, or already handed to Phaser by something else.
        const visit = this.stagingGeneration;
        const stillHere = () => this.scene.isActive() && visit === this.stagingGeneration && !this.handingOff;
        try {
            // Walking the room in 3D, the curtain covers it before it goes, so
            // the 2D room it gives back is never on screen (owner 2026-11-04).
            await this.coverBefore3dLeaves(Scenes.Plot, !!back || this.home3d.isOpen() || this.home3dWalk.isOpen() || this.camp3dWalk.isOpen());
            // The docked editor's camp goes with the room it was handed from.
            this.leaveYardCamp();
            // Each view resolves only once its overlay has unmounted, which
            // nothing else bounds: past `leaveViewMs` the walk has failed.
            await boundDoorStep('Home3dWalkService.leaveRoom', this.home3dWalk.leaveRoom(true), HOME_3D_WALK.leaveViewMs);
            await boundDoorStep('Camp3dWalkService.leavePlot', this.leaveLotCamp3d(), HOME_3D_WALK.leaveViewMs);
        } catch (error) {
            if (stillHere()) this.giveBackAfterFailedLeave();
            throw error;
        }
        this.editor.setHouseDoor(null, this);
        try {
            await this.handoffInterior(
                () => this.fadeOut(BALANCE.homeRoomFadeMs),
                () => { this.restaging = true; },
                async () => {
                    await this.transitionTo(Scenes.Plot, back ? { from: 'room', back } : { from: 'room' });
                    // Resolved with the room still here and nothing leaving
                    // it: the handoff was refused (`BaseScene.transitionToKey`).
                    if (stillHere()) throw new DoorHandoffRefused(Scenes.Plot);
                },
            );
        } catch (error) {
            // `handoffInterior` has given back the walker, the walk mode and
            // the light; the curtain put down for the camp is this walk's.
            if (stillHere()) this.sceneLoading?.abandon(Scenes.Plot);
            throw error;
        }
    }

    /**
     * A walk out of the house that failed before its handoff: back what it
     * took, as `handoffInterior`'s catch gives it back for a room that stays
     * up. The curtain put down for the camp lifts on the room, the walker is
     * unlocked, the editor's house door is back, and walk mode comes up on
     * the terms `mountRoom` armed it (never for the yard).
     */
    private giveBackAfterFailedLeave(): void {
        this.sceneLoading?.abandon(Scenes.Plot);
        this.departing = false;
        this.player.inputLocked = false;
        this.editor.setHouseDoor(this.roomDoor(), this);
        const room = this.walkRoom();
        if (room && (!isOutdoorRoom(room) || this.lotView())) this.enterWalk();
    }

    /**
     * At the front door: on its cell, or a step beside or before it with
     * nothing else there for the key (owner 2026-12-21: half a step off the
     * one cell, E did nothing).
     */
    private atDoor(): boolean {
        const room = this.viewRoom() ?? tentRoom();
        const cell = this.cursorCell();
        if (atRoomDoor(room, cell)) return true;
        return besideRoomDoor(room, cell) && !this.nearbyResident() && !this.interiorInteraction();
    }

    private nearbyResident(): ResidentSprite | undefined {
        for (const cell of interactCells(this.cursorCell())) {
            const resident = this.residentAt(cell.x, cell.y);
            if (resident) return resident;
        }
        return undefined;
    }

    private updateRoomWalker(): void {
        if (!this.roomScene || !this.player?.sprite || !this.houseSet) return;
        if (this.sitting && this.editor.open()) this.standUp();
        if (this.sitting) return;
        // The yard remains an editor view, never a room to walk around in,
        // and another room the editor showed is not where the player stands
        // (owner playtest 2026-11-21: rooms are walked to through their
        // doors): with the editor shut, the room on screen is the one they
        // stand in, at the spot they stood on. On the way out
        // (`leaveInterior`) it stays drawn: switching would paint the
        // house's inside under the closing fade.
        if (!this.editor.open() && !this.departing) {
            const shown = this.viewRoom()?.id;
            if (this.lotView()) {
                // A slot's lot is yard-shaped, and kept as it always was.
                if (shown === EXTERIOR_ID) {
                    this.editor.selectRoom(0);
                    return;
                }
            } else if (!this.visits.readOnly() && shown && shown !== this.standingRoomId) {
                const index = this.editor.rooms().findIndex(room => room.id === this.standingRoomId);
                if (this.standingCell) this.pendingRoomSpawn = { cell: this.standingCell };
                this.editor.selectRoom(index >= 0 ? index : 0);
                return;
            }
        }
        this.maybeWalkIntoInnerDoor();
        const row = worldToCell(this.houseOrigin, this.player.sprite.x, this.player.sprite.y).y;
        this.player.sprite.setDepth(residentDepth(row));
        this.player.shadow?.setDepth(residentDepth(row) - 0.001);
    }

    /** Physics and the editor use the same saved footprints and door path. */
    private refreshRoomPhysics(room: RoomLayout, respawn = false): void {
        if (!this.roomScene || !this.player?.sprite) return;
        // The collider is NOT destroyed here. `attachPlayerCollider` below owns
        // it and destroys the old one itself; doing it here as well left
        // `this.playerCollider` pointing at a destroyed object, and Phaser's
        // `Collider.destroy()` nulls its own `world` on the way out — so the
        // second destroy threw `Cannot read properties of null (reading
        // 'removeCollider')` and left the base on a black screen.
        this.obstacles?.destroy(true, true);
        this.obstacles = buildColliders(this, roomColliders(room));
        this.attachPlayerCollider();
        if (this.sitting && this.playerCollider) this.playerCollider.active = false;
        const walk = roomWalkBounds(room);
        this.physics.world.setBounds(walk.x, walk.y, walk.width, walk.height);
        // A room narrower or shorter than the view sits in its middle, as a
        // small outdoor map does (`district-letterbox.ts`), not against the
        // view's top-left corner: at zoom 8 on the 1920x1080 game the 12x8
        // main room is 1536 px wide and the 8x6 back room (and the tier-1
        // room, and the tent) 1024x896, on every screen, not just the e2e
        // one. The margin stays the camera's black: no mirrored backdrop
        // around the inside of a house.
        followWithFixedZoom(this, this.player.sprite, this.descriptor.zoom, roomCameraBounds(room), { centreShortAxes: true });
        // A restage stands the walker on the front door, unless they came
        // through an inner door or back from the editor's other room
        // (`pendingRoomSpawn`, spent here).
        const spawn = respawn ? this.pendingRoomSpawn : undefined;
        if (respawn) this.pendingRoomSpawn = undefined;
        const before = respawn ? (spawn?.cell ?? roomDoor(room))
            : worldToCell(this.houseOrigin, this.player.sprite.x, this.player.sprite.y);
        const cell = safeRoomCell(room, before);
        if (respawn || cell.x !== before.x || cell.y !== before.y) {
            const point = cellToWorld(this.houseOrigin, cell.x, cell.y);
            this.placeLeader(point.x + CELL_PX / 2, point.y + CELL_PX / 2);
        }
        if (spawn?.face) this.player.face(spawn.face);
    }

    private teardownInterior(): void {
        // The WATCHER first, before anything that can throw. Everything below
        // tears down Phaser objects, and on a shutdown path Phaser has already
        // destroyed some of them — a throw in the middle used to leave this
        // effect alive on a dead scene, which is the crash this ordering
        // exists to prevent (see `sceneEffect`). Nothing else here can
        // resurrect work; the watcher can.
        this.roomWatcher?.destroy();
        this.roomWatcher = undefined;
        this.plotPermissionWatcher?.destroy();
        this.plotPermissionWatcher = undefined;
        this.yardCampWatcher?.destroy();
        this.yardCampWatcher = undefined;
        // A walk back out armed on this room's editor goes with the room.
        this.editor.forgetWhenClosed(this);
        this.adoptOutdoorLighting(undefined);
        this.detachHome3d?.();
        this.detachHome3d = undefined;
        this.leaveYardCamp();
        // Then effects: the ambience and the tint are drawn INTO the room,
        // and the bgm has to hand the plot's own theme back before the fade.
        this.clearRoomEffects();
        this.houseSet?.destroy();
        this.houseSet = undefined;
        this.stagedRoom = undefined;
        this.stopDrawingPieceToolbar();
        this.cursorRect?.destroy();
        this.cursorRect = undefined;
        this.cursorLabel?.destroy();
        this.cursorLabel = undefined;
        this.gridLines?.destroy();
        this.gridLines = undefined;
        this.residentTimer?.destroy();
        this.residentTimer = undefined;
        for (const resident of this.residentSprites.values()) resident.destroy();
        this.residentSprites.clear();
    }

    /**
     * Draw the room in its own world coordinates and keep it in step with the
     * editor: an `effect` on the store's rooms redraws after every commit,
     * so the picture is never a stale copy of the save.
     */
    private buildHouse(room: RoomLayout): void {
        this.stageRoom(room);

        // Keep the picture in step with whichever room it is drawing: an
        // editor commit at home, or an owner redecorating around a live
        // visitor (doc 22 §6.1 re-sends the snapshot on commit).
        this.roomWatcher = this.sceneEffect(() => {
            this.editor.open(); // Reconcile the walker when the editor closes.
            const next = this.viewRoom() ?? tentRoom();
            untracked(() => {
                if (!next) return;
                    // A room SWITCH is not a commit. The editor's room
                    // buttons move between the cabin (12x8) and the yard
                    // (8x4), and everything geometric here — the origin the
                    // set is centred on, the grid lines, the cell a click
                    // converts to — was computed from the room that was on
                    // screen when the house was entered. Refreshing in place
                    // therefore drew an 8x4 yard under a 12x8 grid, half of
                    // whose cells the validator then refused with the click
                    // landing nowhere near where it was aimed: the second
                    // half of the playtest's dead clicks (2026-09-15).
                // Restage instead, so the geometry is the room's own.
                if (!this.houseSet || !this.sameShape(next)) {
                    // The editor is leaving the room the player stands in:
                    // remember where, for when it closes (`updateRoomWalker`).
                    if (this.stagedRoom?.id === this.standingRoomId && next.id !== this.standingRoomId && this.player?.sprite) {
                        this.standingCell = worldToCell(this.houseOrigin, this.player.sprite.x, this.player.sprite.y);
                    }
                    this.stageRoom(next);
                    if (next.id === this.standingRoomId) this.standingCell = undefined;
                    // The residents were stood on the OLD room's cells,
                    // and a restage moved the origin out from under them.
                    // They are part of the picture, so they move with it.
                    void this.respawnResidents(next);
                } else {
                    // Draw what we have NOW — the room must never lag a
                    // commit behind — then, if this commit introduced a
                    // flower whose atlas is not in yet, draw again once
                    // it lands. The second pass re-reads the current room
                    // rather than closing over `next`, so a burst of
                    // commits cannot repaint a stale one.
                    this.houseSet.refresh(next);
                    this.refreshRoomPhysics(next);
                }
                this.applyRoomEffects();
                void this.loadAnimatedProps(next).then(loaded => {
                    // A CDN fetch is long enough to walk out of the house in:
                    // the effect's own guard was true when this started and
                    // says nothing about now.
                    if (!this.scene.isActive()) return;
                    const current = this.viewRoom();
                    if (loaded && current && this.houseSet) {
                        this.houseSet.refresh(current);
                        this.applyRoomEffects();
                    }
                });
            });
        });
    }

    /**
     * Stand the residents up again on the room that is now on screen.
     *
     * Two callers want the same three lines — the residents dialog closing
     * (somebody moved in or out) and a room switch (the geometry moved out
     * from under them) — and the wander timer has to be dropped with them or
     * it keeps walking sprites that no longer exist.
     */
    private async respawnResidents(room: RoomLayout): Promise<void> {
        if (!this.houseOpen) return;
        this.residentTimer?.destroy();
        this.residentTimer = undefined;
        for (const resident of this.residentSprites.values()) resident.destroy();
        this.residentSprites.clear();
        await this.spawnResidents(room);
    }

    /** Is the staged geometry still this room's? */
    private sameShape(room: RoomLayout): boolean {
        return (
            this.stagedRoom?.id === room.id &&
            this.stagedRoom.w === room.w &&
            this.stagedRoom.h === room.h
        );
    }

    /**
     * Build (or rebuild) everything whose position depends on the room's
     * SHAPE: the interior set, the placement grid and the cursor. Split out
     * of `buildHouse` so a room switch can re-run it without re-creating the
     * watcher that would then be watching itself.
     */
    private stageRoom(room: RoomLayout): void {
        this.suspendOutdoorLighting();
        // Light and ambience geometry must grow even when their swatches
        // stay the same across an expansion or a room switch.
        this.clearRoomEffects();
        this.houseSet?.destroy();
        this.gridLines?.destroy();
        this.cursorRect?.destroy();
        this.cursorLabel?.destroy();
        this.stagedRoom = { id: room.id, w: room.w, h: room.h };
        // The yard is outdoors (owner playtest 2026-10-07): the camp's own
        // day/night, put up BEFORE the set so its ground, its structure and
        // its pieces all register with it as they are drawn. A room has none
        // and keeps its style's ambient (`applyRoomLight`).
        this.adoptOutdoorLighting(isOutdoorRoom(room) ? PLOT_LIGHTING[this.viewTerrain().id] : undefined);

        this.houseOrigin = { ...ROOM_ORIGIN };
        this.refreshRoomPhysics(room, true);
        this.houseSet = buildInteriorSet({
            scene: this,
            room,
            style: this.homeStyle(),
            originX: this.houseOrigin.x,
            originY: this.houseOrigin.y,
            debug: this.debugMarkers,
            text: (x, y, text, size, overrides) => this.addDistrictText(x, y, text, size, overrides),
            nameOf: (def: FurnitureDef) => this.storyText(def.nameKey),
            animatedProp: (def: FurnitureDef) =>
                animatedPropHandle(this, this.sheetLoader, def.baseTexture),
            swatchSkin: (ref: SheetSwatchRef) => this.swatchSkin(ref),
            atlasKey: (tileset: string) => this.dungeonLoader.atlasKey(tileset),
            reducedMotion: this.prefersReducedMotion,
            shadow: this.shadowArt,
            gardenDay: () => this.gardenDay,
            sparkleArt: () => this.sparkleArt,
            flowerSway: this.flowerSway,
            yardGround: () => this.yardGroundArt(this.viewRoom() ?? room),
            houseVisuals: this.houseVisuals,
            backDoor: this.lotView() ? null : innerDoorOf(room, this.interiorRooms())?.wall ?? null,
        });

        // The cells you are placing ON, drawn only while the editor is open.
        // The floor is one flat colour, so without this the player is aiming
        // a cell-sized cursor at a surface with no cells on it — half of the
        // playtest's "hard to distinguish things" (2026-09-12). Kept faint
        // and editor-only: a room being looked at is not a spreadsheet.
        this.gridLines = this.add
            .graphics()
            .setDepth(INTERIOR_DEPTHS.rug - 0.1)
            .setVisible(false);
        this.gridLines.lineStyle(1, 0xffffff, 0.18);
        for (let x = 0; x <= room.w; x++) {
            const world = cellToWorld(this.houseOrigin, x, 0);
            this.gridLines.lineBetween(world.x, world.y, world.x, world.y + room.h * CELL_PX);
        }
        for (let y = 0; y <= room.h; y++) {
            const world = cellToWorld(this.houseOrigin, 0, y);
            this.gridLines.lineBetween(world.x, world.y, world.x + room.w * CELL_PX, world.y);
        }

        this.cursorRect = this.add
            .rectangle(0, 0, CELL_PX, CELL_PX)
            .setOrigin(0)
            // A 2px high-contrast OUTLINE, never a tint alone (WCAG 2.4.11)
            .setStrokeStyle(2, 0xffffff)
            .setDepth(INTERIOR_DEPTHS.cursor);
        this.cursorLabel = makeWorldTextReadable(this.addDistrictText(0, 0, '', 6, { color: '#ffffff' }))
            .setOrigin(0.5, 1)
            .setDepth(INTERIOR_DEPTHS.label);
    }

    // ─── room effects (doc 31 §2.2, D3) ───

    /**
     * Put the room's resolved effects on screen: particles in the air, a
     * track on the speakers, a tint over the picture, a mood the residents
     * read. Cosmetic-plus and nothing else — no branch here may ever reach a
     * stat, a price or a drop table (`room-effects.config.ts`'s header).
     *
     * Idempotent, and cheap when nothing changed: the whole thing is one
     * comparison against the last resolution, which matters because the
     * commit watcher calls it after EVERY editor action.
     */
    private applyRoomEffects(): void {
        const next = this.houseSet?.effects() ?? {};
        if (sameRoomEffects(next, this.roomEffects)) {
            // An undecorated room resolves to `{}`, which is also what a fresh
            // stage starts from — but it still has its STYLE's ambient tint,
            // and nothing would draw it if "no change" meant "no light".
            if (!this.lightOverlay && this.houseSet) this.applyRoomLight(next);
            return;
        }
        const moodChanged = next.mood !== this.roomEffects.mood;
        this.roomEffects = next;

        this.applyRoomLight(next);
        this.applyRoomBgm(next);
        void this.applyRoomAmbience(next);
        // The residents' cadence and idle animation are the mood (doc 31
        // §2.2's `residentMood`), so a mood that changed under them restarts
        // the wander they are already running.
        if (moodChanged) {
            const room = this.viewRoom();
            if (room && this.residentSprites.size > 0) this.startResidentWander(room);
        }
    }

    /**
     * Ambient tint, laid over the room. One rectangle, never a per-object tint.
     *
     * A swatch's or a rug's `light` wins; without one the room still has the
     * STRUCTURE's own (ticket #1583) — warm under canvas, cool under stone —
     * leaned a touch toward the hour outside as the room is staged
     * (`ambientAtHour`), and the room-effects light REPLACES that, it never
     * stacks on it, nor follows the clock. The
     * rectangle covers the wall face as well as the floor: light falls on
     * the whole room, not on the part you can walk on.
     */
    private applyRoomLight(effects: RoomEffects): void {
        this.lightOverlay?.destroy();
        this.lightOverlay = undefined;
        const room = this.viewRoom() ?? (this.houseSet ? tentRoom() : undefined);
        // The yard is lit by the town's day and night (`stageRoom`), never by
        // a room's lamp or a style's warmth.
        if (!room || isOutdoorRoom(room)) return;
        const tint = effects.light ? LIGHT_TINT[effects.light]
            : ambientAtHour(homeStyleAmbient(this.homeStyle().id), this.outdoorLightingFrame());
        if (tint.alpha <= 0) return;
        const faceAbove = WALL_FACE_PX - CELL_PX;
        const height = room.h * CELL_PX + faceAbove;
        this.lightOverlay = this.add
            .rectangle(
                this.houseOrigin.x + (room.w * CELL_PX) / 2,
                this.houseOrigin.y - faceAbove + height / 2,
                room.w * CELL_PX,
                height,
                tint.colour,
                tint.alpha,
            )
            // Over the furniture and the residents, under the editor cursor
            // and its label: a tint is light in the room, not a filter on the
            // controls (and the cursor's contrast is a WCAG promise).
            .setDepth(INTERIOR_DEPTHS.surface + 0.5);
    }

    /**
     * A room's own track, or the plot's when it has none.
     *
     * `MusicService` is HTMLAudio (doc 31 §2.2 says so in as many words) —
     * never Phaser's sound manager, which is not on the mixer's volume
     * sliders and would play under a muted game.
     */
    private applyRoomBgm(effects: RoomEffects): void {
        if (effects.bgm) {
            this.musicService.play(effects.bgm, { crossfadeMs: 800, fadeInMs: 800 });
            this.roomBgmPlaying = true;
            return;
        }
        if (this.roomBgmPlaying) {
            // Back to the CAMP's theme, not the plot's old one (doc 33 §3):
            // each terrain has its own, and the descriptor is the only thing
            // that knows which camp this visit is standing on (and, after
            // dark, its night track: `mapMusic`).
            this.musicService.play(this.mapMusic(), { crossfadeMs: 800, fadeInMs: 800 });
            this.roomBgmPlaying = false;
        }
    }

    /**
     * The particle overlay drifting through the room — one ambience per room
     * (doc 31 §2.2), a handful of looping emitters on a deterministic
     * lattice.
     *
     * Deterministic, not scattered: two coprime strides walk the room's free
     * width and height, so the owner and a visitor looking at the same room
     * see petals in the same places, and a redraw does not teleport them.
     * Reduced motion turns the whole thing off rather than freezing it —
     * a frozen particle is a smudge on the floor, and doc 30 A6 §5's
     * "hold frame 0" is a rule for art that is PART of the room.
     */
    private async applyRoomAmbience(effects: RoomEffects): Promise<void> {
        const token = ++this.ambienceToken;
        this.clearAmbience();
        const room = this.viewRoom();
        if (!effects.ambience || !room || this.prefersReducedMotion) return;

        const key = this.particles.resolveParticleKey(AMBIENCE_PARTICLE[effects.ambience]);
        if (!key) return; // the sheet is not in the manifest — no ambience, no error

        const scale = AMBIENCE_SCALE[effects.ambience];
        // Row 0 is the wall; ambience drifts over the floor.
        for (const cell of ambienceEmitterCells(room)) {
            const world = cellToWorld(this.houseOrigin, cell.x, cell.y);
            // Asked BEFORE the loader is, not just after: the atlas fetch is
            // inside `playLoopAt`, so a scene that died during the previous
            // emitter's fetch would otherwise have this one built on it.
            if (!this.scene.isActive()) return;
            const instance = await this.particles.playLoopAt(
                this,
                key,
                world.x + CELL_PX / 2,
                world.y + CELL_PX / 2,
            );
            // Two commits in flight, or the player walked out while the
            // atlas was being fetched: this mount is stale, and its sprites
            // would otherwise drift over a room that no longer wants them.
            if (token !== this.ambienceToken || !this.houseOpen) {
                instance.stop(true);
                return;
            }
            instance.sprite
                .setScale(scale)
                .setDepth(INTERIOR_DEPTHS.surface + 0.4)
                .setAlpha(0.85);
            this.ambience.push(instance);
        }
    }

    private clearAmbience(): void {
        for (const instance of this.ambience) instance.stop(true);
        this.ambience = [];
    }

    /** Everything `applyRoomEffects` put on screen, taken back off it. */
    private clearRoomEffects(): void {
        this.ambienceToken++;
        this.clearAmbience();
        this.lightOverlay?.destroy();
        this.lightOverlay = undefined;
        if (this.roomBgmPlaying) {
            // …but only while we are still ON the plot. This also runs from
            // `onShutdown` — the host left while we were inside their house,
            // say — and crossfading the plot's theme in on the way to the
            // hub would put a second of the wrong music under the transition
            // the hub is about to start its own track over.
            if (this.scene.isActive()) {
                this.musicService.play(this.mapMusic(), { crossfadeMs: 600, fadeInMs: 600 });
            }
            this.roomBgmPlaying = false;
        }
        this.roomEffects = {};
    }

    /**
     * Step through the door without the walk (`__pmdTestApi.openPlotHouse`,
     * doc 11) — the plot's `placeDebugTrap`. Runs the REAL `enterInterior`,
     * fade and all, so what a probe then reads is the room a player sees.
     *
     * False during the handoff; polling through the current scene returns
     * true only once HomeRoomScene has actually staged the room.
     */
    async openDebugInterior(): Promise<boolean> {
        this.friendPlots.lot.set(null);
        await this.enterInterior();
        return this.houseOpen;
    }

    /**
     * Fetch the picture of every piece standing in this room, and the sheet
     * atlas of every animated one (doc 30 §3.2, A6), and report whether any
     * of them were NEW.
     *
     * Only what is placed: the catalogue has ten flower strips and a room
     * usually holds one or two, so loading the whole family on entry would
     * cost ten atlases to draw one flower. Each sheet is paid for once per
     * session, and a 404 is remembered by the loader, so the repeat calls
     * from the commit watcher are free.
     */
    private async loadAnimatedProps(room: RoomLayout): Promise<boolean> {
        const visit = this.stagingGeneration;
        const keys = new Set(
            room.placed
                .map(item => getFurnitureDef(item.furnitureId))
                .filter(def => def?.animated)
                .map(def => def!.baseTexture),
        );
        let loadedAny = room.placed.length > 0 && (await this.loadPlacedArt(room.placed));
        for (const key of keys) {
            if (this.sheetLoader.isLoaded('objects', key)) continue;
            // Same guard, and the same reason, as `loadSwatchAtlases`'s: a
            // scene that went away while one sheet was in flight must not
            // queue the next into a dead loader.
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return loadedAny;
            loadedAny = (await ensureAnimatedProp(this, this.sheetLoader, key)) || loadedAny;
        }
        // Both halves of the SURFACE, and both ORed in: either one landing
        // is a reason to redraw, and `||` on an already-true flag must not
        // short-circuit the fetch the other half still has to do.
        if (!this.scene.isActive() || visit !== this.stagingGeneration) return loadedAny;
        const sheets = await this.loadSwatchSheets(room);
        if (!this.scene.isActive() || visit !== this.stagingGeneration) return sheets || loadedAny;
        const atlases = await this.loadSwatchAtlases(room);
        if (!this.scene.isActive() || visit !== this.stagingGeneration) return sheets || atlases || loadedAny;
        const yard = isOutdoorRoom(room) && (await this.loadYardArt());
        return sheets || atlases || yard || loadedAny;
    }

    // ─── the yard pane: the editor's yard, drawn in the room (owner playtest 2026-10-07) ───

    /**
     * What the yard pane draws besides its pieces: the camp on screen's map
     * (for the door) and painting (the ground), and the structure's sheet.
     * The plot loaded all three on the way in and Phaser's caches are the
     * game's, so this is nearly always free; a miss is a load, and a failure
     * leaves the yard on generic grass. True when something landed — the
     * caller redraws, as for an animated prop.
     */
    private async loadYardArt(): Promise<boolean> {
        const visit = this.stagingGeneration;
        const lot = this.lotView();
        if (lot) return this.loadLotArt(lot.slot);
        const current = () => this.scene.isActive() && visit === this.stagingGeneration;
        const descriptor = this.viewTerrain().descriptor;
        const house = this.viewStructure();
        const ground = () => this.textures.exists(belowTextureKey(descriptor));
        const had = { ground: ground(), house: this.yardHouseLevel(house) };
        try {
            await this.ensureDistrictAssets(descriptor);
            await this.loadYardHouse(house, current);
        } catch (error) {
            console.warn('[Plot] the yard pane could not load its camp; it draws generic grass', error);
        }
        // The camp's map may only have landed now. The docked editor's camp
        // (`syncYardCamp`) is refused without it, and with no camp the Yard
        // has no 3D view at all (doc 77 A5), so ask again once it is here.
        if (current() && this.interiorOpen && !this.detachYardCamp) this.syncYardCamp(this.editor.open());
        return (!had.ground && ground()) || this.yardHouseLevel(house) > had.house;
    }

    /**
     * Where the yard sits on its camp, in the camp painting's pixels: the
     * door off the map's own "Stations" layer, and the grid centred on it
     * (`yardOrigin`) — the same answer the plot gave outside, asked of the
     * cached map because the room scene never mounted it. Undefined without
     * the map.
     */
    private yardOnCamp(room: RoomLayout): { descriptor: DistrictDescriptor; door: MapPoint; origin: MapPoint } | undefined {
        const descriptor = this.viewTerrain().descriptor;
        const map = this.cachedCampMap();
        const door = map ? campDoor(map) : undefined;
        if (!door) return undefined;
        return { descriptor, door, origin: yardOrigin(door, this.editor.tier(), { w: room.w, h: room.h }) };
    }

    /** The camp on screen's map as the tilemap cache holds it, read; undefined while it is not cached. */
    private cachedCampMap(): DistrictMapData | undefined {
        const entry = this.cache.tilemap.get(districtCacheKey(this.viewTerrain().descriptor)) as { data?: TiledMapJson } | undefined;
        return entry?.data ? readDistrictMap(entry.data) : undefined;
    }

    /**
     * The camp under the owner's yard, for the docked editor (doc 77 §2.2,
     * A4): the outdoor plot's `campFacts` for the same camp, read off the
     * cached map `yardOnCamp` reads (this scene never mounts it), with the
     * yard at today's tier and the structure on the map's door. Undefined
     * while visiting, or while the map is not cached.
     */
    private yardCampFacts(): PlotFacts | undefined {
        if (this.visits.readOnly()) return undefined;
        const map = this.cachedCampMap();
        if (!map) return undefined;
        return yardCampFacts({
            terrain: this.viewTerrain(),
            map,
            tier: this.editor.tier(),
            yard: this.yardRoom() ?? null,
            house: this.campHouse(),
        });
    }

    /** The cut of the camp painting under this yard, or null to draw generic grass. */
    private yardCut(room: RoomLayout, descriptor: DistrictDescriptor, origin: MapPoint) {
        const key = belowTextureKey(descriptor);
        if (!this.textures.exists(key)) return null;
        const source = this.textures.get(key).source[0];
        return source ? yardGroundCut(origin, room, { w: source.width, h: source.height }) : null;
    }

    private yardSupports(descriptor: DistrictDescriptor) {
        // A cached texture says nothing about whether this visit mounted its deck.
        return descriptor.key === this.descriptor.key ? this.map?.activeGroundSurfaces ?? [] : [];
    }

    /** The yard pane's ground and structure, for `interior-set.ts`. */
    private yardGroundArt(room: RoomLayout): YardGroundArt {
        const lot = this.lotView();
        if (lot) return this.lotGroundArt(lot.slot, room);
        const camp = this.yardOnCamp(room);
        if (!camp) return { ground: null, house: null };
        const cut = this.yardCut(room, camp.descriptor, camp.origin);
        return {
            ground: cut ? { texture: belowTextureKey(camp.descriptor), cut } : null,
            supports: cut ? yardGroundSupportTiles(this.yardSupports(camp.descriptor), cut) : [],
            house: this.yardHouseArt(this.viewStructure(),
                { x: camp.door.x - camp.origin.x, y: camp.door.y - camp.origin.y }),
        };
    }

    /**
     * The same yard for the 3D view, as CDN paths: the camp's painting and
     * the cut of it, and the structure's sheet, size and door. Null while
     * visiting, where the yard pane is never shown, or without a yard. A
     * friend-plot slot's view has its own ground, visiting or not.
     */
    private home3dYardFacts(): Home3dYardFacts | null {
        const lot = this.lotView();
        if (lot) return this.home3dLotFacts(lot.slot, lot.room);
        const room = this.visits.readOnly() ? undefined : this.yardRoom();
        const camp = room ? this.yardOnCamp(room) : undefined;
        if (!room || !camp) return null;
        const cut = this.yardCut(room, camp.descriptor, camp.origin);
        const house = this.viewStructure();
        return {
            ground: cut && camp.descriptor.image ? { image: camp.descriptor.image, cut } : null,
            supports: cut ? yardGroundSupportTiles(this.yardSupports(camp.descriptor), cut) : [],
            // `intended` as the camp's facts carry it: the 3D yard asks the camp's model chain (doc 77 §3.2, B1).
            house: this.sheetLoader.exists('objects', house.sheet)
                ? home3dYardHouse(house, { x: camp.door.x - camp.origin.x, y: camp.door.y - camp.origin.y },
                    this.loadedHouseVisual(house), this.standingStructure(), 1, this.homeLevel())
                : null,
        };
    }

    /**
     * A slot's ground for the 3D view, as `lotGroundArt` draws it in 2D:
     * plain grass, and the show home on its centre cell while for sale.
     */
    private home3dLotFacts(slot: number, room: RoomLayout): Home3dYardFacts {
        if (this.lotView()?.sold) return { ground: null, supports: [], house: null };
        const house = showHouseFor(slot);
        const door = yardDoorCell(room);
        return {
            ground: null,
            supports: [],
            house: this.sheetLoader.exists('objects', house.sheet)
                ? home3dYardHouse(house, { x: door.x * CELL_PX + CELL_PX / 2, y: door.y * CELL_PX + CELL_PX / 2 },
                    this.loadedHouseVisual(house))
                : null,
        };
    }

    /**
     * Fetch the sheet atlas behind an ANIMATED wallpaper or floor (doc 31
     * §2.2, D3) — the surface's half of `loadAnimatedProps`.
     *
     * At most two per room, and the rate comes from the room's own ref
     * rather than from `ANIMATED_OBJECTS`: a wall fill has no furniture row
     * to hang a rate off, which is exactly why the swatch carries one.
     * A key the live manifest does not list (the D5 exports, until the
     * operator runs the exporter) is never requested at all and the room
     * draws its still twin.
     */
    private async loadSwatchSheets(room: RoomLayout): Promise<boolean> {
        const visit = this.stagingGeneration;
        let loadedAny = false;
        for (const ref of this.surfaceRefs(room)) {
            if (!isSheetSwatch(ref)) continue;
            if (this.sheetLoader.isLoaded('objects', ref.sheet)) continue;
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return loadedAny;
            const ok = await ensureSheetStrip(this, this.sheetLoader, ref.sheet, {
                fps: ref.fps,
                loop: true,
            });
            loadedAny = ok || loadedAny;
        }
        return loadedAny;
    }

    /**
     * Fetch the dungeon atlas behind a STILL wallpaper or floor (doc 22 §5.3)
     * — the other half of `loadSwatchSheets`, and the larger one: an atlas
     * swatch is two rows per dungeon across 104 dungeons, so this is very
     * nearly the whole catalogue.
     *
     * Nothing used to do this. `interior-set.ts` drew a swatch's still twin
     * only when its atlas HAPPENED to be in the texture registry from a
     * dungeon visited earlier in the session, so a decorated room was flat
     * `0xd9b06a` tan almost always — the "swatches aren't working, I only see
     * brown floor" report. (It was worse than intermittent: the key it asked
     * for was not one anything registers. See `InteriorSetOptions.atlasKey`.)
     *
     * At most TWO per room — the wall's and the floor's, deduplicated, and
     * only the ones this room actually names. A dungeon atlas is a real
     * download; prefetching the catalogue would be 104 of them to draw one
     * wall. Everything after the first is free:
     *
     *  - the texture is already in the registry (this visit, an earlier one,
     *    or a dungeon run) → no request, and no redraw either;
     *  - the loader already has it → `load()` returns without fetching;
     *  - it 404'd once → remembered as `error`, and skipped, which is what
     *    keeps the commit watcher from re-HEADing the CDN after every single
     *    editor action. A missing atlas just stays flat colour.
     */
    private async loadSwatchAtlases(room: RoomLayout): Promise<boolean> {
        const visit = this.stagingGeneration;
        let loadedAny = false;
        const asked = new Set<string>();
        for (const ref of this.surfaceRefs(room)) {
            const tileset = atlasSwatch(ref)?.tileset;
            if (!tileset || asked.has(tileset)) continue;
            asked.add(tileset);
            if (this.textures.exists(this.dungeonLoader.atlasKey(tileset))) continue;
            if (this.dungeonLoader.get(tileset)?.state === 'error') continue;
            // A scene that went away while the wall's atlas was in flight must
            // not queue the floor's into a dead loader; the callers re-read the
            // room after the await for the same reason.
            if (!this.scene.isActive() || visit !== this.stagingGeneration) return loadedAny;
            loadedAny = !!(await this.dungeonLoader.load(this, tileset)) || loadedAny;
        }
        return loadedAny;
    }

    /**
     * The two surfaces a room DRAWS, which is not the two it stores: a room
     * with no wallpaper or floor draws its structure's (ticket #1583), so the
     * loaders above fetch those too. Both ask the live manifest first, so a
     * style sheet the CDN does not carry yet costs nothing and the room draws
     * the style's still atlas tile instead.
     */
    private surfaceRefs(room: RoomLayout): SwatchRef[] {
        const surfaces = roomSurfaces(room, this.homeStyle());
        return surfaces ? [surfaces.wall, surfaces.floor] : [];
    }

    /** The handle an animated swatch draws its cells from, or null. */
    private swatchSkin(ref: SheetSwatchRef): ReturnType<typeof sheetStripHandle> {
        return sheetStripHandle(this, this.sheetLoader, ref.sheet, {
            fps: ref.fps,
            loop: true,
        });
    }

    /**
     * The editor cursor, drawn over the live room. Its footprint is the
     * carried piece's, tinted by validity — and the words "fits"/"blocked"
     * ride above it, because validity is never colour alone (doc 22 §10).
     */
    private updateCursorVisual(): void {
        this.drawCursor();
        this.syncPieceToolbar();
    }

    private drawCursor(): void {
        if (!this.cursorRect || !this.cursorLabel || !this.houseOpen) return;
        const room = this.viewRoom();
        this.gridLines?.setVisible(this.editor.open());
        if (!this.editor.open() || !room) {
            this.cursorRect.setVisible(false);
            this.cursorLabel.setVisible(false);
            return;
        }
        const cursor = this.cursorCell();
        const held = this.editor.heldDef();
        // With a piece in hand the outline is the box the rules test: its
        // anchor on the quantum and its turned bounds (doc 73 §6), which on
        // a whole tile and a quarter-turn is the footprint it always was.
        const box = held ? this.editor.heldBox() : null;
        const size = box ?? { w: 1, h: 1 };
        const world = box ? cellToWorld(this.houseOrigin, box.x, box.y) : cellToWorld(this.houseOrigin, cursor.x, cursor.y);

        this.cursorRect
            .setPosition(world.x, world.y)
            .setSize(size.w * CELL_PX, size.h * CELL_PX)
            .setVisible(true);

        if (this.editor.open() && held) {
            const ok = this.editor.validity()?.ok !== false;
            this.cursorRect.setStrokeStyle(2, ok ? 0x8fe08f : 0xff9a8f);
            this.cursorRect.setFillStyle(ok ? 0x8fe08f : 0xff9a8f, 0.25);
            const key = this.editor.validityKey();
            this.cursorLabel
                .setText(key ? this.storyText(key) : '')
                .setPosition(world.x + (size.w * CELL_PX) / 2, world.y - 2)
                .setVisible(true);
        } else {
            this.cursorRect.setStrokeStyle(2, 0xffffff);
            this.cursorRect.setFillStyle(0xffffff, 0);
            // Empty-handed, the cursor is a POINTER, so it names and outlines
            // whatever it is pointing at — a resident first, then the piece
            // standing there. Playtest 2026-09-12: "hard to distinguish
            // things". A 1×1 box on a 2×1 table, with nothing written above
            // it, tells the player neither which object they are on nor how
            // much of the floor it takes.
            const resident = this.residentAt(cursor.x, cursor.y);
            const item = resident ? undefined : itemAt(room, cursor);
            const def = item ? getFurnitureDef(item.furnitureId) : undefined;
            if (item && def) {
                const footprint = footprintBox(def, item);
                const itemWorld = cellToWorld(this.houseOrigin, item.x, item.y);
                this.cursorRect
                    .setPosition(itemWorld.x, itemWorld.y)
                    .setSize(footprint.w * CELL_PX, footprint.h * CELL_PX);
                // While the piece toolbar is up over it, the bar names the
                // piece (as the 3D views hide their name chip), and the bar
                // stands where this label would.
                this.cursorLabel
                    .setText(this.storyText(def.nameKey))
                    .setPosition(itemWorld.x + (footprint.w * CELL_PX) / 2, itemWorld.y - 2)
                    .setVisible(this.pieceToolbar.mode() !== 'selected');
                return;
            }
            this.cursorLabel
                .setText(resident ? resident.label : '')
                .setPosition(world.x + CELL_PX / 2, world.y - 2)
                .setVisible(!!resident);
        }
    }

    /**
     * The piece toolbar over the 2D room (#4474 part 3): while the editor
     * is open here (not under the 3D view, which draws its own, and never
     * for a visitor), this scene is a view that draws the bar, and it
     * publishes where, in client px, through the camera and the canvas's
     * on-page box, so the bar centres on it and stands just above it (below
     * it, at the top of the view): `pieceToolbarWorldBox`. Every frame,
     * because the camera follows; the service keeps only a change.
     */
    private syncPieceToolbar(): void {
        const rect = this.cursorRect;
        const drawn = !!rect && rect.visible && this.houseOpen && this.editor.open()
            && !this.home3d.isOpen() && !this.visits.readOnly();
        if (!drawn) {
            this.stopDrawingPieceToolbar();
            return;
        }
        this.undrawPieceToolbar ??= this.pieceToolbar.attachView();
        const camera = this.cameras.main;
        const canvas = this.game.canvas?.getBoundingClientRect();
        const anchor = this.pieceToolbar.mode() && camera && canvas
            ? roomBoxToClient(
                this.pieceToolbarWorldBox(rect),
                camera.worldView,
                { x: camera.x, y: camera.y, width: camera.width, height: camera.height },
                { width: this.scale.width, height: this.scale.height },
                { x: canvas.left, y: canvas.top, width: canvas.width, height: canvas.height },
            )
            : null;
        this.publishedToolbarAnchor = anchor;
        this.pieceToolbar.setAnchor(anchor);
    }

    /**
     * What the bar stands on, world px (`pieceToolbarBox2d`): over a placed
     * piece (`'selected'`), its sprite as drawn, trimmed to its opaque rows
     * (`pieceArtEdges`), so the bar sits just over the art's real top, not
     * the picture's empty canvas nor the floor outline; carrying, the
     * cursor's outline and the "fits" / "blocked" words over it.
     */
    private pieceToolbarWorldBox(rect: Phaser.GameObjects.Rectangle): Edges2d {
        const outline: Edges2d = { left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height };
        const mode = this.pieceToolbar.mode();
        const item = mode === 'selected' ? this.editor.itemUnderCursor() : undefined;
        const sprite = item ? this.children.getByName(placedPropName(item)) as Phaser.GameObjects.Image | null : null;
        const art = sprite?.visible && sprite.frame ? pieceArtEdges(sprite) : null;
        const label = this.cursorLabel;
        const words = mode === 'carrying' && label?.visible ? label.getBounds() : null;
        return pieceToolbarBox2d(outline, art, words ? { left: words.left, top: words.top, right: words.right, bottom: words.bottom } : null);
    }

    /** This scene stops drawing the bar: it says so, and takes down its own anchor (never another view's). */
    private stopDrawingPieceToolbar(): void {
        if (!this.undrawPieceToolbar) return;
        this.undrawPieceToolbar();
        this.undrawPieceToolbar = null;
        const mine = this.publishedToolbarAnchor;
        const now = this.pieceToolbar.anchor();
        if (mine === null || samePieceToolbarAnchor(now, mine)) this.pieceToolbar.setAnchor(null);
        this.publishedToolbarAnchor = null;
    }

    /** The walker supplies interaction reach; only the editor uses a cursor. */
    private cursorCell(): { x: number; y: number } {
        return roomInteractionCell(
            this.roomScene && !this.editor.open() ? this.player?.sprite : undefined,
            this.houseOrigin,
            this.visits.readOnly() ? this.visitCursor : this.editor.cursorCell(),
        );
    }

    /**
     * Where the pointer aims the editor: the cell under it in Snap, and in
     * Free (`fineSteps`) the point itself, half a tile up and left so the
     * piece's first cell sits under the pointer as a Snap cell does. The
     * store puts that point on the placement quantum.
     */
    private editorPoint(pointer: { worldX: number; worldY: number }): { x: number; y: number } {
        if (!this.editor.fineSteps()) return worldToCell(this.houseOrigin, pointer.worldX, pointer.worldY);
        const point = worldToTile(this.houseOrigin, pointer.worldX, pointer.worldY);
        return { x: point.x - 0.5, y: point.y - 0.5 };
    }

    /** Chansey's Form 9-C, reachable from the room it is about (doc 22 §7). */
    private openResidents(): void {
        if (!this.houseOpen || !this.viewRoom() || this.editor.open()) return;
        if (this.dialogBusy || this.dialogService.hasOpenDialogs()) return;
        // Somebody else's residents are theirs to move (MP-1)
        if (this.refuseWhileVisiting()) return;
        const ref = this.dialogService.open<HomeResidentsDialogComponent, void>(
            HomeResidentsDialogComponent,
            { backdropClass: 'cdk-overlay-transparent-backdrop' },
        );
        this.dialogBusy = true;
        void firstValueFrom(ref.closed).then(async () => {
            this.dialogBusy = false;
            if (!this.scene.isActive()) return;
            // Somebody may have moved in or out — redraw the room's people
            const room = this.viewRoom();
            if (!room) return;
            await this.respawnResidents(room);
        });
    }

    /*
     * `toggleEditor()` used to live here, driven by this scene's own F key
     * and pad button. It is gone on purpose: opening, closing and cycling the
     * editor are the OVERLAY's, so exactly one handler answers that key and
     * that button (doc 22 §5.5). Its guards live on: `insideHouse` is only
     * set for a real room and never while visiting, so the overlay cannot
     * open an editor over a tent or over somebody else's house.
     */

    // ─── residents (doc 22 §7) ───

    /**
     * Load each resident with the HUB NPC animation set (Idle + Walk only,
     * the 2026-09-08 scoping) and stand them on free floor cells. A resident
     * currently in the party is simply absent — it is on expedition, and its
     * room is still its room.
     */
    private async spawnResidents(room: RoomLayout): Promise<void> {
        if (this.lotView()) return;
        const visit = this.stagingGeneration;
        // `look` is a visited resident's, off the host's snapshot; an owned
        // resident's is read from its saved appearance as it is staged.
        let residents: { id: string; species: string; shiny: boolean; coat: SpriteVariant; label?: string; look?: AccessoryLook }[];
        const visited = this.visits.snapshot();
        if (visited) {
            // A visited house's people arrive as SPECIES, never as roster
            // ids (doc 22 §6.2) — a visitor cannot resolve someone else's
            // roster, and the picture does not need it to.
            residents = visited.residents.map((snap, index) => {
                const resident = residentFromSnap(snap, index);
                return {
                    ...resident,
                    coat: spriteVariantFor({ species: resident.species, shiny: resident.shiny }),
                    // What it wears and its nudges, as the host has them (parent #7316).
                    look: residentLook(snap),
                };
            });
        } else {
            try {
                const entries = await this.residentsService.residents();
                residents = entries.map(entry => ({
                    id: entry.id,
                    species: entry.species,
                    shiny: !!entry.shiny,
                    coat: spriteVariantFor(entry),
                    label: pokemonName(entry),
                }));
            } catch {
                return; // a house with nobody in it is still a house
            }
        }
        if (!this.scene.isActive() || visit !== this.stagingGeneration || !this.houseOpen) return;

        const cap = this.residentsService.capacityFor(visited?.tier ?? this.editor.tier());
        const cells = this.residentCells(room, residents.length);
        const mood = moodBehaviour(this.roomEffects.mood);
        for (const [index, entry] of residents.slice(0, cap).entries()) {
            const cell = cells[index];
            if (!cell) break;
            try {
                const look = entry.look ?? await this.appearance.getLook(entry.id);
                if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
                const spriteInfo = getPMDSpriteInfo(entry.species);
                const manager = await this.pokemonLoader.loadPokemon(
                    this,
                    spriteInfo.spriteId,
                    entry.species,
                    {
                        ...entry.coat,
                        // The room's mood decides what a resident does while
                        // it stands there (doc 31 §2.2), so it decides what
                        // gets loaded. A NAMED set either way — never FULL,
                        // and never a guessed narrow one.
                        animations: mood?.animations ?? HUB_NPC_ANIMATIONS,
                    },
                );
                if (!this.scene.isActive() || visit !== this.stagingGeneration) return;
                if (!manager || !this.houseOpen || this.residentSprites.has(entry.id)) continue;
                const world = cellToWorld(this.houseOrigin, cell.x, cell.y);
                const driver = new PMDAnimationDriver(this, manager);
                driver.setAccessories(look.ids, look.fit);
                const sprites = driver.initSprites(world.x + CELL_PX / 2, world.y + CELL_PX / 2);
                driver.ensureAnimations();
                this.idleResident(driver, 'down');
                // Sorted by the row they stand on, in the same band as the
                // furniture (doc 31 §2.3): a resident walks BEHIND the
                // bookshelf on the row below them and in front of the one
                // above, which is the whole point of feet-anchoring.
                sprites.sprite.setDepth(residentDepth(cell.y));
                sprites.shadow.setDepth(residentDepth(cell.y) - 0.001).setAlpha(0.35);
                this.residentSprites.set(entry.id, {
                    id: entry.id,
                    name: entry.species,
                    label: entry.label ?? entry.species,
                    shiny: entry.shiny,
                    coat: entry.coat,
                    cell,
                    dir: 'down',
                    sprite: sprites.sprite,
                    shadow: sprites.shadow,
                    driver,
                    destroy() {
                        sprites.sprite.destroy();
                        sprites.shadow.destroy();
                    },
                });
            } catch {
                // A missing sprite must never take the house down with it
            }
        }

        this.startResidentWander(room);
    }

    /**
     * Stand a resident still, in whatever the room's mood says "still" is
     * (doc 31 §2.2's `residentMood`).
     *
     * `setIdle` for every mood but the ones that name another animation —
     * and even then, `PMDAnimationDriver` falls back to a loaded animation
     * and repairs the named one on demand, so a species whose dump has no
     * `Sleep` stands there awake rather than rendering nothing.
     */
    private idleResident(driver: PMDAnimationDriver, direction: Direction8): void {
        const mood = moodBehaviour(this.roomEffects.mood);
        if (mood && mood.idleAnim !== 'Idle') {
            driver.playNamed(mood.idleAnim, direction);
            return;
        }
        driver.setIdle(direction);
    }

    /** Free floor cells, walked deterministically so a resident keeps its spot. */
    private residentCells(room: RoomLayout, count: number): { x: number; y: number }[] {
        const door = roomDoor(room);
        const inner = innerDoorOf(room, this.interiorRooms());
        // Every cell a standing piece's footprint overlaps (doc 73 §5, H1),
        // the same cells the walker's colliders are built from.
        const blocked = blockedCells(room.placed);
        const cells: { x: number; y: number }[] = [];
        for (let y = 1; y < room.h && cells.length < count; y++) {
            for (let x = 0; x < room.w && cells.length < count; x++) {
                if (blocked.has(`${x},${y}`)) continue;
                if (x === door.x && y === door.y) continue;
                if (inner && x === inner.at.x && y === inner.at.y) continue;
                cells.push({ x, y });
            }
        }
        return cells;
    }

    /**
     * A slow drift between neighbouring free cells. Reduced motion is honoured
     * by not moving at all — the room reads the same standing still.
     */
    private startResidentWander(room: RoomLayout): void {
        this.residentTimer?.destroy();
        this.residentTimer = undefined;
        // Reached after `spawnResidents`' per-resident CDN fetches, so the
        // scene may be gone; `this.time` on a dead one queues a timer nothing
        // will ever destroy.
        if (!this.scene.isActive()) return;
        if (this.prefersReducedMotion) return;
        this.residentTimer = this.time.addEvent({
            // The room's mood sets the cadence (doc 31 §2.2): a lively room
            // has them up and about, a restful one has them asleep on the rug.
            delay: moodBehaviour(this.roomEffects.mood)?.wanderMs ?? RESIDENT_WANDER_MS,
            loop: true,
            callback: () => {
                if (!this.houseOpen || this.editor.open()) return;
                const current = this.viewRoom() ?? room;
                const taken = new Set(
                    [...this.residentSprites.values()].map(r => `${r.cell.x},${r.cell.y}`),
                );
                for (const resident of this.residentSprites.values()) {
                    const free = this.residentCells(current, current.w * current.h).filter(
                        cell =>
                            Math.abs(cell.x - resident.cell.x) +
                                Math.abs(cell.y - resident.cell.y) ===
                                1 && !taken.has(`${cell.x},${cell.y}`),
                    );
                    if (free.length === 0) continue;
                    const next = free[Math.floor(Math.random() * free.length)];
                    taken.delete(`${resident.cell.x},${resident.cell.y}`);
                    taken.add(`${next.x},${next.y}`);
                    const dir: Direction8 = next.x === resident.cell.x
                        ? next.y > resident.cell.y ? 'down' : 'up'
                        : next.x > resident.cell.x ? 'right' : 'left';
                    resident.cell = next;
                    resident.dir = dir;
                    const world = cellToWorld(this.houseOrigin, next.x, next.y);
                    this.idleResident(resident.driver, dir);
                    // A step is a row change: re-sort against the furniture
                    // before the tween starts, or a resident walks through a
                    // shelf it has just stepped behind.
                    resident.sprite.setDepth(residentDepth(next.y));
                    resident.shadow.setDepth(residentDepth(next.y) - 0.001);
                    this.tweens.add({
                        targets: [resident.sprite, resident.shadow],
                        x: world.x + CELL_PX / 2,
                        y: world.y + CELL_PX / 2,
                        duration: 600,
                        ease: 'Sine.easeInOut',
                    });
                }
            },
        });
    }

    private residentAt(x: number, y: number): ResidentSprite | undefined {
        for (const resident of this.residentSprites.values()) {
            if (resident.cell.x === x && resident.cell.y === y) return resident;
        }
        return undefined;
    }

    /** One keyed line, with the doc 13 §13 species variant tried first. */
    private talkToResidentUnderCursor(): boolean {
        if (this.residentTalkBusy) return false;
        const resident = this.nearbyResident();
        if (!resident) return false;
        this.residentTalkBusy = true;
        void (async () => {
            try {
                const dayKey = this.serverClock.gameDay();
                const base = this.residentsService.lineKey(
                    { id: resident.id, species: resident.name } as never,
                    dayKey,
                    this.viewRoom(),
                );
                const variant = this.residentsService.speciesVariantKey(base, resident.name);
                // The variant wins when it exists; a missing key renders AS
                // the key (doc 14 §3), which is how we detect "no variant".
                const text = this.trans.instant(variant);
                await this.sayLines([typeof text === 'string' && text !== variant ? variant : base]);
            } finally {
                this.residentTalkBusy = false;
            }
        })();
        return true;
    }

    /** The app-level reduced-motion opt-out (doc 22 §10). */
    private get prefersReducedMotion(): boolean {
        return prefersReducedMotion();
    }

    // ─── the way home ───

    /**
     * The interior and a visit in flight both own the scene: walking out of
     * the east exit must not fire underneath either of them. (`departing`,
     * `dialogBusy`, the open-dialog check and the rightward walk-intent check
     * are the base class's — every outdoor exit needs all four.)
     */
    protected override canDepart(_name: string): boolean {
        return !this.interiorOpen && !this.visitBusy;
    }

    /**
     * The Tab menu's Travel page leaves the camp and its house as a road
     * does (`town-travel.ts`), on the road's own terms (`canDepart`), and
     * not while visiting another player's home: the Travel page's "Your
     * camp" would be a lie there, and the visit's road out is the way back.
     */
    protected override townTravelEnabled(): boolean {
        return true;
    }

    protected override travelAllowed(): boolean {
        return this.canDepart('travel') && !this.visits.visit();
    }

    /**
     * What the camp binds while its walker walks, which the turn-in-place
     * hold leaves to it: the house verbs, the editor (Ⓨ), and the 3D
     * camera's turns, zoom, recenter (C) and HUD focus.
     */
    protected override faceInPlaceTakenBy(): readonly InputAction[] {
        return [...PLOT_ACTIONS, INPUT_ACTIONS.HOME_EDITOR, ...CAMP_3D_CAMERA_ACTIONS, INPUT_ACTIONS.CAMP_HUD_FOCUS];
    }

    /** A road out of the camp waits for the camp's 3D view, as every exit does (ticket #3303). */
    protected override async departTo(exit: DistrictExit): Promise<void> {
        await this.camp3dWalk.leavePlot();
        if (!this.scene.isActive()) return;
        await super.departTo(exit);
    }

    /**
     * The yard's Decorate goes with the camp, at the start of the fade: a
     * road out that never handed off left it drawn over the black (owner
     * prod 2026-11-28). `publishYardDoor` is already refused while departing.
     */
    protected override onDepartureStart(): void {
        if (!this.roomScene) this.editor.leaveHouse(this);
    }

    /** The road did not open: the camp's Decorate and its 3D view stand again, as after a cancelled door. */
    protected override onDepartureGivenBack(): void {
        if (this.roomScene) return;
        this.publishYardDoor();
        this.attachCamp3d();
    }

    // ─── presence and ghosts (doc 10 §2, doc 22 §6.1) ───

    /**
     * WHOSE plot (doc 22 §6.1). At home this is our own peer id, which is what
     * the owner's send rule and the ghost filter below both compare against —
     * one value, two readers.
     */
    protected override presenceExtras(): Record<string, string | number> {
        return { homeOwner: this.visits.plotKey(), homeRoom: this.presenceRoom() };
    }

    /** Which room presence says we are in: a saved room's id, 'tent', or '' (the yard). */
    private presenceRoom(): string {
        const lot = this.lotView();
        if (lot) return `lot-${lot.slot}`;
        return this.roomScene ? (this.viewRoom()?.id ?? TENT_ROOM_ID) : '';
    }

    /**
     * Ghosts for the party members standing on THIS plot (doc 22 §6.1's ghost
     * rule): two teammates visiting two different homes do not see each other,
     * because `peersOnPlot` filters on the plot key rather than assuming
     * everyone on a plot is on the same one. That filter is the one thing the
     * plot cannot take from `peersIn('plot')`, which is why this hook exists.
     */
    /**
     * A plot is no world room (doc 50 §5.1): everyone on it is a party-mate,
     * so a label says the name alone, as it always has — "your party" over
     * every body in the garden would mark nothing.
     */
    protected override ghostLabel(peer: PeerPresence): GhostLabelView {
        return { text: peer.name, colour: PMD_INFO };
    }

    protected override peersHere() {
        return roomPeers(this.session.peers(), this.peerFilter());
    }

    /** Whose plot, which room, and who we are — what `roomPeers` filters on. */
    private peerFilter(): RoomPeerFilter {
        return { plotKey: this.visits.plotKey(), selfId: this.session.selfId, roomKey: this.presenceRoom() };
    }

    /**
     * The room as the 3D view draws it this frame (doc 58 §1.2): our walker,
     * the ghosts `peersHere` draws, the residents mid-wander and the prompt
     * `updatePrompt` left showing. Null with no walker to report.
     */
    private home3dFrame(): Home3dRoomFrame | null {
        const leader = this.leaderFrame();
        if (!leader) return null;
        return roomFrame({
            ...this.peerFilter(),
            leader,
            peers: this.session.peers(),
            residents: this.residentFrames(),
            prompt: this.promptFrameInput(),
            chat: this.chatLines(),
            effects: this.walkEffects.active(),
            dig: this.digFrame(),
            ...this.walkFrameExtras(),
            ...(this.gardenDay ? { gardenDay: this.gardenDay } : {}),
        });
    }

    // ─── the camp's 3D view (ticket #3303, step 2) ───

    /**
     * Report this camp to `Camp3dWalkService` — on a pilot camp outdoors
     * only (`CAMP_3D_TERRAINS`), so a camp outside the pilot never attaches,
     * never shows and never stores a choice. Called once the plot stands
     * (`onDistrictReady`) and again after an exit that was cancelled.
     */
    private attachCamp3d(): void {
        if (this.roomScene || !this.camp3dWalk.pilots(this.terrain.id)) return;
        this.detachCamp3d?.();
        this.camp3dSource = {
            facts: () => this.campFacts(),
            frame: () => this.campFrame(),
            tap: at => this.campWalkTap(at),
            pointsAt: at => this.campWalkPointsAt(at),
            face: at => this.walk3dFace(at),
            // The cover the view keeps once it is left (the road's black, its last step included).
            shade: () => cameraShade(this.cameras.main),
        };
        this.detachCamp3d = this.camp3dWalk.attachSource(this.camp3dSource);
        // Arriving under the curtain (out of the house, back from a road):
        // it lifts onto the camp's first 3D frame, not the 2D camp.
        if (this.camp3dWalk.willShow()) this.hold3dReveal(this.camp3dWalk.whenDrawn(), HOME_3D_WALK.campDoorHoldMs);
    }

    /**
     * A slot's view walks in the camp's own 3D view, themed as the camp its
     * sign stands on (`lot-camp-view.ts`, owner 2026-11-05), instead of the
     * room's plain 3D view: its pieces as the yard, the show home on the
     * base's door while for sale. True when it attached; false (a lot view
     * entered without a camp, or a camp the 3D view does not draw) leaves
     * the room's walk mode to the caller.
     */
    private attachLotCamp3d(): boolean {
        const lot = this.lotView();
        const camp = lot?.camp;
        if (!lot || !camp || !this.camp3dWalk.pilots(camp.terrainId)) return false;
        this.detachCamp3d?.();
        this.camp3dSource = {
            facts: () => lotCampFacts(camp, this.lotRoom(lot), this.lotCampHouse(lot, camp)),
            frame: () => this.lotCampFrame(lot, camp),
            tap: at => this.lotCampWalkTap(lot, camp, at),
            // A slot's view has no road of its own: the hand points at its pieces.
            pointsAt: at => !!at?.piece && this.walk3dAllowed() && pieceWalkTarget(this.lotRoom(lot), this.houseOrigin, at.piece) !== null,
            face: at => this.walk3dFace(lotCampToRoom(at, camp, this.lotRoom(lot))),
            shade: () => cameraShade(this.cameras.main),
        };
        this.detachCamp3d = this.camp3dWalk.attachSource(this.camp3dSource);
        if (this.camp3dWalk.willShow()) this.hold3dReveal(this.camp3dWalk.whenDrawn(), HOME_3D_WALK.campDoorHoldMs);
        return true;
    }

    /**
     * Publish the camp under the yard to the docked editor while it is open
     * here (doc 77 §2.2, A4). Armed with the interior (`mountRoom`) and gone
     * with it (`teardownInterior`). It follows the editor's room as well as
     * its open flag: a camp map not cached when the editor opened (it lands
     * with the yard pane's art) is tried again on the switch to the Yard.
     */
    private watchYardCamp(): void {
        this.yardCampWatcher?.destroy();
        this.yardCampWatcher = undefined;
        if (!this.roomScene) return;
        this.yardCampWatcher = this.sceneEffect(() => {
            const open = this.editor.open();
            this.editor.room();
            untracked(() => this.syncYardCamp(open));
        });
    }

    /** Attach the yard's camp once while the editor is open in a standing room; take it away otherwise. */
    private syncYardCamp(open: boolean): void {
        if (!open || this.departing || !this.interiorOpen) {
            this.leaveYardCamp();
            return;
        }
        if (this.detachYardCamp) return;
        const source = this.yardCampSource();
        if (source) this.detachYardCamp = this.home3d.attachYardCamp(source);
    }

    /**
     * What the docked editor's 3D view is handed for the Yard: the camp's
     * facts, no walker (`frame()` null: the editor has none), and the
     * editor's yard as the garden, so the camp restages on each commit.
     *
     * On a deed holder's lot, the lot's camp (`lotCampFacts`) over the
     * store's working copy, on the camp the sign was entered from. At home,
     * the owner's camp (`yardCampFacts`). Null on a camp the 3D view does
     * not draw (`Camp3dWalkService.pilots`), and while the camp's map is not
     * cached. Facts are read when the view opens; a cache that has dropped
     * the map since keeps the ones read here.
     */
    private yardCampSource(): PlotSceneSource | null {
        const lot = this.lotView();
        if (lot) {
            const camp = lot.camp;
            if (!camp || !this.camp3dWalk.pilots(camp.terrainId)) return null;
            // The store's working copy while it edits the lot; the lot as read before that.
            const room = () => (this.editor.plotMode() ? this.editor.room() : undefined) ?? this.lotRoom(lot);
            return {
                facts: () => lotCampFacts(camp, room(), this.lotCampHouse(lot, camp)),
                frame: () => null,
                garden: () => ({ yard: room(), day: null }),
            };
        }
        if (!this.camp3dWalk.pilots(this.viewTerrain().id)) return null;
        const first = this.yardCampFacts();
        if (!first) return null;
        return {
            facts: () => this.yardCampFacts() ?? first,
            frame: () => null,
            garden: () => ({ yard: this.editor.room() ?? null, day: this.gardenDay ?? null }),
        };
    }

    /** The docked editor's camp goes: the editor closed, the room is left, or a handoff failed. Nothing when none is attached. */
    private leaveYardCamp(): void {
        this.detachYardCamp?.();
        this.detachYardCamp = undefined;
    }

    /**
     * Hand the walker the camp 3D camera's azimuth (`HubWorldPlayer.inputYaw`),
     * so up walks away from the camera as the screen shows it: for this
     * camp's own source and a slot's lot camp alike (`attachLotCamp3d`),
     * since both attach as `camp3dSource`. 0 while the view is down, while
     * nothing of ours is attached, and while another scene's source holds it.
     */
    private syncWalkerInputYaw(): void {
        const player = this.player;
        if (!player) return;
        const mine = this.camp3dSource;
        const shown = !!mine && this.camp3dWalk.isOpen() && !this.camp3dWalk.holdsOther(mine);
        player.inputYaw = shown ? this.camp3dWalk.inputYaw() : 0;
    }

    /** The show home on the camp's door while the slot is for sale; none once sold. */
    private lotCampHouse(lot: FriendLotView, camp: LotCamp): Home3dYardHouse | null {
        if (lot.sold) return null;
        const house = showHouseFor(lot.slot);
        return this.sheetLoader.exists('objects', house.sheet)
            ? home3dYardHouse(house, camp.door, this.loadedHouseVisual(house))
            : null;
    }

    /** The room's frame as `campFrame` reports the camp's, moved onto the camp (`lotCampFrame`). */
    private lotCampFrame(lot: FriendLotView, camp: LotCamp): PlotFrame | null {
        const leader = this.leaderFrame();
        if (!leader) return null;
        const camera = this.cameras.main;
        const room = this.lotRoom(lot);
        return lotCampFrame(plotFrame({
            ...this.peerFilter(),
            terrainId: camp.terrainId,
            leader,
            peers: this.session.peers(),
            residents: [],
            prompt: this.promptFrameInput(),
            chat: this.chatLines(),
            pickups: [],
            stageActors: this.stageActorFrames(),
            camera: { ...cameraCentre(camera), following: cameraFollowing(camera) },
            garden: { yard: room, day: null },
            effects: this.walkEffects.active(),
            dig: this.digFrame(),
            ...this.walkFrameExtras(),
        }), camp, room);
    }

    /** The slot's camp view goes, awaited as `leaveRoom` is; nothing when it never attached. */
    private async leaveLotCamp3d(): Promise<void> {
        if (!this.roomScene || !this.detachCamp3d) return;
        this.detachCamp3d();
        this.detachCamp3d = undefined;
        await this.camp3dWalk.leavePlot();
    }

    /**
     * Before a 3D view on screen goes for a handoff to `target`: fade the
     * loading curtain on over it first (doc 66's door cover), so the 2D
     * canvas the view gives back is never seen (owner 2026-11-04: "it
     * switches from 3d to 2d very briefly"). The handoff's own `begin` then
     * finds the curtain already down for `target` and keeps it. Nothing when
     * no 3D view is up: the 2D scene fades itself out under the curtain.
     */
    private async coverBefore3dLeaves(target: Scenes, up: boolean): Promise<void> {
        if (!up || !this.sceneLoading) return;
        this.sceneLoading.begin(target, { cover: true });
        // Black on screen, not just on the clock: the 3D canvas goes next.
        await this.sceneLoading.whenCoverPainted();
    }

    /**
     * Keep the arrival's curtain down until a 3D view has drawn its first
     * frame (`FullViewHost.whenDrawn`), within `maxMs`: the room's
     * `HOME_3D_WALK.doorHoldMs`, or the camp's `campDoorHoldMs` (its first
     * frame waits for its house). A lost context, a toggle or a leave closes
     * the view, which releases it.
     */
    private hold3dReveal(drawn: Promise<void>, maxMs: number = HOME_3D_WALK.doorHoldMs): void {
        this.sceneLoading?.holdReveal(this.scene.key, drawn, maxMs);
    }

    /** Into walk mode for the room on screen, holding the arrival's curtain for its first 3D frame. */
    private enterWalk(): void {
        if (this.attachLotCamp3d()) return;
        this.home3dWalk.enterRoom();
        if (this.home3dWalk.willShow()) this.hold3dReveal(this.home3dWalk.whenDrawn());
    }

    /**
     * The room walk mode draws: the one on screen (`viewRoom`), or the tent
     * (tier 0 has no saved room, `tentRoom()`) while the interior is up.
     */
    private walkRoom(): RoomLayout | undefined {
        return this.viewRoom() ?? (this.interiorOpen && !this.lotView() ? this.tentLayout : undefined);
    }

    /** J / L3, after 3D failed: try it again, the room's inside and the camp's outside; neither while UI owns input. */
    private try3dView(): void {
        if (this.isUiCaptured()) return;
        if (this.roomScene && !this.detachCamp3d) this.home3dWalk.to3d();
        else this.camp3dWalk.to3d();
    }

    /**
     * What only this scene knows about the camp on screen, in plot-world px
     * (`PlotFacts`): the painting, where the yard grid and the sign stand,
     * and the structure on its door — the house as `home3dYardFacts` reports
     * it for the yard pane, but with its door where the MAP puts it rather
     * than relative to the yard.
     */
    private campFacts(): PlotFacts {
        // The same pure part the room scene's `yardCampFacts` ends in, fed
        // from the MOUNTED map: so the two cannot drift.
        return campPlotFacts({
            terrainId: this.terrain.id,
            painting: {
                key: belowTextureKey(this.descriptor),
                image: this.descriptor.image ?? null,
                w: this.map.widthPx,
                h: this.map.heightPx,
            },
            door: this.doorPoint(),
            sign: this.anchors.sign ?? null,
            exits: campExitFacts(this.exitSignsHere),
            stations: campStations(this.terrain, this.map),
            wares: this.anchors.wares ? waresStandPoint(this.anchors.wares) : null,
        }, {
            origin: this.yardOrigin,
            size: this.yardSize(),
            room: this.yardRoom() ?? null,
            dressing: this.dressingStanding,
        }, this.campHouse());
    }

    /**
     * The structure on the door as the camp's 3D view stands it, or null
     * while its sheet is not up; `intended` as the camp's facts carry it,
     * so the view asks the camp's model chain (doc 77 §3.2, B1).
     */
    private campHouse(): CampHouse | null {
        const house = this.viewStructure();
        return this.sheetLoader.exists('objects', house.sheet)
            ? { def: house, visual: this.loadedHouseVisual(house), intended: this.standingStructure(), modelScale: this.fittedHouse(house).scale, level: this.homeLevel() }
            : null;
    }

    /**
     * The camp as the 3D view draws it this frame (`PlotFrame`): the same
     * walker, ghosts, prompt and chat the room frame reports, in the plot's
     * own px, plus a story's cast and the main camera for B3D-12: the view
     * draws the cast and frames what the director's camera frames. Null
     * with no walker.
     */
    private campFrame(): PlotFrame | null {
        const leader = this.leaderFrame();
        if (!leader) return null;
        const camera = this.cameras.main;
        return plotFrame({
            ...this.peerFilter(),
            terrainId: this.terrain.id,
            leader,
            peers: this.session.peers(),
            residents: [...this.residentFrames(), ...this.waresKeeperFrames()],
            prompt: this.promptFrameInput(),
            chat: this.chatLines(),
            pickups: this.drawnPickups(),
            stageActors: this.stageActorFrames(),
            // 2D's camera holds still under a sitter; only a story's own hold is the 3D view's to follow.
            camera: { ...cameraCentre(camera), following: !!this.sitting || cameraFollowing(camera) },
            garden: { yard: this.yardRoom() ?? null, day: this.gardenDay ?? null },
            effects: this.walkEffects.active(),
            dig: this.digFrame(),
            ...this.walkFrameExtras(),
        });
    }

    /**
     * The dig-up carry's target as the 3D frames list it: the outline
     * `updateDigPrompt` drew, in world px, only while it shows (it hides
     * under captured UI and goes when the carry ends). Null otherwise.
     */
    private digFrame(): WalkDigFrame | null {
        const marker = this.digMarker;
        if (!marker?.scene || !marker.visible) return null;
        return { x: marker.x, y: marker.y, w: marker.width, h: marker.height };
    }

    /**
     * What every frame builder reads beyond the bodies and the effects: a
     * story's emotion glyphs, the main camera's fade or flash (sleep's fade
     * to black, gap 7 of the 2026-11-18 parity audit), and what each
     * ghost's 2D body plays (an emote's Dance, gap 5) and where it is
     * drawn mid-glide (owner 2026-12-01: a visitor jumped from report to
     * report in 3D), in world px.
     */
    private walkFrameExtras(): Pick<RoomFrameInput, 'emotes' | 'shade' | 'ghostAnimation' | 'ghostDrawn'> {
        const emotes = this.stageEmoteFrames();
        return {
            ...(emotes.length ? { emotes } : {}),
            shade: cameraShade(this.cameras.main),
            ghostAnimation: peerId => walkFrameAnimation(this.bodyAnimation(peerId)),
            ghostDrawn: peerId => {
                const body = this.peerGhostDrawn(peerId);
                return body ? { x: body.x, y: body.y, dir: body.direction, moving: body.walking } : undefined;
            },
        };
    }

    /**
     * No ghost is culled here (`DistrictScene.ghostViewRect`): the camp's
     * and the house's 3D views draw every visitor from its 2D body
     * (`peerGhostDrawn`) under their own camera, so a body hidden off the
     * Phaser camera's view would drop out of them.
     */
    protected override ghostViewRect(): undefined {
        return undefined;
    }

    /** Our walker as both frames report it, in world px; undefined with no sprite. */
    private leaderFrame(): (WorldActor & { running: boolean; sitting: boolean }) | undefined {
        const sprite = this.player?.sprite;
        if (!sprite) return undefined;
        // An emote's body animation (doc 23 §11.3) or a flourish, as 2D plays it.
        const anim = walkFrameAnimation(this.bodyAnimation('self'));
        return {
            species: this.leader?.species ?? '',
            variant: spriteVariantFor(this.leader, 'held-stone'),
            x: sprite.x,
            y: sprite.y,
            dir: this.player.direction,
            moving: this.player.isMoving,
            ...(anim ? { anim } : {}),
            running: this.player.running,
            // Up on a seat of the packs' there is nothing to be drawn over: it stands on it, looking its own way.
            sitting: !!this.sitting && this.sitting.lift === undefined,
            ...(this.sitting?.lift !== undefined && { lift: this.sitting.lift }),
        };
    }

    /**
     * The residents mid-wander, in world px (none outdoors: residents are
     * the room's), each with what its 2D body plays beyond its walk and
     * rest: the room's mood idle (`idleResident`, a restful room's Sleep;
     * gap 12 of the 2026-11-18 parity audit).
     */
    private residentFrames(): (WorldActor & { id: string })[] {
        return [...this.residentSprites.values()].map(resident => {
            const anim = walkFrameAnimation(resident.driver.shownAnimation);
            return {
                id: resident.id,
                species: resident.name,
                variant: resident.coat,
                x: resident.sprite.x,
                y: resident.sprite.y,
                dir: resident.dir,
                moving: this.tweens.isTweening(resident.sprite),
                ...(anim ? { anim } : {}),
            };
        });
    }

    /**
     * Sudowoodo behind his stall while his 2D sprite stands, for the camp's
     * frame: idle, facing the road, and stood back from his 2D point so the
     * 3D stand's whole counter is in front of him (`waresKeeper3dPoint`).
     * Nobody with the packs on: their hut has a door, and he is behind it.
     */
    private waresKeeperFrames(): (WorldActor & { id: string })[] {
        const keeper = this.waresStall?.keeper;
        if (!keeper?.sprite.scene || packsOn()) return [];
        const at = waresKeeper3dPoint({ x: keeper.sprite.x, y: keeper.sprite.y });
        return [{
            id: WARES_KEEPER.id,
            species: WARES_KEEPER.species,
            variant: spriteVariantFor({ species: WARES_KEEPER.species }),
            x: at.x,
            y: at.y,
            dir: 'down',
            moving: false,
        }];
    }

    /** The walk-up prompt as `updatePrompt` left it, for either frame builder. */
    private promptFrameInput() {
        const prompt = this.interactPrompt;
        if (!prompt) return null;
        const lift = packsOn() && this.promptTarget?.kind === 'wares' ? { lift: WARES_PROMPT_LIFT_WORLD } : {};
        return { text: prompt.text, visible: prompt.visible, anchor: this.promptAnchor, target: this.promptTarget, ...lift };
    }

    /** The 2D scene's bubbles, so a 3D view hangs the same lines (doc 23 §2). */
    private chatLines() {
        return (this.chatBubbles?.describe() ?? []).map(line => ({ speaker: line.speakerId, text: line.text }));
    }

    // ─── helpers ───

    protected override onShutdown(): void {
        this.stagingGeneration++;
        this.releaseVisitDoor?.();
        this.releaseVisitDoor = undefined;
        // A room left any way but its door (a warp, a run, a summons, the
        // test reset) ends the visit too: the choice carried in through the
        // camp's door goes with it, or the NEXT visit opened in 3D against a
        // stored 2D, and J and Decorate then disagreed with what was on
        // screen (decorate-entry e2e, 2026-11-21). Only the camp's door
        // starts a room scene, and it carries afresh.
        if (this.roomScene) void this.home3dWalk.leaveRoom(true);
        // Phaser may shut this scene down after the next one attached its
        // own source (the camp entering a slot's view): that one stays.
        if ((!this.roomScene || this.detachCamp3d) && !this.camp3dWalk.holdsOther(this.camp3dSource)) {
            void this.camp3dWalk.leavePlot();
        }
        this.camp3dSource = undefined;
        this.detachCamp3d?.();
        this.detachCamp3d = undefined;
        this.suspendOutdoorLighting();
        this.structureLoad++;
        try {
            // Both watchers before anything else, for `teardownInterior`'s reason:
            // a throw anywhere below must not be able to leave an Angular effect
            // pointed at a scene Phaser has already shut down.
            this.yardWatcher?.destroy();
            this.yardWatcher = undefined;
            this.yardDoorWatcher?.destroy();
            this.yardDoorWatcher = undefined;
            this.yardPiecesWatcher?.destroy();
            this.yardPiecesWatcher = undefined;
            this.roomWatcher?.destroy();
            this.roomWatcher = undefined;
            // Only this scene's own door: Phaser may shut it down after the
            // next scene (the room it walked into) has opened that one's.
            this.editor.leaveHouse(this);
            // The room's editor can still decorate this yard. Retain its terrain
            // mask across a room handoff; clear it when leaving the base entirely.
            if (!this.restaging) this.editor.setBlockedGround(new Set());
            this.campProps?.destroy();
            this.campProps = undefined;
            this.campWater?.destroy();
            this.campWater = undefined;
            this.structureSprite = undefined;
            this.houseVisuals?.dispose();
            this.teardownInterior();
            this.sitting = undefined;
            this.yardInteraction = this.yardSeat = undefined;
            this.yardSet?.destroy();
            this.yardSet = undefined;
            // The pickups' sprites are the display list's; only the index is ours.
            this.pickupSprites = new Map();
            releaseCollider(this.propCollider);
            this.propCollider = undefined;
            this.propObstacles?.destroy(true, true);
            this.propObstacles = undefined;
            // The display list's, like the pickups'; only the index is ours.
            this.dressingObjects = [];
            this.dressingStanding = [];
            // Leaving the plot ends any visit: presence must stop claiming a
            // plot we are not standing on, or a teammate's ghost pass keeps us.
            // …unless this shutdown is the scene restarting itself onto the camp
            // the visit is TO, which is half of one move rather than a departure.
            if (!this.restaging) this.visits.leftPlot();
            this.interiorOpen = false;
            // The ghosts, the walker and the colliders are the base class's.
        } finally {
            // Release the lighting owner even when an interior object throws
            // during teardown. A scene restart must not retain its actor grade.
            super.onShutdown();
        }
    }
}
