import Phaser from 'phaser';
import { inject } from '@angular/core';
import { BaseScene } from '../index';
import { Scenes } from '../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import { MusicService } from '../../services/music/music.service';
import { InputDeviceService } from '../../services/input/input-device.service';
import { TITLE_BGM } from '../../../shared/config/music-registry';
import { MENU_BACKGROUND_KEY } from '../../../shared/config/title-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { OneShot } from '../../boot/boot-sequence';
import { addWorldText } from '../../../shared/lib/canvas-text/canvas-text';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { LibGamepadButton } from '@singularity/ngx-ui';

/** Design-space layout (the game renders 1920×1080 and FITs it). */
const TITLE_Y = 380;
const PROMPT_Y = 720;
const FOOTER_Y = 1020;

/**
 * "Press START" (doc 40 §4) — the screen between the intro and the menu, on
 * every page load.
 *
 * Deliberately plain: the painting the main menu already stands on, the
 * game's name, one blinking prompt, one small legal line. The title ART is
 * an open question for the owner (doc 40 §7); text on the existing painting
 * is the placeholder, and nothing else here depends on which way that goes.
 *
 * The prompt's WORDING is not a placeholder. It reads "Press START" on a
 * gamepad, "Press Enter" on a keyboard and "Tap to start" on a phone, off
 * `InputDeviceService`, which watches raw hardware — a screen that tells a
 * phone player to press Enter is a screen that looks broken.
 *
 * This is also where audio is known to be unlocked: the preloader's gate
 * (doc 40 §2) has already got a sound out of the browser by the time this
 * scene starts, so `TITLE_BGM` plays rather than parking silently the way
 * the menu theme used to.
 */
export class TitleScene extends BaseScene {
    private readonly trans = inject(TranslationService);
    private readonly music = inject(MusicService);
    private readonly inputDevice = inject(InputDeviceService);

    private confirm = new OneShot<void>(() => {});
    private padWasDown = false;
    private prompt?: Phaser.GameObjects.Text;

    constructor() {
        super(Scenes.Title);
    }

    override onCreate(): void {
        const camera = this.cameras.main;
        camera.setBackgroundColor('#000000');
        this.confirm = new OneShot<void>(() => this.leave());
        this.padWasDown = false;

        // The preloader warmed this; a load that somehow missed it gets the
        // black backdrop rather than a crash.
        if (this.textures.exists(MENU_BACKGROUND_KEY)) {
            const bg = this.add.image(camera.centerX, camera.centerY, MENU_BACKGROUND_KEY);
            bg.setScale(Math.max(camera.width / bg.width, camera.height / bg.height));
            // Darkened so the text clears 4.5:1 over any of the six
            // paintings rather than over whichever one we happened to test.
            // The paintings are pale watercolours and two of them are almost
            // white at the horizon, which is exactly where the prompt sits.
            this.add
                .rectangle(camera.centerX, camera.centerY, camera.width, camera.height, 0x000000)
                .setAlpha(0.55);
        }

        addWorldText(
            this,
            1,
            camera.centerX,
            TITLE_Y,
            String(this.trans.instant('title.game')),
            128,
            { color: '#ffe9a8', align: 'center', stroke: '#1d1f3e', strokeThickness: 6 },
        ).setOrigin(0.5);

        // White on a heavy dark outline, not white on the painting: the
        // stroke is what carries the contrast wherever the scrim above is
        // not enough on its own.
        this.prompt = addWorldText(this, 1, camera.centerX, PROMPT_Y, this.promptText(), 56, {
            color: '#ffffff',
            align: 'center',
            stroke: '#1d1f3e',
            strokeThickness: 6,
        }).setOrigin(0.5);
        this.blinkPrompt();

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

    private promptText(): string {
        return this.inputDevice.choose(
            String(this.trans.instant('title.prompt.keyboard')),
            String(this.trans.instant('title.prompt.gamepad')),
            String(this.trans.instant('title.prompt.touch')),
        );
    }

    /** Alpha only — nothing moves, and under reduced motion nothing changes. */
    private blinkPrompt(): void {
        if (!this.prompt) return;
        if (prefersReducedMotion()) {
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
