import * as THREE from 'three';

import { readGpuRenderer } from '../graphics/graphics-settings';
import type { ThreeQuality, ThreeQualityBench } from './three-quality.service';
import { copyCanvasPicture } from '../rendering/canvas-snapshot';

/** The longest step one frame may hand its draw, seconds: a tab back from the background does not lurch the world. */
const MAX_FRAME_SEC = 0.1;

/** What a bench saw: the frame rate, plus what the probe prints. */
export interface ThreeStageBench extends ThreeQualityBench {
    readonly bufferPx: { readonly width: number; readonly height: number };
    readonly drawCalls: number;
}

/** The last size the stage was given: device px, the density it was read at, and the CSS px the canvas is laid out at. */
export interface ThreeStageSize {
    readonly width: number;
    readonly height: number;
    readonly dpr: number;
    readonly cssWidth: number;
    readonly cssHeight: number;
}

/** The stage's renderer: antialias off, no alpha, the fast GPU asked for. A headless spec replaces it. */
export function createStageRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
    return new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
}

/** The GPU a renderer's context runs on (`readGpuRenderer`), for Auto's first guess; '' where hidden or the context is gone. */
export function webglGpuRenderer(renderer: Pick<THREE.WebGLRenderer, 'getContext'>): string {
    try {
        return readGpuRenderer(renderer.getContext());
    } catch {
        return '';
    }
}

export interface ThreeStageOptions<Q extends string = ThreeQuality> {
    /** The lens each frame renders through; the owner places it in `draw`. */
    readonly camera: THREE.Camera;
    /**
     * One frame's work before the render: `dtSec` is the time since the last
     * frame, clamped to 0.1 s, and `nowMs` the RAF clock.
     */
    readonly draw: (dtSec: number, nowMs: number) => void;
    /**
     * Is this animation frame due a draw? Asked first on every frame, with
     * the RAF clock. A frame that is not due skips `draw`, the render and
     * the frame count (`frameCount`, every open bench), so the canvas keeps
     * the last frame drawn and the next drawn frame's `dtSec` runs from the
     * last drawn one. The fps cap's gate: `nowMs => frameCap.due(nowMs)`
     * (`GraphicsFrameCap`, Settings → Video's `fpsCap`). Absent, every
     * frame is due.
     */
    readonly frameDue?: (nowMs: number) => boolean;
    /**
     * The frame's render, after `draw`, when the owner draws through a chain
     * of its own (a post chain, `stage-post.ts`), which renders the scene
     * itself or hands it back to `renderer.render`. Absent, the scene goes
     * straight to the canvas through `camera`.
     */
    readonly render?: (dtSec: number) => void;
    /**
     * A frame threw. The loop has already stopped (no next frame is asked
     * for), so the owner reports it and takes the same way out as a lost
     * context; called once.
     */
    readonly onFrameError: (error: unknown) => void;
    /** The browser took the context; its default (no restore) is already prevented. */
    readonly onContextLost: () => void;
    /**
     * The device pixel ratio each quality may draw at, at most. Absent, or
     * when `pixelRatio` is given, it caps nothing.
     */
    readonly maxDevicePixelRatio?: Readonly<Record<Q, number>>;
    /**
     * The owner's own rule for the pixel ratio to draw at, given the
     * device's (a video preset's render scale under the player's cap,
     * `graphicsPixelRatio`). Read at every `resize`; `refit` re-reads it.
     * Absent, the device's ratio under `maxDevicePixelRatio`'s cap.
     */
    readonly pixelRatio?: (devicePixelRatio: number, quality: Q) => number;
    readonly quality: Q;
    /**
     * The owner's own GPU boundary, when it keeps one for its headless specs;
     * otherwise `createRenderer` is the seam.
     */
    readonly createRenderer?: (canvas: HTMLCanvasElement) => THREE.WebGLRenderer;
}

/**
 * The renderer lifecycle every 3D view shares (doc 67 §3.1, B3D-1): one
 * `WebGLRenderer` on the view's own canvas, a RAF loop while it is up, the
 * bench the probe reads, the density cap per quality, and
 * `dispose()` that frees the renderer and then `forceContextLoss()`es, so a
 * phone that opens a view ten times does not keep ten contexts.
 *
 * It owns the `scene` it renders; the owner fills it, places its camera in
 * `draw`, and frees what it built before it disposes the stage.
 */
export class ThreeStage<Q extends string = ThreeQuality> {
    readonly renderer: THREE.WebGLRenderer;
    readonly scene = new THREE.Scene();
    /** The drawing buffer, device px, as of the last resize: a billboard's `viewportPx`. */
    readonly viewport = new THREE.Vector2(1, 1);
    private raf = 0;
    private lastMs = 0;
    private frames = 0;
    /** Each open bench owns a window, removed on completion or disposal. */
    private readonly benches = new Map<ReturnType<typeof setTimeout>, {
        frames: number;
        readonly resolve: (bench: ThreeStageBench | null) => void;
    }>();
    private _quality: Q;
    private lastSize: ThreeStageSize | null = null;
    private disposed = false;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly options: ThreeStageOptions<Q>,
    ) {
        this._quality = options.quality;
        this.renderer = options.createRenderer ? options.createRenderer(canvas) : this.createRenderer(canvas);
        // The context exists from here: free it before rethrowing.
        try {
            this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        } catch (error) {
            this.dispose();
            throw error;
        }
        canvas.addEventListener('webglcontextlost', this.contextLost, false);
    }

    /** The GPU boundary; headless specs keep the real frame loop, bench and sizing. */
    protected createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
        return createStageRenderer(canvas);
    }

    get isDisposed(): boolean {
        return this.disposed;
    }

    get quality(): Q {
        return this._quality;
    }

    /** The last size `resize` took, or null before the first. */
    get size(): ThreeStageSize | null {
        return this.lastSize;
    }

    start(): void {
        if (this.raf || this.disposed) return;
        this.lastMs = performance.now();
        this.raf = requestAnimationFrame(this.frame);
    }

    /**
     * `width`/`height` in device pixels; the pixel ratio is the owner's rule
     * (`pixelRatio`), else the quality's cap. The size taken, or null when
     * nothing was sized (disposed, or an empty box).
     */
    resize(width: number, height: number, dpr: number): ThreeStageSize | null {
        if (this.disposed || width <= 0 || height <= 0) return null;
        const devicePixelRatio = Number.isFinite(dpr) ? Math.max(1, dpr) : 1;
        const cssWidth = Math.max(1, width / devicePixelRatio);
        const cssHeight = Math.max(1, height / devicePixelRatio);
        const size: ThreeStageSize = { width, height, dpr: devicePixelRatio, cssWidth, cssHeight };
        this.lastSize = size;
        this.renderer.setPixelRatio(this.pixelRatioFor(devicePixelRatio));
        this.renderer.setSize(cssWidth, cssHeight, false);
        this.renderer.getDrawingBufferSize(this.viewport);
        return size;
    }

    /**
     * Size the drawing buffer again at the last size, for a pixel-ratio
     * rule whose inputs moved (a new preset, a new cap). Nothing before the
     * first `resize`.
     */
    refit(): ThreeStageSize | null {
        const size = this.lastSize;
        return size ? this.resize(size.width, size.height, size.dpr) : null;
    }

    private pixelRatioFor(devicePixelRatio: number): number {
        const rule = this.options.pixelRatio;
        if (rule) {
            const ratio = rule(devicePixelRatio, this._quality);
            return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
        }
        const cap = this.options.maxDevicePixelRatio?.[this._quality];
        return cap === undefined ? devicePixelRatio : Math.min(cap, devicePixelRatio);
    }

    /** A new quality re-sizes the drawing buffer at its cap; the owner changes what the scene draws. */
    setQuality(quality: Q): void {
        if (this.disposed || quality === this._quality) return;
        this._quality = quality;
        this.refit();
    }

    frameCount(): number {
        return this.frames;
    }

    /**
     * The picture as it stands, rendered once more (the owner's `render`,
     * else the scene through its camera, with no `draw` and no frame
     * counted) and copied in the same task (`copyCanvasPicture` says why it
     * must be). Null once disposed, or where it cannot be read.
     */
    snapshot(): HTMLCanvasElement | null {
        if (this.disposed) return null;
        try {
            if (this.options.render) this.options.render(0);
            else this.renderer.render(this.scene, this.options.camera);
        } catch {
            return null;
        }
        return copyCanvasPicture(this.canvas);
    }

    /** `webglGpuRenderer` of this stage's renderer. */
    gpuRenderer(): string {
        return webglGpuRenderer(this.renderer);
    }

    /** Frame times against wall time, for the probe and the test API. Renderer-only. */
    bench(ms: number): Promise<ThreeStageBench | null> {
        if (this.disposed) return Promise.resolve(null);
        const from = performance.now();
        return new Promise(resolve => {
            const sample = { frames: 0, resolve };
            const timer = setTimeout(() => {
                this.benches.delete(timer);
                const wallMs = performance.now() - from;
                const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
                resolve({
                    frames: sample.frames,
                    fps: wallMs > 0 ? Math.round((sample.frames * 10_000) / wallMs) / 10 : 0,
                    bufferPx: { width: buffer.x, height: buffer.y },
                    drawCalls: this.renderer.info.render.calls,
                });
            }, Math.max(0, ms));
            this.benches.set(timer, sample);
        });
    }

    /** Stops the loop, settles every open bench with null, and frees the renderer and its context. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        for (const [timer, sample] of this.benches) {
            clearTimeout(timer);
            sample.resolve(null);
        }
        this.benches.clear();
        this.canvas.removeEventListener('webglcontextlost', this.contextLost);
        this.renderer.dispose();
        // An owner's headless renderer may carry no render lists.
        (this.renderer as { renderLists?: Pick<THREE.WebGLRenderer['renderLists'], 'dispose'> }).renderLists?.dispose();
        this.renderer.forceContextLoss();
        this.scene.clear();
    }

    /**
     * One animation frame. The next one is asked for only after this one
     * drew, and a throw is handed to `onFrameError` rather than escaping:
     * an uncaught throw here used to end the loop in silence, with Phaser
     * still headless and hidden behind a frozen room.
     */
    private readonly frame = (nowMs: number): void => {
        if (this.disposed) return;
        this.raf = 0;
        try {
            this.tick(nowMs);
        } catch (error) {
            this.options.onFrameError(error);
            return;
        }
        if (!this.disposed) this.raf = requestAnimationFrame(this.frame);
    };

    private tick(nowMs: number): void {
        // A frame not due leaves `lastMs` on the last drawn one, so the next draw takes its seconds.
        if (this.options.frameDue && !this.options.frameDue(nowMs)) return;
        const dt = Math.min(MAX_FRAME_SEC, Math.max(0, nowMs - this.lastMs) / 1000);
        this.lastMs = nowMs;
        for (const sample of this.benches.values()) sample.frames += 1;
        this.options.draw(dt, nowMs);
        if (this.options.render) this.options.render(dt);
        else this.renderer.render(this.scene, this.options.camera);
        this.frames += 1;
    }

    private readonly contextLost = (event: Event): void => {
        event.preventDefault();
        this.options.onContextLost();
    };
}
