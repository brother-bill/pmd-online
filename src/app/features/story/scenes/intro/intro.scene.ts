import { inject } from '@angular/core';
import { BaseScene } from '../../../../core/scenes/base/base.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import { TitleVideoService } from '../../../../core/services/title-video/title-video.service';
import { OneShot } from '../../../../core/boot/boot-sequence';
import { BALANCE } from '../../../../shared/config/balance.config';
import { activeGamepad, padButtonPressed } from '../../../../shared/lib/input/gamepad-poll';
import { LibGamepadButton } from '@singularity/ngx-ui';

/**
 * The intro film (doc 40 §3), on every page load.
 *
 * The scene draws almost nothing: the picture is a DOM `<video>` above the
 * canvas (`TitleVideoService`), and by the time this scene starts it is
 * ALREADY PLAYING — the preloader's audio gate is what called `play()`,
 * because the browser only grants playback from the gesture it can see, and
 * that gesture happens on the loading screen. So this scene's whole job is
 * the three ways the film can end and making sure exactly one of them wins.
 *
 * Skipping is generous on purpose — Enter, Space, Escape, Ⓐ, START, or a tap
 * anywhere. A 19-second film that plays every single load has to be trivially
 * escapable or it becomes the thing people remember about the game.
 */
export class IntroScene extends BaseScene {
    private readonly video = inject(TitleVideoService);
    private readonly trans = inject(TranslationService);

    /** Whichever of skip / ended / error lands first is the only one that runs. */
    private finish = new OneShot<string>(() => {});
    /** Pad edge detection — a HELD button must not re-fire every frame. */
    private padWasDown = false;

    constructor() {
        super(Scenes.Intro);
    }

    override onCreate(): void {
        this.cameras.main.setBackgroundColor('#000000');
        this.finish = new OneShot<string>(reason => void this.leave(reason));

        this.video.reveal();
        this.video.onEnded(() => this.finish.fire('ended'));
        // A mid-playback decode failure is not worth a black screen: the
        // title screen is the destination either way.
        this.video.onError(() => this.finish.fire('error'));
        // The Skip button (IntroSkipComponent): a click, a tap, or Enter or
        // Space with it focused. Enter and Space also reach the keydown
        // below; the one-shot runs whichever lands first.
        this.video.onSkip(() => this.finish.fire('skip'));

        // Skipping takes a press made here, on the keys or the pad: not the
        // one that started the film, still held.
        this.padWasDown = true;
        // Generic 'keydown' rather than Phaser's per-key events: this binds
        // no key and captures none, so nothing here can preventDefault a key
        // the page needed (see CLAUDE.md on the keyboard scope).
        this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
            if (!event.repeat && ['Enter', ' ', 'Spacebar', 'Escape'].includes(event.key)) {
                this.finish.fire('skip');
            }
        });
        // The video layer is `pointer-events: none`, so a tap on the picture
        // reaches the canvas underneath and arrives here.
        this.input.on('pointerdown', () => this.finish.fire('skip'));
        this.holdCanvasTouches();

        this.time.delayedCall(BALANCE.titleSequence.skipHintDelayMs, () => {
            if (this.finish.fired) return;
            this.video.showSkip(
                `${this.trans.instant('title.intro.skip')} ▸`,
                String(this.trans.instant('title.intro.skip_aria')),
            );
        });
    }

    override onUpdate(): void {
        // Phaser's gamepad plugin never sees the pad on this app's boot path
        // (see gamepad-poll.ts) — poll the hardware ourselves.
        const pad = activeGamepad();
        const down =
            padButtonPressed(pad, LibGamepadButton.A) ||
            padButtonPressed(pad, LibGamepadButton.START);
        if (down && !this.padWasDown) this.finish.fire('skip');
        this.padWasDown = down;
    }

    override onShutdown(): void {
        this.input.keyboard?.removeAllListeners('keydown');
        this.input.off('pointerdown');
    }

    private async leave(reason: string): Promise<void> {
        this.logger.info(`[Intro] ${reason}`);
        // The fade has to happen on the DOM layer: the canvas is behind it,
        // so a camera fade would wash out something nobody can see. The film
        // goes out through WHITE, and the title comes in from the same white.
        await this.video.fadeOut(BALANCE.titleSequence.fadeToWhiteMs);
        // The canvas under the layer is about to show: paint it white first
        // so taking the layer down is invisible, then let the title fade in.
        this.cameras.main.setBackgroundColor('#ffffff');
        this.video.teardown();
        // `Title` was registered by the preloader alongside this scene.
        this.transitionToKey(Scenes.Title, { fadeFrom: 'white' });
    }
}
