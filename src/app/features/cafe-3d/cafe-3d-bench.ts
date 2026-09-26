/** Frame statistics exposed by the café's phone/performance probe. */
export interface Cafe3dBench {
    readonly frames: number;
    readonly wallMs: number;
    readonly fps: number;
    readonly p50Ms: number;
    readonly p95Ms: number;
    readonly worstMs: number;
    readonly bufferPx: { readonly width: number; readonly height: number };
    readonly drawCalls: number;
    readonly triangles: number;
}

function percentile(sortedAsc: readonly number[], p: number): number {
    if (sortedAsc.length === 0) return 0;
    const rank = Math.ceil((p / 100) * sortedAsc.length) - 1;
    return sortedAsc[Math.min(sortedAsc.length - 1, Math.max(0, rank))];
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

export function summariseCafe3dBench(
    frameMs: readonly number[],
    wallMs: number,
    bufferPx: { width: number; height: number },
    drawCalls: number,
    triangles: number,
): Cafe3dBench {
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
