import Phaser, { Scene } from 'phaser';
import { inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { filter } from 'rxjs/operators';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { Scenes } from '../../../shared/enums/scenes';
import { queueUiSfx } from '../../../shared/config/ui-sfx.config';
import type { IntroScene, MainMenuScene, TitleScene } from '../index';
import { AssetService } from '../../services/asset.service';
import { AudioGraphService } from '../../services/audio-graph/audio-graph.service';
import { MusicService } from '../../services/music/music.service';
import { TitleVideoService } from '../../services/title-video/title-video.service';
import { UiOverlayAssetLoaderService } from '../../services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { InputDeviceService } from '../../services/input/input-device.service';
import { INTRO_BGM, MENU_BGM, TITLE_BGM } from '../../../shared/config/music-registry';
import {
    MENU_BACKGROUND_KEY,
    TITLE_SCREEN_POSTER_KEY,
    capturePaintingPath,
    pickMenuBackground,
    shouldSkipIntroForNetwork,
    titleScreenPosterPath,
} from '../../../shared/config/title-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    AudioUnlockGate,
    BootSequence,
    bootDestination,
    settleWithin,
    shouldShowTitle,
} from '../../boot/boot-sequence';
import type { BootProgress, BootStep } from '../../boot/boot-sequence';
import { addWorldText } from '../../../shared/lib/canvas-text/canvas-text';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';

/** Design-space layout — the game renders 1920×1080 and FITs it to the page. */
const CENTER_X = 960;
const TITLE_Y = 400;
const BAR_Y = 600;
const BAR_W = 720;
const BAR_H = 28;
const STATUS_Y = 660;
const GATE_Y = 800;

/**
 * The loading screen, and the gate that lets the rest of the front door make
 * a sound (doc 40 §1–§2).
 *
 * It used to be a 468px white outline drawn at (512, 384) — the upper-left
 * quadrant of a 1920×1080 design space, which is where it lands if you take
 * Phaser's 1024×768 template at its word — and the only thing it waited for
 * was the UI blips. Everything the first two screens actually need (the
 * font, the translations, the three front-door tracks, the menu painting,
 * and the intro film itself) loaded afterwards, in front of the player.
 *
 * So this scene now waits for those, says which one it is waiting for, and
 * then does the thing that cannot be done anywhere else: **it asks the
 * browser for permission to make noise while it still has a screen to put
 * the question on.** Chrome refuses `play()` with sound until the page has
 * been gestured at, and the refusal is a `NotAllowedError` — not an error
 * state, just Tuesday for a first-time visitor. `AudioUnlockGate` classifies
 * it, the loading screen grows a blinking "press anything", and the intro
 * starts from that keypress. That same gesture is what retires the silent
 * menu theme for the rest of the session.
 *
 * `?title=0` skips both new screens and goes straight to the menu, which is
 * what every e2e spec and probe passes (doc 40 §6).
 */
export class PreloaderScene extends Scene {
    private readonly assetService = inject(AssetService);
    private readonly music = inject(MusicService);
    private readonly audioGraph = inject(AudioGraphService);
    private readonly trans = inject(TranslationService);
    private readonly overlayAssets = inject(UiOverlayAssetLoaderService);
    private readonly video = inject(TitleVideoService);
    private readonly inputDevice = inject(InputDeviceService);

    private bar?: Phaser.GameObjects.Rectangle;
    private status?: Phaser.GameObjects.Text;
    private gatePrompt?: Phaser.GameObjects.Text;
    /** Set once the gate is waiting on a gesture; polled for a pad press. */
    private awaitingGesture: (() => void) | null = null;
    /** Resolver for the Phaser-loader step, also fired from `create()`. */
    private loaderDone: (() => void) | null = null;
    private padWasDown = false;
    private readonly showTitle = shouldShowTitle(
        typeof window === 'undefined' ? '' : window.location.search,
    );

    constructor(
        private intro: IntroScene,
        private title: TitleScene,
        private mainMenu: MainMenuScene,
    ) {
        super(Scenes.Preloader);
    }

    init() {
        this.scene.add(Scenes.Intro, this.intro);
        this.scene.add(Scenes.Title, this.title);
        this.scene.add(Scenes.MainMenu, this.mainMenu);

        this.buildLoadingScreen();

        // Started HERE, not in create(): the first step is the Phaser loader
        // itself, and its listeners have to be attached before `preload()`
        // queues anything or the bar misses the whole download.
        const sequence = new BootSequence(this.steps(), state => this.render(state));
        void sequence.run().then(() => {
            if (sequence.failed.length) {
                console.info(`[Boot] continued without: ${sequence.failed.join(', ')}`);
            }
            void this.openTheDoor();
        });
    }

    preload() {
        // Every UI blip, once, into the game-global audio cache — a key
        // loaded per-scene is only audible in that scene (see queueUiSfx).
        queueUiSfx(this.load, path => this.assetService.getAssetUrl(path));
        // The main-menu painting, picked here rather than in MainMenuScene:
        // the menu's first paint used to be a cold CDN fetch, and the title
        // screen's own image was loaded too late as well.
        const menuPainting = capturePaintingPath('menu') ?? pickMenuBackground();
        this.load.image(MENU_BACKGROUND_KEY, this.assetService.getAssetUrl(menuPainting));
        // The title screen's poster: the first frame of its looping video,
        // drawn at once while the video streams in over it (TitleScene).
        this.load.image(TITLE_SCREEN_POSTER_KEY, this.assetService.getAssetUrl(titleScreenPosterPath()));
    }

    create() {
        // Belt and braces for the loader step: Phaser skips `loader.start()`
        // entirely when nothing was queued, so COMPLETE would never fire and
        // the whole sequence would sit on step one forever. Reaching create()
        // means the loader is done either way.
        this.loaderDone?.();
        this.loaderDone = null;
    }

    override update(): void {
        if (!this.awaitingGesture) return;
        const pad = activeGamepad();
        // Any button at all: the prompt says START, but a player reaching for
        // a pad they have just plugged in should not have to find the right
        // one to get past a screen that is only asking for proof of life.
        const down =
            (pad?.buttons.some(button => button.pressed) ?? false) ||
            padButtonPressed(pad, LibGamepadButton.START);
        if (down && !this.padWasDown) this.awaitingGesture();
        this.padWasDown = down;
    }

    // ── the loading screen ──────────────────────────────────────────────

    private buildLoadingScreen(): void {
        this.cameras.main.setBackgroundColor('#0b0d1c');

        addWorldText(this, 1, CENTER_X, TITLE_Y, String(this.trans.instant('title.game')), 80, {
            color: '#ffe9a8',
            align: 'center',
            stroke: '#1d1f3e',
            strokeThickness: 6,
        }).setOrigin(0.5);

        this.add.rectangle(CENTER_X, BAR_Y, BAR_W, BAR_H).setStrokeStyle(2, 0xffe9a8);
        this.bar = this.add
            .rectangle(CENTER_X - BAR_W / 2 + 4, BAR_Y, 0, BAR_H - 8, 0xffe9a8)
            .setOrigin(0, 0.5);

        this.status = addWorldText(
            this,
            1,
            CENTER_X,
            STATUS_Y,
            String(this.trans.instant('title.boot.assets')),
            32,
            { color: '#d8d8e4', align: 'center' },
        ).setOrigin(0.5);
    }

    private render(state: BootProgress): void {
        this.bar?.setSize(Math.max(1, (BAR_W - 8) * state.progress), BAR_H - 8);
        if (state.key && this.status) {
            const label = String(this.trans.instant(state.key));
            if (this.status.text !== label) this.status.setText(label);
        }
    }

    // ── what the first two screens actually need ────────────────────────

    private steps(): BootStep[] {
        const cap = BALANCE.titleSequence.assetReadyCapMs;
        const steps: BootStep[] = [
            {
                key: 'title.boot.assets',
                run: report => this.awaitPhaserLoader(report),
            },
            {
                key: 'title.boot.text',
                run: () => settleWithin(this.awaitTranslations(), cap, undefined),
            },
            {
                key: 'title.boot.font',
                run: () =>
                    settleWithin(
                        firstValueFrom(this.overlayAssets.fontLoaded$.pipe(filter(Boolean))).then(
                            () => undefined,
                        ),
                        cap,
                        undefined,
                    ),
            },
            {
                key: 'title.boot.music',
                run: () =>
                    settleWithin(
                        Promise.all(this.music.preload([INTRO_BGM, TITLE_BGM, MENU_BGM])).then(
                            () => undefined,
                        ),
                        BALANCE.titleSequence.bgmReadyCapMs,
                        undefined,
                    ),
            },
        ];
        // Under the bypass there is no film to wait for, and a capped wait on
        // every e2e spec's first navigation is not a trade worth making. A
        // data-saver or 2G link skips the film too: its wait would buy a
        // stuttering film or none (shouldSkipIntroForNetwork).
        if (this.showTitle && !shouldSkipIntroForNetwork()) {
            steps.push({
                key: 'title.boot.video',
                run: () =>
                    settleWithin(
                        this.video
                            .prepare({ video: String(this.trans.instant('title.intro.aria')) })
                            .then(() => undefined),
                        BALANCE.titleSequence.videoReadyCapMs,
                        undefined,
                    ),
            });
        }
        return steps;
    }

    /** The scene's own `preload()` queue — the bar's first slice. */
    private awaitPhaserLoader(report: (fraction: number) => void): Promise<void> {
        return new Promise<void>(resolve => {
            this.loaderDone = resolve;
            this.load.on(Phaser.Loader.Events.PROGRESS, report);
            this.load.once(Phaser.Loader.Events.COMPLETE, () => {
                this.loaderDone = null;
                resolve();
            });
        });
    }

    /**
     * ngx-utils' `provideAppInitializer` already blocks bootstrap on the
     * default language file, so this is normally instant — it is here so the
     * bar cannot lie, and so a pack that somehow went missing shows up as a
     * capped wait rather than as a screen full of raw keys.
     *
     * Deliberately NOT `TranslationService.loaded$`: that subject flips
     * synchronously inside `init()`, before the fetch, so it answers "did
     * anyone call init" and not "are the strings here".
     */
    private awaitTranslations(): Promise<void> {
        const probe = 'title.game';
        const poll = (attemptsLeft: number): Promise<void> => {
            if (String(this.trans.instant(probe)) !== probe) return Promise.resolve();
            if (attemptsLeft <= 0) return Promise.resolve();
            return new Promise<void>(resolve => setTimeout(resolve, 50)).then(() =>
                poll(attemptsLeft - 1),
            );
        };
        return poll(40);
    }

    // ── the gate ────────────────────────────────────────────────────────

    /**
     * Loading is done. Try to make a sound; if the browser says no, ask the
     * player for the gesture that makes it say yes.
     */
    private async openTheDoor(): Promise<void> {
        if (!this.showTitle) {
            this.scene.start(Scenes.MainMenu);
            return;
        }

        // Permission has two halves and this gate owns both: the browser
        // letting an element `play()`, and the WebAudio graph every level
        // in the app is written to being `running` rather than `suspended`
        // (AudioGraphService — an element routed into a suspended context
        // plays into nothing). A reload by a player who has already clicked
        // may have the activation for it; if not, the retries below do.
        await this.audioGraph.unlock();

        if (this.video.isReady()) {
            const state = await new AudioUnlockGate(() => this.video.play()).attemptPlayback();
            if (state === 'playing') return this.enter(true);
            if (state === 'blocked') {
                return this.askForGesture(async () => {
                    // Called straight from the DOM event so the browser's
                    // transient activation still covers it — which is also
                    // why `unlock()` is fired and NOT awaited: an await here
                    // would put `play()` outside the gesture that pays for it.
                    void this.audioGraph.unlock();
                    await this.video.play().catch(() => undefined);
                    this.enter(true);
                });
            }
            // 'failed' — a broken or absent file. A gesture cannot fix that,
            // so fall through to the title screen's own music.
            console.info('[Boot] intro video unplayable — going straight to the title');
        }

        // No film: the next audible thing is the title loop, so that is what
        // the gate asks permission for. Skipping the gate here would leave a
        // silent title screen whose music only starts on the keypress that
        // LEAVES it — which is exactly the bug this ticket is retiring.
        const startTitleMusic = async () => {
            const result = await this.music.play(TITLE_BGM, {
                loop: true,
                fadeInMs: BALANCE.titleSequence.fadeMs,
                // This gate owns the retry; two of them on one keypress is
                // two overlapping plays of the same file.
                parkOnBlock: false,
            });
            if (result === 'blocked') {
                throw Object.assign(new Error(TITLE_BGM), { name: 'NotAllowedError' });
            }
        };

        const state = await new AudioUnlockGate(startTitleMusic).attemptPlayback();
        if (state === 'blocked') {
            return this.askForGesture(async () => {
                void this.audioGraph.unlock(); // fired, not awaited — see above
                await startTitleMusic().catch(() => undefined);
                this.enter(false);
            });
        }
        this.enter(false);
    }

    /**
     * The blinking "press anything". Keyboard, pointer and pad all count —
     * the wording follows whichever device the player last actually used,
     * because "Press START" on a phone is a dead end.
     */
    private askForGesture(onGesture: () => void): void {
        this.status?.setText(String(this.trans.instant('title.boot.ready')));
        this.gatePrompt = addWorldText(this, 1, CENTER_X, GATE_Y, this.gateText(), 48, {
            color: '#ffffff',
            align: 'center',
        }).setOrigin(0.5);

        if (!prefersReducedMotion()) {
            this.tweens.add({
                targets: this.gatePrompt,
                alpha: { from: 1, to: BALANCE.titleSequence.blinkMinAlpha },
                duration: BALANCE.titleSequence.blinkMs / 2,
                yoyo: true,
                repeat: -1,
                ease: 'Sine.easeInOut',
            });
        }

        const fire = () => {
            if (!this.awaitingGesture) return;
            this.awaitingGesture = null;
            this.input.keyboard?.removeAllListeners('keydown');
            this.input.off('pointerdown');
            this.gatePrompt?.destroy();
            this.gatePrompt = undefined;
            onGesture();
        };
        this.awaitingGesture = fire;
        this.input.keyboard?.on('keydown', fire);
        this.input.on('pointerdown', fire);
        // A pad is polled in update() — Phaser's gamepad plugin never sees
        // one on this boot path (see gamepad-poll.ts).
    }

    private gateText(): string {
        return this.inputDevice.choose(
            String(this.trans.instant('title.gate.keyboard')),
            String(this.trans.instant('title.gate.gamepad')),
            String(this.trans.instant('title.gate.touch')),
        );
    }

    private enter(videoPlaying: boolean): void {
        const destination = bootDestination({ showTitle: this.showTitle, videoPlaying });
        const key =
            destination === 'intro'
                ? Scenes.Intro
                : destination === 'title'
                  ? Scenes.Title
                  : Scenes.MainMenu;
        // With no film the title follows the loading screen, which is black:
        // it opens from black. After the film it opens from the film's white
        // (IntroScene passes that itself).
        this.scene.start(key, key === Scenes.Title ? { fadeFrom: 'black' } : undefined);
    }
}
