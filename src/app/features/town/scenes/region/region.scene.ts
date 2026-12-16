import type Phaser from 'phaser';
import { inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from '../district/district.scene';
import type { DistrictPoi } from '../district/district-poi';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { LampLightLayer, type LampLightReport } from '../../../../shared/lib/lighting/lamp-light-layer';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import {
    LuminousSpringDialogComponent,
    type LuminousSpringDialogData,
} from '../../ui/dialog/luminous-spring-dialog/luminous-spring-dialog.component';
import { BULLETIN_BOARD_DIALOG } from '../../../../core/dialogs/bulletin-board.dialog';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { mountNoticeBoard, preloadNoticeBoard } from '../../../../core/scenes/district-kit/notice-board-prop';
import { ambientPropDepth } from '../../../../core/scenes/hub-props/hub-ambient-props';
import { SALTLIGHT_EPILOGUE_BEAT } from '../../../story/lib/campaigns/act2-epilogue.campaign';
import { ACT2_LANDING_DEX_NOS, SALTLIGHT_LAMP } from '../district/act2-landing-cutscenes';
import { ACT4_BEATS } from '../../../story/lib/campaigns/act4.campaign';
import {
    EVENSONG_LAMPS,
    EVENSONG_MAP,
    HALFTURN_MAP,
    HARROWFIELD_MAP,
    LASTLIGHT_LAMP_POINT,
    LASTLIGHT_MAP,
    OBSERVATORY_MAP,
    SALTLIGHT_LAMP_POINT,
    SALTLIGHT_MAP,
    SKYREACH_MAP,
    REGION_BOARD_STATION,
    REGION_SPRING_STATION,
    REGION_TRAILHEAD_STATION,
    regionBoardDialogData,
    regionBoardStation,
    regionTrailheadStation,
    regionSpringStation,
    regionZoneId,
    type RegionMapDef,
} from './region-maps';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import type { StoryScript } from '../../../story/lib/story-script';
import { REGION_STORIES, readRegionStoryHandOff, standAtData, type RegionStory, type RegionStoryHandOff } from './region-story-handoff';
import type { RegionStoryContext, RegionStoryTold } from './region-story-staging';
import { LONG_WALK_DEX_NOS, playLongWalk } from './skyreach-long-walk-cutscene';
import { ACT2_SALTLIGHT_EPILOGUE_DEX_NOS } from '../district/act2-saltlight-epilogue';
import { ACT4_SQUARE_DEX_NOS } from '../hub-world/act4-square-cutscenes';
import { playSaltlightEpilogueOnMap, playSaltlightOnMap } from './saltlight-region-cutscenes';
import { playHarrowfieldOnMap } from './harrowfield-region-cutscene';
import { ACT3_BEATS } from '../../../story/lib/campaigns/act3.campaign';
import { ACT3_SQUARE_DEX_NOS, REFUSAL_CHOICE } from '../hub-world/act3-square-cutscenes';
import { ACT3_NORTH_DEX_NOS } from '../hub-world/act3-north-cutscenes';
import { playHalfturnOnMap } from './halfturn-region-cutscene';
import { playCharizardGoesOnMap, playObservatoryOnMap } from './observatory-region-cutscenes';
import { playLastlightOnMap, playMasksOnMap } from './lastlight-region-cutscenes';
import { playEvensongOnMap } from './evensong-region-cutscene';
import { ACT4_EPILOGUE_BEATS } from '../../../story/lib/campaigns/act4-epilogue.campaign';
import { playNibOnSet, playStashOnSet } from './hideout-set-cutscenes';
import { Scenes } from '../../../../shared/enums/scenes';
import { isRegionVisit } from '../../services/world-map.service';
import { isRegionSceneKey } from './region-scene-keys';
import { HIDEOUT_SET, storySetZoneId, TEMPORAL_SUMMIT_SET, type StorySetDef } from './story-sets';
import { playHourBeforeOnSet, SUMMIT_SET_DEX_NOS } from './summit-set-cutscene';
import type { HubSetOutArrival } from '../hub-world/set-out-handoff';
import type { SetOutResult } from '../../../dungeon/ui/dialog/set-out-dialog/set-out-dialog.component';

/** The trailhead's signpost: the square's own sign sheet (`objects/Sign.None`). */
const TRAILHEAD_SIGN_KEY = 'Sign.None';

/** The Spring's glow: the Luminous Spring's own pale cyan. */
const SPRING_GLOW = 0x9fe8ff;

/**
 * How a region tells one story scene on its map (`RegionScene.regionStory`):
 * where a failure is reported, the portraits to warm (the pair are added),
 * and the scene itself, which loads its own cast's animations and resolves
 * true once told to its last line, or with the choice the player made in it
 * (`RegionStoryTold`), which the region records with the beat (A3-4a's
 * nickname, A3-2a's refusal), so a scene left part-way saves neither.
 */
export interface RegionStoryTelling {
    where: string;
    dexNos: readonly number[];
    play(ctx: RegionStoryContext): Promise<RegionStoryTold>;
}

/**
 * A region's own map (doc 68 §5, doc 69 R2): a district scene whose
 * descriptor and points of interest are `region-maps.ts` data. Everything a
 * town map does (walker, prompt, exits, presence, story host) is
 * `DistrictScene`'s; this adds the region presence filter, and the story
 * scenes a town map hands to a region (`region-story-handoff.ts`, R85).
 *
 * A story set (`story-sets.ts`, doc 70 §14.1) is one of these with no
 * region: the same hand-off and telling, and none of a region's stations
 * (no board, trailhead or Spring), in a presence zone of its own.
 *
 * A hand-off arrival carries its story in the transition data. The region
 * plays it on that arrival (`regionStory` says how), records the choice the
 * player made in it, if it asks one (`StoryStateService.setChoice`), and the
 * beat once the scene has ended (`StoryDirectorService.playedBeat`), and, for a scene
 * that returns, sends the player back to where they stood at home under the
 * scene's closing fade. A scene that throws, or a visit that ends first,
 * records nothing and sends nobody anywhere: the player is left on the
 * region, free to walk, and the home hands the scene off again on its next
 * entry.
 */
export abstract class RegionScene extends DistrictScene {
    protected readonly battleSfx = inject(BattleSfxService);
    /** The story this arrival carries, taken by `onDistrictCreate`. */
    private arrivalStory: RegionStoryHandOff | null = null;
    /** Bumped at every telling and every shutdown: a telling records only while it is still the current one. */
    private storyVisit = 0;
    /** The glow on this region's Spring, while the map is up. */
    private springGlow?: Phaser.GameObjects.Ellipse;

    protected constructor(protected readonly region: RegionMapDef | StorySetDef) {
        super(region.descriptor);
    }

    /** The region this map is, or null on a story set. */
    private get regionMap(): RegionMapDef | null {
        return 'regionId' in this.region ? this.region : null;
    }

    /** The presence `zoneId` this map sends: its region's, or its set's own. */
    private get presenceZoneId(): string {
        const region = this.regionMap;
        return region ? regionZoneId(region.regionId) : storySetZoneId((this.region as StorySetDef).setId);
    }

    protected override districtPois(): readonly DistrictPoi[] {
        return this.region.pois;
    }

    /**
     * The region's notice board (`RegionMapDef.board`), its trailhead
     * (`RegionMapDef.trailhead`), and its Luminous Spring where it has one
     * (`RegionMapDef.spring`). A story set has none of the three.
     */
    protected override districtStations(): readonly DistrictStationDef[] {
        const region = this.regionMap;
        if (!region) return [];
        return [regionSpringStation(region), regionBoardStation(region), regionTrailheadStation(region)].filter(
            (station): station is DistrictStationDef => station !== null,
        );
    }

    /**
     * The trailhead's signpost (`Sign.None`, the square's own sign sheet),
     * and the notice board's sheet for a region whose painting has no board
     * (`notice-board-prop.ts`). A map with neither (Evensong, a story set)
     * loads neither.
     */
    protected override onDistrictPreload(): void {
        const region = this.regionMap;
        if (!region) return;
        if (region.trailhead) this.load.image(TRAILHEAD_SIGN_KEY, this.assetService.getAssetUrl(`objects/${TRAILHEAD_SIGN_KEY}.png`));
        if (!region.board || region.board.painted) return;
        preloadNoticeBoard({ load: this.load, assetUrl: path => this.assetService.getAssetUrl(path) });
    }

    /**
     * The board, as the square stands its own (`mountNoticeBoard`), unless
     * the painting already shows one. The trailhead's signpost, sorted by its
     * row like the square's signs. The Spring's water: a soft pool of light
     * on the ground under its keeper, so the place reads as a spring on a
     * painting that has none. It breathes unless the player asked for
     * reduced motion.
     */
    protected override decorateStation(station: DistrictStationDef, point: MapPoint): void {
        const region = this.regionMap;
        if (!region) return;
        if (station.key === REGION_BOARD_STATION) {
            if (region.board?.painted) return;
            const board = mountNoticeBoard(this, point);
            if (board) this.registerLightingArt({ sprite: board, kind: 'actor' });
            return;
        }
        if (station.key === REGION_TRAILHEAD_STATION) {
            // A sheet that never loaded (a 404, an offline CDN) leaves the
            // station working with no post on it, as the board does.
            if (!this.textures.exists(TRAILHEAD_SIGN_KEY)) return;
            const sign = this.add.image(point.x, point.y, TRAILHEAD_SIGN_KEY);
            sign.setDepth(ambientPropDepth(sign.y + sign.displayHeight / 2));
            this.registerLightingArt({ sprite: sign, kind: 'surface' });
            return;
        }
        if (station.key !== REGION_SPRING_STATION) return;
        this.springGlow = this.add
            .ellipse(point.x, point.y + 10, 44, 18, SPRING_GLOW, 0.4)
            .setBlendMode('ADD')
            .setDepth(DISTRICT_DEPTHS.exitMarker);
        if (this.effectiveReducedMotion()) return;
        this.tweens.add({
            targets: this.springGlow,
            alpha: 0.18,
            duration: 1400,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
        });
    }

    /**
     * The trailhead's gate, opened on this region (`openRegionGate`). The
     * Spring's dialog, told which region it is in: that region's forms are
     * on offer. The notice board's, told which region it is in: only the
     * postings for that region's dungeons are on it, or, on a place's own
     * board, only the quests homed there (`regionBoardDialogData`).
     */
    protected override openStation(key: string): Promise<void> {
        const region = this.regionMap;
        if (!region) return Promise.resolve();
        if (key === REGION_TRAILHEAD_STATION) {
            // Returns once the gate is asked for, as the square's gate does;
            // the gate's answer is taken in `openRegionGate`.
            void this.openRegionGate(region.regionId).catch(this.crashReports.reportRejection('region/trailhead'));
            return Promise.resolve();
        }
        const spring = key === REGION_SPRING_STATION && region.spring;
        const board = key === REGION_BOARD_STATION && !!region.board;
        if (!spring && !board) return Promise.resolve();
        this.dialogBusy = true;
        const closed = board
            ? this.dialogService.openDialog(BULLETIN_BOARD_DIALOG, { data: regionBoardDialogData(region) }).closed
            : this.dialogService.open(LuminousSpringDialogComponent, {
                  data: { regionId: region.regionId } satisfies LuminousSpringDialogData,
              }).closed;
        void firstValueFrom(closed).then(() => {
            this.dialogBusy = false;
        });
        return Promise.resolve();
    }

    /**
     * Set Out Exploring, opened from this map on `focus`: one of the
     * region's dungeons, or the region itself (`SetOutDialogData.focus`).
     * Nothing starts here (`set-out-handoff.ts`): a place, a story run, a
     * seeded run, the Pit or the Raid is carried to the square, which takes
     * it on the gate's one path, so the SOS refusal, a parked run's resume
     * and a claimed rescue's seed all apply. A visit to another region walks
     * straight there, as the square would send it; a visit to this one, or
     * backing out, leaves the player where they stand.
     */
    protected async openRegionGate(focus: string): Promise<void> {
        if (this.worldMap.isOpen()) return;
        this.dialogBusy = true;
        let choice: SetOutResult | undefined;
        try {
            choice = await this.worldMap.openGate({ focus });
        } finally {
            this.dialogBusy = false;
        }
        if (!choice || !this.scene.isActive()) return;
        if (isRegionVisit(choice)) {
            if (choice.sceneKey === this.scene.key) return;
            if (isRegionSceneKey(choice.sceneKey)) {
                await this.transitionToLazy(choice.sceneKey, { from: 'gate' });
                return;
            }
        }
        const arrival: HubSetOutArrival & { from: string } = { from: 'region', setOut: choice };
        await this.transitionTo(Scenes.HubWorld, arrival);
    }

    protected override onInit(data?: object): void {
        super.onInit(data);
        this.arrivalStory = readRegionStoryHandOff(data, this.region.descriptor.key);
    }

    /**
     * E / Space / pad X talk to the townsfolk and inspect the props. A map
     * only hears them when it installs them (`installStationInput`), and the
     * region maps shipped without it: the `[E]` prompt showed and every press
     * fell on the floor (owner 2026-11-04). Installed here, before the region's
     * own staging, so no region can override it away. The stations are
     * staged here too (`createStations`): the board's prop, the trailhead's
     * signpost and the Spring's keeper and glow (`decorateStation`). The
     * region maps never staged them before #6491, so the Spring stood on bare
     * sand with no keeper. The arrival's story starts once that staging is up.
     */
    protected override async onDistrictCreate(): Promise<void> {
        this.installStationInput();
        await this.createStations();
        if (!this.scene.isActive()) return;
        await this.onRegionCreate();
        this.startArrivalStory();
    }

    /** This region's own staging (a lamp, a glow); none by default. */
    protected async onRegionCreate(): Promise<void> {}

    /** Tell the story this arrival carries, once. */
    protected startArrivalStory(): void {
        const story = this.arrivalStory;
        this.arrivalStory = null;
        if (story) void this.tellRegionStory(story);
    }

    /** How this region tells a story it was handed; null for one it does not tell. */
    protected regionStory(_story: RegionStory): RegionStoryTelling | null {
        return null;
    }

    protected override onShutdown(): void {
        this.storyVisit++;
        if (this.springGlow) {
            this.tweens.killTweensOf(this.springGlow);
            this.springGlow.destroy();
            this.springGlow = undefined;
        }
        super.onShutdown();
    }

    /**
     * Play a handed-over story on this visit and record its beat: true once
     * both are done. A scene that asks the player something resolves with
     * the answer, recorded once, before the beat, as the square records its
     * own (`hub-world.scene.ts`, A3-4a's `nib-nickname`). False with no cast
     * to tell it with, when the visit ended first, or when it failed
     * (reported), and then nothing is recorded. Once it has been told to its
     * end, a scene that returns sends the player home (even if the record
     * failed: the scene is over, and the home hands it off again).
     */
    protected async tellRegionStory(handOff: RegionStoryHandOff): Promise<boolean> {
        const telling = this.regionStory(handOff.story);
        if (!telling) return false;
        const visit = ++this.storyVisit;
        const alive = () => visit === this.storyVisit && this.scene.isActive();
        let told = false;
        try {
            const script = await this.buildStoryScript();
            if (!script || !alive()) return false;
            // Scored as its beat (`story-score.config.ts`).
            const result = await this.playingBeat(handOff.story.beat, () =>
                this.runStoryScene(
                    script,
                    [...telling.dexNos, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    () => telling.play(this.regionStoryContext(script)),
                ),
            );
            const choice = typeof result === 'object' ? result.choice : null;
            told = result === true || choice !== null;
            if (!told || !alive()) return false;
            if (choice) await this.storyState.setChoice(choice.id, choice.value);
            if (!alive()) return false;
            await this.storyDirector.playedBeat(handOff.story.beat, alive);
            return alive();
        } catch (error) {
            this.crashReports.reportRejection(telling.where)(error);
            return false;
        } finally {
            if (told && alive()) this.afterRegionStory(handOff);
        }
    }

    /**
     * After a scene told to its end: home under its closing fade. A scene
     * that returns but was handed no way back (the home had no walker to
     * read) fades the region back up instead; one that stays (the Long Walk)
     * has already faded it up itself.
     */
    private afterRegionStory({ story, back }: RegionStoryHandOff): void {
        if (back) {
            void this.transitionTo(back.scene, standAtData(back)).catch(this.crashReports.reportRejection('region/story-back'));
            return;
        }
        if (REGION_STORIES[story.beat].returns) this.cameras.main.fadeIn(600, 0, 0, 0);
    }

    /** What a story scene needs from this map, inside `runStoryScene`. */
    protected regionStoryContext(script: StoryScript): RegionStoryContext {
        return {
            scene: this,
            stage: this.sceneStage!,
            director: this.sceneDirector!,
            script,
            speciesName: species => this.storyState.speciesName(species),
            say: lines => this.sayStory(lines),
            anchor: name => {
                const at = this.map?.anchors.get(name);
                return at ? { x: at.x, y: at.y } : null;
            },
            reducedMotion: () => this.effectiveReducedMotion(),
            playSfx: key => void this.battleSfx.play(key),
            playScoreCue: () => this.playScoreCue(),
            playScoreOpening: () => this.playScoreOpening(),
            stopMusic: fadeMs => void this.musicService.stop(fadeMs),
            setPlayerVisible: visible => this.setPlayerVisible(visible),
            standPlayer: (at, facing) => {
                const body = this.player?.sprite?.body as Phaser.Physics.Arcade.Body | null | undefined;
                if (!body?.reset || !this.scene.isActive()) return;
                body.reset(at.x, at.y);
                this.player.face(facing);
            },
            restoreCamera: () => this.restoreCameraFollow(),
            map: this.storyMap,
            stash: this.stashLabels,
        };
    }

    protected override presenceExtras(): Record<string, string | number> {
        return { zoneId: this.presenceZoneId };
    }

    protected override peersHere(): PeerPresence[] {
        const zoneId = this.presenceZoneId;
        return super.peersHere().filter(peer => peer.zoneId === zoneId);
    }
}

/**
 * Saltlight (doc 68 §2.1): the fishing hamlet under Lanturn's lighthouse.
 * The lamp guttered every night until Ampharos came up the coast road
 * (A2-5e); from then on it burns. Before that it is a weak flicker.
 *
 * A2-1a and A2-5e are told here when the Landing hands them over (R85),
 * then the player goes back to the Landing.
 */
export class SaltlightScene extends RegionScene {
    private lamp?: Phaser.GameObjects.Arc;
    private lampCore?: Phaser.GameObjects.Arc;
    private visit = 0;

    constructor() {
        super(SALTLIGHT_MAP);
    }

    /** A2-1a and A2-5e, handed over by the Landing (`saltlight-region-cutscenes.ts`). */
    protected override regionStory(story: RegionStory): RegionStoryTelling | null {
        if (story.beat === 'act2.saltlight') return { where: 'saltlight/saltlight', dexNos: ACT2_LANDING_DEX_NOS, play: playSaltlightOnMap };
        if (story.beat === SALTLIGHT_EPILOGUE_BEAT) {
            return { where: 'saltlight/epilogue', dexNos: ACT2_SALTLIGHT_EPILOGUE_DEX_NOS, play: playSaltlightEpilogueOnMap };
        }
        return null;
    }

    protected override async onRegionCreate(): Promise<void> {
        const visit = ++this.visit;
        const lit = await this.storyState.hasBeat(SALTLIGHT_EPILOGUE_BEAT).catch(() => false);
        if (!this.scene.isActive() || visit !== this.visit) return;
        const { x, y } = SALTLIGHT_LAMP_POINT;
        this.lamp = this.add
            .circle(x, y, 14, SALTLIGHT_LAMP, lit ? 0.35 : 0.22)
            .setBlendMode('ADD')
            .setDepth(DISTRICT_DEPTHS.above + 1);
        this.lampCore = this.add
            .circle(x, y, 3, 0xfff4c8, lit ? 0.95 : 0.6)
            .setBlendMode('ADD')
            .setDepth(DISTRICT_DEPTHS.above + 1);
        if (prefersReducedMotion()) return;
        this.tweens.add({
            targets: this.lamp,
            alpha: lit ? 0.5 : 0.03,
            scale: lit ? 1.25 : 0.8,
            duration: lit ? 1600 : 380,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
        });
    }

    protected override onShutdown(): void {
        this.visit++;
        for (const part of [this.lamp, this.lampCore]) {
            if (!part) continue;
            this.tweens.killTweensOf(part);
            part.destroy();
        }
        this.lamp = this.lampCore = undefined;
        super.onShutdown();
    }
}

/**
 * Skyreach Steps (doc 68 §2.1): the pilgrims' waystation, halfway up.
 *
 * A3-2b, the Long Walk, is told here (`skyreach-long-walk-cutscene.ts`). The
 * square hands it over with the beat, `night` and `tookEmber` in the
 * transition data (`region-story-handoff.ts`), and the waystation plays it
 * on that arrival, then records the beat once the scene has ended. A scene
 * that throws, or a visit that ends first, records nothing, so the next
 * square entry hands it off again. Afterwards the player stays here and
 * walks home down the stair.
 */
export class SkyreachStepsScene extends RegionScene {
    constructor() {
        super(SKYREACH_MAP);
    }

    protected override regionStory(story: RegionStory): RegionStoryTelling | null {
        if (story.beat !== ACT3_BEATS.longWalk) return null;
        return { where: 'skyreach/long-walk', dexNos: LONG_WALK_DEX_NOS, play: ctx => playLongWalk(ctx, story) };
    }
}

/**
 * Halfturn (doc 70 §2): the ferry village where the hours come loose. A3-1a
 * is told here when the square hands it over (R85,
 * `halfturn-region-cutscene.ts`), then the player goes back to the square.
 */
export class HalfturnScene extends RegionScene {
    constructor() {
        super(HALFTURN_MAP);
    }

    protected override regionStory(story: RegionStory): RegionStoryTelling | null {
        if (story.beat !== ACT3_BEATS.halfturn) return null;
        return { where: 'halfturn/halfturn', dexNos: ACT3_SQUARE_DEX_NOS, play: playHalfturnOnMap };
    }
}

/**
 * The Observatory (doc 70 §2.1): Team Alakazam's camp in the snow. A3-7a and
 * A3-7c are told here when the square hands them over (R85,
 * `observatory-region-cutscenes.ts`), then the player goes back to the
 * square.
 */
export class ObservatoryScene extends RegionScene {
    constructor() {
        super(OBSERVATORY_MAP);
    }

    protected override regionStory(story: RegionStory): RegionStoryTelling | null {
        if (story.beat === ACT3_BEATS.theRoadNorth) return { where: 'observatory/the-road-north', dexNos: ACT3_NORTH_DEX_NOS, play: playObservatoryOnMap };
        if (story.beat === ACT3_BEATS.charizardGoes) {
            const { dragon } = story;
            return { where: 'observatory/charizard-goes', dexNos: ACT3_NORTH_DEX_NOS, play: ctx => playCharizardGoesOnMap(ctx, { dragon }) };
        }
        return null;
    }
}

/**
 * Harrowfield (doc 71 §2): the harvest village and its carrot stone. A4-1a
 * is told here when the square hands it over (R85,
 * `harrowfield-region-cutscene.ts`), then the player goes back to the square.
 */
export class HarrowfieldScene extends RegionScene {
    constructor() {
        super(HARROWFIELD_MAP);
    }

    protected override regionStory(story: RegionStory): RegionStoryTelling | null {
        if (story.beat !== ACT4_BEATS.harrowfield) return null;
        return { where: 'harrowfield/harrowfield', dexNos: ACT4_SQUARE_DEX_NOS, play: playHarrowfieldOnMap };
    }
}

/**
 * Lastlight (doc 71 §2): the lamp at the end of the road. The painting is
 * drawn unlit; from A4-2a, when Lampent lights it, it burns. A4-2a and
 * Kirlia's masks talk are told here when the square hands them over (R85,
 * `lastlight-region-cutscenes.ts`), then the player goes back to the square.
 */
export class LastlightScene extends RegionScene {
    private glow?: Phaser.GameObjects.Arc;
    private core?: Phaser.GameObjects.Arc;
    private visit = 0;

    constructor() {
        super(LASTLIGHT_MAP);
    }

    protected override regionStory(story: RegionStory): RegionStoryTelling | null {
        if (story.beat === ACT4_BEATS.lastlight) return { where: 'lastlight/lastlight', dexNos: ACT4_SQUARE_DEX_NOS, play: playLastlightOnMap };
        if (story.beat === ACT4_BEATS.masks) return { where: 'lastlight/masks', dexNos: ACT4_SQUARE_DEX_NOS, play: playMasksOnMap };
        return null;
    }

    protected override async onRegionCreate(): Promise<void> {
        const visit = ++this.visit;
        const lit = await this.storyState.hasBeat(ACT4_BEATS.lastlight).catch(() => false);
        if (!lit || !this.scene.isActive() || visit !== this.visit) return;
        const { x, y } = LASTLIGHT_LAMP_POINT;
        this.glow = this.add.circle(x, y, 16, SALTLIGHT_LAMP, 0.32).setBlendMode('ADD').setDepth(DISTRICT_DEPTHS.above + 1);
        this.core = this.add.circle(x, y, 3, 0xfff4c8, 0.95).setBlendMode('ADD').setDepth(DISTRICT_DEPTHS.above + 1);
        if (prefersReducedMotion()) return;
        this.tweens.add({
            targets: this.glow,
            alpha: 0.48,
            scale: 1.2,
            duration: 1700,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
        });
    }

    protected override onShutdown(): void {
        this.visit++;
        for (const part of [this.glow, this.core]) {
            if (!part) continue;
            this.tweens.killTweensOf(part);
            part.destroy();
        }
        this.glow = this.core = undefined;
        super.onShutdown();
    }
}

/**
 * Team Rascal's hideout behind the old mill (doc 70 §14 item 7), a story set
 * (`story-sets.ts`): the square hands it A3-3b and A3-4a (R85,
 * `hideout-set-cutscenes.ts`), then the player goes back to the square.
 * A3-3b carries `rascal-report` for Magnemite in the doorway; A3-4a resolves
 * with Nib's nickname (`nib-nickname`), which the region records before the
 * beat.
 */
export class HideoutSetScene extends RegionScene {
    constructor() {
        super(HIDEOUT_SET);
    }

    protected override regionStory(story: RegionStory): RegionStoryTelling | null {
        if (story.beat === ACT3_BEATS.stash) {
            const { rascalReport } = story;
            return { where: 'hideout/stash', dexNos: ACT3_SQUARE_DEX_NOS, play: ctx => playStashOnSet(ctx, { rascalReport }) };
        }
        if (story.beat === ACT3_BEATS.nib) return { where: 'hideout/nib', dexNos: ACT3_SQUARE_DEX_NOS, play: playNibOnSet };
        return null;
    }
}

/**
 * The top of Temporal Tower at dusk (doc 70 §14 item 4), a story set
 * (`story-sets.ts`): A3-2a, the Hour Before, is told here when the square
 * hands it over (R85, `summit-set-cutscene.ts`), with what the hero said at
 * the well. The scene resolves with the refusal the player picks, which the
 * region saves once the scene is told and before its beat; then the player
 * goes back to the square.
 */
export class TemporalSummitScene extends RegionScene {
    constructor() {
        super(TEMPORAL_SUMMIT_SET);
    }

    protected override regionStory(story: RegionStory): RegionStoryTelling | null {
        if (story.beat !== ACT3_BEATS.offer) return null;
        const { wellReply } = story;
        return {
            where: 'temporal-summit/hour-before',
            dexNos: SUMMIT_SET_DEX_NOS,
            play: async ctx => ({ choice: { id: REFUSAL_CHOICE.id, value: await playHourBeforeOnSet(ctx, { wellReply }) } }),
        };
    }
}

/**
 * Evensong (doc 71 A4-7c, §15 item 14): the Partner's town after the
 * epilogue, a story place walked like a region map and its own Zosma room
 * (`region:evensong`). Its people are on the map (`EVENSONG_MAP`); its lamps,
 * one at each door for every name gone, come on one by one as dusk falls and
 * burn through the night (`EVENSONG_LAMPS`, the town's `LampLightLayer`);
 * and its tower sings "Goodnight" at every dusk (the descriptor's `duskBgm`).
 *
 * A4-7c itself is told here when the square hands it over (R85,
 * `evensong-region-cutscene.ts`, #6903), at dusk whatever the hour, then the
 * player goes back to the square; over the `partner-town-dusk` painting in
 * the square only when this map's painting will not load. The scene lights
 * its own lamps over the grade, door by door, beside this layer: at a real
 * dusk or night a door the layer already lit glows a little brighter for
 * the scene, and the scene's are struck with its set. How a player reaches
 * the town is rr8's; the dev hook `__pmdTestApi.enterRegion('EvensongScene')`
 * walks in meanwhile.
 */
export class EvensongScene extends RegionScene {
    private lamps?: LampLightLayer;

    constructor() {
        super(EVENSONG_MAP);
    }

    protected override regionStory(story: RegionStory): RegionStoryTelling | null {
        if (story.beat !== ACT4_EPILOGUE_BEATS.evensong) return null;
        const { lantern } = story;
        return { where: 'evensong/evensong', dexNos: ACT4_SQUARE_DEX_NOS, play: ctx => playEvensongOnMap(ctx, { lantern }) };
    }

    /**
     * The lamps, lit on the town's own dusk, read every frame from the
     * lighting clock, so a dev hour pinned in Dev tools moves them. The
     * painting carries the posts, so only the light is drawn: a pool on the
     * lane under each, and the lantern's glow over the walkers.
     */
    protected override onRegionCreate(): Promise<void> {
        this.lamps = new LampLightLayer(this, {
            lamps: EVENSONG_LAMPS,
            depths: { pool: DISTRICT_LIGHTING_DEPTHS.groundLight, head: DISTRICT_DEPTHS.above - 0.25 },
            duskMix: () => this.outdoorLightingFrame().duskMix,
            reducedMotion: this.effectiveReducedMotion,
            smooth: true,
        });
        return Promise.resolve();
    }

    /** The lamps' state now, for `__pmdTestApi.evensongLamps()`. */
    lampReport(): LampLightReport | null {
        return this.lamps?.report() ?? null;
    }

    protected override onShutdown(): void {
        // The layer takes itself down on the scene's shutdown; this drops the handle.
        this.lamps = undefined;
        super.onShutdown();
    }
}
