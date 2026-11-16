/**
 * The lake's frame statistics (doc 44 §9.2, F3D-7): what `bench()` returns.
 *
 * Three-free and pure, so the numbers a probe reports are the numbers a spec
 * pins. `LakesideScene` records one interval per frame it draws while a bench
 * is open; this turns those into a rate and a spread.
 */

export interface LakeBench {
    /** Frames drawn in the window. */
    readonly frames: number;
    /** The window itself, wall-clock ms. */
    readonly wallMs: number;
    /** Frames per wall-clock second — dropped frames count against it. */
    readonly fps: number;
    /** Median and 95th-percentile frame interval, ms. */
    readonly p50Ms: number;
    readonly p95Ms: number;
    readonly worstMs: number;
    /** The drawing buffer, device pixels, as it was at the end. */
    readonly bufferPx: { readonly width: number; readonly height: number };
    /** The last frame's draw calls and triangles (three's `renderer.info`). */
    readonly drawCalls: number;
    readonly triangles: number;
}

/** Nearest-rank percentile of an ascending list; 0 for an empty one. */
export function percentile(sortedAsc: readonly number[], p: number): number {
    if (sortedAsc.length === 0) return 0;
    const rank = Math.ceil((p / 100) * sortedAsc.length) - 1;
    return sortedAsc[Math.min(sortedAsc.length - 1, Math.max(0, rank))];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function summariseBench(
    frameMs: readonly number[],
    wallMs: number,
    bufferPx: { width: number; height: number },
    drawCalls: number,
    triangles: number,
): LakeBench {
    const sorted = [...frameMs].sort((a, b) => a - b);
    return {
        frames: frameMs.length,
        wallMs: Math.round(wallMs),
        fps: wallMs > 0 ? round1((frameMs.length * 1000) / wallMs) : 0,
        p50Ms: round1(percentile(sorted, 50)),
        p95Ms: round1(percentile(sorted, 95)),
        worstMs: round1(sorted.length ? sorted[sorted.length - 1] : 0),
        bufferPx: { width: bufferPx.width, height: bufferPx.height },
        drawCalls,
        triangles,
    };
}
