import Phaser from 'phaser';
import { inject } from '@angular/core';
import { BaseScene } from '../index';
import { Scenes } from '../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import { MusicService } from '../../services/music/music.service';
import { InputDeviceService } from '../../services/input/input-device.service';
import { TITLE_BGM } from '../../../shared/config/music-registry';
import {
    MENU_BACKGROUND_KEY,
    TITLE_SCREEN_POSTER_KEY,
    titleScreenPosterPath,
    titleScreenVideoPath,
} from '../../../shared/config/title-registry';
import { AssetService } from '../../services/asset.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { GAME_AUTHOR } from '../../../shared/config/credits.config';
import { OneShot } from '../../boot/boot-sequence';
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
import { fadeCameraOut } from '../base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../base/camera-fade-events';
import { PopulationService } from '../../services/presence/population.service';
import { populationLine } from '../../../shared/lib/presence/population';
import type { Population } from '../../../shared/lib/presence/population';
import { GraphicsNoticeService } from '../../services/graphics-notice/graphics-notice.service';
import { phaserRendererInfo } from '../../../shared/lib/rendering/software-renderer';
import { graphicsNoticeKeys } from '../../../shared/lib/rendering/graphics-advice';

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
    private fadeFrom: 'white' | 'black' = 'black';
    private footer?: Phaser.GameObjects.Text;
    /** The count the footer last drew (undefined: not drawn yet). */
    private footerPopulation: Population | null | undefined;
    private layoutLines: () => void = () => {};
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
        this.padWasDown = false;

        this.drawPicture(camera, still);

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
        // not enough on its own.
        this.prompt = addReadableWorldText(this, 1, camera.centerX, PROMPT_Y, this.promptText(), TITLE_TEXT_PX.prompt, {
            color: '#ffffff',
            align: 'center',
            stroke: '#1d1f3e',
            strokeThickness: 6,
        }).setOrigin(0.5);
        this.blinkPrompt(still);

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

        // "1,234 rescue teams · 37 players online" over the legal line (#3524), read
        // while this screen is up; `onUpdate` redraws it when a count lands.
        this.stopWatchingPopulation = this.population.watch();
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.stopWatchingPopulation());

        this.music.play(TITLE_BGM, { loop: true, fadeInMs: BALANCE.titleSequence.fadeMs });

        // The wash the film ended in becomes this screen; a black boot fades
        // the way the loading screen always did.
        if (this.fadeFrom === 'white') {
            camera.fadeIn(BALANCE.titleSequence.titleFadeInMs, 255, 255, 255);
        } else {
            camera.fadeIn(BALANCE.titleSequence.fadeMs, 0, 0, 0);
        }

        this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
            if (['Enter', ' ', 'Spacebar'].includes(event.key)) this.confirm.fire();
        });
        this.input.on('pointerdown', () => this.confirm.fire());
        // Tap anywhere is the start: the touch stick must not take a tap in its corner
        this.holdCanvasTouches();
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
    }

    /**
     * The poster at once, the loop over it once it plays. The poster is the
     * loop's first frame, so the crossfade is invisible wherever it lands;
     * a load that missed the poster falls back to the menu's painting under
     * a scrim, and one that missed both gets the plain backdrop.
     */
    private drawPicture(camera: Phaser.Cameras.Scene2D.Camera, still: boolean): void {
        if (this.textures.exists(TITLE_SCREEN_POSTER_KEY)) {
            this.add.image(camera.centerX, camera.centerY, TITLE_SCREEN_POSTER_KEY).setDisplaySize(camera.width, camera.height);
        } else if (this.textures.exists(MENU_BACKGROUND_KEY)) {
            const bg = this.add.image(camera.centerX, camera.centerY, MENU_BACKGROUND_KEY);
            bg.setScale(Math.max(camera.width / bg.width, camera.height / bg.height));
            this.add.rectangle(camera.centerX, camera.centerY, camera.width, camera.height, 0x000000).setAlpha(0.5);
            return;
        }
        // Reduced motion: the poster IS the screen.
        if (still) return;

        const video = this.add.video(camera.centerX, camera.centerY);
        video.setAlpha(0);
        // No audio track, so it may autoplay muted; CORS so WebGL may sample it.
        video.loadURL(this.assets.getAssetUrl(titleScreenVideoPath()), true, 'anonymous');
        video.setMute(true);
        // VIDEO_PLAY, not VIDEO_PLAYING: Phaser emits PLAY when the first
        // decoded frame is in the texture (the moment there is something to
        // fade in), while its PLAYING handler is wired late enough to miss
        // the element's own `playing` event — the loop then played at alpha 0.
        video.once(Phaser.GameObjects.Events.VIDEO_PLAY, () => {
            video.setDisplaySize(camera.width, camera.height);
            this.tweens.add({ targets: video, alpha: 1, duration: BALANCE.titleSequence.fadeMs, ease: 'Sine.easeOut' });
        });
        // Any failure keeps the poster; the screen works without the loop.
        video.once(Phaser.GameObjects.Events.VIDEO_ERROR, () => video.destroy());
        video.once(Phaser.GameObjects.Events.VIDEO_UNSUPPORTED, () => video.destroy());
        video.play(true);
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
            document.documentElement.lang,
        );
        return counter ? `${counter}\n${legal}` : legal;
    }

    private promptText(): string {
        return this.inputDevice.choose(
            String(this.trans.instant('title.prompt.keyboard')),
            String(this.trans.instant('title.prompt.gamepad')),
            String(this.trans.instant('title.prompt.touch')),
        );
    }

    /** Alpha only — nothing moves, and under reduced motion nothing changes. */
    private blinkPrompt(still: boolean): void {
        if (!this.prompt) return;
        if (still) {
            this.prompt.setAlpha(1);
            return;
        }
        this.tweens.add({
            targets: this.prompt,
            alpha: { from: 1, to: BALANCE.titleSequence.blinkMinAlpha },
            duration: BALANCE.titleSequence.blinkMs / 2,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
        });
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
