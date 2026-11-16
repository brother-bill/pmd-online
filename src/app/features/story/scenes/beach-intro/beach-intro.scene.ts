import { TutorialSkipControlsService, TutorialSkipTerminal } from '../../services/tutorial-skip-controls.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import type { StorySaySession } from '../../../../core/services/dialog/story-say.service';
import { inject } from '@angular/core';
import Phaser from 'phaser';
import { TranslationService } from '@singularity/ngx-utils';
import { BaseScene } from '../../../../core/scenes/base/base.scene';
import { HubWorldScene } from '../../../town/scenes/hub-world/hub-world.scene';
import { DungeonScene } from '../../../../core/scenes/dungeon/dungeon.scene';
import { PlotScene } from '../../../home/scenes/plot.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { BALANCE } from '../../../../shared/config/balance.config';
import { STORY_BGM } from '../../../../shared/config/music-registry';
import { AssetService } from '../../../../core/services/asset.service';
import { StorySayService } from '../../../../core/services/dialog/story-say.service';
import { MusicService } from '../../../../core/services/music/music.service';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import { StoryStateService } from '../../services/story-state.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { StoryDirectorService } from '../../services/story-director.service';
import {
    TownLightingService,
    atGameCivilHour,
} from '../../../town/services/town-lighting.service';
import { PokemonLoaderService } from '../../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import { PortraitLoaderService } from '../../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { CutsceneDirector } from '../../../../shared/lib/dungeon/cutscene/cutscene-director';
import { CutsceneStage } from '../../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { StoryScript } from '../../lib/story-script';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { DistrictLighting } from '../../../town/scenes/district/district-lighting';
import type { LightingClock } from '../../../town/scenes/district/district-lighting';
import { mountPaintedWater } from '../../../town/scenes/district/district-painted-water';
import type { PixelBuffer } from '../../../town/scenes/district/district-water-mask';
import { BEACH_BACKDROP_KEY, BEACH_STAGE, beachCoverRect, paintPlaceholderBeach } from './beach-stage';
import { offViewPoint } from '../../../../shared/lib/dungeon/cutscene/off-view';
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
import { tutorialCast } from '../../config/tutorial.config';

/** Depths on the one-screen stage. The cast pins its own (40/41). */
const DEPTH = { backdrop: 0, water: 1, cover: 10_000 } as const;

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

    /** The black the scene opens and closes on (alpha 0 between). */
    private cover?: Phaser.GameObjects.Rectangle;
    private stage?: CutsceneStage;
    /** The placeholder's pixels, kept for the shimmer's mask. */
    private pixels?: PixelBuffer;

    constructor() {
        super(Scenes.BeachIntro);
    }

    override onPreload(): void {
        const backdrop = BEACH_STAGE.backdrop;
        if (backdrop.kind === 'painting' && !this.textures.exists(BEACH_BACKDROP_KEY)) {
            this.load.image(BEACH_BACKDROP_KEY, this.assets.getAssetUrl(backdrop.url));
        }
    }

    override onCreate(): void {
        const { width, height, zoom } = BEACH_STAGE;
        const camera = this.cameras.main;
        camera.setBackgroundColor('#000000');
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

        this.ensureBackdrop();
        const backdrop = this.add
            .image(0, 0, BEACH_BACKDROP_KEY)
            .setOrigin(0)
            .setDepth(DEPTH.backdrop);

        // Created before the cast spawns: staged actors register with the
        // scene's lighting as their sprites are made (`registerOutdoorPokemon`).
        const lighting = DistrictLighting.create(this, { lighting: {} }, this.duskClock());
        lighting?.register({ sprite: backdrop, kind: 'surface' });
        // Once the scene is RUNNING: `mountPaintedWater` gives up on a scene
        // that is not active, and with the placeholder's pixels already in
        // hand nothing in it awaits — so called from here, mid-create, it
        // would find the scene still CREATING and mount nothing.
        this.events.once(Phaser.Scenes.Events.CREATE, () => void this.mountSea(lighting));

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
        this.previewOnly = (data as { preview?: unknown } | undefined)?.preview === true;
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
        void this.transitionTo(Scenes.HubWorld, HubWorldScene, {});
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

    /** Paint the placeholder into the texture manager, once per game. */
    private ensureBackdrop(): void {
        if (BEACH_STAGE.backdrop.kind !== 'placeholder') return;
        const { width, height } = BEACH_STAGE;
        this.pixels ??= paintPlaceholderBeach(width, height);
        if (this.textures.exists(BEACH_BACKDROP_KEY)) return;
        const canvas = this.textures.createCanvas(BEACH_BACKDROP_KEY, width, height);
        if (!canvas) return;
        const context = canvas.getContext();
        const image = context.createImageData(width, height);
        image.data.set(this.pixels.data);
        context.putImageData(image, 0, 0);
        canvas.refresh();
    }

    /** The glints on the sea, breathing (`mountPaintedWater`). Not awaited. */
    private async mountSea(lighting: DistrictLighting | undefined): Promise<void> {
        const backdrop = BEACH_STAGE.backdrop;
        const water = await mountPaintedWater(
            this,
            this.assets,
            'beach-intro',
            {
                textureKey: BEACH_BACKDROP_KEY,
                imageUrl: backdrop.kind === 'painting' ? backdrop.url : '',
                mask: BEACH_STAGE.water.mask,
                surface: BEACH_STAGE.water.surface,
                above: [],
            },
            {
                fps: BALANCE.districtWaterShimmerFps,
                reducedMotion: prefersReducedMotion(),
                depth: DEPTH.water,
                pixels: backdrop.kind === 'placeholder' ? this.pixels : undefined,
            },
        );
        if (!water) return;
        if (!this.scene.isActive()) {
            water.destroy();
            return;
        }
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
                        const target = await this.addInjectableSceneIfNotExists(Scenes.Plot, PlotScene);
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
            this.run.startTutorialRun();
            await this.transitionTo(Scenes.Dungeon, DungeonScene);
            return;
        }
        await this.transitionTo(Scenes.HubWorld, HubWorldScene, answer ? { pleaUnanswered: true } : {});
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
        const stage = new CutsceneStage(this, this.pokemonLoader);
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
            offView: (mark, actors = []) => offViewPoint(
                this.cameras.main.worldView,
                mark,
                actors.map(actor => actor?.sprite.displayWidth ?? 0),
            ),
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
