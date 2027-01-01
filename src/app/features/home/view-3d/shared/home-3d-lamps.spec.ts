import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import type { FurnitureDef } from '../../../../shared/config/furniture-registry';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { ObjectFrameType } from '../../../../shared/types/dungeon-object-types';
import { Home3dLamps, home3dLampSources, home3dSoftPatchFalloff, home3dSoftPatchTexture, type Home3dLampSource } from './home-3d-lamps';
import { home3dPieces, type Home3dDefLookup } from './home-3d-layout';
import { STAGE_GRADE_ADDITIVE } from '../../../../shared/lib/three/stage-grade';

/**
 * The pieces that give light, and the lamps that cast it: a fixed pool of
 * point lights on `full`, one glow draw on `light`.
 */

const LOOK = { glowOfReach: 1, glowAlpha: 0.5, glowLift: 0.01 };

const LAMP: FurnitureDef = {
    id: 'fixture_lamp',
    name: 'Fixture lamp',
    label: 'Fixture lamp',
    nameKey: 'fixture.lamp',
    frameType: ObjectFrameType.Single,
    baseTexture: 'Fixture_Lamp.None',
    footprint: { w: 1, h: 1 },
    art: { w: 16, h: 32 },
    layer: 'object',
    rotations: 4,
    size: 'small',
    category: 'seating',
    source: 'wares',
    shopWeight: 0,
    tint: 0x8a6a3e,
    itemTexture: 'fixture',
    emissive: { color: 0xffc46a, radius: 22, lift: 0.75, flicker: true },
};
const STEADY: FurnitureDef = { ...LAMP, id: 'fixture_steady', emissive: { color: 0xb8a0ff, radius: 16 } };
const PLAIN: FurnitureDef = { ...LAMP, id: 'fixture_plain', emissive: undefined };
const defs: Home3dDefLookup = id => [LAMP, STEADY, PLAIN].find(def => def.id === id);

let counter = 0;
function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot: 0, layer: 'object' };
}

function source(id: string, x: number, flicker = false): Home3dLampSource {
    return { id, x, y: 0.5, z: 0, light: { color: 0xffc46a, intensity: 1, distance: 2, decay: 1, lift: 0.5, flicker } };
}

describe('home3dLampSources — which pieces give light, and where', () => {
    it('reads `emissive` only, and lifts the light up the drawn piece', () => {
        const room: RoomLayout = { id: 'main', w: 6, h: 5, placed: [item(LAMP.id, 1, 2), item(PLAIN.id, 3, 2), item(STEADY.id, 4, 3)] };
        const pieces = home3dPieces(room, defs);
        const sources = home3dLampSources(pieces, defs);
        expect(sources.map(lamp => lamp.id)).toEqual([room.placed[0].instanceId, room.placed[2].instanceId]);
        const lamp = sources[0];
        const piece = pieces.find(next => next.instanceId === lamp.id)!;
        expect(lamp.x).toBe(piece.x);
        expect(lamp.z).toBe(piece.z);
        expect(lamp.y).toBeCloseTo(piece.y + lamp.light.lift, 12);
        expect(lamp.light.lift).toBeGreaterThan(0);
        expect(lamp.light.flicker).toBe(true);
        expect(sources[1].light.flicker).toBe(false);
    });

    it('finds nothing in a room of plain pieces', () => {
        const room: RoomLayout = { id: 'main', w: 6, h: 5, placed: [item(PLAIN.id, 1, 2)] };
        expect(home3dLampSources(home3dPieces(room, defs), defs)).toEqual([]);
    });
});

describe('Home3dLamps — a fixed pool on full, one glow draw on light', () => {
    const sources = [source('a', 0, true), source('b', 1), source('c', 2), source('d', 3), source('e', 4), source('f', 5)];

    it('holds the same pool of point lights whatever the room, the hour or the mode', () => {
        const lamps = new Home3dLamps(4, 12, LOOK);
        const count = () => { let n = 0; lamps.group.traverse(child => { if (child instanceof THREE.PointLight) n++; }); return n; };
        expect(count()).toBe(4);
        lamps.setSources(sources);
        lamps.setStrength(1);
        lamps.step(0, false, { x: 0, z: 0 });
        expect(count()).toBe(4);
        lamps.setSources([]);
        lamps.step(16, false, { x: 0, z: 0 });
        expect(count()).toBe(4);
        // An idle pool light is dark, never removed.
        expect(lamps.poolLights().every(light => light.intensity === 0)).toBe(true);
        lamps.dispose();
    });

    it('hands the pool to the lamps nearest the pivot, at the hour\'s strength', () => {
        const lamps = new Home3dLamps(2, 12, LOOK);
        lamps.setSources(sources);
        lamps.setStrength(0.5);
        lamps.step(0, true, { x: 3.8, z: 0 });
        const state = lamps.state();
        expect(state.lights.map(light => light.id)).toEqual(['e', 'd']);
        for (const light of state.lights) expect(light.intensity).toBeCloseTo(0.5, 12);
        const [first] = lamps.poolLights();
        expect(first.position.toArray()).toEqual([4, 0.5, 0]);
        expect(first.distance).toBe(2);
        expect(first.decay).toBe(1);
        // At noon every pool light is dark.
        lamps.setStrength(0);
        lamps.step(16, true, { x: 3.8, z: 0 });
        expect(lamps.state().lights).toEqual([]);
        expect(lamps.poolLights().every(light => light.intensity === 0)).toBe(true);
        lamps.dispose();
    });

    it('flickers a flame, and holds it steady under Reduce Motion', () => {
        const lamps = new Home3dLamps(1, 12, LOOK);
        lamps.setSources([source('a', 0, true)]);
        lamps.setStrength(1);
        const levels = new Set<number>();
        for (let ms = 0; ms < 8_000; ms += 400) {
            lamps.step(ms, false, { x: 0, z: 0 });
            levels.add(lamps.poolLights()[0].intensity);
        }
        expect(levels.size).toBeGreaterThan(1);
        for (let ms = 0; ms < 8_000; ms += 400) {
            lamps.step(ms, true, { x: 0, z: 0 });
            expect(lamps.poolLights()[0].intensity).toBe(1);
        }
        lamps.dispose();
    });

    it('on glow hides the pool and lays one decal a lamp in ONE instanced mesh, under glowMax', () => {
        const lamps = new Home3dLamps(4, 4, LOOK);
        lamps.setSources(sources);
        lamps.setStrength(1);
        lamps.setMode('glow');
        lamps.step(0, false, { x: 0, z: 0 });
        expect(lamps.poolLights().every(light => !light.visible)).toBe(true);
        const meshes: THREE.Mesh[] = [];
        lamps.group.traverse(child => { if (child instanceof THREE.Mesh) meshes.push(child); });
        expect(meshes).toHaveLength(1);
        const glow = meshes[0] as THREE.InstancedMesh;
        expect(glow).toBeInstanceOf(THREE.InstancedMesh);
        expect(glow.visible).toBe(true);
        expect(glow.count).toBe(4);
        expect(lamps.state()).toMatchObject({ mode: 'glow', glows: 4, lights: [] });
        // The gradient is made here, at runtime: no art file.
        expect((glow.material as THREE.MeshBasicMaterial).alphaMap).toBeInstanceOf(THREE.DataTexture);
        // By day, none.
        lamps.setStrength(0);
        lamps.step(16, false, { x: 0, z: 0 });
        expect(glow.visible).toBe(false);
        // Back to full: the pool returns and the glow goes.
        lamps.setStrength(1);
        lamps.setMode('lights');
        lamps.step(32, false, { x: 0, z: 0 });
        expect(glow.visible).toBe(false);
        expect(lamps.poolLights().every(light => light.visible)).toBe(true);
        lamps.dispose();
    });
});

describe('Home3dLamps — a share of the pool, a glow on its own ground, a tint beside it (the camp)', () => {
    it('hides the pool past `setActive`: out of the light count, and says when the count moved', () => {
        const lamps = new Home3dLamps(6, 12, LOOK);
        const counted = () => { let n = 0; lamps.group.traverseVisible(child => { if (child instanceof THREE.PointLight) n++; }); return n; };
        expect(counted()).toBe(6);
        expect(lamps.setActive(4)).toBe(true);
        expect(lamps.setActive(4)).toBe(false);
        expect(counted()).toBe(4);
        expect(lamps.state().pool).toBe(4);
        lamps.setSources([source('a', 0), source('b', 1), source('c', 2), source('d', 3), source('e', 4), source('f', 5)]);
        lamps.setStrength(1);
        lamps.step(0, true, { x: 0, z: 0 });
        expect(lamps.state().lights.map(light => light.id)).toEqual(['a', 'b', 'c', 'd']);
        // On glow the whole pool is out of the count; back on lights, the share returns.
        expect(lamps.setMode('glow')).toBe(true);
        expect([counted(), lamps.state().pool]).toEqual([0, 0]);
        // A share changed on glow moves no light: none is counted there.
        expect(lamps.setActive(2)).toBe(false);
        expect(lamps.setMode('lights')).toBe(true);
        expect(counted()).toBe(2);
        lamps.dispose();
    });

    it('lays a glow on its lamp\'s ground, and tints a point in its reach with its colour', () => {
        const lamps = new Home3dLamps(2, 4, LOOK);
        lamps.setMode('glow');
        lamps.setSources([{ ...source('a', 0), ground: 0.4 }]);
        lamps.setStrength(1);
        lamps.step(0, true, { x: 0, z: 0 });
        const matrix = new THREE.Matrix4();
        lamps.glowMesh.getMatrixAt(0, matrix);
        expect(new THREE.Vector3().setFromMatrixPosition(matrix).y).toBeCloseTo(0.41, 6);
        const tint = lamps.glowTintAt(0.5, 0, 0.5, new THREE.Color());
        expect(tint.r).toBeGreaterThan(1);
        expect(tint.r).toBeLessThanOrEqual(1.5);
        expect(tint.r).toBeGreaterThan(tint.b);
        expect(lamps.glowTintAt(5, 0, 0.5, new THREE.Color()).getHex()).toBe(0xffffff);
        // On lights the pool lights an actor itself: no tint.
        lamps.setMode('lights');
        lamps.step(16, true, { x: 0, z: 0 });
        expect(lamps.glowTintAt(0.5, 0, 0.5, new THREE.Color()).getHex()).toBe(0xffffff);
        lamps.dispose();
    });
});

/**
 * The soft patch every lamp's glow lies as, an `alphaMap`: three reads an alpha map's GREEN channel, so the falloff
 * is in it (operator screenshots 2026-11-19: written into alpha alone, every
 * patch drew as a hard square, the camp's campfire glow over the yard).
 */
describe('home3dSoftPatchTexture — round in the channel three reads', () => {
    it('carries the falloff in every channel: full in the middle, clear at and past the rim', () => {
        const texture = home3dSoftPatchTexture();
        const { data, width, height } = texture.image as { data: Uint8Array; width: number; height: number };
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const at = (y * width + x) * 4;
                expect([data[at], data[at + 1], data[at + 2]], `${x},${y}`).toEqual([data[at + 3], data[at + 3], data[at + 3]]);
            }
        }
        // It falls off from the middle out along a row.
        const row = height / 2;
        for (let x = width / 2; x < width - 1; x++) expect(data[(row * width + x + 1) * 4 + 1]).toBeLessThanOrEqual(data[(row * width + x) * 4 + 1]);
        expect(data[(row * width + width / 2) * 4 + 1]).toBeGreaterThan(200);
        // Every edge texel is clear, so no patch has a straight edge.
        for (let i = 0; i < width; i++) {
            for (const [x, y] of [[i, 0], [i, height - 1], [0, i], [width - 1, i]]) expect(data[(y * width + x) * 4 + 1], `${x},${y}`).toBe(0);
        }
        expect(home3dSoftPatchFalloff(0, 0)).toBe(1);
        expect(home3dSoftPatchFalloff(1, 0)).toBe(0);
        expect(home3dSoftPatchFalloff(0.8, 0.8)).toBe(0);
        texture.dispose();
    });

    it('is what the lamps\' glow decal reads as its alpha map', () => {
        const lamps = new Home3dLamps(2, 4, LOOK);
        const map = (lamps.glowMesh.material as THREE.MeshBasicMaterial).alphaMap as THREE.DataTexture;
        const { data, width } = map.image as { data: Uint8Array; width: number };
        // Corner clear in green, the middle lit.
        expect(data[1]).toBe(0);
        // Graded by the time of day as an additive layer takes it (`stage-grade.ts`).
        expect((lamps.glowMesh.material as THREE.Material).defines).toEqual({ [STAGE_GRADE_ADDITIVE]: '' });
        expect(data[((width / 2) * width + width / 2) * 4 + 1]).toBeGreaterThan(200);
        lamps.dispose();
    });
});

