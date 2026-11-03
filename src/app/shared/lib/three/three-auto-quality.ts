import { isSoftwareRenderer } from '../rendering/software-renderer';
import { autoThreeQuality, type ThreeQuality, type ThreeQualityBench, type ThreeQualitySettingService } from './three-quality.service';

/** A scene that can time its own frames for a while (`LakesideScene.bench`). */
export interface BenchableScene {
    bench(sampleMs: number): Promise<ThreeQualityBench | null>;
    /** The GPU string its context tells (`readGpuRenderer`), '' where the browser hides it. */
    gpuRenderer?(): string;
}

export interface ThreeAutoQualityConfig {
    /** Let the scene settle (textures, first sprites) before timing it. */
    readonly warmupMs: number;
    readonly sampleMs: number;
    /** Below this at Full, Auto steps down to Light. */
    readonly minFps: number;
}

/**
 * Auto's measurement (doc 44 D9, doc 48): let the view settle, bench its
 * first seconds at Full, and record the verdict for the session — once,
 * whichever 3D view gets there first. Nothing while a choice is pinned, or
 * once a verdict exists, and nothing for a scene that has gone by the time
 * the warm-up ends.
 */
export class ThreeAutoQuality {
    private timer: ReturnType<typeof setTimeout> | null = null;
    private measuring = false;

    constructor(
        private readonly setting: Pick<ThreeQualitySettingService, 'mode' | 'autoPicked' | 'recordAuto'>,
        private readonly config: ThreeAutoQualityConfig,
    ) {}

    /**
     * Measure if Auto still wants a verdict. `scene` is read now and again
     * when the warm-up ends, so a view that tore its scene down meanwhile
     * measures nothing.
     */
    measure(scene: () => BenchableScene | null): void {
        const now = scene();
        if (!now || this.measuring || !this.wanted()) return;
        // A software rasteriser is Light before it draws anything at Full
        // (`guessGraphicsPreset`'s first rule): CI's `--disable-gpu`
        // SwiftShader drew the Forest camp's first Full frame and no second
        // one in ten seconds (build-sites 41583704764).
        if (isSoftwareRenderer({ canvasFallback: false, rendererName: now.gpuRenderer?.() ?? '' })) {
            this.setting.recordAuto('light');
            return;
        }
        this.measuring = true;
        this.timer = setTimeout(() => {
            this.timer = null;
            const current = scene();
            if (!current || !this.wanted()) {
                this.measuring = false;
                return;
            }
            const wasHidden = watchHidden();
            void current.bench(this.config.sampleMs).then(bench => {
                this.measuring = false;
                const hidden = wasHidden();
                if (bench && this.setting.mode() === 'auto') {
                    this.setting.recordAuto(autoVerdict(bench, this.config.minFps, hidden));
                }
            });
        }, this.config.warmupMs);
    }

    /** The view is closing or lost its renderer: drop a pending warm-up. */
    cancel(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
        this.measuring = false;
    }

    private wanted(): boolean {
        return this.setting.mode() === 'auto' && this.setting.autoPicked() === null;
    }
}

/**
 * Auto's verdict on one bench window. `autoThreeQuality` reads a window with
 * no frame as no measurement and keeps Full, which is right for a hidden tab
 * (the browser stops animation frames there). On a page that stayed VISIBLE,
 * a whole window without one frame is a device under half a frame a second
 * at Full, and it steps down like any other under `minFps`. Before, the
 * slowest devices were the ones Auto never stepped down: CI's software GL
 * (`--disable-gpu`) drew the Forest camp's first Full frame and no second
 * one in ten seconds (build-sites 41583704764).
 */
export function autoVerdict(bench: ThreeQualityBench, minFps: number, hidden: boolean): ThreeQuality {
    if (bench.frames === 0 && !hidden) return 'light';
    return autoThreeQuality(bench, minFps);
}

/** Watch the page from now on; the returned read says whether it was hidden at any point, and stops watching. */
function watchHidden(doc: Document | undefined = globalThis.document): () => boolean {
    if (!doc) return () => false;
    let hidden = doc.visibilityState === 'hidden';
    const seen = (): void => {
        if (doc.visibilityState === 'hidden') hidden = true;
    };
    doc.addEventListener('visibilitychange', seen);
    return () => {
        doc.removeEventListener('visibilitychange', seen);
        return hidden || doc.visibilityState === 'hidden';
    };
}
