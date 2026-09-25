import Phaser from 'phaser';
import { inject } from '@angular/core';
import { BaseScene } from '../index';
import { Scenes } from '../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import { MusicService } from '../../services/music/music.service';
import { InputDeviceService } from '../../services/input/input-device.service';
import { TITLE_BGM } from '../../../shared/config/music-registry';
import { MENU_BACKGROUND_KEY, TITLE_BACKGROUND_KEY } from '../../../shared/config/title-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { OneShot } from '../../boot/boot-sequence';
import { addWorldText } from '../../../shared/lib/canvas-text/canvas-text';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { LibGamepadButton } from '@singularity/ngx-ui';

/** Design-space layout (the game renders 1920×1080 and FITs it). */
const TITLE_Y = 380;
const BYLINE_Y = 500;
const PROMPT_Y = 740;
const FOOTER_Y = 1020;

/** The logo's type: the face, and how far it is extruded behind itself. */
const LOGO_SIZE = 150;
const LOGO_DEPTH_LAYERS = 7;
const LOGO_DEPTH_STEP = 2;
/** The face's gradient, top to bottom: warm white into gold into amber. */
const LOGO_GRADIENT = ['#fff8dc', '#ffe38a', '#f5b33a', '#d9822b'] as const;
const LOGO_EXTRUDE_COLOR = '#6d3f10';
const LOGO_STROKE = '#2a1808';

/** What the preloader or the intro says this screen should open from. */
interface TitleData {
    fadeFrom?: 'white' | 'black';
}

/**
 * "Press START" (doc 40 §4) — the screen between the intro and the menu, on
 * every page load.
 *
 * Its own painting (never the one the menu will show next), drifting very
 * slowly; the game's name as a piece of title art rather than a line of
 * text — a gradient face on an extruded body, a shine that crosses it every
 * few seconds, a gentle bob — and the maker's name under it. One blinking
 * prompt, one small legal line.
 *
 * The prompt's WORDING is not a placeholder. It reads "Press START" on a
 * gamepad, "Press Enter" on a keyboard and "Tap to start" on a phone, off
 * `InputDeviceService`, which watches raw hardware — a screen that tells a
 * phone player to press Enter is a screen that looks broken.
 *
 * It opens from WHITE after the film (the film ends in white — see
 * `TitleVideoService.fadeOut`) and from black after the loading screen when
 * there was no film; whoever starts this scene says which.
 *
 * This is also where audio is known to be unlocked: the preloader's gate
 * (doc 40 §2) has already got a sound out of the browser by the time this
 * scene starts, so `TITLE_BGM` plays rather than parking silently the way
 * the menu theme used to.
 *
 * Everything that moves is alpha, scale or position on a tween, and under
 * `prefers-reduced-motion` none of it moves: the painting holds, the logo
 * holds, the shine never crosses, the prompt stays at full alpha.
 */
export class TitleScene extends BaseScene {
    private readonly trans = inject(TranslationService);
    private readonly music = inject(MusicService);
    private readonly inputDevice = inject(InputDeviceService);

    private confirm = new OneShot<void>(() => {});
    private padWasDown = false;
    private prompt?: Phaser.GameObjects.Text;
    private fadeFrom: 'white' | 'black' = 'black';

    constructor() {
        super(Scenes.Title);
    }

    protected override onInit(data?: object): void {
        const from = (data as TitleData | undefined)?.fadeFrom;
        this.fadeFrom = from === 'white' ? 'white' : 'black';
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

        this.drawPainting(camera, still);
        this.drawLogo(camera, still);

        // White on a heavy dark outline, not white on the painting: the
        // stroke is what carries the contrast wherever the scrim above is
        // not enough on its own.
        this.prompt = addWorldText(this, 1, camera.centerX, PROMPT_Y, this.promptText(), 56, {
            color: '#ffffff',
            align: 'center',
            stroke: '#1d1f3e',
            strokeThickness: 6,
        }).setOrigin(0.5);
        this.blinkPrompt(still);

        addWorldText(
            this,
            1,
            camera.centerX,
            FOOTER_Y,
            String(this.trans.instant('title.footer')),
            24,
            { color: '#d8d8e4', align: 'center', stroke: '#1d1f3e', strokeThickness: 4 },
        ).setOrigin(0.5);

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
    }

    override onUpdate(): void {
        // The prompt follows the device the player last actually touched,
        // including a pad plugged in while this screen is up.
        const text = this.promptText();
        if (this.prompt && this.prompt.text !== text) this.prompt.setText(text);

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
     * The painting, cover-scaled with a little to spare and drifting across
     * that spare over `backgroundDriftMs` — a still image that is not quite
     * still. The preloader warmed both keys; a load that somehow missed the
     * title's falls back to the menu's, and one that missed both gets the
     * plain backdrop rather than a crash.
     */
    private drawPainting(camera: Phaser.Cameras.Scene2D.Camera, still: boolean): void {
        const key = this.textures.exists(TITLE_BACKGROUND_KEY)
            ? TITLE_BACKGROUND_KEY
            : this.textures.exists(MENU_BACKGROUND_KEY)
              ? MENU_BACKGROUND_KEY
              : null;
        if (!key) return;
        const bg = this.add.image(camera.centerX, camera.centerY, key);
        const cover = Math.max(camera.width / bg.width, camera.height / bg.height);
        const drift = 1.06;
        bg.setScale(cover * (still ? 1.03 : 1));
        if (!still) {
            this.tweens.add({
                targets: bg,
                scale: cover * drift,
                x: camera.centerX - camera.width * 0.015,
                y: camera.centerY - camera.height * 0.01,
                duration: BALANCE.titleSequence.backgroundDriftMs,
                ease: 'Sine.easeInOut',
                yoyo: true,
                repeat: -1,
            });
        }
        // Darkened so the text clears 4.5:1 over any of the six paintings
        // rather than over whichever one we happened to test. The paintings
        // are pale watercolours and two of them are almost white at the
        // horizon, which is exactly where the prompt sits.
        this.add
            .rectangle(camera.centerX, camera.centerY, camera.width, camera.height, 0x000000)
            .setAlpha(0.5);
    }

    /**
     * The title art: `LOGO_DEPTH_LAYERS` copies of the name stepped down and
     * right in a dark amber (the body the face stands on), the face itself
     * with a vertical gradient and a dark stroke, a shine that sweeps across
     * the face on a timer (masked BY the face, so it lights the letters and
     * nothing else), and the maker's line beneath. All of it in one
     * container so the bob moves it as a piece.
     */
    private drawLogo(camera: Phaser.Cameras.Scene2D.Camera, still: boolean): void {
        const name = String(this.trans.instant('title.game'));
        const logo = this.add.container(camera.centerX, TITLE_Y);

        // A soft drop shadow first, well behind the body.
        logo.add(
            addWorldText(this, 1, 10, 16, name, LOGO_SIZE, {
                color: '#000000',
                align: 'center',
                stroke: '#000000',
                strokeThickness: 8,
            })
                .setOrigin(0.5)
                .setAlpha(0.35),
        );
        // The body: from the deepest layer up, so each covers the one below.
        for (let i = LOGO_DEPTH_LAYERS; i >= 1; i -= 1) {
            logo.add(
                addWorldText(this, 1, i * LOGO_DEPTH_STEP, i * LOGO_DEPTH_STEP, name, LOGO_SIZE, {
                    color: LOGO_EXTRUDE_COLOR,
                    align: 'center',
                    stroke: LOGO_STROKE,
                    strokeThickness: 6,
                }).setOrigin(0.5),
            );
        }
        const face = addWorldText(this, 1, 0, 0, name, LOGO_SIZE, {
            color: LOGO_GRADIENT[1],
            align: 'center',
            stroke: LOGO_STROKE,
            strokeThickness: 6,
        }).setOrigin(0.5);
        this.paintGradient(face);
        logo.add(face);

        // The shine: a slanted white bar, visible only through the face.
        if (!still) {
            const w = face.displayWidth;
            const h = face.displayHeight;
            const shine = this.add
                .rectangle(-w * 0.7, 0, h * 0.35, h * 1.6, 0xffffff)
                .setAlpha(0.55)
                .setAngle(18)
                .setBlendMode(Phaser.BlendModes.ADD);
            // The mask is the face's own pixels (Phaser 4's Mask filter —
            // BitmapMask is gone): the container's transform is applied to
            // the mask source as well ('world' view transform), so the two
            // stay aligned through the bob. EXTERNAL, not internal: the face
            // is captured through the scene camera, i.e. in the camera's
            // space, and only an external filter samples it there — an
            // internal one samples the shine's own local framebuffer.
            shine.enableFilters();
            // The filter camera must use the shine's object bounds so its
            // source coordinates include the device-scaled scene transform.
            // Context focus keeps the source in game coordinates while the
            // external mask is captured in device pixels, hiding the shine
            // at common render scales.
            shine.filtersFocusContext = false;
            const mask = shine.filters?.external.addMask(face);
            if (mask) {
                // Phaser sizes this dynamic texture to the filter target's
                // backing pixels; multiplying by renderScale would double it.
                mask.scaleFactor = 1;
            }
            logo.add(shine);
            this.tweens.add({
                targets: shine,
                x: w * 0.7,
                duration: 750,
                ease: 'Sine.easeInOut',
                delay: 900,
                repeat: -1,
                repeatDelay: BALANCE.titleSequence.logoShineEveryMs,
            });
        }

        logo.add(
            addWorldText(this, 1, 0, BYLINE_Y - TITLE_Y, String(this.trans.instant('title.by')), 30, {
                color: '#efe6cf',
                align: 'center',
                stroke: '#2a1808',
                strokeThickness: 4,
            }).setOrigin(0.5),
        );

        if (still) return;
        // Entrance, then the bob: the name settles into place as the white
        // clears, and from then on rides a slow sine.
        logo.setScale(0.94).setAlpha(0);
        this.tweens.add({
            targets: logo,
            scale: 1,
            alpha: 1,
            duration: 700,
            ease: 'Back.easeOut',
            onComplete: () => {
                this.tweens.add({
                    targets: logo,
                    y: TITLE_Y - 7,
                    duration: BALANCE.titleSequence.logoBobMs / 2,
                    ease: 'Sine.easeInOut',
                    yoyo: true,
                    repeat: -1,
                });
            },
        });
    }

    /** A vertical gradient across the glyphs, in the text's own canvas space. */
    private paintGradient(face: Phaser.GameObjects.Text): void {
        const ctx = face.context;
        if (!ctx?.createLinearGradient) return;
        const gradient = ctx.createLinearGradient(0, 0, 0, face.canvas.height);
        LOGO_GRADIENT.forEach((color, i) => gradient.addColorStop(i / (LOGO_GRADIENT.length - 1), color));
        face.setFill(gradient);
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
        this.cameras.main.fadeOut(fade, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            this.transitionToKey(Scenes.MainMenu);
        });
    }
}
