import Phaser from 'phaser';
import { inject } from '@angular/core';
import { BaseScene } from '../../../core/scenes/base/base.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import { MusicService } from '../../../core/services/music/music.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { TITLE_BGM } from '../../../shared/config/music-registry';
import {
    MENU_BACKGROUND_KEY,
    TITLE_SCREEN_POSTER_KEY,
    titleScreenPosterPath,
    titleScreenVideoPath,
} from '../../../shared/config/title-registry';
import { AssetService } from '../../../core/services/asset.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { GAME_AUTHOR } from '../../../shared/config/credits.config';
import { OneShot } from '../../../core/boot/boot-sequence';
import { addFrontDoorPrompt, frontDoorPromptText, pulseFrontDoorPrompt } from './front-door-prompt';
import { WORLD_TEXT_RESIZED } from '../../../shared/lib/canvas-text/canvas-text';
import { addReadableWorldText } from '../../../shared/lib/canvas-text/screen-text-size';
import {
    BYLINE_Y,
    FOOTER_Y,
    GRAPHICS_HINT_Y,
    PROMPT_Y,
    TITLE_TEXT_PX,
    TITLE_WRAP_FRACTION,
    titleLineYs,
} from './title-layout';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { fadeCameraOut } from '../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../core/scenes/base/camera-fade-events';
import { softenWhiteFade } from '../../../shared/lib/rendering/white-flash';
import { PopulationService } from '../../../features/multiplayer/services/population.service';
import { populationLine } from '../../../shared/lib/population/population';
import type { Population } from '../../../shared/lib/population/population';
import { GraphicsNoticeService } from '../../../core/services/graphics-notice/graphics-notice.service';
import { phaserRendererInfo } from '../../../shared/lib/rendering/software-renderer';
import { graphicsNoticeKeys } from '../../../shared/lib/rendering/graphics-advice';
import { filmRect } from '../../../shared/lib/video/film-fit';
import type { FilmRect } from '../../../shared/lib/video/film-fit';
import { abortMediaFetch } from '../../../shared/lib/video/abort-media-fetch';
import { documentLocale } from '../../../shared/lib/util/intl-locale';

/** What the preloader or the intro says this screen should open from. */
interface TitleData {
    fadeFrom?: 'white' | 'black';
}

/**
 * "Press START" (doc 40 §4) — the screen between the intro and the menu, on
 * every page load.
 *
 * The picture is the title film's loop (2026-10-03): Pokémon Square at
 * night, the wordmark over it, the town going about its evening. It is a
 * VIDEO only once it can play — the poster (its first frame) is drawn at
 * once from the preloader's cache, the video streams in on top and fades
 * over it when it is actually playing, so nothing on this screen ever waits
 * on the network. A refused codec, a stalled stream or reduced motion
 * leaves the poster: the same picture, still. The video carries no sound;
 * `TITLE_BGM` is played and looped by MusicService, so the screen keeps the
 * game's music level and the song's own loop point.
 *
 * Everything the player READS is drawn here, not baked into the picture:
 * the byline ("by brotherbill and friends"), the prompt and the legal line. The prompt's wording is
 * not a placeholder — "Press START" on a gamepad, "Press Enter" on a
 * keyboard, "Tap to start" on a phone, off `InputDeviceService`, which
 * watches raw hardware: a screen that tells a phone player to press Enter
 * is a screen that looks broken.
 *
 * It opens from WHITE after the film (the film ends in white — see
 * `TitleVideoService.fadeOut`) and from black after the loading screen when
 * there was no film; whoever starts this scene says which.
 *
 * This is also where audio is known to be unlocked: the preloader's gate
 * (doc 40 §2) has already got a sound out of the browser by the time this
 * scene starts, so `TITLE_BGM` plays rather than parking silently.
 */
export class TitleScene extends BaseScene {
    private readonly trans = inject(TranslationService);
    private readonly music = inject(MusicService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly assets = inject(AssetService);
    private readonly population = inject(PopulationService);
    private readonly graphicsNotice = inject(GraphicsNoticeService);

    private confirm = new OneShot<void>(() => {});
    private padWasDown = false;
    private prompt?: Phaser.GameObjects.Text;
    /** A phone: "Tap to start" before the first tap tells the input service so. */
    private coarsePointer = false;
    private fadeFrom: 'white' | 'black' = 'black';
    private footer?: Phaser.GameObjects.Text;
    /** The count the footer last drew (undefined: not drawn yet). */
    private footerPopulation: Population | null | undefined;
    private layoutLines: () => void = () => {};
    /** The film's poster and loop, and the black behind them: `fitFilm` places all three. */
    private poster?: Phaser.GameObjects.Image;
    private loop?: Phaser.GameObjects.Video;
    private loopPlaying = false;
    /**
     * The loop's own `<video>`, kept so leaving can stop its download: Phaser's
     * destroy takes `src` off and nothing more, which does not end the fetch
     * (`abortMediaFetch`).
     */
    private loopElement: HTMLVideoElement | null = null;
    private bars?: Phaser.GameObjects.Rectangle;
    private stopWatchingPopulation: () => void = () => {};

    constructor() {
        super(Scenes.Title);
    }

    protected override onInit(data?: object): void {
        const from = (data as TitleData | undefined)?.fadeFrom;
        this.fadeFrom = from === 'white' ? 'white' : 'black';
    }

    /**
     * The poster is the preloader's on a page load. Back here from the game
     * it was released (front-door-textures.ts), so it is fetched again
     * before the first frame (usually from the HTTP cache), and the screen
     * still opens on the poster, never on the fallback.
     */
    override onPreload(): void {
        if (this.textures.exists(TITLE_SCREEN_POSTER_KEY)) return;
        this.load.image(TITLE_SCREEN_POSTER_KEY, this.assets.getAssetUrl(titleScreenPosterPath()));
    }

    override onCreate(): void {
        const camera = this.cameras.main;
        const still = prefersReducedMotion();
        // The colour the camera shows BEFORE the first fade-in frame lands:
        // the same one the fade starts from, so there is no flash of the
        // other colour between the two scenes.
        camera.setBackgroundColor(this.fadeFrom === 'white' ? '#ffffff' : '#000000');
        this.confirm = new OneShot<void>(() => this.leave());
        this.poster = undefined;
        this.loop = undefined;
        this.loopPlaying = false;
        this.loopElement = null;
        this.bars = undefined;

        this.drawPicture(camera, still);
        // The game widens with the window (game-aspect.ts), so the film is
        // re-placed on every resize, exactly as the intro's layer is.
        const refit = (): void => this.fitFilm();
        this.scale.on('resize', refit);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', refit));

        // Under the film's wordmark, in the same cream: who made it. The
        // name is GAME_AUTHOR in every language; the full credits stay in
        // Settings → Credits (owner, 2026-10-13).
        const byline = this.trans.instant('title.byline', { author: GAME_AUTHOR });
        const bylineText = addReadableWorldText(this, 1, camera.centerX, BYLINE_Y, String(byline), TITLE_TEXT_PX.byline, {
            color: '#fff4dc',
            align: 'center',
            stroke: '#2a1a33',
            strokeThickness: 6,
        }).setOrigin(0.5);

        // White on a heavy dark outline, not white on the painting: the
        // stroke is what carries the contrast wherever the scrim above is
        // not enough on its own (`front-door-prompt.ts`).
        this.coarsePointer = !!window.matchMedia?.('(pointer: coarse)').matches;
        this.prompt = addFrontDoorPrompt(this, camera.centerX, PROMPT_Y, this.promptText(), TITLE_TEXT_PX.prompt);
        pulseFrontDoorPrompt(this, this.prompt);

        // Owner playtest 2026-10-21: a browser with hardware acceleration off
        // draws every frame on the CPU and the game stutters, and nothing
        // in the game can switch it back on. Said here on every load, in the
        // footer's quiet register; the main menu says it once as a dialog
        // (GraphicsNoticeService) with the how-to. Only where the graphics
        // look wrong, worded for the browser (owner 2026-11-06: an iPhone,
        // whose acceleration is always on, was told to turn it on).
        const advice = this.graphicsNotice.advice(phaserRendererInfo(this.game.renderer));
        const hint = advice
            ? addReadableWorldText(
                  this,
                  1,
                  camera.centerX,
                  GRAPHICS_HINT_Y,
                  String(this.trans.instant(graphicsNoticeKeys(advice).hint)),
                  TITLE_TEXT_PX.hint,
                  { color: '#fff4dc', align: 'center', stroke: '#1d1f3e', strokeThickness: 4 },
              ).setOrigin(0.5)
            : null;

        const footer = addReadableWorldText(
            this,
            1,
            camera.centerX,
            FOOTER_Y,
            this.footerText(),
            TITLE_TEXT_PX.footer,
            { color: '#d8d8e4', align: 'center', stroke: '#1d1f3e', strokeThickness: 4 },
        ).setOrigin(0.5);

        // Every line is held to the readable floor, so on a phone it draws
        // bigger than authored: wrap it to the screen and keep it off its
        // neighbours (`title-layout.ts`) whenever any of them is re-sized.
        const prompt = this.prompt;
        const lines = [bylineText, prompt, ...(hint ? [hint] : []), footer];
        const layout = (): void => {
            const wrap = camera.width * TITLE_WRAP_FRACTION;
            for (const line of lines) {
                if (line.active && line.scaleX > 0) line.setWordWrapWidth(wrap / line.scaleX, true);
            }
            const at = titleLineYs(
                {
                    byline: bylineText.displayHeight,
                    prompt: prompt.displayHeight,
                    hint: hint?.displayHeight ?? 0,
                    footer: footer.displayHeight,
                },
                hint !== null,
            );
            bylineText.setPosition(camera.centerX, at.byline);
            prompt.setPosition(camera.centerX, at.prompt);
            hint?.setPosition(camera.centerX, at.hint).setVisible(at.hintShown);
            footer.setPosition(camera.centerX, at.footer);
        };
        for (const line of lines) line.on(WORLD_TEXT_RESIZED, layout);
        this.scale.on('resize', layout);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', layout));
        layout();
        this.footer = footer;
        this.layoutLines = layout;

        // "1,234 rescue teams · 37 playing now" over the legal line (#3524), read
        // while this screen is up; `onUpdate` redraws it when a count lands.
        this.stopWatchingPopulation = this.population.watch();
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.stopWatchingPopulation());

        this.music.play(TITLE_BGM, { loop: true, fadeInMs: BALANCE.titleSequence.fadeMs });

        // The wash the film ended in becomes this screen; a black boot fades
        // the way the loading screen always did.
        if (this.fadeFrom === 'white') {
            camera.fadeIn(BALANCE.titleSequence.titleFadeInMs, 255, 255, 255);
            // The game's one white curve (owner R9): eased off the white.
            softenWhiteFade(camera);
        } else {
            camera.fadeIn(BALANCE.titleSequence.fadeMs, 0, 0, 0);
        }

        this.listenForStart();
        this.input.on('pointerdown', () => this.confirm.fire());
        // Tap anywhere is the start: the touch stick must not take a tap in its corner
        this.holdCanvasTouches();
    }

    /** Enter, Space, or the pad's (`onUpdate`): a press made here, not the one that skipped the film, still held. */
    private listenForStart(): void {
        this.padWasDown = true;
        this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
            if (!event.repeat && ['Enter', ' ', 'Spacebar'].includes(event.key)) this.confirm.fire();
        });
    }

    override onUpdate(): void {
        // The prompt follows the device the player last actually touched,
        // including a pad plugged in while this screen is up.
        const text = this.promptText();
        if (this.prompt && this.prompt.text !== text) this.prompt.setText(text);

        if (this.footer?.active && this.population.population() !== this.footerPopulation) {
            this.footer.setText(this.footerText());
            this.layoutLines();
        }

        const pad = activeGamepad();
        const down =
            padButtonPressed(pad, LibGamepadButton.START) ||
            padButtonPressed(pad, LibGamepadButton.A);
        if (down && !this.padWasDown) this.confirm.fire();
        this.padWasDown = down;
    }

    override onShutdown(): void {
        this.input.keyboard?.removeAllListeners('keydown');
        this.input.off('pointerdown');
        // A player who leaves before the loop has come round once would
        // otherwise go on downloading the rest of it behind the main menu.
        abortMediaFetch(this.loopElement);
        this.loopElement = null;
    }

    /**
     * The poster at once, the loop over it once it plays. The poster is the
     * loop's first frame, so the crossfade is invisible wherever it lands;
     * a load that missed the poster falls back to the menu's painting under
     * a scrim, and one that missed both gets the plain backdrop.
     *
     * The poster and the loop are CONTAINED in the camera (`filmRect`), on
     * black, by the rule the intro's `<video>` follows, so the intro's last
     * frame and this loop's first land on the same rectangle (owner
     * 2026-11-23). They used to be `setDisplaySize(camera.width,
     * camera.height)`: exact while the game was always 1920x1080 (#577,
     * 2026-10-03), a stretch since the game started widening to the window
     * (#1184, 2026-10-29). The menu's painting is a backdrop, not the film,
     * and keeps its cover scale.
     */
    private drawPicture(camera: Phaser.Cameras.Scene2D.Camera, still: boolean): void {
        if (this.textures.exists(TITLE_SCREEN_POSTER_KEY)) {
            // The bars: black, as the intro's layer is behind its picture.
            // Under the poster, and under the white the camera fades in from.
            this.bars = this.add.rectangle(camera.centerX, camera.centerY, camera.width, camera.height, 0x000000);
            this.poster = this.add.image(camera.centerX, camera.centerY, TITLE_SCREEN_POSTER_KEY);
            this.fitFilm();
        } else if (this.textures.exists(MENU_BACKGROUND_KEY)) {
            const bg = this.add.image(camera.centerX, camera.centerY, MENU_BACKGROUND_KEY);
            bg.setScale(Math.max(camera.width / bg.width, camera.height / bg.height));
            this.add.rectangle(camera.centerX, camera.centerY, camera.width, camera.height, 0x000000).setAlpha(0.5);
            return;
        }
        // Reduced motion: the poster IS the screen.
        if (still) return;

        const video = this.add.video(camera.centerX, camera.centerY);
        this.loop = video;
        video.setAlpha(0);
        // No audio track, so it may autoplay muted; CORS so WebGL may sample it.
        video.loadURL(this.assets.getAssetUrl(titleScreenVideoPath()), true, 'anonymous');
        this.loopElement = video.video;
        video.setMute(true);
        // VIDEO_PLAY, not VIDEO_PLAYING: Phaser emits PLAY when the first
        // decoded frame is in the texture (the moment there is something to
        // fade in), while its PLAYING handler is wired late enough to miss
        // the element's own `playing` event — the loop then played at alpha 0.
        video.once(Phaser.GameObjects.Events.VIDEO_PLAY, () => {
            // Placed only now: before its first frame the object has no
            // frame size for a display size to scale.
            this.loopPlaying = true;
            this.fitFilm();
            this.tweens.add({ targets: video, alpha: 1, duration: BALANCE.titleSequence.fadeMs, ease: 'Sine.easeOut' });
        });
        // Any failure keeps the poster; the screen works without the loop.
        const drop = (): void => {
            this.loop = undefined;
            this.loopPlaying = false;
            video.destroy();
        };
        video.once(Phaser.GameObjects.Events.VIDEO_ERROR, drop);
        video.once(Phaser.GameObjects.Events.VIDEO_UNSUPPORTED, drop);
        video.play(true);
    }

    /** The film's picture in the camera, in game px: the intro's rule (`filmRect`). */
    private filmInCamera(): FilmRect {
        const camera = this.cameras.main;
        return filmRect(camera.width, camera.height);
    }

    /** Place the black, the poster and (once it plays) the loop on the camera as it is now. */
    private fitFilm(): void {
        const camera = this.cameras.main;
        const rect = this.filmInCamera();
        const cx = rect.x + rect.width / 2;
        const cy = rect.y + rect.height / 2;
        if (this.bars?.active) this.bars.setPosition(camera.centerX, camera.centerY).setSize(camera.width, camera.height);
        if (this.poster?.active) this.poster.setPosition(cx, cy).setDisplaySize(rect.width, rect.height);
        if (this.loop?.active && this.loopPlaying) this.loop.setPosition(cx, cy).setDisplaySize(rect.width, rect.height);
    }

    /**
     * The poster's and the loop's boxes in CLIENT px, with the canvas's
     * (`__pmdTestApi.titleFilmRects`): what a layout probe holds equal to
     * the intro's `<video>`. Null for a part that is not drawn (no poster
     * texture, a loop that is not playing or was refused).
     */
    filmClientRects(): { canvas: FilmRect; poster: FilmRect | null; loop: FilmRect | null } | null {
        const canvas = this.game.canvas?.getBoundingClientRect();
        if (!canvas || !(this.scale.width > 0) || !(this.scale.height > 0)) return null;
        const sx = canvas.width / this.scale.width;
        const sy = canvas.height / this.scale.height;
        const toClient = (o: Phaser.GameObjects.Image | Phaser.GameObjects.Video | undefined): FilmRect | null => {
            if (!o?.active || !o.visible) return null;
            const b = o.getBounds();
            return { x: canvas.left + b.x * sx, y: canvas.top + b.y * sy, width: b.width * sx, height: b.height * sy };
        };
        return {
            canvas: { x: canvas.left, y: canvas.top, width: canvas.width, height: canvas.height },
            poster: toClient(this.poster),
            loop: this.loopPlaying ? toClient(this.loop) : null,
        };
    }

    /**
     * The legal line, with the player counter on its own line above it once
     * a count has come back. Two lines grow the footer upward, which
     * `titleLineYs` already makes room for.
     */
    private footerText(): string {
        const population = this.population.population();
        this.footerPopulation = population;
        const legal = String(this.trans.instant('title.footer'));
        const counter = populationLine(
            population,
            (key, params) => String(this.trans.instant(key, params)),
            documentLocale(document),
        );
        return counter ? `${counter}\n${legal}` : legal;
    }

    private promptText(): string {
        return frontDoorPromptText(
            this.inputDevice,
            {
                keyboard: String(this.trans.instant('title.prompt.keyboard')),
                gamepad: String(this.trans.instant('title.prompt.gamepad')),
                touch: String(this.trans.instant('title.prompt.touch')),
            },
            this.coarsePointer,
        );
    }

    private leave(): void {
        const fade = BALANCE.titleSequence.fadeMs;
        // Start the fade-out now, not after the camera: MainMenu brings
        // MENU_BGM up over the same 400ms, so the two cross rather than
        // stacking. `stop()` detaches the element, so the menu's own play()
        // builds a fresh one and neither fade fights the other.
        void this.music.stop(fade);
        void fadeCameraOut(this.cameras.main, fade, CAMERA_FADE_EVENTS).then(() => {
            this.transitionToKey(Scenes.MainMenu);
        });
    }
}
