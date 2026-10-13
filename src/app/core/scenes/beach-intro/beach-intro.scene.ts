import { inject } from '@angular/core';
import Phaser from 'phaser';
import { TranslationService } from '@singularity/ngx-utils';
import { BaseScene } from '../base/base.scene';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { BALANCE } from '../../../shared/config/balance.config';
import { STORY_BGM } from '../../../shared/config/music-registry';
import { AssetService } from '../../services/asset.service';
import { StorySayService } from '../../services/dialog/story-say.service';
import { MusicService } from '../../services/music/music.service';
import { BattleSfxService } from '../../services/battle-sfx/battle-sfx.service';
import { StoryStateService } from '../../services/story/story-state.service';
import { StoryDirectorService } from '../../services/story/story-director.service';
import {
    TownLightingService,
    atGameCivilHour,
} from '../../services/town-lighting/town-lighting.service';
import { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import { PortraitLoaderService } from '../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import { CutsceneStage } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { StoryScript } from '../../../shared/lib/story/story-script';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import type { StoryLine } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { DistrictLighting } from '../district/district-lighting';
import type { LightingClock } from '../district/district-lighting';
import { mountPaintedWater } from '../district/district-painted-water';
import type { PixelBuffer } from '../district/district-water-mask';
import { BEACH_BACKDROP_KEY, BEACH_STAGE, paintPlaceholderBeach } from './beach-stage';
import { beachIntroAnimations, playBeachIntro } from './beach-intro-cutscene';
import { INTRO_BEAT } from './intro-owed';

/** Depths on the one-screen stage. The cast pins its own (40/41). */
const DEPTH = { backdrop: 0, water: 1, cover: 10_000 } as const;

/**
 * Act 1's cold open, on the beach (doc 15 A1-1) — the scene between the
 * personality quiz and the first arrival in the square.
 *
 * A one-screen STAGE, not a map: a backdrop (`BEACH_STAGE`), the town
 * lighting pinned to dusk, the painted-water shimmer on the sea, and the
 * cast. No walker, no HUD, no presence — `world: false` in the scene
 * registry, so no chat pill and no Tab menu either. The script is
 * `playBeachIntro`; this file is the set and the way off it.
 *
 * Reached three ways, all through `introOwed()`: the quiz's first-run exit,
 * the main menu's Play on a save that owes it, and the square on an entry
 * that somehow got there first. It plays the beat the director hands it at
 * its home (`act1.awakening`, `home: district BeachIntroScene`), records it,
 * and hands the player to the square, where the team-name prompt is asked.
 * Entered with nothing owed — a debug path — it goes straight to the square.
 *
 * A scene that throws still records the beat: a cold open that cannot play
 * must not become a loop between the menu and this scene.
 */
export class BeachIntroScene extends BaseScene {
    private readonly assets = inject(AssetService);
    private readonly storySay = inject(StorySayService);
    private readonly music = inject(MusicService);
    private readonly sfx = inject(BattleSfxService);
    private readonly storyState = inject(StoryStateService);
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

        // The cover goes up first, so nothing below is ever seen unlit.
        this.cover = this.add
            .rectangle(-16, -16, width + 32, height + 32, 0x000000)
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

        void this.trackDebugLifecycle(this.play(), false, 'beach intro');
    }

    override onShutdown(): void {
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
        try {
            const { due } = await this.storyDirector.moment({
                kind: 'hub-enter',
                where: Scenes.BeachIntro,
            });
            const owed = due?.delivery === 'home' && due.beat.id === INTRO_BEAT ? due : null;
            // The scene is ABOUT the recorded pair: the hero wakes as the
            // quiz's starter, found by the Partner the quiz paired them with.
            const cast = owed ? await this.storyState.cast() : null;
            if (owed && cast && this.scene.isActive()) {
                try {
                    await this.stageIntro(new StoryScript(this.trans, cast.original));
                } catch (error) {
                    console.error('[Story] beach intro failed', error);
                }
                await this.storyDirector.played(owed);
            }
        } catch (error) {
            console.error('[Story] beach intro could not start', error);
        }
        if (this.scene.isActive()) await this.transitionTo(Scenes.HubWorld, HubWorldScene, {});
    }

    private async stageIntro(script: StoryScript): Promise<void> {
        const stage = new CutsceneStage(this, this.pokemonLoader);
        this.stage = stage;
        const director = new CutsceneDirector(this, {
            onExclaim: () => void this.sfx.play('EVT_Emote_Exclaim_Surprised'),
        });
        try {
            await playBeachIntro({
                preloadCast: async () => {
                    await Promise.all([
                        this.portraits.preloadPortraitsFor([
                            script.cast.hero.dexNo, script.cast.partner.dexNo,
                        ]),
                        stage.ensureLoaded(beachIntroAnimations(script)).finally(() => {
                            // A late animation load must not repopulate an
                            // abandoned stage, even if portraits never finish.
                            if (this.stage !== stage) stage.destroyAll();
                        }),
                    ]);
                },
                stage,
                director,
                script,
                points: BEACH_STAGE,
                say: lines => this.say(lines),
                hold: work => this.storySay.hold(work),
                playSfx: (key, volume) => void this.sfx.play(key, { volume }),
                stopMusic: () => void this.music.stop(600),
                playDuskTheme: () => void this.music.play(STORY_BGM.duskBeach, { fadeInMs: 2000 }),
                fadeUp: () => this.fadeCover(0, 1800),
                uncover: () => this.cover?.setAlpha(0),
                fadeOut: () => this.fadeCover(1, 900),
                fadeActor: (actor, ms) =>
                    void this.tweens.add({ targets: [actor.sprite, actor.shadow], alpha: 0, duration: ms }),
            });
        } finally {
            stage.destroyAll();
            if (this.stage === stage) this.stage = undefined;
        }
    }

    /** Story dialogue — the same box and options every cutscene uses. */
    private say(lines: (string | StoryLine)[]) {
        return this.storySay.say(lines, {
            disableClose: true,
            backdropClass: 'cdk-overlay-transparent-backdrop',
        });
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
