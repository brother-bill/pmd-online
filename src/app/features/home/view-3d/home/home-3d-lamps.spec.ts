import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { ambientAtHour, homeStyleAmbient } from '../../../../shared/config/home/home-style.config';
import { LIGHT_TINT } from '../../../../shared/config/room-effects.config';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { ObjectFrameType } from '../../../../shared/types/dungeon-object-types';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { buildHome3dDiorama, home3dSoftPatchFalloff, home3dSoftPatchTexture } from './home-3d-diorama';
import { Home3dLamps, home3dLampSources, type Home3dLampSource } from './home-3d-lamps';
import { home3dPieces, home3dShell, type Home3dDefLookup } from './home-3d-layout';
import { CARD_NORMAL_LIFT } from '../../../../shared/lib/three/card-lighting';
import { Home3dRoom } from './home-3d-room';
import { Home3dScene, home3dGradeBlend, type Home3dSceneOptions } from './home-3d-scene';
import { STAGE_GRADE, STAGE_GRADE_ADDITIVE, STAGE_GRADE_NO_CURVE, STAGE_GRADE_UNIFORM, stageGradeValue } from '../../../../shared/lib/three/stage-grade';
import { blendStageGrade } from '../../../../shared/lib/three/stage-look';

/**
 * The home room's 3D light (the home room 3D light ticket): lit pieces, the
 * room's own light from its set, rug or style, the window's moonlight, and
 * lamps that cast light — a fixed pool of point lights on `full`, one glow
 * draw on `light`.
 */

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
        const lamps = new Home3dLamps();
        const count = () => { let n = 0; lamps.group.traverse(child => { if (child instanceof THREE.PointLight) n++; }); return n; };
        expect(count()).toBe(HOME_3D.lamps.pool);
        lamps.setSources(sources);
        lamps.setStrength(1);
        lamps.step(0, false, { x: 0, z: 0 });
        expect(count()).toBe(HOME_3D.lamps.pool);
        lamps.setSources([]);
        lamps.step(16, false, { x: 0, z: 0 });
        expect(count()).toBe(HOME_3D.lamps.pool);
        // An idle pool light is dark, never removed.
        expect(lamps.poolLights().every(light => light.intensity === 0)).toBe(true);
        lamps.dispose();
    });

    it('hands the pool to the lamps nearest the pivot, at the hour\'s strength', () => {
        const lamps = new Home3dLamps(2);
        lamps.setSources(sources);
        lamps.setStrength(0.5);
        lamps.step(0, true, { x: 3.8, z: 0 });
        const state = lamps.state();
        expect(state.lights.map(light => light.id)).toEqual(['e', 'd']);
        // The room's pool takes its light scale over the shared intensity (1 in this fixture).
        for (const light of state.lights) expect(light.intensity).toBeCloseTo(0.5 * HOME_3D.lamps.lightScale, 12);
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
        const lamps = new Home3dLamps(1);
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
            expect(lamps.poolLights()[0].intensity).toBe(HOME_3D.lamps.lightScale);
        }
        lamps.dispose();
    });

    it('on glow hides the pool and lays one decal a lamp in ONE instanced mesh, under glowMax', () => {
        const lamps = new Home3dLamps(HOME_3D.lamps.pool, 4);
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
        const lamps = new Home3dLamps(6);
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
        const look = { glowOfReach: 1, glowAlpha: 0.5, glowLift: 0.01 };
        const lamps = new Home3dLamps(2, 4, look);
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

describe('Home3dRoom — every piece takes the scene\'s light', () => {
    it('draws cards and boxes Lambert, a card\'s normals leaned up as the camp\'s are', () => {
        const room: RoomLayout = { id: 'main', w: 6, h: 5, placed: [item(LAMP.id, 1, 2)] };
        const built = new Home3dRoom(home3dShell(room), home3dPieces(room, defs), {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null,
        }, { load: () => Promise.reject(new Error('none')) });
        const [card] = built.cardMeshes();
        expect(card.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        const lean = new THREE.Vector3(0, CARD_NORMAL_LIFT, 1 - CARD_NORMAL_LIFT).normalize();
        const normal = card.geometry.getAttribute('normal');
        expect(normal.getY(0)).toBeCloseTo(lean.y, 6);
        expect(Math.abs(normal.getZ(0))).toBeCloseTo(lean.z, 6);
        built.dispose();
    });
});

/**
 * The soft patch every lamp's glow and the window's sun patch lie as, an
 * `alphaMap` each: three reads an alpha map's GREEN channel, so the falloff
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
        const lamps = new Home3dLamps(2, 4);
        const map = (lamps.glowMesh.material as THREE.MeshBasicMaterial).alphaMap as THREE.DataTexture;
        const { data, width } = map.image as { data: Uint8Array; width: number };
        // Corner clear in green, the middle lit.
        expect(data[1]).toBe(0);
        expect(data[((width / 2) * width + width / 2) * 4 + 1]).toBeGreaterThan(200);
        lamps.dispose();
    });
});

describe('buildHome3dDiorama — the window by night', () => {
    it('turns the shaft to a fainter, cooler moonlight rather than putting it out', () => {
        const room: RoomLayout = { id: 'main', w: 6, h: 5, placed: [] };
        const shell = home3dShell(room);
        const diorama = buildHome3dDiorama(shell, shell.floor.x - shell.floor.w / 2, shell.faceHeight);
        const shaft = diorama.group.getObjectByName('home-3d-shaft') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
        const patch = diorama.group.getObjectByName('home-3d-sun-patch') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
        const win = HOME_3D.diorama.window;
        diorama.setDaylight(1);
        const sun = (shaft.material.uniforms['colour'].value as THREE.Color).clone();
        expect(sun.equals(new THREE.Color(win.shaftColour))).toBe(true);
        expect(shaft.material.uniforms['strength'].value).toBeCloseTo(win.shaftStrength, 12);
        diorama.setDaylight(0);
        const moon = shaft.material.uniforms['colour'].value as THREE.Color;
        expect(moon.equals(new THREE.Color(win.moonColour))).toBe(true);
        expect(moon.b).toBeGreaterThan(moon.r);
        expect(shaft.visible).toBe(true);
        expect(patch.visible).toBe(true);
        expect(shaft.material.uniforms['strength'].value).toBeCloseTo(win.moonStrength, 12);
        expect(patch.material.opacity).toBeCloseTo(win.moonPatchAlpha, 12);
        expect(patch.material.color.equals(moon)).toBe(true);
        diorama.dispose();
    });
});

describe('Home3dScene — the room\'s light, as the 2D room lays it', () => {
    class HeadlessScene extends Home3dScene {
        protected override createRenderer(): THREE.WebGLRenderer {
            return {
                render: () => undefined,
                dispose: () => undefined,
                forceContextLoss: () => undefined,
                renderLists: { dispose: () => undefined },
                setPixelRatio: () => undefined,
                setSize: () => undefined,
                getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
                info: { render: { calls: 1 } },
            } as unknown as THREE.WebGLRenderer;
        }
    }

    const art = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };
    const moonlitRug = Object.values(FURNITURE_REGISTRY).find(def => def.layer === 'rug' && def.effects?.light === 'moonlit')!;
    const lantern = Object.values(FURNITURE_REGISTRY).find(def => def.emissive && def.layer === 'object')!;

    function make(layout: RoomLayout, extra: Partial<Home3dSceneOptions> = {}): HeadlessScene {
        return new HeadlessScene(document.createElement('canvas'), layout, {
            camera: { step: () => ({ az: 0, polar: 1, dist: 6 }) },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art,
            ...extra,
        });
    }

    /** `indoor`'s colour leaned toward a 2D tint, as the scene leans it. */
    function leaned(base: number, tint: { colour: number; alpha: number }): number {
        return new THREE.Color(base).lerp(new THREE.Color(tint.colour), Math.min(1, tint.alpha * HOME_3D.lighting.moodMix)).getHex();
    }

    it('grades every program the room and the yard draw by the hour: each ShaderMaterial includes the tone curve and reads the one grade', () => {
        const room = make({ id: 'main', w: 8, h: 6, placed: [{ instanceId: 'lamp-1', furnitureId: lantern.id, x: 2, y: 3, rot: 0, layer: 'object' }] });
        const yard = make({ id: 'yard', w: 12, h: 8, placed: [] });
        try {
            const names: string[] = [];
            for (const scene of [room, yard]) {
                (scene as unknown as { stage: { scene: THREE.Scene } }).stage.scene.traverse(node => {
                    for (const material of ([] as THREE.Material[]).concat((node as THREE.Mesh).material ?? [])) {
                        const shader = material as THREE.ShaderMaterial;
                        // The hover outline is a UI mark, out of the picture's light and grade (doc 79 §7).
                        if (!shader.isShaderMaterial || node.name.startsWith('object-outline')) continue;
                        names.push(node.name);
                        expect(shader.fragmentShader, node.name).toContain('#include <tonemapping_fragment>');
                        expect(shader.uniforms[STAGE_GRADE_UNIFORM]?.value, node.name).toBe(STAGE_GRADE);
                        expect(shader.toneMapped, node.name).toBe(true);
                    }
                });
            }
            // The window's shaft at the least (an additive glow off the curve: the grade alone).
            expect(names).toContain('home-3d-shaft');
        } finally {
            room.dispose();
            yard.dispose();
        }
    });

    it("lights a plain room by its structure's ambient, and a dome cooler than a house", () => {
        const empty: RoomLayout = { id: 'main', w: 6, h: 5, placed: [] };
        const house = make(empty, { style: 'house' });
        const dome = make(empty, { style: 'dome' });
        try {
            const noon = { tint: 0xffffff, nightStrength: 0, duskMix: 0 };
            expect(house.lighting().roomLight).toBeNull();
            expect(house.lighting().fillSky).toBe(leaned(HOME_3D.lighting.indoor.fillSky, ambientAtHour(homeStyleAmbient('house'), noon)));
            const cool = (hex: number) => { const c = new THREE.Color(hex); return c.b - c.r; };
            expect(cool(dome.lighting().fillSky)).toBeGreaterThan(cool(house.lighting().fillSky));
        } finally {
            house.dispose();
            dome.dispose();
        }
    });

    it("takes a rug's light over the style's, and changes the moment the rug is laid", () => {
        const empty: RoomLayout = { id: 'main', w: 8, h: 6, placed: [] };
        const scene = make(empty);
        try {
            const before = scene.lighting().fillSky;
            const rug: PlacedItem = { instanceId: 'rug-1', furnitureId: moonlitRug.id, x: 1, y: 2, rot: 0, layer: 'rug' };
            scene.showRoom({ ...empty, placed: [rug] }, art, '');
            (scene as unknown as { light(now: number): void }).light(0);
            expect(scene.lighting().roomLight).toBe('moonlit');
            expect(scene.lighting().fillSky).toBe(leaned(HOME_3D.lighting.indoor.fillSky, LIGHT_TINT.moonlit));
            expect(scene.lighting().fillSky).not.toBe(before);
            // The rug moves the room's lights, never the time of day's grade: that is the hour's (noon here).
            expect(scene.lighting().grade.saturationOffset).toBe(0);
            expect(scene.lighting().grade.lift.getHex()).toBe(0);
        } finally {
            scene.dispose();
        }
    });

    it('cools the key toward moonlight at night and brings the lamps up as the day goes', () => {
        let night = 0;
        const layout: RoomLayout = { id: 'main', w: 8, h: 6, placed: [{ instanceId: 'lamp-1', furnitureId: lantern.id, x: 2, y: 3, rot: 0, layer: 'object' }] };
        const scene = make(layout, { outdoorLight: () => ({ tint: 0xffffff, nightStrength: night, duskMix: night }) });
        const light = (now: number) => (scene as unknown as { light(now: number): void }).light(now);
        try {
            expect(scene.lighting().lamps).toMatchObject({ mode: 'lights', strength: 0 });
            const dayKey = new THREE.Color(scene.lighting().key);
            night = 1;
            light(10_000);
            const nightKey = new THREE.Color(scene.lighting().key);
            expect(nightKey.b - nightKey.r).toBeGreaterThan(dayKey.b - dayKey.r);
            expect(scene.lighting().lamps.strength).toBe(1);
        } finally {
            scene.dispose();
        }
    });

    it('lights by the rig: a hemisphere fill and the key, no flat ambient, the graded ACES at the row\'s exposure', () => {
        const empty: RoomLayout = { id: 'main', w: 6, h: 5, placed: [] };
        const room = make(empty);
        const yard = make({ id: 'yard', w: 12, h: 8, placed: [] });
        try {
            for (const [scene, row] of [[room, HOME_3D.lighting.indoor], [yard, HOME_3D.lighting.outdoor]] as const) {
                const internals = scene as unknown as { stage: { scene: THREE.Scene; renderer: THREE.WebGLRenderer } };
                const lights: THREE.Light[] = [];
                internals.stage.scene.traverse(node => { if ((node as THREE.Light).isLight) lights.push(node as THREE.Light); });
                expect(lights.filter(light => (light as THREE.AmbientLight).isAmbientLight)).toHaveLength(0);
                expect(lights.filter(light => (light as THREE.HemisphereLight).isHemisphereLight)).toHaveLength(1);
                expect(lights.filter(light => (light as THREE.DirectionalLight).isDirectionalLight)).toHaveLength(1);
                expect(internals.stage.renderer.toneMapping).toBe(THREE.CustomToneMapping);
                expect(scene.lighting().exposure).toBe(row.exposure);
            }
            // The yard's fill at noon is the outdoor row's own, the town's white tint on it.
            expect(yard.lighting().fillSky).toBe(HOME_3D.lighting.outdoor.fillSky);
            expect(yard.lighting().fillGround).toBe(HOME_3D.lighting.outdoor.fillGround);
        } finally {
            room.dispose();
            yard.dispose();
        }
    });

    it('lays the town tint once in the yard: on the lights, and on what no light reaches', () => {
        const dusk = 0xd08850;
        const yard = make({ id: 'yard', w: 12, h: 8, placed: [] }, { outdoorLight: () => ({ tint: dusk, nightStrength: 0.5, duskMix: 0.5 }) });
        try {
            const tint = new THREE.Color(dusk);
            const { outdoor } = HOME_3D.lighting;
            expect(yard.lighting().fillSky).toBe(new THREE.Color(outdoor.fillSky).multiply(tint).getHex());
            expect(yard.lighting().fillGround).toBe(new THREE.Color(outdoor.fillGround).multiply(tint).getHex());
            expect(yard.lighting().key).toBe(new THREE.Color(outdoor.key).multiply(tint).getHex());
            // What no light reaches (the sign, the house) takes the town tint as its light; the
            // time of day's grade is the hour's, in the curve, on everything alike.
            expect((yard as unknown as { room: { lightTint: THREE.Color } }).room.lightTint.getHex()).toBe(dusk);
            const grade = stageGradeValue();
            blendStageGrade(['day', 'dusk', 'night'], HOME_3D.lighting.grade, home3dGradeBlend({ day: 0.5, sunset: 0.25 }), grade);
            expect(yard.lighting().grade.lift.getHex()).toBe(grade.lift.getHex());
            expect(yard.lighting().grade.saturationOffset).toBeCloseTo(grade.saturationOffset, 12);
            // The sun half gone with the night.
            const key = (yard as unknown as { key: THREE.DirectionalLight }).key;
            expect(key.intensity).toBeCloseTo(outdoor.keyIntensity * 0.5, 9);
        } finally {
            yard.dispose();
        }
    });

    it('leans the fill\'s ground toward a room\'s mood at its own share, so the sky over ground split holds', () => {
        const empty: RoomLayout = { id: 'main', w: 8, h: 6, placed: [] };
        const rug: PlacedItem = { instanceId: 'rug-1', furnitureId: moonlitRug.id, x: 1, y: 2, rot: 0, layer: 'rug' };
        const scene = make({ ...empty, placed: [rug] });
        try {
            const { indoor } = HOME_3D.lighting;
            const fill = (scene as unknown as { fill: THREE.HemisphereLight }).fill;
            const [sky0, ground0] = [new THREE.Color(indoor.fillSky), new THREE.Color(indoor.fillGround)];
            // Channel by channel, in linear light: the leaned ground over the leaned sky is the row's own share.
            for (const c of ['r', 'g', 'b'] as const) expect(fill.groundColor[c] / fill.color[c]).toBeCloseTo(ground0[c] / sky0[c], 9);
            const ground = fill.groundColor;
            expect(ground.getHex()).not.toBe(indoor.fillGround);
        } finally {
            scene.dispose();
        }
    });

    it('scales the point lights by the room\'s lightScale; the camp\'s pool keeps the shared intensity', () => {
        const source: Home3dLampSource = { id: 'l', x: 0, y: 0.5, z: 0, light: { color: 0xffc070, intensity: 0.9, distance: 2, decay: 1, lift: 0, flicker: false } };
        const room = new Home3dLamps();
        const plain = new Home3dLamps(4, 12, { glowOfReach: 1, glowAlpha: 0.5, glowLift: 0 });
        try {
            for (const lamps of [room, plain]) {
                lamps.setMode('lights');
                lamps.setSources([source]);
                lamps.setStrength(1);
                lamps.step(0, true, { x: 0, z: 0 });
            }
            expect(room.poolLights()[0].intensity).toBeCloseTo(0.9 * HOME_3D.lamps.lightScale, 9);
            expect(plain.poolLights()[0].intensity).toBeCloseTo(0.9, 9);
            // The glow is a mark laid on the picture: out of the room's ACES, in the camp's as before,
            // and graded by the time of day in both, as an additive layer takes it (`stage-grade.ts`).
            expect((room.glowMesh.material as THREE.Material).defines).toEqual({ [STAGE_GRADE_NO_CURVE]: '', [STAGE_GRADE_ADDITIVE]: '' });
            expect((plain.glowMesh.material as THREE.Material).defines).toEqual({ [STAGE_GRADE_ADDITIVE]: '' });
            expect((room.glowMesh.material as THREE.Material).toneMapped).toBe(true);
        } finally {
            room.dispose();
            plain.dispose();
        }
    });

    it('glows rather than casts on the phone model tier (Low, Medium, software), live', () => {
        const empty: RoomLayout = { id: 'main', w: 6, h: 5, placed: [] };
        const scene = make(empty);
        const phone = make(empty, { graphics: graphicsPreset('medium') });
        try {
            expect(scene.lighting().lamps.mode).toBe('lights');
            scene.setGraphics(graphicsPreset('low'));
            expect(scene.lighting().lamps.mode).toBe('glow');
            scene.setGraphics(graphicsPreset('ultra'));
            expect(scene.lighting().lamps.mode).toBe('lights');
            expect(phone.lighting().lamps.mode).toBe('glow');
        } finally {
            scene.dispose();
            phone.dispose();
        }
    });
});
