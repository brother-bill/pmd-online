import Phaser from 'phaser';

/**
 * Awaitable screen-effect primitives for scripted boss/story sequences
 * (doc 03 §1). Owns no story content — cutscene scripts compose these.
 *
 * Camera flash/fade are camera post-effects, so they ignore zoom. The
 * stripe wipe draws in world space across `camera.worldView` (screen-space
 * objects would be rescaled by the canvas-follow zoom).
 */
export interface CutsceneDirectorSfx {
    /** Fired once per white flash (e.g. EVT_Battle_Flash). */
    onFlash?: () => void;
    /** Fired when a "!" emote pops (e.g. EVT_Emote_Exclaim_Surprised). */
    onExclaim?: () => void;
}

export class CutsceneDirector {
    private stripes: Phaser.GameObjects.Rectangle[] = [];

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly sfx: CutsceneDirectorSfx = {},
    ) {}

    wait(ms: number): Promise<void> {
        return new Promise(resolve => this.scene.time.delayedCall(ms, resolve));
    }

    /** One or more white screen flashes (PMD "something happened" beat). */
    async flashWhite(times = 1, durationMs = 180, gapMs = 160): Promise<void> {
        for (let i = 0; i < times; i++) {
            this.sfx.onFlash?.();
            this.scene.cameras.main.flash(durationMs, 255, 255, 255, true);
            await this.wait(durationMs + (i < times - 1 ? gapMs : 0));
        }
    }

    /** Fade the screen out to solid white. Resolves when fully white. */
    fadeToWhite(ms = 600): Promise<void> {
        return new Promise(resolve => {
            this.scene.cameras.main.fadeOut(ms, 255, 255, 255);
            this.scene.cameras.main.once(
                Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE,
                () => resolve(),
            );
        });
    }

    /** Fade back in from white. Resolves when fully visible. */
    fadeFromWhite(ms = 600): Promise<void> {
        return new Promise(resolve => {
            this.scene.cameras.main.fadeIn(ms, 255, 255, 255);
            this.scene.cameras.main.once(
                Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE,
                () => resolve(),
            );
        });
    }

    /**
     * Boss-battle transition: dark horizontal bars slide in from
     * alternating sides until they cover the view. Follow with
     * `fadeToWhite()` + `clearStripes()` while the screen is white.
     */
    async stripeWipe(durationMs = 700, barCount = 10): Promise<void> {
        this.clearStripes();
        const view = this.scene.cameras.main.worldView;
        const barHeight = Math.ceil(view.height / barCount) + 1;
        const tweens: Promise<void>[] = [];

        for (let i = 0; i < barCount; i++) {
            const fromLeft = i % 2 === 0;
            const y = view.y + i * barHeight + barHeight / 2;
            const startX = fromLeft ? view.x - view.width / 2 : view.right + view.width / 2;
            const bar = this.scene.add
                .rectangle(startX, y, view.width + 4, barHeight, 0x101830)
                .setDepth(9000);
            this.stripes.push(bar);
            tweens.push(
                new Promise<void>(resolve => {
                    this.scene.tweens.add({
                        targets: bar,
                        x: view.centerX,
                        duration: durationMs,
                        delay: i * (durationMs / (barCount * 2)),
                        ease: 'Cubic.easeIn',
                        onComplete: () => resolve(),
                    });
                }),
            );
        }
        await Promise.all(tweens);
    }

    /** Remove the stripe overlay (call while the screen is faded out). */
    clearStripes(): void {
        for (const bar of this.stripes) bar.destroy();
        this.stripes = [];
    }

    /** Pop a "!" exclamation over a sprite's head. Resolves when it fades. */
    async exclaim(
        target: { x: number; y: number; displayHeight?: number },
        holdMs = 550,
    ): Promise<void> {
        this.sfx.onExclaim?.();
        const y = target.y - (target.displayHeight ?? 24) * 0.9;
        const mark = this.scene.add
            .text(target.x, y, '!', {
                fontFamily: '"Pokemon-MD", sans-serif',
                fontSize: '18px',
                color: '#fff23c',
                stroke: '#20242c',
                strokeThickness: 4,
            })
            .setOrigin(0.5, 1)
            .setScale(0)
            .setDepth(8000);

        await new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: mark,
                scale: 1,
                duration: 140,
                ease: 'Back.easeOut',
                onComplete: () => resolve(),
            });
        });
        await this.wait(holdMs);
        await new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: mark,
                alpha: 0,
                duration: 120,
                onComplete: () => {
                    mark.destroy();
                    resolve();
                },
            });
        });
    }
}
