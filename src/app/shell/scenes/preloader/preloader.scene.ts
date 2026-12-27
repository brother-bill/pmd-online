import Phaser, { Scene } from 'phaser';
import { inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { filter } from 'rxjs/operators';
import { TranslationService } from '@singularity/ngx-utils';
import { ConnectionHealthService, LibGamepadButton } from '@singularity/ngx-ui';
import { Scenes } from '../../../shared/enums/scenes';
import { queueUiSfx } from '../../../shared/config/ui-sfx.config';
import { AssetService } from '../../../core/services/asset.service';
import { AudioGraphService } from '../../../core/services/audio-graph/audio-graph.service';
import { MusicService } from '../../../core/services/music/music.service';
import { TitleVideoService } from '../../../core/services/title-video/title-video.service';
import { UiOverlayAssetLoaderService } from '../../../core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { MENU_BGM, TITLE_BGM } from '../../../shared/config/music-registry';
import {
    BOOT_BACKGROUND,
    BOOT_GLOW_KEY,
    BOOT_GLOW_RADIUS,
    BOOT_GLOW_STOPS,
    BOOT_WORDMARK_INLINE_KEY,
    BOOT_WORDMARK_KEY,
    BOOT_WORDMARK_WIDTH,
    BOOT_WORDMARK_Y,
    MENU_BACKGROUND_KEY,
    TITLE_SCREEN_POSTER_KEY,
    pickMenuBackground,
    shouldSkipIntroForNetwork,
    titleScreenPosterPath,
} from '../../../shared/config/title-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { MENU_BORDER_KEY, MENU_BORDER_SLICE } from '../../../shared/config/menu-border.config';
import { PMD_GOLD } from '../../../shared/config/ui-colours.config';
import { retireBootSplash } from '../../../core/boot/boot-splash';
import { rememberFrontDoorSource } from '../../../core/boot/front-door-textures';
import {
    playWithGestureGate,
    BootSequence,
    bootDestination,
    settleWithin,
    shouldShowTitle,
} from '../../../core/boot/boot-sequence';
import type { BootProgress, BootStep } from '../../../core/boot/boot-sequence';
import { addWorldText, WORLD_TEXT_RESIZED } from '../../../shared/lib/canvas-text/canvas-text';
import { addReadableWorldText } from '../../../shared/lib/canvas-text/screen-text-size';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { isCanvasRenderer } from '../../../shared/lib/rendering/canvas-renderer';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { claimCanvasTouches } from '../../../shared/lib/input/virtual-pad';
import { BootWatchService } from '../../../core/services/boot-watch/boot-watch.service';
import { addFrontDoorPrompt, frontDoorPromptText, gateLayout, pulseFrontDoorPrompt } from '../title/front-door-prompt';
import { capQueuedFileTimeouts, isMissingFile, retryBootFiles } from '../../../core/boot/boot-file-retry';
import type { BootFileLoader } from '../../../core/boot/boot-file-retry';
import { warmPmdDex } from '../../../shared/lib/pokemon-data/pmd-generations';
import { SceneCatalog } from '../../../core/scenes/scene-catalog';
import { warmWorldScenes } from '../../game-scenes';

/**
 * Design-space layout — the game renders 1920×1080 and FITs it to the page.
 * x is the camera's centre (a touch landscape game is wider than 1920). The
 * wordmark's own numbers are shared with the pre-boot splash
 * (`BOOT_WORDMARK_*`, title-registry.ts).
 */
const BAR_Y = 744;
const BAR_W = 720;
/** Outer height, frame included. */
const BAR_H = 56;
/**
 * Design px per frame source px. A whole number, so the pixel-art ring is
 * never resampled: 2 draws its 8 px corners at 16, about the 14 the DOM
 * menus give the same file.
 */
const FRAME_SCALE = 2;
/** The ring's opaque width in source px; the dark panel tucks under half of it. */
const FRAME_RING = 7;
/** Space between the ring and the fill, design px. */
const FILL_PAD = 4;
const STATUS_Y = 812;
const GATE_Y = 900;
/** The gate's line, world px; a phone raises it to `promptMinCssPx` on screen. */
const GATE_TEXT_PX = 48;
/** The least space between the status line and the gate's, once both have grown. */
const GATE_GAP = 12;

/** The menus' panel fill (menu-overlay's rgba(36, 36, 36, 0.9)). */
const PANEL_FILL = 0x242424;
const PANEL_ALPHA = 0.9;
/** The wordmark's cream, as the fill's top light. */
const FILL_LIGHT = 0xfff4dc;
/** One slow breath of the glow; held still under reduced motion. */
const GLOW_BREATH_MS = 2400;
const GLOW_BREATH_MIN_ALPHA = 0.7;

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
    private readonly bootWatch = inject(BootWatchService);
    private readonly connectionHealth = inject(ConnectionHealthService);
    private readonly sceneCatalog = inject(SceneCatalog);

    private bar?: Phaser.GameObjects.Rectangle;
    private barLight?: Phaser.GameObjects.Rectangle;
    private barMaxW = 0;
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
        // The three front-door scenes, built by the game host; this one only registers them.
        private intro: Phaser.Scene,
        private title: Phaser.Scene,
        private mainMenu: Phaser.Scene,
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
        // Every step is bounded twice: by its own cap, and by the watchdog's
        // backstop (`stepLimitMs`) for one that has none. The watchdog hears
        // each state, so a slow boot says so with its step and progress.
        const sequence = new BootSequence(
            this.steps(),
            state => {
                this.render(state);
                this.bootWatch.report(state);
            },
            BALANCE.bootWatch.stepLimitMs,
        );
        void sequence.run().then(() => {
            this.bootWatch.finish();
            if (sequence.failed.length) {
                console.info(`[Boot] continued without: ${sequence.failed.join(', ')}`);
            }
            void this.openTheDoor();
        });
    }

    preload() {
        // Everything queued here, and the boot steps' songs and films, is on
        // scripts/validate-boot-assets.ts's list: a new load goes there too.
        //
        // A boot file that hangs is abandoned at `fileTimeoutMs` and retried
        // with backoff (`awaitPhaserLoader`), never retried at once by
        // Phaser: an edge that is failing needs the pause.
        this.load.maxRetries = 0;
        // Every UI blip, once, into the game-global audio cache — a key
        // loaded per-scene is only audible in that scene (see queueUiSfx).
        queueUiSfx(this.load, path => this.assetService.getAssetUrl(path));
        // The main-menu painting, picked here rather than in MainMenuScene:
        // the menu's first paint used to be a cold CDN fetch, and the title
        // screen's own image was loaded too late as well.
        const menuPainting = pickMenuBackground();
        this.load.image(MENU_BACKGROUND_KEY, this.assetService.getAssetUrl(menuPainting));
        // Released once the game is entered (front-door-textures.ts); a
        // return to the menu reloads THIS painting, not a new pick.
        rememberFrontDoorSource(this.textures, MENU_BACKGROUND_KEY, menuPainting);
        // The title screen's poster: the first frame of its looping video,
        // drawn at once while the video streams in over it (TitleScene).
        this.load.image(TITLE_SCREEN_POSTER_KEY, this.assetService.getAssetUrl(titleScreenPosterPath()));
        capQueuedFileTimeouts(this.load.list, BALANCE.bootWatch.fileTimeoutMs);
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

    /**
     * The loading screen (doc 40 §1.1): the film's wordmark on the night
     * blue, a soft light behind it, and the bar in the menus' own frame.
     * Its first frame is the pre-boot splash's picture, which is why the
     * splash is retired from here, once that frame has been drawn.
     */
    private buildLoadingScreen(): void {
        const cx = this.cameras.main.centerX;
        this.cameras.main.setBackgroundColor(BOOT_BACKGROUND);

        this.drawGlow(cx);
        this.drawWordmark(cx);
        this.drawBar(cx);

        // Pokémon-MD, the menus' face. The font may still be on its way at
        // this point (the "Setting the type" step waits for it), and a
        // canvas rasterises with whatever face it has, so the line is
        // re-rasterised once the font is in. Spanish and Japanese lines use
        // glyphs the face lacks, which come from the fallback face as they
        // do in every dialog.
        this.status = addReadableWorldText(
            this,
            1,
            cx,
            STATUS_Y,
            String(this.trans.instant('title.boot.assets')),
            32,
            { color: '#d8d8e4', align: 'center' },
        ).setOrigin(0.5);
        void firstValueFrom(this.overlayAssets.fontLoaded$.pipe(filter(Boolean))).then(() => {
            if (this.status?.active) this.status.updateText();
        });

        this.events.once(Phaser.Scenes.Events.RENDER, () =>
            retireBootSplash(document, { reducedMotion: prefersReducedMotion() }),
        );
    }

    private drawGlow(cx: number): void {
        if (!this.textures.exists(BOOT_GLOW_KEY)) {
            const size = BOOT_GLOW_RADIUS * 2;
            const texture = this.textures.createCanvas(BOOT_GLOW_KEY, size, size);
            const ctx = texture?.getContext();
            if (!texture || !ctx) return;
            const gradient = ctx.createRadialGradient(
                BOOT_GLOW_RADIUS,
                BOOT_GLOW_RADIUS,
                0,
                BOOT_GLOW_RADIUS,
                BOOT_GLOW_RADIUS,
                BOOT_GLOW_RADIUS,
            );
            for (const [at, colour] of BOOT_GLOW_STOPS) gradient.addColorStop(at, colour);
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, size, size);
            texture.refresh();
            texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
        }
        const glow = this.add.image(cx, BOOT_WORDMARK_Y, BOOT_GLOW_KEY);
        if (prefersReducedMotion()) return;
        this.tweens.add({
            targets: glow,
            alpha: { from: 1, to: GLOW_BREATH_MIN_ALPHA },
            duration: GLOW_BREATH_MS / 2,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
        });
    }

    /**
     * The CDN copy when BootScene got it (sharp at any density), else the
     * splash's inline copy, else the name in type — never nothing.
     */
    private drawWordmark(cx: number): void {
        const key = [BOOT_WORDMARK_KEY, BOOT_WORDMARK_INLINE_KEY].find(k => this.textures.exists(k));
        if (!key) {
            addWorldText(this, 1, cx, BOOT_WORDMARK_Y, String(this.trans.instant('title.game')), 80, {
                color: '#fff4dc',
                align: 'center',
                stroke: '#2a1a33',
                strokeThickness: 6,
            }).setOrigin(0.5);
            return;
        }
        // Painted art, not pixel art: the game's nearest-neighbour default
        // would stair-step its curves at any scale but 1.
        this.textures.get(key).setFilter(Phaser.Textures.FilterMode.LINEAR);
        const mark = this.add.image(cx, BOOT_WORDMARK_Y, key);
        mark.setScale(BOOT_WORDMARK_WIDTH / mark.width);
    }

    /**
     * A menu panel: the dark fill tucked under the ring, the ring nine-sliced
     * over it, and the gold fill inside. Without the frame texture (a CDN
     * miss, or the Canvas renderer, where NineSlice draws nothing) it is the
     * panel with a gold rule round it.
     */
    private drawBar(cx: number): void {
        const tuck = (FRAME_RING / 2) * FRAME_SCALE;
        this.add.rectangle(cx, BAR_Y, BAR_W - tuck * 2, BAR_H - tuck * 2, PANEL_FILL, PANEL_ALPHA);
        // NineSlice renders nothing on the Canvas renderer: the gold rule there.
        if (this.textures.exists(MENU_BORDER_KEY) && !isCanvasRenderer(this)) {
            const corner = MENU_BORDER_SLICE * FRAME_SCALE;
            this.add.nineslice(cx, BAR_Y, MENU_BORDER_KEY, undefined, BAR_W, BAR_H, corner, corner, corner, corner);
        } else {
            this.add.rectangle(cx, BAR_Y, BAR_W, BAR_H).setStrokeStyle(2, goldHex());
        }
        const inset = FRAME_RING * FRAME_SCALE + FILL_PAD;
        const left = cx - BAR_W / 2 + inset;
        const height = BAR_H - inset * 2;
        this.bar = this.add.rectangle(left, BAR_Y, 0, height, goldHex()).setOrigin(0, 0.5);
        this.barLight = this.add
            .rectangle(left, BAR_Y - height / 2, 0, Math.round(height / 3), FILL_LIGHT, 0.75)
            .setOrigin(0, 0);
        this.barMaxW = BAR_W - inset * 2;
    }

    private render(state: BootProgress): void {
        const width = Math.max(1, Math.round(this.barMaxW * state.progress));
        if (this.bar) this.bar.width = width;
        if (this.barLight) this.barLight.width = width;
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
                // Not INTRO_BGM: the film carries the intro song in its own
                // audio track, and nothing ever plays that file. Warming it
                // cost every first visit a download it never heard and held
                // the loading bar on its canplaythrough
                // (docs/launch-readiness.md).
                run: () =>
                    settleWithin(
                        Promise.all(this.music.preload([TITLE_BGM, MENU_BGM])).then(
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

    /**
     * The scene's own `preload()` queue — the bar's first slice — and then
     * whatever of it failed, again, after `retryDelaysMs` (a Try again skips
     * the wait). What still fails after the last retry is left out, as it
     * always was: each of these files has a fallback.
     */
    private async awaitPhaserLoader(report: (fraction: number) => void): Promise<void> {
        const loader = this.load;
        const failed: { type: string; key: string; url: string }[] = [];
        const notThere: string[] = [];
        let roundStartedAt = Date.now();
        const onError = (file: Phaser.Loader.File) => {
            // A 404 is an answer, not a slow link: no round would change it.
            if (isMissingFile(file.xhrLoader?.status)) {
                notThere.push(file.key);
                return;
            }
            failed.push({ type: file.type, key: file.key, url: String(file.url) });
            // No answer at all: the notice names the server it was asked of.
            this.bootWatch.noteFailedRequest(String(file.url));
            // Only a timeout says anything certain about the link: a quick
            // failure may be a 404, and a missing file is not a slow network.
            const waited = Date.now() - roundStartedAt;
            if (waited >= BALANCE.bootWatch.fileTimeoutMs * 0.9) this.connectionHealth.record('timeout', waited);
        };
        loader.on(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
        loader.on(Phaser.Loader.Events.PROGRESS, report);
        await new Promise<void>(resolve => {
            this.loaderDone = resolve;
            loader.once(Phaser.Loader.Events.COMPLETE, () => {
                this.loaderDone = null;
                resolve();
            });
        });
        const files: BootFileLoader = {
            requeue: file => {
                if (file.type === 'audio') loader.audio(file.key, file.url);
                else if (file.type === 'image') loader.image(file.key, file.url);
            },
            run: () =>
                new Promise<void>(resolve => {
                    roundStartedAt = Date.now();
                    loader.once(Phaser.Loader.Events.COMPLETE, () => resolve());
                    capQueuedFileTimeouts(loader.list, BALANCE.bootWatch.fileTimeoutMs);
                    loader.start();
                }),
        };
        const missing = await retryBootFiles(failed, files, BALANCE.bootWatch.retryDelaysMs, retry =>
            this.bootWatch.setRetry(retry),
        );
        loader.off(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
        loader.off(Phaser.Loader.Events.PROGRESS, report);
        // Every file that failed came in on a later round: nothing to name.
        if (!missing.length) this.bootWatch.noteRecovered();
        if (missing.length) console.info(`[Boot] gave up on ${missing.map(file => file.key).join(', ')}`);
        if (notThere.length) console.info(`[Boot] not on the CDN: ${notThere.join(', ')}`);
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
        // The Pokémon dex is a chunk of its own, off the boot path (PMD-04):
        // fetched from here, while the title is up, and awaited by the main
        // menu before anything it opens can read it.
        warmPmdDex();
        // The same for the scenes Play leads to (the square, the camp, the
        // quiz, the beach): one chunk, off the boot path (`world-scenes.ts`).
        warmWorldScenes(this.sceneCatalog);
        if (!this.showTitle) {
            this.scene.start(Scenes.MainMenu);
            return;
        }

        // Loaded in a background tab: the film and the title song wait for the
        // player, or the gate's limit would run out on a page nobody sees.
        await this.audioGraph.released();

        if (this.video.isReady()) {
            const state = await this.playOrAsk(() => this.video.play());
            if (state === 'playing') return this.enter(true);
            // 'failed' — a broken or absent file, or a play() that never
            // started (`playStartCapMs`). A gesture cannot fix either, so fall
            // through to the title screen's own music. The film comes down
            // first: a stalled play() that started late would otherwise sing
            // the intro song over the title from a layer nobody can see.
            this.video.teardown();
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

        await this.playOrAsk(startTitleMusic);
        this.enter(false);
    }

    private async playOrAsk(attempt: () => Promise<unknown>): Promise<'playing' | 'failed'> {
        const state = await playWithGestureGate({
            unlock: () => this.audioGraph.unlock(),
            attempt,
            showPrompt: retry => this.askForGesture(retry),
            // A stalled stream must not hold the loading screen: past this
            // the gate goes on without the sound (iPhone audit F6). A late
            // title loop is harmless, the title scene asks for it anyway.
            limitMs: BALANCE.titleSequence.playStartCapMs,
        });
        this.clearGesturePrompt();
        return state;
    }

    private clearGesturePrompt(): void {
        this.awaitingGesture = null;
        this.input.keyboard?.removeAllListeners('keydown');
        this.input.off('pointerdown');
        this.gatePrompt?.destroy();
        this.gatePrompt = undefined;
    }

    /**
     * The pulsing "press anything" (`front-door-prompt.ts`). Keyboard, pointer and pad all count —
     * the wording follows whichever device the player last actually used,
     * because "Press START" on a phone is a dead end.
     */
    private askForGesture(onGesture: () => void): void {
        // The handlers go up at once (an early tap still counts), but the
        // words wait a moment: where autoplay is allowed (desktop) playback
        // starts within a frame or two and the prompt is cleared before it
        // would ever have been seen, instead of flashing "press anything".
        const prompt = addFrontDoorPrompt(this, this.cameras.main.centerX, GATE_Y, this.gateText(), GATE_TEXT_PX).setAlpha(0);
        this.gatePrompt = prompt;
        this.keepGateUnderStatus(prompt);
        this.time.delayedCall(BALANCE.titleSequence.gatePromptDelayMs, () => {
            if (this.gatePrompt !== prompt) return;
            this.status?.setText(String(this.trans.instant('title.boot.ready')));
            pulseFrontDoorPrompt(this, prompt);
        });

        const fire = () => {
            if (!this.awaitingGesture) return;
            // Keep the prompt and handlers until playback actually settles:
            // a refused or still-buffering retry must not leave a blank gate.
            onGesture();
        };
        this.awaitingGesture = fire;
        this.input.keyboard?.on('keydown', fire);
        this.input.on('pointerdown', fire);
        // The tap that starts the sound is anywhere: the touch stick leaves it be
        const release = claimCanvasTouches(() => this.awaitingGesture !== null && this.sys.isActive());
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, release);
        // A pad is polled in update() — Phaser's gamepad plugin never sees
        // one on this boot path (see gamepad-poll.ts).
    }

    /**
     * A phone raises both the status line and the prompt (each to its own
     * readable floor), and at their authored centres the prompt's outline
     * ran into "Ready" on a 360-wide screen (`gateLayout`).
     */
    private keepGateUnderStatus(prompt: Phaser.GameObjects.Text): void {
        const status = this.status;
        const place = (): void => {
            if (!prompt.active) return;
            const at = gateLayout({
                gateY: GATE_Y,
                statusY: STATUS_Y,
                statusHeight: status?.active ? status.displayHeight : 0,
                promptHeight: prompt.displayHeight,
                screenHeight: this.cameras.main.height,
                gap: GATE_GAP,
            });
            prompt.setY(at.promptY);
            status?.setVisible(at.statusShown);
        };
        prompt.on(WORLD_TEXT_RESIZED, place);
        status?.on(WORLD_TEXT_RESIZED, place);
        prompt.once(Phaser.GameObjects.Events.DESTROY, () => {
            status?.off(WORLD_TEXT_RESIZED, place);
            if (status?.active) status.setVisible(true);
        });
        place();
    }

    private gateText(): string {
        return frontDoorPromptText(this.inputDevice, {
            keyboard: String(this.trans.instant('title.gate.keyboard')),
            gamepad: String(this.trans.instant('title.gate.gamepad')),
            touch: String(this.trans.instant('title.gate.touch')),
        });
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

/** `--pmd-gold` as the number a Phaser shape takes. */
function goldHex(): number {
    return Number.parseInt(PMD_GOLD.slice(1), 16);
}
