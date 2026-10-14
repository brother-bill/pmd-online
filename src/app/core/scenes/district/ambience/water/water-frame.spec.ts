import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { ZoneAmbienceSpec, ZoneWaterRegion } from '../../../../../shared/lib/zones/zone-ambience-contract';
import { bakeWaterFrame, flowWaterPhase, normalizedWaterDirection, waterFrameIndex, wrapWater } from './water-frame';
import { waterShimmerFrame } from '../../district-water-shimmer';
import { rasterWaterRegions } from './water-regions';

export const rectangle = (x: number, y: number, w: number, h: number) => [
    { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];
export const specFor = (water: readonly ZoneWaterRegion[]): ZoneAmbienceSpec => ({
    version: 1, slug: 'test', painting: { width: 8, height: 8 }, water,
});
export const pixels = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(128) };
const river: ZoneWaterRegion = { id: 'river', kind: 'flowing', outline: rectangle(1, 1, 6, 6), direction: { x: 3, y: 4 }, speed: 2 };

describe('pure water frames', () => {
    it('normalizes direction and moves crests with its sign, including wrapping', () => {
        expect(normalizedWaterDirection({ x: 3, y: 4 })).toEqual({ x: 0.6, y: 0.8 });
        expect(flowWaterPhase(2, 0, { x: 10, y: 0 }, 2, 12)).toBe(0);
        expect(flowWaterPhase(-2, 0, { x: -1, y: 0 }, 2, 12)).toBe(0);
        expect(flowWaterPhase(2, 0, { x: 1, y: 0 }, 3, 12)).toBeCloseTo(11 / 12);
        expect(flowWaterPhase(6, 7, river.direction, 2, 12)).toBeCloseTo(flowWaterPhase(6, 7, { x: 30, y: 40 }, 2, 12));
        expect(wrapWater(-1, 8)).toBe(7);
        expect(waterFrameIndex(6000, river)).toBe(0);
    });
    it('uses elapsed time independently of delta partitions', () => {
        const partitions = [20, 180, 40, 500, 30];
        expect(waterFrameIndex(partitions.reduce((sum, delta) => sum + delta, 0), river)).toBe(waterFrameIndex(770, river));
    });
    it('keeps every frame transparent outside the destination polygon and holes', () => {
        const region = { ...river, holes: [rectangle(3, 3, 2, 2)] };
        const raster = rasterWaterRegions(specFor([region]))[0];
        for (let frame = 0; frame < BALANCE.zoneAmbience.water.frameCount; frame++) {
            const out = bakeWaterFrame(pixels, raster, frame);
            expect(out[(2 * 6 + 2) * 4 + 3]).toBe(0);
            expect(out[3]).toBeGreaterThan(0);
        }
        expect(bakeWaterFrame(pixels, raster, 0)).toEqual(bakeWaterFrame(pixels, raster, BALANCE.zoneAmbience.water.frameCount));
        expect(bakeWaterFrame(pixels, raster, 0)).not.toEqual(bakeWaterFrame(pixels, raster, 4));
    });
    it('keeps triangular land pixels transparent and preserves the still shimmer formula', () => {
        const pool: ZoneWaterRegion = { id: 'pool', kind: 'still', outline: [{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 1, y: 7 }] };
        const raster = rasterWaterRegions(specFor([pool]))[0];
        const frame = bakeWaterFrame(pixels, raster, 4);
        expect(frame).toEqual(waterShimmerFrame(pixels, raster.mask, [128, 128, 128], 3));
        const bounds = raster.mask.bounds!;
        for (let y = 0; y < bounds.h; y++) for (let x = 0; x < bounds.w; x++) {
            if (!raster.mask.data[(y + bounds.y) * 8 + x + bounds.x]) expect(frame[(y * bounds.w + x) * 4 + 3]).toBe(0);
        }
    });
    it('places falling foam in the authored foot and responds to falling height', () => {
        const fall: ZoneWaterRegion = { id: 'fall', kind: 'falling', outline: rectangle(1, 1, 6, 6), height: 6, footBand: rectangle(1, 5, 6, 2) };
        const raster = rasterWaterRegions(specFor([fall]))[0];
        expect(raster.foot[5 * 8 + 1]).toBe(1);
        expect(raster.foot[4 * 8 + 1]).toBe(0);
        const taller = rasterWaterRegions(specFor([{ ...fall, height: 60 }]))[0];
        expect(bakeWaterFrame(pixels, raster, 0)).not.toEqual(bakeWaterFrame(pixels, taller, 0));
    });
});

describe('authored raster regions', () => {
    it('uses kind precedence and later authored order for equal kinds', () => {
        const still: ZoneWaterRegion = { id: 'pool', kind: 'still', outline: rectangle(0, 0, 8, 8) };
        const later = { ...river, id: 'later', outline: rectangle(2, 2, 2, 2) };
        const rasters = rasterWaterRegions(specFor([river, still, later]));
        expect(rasters.map(raster => raster.region.id)).toEqual(['pool', 'river', 'later']);
        expect(rasters[0].mask.data[9]).toBe(0);
        expect(rasters[1].mask.data[18]).toBe(0);
        expect(rasters[2].mask.data[18]).toBe(1);
    });
    it('uses inward foam, includes holes by default, and leaves map-edge outlets open', () => {
        const pool: ZoneWaterRegion = { id: 'pool', kind: 'still', outline: rectangle(0, 0, 8, 8), holes: [rectangle(3, 3, 2, 2)], shoreFoam: true };
        const raster = rasterWaterRegions(specFor([pool]))[0];
        expect(raster.shore[3 * 8 + 2]).toBe(1);
        expect(raster.shore[3 * 8 + 3]).toBe(0);
        expect(raster.shore[0]).toBe(0);
        expect(rasterWaterRegions(specFor([pool]), ['pool'])[0].shore.every(value => value === 0)).toBe(true);
    });
    it('does not turn seams between two water regions into shorelines', () => {
        const a: ZoneWaterRegion = { id: 'a', kind: 'still', outline: rectangle(0, 0, 4, 8), shoreFoam: true };
        const b: ZoneWaterRegion = { ...a, id: 'b', outline: rectangle(4, 0, 4, 8) };
        expect(rasterWaterRegions(specFor([a, b])).every(raster => raster.shore.every(value => !value))).toBe(true);
    });
});
