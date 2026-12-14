import type Phaser from 'phaser';
import { lightScene, type StagedLight, type StoryLight } from '../../../story/scenes/story-staging';
import { BALANCE } from '../../../../shared/config/balance.config';
import { cameraRumbleShape, type CameraRumbleStrength } from '../../../../shared/lib/rendering/camera-rumble-curve';
import { playCameraRumble, type RumbleCamera } from '../../../../shared/lib/rendering/camera-rumble';

/**
 * The square's repeat stutter, drawn (doc 70 §3 A3-0a, §14 item 3; whether
 * and when a visit gets one is `square-stutter.ts`). A short version of
 * A3-0a's opening: the day grade jumps to dusk, dawn and night
 * (`lightScene`, each held `gradeMs` with `gapMs` of the square's own light
 * between), then the square's own light again, with one camera `rumble` as
 * it starts. Under reduced motion it is one held dusk grade for the same
 * span, with no flicker and no rumble, as A3-0a does.
 *
 * Presentation only: nothing on the wire, no draw from any stream. The
 * steps run on the scene's clock; `cancel()` takes the grade down at once,
 * and `interrupted()` (a scene or a dialog came up) ends it at the next step.
 */

export interface SquareStutterStep {
    /** The grade over the square for this step; `day` is the square's own light. */
    readonly light: StoryLight;
    readonly ms: number;
}

export interface SquareStutterLookTuning {
    readonly gradeMs: number;
    readonly gapMs: number;
    readonly rumble: CameraRumbleStrength | null;
}

/** What the stutter shows, in order. */
export function squareStutterSteps(reducedMotion: boolean, look: SquareStutterLookTuning = BALANCE.squareStutter.look): SquareStutterStep[] {
    const flicker: SquareStutterStep[] = [
        { light: 'dusk', ms: look.gradeMs },
        { light: 'day', ms: look.gapMs },
        { light: 'dawn', ms: look.gradeMs },
        { light: 'day', ms: look.gapMs },
        { light: 'night', ms: look.gradeMs },
    ];
    if (!reducedMotion) return flicker;
    return [{ light: 'dusk', ms: flicker.reduce((sum, step) => sum + step.ms, 0) }];
}

export interface SquareStutterOptions {
    reducedMotion: boolean;
    /** Checked before each step: true ends the stutter there (a scene or a dialog came up). */
    interrupted?: () => boolean;
    look?: SquareStutterLookTuning;
}

export interface SquareStutterHandle {
    /** Settles when the square's own light is back: played out, interrupted or cancelled. */
    readonly done: Promise<'played' | 'interrupted' | 'cancelled'>;
    /** Take the grade down now (the square is left). */
    cancel(): void;
}

/** Play one stutter over `scene`'s main camera. */
export function playSquareStutter(scene: Phaser.Scene, opts: SquareStutterOptions): SquareStutterHandle {
    const look = opts.look ?? BALANCE.squareStutter.look;
    const steps = squareStutterSteps(opts.reducedMotion, look);
    let light: StagedLight | null = null;
    let timer: Phaser.Time.TimerEvent | null = null;
    let finish!: (how: 'played' | 'interrupted' | 'cancelled') => void;
    let ended = false;
    const done = new Promise<'played' | 'interrupted' | 'cancelled'>(resolve => (finish = resolve));

    const end = (how: 'played' | 'interrupted' | 'cancelled') => {
        if (ended) return;
        ended = true;
        timer?.remove(false);
        timer = null;
        light?.destroy();
        light = null;
        finish(how);
    };

    const step = (index: number) => {
        light?.destroy();
        light = null;
        if (index >= steps.length) return end('played');
        if (opts.interrupted?.()) return end('interrupted');
        const { light: grade, ms } = steps[index];
        light = lightScene(scene, grade, { reducedMotion: opts.reducedMotion });
        timer = scene.time.delayedCall(ms, () => step(index + 1));
    };

    if (opts.interrupted?.()) {
        end('interrupted');
    } else {
        if (!opts.reducedMotion && look.rumble) rumble(scene, look.rumble);
        step(0);
    }
    return { done, cancel: () => end('cancelled') };
}

function rumble(scene: Phaser.Scene, strength: CameraRumbleStrength): void {
    const camera = scene.cameras?.main as unknown as RumbleCamera | undefined;
    if (!camera?.shake) return;
    playCameraRumble(camera, cameraRumbleShape(strength));
}
