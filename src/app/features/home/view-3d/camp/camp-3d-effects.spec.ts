import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { PlotFacts } from '../../services/camp-3d-walk.service';
import type { WalkEffectFrame } from '../../services/walk-frame';
import { CAMP_3D } from '../../config/camp-3d.config';
import { getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { headingYaw } from '../../../../shared/lib/three/grid-world';
import type { ParticleFlipbookSheet } from '../../../../shared/lib/three/particle-flipbook';
import { ObjectFrameType } from '../../../../shared/types/dungeon-object-types';
import { campTestField, FLAT_VALUE, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { camp3dPieceModelId } from '../../lib/camp-model-ids';
import { DIG_MARKER_COLOUR } from '../../lib/garden-verbs';
import { WATERING, WATERING_SPAN_MS, wateringPlays } from '../../lib/watering';
import type { Home3dDefLookup } from '../shared/home-3d-layout';
import { HOME_3D_WORLD_PER_PX } from '../shared/home-3d-layout';
import type { Home3dTextureSource } from '../shared/home-3d-piece-mesh';
import { Camp3dDigOutline, camp3dDigStrip, Camp3dWater, camp3dWaterSpots, particleSheetMs } from './camp-3d-effects';
import { Camp3dProps, type Camp3dModelSource } from './camp-3d-props';

/**
 * The camp's parity effects (the bell's rock, the watering's drops and
 * splash, the dig-up outline): what the 2D plot plays over the yard, read
 * from the plot's frame and drawn on the heightfield. The scene's own
 * frame-by-frame draws are in `camp-3d-scene.spec.ts`.
 */

const flatHeight = (FLAT_VALUE * CAMP_3D.heightWorld) / 255;

describe('wateringPlays — the one timeline 2D and 3D both play', () => {
    it('is three drops spread over the bed, one gap apart, then the splash on the point', () => {
        expect(wateringPlays()).toEqual([
            { sheet: 'drop', dx: -5, dy: -10, atMs: 0 },
            { sheet: 'drop', dx: 0, dy: -12, atMs: 130 },
            { sheet: 'drop', dx: 5, dy: -14, atMs: 260 },
            { sheet: 'splash', dx: 0, dy: 0, atMs: 390 },
        ]);
        expect(WATERING_SPAN_MS).toBe(650);
    });

    it('plays the splash at once with no drop sheet, as 2D skips the drops\' waits', () => {
        expect(wateringPlays(false)).toEqual([{ sheet: 'splash', dx: 0, dy: 0, atMs: 0 }]);
    });
});

describe('camp3dDigStrip — the dig-up target, laid on the heightfield', () => {
    const field = campTestField();

    function area(positions: number[], indices: number[]): number {
        let sum = 0;
        for (let i = 0; i < indices.length; i += 3) {
            const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!].map(n => new THREE.Vector3(positions[n * 3], 0, positions[n * 3 + 2]));
            sum += b!.clone().sub(a!).cross(c!.clone().sub(a!)).length() / 2;
        }
        return sum;
    }

    it('outlines the frame\'s rectangle inside its edge on the flat yard, the bars never overlapping', () => {
        const dig = { x: FLAT_YARD_ORIGIN.x + 2 * CELL_PX, y: FLAT_YARD_ORIGIN.y + CELL_PX, w: 2 * CELL_PX, h: CELL_PX };
        const { positions, indices } = camp3dDigStrip(field, dig);
        expect(indices.length).toBeGreaterThan(0);
        for (let i = 1; i < positions.length; i += 3) expect(positions[i]).toBeCloseTo(flatHeight + CAMP_3D.effects.digLift, 9);
        const xs = positions.filter((_, i) => i % 3 === 0);
        expect(Math.min(...xs)).toBeCloseTo(dig.x * field.worldPerPx, 9);
        expect(Math.max(...xs)).toBeCloseTo((dig.x + dig.w) * field.worldPerPx, 9);
        // The bars' area is the frame's less its inside: no overlap, so the see-through gold is even.
        const t = CAMP_3D.effects.digLinePx;
        const px2 = field.worldPerPx ** 2;
        expect(area(positions, indices)).toBeCloseTo((dig.w * dig.h - (dig.w - 2 * t) * (dig.h - 2 * t)) * px2, 9);
    });

    it('follows the ground where it climbs: every vertex digLift over the heightfield under it', () => {
        // East of the flat square, on the ramp.
        const dig = { x: 230, y: 150, w: 2 * CELL_PX, h: 2 * CELL_PX };
        const { positions } = camp3dDigStrip(field, dig);
        const heights = new Set<number>();
        for (let i = 0; i < positions.length; i += 3) {
            const px = positions[i]! / field.worldPerPx;
            const py = positions[i + 2]! / field.worldPerPx;
            expect(positions[i + 1]).toBeCloseTo(field.heightAt(px, py) + CAMP_3D.effects.digLift, 9);
            heights.add(Math.round(positions[i + 1]! * 1e6));
        }
        // Cut along its length, so it bends with the slope rather than cutting through it.
        expect(heights.size).toBeGreaterThan(4);
    });

    it('lies over a floor decal and under the contact shadows; a rectangle with no inside draws nothing', () => {
        expect(CAMP_3D.effects.digLift).toBeGreaterThan(HOME_3D.floorLift.rug);
        expect(CAMP_3D.effects.digLift).toBeLessThan(CAMP_3D.view.shadowLift);
        expect(camp3dDigStrip(field, { x: 100, y: 100, w: 0, h: 16 }).indices).toEqual([]);
    });
});

describe('Camp3dDigOutline — one gold mesh, only while 2D shows the target', () => {
    const dig = { x: FLAT_YARD_ORIGIN.x, y: FLAT_YARD_ORIGIN.y, w: CELL_PX, h: CELL_PX };

    it('is unlit in 2D\'s gold at the stroke\'s 0.95, hidden without a target', () => {
        const outline = new Camp3dDigOutline(campTestField());
        expect(outline.mesh.visible).toBe(false);
        outline.set(dig);
        expect(outline.mesh.visible).toBe(true);
        expect(outline.mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
        expect(outline.mesh.material.color.getHex()).toBe(DIG_MARKER_COLOUR);
        expect(outline.mesh.material.opacity).toBe(CAMP_3D.effects.digOpacity);
        expect(outline.mesh.material.depthWrite).toBe(false);
        outline.set(undefined);
        expect(outline.mesh.visible).toBe(false);
        outline.dispose();
    });

    it('rebuilds its geometry only when the rectangle moves', () => {
        const outline = new Camp3dDigOutline(campTestField());
        outline.set(dig);
        const first = outline.mesh.geometry;
        outline.set({ ...dig });
        expect(outline.mesh.geometry).toBe(first);
        outline.set({ ...dig, x: dig.x + CELL_PX });
        expect(outline.mesh.geometry).not.toBe(first);
        outline.dispose();
    });
});

/** `Water_Spout_Drop.None` and `Water_Spout_Splash.None`, shaped as `particle/manifest.json` lists a sheet. */
const DROP: ParticleFlipbookSheet = {
    key: 'Water_Spout_Drop.None', image: 'Water_Spout_Drop.None.png', rows: 1, frames_per_row: 12, frame_width: 16, frame_height: 24,
};
const SPLASH: ParticleFlipbookSheet = {
    key: 'Water_Spout_Splash.None', image: 'Water_Spout_Splash.None.png', rows: 1, frames_per_row: 12, frame_width: 32, frame_height: 16,
};

function water(id: number, startedMs: number, at = { x: 150, y: 140 }): WalkEffectFrame {
    return { id, kind: 'water', instanceId: 'bed', x: at.x, y: at.y, startedMs };
}

describe('camp3dWaterSpots — the 2D timeline at the bed, on the ground', () => {
    const field = campTestField();

    it('stands each drop at its 2D spread and lift over the bed, and the splash on it, each from its own start', () => {
        const spots = camp3dWaterSpots(water(1, 1000), field, { drop: DROP, splash: SPLASH });
        expect(spots.map(spot => [spot.sheet, spot.startedMs])).toEqual([['drop', 1000], ['drop', 1130], ['drop', 1260], ['splash', 1390]]);
        const at = (px: number, py: number) => field.toWorld(px, py);
        expect(spots[0]!.x).toBeCloseTo(at(145, 140).x, 9);
        expect(spots[2]!.x).toBeCloseTo(at(155, 140).x, 9);
        // A frame rests on the ground: half a frame up, and a drop 2D's own lift higher.
        expect(spots[0]!.y).toBeCloseTo(at(145, 140).y + (DROP.frame_height / 2 + 10) * HOME_3D_WORLD_PER_PX, 9);
        expect(spots[3]!.y).toBeCloseTo(at(150, 140).y + (SPLASH.frame_height / 2) * HOME_3D_WORLD_PER_PX, 9);
        expect(spots[3]!.z).toBeCloseTo(at(150, 140).z, 9);
        // Each plays its row once, at the 2D loader's 30 fps.
        expect(spots[3]!.endMs).toBeCloseTo(1390 + particleSheetMs(SPLASH), 9);
        expect(particleSheetMs(SPLASH)).toBeCloseTo(400, 9);
    });

    it('splashes at once with no drop sheet, and pours only drops with no splash sheet', () => {
        expect(camp3dWaterSpots(water(1, 0), field, { drop: null, splash: SPLASH }).map(spot => [spot.sheet, spot.startedMs])).toEqual([['splash', 0]]);
        expect(camp3dWaterSpots(water(1, 0), field, { drop: DROP, splash: null }).map(spot => spot.sheet)).toEqual(['drop', 'drop', 'drop']);
    });
});

describe('Camp3dWater — the drops and the splash, one draw a sheet', () => {
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    const tint = new THREE.Color(1, 1, 1);

    function build(sheets: Record<string, ParticleFlipbookSheet | null> = { [WATERING.dropParticle]: DROP, [WATERING.splashParticle]: SPLASH }) {
        const texture = vi.fn(async () => new THREE.DataTexture(new Uint8Array(4), 1, 1));
        const sheet = vi.fn((key: string) => sheets[key] ?? null);
        return { water: new Camp3dWater(campTestField(), { sheet, texture }), texture, sheet };
    }

    it('holds the sheets\' whites under the bloom threshold, so a splash frame is never a one-frame flash', async () => {
        // The splash sheet's whites are 1.0 and each frame is up for a thirtieth of a second.
        expect(CAMP_3D.effects.waterOpacity * CAMP_3D.effects.waterBrightness).toBeLessThan(CAMP_3D.post.bloom.threshold);
        expect(CAMP_3D.effects.waterBrightness).toBeGreaterThanOrEqual(0.8);
        const { water: effects } = build();
        effects.sync([water(1, 0)]);
        await settle();
        const meshes = effects.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
        expect(meshes).toHaveLength(2);
        for (const mesh of meshes) expect(mesh.material.uniforms['uBrightness'].value).toBe(CAMP_3D.effects.waterBrightness);
    });

    it('starts a watering on the frame that first lists it, once, and plays it to the last frame of each sheet', async () => {
        const { water: effects, texture } = build();
        const listed = [water(4, 0)];
        effects.sync(listed);
        await settle();
        expect(texture).toHaveBeenCalledTimes(2);
        effects.step(10, tint);
        expect(effects.playing()).toEqual({ drops: 1, splashes: 0 });
        // The same id again starts nothing more.
        effects.sync(listed);
        effects.step(300, tint);
        expect(effects.playing()).toEqual({ drops: 3, splashes: 0 });
        effects.step(400, tint);
        expect(effects.playing().splashes).toBe(1);
        // The frame stops listing it at 650 ms; the splash still plays out, as 2D's sprite does.
        effects.sync([]);
        effects.step(700, tint);
        expect(effects.playing()).toEqual({ drops: 0, splashes: 1 });
        effects.step(390 + particleSheetMs(SPLASH) + 1, tint);
        expect(effects.playing()).toEqual({ drops: 0, splashes: 0 });
        expect(effects.meshes().every(mesh => !mesh.visible)).toBe(true);
        effects.dispose();
    });

    it('fetches nothing until a watering, ignores a ring, and plays a second watering beside the first', async () => {
        const { water: effects, texture } = build();
        effects.sync([{ id: 1, kind: 'ring', instanceId: 'bell', x: 0, y: 0, startedMs: 0 }]);
        await settle();
        expect(texture).not.toHaveBeenCalled();
        effects.sync([water(2, 0), water(3, 0, { x: 120, y: 120 })]);
        await settle();
        effects.step(1, tint);
        expect(effects.playing().drops).toBe(2);
        effects.dispose();
    });

    it('plays nothing, and raises nothing, when the manifest lacks the sheets or the picture never comes', async () => {
        const missing = build({});
        missing.water.sync([water(1, 0)]);
        await settle();
        missing.water.step(400, tint);
        expect(missing.texture).not.toHaveBeenCalled();
        expect(missing.water.playing()).toEqual({ drops: 0, splashes: 0 });
        missing.water.dispose();

        const failing = build();
        failing.texture.mockImplementation(() => Promise.reject(new Error('404')));
        failing.water.sync([water(1, 0)]);
        await settle();
        failing.water.step(400, tint);
        expect(failing.water.playing()).toEqual({ drops: 0, splashes: 0 });
        expect(failing.water.meshes()).toEqual([]);
        failing.water.dispose();
    });
});

describe('Camp3dProps.setRocks — a rung yard piece rocks about its feet', () => {
    const BELL: FurnitureDef = {
        id: 'fixture_bell',
        name: 'Fixture bell',
        label: 'Fixture bell',
        nameKey: 'fixture.bell',
        frameType: ObjectFrameType.Single,
        baseTexture: 'Fixture_Bell.None',
        footprint: { w: 1, h: 1 },
        art: { w: 15, h: 24 },
        layer: 'object',
        rotations: 4,
        size: 'small',
        category: 'statues',
        source: 'craft',
        shopWeight: 0,
        tint: 0x8ab0d8,
        itemTexture: 'fixture',
        interact: 'ring',
        // Out in the yard: a standing yard piece, with a model slot.
        outdoors: true,
    };
    const BELL_BOX: FurnitureDef = { ...BELL, id: 'fixture_bell_box', footprint: { w: 2, h: 2 }, art: { w: 32, h: 32 }, boxTop: 10 };
    const defs: Home3dDefLookup = id => (id === BELL.id ? BELL : id === BELL_BOX.id ? BELL_BOX : getFurnitureDef(id));
    const piece = (furnitureId: string, x: number, y: number, instanceId: string, rot: PlacedItem['rot'] = 0): PlacedItem =>
        ({ instanceId, furnitureId, x, y, rot, layer: 'object' });
    const YARD: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [piece(BELL.id, 1, 1, 'bell'), piece(BELL_BOX.id, 3, 1, 'box'), piece(BELL.id, 1, 4, 'turned', 1)] };
    const NO_ART: Home3dTextureSource = { load: () => Promise.reject(new Error('no art in this spec')) };
    const facts: PlotFacts = {
        terrainId: 'forest',
        painting: { key: 'forest-below', image: null, w: 320, h: 320 },
        yardOrigin: FLAT_YARD_ORIGIN,
        yard: YARD,
        house: null,
        sign: null,
    };
    const named = (props: Camp3dProps, name: string) => props.group.getObjectByName(name) as THREE.Mesh;

    it('turns a card in its own plane about its feet, and sets it back at rest when the ring ends', () => {
        const props = new Camp3dProps(facts, campTestField(), NO_ART, { sheets: () => undefined, defs });
        const card = named(props, 'home-3d-card:bell');
        const feet = card.position.clone();
        props.faceView(0.4);
        props.setRocks(new Map([['bell', 0.1]]), 0.4);
        // Clockwise on screen is a negative turn about the card's own +z (towards the lens).
        expect(card.rotation.z).toBeCloseTo(-0.1, 9);
        expect(card.rotation.y).toBeCloseTo(0.4, 9);
        expect(card.position.equals(feet)).toBe(true);
        expect(props.rockingPieces()).toEqual(['bell']);
        props.setRocks(new Map(), 0.4);
        expect(card.rotation.z).toBe(0);
        expect(props.rockingPieces()).toEqual([]);
        props.dispose();
    });

    it('turns a box about the axis towards the lens, through its feet on the ground', () => {
        const props = new Camp3dProps(facts, campTestField(), NO_ART, { sheets: () => undefined, defs });
        const box = named(props, 'home-3d-box:box');
        const yaw = 0.3;
        props.setRocks(new Map([['box', 0.12]]), yaw);
        const expected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), -0.12);
        expect(box.quaternion.angleTo(expected)).toBeLessThan(1e-6);
        expect(box.position.y).toBeCloseTo(flatHeight, 9);
        props.setRocks(new Map(), yaw);
        expect(box.quaternion.equals(new THREE.Quaternion())).toBe(true);
        props.dispose();
    });

    it('rocks the piece\'s model after its own heading where one stands, and gives the heading back after', async () => {
        const turned = YARD.placed[2]!;
        const slot = camp3dPieceModelId(turned, null, defs)!;
        const models: Camp3dModelSource = {
            load: async (id, placeholder) => (id === slot ? new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()) : placeholder),
        };
        const props = new Camp3dProps(facts, campTestField(), NO_ART, { sheets: () => undefined, defs, models });
        await props.settled();
        const model = props.modelObjects().find(object => object.userData['instanceId'] === 'turned')!;
        // A fitted model turns by its heading inside its holder (`home3dStandModel`), and the rock turns the holder
        // about its feet: what the model shows is the rock after the heading.
        const shown = (): THREE.Quaternion => model.children[0].getWorldQuaternion(new THREE.Quaternion());
        const rest = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingYaw(90));
        expect(shown().angleTo(rest)).toBeLessThan(1e-6);
        props.setRocks(new Map([['turned', 0.2]]), 0);
        const expected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.2).multiply(rest);
        model.updateMatrixWorld(true);
        expect(shown().angleTo(expected)).toBeLessThan(1e-6);
        expect(props.rockingPieces()).toEqual(['turned']);
        props.setRocks(new Map(), 0);
        model.updateMatrixWorld(true);
        expect(shown().angleTo(rest)).toBeLessThan(1e-6);
        props.dispose();
    });

    it('rocks nothing for a ring on a piece the yard does not stand', () => {
        const props = new Camp3dProps(facts, campTestField(), NO_ART, { sheets: () => undefined, defs });
        props.setRocks(new Map([['elsewhere', 0.1]]), 0);
        expect(props.rockingPieces()).toEqual([]);
        props.dispose();
    });
});
