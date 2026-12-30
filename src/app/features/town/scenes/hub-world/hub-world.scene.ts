import { FurnitureConversionService } from '../../../home/services/furniture-conversion.service';
import { SquareGuildLight } from './square-lighting';
import type { CutsceneAnimationDecl } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import Phaser from 'phaser';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { parseAccessoryLook } from '../../../../shared/config/accessories.config';
import { GhostTrack } from '../../lib/ghost-motion/ghost-track';
import { ghostInView } from '../../lib/ghost-motion/ghost-view';
import { inject, isDevMode } from '@angular/core';
import { DistrictScene, GHOST_LABEL_DY_PX } from '../district/district.scene';
import { drawnGhostBox, ghostAtPoint, onGhostDestroyed } from '../district/peer-ghosts';
import type { GhostBox } from '../district/peer-ghosts';
import type { SquareBoardStage } from '../../lib/board-notice/square-board-scenes';
import type { DistrictPromptTarget, DistrictStationNpc } from '../district/district.scene';
import { aboveTextureKey, belowTextureKey, districtCacheKey } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictDescriptor, DistrictExit } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictMapData, MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import {
    DISTRICT_DEPTHS,
    DISTRICT_LIGHTING_DEPTHS,
    WALKER_FEET_DY,
    holdCameraAt,
    sortMonByFeet,
} from '../../../../core/scenes/district-kit/district-plumbing';
import { addPaintingFrame } from '../../../../core/scenes/district-kit/district-painting-frame';
import type { MountedAnimLayer } from '../../../../core/scenes/district-kit/district-anim-layer';
import { mountPaintedWater } from '../../../../core/scenes/district-kit/district-painted-water';
import { DARK_BOARD_FACE, HUB_DESCRIPTOR, SQUARE_ROADS } from './square-stations';
import { SQUARE_LAYOUT, gateTriggerHolds, pickSquareLayout, storyGatePoint } from './square-layout';
import { SQUARE_GATE_ANNOUNCE_KEY, SQUARE_GATE_PROMPT_KEY, SQUARE_GATE_SIGN, squareGateSign } from './square-gate-sign';
import { EXIT_ARROWS, exitDirectionKey, exitNameOfPromptKey } from '../../../../core/scenes/district-kit/district-exit-signs';
import type { ExitSign } from '../../../../core/scenes/district-kit/district-exit-signs';
import { IDENTITY_PRESENCE } from './square-presence';
import type { SquareLayout } from './square-layout';
import {
    SQUARE_MAILBOX_KEY,
    SQUARE_TOWNSFOLK,
    poiInteractable,
    sameTownsfolkLook,
    townsfolkInteractable,
    townsfolkLineSet,
    townsfolkLook,
    townsfolkPresent,
    townsfolkSpriteId,
} from './square-pois';
import type { SquareTownsfolk, TownsfolkLineSet, TownsfolkLook } from './square-pois';
import type { RoadSignpost, SquareRoad, SquareStationKey } from './square-stations';
import { Scenes } from '../../../../shared/enums/scenes';
import { AppEvents } from '../../../../shared/events';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { EggHatchService } from '../../services/egg-hatch.service';
import { BagExtrasService } from '../../services/bag-extras.service';
import { GuildNewsService } from '../../services/guild-roll/guild-news.service';
import { GuildNightService } from '../../services/guild-roll/guild-night.service';
import { RosterCapNoticeService } from '../../services/roster-cap-notice.service';
import { TaughtRecipesNoticeService } from '../../services/taught-recipes-notice.service';
import { GatheringLineService } from '../../services/gathering-line.service';
import { PartyRejoinService } from '../../../multiplayer/services/party-rejoin.service';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { KecleonShopDialogComponent } from '../../ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component';
import { StorageDialogComponent } from '../../ui/dialog/storage-dialog/storage-dialog.component';
import { BulletinBoardDialogComponent } from '../../ui/dialog/bulletin-board-dialog/bulletin-board-dialog.component';
import { PartyDialogComponent } from '../../../multiplayer/ui/dialog/party-dialog/party-dialog.component';
import { PersianBankDialogComponent } from '../../ui/dialog/persian-bank-dialog/persian-bank-dialog.component';
import { AppraisalDialogComponent } from '../../ui/dialog/appraisal-dialog/appraisal-dialog.component';
import { ConfirmDialogComponent } from '../../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import type { ConfirmData } from '../../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { TeamLogDialogComponent } from '../../../story/ui/dialog/team-log-dialog/team-log-dialog.component';
import { openTeamNameDialog } from '../../ui/dialog/team-name-dialog/team-name-dialog.component';
import { ExpeditionBoardDialogComponent } from '../../../dungeon/ui/dialog/expedition-board-dialog/expedition-board-dialog.component';
import type {
    ExpeditionBoardData,
    ExpeditionBoardResult,
    ExpeditionRow,
} from '../../../dungeon/ui/dialog/expedition-board-dialog/expedition-board-dialog.component';
import { dungeonName, getDungeonById } from '../../../../shared/config/dungeon-registry';
import { PIT_ID, pitName } from '../../../../shared/config/pit-config';
import { isJoinRunChoice, isRegionVisit, isStoryRunChoice } from '../../services/world-map.service';
import type { SetOutResult } from '../../../dungeon/ui/dialog/set-out-dialog/set-out-dialog.component';
import { isRegionSceneKey } from '../region/region-scene-keys';
import type { RascalReport } from '../region/region-story-handoff';
import { RAID_ID } from '../../../../shared/config/raid-config';
import { getStoryQuest, storyQuestTitle } from '../../../story/config/story-quests';
import { act1DeskNews } from '../../../story/config/act1-leads.config';
import {
    REGISTERED_LABEL_KEY,
    REGISTERED_SEAL_EMOJI,
} from '../../../../shared/config/registry.config';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { noRunNumberTold } from '../../../../shared/lib/registry/run-number';
import { RecruitReceiptsService } from '../../../../core/services/registry/recruit-receipts.service';
import { OpenReceiptsService } from '../../../../core/services/registry/open-receipts.service';
import { RegisterListService } from '../../../dungeon/services/register-list/register-list.service';
import { within } from '../../../../shared/lib/util/within';
import { parkedRaidBoss, resumeFrozenRaid } from './frozen-raid';
import { ParkedRunParty } from './parked-run-party';
import { classifyRejoinFollow, followedCoats, squareRunStartWay } from './rejoin-follow';
import { parkedRunResume } from '../../../dungeon/services/parked-resume';
import { floorBoostExtra, floorTakenExtra, saltExtras, startPartyRun, type PartyRunResume } from './party-run-start';
import { startingFloorBoosts } from './starting-floor-boosts';
import { parkedDescentBeat } from './parked-descent';
import { PitGateWaitService } from '../../../multiplayer/services/pit-gate-wait.service';
import { MissionPlanAnswerService } from '../../../multiplayer/services/mission-plan-answer';
import { STORY_BGM } from '../../../../shared/config/music-registry';
import {
    ACT2_SQUARE_DEX_NOS,
    act2SquareAnimations,
    playRascalChaseOffer,
    playRascalHeist,
    playTeamAlakazamAgain,
    CHIME_POST_STATION,
} from './act2-square-cutscenes';
import { mountSquareWeather, type SquareWeatherLook } from './square-weather-look';
import { squareWeatherReadyGate, type SquareWeatherEntry } from './square-weather-gate';
import { playSquareStutter, type SquareStutterHandle } from './square-stutter-look';
import { ACT2_SHORE_DEX_NOS, CLASH_ANIMATIONS, playClash, playTwoWeathers, twoWeathersAnimations } from './act2-shore-cutscenes';
import { oldWellAnimations, playOldWell, WELL_REPLY_CHOICE } from './act2-well-cutscene';
import { ACT2_DINNER_DEX_NOS, kecleonDinnerAnimations, playKecleonDinner } from './act2-kecleon-dinner';
import { KECLEON_DINNER_BEAT } from '../../../story/lib/campaigns/act2-epilogue.campaign';
import type { SquareWeather } from '../../../story/lib/square-weather';
import {
    ACT2_COMPLETE_CARD,
    ActCompleteDialogComponent,
    act3CompleteCard,
} from '../../../story/ui/dialog/act-complete-dialog/act-complete-dialog.component';
import {
    ACT3_NORTH_DEX_NOS,
    ALAKAZAM_CHARTER_CHOICE,
    CHARIZARD_GOES_ANIMATIONS,
    CHARTER_FEE,
    GUILD_DESK_STATION,
    griefTalkAnimations,
    playCharizardGoes,
    playCharizardLetter,
    playCharter,
    playGriefTalk,
    playMap,
    playObservatory,
    playWorstOath,
    WORST_OATH_ANIMATIONS,
    WORST_OATH_DEX_NOS,
    type NorthDragon,
} from './act3-north-cutscenes';
import { CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT } from '../../../story/lib/campaigns/act3-epilogue.campaign';
import { ACT3_BEATS } from '../../../story/lib/campaigns/act3.campaign';
import { ACT4_BEATS } from '../../../story/lib/campaigns/act4.campaign';
import {
    ACT4_COMPLETE_CARD,
    ACT4_RETURN_DEX_NOS,
    ACT4_SQUARE_DEX_NOS,
    CHIME_POST_CHOICE,
    RETURN_CROSSING_CHOICE,
    playEvensong,
    playHarrowfield,
    playHoldIt,
    playLastlight,
    playMasks,
    playNames,
    playPost,
    playReturn,
    playThreeSeats,
    playTwoSeats,
    playWalk,
    playWell,
    type Act4SquareContext,
    type BlankLanternAnswer,
    type ChimeVerdict,
    type ThirdVow,
} from './act4-square-cutscenes';
import { THIRD_VOW_CHOICE_ID, THIRD_VOW_OPTIONS } from '../../../dungeon/scenes/keeper-scenes.act4';
import type { DueStoryBeat } from '../../../story/lib/story-director';
import { BLANK_LANTERN_CHOICE } from '../district/act2-festival-cutscene';
import { NIB_NAME_RETURNED_BEAT, NIB_NICKNAMES, NIB_NICKNAME_CHOICE_ID } from '../../../story/lib/nib-name';
import { CHIME_VERDICT_CHOICE_ID, CHIME_VERDICT_OPTIONS, NORTH_DRAGON_CHOICE_ID, YVELTAL_QUESTION_CHOICE_ID } from '../../../dungeon/scenes/keeper-scenes.act3';
import { storyCampaign } from '../../../story/lib/campaign-registry';
import { isStoryRunId, RASCAL_CHASE_ID, SKYREACH_BELL_ID, storyRun } from '../../../story/config/story-runs.config';
import {
    ACT3_SQUARE_DEX_NOS,
    NIB_NICKNAME_CHOICE,
    REFUSAL_CHOICE,
    REFUSAL_WELL_LINES,
    act3SquareAnimations,
    playChimeClimbOffer,
    playEmptyPost,
    playHalfturn,
    playHourBefore,
    playNib,
    playRefrain,
    playSquareSkips,
    playStash,
    stashAnimations,
    type Act3SquareContext,
    type WellReply,
} from './act3-square-cutscenes';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { isNightAt } from '../../../story/lib/story-dusk';
import {
    PARTY_POST_HANDOVER_BEAT,
    PARTY_POST_KEEPERS,
    PARTY_POST_RETURN_BEAT,
    partyPostKeeper,
    type PartyPostKeeper,
} from '../../../../shared/lib/party-post-keeper/party-post-keeper';
import { RASCAL_REPORT_CHOICE_ID } from '../../../dungeon/scenes/keeper-scenes.act2';
import {
    HUB_PLAYER_ANIMATIONS,
    HUB_STATION_ANIMATIONS,
    animationsForMoves,
} from '../../../../shared/config/sprite-animation-sets';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { queueSpriteResource } from '../../../../shared/lib/pokemon-sprite/sprite-request-policy';
import type { Direction8 } from '../../../../shared/types/grid';
import {
    peerSpriteIdentity,
    peerSpriteVariant,
    spriteVariantFor,
} from '../../../../shared/lib/sprites/sprite-variant';
import { portraitCoatKey, portraitCoatOf } from '../../../../shared/lib/portraits/portrait-face';
import { getPMDSpriteInfo, getPMDMove } from '../../../../shared/lib/pokemon-data';
import { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import { playParticleEvent } from '../../../dungeon/lib/particle/play-particle-event';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { emitColumn, fadeSpriteForColumn } from '../../../dungeon/lib/sheets/column-vfx';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { mayFieldLocalAllies } from '../../../dungeon/scenes/coop-allies';
import { NO_FLOOR_BOOSTS, type FloorBoostOffer } from '../../../../shared/lib/items/exclusive-floor-boosts';
import { thawedByAllClear } from '../../../dungeon/lib/run-resume/resumed-vitals';
import {
    parkedItemCount,
    returnParkedGoods,
    unfinishedRunBefore,
    unresumableReason,
    type UnresumableReason,
} from '../../../dungeon/lib/run-resume/parked-run-guard';
import { weatherSkyTexture } from './summit-blizzard';
import { AssetGalleryService } from '../../../dev-tools/services/gallery/asset-gallery.service';
import { HubGalleryStage } from './hub-gallery-stage';
import { playHubGhostMove, showHubGhostNow, updateHubGhostAnimation } from './hub-ghost-animation';
import {
    animatedPropHandle,
    ensureAnimatedProp,
    playAnimatedProp,
} from '../../../dungeon/lib/sheets/animated-prop';
import { ambientPropDepth } from '../../../../core/scenes/hub-props/hub-ambient-props';
import { SquarePaintingService } from '../../services/square-painting.service';
import { SQUARE_V4_CACHE_KEY, v4TiledMap } from './square-v4-layout';
import { SQUARE_V5_CACHE_KEY, v5ObjectDepth, v5PlantDepth } from './square-v5-layout';
import {
    SQUARE_V5_LANTERN_CUTS, SQUARE_V5_LANTERN_SHEET, lanternLampDefs, v5LanternDepth, v5Lanterns, v5Spills,
} from './square-v5-station-lights';
import type { SquareV5Lantern } from './square-v5-station-lights';
import { nightGlowPresence } from '../../../../shared/lib/lighting/light-map';
import { squareV5AtlasKey } from './square-v5-atlas';
import { SquareV5Night } from './square-v5-night';
import { interactableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type { SquareV5NightReport } from './square-v5-night';
import { PlantSwayLayer } from '../../lib/ambient/plant-sway-layer';
import type { PlantSwayReport, SheetSource } from '../../lib/ambient/plant-sway-layer';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../../core/scenes/base/scene-load-visit';
import type { Rgb } from '../../../../shared/lib/lighting/light-map';
import { SQUARE_SLEEPER_KEY, SquareSleeper } from './square-sleeper';
import {
    CRACKED_BELL_BEAT,
    OLD_WELL_ART,
    OLD_WELL_LISTED_BEAT,
    OLD_WELL_POINT,
    OLD_WELL_REMEMBERED_BEAT,
    crackedBellHangs,
    mountCrackedBell,
    mountOldWell,
    oldWellFootprint,
    oldWellLook,
    type OldWellLook,
} from './square-old-well';
import type { SleeperIdentity } from './square-sleeper';
import { CHALK_STAR_BEAT, CHALK_STAR_KEY, chalkStarInteractable, chalkStarShown, mountChalkStar } from './square-chalk-star';
import {
    LANTERN_WALL_KEY,
    LANTERN_WALL_ART,
    lanternWallFootprint,
    lanternWallGlow,
    lanternWallInteractable,
    lanternWallSlots,
    mountLanternWall,
    type LanternWallArt,
} from './square-lantern-wall';
import { LanternWallScenery } from './square-lantern-wall-art';
import { LANTERN_WALL_SHEET, hungLanterns } from './square-lantern-wall-ring';
import { loadStoryImage } from '../../../story/scenes/story-backdrops';
import { LanternWallService } from '../../../story/services/lantern-wall.service';
import { lanternWallRows, type LanternWallRow } from '../../../story/lib/lantern-wall';
import { DISPLAY_NAME_DIALOG } from '../../../../core/dialogs/display-name.dialog';
import { LANTERN_DIALOG } from '../../../../core/dialogs/lantern.dialog';
import { PlayerAliasService } from '../../../../core/services/alias/player-alias.service';
import {
    JIRACHI,
    JIRACHI_ASLEEP_LINE_KEY,
    isBuiltJirachiDay,
    jirachiSleeperLineKey,
    jirachiWeekAnimations,
    jirachiWeekDexNos,
    playJirachiDay,
} from './jirachi-week-cutscene';
import { FESTIVAL_PUSH_CHOICE_ID, shouldPushFestival } from './festival-push';
import { jirachiDayOf } from '../../../story/lib/jirachi-week';
import type { SquareSleeperReport } from './square-sleeper';
import { LampLightLayer } from '../../../../shared/lib/lighting/lamp-light-layer';
import type { LampLightReport } from '../../../../shared/lib/lighting/lamp-light-layer';
import { AmbientAnimLayer } from '../../lib/ambient/ambient-anim-layer';
import type { AmbientAnimReport } from '../../lib/ambient/ambient-anim-layer';
import type { RustleBody } from '../../lib/ambient/ambient-anims';
import { createSpeechBubble } from '../../../../shared/lib/canvas-text/speech-bubble';
import { WORLD_TEXT_RESIZED } from '../../../../shared/lib/canvas-text/canvas-text';
import {
    makeWorldTextReadable,
    readableGrowth,
    stackedLineYs,
} from '../../../../shared/lib/canvas-text/screen-text-size';
import type { SceneChatBody } from '../../../multiplayer/lib/chat/scene-chat-layer';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { TeamNameService } from '../../services/team/team-name.service';
import { CampsService } from '../../../home/services/camps.service';
import { friendAreaNameKey, friendAreaPrice } from '../../../../shared/lib/camp-housing/camps.config';
import { habitatOf } from '../../../../shared/lib/camp-housing/camp-housing';
import { WorldMapArtService } from '../../services/world-map-art.service';
import { WorldMapHereService } from '../../services/world-map-here.service';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import {
    playTeamAlakazamIntro,
    teamAlakazamAnimations,
    TEAM_ALAKAZAM_DEX_NOS,
} from './team-alakazam-cutscene';
import { INTRO_BEAT, TUTORIAL_BEAT, beachOwed } from '../../../story/scenes/beach-intro/intro-owed';
import { GUILD_TOUR_BEAT, guildTourHandOffData, readGuildTourHandOff, type GuildTourHandOff } from '../district/guild-tour-handoff';
import {
    askGuildTour,
    playDeskNews,
    GUILD_TOUR_DEX_NOS,
    playSquareTour,
    playStairsTour,
    playTourSkip,
    type GuildTourContext,
} from '../district/guild-tour-cutscene';
import {
    GUILD_STAIRS_BEAT,
    GUILD_STAIRS_DARK_LINE,
    GUILD_STAIRS_EXIT,
    GUILD_STAIRS_STATION,
    guildStairsLampHeld,
} from './square-guild-stairs';
import {
    loadVignetteBell,
    playVignetteBell,
    vignetteBellAnimations,
    BELL_CHOICE_ID,
} from './vignette-bell-cutscene';
import { playPlotGrant, PLOT_GRANT_DEX_NOS } from './plot-cutscene';
import {
    playCharterScene,
    charterAnimations,
    CHARTER_DEX_NOS,
} from './charter-cutscene';
import { CHAT_INTRO_DEX_NOS, playChatIntro } from './chat-intro-cutscene';
import {
    playTutorialPartyPlea,
    tutorialPartyPleaAnimations,
    TUTORIAL_PARTY_PLEA_DEX_NOS,
} from './tutorial-party-plea-cutscene';
import { FeatureGateService } from '../../services/feature-gate.service';
import { HomeDeedsService } from '../../../home/services/home-deeds.service';
import { getTownFeature } from '../../../../shared/config/town/town-features';
import type { TownFeatureId } from '../../../../shared/config/town/town-features';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import type { DungeonDef } from '../../../../shared/config/dungeon-registry';
import { firstValueFrom } from 'rxjs';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { parkedRunPoke, sosPokeAtStake } from '../../../../core/services/save/sos-wallet';
import type { PmdRosterEntry, PmdRunState } from '../../../../core/services/database/database.service';
import type { RescueJob } from '../../../dungeon/services/rescue.service';
import { RescueService, rescueCodeFrom, rescueJobToMission } from '../../../dungeon/services/rescue.service';
import { rescueRewardGone } from '../../../dungeon/lib/rescue-reward/rescue-reward-gone';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { RescueCodeService } from '../../../dungeon/services/rescue-code.service';
import { SosWalletReturnService } from '../../../dungeon/services/sos-wallet-return.service';
import { LayoutSeedService, type LayoutSeedRefusal } from '../../../dungeon/services/layout-seed.service';
import { SeededAttemptsService } from '../../../dungeon/services/seeded-attempts.service';
import { offlineSeeds, runSeedsOf, type RunSeeds } from '../../../../shared/lib/run-seeds/run-seeds';
import { RescueThanksService } from '../../../dungeon/services/rescue-thanks.service';
import { RescueConfirmService } from '../../../dungeon/services/rescue-confirm.service';
import { RescueCodeDialogComponent } from '../../../dungeon/ui/dialog/rescue-code-dialog/rescue-code-dialog.component';
import type { RescueCodeDialogData } from '../../../dungeon/ui/dialog/rescue-code-dialog/rescue-code-dialog.component';
import { RescueTurnInService } from '../../services/mission-turn-in/rescue-turn-in.service';
import { ArrivalTurnInService } from '../../services/mission-turn-in/arrival-turn-in.service';
import type { Subscription } from 'rxjs';
import { RescueOfferEscrowService } from '../../../../core/services/save/rescue-offer-escrow.service';
import { RUN_NOTES } from '../../../../core/services/play-numbers/run-notes';
import { GiftService } from '../../../../core/services/grant/gift.service';
import {
    openGiftsDialog,
    type GiftsDialogData,
} from '../../ui/dialog/gifts-dialog/gifts-dialog.component';
import { rankForRp } from '../../../../shared/lib/rank/rank-engine';
import { BALANCE } from '../../../../shared/config/balance.config';
import { sameEmblem } from '../../ui/guild-emblem/guild-emblem-canvas';
import type { GhostNameplate } from '../district/ghost-nameplate';
import { ghostGuildWords, townPeerLabelMark } from '../../../multiplayer/lib/town-peers';
import type { GhostLabelView } from '../../../multiplayer/lib/town-peers';
import { TownRecordsService } from '../../../../core/services/town-ledger/town-records.service';
import { PIT_ORDER_DAILY, type PitRunOrder, type SeededRunMode } from '@singularity/pmd-contracts';
import { parkedPitOrder, pitOrderKnown, pitRunOrderOf } from '../../../../shared/lib/pit-order/pit-order';
import { seededStatus, type PmdSeededRecord } from '../../../../shared/lib/records/seeded-records';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import {
    SEEDED_WEEKLY_REWARDED_ID,
    seededGateId,
    seededModeOfGateId,
    seededRunRefusal,
    seededServerGeneratorLine,
} from '../../../dungeon/lib/seeded-run';
import { GENERATOR_VERSION } from '../../../dungeon/lib/dungeon-generator/generator-version';
import type { SeededResultData } from '../../../dungeon/ui/dialog/seeded-result-dialog/seeded-result-dialog.component';
import type { SeededChoice } from '../../../dungeon/ui/dialog/seeded-choice-dialog/seeded-choice-dialog.component';
import { DailyCycleService } from '../../../../core/services/daily-cycle/daily-cycle.service';
import { VISITOR_LINE_SUFFIXES, visitorPersona } from '../../../../shared/config/town/daily-visitor';
import { peerFacing, townPose } from '../../../multiplayer/lib/presence-pose';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { followRunIn, TownRunFollow } from '../district/town-run-follow';
import { setOutIn } from './set-out-handoff';
import { carriedClaims, carriedRescues, startCarriedRescues, unstartedClaims } from './carried-rescue-start';
import { mountNoticeBoard, preloadNoticeBoard } from '../../../../core/scenes/district-kit/notice-board-prop';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { GateStepInLatch, gateStepInZone } from './gate-step-in';
import { MapPreviewStateService } from '../../../../core/services/dev-state/map-preview-state.service';
import { StoryDevStateService } from '../../../../core/services/dev-state/story-dev-state.service';

/** What `claimedRescueSeed` read before a run (see there). */
interface ClaimedRescueSeed {
    /**
     * The fallen run's seeds: a code's, resolved (`LayoutSeedService.resolveCode`),
     * or a board job's layout seed, played offline (doc 87 §9.2.3). A salted
     * code nothing answered for is the refusal instead.
     */
    seeds: RunSeeds | LayoutSeedRefusal;
    /** The claims to signal set-out for, or null when the board was not read (a code rescue). */
    startJobIds: number[] | null;
    rewardGone: boolean;
    job: RescueJob | null;
}

/** What the square says when a salted code's run cannot start (doc 87 §9.2.3). */
const SEED_REFUSAL_LINES: Record<LayoutSeedRefusal, string> = {
    'seed-unreachable': 'story.hub.seed.unreachable.1',
    'seed-retired': 'story.hub.seed.retired.1',
};

/** Why `followPartyRun` sat a member out: the rejoin's `follow blocked:<reason>` (doc 52 §4). */
/**
 * What a square visit's repeat stutter came to (`squareStutterReport`):
 * `none` (outside the window, or the roll missed), `armed` (waiting on its
 * delay), `skipped` (something held the screen when it was due), `over`
 * (A3-2a played since the roll), `playing`, `played`, `interrupted` (a scene
 * or a dialog came up mid-flicker) or `cancelled` (the visit ended).
 */
export type SquareStutterOutcome = 'none' | 'armed' | 'skipped' | 'over' | 'playing' | 'played' | 'interrupted' | 'cancelled';

type FollowBlock = 'sos' | 'stayed' | 'unknown-dungeon' | 'raid-week' | 'raid-unreachable' | 'left-run';

/**
 * What the gate's Join says when the follow refuses (doc 50 §7a.5). Every
 * refusal is said on that path, since the player asked to go; null where
 * `followPartyRun` has already said it (the SOS block and the raid's two),
 * so it is not said twice.
 */
const GATE_JOIN_REFUSAL_LINES: Record<FollowBlock, string | null> = {
    'left-run': 'story.hub.party.join.left_run',
    stayed: 'story.hub.party.join.stayed',
    'unknown-dungeon': 'story.hub.party.join.unknown_dungeon',
    sos: null,
    'raid-week': null,
    'raid-unreachable': null,
};

/** A road's live state this visit — the parts the base class does not own. */
interface RoadState {
    road: SquareRoad;
    /** The map's rect where it has one, the road's own otherwise. */
    rect: MapRect;
    remembered: boolean;
    /** Closed-line re-arm: shown once per approach, reset on walking away. */
    closedShown: boolean;
    sign?: Phaser.GameObjects.Image;
}

/**
 * Pokémon Square — the town's home map (doc 08), after doc 32 §3's move (H4).
 *
 * Eleven stations, three roads out, and no plumbing of its own. Everything
 * that makes an outdoor map work — the map read, the colliders, the fixed-zoom
 * camera, the walker, the `[E]` prompt, the exits with their walk-INTO intent,
 * presence, the story-scene host, the crisp world text — is `DistrictScene`'s,
 * which this file used to carry a literal twin of. H1 hoisted the shapes, H2
 * and H3 moved eleven stations onto the two new maps, and this is the square
 * finally standing on the same base as the west road and the districts.
 *
 * What is left here is what the square actually DOES for a living, and none of
 * it belongs on any other map: the dungeon gate and the run-launch rules, the
 * frozen-expedition board, Act 1's hub cutscenes, the daily cycle, the chat and
 * gallery surfaces, the interpolated hub ghosts, and the three roads — which
 * are the only exits in town that can be SHUT, carry a signpost, and lead to a
 * scene that may not be registered yet.
 *
 * Its station table is `square-stations.ts`, free of Phaser, because two specs
 * measure it offline.
 */
/** Jirachi on the crossroads stone, to the prompt (doc 68 §2.6). */
const JIRACHI_SLEEPER: SleeperIdentity = {
    key: interactableKey('npc', HUB_DESCRIPTOR.key, 'jirachi'),
    labelKey: 'story.square.sleeper.label',
    lineKey: JIRACHI_ASLEEP_LINE_KEY,
};

/** One peer mirrored in the square (`HubWorldScene.hubGhosts`). */
interface HubGhost {
    species: string;
    /** Species + coat the body was built in (`peerSpriteIdentity`). */
    identity: string;
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    label: GhostNameplate;
    /** What the label shows now, reworded only on a change (a re-raster). */
    labelView: GhostLabelView;
    driver: PMDAnimationDriver;
    /** Timestamped position+facing reports, drawn an adaptive delay in the past (`GhostTrack`). */
    track: GhostTrack;
    /** lastSeen of the newest snapshot, to dedupe presence reports. */
    lastSeen: number;
    /** The accessories string last put on the body (re-parsed only on a change). */
    accessories: string;
    /** When the label was last re-derived (a new report, or `townGhostLabelRefreshMs`). */
    labelAt: number;
    walking: boolean;
    flourishUntil: number;
    direction: Direction8;
    /** Last fishing pose seen (presence fs) — splash fires on edges. */
    fs: number;
    /**
     * Near enough the camera's view to be drawn (`ghostInView`, #5460
     * step 2). False: hidden and inactive, so Phaser does not animate
     * it, and the frame loop only moves it.
     */
    inView: boolean;
    /** Whether the driver had the shadow up when the ghost was culled (it is put back as it was). */
    shadowShown: boolean;
}

export class HubWorldScene extends DistrictScene implements SquareBoardStage {
    private readonly grants = inject(ItemGrantService);
    private readonly furnitureConversion = inject(FurnitureConversionService);
    private readonly bagExtras = inject(BagExtrasService);
    private readonly eggHatch = inject(EggHatchService);
    private readonly rosterCapNotice = inject(RosterCapNoticeService);
    private readonly guildNews = inject(GuildNewsService);
    private readonly taughtRecipesNotice = inject(TaughtRecipesNoticeService);
    private readonly guildNight = inject(GuildNightService);
    private readonly rejoin = inject(PartyRejoinService);
    private readonly progress = inject(ProgressService);
    private readonly missionPlanAnswer = inject(MissionPlanAnswerService);
    private readonly dailyCycle = inject(DailyCycleService);
    private readonly db = inject(DatabaseService);
    private readonly rescue = inject(RescueService);
    /** "Gathering the party…" while the gate waits on the square (doc 66 §4). */
    private readonly gatheringLine = inject(GatheringLineService);
    private readonly pitGate = inject(PitGateWaitService);
    private readonly rescueThanks = inject(RescueThanksService);
    private readonly rescueConfirm = inject(RescueConfirmService);
    private readonly rescueTurnIn = inject(RescueTurnInService);
    private readonly arrivalTurnIn = inject(ArrivalTurnInService);
    /** A background rescue confirmation landed: turn it in at the next quiet frame. */
    private rescueTurnInDue = false;
    private rescueConfirmed?: Subscription;
    private readonly rescueOffers = inject(RescueOfferEscrowService);
    private readonly gifts = inject(GiftService);
    private readonly rescueCodes = inject(RescueCodeService);
    private readonly sosWallet = inject(SosWalletReturnService);
    private readonly runNotes = inject(RUN_NOTES);
    /** Salted layout seeds for a fresh expedition and a code rescue (doc 87 §9.2). */
    private readonly layoutSeeds = inject(LayoutSeedService);
    private readonly seededAttempts = inject(SeededAttemptsService);
    private readonly battleSfx = inject(BattleSfxService);
    /** The Return's risen voices are canvas text: each is said to a screen reader too (`Act4SquareContext.announce`). */
    private readonly storyAnnouncer = inject(LiveAnnouncer);
    private readonly particleLoader = inject(ParticleLoaderService);
    private readonly sheetLoader = inject(SheetLoaderService);
    private readonly gallery = inject(AssetGalleryService);
    private readonly guildRegistry = inject(RegistryService);
    private readonly recruitReceipts = inject(RecruitReceiptsService);
    private readonly openReceipts = inject(OpenReceiptsService);
    private readonly registerList = inject(RegisterListService);
    private readonly townRecords = inject(TownRecordsService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly homeDeeds = inject(HomeDeedsService);
    private readonly chat = inject(ChatService);
    private readonly teamNames = inject(TeamNameService);
    private readonly aliases = inject(PlayerAliasService);
    /** The unfit display name asked about since the game started: a scene is one object across visits. */
    private askedDisplayName: string | null = null;
    private readonly storyClock = inject(ServerClock);
    private readonly camps = inject(CampsService);
    private readonly worldMapArt = inject(WorldMapArtService);
    private readonly worldMapHere = inject(WorldMapHereService);

    /** The F3 gallery's preview stage while this visit is live (doc 30 §4). */
    private galleryStage: HubGalleryStage | null = null;

    /**
     * Which square this visit stands in: square v5 (every player's), or the
     * shipped `5327.png` when v5 did not arrive (`square-layout.ts`). Every
     * map coordinate below is read through it.
     */
    private layout: SquareLayout = SQUARE_LAYOUT;
    /** v5's gate fires on the next step into its strip (`watchGateTrigger`). */
    private gateArmed = true;
    private readonly squarePainting = inject(SquarePaintingService);
    private readonly mapPreview = inject(MapPreviewStateService);
    /** The story browser's slot or a ledger replay: each story point plays alone there (the Return after Three seats). */
    private readonly parkedSave = inject(StoryDevStateService);
    /** Late on every entry that tries v5 — see `onPreload`. */
    protected override resolvesDescriptorLate = false;

    /**
     * The square's stations. The layout's table plus, once the daily cycle
     * has resolved, today's visitor — which is why this is a mutable copy and
     * not the frozen table itself.
     */
    private readonly stations: DistrictStationDef<SquareStationKey>[] = [...SQUARE_LAYOUT.stations];

    /** Town-feature states, evaluated once per entry (doc 19). */
    private remembered: Partial<Record<TownFeatureId, boolean>> = {};
    /** Rotates Ampharos's standing/ambient lines between visits (doc 23 §7). */
    private guildLineCursor = 0;
    private guildLight?: SquareGuildLight;
    /**
     * Bumped on every hub entry. The scene INSTANCE is reused across
     * transitions (remove: false), so a visit's async tail can still be
     * awaiting when the next visit starts — anything that stages an object
     * after an await compares this and bails if the square has moved on.
     */
    private hubVisitId = 0;
    private readonly auth = inject(PmdAuthService);
    private readonly lanternWall = inject(LanternWallService);
    private frozenRunReview?: { visit: number; account: number; promise: Promise<void> };
    /**
     * Who each townsfolk was stood up as this visit, by row id: a line set
     * re-picked mid-visit may change only the lines, never this.
     */
    private readonly townsfolkLooks = new Map<string, TownsfolkLook>();
    /** The square's neighbours (a field so a spec can stand made-up ones). */
    private readonly townsfolkRows: readonly SquareTownsfolk[] = SQUARE_TOWNSFOLK;

    /** Everyone mirrored in the square (doc 10 §2 presence; strangers too in a world, doc 50 §7.1), by peer id. */
    private hubGhosts = new Map<string, HubGhost>();
    private hubGhostsLoading = new Map<string, string>();
    /** Latest row per peer, so a late pre-evolution atlas cannot mount. */
    private hubGhostsWanted = new Map<string, PeerPresence>();
    private lastHubPresenceSync = 0;
    /** The list `reconcileHubGhosts` last went through, and when. */
    private hubPeersSwept?: PeerPresence[];
    private hubPeersSweptAt = 0;
    /** `peersHere`'s last base list, the layout it was mapped for, and the mapped list. */
    private peersHereMapped?: { from: PeerPresence[]; layout: SquareLayout; peers: PeerPresence[] };

    /** The river's moving surface (W6), so a visit takes its water with it. */
    private river?: MountedAnimLayer;

    /** v4's lamps, ambient animation and sleeper (owner 2026-10-22), this visit's. */
    private lampLights?: LampLightLayer;
    private ambientAnims?: AmbientAnimLayer;
    private sleeper?: SquareSleeper;
    /**
     * Jirachi asleep on the crossroads stone between the Week's scenes
     * (doc 68 §2.6), this visit's. Absent before day 1 and after day 7.
     */
    private jirachiSleeper?: SquareSleeper;
    /** The Old Well in the plaza's corner (`square-old-well.ts`), and the look it was drawn for. */
    private oldWell?: Phaser.GameObjects.Image;
    private oldWellLook?: OldWellLook;
    /** Ho-Oh's cracked bell on the well's post (`square-old-well.ts`), once hung. */
    private crackedBell?: Phaser.GameObjects.Image;
    /** The chalk star on the crossroads stone after Act 4's epilogue (`square-chalk-star.ts`, A4-7e). */
    private chalkStar?: Phaser.GameObjects.Graphics;
    /**
     * The lantern wall from the first festival on (`square-lantern-wall.ts`,
     * doc 92 §2.1): its art, its posts' collider, the frame listener that
     * lights it at night, and the lanterns it was drawn with.
     */
    private lanternWallArt?: LanternWallArt;
    private lanternWallSolid?: Phaser.GameObjects.Rectangle;
    private lanternWallGlowOff?: () => void;
    private lanternWallDrawn?: string;
    /** The wall's art, when its sheet is here; `lanternWallArt` is the one drawn in code without it. */
    private lanternWallScenery?: LanternWallScenery;
    /** The line the mounted Jirachi mumbles (it is remounted when the Week moves on). */
    private jirachiSleeperLine?: string;
    /** The square visit (`hubVisitId`) that last pushed the Lantern Festival (`maybePushFestival`). */
    private festivalPushVisit = -1;
    /**
     * Movement 3's weather over the square (`square-weather.ts`, drawn by
     * `square-weather-look.ts`), when it is running, and what takes its
     * frame listener off.
     */
    private squareWeatherLook?: { look: SquareWeatherLook; stopFrame: () => void };
    /**
     * The weather the Two weathers scene (A2-3a) described this visit: the
     * square keeps it after the scene even when the story's own read has
     * none (no game day yet), so it never stops raining the moment the
     * lines that said it rains are done.
     */
    private twoWeathersSaid?: SquareWeather;
    /** The visit whose frames watch the dev tools' weather pin (`watchSquareWeatherPin`). */
    private squareWeatherWatchVisit?: number;
    /** This visit's first weather read and mount, which the reveal waits for (`squareWeatherForReveal`). */
    private squareWeatherStaging?: Promise<void>;
    /**
     * The square has faded in (or given up waiting on its weather) this
     * visit: a weather mounted from here on crossfades in rather than pops.
     */
    private squareWeatherRevealed = false;
    /** What the last entry's weather did at the reveal (`squareWeatherEntryReport`). */
    private squareWeatherEntry?: SquareWeatherEntry;
    /**
     * This visit's repeat stutter (doc 70 §3 A3-0a, `square-stutter.ts`):
     * the visit it was rolled for, its timer while armed, its look while
     * it plays, and what it came to (`squareStutterReport`).
     */
    private squareStutter?: {
        visit: number;
        timer?: Phaser.Time.TimerEvent;
        look?: SquareStutterHandle;
        outcome: SquareStutterOutcome;
    };

    /** The townsfolk the story stands up this visit (`townsfolkReport`). */
    private townsfolkExpected: string[] = [];

    /** v5's objects, plants, windows and light map (owner 2026-10-23), this visit's. */
    private v5Objects: Phaser.GameObjects.Image[] = [];
    /** The station lanterns lit this visit (`hangSquareV5Lanterns`), and the sprite each hung one draws. */
    private v5Lanterns: { lantern: SquareV5Lantern; image?: Phaser.GameObjects.Image }[] = [];
    private plants?: PlantSwayLayer;
    private v5Night?: SquareV5Night;
    /** This visit's `stageSquareNight`, which the reveal waits for. */
    private squareStaging?: Promise<void>;

    // ─── The roads out (doc 22 §2 T2a, doc 32 §4) ───
    /** Live state per road, keyed by `SquareRoad.name`. */
    private readonly roads = new Map<string, RoadState>();

    /**
     * The evening hill over town (doc 15 A1-6). First-pass coords near the
     * spring's rise; a "Stations" point named 'hill' overrides them.
     */
    private hillPoint: StagePoint = { ...SQUARE_LAYOUT.hillPoint };

    constructor() {
        super(HUB_DESCRIPTOR);
    }

    // ─── preload / create ───

    /**
     * Which square, decided before the base queues anything.
     *
     * An entry that tries square v5 (`SquarePaintingService.wanted`: every
     * entry, unless v5 is known missing this session) is the plot's shape —
     * `resolvesDescriptorLate` — because whether its contract and art are on
     * the CDN is only known once the loader has tried them. The shipped
     * square, when v5 is known missing, rides `preload` as it always has.
     */
    override onPreload(): void {
        this.resolvesDescriptorLate = this.squarePainting.wanted();
        if (!this.resolvesDescriptorLate) this.adoptLayout(SQUARE_LAYOUT);
        super.onPreload();
    }

    /** v5 if it arrives, the shipped square if it does not (`pickSquareLayout`). */
    protected override async resolveDescriptor(): Promise<DistrictDescriptor> {
        const layout = await pickSquareLayout({
            wanted: this.squarePainting.wanted(),
            v5: {
                contract: () => this.squarePainting.v5Contract(),
                atlas: () => this.squarePainting.v5Atlas(),
                url: path => this.squarePainting.v5Url(path),
            },
            load: async candidate => {
                // v5 ships no Tiled file: its map is built from the contract
                // (v4's builder) and handed to the cache the loader would have filled.
                if (candidate.v4) this.cacheV4Map(candidate);
                await this.ensureDistrictAssets(candidate.descriptor);
                // v5's buildings and trees are its objects: in before the
                // fade, so the square never shows without its houses.
                await this.loadV5Objects(candidate);
                // v5 names no above layer; a contract that did would need it here.
                return (
                    this.textures.exists(belowTextureKey(candidate.descriptor)) &&
                    (!candidate.descriptor.imageAbove || this.textures.exists(aboveTextureKey(candidate.descriptor)))
                );
            },
            markAvailability: available => this.squarePainting.markAvailability(available),
        });
        this.adoptLayout(layout);
        return layout.descriptor;
    }

    /**
     * Put v4's contract-built map in the tilemap cache under the key the
     * district reads (`districtCacheKey`), replacing a stale one from an
     * earlier contract this session.
     */
    private cacheV4Map(layout: SquareLayout): void {
        const v4 = layout.v4;
        if (!v4) return;
        const key = districtCacheKey(layout.descriptor);
        if (this.cache.tilemap.exists(key)) this.cache.tilemap.remove(key);
        this.cache.tilemap.add(key, {
            format: Phaser.Tilemaps.Formats.TILED_JSON,
            data: v4TiledMap(v4.contract, layout.descriptor.image ?? ''),
        });
    }

    /**
     * v5's sprites, through the loader: its atlas (every object, window and
     * plant in one png, `square-v5-atlas.ts`) when it has one, and on their
     * own the object sheets it lacks. If the atlas does not arrive, the
     * objects are fetched one by one instead (the windows and plants fetch
     * theirs when they mount). An object whose sheet fails is one fewer object.
     */
    private async loadV5Objects(layout: SquareLayout): Promise<void> {
        const v5 = layout.v5;
        if (!v5) return;
        const atlas = v5.atlas;
        const atlasKey = atlas ? squareV5AtlasKey(atlas) : null;
        const wantsAtlas = !!atlas && !!atlasKey && !this.textures.exists(atlasKey);
        const ok = await this.loadV5Round(() => {
            if (wantsAtlas) this.load.atlas(atlasKey, v5.url(atlas.image), { frames: atlas.frames, meta: {} });
            for (const object of v5.contract.objects) {
                if (atlas?.frames[object.sheet]) continue;
                this.loadV5ObjectSheet(object.id, v5.url(object.sheet));
            }
        });
        if (!ok || !atlas || (atlasKey && this.textures.exists(atlasKey))) return;
        console.warn('[square v5] the atlas did not load; fetching the objects one by one');
        await this.loadV5Round(() => {
            for (const object of v5.contract.objects) this.loadV5ObjectSheet(object.id, v5.url(object.sheet));
        });
    }

    private loadV5ObjectSheet(id: string, url: string): void {
        const key = `${SQUARE_V5_CACHE_KEY}:object:${id}`;
        if (!this.textures.exists(key)) this.load.image(key, url);
    }

    /** One loader visit for what `queue` asks; false when the visit was cancelled (the scene left). */
    private async loadV5Round(queue: () => void): Promise<boolean> {
        const visit = new SceneLoadVisit(this);
        try {
            queue();
            if (this.load.list.size > 0) await visit.start();
            return true;
        } catch (error) {
            if (!(error instanceof SceneLoadCancelled)) throw error;
            return false;
        } finally {
            visit.close();
        }
    }

    /** Where a v5 sheet's pixels are: its frame of the square's atlas, when that loaded; else null. */
    private v5Sheet(sheet: string): SheetSource | null {
        const atlas = this.layout.v5?.atlas;
        if (!atlas?.frames[sheet]) return null;
        const key = squareV5AtlasKey(atlas);
        return this.textures.exists(key) && this.textures.get(key).has(sheet) ? { key, frame: sheet } : null;
    }

    private adoptLayout(layout: SquareLayout): void {
        this.layout = layout;
        this.descriptor = layout.descriptor;
        this.stations.splice(0, this.stations.length, ...layout.stations);
        this.hillPoint = { ...layout.hillPoint };
    }

    /**
     * The square's art beyond its painting's namespace, for the texture
     * budget: every square layout (shipped, v4, v5) names its sheets under
     * the scene key, and v5 still draws v4's river.
     */
    protected override extraTexturePrefixes(): readonly string[] {
        return [`${Scenes.HubWorld}-`];
    }

    protected override onDistrictPreload(): void {
        // Install the sprite policy at admission, before preload starts. A later
        // manager joins this File and its original deadline rather than adopting
        // an unguarded request whose start time is no longer available.
        const manifestKey = 'pokemon_0000_manifest';
        queueSpriteResource(this, 'json', manifestKey,
            () => this.cache.json.exists(manifestKey),
            () => { this.load.json(manifestKey, this.assetService.getAssetUrl('sprites/0000/manifest.json')); });
        // Move-flourish particles (doc 08): same rig as the dungeon
        this.particleLoader.preloadManifest(this);
        // icon/objects/bg/beam registries (doc 30 §3), 404-tolerant — the hub
        // gallery (A4) and the animated props (A6) read them from here.
        this.sheetLoader.preloadManifests(this);
        // Forgotten-place prop (doc 19): the same object-sprite family the
        // dungeon loads (Stairs_Down.None, Trap_*.None)
        this.load.image('Sign.None', this.assetService.getAssetUrl('objects/Sign.None.png'));
        // …and the town's notice board, out of the same family (W1). Before
        // this the `board` station was a label over whatever the painting
        // happened to draw underneath it, which was a hedge — "it would be
        // nice if we updated the bulletin board to not be a bush" (owner
        // playtest 2026-09-15).
        preloadNoticeBoard({ load: this.load, assetUrl: path => this.assetService.getAssetUrl(path) });
    }

    /**
     * Arrived from elsewhere in town to follow a party run (doc 50 §7a.5):
     * the member answered Follow on another map, which walked them here with
     * the run. Read per entry — the instance is reused, and a stale one would
     * send the next visit into last week's dungeon.
     */
    private arrivalFollow: RunStartPayload | null = null;

    /**
     * The follow a rejoin's dungeon answer started, while it runs. The
     * Expedition Board waits for it as well as for the answer itself: the
     * follow reads the parked runs and may still ask a question, and the
     * board must not open underneath either (`awaitRejoinFollow`).
     */
    private rejoinFollow: Promise<void> | null = null;

    /**
     * This entry is the walk into town from a beach plea that could not be
     * asked or answered (`BeachIntroScene`; a "no" is never an answer, it is
     * asked again): the one square entry that does not send a save owing the
     * plea straight back to the beach, so a broken beach cannot loop.
     */
    private pleaUnanswered = false;

    /**
     * A Set Out choice a region map made at its own gate and handed here
     * (`set-out-handoff.ts`), taken at entry like a follow. Read per entry,
     * as the follow is.
     */
    private arrivalSetOut: SetOutResult | null = null;

    /**
     * A1-4's tour back from the Guild Grounds for its last leg, down the
     * guild's stairs (doc 87 §4, `playStairsTour`), taken at entry like a
     * follow. Read per entry, as the follow is.
     */
    private arrivalGuildTour: GuildTourHandOff | null = null;

    protected override onInit(data?: object): void {
        this.arrivalFollow = followRunIn(data);
        this.arrivalSetOut = setOutIn(data);
        this.arrivalGuildTour = readGuildTourHandOff(data, 'stairs');
        this.pleaUnanswered = (data as { pleaUnanswered?: unknown } | undefined)?.pleaUnanswered === true;
    }

    /**
     * The square follows a fresh start on the spot, as it always has: the
     * gate is here, and this path's own dialogs (SOS, parked run, raid week)
     * are the only questions. Every other town map asks Follow / Stay first.
     *
     * A teammate's Resume of a parked run (doc 52 §6, owner 2026-12-19) goes
     * to the party that was in it: a member holding their own copy of that
     * run follows on the spot, and anyone else gets the Follow / Stay the
     * other maps ask (`squareRunStartWay`), on the square's own follow path.
     */
    protected override onPartyRunStart(payload: RunStartPayload): void {
        if (this.run.isActive()) {
            this.parkedRunParty().hear(payload);
            return;
        }
        if (payload.floor === undefined) {
            void this.followPartyRun(payload);
            return;
        }
        void this.takePartyResume(payload).catch(this.crashReports.reportRejection('hub/party-resume'));
    }

    /** The square's Follow / Stay for a resume of a run this member was not in. */
    private resumeOffer?: TownRunFollow;

    /** A teammate resumed a parked run: follow it if it is ours too, otherwise ask. */
    private async takePartyResume(payload: RunStartPayload): Promise<void> {
        const visit = this.hubVisitId;
        const here = () => this.scene.isActive() && visit === this.hubVisitId;
        const plan = classifyRejoinFollow(await this.db.listRunStates(), payload);
        if (!here() || this.run.isActive()) return;
        if (squareRunStartWay(plan, payload) === 'follow') {
            await this.followPartyRun(payload);
            return;
        }
        this.resumeOffer ??= new TownRunFollow({
            dialogs: this.dialogService,
            trans: this.trans,
            isActive: () => this.scene.isActive(),
            runActive: () => this.run.isActive(),
            dungeonName: dungeonId => this.runDisplayName(dungeonId),
            // Already in the square: the follow is taken here, not walked to.
            leaveToFollow: arrival => {
                void this.followPartyRun(arrival.followRun).catch(this.crashReports.reportRejection('hub/party-resume-follow'));
            },
        });
        await this.resumeOffer.offer(
            payload,
            this.storyText('story.party.follow.resume_body', { floor: String(payload.floor ?? 1) }),
        );
    }

    private tutorialPartyDeferred = false;

    protected override resetVisitState(): void {
        this.tutorialPartyDeferred = false;
        this.guildStairsLit = false;
        this.guildStairsDarkShown = false;
        this.guildLight?.destroy();
        this.guildLight = undefined;
        this.hubVisitId++;
        // Before anything here asks whether a run is on
        this.dropUnenteredRun();
        this.townsfolkLooks.clear();
        this.townsfolkExpected = [];
        this.river = undefined;
        this.squareStaging = undefined;
        this.guildWaiting = false;
        this.lampLights?.destroy();
        this.lampLights = undefined;
        this.ambientAnims?.destroy();
        this.ambientAnims = undefined;
        this.sleeper?.destroy();
        this.sleeper = undefined;
        this.jirachiSleeper?.destroy();
        this.jirachiSleeper = undefined;
        this.jirachiSleeperLine = undefined;
        this.chalkStar?.destroy();
        this.chalkStar = undefined;
        this.takeDownLanternWall();
        this.oldWell?.destroy();
        this.oldWell = undefined;
        this.oldWellLook = undefined;
        this.crackedBell?.destroy();
        this.crackedBell = undefined;
        this.takeDownSquareWeather();
        this.twoWeathersSaid = undefined;
        this.squareWeatherStaging = undefined;
        this.squareWeatherRevealed = false;
        this.cancelSquareStutter();
        this.squareStutter = undefined;
        // `?? []`: a spec stands this scene up from its prototype, field initialisers unrun.
        for (const object of this.v5Objects ?? []) object.destroy();
        this.v5Objects = [];
        for (const { image } of this.v5Lanterns ?? []) image?.destroy();
        this.v5Lanterns = [];
        this.plants?.destroy();
        this.plants = undefined;
        this.v5Night?.destroy();
        this.v5Night = undefined;
        this.roads.clear();
        // Last visit's daily visitor is still in the table (the instance is
        // reused across transitions) — drop it, or the square accumulates
        // visitors one dungeon run at a time.
        const stale = this.stations.findIndex(station => station.key === 'visitor');
        if (stale >= 0) this.stations.splice(stale, 1);
    }

    /** Keep the walk-up prompt and the signposts on the map; the gate sits at x=881 of 944. */
    protected override clampLabelsToMap = true;

    protected override districtStations(): readonly DistrictStationDef[] {
        return this.stations;
    }

    /** The square's own extra anchor: A1-6's evening rise. */
    protected override onMapRead(map: DistrictMapData): void {
        // Cut bridge frames before the painting's shared dusk atlas is baked.
        // mountPaintedWater reuses these cuts; the source keeps its base frame.
        // The windows need nothing here: SQUARE_LIGHTING declares them and
        // DistrictLighting.mount lays them on the painting.
        const river = this.layout.river;
        if (this.textures.exists(river.textureKey)) {
            const painting = this.textures.get(river.textureKey);
            for (const [index, rect] of river.above.entries()) {
                addPaintingFrame(painting, `district:${districtCacheKey(this.descriptor)}:water-shimmer-above-${index}`, rect);
            }
        }
        const hill = map.anchors.get('hill');
        if (hill) this.hillPoint = hill;
    }

    /**
     * The chat field and the gallery's filter box both own 'e'/space while
     * focused: typing must never walk the leader or open a station.
     */
    protected override isUiCaptured(): boolean {
        return super.isUiCaptured() || this.chat.inputCaptured() || this.gallery.open();
    }

    /**
     * Sprite eviction at the hub↔dungeon boundary, on the ENTRY side.
     *
     * A Phaser transition starts the incoming scene before the outgoing one
     * shuts down, so sweeping on the way OUT would destroy managers the next
     * scene had already begun loading. Here the run's cast — every enemy,
     * boss, outlaw and escort of the floor just left — is still cached and
     * nothing of this visit is loaded yet.
     */
    protected override onLeaderResolved(walkerDexId: string, _walker?: PmdRosterEntry, leader?: PmdRosterEntry): void {
        this.pokemonLoader.unloadAllExcept([walkerDexId]);

        // Guild Register (doc 28): hub entry is the checkpoint where anything
        // the register missed catches up — queued mints/releases/field reports
        // replay, and the signed attestation refreshes for T5b's lobby. Both
        // are fire-and-forget and no-op when signed out or offline: the square
        // must never wait on, or be blocked by, the register (doc 19 §7).
        //
        // Both are also SELF-LIMITING, and must stay that way — hub entry is
        // a doorway a player crosses dozens of times an hour, so "call it on
        // every entry" only works while the callee decides how much of that
        // becomes HTTP. `syncPending()` spends bounded, spaced write budgets
        // and honours a 429 cooldown; `refreshAttestation()` serves the
        // cached attestation and backs off when one did not arrive. Gating
        // either of them from HERE would put that rule in the wrong place —
        // there is more than one door.
        void this.guildRegistry.syncPending();
        if (BALANCE.recruitReceipts) this.recruitReceipts.nudge();
        void this.guildRegistry.refreshAttestation();
        // Presence carries the leader's seal so teammates' sidebars and hub
        // ghosts read it (cosmetic — MP-1 keeps the real gate on the
        // attestation, never on a peer's own claim).
        this.session.updateLocalStatus({ vf: leader?.registered === true ? 1 : 0 });
    }

    /**
     * The walker idles, walks and flourishes the leader's own moves (doc 08)
     * — nothing else — so it loads that set rather than the ~35-animation full
     * manifest. The square is the only map with a move flourish on it.
     */
    protected override playerAnimations(leader?: PmdRosterEntry): readonly string[] {
        return animationsForMoves(leader?.moves, HUB_PLAYER_ANIMATIONS);
    }

    protected override async onDistrictCreate(): Promise<void> {
        const visitId = this.hubVisitId;
        // Town-feature states, evaluated once per hub entry (doc 19). A
        // feature remembered mid-visit re-renders on the next entry.
        this.remembered = await this.featureGates.refresh();
        if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
        void this.refreshGuildWaiting().catch(this.crashReports.reportRejection('hub/guild-waiting'));
        // Lit or dark before the lamps are staged, so the stairs' lanterns
        // are right on the first frame the fade-in shows (doc 87 §3.3).
        this.guildStairsLit = await this.readGuildStairsLit();
        if (!this.scene.isActive() || visitId !== this.hubVisitId) return;

        this.particleLoader.initFromCache(this);
        this.sheetLoader.initFromCache(this);

        // Chime or Zangoose behind the party post, by this save's beats (doc 70 A3-3a).
        await this.applyPartyPostKeeper();
        if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
        await this.createStations();
        if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
        // The landmarks are painted already, so they answer from the first
        // frame; the townsfolk join them as their sprites arrive.
        for (const poi of this.layout.pois) this.addInteractable(poiInteractable(poi));
        this.guildLight = new SquareGuildLight(this, () => this.stationNpcs.get('guild')?.sprite,
            sprite => this.registerLightAnchor(sprite));

        // The daily cycle (doc 20 §8 / doc 21 §4). Deliberately NOT awaited:
        // the visitor is one server round-trip behind the rest of the square
        // and arriving a moment late is invisible, whereas holding the fade-in
        // on a network read is exactly the "hub blocked by a fetch" the
        // offline rule forbids. The call self-guards on scene.isActive().
        void this.trackDebugLifecycle(this.createDailyVisitor(), false, 'daily visitor');

        await this.createRoads();
        this.watchGateTrigger();
    }

    protected override async onDistrictReady(): Promise<void> {
        this.installStationInput();
        this.installColumnChannel();
        this.installVfxChannels();
        this.mountChatter(this.stationChatterHost(), text =>
            createSpeechBubble(this, text, {
                zoom: this.cameras.main?.zoom ?? HUB_DESCRIPTOR.zoom,
                textSizeWorldPx: 8,
                depth: 62,
                maxWidthPx: 130,
                reducedMotion: prefersReducedMotion(),
            }),
        );

        // No key opens the gate from anywhere (owner 2026-11-01: "it should
        // not be accessible through enter like that, since chat is managed
        // by the enter key"). Enter is chat's in the square, as on every
        // other town map (`scene-registry.ts`, `claimsEnter`); the gate opens
        // by stepping onto it, or by its `[E]` / pad-X prompt where the
        // layout has no trigger rect (`promptTargets`).
        this.installGateStepIn();
        // The gate's world map waits for its painting before it shows
        // anything (doc 41), so fetch it now, while the player walks over —
        // ~64 KB, once a session; every later call is a no-op. The gate's
        // component is a chunk off the boot path (PMD-04): fetched now too.
        this.worldMapArt.ensureLoaded();
        this.worldMap.prefetch();
        if (isDevMode()) this.setupDevZoomKeys();

        // Reload → rejoin (doc 10 §2). The hub is where this runs, not boot:
        // presence would otherwise claim we are standing in the square while
        // the title card is still up. One attempt per session — the service
        // holds the latch — and the follow-up question is asked only if it
        // actually got us back into a room.
        const visitId = this.hubVisitId;
        this.rejoin.attemptRejoin();
        this.rejoin.followRejoinedParty(run => {
            // Hub answer (or nobody answering) is "stay here", which is where
            // we already are. A dungeon answer takes the ordinary follow
            // path: same seed, same floor, same dialogs about parked runs —
            // except the run we reloaded out of, which is simply resumed.
            if (!run) return;
            if (this.run.isActive()) return this.rejoin.noteFollowBlocked('run-active');
            if (!this.scene.isActive() || visitId !== this.hubVisitId) return this.rejoin.noteFollowBlocked('left-square');
            this.rejoinFollow = this.trackDebugLifecycle(this.followPartyRun(run, true).then(blocked => {
                if (blocked) this.rejoin.noteFollowBlocked(blocked);
            }), false, 'rejoin follow');
        });
        // A teammate flourished a move — replay it on their ghost
        this.session.onEmote = (moveName, fromPeerId) =>
            this.playGhostEmote(fromPeerId, moveName);

        // Hub Tab menu hooks (doc 08): the Angular overlay owns the menu;
        // move picks flourish here and replicate to the party as an emote.
        // (The "may it open" gate is `DistrictScene`'s now — every town map
        // has one since the menu stopped being the square's alone.)
        this.hubMenu.onUseMove = moveName => {
            const sprite = this.player?.sprite;
            if (sprite) {
                this.player.playMoveAnim(moveName);
                this.playMoveVfx(moveName, sprite.x, sprite.y, this.player.direction);
            }
            if (this.session.hasCompany()) this.session.sendEmote(moveName);
        };

        // Ambient props (doc 30 §3.2, A6). Deliberately NOT awaited, like the
        // daily visitor: the square is scenery-complete without them and each
        // one is a separate atlas fetch, so holding the fade-in on them would
        // trade a visible delay for a flower.
        void this.trackDebugLifecycle(this.createAmbientProps(), false, 'ambient props');
        // …and the townsfolk (#1887), on the same terms: the square works
        // without any of them, and each is an atlas fetch.
        void this.trackDebugLifecycle(this.createTownsfolk(), false, 'townsfolk');
        // …and the river, on the same terms (W6): the painting already shows
        // it standing still, so nothing waits on it.
        void this.trackDebugLifecycle(this.createRiver(), false, 'river');
        // …and v4's moving water and sleeper (owner 2026-10-22), on the same
        // terms: the base painting is the whole square without them. The
        // lamps, v5's night and its plants are NOT on these terms: they are
        // staged here and the reveal waits for them (`outdoorLightingReady`),
        // so the square never fades in dark and then lights its lamps at the
        // player (owner 2026-10-27: "the lights flicker on load").
        this.createSquareV5Objects();
        this.squareStaging = this.trackDebugLifecycle(this.stageSquareNight(), false, 'square night');
        // …and Movement 3's weather, on the same terms (owner playtest
        // 2026-11-29: the rain "flashes over the scene once it loads in"): the
        // reveal waits for the rain to be falling over the whole view, or the
        // heat's clouds to be up, before the square fades in. It is drawn, not
        // fetched, so the wait is the story's read of the save, and it is
        // bounded (`squareWeatherForReveal`).
        this.squareWeatherStaging = this.trackDebugLifecycle(this.refreshSquareWeather(), false, 'square weather');
        // …and, from A3-0a until A3-2a, maybe one short stutter of the day
        // grade later in this visit (doc 70 §3). Nothing waits on it.
        void this.armSquareStutter();
        void this.trackDebugLifecycle(this.squareStaging.then(() => this.createSquareV4Extras()), false, 'square v4');
        // (The leader's own y-sort against them used to be a handler here.
        // It is `DistrictScene.updateWalkerDepth` since W8 — every outdoor
        // map needs it, and every Pokémon now sorts in the same band.)

        // Home from an expedition (doc 30 §3.3, A5): the team materialises in
        // the square the same white column it left the floor in. Emitted AFTER
        // the beam channel is installed — this scene's own subscription, and a
        // column fired before it exists goes nowhere.
        if (this.arrivedFrom === 'dungeon') {
            emitColumn('hub-dungeon-return');
            fadeSpriteForColumn(this, this.player.sprite, 'hub-dungeon-return');
        }

        // Bulletin board Expeditions tab → reopen the frozen-run review
        // (resume/abandon). EventBus so BOTH open paths (station walk-up and
        // the e2e test-api hook) reach the scene the same way.
        this.onBus(AppEvents.OPEN_EXPEDITION_REVIEW, () => {
            if (this.scene.isActive() && !this.run.isActive()) {
                void this.resolveFrozenRun();
            }
        });

        // The board's Daily Descent notice (doc 87 §4.4) → the gate, open on
        // that run's row: the same entry the gate's own row and map node are.
        this.onBus(AppEvents.OPEN_SEEDED_ENTRY, ({ mode }) => {
            if (this.scene.isActive() && !this.run.isActive()) {
                void this.openDungeonSelect(seededGateId(mode));
            }
        });

        // A rescue the board confirmed in the background (the minute after
        // its claim) is turned in at the first quiet frame here, never by
        // asking the rescuer to come back (owner 2026-12-06).
        this.rescueConfirmed?.unsubscribe();
        this.rescueConfirmed = this.rescueConfirm.confirmed$.subscribe(() => { this.rescueTurnInDue = true; });
        this.onFrame('update', () => {
            if (!this.rescueTurnInDue || !this.hubEntryDone || this.rescueTurnInBlocked()) return;
            this.rescueTurnInDue = false;
            const visit = this.hubVisitId;
            void this.turnInRescues(() => visit === this.hubVisitId && this.scene.isActive() && !this.run.isActive());
        });

        // Hub-entry sequence — these each own the screen, so they must run
        // one after another, never concurrently (a frozen-run Resume dialog
        // once opened on top of a playing cutscene)
        void this.runHubEntryFlow();
    }

    // ─── the stations (doc 08 / doc 32 §3) ───

    protected override stationForgotten(station: DistrictStationDef): boolean {
        return station.feature !== undefined && !this.remembered[station.feature];
    }

    /**
     * The art a counter stands on: the town's notice board, and — for a
     * forgotten place (doc 19) — a sign, grayed out. The walk-up dialog
     * also explains that state in words, never colour alone.
     */
    protected override decorateStation(station: DistrictStationDef, point: MapPoint): void {
        if (station.key === 'board') {
            // v5 paints its notice board; a prop on it would be a second one.
            if (!this.layout.boardPainted) this.standNoticeBoard(point);
            return;
        }
        if (!station.feature) return;
        // On its own row, not over the player's head: at 30 this sign was
        // in the above-player band, so the one prop marking a forgotten
        // counter covered the leader walking up to read it (W8).
        const sign = this.add
            .image(point.x, point.y, 'Sign.None')
            .setAlpha(this.stationForgotten(station) ? 0.55 : 1);
        sign.setDepth(ambientPropDepth(sign.y + sign.displayHeight / 2));
        // A surface, like the fences and stumps around it: as an actor it
        // took only the tint and read lighter than they did at night. The
        // sheet is wood grain with no lettering, so nothing here has to stay
        // legible; the faded alpha carries into the dusk twin.
        this.registerLightingArt({ sprite: sign, kind: 'surface' });
    }

    /**
     * The bulletin board, as a board (W1): the shared notice-board prop
     * (`notice-board-prop.ts` says how it is anchored, sized and sorted).
     * The station point moved to where the board stands (see
     * `SQUARE_STATIONS`), so "[E] Bulletin Board" names the prop.
     */
    private standNoticeBoard(point: MapPoint): void {
        const board = mountNoticeBoard(this, point);
        if (board) this.registerLightingArt({ sprite: board, kind: 'actor' });
    }

    // ─── what walking up and pressing E does ───

    protected override async openStation(key: string): Promise<void> {
        switch (key as SquareStationKey) {
            case 'gate':
                await this.openDungeonSelect();
                return;
            case 'shop':
                this.openSimpleDialog(KecleonShopDialogComponent);
                return;
            case 'tmshop':
                this.openSimpleDialog(KecleonShopDialogComponent, { kind: 'tms' });
                return;
            case 'bank':
                this.openSimpleDialog(PersianBankDialogComponent);
                return;
            case 'storage':
                this.openSimpleDialog(StorageDialogComponent);
                return;
            case 'board':
                this.openSimpleDialog(BulletinBoardDialogComponent);
                return;
            case 'party':
                this.openSimpleDialog(PartyDialogComponent);
                return;
            // The Team Register, back from the Guild Grounds with Chansey
            // (owner playtest 2026-09-15) — the same dialog the tree-hut door
            // opened there, because doc 32 §3's corrections are MOVES too.
            //
            // Lazily imported, like the Guild Grounds' relearner: the register
            // and its Traveling Pokémon pane are ~100 KB the title screen never
            // needs (boot JS, scripts/boot-js.mjs). The square stays held
            // while the chunk arrives, as it would for the dialog itself.
            case 'team': {
                this.dialogBusy = true;
                const { TeamManagementDialogComponent } = await import(
                    '../../../dungeon/ui/dialog/team-management-dialog/team-management-dialog.component'
                ).finally(() => (this.dialogBusy = false));
                if (this.scene.isActive()) this.openSimpleDialog(TeamManagementDialogComponent);
                return;
            }
            case 'guild':
                await this.openGuildStation();
                return;
            case 'visitor':
                await this.openVisitorStation();
                return;
            case 'plot':
                await this.openTownStation('plot');
                return;
            // Xatu's appraisal (doc 30 §1.3.4): the counter that opens the
            // deposit boxes an expedition carried home.
            case 'appraisal':
                this.openSimpleDialog(AppraisalDialogComponent);
                return;
            // The Lampkeepers' Guild's stairs (doc 87 §3): down into the hall,
            // or, before Team Alakazam's scene opens the guild's books, the
            // dark hole's line (§3.3).
            case GUILD_STAIRS_STATION:
                await this.useGuildStairs();
                return;
        }
    }

    /**
     * Whether the guild's stairs are lit and open this visit (doc 87 §3.3):
     * from the end of Team Alakazam's scene on (`GUILD_STAIRS_BEAT`). Read at
     * entry (`onDistrictCreate`), and set by that scene's ending as the lamps
     * come on. Before, the hole is dark, its lanterns are held out of the lamp
     * layer and nothing goes down it.
     */
    private guildStairsLit = false;

    /** Read whether the guild's stairs are lit (`guildStairsLit`); an unreadable save keeps them dark. */
    private async readGuildStairsLit(): Promise<boolean> {
        try {
            return await this.storyState.hasBeat(GUILD_STAIRS_BEAT);
        } catch {
            return false;
        }
    }

    /** The dark hole's line has been said on this approach (re-armed as the player walks off, like a shut road's). */
    private guildStairsDarkShown = false;

    /**
     * The stairs' `[E]` / pad X: down into the hall, arriving at the stairs'
     * foot (`GUILD_HALL_DESCRIPTOR.spawns[HubWorld]`); dark, its line.
     */
    private async useGuildStairs(): Promise<void> {
        if (!this.guildStairsLit) {
            this.guildStairsDarkShown = true;
            await this.sayStory([this.storyText(GUILD_STAIRS_DARK_LINE)]);
            return;
        }
        await this.goDownGuildStairs();
    }

    /** Down the stairs into the hall (a lazy scene), the walker held under the fade. */
    private async goDownGuildStairs(data: object = { from: Scenes.HubWorld }): Promise<void> {
        if (this.player) this.player.inputLocked = true;
        await this.transitionToLazy(Scenes.GuildHall, data);
    }

    /**
     * A town-feature station (doc 19): forgotten places answer in the
     * keeper's voice and stay shut; a remembered one opens its keyed
     * `.soon` notice. Only the plot sign comes here now, and its notice is
     * Chansey's directions to the plot at the end of the west road.
     */
    private async openTownStation(id: TownFeatureId): Promise<void> {
        const def = getTownFeature(id);
        if (!(await this.featureGates.isRemembered(id))) {
            await this.sayStory([this.storyText(`${def.keyBase}.closed`)]);
            return;
        }
        const data: ConfirmData = {
            title: this.storyText(`${def.keyBase}.name`),
            body: this.storyText(`${def.keyBase}.soon`),
            confirmLabel: this.storyText('story.square.soon.ok'),
            // A notice: OK, the frame's X and Escape close it; no footer Close.
            notice: true,
        };
        this.openSimpleDialog(ConfirmDialogComponent, data);
    }

    /**
     * Lampkeepers' Guild (doc 15 A1-4): the induction plays once the town
     * has seen a real team walk through (A1-3); before that the desk is
     * closed, after it the Guildmaster has a standing line.
     *
     * The desk is a story moment (`station` / `guild`, doc 35 §2.1), and the
     * two beats whose home it is — the induction and the Quick Chat badge —
     * play when the director hands them out.
     */
    private async openGuildStation(): Promise<void> {
        try {
            const script = await this.buildStoryScript();
            if (!script) return;
            const master = script.as({
                species: 'Ampharos',
                dexNo: 181,
                name: this.storyState.speciesName('Ampharos'),
            });
            const due = await this.raiseStoryMoment({ kind: 'station', where: 'guild' });
            const beat = due?.beat.id ?? (await this.guildBeatWithoutDirector());
            switch (beat) {
                case 'act1.guild-induction':
                    // R84: Ampharos's town tour, or the desk's Skip, and on
                    // into the guild hall, which plays the induction and
                    // records the beat (`GuildHallScene.tellInduction`). The
                    // desk records nothing, so a tour left halfway is offered
                    // again here.
                    await this.startGuildTour(script);
                    return;
                case 'square.chat-intro':
                    // Chat badge beat (doc 23 §7): once, the Guildmaster
                    // hands the team its Quick Chat words, staged at the desk.
                    await this.playingBeat(beat, () => this.playChatIntro(script));
                    await this.recordStoryBeat(due, beat);
                    return;
                case 'act3.worst-oath': {
                    // A3-4c (doc 70 §7): Team Rascal take the lamp oath.
                    const [{ nib }, rascalReport] = await Promise.all([this.storyState.storyParams(), this.rascalReport()]);
                    await this.playingBeat(beat, () =>
                        this.playAct2Square(
                            null,
                            ctx => playWorstOath(ctx, { nibName: nib, rascalReport }),
                            script,
                            WORST_OATH_DEX_NOS,
                            WORST_OATH_ANIMATIONS,
                        ),
                    );
                    await this.recordStoryBeat(due, beat);
                    return;
                }
            }
            // Nothing due: the induction needs A1-3, so a desk with no
            // induction behind it is still closed…
            if (!(await this.storyState.hasBeat('act1.guild-induction'))) {
                await this.sayStory([master('story.act1.guild.closed.1')]);
                return;
            }
            // …and after it the standing line rotates with two chat-flavored
            // ambient lines. While Act 1 is on, the standing line's turn is
            // the guild's news instead: what changed in town since the
            // team's last clear, and where the guild needs a team next, and
            // why (`act1DeskNews`, owner playtest 2026-11-29).
            const standingLines = [
                'story.act1.guild.done.1',
                'story.square.chat.ambient.1',
                'story.square.chat.ambient.2',
            ] as const;
            const slot = this.guildLineCursor++ % standingLines.length;
            const desk = slot === 0 ? act1DeskNews(id => this.progress.isCleared(id)) : null;
            const deskLines = desk ? [desk.news, desk.lead].filter((key): key is string => key !== null) : [];
            await this.sayStory(
                deskLines.length > 0 ? deskLines.map(key => master(key)) : [master(standingLines[slot])],
            );
        } catch (error) {
            this.crashReports.reportRejection('hub/guild-induction')(error);
        }
    }

    /**
     * The chat badge the desk hands over whether or not the director does.
     *
     * The registry has `square.chat-intro` wait for `square.charter`, which
     * plays on the NEXT square entry after the induction; the desk has always
     * handed the badge over from the induction on, so a second word with the
     * Guildmaster before leaving the square still gets it. Kept until the
     * owner says which order is meant.
     */
    private async guildBeatWithoutDirector(): Promise<string | null> {
        if (!(await this.storyState.hasBeat('act1.guild-induction'))) return null;
        if (await this.storyState.hasBeat('square.chat-intro')) return null;
        return 'square.chat-intro';
    }

    protected override async runStoryScene<T>(
        script: StoryScript, portraitDexNos: number[], scene: () => Promise<T>,
        animations?: CutsceneAnimationDecl,
    ): Promise<T | undefined> {
        return this.trackDebugLifecycle(super.runStoryScene(script, portraitDexNos, async () => {
            const release = this.sceneStage && this.guildLight?.followStage(this.sceneStage);
            try { return await scene(); }
            finally { release?.(); }
        }, animations), false, 'story staging');
    }

    /** `square.chat-intro`, staged at the desk (`chat-intro-cutscene.ts`); the desk records the beat. */
    private async playChatIntro(script: StoryScript): Promise<void> {
        await this.runStoryScene(script, [...CHAT_INTRO_DEX_NOS], () =>
            playChatIntro({
                director: this.sceneDirector!,
                script,
                speciesName: s => this.storyState.speciesName(s),
                say: lines => this.sayStory(lines),
                desk: this.stationNpcAt(GUILD_DESK_STATION),
                keeper: this.stationNpcs.get(GUILD_DESK_STATION)?.sprite ?? null,
                playerSprite: this.player.sprite,
                facePlayer: direction => this.player.face(direction),
                reducedMotion: () => this.effectiveReducedMotion(),
                playSfx: key => void this.battleSfx.play(key),
                restoreCamera: () => this.restoreCameraFollow(),
            }),
        );
    }

    /** The plea with a party in town, staged (`tutorial-party-plea-cutscene.ts`): the parent walks in, says it, walks out. */
    private async playTutorialPartyPlea(script: StoryScript): Promise<void> {
        await this.runStoryScene(
            script,
            [...TUTORIAL_PARTY_PLEA_DEX_NOS],
            () =>
                playTutorialPartyPlea({
                    stage: this.sceneStage!,
                    director: this.sceneDirector!,
                    script,
                    speciesName: s => this.storyState.speciesName(s),
                    say: lines => this.sayStory(lines),
                    waypoint: (name, dx, dy) => this.storyWaypoint(name, dx, dy),
                    playerSprite: this.player.sprite,
                    facePlayer: direction => this.player.face(direction),
                    reducedMotion: () => this.effectiveReducedMotion(),
                }),
            tutorialPartyPleaAnimations(),
        );
    }

    /**
     * A1-4 at the desk (R84): Ampharos asks whether to see the town on the
     * way. The tour pans the square's stalls (the guild's stairs among them)
     * and hands off to the Guild Grounds, which tell their half and hand
     * back to the square for the stairs (`continueGuildTour`), down them into
     * the hall; Skip looks at the stairs and goes straight down them (doc 87
     * §4). Either way the hall plays the induction, arrived in at the stairs'
     * foot. A tour that fails here still lands in the hall, so the player is
     * never left at a desk that has already started; one whose visit ended
     * goes nowhere.
     */
    private async startGuildTour(script: StoryScript): Promise<void> {
        const visitId = this.hubVisitId;
        const alive = () => this.scene.isActive() && visitId === this.hubVisitId;
        let next: 'grounds' | 'hall' | undefined;
        // Where the tour left the camera: the scene's end re-follows the
        // walker, and that follow snaps the scroll onto the walker at once.
        let left: { x: number; y: number } | null = null;
        try {
            next = await this.runStoryScene(
                script,
                [...GUILD_TOUR_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                async () => {
                    const ctx = this.guildTourContext(script);
                    await playDeskNews(ctx);
                    const skip = (await askGuildTour(ctx)) === 'skip';
                    if (skip) await playTourSkip(ctx);
                    else await playSquareTour(ctx);
                    left = { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY };
                    return skip ? ('hall' as const) : ('grounds' as const);
                },
            );
        } catch (error) {
            this.crashReports.reportRejection('hub/guild-tour')(error);
            next = 'hall';
        }
        if (!next || !alive()) return;
        // The camera stays where the tour left it rather than jumping back to
        // the walker under the fade (the scene's end re-followed the walker).
        holdCameraAt(this.cameras.main, left);
        if (this.player) this.player.inputLocked = true;
        if (next === 'hall') {
            // Straight down the stairs beside the desk, arriving at their foot.
            await this.goDownGuildStairs(guildTourHandOffData('hall', Scenes.HubWorld));
            return;
        }
        await this.fadeOut(500);
        if (!alive()) return;
        await this.transitionTo(Scenes.DistrictNorth, guildTourHandOffData('grounds', 'hub'));
    }

    /**
     * The tour's last leg (doc 87 §4), back from the Guild Grounds at the
     * north road's landing: the camera pans down to the guild's stairs (a cut
     * under reduced motion), Ampharos's word, and down them into the hall,
     * arriving at the stairs' foot with the tour. Told or not (no cast, a
     * failure, reported), the tour goes on into the hall, as long as this
     * visit is still the player's; nothing is recorded here.
     */
    private async continueGuildTour(): Promise<void> {
        const visitId = this.hubVisitId;
        const alive = () => this.scene.isActive() && visitId === this.hubVisitId;
        if (this.player) this.player.inputLocked = true;
        // Where the tour left the camera (on the stairs): the scene's end
        // re-follows the walker, and that follow snaps the scroll there.
        let left: { x: number; y: number } | null = null;
        try {
            const script = await this.buildStoryScript();
            if (script && alive()) {
                await this.runStoryScene(
                    script,
                    [...GUILD_TOUR_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    async () => {
                        await playStairsTour(this.guildTourContext(script));
                        left = { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY };
                    },
                );
            }
        } catch (error) {
            this.crashReports.reportRejection('hub/guild-tour-stairs')(error);
        }
        if (!alive()) return;
        holdCameraAt(this.cameras.main, left);
        await this.goDownGuildStairs(guildTourHandOffData('hall', Scenes.HubWorld));
    }

    /** What the tour needs from the square, inside `runStoryScene`. */
    private guildTourContext(script: StoryScript): GuildTourContext {
        return {
            scene: this,
            director: this.sceneDirector!,
            script,
            speciesName: species => this.storyState.speciesName(species),
            say: lines => this.sayStory(lines),
            reducedMotion: () => this.effectiveReducedMotion(),
            placeAt: key => this.stationAt(key),
            // The north road's mouth, where the walk to the Guild Grounds starts.
            onward: () => this.roadLanding('north'),
        };
    }

    /**
     * The mailbox: a signed-in player's `[E]` opens the Gifts list (#2662),
     * gated exactly as every interactable is; anyone else hears its line.
     */
    protected override interactWith(key: string): Promise<boolean> {
        if (key === SQUARE_SLEEPER_KEY && this.sleeper) {
            // Asleep: one "zzZ…" bubble, no dialogue, nothing remembered.
            if (this.dialogBusy || this.cutsceneActive || this.isUiCaptured()) return Promise.resolve(false);
            this.sleeper.answer();
            return Promise.resolve(true);
        }
        if (key === JIRACHI_SLEEPER.key && this.jirachiSleeper) {
            if (this.dialogBusy || this.cutsceneActive || this.isUiCaptured()) return Promise.resolve(false);
            this.jirachiSleeper.answer();
            return Promise.resolve(true);
        }
        if (key === LANTERN_WALL_KEY && (this.lanternWallArt || this.lanternWallScenery)) {
            if (this.dialogBusy || this.cutsceneActive || this.isUiCaptured()) return Promise.resolve(false);
            void this.openLanternWall();
            return Promise.resolve(true);
        }
        if (key !== SQUARE_MAILBOX_KEY || !this.gifts.signedIn()) return super.interactWith(key);
        if (this.dialogBusy || this.cutsceneActive || this.isUiCaptured()) return Promise.resolve(false);
        void this.openGifts({ mode: 'mailbox' });
        return Promise.resolve(true);
    }

    /**
     * The lantern wall's panel (doc 92 §2.4), holding the square's input
     * until it closes; the wall is drawn again after, with the lantern just
     * written and the day's sample the panel read.
     */
    private async openLanternWall(): Promise<void> {
        this.dialogBusy = true;
        try {
            const ref = this.dialogService.openDialog(LANTERN_DIALOG, { data: { mode: 'wall' } });
            await firstValueFrom(ref.closed, { defaultValue: null });
        } catch (error) {
            this.crashReports.reportRejection('hub/lantern-wall')(error);
        } finally {
            this.dialogBusy = false;
        }
        if (this.scene.isActive()) void this.refreshLanternWall();
    }

    /** The gifts dialog, holding the square's input until it closes. */
    private async openGifts(data: GiftsDialogData): Promise<void> {
        this.dialogBusy = true;
        try {
            const ref = openGiftsDialog(this.dialogService, data);
            await firstValueFrom(ref.closed);
        } finally {
            this.dialogBusy = false;
        }
    }

    private openSimpleDialog(
        component: Parameters<typeof this.dialogService.open>[0],
        data?: unknown,
    ): void {
        this.dialogBusy = true;
        const ref = this.dialogService.open(component, data === undefined ? undefined : { data });
        ref.closed.subscribe(() => (this.dialogBusy = false));
    }

    /** `openSimpleDialog`, resolving once the dialog closes (A3-7e's act card, held over the summit). */
    private async openDialogUntilClosed(
        component: Parameters<typeof this.dialogService.open>[0],
        data?: unknown,
    ): Promise<void> {
        this.dialogBusy = true;
        try {
            const ref = this.dialogService.open(component, data === undefined ? undefined : { data });
            await firstValueFrom(ref.closed, { defaultValue: undefined });
        } finally {
            this.dialogBusy = false;
        }
    }

    // ─── the daily cycle (doc 20 §8 / doc 21 §4) ───

    /**
     * The Pokémon visiting the square today.
     *
     * Who it is comes from `DailyCycleService`: api-time's answer when it can
     * be had, the identical pure function on the device clock when it cannot
     * (doc 21 §6 fallback 1). Either way every player on a given game day gets
     * the same visitor, which is the whole promise of the feature — and an
     * offline player is never told anything is wrong, because from where they
     * stand nothing is.
     *
     * Failures degrade one step at a time and never reach the player as an
     * error: no persona for the species (a contract ahead of this client)
     * means the square is simply empty today, which is doc 21 §6's third
     * fallback — content that is genuinely optional does not happen, silently.
     */
    private async createDailyVisitor(): Promise<void> {
        const visitId = this.hubVisitId;
        const day = await this.dailyCycle.resolve();
        // A previous visit's resolve can still be in flight when the next one
        // starts (a quick dungeon in and out beats the 4s day read), and two
        // tails both pushing would stage two visitors on one square.
        if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
        if (this.stations.some(station => station.key === 'visitor')) return;

        const persona = visitorPersona(day.visitor.species);
        if (!persona) {
            console.warn(
                `[Daily] no persona for ${day.visitor.species} — no visitor in the square today`,
            );
            return;
        }

        const name = this.storyState.speciesName(day.visitor.species);
        // Read straight off the map rather than through `stationPoints`: the
        // anchor pass ran before this row existed, so a "Stations" point named
        // 'visitor' would otherwise be the one anchor in town that silently
        // did nothing.
        const anchor = this.map.anchors.get('visitor') ?? this.layout.visitorPoint;
        const station: DistrictStationDef<SquareStationKey> = {
            key: 'visitor',
            anchor: 'visitor',
            x: anchor.x,
            y: anchor.y,
            // The visitor is named by SPECIES, which `speciesName` has
            // localised already and which has no `story.*` key of its own.
            label: name,
            npcId: String(day.visitor.dexNo).padStart(4, '0'),
            npcName: name,
            shiny: day.visitor.shiny,
            // They stand on the north rim of the crossroads medallion — open
            // ground everybody walks over on the way to everywhere else, and
            // therefore ground on which they were walked THROUGH. Pushing
            // into them trades places instead (see `DistrictStationDef`).
            swappable: true,
            // Ampharos is 77 px south on v5: neither zone reaches the other.
            promptReachPx: BALANCE.squarePromptReachPx.visitor,
        };
        this.stations.push(station);
        await this.createStation(station);
    }

    /**
     * Today's visitor, in their own voice: a greeting, one want and one
     * opinion (doc 20 §8 rule 2). Nothing here is a reward and nothing here
     * gates anything, so it is identical offline.
     */
    private async openVisitorStation(): Promise<void> {
        const day = this.dailyCycle.current() ?? this.dailyCycle.localDay();
        const persona = visitorPersona(day.visitor.species);
        if (!persona) return;
        const speaker = {
            dexNo: day.visitor.dexNo,
            name: this.storyState.speciesName(day.visitor.species),
            emotion: 'Normal',
            // A shiny visitor is drawn shiny; their face is the shiny one too.
            ...(day.visitor.shiny ? { variant: { shiny: true } } : {}),
        };
        const lines: StoryLine[] = VISITOR_LINE_SUFFIXES.map(suffix => ({
            text: this.storyText(`${persona.keyBase}.${suffix}`),
            speaker,
        }));
        // The shiny coat is a roughly-once-a-month flourish: SAY it as well
        // as render it, or a player who can't make out the palette never
        // learns that today's visitor was the rare one.
        if (day.visitor.shiny) {
            lines.unshift({ text: this.storyText('story.visitor.shiny') });
        }
        this.dialogBusy = true;
        try {
            await this.sayStory(lines);
        } finally {
            this.dialogBusy = false;
        }
    }

    /**
     * The square's animated scenery (doc 30 §3.2, A6): flower beds around the
     * stations, the gate's updraft, the assembly post.
     *
     * Each sheet is one atlas, fetched once per session and mounted wherever
     * the table asks for it. Every failure is silent by design — a prop that
     * does not load is a square with one less flower in it.
     *
     * The phase is the prop's INDEX in the table, so two beds of the same
     * flower are visibly out of step and every player sees the same square.
     * Under the reduced-motion opt-out every one of them holds frame 0.
     *
     * DEPTH is the row the prop's art stands on, not a flat band — see
     * `ambientPropDepth`, and `DistrictScene.updateWalkerDepth` for the other
     * half.
     */
    private async createAmbientProps(): Promise<void> {
        const visitId = this.hubVisitId;
        const reducedMotion = prefersReducedMotion();

        for (const [index, prop] of this.layout.ambientProps.entries()) {
            const ok = await ensureAnimatedProp(this, this.sheetLoader, prop.sheet);
            // The scene instance is reused across transitions: a load that
            // lands after the player has walked into a dungeon must not add
            // a sprite to the square they already left.
            if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
            if (!ok) continue;
            const handle = animatedPropHandle(this, this.sheetLoader, prop.sheet);
            if (!handle) continue;
            const sprite = this.add
                .sprite(prop.x, prop.y, handle.texture, handle.stillFrame)
                .setAlpha(prop.alpha ?? 1);
            // The feet, not the anchor: these mount at origin (0.5, 0.5), so
            // a 32px bed's art ends half its height below the table's `y`.
            sprite.setDepth(prop.depth ?? ambientPropDepth(sprite.y + sprite.displayHeight / 2));
            playAnimatedProp(sprite, handle, { phase: index, reducedMotion });
            // Lit as an actor, like the Guild Grounds' beds from the very same
            // sheets (`mountMapDecorations`). As a surface each bed took the
            // painting's dusk grade, which turns its greens teal and its petals
            // grey, so the square's flowers looked worse than the north's at
            // night (owner, 2026-10-13).
            this.registerLightingArt({ sprite, kind: 'actor' });
        }
    }

    // ─── the townsfolk (#1887, square-pois.ts) ───

    /**
     * Stand the square's neighbours beside the roads, and make each one
     * talkable once they are there.
     *
     * One Idle group apiece, like a keeper (they stand; nobody walks them),
     * y-sorted by their feet like everything else with feet (W8), and no
     * collider: each stands on a verge the walker cannot reach, so there is
     * nothing to bump into or trade places with. Registered as an
     * interactable only once the sprite is up — a prompt naming somebody who
     * is not drawn would be a prompt over empty grass.
     *
     * Silent on failure, the way the Guild Grounds' townsfolk are: one absent
     * neighbour is a quieter square, never an error.
     */
    private async createTownsfolk(): Promise<void> {
        const visitId = this.hubVisitId;
        this.watchTownsfolkLines();
        // What they say and how they look follow the story (square-pois.ts):
        // the same condition snapshot the ambient chatter is judged on.
        const conditions = await this.chatterService.conditions();
        if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
        const rows = this.layout.townsfolk(this.townsfolkRows);
        this.townsfolkExpected = rows.filter(row => townsfolkPresent(row, conditions)).map(row => row.id);
        for (const row of rows) {
            if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
            // Nobody to stand up until the story brings them.
            if (!townsfolkPresent(row, conditions)) continue;
            await this.createTownsfolkOne(row, townsfolkLineSet(row, conditions), visitId);
        }
    }

    private async createTownsfolkOne(
        row: SquareTownsfolk,
        set: TownsfolkLineSet | null,
        visitId: number,
    ): Promise<void> {
        try {
            const look = townsfolkLook(row, set);
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                townsfolkSpriteId(look),
                look.species,
                { animations: HUB_STATION_ANIMATIONS, ...look.variant },
            );
            // The instance is reused across transitions: a load that lands
            // after the player left must not stand somebody in this visit.
            if (!manager || !this.scene.isActive() || visitId !== this.hubVisitId) return;
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites(row.x, row.y);
            driver.ensureAnimations();
            driver.setIdle(row.facing);
            sortMonByFeet(sprites.sprite, sprites.shadow);
            // Arriving mid-cutscene, they wait in the wings with the others.
            if (this.cutsceneActive) {
                sprites.sprite.setVisible(false);
                sprites.shadow.setVisible(false);
            }
            this.townsfolkLooks.set(row.id, look);
            this.addInteractable(townsfolkInteractable(row, set), { ...sprites, driver, facing: row.facing });
        } catch {
            /* one absent neighbour is a quieter square, never an error */
        }
    }

    /**
     * Re-pick what each townsfolk standing here says, from a fresh read of
     * the story, rank and party: run when a beat or a choice is written and
     * when a dialog closes. Only the LINES move mid-visit — a set that would
     * change who stands there, or that nobody's set holds any more, waits
     * for the next visit, so a line never comes out of the wrong body.
     */
    private async refreshTownsfolkLines(): Promise<void> {
        const visitId = this.hubVisitId;
        const conditions = await this.chatterService.conditions();
        if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
        for (const row of this.layout.townsfolk(this.townsfolkRows)) {
            const mounted = this.townsfolkLooks.get(row.id);
            if (!mounted || row.response.kind !== 'talk') continue;
            const set = townsfolkLineSet(row, conditions);
            if (!set || !sameTownsfolkLook(mounted, townsfolkLook(row, set))) continue;
            const def = townsfolkInteractable(row, set);
            const body = this.interactables.bodyOf(def.key);
            if (body) this.addInteractable(def, body);
        }
    }

    /**
     * Re-pick on every story write. A story scene in the square records its
     * choice only AFTER it has ended (`playAwakening`'s `setChoice`), so the
     * cutscene's own end is too early to read; the story's revision is not.
     */
    private watchTownsfolkLines(): void {
        let seen = this.storyState.revision();
        const onUpdate = () => {
            const revision = this.storyState.revision();
            if (revision === seen) return;
            seen = revision;
            void this.refreshTownsfolkLines();
        };
        this.onFrame('update', onUpdate);
    }

    /** A dialog can change the rank or the party a line set asks about. */
    protected override onUiClosed(): void {
        super.onUiClosed();
        void this.refreshTownsfolkLines();
        void this.refreshGuildWaiting().catch(this.crashReports.reportRejection('hub/guild-waiting'));
    }

    /**
     * The induction (A1-4) waits at the desk: the team has seen Team Alakazam
     * walk through (A1-3) and has not yet been inducted. The one scene in town
     * that every later feature hangs off, and it only starts when the player
     * talks to Ampharos, so his desk wears the walk-up `!` until then (owner
     * 2026-12-02, the walk-up rule; `DistrictScene.promptMarkerKeys`).
     */
    private guildWaiting = false;

    private async refreshGuildWaiting(): Promise<void> {
        const visitId = this.hubVisitId;
        const [sighted, inducted] = await Promise.all([
            this.storyState.hasBeat('act1.alakazam-sighting'),
            this.storyState.hasBeat(GUILD_TOUR_BEAT),
        ]);
        if (visitId !== this.hubVisitId) return;
        this.guildWaiting = sighted && !inducted;
    }

    protected override promptMarkerKeys(): readonly string[] {
        return this.guildWaiting ? [GUILD_DESK_STATION] : [];
    }

    /**
     * A story scene stages its own cast, so the townsfolk step out with the
     * tables' sitters and come back with them — a charter scene on the
     * crossroads does not need Jigglypuff singing through it.
     */
    protected override setStationSittersVisible(visible: boolean): void {
        super.setStationSittersVisible(visible);
        this.sleeper?.setVisible(visible);
        this.jirachiSleeper?.setVisible(visible);
        this.chalkStar?.setVisible(visible);
        for (const [, body] of this.interactables.bodies()) {
            body.sprite.setVisible(visible);
            body.shadow.setVisible(visible);
        }
    }

    // ─── the river (W6) ───

    /**
     * The square's river, moving.
     *
     * "It would be nice if we could animate the water in the main hub world
     * section (to the left of the kecleon shop and runs down the map)" —
     * owner, 2026-09-15. The square is one painted image with no animation
     * strip anywhere for it, so the river is DERIVED from the painting:
     * `SQUARE_RIVER` identifies the water palette; the painted glints
     * shimmer in place over the same shoreline, and
     * `district-painted-water.ts` does the rest, on the seam H3 built for the
     * Landing's sea.
     *
     * Not awaited, like the ambient props next door and for the same reason:
     * the square is scenery-complete without it — the painting already shows
     * the river standing still — so holding the fade-in on one fetch would
     * trade a visible delay for a ripple.
     */
    private async createRiver(): Promise<void> {
        // v4's water is its contract's own animation (`createSquareV4Extras`).
        if (!this.layout.paintedRiver) return;
        const visitId = this.hubVisitId;
        // Keyed by the map's cache key, not the scene's: the shimmer strip is
        // cached per game, and another square's must never be 5327.png's.
        const waterKey = districtCacheKey(this.descriptor);
        const mounted = await mountPaintedWater(
            this,
            this.assetService,
            waterKey,
            this.layout.river,
            {
                fps: BALANCE.districtWaterShimmerFps,
                reducedMotion: prefersReducedMotion(),
                depth: DISTRICT_DEPTHS.animLayer,
            },
        );
        if (!mounted) return;
        // The scene instance is reused across transitions: water that lands
        // after the player walked out belongs to a square that is gone.
        if (!this.scene.isActive() || visitId !== this.hubVisitId) {
            mounted.destroy();
            return;
        }
        this.river = mounted;
        if ('play' in mounted.sprite) this.registerLightingArt({ sprite: mounted.sprite, kind: 'surface' });
        // Explicit bridge art only; never include sign text or overhead UI.
        for (const [index] of this.layout.river.above.entries()) {
            const bridge = this.children.getByName(`${waterKey}:water-above-${index}`) as Phaser.GameObjects.Image | null;
            if (bridge) this.registerLightingArt({ sprite: bridge, kind: 'surface' });
        }
    }

    // ─── v4's lamps, ambient animation and sleeper (owner 2026-10-22) ───

    /**
     * What the reveal waits for on v4 and v5 (`outdoorLightingReady`): the
     * lamps (`LampLightLayer`, lit by the town's dusk) and, on v5, the night
     * (windows and the light map, `SquareV5Night`) and the plants, each
     * settled at the hour it is (a lamp already burning when we arrive is
     * burning on the first frame, `LampSchedule`). Their sheets are the
     * atlas the painting came in with, so this is a few constructors, not a
     * fetch; without the atlas a window or plant sheet is fetched here, and
     * a sheet that fails is one fewer sprite, never a held reveal.
     */
    private async stageSquareNight(): Promise<void> {
        const v4 = this.layout.v4;
        if (!v4) return;
        const visitId = this.hubVisitId;
        const current = () => this.scene.isActive() && visitId === this.hubVisitId;
        const reducedMotion = () => this.effectiveReducedMotion();
        const v5 = this.layout.v5;
        const lanterns = this.v5Lanterns.map(hung => hung.lantern);
        this.lampLights = new LampLightLayer(this, {
            // The contract's lamps, then the station lanterns (`SquareV5Night`
            // reads their levels in that order).
            lamps: [...v4.contract.lamps, ...lanternLampDefs(lanterns)],
            // A lantern's glow: under the above band (v4's crowns), over every walker.
            depths: { pool: DISTRICT_LIGHTING_DEPTHS.groundLight, head: DISTRICT_DEPTHS.above - 0.25 },
            duskMix: () => this.outdoorLightingFrame().duskMix,
            reducedMotion,
            // v5's light map lights the ground under a lamp (and whoever
            // stands on it); only the lantern's own glow is drawn, as smooth
            // as the map's pools (no rings round the lamps, owner 2026-10-24).
            pool: !v5,
            smooth: Boolean(v5),
            // A flame shows in any twilight, at full by night (`nightGlowPresence`).
            ...(v5 ? { presence: () => nightGlowPresence(this.outdoorLightingFrame().duskMix) } : {}),
            // The guild stairs' lanterns stay dark until the guild's books open (doc 87 §3.3).
            held: id => guildStairsLampHeld(id, this.guildStairsLit),
        });
        if (v5) await this.createSquareV5Extras(current, reducedMotion);
    }

    /**
     * The reveal waits for the square's night as well as the town's light
     * (`stageSquareNight`), and for its weather (`squareWeatherForReveal`).
     */
    protected override async outdoorLightingReady(): Promise<void> {
        await Promise.all([
            super.outdoorLightingReady(),
            this.squareStaging?.catch(() => undefined),
            this.squareWeatherForReveal(),
        ]);
    }

    /**
     * Hold the fade-in on this visit's weather, up to
     * `BALANCE.squareWeatherReadyCapMs`. Past the cap the square fades in
     * without it and the stall is reported; the read still lands, and its
     * weather crossfades in then (`squareWeatherRevealed`).
     */
    private async squareWeatherForReveal(): Promise<void> {
        const visit = this.hubVisitId;
        const cap = BALANCE.squareWeatherReadyCapMs;
        const gate = await squareWeatherReadyGate(this.squareWeatherStaging ?? Promise.resolve(), cap);
        if (visit !== this.hubVisitId) return;
        this.squareWeatherRevealed = true;
        const look = this.squareWeatherLook?.look;
        this.squareWeatherEntry = {
            visit,
            weather: look?.weather ?? null,
            gate,
            readyAt: performance.now(),
            rain: look?.rain ? { drops: look.rain.drops.length, splashes: look.rain.splashes.length } : null,
        };
        if (gate === 'timed-out') {
            this.crashReports.reportRejection('hub/square-weather-ready')(
                new Error(`square weather not ready in ${cap}ms; the square faded in without it`),
            );
        }
    }

    /** The last square entry's weather at its reveal, and when the reveal began (`__pmdTestApi.squareWeatherEntry`). */
    squareWeatherEntryReport(): (SquareWeatherEntry & { revealAt: number | null }) | null {
        const entry = this.squareWeatherEntry;
        if (!entry || entry.visit !== this.hubVisitId) return null;
        return { ...entry, revealAt: this.revealStartedAt() };
    }

    /**
     * What v4's contract stands up over its painting after the reveal: the
     * ambient animations (`AmbientAnimLayer`: water, flowers, bushes a walker
     * rustles, trees) and the sleeper under its tree (`SquareSleeper`).
     * Nothing on any other square. Each is silent on failure: a missing sheet
     * is a still bush.
     */
    private async createSquareV4Extras(): Promise<void> {
        const v4 = this.layout.v4;
        if (!v4) return;
        const visitId = this.hubVisitId;
        const current = () => this.scene.isActive() && visitId === this.hubVisitId;
        const reducedMotion = () => this.effectiveReducedMotion();
        if (!current()) return;
        const anims = await AmbientAnimLayer.mount(this, {
            anims: v4.contract.anims,
            depths: { ground: DISTRICT_DEPTHS.animLayer, above: DISTRICT_DEPTHS.above + 0.1 },
            url: path => v4.url(path),
            keyPrefix: SQUARE_V4_CACHE_KEY,
            reducedMotion,
            bodies: () => this.rustleBodies(),
            registerLighting: sprite => void this.registerLightingArt({ sprite, kind: 'surface' }),
            current,
        });
        if (!current()) {
            anims?.destroy();
            return;
        }
        this.ambientAnims = anims ?? undefined;
        const sleeperDef = v4.contract.sleeper;
        if (!sleeperDef) return;
        const sleeper = await SquareSleeper.mount(this, sleeperDef, {
            load: (spriteId, species, animations) =>
                this.pokemonLoader.loadPokemon(this, spriteId, species, { animations }),
            current,
            reducedMotion,
            zoom: () => this.cameras.main?.zoom ?? HUB_DESCRIPTOR.zoom,
            translate: key => String(this.trans.instant(key)),
            // Over v5's light map, with the world's other text: unlit.
            ...(this.layout.v5 ? { letterDepth: DISTRICT_DEPTHS.stationLabel - 1 } : {}),
        });
        if (!sleeper) return;
        if (!current()) {
            sleeper.destroy();
            return;
        }
        this.sleeper = sleeper;
        if (this.cutsceneActive) sleeper.setVisible(false);
        this.addInteractable(sleeper.interactable());
    }

    // ─── v5's objects, plants, windows and light map (owner 2026-10-23) ───

    /**
     * v5's objects, each a sprite y-sorted by its foot row
     * (`v5ObjectDepth`): the houses, the storage, the trees. Synchronous, at
     * create: their sheets came in with the painting (`loadV5Objects`).
     * Lit as surfaces, like the painting they were cut from, so their
     * evening palette is the painting's.
     */
    private createSquareV5Objects(): void {
        const v5 = this.layout.v5;
        if (!v5) return;
        for (const object of v5.contract.objects) {
            const own = `${SQUARE_V5_CACHE_KEY}:object:${object.id}`;
            const from = this.v5Sheet(object.sheet) ?? (this.textures.exists(own) ? { key: own } : null);
            if (!from) continue;
            const image = this.add
                .image(Math.round(object.x), Math.round(object.y), from.key, from.frame)
                .setOrigin(0, 0)
                .setDepth(v5ObjectDepth(object))
                .setName(`object:${object.id}`);
            this.registerLightingArt({ sprite: image, kind: 'surface' });
            this.v5Objects.push(image);
        }
        this.hangSquareV5Lanterns();
    }

    /**
     * The station lanterns (`square-v5-station-lights.ts`, owner playtest
     * 2026-11-22): the square's own lantern, cut from the lamp sheet that
     * came in with the objects, hung on the Kecleon stall, the counter
     * houses' doors, Sudowoodo's awning and the bulletin board. Each cut is
     * a frame added to whatever texture holds the sheet (the atlas, or the
     * sheet on its own), so a lantern is one more batched sprite. No sheet,
     * no hung lanterns: their light goes with them. A painted lantern (the
     * dome's) is the art's own and is only lit.
     */
    private hangSquareV5Lanterns(): void {
        const v5 = this.layout.v5;
        if (!v5) return;
        const lamp = v5.contract.objects.find(object => object.sheet === SQUARE_V5_LANTERN_SHEET);
        const own = lamp ? `${SQUARE_V5_CACHE_KEY}:object:${lamp.id}` : '';
        const from = this.v5Sheet(SQUARE_V5_LANTERN_SHEET) ?? (lamp && this.textures.exists(own) ? { key: own } : null);
        const texture = from ? this.textures.get(from.key) : undefined;
        const sheet = from ? texture?.get(from.frame) : undefined;
        for (const lantern of v5Lanterns(v5.contract)) {
            if (lantern.cut === 'painted') {
                this.v5Lanterns.push({ lantern });
                continue;
            }
            if (!from || !texture || !sheet) continue;
            const cut = SQUARE_V5_LANTERN_CUTS[lantern.cut];
            const name = `${String(sheet.name)}#lantern-${lantern.cut}`;
            if (!texture.has(name)) texture.add(name, sheet.sourceIndex, sheet.cutX + cut.x, sheet.cutY + cut.y, cut.w, cut.h);
            const image = this.add
                .image(Math.round(lantern.x), Math.round(lantern.y), from.key, name)
                .setOrigin(0, 0)
                .setFlipX(lantern.flip)
                .setDepth(v5LanternDepth(lantern))
                .setName(`lantern:${lantern.id}`);
            this.registerLightingArt({ sprite: image, kind: 'surface' });
            this.v5Lanterns.push({ lantern, image });
        }
    }

    /** The plants that sway one by one, and the night: windows and the light map. */
    private async createSquareV5Extras(current: () => boolean, reducedMotion: () => boolean): Promise<void> {
        const v5 = this.layout.v5;
        if (!v5) return;
        const sizes = new Map(
            this.v5Objects.map(image => [image.name.replace(/^object:/, ''), { width: image.width, height: image.height }]),
        );
        const night = await SquareV5Night.mount(this, {
            contract: v5.contract,
            url: path => v5.url(path),
            source: sheet => this.v5Sheet(sheet),
            keyPrefix: SQUARE_V5_CACHE_KEY,
            objectSizes: sizes,
            lampLevels: () => this.lampLights?.levels() ?? [],
            lampReaches: () => this.lampLights?.reaches() ?? [],
            lanterns: this.v5Lanterns.map(hung => hung.lantern),
            spills: v5Spills(v5.contract, this.v5Lanterns.map(hung => hung.lantern)),
            guildGlow: () => this.guildLight?.light() ?? null,
            sceneLights: () => this.lanternWallScenery?.lights() ?? [],
            frame: () => this.outdoorLightingFrame(),
            reducedMotion,
            current,
        });
        if (!current()) {
            night?.destroy();
            return;
        }
        this.v5Night = night ?? undefined;
        const plants = await PlantSwayLayer.mount(this, {
            plants: v5.contract.plants,
            url: path => v5.url(path),
            source: sheet => this.v5Sheet(sheet),
            keyPrefix: SQUARE_V5_CACHE_KEY,
            // By the plant's base, as everything with feet sorts.
            depthFor: plant => v5PlantDepth(plant),
            reducedMotion,
            bodies: () => this.rustleBodies(),
            // Graded as actors, like the shipped square's flower beds.
            registerLighting: sprite => void this.registerLightingArt({ sprite, kind: 'actor' }),
            current,
        });
        if (!current()) {
            plants?.destroy();
            return;
        }
        this.plants = plants ?? undefined;
    }

    /** The distinct texture keys v5's sprites draw from, by kind (`squareV5Report`). */
    private v5TextureReport(): { objects: string[]; windows: string[]; plants: string[] } {
        const keys = { objects: new Set<string>(), windows: new Set<string>(), plants: new Set<string>() };
        for (const child of this.children.list) {
            const texture = (child as Partial<Phaser.GameObjects.Image>).texture?.key;
            if (!texture) continue;
            if (child.name.startsWith('object:')) keys.objects.add(texture);
            else if (child.name.startsWith('window:')) keys.windows.add(texture);
            else if (child.name.startsWith('plant:')) keys.plants.add(texture);
        }
        return { objects: [...keys.objects].sort(), windows: [...keys.windows].sort(), plants: [...keys.plants].sort() };
    }

    /** `__pmdTestApi.squareV5`: what v5 stood up this visit; null on any other square. */
    squareV5Report(): {
        layout: string;
        objects: { id: string; x: number; y: number; width: number; height: number; depth: number }[];
        night: SquareV5NightReport | null;
        plants: PlantSwayReport | null;
        /** The atlas png this visit drew from, or null when every sheet loaded on its own. */
        atlas: string | null;
        /** Which textures the objects, windows and plants draw from: with the atlas, the atlas and the plants' one bake. */
        textures: { objects: string[]; windows: string[]; plants: string[] };
        townsfolk: { id: string; x: number; y: number; depth: number; shiny: boolean }[];
        stations: { key: string; depth: number | null }[];
        leader: { x: number; y: number; depth: number; light: Rgb | null } | null;
        duskMix: number;
        tint: number;
    } | null {
        const v5 = this.layout.v5;
        if (!v5) return null;
        const leader = this.player?.sprite;
        const townsfolk = this.townsfolkReport().standing;
        return {
            layout: this.layout.id,
            objects: this.v5Objects.map(image => ({
                id: image.name.replace(/^object:/, ''), x: image.x, y: image.y, width: image.width, height: image.height, depth: image.depth,
            })),
            night: this.v5Night?.report() ?? null,
            plants: this.plants?.report() ?? null,
            atlas: v5.atlas && this.textures.exists(squareV5AtlasKey(v5.atlas)) ? v5.atlas.image : null,
            textures: this.v5TextureReport(),
            townsfolk,
            stations: this.stations.map(station => {
                const npc = this.stationNpcs.get(station.key);
                return { key: station.key, depth: npc?.sprite.depth ?? null };
            }),
            leader: leader
                ? { x: leader.x, y: leader.y, depth: leader.depth, light: this.v5Night?.sample(leader.x, leader.y + WALKER_FEET_DY / 2) ?? null }
                : null,
            duskMix: this.outdoorLightingFrame().duskMix,
            tint: this.outdoorLightingFrame().tint,
        };
    }

    /**
     * `__pmdTestApi.squareTownsfolk`, on any square: who the story stands up
     * this visit (`expected`, by id) and who is standing (with where, their
     * depth and their coat). Equal once every sprite has loaded.
     */
    townsfolkReport(): {
        layout: string;
        expected: string[];
        standing: { id: string; x: number; y: number; depth: number; shiny: boolean }[];
    } {
        const standing = this.layout.townsfolk(this.townsfolkRows).flatMap(row => {
            const look = this.townsfolkLooks.get(row.id);
            const body = this.interactables.bodyOf(interactableKey('npc', HUB_DESCRIPTOR.key, row.id)) as
                | { sprite?: { depth: number } }
                | undefined;
            return look ? [{ id: row.id, x: row.x, y: row.y, depth: body?.sprite?.depth ?? NaN, shiny: look.variant.shiny === true }] : [];
        });
        return { layout: this.layout.id, expected: [...this.townsfolkExpected], standing };
    }

    /** Everybody whose feet can rustle a bush: the leader and every ghost. */
    private rustleBodies(): RustleBody[] {
        const bodies: RustleBody[] = [];
        const leader = this.player?.sprite;
        const feet = leader?.body as Phaser.Physics.Arcade.Body | null | undefined;
        if (leader?.visible && feet) {
            // The feet box: a bush is a collider, so the box is what touches it.
            bodies.push({ id: 'leader', x: feet.center.x, y: feet.center.y, halfW: feet.halfWidth, halfH: feet.halfHeight });
        } else if (leader?.visible) {
            bodies.push({ id: 'leader', x: leader.x, y: leader.y });
        }
        // A ghost has no body here; it gets the leader's feet box, offset the
        // same from its sprite (every walker's box sits the same way on y).
        const dy = leader && feet ? feet.center.y - leader.y : 0;
        const halfW = feet?.halfWidth ?? 0;
        const halfH = feet?.halfHeight ?? 0;
        for (const [id, ghost] of this.hubGhosts) {
            if (ghost.sprite.visible) bodies.push({ id, x: ghost.sprite.x, y: ghost.sprite.y + dy, halfW, halfH });
        }
        return bodies;
    }

    /** `__pmdTestApi.squareV4`: what v4 stood up this visit; null on any other square. */
    squareV4Report(): {
        layout: string;
        lamps: LampLightReport | null;
        anims: AmbientAnimReport | null;
        sleeper: SquareSleeperReport | null;
        gateTrigger: { x: number; y: number; w: number; h: number } | null;
        duskMix: number;
    } | null {
        if (!this.layout.v4) return null;
        return {
            layout: this.layout.id,
            lamps: this.lampLights?.report() ?? null,
            anims: this.ambientAnims?.report() ?? null,
            sleeper: this.sleeper?.report() ?? null,
            gateTrigger: this.layout.gateTrigger ?? null,
            duskMix: this.outdoorLightingFrame().duskMix,
        };
    }

    // ─── the roads out (doc 22 §2 T2a, doc 32 §4) ───

    /**
     * The three roads out of the square.
     *
     * The trigger rects, the walk-INTO intent, the portal column and the fade
     * handoff are `DistrictScene`'s, the same as on every other map. What is
     * stood up here is what only the square has: a road that can be SHUT,
     * which answers with a keeper's line and a gray sign, and the wayfinding
     * signposts that name what is down each one.
     */
    private async createRoads(): Promise<void> {
        for (const road of this.layout.roads) {
            let remembered = !road.beat;
            if (road.beat) {
                try {
                    remembered = await this.storyState.hasBeat(road.beat);
                } catch {
                    remembered = false; // unreadable save → keep the road shut
                }
            }
            this.roads.set(road.name, {
                road,
                rect: this.exitRects.get(road.name) ?? road.exit.rect,
                remembered,
                closedShown: false,
            });
        }
        if (!this.scene.isActive()) return;

        for (const state of this.roads.values()) {
            // Gray = the town's memory of the place has faded (doc 22 §2).
            // Only for a road the painting has no signpost of its own on.
            if (!state.remembered && state.road.forgottenSignOffsetX !== undefined) {
                state.sign = this.add
                    .image(
                        state.rect.x + state.road.forgottenSignOffsetX,
                        state.rect.y + state.rect.h / 2,
                        'Sign.None',
                    )
                    .setDisplaySize(16, 16)
                    .setTint(0x8a8a8a)
                    .setDepth(DISTRICT_DEPTHS.prop);
                // A surface for the reason `decorateStation`'s sign is; the
                // grey above is kept as its base tint under the grade.
                this.registerLightingArt({ sprite: state.sign, kind: 'surface' });
            }
            if (state.road.signpost) this.createRoadSignpost(state.road.signpost);
        }

        // Re-arm a closed line once the player walks away from the mouth
        this.onFrame('update', () => {
            const sprite = this.player?.sprite;
            if (!sprite || this.dialogService.hasOpenDialogs()) return;
            for (const state of this.roads.values()) {
                if (!state.closedShown) continue;
                const cx = state.rect.x + state.rect.w / 2;
                const cy = state.rect.y + state.rect.h / 2;
                if (Math.hypot(sprite.x - cx, sprite.y - cy) > this.layout.roadRearmDistance) {
                    state.closedShown = false;
                }
            }
            // …and the dark stairs' line, once the player walks off the hole.
            const stairs = this.guildStairsDarkShown ? this.stationAt(GUILD_STAIRS_STATION) : null;
            if (stairs && Math.hypot(sprite.x - stairs.x, sprite.y - stairs.y) > this.layout.roadRearmDistance) {
                this.guildStairsDarkShown = false;
            }
        });
    }

    // ─── the gate: walk into it (v3 owner 2026-10-21, kept by v4 and v5) ───

    /**
     * On a square with a `gateTrigger` (v5) the Dungeon Gate has no walk-up
     * prompt: the east road's mouth IS the gate, so walking into it opens
     * the dialog. Once per step in — `gateArmed` drops when it fires and only
     * comes back once the walker has left the strip, so closing the dialog
     * while still standing in it does not reopen it, and nor does standing
     * there through a cutscene or another dialog. An entry that lands the
     * walker inside the strip starts disarmed for the same reason.
     */
    private watchGateTrigger(): void {
        const rect = this.layout.gateTrigger;
        if (!rect) return;
        const inside = (): boolean => {
            const body = this.player?.sprite?.body as Phaser.Physics.Arcade.Body | null | undefined;
            return !!body && gateTriggerHolds(rect, body);
        };
        this.gateArmed = !inside();
        this.onFrame('update', () => {
            if (!inside()) {
                this.gateArmed = true;
                return;
            }
            if (!this.gateArmed) return;
            this.gateArmed = false;
            if (this.gateTouchBlocked()) return;
            void this.openStation('gate');
        });
    }

    /** Is something else holding the screen, so a touch must not open the gate? */
    private gateTouchBlocked(): boolean {
        return this.dialogBusy || this.cutsceneActive || this.isUiCaptured() || this.hubMenu.open()
            || this.dialogService.hasOpenDialogs();
    }

    /** `__pmdTestApi`: whether the gate's touch would fire on the next step in. */
    gateTriggerArmed(): boolean | null {
        return this.layout.gateTrigger ? this.gateArmed : null;
    }

    /**
     * The gate opens on touch where it has a trigger, so its station offers
     * no prompt there: its touch strip is a way out instead
     * (`moreExitSigns`), named "Set Out Exploring →".
     */
    protected override promptTargets(): DistrictPromptTarget[] {
        const targets = super.promptTargets();
        return this.layout.gateTrigger ? targets.filter(target => target.key !== 'gate') : targets;
    }

    /**
     * The gate's touch strip, drawn and prompted like the square's roads
     * (owner playtest 2026-11-22, `square-gate-sign.ts`), on a square that
     * has one.
     */
    /**
     * The guild's stairs are a station with its own prompt ("The Lampkeepers'
     * Guild"), not a road: walking down into them is a way out, but no road
     * sign, chevron or second prompt is drawn on the steps.
     */
    protected override exitSignShown(name: string): boolean {
        return name !== GUILD_STAIRS_EXIT;
    }

    protected override moreExitSigns(): ExitSign[] {
        const sign = squareGateSign(this.layout.gateTrigger, { width: this.map.widthPx, height: this.map.heightPx });
        return sign ? [sign] : [];
    }

    /** "Set Out Exploring →" for the gate; a road's own words for a road. */
    protected override exitPromptLabel(sign: ExitSign): string {
        if (sign.name !== SQUARE_GATE_SIGN) return super.exitPromptLabel(sign);
        return this.storyText(SQUARE_GATE_PROMPT_KEY, { arrow: EXIT_ARROWS[sign.dir] });
    }

    protected override exitAnnouncement(sign: ExitSign): string {
        if (sign.name !== SQUARE_GATE_SIGN) return super.exitAnnouncement(sign);
        return this.storyText(SQUARE_GATE_ANNOUNCE_KEY, { direction: this.storyText(exitDirectionKey(sign.dir)) });
    }

    /** `[E]` / pad X (or a click walk's arrival) at the gate's strip opens the gate, as stepping in does. */
    protected override useWalkUp(key: string): void {
        if (exitNameOfPromptKey(key) === SQUARE_GATE_SIGN && this.layout.gateTrigger) {
            if (this.dialogBusy || this.cutsceneActive || this.isUiCaptured()) return;
            void this.openStation('gate');
            return;
        }
        super.useWalkUp(key);
    }

    /**
     * A shut road refuses, in the keeper's voice, once per approach.
     *
     * Deliberately the `canDepart` veto and not a second overlap handler: the
     * base class already runs this the moment the player touches the rect and
     * BEFORE it asks whether they are walking, which is the behaviour the
     * west road has always had — standing in a shut road's mouth is what
     * gets you told why it is shut.
     */
    protected override canDepart(name: string): boolean {
        if (this.hubMenu.open()) return false;
        // Down the guild's stairs (doc 87 §3.2), where the square draws them:
        // open once they are lit; dark, the hole says so once per approach.
        if (name === GUILD_STAIRS_EXIT) {
            if (this.guildStairsLit) return true;
            if (!this.guildStairsDarkShown) {
                this.guildStairsDarkShown = true;
                void this.sayStory([this.storyText(GUILD_STAIRS_DARK_LINE)]);
            }
            return false;
        }
        const state = this.roads.get(name);
        if (!state) return false;
        if (state.remembered) return true;
        if (!state.closedShown && state.road.closedLineKey) {
            state.closedShown = true;
            void this.sayStory([this.storyText(state.road.closedLineKey)]);
        }
        return false;
    }

    /**
     * The scene class per destination. A `Scenes` key alone is not enough
     * here — unlike every road HOME, the square's roads lead to scenes that
     * may never have been built, and `transitionTo` is what constructs one
     * through the injector (`BaseScene`).
     */
    protected override departTo(exit: DistrictExit): Promise<void> {
        switch (exit.to) {
            // Down the guild's stairs: the hall is its own chunk.
            case Scenes.GuildHall:
                return this.transitionToLazy(Scenes.GuildHall, { from: exit.spawnOnArrival });
            case Scenes.Plot:
                return this.transitionTo(Scenes.Plot, { from: exit.spawnOnArrival });
            case Scenes.DistrictSouth:
                return this.transitionTo(Scenes.DistrictSouth, {
                    from: exit.spawnOnArrival,
                });
            default:
                return this.transitionTo(Scenes.DistrictNorth, {
                    from: exit.spawnOnArrival,
                });
        }
    }

    /**
     * Take a road without walking it (`__pmdTestApi.openPlot` /
     * `openRoad`, doc 11).
     *
     * The plot and the districts are the scenes an e2e cannot otherwise
     * reach: getting there means holding a direction against an exit zone for
     * as long as the fade takes, on a canvas, at whatever frame rate the
     * runner manages. This is the same transition the exit fires —
     * `openHubStation`'s sibling.
     *
     * Off the static table, NOT off `this.roads`. A probe can call this the
     * moment `currentScene()` flips, and the scene key flips in `init()` — a
     * frame before `create()` has read the map and built the per-visit road
     * state. The road's DESTINATION does not depend on either, so this must
     * not either.
     */
    openDebugRoad(name: string): void {
        const road = SQUARE_ROADS.find(candidate => candidate.name === name);
        if (road) void this.departTo(road.exit);
    }

    /** Back-compat alias for the west road's own probe hook (doc 11). */
    openDebugPlot(): void {
        this.openDebugRoad('plot');
    }

    /**
     * Launch a run without the Dungeon Gate dialog (`__pmdTestApi.enterDungeon`).
     *
     * Twenty-three specs used to reach a floor by pressing Enter in a
     * thirty-second retry loop until the gate answered, clicking a row, and
     * clicking "Enter!" — three DOM round trips whose only purpose was to
     * arrive somewhere. This is the SAME `launchRun` the row's click calls, so
     * the SOS refusal, the parked-expedition resume, the claimed-rescue seed
     * and the party broadcast all still happen; only the dialog is skipped.
     * `dungeon-run.spec.ts` is the spec that is about that dialog and still
     * clicks every part of it.
     *
     * A seed goes through `__pmdTestApi.pinNextRunSeed` BEFORE this call, not
     * through a parameter here: `launchRun` starts the run itself, so a seed
     * set on `DungeonRunService` beforehand would be overwritten a moment
     * later (`DungeonRunService.pinNextRunSeed`).
     *
     * False for an unknown dungeon id — a probe must not sit through a 90s
     * scene wait to learn it typo'd one.
     */
    async openDebugRun(dungeonId: string): Promise<boolean> {
        const def = getDungeonById(dungeonId);
        if (!def) return false;
        await this.launchRun(def);
        return true;
    }

    /**
     * The wayfinding sign at a road (doc 32 §4): what is down there, and —
     * in WORDS, never by colour — which of it is still shut.
     *
     * The square's painting already draws a signpost beside the north road,
     * so this hangs the text on it rather than standing a second prop in the
     * grass. The locked line reads the SAME gate the station does, so it can
     * never claim a door is shut that opens.
     *
     * Unlike a counter's name, this does NOT wait for the player to walk up:
     * a sign you have to reach to read has already failed at the one thing a
     * sign is for.
     */
    private createRoadSignpost(sign: RoadSignpost): void {
        const face = sign.face ?? DARK_BOARD_FACE;
        const outline = face.stroke ? { stroke: face.stroke.colour, strokeThickness: face.stroke.thickness } : {};
        // Each line is held to the readable floor, so on a phone it can draw
        // bigger than the board's authored size; the lines then stack by
        // their DRAWN size (`stackedLineYs`), never over one another.
        const line = (text: string, sizePx: number, color: string): Phaser.GameObjects.Text =>
            makeWorldTextReadable(this.addDistrictText(sign.x, sign.y, text, sizePx, { color, ...outline }))
                .setOrigin(0.5, 1)
                .setDepth(DISTRICT_DEPTHS.stationLabel);
        const lines = [
            line(this.storyText(sign.titleKey), face.titlePx, face.titleColour),
            line(this.storyText(sign.bodyKey), face.linePx, face.lineColour),
        ];
        const layout = (): void => {
            const ys = stackedLineYs(sign.y, face.lineStepPx, lines.map(readableGrowth));
            lines.forEach((label, i) => {
                if (!label.active) return;
                label.setPosition(sign.x, ys[i]);
                this.keepOnMap(label);
            });
        };
        const relayOn = (label: Phaser.GameObjects.Text): void => {
            label.on(WORLD_TEXT_RESIZED, layout);
        };
        lines.forEach(relayOn);
        layout();
        if (!sign.lockedKey || !sign.isLocked) return;
        const locked = line('', face.linePx, face.lockedColour).setVisible(false);
        void sign.isLocked(this).then(shut => {
            if (!shut || !this.scene.isActive() || !locked.scene) return;
            locked.setText(this.storyText(sign.lockedKey!)).setVisible(true);
            lines.push(locked);
            relayOn(locked);
            layout();
        });
    }

    /**
     * Is anything up the north road still shut? (doc 32 §4's locked line.)
     *
     * Exactly one of the eight moved stations has a gate the game enforces:
     * the Marowak dojo. The Play Yard's feature gate is declared in
     * `town-features.ts` and not yet checked at the station — on the square
     * it never was either — so the sign does not claim it is closed. Read
     * through the SAME read the station and the Charter page make (the
     * dojo's town-feature row), and an unreadable save keeps the sign honest
     * by saying "shut".
     */
    async isNorthGateShut(): Promise<boolean> {
        return !(await this.featureGates.isRemembered('dojo'));
    }

    /**
     * Is anything down the south road still shut? (doc 32 §4's locked line.)
     *
     * One of the three that moved south has a gate: Whiscash's pond, read
     * through its town-feature row — the same read `LandingScene` makes to
     * decide whether the elder is awake or gray in the mud, so the sign
     * cannot claim a closed pier that is open. The trade post and the spring
     * have never been gated at the station. An unreadable save keeps the
     * sign honest by saying "shut".
     */
    async isSouthGateShut(): Promise<boolean> {
        return !(await this.featureGates.isRemembered('pond'));
    }

    /** Persian's grant just played — the road opens without a scene reload. */
    private openPlotRoad(): void {
        const state = this.roads.get('plot');
        if (!state) return;
        state.remembered = true;
        state.sign?.destroy();
        state.sign = undefined;
    }

    // ─── ambient chatter (doc 20 §5) ───

    /**
     * The chat panel is one more surface the town must not talk over.
     *
     * The rest of the square's chatter host — where a speaker's bubble hangs,
     * who is in earshot, when somebody else owns the screen — is
     * `DistrictScene.stationChatterHost()`, the same three facts every
     * district states, over the same `DistrictChatter` layer.
     */
    protected override chatterBusy(): boolean {
        return this.chat.panelOpen();
    }

    // ─── chat bubbles (doc 23 §2) ───

    /**
     * The square's speakers for the shared chat layer (`DistrictScene`): the
     * walker, or a ghost from the square's OWN interpolated map rather than
     * the base class's layer. A peer's line can only ever reach their ghost —
     * MP-1 and §11.5's 2.2.2 in one lookup.
     */
    protected override chatBody(key: string): SceneChatBody | null {
        if (key === 'self') return super.chatBody(key);
        const ghost = this.hubGhosts.get(key);
        return ghost ? { sprite: ghost.sprite, driver: ghost.driver } : null;
    }

    // ─── the player card (parent #4541), from the square's own ghosts ───

    protected override peerCardsEnabled(): boolean {
        return true;
    }

    /** The Tab menu's Travel page leaves from here (`town-travel.ts`). */
    protected override townTravelEnabled(): boolean {
        return true;
    }

    protected override peerGhostAt(at: { x: number; y: number }): string | null {
        return ghostAtPoint(at, [...this.hubGhosts].map(([peerId, ghost]) => [peerId, ghost.sprite] as const));
    }

    protected override peerGhostBox(peerId: string): GhostBox | null {
        const ghost = this.hubGhosts.get(peerId);
        return ghost ? drawnGhostBox(ghost.sprite) : null;
    }

    protected override peerGhostsStanding(): { peerId: string; x: number; y: number }[] {
        const out: { peerId: string; x: number; y: number }[] = [];
        // Every walk-up list reads this, a scene double built from the prototype's too.
        for (const [peerId, ghost] of this.hubGhosts ?? []) {
            if (ghost.sprite.visible && ghost.sprite.active) out.push({ peerId, x: ghost.sprite.x, y: ghost.sprite.y });
        }
        return out;
    }

    protected override peerGhostLabelTop(peerId: string): number | null {
        const label = this.hubGhosts.get(peerId)?.label;
        return label ? label.y - label.displayHeight : null;
    }

    // ─── presence and ghosts (doc 10 §2) ───

    /**
     * Position broadcast tick — with the interp delay this is the felt
     * latency floor. The base class has the same number for its own simpler
     * ghosts; this one belongs to `syncPresence` below, which replaces it.
     */
    private static readonly SQUARE_PRESENCE_SEND_MS = 50;

    /**
     * The square answers `__pmdTestApi.worldGhosts()` from its OWN map.
     *
     * It does not use `DistrictScene`'s ghost layer — it overrides
     * `syncPresence` outright, because the square renders its mirrors from an
     * interpolation buffer rather than a direct lerp (`hubGhosts.track`). The
     * inherited `debugGhosts` would therefore report an empty square, which
     * reads as "nobody is here" to a harness rather than "wrong hook". One
     * question, one answer, for every shared room.
     */
    override debugGhosts(): unknown[] {
        return [...this.hubGhosts.entries()].map(([peerId, ghost]) => ({
            peerId,
            x: ghost.sprite.x,
            y: ghost.sprite.y,
            depth: ghost.sprite.depth,
            direction: ghost.direction,
            walking: ghost.walking,
            species: ghost.species,
            // What the body WEARS (the driver's accepted ids, as the
            // district layer reports) and how many of those pieces are drawn.
            accessories: ghost.driver.getAccessories(),
            accessoriesDrawn: ghost.driver.accessoryImages().filter(image => image.visible).length,
            label: ghost.label.text,
            // Held but not drawn while false (#5460 step 2): the crowd probe
            // counts ghosts held (the list) and ghosts drawn (these).
            inView: ghost.inView,
        }));
    }

    /**
     * Everyone here, in THIS visit's px. Presence travels in the shipped
     * square's px (`syncPresence` sends `presence.toWire`), so a peer on v5
     * and a peer on 5327.png see each other at the same counter
     * (`square-presence.ts`); on the shipped square this is the base
     * class's list untouched.
     */
    protected override peersHere(): PeerPresence[] {
        const peers = super.peersHere();
        if (this.layout.presence === IDENTITY_PRESENCE) return peers;
        // The base list is kept while nothing changed, and so is this map of it.
        const memo = this.peersHereMapped;
        if (memo?.from === peers && memo.layout === this.layout) return memo.peers;
        const mapped = peers.map(peer => ({ ...peer, ...this.layout.presence.fromWire(peer) }));
        this.peersHereMapped = { from: peers, layout: this.layout, peers: mapped };
        return mapped;
    }

    /**
     * Hub presence (doc 10 §2): broadcast our pixel position and mirror party
     * members as walking ghosts.
     *
     * Deliberately NOT the base class's ghosts. A district is a place where
     * people stand and talk and a direct lerp reads fine there; the square is
     * where a party actually forms up and walks to the gate together, so its
     * ghosts render the peer's timestamped snapshot stream a little in the
     * past (netcode-style entity interpolation, `GhostTrack`, the delay
     * following the reports' own rhythm) and remote motion is as steady as
     * local motion.
     */
    protected override syncPresence(): void {
        if (!this.session.hasCompany()) {
            if (this.hubGhosts.size > 0) this.destroyHubGhosts();
            return;
        }

        this.reconcileHubGhosts();

        const now = Date.now();
        // Only the ghosts near the camera's view are drawn and animated
        // (#5460 step 2: at 199 ghosts the client was what gave first). The
        // view is last frame's, which the margin more than covers.
        const view = this.hubGhosts.size > 0 ? this.cameras.main.worldView : undefined;
        const margins = { marginPx: BALANCE.townGhostCullMarginPx, hysteresisPx: BALANCE.townGhostCullHysteresisPx };
        for (const [peerId, ghost] of this.hubGhosts) {
            // Every ghost is sampled and moved, drawn or not: where it is
            // decides whether it is in view.
            const { x, y, moving, dir, dx, dy } = ghost.track.sample(now);
            ghost.sprite.setPosition(x, y);
            ghost.shadow.setPosition(x, y);
            ghost.label.setPosition(x, y - GHOST_LABEL_DY_PX);
            const inView = !view || ghostInView({ x, y }, view, margins, ghost.inView);
            if (!inView) {
                if (ghost.inView) this.cullHubGhost(ghost);
                else if (ghost.shadow.visible) {
                    // The driver put its shadow up while it was out of view
                    // (an emote it was already playing ended): kept for later.
                    ghost.shadowShown = true;
                    ghost.shadow.setVisible(false);
                }
                continue;
            }
            // Face what the segment we're rendering reported; fall back to
            // inferring from the segment delta for peers without dir
            const segDir = dir ?? this.hubDirectionFrom(dx, dy, ghost.direction);
            if (!ghost.inView) {
                this.showHubGhost(peerId, ghost, moving, segDir, now);
            } else {
                updateHubGhostAnimation(ghost, moving, segDir, now);
            }
            // Re-sorted wherever it is re-positioned (W8): a teammate walking
            // past you passes behind you and then in front, as you do them.
            sortMonByFeet(ghost.sprite, ghost.shadow);
        }

        if (now - this.lastHubPresenceSync < HubWorldScene.SQUARE_PRESENCE_SEND_MS) return;
        this.lastHubPresenceSync = now;

        const sprite = this.player?.sprite;
        if (sprite) {
            // In the SHIPPED square's px whichever one this is: a peer on
            // the other square mirrors us at the same counter.
            const wire = this.layout.presence.toWire(sprite);
            this.session.updateLocalStatus({
                location: this.descriptor.presence,
                // 1/4-px floats, the heading and the `dir` derived from it (doc 73 phase P).
                ...townPose(wire.x, wire.y, this.player.heading),
                mv: this.player.isMoving ? 1 : 0,
            });
        }
    }

    private reconcileHubGhosts(): void {
        const now = Date.now();
        const inHub = this.peersHere();
        // The same list as last frame (`peersHere` keeps it while nothing
        // changed): nobody arrived, left or reported, so only the labels'
        // slow refresh is left to do, and that not every frame.
        if (inHub === this.hubPeersSwept && now - this.hubPeersSweptAt < BALANCE.townGhostLabelRefreshMs) return;
        this.hubPeersSwept = inHub;
        this.hubPeersSweptAt = now;
        const present = new Set(inHub.map(p => p.peerId));
        for (const peer of inHub) this.hubGhostsWanted.set(peer.peerId, peer);
        for (const peerId of this.hubGhostsWanted.keys()) {
            if (!present.has(peerId)) this.hubGhostsWanted.delete(peerId);
        }

        for (const [peerId, ghost] of this.hubGhosts) {
            if (!present.has(peerId)) {
                ghost.sprite.destroy();
                ghost.shadow.destroy();
                ghost.label.destroy();
                this.hubGhosts.delete(peerId);
            }
        }

        for (const peer of inHub) {
            const existing = this.hubGhosts.get(peer.peerId);
            const identity = peerSpriteIdentity(peer, 'town');
            if (existing && existing.identity !== identity) {
                // Rebuild after a leader change or a new coat, just like
                // dungeon ghosts.
                existing.sprite.destroy();
                existing.shadow.destroy();
                existing.label.destroy();
                this.hubGhosts.delete(peer.peerId);
            } else if (existing) {
                // Only a changed string is re-parsed and re-dressed: 30+
                // ghosts did both every frame (owner 2026-12-03).
                const accessories = peer.accessories ?? '';
                if (accessories !== existing.accessories) {
                    existing.accessories = accessories;
                    const look = parseAccessoryLook(accessories);
                    existing.driver.setAccessories(look.ids, look.fit);
                }
                // One snapshot per presence report: lastSeen is the receive
                // time over a party link, the relay tick's over the world.
                // A move no sprint explains is a warp (station exit, scene
                // staging) and the track snaps instead of gliding.
                const fresh = peer.lastSeen !== existing.lastSeen;
                if (fresh) {
                    existing.lastSeen = peer.lastSeen;
                    existing.track.push({
                        t: peer.lastSeen,
                        x: peer.x,
                        y: peer.y,
                        // By `hd` when the peer sends one, `dir` otherwise (doc 73 §4).
                        dir: peerFacing(peer),
                        mv: peer.mv,
                    });
                }
                // Cutscene marker (doc 13): teammates see why this player is idle.
                // The party tag follows presence too (doc 50 §7a.3). Re-derived
                // on a new report, and now and then for what is not in the
                // record (joining their party, a language switch).
                // A ghost out of view is re-labeled when it comes back (`showHubGhost`).
                if (existing.inView && (fresh || now - existing.labelAt >= BALANCE.townGhostLabelRefreshMs)) {
                    this.refreshHubGhostLabel(existing, peer, now);
                }
                // Splash edge (fs 2 = bite/landing): same '!' the owner sees
                const fs = peer.fs ?? 0;
                if (fs !== existing.fs) {
                    existing.fs = fs;
                    if (fs === 2 && existing.inView) void new CutsceneDirector(this).emote(existing.sprite, '!');
                }
                continue;
            }
            if (this.hubGhostsLoading.get(peer.peerId) === identity) continue;
            this.hubGhostsLoading.set(peer.peerId, identity);
            void this.spawnHubGhost(peer);
        }
    }

    /** Reword and recolor a ghost's label from its peer's row (set only on a change). */
    private refreshHubGhostLabel(
        ghost: Pick<HubGhost, 'label' | 'labelView' | 'labelAt'>,
        peer: PeerPresence,
        now: number,
    ): void {
        ghost.labelAt = now;
        const view = this.hubGhostLabel(peer);
        if (view.text !== ghost.label.text) ghost.label.setText(view.text);
        if (view.colour !== ghost.labelView.colour) ghost.label.setColor(view.colour);
        if (!sameEmblem(view.emblem, ghost.labelView.emblem)) ghost.label.setEmblem(view.emblem ?? null);
        ghost.labelView = view;
    }

    /**
     * A ghost that left the camera's view: hidden (body, shadow, label and
     * what it wears) and its body and shadow set inactive, so Phaser stops
     * stepping their animations. It stays in `hubGhosts`, held and moved:
     * only drawing stops. Off the map it also drops out of everything that
     * reads a drawn body (`visible` / `active`): the bushes' rustle, the
     * player card's hit test and the walk-up list.
     */
    private cullHubGhost(ghost: HubGhost): void {
        ghost.inView = false;
        // The shadow is the driver's to show (it waits for a live frame), so
        // it is put back as the driver left it, not simply shown.
        ghost.shadowShown = ghost.shadow.visible;
        // A move flourish has nobody to watch it; coming back shows the walk or idle.
        ghost.flourishUntil = 0;
        ghost.sprite.setVisible(false).setActive(false);
        ghost.shadow.setVisible(false).setActive(false);
        ghost.label.setVisible(false);
        for (const image of ghost.driver.accessoryImages()) image.setVisible(false);
    }

    /**
     * A culled ghost back in view, drawn this frame as it is now: its current
     * walk or idle in its current facing (never the frame it was hidden on)
     * and a freshly derived label. What it wears follows the body in the
     * same frame (the accessory rig reads `visible` on postupdate).
     */
    private showHubGhost(peerId: string, ghost: HubGhost, moving: boolean, direction: Direction8, now: number): void {
        ghost.inView = true;
        ghost.sprite.setActive(true).setVisible(true);
        ghost.shadow.setActive(true).setVisible(ghost.shadowShown);
        ghost.label.setVisible(true);
        showHubGhostNow(ghost, moving, direction);
        const peer = this.hubGhostsWanted.get(peerId);
        if (peer) this.refreshHubGhostLabel(ghost, peer, now);
    }

    /**
     * A hub ghost's floating label: the name (a team name for a party-mate, a
     * pseudonym for a stranger), the cutscene marker, the guild seal (doc 28
     * §2), the party tag (doc 50 §7a.3), in the tag's colour, and their
     * Guild's tag and emblem (doc 102 §4 idea 5).
     *
     * Canvas text can't host the SVG seal the Angular surfaces draw, so this
     * is the emoji glyph AND the keyed word — the same "never colour or icon
     * alone" rule, met with the only two ingredients Phaser text has. The tag
     * obeys it the same way: its colour always comes with its glyph.
     * Unsealed peers get no marker: absence of a credential is the quiet
     * state, and every roster/register surface spells it out in full.
     */
    private hubGhostLabel(peer: PeerPresence): GhostLabelView {
        const mark = townPeerLabelMark(this.session, peer, this.storyText('story.party.tag.yours'));
        const seal =
            peer.vf === 1
                ? ` ${REGISTERED_SEAL_EMOJI} ${this.storyText(REGISTERED_LABEL_KEY)}`
                : '';
        // Fishing pose (doc 27, presence fs): the ghost shows the rod.
        const pose = peer.inCutscene ? ` ${this.storyText('story.party.in-scene')}…` : (peer.fs ?? 0) > 0 ? ' 🎣' : '';
        const guild = this.guildMarks.of(peer);
        const { tag, note } = ghostGuildWords(guild);
        return {
            text: `${mark.prefix}${peer.name}${tag}${pose}${seal}${mark.suffix}${note}`,
            colour: mark.colour,
            ...(guild ? { emblem: guild.emblem } : {}),
        };
    }

    private async spawnHubGhost(peer: PeerPresence): Promise<void> {
        const { peerId, species } = peer;
        const identity = peerSpriteIdentity(peer, 'town');
        try {
            const spriteInfo = getPMDSpriteInfo(species);
            // A ghost walks and flourishes like the local player, but its
            // owner's moveset is not ours to read — so it takes the WIDE
            // hub-player set, not a guessed narrow one, and playGhostEmote's
            // driver loads anything else the emote names on demand.
            // Town coat: the peer's shiny and held-stone forme, never the
            // forme last fought in (`peerSpriteVariant`).
            const manager = await this.pokemonLoader.loadPokemon(this, spriteInfo.spriteId, species, {
                ...peerSpriteVariant(peer, 'town'),
                animations: HUB_PLAYER_ANIMATIONS,
            });
            const latest = this.hubGhostsWanted.get(peerId);
            if (!manager) return;
            if (
                !latest ||
                peerSpriteIdentity(latest, 'town') !== identity ||
                this.hubGhosts.has(peerId) ||
                !this.scene.isActive()
            ) {
                // Never `manager.destroy()`: the loader shares this manager
                // with every caller of the same species and coat here (two
                // players' Pikachus), and destroying it freed their sheets
                // under them (Sentry PMD-ONLINE-BF). The cache frees it, once
                // everybody who asked has given it back.
                this.pokemonLoader.giveBack(manager);
                return;
            }
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites(latest.x, latest.y);
            driver.ensureAnimations();
            const dir = peerFacing(latest) ?? 'down';
            driver.setIdle(dir);
            // Dressed before it is ever drawn, as the district layer's ghosts
            // are (`PeerGhostLayer.spawn`). Left to the next presence tick,
            // the body went up bare for a frame and the hat popped on after:
            // a party back from a dungeon saw its teammate undressed, and the
            // co-op e2e read the bare frame on a slow runner.
            const look = parseAccessoryLook(latest.accessories);
            driver.setAccessories(look.ids, look.fit);
            // Slightly translucent so teammates read as remote, not local
            sprites.sprite.setAlpha(0.85);
            sortMonByFeet(sprites.sprite, sprites.shadow);
            sprites.shadow.setAlpha(0.4);
            const labelView = this.hubGhostLabel(latest);
            const label = this.addGhostNameplate(latest.x, latest.y - GHOST_LABEL_DY_PX, labelView);
            const ghost = {
                species,
                identity,
                sprite: sprites.sprite,
                shadow: sprites.shadow,
                label,
                labelView,
                driver,
                track: new GhostTrack({ t: latest.lastSeen || Date.now(), x: latest.x, y: latest.y, dir, mv: latest.mv }),
                lastSeen: latest.lastSeen,
                accessories: latest.accessories ?? '',
                labelAt: Date.now(),
                walking: false,
                flourishUntil: 0,
                direction: dir,
                fs: 0,
                // Culled on the first frame it is out of view, like any other.
                inView: true,
                shadowShown: false,
            };
            this.hubGhosts.set(peerId, ghost);
            // However the body dies (a peer leaving, a rebuild, the display
            // list at shutdown), the map lets go of it with it: the click-walk
            // cursor hit-tests these bodies on every pointer move, and a dead
            // one threw out of `getBounds` (Sentry PMD-ONLINE 7879826284).
            onGhostDestroyed(sprites.sprite, () => {
                this.pokemonLoader.giveBack(manager);
                if (this.hubGhosts.get(peerId) !== ghost) return;
                this.hubGhosts.delete(peerId);
                ghost.shadow.destroy();
                ghost.label.destroy();
            });
        } catch {
            /* ghost sprite is flavor — presence still shows in the sidebar */
        } finally {
            if (this.hubGhostsLoading.get(peerId) === identity) {
                this.hubGhostsLoading.delete(peerId);
            }
        }
    }

    /** Inside the deadzone the current facing holds — never default to 'down'. */
    private hubDirectionFrom(dx: number, dy: number, fallback: Direction8): Direction8 {
        const sx = Math.abs(dx) > 4 ? Math.sign(dx) : 0;
        const sy = Math.abs(dy) > 4 ? Math.sign(dy) : 0;
        if (sy < 0) return sx < 0 ? 'up-left' : sx > 0 ? 'up-right' : 'up';
        if (sy > 0) return sx < 0 ? 'down-left' : sx > 0 ? 'down-right' : 'down';
        return sx < 0 ? 'left' : sx > 0 ? 'right' : fallback;
    }

    /** A teammate flourished a move (doc 08) — their ghost plays it, then idles. */
    private playGhostEmote(peerId: string, moveName: string): void {
        const ghost = this.hubGhosts.get(peerId);
        // Out of view nobody sees it, and its body is not animating.
        if (!ghost?.inView) return;
        // A flourish can arrive before the delayed stop-walking presence.
        // Play it now and protect it from that stale motion/idle stream.
        playHubGhostMove(ghost, moveName, Date.now());
        this.playMoveVfx(moveName, ghost.sprite.x, ghost.sprite.y, ghost.direction);
    }

    private destroyHubGhosts(): void {
        for (const ghost of this.hubGhosts.values()) {
            ghost.sprite.destroy();
            ghost.shadow.destroy();
            ghost.label.destroy();
        }
        this.hubGhosts.clear();
        this.hubGhostsLoading.clear();
        this.hubGhostsWanted.clear();
        // The next list is swept whatever it is, even the same one.
        this.hubPeersSwept = undefined;
    }

    // ─── VFX channels and the gallery stage (doc 30 §3/§4) ───

    /**
     * Subscribe the square to the app's particle channel, and stand up the
     * asset gallery's preview stage (design doc 30 §4, ticket A4).
     *
     * The beam channel is `DistrictScene.installColumnChannel()` — every
     * outdoor map has one. This is the half only the square has: a particle
     * anchor on the leader, because the gallery plays through these events
     * precisely so a preview exercises the same code a move does.
     */
    private installVfxChannels(): void {
        this.onBus(AppEvents.PLAY_PARTICLE, data => {
            const sprite = this.player?.sprite;
            if (!sprite) return;
            const center = sprite.getCenter();
            void playParticleEvent(this, this.particleLoader, data, {
                x: center.x,
                y: center.y,
            });
        });

        this.galleryStage = new HubGalleryStage(this, {
            particles: this.particleLoader,
            sheets: this.sheetLoader,
            pokemon: this.pokemonLoader,
            assets: this.assetService,
            leader: () => this.player?.sprite,
        });
        this.gallery.registerStage(this.galleryStage);
    }

    /**
     * Combat-free move VFX (doc 08 flourish): the move's particle layers +
     * use-SFX at a square position, shaped by animationType the same way the
     * dungeon's emitParticleForCombat shapes real combat.
     */
    private playMoveVfx(moveName: string, x: number, y: number, dir: Direction8): void {
        this.battleSfx.playMove(moveName);
        const move = getPMDMove(moveName);
        if (!move.particleKey) return;
        const allKeys = this.particleLoader.resolveAllParticleKeys(move.particleKey);
        const keys =
            allKeys.length > 0
                ? allKeys
                : ([this.particleLoader.resolveParticleKey(move.particleKey)].filter(
                      Boolean,
                  ) as string[]);
        if (keys.length === 0) return;

        // The map's own grid, not a literal: doc 32 §2 puts a 24px district
        // next to this 16px square, and "one tile ahead" has to mean the same
        // thing on both. `map.tileWidth` is read off whichever map this scene
        // drew (`DistrictScene.adoptMap`).
        const TILE = this.map.tileWidth;
        const v = this.hubDirToVec(dir);
        for (const key of keys) {
            switch (move.animationType) {
                case 'projectile':
                    void this.particleLoader.playTo(
                        this,
                        key,
                        x,
                        y,
                        x + v.x * 3 * TILE,
                        y + v.y * 3 * TILE,
                        { dir, speed: 220 },
                    );
                    break;
                case 'melee':
                    // One tile ahead — where the swing would land
                    void this.particleLoader.playOnceAt(
                        this,
                        key,
                        x + v.x * TILE,
                        y + v.y * TILE,
                        dir,
                    );
                    break;
                default:
                    void this.particleLoader.playOnceAt(this, key, x, y, dir);
                    break;
            }
        }
    }

    private hubDirToVec(d: Direction8): { x: number; y: number } {
        const vx = d.includes('left') ? -1 : d.includes('right') ? 1 : 0;
        const vy = d.includes('up') ? -1 : d.includes('down') ? 1 : 0;
        return { x: vx, y: vy };
    }

    // ─── keys the square owns ───

    /**
     * Zoom tuning only — brackets, NOT Q/E (E interacts) and no arrow-key
     * camera scroll (arrows move the player; scrolling fought the follow).
     * The `?debug` click logger is the base class's.
     */
    private setupDevZoomKeys(): void {
        const zoomInKey = this.input.keyboard?.addKey(
            Phaser.Input.Keyboard.KeyCodes.CLOSED_BRACKET,
        );
        const zoomOutKey = this.input.keyboard?.addKey(
            Phaser.Input.Keyboard.KeyCodes.OPEN_BRACKET,
        );
        this.onFrame('update', () => {
            const camera = this.cameras.main;
            if (zoomInKey && Phaser.Input.Keyboard.JustDown(zoomInKey)) {
                camera.zoom = Phaser.Math.Clamp(camera.zoom + 0.1, 0.5, 5);
            }
            if (zoomOutKey && Phaser.Input.Keyboard.JustDown(zoomOutKey)) {
                camera.zoom = Phaser.Math.Clamp(camera.zoom - 0.1, 0.5, 5);
            }
        });
    }

    // ─── Story cutscenes (doc 13) ───

    /**
     * Ordered hub-entry interactions: finished jobs are turned in, then
     * frozen-run resolution (it can leave the hub entirely), then one-shot
     * story beats — and only if we are actually staying in the square.
     */
    private runHubEntryFlow(): Promise<void> {
        this.hubEntryDone = false;
        const visit = this.hubVisitId;
        let over: () => void = () => undefined;
        const turnIns = { done: new Promise<void>(resolve => { over = resolve; }), over };
        this.entryTurnIns = turnIns;
        return this.trackDebugLifecycle(
            this.performHubEntryFlow().finally(() => {
                turnIns.over();
                if (visit === this.hubVisitId) this.hubEntryDone = true;
            }),
            false,
            'hub entry',
        );
    }

    /** The entry sequence has finished: a later turn-in may take the screen. */
    private hubEntryDone = false;

    /**
     * This entry's turn-ins. `done` resolves once they are over, or the entry
     * ended without them. The expedition board waits for it: a review asked
     * for at the bulletin board meanwhile must not open under a reward scene.
     */
    private entryTurnIns: { readonly done: Promise<void>; readonly over: () => void } | null = null;

    /**
     * What an arrival turns in before its expedition board opens (doc 82 §2):
     * finished rescues, then finished daily jobs and story quests. On every
     * quiet entry that gets this far, whatever the square was entered from.
     *
     * A reload's rejoin is waited out first: it may take us straight back
     * underground instead (doc 52 §3.3 cause 1). And an SOS from before the
     * wallet went down with the team settles first (`settlePurseSos`).
     *
     * What was paid is the save's before the player can choose Resume. An
     * item with no room is owed, and a beat a quest records (`setsBeat`)
     * waits: both for this visit's later steps, or the next visit's.
     */
    private async turnInBeforeExpeditions(alive: () => boolean): Promise<void> {
        await this.awaitRejoinFollow();
        const here = () => alive() && !this.run.isActive();
        if (!here()) return;
        await this.settlePurseSos(here).catch(this.crashReports.reportRejection('hub/purse-sos'));
        if (!here()) return;
        await this.turnInRescues(here);
        if (!here()) return;
        await this.turnInFinishedJobs(here);
    }

    /** Is something holding the screen, so a rescue turn-in must wait? */
    private rescueTurnInBlocked(): boolean {
        return !this.scene.isActive() || this.mapPreview.active() || this.run.isActive() || this.departing || this.gateTouchBlocked();
    }

    /**
     * Turn in every finished rescue (owner 2026-12-06): paid, then the
     * reward scenes back to back (`RescueTurnInService`). A code rescue's
     * rescuer then gets the all-clear code to send back, here rather than
     * mid-floor where it was minted (`mintAokCode`), with the code screen
     * opened on it.
     */
    private async turnInRescues(alive: () => boolean): Promise<void> {
        try {
            const turnedIn = await this.rescueTurnIn.turnInCompleted(alive);
            if (!alive() || !turnedIn.some(entry => entry.byCode) || this.rescueCodes.outbox().length === 0) return;
            this.dialogBusy = true;
            try {
                const ref = this.dialogService.open<RescueCodeDialogComponent, RescueCodeDialogData>(
                    RescueCodeDialogComponent,
                    { data: {} },
                );
                await firstValueFrom(ref.closed, { defaultValue: undefined });
            } finally {
                this.dialogBusy = false;
            }
        } catch (error) {
            this.crashReports.reportRejection('hub/rescue-turn-in')(error);
        }
    }

    /**
     * Turn in every finished daily job and story quest (doc 82 §2–§8):
     * paid while the walker is held, each paid job's reward scene, ONE summary and the
     * rank-ups (`ArrivalTurnInService`). An item with no room is owed, for the
     * drain that follows (or the next visit's) to place.
     */
    private async turnInFinishedJobs(alive: () => boolean): Promise<void> {
        try {
            await this.arrivalTurnIn.turnInFinished({
                alive,
                holdWalker: held => {
                    if (this.player) this.player.inputLocked = held;
                },
            });
        } catch (error) {
            this.crashReports.reportRejection('hub/turn-in')(error);
        }
    }

    /** Learn and name the recipes the story and the ranks have taught (`TaughtRecipesNoticeService`). */
    private async noticeTaughtRecipes(): Promise<void> {
        await this.taughtRecipesNotice.noticeIfTaught().catch(this.crashReports.reportRejection('hub/taught-recipes'));
    }

    /** The Guild Roll's one line (`GuildNewsService`), once the stairs down to the Roll are lit: before that there is nowhere to answer. */
    private async noticeGuildNews(alive: () => boolean): Promise<void> {
        if (!this.guildStairsLit) return;
        await this.guildNews.noticeIfNews(alive).catch(this.crashReports.reportRejection('hub/guild-news'));
    }

    private async performHubEntryFlow(): Promise<void> {
        // A developer map preview (Dev tools → Maps → Map browser) shows
        // the square as a place: no follow, no repairs, no gifts, no grants,
        // no story and no team-name prompt — nothing that writes the save.
        if (this.mapPreview.active()) return;
        const visitId = this.hubVisitId;
        const alive = () => visitId === this.hubVisitId && this.scene.isActive();
        // Nothing in this sequence opens under the loading card (doc 66 §6):
        // the expedition board is `disableClose`, so one that came up while
        // the square was still behind the curtain held the walker's input
        // from a player who had not yet seen where they were (zosma-party's
        // "A leaves the run and reappears in the square", CI 40824308230).
        // Only when one is down: with none, the flow starts in this tick as it
        // always has.
        const loading = this.sceneLoading;
        if (loading && loading.curtain()?.target === this.scene.key) {
            await loading.whenClear(this.scene.key);
            if (!alive()) return;
        }
        // Back from the Guild Grounds with A1-4's tour (doc 87 §4): its last
        // leg, down the guild's stairs into the hall, is this entry's story,
        // and the hall's induction plays next. Nothing else is offered over it.
        const guildTour = this.arrivalGuildTour;
        this.arrivalGuildTour = null;
        if (guildTour) {
            await this.continueGuildTour();
            return;
        }
        // Walked here to follow the party (doc 50 §7a.5): that comes first,
        // before anything else in this sequence can own the screen. A follow
        // that sits out (SOS, parked run kept, another raid week) leaves the
        // member in the square, and the ordinary entry carries on.
        const follow = this.arrivalFollow;
        this.arrivalFollow = null;
        if (follow && !this.run.isActive()) {
            await this.followPartyRun(follow);
            if (this.run.isActive() || !alive()) return;
        }
        // Handed a Set Out choice by a region map that opened the gate itself
        // (doc 68 §5): taken on the gate's own path, so the SOS refusal, a
        // parked run's resume and the seeded and rescue starts all apply. One
        // that sits out leaves the player here, and the entry carries on.
        const setOut = this.arrivalSetOut;
        this.arrivalSetOut = null;
        if (setOut && !this.run.isActive()) {
            const left = await this.takeSetOutResult(setOut);
            if (left || this.run.isActive() || !alive()) return;
        }
        // Lazy repair before anything reads the home ladder: a save that met
        // the registry's old auto-mark has the plot beat and no home tier,
        // which locks the deeds forever (audit 2026-09-11 §F1). Silent and
        // idempotent — a player with no plot yet has nothing to heal.
        try {
            await this.homeDeeds.healGrantedPlot();
        } catch (error) {
            this.crashReports.reportRejection('hub/plot-grant-backfill')(error);
        }
        if (!alive()) return;
        // The same kind of lazy, once-per-save backfill for camps (doc 65
        // §4): an existing save's party keeps every camp it needs to stay a
        // party, and the starters' camps are owned. Silent and idempotent.
        try {
            await this.save.ensureCampLedger();
        } catch (error) {
            this.crashReports.reportRejection('hub/camp-ledger')(error);
        }
        if (!alive()) return;
        // And once per save: the accessories and camp pleas an older save
        // kept for Pokémon long since freed (freed-pokemon-records.ts).
        // Silent; a save with nothing left behind only gets its stamp.
        try {
            await this.save.pruneFreedPokemonRecords();
        } catch (error) {
            this.crashReports.reportRejection('hub/freed-pokemon-records')(error);
        }
        if (!alive()) return;
        // And before the bank counter can quote a balance: a deed whose loan
        // left the vault but whose tier never reached the home — a tab closed
        // mid-purchase — is refunded here (doc 22 §1.1). Silent unless it
        // actually moved money; a save with nothing in flight does nothing.
        try {
            const repaired = await this.homeDeeds.recoverInterruptedPurchase();
            if (repaired === 'refunded') {
                console.warn('[Hub] refunded a home deed that was never delivered');
            }
        } catch (error) {
            this.crashReports.reportRejection('hub/deed-purchase-recovery')(error);
        }
        if (!alive()) return;
        // Finished jobs are turned in before the expedition board opens
        // (owner 2026-12-27): a Resume there leaves the square, and used to
        // leave them unpaid until the next visit.
        await this.turnInBeforeExpeditions(alive).catch(this.crashReports.reportRejection('hub/turn-in'));
        if (this.run.isActive() || !alive()) return;
        this.entryTurnIns?.over();
        try {
            await this.resolveFrozenRun();
        } catch (error) {
            this.crashReports.reportRejection('hub/frozen-run')(error);
        }
        // Resuming an expedition (or following a party run) leaves the hub —
        // story beats wait for the next visit
        if (this.run.isActive() || !alive()) return;
        // Rescue thank-yous (#2027), both directions, at the next quiet
        // moment back in town: a gift this save sent whose answer was lost is
        // settled, and gifts other players sent US for rescuing them are
        // added, collected and announced. Before the owed-grant drain, so an
        // item gift that found the bag full is offered room in the same pass.
        try {
            await this.rescueThanks.recoverSends();
            if (!alive()) return;
            const received = await this.rescueThanks.receivePending();
            if (received.length > 0 && alive()) await this.rescueThanks.announce(received);
            if (alive()) await this.rescueThanks.announceHeld();
        } catch (error) {
            this.crashReports.reportRejection('hub/rescue-thanks-delivery')(error);
        }
        if (!alive()) return;
        // Player gifts (#2662): a Pokémon an admin sent this team is offered
        // here, once a session, at the same quiet moment. Declined ones wait
        // in the mailbox's Gifts list. Before the owed-grant drain and the
        // story beats, like the thank-yous: the last point before a cutscene
        // owns the screen.
        try {
            const arrivals = await this.gifts.takeArrivals();
            if (arrivals.length > 0 && alive()) await this.openGifts({ mode: 'arrival', gifts: arrivals });
            this.gifts.dismissArrivalNotice();
        } catch (error) {
            this.crashReports.reportRejection('hub/gift-arrivals')(error);
        }
        if (!alive()) return;
        // The bag keeps as many stacks as it has slots and the rest goes to
        // storage (doc 104 §7). Every visit: a device on an older build can
        // sync a bag of 99s again. Before the drain, so what is owed is placed against a
        // bag that is already right.
        try {
            await this.bagExtras.moveOnArrival(alive);
        } catch (error) {
            this.crashReports.reportRejection('hub/bag-extras')(error);
        }
        if (!alive()) return;
        // Vitamins and Life Seeds above the limit come back (owner,
        // 2026-12-29). After the session's reconcile and the gifts, so a save
        // another device mended already has nothing left here.
        try {
            await this.bagExtras.returnBoosts(alive);
        } catch (error) {
            this.crashReports.reportRejection('hub/boost-returns')(error);
        }
        if (!alive()) return;
        // Owed grants land HERE (2026-09-12). Everything a run-end teardown,
        // a rank-up or an interrupted reload left in `pmdPendingGrants` is
        // placed silently if it fits, and only stops to ask for room if it
        // genuinely does not. Deliberately BEFORE the story beats: a beat
        // that hands over another item should not find the bag still full,
        // and this is the last point the player has full agency before a
        // cutscene owns the screen.
        try {
            await this.grants.drain({ interactive: true });
        } catch (error) {
            this.crashReports.reportRejection('hub/owed-grants')(error);
        }
        if (!alive()) return;
        // The old furniture, whatever just arrived of it too, becomes the
        // packs'. It tells the player once.
        try {
            await this.furnitureConversion.run(alive);
        } catch (error) {
            this.crashReports.reportRejection('hub/furniture-conversion')(error);
        }
        if (!alive()) return;
        // Eggs (doc 91 §2.3, §6): a hatched baby's egg item that had no
        // registry row when it hatched is handed over once it has one, and an
        // Egg that can hatch now gets one notice saying so. Never a dialog by
        // itself: the Hatch is the player's, at Kangaskhan Storage.
        let eggNoticeShown = false;
        try {
            await this.eggHatch.deliverOwedItems();
            if (alive()) eggNoticeShown = await this.eggHatch.noticeIfReady();
        } catch (error) {
            this.crashReports.reportRejection('hub/egg-hatch')(error);
        }
        if (!alive()) return;
        // Recipes the story or a rank taught (doc 53 §15) are named in one
        // notice. After the Egg's, whose notice is said once a session and
        // would be lost under this one; these keep until a notice is free.
        await this.noticeTaughtRecipes();
        if (!alive()) return;
        // A roster close to its cap gets one notice per step (doc 93 §5.3).
        // One notice is up at a time, so the Egg's and the recipes' go first
        // and this one keeps, unrecorded, until the next entry.
        try {
            if (!eggNoticeShown) await this.rosterCapNotice.noticeIfNear();
        } catch (error) {
            this.crashReports.reportRejection('hub/roster-cap-notice')(error);
        }
        if (!alive()) return;
        // Tonight's guild night (doc 102 §4 idea 7). Last, since it waits for
        // the notices above to go, and nothing here waits for its read.
        void this.guildNight.enteredSquare(alive);
        // The Old Well stands before the entry's scene plays, so a scene that
        // walks past it or frames its corner (the walk to the gate, the Return,
        // Two seats at the stone beside it) finds it there (owner playtest
        // 2026-11-29: "the well is gone in these later scenes in act 4"). It
        // is read again after the beat below, for the scene that changes its
        // look (Team Alakazam's map lists it).
        await this.refreshOldWell();
        if (!alive()) return;
        // The lantern wall too: Pecharunt's epilogue line stands by it.
        await this.refreshLanternWall();
        if (!alive()) return;
        const beat = await this.maybePlayStoryCutscenes();
        // Jirachi sleeps on the crossroads stone while the Week runs, which
        // includes the entry whose day-scene just put it there.
        if (alive()) void this.refreshJirachiSleeper();
        // The chalk star where Jirachi slept, from the end of Act 4's
        // epilogue on, which includes the entry whose scene ends it (A4-7e).
        if (alive()) void this.refreshChalkStar();
        // The Old Well in the plaza's corner: gray from Team Alakazam's map, its colour back on day 7.
        if (alive()) void this.refreshOldWell();
        // The lantern wall, up from the first festival's night on (doc 92 §2.1).
        if (alive()) void this.refreshLanternWall();
        // Movement 3's two weathers, rain or sun by game day, until the Clash
        // (and redrawn at once when the dev tools pin a weather).
        if (alive()) void this.refreshSquareWeather();
        // The recipes again, for one the beat just played teaches.
        if (alive()) await this.noticeTaughtRecipes();
        // A Guild invite, a request to join, or the answer to one (doc 102
        // §3), after every notice above, so it keeps when one of them is up.
        // Not awaited: it is a server round trip, and nothing here waits on it.
        if (alive()) void this.trackDebugLifecycle(this.noticeGuildNews(alive), false, 'guild news');
        // The team is named on the first entry with no beat of its own: on a
        // new save that is the first quiet visit after the tutorial rescue
        // is settled (the beach owns the cold open and the plea, and the
        // rescue's return is a beat), or the walk in from a plea that could
        // not be asked; on a save from before naming existed it is the next
        // quiet visit. Any other beat already had this entry's attention, and the
        // prompt keeps until the next one.
        if (!alive()) return;
        if (beat === null) {
            // Jirachi's Week day 4 plays only at the Landing: while it is due,
            // the square says so and offers the walk (`festival-push.ts`). It
            // takes this quiet entry's attention like a beat would, so the
            // team-name prompt and the camp plea keep until the next one.
            const festival = await this.maybePushFestival();
            if (festival !== 'none' || !alive()) return;
            await this.maybeAskTeamName();
            if (alive()) await this.maybeAskForHome();
        }
        if (BALANCE.recruitReceipts && alive()) await this.offerRegistering(alive);
    }

    /**
     * The list of who can be registered, after everything else this entry
     * had (doc 28 §3.1.17): only when it holds one the player has not been
     * shown, so it comes back after a page that closed on it, and never
     * after it was answered. Something else on the screen by then, or a
     * register slower than `registerListWaitMs`, keeps it for the next visit:
     * it never opens over a player long since walking.
     */
    private async offerRegistering(alive: () => boolean): Promise<void> {
        const free = () => alive() && !this.run.isActive() && !this.departing && !this.dialogService.hasOpenDialogs();
        if (!(await within(this.registerList.prepare(), BALANCE.registerListWaitMs, false)) || !free()) return;
        this.dialogBusy = true;
        try {
            await this.registerList.offer(free);
        } finally {
            this.dialogBusy = false;
        }
    }

    /** Chansey's desk says how many Pokémon can be registered there. */
    protected override stationPromptLabel(station: DistrictStationDef): string {
        const label = super.stationPromptLabel(station);
        const open = station.key === 'team' && BALANCE.recruitReceipts ? this.openReceipts.choices().length : 0;
        return open > 0 ? this.storyText('story.square.station.team_open', { label, count: open }) : label;
    }

    /**
     * The Lantern Festival push (#5705): while Jirachi's Week day 4 is due,
     * the first square entry of a game day, and every entry back from a
     * dungeon, Jirachi says the festival is tonight from the stone, and the
     * player is offered the walk to the Landing, where day 4 plays on
     * arrival. Yes takes the south road's own hand-off (`departTo`); No stays.
     * Only on an entry no story beat had (`performHubEntryFlow`), and never
     * twice in one visit.
     *
     * Resolves with 'none' when nothing was pushed, 'stayed' after a No (or a
     * push the visit lost mid-way), and 'left' when the square is leaving.
     */
    private async maybePushFestival(): Promise<'none' | 'stayed' | 'left'> {
        const visitId = this.hubVisitId;
        const generation = this.db.saveGeneration;
        const account = this.auth.accountVersion;
        const alive = () => visitId === this.hubVisitId && this.scene.isActive() &&
            this.db.saveGeneration === generation && this.auth.accountVersion === account;
        try {
            if (this.cutsceneActive || this.dialogService.hasOpenDialogs() || this.run.isActive()) return 'none';
            const week = await this.storyDirector.jirachiWeek();
            if (!alive()) return 'none';
            const today = this.storyDirector.clockReading().today;
            const lastPushedDay = await this.storyState.getChoice(FESTIVAL_PUSH_CHOICE_ID);
            if (!alive()) return 'none';
            const push = shouldPushFestival({
                week,
                today,
                lastPushedDay,
                fromDungeon: this.arrivedFrom === 'dungeon',
                pushedThisVisit: this.festivalPushVisit === visitId,
                otherBeat: false,
            });
            if (!push) return 'none';
            this.festivalPushVisit = visitId;
            // Recorded before anything shows: a reload mid-offer is not the
            // day's first entry again.
            if (!(await this.storyState.setChoiceOwned(FESTIVAL_PUSH_CHOICE_ID, today, alive))) return 'none';
            if (!alive()) return 'none';
            const script = (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
            if (!alive()) return 'stayed';
            if (script) {
                // Its own chunk, fetched only on an entry that pushes: none of
                // the pop-up is on the boot path (`scripts/boot-js.mjs`).
                const { FESTIVAL_PUSH_ANIMATIONS, FESTIVAL_PUSH_DEX_NOS, playFestivalPush } = await import('./festival-push-cutscene');
                if (!alive()) return 'stayed';
                await this.runStoryScene(
                    script,
                    [...FESTIVAL_PUSH_DEX_NOS],
                    () =>
                        playFestivalPush({
                            stage: this.sceneStage!,
                            director: this.sceneDirector!,
                            script,
                            speciesName: s => this.storyState.speciesName(s),
                            say: lines => this.sayStory(lines),
                            stone: () => ({ ...this.layout.jirachiStone }),
                            playerSprite: this.player.sprite,
                            reducedMotion: () => this.effectiveReducedMotion(),
                            restoreCamera: () => this.restoreCameraFollow(),
                        }),
                    FESTIVAL_PUSH_ANIMATIONS,
                );
                if (!alive()) return 'stayed';
            }
            if (this.dialogService.hasOpenDialogs()) return 'stayed';
            this.dialogBusy = true;
            let go: boolean;
            try {
                go = await this.dialogService.confirm({
                    title: this.storyText('story.act2.jirachi.festival_offer.title'),
                    body: this.storyText('story.act2.jirachi.festival_offer.body'),
                    confirmLabel: this.storyText('story.act2.jirachi.festival_offer.yes'),
                    cancelLabel: this.storyText('story.act2.jirachi.festival_offer.no'),
                });
            } finally {
                this.dialogBusy = false;
            }
            if (!go || !alive() || this.run.isActive()) return 'stayed';
            const south = SQUARE_ROADS.find(road => road.exit.to === Scenes.DistrictSouth);
            if (!south) return 'stayed';
            await this.departTo(south.exit);
            return 'left';
        } catch (error) {
            this.crashReports.reportRejection('hub/festival-push')(error);
            return 'none';
        }
    }

    /**
     * "I need a place to live" (doc 65 §3): the newest recruit with no camp
     * asks for one, in its own voice, once — then never again; the Register
     * and the Friend Areas list keep saying who is waiting. Only on a quiet
     * entry (no story beat, no team-name prompt up), one plea a play session,
     * and one plea speaks for every recruit waiting for the same camp
     * (`CampsService.markAsked`), so five pond catches of one species do not
     * ask five times.
     */
    private async maybeAskForHome(): Promise<void> {
        try {
            if (!this.scene.isActive() || this.cutsceneActive || this.dialogService.hasOpenDialogs()) return;
            const recruit = await this.camps.nextPlea();
            if (!recruit || !this.scene.isActive() || this.dialogService.hasOpenDialogs()) return;
            // Marked first: once means once, even if the tab closes mid-line.
            await this.camps.markAsked(recruit);
            const habitat = habitatOf(recruit.species);
            const camp = String(this.trans.instant(friendAreaNameKey(habitat)));
            const leader = await this.save.getLeader();
            // Its own face: its coat, and its form's portrait.
            const coat = portraitCoatOf(spriteVariantFor(recruit));
            const speaker = {
                dexNo: recruit.dexNo,
                name: this.storyState.speciesName(recruit.species),
                emotion: 'Worried',
                ...(portraitCoatKey(coat) ? { variant: coat } : {}),
            };
            const params = {
                name: recruit.species,
                leader: leader ? this.storyState.memberName(leader) : '',
                camp,
                price: String(friendAreaPrice(habitat)),
            };
            this.dialogBusy = true;
            try {
                await this.sayStory([
                    { text: this.storyText('story.camp.plea.1', params), speaker },
                    { text: this.storyText('story.camp.plea.2', params), speaker: { ...speaker, emotion: 'Sad' } },
                    { text: this.storyText('story.camp.plea.3', params), speaker: { ...speaker, emotion: 'Normal' } },
                    this.storyText('story.camp.plea.hint', params),
                ]);
            } finally {
                this.dialogBusy = false;
            }
        } catch (error) {
            this.crashReports.reportRejection('hub/camp-plea')(error);
        }
    }

    /**
     * The one-time "name your rescue team" prompt (`needsTeamNamePrompt`).
     * However it closes, it is not asked again (`TeamNameDialogComponent`);
     * the Tab menu's Team name row is the way back to it.
     *
     * The same visit asks for a new name when other players are not shown the
     * one the team or the player has (`PlayerAliasService.unfitName`), once
     * each time the game is started.
     */
    private async maybeAskTeamName(): Promise<void> {
        try {
            const mode = await this.teamNames.promptDue();
            if (mode === null) {
                this.maybeAskDisplayName();
                return;
            }
            if (!this.scene.isActive() || this.cutsceneActive || this.dialogService.hasOpenDialogs()) {
                return;
            }
            const current = await this.teamNames.current();
            this.dialogBusy = true;
            openTeamNameDialog(this.dialogService, { mode, current }).closed.subscribe(
                () => (this.dialogBusy = false),
            );
        } catch (error) {
            this.crashReports.reportRejection('hub/team-name-prompt')(error);
        }
    }

    /** Ask for a new display name when other players are not shown the one the player chose. */
    private maybeAskDisplayName(): void {
        const unfit = this.aliases.unfitName('display');
        const current = this.aliases.alias()?.name;
        if (unfit === null || current === undefined || unfit === this.askedDisplayName) return;
        if (!this.scene.isActive() || this.cutsceneActive || this.dialogService.hasOpenDialogs()) return;
        this.askedDisplayName = unfit;
        this.dialogBusy = true;
        this.dialogService
            .openDialog(DISPLAY_NAME_DIALOG, { data: { current, unfit } }, { prompt: true })
            .closed.subscribe(() => (this.dialogBusy = false));
    }

    /**
     * Named stage waypoints, resolved from the LIVE map at play time — the
     * station table is re-anchored from the Tiled object layer on create, so
     * scripts survive hub redesigns (the answer to "what if a new shop opens
     * where the actors used to walk"). `gate` is where Set Out opens
     * (`storyGatePoint`): a cast walked to it ends on the gate, not beside it.
     */
    private storyWaypoint(name: 'gate' | 'spawn', dx = 0, dy = 0): StagePoint {
        if (name === 'spawn') {
            return {
                x: this.descriptor.spawnDefault.x + dx,
                y: this.descriptor.spawnDefault.y + dy,
            };
        }
        const point = storyGatePoint(this.layout, this.stationAt(name));
        return { x: (point?.x ?? 300) + dx, y: (point?.y ?? 150) + dy };
    }

    /** Live position of a manned station's NPC (cutscene reaction targets). */
    private stationNpcAt(key: string): StagePoint | null {
        const station = this.stations.find(s => s.key === key && s.npcId);
        return station ? this.stationPoint(station) : null;
    }

    /** Hide/show a station's static NPC while a staged twin acts for it. */
    private setStationNpcVisible(key: string, visible: boolean): void {
        const sprites: DistrictStationNpc | undefined = this.stationNpcs.get(key);
        sprites?.sprite.setVisible(visible);
        sprites?.shadow.setVisible(visible);
    }

    /**
     * One-shot hub story beats (doc 15 Act 1), highest-priority first and
     * ONE per hub entry — the square breathes between scenes, and vignettes
     * never stack onto plot beats.
     *
     * Which beat is next is the story director's call (doc 35 §2): the square
     * raises `hub-enter` and plays the beat it is handed, if that beat's home
     * is here. The campaign registry declares the same order the old `if`
     * chain had (Team Alakazam, the bell, the charter, the plot; the
     * awakening that used to lead it, and the lost child's plea after it, are
     * the beach's now, `BeachIntroScene`; the square only sends a rescue that
     * is still owed its thanks home, `PlotScene`).
     * What stays with the scene is what the registry cannot express: whether
     * there is a cast to stage a beat with, and the Team Alakazam story flag.
     *
     * Resolves with the beat it played, or null when this entry had none.
     */
    private async maybePlayStoryCutscenes(): Promise<string | null> {
        const visitId = this.hubVisitId;
        const generation = this.db.saveGeneration;
        const account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const alive = () => visitId === this.hubVisitId && this.scene.isActive() &&
            this.db.saveGeneration === generation && this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn;
        try {
            await this.progress.whenLoaded();
            // The cold open and the lost child's plea are on the beach, and
            // the menu and the quiz send a save that owes either there before
            // it ever reaches the square. One that arrives here anyway (a save
            // from the old order, which met the plea in the square; a legacy
            // save that only now has a Partner; a debug reset) is sent on, and
            // this entry plays nothing. Two exceptions keep the plea's owed
            // player in town: the walk in from a plea that could not be asked,
            // and a party, which the parent asks to come back alone
            // (`act1.tutorial`). Neither is offered a story quest until the
            // rescue is recorded (`availableStoryQuests`).
            if (!alive()) return null;
            const owed = await beachOwed(this.storyState, this.save);
            if (!alive()) return null;
            const company = this.session.isActive() && this.session.hasCompany();
            if (owed === 'awakening' || (owed === 'plea' && !company && !this.pleaUnanswered)) {
                void this.transitionTo(Scenes.BeachIntro);
                return owed === 'awakening' ? INTRO_BEAT : TUTORIAL_BEAT;
            }
            // Full cast (hero + Partner). Null pre-quiz or on partner-less
            // legacy saves — partner-driven scenes wait for it.
            const castScript = await this.buildStoryScript();
            // Without a Partner the director is not asked: what it hands the
            // square is written for the Partner, and the two beats the leader
            // stand-in can play keep the gates they had before the director
            // (`castlessHubBeat`).
            const due = castScript ? await this.raiseStoryMoment({ kind: 'hub-enter' }) : null;
            const beat = castScript ? due?.beat.id : await this.castlessHubBeat();
            const script = castScript ?? (await this.buildLeaderStandInScript());
            if (!beat || !script) return null;

            // Every scene below is scored as this beat (`story-score.config.ts`).
            return await this.playingBeat(beat, async (): Promise<string | null> => {
                switch (beat) {
                    case 'act1.tutorial': {
                        const found = await this.save.getStoryFlag('tutorial-child-found');
                        if (!alive()) return null;
                        if (found) {
                            // The rescue is settled at home now (owner playtest
                            // 2026-10-17): the family thanks the team there, pays
                            // the reward and records this beat (`PlotScene`'s
                            // `maybeThankForRescue`). The dungeon goes straight
                            // home; a save that lands here instead (a plot grant
                            // that failed there, a reload, the old order's
                            // unthanked save) is given its plot and sent on, and
                            // this entry plays nothing. The beat stays due until
                            // the thanks has played.
                            await this.homeDeeds.grantTutorialPlot(alive);
                            if (!alive()) return null;
                            await this.transitionTo(Scenes.Plot);
                            return beat;
                        }
                        // Not found yet: the plea is the beach's. The square only
                        // gets here with a party, or on the walk in from a plea
                        // that could not be asked.
                        if (this.session.isActive() && this.session.hasCompany() && !this.tutorialPartyDeferred) {
                            this.tutorialPartyDeferred = true;
                            await this.playTutorialPartyPlea(script);
                        }
                        return null;
                    }
                    case 'act1.alakazam-sighting':
                        // The scene's own one-shot flag predates the beat and is
                        // still the gate it has always checked.
                        if (await this.save.getStoryFlag('team-alakazam-intro')) return null;
                        await this.playTeamAlakazam(script);
                        await this.save.setStoryFlag('team-alakazam-intro');
                        await this.recordStoryBeat(due, beat);
                        await this.refreshGuildWaiting();
                        return beat;
                    case 'act1.vignette-bell':
                        await this.playVignetteBell(script);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'square.charter':
                        await this.playCharter(script);
                        await this.recordStoryBeat(due, beat);
                        // The recovered charter opens the Team Log, once, right here
                        this.openSimpleDialog(TeamLogDialogComponent);
                        return beat;
                    case 'square.plot':
                        await this.playPlotGrant(script);
                        await this.recordStoryBeat(due, beat);
                        // The campsite exists from this moment (home.config tier 0).
                        // Through HomeDeedsService because the stamp is no longer one
                        // write: it carries an unlock-ledger row with it, and the heal
                        // path has to produce the identical save.
                        await this.homeDeeds.grantPlot();
                        this.openPlotRoad();
                        await this.transitionTo(Scenes.Plot);
                        return beat;
                    case 'act2.jirachi-day-1':
                    case 'act2.jirachi-day-2':
                    case 'act2.jirachi-day-3':
                    case 'act2.jirachi-day-5':
                    case 'act2.jirachi-day-6': {
                        // Jirachi's Week (doc 68 §2.6): the day's scene, the
                        // first square entry on or after the game day it
                        // unlocked. The director hands it out only on a day its
                        // clock allows; days 4 (the Landing's festival) and 7
                        // (Wish Cave) have homes of their own.
                        const day = jirachiDayOf(beat);
                        if (day === null || !isBuiltJirachiDay(day)) return null;
                        await this.playJirachiWeekDay(day, script);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'act2.team-alakazam':
                        // A2-0b (doc 68 §2.2): they walk in by the gate.
                        await this.playAct2Square('teamAlakazam', ctx => playTeamAlakazamAgain(ctx), script);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act2.rascal-heist': {
                        // A2-2c (doc 68 §2.4): the heist, then "after them?".
                        const answer = await this.playAct2Square('heist', ctx => playRascalHeist(ctx), script);
                        await this.recordStoryBeat(due, beat);
                        if (answer === 'go' && alive()) await this.launchStoryRun(RASCAL_CHASE_ID);
                        return beat;
                    }
                    case 'act2.two-weathers': {
                        // A2-3a (doc 68 §2.5): the square wears the weather the lines
                        // describe before the first line, today's, or the rain the
                        // lines fall back on when the story has no game day to read.
                        const weather = (await this.storyDirector.squareWeather()) ?? 'rain';
                        if (!alive()) return null;
                        this.twoWeathersSaid = weather;
                        await this.refreshSquareWeather();
                        await this.playAct2Square(null, ctx => playTwoWeathers(ctx, weather), script, ACT2_SHORE_DEX_NOS, twoWeathersAnimations(script));
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'act2.clash':
                        // A2-3d (doc 68 §2.5): told over the Sealed Coast painting; the weathers stop.
                        await this.playAct2Square(null, ctx => playClash(ctx), script, ACT2_SHORE_DEX_NOS, CLASH_ANIMATIONS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act2.old-well': {
                        // A2-5d (doc 68 §2.7): the act finale, then the act card (§3.6).
                        const keptBellPromise = (await this.storyState.getChoice(BELL_CHOICE_ID)) === 'ask';
                        // The scene pans to the well: draw it first (the entry's own refresh runs after the beat).
                        await this.refreshOldWell();
                        if (!alive()) return null;
                        // Only the pair are on stage (`playAct2Square` adds their portraits).
                        const reply = await this.playAct2Square(
                            null,
                            ctx => playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise }),
                            script,
                            [],
                            oldWellAnimations(script),
                        );
                        if (!alive()) return null;
                        if (reply) await this.storyState.setChoice(WELL_REPLY_CHOICE.id, reply);
                        // The well's first visit: the Charter row's own beat.
                        await this.storyState.markBeat(getTownFeature('oldwell').beat);
                        await this.recordStoryBeat(due, beat);
                        if (alive()) this.openSimpleDialog(ActCompleteDialogComponent, ACT2_COMPLETE_CARD);
                        return beat;
                    }
                    case KECLEON_DINNER_BEAT:
                        // A2-5e (doc 68 §2.7): the epilogue, the entry after the act card.
                        await this.playAct2Square(null, ctx => playKecleonDinner(ctx), script, ACT2_DINNER_DEX_NOS, kecleonDinnerAnimations(script));
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    // ─── Act 3 (doc 70), Movements 0 to 3 ───
                    case 'act3.square-skips': {
                        // A3-0a: the brothers' variant reads the Act 2 dinner (doc 70 §3);
                        // the skip stands each brother at the other's counter.
                        const dinner = await this.storyState.hasBeat(KECLEON_DINNER_BEAT);
                        if (!alive()) return null;
                        await this.playAct2Square(null, ctx => playSquareSkips(ctx, { dinner }), script, ACT3_SQUARE_DEX_NOS, act3SquareAnimations('skips'));
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'act3.briefing':
                        // A3-0b: Team Alakazam by the gate; the Refrain is named.
                        await this.playAct2Square(null, ctx => playRefrain(ctx), script, ACT3_SQUARE_DEX_NOS, act3SquareAnimations('refrain'));
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act3.halfturn':
                        // A3-1a: Lapras ferries the team across. Told on
                        // Halfturn's own map: the square hands it off, and the
                        // village plays it, records the beat and sends the
                        // player back here (`HalfturnScene`). Over the Halfturn
                        // painting, here, only when the village's own painting
                        // will not load.
                        if (await this.handOffRegionStory({ beat: ACT3_BEATS.halfturn }, alive)) return beat;
                        await this.playAct2Square(null, ctx => playHalfturn(ctx), script, ACT3_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act3.offer': {
                        // A3-2a: the refusal, in the Partner's words (`refusal`).
                        // Told on the Temporal Tower summit set (doc 70 §14
                        // item 4): the square hands it off with the well's
                        // reply, and the set plays it, saves the refusal,
                        // records the beat and sends the player back here
                        // (`TemporalSummitScene`). Over the door-of-dusk
                        // painting, here, only when the set's painting will
                        // not load.
                        const said = await this.storyState.getChoice(WELL_REPLY_CHOICE.id);
                        if (!alive()) return null;
                        const wellReply = (REFUSAL_WELL_LINES as readonly string[]).includes(said ?? '') ? (said as WellReply) : null;
                        if (await this.handOffRegionStory({ beat: ACT3_BEATS.offer, wellReply }, alive)) return beat;
                        const refusal = await this.playAct2Square(null, ctx => playHourBefore(ctx, { wellReply }), script, ACT3_SQUARE_DEX_NOS);
                        if (!alive()) return null;
                        if (refusal) await this.storyState.setChoice(REFUSAL_CHOICE.id, refusal);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'act3.long-walk': {
                        // A3-2b: the first dusk after the refusal (the director's clock
                        // decided). It is told at the Skyreach waystation, where it
                        // happens: the square fades and hands off, and the waystation
                        // plays it on arrival and records the beat once it has ended
                        // (`SkyreachStepsScene`). A scene that fails or is left records
                        // nothing, so the next entry hands off again.
                        const ember = await this.storyState.getChoice('faraway-ember');
                        if (!alive()) return null;
                        const night = isNightAt(this.storyClock.now());
                        await this.handOffRegionStory({ beat: ACT3_BEATS.longWalk, night, tookEmber: ember === 'take' }, alive);
                        return beat;
                    }
                    case 'act3.empty-post': {
                        // A3-3a: Zangoose keeps the post from here (doc 70 §14 item 6).
                        const rascalReport = await this.rascalReport();
                        if (!alive()) return null;
                        await this.playAct2Square(null, ctx => playEmptyPost(ctx, { rascalReport }), script, ACT3_SQUARE_DEX_NOS, act3SquareAnimations('emptyPost'), () => this.restagePartyPost('zangoose'));
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'act3.stash': {
                        // A3-3b: told on Team Rascal's hideout set, with
                        // `rascal-report` handed over for Magnemite in the
                        // doorway: the square hands it off, and the set plays
                        // it, records the beat and sends the player back here
                        // (`HideoutSetScene`). Over the `hideout` painting,
                        // here, only when the set's own painting will not load.
                        const rascalReport = await this.rascalReport();
                        if (!alive()) return null;
                        if (await this.handOffRegionStory({ beat: ACT3_BEATS.stash, rascalReport }, alive)) return beat;
                        await this.playAct2Square(null, ctx => playStash(ctx, { rascalReport }), script, ACT3_SQUARE_DEX_NOS, stashAnimations(script));
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'act3.chime': {
                        // A3-3d is the Skyreach story run (`story-runs.config.ts`);
                        // its beat is played by Chime's fall, not here. In a
                        // party a "go" starts it for the whole party (doc 68 §3.8).
                        const answer = await this.playAct2Square(null, ctx => playChimeClimbOffer(ctx), script, ACT3_SQUARE_DEX_NOS);
                        if (answer === 'go' && alive()) await this.launchStoryRun(SKYREACH_BELL_ID);
                        return null;
                    }
                    case 'act3.nib': {
                        // A3-4a: Nib's name, and the one it is given (`nib-nickname`).
                        // Told on the hideout set as A3-3b is; the set records
                        // the nickname and then the beat, as this does over the
                        // painting.
                        if (await this.handOffRegionStory({ beat: ACT3_BEATS.nib }, alive)) return beat;
                        const nickname = await this.playAct2Square(null, ctx => playNib(ctx), script, ACT3_SQUARE_DEX_NOS);
                        if (!alive()) return null;
                        if (nickname) await this.storyState.setChoice(NIB_NICKNAME_CHOICE.id, nickname);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    // ─── Act 3 (doc 70), Movements 4 to 7 and the epilogue ───
                    // A3-4b is not here: it is four board jobs, and the last
                    // one's claim records it (`story-quests.ts`, #6490).
                    case 'act3.grief-talk': {
                        // A3-4e: that night; the lead-in reads `yveltal-question`.
                        const question = await this.storyState.getChoice(YVELTAL_QUESTION_CHOICE_ID);
                        if (!alive()) return null;
                        await this.playAct2Square(null, ctx => playGriefTalk(ctx, { question }), script, ACT3_NORTH_DEX_NOS, griefTalkAnimations(script));
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'act3.the-road-north':
                        // A3-7a: the Observatory; both dragon doors open. Told
                        // on the Observatory's own map: the square hands it
                        // off, and the camp plays it, records the beat and
                        // sends the player back here (`ObservatoryScene`). Over
                        // the Observatory painting, here, only when the camp's
                        // own painting will not load.
                        if (await this.handOffRegionStory({ beat: ACT3_BEATS.theRoadNorth }, alive)) return beat;
                        await this.playAct2Square(null, ctx => playObservatory(ctx), script, ACT3_NORTH_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act3.charizard-goes': {
                        // A3-7c: `north-dragon` is the dragon whose beat played
                        // (only one can: each excludes the other). Recorded
                        // here before the scene, which reads it; told on the
                        // Observatory's map as A3-7a is.
                        const dragon = await this.northDragon();
                        if (!alive()) return null;
                        await this.storyState.setChoice(NORTH_DRAGON_CHOICE_ID, dragon);
                        if (await this.handOffRegionStory({ beat: ACT3_BEATS.charizardGoes, dragon }, alive)) return beat;
                        await this.playAct2Square(null, ctx => playCharizardGoes(ctx, { dragon }), script, ACT3_NORTH_DEX_NOS, CHARIZARD_GOES_ANIMATIONS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'act3.map': {
                        // A3-7e: the act finale, and the act card over
                        // Tyranitar's walk home on the summit (doc 70 §14
                        // item 14): `playMap` calls `actCard` as the walk
                        // starts and holds the painting until it closes.
                        // Recorded first, then the card, as before.
                        const act4 = storyCampaign('act4');
                        const card = act3CompleteCard(act4 !== undefined && act4.released !== false);
                        let carded = false;
                        const actCard = async (): Promise<void> => {
                            carded = true;
                            await this.recordStoryBeat(due, beat);
                            if (alive()) await this.openDialogUntilClosed(ActCompleteDialogComponent, card);
                        };
                        await this.playAct2Square(null, ctx => playMap(ctx, { actCard }), script, ACT3_NORTH_DEX_NOS);
                        // The scene never reached the walk (`runStoryScene`
                        // resolved without playing it): record and open
                        // the card over the square, as before.
                        if (!carded) {
                            await this.recordStoryBeat(due, beat);
                            if (alive()) this.openSimpleDialog(ActCompleteDialogComponent, card);
                        }
                        return beat;
                    }
                    // §10.1's letter and charter are the board's notices
                    // (#6490): their buttons play them here, through
                    // `playBoardBeat`, never a square entry.
                    // ─── Act 4 (doc 71), Movements 0 to 2 (the square's share) ───
                    case 'act4.two-seats':
                        // A4-0a: Tyranitar on the stone, the map's margin note.
                        await this.playAct2Square(null, ctx => playTwoSeats(ctx), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act4.harrowfield':
                        // A4-1a, the shrine carrot (Calyrex reads the beat). Told
                        // on Harrowfield's own map: the square hands it off, and
                        // the village plays it, records the beat and sends the
                        // player back here (`HarrowfieldScene`). Over the
                        // Harrowfield painting, here, only when the village's own
                        // painting will not load.
                        if (await this.handOffRegionStory({ beat: ACT4_BEATS.harrowfield }, alive)) return beat;
                        await this.playAct2Square(null, ctx => playHarrowfield(ctx), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act4.hold-it':
                        // A4-1c: that night, the bell offered and kept.
                        await this.playAct2Square(null, ctx => playHoldIt(ctx), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act4.lastlight':
                        // A4-2a: the farthest lamp, Kirlia's board. Told on
                        // Lastlight's own map: the square hands it off, and the
                        // outpost plays it, records the beat and sends the
                        // player back here (`LastlightScene`). Over the
                        // Lastlight painting, here, only when the outpost's own
                        // painting will not load.
                        if (await this.handOffRegionStory({ beat: ACT4_BEATS.lastlight }, alive)) return beat;
                        await this.playAct2Square(null, ctx => playLastlight(ctx), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act4.masks':
                        // After the third Path: Kirlia sends the team to the
                        // ogre's forest. Told on Lastlight's map as A4-2a is.
                        if (await this.handOffRegionStory({ beat: ACT4_BEATS.masks }, alive)) return beat;
                        await this.playAct2Square(null, ctx => playMasks(ctx), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    // ─── Act 4 (doc 71), Movements 4 to 6 and the epilogue ───
                    case 'act4.walk': {
                        // A4-4b: the game day after the festival; the Chasm's door.
                        const tookEmber = (await this.storyState.getChoice('faraway-ember')) === 'take';
                        if (!alive()) return null;
                        await this.playAct2Square(null, ctx => playWalk(ctx, { tookEmber }), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'act4.unbinding':
                    case 'act4.farewell':
                        // Played on the Chasm's last floor by Pecharunt's scene
                        // (`alsoPlays`). Due here only when a client lost the
                        // write between Pecharunt's beat and these: recorded, so
                        // the act never waits on a scene it already showed.
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    case 'act4.three-seats': {
                        // A4-6b, mid-credits: the hill, then the Return straight on when due.
                        const paidCharter = (await this.storyState.getChoice(ALAKAZAM_CHARTER_CHOICE.id)) === 'pay';
                        if (!alive()) return null;
                        await this.playAct2Square(null, ctx => playThreeSeats(ctx, { paidCharter }), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        // On a parked save (the story browser's slot, a Team Log
                        // replay) Three seats is its own point and the Return
                        // the next (report §8.3: the Return gets its own point),
                        // so each plays alone there. A player gets both at once.
                        if (!alive() || this.parkedSave.active()) return beat;
                        const next = await this.storyDirector.dueBeat('act4.return');
                        if (next && alive()) await this.playAct4Return(next, script, alive);
                        return beat;
                    }
                    case 'act4.return':
                        // A4-6c, on a later entry (the act's required clears came after the seats).
                        await this.playAct4Return(due, script, alive);
                        return beat;
                    case 'epilogue.names': {
                        // A4-7a: Nib's name back (`nib-name.ts` says "Nib" from here on).
                        const nickname = await this.storyState.getChoice(NIB_NICKNAME_CHOICE_ID);
                        const hadNickname = (NIB_NICKNAMES as readonly string[]).includes(nickname ?? '');
                        if (!alive()) return null;
                        // Told in the guild hall itself (`guild-hall-story.ts`), which
                        // records it and sends the player back here; over the
                        // `guild-hall` painting only when the hall's will not load.
                        if (await this.handOffGuildHallStory({ beat: NIB_NAME_RETURNED_BEAT, hadNickname }, alive)) return beat;
                        await this.playAct2Square(null, ctx => playNames(ctx, { hadNickname }), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'epilogue.post': {
                        // A4-7b: Chime asks for the party post back; it is Chime's again.
                        const raw = await this.storyState.getChoice(CHIME_VERDICT_CHOICE_ID);
                        const verdict = (CHIME_VERDICT_OPTIONS as readonly string[]).includes(raw ?? '') ? (raw as ChimeVerdict) : null;
                        if (!alive()) return null;
                        const answer = await this.playAct2Square(
                            null,
                            ctx => playPost(ctx, { verdict }),
                            script,
                            ACT4_SQUARE_DEX_NOS,
                            undefined,
                            () => this.restagePartyPost('chime'),
                        );
                        if (!alive()) return null;
                        await this.storyState.setChoice(CHIME_POST_CHOICE.id, answer ?? CHIME_POST_CHOICE.options[0]);
                        await this.recordStoryBeat(due, beat);
                        if (alive()) await this.restagePartyPost();
                        return beat;
                    }
                    case 'epilogue.evensong': {
                        // A4-7c: the last lantern, `blank-lantern` read once more.
                        const raw = await this.storyState.getChoice(BLANK_LANTERN_CHOICE.id);
                        const lantern = raw === 'name' || raw === 'song' || raw === 'fit' ? (raw as BlankLanternAnswer) : null;
                        if (!alive()) return null;
                        // Told in Evensong itself (`evensong-region-cutscene.ts`), which
                        // records it and sends the player back here; over the
                        // `partner-town-dusk` painting only when the town's will not load.
                        if (await this.handOffRegionStory({ beat: 'epilogue.evensong', lantern }, alive)) return beat;
                        await this.playAct2Square(null, ctx => playEvensong(this.act4Context(ctx), { lantern }), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return beat;
                    }
                    case 'epilogue.well': {
                        // A4-7d: Ho-Oh's cracked bell at the Old Well, only for a
                        // save that took the ember; recorded either way.
                        const tookEmber = (await this.storyState.getChoice('faraway-ember')) === 'take';
                        // The scene pans to the well and its bell: draw them first.
                        if (tookEmber) await this.refreshOldWell();
                        if (!alive()) return null;
                        if (tookEmber) await this.playAct2Square(null, ctx => playWell(ctx, { well: OLD_WELL_POINT }), script, ACT4_SQUARE_DEX_NOS);
                        await this.recordStoryBeat(due, beat);
                        return tookEmber ? beat : null;
                    }
                    case 'act2.rascal-chase': {
                        // The chase is a story run (`story-runs.config.ts`); its
                        // beat is played by the gang's fall, not here. In a party
                        // a "go" starts it for the whole party (doc 68 §3.8).
                        const answer = await this.playAct2Square(null, ctx => playRascalChaseOffer(ctx), script);
                        if (answer === 'go' && alive()) await this.launchStoryRun(RASCAL_CHASE_ID);
                        return null;
                    }
                    // The `square.pond` unlock scene went south with the pond (doc
                    // 32 §6 H3): it stages Whiscash at his own station, and that
                    // station is on the Landing's pier now, so `LandingScene` plays
                    // it on arrival there. Its home is that district, so the
                    // director never hands it to the square.
                }
                return null;
            });
        } catch (error) {
            this.crashReports.reportRejection('hub/story-cutscene')(error);
        }
        return null;
    }

    /** A Jirachi day in the square (`jirachi-week-cutscene.ts`). */
    private async playJirachiWeekDay(day: 1 | 2 | 3 | 5 | 6, script: StoryScript): Promise<void> {
        const week = await this.storyDirector.jirachiWeek();
        await this.runStoryScene(
            script,
            jirachiWeekDexNos(day, script),
            () =>
                playJirachiDay(day, {
                    scene: this,
                    stage: this.sceneStage!,
                    director: this.sceneDirector!,
                    script,
                    speciesName: s => this.storyState.speciesName(s),
                    say: lines => this.sayStory(lines),
                    stone: () => ({ ...this.layout.jirachiStone }),
                    southRoad: () => this.southRoadLanding(),
                    npcAt: key => this.stationNpcAt(key),
                    setStationNpcVisible: (key, visible) => this.setStationNpcVisible(key, visible),
                    setPlayerVisible: v => this.setPlayerVisible(v),
                    daysAway: week?.daysAway ?? null,
                    playScoreCue: () => this.playScoreCue(),
                    restoreTheme: () => this.musicService.crossfadeTo(this.mapMusic(), 1200),
                    restoreCamera: () => this.restoreCameraFollow(),
                }),
            jirachiWeekAnimations(day, script),
        );
    }

    /** One of Act 2's square scenes (`act2-square-cutscenes.ts`). */
    private async playAct2Square<T>(
        cast: 'teamAlakazam' | 'heist' | null,
        play: (ctx: Act3SquareContext) => Promise<T>,
        script: StoryScript,
        dexNos: readonly number[] = ACT2_SQUARE_DEX_NOS,
        animations?: CutsceneAnimationDecl,
        restagePost: () => Promise<void> = async () => undefined,
    ): Promise<T | undefined> {
        return this.runStoryScene(
            script,
            [...dexNos, script.cast.hero.dexNo, script.cast.partner.dexNo],
            () =>
                play({
                    scene: this,
                    stage: this.sceneStage!,
                    director: this.sceneDirector!,
                    script,
                    speciesName: s => this.storyState.speciesName(s),
                    say: lines => this.sayStory(lines),
                    waypoint: (name, dx, dy) => this.storyWaypoint(name, dx, dy),
                    npcAt: key => this.stationNpcAt(key),
                    stationAt: key => this.stationAt(key),
                    playerSprite: this.player.sprite,
                    facePlayer: direction => this.player.face(direction),
                    roadAt: name => this.roadLanding(name),
                    reducedMotion: () => this.effectiveReducedMotion(),
                    setPlayerVisible: v => this.setPlayerVisible(v),
                    playSfx: key => void this.battleSfx.play(key),
                    stone: () => ({ ...this.layout.jirachiStone }),
                    hill: () => ({ ...this.hillPoint }),
                    playSting: () => this.musicService.play(STORY_BGM.teamCharm, { fadeInMs: 600, crossfadeMs: 400 }),
                    playScoreCue: () => this.playScoreCue(),
                    playScoreOpening: () => this.playScoreOpening(),
                    stopMusic: fadeMs => void this.musicService.stop(fadeMs),
                    restoreTheme: () => this.musicService.crossfadeTo(this.mapMusic(), 900),
                    restoreCamera: () => this.restoreCameraFollow(),
                    setStationNpcVisible: (key, visible) => this.setStationNpcVisible(key, visible),
                    restagePost,
                    weatherSky: spec => weatherSkyTexture(this, this.sheetLoader, spec),
                    map: this.storyMap,
                    stash: this.stashLabels,
                }),
            animations ?? (cast ? act2SquareAnimations(cast) : []),
        );
    }

    /** Act 4's square context: the scene's own music and the bell (`Act4SquareContext`). */
    private act4Context(ctx: Act3SquareContext): Act4SquareContext {
        return {
            ...ctx,
            playMusic: track => this.musicService.play(track, { fadeInMs: 900, crossfadeMs: 900 }),
            playSfx: key => void this.battleSfx.play(key),
            announce: text => void this.storyAnnouncer.announce(text, 'polite'),
        };
    }

    /** A4-6c, the Return (personal), then Act 4's card. */
    private async playAct4Return(due: DueStoryBeat | null, script: StoryScript, alive: () => boolean): Promise<void> {
        const [rawVow, raikou] = await Promise.all([
            this.storyState.getChoice(THIRD_VOW_CHOICE_ID),
            this.storyState.getChoice('raikou-wait'),
        ]);
        if (!alive()) return;
        const vow = (THIRD_VOW_OPTIONS as readonly string[]).includes(rawVow ?? '') ? (rawVow as ThirdVow) : null;
        // Scored as the Return, also when it plays straight on from the seats.
        const crossing = await this.playingBeat('act4.return', () =>
            this.playAct2Square(
                null,
                ctx => playReturn(this.act4Context(ctx), { vow, raikouWaiting: raikou === 'forever', well: OLD_WELL_POINT }),
                script,
                ACT4_RETURN_DEX_NOS,
            ),
        );
        // The hero's answer in the kitchen (`return-crossing`): the Team Log reads it back.
        if (crossing && alive()) await this.storyState.setChoice(RETURN_CROSSING_CHOICE.id, crossing);
        await this.recordStoryBeat(due, 'act4.return');
        if (alive()) this.openSimpleDialog(ActCompleteDialogComponent, ACT4_COMPLETE_CARD);
    }

    /**
     * A board notice's beat, staged on the square (doc 70 §10.1, item 15,
     * #6490). The board has closed and handed over here
     * (`provideSquareBoardScenes`); `owns` is the board's visit, which a
     * scene change, a save swap or an account change ends. The scenes are
     * the ones a square entry used to push: Charizard's letter at the board,
     * the OVERDUE charter at Persian's bank, whose pay or leave and
     * `spendMoney` stay Persian's. Resolves true when the scene played to its
     * end; the board then records the beat with the director, so nothing here
     * marks it. The charter's answer (`alakazam-charter`) is recorded here,
     * as it always was.
     */
    async playBoardBeat(beat: string, owns: () => boolean): Promise<boolean> {
        const alive = () => owns() && this.scene.isActive();
        if (!alive() || this.cutsceneActive || !this.player) return false;
        const script = await this.buildStoryScript();
        if (!script || !alive()) return false;
        return this.playingBeat(beat, async (): Promise<boolean> => {
            switch (beat) {
                case CHARIZARD_LETTER_BEAT: {
                    // §10.1: the letter on the board, the morning after the card.
                    const dragon = await this.northDragon();
                    if (!alive()) return false;
                    await this.playAct2Square(null, ctx => playCharizardLetter(ctx, { dragon }), script, ACT3_NORTH_DEX_NOS);
                    return alive();
                }
                case OVERDUE_CHARTER_BEAT: {
                    // §10.1: the OVERDUE charter, settled at Persian's bank.
                    const money = (await this.save.getProfile()).money ?? 0;
                    if (!alive()) return false;
                    const answer = await this.playAct2Square(
                        null,
                        ctx => playCharter(ctx, { canPay: money >= CHARTER_FEE, charge: () => this.save.spendMoney(CHARTER_FEE) }),
                        script,
                        ACT3_NORTH_DEX_NOS,
                    );
                    if (!alive()) return false;
                    await this.storyState.setChoice(ALAKAZAM_CHARTER_CHOICE.id, answer ?? 'leave');
                    return alive();
                }
                default:
                    return false;
            }
        });
    }

    /**
     * The dragon the team asked at A3-7b (`north-dragon`): recorded by A3-7c
     * from the beat that played; Reshiram when neither has (a dev jump).
     */
    private async northDragon(): Promise<NorthDragon> {
        const recorded = await this.storyState.getChoice(NORTH_DRAGON_CHOICE_ID);
        if (recorded === 'reshiram' || recorded === 'zekrom') return recorded;
        return (await this.storyState.hasBeat('act3.zekrom')) ? 'zekrom' : 'reshiram';
    }

    /** `rascal-report` (A2-2c), as Act 3's scenes read it. */
    private async rascalReport(): Promise<RascalReport | null> {
        const said = await this.storyState.getChoice(RASCAL_REPORT_CHOICE_ID);
        return said === 'report' || said === 'let' ? said : null;
    }

    /**
     * Chime or Zangoose at the party post (doc 70 §14 item 6): set the row's
     * keeper from this save's beats. Per-client; the post's dialog (Play
     * Together) is the station's and does not change. True when it changed.
     */
    private async applyPartyPostKeeper(force?: PartyPostKeeper): Promise<boolean> {
        const [handed, returned] = force
            ? [false, false]
            : await Promise.all([
                  this.storyState.hasBeat(PARTY_POST_HANDOVER_BEAT),
                  this.storyState.hasBeat(PARTY_POST_RETURN_BEAT),
              ]);
        const keeper = PARTY_POST_KEEPERS[force ?? partyPostKeeper(beat => (beat === PARTY_POST_HANDOVER_BEAT ? handed : returned))];
        const index = this.stations.findIndex(station => station.key === CHIME_POST_STATION);
        if (index < 0 || this.stations[index].npcId === keeper.npcId) return false;
        this.stations[index] = { ...this.stations[index], npcId: keeper.npcId, npcName: keeper.species };
        return true;
    }

    /** After A3-3a, mid-visit: the post's new keeper behind the counter (the beat is recorded just after). */
    private async restagePartyPost(force?: PartyPostKeeper): Promise<void> {
        if (!(await this.applyPartyPostKeeper(force)) || !this.scene.isActive()) return;
        const station = this.stations.find(candidate => candidate.key === CHIME_POST_STATION);
        if (station) await this.restageStationKeeper(station);
    }

    /**
     * A story run started from the gate's Story tab (R74): the Back Lanes
     * after "Not tonight", the climb after "Not yet". As from the square, in
     * a party it is the party's run (`launchStoryRun`).
     */
    private async launchStoryRunFromGate(id: string): Promise<void> {
        if (await this.offerUnfinishedRunFirst(id)) return;
        await this.launchStoryRun(id);
    }

    /**
     * A story run from the square, through the gate's own handoff
     * (Square → Dungeon). A run of it already parked (a reload, a Rest) is
     * resumed rather than started over (R73): a fresh run's first quicksave
     * would overwrite it, and the player asked for the same chase.
     * `parked` is the board's Resume, which already holds the state.
     *
     * With company it is the party's run (doc 68 §3.2 item 5b): the run
     * start goes out through `startPartyRun`, a resume on its parked floor,
     * and every member follows (`followPartyRun`), from the square's offer
     * and the gate's Story tab alike.
     */
    private async launchStoryRun(id: string, parked?: PmdRunState): Promise<void> {
        const state = parked ?? (await this.db.listRunStates()).find(candidate => candidate.dungeonId === id);
        if (state && (await this.sentHomeLeads(state))) return;
        if (!this.run.startStoryRun(id, state?.runSeed)) return;
        if (state && (await this.resumeWithParty('start'))) return;
        const resumeFloor = state ? Math.min(state.floorNumber, this.run.totalFloors()) : null;
        if (state && resumeFloor !== null) this.run.setResume(parkedRunResume(state, resumeFloor));
        await this.packForRun(state);
        if (this.session.isActive() && this.session.hasCompany()) {
            await this.startPartyRun(id, resumeFloor !== null ? { floor: resumeFloor } : undefined, { parked: state });
            if (state && (await this.resumeWithParty('announced'))) return;
        } else {
            await this.settleFloorBoosts({ parked: state });
        }
        await this.changeScene();
    }

    /** Where coming up the south road lands, on the live layout: the Week's day 5 starts Whiscash there. */
    private southRoadLanding(): StagePoint {
        return this.roadLanding('south') ?? { x: this.descriptor.spawnDefault.x, y: this.descriptor.spawnDefault.y };
    }

    /** Where coming in by a road lands, on the live layout; null when the square has no such road. */
    private roadLanding(name: string): StagePoint | null {
        const point = this.layout.roads.find(candidate => candidate.name === name)?.returnSpawn;
        return point ? { x: point.x, y: point.y } : null;
    }

    /** The Old Well's look on this entry (`square-old-well.ts`); redrawn only when it changes. */
    private async refreshOldWell(): Promise<void> {
        const visitId = this.hubVisitId;
        const current = () => this.scene.isActive() && visitId === this.hubVisitId;
        try {
            const [listed, remembered] = await Promise.all([
                this.storyState.hasBeat(OLD_WELL_LISTED_BEAT),
                this.storyState.hasBeat(OLD_WELL_REMEMBERED_BEAT),
            ]);
            const look = oldWellLook({ listed, remembered });
            if (!current()) return;
            void this.refreshCrackedBell(look, current);
            if (look === this.oldWellLook) return;
            this.oldWellLook = look;
            this.oldWell?.destroy();
            this.oldWell = undefined;
            const well = await mountOldWell(this, this.sheetLoader, look, () => current() && this.oldWellLook === look);
            if (!well) return;
            if (!current() || this.oldWellLook !== look) {
                well.destroy();
                return;
            }
            this.oldWell = well;
            // The well's rim: the walker bumps into it rather than through it.
            // The art's box, not the image's: the stand-in is scaled into it.
            this.addSolidRect(oldWellFootprint(OLD_WELL_ART.h));
        } catch (error) {
            this.crashReports.reportRejection('hub/old-well')(error);
        }
    }

    /** Ho-Oh's cracked bell on the well, from the walk on, when the team took it (A4-4b). Drawn once. */
    private async refreshCrackedBell(look: OldWellLook, current: () => boolean): Promise<void> {
        if (this.crackedBell) return;
        try {
            const [walked, ember] = await Promise.all([
                this.storyState.hasBeat(CRACKED_BELL_BEAT),
                this.storyState.getChoice('faraway-ember'),
            ]);
            if (!current() || this.crackedBell || !crackedBellHangs({ walked, tookEmber: ember === 'take', look })) return;
            const bell = await mountCrackedBell(this, this.sheetLoader, () => current() && !this.crackedBell);
            if (!bell) return;
            if (!current() || this.crackedBell) {
                bell.destroy();
                return;
            }
            this.crackedBell = bell;
        } catch (error) {
            this.crashReports.reportRejection('hub/cracked-bell')(error);
        }
    }

    /**
     * The chalk star on the crossroads stone (doc 71 §10, A4-7e): drawn once
     * Act 4's epilogue is complete, on Jirachi's spot (`SquareLayout.jirachiStone`),
     * which the Week left free. Drawn once a visit; taken down if the beat is
     * gone (the dev tools' story reset).
     */
    private async refreshChalkStar(): Promise<void> {
        const visitId = this.hubVisitId;
        const current = () => this.scene.isActive() && visitId === this.hubVisitId;
        try {
            const done = await this.storyState.hasBeat(CHALK_STAR_BEAT);
            if (!current()) return;
            const shown = chalkStarShown(new Set(done ? [CHALK_STAR_BEAT] : []));
            if (!shown) {
                if (this.chalkStar) {
                    this.interactables.remove(CHALK_STAR_KEY);
                    this.chalkStar.destroy();
                    this.chalkStar = undefined;
                }
                return;
            }
            if (this.chalkStar) return;
            const stone = this.layout.jirachiStone;
            this.chalkStar = mountChalkStar(this, stone);
            if (this.cutsceneActive) this.chalkStar.setVisible(false);
            this.addInteractable(chalkStarInteractable(stone));
        } catch (error) {
            this.crashReports.reportRejection('hub/chalk-star')(error);
        }
    }

    /**
     * The lantern wall (`square-lantern-wall.ts`, doc 92 §2.1): up from the
     * first festival's beat (`act2.jirachi-day-4`) on, with this save's own
     * lantern first, the town's, and the day's sample of other players' when
     * the panel has read it this game day (the square never reads it on
     * entry: doc 92 §5.4's one read a day is the panel's). Drawn again only
     * when what it shows changed; taken down when the beat is gone (the dev
     * tools' story reset).
     */
    private async refreshLanternWall(): Promise<void> {
        const visitId = this.hubVisitId;
        const current = () => this.scene.isActive() && visitId === this.hubVisitId;
        try {
            if (!(await this.lanternWall.wallStands())) {
                if (current()) this.takeDownLanternWall();
                return;
            }
            const [own, townsfolk] = await Promise.all([this.lanternWall.own(), this.lanternWall.townsfolk()]);
            if (!current()) return;
            const rows = lanternWallRows({ own, townsfolk, server: this.lanternWall.cachedWall() });
            const { texture, path } = LANTERN_WALL_SHEET;
            const art = await loadStoryImage(this, texture, path, BALANCE.lanternWall.readTimeoutMs);
            if (!current()) return;
            const drawn = JSON.stringify([art, rows]);
            if (this.lanternWallDrawn === drawn) return;
            this.takeDownLanternWall();
            if (art) this.standLanternWall(rows);
            else this.drawLanternWall(rows);
            // The frame's foot: the walker bumps into it rather than through it.
            this.lanternWallSolid = this.addSolidRect(lanternWallFootprint());
            this.addInteractable(lanternWallInteractable(art ? LANTERN_WALL_SHEET.frame.h : LANTERN_WALL_ART.h));
            this.lanternWallDrawn = drawn;
        } catch (error) {
            this.crashReports.reportRejection('hub/lantern-wall')(error);
        }
    }

    /** The wall as its art: the moon ring and its lanterns, lit by the town's dusk and lighting the square. */
    private standLanternWall(rows: readonly LanternWallRow[]): void {
        const scenery = new LanternWallScenery(this, {
            lanterns: hungLanterns(rows),
            // With the street lamps' own glow: under the crowns, over every walker.
            haloDepth: DISTRICT_DEPTHS.above - 0.25,
            duskMix: () => this.outdoorLightingFrame().duskMix,
            reducedMotion: () => this.effectiveReducedMotion(),
        });
        for (const sprite of scenery.images()) this.registerLightingArt({ sprite, kind: 'surface' });
        this.lanternWallScenery = scenery;
        this.lanternWallGlowOff = this.onFrame('update', (time: number) => scenery.update(time));
    }

    /** The wall drawn in code, while its sheet is not here. */
    private drawLanternWall(rows: readonly LanternWallRow[]): void {
        this.lanternWallArt = mountLanternWall(this, lanternWallSlots(rows));
        const day = BALANCE.lanternWall.dayGlow;
        const light = () => this.lanternWallArt?.glow.setAlpha(lanternWallGlow(this.outdoorLightingFrame().emissiveStrength, day));
        light();
        this.lanternWallGlowOff = this.onFrame('update', light);
    }

    /** Take the wall down: its art, collider, light and prompt. */
    private takeDownLanternWall(): void {
        if (!this.lanternWallArt && !this.lanternWallScenery) return;
        this.lanternWallGlowOff?.();
        this.lanternWallGlowOff = undefined;
        this.lanternWallArt?.frame.destroy();
        this.lanternWallArt?.glow.destroy();
        this.lanternWallArt = undefined;
        this.lanternWallScenery?.destroy();
        this.lanternWallScenery = undefined;
        this.lanternWallDrawn = undefined;
        this.lanternWallSolid?.destroy();
        this.lanternWallSolid = undefined;
        this.interactables.remove(LANTERN_WALL_KEY);
    }

    /**
     * Jirachi on the crossroads stone between the Week's scenes: up while
     * the Week runs (day 1 played, day 7 not), gone otherwise. Re-read on
     * every square entry, after the entry's story beat.
     */
    private async refreshJirachiSleeper(): Promise<void> {
        const visitId = this.hubVisitId;
        const current = () => this.scene.isActive() && visitId === this.hubVisitId;
        try {
            const week = await this.storyDirector.jirachiWeek();
            if (!current()) return;
            const wanted = week?.asleepOnStone === true;
            const lineKey = jirachiSleeperLineKey(week);
            if (!wanted || (this.jirachiSleeper && this.jirachiSleeperLine !== lineKey)) {
                if (this.jirachiSleeper) {
                    this.interactables.remove(JIRACHI_SLEEPER.key);
                    this.jirachiSleeper.destroy();
                    this.jirachiSleeper = undefined;
                    this.jirachiSleeperLine = undefined;
                }
                if (!wanted) return;
            }
            if (this.jirachiSleeper) return;
            const stone = this.layout.jirachiStone;
            const sleeper = await SquareSleeper.mount(
                this,
                // Its own spot on the stone, clear of the visitor, the keepers
                // and the townsfolk (`SquareLayout.jirachiStone`).
                { species: String(JIRACHI.dexNo).padStart(4, '0'), x: stone.x, y: stone.y, facing: 'down' },
                {
                    load: (spriteId, species, animations) =>
                        this.pokemonLoader.loadPokemon(this, spriteId, species, { animations }),
                    current,
                    reducedMotion: () => this.effectiveReducedMotion(),
                    zoom: () => this.cameras.main?.zoom ?? HUB_DESCRIPTOR.zoom,
                    translate: key => String(this.trans.instant(key)),
                    ...(this.layout.v5 ? { letterDepth: DISTRICT_DEPTHS.stationLabel - 1 } : {}),
                    identity: { ...JIRACHI_SLEEPER, lineKey },
                    fallback: false,
                },
            );
            if (!sleeper) return;
            if (!current() || this.jirachiSleeper) {
                sleeper.destroy();
                return;
            }
            this.jirachiSleeper = sleeper;
            this.jirachiSleeperLine = lineKey;
            if (this.cutsceneActive) sleeper.setVisible(false);
            this.addInteractable(sleeper.interactable());
        } catch (error) {
            this.crashReports.reportRejection('hub/jirachi-sleeper')(error);
        }
    }

    /**
     * Movement 3's weather over the square (doc 68 §2.5, §3.2 item 4): rain
     * or a hard sun by game day while the two weathers run, gone once the
     * Clash has played. Re-read on every square entry, and when the dev
     * tools pin a weather. The Two weathers scene's own (`twoWeathersSaid`)
     * stands in when the story's read has none.
     */
    private async refreshSquareWeather(): Promise<void> {
        const visitId = this.hubVisitId;
        try {
            if (this.squareWeatherWatchVisit !== visitId) {
                this.squareWeatherWatchVisit = visitId;
                this.watchSquareWeatherPin();
            }
            const weather = (await this.storyDirector.squareWeather()) ?? this.twoWeathersSaid ?? null;
            if (!this.scene.isActive() || visitId !== this.hubVisitId) return;
            if (this.squareWeatherLook?.look.weather === weather) return;
            this.takeDownSquareWeather();
            if (!weather) return;
            // Before the reveal it is up at once, behind the fade-in; after it
            // (a dev pin, a read that missed the cap, the Two weathers scene's
            // own) it crossfades in over the square.
            const look = mountSquareWeather(this, weather, {
                reducedMotion: this.effectiveReducedMotion(),
                fadeInMs: this.squareWeatherRevealed ? BALANCE.weatherCrossfadeMs : undefined,
            });
            const stopFrame = this.onFrame('update', (_time, delta) => look.update(delta));
            this.squareWeatherLook = { look, stopFrame };
        } catch (error) {
            this.crashReports.reportRejection('hub/square-weather')(error);
        }
    }

    private takeDownSquareWeather(): void {
        this.squareWeatherLook?.stopFrame();
        this.squareWeatherLook?.look.destroy();
        this.squareWeatherLook = undefined;
    }

    /**
     * The square's rare repeat stutter (doc 70 §3 A3-0a, §14 item 3): from
     * A3-0a until A3-2a, each square visit rolls once, from this client's own
     * save and a presentation roll (`Math.random`, never the gameplay
     * stream; nothing goes on the wire), whether it gets one stutter and
     * after what delay. Armed once per visit; leaving the square cancels it
     * (`resetVisitState`, `onShutdown`).
     */
    private async armSquareStutter(): Promise<void> {
        const visitId = this.hubVisitId;
        if (this.squareStutter?.visit === visitId) return;
        this.cancelSquareStutter();
        const record: NonNullable<HubWorldScene['squareStutter']> = { visit: visitId, outcome: 'none' };
        this.squareStutter = record;
        try {
            const plan = await this.storyDirector.squareStutterForVisit(Math.random);
            if (!plan || !this.scene.isActive() || visitId !== this.hubVisitId || this.squareStutter !== record) return;
            record.outcome = 'armed';
            record.timer = this.time.delayedCall(plan.delayMs, () => {
                this.fireSquareStutter(record).catch(this.crashReports.reportRejection('hub/square-stutter'));
            });
        } catch (error) {
            this.crashReports.reportRejection('hub/square-stutter')(error);
        }
    }

    /**
     * The visit's stutter is due. Never during a scene: when a cutscene, a
     * dialog or captured UI is up it is skipped for this visit, not queued.
     * The story is read again first, since A3-2a may have played in the
     * square since the roll.
     */
    private async fireSquareStutter(record: NonNullable<HubWorldScene['squareStutter']>): Promise<void> {
        record.timer = undefined;
        const current = () => this.squareStutter === record && record.visit === this.hubVisitId && this.scene.isActive();
        if (!current() || record.outcome !== 'armed') return;
        if (this.squareStutterBlocked()) {
            record.outcome = 'skipped';
            return;
        }
        const stillStuttering = await this.storyDirector.squareStutterActive();
        if (!current()) return;
        if (!stillStuttering) {
            record.outcome = 'over';
            return;
        }
        if (this.squareStutterBlocked()) {
            record.outcome = 'skipped';
            return;
        }
        record.outcome = 'playing';
        const look = playSquareStutter(this, {
            reducedMotion: this.effectiveReducedMotion(),
            interrupted: () => !current() || this.squareStutterBlocked(),
        });
        record.look = look;
        const how = await look.done;
        if (record.look === look) record.look = undefined;
        record.outcome = how;
    }

    /** A scene, a dialog, the menu or a focused field holds the screen: no stutter now. */
    private squareStutterBlocked(): boolean {
        return this.dialogBusy || this.cutsceneActive || this.departing || this.isUiCaptured() || this.hubMenu.open()
            || this.dialogService.hasOpenDialogs();
    }

    private cancelSquareStutter(): void {
        const record = this.squareStutter;
        if (!record) return;
        record.timer?.remove(false);
        record.timer = undefined;
        record.look?.cancel();
        record.look = undefined;
        if (record.outcome === 'armed') record.outcome = 'cancelled';
    }

    /** This visit's stutter, for specs and probes: which visit it was rolled for, and what it came to. */
    squareStutterReport(): { visit: number; outcome: SquareStutterOutcome } | null {
        const record = this.squareStutter;
        return record ? { visit: record.visit, outcome: record.outcome } : null;
    }

    /**
     * Redraw the square's weather when Dev tools → Time and previews moves
     * the pin, for this visit (armed by its first `refreshSquareWeather`).
     */
    private watchSquareWeatherPin(): void {
        let seen = this.storyDirector.squareWeatherPin();
        this.onFrame('update', () => {
            const pin = this.storyDirector.squareWeatherPin();
            if (pin === seen) return;
            seen = pin;
            void this.refreshSquareWeather();
        });
    }

    /**
     * The one beat a Partner-less square plays (see `maybePlayStoryCutscenes`):
     * the two whose scenes have no Partner lines, so the leader stands in for
     * both cast slots — under exactly the gates they had before the director.
     */
    private async castlessHubBeat(): Promise<string | null> {
        // A1-3 Team Alakazam: after Tiny Woods falls.
        if (
            this.progress.isCleared('tiny-woods') &&
            !(await this.save.getStoryFlag('team-alakazam-intro'))
        ) {
            return 'act1.alakazam-sighting';
        }
        // square.charter (doc 19): once the team is inducted.
        if (
            (await this.storyState.hasBeat('act1.guild-induction')) &&
            !(await this.storyState.hasBeat('square.charter'))
        ) {
            return 'square.charter';
        }
        return null;
    }

    /**
     * A1-3 Team Alakazam: after Tiny Woods falls. No Partner lines in the
     * scene, so partner-less legacy saves still get it — the leader stands
     * in for the cast slots the template never reads.
     */
    private async playTeamAlakazam(script: StoryScript): Promise<void> {
        await this.runStoryScene(
            script,
            TEAM_ALAKAZAM_DEX_NOS,
            () =>
                playTeamAlakazamIntro({
                    stage: this.sceneStage!,
                    director: this.sceneDirector!,
                    script,
                    speciesName: s => this.storyState.speciesName(s),
                    say: lines => this.sayStory(lines),
                    waypoint: (name, dx, dy) => this.storyWaypoint(name, dx, dy),
                    npcAt: key => this.stationNpcAt(key),
                    playerSprite: this.player.sprite,
                    playSfx: key => void this.battleSfx.play(key),
                    playSting: () =>
                        this.musicService.play(STORY_BGM.teamCharm, {
                            fadeInMs: 600,
                            crossfadeMs: 400,
                        }),
                    endSting: () => this.musicService.crossfadeTo(this.mapMusic(), 900),
                    restoreCamera: () => this.restoreCameraFollow(),
                    stairsAt: () => this.stationAt(GUILD_STAIRS_STATION),
                    lightStairs: () => { this.guildStairsLit = true; },
                    frameOn: (point, ms) => this.frameCameraOn(point, ms),
                }),
            teamAlakazamAnimations(),
        );
    }

    /** A story's camera to a point: a pan, or a cut under reduced motion (the tour's rule). */
    private async frameCameraOn(point: StagePoint, ms: number): Promise<void> {
        if (this.effectiveReducedMotion()) {
            const camera = this.cameras.main;
            camera.stopFollow();
            camera.centerOn(point.x, point.y);
            return;
        }
        await this.sceneDirector?.panTo(point, ms);
    }

    /** A1-6 vignette #1: hub entry after dungeon 4, plays once. */
    private async playVignetteBell(script: StoryScript): Promise<void> {
        // The bell's art loads with the cast's portraits and animations.
        const bellArt = loadVignetteBell(this);
        const picks = await this.runStoryScene(
            script,
            [script.cast.hero.dexNo, script.cast.partner.dexNo],
            () =>
                playVignetteBell({
                    scene: this,
                    stage: this.sceneStage!,
                    director: this.sceneDirector!,
                    script,
                    say: lines => this.sayStory(lines),
                    hillWaypoint: () => ({ ...this.hillPoint }),
                    setPlayerVisible: v => this.setPlayerVisible(v),
                    playEveningTheme: () => this.playScoreCue(),
                    crossfadeToHubTheme: () => this.musicService.crossfadeTo(this.mapMusic(), 1200),
                    restoreCamera: () => this.restoreCameraFollow(),
                    bellArt,
                }),
            vignetteBellAnimations(script),
        );
        const tone = picks?.[BELL_CHOICE_ID];
        if (tone) await this.storyState.setChoice(BELL_CHOICE_ID, tone);
    }

    /**
     * square.charter (doc 19): once the team is inducted, Ampharos finally
     * asks Kangaskhan for the founding ledger. No cast lines, so the leader
     * stand-in covers partner-less saves.
     */
    private async playCharter(script: StoryScript): Promise<void> {
        await this.runStoryScene(
            script,
            CHARTER_DEX_NOS,
            () =>
                playCharterScene({
                    stage: this.sceneStage!,
                    director: this.sceneDirector!,
                    script,
                    speciesName: s => this.storyState.speciesName(s),
                    say: lines => this.sayStory(lines),
                    npcAt: key => this.stationNpcAt(key),
                    setStationNpcVisible: (key, visible) =>
                        this.setStationNpcVisible(key, visible),
                    playSfx: key => void this.battleSfx.play(key),
                    restoreCamera: () => this.restoreCameraFollow(),
                }),
            charterAnimations(),
        );
    }

    /** square.plot (doc 22 §2): Persian grants the west-road plot. */
    private async playPlotGrant(script: StoryScript): Promise<void> {
        await this.runStoryScene(
            script,
            [...PLOT_GRANT_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
            () =>
                playPlotGrant({
                    director: this.sceneDirector!,
                    script,
                    speciesName: s => this.storyState.speciesName(s),
                    say: lines => this.sayStory(lines),
                    npcAt: key => this.stationNpcAt(key),
                    playerSprite: this.player.sprite,
                    playSfx: key => void this.battleSfx.play(key),
                    restoreCamera: () => this.restoreCameraFollow(),
                }),
        );
    }

    // ─── expeditions: parking, resuming and settling (doc 05 §4) ───

    /**
     * Hub expedition board (doc 05 §4 extension): EVERY parked run — story
     * dungeons and the pit — is listed for resume/abandon, so players can
     * switch modes and come back. "Later" keeps them all parked. The board
     * reopens after an abandon until the player resumes or dismisses.
     */
    private resolveFrozenRun(): Promise<void> {
        const visit = this.hubVisitId;
        const account = this.auth.accountVersion;
        if (this.frozenRunReview?.visit === visit && this.frozenRunReview.account === account) return this.frozenRunReview.promise;
        const slot = { visit, account, promise: Promise.resolve() };
        slot.promise = this.reviewFrozenRuns().finally(() => {
            if (this.frozenRunReview === slot) this.frozenRunReview = undefined;
        });
        this.frozenRunReview = slot;
        return slot.promise;
    }

    private async reviewFrozenRuns(): Promise<void> {
        const visit = this.hubVisitId;
        const account = this.auth.accountVersion;
        const alive = () => this.hubVisitId === visit && this.auth.accountVersion === account && this.scene.isActive();
        await this.awaitRejoinFollow();
        await this.entryTurnIns?.done;
        if (this.run.isActive() || !alive()) return;
        // An SOS offer a closed tab left between its writes is finished
        // before anything here resumes or settles its run.
        await this.rescueOffers.reconcile(() => this.auth.accountVersion === account);
        if (!alive()) return;
        for (;;) {
            let states = await this.db.listRunStates();
            if (!alive()) return;
            const rows: ExpeditionRow[] = [];
            const sosOpen = states.some(state => state.status === 'awaiting-rescue');
            if (sosOpen || states.some(state => state.walletAtCollapse)) {
                // A wallet still on its way into an SOS, or out of a run,
                // goes the rest of the way, and the rows are read again with
                // it, so each names what it holds (`save/sos-wallet.ts`).
                await this.save.holdSosWallets(() => this.auth.accountVersion === account);
                if (!alive()) return;
                states = await this.db.listRunStates();
            }
            if (!alive()) return;
            const mine = sosOpen ? await this.rescue.listMine() : [];
            if (!alive()) return;
            const retired: string[] = [];
            for (const state of states) {
                // A parked story run (R73) is kept while its scene is still
                // to play; one whose beat is already recorded is spent. A
                // dungeon this build no longer has cannot be rebuilt either.
                // Neither is cleared in silence any more: the row holds the
                // whole bag the run carried in (Discord 2026-12-09 and
                // 2026-12-10, `parked-run-guard.ts`).
                const reason = await this.parkedRunUnresumable(state);
                if (!alive()) return;
                if (reason) {
                    retired.push(...(await this.returnUnresumableRun(state, reason)));
                    if (!alive()) return;
                    continue;
                }
                if (state.status === 'awaiting-rescue') {
                    const rescueStatus = await this.resolveRescueStatus(state, mine);
                    if (!alive()) return;
                    if (rescueStatus === 'expired') continue; // penalty applied
                    if (rescueStatus === 'revived') {
                        // Its all-clear's thaw, finished: a parked run now
                        const thawed = await this.db.getRunState(state.dungeonId);
                        if (!alive()) return;
                        if (thawed) rows.push({ state: thawed });
                        continue;
                    }
                    const job = mine.find(job => job.id === state.rescueJobId);
                    rows.push({ state, rescueStatus, mayWithdraw: job?.postedByMe !== false,
                        rescueJob: job && { status: job.status, claimedByName: job.claimedByName, claimExpiresAt: job.claimExpiresAt,
                            createdAt: job.createdAt, startedAt: job.startedAt, releasableAt: job.releasableAt } });
                } else if (state.dungeonId === RAID_ID) {
                    rows.push({ state, name: this.parkedRaidName(state) });
                } else {
                    rows.push({ state });
                }
            }
            if (retired.length > 0) {
                await this.sayStory(retired);
                if (!alive()) return;
            }
            if (rows.length === 0) return;
            // The story run the player was in is what they came back for:
            // first on the board (R73).
            rows.sort((a, b) => Number(!!storyRun(b.state.dungeonId)) - Number(!!storyRun(a.state.dungeonId)));

            const ref = this.dialogService.open<
                ExpeditionBoardDialogComponent,
                ExpeditionBoardData,
                ExpeditionBoardResult
            >(ExpeditionBoardDialogComponent, { data: { rows }, disableClose: true });
            const result = await firstValueFrom(ref.closed);
            if (!alive() || !result) return; // Later — everything stays parked

            if (result.action === 'resume') {
                // An answered SOS (#2027): the rescued player may thank the
                // rescuer before heading back down. Asked here, once the
                // rescue is confirmed and the player has chosen to go on, and
                // never for a code rescue — it has no job for a gift to ride.
                const answered = rows.find(row => row.state === result.state);
                const rescued = answered?.rescueStatus === 'rescued' || result.rescuedBy !== undefined;
                if (rescued && result.state.rescueJobId != null) {
                    try {
                        // The SOS offer already went to the rescuer with the
                        // rescue; the picker says so and offers one more gift.
                        await this.rescueThanks.offer(
                            result.state.rescueJobId,
                            result.rescuedBy ?? answered?.rescueJob?.claimedByName ?? null,
                            result.state.rescueRewardItem ?? null,
                        );
                    } catch (error) {
                        this.crashReports.reportRejection('hub/rescue-thanks-offer')(error);
                    }
                    if (!alive()) return;
                }
                this.resumeParkedRun(result.state, rescued);
                return;
            }
            if (result.state.status === 'awaiting-rescue') {
                // The live expedition dialog awaits confirmed withdrawal before closing.
                await this.settleCollapse(result.state);
                if (!alive()) return;
                continue;
            }
            // Abandon: voluntary retreat — the run's locked loot banks to
            // STORAGE (other parked runs keep their own carried items) and
            // its locked money is finally credited
            await this.retireParkedRun(result.state);
        }
    }

    /**
     * Back into a parked run, by the path its kind takes: the Pit's copies,
     * the raid's week gate (a park from a past week is banked and retired,
     * never resumed), a story run's own def and boss scene, or an
     * expedition's dungeon. `rescued`: another team answered its SOS, so the
     * team comes back rested (`RunResume.rescued`).
     */
    private resumeParkedRun(state: PmdRunState, rescued = false): void {
        if (state.dungeonId === PIT_ID) {
            void this.launchFrozenPit(state);
        } else if (state.dungeonId === RAID_ID) {
            void this.launchFrozenRaid(state);
        } else if (storyRun(state.dungeonId)) {
            void this.launchStoryRun(state.dungeonId, state);
        } else {
            const def = getDungeonById(state.dungeonId);
            if (def) void this.launchFrozenRun(def, state, rescued);
        }
    }

    /**
     * One sent home on a run stays home until it ends (owner, 2026-12-29), so
     * it cannot lead it either: said here, and the run stays parked until
     * another leader is chosen. As an ally the dungeon leaves it in town
     * (`DungeonScene.withoutSentHome`).
     */
    private async sentHomeLeads(state: PmdRunState): Promise<boolean> {
        if (!state.sentHome?.length) return false;
        const leader = await this.save.getLeader();
        if (!leader || !state.sentHome.includes(leader.id)) return false;
        await this.sayStory([this.storyText('story.hub.parked.sent-home', { name: pokemonName(leader) })]);
        return true;
    }

    /** Why a parked run cannot come back (`unresumableReason`), or null when it can. */
    private async parkedRunUnresumable(state: PmdRunState): Promise<UnresumableReason | null> {
        const story = storyRun(state.dungeonId);
        return unresumableReason({
            story: !!story,
            storySpent: story ? await this.storyState.hasBeat(story.beat) : false,
            // The pit and the raid park under ids no registry dungeon has.
            // The raid was missing here once, so a Rest (or a reload) in it
            // came home to a board that deleted the park, and with it the
            // whole bag the run was carrying (dec7, 2026-12-06).
            special: state.dungeonId === PIT_ID || state.dungeonId === RAID_ID,
            knownDungeon: !!getDungeonById(state.dungeonId),
        });
    }

    /**
     * A parked run that cannot be resumed ends here, and what it carried
     * comes home first (`returnParkedGoods`: the bag to the home bag with
     * overspill to storage, the Poké to the wallet, then the row cleared).
     * Until 2026-12-09 this cleared the row and said nothing. Returns what
     * to tell the player (nothing when the run carried nothing).
     */
    private async returnUnresumableRun(state: PmdRunState, reason: UnresumableReason): Promise<string[]> {
        const { items, money } = await returnParkedGoods(state, {
            returnParkedItems: parked => this.save.returnParkedItems(parked, 'bag'),
            creditParkedRunMoney: parked => this.save.creditParkedRunMoney(parked),
            clearRunState: id => this.db.clearRunState(id),
        });
        if (items === 0 && money === 0) return [];
        const dungeon = this.runDisplayName(state.dungeonId);
        return [
            this.storyText(reason === 'story-spent' ? 'story.hub.parked.retired.spent' : 'story.hub.parked.retired.unknown', { dungeon }),
            ...(items > 0 ? [this.storyText('story.hub.parked.retired.items', { count: String(items) })] : []),
            ...(money > 0 ? [this.storyText('story.hub.parked.retired.money', { money: String(money) })] : []),
        ];
    }

    /**
     * Before a new entry into `targetId`: an unfinished run parked anywhere
     * else is offered first (`unfinishedRunBefore`). Its bag is in that run,
     * so setting out without a word sent the player down with whatever the
     * home bag still held, which reads as a bag lost.
     *
     * Three answers: Resume (the parked run, by its own path), Set out (the
     * new run; the parked one stays on the expedition board with its bag),
     * or the frame's close and Escape (neither: back in the square). Focus
     * opens on Set out, what the player had just chosen (owner 2026-12-27):
     * the saved run waits either way. The buttons keep their order, and a
     * press left over from the dialog before answers nothing
     * (`ConfirmGrace`). A saved Pit run is asked about in its own words. True
     * when the entry should not go ahead.
     */
    private async offerUnfinishedRunFirst(targetId: string): Promise<boolean> {
        const states = await this.db.listRunStates();
        // A row that cannot come back is the board's to retire at the next
        // square entry (`returnUnresumableRun`), not something to offer.
        const parked = unfinishedRunBefore(states, targetId);
        if (!parked || (await this.parkedRunUnresumable(parked))) return false;
        const dungeon = this.runDisplayName(parked.dungeonId);
        const target = this.runDisplayName(targetId);
        const { ref } = this.dialogService.ask(
            {
                title: this.storyText('story.hub.parked.unfinished.title'),
                body: this.storyText(parked.dungeonId === PIT_ID ? 'story.hub.parked.unfinished.body_pit' : 'story.hub.parked.unfinished.body', {
                    dungeon,
                    floor: String(parked.floorNumber),
                    count: String(parkedItemCount(parked)),
                }),
                note: this.storyText('story.hub.parked.unfinished.note', { target }),
                confirmLabel: this.storyText('story.hub.parked.unfinished.resume', { dungeon }),
                cancelLabel: this.storyText('story.hub.parked.unfinished.proceed', { target }),
                defaultTo: 'cancel',
            },
            { disableClose: false },
        );
        const answer = await firstValueFrom(ref.closed);
        if (answer === true) {
            this.resumeParkedRun(parked);
            return true;
        }
        return answer !== false;
    }

    /**
     * A parked run ended from town: its locked loot banks to STORAGE and its
     * locked money is credited, with a wallet it holds from its SOS or its Save & leave (each once per park, `returnParkedItems` and
     * `creditParkedRunMoney`), THEN the park is cleared. The park holds the run's whole bag, so a clear
     * without this loses every item in it.
     */
    private async retireParkedRun(state: PmdRunState): Promise<void> {
        await this.bankLootToStorage(state);
        await this.save.creditParkedRunMoney(state);
        await this.db.clearRunState(state.dungeonId);
        this.runNotes?.endedFromTown(state.dungeonId, state.runSeed);
    }

    /**
     * An SOS from before the wallet went down with the team holds none
     * (`sos-wallet.ts`), so one that ran out takes its loss from the purse.
     * It is settled before an arrival's jobs pay into that purse, or their
     * Poké would be part of the loss. The board's review settles every other.
     */
    private async settlePurseSos(alive: () => boolean): Promise<void> {
        const states = await this.db.listRunStates();
        for (const state of states) {
            if (state.status !== 'awaiting-rescue' || state.walletAtCollapse !== undefined) continue;
            if (!alive()) return;
            // One that cannot come back is the review's to retire.
            if (!(await this.parkedRunUnresumable(state))) await this.resolveRescueStatus(state);
        }
    }

    /** A parked raid's row name on the expedition board: "<boss> Raid". */
    private parkedRaidName(state: PmdRunState): string {
        const week = this.raidSchedule.current() ?? this.raidSchedule.localWeek();
        const boss = parkedRaidBoss(state, week);
        return boss
            ? this.storyText('set_out.event_panel.raid.name', { boss })
            : this.storyText('story.party.location.raid');
    }

    /**
     * Hold until a reload's rejoin can no longer take us underground (doc 52
     * §3.3 cause 1). The board lists the co-op run we reloaded out of as a
     * parked expedition, and both of its buttons are wrong while the party
     * is still in it: Resume solo-launches that run at OUR floor and
     * broadcasts a competing `runStart`, and a follow landing over the open
     * board used to close it as Later. At most the rejoin window plus the
     * whereabouts wait, and immediate when no rejoin is in flight.
     */
    private async awaitRejoinFollow(): Promise<void> {
        await this.rejoin.whenFollowSettled();
        const follow = this.rejoinFollow;
        if (!follow) return;
        try {
            await follow;
        } catch (error) {
            this.crashReports.reportRejection('hub/rejoin-follow')(error);
        } finally {
            if (this.rejoinFollow === follow) this.rejoinFollow = null;
        }
    }

    /** The collapse lands (doc 05 §4 rule 5): money cut, partial loot, run cleared. */
    private settleCollapse(state: PmdRunState): Promise<boolean> {
        const account = this.auth.accountVersion;
        return this.save.settleFrozenCollapse(state, () => this.auth.accountVersion === account);
    }

    /**
     * A run's locked items coming home go STRAIGHT to storage (2026-07-15):
     * the rank-capped bag can't absorb a whole expedition's haul, and run
     * items never had home-bag copies to merge with. Once per park, so
     * ending the run again after its row's delete failed banks nothing twice.
     */
    private async bankLootToStorage(state: PmdRunState): Promise<void> {
        await this.save.returnParkedItems(state, 'storage');
    }

    /**
     * Rescue lifecycle for one awaiting-rescue row (doc 05 §4): 'waiting'
     * keeps the row frozen, 'rescued' arms Continue, 'expired' applies the
     * collapse penalty and clears the run here. 'revived' is an SOS a friend's
     * all-clear answered, whose thaw was cut short and is finished now.
     */
    private async resolveRescueStatus(
        state: PmdRunState,
        mine?: RescueJob[],
    ): Promise<'waiting' | 'rescued' | 'expired' | 'revived'> {
        // An SOS that went out as a CODE (doc 16 tier 3) has no job row to
        // ask about and no expiry to run out: it is answered by a friend
        // typing an all-clear code back, whenever that happens. Waiting is
        // the only honest answer, and "Give up" on the expedition board is
        // how the player ends it.
        if (state.rescueCode && state.rescueJobId == null) return 'waiting';
        const jobs = mine ?? await this.rescue.listMine();
        const job = jobs.find(j => j.id === state.rescueJobId);
        if (job && (job.status === 'open' || job.status === 'claimed')) {
            return 'waiting';
        }
        if (job?.status === 'rescued') {
            // The wallet stays with the run until the player resumes it
            // (owner 2026-12-23, `SosWalletReturnService`).
            return 'rescued';
        }
        if (!job && state.rescueJobId != null) {
            return 'waiting'; // offline — ask the server again next visit
        }
        // Taken down by the player's own all-clear: never a loss
        const allClear = await this.rescueCodes.finishAllClear(state);
        if (allClear !== 'none') return allClear;
        // Expired (or deleted): the collapse lands now (§4 rule 5)
        const visit = this.hubVisitId;
        const account = this.auth.accountVersion;
        if (!(await this.settleCollapse(state))) return 'waiting';
        if (this.hubVisitId !== visit || this.auth.accountVersion !== account || !this.scene.isActive()) return 'expired';
        // Withdrawn (here or on another device) is not "expired", and an
        // offered item that came back says where it went.
        const withdrawn = job?.status === 'cancelled';
        const say = (key: string, params?: Record<string, string>) => this.storyText(key, params);
        const offered = state.rescueRewardItem ? this.itemText(state.rescueRewardItem) : null;
        const lost = sosPokeAtStake(state);
        const body = lost > 0
            ? say(withdrawn ? 'story.rescue.ended.withdrawn-body-held' : 'story.rescue.ended.expired-body-held', { money: String(lost) })
            : say(withdrawn ? 'story.rescue.ended.withdrawn-body' : 'story.rescue.ended.expired-body');
        await this.dialogService.confirm({
            title: say(withdrawn ? 'story.rescue.ended.withdrawn-title' : 'story.rescue.ended.expired-title'),
            body: body +
                (offered ? ` ${say('story.rescue.ended.offer-back', { item: offered })}` : ''),
            confirmLabel: say('story.rescue.ended.ok'),
            cancelLabel: say('story.rescue.ended.close'),
        });
        return 'expired';
    }

    /** Resume a parked pit run: the level-5 copies pick up where they rested. `fromGate`: the player set out for the Pit, so say it is the saved run. */
    private async launchFrozenPit(state: PmdRunState, fromGate = false): Promise<void> {
        const parkedOrder = parkedPitOrder(state);
        if (!pitOrderKnown(parkedOrder)) {
            // Parked by a newer build on a rule this one does not have: it
            // waits, bag and all, for a build that lays its floors.
            await this.sayStory([this.storyText('story.hub.pit.newer')]);
            return;
        }
        if (!(await this.pitPartyReady())) return;
        if (fromGate) await this.sayBackToSavedRun(this.runDisplayName(PIT_ID));
        this.run.startPitRun(state.runSeed, parkedOrder);
        if (await this.resumeWithParty('start')) return;
        await this.sayWhoCannotFollow();
        this.run.pitAdvanceTo(state.floorNumber);
        // Fresh items on the parked floors and the same coats, as any
        // resume (`launchFrozenRun`).
        this.run.rerollFloorContents();
        this.run.setResume({ ...parkedRunResume(state, state.floorNumber), pitParty: state.pitParty });
        await this.settleTrialPaid(state.floorNumber);
        this.run.returnToTrial();
        await this.settleFloorBoosts({ parked: state });
        if (this.session.isActive() && !this.parkedRunParty().overtaken()) {
            this.session.broadcastRunStart(PIT_ID, this.run.runSeed(), {
                runId: this.run.runInstanceId(),
                floor: state.floorNumber,
                ...this.floorExtras(state.floorNumber),
                ...floorTakenExtra(this.run, state.floorNumber),
                ...this.run.pitOrder(),
                // The trial it is still owed: everybody builds its arena
                ...(this.run.arrivesInArena() ? { arena: true as const } : {}),
            });
        }
        if (await this.resumeWithParty('announced')) return;
        void this.changeScene();
    }

    /**
     * The save's word on a trial the parked row does not say paid: the row's
     * mark is written after it (`DungeonScene.joinBossOnce`), and a trial that
     * paid is not fought again for nothing. A read that fails leaves the
     * trial, which asks the save again before it pays (`BossFloor`).
     */
    private async settleTrialPaid(floor: number): Promise<void> {
        if (!this.run.owesTrial(floor)) return;
        const coatSalt = this.run.coatSalt(floor);
        if (coatSalt === null) return;
        const paid = await this.save
            .wasBossTaken({ dungeonId: PIT_ID, runSeed: this.run.runSeed(), coatSalt, floor })
            .catch((error: unknown) => {
                this.crashReports.reportRejection('hub/trial-paid')(error);
                return false;
            });
        if (paid) this.run.noteBossTaken(floor);
    }

    /**
     * Resume a parked raid run. A raid that was quicksaved in a PREVIOUS week
     * is abandoned rather than resumed: the schedule has rotated, so the boss
     * waiting at floor 20 is no longer the one the save was made against.
     */
    private async launchFrozenRaid(state: PmdRunState): Promise<void> {
        if (await this.sentHomeLeads(state)) return;
        const week = await this.raidSchedule.resolve();
        const outcome = await resumeFrozenRaid(this.run, week, state, stale =>
            this.retireParkedRun(stale),
        );
        if (outcome === 'stale-week') {
            const carried = state.inventory.some(item => item.count > 0) || parkedRunPoke(state) > 0;
            await this.sayStory([
                this.storyText('story.hub.raid.stale.1'),
                this.storyText('story.hub.raid.stale.2', { boss: week.raid.boss }),
                ...(carried ? [this.storyText('story.hub.raid.stale.banked')] : []),
            ]);
            return;
        }
        if (outcome === 'unavailable') {
            await this.sayStory([this.storyText('story.hub.raid.none.1')]);
            return;
        }
        if (await this.resumeWithParty('start')) return;
        // Fresh items on the parked floors and the same coats, as any
        // resume (`launchFrozenRun`).
        this.run.rerollFloorContents();
        await this.packForRun(state);
        await this.settleFloorBoosts({ parked: state });
        if (this.session.isActive() && !this.parkedRunParty().overtaken()) {
            // The floor we resume on: a raid parked in the arena comes back above it
            const floor = this.run.peekResumeFloor();
            this.session.broadcastRunStart(RAID_ID, this.run.runSeed(), {
                runId: this.run.runInstanceId(),
                floor,
                raidWeekKey: week.weekKey,
                ...this.floorExtras(),
                ...floorTakenExtra(this.run, floor),
            });
        }
        if (await this.resumeWithParty('announced')) return;
        void this.changeScene();
    }

    /**
     * Ask the server for the number of the fresh run just started (doc 28
     * §3.1.4), and roll its coats from it when the answer comes in time: the
     * run starts without one otherwise, rolls its own, and may ask again on
     * its way (`LateRunNumber`). Asked
     * once the run has its floors' seed, and settled before the first floor
     * is built or the party told. Only a fresh start asks: a resume keeps
     * the number it was parked with, and a follower takes the starter's.
     * With none, the run keeps why. Never rejects.
     */
    private async takeRunNumber(dungeonId: string): Promise<void> {
        const runId = this.run.runInstanceId();
        try {
            const number = await this.gatheringLine.during(
                this.guildRegistry.requestRunNumber({ dungeonId, layoutSeed: this.run.runSeed() }),
            );
            if (this.run.runInstanceId() !== runId) return;
            if (typeof number === 'string') this.run.setCoatSalt(null, null, number);
            else this.run.setCoatSalt(number.coatNumber, number.numberKey);
        } catch (error) {
            if (this.run.runInstanceId() === runId) this.run.setCoatSalt(null, null, 'no-answer');
            this.crashReports.reportRejection('hub/run-number')(error);
        }
    }

    /**
     * The run start's word on this visit's contents and coat salts
     * (`floor-contents.ts`, `saltExtras`), for the starts that do not go
     * through `startPartyRun`, so every member rolls the starter's items and
     * shiny coats: nothing when the run replays its contents. With them, the
     * run's number when it has one, and its floor boosts (`floorBoostExtra`),
     * so every member builds the starter's floors.
     */
    private floorExtras(floor = 1): ReturnType<typeof saltExtras> & Pick<RunStartPayload, 'floorBoosts'> {
        return { ...saltExtras(this.run, floor), ...floorBoostExtra(this.run) };
    }

    /**
     * Settle what the bags that set out raise on this run's floors (doc 88
     * §8, EX-6d, `startingFloorBoosts`), after the run started and before
     * its first floor is built or announced. `offers` are the members'
     * words, when they were asked. A read that fails leaves the run with no
     * boost rather than keeping the team in town.
     */
    private async settleFloorBoosts(
        from: { parked?: PmdRunState; offers?: readonly FloorBoostOffer[] } = {},
    ): Promise<void> {
        try {
            this.run.setFloorBoosts(await startingFloorBoosts({
                save: this.save,
                leadersOnly: !mayFieldLocalAllies({
                    partyRun: this.run.partyRun(),
                    sessionActive: this.session.isActive(),
                    peerCount: this.session.peers().length,
                }),
                ...from,
            }));
        } catch (error) {
            this.crashReports.reportRejection('hub/floor-boosts')(error);
        }
    }

    /**
     * At most one stack of each item goes into a dungeon (doc 104 §7): the
     * rest moves to storage, and one message lists it. After the run started,
     * so nothing can refuse it any more and no follow takes its place, and
     * before the party hears of it, so nobody waits underground for this
     * player to read. `parked` is the run being resumed. A move that fails is
     * reported, and what it did not take out stays in the town bag: the carry
     * takes one stack too (`carryBagIntoRun`).
     */
    private async packForRun(parked?: PmdRunState | null): Promise<void> {
        if (!BALANCE.bagLimits.enabled) return;
        const visit = this.hubVisitId;
        try {
            await this.bagExtras.moveOnSetOut(parked ?? null, () => visit === this.hubVisitId && this.scene.isActive());
        } catch (error) {
            this.crashReports.reportRejection('hub/set-out-bag')(error);
        }
    }

    private resumeParty?: ParkedRunParty;

    private parkedRunParty(): ParkedRunParty {
        return (this.resumeParty ??= new ParkedRunParty(this.rejoin, this.run));
    }

    /**
     * The run just taken up from its parked row, once as it starts and once as
     * it is announced: is a teammate in it already (`ParkedRunParty`)? Then we
     * go with them, the way a reload does, and this start is dropped. True
     * when it was.
     */
    private async resumeWithParty(stage: 'start' | 'announced', rescued = false): Promise<boolean> {
        if (!this.session.isActive()) return false;
        const party = this.parkedRunParty();
        const theirs = await this.gatheringLine.during(stage === 'start' ? party.alreadyIn() : party.announcedFirst());
        if (!theirs) return false;
        this.run.dropUnentered();
        await this.followPartyRun(theirs, true, { rescued });
        return true;
    }

    /** Relaunch a frozen run at its quicksaved floor with the same seed. */
    private async launchFrozenRun(def: DungeonDef, state: PmdRunState, rescued = false): Promise<void> {
        if (await this.sentHomeLeads(state)) return;
        if (state.walletAtCollapse && !(await this.sosWallet.handBack(state))) return;
        // An all-clear code thaws the run back to `active` rather than
        // leaving a job row to say so, wherever it is resumed from (this
        // board or the gate): it comes back rested all the same.
        rescued ||= thawedByAllClear(state);
        // The parked run's own seeds: its layout seed, never asked again.
        this.run.startRun(def, runSeedsOf(state));
        if (await this.resumeWithParty('start', rescued)) return;
        // The parked floors keep their layout and their Pokémon and roll
        // fresh items (owner 2026-12-06): a rescued team does not find the
        // same box waiting. Looted tiles stay looted (`lootedTiles`), so
        // nothing taken comes back. The shiny COATS stay (owner 2026-12-19,
        // epic #85: a reroll on resume was the farm): `setResume` below puts
        // back the parked coat salt, and a shiny already knocked out on the
        // parked floor comes back plain (`coatsTaken`).
        this.run.rerollFloorContents();
        // A parked run resumes as what it WAS (doc 68 §3.9): the descent it
        // was parked as, never whatever beat the director has due now — a
        // full-depth run parked at B77F stays full depth when the Keeper's
        // beat falls due meanwhile (`parkedDescentBeat`, owner 2026-11-04).
        const descentBeat = parkedDescentBeat(state, await this.storyDirector.bossBeatAt(def.id));
        await this.run.applyStoryDescent(descentBeat);
        const resumeFloor = Math.min(state.floorNumber, this.run.totalFloors());
        this.run.setResume({
            ...parkedRunResume(state, resumeFloor),
            restedBellyBonus: state.restedBellyBonus,
            ...(state.cafeMeal ? { cafeMeal: state.cafeMeal } : {}),
            ...(rescued ? { rescued: true } : {}),
        });
        await this.packForRun(state);
        // The same negotiation as a fresh start: the cap is asked again of
        // whoever is here now, never read back from the parked run. The
        // descent is not: it is the parked run's, and the starter's word
        // carries it so every member walks the same floors (doc 71 §16.1).
        if (this.session.isActive()) await this.startPartyRun(def.id, { floor: resumeFloor, descentBeat }, { parked: state });
        else await this.settleFloorBoosts({ parked: state });
        if (await this.resumeWithParty('announced', rescued)) return;
        this.signalCarriedRescues(def.id);
        void this.changeScene();
    }

    /** Tell the board we set out on the rescues carried into this dungeon; the run never waits on it. */
    private signalCarriedRescues(dungeonId: string): void {
        void startCarriedRescues({ save: this.save, rescue: this.rescue }, dungeonId).catch(this.crashReports.reportRejection('hub/rescue-start'));
    }

    // ─── the dungeon gate (doc 08 §1, doc 41) ───

    private selectOpen = false;

    /**
     * Every dialog, the gate included: a scene handoff (following a party
     * member down) must not leave one gating input over the next scene.
     */
    private closeGateUi(): void {
        this.dialogService.closeAll();
        if (this.worldMap.isOpen()) this.worldMap.close();
    }

    /**
     * Walking onto the gate opens it (owner 2026-10-21) — `gate-step-in.ts`
     * holds the latch: once per step in, never again until the walker has
     * stepped back out, and never over anything else that owns the screen.
     * Read off the walker's position, so keyboard, pad and touch all reach it.
     */
    private installGateStepIn(): void {
        const gate = this.districtStations().find(station => station.key === 'gate');
        if (!gate) return;
        const latch = new GateStepInLatch(gateStepInZone(this.stationPoint(gate)));
        const onUpdate = (): void => {
            const sprite = this.player?.sprite;
            const blocked =
                this.departing ||
                this.dialogBusy ||
                this.cutsceneActive ||
                this.isUiCaptured() ||
                this.dialogService.hasOpenDialogs();
            if (latch.step(sprite ? { x: sprite.x, y: sprite.y } : null, blocked)) {
                void this.openStation('gate');
            }
        };
        this.onFrame('update', onUpdate);
    }

    private async openDungeonSelect(focus?: string): Promise<void> {
        if (
            this.selectOpen ||
            this.cutsceneActive ||
            this.dialogService.hasOpenDialogs() ||
            this.worldMap.isOpen() ||
            this.hubMenu.open() ||
            // A step onto the gate while the chat composer is up is a player
            // typing, not a player leaving; the composer keeps the screen.
            this.chat.inputCaptured() ||
            this.gallery.open()
        ) {
            return;
        }
        this.selectOpen = true;
        // At the gate again: whoever was waiting to set out for the Pit is not.
        this.pitGate.cancel();
        // The next fresh expedition's public seed, asked for now while the
        // player chooses, so its start finds the salted answer already in
        // (doc 87 §9.2.3).
        this.layoutSeeds.prepareFresh();
        // The day's released seeds too (doc 87 §5.2), so a guest's seeded
        // start finds them there and the gate names the seed it will play.
        this.seededAttempts.prepareToday();
        await this.progress.whenLoaded();
        // Not awaited: this returns once the gate is UP — `openStation` and
        // the test hooks await it. The door is Set Out Exploring (doc 69 G1),
        // whose Map view is the world map (decided 2026-11-03).
        void this.worldMap.openGate(focus ? { focus } : undefined).then(def => {
            this.selectOpen = false;
            return this.takeSetOutResult(def);
        });
    }

    /**
     * What the gate closed with, taken: the ONE handler for a Set Out answer,
     * whether the square's own gate gave it or a region map's gate handed it
     * here (`set-out-handoff.ts`). A region visit walks to that map; a story
     * run, a seeded run, the Pit, the Raid or a place each start by their own
     * path (`launchRun` for a place, so the SOS refusal, a parked run's
     * resume, the unfinished-run offer and a claimed rescue's seed all
     * apply). A Join follows the party's run in progress
     * (`joinPartyRunFromGate`). Undefined, backing out, does nothing.
     *
     * Resolves true when the answer is a visit, which leaves the square
     * whatever happens next; a run that started reads `run.isActive()`.
     */
    private async takeSetOutResult(def: SetOutResult | undefined): Promise<boolean> {
        // Visit [region] (doc 69 R2): the region's own map, as a door.
        if (isRegionVisit(def)) {
            if (isRegionSceneKey(def.sceneKey)) void this.transitionToLazy(def.sceneKey, { from: 'gate' });
            else this.transitionToKey(def.sceneKey, {});
            return true;
        }
        // A story run left for later (R74), from the Story tab.
        if (isStoryRunChoice(def)) {
            await this.launchStoryRunFromGate(def.runId);
            return false;
        }
        // Join the party's run in progress (doc 50 §7a.5).
        if (isJoinRunChoice(def)) {
            await this.joinPartyRunFromGate(def.dungeonId);
            return false;
        }
        const seeded = seededModeOfGateId(def?.id);
        if (seeded) {
            await this.launchSeeded(seeded, def?.id === SEEDED_WEEKLY_REWARDED_ID);
        } else if (def?.id === PIT_ID) {
            await this.launchPit();
        } else if (def?.id === RAID_ID) {
            await this.launchRaid();
        } else if (def) {
            await this.launchRun(def);
        }
        return false;
    }

    /**
     * The Daily Descent or the Weekly Trial from the gate (doc 87 §4.4,
     * SR-3), on the one-attempt record (`seeded-records.ts`):
     *
     * - **Open:** the run starts (SR-2's `startSeededRun`) and the attempt
     *   is begun in the record, with the contents salt it rolls its items
     *   from, before the first floor. A record that refuses it (another tab
     *   just began today's) or fails to write starts nothing.
     * - **In play:** the attempt comes back, a reload's way back in (doc 87
     *   §4.1): its salt, its floor's checkpoint and its time so far.
     * - **The daily, spent:** today's result screen again, so its line can
     *   be copied; no second attempt.
     *
     * Solo by rule: nothing is broadcast, and the copies or the preset never
     * touch a team awaiting rescue, so neither the SOS block nor a parked
     * run's offer applies (the Pit's rule).
     *
     * **Which floors** (doc 87 §12): the run is read as api-time plays it now,
     * before anything is resumed or opened. A build on other floors says so
     * and begins nothing (an older one reloads, a newer one's floors open
     * soon). A day or week that started again on this build's floors lets go
     * of what was played on the earlier ones, so a fresh attempt opens.
     *
     * `rewarded` is the week's one rewarded Weekly Trial attempt, as the
     * gate confirmed it (doc 87 §10.3). It starts only on the server's word
     * that it opened it: a spent reward or no answer stops here and asks
     * (`askInsteadOfRewarded`), so no run the player believes is rewarded is
     * ever an unrecorded one.
     */
    private async launchSeeded(mode: SeededRunMode, rewarded = false): Promise<void> {
        // Fetched on the first press, not with the square: the boot closure
        // has little headroom, and nothing here is needed until a seeded run
        // is chosen.
        const entry = await import('../../../dungeon/lib/seeded-entry').catch((error: unknown) => {
            this.crashReports.reportRejection('hub/seeded-entry-chunk')(error);
            return null;
        });
        if (!entry) {
            await this.sayStory([this.storyText('story.hub.seeded.unavailable')]);
            return;
        }
        const { seededKeyFor, seededReleaseFor, seededResumeOf, seededRunNow, seededRunOfAttempt, seededStartOf } = entry;
        const clientKey = seededKeyFor(mode, this.storyClock);
        // An end the server never answered goes again before anything new
        // opens (SR-5). Not awaited: it decides nothing here.
        void this.seededAttempts.sendPendingEnds();
        const released = await this.seededAttempts.releasedNow();
        const release = seededReleaseFor(released, mode, clientKey);
        let record: PmdSeededRecord;
        try {
            record = await this.townRecords.seededNow(released, GENERATOR_VERSION);
        } catch (error) {
            this.crashReports.reportRejection('hub/seeded-record')(error);
            await this.sayStory([this.storyText('story.hub.seeded.unavailable')]);
            return;
        }
        const status = seededStatus(record, mode, clientKey);
        if (status.kind === 'done') {
            const data: SeededResultData = {
                mode,
                result: status.result,
                best: null,
                presetId: null,
                board: this.seededAttempts.boardOffered(),
            };
            await import('../../../dungeon/ui/dialog/seeded-result-dialog/seeded-result-dialog.component')
                .then(({ SeededResultDialogComponent }) => this.dialogService.open(SeededResultDialogComponent, { data }))
                .catch(this.crashReports.reportRejection('hub/seeded-result-chunk'));
            return;
        }
        // In play: the attempt comes back on its own floors (its server seed,
        // or the public one) and its own recording, never a new open.
        const resumed = status.kind === 'in-progress' ? status.attempt : null;
        // The generator first, on this device (#7345): a build that cannot
        // play the run says why before an attempt is resumed on floors that
        // take no more reports, or a signed-in player's open is asked for.
        const runNow = seededRunNow(mode, clientKey, release, GENERATOR_VERSION);
        const local = runNow ? seededRunRefusal(runNow, GENERATOR_VERSION) : null;
        if (local) {
            await this.saySeededLine(local);
            return;
        }
        let start: ReturnType<typeof seededStartOf>;
        if (resumed) {
            const run = seededRunOfAttempt(mode, resumed);
            start = run ? { run, attempt: resumed } : null;
        } else {
            // Doc 87 §5.2: a signed-in player's attempt is opened on the
            // server and plays its seed; a guest plays the released seed;
            // with no answer it plays as phase 1, never recorded.
            let source = await (rewarded ? this.seededAttempts.source(mode, { rewarded: clientKey }) : this.seededAttempts.source(mode));
            while (source.kind === 'no-answer' || (source.kind === 'refused' && source.code === 'seeded.reward-spent')) {
                const answer = await this.askInsteadOfRewarded(source.kind === 'refused');
                if (answer === 'retry') source = await this.seededAttempts.source(mode, { rewarded: clientKey });
                else if (answer === 'practice') {
                    // After no answer the player chose to go on without the
                    // server, so it is not waited on again; a server that
                    // answered "spent" opens the practice as any other.
                    source = source.kind === 'refused' ? await this.seededAttempts.source(mode) : this.seededAttempts.unrecordedSource(mode);
                } else return;
            }
            if (source.kind === 'refused') {
                await this.saySeededLine(
                    source.code === 'seeded.daily-spent'
                        ? { key: 'story.hub.seeded.daily_spent_account' }
                        : // It moved since it was read: ask which way.
                          seededServerGeneratorLine(await this.seededAttempts.release(mode), GENERATOR_VERSION),
                );
                return;
            }
            start = seededStartOf(mode, clientKey, source);
        }
        if (!start) {
            await this.sayStory([this.storyText('story.hub.seeded.unavailable')]);
            return;
        }
        const { run, attempt } = start;
        const attemptKey = attempt.recording?.attemptKey;
        const refusal = this.run.startSeededRun(
            run,
            GENERATOR_VERSION,
            resumed
                ? {
                      salt: resumed.salt,
                      resume: seededResumeOf(resumed),
                      elapsedMs: resumed.elapsedMs,
                      ...(attemptKey ? { attemptKey, rewarded: resumed.rewarded === true, paidBefore: resumed.paidBefore === true } : {}),
                  }
                : attemptKey
                  ? { salt: null, attemptKey, rewarded: attempt.rewarded === true, paidBefore: attempt.paidBefore === true }
                  : undefined,
        );
        if (refusal) {
            await this.saySeededLine(refusal);
            return;
        }
        if (!resumed) {
            const began = await this.townRecords
                .beginSeededAttempt(mode, {
                    ...attempt,
                    salt: this.run.contentsSalt(),
                    startedAt: new Date().toISOString(),
                    floor: 1,
                    turns: 0,
                    elapsedMs: 0,
                    team: [],
                })
                .catch((error: unknown) => {
                    this.crashReports.reportRejection('hub/seeded-begin')(error);
                    return false;
                });
            if (!began) {
                this.run.endRun();
                await this.sayStory([this.storyText('story.hub.seeded.unavailable')]);
                return;
            }
            // In the save now, so its open is never asked for again.
            if (attempt.rewarded) this.seededAttempts.rewardedAttemptSaved();
        }
        void this.changeScene();
    }

    /**
     * The rewarded attempt did not open (doc 87 §10.3): already spent on
     * this account, or no answer from the server. Try again asks under the
     * same key, so an open whose answer was lost is the one it gets back.
     * Undefined: the player stays in the square, and nothing started.
     */
    private async askInsteadOfRewarded(spent: boolean): Promise<SeededChoice | undefined> {
        const t = (key: string): string => this.storyText(key);
        try {
            const { askSeededChoice } = await import('../../../dungeon/ui/dialog/seeded-choice-dialog/seeded-choice-dialog.component');
            return await askSeededChoice(this.dialogService, {
                title: t(spent ? 'story.hub.seeded.reward.spent_title' : 'story.hub.seeded.reward.no_answer_title'),
                body: t(spent ? 'story.hub.seeded.reward.spent_body' : 'story.hub.seeded.reward.no_answer_body'),
                choices: spent
                    ? [{ id: 'practice', label: t('story.hub.seeded.reward.practice') }]
                    : [
                          { id: 'retry', label: t('story.hub.seeded.reward.retry') },
                          { id: 'practice', label: t('story.hub.seeded.reward.practice_offline') },
                      ],
            });
        } catch (error) {
            this.crashReports.reportRejection('hub/seeded-choice-chunk')(error);
            await this.sayStory([t('story.hub.seeded.unavailable')]);
            return undefined;
        }
    }

    /** Say a seeded run's line (a refusal, the server's no) in the story box. */
    private async saySeededLine(line: LogLine): Promise<void> {
        const params = Object.fromEntries(Object.entries(line.params ?? {}).map(([name, value]) => [name, String(value)]));
        await this.sayStory([this.storyText(line.key, params)]);
    }

    /**
     * The gate's Join (doc 50 §7a.5): ask the party where its run is and
     * follow it as a mid-run join, the rejoin's way (`followPartyRun(run,
     * true)`). The question goes out at once and the "Asking your party…"
     * line is read while it is answered.
     *
     * Every way it can come to nothing is said, because the player asked to
     * go: nobody answered with a run (`locatePartyRun`'s null), or the follow
     * refused (`GATE_JOIN_REFUSAL_LINES`; a run this session left is silent
     * on the rejoin path and is said here). A square left meanwhile, or a run
     * already started, ends it without a word, as the rejoin's follow does:
     * the player is elsewhere, or already on their way.
     */
    private async joinPartyRunFromGate(dungeonId: string | null): Promise<void> {
        const visitId = this.hubVisitId;
        const here = (): boolean => this.scene.isActive() && visitId === this.hubVisitId;
        const located = this.rejoin.locatePartyRun(dungeonId ?? undefined);
        await this.sayStory([this.storyText('story.hub.party.join.asking')]);
        const run = await located;
        if (this.run.isActive() || !here()) return;
        if (!run) {
            await this.sayStory([this.storyText('story.hub.party.join.not_found')]);
            return;
        }
        const blocked = await this.followPartyRun(run, true);
        const line = blocked ? GATE_JOIN_REFUSAL_LINES[blocked] : null;
        if (line && here()) await this.sayStory([this.storyText(line)]);
    }

    /**
     * Follow a teammate's shared-seed run — same launch rules as solo, but
     * every sit-out is VISIBLE (a silently stranded teammate reads as a
     * broken party) and any open dialog is closed before the handoff (a
     * stray dialog would gate input over the dungeon).
     *
     * Resolves to why the member sat out, or null once the run is starting
     * (the rejoin logs it as its outcome, doc 52 §4).
     */
    private async followPartyRun(
        payload: RunStartPayload,
        /**
         * The party is ALREADY down there (a whereabouts answer), as opposed
         * to setting off now (a live `runStart`). Carried rather than
         * guessed — the payloads are identical — because it decides whether
         * the first floor is built from the seed alone or taken from the
         * host (doc 10 §2 cold join).
         */
        inProgress = false,
        /**
         * The player resumed their own parked copy of this run and the party is
         * in it (`resumeWithParty`). They asked to go, so a run they left and
         * an SOS elsewhere hold nobody back, as on any Resume. `rescued`:
         * another team answered its SOS, so the team comes back rested.
         */
        resuming?: { rescued: boolean },
    ): Promise<FollowBlock | null> {
        // A run this session walked out of (cleared, rested, gave up) is
        // never followed back into (owner report 2026-11-28: a guest who
        // left after Bidoof's outro was put back into a frozen copy of the
        // fight). Leaving takes a member to town, and the party's next run
        // is a new seed. Not a sit-out to explain: the player chose it.
        if (!resuming && this.run.leftThisSession(payload.dungeonId, payload.runSeed)) return 'left-run';
        const dungeonName = this.runDisplayName(payload.dungeonId);

        // Our team is down awaiting rescue: story follows are blocked, and
        // the pit follow is fine (copies never touch the collapsed team).
        if (!resuming && payload.dungeonId !== PIT_ID && (await this.pendingSosState())) {
            this.closeGateUi();
            await this.sayStory([
                this.storyText('story.hub.party.sos.1', { dungeon: dungeonName }),
                this.storyText('story.hub.party.sos.2', { pit: pitName(key => this.storyText(key)) }),
            ]);
            return 'sos';
        }

        // The Pit in an order this build has no rule for (doc 106 §5.3).
        const pitOrder = pitRunOrderOf(payload) ?? {};
        if (payload.dungeonId === PIT_ID && !pitOrderKnown(pitOrder)) {
            console.warn('[Party] unknown Pit order in runStart payload', payload.pitRule);
            return 'unknown-dungeon';
        }

        // A parked run in the teammate's dungeon (pit included) would be
        // clobbered by the shared-seed run's first quicksave. Let the
        // player choose: send its loot and Poké home and follow, or stay
        // behind.
        // Unless it is THIS run (doc 52 §3.3): the quicksave is our own
        // place in the party's expedition, so it is resumed below — bag,
        // belly, team and the Pit's copies — with nothing asked or banked.
        // That holds whether the party is already down there (a rejoin) or
        // a teammate is setting off now from the same parked run: when the
        // whole party reloaded (an update's Reload now, Discord 2026-12-10)
        // nobody is underground to rejoin, and the run comes back through
        // one member's Resume. Asking there banked the other member's bag
        // and sent them in as fresh level-5 Pit copies.
        const plan = classifyRejoinFollow(await this.db.listRunStates(), payload);
        const ownRun = plan.kind === 'own' ? plan : null;
        const parked = plan.kind === 'other' ? plan.parked : null;
        if (parked) {
            this.closeGateUi();
            const money = parkedRunPoke(parked);
            const follow = await this.dialogService.confirm({
                title: this.storyText('story.hub.party.parked.title', { dungeon: dungeonName }),
                body: this.storyText('story.hub.party.parked.body', { floor: String(parked.floorNumber) }),
                ...(money > 0 ? { note: this.storyText('story.hub.party.parked.money', { money: String(money) }) } : {}),
                confirmLabel: this.storyText('story.hub.party.parked.confirm'),
                cancelLabel: this.storyText('story.hub.party.parked.cancel'),
            });
            if (!follow) return 'stayed';
            await this.retireParkedRun(parked);
        }

        // A story run (doc 68 §3.2 item 5b) goes by its own id, never a
        // registry dungeon's. A member on a build from before party story
        // runs does not know the id and sits out below as `unknown-dungeon`.
        const isStoryRun = isStoryRunId(payload.dungeonId);
        const isSpecialRun = payload.dungeonId === PIT_ID || payload.dungeonId === RAID_ID || isStoryRun;
        const def = isSpecialRun ? null : getDungeonById(payload.dungeonId);
        if (!isSpecialRun && !def) {
            console.warn('[Party] unknown dungeon in runStart payload', payload.dungeonId);
            return 'unknown-dungeon';
        }
        // Our own run, led by one who was sent home on it: refused as the
        // board's Resume refuses it, and the run stays parked.
        if (ownRun?.parked.sentHome?.length) {
            this.closeGateUi();
            if (await this.sentHomeLeads(ownRun.parked)) return 'stayed';
        }
        // Our own run, rescued by a code and rejoined through the party: the
        // same way back in as the board's Resume.
        if (ownRun?.parked.walletAtCollapse && !(await this.sosWallet.handBack(ownRun.parked))) return 'stayed';
        this.closeGateUi();
        if (payload.dungeonId === PIT_ID) {
            this.run.startPitRun(payload.runSeed, pitOrder);
            // A resumed pit re-anchors depth scaling to the parked floor
            if (payload.floor && payload.floor > 1) this.run.pitAdvanceTo(payload.floor);
        } else if (payload.dungeonId === RAID_ID) {
            // Every client resolves the week from its OWN clock, so a
            // teammate who crossed the week boundary mid-session would build
            // a different boss on the same seed. Refusing to follow is the
            // safe half of that race — better to sit out than to desync.
            const week = await this.raidSchedule.resolve();
            // The starter announced a week; if ours disagrees, the two clients
            // would build different bosses on the same seed. Sitting out is
            // the safe half of that race.
            if (payload.raidWeekKey && payload.raidWeekKey !== week.weekKey) {
                await this.sayStory([
                    this.storyText('story.hub.party.raid_week.1'),
                    this.storyText('story.hub.party.raid_week.2'),
                ]);
                return 'raid-week';
            }
            if (!this.run.startRaidRun(week, payload.runSeed)) {
                await this.sayStory([this.storyText('story.hub.party.raid_unreachable.1')]);
                return 'raid-unreachable';
            }
        } else if (isStoryRun) {
            // The starter's layout seed, as an expedition's; a story run
            // shares no public seed (it has no Share seed line).
            if (!this.run.startStoryRun(payload.dungeonId, payload.runSeed)) return 'unknown-dungeon';
        } else {
            // `runSeed` is the starter's layout seed, so a follower never
            // asks the server; the public seed only feeds Share seed.
            this.run.startRun(def!, runSeedsOf(payload));
        }
        // Resumed expedition: land on the resumer's floor (same seed +
        // different floor was the "we see different dungeons" split-brain).
        // Our own run comes back through the resume instead, which carries
        // that same floor and wins over a join floor in the scene.
        if (ownRun) {
            this.run.setResume(resuming?.rescued ? { ...ownRun.resume, rescued: true } : ownRun.resume);
            if (resuming) this.run.takeUpFrom(ownRun.parked);
        } else {
            if (payload.floor && payload.floor > 1) this.run.setJoinFloor(payload.floor);
            // No copy of our own: the floor is as short as the party's all the same.
            if (payload.floorTaken) this.run.setFloorTaken(payload.floor ?? 1, payload.floorTaken);
        }
        // Its mini boss is down for whoever comes in, a parked copy of our own or none
        if (payload.miniBossDown && payload.floor) this.run.noteBossTaken(payload.floor);
        // The starter-negotiated union is authoritative. The old missions
        // field remains a mixed-build bridge for a starter predating plans.
        this.run.setMissionPlan(payload.missionPlan ?? null);
        this.run.setSharedMissions(payload.missionPlan ? null : (payload.missions ?? null));
        // Anyone's first clear caps us too, whatever our own record says.
        // No field (every member has cleared it, or the starter predates the
        // field) leaves our own record in charge, exactly as before.
        this.run.setHostFirstClear(payload.hostFirstClear === true);
        // Story in a party (doc 68 §3.8): the starter's save decides the
        // boss scene. No field is a starter that predates it: ours decides.
        // The mid-run encounters (doc 70 §8.1) ride with it: no field stages none.
        // Our own save says whether the descent's dark band is lit; the
        // read is awaited below, before the scene builds a floor.
        const descentSettled = this.run.setPartyStory(payload.storyBeat === undefined ? null : {
            beat: payload.storyBeat || null,
            starter: false,
            ...(payload.storyFloors ? { floors: payload.storyFloors } : {}),
        });
        // The starter's contents salt: every member rolls the same items and
        // shiny coats on the seed's floors. No field (a starter that predates
        // per-run salts): the run replays them, as that starter does.
        this.run.setContentsSalt(payload.contentsSalt ?? null);
        // …and the starter's coat salt, when it is another one, with the
        // run's number: our own run names the party's.
        const { coatSalt, numberKey, lateNumber } = followedCoats(payload, ownRun?.parked);
        this.run.setCoatSalt(coatSalt, numberKey, noRunNumberTold(payload), { lateNumber, numberAskDay: payload.numberAskDay });
        // …and what its shortcuts are worked out from, with the floors they
        // have skipped (doc 105 §7), for a member with no copy of the run too.
        this.run.followShortcuts(payload);
        // …and what the party's bags raise on its floors (doc 88 §8, EX-6d).
        this.run.setFloorBoosts(payload.floorBoosts ?? NO_FLOOR_BOOSTS);
        // Legacy starters cannot open reusable votes; all modern peers use the starter identity.
        this.run.setRunInstanceId(payload.runId ?? `legacy-${payload.runSeed}`);
        this.run.setPartyVotesEnabled(!!payload.runId && payload.partyVoteVersion === 1);
        if (inProgress) this.run.setJoiningInProgress();
        // The party is in the boss arena: that is the floor to stand on, never
        // a generated one of its number (player report 2026-12-24). Read after
        // the story word, which decides how many floors the run has. A party
        // on a build that does not say so is read off the number.
        if (payload.arena || (inProgress && payload.floor && this.run.isArenaFloor(payload.floor))) this.run.arriveInArena();
        await descentSettled;
        await this.packForRun(ownRun?.parked);
        // A dungeon that fails to load treats a follower as the Rest door does
        // (`dungeon-load-recovery.ts`): its run stays saved, never merged.
        this.run.markFollowingParty();
        // The Pit, a raid and a story run are nobody's SOS dungeon.
        if (def) this.signalCarriedRescues(def.id);
        void this.changeScene();
        return null;
    }

    /**
     * The SOS run keeping new story expeditions blocked (doc 05 §4): the
     * team is down in that dungeon until rescued or the job expires. The
     * pit is exempt — level-5 copies never touch the collapsed team.
     */
    private async pendingSosState(): Promise<PmdRunState | null> {
        const states = await this.db.listRunStates();
        return states.find(s => s.status === 'awaiting-rescue') ?? null;
    }

    /**
     * Has the board already answered one of the player's SOS calls? Then the
     * way on is Accept & return, so the gate opens the expedition board
     * instead of saying the team still waits: until it is resumed, a rescued
     * run's row says `awaiting-rescue` like any other (player report
     * 2026-12-29). No answer from the guild leaves the refusal.
     *
     * The board opens on its own: it waits for an arrival's turn-ins, and an
     * arrival that brought its Set Out choice along waits for the caller.
     */
    private async answeredSosOpened(): Promise<boolean> {
        const posted = (await this.db.listRunStates())
            .filter(s => s.status === 'awaiting-rescue' && s.rescueJobId != null).map(s => s.rescueJobId);
        if (posted.length === 0) return false;
        const visit = this.hubVisitId;
        const mine = await this.gatheringLine.during(this.rescue.listMine());
        if (!mine.some(job => job.status === 'rescued' && posted.includes(job.id))) return false;
        if (visit === this.hubVisitId && this.scene.isActive()) {
            // A reload's rejoin holds the board back, up to its whole window: say something is coming
            void this.gatheringLine.during(this.rejoin.whenFollowSettled());
            void this.resolveFrozenRun().catch(this.crashReports.reportRejection('hub/rescued-at-gate'));
        }
        return true;
    }

    /**
     * The party waits for a teammate choosing their Pit moves (doc 97 §5.4).
     * False when this player gave the wait up: they opened the gate again,
     * followed somebody else, or left the square.
     */
    private async pitPartyReady(): Promise<boolean> {
        return this.gatheringLine.during(this.pitGate.whenReady());
    }

    /**
     * The order a Pit run that begins now takes its dungeons in (doc 106
     * §5.3): the game day's, while it is on and the whole party's games lay
     * it alike, else the main quest's.
     */
    private newPitOrder(): PitRunOrder {
        if (!BALANCE.pitOrder.enabled || !this.session.supportsPitOrder()) return {};
        return { pitDay: this.storyClock.gameDay(), pitRule: PIT_ORDER_DAILY };
    }

    /** Setting out for a place with a saved run goes back into that run, and says so (owner 2026-12-27). */
    private async sayBackToSavedRun(dungeon: string): Promise<void> {
        await this.sayStory([this.storyText('story.hub.parked.resume.1', { dungeon })]);
    }

    /**
     * A resumed Pit run keeps its order whoever is in the party, and a member
     * whose game would lay other floors for it is not told of it
     * (`broadcastRunStart`). Said here, or the party would lose them without a
     * word: their own game, older than this one, cannot say it.
     */
    private async sayWhoCannotFollow(): Promise<void> {
        if (!this.session.isActive() || this.run.pitOrder().pitRule === undefined) return;
        const names = this.session.namesOnOtherPitFloors();
        if (names.length > 0) await this.sayStory(names.map(name => this.storyText('story.hub.pit.older_member', { name })));
    }

    /** Endless mode (pit-config): everyone descends as a level-5 copy. */
    private async launchPit(): Promise<void> {
        // A parked pit run would be clobbered by a fresh run's first
        // quicksave (same doc id) — resume it instead of losing its loot.
        const parked = (await this.db.listRunStates()).find(s => s.dungeonId === PIT_ID);
        if (parked) {
            await this.launchFrozenPit(parked, true);
            return;
        }
        if (await this.offerUnfinishedRunFirst(PIT_ID)) return;
        if (!(await this.pitPartyReady())) return;
        this.run.startPitRun(undefined, this.newPitOrder());
        await this.packForRun();
        // Its message may have stood open past the change of day: the run's
        // number and its order are of one day.
        this.run.retakePitOrder(this.newPitOrder());
        await Promise.all([this.settleFloorBoosts(), this.takeRunNumber(PIT_ID)]);
        if (this.session.isActive()) {
            this.session.broadcastRunStart(PIT_ID, this.run.runSeed(), {
                runId: this.run.runInstanceId(),
                ...this.floorExtras(),
                ...this.run.pitOrder(),
            });
        }
        void this.changeScene();
    }

    /**
     * This week's raid (raid-config). Unlike a story expedition it is always
     * repeatable — a player who already claimed the legendary can re-enter
     * purely to carry teammates to theirs — so there is no clear-gate here,
     * only the same parked-run and SOS rules every other run obeys.
     */
    private async launchRaid(): Promise<void> {
        const sos = await this.pendingSosState();
        if (sos) {
            if (await this.answeredSosOpened()) return;
            await this.sayStory([
                this.storyText('story.hub.sos.down.1', {
                    dungeon: this.runDisplayName(sos.dungeonId),
                }),
                this.storyText('story.hub.sos.raid.2'),
            ]);
            return;
        }
        const parked = (await this.db.listRunStates()).find(s => s.dungeonId === RAID_ID);
        if (parked) {
            await this.launchFrozenRaid(parked);
            return;
        }
        if (await this.offerUnfinishedRunFirst(RAID_ID)) return;
        // api-time decides which week is live; the local clock is only the
        // offline fallback (RaidScheduleService).
        const week = await this.raidSchedule.resolve();
        if (!this.run.startRaidRun(week)) {
            await this.sayStory([this.storyText('story.hub.raid.none.1')]);
            return;
        }
        await this.packForRun();
        await this.settleFloorBoosts();
        if (this.session.isActive()) {
            this.session.broadcastRunStart(RAID_ID, this.run.runSeed(), {
                runId: this.run.runInstanceId(),
                raidWeekKey: week.weekKey,
                ...this.floorExtras(),
            });
        }
        void this.changeScene();
    }

    private async launchRun(def: DungeonDef): Promise<void> {
        const sos = await this.pendingSosState();
        if (sos) {
            if (await this.answeredSosOpened()) return;
            await this.sayStory([
                this.storyText('story.hub.sos.down.1', {
                    dungeon: this.runDisplayName(sos.dungeonId),
                }),
                this.storyText('story.hub.sos.run.2', { pit: pitName(key => this.storyText(key)) }),
            ]);
            return;
        }
        // A parked expedition here would be clobbered by a fresh run's
        // first quicksave (same doc id) — resume it instead.
        const parked = (await this.db.listRunStates()).find(s => s.dungeonId === def.id);
        if (parked) {
            await this.sayBackToSavedRun(dungeonName(key => String(this.trans.instant(key)), def));
            void this.launchFrozenRun(def, parked);
            return;
        }
        // An unfinished run anywhere else holds the bag: offered first.
        if (await this.offerUnfinishedRunFirst(def.id)) return;
        // A claimed player-rescue replays the fallen team's exact seed
        // (doc 05 §4) so the rescuer walks the identical floors and meets the
        // same Pokémon, with fresh items and shiny coats every visit (owner
        // 2026-12-06): the same seed's items and shinies were farmed by
        // fainting on purpose. Every run start rolls its own salt, the
        // rescue's included (`DungeonRunService.seedForNewRun`).
        const rescue = await this.claimedRescueSeed(def.id);
        // A salted SOS code with no answer from the server is refused by
        // name, never played on other floors under the code's name (doc 87
        // §9.2.3).
        const rescueSeed = rescue?.seeds ?? null;
        if (typeof rescueSeed === 'string') {
            await this.sayStory([this.storyText(SEED_REFUSAL_LINES[rescueSeed])]);
            return;
        }
        // A shared SOS whose reward item another rescuer took while this
        // claim was carried: say so before the run, not at the turn-in. The
        // job read above is the one answer used; nothing new is asked.
        if (rescue?.rewardGone && rescue.job && !(await this.continueWithoutRescueReward(rescue.job))) return;
        // A fresh run's public seed goes through the server's salt (doc 87
        // §9.2.3: salted when it answers, offline when it does not). A
        // pinned seed (a mission code's, already resolved; e2e's) is taken
        // by the run start as it is.
        const seeds = rescueSeed ?? (this.run.hasPinnedSeed() ? undefined : await this.layoutSeeds.takeFresh());
        this.run.startRun(def, seeds);
        // Setting out on the board rescues carried here, off the board read
        // above. Once per claim (a claim already started says so in
        // `startedAt`); the run never waits on it, and an api-time without
        // the route (404) is simply ignored. A run on an SOS code read no
        // board, so the claims carried beside it are looked up behind it.
        if (rescue?.startJobIds) {
            for (const id of rescue.startJobIds) {
                void this.rescue.start(id).catch(this.crashReports.reportRejection('hub/rescue-start'));
            }
        } else if (rescue) {
            this.signalCarriedRescues(def.id);
        }
        // The campaign's run of an Act 4 dungeon is a capped story descent
        // (doc 68 §3.9, `story-descents.config.ts`); free play is the full
        // depth, and so is a rescue (the fallen team's floors are the full ones).
        if (rescueSeed === null) {
            await this.run.applyStoryDescent(await this.storyDirector.bossBeatAt(def.id));
        }
        await this.packForRun();
        // Party sessions share the seed so everyone generates the
        // exact same floors (doc 10 §2) — and the starter's missions, so
        // every client stages identical objectives in identical order
        // A rescue walks the fallen team's floors, so the rescuer's own bag
        // raises nothing on them (doc 88 §8, EX-6d).
        const runNumber = this.takeRunNumber(def.id);
        if (this.session.isActive()) await this.startPartyRun(def.id, undefined, rescueSeed === null ? {} : null, runNumber);
        else if (rescueSeed === null) await this.settleFloorBoosts();
        await runNumber;
        void this.changeScene();
    }

    /**
     * Ask every connected member for their accepted jobs and clear record,
     * then broadcast the one owner-aware plan and the run's one first-clear
     * cap (`party-run-start.ts`). Distinct story quests cannot both advance:
     * the starter gets an inline, keyboard/gamepad/screen-reader operable
     * choice and only that story enters the plan. `floors` is the parked run
     * a resume's floor boosts are read off (`settleFloorBoosts`), or null
     * for a run that takes none. `runNumber` is a fresh run's number on its
     * way (`takeRunNumber`).
     */
    private startPartyRun(
        dungeonId: string,
        resume?: PartyRunResume,
        floors: { parked?: PmdRunState } | null = {},
        runNumber?: Promise<void>,
    ): Promise<void> {
        return startPartyRun(
            {
                session: this.session,
                answer: this.missionPlanAnswer,
                run: this.run,
                overtaken: () => this.parkedRunParty().overtaken(),
                story: this.storyDirector,
                gathering: this.gatheringLine,
                runNumber,
                shortcutRank: async () => (BALANCE.rescueShortcuts.enabled ? rankForRp((await this.save.getProfile()).rankPoints).tier : null),
                ...(floors ? { settleFloorBoosts: offers => this.settleFloorBoosts({ ...floors, offers }) } : {}),
                chooseStory: async stories => {
                    const result = await this.sayStory([
                        {
                            text: this.storyText('story.hub.party_missions.story_choice'),
                            choice: {
                                id: 'party-story-mission',
                                options: stories.map(mission => ({
                                    key: mission.id,
                                    label:
                                        storyQuestTitle(
                                            getStoryQuest(mission.id.replace(/^story-/, '')),
                                            key => String(this.trans.instant(key)),
                                        ) ?? mission.client,
                                })),
                            },
                        },
                    ]);
                    // A scene teardown can close the box without a result.
                    // Advancing NO story is the safe answer; choosing the
                    // first would silently write somebody's unrelated save
                    // after the player chose nothing.
                    return result['party-story-mission'] ?? '';
                },
            },
            dungeonId,
            resume,
        );
    }

    /**
     * The reward item of a carried rescue is gone (another rescuer finished
     * the shared SOS first): Continue or Leave, one line. Leave starts
     * nothing and keeps the claim. Continue rewrites the accepted mission to
     * the job as it stands now (rescue points only), so the Accepted tab
     * drops the item and the next entry does not ask again. A box closed
     * without an answer (a scene teardown) is Leave: no run nobody chose.
     */
    private async continueWithoutRescueReward(job: RescueJob): Promise<boolean> {
        const result = await this.sayStory([
            {
                text: this.storyText('story.hub.rescue.reward-gone.line'),
                choice: {
                    id: 'rescue-reward-gone',
                    options: [
                        { key: 'continue', label: this.storyText('story.hub.rescue.reward-gone.continue') },
                        { key: 'leave', label: this.storyText('story.hub.rescue.reward-gone.leave') },
                    ],
                },
            },
        ]);
        if (result['rescue-reward-gone'] !== 'continue') return false;
        await this.save.refreshAcceptedMission(rescueJobToMission(job));
        return true;
    }

    /**
     * Seed of my claimed rescue job in this dungeon, if I carry its mission,
     * and the jobs to signal set-out for (`startJobIds`): every board job
     * carried here whose live claim is mine and has not started yet.
     *
     * `rewardGone` says the carried mission still promises a reward item
     * the job just read has already paid out (`rewardClaimed`, a shared SOS
     * another rescuer finished), and `job` is that read, for the mission's
     * rewrite. A code rescue has no server, so it never has a job and its
     * reward is never gone.
     */
    private async claimedRescueSeed(dungeonId: string): Promise<ClaimedRescueSeed | null> {
        const missions = await this.save.getMissions();
        // A CODE rescue (doc 16 tier 3) carries its own seed in the mission
        // id, so this resolves with no network at all — which is the whole
        // point of the offline path: the rescuer may never have been online.
        for (const mission of missions) {
            if (mission.status !== 'accepted') continue;
            const code = rescueCodeFrom(mission.id);
            if (!code) continue;
            const reading = this.rescueCodes.read(code);
            if (reading.ok && reading.dungeon.id === dungeonId) {
                // An offline code is its own layout seed; a salted one asks
                // the server for it, the one request a code rescue makes.
                const seeds = await this.layoutSeeds.resolveCode({ seed: reading.seed, offline: reading.code.offline });
                return { seeds, startJobIds: null, rewardGone: false, job: null };
            }
        }
        const carried = carriedRescues(missions, dungeonId);
        if (carried.size === 0) return null;
        // Both reads are HTTP on the live square: the gathering line says
        // so if they take a while (doc 66 §4).
        const mine = await this.gatheringLine.during(this.rescue.listMine());
        // A claim past its 6 hours drops out of `mine` (api-time clears the
        // claimer as it reopens the job), but the job is usually still on the
        // board, and its seed is the fallen run's all the same. Reaching the
        // marker then offers the claim again (`offerRescueReclaim`).
        // With several carried, the first `mine` answers is the one played.
        const job = carriedClaims(mine, carried)[0] ?? (await this.gatheringLine.during(this.rescue.listOpen())).find(j => carried.has(j.id));
        if (!job) return null;
        const seed = Number(job.seed);
        if (!Number.isFinite(seed)) return null;
        const startJobIds = unstartedClaims(mine, carried);
        const rewardGone = rescueRewardGone(carried.get(job.id), job);
        // The job's seed is the fallen run's LAYOUT seed: the floors with no
        // public seed to go with them, so the run plays it offline.
        return { seeds: offlineSeeds(seed), startJobIds, rewardGone, job };
    }

    /**
     * Into the dungeon for the run just started: every launch from the
     * square ends here (the gate's `launchRun`, `launchStoryRun`, a parked
     * run resumed, the pit, the raid, a party follow).
     *
     * The square marks the departure first, as a road out does (`depart`):
     * no walk-up, road, gate step or click walk starts while the dungeon
     * loads behind the curtain (R73: the story run and the gate's run never
     * did, and the square went on reading its keepers under the pointer).
     * A handoff that never happened (another took the curtain, the dungeon's
     * code did not arrive, or Phaser refused it) gives the square back, and
     * once the card is gone the run started for it is dropped
     * (`dropUnenteredRun`). Until then the card's Try again goes into the
     * same run, through here.
     *
     * It is also where the world map's "You are here" follows the run
     * (doc 41 §9 W4), and the dungeon the gate opens on next time: a
     * followed, rejoined or resumed run never passed the gate. By `floorProfileId`, not the dungeon's id: the Pit, a raid and a
     * seeded run wear a borrowed dungeon's skin, and their own ids, like a
     * story run's, stand on no region and leave the marker alone.
     */
    async changeScene(): Promise<void> {
        this.worldMapHere.enterDungeon(this.run.floorProfileId());
        const visit = this.hubVisitId;
        this.departing = true;
        this.pitGate.cancel();
        this.gatheringLine.clear();
        const player = this.player;
        const locked = !!player && !player.inputLocked;
        if (locked) player.inputLocked = true;
        try {
            await this.transitionToLazy(Scenes.Dungeon, undefined, () => this.changeScene());
        } finally {
            if (visit === this.hubVisitId && !this.handingOff && this.scene.isActive()) {
                this.departing = false;
                if (locked && this.player === player) player.inputLocked = false;
                void this.dropRunOnceCardGone(visit);
            }
        }
    }

    /** The handoff failed with the player still here: the run goes with the card that offers Try again. */
    private async dropRunOnceCardGone(visit: number): Promise<void> {
        await this.sceneLoading?.whenClear(Scenes.Dungeon);
        // Try again (or another start) is on its way in, or the square was
        // left: that handoff, or the next entry, settles the run.
        if (visit !== this.hubVisitId || this.departing || this.handingOff || !this.scene.isActive()) return;
        this.dropUnenteredRun();
    }

    /**
     * A run marked as being played while the player stands in the square with
     * no dungeon coming (player report 2026-12-26). Every start here marks
     * the run first and fetches the dungeon second, and every way out of a
     * dungeon ends its run before the square is entered, so such a run is one
     * whose dungeon never came up. Left standing, it kept the expedition
     * board shut and its Resume / review dead until a reload. Only the mark
     * goes: a parked run keeps its row and its bag, and is offered again.
     */
    private dropUnenteredRun(): void {
        if (!this.run.isActive()) return;
        this.crashReports.captureDegradation('hub/dungeon-not-entered', 'A run was started and its dungeon never came up', {
            'run.id': this.run.dungeon()?.id ?? '',
        });
        this.run.dropUnentered();
    }

    protected override onShutdown(): void {
        this.hubVisitId++;
        this.pitGate.cancel();
        this.gatheringLine.clear();
        this.cancelSquareStutter();
        this.rescueConfirmed?.unsubscribe();
        this.rescueConfirmed = undefined;
        this.rescueTurnInDue = false;
        this.guildLight?.destroy();
        this.guildLight = undefined;
        this.river?.destroy();
        this.river = undefined;
        this.session.onEmote = undefined;
        this.hubMenu.onUseMove = undefined;
        if (this.galleryStage) {
            this.galleryStage.clear();
            this.gallery.unregisterStage(this.galleryStage);
            this.galleryStage = null;
        }
        this.destroyHubGhosts();
        super.onShutdown();
    }
}
