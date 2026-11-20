import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { campBiome } from '../../config/camp-biome.config';
import { campWorld, roundedRectDistance, type WorldRect } from './camp-world';

/**
 * The world round the camp (ticket #3338): the authored heightfield where
 * the walker stands, procedural hills, a path and a pond outside it.
 * The test field is 320×320 painting px: 10×10 world units, climbing east.
 */

const field = campTestField();
const yard = { id: EXTERIOR_ID, w: 6, h: 6, placed: [] };
const world = campWorld(field, { yard, yardOrigin: FLAT_YARD_ORIGIN });
const wpp = field.worldPerPx;

describe('campWorld', () => {
    it('is the heightfield inside the camp, so the 3D ground never moves under the 2D walker', () => {
        expect(world.camp).toEqual({ x0: 0, z0: 0, x1: 10, z1: 10 });
        for (const [px, py] of [[0, 0], [28, 300], [150, 150], [319, 5], [320, 320]]) {
            expect(world.heightAt(px * wpp, py * wpp)).toBe(field.heightAt(px, py));
        }
        expect(world.campDistance(5, 5)).toBe(0);
        expect(world.campDistance(13, 14)).toBeCloseTo(5, 9);
    });

    it('is continuous across the camp\'s edge on every side', () => {
        const e = 1e-4;
        for (const t of [0.5, 3, 7.5, 9.9]) {
            const pairs: [[number, number], [number, number]][] = [
                [[0, t], [-e, t]], [[10, t], [10 + e, t]], [[t, 0], [t, -e]], [[t, 10], [t, 10 + e]],
            ];
            for (const [[ix, iz], [ox, oz]] of pairs) {
                expect(Math.abs(world.heightAt(ix, iz) - world.heightAt(ox, oz))).toBeLessThan(1e-3);
            }
        }
    });

    it('climbs to the valley rim far out', () => {
        const near = world.heightAt(world.centre.x, -2);
        const far = world.heightAt(world.centre.x, -60);
        expect(far - near).toBeGreaterThan(CAMP_3D.world.rim.height * 0.5);
        for (const [x, z] of [[-100, -100], [110, 5], [5, 110]]) expect(Number.isFinite(world.heightAt(x, z))).toBe(true);
    });

    it('sinks a pond bowl under the water off the west edge', () => {
        const { pond } = world;
        expect(pond.x + pond.rx).toBeLessThan(world.camp.x0);
        expect(world.pondField(pond.x, pond.z)).toBeLessThan(0.3);
        expect(world.heightAt(pond.x, pond.z)).toBeCloseTo(world.waterY - CAMP_3D.world.pond.bowlDepth, 2);
        expect(world.waterY).toBeCloseTo(field.heightAt(160, 160) + CAMP_3D.world.pond.waterY, 9);
    });

    it('runs a dirt path from the camp\'s south edge toward the camera', () => {
        const start = { x: world.centre.x, z: world.camp.z1 };
        expect(world.pathDistance(start.x, start.z)).toBeLessThan(0.7);
        expect(world.pathDistance(start.x, start.z + 10)).toBeLessThan(1.5);
        expect(world.dirtWeight(start.x, start.z + 4)).toBeGreaterThan(0.6);
        expect(world.pathDistance(start.x, world.camp.z0 - 10)).toBeGreaterThan(10);
    });

    it('bares the yard\'s square and grows grass well away from it', () => {
        expect(world.yard).toEqual({ x0: 3, z0: 3, x1: 6, z1: 6 });
        expect(world.dirtWeight(4.5, 4.5)).toBeGreaterThan(0.8);
        expect(world.dirtWeight(-20, -20)).toBe(0);
    });

    it('finds the tree bank where the camp climbs past bankMinHeight, and only inside the camp', () => {
        // The test field climbs east: its west edge is low, its east edge high.
        expect(world.onBank(0.3, 9.5)).toBe(false);
        expect(world.onBank(9.7, 0.3)).toBe(true);
        expect(field.heightAt(9.7 / wpp, 0.3 / wpp)).toBeGreaterThan(CAMP_3D.world.bankMinHeight);
        expect(world.onBank(10.5, 0.3)).toBe(false);
        expect(world.onBank(4.5, 4.5)).toBe(false);
    });

    it('colours the ground: dirt on the yard, grass round it, rock on a steep slope', () => {
        const colour = new THREE.Color();
        const dirt = world.groundColour(4.5, 4.5, 0, colour).clone();
        const grass = world.groundColour(-20, -20, 0, colour).clone();
        const rock = world.groundColour(-20, -20, 0.6, colour).clone();
        // Dirt is red over green; grass green over red; rock bluer than grass.
        expect(dirt.r).toBeGreaterThan(dirt.g);
        expect(grass.g).toBeGreaterThan(grass.r);
        expect(rock.b).toBeGreaterThan(grass.b);
        for (const c of [dirt, grass, rock]) for (const v of [c.r, c.g, c.b]) expect(v).toBeGreaterThanOrEqual(0);
    });

    it('splits the ground\'s colour for its shader: bare and dirt mix back to it exactly, by the dirt weight', () => {
        const colour = new THREE.Color();
        const bare = new THREE.Color();
        const dirt = new THREE.Color();
        const surface = { dirt: 0, rock: 0, sand: 0, mud: 0 };
        // The yard, its edge, the path, the pond's shore and bed, a steep slope, far grass.
        const points: [number, number, number][] = [
            [4.5, 4.5, 0], [2.6, 4.5, 0], [5, 12, 0.05], [world.pond.x + world.pond.rx * 0.9, world.pond.z, 0],
            [world.pond.x, world.pond.z, 0.02], [-20, -20, 0.6], [-20, -20, 0],
        ];
        for (const [x, z, slope] of points) {
            world.groundColour(x, z, slope, colour);
            world.groundPaint(x, z, slope, bare, dirt, surface);
            const mixed = bare.clone().lerp(dirt, surface.dirt);
            expect(mixed.r).toBeCloseTo(colour.r, 6);
            expect(mixed.g).toBeCloseTo(colour.g, 6);
            expect(mixed.b).toBeCloseTo(colour.b, 6);
            expect(surface.dirt).toBeCloseTo(world.dirtWeight(x, z), 9);
            for (const share of [surface.dirt, surface.rock, surface.sand, surface.mud]) {
                expect(share).toBeGreaterThanOrEqual(0);
                expect(share).toBeLessThanOrEqual(1);
            }
            expect(surface.rock + surface.sand + surface.mud).toBeLessThanOrEqual(1 + 1e-9);
        }
    });

    it('names what lies where: dirt on the yard, rock on a steep slope, mud under the pond, sand round it', () => {
        const [bare, dirt] = [new THREE.Color(), new THREE.Color()];
        const at = (x: number, z: number, slope: number) => {
            const surface = { dirt: 0, rock: 0, sand: 0, mud: 0 };
            world.groundPaint(x, z, slope, bare, dirt, surface);
            return surface;
        };
        expect(at(4.5, 4.5, 0).dirt).toBeGreaterThan(0.95);
        expect(at(-20, -20, 0)).toEqual({ dirt: expect.any(Number), rock: 0, sand: 0, mud: 0 });
        expect(at(-20, -20, 0).dirt).toBeLessThan(0.05);
        expect(at(-20, -20, 0.6).rock).toBeGreaterThan(0.8);
        expect(at(world.pond.x, world.pond.z, 0).mud).toBeGreaterThan(0.95);
        // Somewhere on the pond's ring is sand.
        let sand = 0;
        for (let k = 0.8; k <= 1.3; k += 0.02) sand = Math.max(sand, at(world.pond.x + world.pond.rx * k, world.pond.z, 0).sand);
        expect(sand).toBeGreaterThan(0.5);
    });

    it('is the same world every time', () => {
        const again = campWorld(field, { yard, yardOrigin: FLAT_YARD_ORIGIN });
        for (const [x, z] of [[-7, 3], [14, 22], [-30, -41]]) expect(again.heightAt(x, z)).toBe(world.heightAt(x, z));
    });

    it('has no yard to bare without a yard', () => {
        const bare = campWorld(field, { yard: null, yardOrigin: FLAT_YARD_ORIGIN });
        expect(bare.yard).toBeNull();
        expect(bare.dirtWeight(4.5, 4.5)).toBeLessThan(world.dirtWeight(4.5, 4.5));
    });
});

describe('the yard\'s dirt edge (operator screenshots 2026-11-19: a hard-edged orange rectangle)', () => {
    const edge = CAMP_3D.world.dirtEdge;
    // A long yard, so each side has a straight run the corners do not reach: 12 × 8 cells, 6 × 4 world units.
    const long = { id: EXTERIOR_ID, w: 12, h: 8, placed: [] };
    const yards = [
        { name: '6 × 6', world },
        { name: '12 × 8', world: campWorld(field, { yard: long, yardOrigin: { x: 64, y: 64 } }) },
    ];
    /** The ground shader's crisp step: dirt where the weight is past a half. */
    const CRISP = 0.5;
    /** The edge noise's reach: a two-octave fbm is within ±0.75, times the amplitude. */
    const reach = 0.75 * edge.noise;

    /** Points along a rect's outline, `step` apart, corners included. */
    function outline(rect: WorldRect, step: number): [number, number][] {
        const out: [number, number][] = [];
        for (let x = rect.x0; x <= rect.x1 + 1e-9; x += step) out.push([x, rect.z0], [x, rect.z1]);
        for (let z = rect.z0; z <= rect.z1 + 1e-9; z += step) out.push([rect.x0, z], [rect.x1, z]);
        return out;
    }

    it('bares every cell of the yard, its four corners included, whatever the edge noise does', () => {
        for (const { name, world: w } of yards) {
            const rect = w.yard!;
            for (const [x, z] of outline(rect, 0.05)) expect(w.dirtWeight(x, z), `${name} at ${x}, ${z}`).toBeGreaterThan(CRISP);
            for (let x = rect.x0; x <= rect.x1; x += 0.25) {
                for (let z = rect.z0; z <= rect.z1; z += 0.25) expect(w.dirtWeight(x, z)).toBeGreaterThan(CRISP);
            }
        }
        // By construction: the true corner lies inside the edge's nearest reach.
        expect((Math.SQRT2 - 1) * edge.yardCornerRadius).toBeLessThan((edge.yard.inner + edge.yard.outer) / 2 - reach);
    });

    it('falls off across the path\'s own band, and is grass past it and the noise', () => {
        expect(edge.yard.outer - edge.yard.inner).toBeCloseTo(edge.path.outer - edge.path.inner, 12);
        const noYard = campWorld(field, { yard: null, yardOrigin: FLAT_YARD_ORIGIN });
        for (const { world: w } of yards) {
            const rect = w.yard!;
            // Round the rounded outline, past the band and the noise, the yard bares nothing: what is left is the path's.
            const grown = { x0: rect.x0 - 3, z0: rect.z0 - 3, x1: rect.x1 + 3, z1: rect.z1 + 3 };
            for (let x = grown.x0; x <= grown.x1; x += 0.05) {
                for (let z = grown.z0; z <= grown.z1; z += 0.05) {
                    const d = roundedRectDistance(rect, edge.yardCornerRadius, x, z);
                    if (d >= edge.yard.outer + reach) expect(w.dirtWeight(x, z)).toBe(noYard.dirtWeight(x, z));
                    // Inside the band's near side the weight is 1 again: no slope across the yard.
                    if (d <= edge.yard.inner - reach) expect(w.dirtWeight(x, z)).toBe(1);
                }
            }
        }
    });

    it('rounds its corners: off a corner\'s diagonal the grass comes in where a side\'s middle is still dirt', () => {
        for (const { name, world: w } of yards) {
            const { x0, z0, x1, z1 } = w.yard!;
            const out = 0.55;
            for (const [cx, cz, sx, sz] of [[x0, z0, -1, -1], [x1, z0, 1, -1], [x0, z1, -1, 1], [x1, z1, 1, 1]]) {
                // A square-cornered mask is as bare here as a side's middle 0.78 out.
                expect(w.dirtWeight(cx + sx * out, cz + sz * out), `${name} corner ${cx}, ${cz}`).toBeLessThan(0.25);
            }
            const mx = (x0 + x1) / 2;
            const mz = (z0 + z1) / 2;
            for (const [x, z] of [[mx, z0 - 0.3], [mx, z1 + 0.3], [x0 - 0.3, mz], [x1 + 0.3, mz]]) {
                expect(w.dirtWeight(x, z), `${name} side at ${x}, ${z}`).toBeGreaterThan(CRISP);
            }
        }
    });

    it('wanders off the cell lines on every straight run, as the path\'s edge does', () => {
        const { world: w } = yards[1];
        const rect = w.yard!;
        /** How far out from `from` along (`dx`, `dz`) the weight first drops past a half. */
        const crossing = (fx: number, fz: number, dx: number, dz: number): number => {
            let t = 0;
            while (w.dirtWeight(fx + dx * t, fz + dz * t) > CRISP) t += 0.005;
            return t;
        };
        const sides = [
            { along: (t: number) => [t, rect.z0] as const, n: [0, -1], lo: rect.x0, hi: rect.x1 },
            { along: (t: number) => [t, rect.z1] as const, n: [0, 1], lo: rect.x0, hi: rect.x1 },
            { along: (t: number) => [rect.x0, t] as const, n: [-1, 0], lo: rect.z0, hi: rect.z1 },
            { along: (t: number) => [rect.x1, t] as const, n: [1, 0], lo: rect.z0, hi: rect.z1 },
        ];
        for (const side of sides) {
            const offsets: number[] = [];
            // The straight run only, clear of the rounded corners.
            for (let t = side.lo + edge.yardCornerRadius; t <= side.hi - edge.yardCornerRadius; t += 0.1) {
                const [x, z] = side.along(t);
                offsets.push(crossing(x, z, side.n[0], side.n[1]));
            }
            expect(offsets.length).toBeGreaterThan(10);
            expect(Math.max(...offsets) - Math.min(...offsets)).toBeGreaterThan(0.1);
        }
    });

    it('paints the yard with the path\'s own dirt and grain: no color of its own, so no step where they meet', () => {
        const trail = { points: [[96, 160], [320, 160]] as const, halfWidth: 12 };
        const config = { ...campBiome('forest').world, trails: [trail] };
        const withYard = campWorld(field, { yard, yardOrigin: FLAT_YARD_ORIGIN }, config);
        const without = campWorld(field, { yard: null, yardOrigin: FLAT_YARD_ORIGIN }, config);
        const [bareA, dirtA, bareB, dirtB] = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()];
        const [a, b] = [new THREE.Color(), new THREE.Color()];
        const surface = { dirt: 0, rock: 0, sand: 0, mud: 0 };
        let both = 0;
        for (let x = 2; x <= 9; x += 0.1) {
            for (let z = 3.5; z <= 6.5; z += 0.1) {
                withYard.groundPaint(x, z, 0, bareA, dirtA, surface);
                without.groundPaint(x, z, 0, bareB, dirtB, surface);
                // The same dirt, the same grass, wherever: the yard only says how much of it is bare.
                expect(dirtA.equals(dirtB)).toBe(true);
                expect(bareA.equals(bareB)).toBe(true);
                if (withYard.dirtWeight(x, z) === 1 && without.dirtWeight(x, z) === 1) {
                    both++;
                    expect(withYard.groundColour(x, z, 0, a).equals(without.groundColour(x, z, 0, b))).toBe(true);
                }
            }
        }
        expect(both).toBeGreaterThan(20);
    });
});

describe('campWorld with a drop (the Cliff\'s, doc 67 §14.7)', () => {
    // A lip across the test field at y 200 px, stepping to 240 px east of x 160.
    const drop = {
        lip: [[0, 200], [158, 200], [162, 240], [320, 240]] as const,
        depth: 9,
        face: 64,
        clouds: { below: 7.5, colour: 0xffffff, shade: 0xb8c8dc, drift: 0.15 },
    };
    const config = { ...campBiome('forest').world, drop, trails: [{ points: [[0, 40], [320, 40]] as const, halfWidth: 12 }] };
    const dropped = campWorld(field, { yard, yardOrigin: FLAT_YARD_ORIGIN }, config);

    it('leaves the ground above the lip as the heightfield, and falls it by the depth past the face, in the camp and out', () => {
        for (const [px, py] of [[40, 150], [100, 199], [200, 230], [300, 100]]) {
            expect(dropped.fallAt(px * wpp, py * wpp)).toBe(0);
            expect(dropped.heightAt(px * wpp, py * wpp)).toBe(world.heightAt(px * wpp, py * wpp));
        }
        expect(dropped.fallAt(100 * wpp, 200 * wpp + 0.01)).toBeLessThan(0.01);
        expect(dropped.fallAt(100 * wpp, 300 * wpp)).toBeCloseTo(drop.depth, 9);
        expect(dropped.fallAt(250 * wpp, 310 * wpp)).toBeCloseTo(drop.depth, 9);
        // Past the camp's south edge and either side, the world round it falls too.
        for (const [x, z] of [[5, 14], [-6, 12], [16, 12], [5, 40]]) {
            expect(dropped.fallAt(x, z)).toBeCloseTo(drop.depth, 9);
            expect(dropped.heightAt(x, z)).toBeCloseTo(world.heightAt(x, z) - drop.depth, 9);
        }
        expect(dropped.lipY).toBe(dropped.heightAt(world.centre.x, world.centre.z));
        expect(world.lipY).toBeNull();
        expect(world.fallAt(5, 14)).toBe(0);
    });

    it('falls steadily down the face, never back up, and grows no bank on it', () => {
        let last = 0;
        for (let py = 200; py <= 264; py += 2) {
            const fall = dropped.fallAt(80 * wpp, py * wpp);
            expect(fall).toBeGreaterThanOrEqual(last - 1e-9);
            last = fall;
            expect(dropped.onBank(80 * wpp, (py + 1) * wpp)).toBe(false);
        }
    });

    it('colours a trail as bare dirt along its line, and none of it off its width', () => {
        expect(dropped.dirtWeight(160 * wpp, 40 * wpp)).toBeGreaterThan(0.9);
        expect(dropped.dirtWeight(160 * wpp, 90 * wpp)).toBeLessThan(world.dirtWeight(160 * wpp, 90 * wpp) + 1e-9);
        expect(world.dirtWeight(160 * wpp, 40 * wpp)).toBeLessThan(0.5);
    });
});
