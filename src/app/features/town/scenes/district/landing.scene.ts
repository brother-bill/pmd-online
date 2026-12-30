import type Phaser from 'phaser';
import { inject } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from './district.scene';
import type { AmbientNpcSet, DistrictPropSet } from './district-props';
import { mountAmbientNpcs, mountMapDecorations } from './district-props';
import type { MountedAnimLayer } from '../../../../core/scenes/district-kit/district-anim-layer';
import { createLandingPierDeck, mountLandingSea } from './landing-lighting';
import { districtArtVisit } from '../../../../core/scenes/district-kit/district-lighting';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { COURIER_LINES, type SouthStationKey } from './landing-stations';
import { cycleLineIndex } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictPoi } from './district-poi';
import { LANDING_POIS } from './landing-pois';
import {
    POND_WASH_REGION,
    SOUTH_DESCRIPTOR,
    SOUTH_SEA_PROPS,
    SOUTH_STATIONS,
} from './landing-stations';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { GraypatchWash } from '../../../story/lib/graypatch-wash';
import { belowTextureKey } from '../../../../core/scenes/district-kit/district-descriptor';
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
import { GUILD_LAMP_SHEETS } from './guild-grounds-lamps';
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

/** The pond's colour coming back, during (or instead of) its scene. */
const POND_HEAL_MS = 3000;

/**
 * The festival's lanterns left on the water (`festival-afterglow.ts`): over
 * the sea and the pier's boards (`DISTRICT_DEPTHS.patch`), under the
 * lighting's ground bands and everything that stands, so a walker on the
 * pier passes over them.
 */
const AFTERGLOW_DEPTH = DISTRICT_DEPTHS.patch + 0.5;

/**
 * The player's own lantern on the pond (doc 92 §2.2): set off the pier's
 * end, past Whiscash, into open water, clear of the crowd's (theirs go in
 * from the bank and the pier's sides). Blank paper for `blank`, Jirachi's.
 */
export function ownFestivalLantern(pond: StagePoint, blank: boolean): LanternLaunch {
    return { x: pond.x, y: pond.y + 12, drift: { x: 0, y: 30 }, ...(blank ? { blank: true } : {}) };
}

/** Whiscash makes the festival's lantern offer (doc 92 §2.2). */
const LANTERN_OFFER_LINE = 'story.lanterns.offer.whiscash';

/**
 * The Landing — the town's south district (doc 32 §2–§4, H3).
 *
 * Doc 32 §3 sends water, mail and leisure south, onto PMDO's `base_camp`: a
 * beach camp with a ferry dock, palms at the corners, three plinths up the
 * path, and the one thing no other map in town has — real water, a ten-frame
 * sea filling the bottom band (`animLayers`, doc 32 §2). Whiscash's pond is a
 * pier over it now, and Manaphy's spring is the centre plinth. Pelipper sorted
 * the mail here until the Pelipper Post Office opened on the Guild Grounds
 * (doc 87 §2); a Wingull courier on the pier says so.
 *
 * Everything an outdoor map needs — the painting, the colliders, the camera,
 * the walker, the stations, the `[E]` prompt, the exits, presence and ghosts,
 * the story-scene host and the chatter layer — is `DistrictScene`'s. What is
 * in this file is what the Landing IS: two counters and a courier, a sea, a pier with its
 * boards laid back on, and the road home.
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

    private decorations?: DistrictPropSet;
    private ambientNpcs?: AmbientNpcSet;
    private sea?: MountedAnimLayer;
    /**
     * The pond's town-feature row (doc 19 §3.1 row 2), resolved per visit
     * through the read the Charter page renders: the door, the gray tint and
     * the walk-up line all follow it.
     */
    private pondUnlocked = false;
    /** How many times the courier has spoken, and in which visit. */
    private courierTalks = { visit: -1, talks: 0 };
    /**
     * The pond's water, gray while its scene (`square.pond`) has not played
     * — a real desaturation over the patch of sea round the pier's end,
     * healed during that scene.
     */
    private pondWash?: GraypatchWash;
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
        // icon/objects/bg/beam registries (doc 30 §3), 404-tolerant — the
        // map's own flower beds come from `objects/`.
        this.sheetLoader.preloadManifests(this);
        // The street lamps' posts, up with the painting (`landing-lights.ts`).
        for (const sheet of Object.values(GUILD_LAMP_SHEETS)) {
            if (!this.textures.exists(sheet.key)) this.load.image(sheet.key, this.assetService.getAssetUrl(sheet.path));
        }
    }

    protected override resetVisitState(): void {
        this.sheetLoader.initFromCache(this);
        this.decorations = undefined;
        this.ambientNpcs = undefined;
        this.sea = undefined;
        this.pondWash = undefined; // the last visit's shut down with it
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

    /** The dock, the palms, the plinths, the tide line (`landing-pois.ts`). */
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
        // The pond's Gate (doc 27 §1), re-read per visit: a clear or a rank-up
        // since the last one can open it.
        this.pondUnlocked = await this.isPondOpen();
        // The water stays forgotten until the pond's scene has played — the
        // door can open first (that is when the scene is due, on arrival)
        const remembered = await this.hasPondBeat();
        if (!this.scene.isActive()) return;
        if (!remembered) this.washPond();
        await this.createStations();
        this.createPierDeck();
        this.night = new LandingNight(this, {
            width: this.map.widthPx,
            height: this.map.heightPx,
            frame: () => this.outdoorLightingFrame(),
            reducedMotion: () => this.effectiveReducedMotion(),
            addSolid: rect => this.addSolidRect(rect),
        });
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

        // The sea and the scenery LAST and un-awaited: the painting already
        // has frame 0 of the water composited and the camp reads as a camp
        // without a flower in it, so holding the fade-in on two CDN fetches
        // would trade a visible delay for a ripple.
        void this.createSea();
        void this.createSetDressing();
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
        );
    }

    /** Its arrival scenes (`playArrivalStory`): the story browser waits for them. */
    protected override raisesArrivalStory(): boolean {
        return true;
    }

    /** What the arrival's answer plays here: Saltlight's hand-off, an Act 2 or Act 4 scene, else the pond. */
    private async playArrival(due: DueStoryBeat | null, alive: () => boolean): Promise<void> {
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
        // An open pond whose scene could not play (no script to tell it with)
        // still gets its colour back rather than staying gray and open
        if (this.pondUnlocked && this.scene.isActive()) await this.healPond(POND_HEAL_MS);
    }

    /** Act 2's Landing scenes (`act2-landing-cutscenes.ts`): the sea sound, and Saltlight. */
    private async playAct2Landing(due: DueStoryBeat): Promise<void> {
        if (!this.scene.isActive()) return;
        try {
            const script = await this.buildStoryScript();
            if (!script || !this.scene.isActive()) return;
            const seaSound = due.beat.id === SEA_SOUND_BEAT;
            const play = seaSound ? playSeaSound : playSaltlight;
            // A2-0a opens on "Waves come in, and go out… You can hear them":
            // the bed swells in with that line and stays for the visit, the
            // sea's own track (`AMBIENCE_BGM.landingSea`) taking over from
            // the harbor theme with it.
            if (seaSound) this.placeSound.play('landing-sea');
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
            const pond = this.stationAt('pond');
            if (!festival || !pond || !alive()) return;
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
                depth: AFTERGLOW_DEPTH,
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
            const pond = this.stationAt('pond');
            if (pond) await this.afterglow?.launch([ownFestivalLantern(pond, written === 'blank')]);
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
            setPlayerVisible: visible => this.setPlayerVisible(visible),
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

    // ─── the pond's graypatch ───

    private washPond(): void {
        if (this.pondWash) return;
        this.pondWash = new GraypatchWash(this, {
            region: POND_WASH_REGION,
            // The fallback overlay sits on the water, under the pier's boards
            overlayDepth: DISTRICT_DEPTHS.animLayer + 0.5,
        });
        void this.pondWash.wash(1, 0);
    }

    /** Give the water its colour back over `ms`, then take the wash down. */
    private async healPond(ms: number): Promise<void> {
        const wash = this.pondWash;
        if (!wash) return;
        await wash.heal(ms);
        wash.destroy();
        if (this.pondWash === wash) this.pondWash = undefined;
    }

    // ─── the sea (doc 32 §2 `animLayers`) ───

    /**
     * The ten-frame sea, over the bottom band of the beach.
     *
     * This is `animLayers`' first consumer: the map declares the sheet, the
     * region and the rate, and `mountAnimLayer` draws it below the player.
     * Under the reduced-motion opt-out it holds frame 0 — which is the frame
     * the painting already has composited, so the opt-out and an unreachable
     * CDN look identical, and neither leaves a hole.
     */
    private async createSea(): Promise<void> {
        const currentVisit = districtArtVisit(this);
        for (const layer of this.map.animLayers) {
            const mounted = await mountLandingSea(
                this, this.assetService, this.descriptor.key, layer, prefersReducedMotion(),
            );
            if (!mounted) continue;
            if (!currentVisit() || !this.scene.isActive()) {
                mounted.destroy();
                return;
            }
            this.sea = mounted;
        }
    }

    /**
     * Lay the pier's missing boards (see `PIER_DECK`).
     *
     * The deck is cut from the painting itself — a strip of the pier's own
     * planks, added as a frame on the map texture — so it cannot drift from
     * the art around it. Above the sea, because the sea carries the same gap;
     * below everything that walks on it.
     *
     * Stacked copies of the slice rather than one `TileSprite`: a tile sprite
     * redraws a non-power-of-two frame into a POT fill canvas, so this 56×8
     * strip would be stretched to 64 wide and stop lining up with the posts
     * it is cut from. Four images at 1:1 have no such opinion.
     */
    private createPierDeck(): void {
        createLandingPierDeck(this, belowTextureKey(this.descriptor));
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
     * The sea's bed (`AmbienceService`, owner R21 point 33), on every visit
     * from the one where A2-0a played; that scene starts it itself. It is
     * the Landing's sound from then on: the generated wash under the owner's
     * sea track, claimed before the district's music so the sea's track is
     * the first note and the harbor theme never starts. Whatever scene
     * comes next lets it go at its own start (`AmbienceService`: the claim
     * is this visit's), and the sea's track with it.
     */
    protected override async beforeDistrictMusic(): Promise<void> {
        let heard: boolean;
        try {
            heard = await this.storyState.hasBeat(SEA_SOUND_BEAT);
        } catch {
            return; // an unreadable save keeps the old, quiet Landing
        }
        if (heard && this.scene.isActive()) this.placeSound.play('landing-sea');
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
     * pier the player is standing on, and the grudge he nods at (Manaphy's
     * spring, "next door") is genuinely next door, 152px up the path.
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
                        pondPoint: this.stationAt('pond') ?? { x: 252, y: 476 },
                        springPoint: this.stationAt('spring'),
                        playerSprite: this.player.sprite,
                        playSfx: (key, volume) => void this.battleSfx.play(key, { volume }),
                        restoreCamera: () => this.restoreCameraFollow(),
                        healPond: ms => this.healPond(ms),
                    }),
                pondCutsceneAnimations(),
            ));
            await this.recordStoryBeat(due, 'square.pond');
            this.pondUnlocked = true;
            this.refreshStationTints();
        } catch (error) {
            // A cutscene failure must never gate the feature behind it.
            this.crashReports.reportRejection('landing/pond-unlock')(error);
            // …and the water does not stay half-healed: the caller heals it
            // when the pond is open, and an unrecorded scene is due again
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

    // ─── set dressing: the map's own NPCs and decorations (doc 32 §2) ───

    /**
     * Nineteen tropical flower beds and nine neighbours, straight off the map
     * — including the Lapras PMDO parks at the dock, which is the ferry this
     * whole district is named for — plus the two shimmer rings that came
     * south with the pond.
     */
    private async createSetDressing(): Promise<void> {
        const reducedMotion = prefersReducedMotion();
        const currentVisit = districtArtVisit(this);
        const alive = () => currentVisit() && this.scene.isActive();

        const seaProps = SOUTH_SEA_PROPS.map(prop => ({ ...prop, props: {} }));
        const decorations = await mountMapDecorations(
            this,
            this.sheetLoader,
            [...this.map.decorations, ...seaProps],
            { reducedMotion, stillAlive: alive },
        );
        if (!alive()) { decorations.destroy(); return; }
        this.decorations = decorations;
        await this.createAmbientNpcs();
    }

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
        this.ambientNpcs?.destroy();
        this.ambientNpcs = undefined;
        this.decorations?.destroy();
        this.decorations = undefined;
        super.onShutdown();
    }
}
