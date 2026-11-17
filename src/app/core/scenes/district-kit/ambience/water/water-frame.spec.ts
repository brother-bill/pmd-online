import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { ZoneAmbienceSpec, ZoneWaterRegion } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { bakeWaterFrame, flowWaterPhase, normalizedWaterDirection, waterFrameIndex, wrapWater } from './water-frame';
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
    it('keeps triangular land and authored island holes transparent in every still-water phase', () => {
        const pool: ZoneWaterRegion = { id: 'pool', kind: 'still',
            outline: [{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 1, y: 7 }], holes: [rectangle(2, 2, 1, 1)] };
        const raster = rasterWaterRegions(specFor([pool]))[0];
        expect(raster.mask.data[2 * 8 + 2]).toBe(0);
        const bounds = raster.mask.bounds!;
        for (let index = 0; index < BALANCE.zoneAmbience.water.frameCount; index++) {
            const frame = bakeWaterFrame(pixels, raster, index);
            for (let y = 0; y < bounds.h; y++) for (let x = 0; x < bounds.w; x++) {
                if (!raster.mask.data[(y + bounds.y) * 8 + x + bounds.x]) expect(frame[(y * bounds.w + x) * 4 + 3]).toBe(0);
            }
        }
    });
    it('keeps legacy still frames byte-identical at opacity one and scales final alpha after foam', () => {
        const pond: ZoneWaterRegion = { id: 'pond', kind: 'still', outline: rectangle(1, 1, 6, 6),
            holes: [rectangle(3, 3, 2, 2)], shoreFoam: true };
        const native = { ...pixels, data: new Uint8ClampedArray(pixels.data) };
        native.data[4 * (1 * 8 + 1) + 3] = 255;
        native.data[4 * (2 * 8 + 2) + 3] = 0;
        const untouched = new Uint8ClampedArray(native.data);
        const raster = rasterWaterRegions(specFor([pond]))[0];
        for (let phase = 0; phase < BALANCE.zoneAmbience.water.frameCount; phase++) {
            const legacy = bakeWaterFrame(native, raster, phase);
            const authored = (opacity: number) => bakeWaterFrame(native,
                rasterWaterRegions(specFor([{ ...pond, kind: 'still', opacity }]))[0], phase);
            expect(authored(1)).toEqual(legacy);
            const translucent = authored(0.22), hidden = authored(0);
            for (let i = 0; i < legacy.length; i += 4) {
                expect(translucent.subarray(i, i + 3)).toEqual(legacy.subarray(i, i + 3));
                expect(translucent[i + 3]).toBe(new Uint8ClampedArray([legacy[i + 3] * 0.22])[0]);
                expect(hidden[i + 3]).toBe(0);
            }
        }
        expect(native.data).toEqual(untouched);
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

describe('continuous native still-water crests (#2385)', () => {
    // These two native colours come from WaterfallLake's unchanged painting.
    // Its equal blue pixels at (255,176)/(256,176) cross the old16px cell
    // boundary. Cyan elsewhere exposes recolouring toward a region mean.
    const blue = [0, 24, 208, 255] as const;
    const cyan = [24, 200, 248, 255] as const;
    function nativePatch() {
        const data = new Uint8ClampedArray(258 * 177 * 4);
        for (let p = 0; p < 258 * 177; p++) data.set(cyan, p * 4);
        for (const x of [255, 256]) data.set(blue, (176 * 258 + x) * 4);
        return { width: 258, height: 177, data };
    }
    function raster(outline: ZoneWaterRegion['outline']) {
        return rasterWaterRegions({ version: 1, slug: 'native-crop',
            painting: { width: 258, height: 177 },
            water: [{ id: 'still', kind: 'still', outline }] })[0];
    }
    function sample(out: Uint8ClampedArray, region: ReturnType<typeof raster>, x: number, y: number) {
        const b = region.mask.bounds!;
        const offset = ((y - b.y) * b.w + x - b.x) * 4;
        return [...out.slice(offset, offset + 4)];
    }
    it('does not introduce hard checker jumps between equal native water pixels', () => {
        const native = nativePatch(), region = raster(rectangle(200, 160, 58, 17));
        const before = native.data.slice();
        for (let frame = 0; frame < BALANCE.zoneAmbience.water.frameCount; frame++) {
            const out = bakeWaterFrame(native, region, frame);
            const a = sample(out, region, 255, 176), b = sample(out, region, 256, 176);
            // Compare the actually painted source-over result, including alpha.
            for (let channel = 0; channel < 3; channel++) {
                const painted = (rgba: number[]) => blue[channel] +
                    (rgba[channel] - blue[channel]) * rgba[3] / 255;
                expect(Math.abs(painted(a) - painted(b))).toBeLessThanOrEqual(12);
            }
        }
        expect(native.data).toEqual(before);
    });
    it('has the same world phase and colour across arbitrary region partitions', () => {
        const native = nativePatch();
        const wide = raster(rectangle(200, 160, 58, 17));
        const narrow = raster(rectangle(255, 176, 2, 1));
        for (let frame = 0; frame < BALANCE.zoneAmbience.water.frameCount; frame++) {
            expect(sample(bakeWaterFrame(native, wide, frame), wide, 255, 176))
                .toEqual(sample(bakeWaterFrame(native, narrow, frame), narrow, 255, 176));
        }
    });
    it('keeps the native colour base and bounded translucent crests visibly animated', () => {
        const native = nativePatch(), region = raster(rectangle(255, 176, 2, 1));
        const phases: number[][] = [];
        for (let frame = 0; frame < BALANCE.zoneAmbience.water.frameCount; frame++) {
            const rgba = sample(bakeWaterFrame(native, region, frame), region, 255, 176);
            expect(rgba[3]).toBeGreaterThan(0);
            expect(rgba[3]).toBeLessThanOrEqual(Math.round(255 * BALANCE.zoneAmbience.water.opacity));
            for (let c = 0; c < 3; c++) {
                expect(rgba[c]).toBeGreaterThanOrEqual(blue[c]);
                expect(rgba[c]).toBeLessThanOrEqual(255);
            }
            phases.push(rgba);
        }
        expect(new Set(phases.map(rgba => JSON.stringify(rgba))).size).toBeGreaterThan(1);
        expect(bakeWaterFrame(native, region, BALANCE.zoneAmbience.water.frameCount))
            .toEqual(bakeWaterFrame(native, region, 0));
    });
});
