import { GraphicsFpsWatchdog, GraphicsFrameProbe, type GraphicsDevice } from '../../../shared/lib/graphics/graphics-settings';
import type { GraphicsSettingsService, GraphicsStepDown } from './graphics-settings.service';

/** The parts of the store a run reads and writes: a spec hands in its own. */
export type GraphicsAutoStore = Pick<
    GraphicsSettingsService,
    'mode' | 'campLimits' | 'autoWanted' | 'device' | 'noteSoftwareRenderer' | 'recordAutoGuess' | 'recordAutoProbe' | 'autoStepDown'
>;

/**
 * Auto, for one 3D view's life (#3531), fed the view's drawn frames:
 *
 * 1. `begin(gpu)` as the view starts drawing: with no verdict on this
 *    device yet, Auto guesses from the GPU string the view's context tells.
 *    A software rasteriser's verdict is the `software` row at once, with
 *    no probe (`noteSoftwareRenderer`).
 * 2. The probe: frames 20 to 80 of this view are timed once
 *    (`GraphicsFrameProbe`), and the verdict steps once on the rate.
 * 3. Then the watch, for as long as the view is up and the player is on
 *    Auto: ten seconds under 45 fps steps Auto down a preset
 *    (`GraphicsFpsWatchdog`), and `onStepDown` hears it, told to say so the
 *    first time on this device. The watch starts again after each step, so
 *    a view that is still slow steps again ten seconds later, down to Low.
 *
 * The store's `settings` signal moves with each verdict, and the view's
 * effect applies it, so nothing here touches a renderer.
 */
export class GraphicsAutoRun {
    private probe: GraphicsFrameProbe | null = null;
    private readonly watchdog = new GraphicsFpsWatchdog();
    private device: GraphicsDevice | null = null;
    private running = false;

    constructor(
        private readonly store: GraphicsAutoStore,
        private readonly onStepDown: (step: GraphicsStepDown) => void,
    ) {}

    /** The view is drawing, on a context that tells `gpu`. */
    begin(gpu: string): void {
        this.running = true;
        this.device = this.store.device(gpu);
        this.store.noteSoftwareRenderer(this.device);
        this.watchdog.reset();
        this.startProbe();
    }

    /** One drawn frame, at `nowMs`. */
    frame(nowMs: number): void {
        if (!this.running || this.store.mode() !== 'auto') {
            this.probe = null;
            return;
        }
        // Auto chosen (or reset) while the view is up measures from here.
        if (!this.probe) this.startProbe();
        if (this.probe) {
            const fps = this.probe.frame(nowMs);
            if (fps === null) return;
            this.probe = null;
            if (this.device && this.store.autoWanted()) this.store.recordAutoProbe(fps, this.device);
            // The probe's step has just changed what is drawn: the watch starts from it.
            this.watchdog.reset();
            return;
        }
        if (!GraphicsFpsWatchdog.watches(this.store.campLimits().fpsCap)) {
            this.watchdog.reset();
            return;
        }
        if (!this.watchdog.frame(nowMs)) return;
        const step = this.store.autoStepDown();
        if (step) this.onStepDown(step);
    }

    /** Guess and start the probe, if Auto has no verdict on this device yet. */
    private startProbe(): void {
        if (!this.device || !this.store.autoWanted()) return;
        this.store.recordAutoGuess(this.device);
        this.probe = new GraphicsFrameProbe();
    }

    /** The view is closing or lost its renderer. */
    stop(): void {
        this.running = false;
        this.probe = null;
        this.watchdog.reset();
    }
}
