import { TutorialSkipControlsService, TutorialSkipTerminal } from '../../services/tutorial-skip-controls.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import type { StorySaySession } from '../../services/story-say.service';
import { inject } from '@angular/core';
import Phaser from 'phaser';
import { TranslationService } from '@singularity/ngx-utils';
import { BaseScene } from '../../../../core/scenes/base/base.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { BALANCE } from '../../../../shared/config/balance.config';
import { STORY_BGM } from '../../../../shared/config/music-registry';
import { AssetService } from '../../../../core/services/asset.service';
import { StorySayService } from '../../services/story-say.service';
import { MusicService } from '../../../../core/services/music/music.service';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import { StoryStateService } from '../../services/story-state.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { MapPreviewStateService } from '../../../../core/services/dev-state/map-preview-state.service';
import { StoryDirectorService } from '../../services/story-director.service';
import {
    TownLightingService,
    atGameCivilHour,
} from '../../../../core/services/scene-lighting/town-lighting.service';
import { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import { TalkStaging, stageActorTalkBody } from '../../../../shared/lib/cutscene-stage/talk-staging';
import { CutsceneStage } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { StoryScript } from '../../lib/story-script';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { DistrictLighting } from '../../../../core/scenes/district-kit/district-lighting';
import type { LightingClock } from '../../../../core/scenes/district-kit/district-lighting';
import { mountPaintedWater } from '../../../../core/scenes/district-kit/district-painted-water';
import { addPaintingFrame } from '../../../../core/scenes/district-kit/district-painting-frame';
import { BEACH_BACKDROP_KEY, BEACH_MATTE, BEACH_STAGE, BEACH_STAGE_FRAME, beachCoverRect, beachFrame } from './beach-stage';
import { beachIntroAnimations, playBeachIntro, type BeachIntroContext } from './beach-intro-cutscene';
import {
    beachPleaAnimations,
    leaveBeach,
    playBeachPlea,
    stageBeachPair,
    type BeachPair,
    type BeachPleaContext,
    type PleaChoice,
} from './beach-plea-cutscene';
import { INTRO_BEAT, beachOwed } from './intro-owed';
import { TUTORIAL_REWARD, TUTORIAL_RUN_OPEN_FLAG, tutorialCast } from '../../config/tutorial.config';

/** Depths on the one-screen stage. The cast pins its own (40/41). */
const DEPTH = { backdrop: 0, water: 1, cover: 10_000 } as const;

/** What stands in for the painting when it failed to load: a plain dark fill. */
const FAILED_BACKDROP_FILL = 0x10141c;

/**
 * Act 1's cold open and the tutorial rescue's plea, on the beach (doc 15
 * A1-1) — the scene between the personality quiz and Tiny Woods. A new
 * player goes beach → plea → run-off → tutorial B1F, and first sees the
 * square when the rescue comes home.
 *
 * A one-screen STAGE, not a map: a backdrop (`BEACH_STAGE`), the town
 * lighting pinned to dusk, the painted-water shimmer on the sea, and the
 * cast. No walker, no HUD, no presence — `world: false` in the scene
 * registry, so no chat pill and no Tab menu either. The scripts are
 * `playBeachIntro` and `playBeachPlea`; this file is the set and the ways
 * off it.
 *
 * Reached through `beachOwed()`: the quiz's first-run exit, the main menu's
 * Play on a save that owes it, the square on an entry that got there first
 * (a save from the old order, which met the plea in the square), and a
 * tutorial run that came home without the child. It plays the beat the
 * director hands it at its home (`act1.awakening`, `home: district
 * BeachIntroScene`) and records it, then the plea; a visit that owes only
 * the plea opens on the pair already standing. The plea has no way out:
 * a "no" is asked again until it is "Let's go" (the options menu's skip is
 * the only exit), which runs the three of them off the beach and straight
 * into the tutorial's first floor. A plea that could not be asked or
 * answered walks the pair into town, and that one square entry does not
 * send them back (`pleaUnanswered`). Entered with nothing owed — a debug
 * path — it goes straight to the square.
 *
 * A scene that throws still records the cold open and leaves for the
 * square: a beach that cannot play must not become a loop between the menu
 * and this scene.
 */
export class BeachIntroScene extends BaseScene {
    private readonly tutorialSkip = inject(TutorialSkipControlsService);
    private readonly db = inject(DatabaseService);
    private readonly auth = inject(PmdAuthService);
    private readonly run = inject(DungeonRunService);
    private readonly session = inject(PartySessionService);
    private beachVisit = 0;
    private disposeTutorialSkip?: () => void;
    private narrative?: StorySaySession;
    private readonly assets = inject(AssetService);
    private readonly storySay = inject(StorySayService);
    private readonly music = inject(MusicService);
    private readonly sfx = inject(BattleSfxService);
    private readonly storyState = inject(StoryStateService);
    private readonly save = inject(SaveService);
    private readonly storyDirector = inject(StoryDirectorService);
    private readonly trans = inject(TranslationService);
    private readonly pokemonLoader = inject(PokemonLoaderService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly townClock = inject(TownLightingService);
    private readonly mapPreview = inject(MapPreviewStateService);

    /** The black the scene opens and closes on (alpha 0 between). */
    private cover?: Phaser.GameObjects.Rectangle;
    private stage?: CutsceneStage;

    constructor() {
        super(Scenes.BeachIntro);
    }

    override onPreload(): void {
        const { url } = BEACH_STAGE.backdrop;
        if (url && !this.textures.exists(BEACH_BACKDROP_KEY)) {
            this.load.image(BEACH_BACKDROP_KEY, this.assets.getAssetUrl(url));
        }
    }

    override onCreate(): void {
        const { width, height, zoom } = BEACH_STAGE;
        const camera = this.cameras.main;
        camera.setBackgroundColor(BEACH_MATTE);
        camera.setZoom(zoom);
        camera.centerOn(width / 2, height / 2);
        // A resize keeps the camera's scroll, so the stage would slide off
        // centre and the black past one end of the art would grow; the ways
        // on and off are read off the view (`offView`), which stays honest
        // only while the stage sits in the middle of it.
        const recentre = () => this.cameras.main?.centerOn(width / 2, height / 2);
        this.scale.on('resize', recentre);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', recentre));

        // The cover goes up first, so nothing below is ever seen unlit. It
        // spans the widest view, not just the art (`beachCoverRect`).
        const shade = beachCoverRect(BEACH_STAGE);
        this.cover = this.add
            .rectangle(shade.x, shade.y, shade.width, shade.height, 0x000000)
            .setOrigin(0)
            .setDepth(DEPTH.cover);

        const backdrop = this.addBackdrop();

        // Created before the cast spawns: staged actors register with the
        // scene's lighting as their sprites are made (`registerOutdoorPokemon`).
        const lighting = DistrictLighting.create(this, { lighting: {} }, this.duskClock());
        if (backdrop) {
            lighting?.register({ sprite: backdrop, kind: 'surface' });
            // Once the scene is RUNNING: `mountPaintedWater` gives up on a
            // scene that is not active, and on a later visit, with the
            // shimmer already baked, nothing in it awaits — so called from
            // here, mid-create, it would find the scene still CREATING and
            // mount nothing.
            this.events.once(Phaser.Scenes.Events.CREATE, () => void this.mountSea(lighting));
        }

        // A developer map preview (Dev tools → Maps → Map browser) shows
        // the stage lit and empty: no cast, no script, nothing recorded.
        if (this.previewOnly) {
            this.cover.setAlpha(0);
            return;
        }
        void this.trackDebugLifecycle(this.play(), false, 'beach intro');
    }

    /** This entry is a map preview's: stage only (`MapPreviewService`). */
    private previewOnly = false;

    protected override onInit(data?: object): void {
        // Asked for by the entry AND a preview really up: a `preview` flag
        // carried over from an earlier visit's data must never take the cast
        // and the script off a real cold open or plea.
        this.previewOnly = (data as { preview?: unknown } | undefined)?.preview === true && this.mapPreview.active();
    }

    /**
     * Back to the square for a shared e2e page's reset (`BaseScene.returnToDebugHub`).
     *
     * A page reloaded straight onto the beach (Play on a save that owes it)
     * has never registered the square, and the base answer is then false,
     * which is right for the main menu but strands a reset here. The beach
     * already knows the way: the transition its unanswered plea takes.
     */
    override returnToDebugHub(): boolean {
        if (this.scene.get(Scenes.HubWorld)) return super.returnToDebugHub();
        void this.transitionTo(Scenes.HubWorld, {});
        return true;
    }

    override onShutdown(): void {
        this.beachVisit = (this.beachVisit ?? 0) + 1;
        this.disposeTutorialSkip?.(); this.disposeTutorialSkip = undefined;
        this.narrative?.retire(); this.narrative = undefined;
        this.stage?.destroyAll();
        this.stage = undefined;
        this.cover = undefined;
    }

    /** The town's clock, at the stage's one hour on today's date. */
    private duskClock(): LightingClock {
        const town = this.townClock;
        return {
            now: () => atGameCivilHour(town.now(), BALANCE.beachIntro.duskHour),
            profile: profile => town.profile(profile),
            subscribe: refresh => town.subscribe(refresh),
        };
    }

    /**
     * The painting's stage window, at its native pixels (`BeachBackdrop.crop`),
     * or — when the painting failed to load — a plain dark fill over the
     * stage, and nothing on it.
     */
    private addBackdrop(): Phaser.GameObjects.Image | null {
        const { width, height, backdrop } = BEACH_STAGE;
        if (!this.textures.exists(BEACH_BACKDROP_KEY)) {
            this.add.rectangle(0, 0, width, height, FAILED_BACKDROP_FILL).setOrigin(0).setDepth(DEPTH.backdrop);
            return null;
        }
        addPaintingFrame(this.textures.get(BEACH_BACKDROP_KEY), BEACH_STAGE_FRAME, {
            x: backdrop.crop.x,
            y: backdrop.crop.y,
            w: width,
            h: height,
        });
        return this.add
            .image(0, 0, BEACH_BACKDROP_KEY, BEACH_STAGE_FRAME)
            .setOrigin(0)
            .setDepth(DEPTH.backdrop);
    }

    /** The glints on the sea, breathing (`mountPaintedWater`). Not awaited. */
    private async mountSea(lighting: DistrictLighting | undefined): Promise<void> {
        const { backdrop, water: sea } = BEACH_STAGE;
        const water = await mountPaintedWater(
            this,
            this.assets,
            'beach-intro',
            {
                textureKey: BEACH_BACKDROP_KEY,
                imageUrl: backdrop.url,
                mask: sea.mask,
                surface: sea.surface,
                above: [],
            },
            {
                fps: BALANCE.districtWaterShimmerFps,
                reducedMotion: prefersReducedMotion(),
                depth: DEPTH.water,
            },
        );
        if (!water) return;
        if (!this.scene.isActive()) {
            water.destroy();
            return;
        }
        // The mask is read off the whole painting, so the strip sits in the
        // painting's pixels; the stage starts `crop` into it.
        water.sprite.setPosition(water.sprite.x - backdrop.crop.x, water.sprite.y - backdrop.crop.y);
        if ('play' in water.sprite) lighting?.register({ sprite: water.sprite, kind: 'surface' });
    }

    private async play(): Promise<void> {
        const visit = this.beachVisit = (this.beachVisit ?? 0) + 1;
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const terminal = new TutorialSkipTerminal();
        const current = () => visit === this.beachVisit && this.scene.isActive() && this.db.saveGeneration === generation &&
            this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn;
        const solo = () => !this.run.isActive() && !(this.session.isActive() && this.session.hasCompany());
        const alive = () => current() && !terminal.skipped;
        const narrative = this.storySay.createSession(this.tutorialSkip.action);
        this.narrative = narrative;
        // Null: nothing was played here, and the square takes the player as
        // it would anyone. Otherwise the plea's answer (or 'unanswered' for
        // a plea that could not be asked, so the square does not send it back).
        let answer: PleaChoice | null = null;
        try {
            const owes = await beachOwed(this.storyState, this.save);
            if (!alive()) return;
            // Only the cold open is the director's to hand out here. A visit
            // that owes the plea does not ask: the rescue's home is the
            // square, so the beach would only be told to push it.
            const { due } = owes === 'awakening'
                ? await this.storyDirector.moment({ kind: 'hub-enter', where: Scenes.BeachIntro })
                : { due: null };
            if (!alive()) return;
            const owed = due?.delivery === 'home' && due.beat.id === INTRO_BEAT ? due : null;
            const plea = owes === 'plea';
            const cast = owed || plea ? await this.storyState.cast() : null;
            if (!alive()) return;
            if (cast) {
                if (solo()) this.disposeTutorialSkip = this.tutorialSkip.register({ scene: this, isActive: () => current() && solo(),
                    eligible: () => alive() && solo() && terminal.available,
                    admit: () => alive() && solo() && terminal.claimSkip(),
                    capture: () => ({ id: crypto.randomUUID(), money: 0, goods: [], members: [] }),
                    restore: () => terminal.restore(),
                    retire: () => {
                        terminal.commitSkip(); narrative.retire();
                        if (current()) { this.stage?.destroyAll(); this.stage = undefined; }
                    },
                    routeHome: async () => {
                        if (!current() || !solo()) return;
                        const target = await this.ensureCampScene();
                        if (current() && solo()) this.transitionToKey(target);
                    },
                });
                // The cold open is recorded at its seam, before the plea: a
                // player who closes the game on the plea comes back to the
                // plea, not to the waves.
                let awoke = !owed;
                const awaken = async () => {
                    if (!owed) return;
                    await this.db.withSaveMutation(generation, alive, owned => this.storyDirector.played(owed, owned));
                    awoke = true;
                };
                if (plea && solo() && await this.save.getStoryFlag(TUTORIAL_RUN_OPEN_FLAG)) {
                    if (!alive()) return;
                    await this.tellRunRestarted(narrative);
                    await terminal.wait();
                    if (!alive()) return;
                }
                let choice: PleaChoice = 'unanswered';
                try {
                    choice = await this.stageStory(new StoryScript(this.trans, cast.original), owed ? async () => {
                        await terminal.wait();
                        if (!alive()) throw new Error('Beach story retired');
                        await awaken();
                    } : null, alive, terminal, narrative);
                } catch (error) {
                    if (alive()) this.crashReports.reportRejection('beach-intro/stage')(error);
                }
                await terminal.wait();
                if (!alive()) return;
                if (!awoke) await awaken();
                if (!alive() || !terminal.claimNormal()) return;
                answer = choice;
            }
        } catch (error) {
            if (alive()) this.crashReports.reportRejection('beach-intro/start')(error);
        } finally {
            narrative.retire();
            if (this.narrative === narrative) this.narrative = undefined;
            // A committed skip owns recovery and its Plot route, including retry.
            if (!terminal.skipped && current()) { this.disposeTutorialSkip?.(); this.disposeTutorialSkip = undefined; }
        }
        if (!alive()) return;
        // "Let's go": straight from the beach's black into Tiny Woods. A peer
        // who joined while the plea was open sends the player to the square
        // instead, where the parent asks them to come back alone.
        if (answer === 'go' && solo()) {
            // Lowered when the run settles its haul; still raised on the next
            // plea means a reload lost the floor (`tellRunRestarted`).
            await this.save.setStoryFlag(TUTORIAL_RUN_OPEN_FLAG);
            if (!alive() || !solo()) return;
            this.run.startTutorialRun();
            await this.transitionToLazy(Scenes.Dungeon);
            return;
        }
        await this.transitionTo(Scenes.HubWorld, answer ? { pleaUnanswered: true } : {});
    }

    /**
     * A tutorial run that ended without settling (a reload or a closed tab,
     * owner 2026-12-04: "refreshing mid-tutorial behaves like a skip") comes
     * back to the plea with nothing it found on the floor, and no reward. Say
     * so once, before the plea is asked again: what was not kept, what
     * finishing pays, and that a skip does not pay it (the skip warning's
     * own terms, `story.tutorial.skip.warning`). The flag is lowered first,
     * so the notice is never shown twice.
     */
    private async tellRunRestarted(narrative: StorySaySession): Promise<void> {
        await this.save.setStoryFlag(TUTORIAL_RUN_OPEN_FLAG, false);
        const notice = String(this.trans.instant('story.tutorial.restart.notice', {
            money: TUTORIAL_REWARD.money, rp: TUTORIAL_REWARD.rp,
        }));
        // A skip pressed on the notice retires the narrative under it; the
        // caller's terminal check decides what happens next.
        await narrative.say([notice], { disableClose: true, backdropClass: 'cdk-overlay-transparent-backdrop' }).catch(() => null);
    }

    /**
     * Stage the beach for this visit: the cold open when `awoken` is given
     * (called at its seam to record it), else the pair already standing;
     * then the plea and the way off. Resolves with the plea's answer once
     * the beach has faded out. Throws only when the story is retired, or
     * when the plea itself fails.
     */
    private async stageStory(
        script: StoryScript,
        awoken: (() => Promise<void>) | null,
        alive: () => boolean,
        terminal: TutorialSkipTerminal,
        narrative: StorySaySession,
    ): Promise<PleaChoice> {
        const check = async () => { await terminal.wait(); if (!alive()) throw new Error('Beach story retired'); };
        const guarded = async <T>(work: () => Promise<T>): Promise<T> => { await check(); const result = await work(); await check(); return result; };
        // Held to the painting, and the black past it curtained over the
        // cast: nobody walks on or off across it (`beachFrame`, owner R1).
        const stage = new CutsceneStage(this, this.pokemonLoader, undefined, undefined, beachFrame(BEACH_STAGE));
        this.stage = stage;
        const spawn = stage.spawn.bind(stage);
        stage.spawn = async (...args) => {
            await check(); const actor = await spawn(...args);
            if (!alive()) { if (actor) stage.remove(actor); await check(); }
            if (actor) {
                const walk = actor.walkTo.bind(actor);
                actor.walkTo = async (...points) => { await terminal.wait(); if (alive()) await walk(...points); };
            }
            return actor;
        };
        const director = new CutsceneDirector(this, {
            onExclaim: () => void this.sfx.play('EVT_Emote_Exclaim_Surprised'),
        });
        const ctx: BeachIntroContext & BeachPleaContext = {
            preloadCast: async () => {
                await Promise.all([
                    this.portraits.preloadPortraitsFor([
                        script.cast.hero.dexNo, script.cast.partner.dexNo, tutorialCast().parent.dexNo,
                    ]),
                    stage.ensureLoaded([...beachIntroAnimations(script), ...beachPleaAnimations()]).finally(() => {
                        // A late animation load must not repopulate an
                        // abandoned stage, even if portraits never finish.
                        if (this.stage !== stage || !alive()) stage.destroyAll();
                    }),
                ]);
                await check();
            },
            stage,
            director: { wait: (...args) => guarded(() => director.wait(...args)),
                exclaim: (...args) => guarded(() => director.exclaim(...args)),
                emote: (...args) => guarded(() => director.emote(...args)) },
            script,
            points: BEACH_STAGE,
            offView: (mark, actors = []) => stage.offView(mark, actors),
            speciesName: species => this.storyState.speciesName(species),
            say: lines => guarded(() => narrative.say(lines, { disableClose: true, backdropClass: 'cdk-overlay-transparent-backdrop' })),
            hold: work => guarded(() => narrative.hold(work)),
            playSfx: (key, volume) => { if (alive()) void this.sfx.play(key, { volume }); },
            stopMusic: () => { if (alive()) void this.music.stop(600); },
            playDuskTheme: () => { if (alive()) void this.music.play(STORY_BGM.duskBeach, { fadeInMs: 2000 }); },
            fadeUp: () => guarded(() => this.fadeCover(0, 1800)),
            uncover: () => { if (alive()) this.cover?.setAlpha(0); },
            fadeOut: () => guarded(() => this.fadeCover(1, 900)),
            fadeActor: (actor, ms) =>
                { if (alive()) void this.tweens.add({ targets: [actor.sprite, actor.shadow], alpha: 0, duration: ms }); },
        };
        // The speaker turns to whoever they talk to (`talk-staging.ts`, owner R2).
        const talk = new TalkStaging({
            bodies: () => stage.liveActors().map(actor => stageActorTalkBody(actor)),
            speaker: () => narrative.currentSpeaker(),
            hero: () => ({ who: 'hero', species: script.cast.hero.species }),
        });
        const stopTalk = this.onFrame('update', () => {
            try {
                talk.step();
            } catch (error) {
                // Presentation only: a fault stops the turning, never the scene, and is reported once.
                stopTalk();
                this.crashReports.reportRejection('beach-intro/talk-staging')(error);
            }
        });
        try {
            let pair: BeachPair | null = null;
            if (awoken) {
                try {
                    pair = await playBeachIntro(ctx);
                } catch (error) {
                    // A cold open that broke mid-scene still reaches its
                    // seam: the plea is asked as dialog over the open beach.
                    await check();
                    this.crashReports.reportRejection('beach-intro/stage')(error);
                    stage.destroyAll();
                    ctx.uncover();
                }
                await awoken();
            } else {
                pair = await stageBeachPair(ctx);
            }
            const plea = await playBeachPlea(ctx, pair);
            await leaveBeach(ctx, { pair, parent: plea.parent }, plea.choice);
            return plea.choice;
        } finally {
            stopTalk();
            talk.end();
            stage.destroyAll();
            if (this.stage === stage) this.stage = undefined;
        }
    }

    /** Tween the cover to `alpha`; resolves when it lands (or at once without one). */
    private fadeCover(alpha: number, duration: number): Promise<void> {
        const cover = this.cover;
        if (!cover?.active) return Promise.resolve();
        return new Promise(resolve => {
            this.tweens.add({ targets: cover, alpha, duration, onComplete: () => resolve() });
        });
    }
}
