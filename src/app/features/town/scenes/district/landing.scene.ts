import type Phaser from 'phaser';
import { inject } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from './district.scene';
import type { AmbientNpcSet } from './district-props';
import { mountAmbientNpcs } from './district-props';
import { LANDING_ART } from './landing-art';
import { LandingScenery } from './landing-scenery';
import { LANDING_SEA_STAGES, seaIsFurther } from './landing-sea-stages';
import type { SeaStage } from './landing-sea-stages';
import { LandingWater } from './landing-water-layer';
import { districtArtVisit } from '../../../../core/scenes/district-kit/district-lighting';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { COURIER_LINES, type SouthStationKey } from './landing-stations';
import { cycleLineIndex } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictPoi } from './district-poi';
import { LANDING_POIS } from './landing-pois';
import {
    LANDING_FESTIVAL_POINT,
    SOUTH_DESCRIPTOR,
    SOUTH_STATIONS,
} from './landing-stations';
import { LandingPeers } from './landing-peers';
import { DISTRICT_DEPTHS, sortMonByFeet } from '../../../../core/scenes/district-kit/district-plumbing';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import type { RustleBody } from '../../lib/ambient/ambient-anims';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { isLakeOpen } from '../../../fishing/lib/pier/pier-anglers';
import { FishingService } from '../../../fishing/services/fishing.service';
import { PondOverlayService } from '../../../fishing/services/pond-overlay.service';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import { FeatureGateService } from '../../services/feature-gate.service';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { createSpeechBubble } from '../../../../shared/lib/canvas-text/speech-bubble';
import { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import { stageDirection } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { chatBubbleAnchor } from '../../../multiplayer/lib/chat/bubble-anchor';
import { STORY_LIGHT_DEPTH } from '../../../story/scenes/story-staging';
import type { DueStoryBeat } from '../../../story/lib/story-director';
import type { StoryScript } from '../../../story/lib/story-script';
import { LuminousSpringDialogComponent } from '../../ui/dialog/luminous-spring-dialog/luminous-spring-dialog.component';
import { ACT2_LANDING_DEX_NOS, playSaltlight, playSeaSound } from './act2-landing-cutscenes';
import type { Act2LandingContext } from './act2-landing-cutscenes';
import {
    ACT2_FESTIVAL_CAST,
    ACT2_FESTIVAL_DEX_NOS,
    BLANK_LANTERN_CHOICE,
    act2AfterglowLanterns,
    act2FestivalAnimations,
    festivalPondLight,
    playLanternFestival,
} from './act2-festival-cutscene';
import {
    ACT4_FESTIVAL_DEX_NOS,
    act4AfterglowLanterns,
    act4FestivalAnimations,
    playAct4Festival,
    type Act4FestivalMemory,
} from './act4-festival-cutscene';
import { setLanterns, type LanternLaunch, type LanternWater } from '../../../story/scenes/story-lanterns';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { LanternWallService } from '../../../story/services/lantern-wall.service';
import { LANTERN_DIALOG } from '../../../../core/dialogs/lantern.dialog';
import { LANTERN_WALL_KEY } from './landing-lantern-wall';
import { LandingLanternWall } from './landing-lantern-wall-stand';
import { LandingNight, floatingLanternLights } from './landing-night';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import { loadLanternArt } from '../../../story/scenes/story-lantern-art';
import { FestivalAfterglowService } from '../../../story/services/festival-afterglow.service';
import { BALANCE } from '../../../../shared/config/balance.config';

import { ACT2_SALTLIGHT_EPILOGUE_DEX_NOS, SALTLIGHT_EPILOGUE_ANIMATIONS, playSaltlightEpilogue } from './act2-saltlight-epilogue';
import { SALTLIGHT_EPILOGUE_BEAT } from '../../../story/lib/campaigns/act2-epilogue.campaign';
import { jirachiDayBeat } from '../../../story/lib/jirachi-week';
import {
    POND_CUTSCENE_DEX_NOS,
    playPondUnlock,
    pondCutsceneAnimations,
} from '../hub-world/pond-cutscene';

/**
 * A2-0a, "The sea sound" (`act2.campaign.ts`): the sea is heard here from
 * that scene on, and never before it ("It was always just… flat").
 */
const SEA_SOUND_BEAT = 'act2.sea-sound';

/** A4-4a's beat (`act4.campaign.ts`): its home is this district. */
const ACT4_FESTIVAL_BEAT = 'act4.festival';

/** A festival's night, whatever the hour it is told at: the town's own, as it is at nine. */
const FESTIVAL_NIGHT: LightingFrame = lightingAtMinute(21 * 60);

/** What A2-0a looks at while the sea wakes: the bay, with Whiscash and Manaphy at its edges. */
const SEA_VIEW: StagePoint = { x: 600, y: 455 };

/**
 * How the festivals' lanterns float, in their scenes and left on the water
 * after them (`festival-afterglow.ts`): over the sea and the pier's boards
 * (`DISTRICT_DEPTHS.patch`), under the night's light and everything that
 * stands, so a walker on the pier passes over them; and with a red glow,
 * which stays red over blue water.
 */
const FLOATING_LANTERNS = { depth: DISTRICT_DEPTHS.patch + 0.5, glowColor: BALANCE.landingNight.floating.glow } as const;

/**
 * The player's own lantern (doc 92 §2.2): set off the pier's west side, out
 * past the crowd's (theirs go in from the bank). Blank paper for `blank`,
 * Jirachi's.
 */
export function ownFestivalLantern(pond: StagePoint, blank: boolean): LanternLaunch {
    return { x: pond.x - 78, y: pond.y + 34, drift: { x: -4, y: 30 }, ...(blank ? { blank: true } : {}) };
}

/** Whiscash makes the festival's lantern offer (doc 92 §2.2). */
const LANTERN_OFFER_LINE = 'story.lanterns.offer.whiscash';

/**
 * The Landing — the town's south district (doc 32 §2–§4, H3).
 *
 * Doc 32 §3 sends water, mail and leisure south: a beach with a pier the
 * shape of a T, where Whiscash's pond is, and an island of old stones for
 * Manaphy's spring. A Wingull courier by the signpost says where the mail
 * went (doc 87 §2).
 *
 * Everything an outdoor map needs — the painting, the colliders, the camera,
 * the walker, the stations, the `[E]` prompt, the exits, presence and ghosts,
 * the story-scene host and the chatter layer — is `DistrictScene`'s. What is
 * in this file is what the Landing IS: two counters and a courier, a sea, a pier,
 * and the road home.
 */
export class LandingScene extends DistrictScene {
    private readonly chat = inject(ChatService);
    private readonly fishing = inject(FishingService);
    private readonly pond = inject(PondOverlayService);
    private readonly battleSfx = inject(BattleSfxService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly sheetLoader = inject(SheetLoaderService);
    /** A festival bubble's words, for a screen reader (`bubbleOver`). */
    private readonly announcer = inject(LiveAnnouncer);
    private readonly afterglowRead = inject(FestivalAfterglowService);
    private readonly lanternWall = inject(LanternWallService);

    private ambientNpcs?: AmbientNpcSet;
    private sea?: LandingWater;
    private scenery?: LandingScenery;
    /** How far the story has brought the sea back (`LANDING_SEA_STAGES`): its look and its sound. */
    private seaStage: SeaStage = 'asleep';
    /** Where other players are drawn: fishing at the pier's places, and never off this map's ground. */
    private peerPlaces?: LandingPeers;
    /**
     * The pond's town-feature row (doc 19 §3.1 row 2), resolved per visit
     * through the read the Charter page renders: the door, the gray tint and
     * the walk-up line all follow it.
     */
    private pondUnlocked = false;
    /** How many times the courier has spoken, and in which visit. */
    private courierTalks = { visit: -1, talks: 0 };
    /** Last fishing phase seen by the update poll — emotes fire on edges. */
    private lastFishingPhase = 'idle';
    /**
     * A Lantern Festival's lanterns, still on the pond for the rest of its
     * game day (`festival-afterglow.ts`, owner R14 point 30). Put up per
     * visit, and after the festival's own scene; the scene's shutdown takes
     * them down (`setLanterns`).
     */
    private afterglow?: LanternWater;
    /** The lantern wall on the west shore, from the first festival on (`landing-lantern-wall-stand.ts`, doc 92 §2.1). */
    private readonly lanternStand = new LandingLanternWall({
        scene: this,
        wall: this.lanternWall,
        crashReports: this.crashReports,
        visit: () => this.currentVisit(),
        frame: () => this.outdoorLightingFrame(),
        reducedMotion: () => this.effectiveReducedMotion(),
        light: feed => this.night?.feed(feed) ?? (() => undefined),
        onUpdate: listener => this.onFrame('update', listener),
        addSolid: rect => this.addSolidRect(rect),
        addInteractable: def => this.addInteractable(def),
        removeInteractable: key => this.interactables.remove(key),
    });
    /** The map's night: its light map, its lamps and the moon on the sea (`landing-night.ts`). */
    private night?: LandingNight;
    /** A festival is playing: it is night on the map whatever the hour. */
    private festivalNight = false;

    constructor() {
        super(SOUTH_DESCRIPTOR);
    }

    protected override onDistrictPreload(): void {
        // icon/bg/beam registries (doc 30 §3), 404-tolerant.
        this.sheetLoader.preloadManifests(this);
        const weak = this.drawsSheetSea();
        const load = (art: { key: string; path: string }) => {
            if (!this.textures.exists(art.key)) this.load.image(art.key, this.assetService.getAssetUrl(art.path));
        };
        load(LANDING_ART.sprites);
        load(LANDING_ART.seaMask);
        if (weak) {
            const { key, path, frame } = LANDING_ART.seaSheet;
            if (!this.textures.exists(key)) this.load.spritesheet(key, this.assetService.getAssetUrl(path), frame);
        } else load(LANDING_ART.sea);
    }

    /** The Canvas renderer and a device drawing in software play the painted sheet; the shader is for the rest. */
    private drawsSheetSea(): boolean {
        return !(this.game.renderer as { gl?: unknown } | null)?.gl || this.ambienceGraphics.preset() === 'software';
    }

    protected override resetVisitState(): void {
        this.sheetLoader.initFromCache(this);
        this.ambientNpcs = undefined;
        this.sea = undefined;
        this.scenery = undefined;
        this.seaStage = 'asleep';
        this.peerPlaces = undefined;
        this.lastFishingPhase = 'idle';
        this.afterglow = undefined; // …and so did its lanterns
        this.festivalNight = false;
        this.night = undefined;
    }

    /** The town's light, or a festival's night while one is told. */
    protected override outdoorLightingFrame(): LightingFrame {
        return this.festivalNight ? FESTIVAL_NIGHT : super.outdoorLightingFrame();
    }

    /** A peer's ghost here opens their card (parent #4541). */
    protected override peerCardsEnabled(): boolean {
        return true;
    }

    /** The Tab menu's Travel page leaves from here (`town-travel.ts`). */
    protected override townTravelEnabled(): boolean {
        return true;
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        return SOUTH_STATIONS;
    }

    /** The freight, the palms, the tide line (`landing-pois.ts`). */
    protected override districtPois(): readonly DistrictPoi[] {
        return LANDING_POIS;
    }

    /**
     * The chat field owns 'e'/space while it has focus (doc 23 §4), and the
     * pond overlay owns input while it is up: neither key should activate
     * the counter behind the player.
     */
    protected override isUiCaptured(): boolean {
        return super.isUiCaptured() || this.chat.inputCaptured() || this.pondBusy();
    }

    /**
     * …and the pond vetoes the Tab menu for the same reason: it owns the
     * keys. The pond lives on THIS map (it moved out of the square), so this
     * is the one town scene where the menu could otherwise open over a cast.
     */
    protected override hubMenuAllowed(): boolean {
        return super.hubMenuAllowed() && !this.pondBusy();
    }

    /** The pond is up, or (a probe's) line is in the water. */
    private pondBusy(): boolean {
        return this.pond.isOpen() || this.fishing.active();
    }

    protected override async onDistrictCreate(): Promise<void> {
        await this.createStations();
        this.night = new LandingNight(this, {
            width: this.map.widthPx,
            height: this.map.heightPx,
            frame: () => this.outdoorLightingFrame(),
            reducedMotion: () => this.effectiveReducedMotion(),
        });
        this.createSea();
        this.scenery = new LandingScenery(this, {
            reducedMotion: () => this.effectiveReducedMotion(),
            bodies: () => this.rustlingBodies(),
            current: this.currentVisit(),
        });
        this.peerPlaces = new LandingPeers(() => this.stageGround());
        // Not awaited: its sheet is a CDN fetch, and the shore is whole without it.
        void this.lanternStand.refresh();
    }

    protected override async onDistrictReady(): Promise<void> {
        // The column of light the north road out plays (doc 30 §3.3, A5).
        this.installColumnChannel();
        this.mountChatter(this.stationChatterHost(), text =>
            createSpeechBubble(this, text, {
                zoom: this.cameras.main?.zoom ?? SOUTH_DESCRIPTOR.zoom,
                textSizeWorldPx: 8,
                depth: 62,
                maxWidthPx: 130,
                reducedMotion: prefersReducedMotion(),
            }),
        );
        this.installStationInput();
        this.installFishingFeedback();

        // Not awaited: they are the beach being busy.
        void this.createAmbientNpcs();
        // A festival played today still has its lanterns on the water.
        void this.mountFestivalAfterglow();
        // …and the arrival's story moment, whose one beat here (the pond's
        // unlock) needs the map staged.
        void this.raiseArrivalMoment().catch(this.crashReports.reportRejection('landing/arrival'));
    }

    /**
     * Arriving on the Landing is a story moment: `hub-enter` at this district
     * (doc 35 §2.1), which is the home the registry gives `square.pond`. The
     * pond and the Act 2 and Act 4 Landing scenes play on arrival.
     * (Pelipper's introduction moved to the post office with him, doc 87 §4.)
     */
    private raiseArrivalMoment(): Promise<void> {
        const alive = this.currentVisit();
        return this.playArrivalStory(this.raiseStoryMoment({ kind: 'hub-enter', where: this.descriptor.key }), due =>
            this.playArrival(due, alive),
        ).finally(() => {
            if (alive()) this.wakeOpenSea();
        });
    }

    /** Its arrival scenes (`playArrivalStory`): the story browser waits for them. */
    protected override raisesArrivalStory(): boolean {
        return true;
    }

    /** What the arrival's answer plays here: Saltlight's hand-off, an Act 2 or Act 4 scene, else the pond. */
    private async playArrival(due: DueStoryBeat | null, alive: () => boolean): Promise<void> {
        // Only the pond's own scene wakes the sea; any other finds it awake.
        if (due && due.beat.id !== 'square.pond') this.wakeOpenSea(0);
        // Saltlight's two scenes (A2-1a, A2-5e) are told on Saltlight's own
        // map: the Landing hands them off, and the hamlet plays them, records
        // the beat and sends the player back here (`SaltlightScene`). They are
        // told here, over the Saltlight dusk painting, only when the
        // hamlet's own painting will not load.
        const beat = due?.beat.id;
        if ((beat === 'act2.saltlight' || beat === SALTLIGHT_EPILOGUE_BEAT) && alive()) {
            if (await this.handOffRegionStory({ beat }, alive)) return;
        }
        if (due && (due.beat.id === SEA_SOUND_BEAT || due.beat.id === 'act2.saltlight')) {
            await this.playAct2Landing(due);
            return;
        }
        if (due && due.beat.id === jirachiDayBeat(4)) {
            await this.playLanternFestival(due);
            return;
        }
        if (due && due.beat.id === SALTLIGHT_EPILOGUE_BEAT) {
            await this.playSaltlightEpilogue(due);
            return;
        }
        if (due && due.beat.id === ACT4_FESTIVAL_BEAT) {
            await this.playAct4Festival(due);
            return;
        }
        await this.maybePlayPondUnlock(due);
    }

    /** Act 2's Landing scenes (`act2-landing-cutscenes.ts`): the sea sound, and Saltlight. */
    private async playAct2Landing(due: DueStoryBeat): Promise<void> {
        if (!this.scene.isActive()) return;
        try {
            const script = await this.buildStoryScript();
            if (!script || !this.scene.isActive()) return;
            const seaSound = due.beat.id === SEA_SOUND_BEAT;
            const play = seaSound ? playSeaSound : playSaltlight;
            await this.playingBeat(due.beat.id, () =>
                this.runStoryScene(script, [...ACT2_LANDING_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo], () =>
                    play({ ...this.act2LandingContext(script), playScoreCue: undefined, restoreTheme: undefined }),
                ),
            );
            await this.recordStoryBeat(due, due.beat.id);
        } catch (error) {
            this.crashReports.reportRejection('landing/act2')(error);
        }
    }

    /** A2-5e, after the act card: Ampharos at Saltlight, told over its painting (`act2-saltlight-epilogue.ts`). */
    private async playSaltlightEpilogue(due: DueStoryBeat): Promise<void> {
        if (!this.scene.isActive()) return;
        try {
            const script = await this.buildStoryScript();
            if (!script || !this.scene.isActive()) return;
            await this.playingBeat(due.beat.id, () =>
                this.runStoryScene(
                    script,
                    [...ACT2_SALTLIGHT_EPILOGUE_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    () => playSaltlightEpilogue(this.act2LandingContext(script)),
                    SALTLIGHT_EPILOGUE_ANIMATIONS,
                ),
            );
            if (!this.scene.isActive()) return;
            await this.recordStoryBeat(due, due.beat.id);
        } catch (error) {
            this.crashReports.reportRejection('landing/saltlight-epilogue')(error);
        }
    }

    /** A4-4a, the second Lantern Festival (`act4-festival-cutscene.ts`): the last night. */
    private async playAct4Festival(due: DueStoryBeat): Promise<void> {
        if (!this.scene.isActive()) return;
        // The lanterns' art, fetched while the cast loads.
        void loadLanternArt(this);
        try {
            const script = await this.buildStoryScript();
            if (!script || !this.scene.isActive()) return;
            const memory = await this.act4FestivalMemory();
            if (!this.scene.isActive()) return;
            await this.playingBeat(due.beat.id, () =>
                this.runStoryScene(
                    script,
                    [...ACT4_FESTIVAL_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    () => playAct4Festival(this.act2LandingContext(script), memory),
                    act4FestivalAnimations(script, memory),
                ),
            );
            if (!this.scene.isActive()) return;
            await this.recordStoryBeat(due, due.beat.id);
            // Its town lanterns are this festival's now (doc 92 §4).
            void this.lanternStand.refresh();
            // The lanterns stay on the water once the scene is over.
            await this.mountFestivalAfterglow();
            await this.offerFestivalLantern(script);
        } catch (error) {
            this.crashReports.reportRejection('landing/act4-festival')(error);
        }
    }

    /** What A4-4a remembers of this save (`Act4FestivalMemory`): the scene and its afterglow both read it. */
    private async act4FestivalMemory(): Promise<Act4FestivalMemory> {
        const choice = (id: string) => this.storyState.getChoice(id);
        const savings = await choice('bidoof-savings');
        const latias = await choice('latias-home');
        const lantern = await choice(BLANK_LANTERN_CHOICE.id);
        return {
            savings: savings === 'take' || savings === 'refuse' ? savings : null,
            kecleonDinner: await this.storyState.hasBeat('act2.epilogue.kecleon-dinner'),
            latias: latias === 'stay' || latias === 'come' ? latias : null,
            celebiMet: await this.storyState.hasBeat('act2.celebi'),
            lantern: lantern === 'name' || lantern === 'song' || lantern === 'fit' ? lantern : null,
            ribbon: await this.storyState.hasBeat('act4.enamorus'),
        };
    }

    /**
     * A Lantern Festival played today, whose next beat has not (owner, R14
     * point 30: "it would be nice if the lanterns lingered in the pond for
     * the rest of the day or until the user moves onto another plot
     * point"): its lanterns float where the scene left them, lit, bobbing
     * and flickering (still under reduced motion), their light following the
     * town's (faint by day, full at night). Once a visit, and again right
     * after the festival's scene, which is where they come from.
     */
    private async mountFestivalAfterglow(): Promise<void> {
        const currentVisit = districtArtVisit(this);
        const alive = () => currentVisit() && this.scene.isActive() && !this.afterglow;
        try {
            const festival = await this.afterglowRead.current();
            const pond = LANDING_FESTIVAL_POINT;
            if (!festival || !alive()) return;
            const lanterns =
                festival === 'act2'
                    ? act2AfterglowLanterns(pond, this.stationAt('spring'))
                    : act4AfterglowLanterns(pond, await this.act4FestivalMemory());
            // The player's own, written today (at the festival's offer or
            // the wall), floats with the town's for the rest of the day.
            const own = await this.lanternWall.own();
            if (own && own.dayKey === this.lanternWall.today()) lanterns.push(ownFestivalLantern(pond, own.word === 'blank'));
            if (!alive()) return;
            void loadLanternArt(this);
            const water = setLanterns(this, {
                pond: festivalPondLight(pond),
                expected: lanterns.length,
                reducedMotion: this.effectiveReducedMotion(),
                ...FLOATING_LANTERNS,
                sky: false,
                glowLevel: () => this.afterglowLevel(),
            });
            this.afterglow = water;
            this.lightFrom(water);
            await water.launch(lanterns, { settled: true });
        } catch (error) {
            this.crashReports.reportRejection('landing/festival-afterglow')(error);
        }
    }

    /**
     * After a festival's scene, and after its beat is recorded (doc 92 §2.2,
     * §2.3): Whiscash offers one name, and the lantern picker opens. Picking
     * writes the player's lantern, which goes out onto the pond with the
     * town's and up on the wall on the shore; closing the picker writes nothing.
     * Nothing waits on it: the beat is already recorded, so a player who
     * closes it, or whose write fails, has finished the festival exactly as
     * before. Skipped on a game day this save already wrote a lantern (the
     * wall's once a day: the festival's offer counts as that day's).
     */
    private async offerFestivalLantern(script: StoryScript): Promise<void> {
        try {
            if (!this.scene.isActive() || !(await this.lanternWall.canWriteToday()) || !this.scene.isActive()) return;
            const whiscash = ACT2_FESTIVAL_CAST.whiscash;
            const speaker = { ...whiscash, name: this.storyState.speciesName(whiscash.species) };
            await this.sayStory([script.as(speaker)(LANTERN_OFFER_LINE, 'Happy')]);
            if (!this.scene.isActive()) return;
            const ref = this.dialogService.openDialog(LANTERN_DIALOG, { data: { mode: 'pick' } });
            const written = await firstValueFrom(ref.closed, { defaultValue: null });
            if (!written || !this.scene.isActive()) return;
            void this.lanternStand.refresh();
            await this.afterglow?.launch([ownFestivalLantern(LANDING_FESTIVAL_POINT, written === 'blank')]);
        } catch (error) {
            this.crashReports.reportRejection('landing/lantern-offer')(error);
        }
    }

    /** The lanterns on the water light the sea, the boards and whoever stands by them. */
    private lightFrom(water: LanternWater): void {
        this.night?.feed(() => floatingLanternLights(water.flames()));
    }

    /** The afterglow's light: `festivalAfterglowDayGlow` in daylight, full as the town's night comes on. */
    private afterglowLevel(): number {
        const day = BALANCE.festivalAfterglowDayGlow;
        return day + (1 - day) * this.outdoorLightingFrame().emissiveStrength;
    }

    /** The Act 2 Landing context, shared by its scenes. */
    private act2LandingContext(script: StoryScript): Act2LandingContext {
        return {
            scene: this,
            director: this.sceneDirector!,
            stage: this.sceneStage!,
            script,
            speciesName: species => this.storyState.speciesName(species),
            say: lines => this.sayStory(lines),
            stationAt: key => this.stationAt(key) ?? null,
            playerSprite: this.player.sprite,
            reducedMotion: () => this.effectiveReducedMotion(),
            restoreCamera: () => this.restoreCameraFollow(),
            playScoreCue: () => this.playScoreCue(),
            // Back to the place's sound: the sea's track once it is heard, not the harbor theme under it.
            restoreTheme: () => this.musicService.crossfadeTo(this.mapMusic(), 1200),
            fadeOut: ms => this.fadeOut(ms),
            nightfall: () => {
                this.festivalNight = true;
                return { destroy: () => (this.festivalNight = false) };
            },
            lanternLight: water => this.lightFrom(water),
            floatingLanterns: FLOATING_LANTERNS,
            setPlayerVisible: visible => this.setPlayerVisible(visible),
            placeStation: (key, at) => this.placeStationKeeper(key, at),
            hearSea: () => this.hearSea(),
            map: this.storyMap,
            faceStation: (key, toward) => {
                const npc = this.stationNpcs.get(key);
                if (!npc?.driver || !npc.sprite.active) return;
                // A keeper rests facing down (`DistrictScene.createStationNpc`).
                npc.driver.setIdle(toward ? stageDirection(toward.x - npc.sprite.x, toward.y - npc.sprite.y) : 'down');
            },
            bubbleOver: (body, text, speaker) => this.festivalBubble(body, text, speaker),
        };
    }

    /**
     * A2-4b's crowd says most of its lantern lines overhead (doc 68 §2.6: "the
     * chatter layer can carry this cheaply"): the chatter layer's bubble, at
     * its readable size, above the night tint, and said to a screen reader
     * too, since canvas text is not read out.
     */
    private festivalBubble(body: Phaser.GameObjects.Sprite, text: string, speaker: string): { destroy(): void } | null {
        if (!this.scene.isActive() || !body.active) return null;
        const bubble = createSpeechBubble(this, text, {
            zoom: this.cameras.main?.zoom ?? SOUTH_DESCRIPTOR.zoom,
            textSizeWorldPx: 8,
            depth: STORY_LIGHT_DEPTH + 8,
            maxWidthPx: 110,
            reducedMotion: this.effectiveReducedMotion(),
        });
        const at = chatBubbleAnchor(body);
        bubble.setPosition(at.x, at.y);
        void this.announcer.announce(speaker ? `${speaker}: ${text}` : text);
        return bubble;
    }

    /**
     * Jirachi's day 4, the Lantern Festival on the pond (doc 68 A2-4b,
     * `act2-festival-cutscene.ts`), and the choice `blank-lantern`.
     */
    private async playLanternFestival(due: DueStoryBeat): Promise<void> {
        if (!this.scene.isActive()) return;
        // The lanterns' art, fetched while the cast loads.
        void loadLanternArt(this);
        try {
            const script = await this.buildStoryScript();
            if (!script || !this.scene.isActive()) return;
            const celebiMet = await this.storyState.hasBeat('act2.celebi');
            if (!this.scene.isActive()) return;
            // The first festival is the night before the wall: told again, it
            // is told without one, on the ground the bank's crowd stands on.
            this.lanternStand.takeDown();
            const answer = await this.playingBeat(due.beat.id, () =>
                this.runStoryScene(
                    script,
                    [...ACT2_FESTIVAL_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    () => playLanternFestival(this.act2LandingContext(script), { celebiMet }),
                    act2FestivalAnimations(script, { celebiMet }),
                ),
            );
            if (!this.scene.isActive()) return;
            if (answer) await this.storyState.setChoice(BLANK_LANTERN_CHOICE.id, answer);
            await this.recordStoryBeat(due, due.beat.id);
            // From this night on, the town's lanterns hang on the shore.
            void this.lanternStand.refresh();
            // The lanterns stay on the water once the scene is over.
            await this.mountFestivalAfterglow();
            await this.offerFestivalLantern(script);
        } catch (error) {
            this.crashReports.reportRejection('landing/festival')(error);
        } finally {
            if (this.scene.isActive() && !this.lanternStand.stands) void this.lanternStand.refresh();
        }
    }

    /** Stand a keeper elsewhere for a scene, and put it back on its post after. */
    private placeStationKeeper(key: string, at: StagePoint | null): void {
        const npc = this.stationNpcs.get(key);
        const post = at ?? this.stationAt(key);
        if (!npc?.sprite.active || !post) return;
        const lift = { x: npc.shadow.x - npc.sprite.x, y: npc.shadow.y - npc.sprite.y };
        npc.sprite.setPosition(post.x, post.y);
        npc.shadow.setPosition(post.x + lift.x, post.y + lift.y);
        sortMonByFeet(npc.sprite, npc.shadow);
    }

    // ─── the sea ───

    /**
     * Where the sea is as this visit starts. Only a shut pond's sea is asleep
     * (`isPondOpen`, the predicate fishing asks), so nobody fishes over gray
     * water. The one visit that opens asleep with the pond open is the one
     * whose arrival plays `square.pond`: Whiscash wakes the sea in it, and
     * `wakeOpenSea` does if that scene does not play. A save that cannot be
     * read never locks the sea gray.
     */
    private async readSeaStage(): Promise<SeaStage> {
        try {
            if (await this.storyState.hasBeat(SEA_SOUND_BEAT)) return 'heard';
            return this.pondUnlocked && (await this.storyState.hasBeat('square.pond')) ? 'awake' : 'asleep';
        } catch {
            return 'awake';
        }
    }

    /**
     * The sea gets to `stage` (`LANDING_SEA_STAGES`): its color over `ms`, and
     * its sound. The beach's song is the same track at both of the stages that
     * have it, so the waves come in under it and it is not started again.
     */
    private bringSeaTo(stage: SeaStage, ms?: number): void {
        if (!seaIsFurther(stage, this.seaStage)) return;
        this.seaStage = stage;
        const { colored, sound } = LANDING_SEA_STAGES[stage];
        if (colored) void this.sea?.wake(ms);
        if (sound) this.placeSound.play(sound);
    }

    /** The pond is open, so the sea is awake. Nothing to do when it is already. */
    private wakeOpenSea(ms?: number): void {
        if (this.pondUnlocked) this.bringSeaTo('awake', ms);
    }

    /** The sea (`LandingWater`): gray and still while the pond is a forgotten place. */
    private createSea(): void {
        const night = this.night!;
        this.sea = new LandingWater(this, {
            night: () => night.onWater(),
            reducedMotion: () => this.effectiveReducedMotion(),
            weak: () => this.drawsSheetSea(),
            colored: LANDING_SEA_STAGES[this.seaStage].colored,
        });
        this.loadNightSea();
    }

    /** What shines on the water is a picture of its own, fetched when it first gets dark. */
    private loadNightSea(): void {
        const { key, path } = LANDING_ART.seaNight;
        if (this.drawsSheetSea() || this.textures.exists(key)) return;
        const stop = this.onFrame('update', () => {
            if (this.outdoorLightingFrame().duskMix <= 0) return;
            stop();
            this.load.image(key, this.assetService.getAssetUrl(path));
            this.load.start();
        });
    }

    /**
     * A2-0a: "Waves come in, and go out… You can hear them." The camera goes
     * down to the water (a cut under reduced motion), and then the waves
     * swell in under the song. Blue, moving and with its song since the pond
     * opened, the sea keeps all three as they are.
     */
    private async hearSea(): Promise<void> {
        const camera = this.cameras.main;
        if (this.effectiveReducedMotion()) {
            camera.stopFollow();
            camera.centerOn(SEA_VIEW.x, SEA_VIEW.y);
        } else {
            await bounded(this.sceneDirector!.panTo(SEA_VIEW, BALANCE.landingSea.lookMs));
        }
        if (!this.scene.isActive()) return;
        this.bringSeaTo('heard');
    }

    /** Whose feet rustle a bush: the walker's, and every ghost's. */
    private rustlingBodies(): RustleBody[] {
        const sprite = this.player?.sprite;
        const box = sprite?.body as Phaser.Physics.Arcade.Body | null | undefined;
        if (!sprite?.visible || !box) return [];
        return [{ id: 'leader', x: box.center.x, y: box.center.y, halfW: box.halfWidth, halfH: box.halfHeight }];
    }

    /** Everyone else here, where this map can draw them (`LandingPeers`). */
    protected override peersHere(): PeerPresence[] {
        const peers = super.peersHere();
        return this.peerPlaces?.place(peers) ?? peers;
    }

    // ─── the stations (doc 32 §3) ───

    /**
     * The pond is a forgotten place until `square.pond` (doc 19): Whiscash is
     * in the mud, gray, and says so on walk-up. Every other counter here is
     * open — the trade post's feature gate was never enforced at the station
     * in the square either, and H3 is a move, not a re-gating.
     */
    protected override stationForgotten(station: DistrictStationDef): boolean {
        return station.key === 'pond' && !this.pondUnlocked;
    }

    /**
     * The open pond says how many others are fishing there (doc 108 §3), as
     * the café's sign says how many are inside. The prompt asks every frame,
     * so the count follows them while the player stands here.
     */
    protected override stationPromptLabel(station: DistrictStationDef): string {
        const fishing = station.key === 'pond' && this.pondUnlocked ? this.othersFishing() : 0;
        if (fishing > 0) return this.storyText('story.district.south.pondFishing', { n: String(fishing) });
        return super.stationPromptLabel(station);
    }

    /** Not `PierService`'s count: that one is empty until this player's own lake is open. */
    private othersFishing(): number {
        if (!BALANCE.sharedPier || !this.session.hasCompany()) return 0;
        return this.visiblePeersIn('south').filter(isLakeOpen).length;
    }

    /** On the shared pier the lake shows and says them (`LakeSpeechService`), for as long as it has a scene to draw. */
    protected override chatShownElsewhere(): boolean {
        return BALANCE.sharedPier && this.fishing.lakeUp();
    }

    /** The lantern wall's `[E]` opens its panel (doc 92 §2.4); everything else on the map is the base's. */
    protected override interactWith(key: string): Promise<boolean> {
        if (key !== LANTERN_WALL_KEY || !this.lanternStand.stands) return super.interactWith(key);
        if (this.dialogBusy || this.cutsceneActive || this.isUiCaptured()) return Promise.resolve(false);
        void this.openLanternWall();
        return Promise.resolve(true);
    }

    /**
     * The wall's panel, holding the map's input until it closes; the wall is
     * drawn again after, with the lantern just written and the day's sample
     * the panel read.
     */
    private async openLanternWall(): Promise<void> {
        this.dialogBusy = true;
        try {
            const ref = this.dialogService.openDialog(LANTERN_DIALOG, { data: { mode: 'wall' } });
            await firstValueFrom(ref.closed, { defaultValue: null });
        } catch (error) {
            this.crashReports.reportRejection('landing/lantern-wall')(error);
        } finally {
            this.dialogBusy = false;
        }
        if (this.scene.isActive()) void this.lanternStand.refresh();
    }

    protected override async openStation(key: string): Promise<void> {
        switch (key as SouthStationKey) {
            case 'spring':
                this.openSimpleDialog(LuminousSpringDialogComponent);
                return;
            case 'courier':
                await this.talkToCourier();
                return;
            case 'pond':
                await this.openPondStation();
                return;
        }
    }

    private openSimpleDialog(
        component: Parameters<typeof this.dialogService.open>[0],
        data?: unknown,
    ): void {
        this.dialogBusy = true;
        const ref = this.dialogService.open(component, data === undefined ? undefined : { data });
        void firstValueFrom(ref.closed).then(() => {
            this.dialogBusy = false;
        });
    }

    /** A dialog closed: re-read the pond's Gate, then the labels it colours. */
    protected override onUiClosed(): void {
        super.onUiClosed();
        void this.isPondOpen().then(unlocked => {
            if (!this.scene.isActive() || unlocked === this.pondUnlocked) return;
            this.pondUnlocked = unlocked;
            this.refreshStationTints();
            this.wakeOpenSea();
        });
    }

    // ─── Whiscash Pond (doc 27) ───

    /**
     * The pond's door: its town-feature row, through `FeatureGateService` —
     * one predicate for the pier, the Charter page and the square's south
     * signpost. Total: an unreadable save is a shut pond.
     *
     * Once the unlock scene has played the pier stays open for good: the
     * slow path is a fresh rank read and `penalizeRp` can drop below it, but
     * `isFeatureRemembered` reads the `square.pond` beat before either gate.
     */
    private isPondOpen(): Promise<boolean> {
        return this.featureGates.isRemembered('pond');
    }

    /**
     * The pond's Gate (doc 27 §1), re-read per visit (a clear or a rank-up
     * since the last one can open it), and with it the sea's stage and sound.
     * The sound is claimed before the district's music, so the beach's song
     * is the first note and the harbor theme never starts. Whatever scene
     * comes next lets it go at its own start (`AmbienceService`: the claim is
     * this visit's), and the song with it.
     */
    protected override async beforeDistrictMusic(): Promise<void> {
        const alive = this.currentVisit();
        this.pondUnlocked = await this.isPondOpen();
        this.seaStage = await this.readSeaStage();
        const { sound } = LANDING_SEA_STAGES[this.seaStage];
        if (sound && alive() && this.scene.isActive()) this.placeSound.play(sound);
    }

    /**
     * Has the unlock scene played? NOT the door — the door opens the moment
     * the gate passes, which is exactly when this scene is still due. The
     * beat is the scene's own "already played" guard and it is the beat's
     * only writer (audit 2026-09-11 §F2).
     */
    private async hasPondBeat(): Promise<boolean> {
        try {
            return await this.storyState.hasBeat('square.pond');
        } catch {
            // Unreadable save: shut, never crashed open.
            return false;
        }
    }

    /**
     * A closed line while the pond is forgotten, the full-view lake once it
     * is remembered. The walker is held
     * (`dialogBusy`) until the pond has closed and its lake has let Phaser go.
     */
    private async openPondStation(): Promise<void> {
        if (!this.pondUnlocked) {
            try {
                const script =
                    (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
                if (!script) return;
                const whiscash = script.as({
                    species: 'Whiscash',
                    dexNo: 340,
                    name: this.storyState.speciesName('Whiscash'),
                });
                await this.sayStory([whiscash('story.square.pond.closed')]);
            } catch (error) {
                this.crashReports.reportRejection('landing/pond-closed-line')(error);
            }
            return;
        }
        this.wakeOpenSea(0); // Nobody fishes over gray water, however they got here.
        // Not awaited, as a dialog's `closed` is not: the handler returns
        // once the pond is up (`openDistrictStation` awaits it).
        this.dialogBusy = true;
        void this.pond.open().then(() => {
            this.dialogBusy = false;
        });
    }

    /**
     * The `square.pond` unlock (doc 27 §1), which moved south with the pond.
     *
     * It used to fire on hub entry, staging Whiscash at a station that is no
     * longer in the square — so it fires on arrival HERE instead, which is
     * also where the scene reads best: the elder surfaces at the end of the
     * pier, and the grudge (Manaphy's spring, "next door") is the island
     * across the water.
     *
     * It plays when the pond's DOOR is open and the scene has not played yet
     * — the door being the pond's town-feature row (first graypatch + Tiny
     * Woods cleared, or Bronze rank). The campaign registry's gate for
     * `square.pond` requires that door too, plus the charter and Frosty
     * Forest (R76), so the director never hands the pond to a shut door; a
     * door opened before Frosty Forest (the Bronze road) still plays it
     * here. So the beat is recorded through the director when this
     * arrival's answer was the pond, and straight onto the save when only
     * the door opened it.
     */
    private async maybePlayPondUnlock(due: DueStoryBeat | null): Promise<void> {
        if (!this.scene.isActive()) return;
        try {
            if (await this.hasPondBeat()) return;
            if (!(await this.isPondOpen())) return;
            const script =
                (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
            if (!script || !this.scene.isActive()) return;

            await this.playingBeat('square.pond', () => this.runStoryScene(
                script,
                POND_CUTSCENE_DEX_NOS,
                () =>
                    playPondUnlock({
                        stage: this.sceneStage!,
                        director: this.sceneDirector!,
                        script,
                        speciesName: species => this.storyState.speciesName(species),
                        say: lines => this.sayStory(lines),
                        pondPoint: this.stationAt('pond') ?? SOUTH_STATIONS.find(row => row.key === 'pond')!,
                        springPoint: this.stationAt('spring'),
                        playerSprite: this.player.sprite,
                        playSfx: (key, volume) => void this.battleSfx.play(key, { volume }),
                        wakeSea: () => this.bringSeaTo('awake'),
                        restoreCamera: () => this.restoreCameraFollow(),
                    }),
                pondCutsceneAnimations(),
            ));
            await this.recordStoryBeat(due, 'square.pond');
            this.pondUnlocked = true;
            this.refreshStationTints();
        } catch (error) {
            // A cutscene failure must never gate the feature behind it.
            this.crashReports.reportRejection('landing/pond-unlock')(error);
        }
    }

    /**
     * The lake's canvas-side feedback: the
     * bite pops a '!' over the player and the landing a '♪'. And the line is
     * reeled in on the way out — a fishing session must not tick over the
     * scene the player walked into.
     */
    private installFishingFeedback(): void {
        const updateFishingFeedback = () => {
            const phase = this.fishing.phase();
            if (phase === this.lastFishingPhase) return;
            this.lastFishingPhase = phase;
            const sprite = this.player?.sprite;
            if (!sprite) return;
            if (phase === 'bite') {
                void new CutsceneDirector(this, {
                    onExclaim: () => void this.battleSfx.play('EVT_Emote_Exclaim_Surprised'),
                }).emote(sprite, '!');
            } else if (phase === 'landed') {
                void new CutsceneDirector(this).emote(sprite, '♪');
            }
        };
        this.onFrame('update', updateFishingFeedback);
        this.events.once('shutdown', () => {
            this.fishing.end();
        });
    }

    // ─── the courier (doc 87 §2.2) ───

    /**
     * Wingull on the pier says where the post went: the next of
     * `COURIER_LINES` this visit, in a story box, and nothing opens. The
     * Trade Post and its Pelipper moved to the Pelipper Post Office on the
     * Guild Grounds (doc 87 §2), so a player who comes down here for it is
     * told where to go instead of finding the counter gone.
     */
    private async talkToCourier(): Promise<void> {
        const station = SOUTH_STATIONS.find(row => row.key === 'courier');
        if (!station?.npcId || !station.npcName) return;
        if (this.dialogBusy || this.cutsceneActive) return;
        const visit = this.debugLifecycleVisit;
        if (this.courierTalks.visit !== visit) this.courierTalks = { visit, talks: 0 };
        const key = COURIER_LINES[cycleLineIndex(this.courierTalks.talks++, COURIER_LINES.length)];
        if (!key) return;
        this.dialogBusy = true;
        try {
            await this.sayStory([{
                text: this.storyText(key),
                speaker: { dexNo: Number(station.npcId), name: this.storyState.speciesName(station.npcName), emotion: 'Happy' },
            }]);
        } finally {
            if (this.debugLifecycleVisit === visit) this.dialogBusy = false;
        }
    }

    // ─── the map's own NPCs (doc 32 §2) ───

    /** The map's own townsfolk, talkable where they have a row (#1887). */
    private async createAmbientNpcs(): Promise<void> {
        const currentVisit = districtArtVisit(this);
        const alive = () => currentVisit() && this.scene.isActive();
        const npcs = await mountAmbientNpcs(this, this.pokemonLoader, {
            npcs: this.map.npcs,
            stations: SOUTH_STATIONS.map(station => this.stationPoint(station)),
            sceneKey: this.descriptor.key,
            map: 'south',
            stillAlive: alive,
        });
        if (!alive()) { npcs.destroy(); return; }
        this.ambientNpcs = npcs;
        for (const npc of npcs.npcs) {
            if (npc.interactable) this.addInteractable(npc.interactable, npc);
        }
    }

    // ─── ambient chatter (doc 20 §5) ───

    /** The chat panel and the pond both own the screen. */
    protected override chatterBusy(): boolean {
        return this.chat.panelOpen() || this.pondBusy();
    }

    protected override onShutdown(): void {
        this.lanternStand.takeDown();
        this.sea?.destroy();
        this.sea = undefined;
        this.scenery?.destroy();
        this.scenery = undefined;
        this.ambientNpcs?.destroy();
        this.ambientNpcs = undefined;
        super.onShutdown();
    }
}
