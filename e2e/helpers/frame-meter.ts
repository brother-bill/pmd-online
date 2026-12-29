/**
 * How fast a page draws, from the outside (`perf/home-3d-frames.spec.ts`):
 * animation frames in which something was drawn with WebGL, by any canvas,
 * so Phaser's scenes and every three.js view read on one scale. A frame is
 * counted when the graphics card (or what stands in for it) has finished it:
 * asked for alone, frames pile up in its queue, and a shop that took two
 * seconds a frame read as four frames a second.
 *
 * `installFrameMeter` runs before any of the game's code (`addInitScript`)
 * and closes over nothing: Playwright serializes it into the page.
 */
export interface FrameReading {
    /** Drawn frames a second. */
    readonly fps: number;
    /** The time from one drawn frame to the next, ms. */
    readonly p50: number;
    readonly p95: number;
    readonly p99: number;
    /** The page's own thread in animation frame callbacks, ms a drawn frame (slowed with the page). */
    readonly scriptMs: number;
    /** Tasks over 50 ms in as long a window before it, and their sum. */
    readonly longTasks: number;
    readonly longTaskMs: number;
    /** A drawn frame's draw calls and triangles, instances counted. */
    readonly drawCalls: number;
    readonly triangles: number;
}

export function installFrameMeter(): void {
    let open: { at: number[]; script: number; calls: number; triangles: number } | null = null;
    let calls = 0;
    let triangles = 0;
    let script = 0;
    let tick = -1;
    let drawn: WebGLRenderingContext | WebGL2RenderingContext | null = null;
    const pixel = new Uint8Array(4);
    const close = (): void => {
        if (open && calls > 0) {
            // A pixel read back is there only once everything before it is drawn.
            drawn?.readPixels(0, 0, 1, 1, drawn.RGBA, drawn.UNSIGNED_BYTE, pixel);
            open.at.push(performance.now());
            open.calls += calls;
            open.triangles += triangles;
            open.script += script;
        }
        calls = triangles = script = 0;
    };
    const ask = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => ask(now => {
        // Every callback of one frame is handed the same time.
        if (now !== tick) {
            close();
            tick = now;
        }
        const from = performance.now();
        try {
            callback(now);
        } finally {
            script += performance.now() - from;
        }
    });
    /** Counts a draw; false while draws are left out (`__skipDraws`). */
    const count = (gl: WebGLRenderingContext, mode: number, vertices: number, instances: number): boolean => {
        drawn = gl;
        calls += 1;
        if (mode === 4) triangles += (vertices / 3) * instances;
        return !(window as unknown as { __skipDraws?: boolean }).__skipDraws;
    };
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype] as WebGL2RenderingContext[]) {
        const { drawArrays, drawElements, drawArraysInstanced, drawElementsInstanced } = proto;
        proto.drawArrays = function (mode, first, n) { if (count(this, mode, n, 1)) drawArrays.call(this, mode, first, n); };
        proto.drawElements = function (mode, n, type, offset) { if (count(this, mode, n, 1)) drawElements.call(this, mode, n, type, offset); };
        if (drawArraysInstanced) proto.drawArraysInstanced = function (mode, first, n, many) { if (count(this, mode, n, many)) drawArraysInstanced.call(this, mode, first, n, many); };
        if (drawElementsInstanced) proto.drawElementsInstanced = function (mode, n, type, offset, many) { if (count(this, mode, n, many)) drawElementsInstanced.call(this, mode, n, type, offset, many); };
    }
    (window as unknown as { __frameMeter: (ms: number) => Promise<FrameReading> }).__frameMeter = async ms => {
        // Counted before the frames, which wait for the graphics card: that wait is no task of the page's.
        let longTasks = 0;
        let longTaskMs = 0;
        const observer = new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
                longTasks += 1;
                longTaskMs += entry.duration;
            }
        });
        observer.observe({ entryTypes: ['longtask'] });
        await new Promise(resolve => setTimeout(resolve, ms));
        observer.disconnect();
        const window_ = { at: [] as number[], script: 0, calls: 0, triangles: 0 };
        // What was asked for before is not this window's.
        open = { at: [], script: 0, calls: 0, triangles: 0 };
        while (open.at.length < 2) await new Promise(resolve => setTimeout(resolve, 20));
        calls = triangles = script = 0;
        open = window_;
        await new Promise(resolve => setTimeout(resolve, ms));
        open = null;
        const frames = window_.at.length;
        const gaps = window_.at.slice(1).map((at, i) => at - window_.at[i]).sort((a, b) => a - b);
        const share = (part: number): number => Math.round(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * part))] ?? 0);
        const span = frames > 1 ? window_.at[frames - 1] - window_.at[0] : 0;
        return {
            fps: span > 0 ? Math.round(((frames - 1) * 10_000) / span) / 10 : 0,
            p50: share(0.5), p95: share(0.95), p99: share(0.99),
            scriptMs: frames ? Math.round((window_.script * 10) / frames) / 10 : 0,
            longTasks, longTaskMs: Math.round(longTaskMs),
            drawCalls: frames ? Math.round(window_.calls / frames) : 0,
            triangles: frames ? Math.round(window_.triangles / frames) : 0,
        };
    };
}
