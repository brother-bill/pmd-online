import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY, getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { AMBIENCE_PARTICLE, AMBIENCE_SCALE } from '../../../../shared/config/room-effects.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { ParticleFlipbookSheet } from '../../../../shared/lib/three/particle-flipbook';
import { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import { ObjectFrameType } from '../../../../shared/types/dungeon-object-types';
import { bellSwayAngle, bellSwayMs } from '../../lib/bell-sway';
import { DIG_MARKER_COLOUR } from '../../lib/garden-verbs';
import { ambienceEmitterCells } from '../../lib/room-effects';
import type { Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import type { WalkEffectFrame } from '../../services/walk-frame';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { Home3dDigOutline, home3dAmbienceSpots, home3dDigBars, home3dRingRocks } from './home-3d-effects';
import { HOME_3D_WORLD_PER_PX, home3dPieces, home3dShell, type Home3dDefLookup } from './home-3d-layout';
import { home3dModelSpots } from './home-3d-models';
import { Home3dRoom, type Home3dModelSource, type Home3dTextureSource } from './home-3d-room';
import { Home3dScene } from './home-3d-scene';

/**
 * The 3D room's parity effects (the bell's rock, the dig-up outline and the
 * room's ambience): what the 2D room plays on top of what it is, read from
 * the room frame and the room's rows.
 */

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
    rotations: 1,
    size: 'small',
    category: 'statues',
    source: 'craft',
    shopWeight: 0,
    tint: 0x8ab0d8,
    itemTexture: 'fixture',
    interact: 'ring',
};
const BELL_BOX: FurnitureDef = { ...BELL, id: 'fixture_bell_box', footprint: { w: 2, h: 2 }, art: { w: 32, h: 32 }, boxTop: 10 };
const defs: Home3dDefLookup = id => (id === BELL.id ? BELL : id === BELL_BOX.id ? BELL_BOX : getFurnitureDef(id));

function item(furnitureId: string, x: number, y: number, instanceId = `${furnitureId}@${x},${y}`): PlacedItem {
    return { instanceId, furnitureId, x, y, rot: 0, layer: defs(furnitureId)!.layer };
}

const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [item(BELL.id, 1, 2, 'bell'), item(BELL_BOX.id, 4, 2, 'box')] };

const NO_ART: Home3dTextureSource = { load: () => Promise.reject(new Error('no art in this spec')) };

function ring(id: number, instanceId: string, startedMs: number): WalkEffectFrame {
    return { id, kind: 'ring', instanceId, x: 0, y: 0, startedMs };
}

function mesh(room: Home3dRoom, name: string): THREE.Mesh {
    let found: THREE.Mesh | undefined;
    room.group.traverse(child => {
        if (child.name === name) found = child as THREE.Mesh;
    });
    return found!;
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('home3dRingRocks — the ring\'s rock, 2D\'s sway in radians', () => {
    it('rocks each rung piece by bellSwayAngle, clockwise on screen, from its own start', () => {
        const rocks = home3dRingRocks([ring(1, 'bell', 1000), ring(2, 'box', 1200)], 1300, false, new Map());
        expect(rocks.get('bell')).toBeCloseTo(THREE.MathUtils.degToRad(bellSwayAngle(300)), 9);
        expect(rocks.get('box')).toBeCloseTo(THREE.MathUtils.degToRad(bellSwayAngle(100)), 9);
        expect(rocks.get('bell')).not.toBe(0);
    });

    it('restarts on a second ring: the frame lists the new ring, from its own start', () => {
        // `WalkEffectLog.endOn` takes the first ring off as the second starts.
        const second = home3dRingRocks([ring(7, 'bell', 2000)], 2050, false, new Map());
        expect(second.get('bell')).toBeCloseTo(THREE.MathUtils.degToRad(bellSwayAngle(50)), 9);
    });

    it('settles at rest once the sway is over, and rocks nothing under Reduce Motion', () => {
        expect(home3dRingRocks([ring(1, 'bell', 0)], bellSwayMs(), false, new Map()).get('bell')).toBe(0);
        expect(home3dRingRocks([ring(1, 'bell', 0)], 300, true, new Map()).size).toBe(0);
    });

    it('ignores a watering and a ring on no piece, and reuses the map it is given', () => {
        const out = new Map([['stale', 1]]);
        const effects: WalkEffectFrame[] = [{ id: 3, kind: 'water', instanceId: 'flower', x: 0, y: 0, startedMs: 0 }, { id: 4, kind: 'ring', x: 0, y: 0, startedMs: 0 }];
        expect(home3dRingRocks(effects, 100, false, out)).toBe(out);
        expect(out.size).toBe(0);
        expect(home3dRingRocks(undefined, 100, false, out).size).toBe(0);
    });
});

describe('Home3dRoom.setRocks — a rung piece rocks about its feet', () => {
    function build(): Home3dRoom {
        return new Home3dRoom(home3dShell(ROOM), home3dPieces(ROOM, defs), {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null,
        }, NO_ART);
    }

    it('turns a card in its own plane, about the feet it stands on, and sets it back at rest when the ring ends', () => {
        const room = build();
        const card = mesh(room, 'home-3d-card:bell');
        const feet = card.position.clone();
        room.faceView(0.4);
        room.setRocks(new Map([['bell', 0.1]]), 0.4);
        // Clockwise on screen is a negative turn about the card's own +z (towards the lens).
        expect(card.rotation.z).toBeCloseTo(-0.1, 9);
        expect(card.rotation.y).toBeCloseTo(0.4, 9);
        expect(card.position.equals(feet)).toBe(true);
        expect(room.rockingPieces()).toEqual(['bell']);

        room.setRocks(new Map(), 0.4);
        expect(card.rotation.z).toBe(0);
        expect(room.rockingPieces()).toEqual([]);
        room.dispose();
    });

    it('turns a box about the axis towards the lens, through its footprint\'s centre on the floor', () => {
        const room = build();
        const box = mesh(room, 'home-3d-box:box');
        const yaw = 0.3;
        room.setRocks(new Map([['box', 0.12]]), yaw);
        const expected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), -0.12);
        expect(box.quaternion.angleTo(expected)).toBeLessThan(1e-9);
        expect(box.position.y).toBe(0);
        room.setRocks(new Map(), yaw);
        expect(box.quaternion.equals(new THREE.Quaternion())).toBe(true);
        room.dispose();
    });

    it('rocks the piece\'s model where one stands for it', async () => {
        const room = build();
        const source: Home3dModelSource = {
            load: async () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()),
        };
        const spots = home3dModelSpots(ROOM, defs).length
            ? home3dModelSpots(ROOM, defs)
            : [{ instanceId: 'bell', modelId: 'fixture-model', x: 0, z: 0, w: 0.5, d: 0.5, rot: 0, heading: 0, maxH: 0.75 }];
        room.syncModels(spots, source);
        await settle();
        const holder = room.group.children.find(child => child.name === `home-3d-model:${spots[0]!.instanceId}`)!;
        room.setRocks(new Map([[spots[0]!.instanceId, 0.2]]), 0);
        const expected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.2);
        expect(holder.quaternion.angleTo(expected)).toBeLessThan(1e-6);
        room.setRocks(new Map(), 0);
        expect(holder.quaternion.equals(new THREE.Quaternion())).toBe(true);
        room.dispose();
    });
});

describe('Home3dDigOutline — the dig-up target, gold on the floor', () => {
    const dig = { x: 2 * CELL_PX, y: 3 * CELL_PX, w: 2 * CELL_PX, h: CELL_PX };

    it('outlines the frame\'s rectangle inside its edge, in four bars that never overlap', () => {
        const bars = home3dDigBars(ROOM, dig);
        const t = HOME_3D.effects.digLinePx * HOME_3D_WORLD_PER_PX;
        // Cell (2, 3) on an 8 x 6 room, two cells wide and one deep.
        const x0 = (2 - 4) * HOME_3D.cellWorld;
        const z0 = (3 - 3) * HOME_3D.cellWorld;
        expect(bars).toHaveLength(4);
        expect(bars[0]).toEqual({ x0, z0, x1: x0 + 2 * HOME_3D.cellWorld, z1: z0 + t });
        expect(bars[1]!.z1).toBeCloseTo(z0 + HOME_3D.cellWorld, 9);
        expect(bars[2]).toMatchObject({ x0, x1: x0 + t, z0: z0 + t });
        // Their areas add up to the frame's: no overlap, so the see-through gold is even.
        const area = bars.reduce((sum, bar) => sum + (bar.x1 - bar.x0) * (bar.z1 - bar.z0), 0);
        const outer = 2 * HOME_3D.cellWorld * HOME_3D.cellWorld;
        const inner = (2 * HOME_3D.cellWorld - 2 * t) * (HOME_3D.cellWorld - 2 * t);
        expect(area).toBeCloseTo(outer - inner, 9);
    });

    it('is one unlit mesh in 2D\'s gold, over the rugs and under the contact shadows, hidden without a target', () => {
        const outline = new Home3dDigOutline();
        expect(outline.mesh.visible).toBe(false);
        outline.set(ROOM, dig);
        expect(outline.mesh.visible).toBe(true);
        expect(outline.mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
        expect(outline.mesh.material.color.getHex()).toBe(DIG_MARKER_COLOUR);
        expect(outline.mesh.material.opacity).toBe(HOME_3D.effects.digOpacity);
        const positions = outline.mesh.geometry.getAttribute('position');
        for (let i = 0; i < positions.count; i++) expect(positions.getY(i)).toBeCloseTo(HOME_3D.floorLift.dig, 6);
        expect(HOME_3D.floorLift.dig).toBeGreaterThan(HOME_3D.floorLift.rug);
        expect(HOME_3D.floorLift.dig).toBeLessThan(HOME_3D.floorLift.shadow);
        outline.set(ROOM, undefined);
        expect(outline.mesh.visible).toBe(false);
        outline.dispose();
    });

    it('rebuilds its geometry only when the rectangle moves', () => {
        const outline = new Home3dDigOutline();
        outline.set(ROOM, dig);
        const first = outline.mesh.geometry;
        outline.set(ROOM, { ...dig });
        expect(outline.mesh.geometry).toBe(first);
        outline.set(ROOM, { ...dig, x: dig.x + CELL_PX });
        expect(outline.mesh.geometry).not.toBe(first);
        outline.dispose();
    });
});

describe('home3dAmbienceSpots — the 2D room\'s emitter cells', () => {
    it('hangs one emitter over each of the 2D lattice\'s cells, in step', () => {
        const spots = home3dAmbienceSpots(ROOM);
        const cells = ambienceEmitterCells(ROOM);
        expect(spots).toHaveLength(cells.length);
        spots.forEach((spot, i) => {
            expect(spot.x).toBeCloseTo((cells[i]!.x + 0.5 - ROOM.w / 2) * HOME_3D.cellWorld, 9);
            expect(spot.z).toBeCloseTo((cells[i]!.y + 0.5 - ROOM.h / 2) * HOME_3D.cellWorld, 9);
            expect(spot.y).toBe(HOME_3D.effects.ambienceRise);
            expect(spot.startedMs).toBe(0);
        });
        // Over the floor: row 0 is the wall.
        for (const cell of cells) expect(cell.y).toBeGreaterThanOrEqual(1);
    });
});

/** The scene with a GPU fake, as in `home-3d-scene.spec.ts`. */
class HeadlessHome3dScene extends Home3dScene {
    protected override createRenderer(): THREE.WebGLRenderer {
        return {
            render: () => undefined,
            dispose: () => undefined,
            forceContextLoss: () => undefined,
            renderLists: { dispose: () => undefined },
            setPixelRatio: () => undefined,
            setSize: () => undefined,
            getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
            info: { render: { calls: 0 } },
        } as unknown as THREE.WebGLRenderer;
    }
}

/** `Petal_Dance_Flower_Pink.None` as `particle/manifest.json` lists it (2026-11-19). */
const PETALS: ParticleFlipbookSheet = {
    key: 'Petal_Dance_Flower_Pink.None', image: 'Petal_Dance_Flower_Pink.None.png',
    rows: 1, frames_per_row: 8, frame_width: 16, frame_height: 16, row_directions: ['down'],
};

describe('Home3dScene — the ring, the dig target and the ambience, frame by frame', () => {
    const carpet = Object.values(FURNITURE_REGISTRY).find(def => def.layer === 'rug' && def.effects?.ambience === 'petals')!;
    /** The scene reads the registry: the real Chimecho Bell Stand, a card, rung. */
    const SCENE_ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [{ instanceId: 'bell', furnitureId: 'chimecho_bell_stand', x: 1, y: 2, rot: 0, layer: 'object' }] };
    const pose = { az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance };
    let callback: FrameRequestCallback | undefined;

    beforeEach(() => {
        vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => {
            callback = next;
            return 1;
        });
        vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    function frameWith(extra: Partial<Home3dRoomFrame>): Home3dRoomFrame {
        const leader = { species: 'Pikachu', variant: {}, x: 0, y: 0, dir: 'down' as const, moving: false, running: false, sitting: false };
        return { roomId: 'main', leader, ghosts: [], residents: [], prompt: null, ...extra };
    }

    function open(
        layout: RoomLayout,
        frame: () => Home3dRoomFrame | null,
        options: { reducedMotion?: boolean; sheet?: ParticleFlipbookSheet | null; picture?: () => Promise<THREE.Texture> } = {},
    ) {
        // On the prototype: the constructor already asks for the room's sheet.
        const image = vi.spyOn(PmdAssetTextures.prototype, 'image').mockImplementation(
            options.picture ?? (async () => new THREE.DataTexture(new Uint8Array(128 * 16 * 4), 128, 16)),
        );
        const sheetFor = vi.fn((key: string) => (key === AMBIENCE_PARTICLE.petals && options.sheet !== null ? options.sheet ?? PETALS : null));
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), layout, {
            camera: { step: () => pose },
            frame,
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art: { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null },
            reducedMotion: options.reducedMotion ?? false,
            particleSheet: sheetFor,
        });
        const internals = scene as unknown as { stage: { scene: THREE.Scene }; sprites: { load(): Promise<unknown> } };
        vi.spyOn(internals.sprites, 'load').mockImplementation(() => new Promise(() => undefined));
        return { scene, stage: internals.stage.scene, image, sheetFor };
    }

    /** The draws the effects add: each visible effect mesh is one (none carries material groups). */
    function effectDraws(stage: THREE.Scene): number {
        let calls = 0;
        stage.traverseVisible(object => {
            if (object instanceof THREE.Mesh && (object.name === 'home-3d-ambience' || object.name === 'home-3d-dig-target')) calls++;
        });
        return calls;
    }

    it('adds no draw at rest: no ring, no dig target, no ambience', () => {
        const { scene, stage } = open(SCENE_ROOM, () => frameWith({}));
        scene.start();
        callback!(16);
        expect(effectDraws(stage)).toBe(0);
        expect(scene.effects()).toEqual({ rocking: [], dig: false, ambience: null, emotes: 0 });
        scene.dispose();
    });

    it('rocks the rung bell from the frame\'s ring, restarts it on a second, and adds no draw', () => {
        let effects: WalkEffectFrame[] = [ring(1, 'bell', 0)];
        const { scene, stage } = open(SCENE_ROOM, () => frameWith({ effects }));
        scene.start();
        const card = stage.getObjectByName('home-3d-card:bell') as THREE.Mesh;
        callback!(200);
        expect(card.rotation.z).toBeCloseTo(-THREE.MathUtils.degToRad(bellSwayAngle(200)), 9);
        expect(scene.effects().rocking).toEqual(['bell']);
        effects = [ring(2, 'bell', 300)];
        callback!(350);
        expect(card.rotation.z).toBeCloseTo(-THREE.MathUtils.degToRad(bellSwayAngle(50)), 9);
        expect(effectDraws(stage)).toBe(0);
        effects = [];
        callback!(400);
        expect(card.rotation.z).toBe(0);
        expect(scene.effects().rocking).toEqual([]);
        scene.dispose();
    });

    it('keeps the bell still under Reduce Motion', () => {
        const { scene, stage } = open(SCENE_ROOM, () => frameWith({ effects: [ring(1, 'bell', 0)] }), { reducedMotion: true });
        scene.start();
        callback!(200);
        expect((stage.getObjectByName('home-3d-card:bell') as THREE.Mesh).rotation.z).toBe(0);
        scene.dispose();
    });

    it('draws the dig target as one draw while the frame carries it', () => {
        let dig: Home3dRoomFrame['dig'] = { x: CELL_PX, y: 2 * CELL_PX, w: CELL_PX, h: CELL_PX };
        const { scene, stage } = open(SCENE_ROOM, () => frameWith(dig ? { dig } : {}));
        scene.start();
        callback!(16);
        expect(effectDraws(stage)).toBe(1);
        expect(scene.effects().dig).toBe(true);
        dig = undefined;
        callback!(32);
        expect(effectDraws(stage)).toBe(0);
        scene.dispose();
    });

    it('drifts the room\'s ambience from the 2D sheet over the 2D emitter cells, as one draw', async () => {
        const layout: RoomLayout = { ...SCENE_ROOM, placed: [...SCENE_ROOM.placed, item(carpet.id, 1, 4)] };
        const { scene, stage, image, sheetFor } = open(layout, () => frameWith({}));
        await scene.ambienceSettled();
        scene.start();
        callback!(16);
        expect(sheetFor).toHaveBeenCalledWith(AMBIENCE_PARTICLE.petals);
        expect(image).toHaveBeenCalledWith('particle/Petal_Dance_Flower_Pink.None.png');
        const ambience = stage.getObjectByName('home-3d-ambience') as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
        expect(ambience.geometry.instanceCount).toBe(ambienceEmitterCells(layout).length);
        expect((ambience.material.uniforms['uSize']!.value as THREE.Vector2).x).toBeCloseTo(16 * HOME_3D_WORLD_PER_PX * AMBIENCE_SCALE.petals, 9);
        expect(effectDraws(stage)).toBe(1);
        expect(scene.effects().ambience).toEqual({ key: PETALS.key, emitters: 5 });

        // Reduce Motion turns it off rather than freezing it, and it comes back after.
        scene.setReducedMotion(true);
        expect(stage.getObjectByName('home-3d-ambience')).toBeUndefined();
        expect(scene.effects().ambience).toBeNull();
        scene.setReducedMotion(false);
        await scene.ambienceSettled();
        callback!(32);
        expect(effectDraws(stage)).toBe(1);

        // The carpet taken up: the room has no ambience, and no draw.
        scene.showRoom(SCENE_ROOM, { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null }, '');
        callback!(48);
        expect(effectDraws(stage)).toBe(0);
        scene.dispose();
    });

    it('plays an effect over spots of the caller\'s own, until it is asked for no more', async () => {
        const { scene, stage } = open(SCENE_ROOM, () => frameWith({}));
        const at = (x: number) => ({ x, y: 1, z: 0, startedMs: 0 });
        scene.playAt(new Map([['petals', [at(0), at(1)]]]));
        await settle();
        scene.start();
        callback!(16);
        const mesh = () => stage.getObjectByName('home-3d-ambience') as THREE.Mesh<THREE.InstancedBufferGeometry> | undefined;
        expect(mesh()!.geometry.instanceCount).toBe(2);
        scene.playAt(new Map([['petals', [at(0), at(1), at(2)]]]));
        callback!(32);
        expect(effectDraws(stage)).toBe(1);
        expect(mesh()!.geometry.instanceCount).toBe(3);
        scene.playAt(new Map());
        expect(mesh()).toBeUndefined();
        scene.dispose();
    });

    it('draws nothing, and raises nothing, when the manifest has no sheet or the picture never comes', async () => {
        const layout: RoomLayout = { ...SCENE_ROOM, placed: [...SCENE_ROOM.placed, item(carpet.id, 1, 4)] };
        const missing = open(layout, () => frameWith({}), { sheet: null });
        await settle();
        missing.scene.start();
        callback!(16);
        expect(missing.image).not.toHaveBeenCalled();
        expect(effectDraws(missing.stage)).toBe(0);
        missing.scene.dispose();

        const failing = open(layout, () => frameWith({}), { picture: () => Promise.reject(new Error('404')) });
        await failing.scene.ambienceSettled();
        expect(failing.image).toHaveBeenCalledTimes(1);
        failing.scene.start();
        callback!(16);
        expect(effectDraws(failing.stage)).toBe(0);
        failing.scene.dispose();
    });
});
