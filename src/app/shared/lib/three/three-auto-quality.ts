import { autoThreeQuality, type ThreeQualityBench, type ThreeQualitySettingService } from './three-quality.service';

/** A scene that can time its own frames for a while (`LakesideScene.bench`, `Cafe3dScene.bench`). */
export interface BenchableScene {
    bench(sampleMs: number): Promise<ThreeQualityBench | null>;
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
        if (!scene() || this.measuring || !this.wanted()) return;
        this.measuring = true;
        this.timer = setTimeout(() => {
            this.timer = null;
            const current = scene();
            if (!current || !this.wanted()) {
                this.measuring = false;
                return;
            }
            void current.bench(this.config.sampleMs).then(bench => {
                this.measuring = false;
                if (bench && this.setting.mode() === 'auto') {
                    this.setting.recordAuto(autoThreeQuality(bench, this.config.minFps));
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
