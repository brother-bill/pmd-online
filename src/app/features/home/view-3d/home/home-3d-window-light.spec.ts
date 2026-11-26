import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { pinnedTownLight } from '../../../../shared/lib/three/look-switches';
import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { buildHome3dDiorama, home3dWindowLight } from './home-3d-diorama';
import { home3dPieces, home3dShell } from './home-3d-layout';
import { Home3dRoom } from './home-3d-room';
import { Home3dScene, home3dWindowHour, home3dWindowKeyColour, type Home3dSceneOptions } from './home-3d-scene';

/**
 * The room's daylight comes from its window and its night light from its
 * lamps (parent #4819): the key is the window's light, its direction the
 * shaft's, its colour and strength the hour's; under a shadow map the left
 * wall casts with the window cut out, so the key itself lights the patch.
 */

const ROOMS: RoomLayout[] = [
    { id: 'main', w: 6, h: 5, placed: [] },
    { id: 'main', w: 8, h: 6, placed: [] },
    { id: 'main', w: 12, h: 8, placed: [] },
    { id: 'main', w: 14, h: 10, placed: [] },
];

type Named = THREE.Mesh<THREE.BufferGeometry, THREE.Material>;

function named<T extends THREE.Object3D = Named>(root: THREE.Object3D, name: string): T {
    const found = root.getObjectByName(name);
    if (!found) throw new Error(`no ${name}`);
    return found as T;
}

function builtFor(layout: RoomLayout) {
    const shell = home3dShell(layout);
    const wallX = shell.floor.x - shell.floor.w / 2;
    return { shell, wallX, diorama: buildHome3dDiorama(shell, wallX, shell.faceHeight) };
}

describe('home3dWindowLight: one way for the shaft, the patch and the key', () => {
    it('comes back up the shaft, the indoor key\'s own direction', () => {
        const { shaft } = HOME_3D.diorama.window;
        const { keyFrom } = HOME_3D.lighting.indoor;
        for (const layout of ROOMS) {
            const light = home3dWindowLight(home3dShell(layout));
            expect(light.toward.length()).toBeCloseTo(1, 12);
            expect(light.toward.dot(new THREE.Vector3(-shaft.x, shaft.y, -shaft.z).normalize())).toBeCloseTo(1, 12);
            expect(light.toward.dot(new THREE.Vector3(keyFrom.x, keyFrom.y, keyFrom.z).normalize())).toBeCloseTo(1, 12);
            // From the window's side (the left), above, and a little from the lens's side.
            expect(light.toward.x).toBeLessThan(0);
            expect(light.toward.y).toBeGreaterThan(0);
            expect(light.toward.z).toBeGreaterThan(0);
        }
    });

    it('lands each corner of the opening on the floor along that way, and the patch inside the floor', () => {
        const win = HOME_3D.diorama.window;
        for (const layout of ROOMS) {
            const shell = home3dShell(layout);
            const light = home3dWindowLight(shell);
            const { floor, wallZ } = shell;
            const left = floor.x - floor.w / 2;
            expect(light.centre.x).toBeCloseTo(left + 0.01, 9);
            expect(light.centre.y).toBeCloseTo(win.sill + win.h / 2, 9);
            light.opening.forEach((corner, i) => {
                const landed = light.landing[i];
                expect(landed.y).toBeCloseTo(0.004, 9);
                // Straight back up the light's way from where it landed is the corner.
                const back = new THREE.Vector3().subVectors(corner, landed).normalize();
                expect(back.dot(light.toward)).toBeCloseTo(1, 9);
            });
            // The patch's middle is where the opening's middle lands.
            const middle = light.centre.clone().addScaledVector(light.toward, -(light.centre.y - 0.004) / light.toward.y);
            expect(light.patch.x).toBeCloseTo(middle.x, 9);
            expect(light.patch.z).toBeCloseTo(middle.z, 9);
            expect(light.patch.x - light.patch.w / 2).toBeGreaterThan(left);
            expect(light.patch.z - light.patch.d / 2).toBeGreaterThan(wallZ);
            expect(light.patch.z + light.patch.d / 2).toBeLessThan(floor.z + floor.d / 2);
        }
    });

    it('builds the shaft from the opening to those landings, and lays the patch on them', () => {
        const { shell, diorama } = builtFor(ROOMS[2]);
        try {
            const light = home3dWindowLight(shell);
            const shaft = named(diorama.group, 'home-3d-shaft');
            const positions = shaft.geometry.getAttribute('position');
            const alphas = shaft.geometry.getAttribute('alpha');
            const near = (a: THREE.Vector3, points: readonly THREE.Vector3[]) => points.some(point => point.distanceTo(a) < 1e-6);
            const at = new THREE.Vector3();
            for (let i = 0; i < positions.count; i++) {
                at.fromBufferAttribute(positions, i);
                // Bright at the window, gone at the floor.
                expect(near(at, alphas.getX(i) === 1 ? light.opening : light.landing)).toBe(true);
            }
            const patch = named(diorama.group, 'home-3d-sun-patch');
            expect(patch.position.x).toBeCloseTo(light.patch.x, 9);
            expect(patch.position.z).toBeCloseTo(light.patch.z, 9);
        } finally {
            diorama.dispose();
        }
    });
});

describe('the shaft through the hour', () => {
    it('sets with the sun as the key does: warmer and fainter at dusk, the moon by night', () => {
        const { diorama } = builtFor(ROOMS[1]);
        try {
            const win = HOME_3D.diorama.window;
            const { hour } = HOME_3D.lighting;
            const shaft = named<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(diorama.group, 'home-3d-shaft');
            const patch = named<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>(diorama.group, 'home-3d-sun-patch');
            const colour = () => (shaft.material.uniforms['colour'].value as THREE.Color).clone();
            const strength = () => shaft.material.uniforms['strength'].value as number;
            diorama.setDaylight(1, 0);
            const noon = colour();
            expect(noon.getHex()).toBe(win.shaftColour);
            expect(strength()).toBeCloseTo(win.shaftStrength, 12);
            diorama.setDaylight(1, 1);
            const dusk = colour();
            expect(dusk.getHex()).toBe(new THREE.Color(win.shaftColour).lerp(new THREE.Color(hour.dusk), hour.duskColourMix).getHex());
            expect(dusk.r / dusk.b).toBeGreaterThan(noon.r / noon.b);
            expect(strength()).toBeCloseTo(win.shaftStrength * hour.duskShare, 12);
            expect(patch.material.opacity).toBeCloseTo(win.patchAlpha * hour.duskShare, 12);
            expect(patch.material.color.equals(dusk)).toBe(true);
            // No sunset after dark: the moon's shaft whatever the dusk says.
            diorama.setDaylight(0, 1);
            expect(colour().getHex()).toBe(win.moonColour);
            expect(strength()).toBeCloseTo(win.moonStrength, 12);
        } finally {
            diorama.dispose();
        }
    });
});

describe('the window\'s shadow caster', () => {
    it('stands in the left wall and its window frame, writes nothing a camera sees, and shows only under a shadow map', () => {
        const { shell, wallX, diorama } = builtFor(ROOMS[2]);
        try {
            const caster = named<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>(diorama.group, 'home-3d-window-caster');
            expect(caster.castShadow).toBe(true);
            expect(caster.receiveShadow).toBe(false);
            expect(caster.material.colorWrite).toBe(false);
            expect(caster.material.depthWrite).toBe(false);
            caster.geometry.computeBoundingBox();
            const box = caster.geometry.boundingBox!;
            // In the wall's own box, the cross bars in the frame's depth out of its face.
            expect(box.min.x).toBeGreaterThanOrEqual(wallX - HOME_3D.wallThickness);
            expect(box.max.x).toBeLessThanOrEqual(wallX + 0.05 + 1e-6);
            expect(box.max.z).toBeLessThanOrEqual(shell.floor.z + shell.floor.d / 2 + 1e-9);
            expect(box.max.y).toBeCloseTo(shell.faceHeight + HOME_3D.diorama.beamHeight, 6);

            const win = HOME_3D.diorama.window;
            const patch = named<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>(diorama.group, 'home-3d-sun-patch');
            expect(caster.visible).toBe(false);
            diorama.setShadowMapped(true);
            expect(caster.visible).toBe(true);
            // The painted patch reads the same on every preset, over the key's light where it casts.
            expect(patch.material.opacity).toBeCloseTo(win.patchAlpha, 9);
            diorama.setShadowMapped(false);
            expect(caster.visible).toBe(false);
            expect(patch.material.opacity).toBeCloseTo(win.patchAlpha, 9);
        } finally {
            diorama.dispose();
        }
    });

    it('lets the key through the opening onto the patch, blocks it beside the window, and clears the wall further in', () => {
        for (const layout of ROOMS) {
            const { shell, diorama } = builtFor(layout);
            try {
                const light = home3dWindowLight(shell);
                const caster = named(diorama.group, 'home-3d-window-caster');
                caster.updateMatrixWorld(true);
                const hits = (x: number, z: number) => new THREE.Raycaster(new THREE.Vector3(x, 0.01, z), light.toward).intersectObject(caster).length > 0;
                const onFloor = (point: THREE.Vector3) => point.clone().addScaledVector(light.toward, -(point.y - 0.01) / light.toward.y);
                const win = HOME_3D.diorama.window;
                // Each of the four panes' middles lands lit.
                for (const dz of [-win.w / 4, win.w / 4]) {
                    for (const dy of [-win.h / 4, win.h / 4]) {
                        const pane = onFloor(light.centre.clone().add(new THREE.Vector3(0, dy, dz)));
                        expect(hits(pane.x, pane.z), `the pane at ${dz}, ${dy}`).toBe(false);
                    }
                }
                // A window's width toward the back or the front of the patch: the wall's shadow.
                expect(hits(light.patch.x, light.patch.z - win.w), 'behind the patch').toBe(true);
                expect(hits(light.patch.x, light.patch.z + win.w), 'before the patch').toBe(true);
                // The cross bars' shadows fall across the patch: one through its middle.
                const cross = onFloor(light.centre);
                expect(hits(cross.x, cross.z), 'the cross').toBe(true);
                // Past the wall's shadow the key reaches the floor over the wall's top.
                const reach = (shell.faceHeight + HOME_3D.diorama.beamHeight) * (-light.toward.x / light.toward.y);
                expect(hits(shell.floor.x - shell.floor.w / 2 + reach + 0.3, light.patch.z), 'past the band').toBe(false);
            } finally {
                diorama.dispose();
            }
        }
    });

    it('comes with the room, and follows its shadow map, a room built after the switch included', () => {
        const shell = home3dShell(ROOMS[1]);
        const build = () => new Home3dRoom(shell, home3dPieces(ROOMS[1]), {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0x6b5a48, furniture: () => null,
        }, { load: () => Promise.reject(new Error('no art in this spec')) });
        const room = build();
        const caster = () => named(room.group, 'home-3d-window-caster');
        expect(caster().visible).toBe(false);
        room.setShadowMapped(true);
        expect(caster().visible).toBe(true);
        room.setShadowMapped(false);
        expect(caster().visible).toBe(false);
        room.dispose();
        const yard = new Home3dRoom(home3dShell({ id: 'yard', w: 12, h: 8 }), [], {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null,
        }, { load: () => Promise.reject(new Error('no art in this spec')) });
        // The yard is outdoors: no window, nothing to cast.
        expect(yard.group.getObjectByName('home-3d-window-caster')).toBeUndefined();
        yard.setShadowMapped(true);
        yard.dispose();
    });
});

describe('home3dWindowHour: the window\'s light moves with the hour, sun to moon', () => {
    const { hour, indoor } = HOME_3D.lighting;
    const key = (frame: Parameters<typeof home3dWindowHour>[0]) => home3dWindowKeyColour(new THREE.Color(indoor.key), home3dWindowHour(frame));
    const warmth = (colour: THREE.Color) => colour.r / colour.b;

    it('is the whole sun by day, a setting one at dusk and the moon by night', () => {
        expect(home3dWindowHour(pinnedTownLight('day'))).toEqual({ day: 1, sunset: 0, keyShare: 1, fillShare: 1 });
        const dusk = home3dWindowHour(pinnedTownLight('dusk'));
        expect(dusk.day).toBe(1);
        expect(dusk.sunset).toBe(1);
        expect(dusk.keyShare).toBeCloseTo(hour.duskShare, 12);
        expect(dusk.fillShare).toBeCloseTo(hour.duskFill, 12);
        const night = home3dWindowHour(pinnedTownLight('night'));
        expect(night.day).toBe(0);
        // The town's night keyframe carries dusk 1 too: no sunset after dark.
        expect(night.sunset).toBe(0);
        expect(night.keyShare).toBeCloseTo(hour.moonShare, 12);
        expect(night.fillShare).toBeCloseTo(hour.nightFill, 12);
        // Dimmer each step, and the key falls further than the fill: the lamps carry the night.
        expect(dusk.keyShare).toBeLessThan(1);
        expect(night.keyShare).toBeLessThan(dusk.keyShare);
        expect(night.keyShare).toBeLessThan(night.fillShare);
        // A frame with no numbers is noon.
        expect(home3dWindowHour({ nightStrength: Number.NaN, duskMix: Number.NaN })).toEqual({ day: 1, sunset: 0, keyShare: 1, fillShare: 1 });
    });

    it('turns the key warmer at dusk and cool by night', () => {
        const day = key(pinnedTownLight('day'));
        expect(day.getHex()).toBe(indoor.key);
        const dusk = key(pinnedTownLight('dusk'));
        const night = key(pinnedTownLight('night'));
        expect(warmth(dusk)).toBeGreaterThan(warmth(day));
        expect(night.getHex()).toBe(hour.moon);
        expect(night.b).toBeGreaterThan(night.r);
    });
});

describe('Home3dScene: the key is the window\'s light', () => {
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
    interface Internals { key: THREE.DirectionalLight; fill: THREE.HemisphereLight; light(now: number): void; room: Home3dRoom }

    const art = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };
    const lamp = Object.values(FURNITURE_REGISTRY).find(def => def.emissive && def.layer === 'object')!;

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

    it('aims the room\'s key the window\'s way and the yard\'s the sun\'s', () => {
        const room = make(ROOMS[2]);
        const yard = make({ id: 'yard', w: 12, h: 8, placed: [] });
        try {
            const toKey = (scene: HeadlessScene) => {
                const { key } = scene as unknown as Internals;
                return new THREE.Vector3().subVectors(key.position, key.target.position).normalize();
            };
            expect(toKey(room).dot(home3dWindowLight(home3dShell(ROOMS[2])).toward)).toBeCloseTo(1, 9);
            const { keyPosition } = HOME_3D.lighting;
            expect(toKey(yard).dot(new THREE.Vector3(keyPosition.x, keyPosition.y, keyPosition.z).normalize())).toBeCloseTo(1, 9);
        } finally {
            room.dispose();
            yard.dispose();
        }
    });

    it('dims the key and the fill toward night, the shaft with them, and hands the room to its lamps', () => {
        let time: 'day' | 'dusk' | 'night' = 'day';
        const layout: RoomLayout = { ...ROOMS[1], placed: [{ instanceId: 'lamp-1', furnitureId: lamp.id, x: 2, y: 3, rot: 0, layer: 'object' }] };
        const scene = make(layout, { outdoorLight: () => pinnedTownLight(time) });
        const internals = scene as unknown as Internals;
        let now = 0;
        const read = (at: typeof time) => {
            time = at;
            now += 10_000;
            internals.light(now);
            const shaft = named<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(internals.room.group, 'home-3d-shaft');
            return {
                key: internals.key.intensity,
                fill: internals.fill.intensity,
                shaft: shaft.material.uniforms['strength'].value as number,
                lamps: scene.lighting().lamps.strength,
            };
        };
        try {
            const day = read('day');
            expect(day.key).toBeCloseTo(HOME_3D.lighting.indoor.keyIntensity, 9);
            expect(day.fill).toBeCloseTo(HOME_3D.lighting.indoor.fillIntensity, 9);
            expect(day.lamps).toBe(0);
            const dusk = read('dusk');
            expect(dusk.key).toBeCloseTo(day.key * HOME_3D.lighting.hour.duskShare, 9);
            expect(dusk.fill).toBeCloseTo(day.fill * HOME_3D.lighting.hour.duskFill, 9);
            expect(dusk.shaft).toBeLessThan(day.shaft);
            const night = read('night');
            expect(night.key).toBeCloseTo(day.key * HOME_3D.lighting.hour.moonShare, 9);
            expect(night.fill).toBeCloseTo(day.fill * HOME_3D.lighting.hour.nightFill, 9);
            expect(night.shaft).toBeLessThan(dusk.shaft);
            expect(night.lamps).toBe(1);
            // And back: the rig's rows are the day's, the hour only scales them.
            expect(read('day')).toEqual(day);
        } finally {
            scene.dispose();
        }
    });
});
