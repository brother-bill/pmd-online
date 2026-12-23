import { webglGpuRenderer, type LiveRenderer } from '../../../../shared/lib/graphics/graphics-settings';

/** The FPS and the frame time are over the newest second of frames. */
const RATE_WINDOW_MS = 1000;
/** The 1% low is over the last five seconds of frames. */
const LOW_WINDOW_MS = 5000;
/** A 3D view that has drawn nothing for this long is not what is on screen. */
const VIEW_IDLE_MS = 1000;

/** What the 3D view on screen draws. */
export interface PerformanceView {
    /** Per drawn frame, every pass counted: the picture, the shadow map, ambient occlusion and bloom. */
    readonly triangles: number;
    readonly drawCalls: number;
    /** The drawing buffer, px. */
    readonly width: number;
    readonly height: number;
    /** The graphics card, or '' where the browser hides it. */
    readonly gpu: string;
}

export interface PerformanceReading {
    readonly fps: number;
    /** The mean time between frames, ms. */
    readonly frameMs: number;
    /** The frame rate of the slowest 1% of the last seconds' frames (at least the one slowest). */
    readonly lowFps: number;
    /** Null while no 3D view is drawing: a 2D scene. */
    readonly view: PerformanceView | null;
}

/**
 * The performance overlay's arithmetic, with no clock and no DOM of its
 * own: the overlay calls `frame` once per animation frame while it is
 * shown, and `read` about twice a second.
 *
 * **Whole-frame counts.** three clears `renderer.info` at every `render`
 * call, so after a frame of several passes only the last is left. While a
 * renderer is sampled its `autoReset` is off and `frame` clears the
 * counters instead, once per animation frame, so each step holds exactly
 * what one frame drew. `stop` hands `autoReset` back. (A view's own
 * `bench()` reads the same counters, so its draw calls are not to be
 * trusted while the overlay is up; its frame rate is.)
 *
 * **Which frames count.** With a 3D view up, the frames that view drew: the
 * player's frame rate cap skips animation frames, and those are not frames
 * anyone saw. With none, every animation frame, which is Phaser's own.
 */
export class PerformanceSampler {
    private readonly sampled = new Set<LiveRenderer>();
    /** Times between counted frames, ms, oldest first; `LOW_WINDOW_MS` of them. */
    private intervals: number[] = [];
    private intervalSum = 0;
    private lastCountedMs: number | null = null;
    private lastDrawMs: number | null = null;
    private drawing: LiveRenderer | null = null;
    /** Summed since the last `read`. */
    private frames = 0;
    private calls = 0;
    private triangles = 0;
    /** The last read's counts, kept for a refresh no frame landed in. */
    private perFrame = { calls: 0, triangles: 0 };
    private gpu: { readonly renderer: LiveRenderer; readonly name: string } | null = null;

    /** One animation frame at `nowMs`, over the renderers of the 3D views up now. */
    frame(nowMs: number, renderers: ReadonlySet<LiveRenderer>): void {
        let calls = 0;
        let triangles = 0;
        for (const renderer of renderers) {
            const { info } = renderer;
            if (!this.sampled.has(renderer)) {
                // What its counters hold now is one pass, or a frame half drawn.
                this.sampled.add(renderer);
                info.autoReset = false;
            } else if (info.render.calls > 0) {
                calls += info.render.calls;
                triangles += info.render.triangles;
                this.drawing = renderer;
            }
            info.reset();
        }
        for (const renderer of this.sampled) {
            if (!renderers.has(renderer)) this.sampled.delete(renderer);
        }

        const was3d = this.lastDrawMs !== null;
        if (calls > 0) this.lastDrawMs = nowMs;
        else if (this.lastDrawMs !== null && (!this.sampled.size || nowMs - this.lastDrawMs > VIEW_IDLE_MS)) this.lastDrawMs = null;
        const is3d = this.lastDrawMs !== null;
        // One view's frame times say nothing about the next one's.
        if (is3d !== was3d) this.restart();
        if (is3d && calls === 0) return;

        if (this.lastCountedMs !== null) this.push(nowMs - this.lastCountedMs);
        this.lastCountedMs = nowMs;
        this.frames += 1;
        this.calls += calls;
        this.triangles += triangles;
    }

    /** The numbers as they stand, or null before two frames were counted. */
    read(): PerformanceReading | null {
        if (this.frames > 0) this.perFrame = { calls: this.calls / this.frames, triangles: this.triangles / this.frames };
        this.frames = this.calls = this.triangles = 0;
        if (!this.intervals.length) return null;

        let recentMs = 0;
        let recent = 0;
        for (let i = this.intervals.length - 1; i >= 0 && recentMs < RATE_WINDOW_MS; i -= 1) {
            recentMs += this.intervals[i];
            recent += 1;
        }
        const slowest = [...this.intervals].sort((a, b) => b - a).slice(0, Math.max(1, Math.round(this.intervals.length / 100)));
        const slowMs = slowest.reduce((sum, ms) => sum + ms, 0) / slowest.length;
        return {
            fps: (recent * 1000) / recentMs,
            frameMs: recentMs / recent,
            lowFps: 1000 / slowMs,
            view: this.lastDrawMs !== null && this.drawing ? this.viewOf(this.drawing) : null,
        };
    }

    /** Forget the frame times: the page was hidden, and the gap is not a slow frame. */
    restart(): void {
        this.intervals = [];
        this.intervalSum = 0;
        this.lastCountedMs = null;
        this.frames = this.calls = this.triangles = 0;
    }

    /** Give every renderer its own counting back, and let go of them. */
    stop(): void {
        for (const renderer of this.sampled) renderer.info.autoReset = true;
        this.sampled.clear();
        this.drawing = null;
        this.gpu = null;
        this.lastDrawMs = null;
        this.restart();
    }

    private push(ms: number): void {
        // Two callbacks in one frame's time stamp are one frame.
        if (ms <= 0) return;
        this.intervals.push(ms);
        this.intervalSum += ms;
        while (this.intervals.length > 1 && this.intervalSum - this.intervals[0] >= LOW_WINDOW_MS) {
            this.intervalSum -= this.intervals.shift() ?? 0;
        }
    }

    private viewOf(renderer: LiveRenderer): PerformanceView {
        // Asked of the context once a view: it is a call into the driver.
        if (this.gpu?.renderer !== renderer) this.gpu = { renderer, name: gpuName(webglGpuRenderer(renderer)) };
        const { width, height } = renderer.domElement;
        return {
            triangles: Math.round(this.perFrame.triangles),
            drawCalls: Math.round(this.perFrame.calls),
            width,
            height,
            gpu: this.gpu.name,
        };
    }
}

/**
 * The card's name out of the string a browser gives:
 * `ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)`
 * is `NVIDIA GeForce RTX 3070`. A string of any other shape is itself.
 */
export function gpuName(raw: string): string {
    const angle = /^ANGLE \([^,]+, (.+), [^,]*\)$/.exec(raw);
    if (!angle) return raw;
    return angle[1].replace(/ Direct3D.*$/, '').replace(/ \(0x[0-9a-f]+\)/i, '');
}
