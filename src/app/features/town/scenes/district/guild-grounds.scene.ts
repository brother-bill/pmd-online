import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import {
    ACT2_CAFE_DEX_NOS,
    CAFE_STATION,
    CAFE_VISITOR_BEAT,
    cafeVisitorAnimations,
    playCafeVisitor,
} from './act2-cafe-cutscene';
import { ACT3_SOUL_DEW_DEX_NOS, SOUL_DEW_BEAT, playSoulDew, soulDewAnimations } from './act3-soul-dew-cutscene';
import { LATIAS_HOME_CHOICE_ID } from '../../../dungeon/scenes/keeper-scenes.act2';
import { ColosseumGateService } from '../../../colosseum/services/colosseum-gate.service';
import { lightingAtTime, lightingPhaseAtTime } from '../../../../shared/lib/lighting/lighting-clock';
import { GUILD_GROUNDS_LIGHTING, GUILD_GROUNDS_OPENINGS, GuildOpeningLight } from './guild-grounds-lighting';
import { districtArtVisit } from '../../../../core/scenes/district-kit/district-lighting';
import { acquireGlowTexture } from '../../../../shared/lib/lighting/lighting-textures';
import { inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DistrictScene, type DistrictPromptTarget } from './district.scene';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import type { AmbientNpcSet, DistrictPropSet } from './district-props';
import { mountAmbientNpcs, mountMapDecorations } from './district-props';
import { objectSheetFor } from './object-sheet';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS, WALKER_FEET_DY, districtPropDepth, holdCameraAt } from '../../../../core/scenes/district-kit/district-plumbing';
import { GUILD_GROUNDS_LAMP_LAYOUTS, GUILD_LAMP_SHEETS } from './guild-grounds-lamps';
import { LampLightLayer } from '../../../../shared/lib/lighting/lamp-light-layer';
import type { LampLightReport } from '../../../../shared/lib/lighting/lamp-light-layer';
import { CLUB_MARQUEE, ClubMarquee } from './club-marquee';
import { RESTAURANT_FACADE_TEXTURE, RestaurantFacade, picnicBaskets } from './restaurant-facade';
import { CafeStreetCrowd } from './cafe-street-crowd';
import { COLOSSEUM_BUILDING_TEXTURE, ColosseumBuilding, standsBehindColosseum, underColosseum } from './colosseum-building';
import { RestaurantRecordsService } from '../../../restaurant/services/restaurant-records.service';
import { cafeFacadeStyle } from '../../../restaurant/lib/economy/restaurant-rewards';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { NorthStationKey } from './guild-grounds-stations';
import { NORTH_DESCRIPTOR, NORTH_STATIONS, STUDIO_GREETINGS } from './guild-grounds-stations';
import type { DistrictPoi } from './district-poi';
import { GUILD_GROUNDS_POIS } from './guild-grounds-pois';
import { TableProp } from '../../../../core/scenes/hub-props/table-prop';
import { Scenes } from '../../../../shared/enums/scenes';
// The concrete scenes this map hands off to, imported directly rather than
// through `scenes/index` — the barrel exports this file too, and a cycle
// through it resolves to `undefined` at construction time.
import type { PersonalityQuizSceneData } from '../../../story/scenes/personality-quiz/quiz-return';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { sosStanding } from '../../../../core/services/save/parked-job';
import { RescueService } from '../../../dungeon/services/rescue.service';
import { GatheringLineService } from '../../services/gathering-line.service';
import { TownRecordsService } from '../../../../core/services/town-ledger/town-records.service';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { FeatureGateService } from '../../services/feature-gate.service';
import { getTownFeature } from '../../../../shared/config/town/town-features';
import { dailySpecial } from '../../../restaurant/scenes/daily-special';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { stillFrameName } from '../../../dungeon/lib/sheets/animated-prop';
import { createSpeechBubble } from '../../../../shared/lib/canvas-text/speech-bubble';
import { KecleonShopDialogComponent } from '../../ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component';
import { TableDialogComponent } from '../../ui/dialog/table-dialog/table-dialog.component';
import { CasinoDialogComponent } from '../../ui/dialog/casino-dialog/casino-dialog.component';
import { RpsDialogComponent } from '../../ui/dialog/rps-dialog/rps-dialog.component';
import type { RpsDialogData } from '../../ui/dialog/rps-dialog/rps-dialog.component';
import type { RpsMatchResult } from '../../../../shared/lib/minigames/rock-paper-scissors';
import { DojoDialogComponent } from '../../ui/dialog/dojo-dialog/dojo-dialog.component';
import {
    type DojoBoutChoice,
    type DojoChoice,
} from '../../ui/dialog/dojo-dialog/dojo-dialog.component';
import { LevelSyncDialogComponent } from '../../../dungeon/ui/dialog/level-sync-dialog/level-sync-dialog.component';
import type {
    LevelSyncBriefRow,
    LevelSyncData,
} from '../../../dungeon/ui/dialog/level-sync-dialog/level-sync-dialog.component';
import { getDojoBout, getDojoRuleset } from '../../../../shared/config/dojo/dojo.config';
import type { DojoBout } from '../../../../shared/config/dojo/dojo.config';
import type { DueStoryBeat } from '../../../story/lib/story-director';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { previewLevelSync } from '../../../dungeon/lib/dojo/level-sync';
import {
    YARD_OPENING_BEAT,
    YARD_OPENING_DEX_NOS,
    playYardOpening,
    yardOpeningAnimations,
} from '../hub-world/yard-opening-cutscene';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import type { StoryScript } from '../../../story/lib/story-script';
import { guildTourHandOffData, readGuildTourHandOff, type GuildTourHandOff } from './guild-tour-handoff';
import {
    GUILD_TOUR_DEX_NOS,
    playGroundsTour,
    type GroundsTourPlace,
    type GuildTourContext,
} from './guild-tour-cutscene';

/** How far up the road home from its mouth the tour's camera rests: on the road, clear of the map's bottom edge. */
const GROUNDS_TOUR_ROAD_LEAD_PX = 48;

/**
 * The Guild Grounds — the town's north district (doc 32 §2–§4, H2).
 *
 * Doc 32 §1 measured the square: 24 stations on 59×44 tiles, with the four
 * Kecleon brothers 17px apart and Munchlax and Pelipper sharing a tile. §3
 * moved the training-and-guild-business half up here, onto a painting that
 * already has the places to put them — a plaza for the dojo, a fenced lawn
 * for the yard, a market stall for the mega stones, and PMDO's post office,
 * whose door leads into the Pelipper Post Office (doc 87 §2).
 *
 * (That door held Chansey's register until the owner's 2026-09-15 playtest
 * sent it back to the square — parties are made and dispatched at the
 * dungeon gate. The door itself stayed: see `postoffice` below.)
 *
 * Everything that makes an outdoor map work — the painting, the colliders,
 * the camera, the walker, the `[E]` prompt, the exits, presence and ghosts,
 * the story-scene host and the chatter layer — is `DistrictScene`'s. What is
 * in this file is what the Guild Grounds IS: its stations
 * (`NORTH_STATIONS`), 29 neighbours, 40 flower beds and 8 stump chairs, and
 * the way home (the two roads PMDO drew west and north are closed with log
 * piles, `guild-grounds-pois.ts`).
 */
/** A café arrival scene's next line, refused because its visit has left the map. */
class CafeSceneInterrupted extends Error {
    constructor() {
        super('the café scene\'s visit left the map');
        this.name = 'CafeSceneInterrupted';
    }
}

export class GuildGroundsScene extends DistrictScene {
    private readonly groundsClock = inject(TownLightingService);
    private readonly colosseumGate = inject(ColosseumGateService);
    /** Through the player's profile, so always-daytime and reduced motion reach the facades too. */
    private readonly facadeProfile = this.groundsClock.profile(GUILD_GROUNDS_LIGHTING);
    private readonly facadeFrame = () => lightingAtTime(this.groundsClock.now(), this.facadeProfile);
    private readonly chat = inject(ChatService);
    private readonly db = inject(DatabaseService);
    private readonly rescue = inject(RescueService);
    private readonly gatheringLine = inject(GatheringLineService);
    private readonly townRecords = inject(TownRecordsService);
    private readonly battleSfx = inject(BattleSfxService);
    private readonly sheetLoader = inject(SheetLoaderService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly cafeRecords = inject(RestaurantRecordsService);
    private readonly serverClock = inject(ServerClock);

    private stationProps: { destroy(): void }[] = [];
    /**
     * The Play Yard's primitive tables (`decorateStation`). `createSetDressing`
     * swaps each for PMDO's stump table if that sheet has loaded by the time
     * the map's decorations are up; one that failed keeps its primitive.
     */
    private readonly tableStandIns = new Map<NorthStationKey, TableProp>();
    private decorations?: DistrictPropSet;
    private cafeBaskets?: DistrictPropSet;
    private ambientNpcs?: AmbientNpcSet;
    /** The Stadium's lit doorway, outside the club (doc 32 §7). */
    private marquee?: ClubMarquee;
    /** Spinda's Café, from outside (doc 45 §5.2). */
    private cafe?: RestaurantFacade;
    /** Pokémon strolling in and out of the café's door (owner 2026-11-06). */
    private cafeStreet?: CafeStreetCrowd;
    /** Marowak's Colosseum, from outside (doc 64 §7): only while the arena is open. */
    private arena?: ColosseumBuilding;
    private lamps?: LampLightLayer;
    /** Resolved on create: has the town remembered the café (doc 45 D3)? */
    private cafeOpen = false;

    /** Resolved on create: false while the dojo's doors are still shut. */
    private dojoUnlocked = false;
    /** A dungeon-select-style dialog owns the scene (the dojo's mat list). */
    private selectOpen = false;
    /**
     * This visit's arrival moment (doc 35 §2.1 `hub-enter` at this district),
     * asked on arrival and read when the Play Yard's opening plays — the
     * registry homes `square.yard` here, but Munchlax still opens it at the
     * yard's own table.
     */
    private arrivalBeat: Promise<DueStoryBeat | null> = Promise.resolve(null);
    /** A1-4's town tour this arrival carries from the square (R84), taken by `onDistrictReady`. */
    private arrivalTour: GuildTourHandOff | null = null;

    constructor() {
        super(NORTH_DESCRIPTOR);
    }

    protected override onInit(data?: object): void {
        super.onInit(data);
        this.arrivalTour = readGuildTourHandOff(data, 'grounds');
    }

    protected override onDistrictPreload(): void {
        // icon/objects/bg/beam registries (doc 30 §3), 404-tolerant — the
        // map's own flower beds and stump furniture come from `objects/`.
        this.sheetLoader.preloadManifests(this);
        // The café's painted front (doc 45 §5.4). A failed load leaves no
        // texture, and the facade draws its shapes instead.
        if (!this.textures.exists(RESTAURANT_FACADE_TEXTURE.key)) {
            this.load.image(RESTAURANT_FACADE_TEXTURE.key, this.assetService.getAssetUrl(RESTAURANT_FACADE_TEXTURE.path));
        }
        // The Colosseum's building, fetched only for a session the arena is
        // open to: a player it is still dark for downloads nothing of it.
        if (this.colosseumGate.open() && !this.textures.exists(COLOSSEUM_BUILDING_TEXTURE.key)) {
            this.load.image(COLOSSEUM_BUILDING_TEXTURE.key, this.assetService.getAssetUrl(COLOSSEUM_BUILDING_TEXTURE.path));
        }
        // The street lamps' posts (`guild-grounds-lamps.ts`): the square's
        // two v5 lamp sheets, loaded with the painting so the posts and
        // their light are up before the fade-in.
        for (const sheet of Object.values(GUILD_LAMP_SHEETS)) {
            if (!this.textures.exists(sheet.key)) this.load.image(sheet.key, this.assetService.getAssetUrl(sheet.path));
        }
    }

    protected override resetVisitState(): void {
        this.sheetLoader.initFromCache(this);
        this.stationProps = [];
        this.tableStandIns.clear();
        this.decorations = undefined;
        this.cafeBaskets = undefined;
        this.ambientNpcs = undefined;
        this.marquee = undefined;
        this.cafe = undefined;
        this.cafeStreet = undefined;
        this.arena = undefined;
        this.lamps = undefined;
        this.selectOpen = false;
        this.arrivalBeat = Promise.resolve(null);
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        // Both movepool flags off (doc 30 §1.5) and Electivire's counter
        // stands down entirely — no keeper drawn, no walk-up prompt, no dead
        // dialog. Filtered HERE rather than in the registry because the
        // registry is what `district-station-reach.spec.ts` walks: a station
        // a flag happens to hide today still has to be one a player could
        // reach tomorrow.
        return NORTH_STATIONS.filter(station => {
            if (station.key === 'relearner') {
                return BALANCE.moveRelearnerEnabled || BALANCE.eggMovesEnabled || BALANCE.tmSupply.tutorEnabled;
            }
            // The arena gate stays dark until the Colosseum launches (`ColosseumGateService`).
            if (station.key === 'colosseum') return this.colosseumGate.open();
            return true;
        });
    }

    /** The picnic, the stall row, the hedge avenues (`guild-grounds-pois.ts`). */
    protected override districtPois(): readonly DistrictPoi[] {
        return GUILD_GROUNDS_POIS;
    }

    /**
     * The chat field owns 'e'/space while it has focus — typing must never
     * open a station (doc 23 §4), the same gate the square keeps.
     */
    protected override isUiCaptured(): boolean {
        return super.isUiCaptured() || this.chat.inputCaptured() || this.selectOpen;
    }

    protected override async onDistrictCreate(): Promise<void> {
        // The dojo's Gate (doc 19 §3.1 row 5), re-read per visit: a player
        // can finish Act 1 and walk straight up the road.
        this.dojoUnlocked = await this.isDojoUnlocked();
        // The café's gate (doc 45 D3) is a plain town feature — one local
        // read, re-taken per visit like the dojo's.
        this.cafeOpen = await this.isCafeOpen();
        if (!this.scene.isActive()) return;
        await this.createStations();
    }

    protected override async onDistrictReady(): Promise<void> {
        const visit = districtArtVisit(this);
        const tour = this.arrivalTour;
        this.arrivalTour = null;
        // The column of light the south road out plays (doc 30 §3.3, A5).
        this.installColumnChannel();
        this.mountChatter(this.stationChatterHost(), text =>
            createSpeechBubble(this, text, {
                zoom: this.cameras.main?.zoom ?? NORTH_DESCRIPTOR.zoom,
                textSizeWorldPx: 8,
                depth: 62,
                maxWidthPx: 130,
                reducedMotion: prefersReducedMotion(),
            }),
        );

        this.installStationInput();
        // Before anything is awaited: the lamps are lit (or dark) at the
        // hour it is on the first frame the fade-in shows.
        this.createStreetLamps();
        if (this.worldArt.below) {
            const openings = new GuildOpeningLight(this, this.worldArt.below, GUILD_GROUNDS_OPENINGS, DISTRICT_DEPTHS.prop + 1);
            const tick = (): void => openings.update(this.facadeFrame().emissiveStrength);
            this.onFrame('postupdate', tick);
            this.events.once('shutdown', () => openings.destroy());
            await openings.ready;
            if (!visit() || !this.scene.isActive()) return;
        }
        // The town's soft glow, for the Stadium's halos. A 64px canvas bake, so
        // waiting for it does not leave the club's door dark for a visible frame.
        const glow = acquireGlowTexture(this.textures);
        this.events.once('shutdown', () => glow.release());
        const glowTexture = (await glow.ready)?.texture.key;
        if (!visit() || !this.scene.isActive()) return;
        this.createClubMarquee(glowTexture);
        this.createCafeFacade();
        this.createColosseumBuilding(glowTexture);

        // Scenery LAST and un-awaited: the grounds are complete without a
        // flower, and each sheet is a separate atlas fetch — holding the
        // fade-in on them would trade a visible delay for a lawn.
        void this.createSetDressing();

        // The tour is this arrival's story: nothing else is offered over it.
        if (tour) void this.continueGuildTour();
        else this.raiseArrivalMoment();
    }

    // ─── A1-4's town tour, the Guild Grounds' leg (R84) ───

    /**
     * Ampharos's word on the café, the dojo, the Colosseum and the Play
     * Yard, then the road back down to the square (`guild-tour-cutscene.ts`),
     * and back to the square for its last leg, down the guild's stairs into
     * the hall, where the induction plays and the beat is recorded (doc 87
     * §4). Told or not (no cast, a failure, reported), the tour goes on to
     * the square, as long as this visit is still the player's; nothing is
     * recorded here.
     */
    protected async continueGuildTour(): Promise<void> {
        const visit = this.debugLifecycleVisit;
        const alive = () => visit === this.debugLifecycleVisit && this.scene.isActive();
        // Where the tour left the camera (on the road home): the scene's end
        // re-follows the walker, and that follow snaps the scroll there.
        let left: { x: number; y: number } | null = null;
        try {
            const script = await this.buildStoryScript();
            if (script && alive()) {
                const open = await this.tourPlacesOpen();
                if (alive()) {
                    await this.runStoryScene(
                        script,
                        [...GUILD_TOUR_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                        async () => {
                            await playGroundsTour(this.guildTourContext(script), place => open[place]);
                            left = { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY };
                        },
                    );
                }
            }
        } catch (error) {
            this.crashReports.reportRejection('guild-grounds/guild-tour')(error);
        }
        if (!alive()) return;
        // The camera stays on the road rather than jumping back to the walker under the curtain.
        holdCameraAt(this.cameras.main, left);
        if (this.player) this.player.inputLocked = true;
        await this.fadeOut(500);
        if (!alive()) return;
        // Back down the road into the square, as walking it lands (`spawns.north`).
        await this.transitionTo(Scenes.HubWorld, guildTourHandOffData('stairs', NORTH_DESCRIPTOR.exits['hub']!.spawnOnArrival));
    }

    /** Which of the tour's places are open: each by its own gate, as its door reads it. */
    private async tourPlacesOpen(): Promise<Record<GroundsTourPlace, boolean>> {
        const [cafe, dojo, yard] = await Promise.all([
            this.isCafeOpen(),
            this.isDojoUnlocked(),
            this.featureGates.isRemembered('yard'),
        ]);
        // The arena is the dojo's, and only once the Colosseum has launched.
        return { cafe, dojo, colosseum: dojo && this.colosseumGate.open(), yard };
    }

    /** What the tour needs from this map, inside `runStoryScene`. */
    private guildTourContext(script: StoryScript): GuildTourContext {
        return {
            scene: this,
            director: this.sceneDirector!,
            script,
            speciesName: species => this.storyState.speciesName(species),
            say: lines => this.sayStory(lines),
            reducedMotion: () => this.effectiveReducedMotion(),
            placeAt: key => this.tourPlaceAt(key),
            // The road back down to the square: the guild is under it (doc 87 §4).
            onward: () => this.tourRoadHome(),
        };
    }

    /** Where the tour looks last on this map: up the road home from its mouth, on the road itself. */
    private tourRoadHome(): MapPoint | null {
        const rect = this.exitRects.get('hub') ?? NORTH_DESCRIPTOR.exits['hub']?.rect;
        return rect ? { x: rect.x + rect.w / 2, y: rect.y - GROUNDS_TOUR_ROAD_LEAD_PX } : null;
    }

    /**
     * Where a tour stop is: the station as mounted, else its row's point on
     * the map, so a place with no station up yet (the Colosseum's gate before
     * the arena launches) is still looked at where it will stand.
     */
    private tourPlaceAt(key: string): MapPoint | null {
        const live = this.stationAt(key);
        if (live) return live;
        const row = NORTH_STATIONS.find(station => station.key === key);
        if (!row) return null;
        const anchor = this.map.anchors.get(row.anchor);
        return anchor ? { x: anchor.x, y: anchor.y } : { x: row.x, y: row.y };
    }

    /**
     * The street lamps (`guild-grounds-lamps.ts`): each post on its foot's
     * sort row, graded by the town's light like the rest of the painted
     * props, solid round its foot, and lit by the square's lamp layer on the
     * town's dusk. A post whose sheet failed is left out with its light and
     * its collider, never an invisible post.
     */
    private createStreetLamps(): void {
        const placed = GUILD_GROUNDS_LAMP_LAYOUTS.filter(lamp => this.textures.exists(lamp.sheet.key));
        if (placed.length === 0) return;
        for (const lamp of placed) {
            const post = this.add.image(lamp.image.x, lamp.image.y, lamp.sheet.key)
                .setOrigin(0, 0)
                .setDepth(districtPropDepth(lamp.spot.y))
                .setName(`lamp:${lamp.spot.id}`);
            this.registerLightingArt({ sprite: post, kind: 'surface' });
            this.addSolidRect(lamp.solid);
        }
        this.lamps = new LampLightLayer(this, {
            lamps: placed.map(lamp => lamp.light),
            // The pool on the ground under everyone; the lantern's glow over the walkers and the canopy.
            depths: { pool: DISTRICT_LIGHTING_DEPTHS.groundLight, head: DISTRICT_DEPTHS.above - 0.25 },
            duskMix: () => this.outdoorLightingFrame().duskMix,
            reducedMotion: this.effectiveReducedMotion,
            // Smooth, as the square's are: no rings round a lamp (owner 2026-10-24).
            smooth: true,
        });
    }

    /** The lamps' state, for `__pmdTestApi.guildLamps()`. */
    streetLampReport(): LampLightReport | null {
        return this.lamps?.report() ?? null;
    }

    /** The café's arrival scenes (`playArrivalStory`): the story browser waits for them. */
    protected override raisesArrivalStory(): boolean {
        return true;
    }

    /**
     * Arriving here is a story moment: `hub-enter` at this district (doc 35
     * §2.1). The answer is held for `openPlayYard` (the registry homes
     * `square.yard` here, and Munchlax opens it at the yard's table), and two
     * beats DO play on arrival: Act 2's café visitor (doc 68 §2.4) and Act 3's
     * Soul Dew coming home to the café (doc 70 A3-3c). The director hands one
     * beat per moment, so an arrival is at most one of the three.
     */
    private raiseArrivalMoment(): void {
        this.arrivalBeat = this.raiseStoryMoment({
            kind: 'hub-enter',
            where: this.descriptor.key,
        });
        void this.playArrivalStory(this.arrivalBeat, async due => {
            if (due?.beat.id === CAFE_VISITOR_BEAT) await this.playCafeVisitorBeat(due);
            else if (due?.beat.id === SOUL_DEW_BEAT) await this.playSoulDewBeat(due);
        }).catch(this.crashReports.reportRejection('guild-grounds/arrival'));
    }

    /**
     * What a café arrival scene needs to know it was told: whether this
     * visit still owns the map, and a `say` that refuses once it does not,
     * so a scene the visit left mid-way stops at its next line instead of
     * telling the rest over whatever map came next.
     */
    private cafeSceneGuard(): { owned: () => boolean; say: (lines: (string | StoryLine)[]) => Promise<StoryTextResult> } {
        const owned = this.currentVisit();
        return {
            owned,
            say: lines => (owned() ? this.sayStory(lines) : Promise.reject(new CafeSceneInterrupted())),
        };
    }

    /**
     * A café arrival scene that did not reach its last line on this visit:
     * said once (a warning, deduplicated like any degradation), and its beat
     * left unplayed, so it is due on the next arrival rather than marked
     * played unseen, or lost without a word (R80).
     */
    private cafeSceneInterrupted(where: string, chapter: string, when: string): void {
        this.crashReports.captureDegradation(where, `${chapter} did not finish ${when}; its beat stays unplayed`, {
            scene: this.scene.key,
        });
    }

    /** A3-3c at Spinda's counter, both siblings on stage (`act3-soul-dew-cutscene.ts`). */
    private async playSoulDewBeat(due: DueStoryBeat): Promise<void> {
        const where = 'guild-grounds/soul-dew';
        const guard = this.cafeSceneGuard();
        try {
            const script = await this.buildStoryScript();
            if (!script) return this.cafeSceneInterrupted(where, 'A3-3c', 'with no story cast to tell it');
            if (!guard.owned()) return this.cafeSceneInterrupted(where, 'A3-3c', 'before it started');
            const home = await this.storyState.getChoice(LATIAS_HOME_CHOICE_ID);
            const latiasHome = home === 'stay' || home === 'come' ? home : null;
            const told = await this.playingBeat(SOUL_DEW_BEAT, () =>
                this.runStoryScene(
                    script,
                    [...ACT3_SOUL_DEW_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    async () => {
                        await playSoulDew(
                            {
                                scene: this,
                                director: this.sceneDirector!,
                                stage: this.sceneStage!,
                                script,
                                speciesName: species => this.storyState.speciesName(species),
                                say: guard.say,
                                cafeAt: () => this.stationAt(CAFE_STATION),
                                setPlayerVisible: visible => this.setPlayerVisible(visible),
                                restoreCamera: () => this.restoreCameraFollow(),
                            },
                            { latiasHome },
                        );
                        return true;
                    },
                    soulDewAnimations(script),
                ),
            );
            if (told !== true) return this.cafeSceneInterrupted(where, 'A3-3c', 'before it started');
            if (!guard.owned()) return this.cafeSceneInterrupted(where, 'A3-3c', 'before the map was left');
            await this.recordStoryBeat(due, SOUL_DEW_BEAT);
        } catch (error) {
            if (error instanceof CafeSceneInterrupted) this.cafeSceneInterrupted(where, 'A3-3c', 'before the map was left');
            else this.crashReports.reportRejection(where)(error);
        }
    }

    /**
     * A2-2a at Spinda's door (`act2-cafe-cutscene.ts`). Recorded only once
     * told to its last line on this visit: a scene that never started (the
     * visit ended first) or was left mid-way is reported and stays due, where
     * it used to be marked played unseen, or to hang on a map that had gone
     * and come back on the next arrival without a word (R80).
     */
    private async playCafeVisitorBeat(due: DueStoryBeat): Promise<void> {
        const where = 'guild-grounds/cafe-visitor';
        const guard = this.cafeSceneGuard();
        try {
            const script = await this.buildStoryScript();
            if (!script) return this.cafeSceneInterrupted(where, 'A2-2a', 'with no story cast to tell it');
            if (!guard.owned()) return this.cafeSceneInterrupted(where, 'A2-2a', 'before it started');
            const told = await this.playingBeat(CAFE_VISITOR_BEAT, () =>
                this.runStoryScene(
                    script,
                    [...ACT2_CAFE_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    async () => {
                        await playCafeVisitor({
                            scene: this,
                            director: this.sceneDirector!,
                            stage: this.sceneStage!,
                            script,
                            speciesName: species => this.storyState.speciesName(species),
                            say: guard.say,
                            cafeAt: () => this.stationAt(CAFE_STATION),
                            setPlayerVisible: visible => this.setPlayerVisible(visible),
                            reducedMotion: () => this.effectiveReducedMotion(),
                            restoreCamera: () => this.restoreCameraFollow(),
                        });
                        return true;
                    },
                    cafeVisitorAnimations(script),
                ),
            );
            if (told !== true) return this.cafeSceneInterrupted(where, 'A2-2a', 'before it started');
            if (!guard.owned()) return this.cafeSceneInterrupted(where, 'A2-2a', 'before the map was left');
            await this.recordStoryBeat(due, CAFE_VISITOR_BEAT);
        } catch (error) {
            if (error instanceof CafeSceneInterrupted) this.cafeSceneInterrupted(where, 'A2-2a', 'before the map was left');
            else this.crashReports.reportRejection(where)(error);
        }
    }

    // ─── the stations (doc 32 §3) ───

    /**
     * The walk-up prompt states the dojo's live condition in WORDS
     * rather than by colour while its doors are shut (WCAG 1.4.1) — the
     * square's rule, carried over with the station.
     */
    protected override stationPromptLabel(station: DistrictStationDef): string {
        if (station.key === 'dojo' && !this.dojoUnlocked) {
            return this.storyText('story.square.dojo.label.closed');
        }
        // "Smeargle's Look Studio": the keeper's name in the player's language.
        if (station.key === 'studio' && station.labelKey && station.npcName) {
            return this.storyText(station.labelKey, { name: this.storyState.speciesName(station.npcName) });
        }
        return super.stationPromptLabel(station);
    }

    protected override stationForgotten(station: DistrictStationDef): boolean {
        if (station.key === 'restaurant') return !this.cafeOpen;
        // The Colosseum's gate is the dojo's (Marowak hosts it, doc 64 §7).
        return (station.key === 'dojo' || station.key === 'colosseum') && !this.dojoUnlocked;
    }

    /**
     * The table primitive is a STAND-IN only: `createSetDressing` swaps in
     * PMDO's own stump table when that sheet has loaded with the map's
     * decorations, and a sheet that failed must still leave something to
     * walk up to (doc 26 §2's whole
     * reason for drawing a placeholder at all).
     */
    protected override decorateStation(station: DistrictStationDef, point: MapPoint): void {
        if (!station.table) return;
        this.tableStandIns.set(station.key as NorthStationKey, new TableProp(this, point.x, point.y));
    }

    /** Re-read the dojo gate for its walk-up prompt and keeper tint. */
    protected override onUiClosed(): void {
        super.onUiClosed();
        void this.isDojoUnlocked().then(unlocked => {
            if (!this.scene.isActive() || unlocked === this.dojoUnlocked) return;
            this.dojoUnlocked = unlocked;
            this.refreshStationTints();
        });
    }

    // ─── Spinda's Café (doc 45 §5) ───

    /** An unreadable save is a shut café, never a dead scene (the read is total). */
    private isCafeOpen(): Promise<boolean> {
        return this.featureGates.isRemembered('restaurant');
    }

    /**
     * The café's front, on Spinda's post: the painting preloaded with the
     * map (its shapes if that failed), with crisp text like the club's marquee.
     */
    private createCafeFacade(): void {
        const anchor = this.stationAt('restaurant');
        if (!anchor) return;
        const special = dailySpecial(this.serverClock.gameDay());
        this.cafe = new RestaurantFacade(this, anchor, {
            open: this.cafeOpen,
            isOpen: () => this.featureGates.remembered().restaurant,
            lighting: this.facadeFrame,
            registerArt: sprite => this.registerLightingArt({ sprite, kind: 'surface' }),
            lightOpenings: (sprite, seeds) => new GuildOpeningLight(this, sprite, seeds, sprite.depth + 0.00001),
            reducedMotion: prefersReducedMotion(),
            name: this.storyText('story.square.restaurant.name'),
            special: this.storyText('story.square.restaurant.special', {
                dish: this.storyText(special.nameKey),
            }),
            addText: (at, text, size, colour) =>
                this.addDistrictText(at.x, at.y, text, size, { color: colour }).setOrigin(0.5, 0.5),
            walkerAt: () => this.player?.sprite,
            // Everyone visible in the café: the party and, in a world, the
            // strangers there too, less any we muted (doc 50 §7.1, §10.3).
            inside: () => (this.session.hasCompany() ? this.visiblePeersIn('restaurant').length : 0),
            busyLabel: count =>
                this.storyText('story.square.restaurant.busy', { count: String(count) }),
        });
        // The awning and sign this player bought at Spinda's shop (doc 45
        // §16.4) — read after the front is up, so the door is never held for a save read.
        const cafe = this.cafe;
        void this.cafeRecords
            .load()
            .then(record => {
                if (this.cafe !== cafe) return;
                cafe.restyle(cafeFacadeStyle(record));
                // The name this player hung on their café (R18) — Spinda's until they do.
                const name = this.cafeRecords.cafeName();
                if (name) cafe.rename(name);
            })
            .catch(() => undefined);
        // The street outside: a regular stepping out now and then, or going in.
        this.cafeStreet = new CafeStreetCrowd({
            scene: this,
            loader: this.pokemonLoader,
            anchor,
            phase: () => lightingPhaseAtTime(this.groundsClock.now(), this.facadeProfile),
            open: () => this.featureGates.remembered().restaurant,
            quiet: () => this.cutsceneActive,
        });
        const tick = (time: number, delta: number): void => {
            this.cafe?.update(time);
            this.cafeStreet?.update(delta);
        };
        this.onFrame('update', tick);
    }

    /**
     * Walk in (doc 45 §4.1), or hear why not. Shut, Spinda answers in her
     * own register with the feature's `.closed` line; open, the door is a
     * scene transition, lazily imported like the Stadium's so a player who
     * never cooks never pays for the kitchen's bundle. `from` is the way
     * home: `restaurant-door`, facing down the lawn.
     */
    private async openCafe(): Promise<void> {
        this.cafeOpen = await this.isCafeOpen();
        if (!this.scene.isActive()) return;
        if (!this.cafeOpen) {
            await this.sayStory([this.storyText(`${getTownFeature('restaurant').keyBase}.closed`)]);
            return;
        }
        await this.transitionToLazy(Scenes.Restaurant, { from: this.scene.key });
    }

    /** A peer's ghost here opens their card (parent #4541). */
    protected override peerCardsEnabled(): boolean {
        return true;
    }

    /** The Tab menu's Travel page leaves from here (`town-travel.ts`). */
    protected override townTravelEnabled(): boolean {
        return true;
    }

    // ─── Marowak's Colosseum (doc 64 §7) ───

    /**
     * From behind the arena the gate is on the far side of a stone wall, so
     * Hitmonchan's prompt is not offered there even inside the walk-up
     * radius: the door is walked round to, as a door is.
     */
    protected override promptTargets(): DistrictPromptTarget[] {
        const targets = super.promptTargets();
        const arena = this.arena;
        if (!arena || !standsBehindColosseum(this.player?.sprite, arena.layout, WALKER_FEET_DY)) return targets;
        return targets.filter(target => target.key !== 'colosseum');
    }

    /**
     * The arena on the east lawn, with Hitmonchan on its gate step
     * (`colosseum-building.ts`). Gated exactly as his station is
     * (`districtStations`), and only once its painting has loaded: the
     * colliders go up with the building, never without it, so a failed
     * fetch leaves the open lawn and the keeper rather than an invisible
     * wall.
     */
    private createColosseumBuilding(glowTexture?: string): void {
        if (!this.colosseumGate.open() || !this.textures.exists(COLOSSEUM_BUILDING_TEXTURE.key)) return;
        const anchor = this.stationAt('colosseum');
        if (!anchor) return;
        const arena = new ColosseumBuilding(this, anchor, {
            lighting: this.facadeFrame,
            registerArt: sprite => this.registerLightingArt({ sprite, kind: 'surface' }),
            lightOpenings: (sprite, seeds) => new GuildOpeningLight(this, sprite, seeds, sprite.depth + 0.00001),
            reducedMotion: prefersReducedMotion(),
            glowTexture,
            walkerAt: () => this.player?.sprite,
        });
        this.arena = arena;
        for (const rect of arena.layout.solids) this.addSolidRect(rect);
        const tick = (): void => this.arena?.update();
        this.onFrame('update', tick);
    }

    /**
     * Walk into the arena: from the arena gate (Hitmonchan) or the dojo
     * dialog's Colosseum tab. Behind the dojo's own Gate, because Marowak
     * hosts it; lazily imported like the Stadium, so the arena's bundle is
     * paid for only by a player who goes in. `from` brings them back to the
     * gate, facing the plaza.
     */
    private async openColosseum(): Promise<void> {
        if (!this.colosseumGate.open()) return;
        if (!(await this.isDojoUnlocked())) {
            await this.sayStory([this.storyText('story.colosseum.gate.closed')]);
            return;
        }
        if (!this.scene.isActive()) return;
        await this.transitionToLazy(Scenes.Colosseum, { from: this.scene.key });
    }

    // ─── the Stadium's doorway (doc 32 §7) ───

    /**
     * The club, from outside.
     *
     * The owner asked for this twice — once in the feature's original brief
     * ("a simple light outside of the building so it is known that its a
     * dance club from outside") and once after playing it ("I want those rgb
     * dancing lights outside the dance room too, by the bellossom... so that
     * players can see its a club from the outside"). Until now Bellossom was
     * a Pokémon standing on grass.
     *
     * Built here rather than in `createSetDressing` because it needs no asset
     * at all — it is shapes and one line of text — so holding it behind two
     * atlas fetches would leave the club's door dark for the first second of
     * every visit, which is exactly the second a player arriving up the
     * south road is looking across the grounds.
     *
     * Anchored off the station rather than typed: moving `stadium` in
     * `guild-grounds-stations.ts` moves its doorway with it.
     */
    private createClubMarquee(glowTexture?: string): void {
        const anchor = this.stationAt('stadium');
        if (!anchor) return;
        this.marquee = new ClubMarquee(this, anchor, {
            lighting: this.facadeFrame,
            reducedMotion: prefersReducedMotion(),
            addSign: (at, size) =>
                this.addDistrictText(
                    at.x,
                    at.y,
                    this.storyText('story.rhythm.club.marquee'),
                    size,
                    { color: CLUB_MARQUEE.signColour },
                ).setOrigin(0.5, 0.5),
            // The arch is walk-through, so the one thing it must not do is
            // swallow the player standing in its mouth.
            walkerAt: () => this.player?.sprite,
            glowTexture,
        });
        // Same cadence and the same teardown as the walker's own y-sort: one
        // listener, released on shutdown rather than left on a dead scene.
        const sweep = (time: number): void => this.marquee?.update(time);
        this.onFrame('update', sweep);
    }

    // ─── set dressing: the map's own NPCs and decorations (doc 32 §2) ───

    /**
     * 29 townsfolk and 48 decorations, straight off the map.
     *
     * PMDO placed all of them as entities rather than painting them in, so
     * the obstacle layer already has a hole where each stump table stands and
     * the grounds look empty until something draws them. Nothing here is
     * interactive: they are the reason the district reads as a town rather
     * than as nine counters on a lawn.
     */
    private async createSetDressing(): Promise<void> {
        const reducedMotion = prefersReducedMotion();
        const visit = districtArtVisit(this);
        const alive = () => visit() && this.scene.isActive();

        // The two stump tables PMDO placed in the picnic ground north-east
        // of the guild, plus the flower beds and stump chairs.
        const stumpTables = this.map.stations
            .filter(station => station.name === 'stump_table')
            .map(station => ({ ...station, name: 'Stump_Table' }));
        // A flower bed the Colosseum now stands on is left out, not drawn
        // behind its wall (`underColosseum`).
        const arena = this.arena?.layout;
        const decorations = await mountMapDecorations(
            this,
            this.sheetLoader,
            [...this.map.decorations, ...stumpTables].filter(point => !arena || !underColosseum(point, arena)),
            { reducedMotion, stillAlive: alive },
        );
        if (!alive()) { decorations.destroy(); return; }
        this.decorations = decorations;

        // …which are also Spinda's Café's lawn tables (doc 45 §5.2): a berry
        // basket on each, just over the stump they stand on.
        const cafeBaskets = await mountMapDecorations(
            this,
            this.sheetLoader,
            picnicBaskets(stumpTables),
            { reducedMotion, stillAlive: alive, depth: DISTRICT_DEPTHS.prop + 0.01 },
        );
        if (!alive()) { cafeBaskets.destroy(); return; }
        this.cafeBaskets = cafeBaskets;

        // The Play Yard's three games get the same stump table the picnic
        // ground has — real art beats the square's placeholder primitive.
        const tableSheet = objectSheetFor(this.sheetLoader, 'Stump_Table');
        if (tableSheet && this.sheetLoader.isLoaded('objects', tableSheet)) {
            for (const station of NORTH_STATIONS.filter(row => row.table)) {
                const point = this.stationPoint(station);
                const table = this.add
                    .sprite(
                        point.x,
                        point.y,
                        this.sheetLoader.textureKey('objects', tableSheet),
                        stillFrameName(tableSheet),
                    )
                    .setDepth(DISTRICT_DEPTHS.prop);
                this.registerLightingArt({ sprite: table, kind: 'actor' });
                this.stationProps.push(table);
                // The real table is standing there now — the primitive would
                // otherwise sit inside it.
                this.tableStandIns.get(station.key)?.destroy();
                this.tableStandIns.delete(station.key);
            }
        }

        await this.createAmbientNpcs();
    }

    /**
     * The map's own townsfolk (`mountAmbientNpcs`), each one that has a
     * `townsfolk.config.ts` row registered as a walk-up interactable at its
     * body (ticket #1887).
     */
    private async createAmbientNpcs(): Promise<void> {
        const currentVisit = districtArtVisit(this);
        const alive = () => currentVisit() && this.scene.isActive();
        const npcs = await mountAmbientNpcs(this, this.pokemonLoader, {
            npcs: this.map.npcs,
            stations: NORTH_STATIONS.map(station => this.stationPoint(station)),
            sceneKey: this.descriptor.key,
            map: 'north',
            stillAlive: alive,
        });
        if (!alive()) { npcs.destroy(); return; }
        this.ambientNpcs = npcs;
        for (const npc of npcs.npcs) {
            if (npc.interactable) this.addInteractable(npc.interactable, npc);
        }
    }

    // ─── what walking up and pressing E does ───

    protected override async openStation(key: string): Promise<void> {
        switch (key as NorthStationKey) {
            // The Pelipper building's door. Chansey's register went back to
            // the square (owner playtest 2026-09-15) and the door stayed. It
            // led down into the guild hall from R83 until the guild's stairs
            // opened in the square (doc 87 §3); now it opens into the
            // Pelipper Post Office (doc 87 §2). `from` is the return address:
            // the room's way out hands back with it, and
            // `spawns[PostOffice]` puts the player outside this door rather
            // than at the south gate.
            case 'postoffice':
                await this.transitionToLazy(Scenes.PostOffice, { from: this.scene.key });
                return;
            case 'megashop':
                this.openSimpleDialog(KecleonShopDialogComponent, { kind: 'megas' });
                return;
            // Electivire's counter (doc 30 §1.5). Lazily imported like the
            // scene transitions below: it drags the dex learnset reader in
            // with it, and a player who never relearns a move should never
            // pay for that bundle.
            case 'relearner': {
                const { MoveRelearnerDialogComponent } = await import(
                    '../../ui/dialog/move-relearner-dialog/move-relearner-dialog.component'
                );
                this.openSimpleDialog(MoveRelearnerDialogComponent);
                return;
            }
            // Smeargle's Look Studio (owner 2026-11-22): his greeting, then
            // the player's own card in Edit look.
            case 'studio':
                await this.visitLookStudio('studio', STUDIO_GREETINGS);
                return;
            // Croagunk's Swap Shop (doc 88 §5, EX-2): exclusive items in, a
            // rarer one out. Lazily imported like the relearner's: the swap
            // tables are nothing a player who never trades should pay for.
            case 'swapshop': {
                const { SwapShopDialogComponent } = await import(
                    '../../ui/dialog/swap-shop-dialog/swap-shop-dialog.component'
                );
                if (this.scene.isActive()) this.openSimpleDialog(SwapShopDialogComponent);
                return;
            }
            case 'quiz':
                await this.openQuizTent();
                return;
            case 'dojo':
                await this.openDojoStation();
                return;
            case 'yard':
                await this.openPlayYard();
                return;
            case 'casino':
                this.openSimpleDialog(CasinoDialogComponent);
                return;
            case 'rps':
                await this.openHandGame();
                return;
            // The Stadium (doc 26 §10). Lazily imported like the other scene
            // transitions here: the club drags Phaser stage code and the
            // rhythm machine in with it, and a player who never dances should
            // never pay for that bundle.
            //
            // `from` is the return address — `ClubScene.leave()` hands the
            // player back to whatever key opened it, so arriving from the
            // Guild Grounds returns to the Guild Grounds rather than the hub.
            case 'stadium': {
                await this.transitionToLazy(Scenes.Club, { from: this.scene.key });
                return;
            }
            case 'restaurant':
                await this.openCafe();
                return;
            case 'colosseum':
                await this.openColosseum();
                return;
            case 'yard-chess':
                this.openSimpleDialog(TableDialogComponent, { gameId: 'chess' });
                return;
            case 'yard-gummi':
                this.openSimpleDialog(TableDialogComponent, { gameId: 'gummi-drop' });
                return;
            case 'yard-memory':
                this.openSimpleDialog(TableDialogComponent, { gameId: 'concentration' });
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

    /**
     * Quiz tent (doc 08 §6): retakes add starters, never wipe progress. A
     * full roster has no place for one, so it is said at the door, before a
     * sitting the starter could not join from (doc 93 §5.3).
     */
    private async openQuizTent(): Promise<void> {
        const room = await this.save.canAddToRoster();
        if (!this.scene.isActive()) return;
        if (!room) {
            await this.sayStory([this.storyText('story.register.cap.full_hint')]);
            return;
        }
        this.dialogBusy = true;
        // disableClose off: backing out of the tent must stay possible
        void this.dialogService
            .confirm(
                {
                    title: this.storyText('story.district.north.station.quiz'),
                    body: this.storyText('story.district.north.quiz.retake'),
                    confirmLabel: this.storyText('story.district.north.quiz.yes'),
                    cancelLabel: this.storyText('story.district.north.quiz.no'),
                },
                { disableClose: false },
            )
            .then(async confirmed => {
                this.dialogBusy = false;
                if (!confirmed || !this.scene.isActive()) return;
                // The return address, same idiom as the stadium below: a
                // retake at the tent ends back AT the tent, not wherever the
                // quiz's own first-run exit happens to point. The spawn name
                // is this scene's key on the far side — `from` — so
                // `NORTH_DESCRIPTOR.spawns` picks the pitch outside the tent.
                await this.transitionTo(Scenes.PersonalityQuiz, {
                    returnTo: { scene: this.scene.key, spawn: Scenes.PersonalityQuiz },
                } satisfies PersonalityQuizSceneData);
            });
    }

    // ─── the Marowak Dojo (doc 19 §1, dojo-config) ───

    /**
     * The dojo Gate is its town-feature row (doc 19 §3.1 row 5: Act 1
     * complete, or Silver rank), read through the service the Charter page
     * reads — so the door and the ledger give one answer. Every read is
     * LOCAL (doc 21 §6 OFF-1), so the doors behave identically offline, and
     * an unreadable save is shut, never crashed open.
     */
    private isDojoUnlocked(): Promise<boolean> {
        return this.featureGates.isRemembered('dojo');
    }

    /**
     * Gated per doc 19 §3.1 row 5. Before the doors open the building is a
     * forgotten place with a closed line, not an error and not an invisible
     * door: the player is told there is something here and what it waits for.
     */
    private async openDojoStation(): Promise<void> {
        if (this.selectOpen || this.dialogBusy || this.dialogService.hasOpenDialogs()) return;
        this.dojoUnlocked = await this.isDojoUnlocked();
        if (!this.dojoUnlocked) {
            await this.sayStory([this.storyText('story.square.dojo.closed')]);
            return;
        }

        // Marowak has to be beaten once before he stays (doc 20 §8): until
        // then he is a visitor sweeping a wall of names that aren't there.
        const record = await this.townRecords.dojo();
        await this.sayStory([
            this.storyText(
                record.marowakResident ? 'story.square.dojo.open' : 'story.square.dojo.first.1',
            ),
        ]);
        // The first opening IS the dojo's unlock scene (doc 25 §7, as
        // shipped): it writes the feature's beat, which keeps the door open
        // if a Silver-rank player later falls below it, and posts the
        // board's reopening notice. The café's tutorial shift is the same
        // pattern (`RestaurantRecordsService.completeTutorial`).
        const dojoBeat = getTownFeature('dojo').beat;
        if (!(await this.storyState.hasBeat(dojoBeat))) await this.storyState.markBeat(dojoBeat);

        // Loop, because backing out of the level-sync brief means "not this
        // bout", not "not the dojo".
        for (;;) {
            this.selectOpen = true;
            const ref = this.dialogService.open<DojoDialogComponent, undefined, DojoChoice>(
                DojoDialogComponent,
            );
            const choice = await firstValueFrom(ref.closed);
            this.selectOpen = false;
            if (!choice) return;
            if ((await this.launchDojoBout(choice)) !== 'declined') return;
        }
    }

    /**
     * Enter a bout. A team still awaiting rescue stays home — sparring while
     * your own team is down is the one thing Marowak would refuse to
     * officiate. One that has been rescued is not down (`sosStanding`). The
     * level-sync brief runs LAST, immediately before the run starts: it is
     * the only place the game says out loud that a capped copy fights with a
     * derived moveset (doc 25 §5.1).
     */
    private async launchDojoBout(
        choice: DojoBoutChoice,
    ): Promise<'started' | 'declined' | 'blocked'> {
        const bout = getDojoBout(choice.boutId);
        if (!bout) return 'blocked';
        const sos = await this.teamStillDown();
        if (!this.scene.isActive()) return 'blocked';
        if (sos) {
            await this.sayStory([
                this.storyText('story.hub.sos.down.1', {
                    dungeon: this.runDisplayName(sos.dungeonId),
                }),
                this.storyText('story.square.dojo.sos.2'),
            ]);
            return 'blocked';
        }
        if (!(await this.confirmLevelSync(bout, choice.unrestricted))) return 'declined';
        if (!this.run.startDojoBout(choice.boutId, undefined, choice.unrestricted)) {
            return 'blocked';
        }
        this.dialogService.closeAll();
        await this.transitionToLazy(Scenes.Dungeon);
        return 'started';
    }

    /**
     * The level-sync brief (doc 25 §5.1): what the cap does to THIS party,
     * member by member, before a single turn is taken. On the open mat the
     * cap is null and the brief says so. False when the player backs out.
     */
    private async confirmLevelSync(bout: DojoBout, unrestricted: boolean): Promise<boolean> {
        const levelCap = unrestricted ? null : getDojoRuleset(bout.ruleset).levelCap;
        const party = await this.save.getParty();
        const byId = new Map(party.map(entry => [entry.id, entry]));
        const rows: LevelSyncBriefRow[] = previewLevelSync(party, levelCap).map(row => {
            const entry = byId.get(row.rosterId);
            // The player's own party: its nicknames, else the species' names.
            return { ...row, name: entry ? this.storyState.memberName(entry) : this.storyState.speciesName(row.species) };
        });
        const ref = this.dialogService.open<LevelSyncDialogComponent, LevelSyncData, boolean>(
            LevelSyncDialogComponent,
            {
                // A question the player must answer, like every other
                // confirm: the role belongs to the CDK container.
                role: 'alertdialog',
                disableClose: true,
                data: {
                    levelCap,
                    boutName: this.storyText(`story.dojo.bout.${bout.id}.name`),
                    rows,
                },
            },
        );
        return (await firstValueFrom(ref.closed)) === true;
    }

    /**
     * The team still waiting for a rescue. With an SOS on the board this is a
     * request, so nothing else on the grounds opens until it is answered.
     */
    private async teamStillDown() {
        this.selectOpen = true;
        try {
            const states = await this.db.listRunStates();
            const { waiting } = await sosStanding(states, () => this.gatheringLine.during(this.rescue.listMine()));
            return waiting;
        } finally {
            this.selectOpen = false;
        }
    }

    // ─── the Play Yard (doc 26 §6) ───

    /**
     * Munchlax's opening plays once, then the notice board opens the table
     * picker. Everything here works with the server down and with nobody else
     * online — the personas are the authored offline face of the yard.
     */
    private async openPlayYard(): Promise<void> {
        try {
            if (!(await this.storyState.hasBeat(YARD_OPENING_BEAT))) {
                const script =
                    (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
                if (script && this.scene.isActive()) {
                    await this.playingBeat(YARD_OPENING_BEAT, () => this.runStoryScene(
                        script,
                        YARD_OPENING_DEX_NOS,
                        () =>
                            playYardOpening({
                                stage: this.sceneStage!,
                                director: this.sceneDirector!,
                                script,
                                speciesName: species =>
                                    this.storyState.speciesName(species),
                                say: lines => this.sayStory(lines),
                                tableAt: key => this.stationAt(key),
                                sitterAt: key => this.sitterAt(key),
                                playerSprite: this.player.sprite,
                                playSfx: key => void this.battleSfx.play(key),
                                restoreCamera: () => this.restoreCameraFollow(),
                            }),
                        yardOpeningAnimations(),
                    ));
                    // Through the director when this visit's arrival was
                    // handed the yard; the table has always opened it with
                    // no gate but the beat, while the registry waits for the
                    // charter and Mt. Thunder.
                    await this.recordStoryBeat(await this.arrivalBeat, YARD_OPENING_BEAT);
                }
            }
        } catch (error) {
            // A cutscene failure must never gate the feature behind it.
            this.crashReports.reportRejection('guild-grounds/yard-opening')(error);
        }
        this.openSimpleDialog(TableDialogComponent);
    }

    /**
     * Munchlax's hand game (doc 21 §4) — the rock-paper-scissors minigame's
     * demonstration caller: walk up, play a set, take the result back as a
     * value, and say something about it. No network on any branch.
     */
    private async openHandGame(): Promise<void> {
        if (this.dialogBusy || this.dialogService.hasOpenDialogs()) return;
        this.dialogBusy = true;
        try {
            await this.sayStory([this.storyText('story.rps.hub.walk-up')]);
            // `onResult` rather than the close value alone: Escape, the pad's
            // B button and a scene handoff all close with `undefined`, and a
            // set the player finished must not evaporate because of how they
            // shut the panel.
            let settled: RpsMatchResult | undefined;
            const ref = this.dialogService.open<RpsDialogComponent, RpsDialogData, RpsMatchResult>(
                RpsDialogComponent,
                { data: { onResult: match => (settled = match) } },
            );
            const closedWith = await firstValueFrom(ref.closed);
            const result = closedWith ?? settled;
            // Walking out mid-set is not a loss — an undecided set has no
            // result, and he says so rather than claiming one.
            await this.sayStory([
                this.storyText(
                    result === undefined
                        ? 'story.rps.hub.after-away'
                        : result.won
                          ? 'story.rps.hub.after-win'
                          : 'story.rps.hub.after-loss',
                ),
            ]);
        } finally {
            this.dialogBusy = false;
        }
    }

    // ─── ambient chatter (doc 20 §5) ───

    /**
     * The chat panel is a surface the town must not talk over, and so is a
     * player card: Smeargle does not talk over the look he is helping choose.
     */
    protected override chatterBusy(): boolean {
        return this.chat.panelOpen() || this.playerCard.isOpen();
    }

    protected override onShutdown(): void {
        for (const prop of this.stationProps) prop.destroy();
        this.stationProps = [];
        for (const stand of this.tableStandIns.values()) stand.destroy();
        this.tableStandIns.clear();
        this.ambientNpcs?.destroy();
        this.ambientNpcs = undefined;
        this.marquee?.destroy();
        this.marquee = undefined;
        this.cafe?.destroy();
        this.cafe = undefined;
        this.cafeStreet?.destroy();
        this.cafeStreet = undefined;
        this.arena?.destroy();
        this.arena = undefined;
        this.decorations?.destroy();
        this.decorations = undefined;
        this.cafeBaskets?.destroy();
        this.cafeBaskets = undefined;
        super.onShutdown();
    }
}
