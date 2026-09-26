import { describe, expect, it } from 'vitest';
import { summariseCafe3dBench } from './cafe-3d-bench';

describe('café 3D phone bench', () => {
    it('counts dropped frames against wall time and reports the drawing buffer', () => {
        const bench = summariseCafe3dBench([16, 17, 16, 50], 100, { width: 390, height: 844 }, 12, 4_000);
        expect(bench.frames).toBe(4);
        expect(bench.fps).toBe(40);
        expect(bench.p50Ms).toBe(16);
        expect(bench.p95Ms).toBe(50);
        expect(bench.worstMs).toBe(50);
        expect(bench.bufferPx).toEqual({ width: 390, height: 844 });
        expect(bench.drawCalls).toBe(12);
        expect(bench.triangles).toBe(4_000);
    });

    it('reports an empty sample without inventing a frame rate', () => {
        const bench = summariseCafe3dBench([], 0, { width: 1, height: 1 }, 0, 0);
        expect(bench.fps).toBe(0);
        expect(bench.p95Ms).toBe(0);
    });
});
