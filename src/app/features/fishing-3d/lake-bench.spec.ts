import { describe, expect, it } from 'vitest';
import { percentile, summariseBench } from './lake-bench';

describe('lake bench', () => {
    it('takes nearest-rank percentiles', () => {
        const sorted = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
        expect(percentile(sorted, 50)).toBe(50);
        expect(percentile(sorted, 95)).toBe(100);
        expect(percentile([], 50)).toBe(0);
    });

    it('counts frames against the wall clock, so a dropped frame costs fps', () => {
        const bench = summariseBench([16, 17, 16, 50], 100, { width: 640, height: 360 }, 30, 12_000);
        expect(bench.frames).toBe(4);
        expect(bench.fps).toBe(40);
        expect(bench.p50Ms).toBe(16);
        expect(bench.worstMs).toBe(50);
        expect(bench.bufferPx).toEqual({ width: 640, height: 360 });
        expect(bench.drawCalls).toBe(30);
    });

    it('reports nothing drawn as zero, not NaN', () => {
        const bench = summariseBench([], 0, { width: 1, height: 1 }, 0, 0);
        expect(bench.fps).toBe(0);
        expect(bench.p95Ms).toBe(0);
    });
});
