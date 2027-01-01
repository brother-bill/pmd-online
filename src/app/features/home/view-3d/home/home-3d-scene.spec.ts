import { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import { GROUND_TIMBER } from '../../../../shared/lib/home-draw/yard-ground';
import { PMD_BILLBOARD_DEPTH_NUDGE, PmdBillboard } from '../../../../shared/lib/three/pmd-billboard';
import { MODEL_FILE, type ModelParser } from '../../../../shared/lib/three/pmd-model-library';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import { STAGE_SET_CAMERA, STAGE_SET_MAX_AZIMUTH } from '../../../../shared/config/stage-set-camera.config';
import { home3dActors } from './home-3d-actors';
import type { Home3dRoomFrame } from '../../services/home-3d-frame';
import { Home3dScene, type Home3dSceneOptions } from './home-3d-scene';
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY, getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { HOME_3D_WALK, home3dWalkFollowX } from '../../config/home-3d-walk.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { ObjectFrameType } from '../../../../shared/types/dungeon-object-types';
import { yardGroundCut } from '../../../../shared/lib/home-draw/yard-ground';
import type { Home3dArt, Home3dImageArt } from './home-3d-art';
import { Home3dCursor } from './home-3d-cursor';
import {
    home3dCursorRect,
    home3dEmptyHandCursor,
    home3dPiece,
    home3dPieces,
    home3dShell,
    home3dYardShell,
    type Home3dBox,
    type Home3dDefLookup,
    type Home3dPiece,
} from './home-3d-layout';
import { Home3dRoom, type Home3dTextureSource, type Home3dYardArt } from './home-3d-room';
import { Home3dLamps, home3dLampSources } from './home-3d-lamps';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/** Scope the GPU fake to this scene, leaving other specs' three.js untouched. */
class HeadlessHome3dScene extends Home3dScene {
    readonly rendered = vi.fn<(scene: THREE.Scene, camera: THREE.Camera) => void>();
    /** Field initialisers run after `super()`, so the GPU spies live on the class, for a constructor that throws. */
    static readonly gpu = { dispose: vi.fn(), forceContextLoss: vi.fn() };

    protected override createRenderer(): THREE.WebGLRenderer {
        return {
            render: (scene: THREE.Scene, camera: THREE.Camera) => this.rendered(scene, camera),
            dispose: () => HeadlessHome3dScene.gpu.dispose(),
            forceContextLoss: () => HeadlessHome3dScene.gpu.forceContextLoss(),
            renderLists: { dispose: () => undefined },
            setPixelRatio: () => undefined,
            setSize: () => undefined,
            getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
            info: { render: { calls: 7 } },
        } as unknown as THREE.WebGLRenderer;
    }
}

/**
 * What the home's 3D room is made of (ticket #1583, step 2), built in jsdom
 * with no renderer: `Home3dRoom` is everything `Home3dScene` draws, so this
 * is the scene spec. The renderer's lifecycle (park, dispose, context loss,
 * wake) is the e2e's, on a real context.
 */

const wallDef = Object.values(FURNITURE_REGISTRY).find(def => def.layer === 'wall' && !def.placeholder)!;
const rugDef = Object.values(FURNITURE_REGISTRY).find(def => def.layer === 'rug')!;

// Pin the standing art and kinds independently of registry box cuts.
const CARD: FurnitureDef = {
    id: 'fixture_card',
    name: 'Fixture card',
    label: 'Fixture card',
    nameKey: 'fixture.card',
    frameType: ObjectFrameType.Single,
    baseTexture: 'Fixture_Card.None',
    footprint: { w: 1, h: 1 },
    art: { w: 16, h: 24 },
    layer: 'object',
    rotations: 4,
    size: 'small',
    category: 'seating',
    source: 'wares',
    shopWeight: 0,
    tint: 0x8a6a3e,
    itemTexture: 'fixture',
};
const CARD_TABLE: FurnitureDef = {
    ...CARD,
    id: 'fixture_table',
    baseTexture: 'Fixture_Table.None',
    footprint: { w: 2, h: 2 },
    art: { w: 32, h: 32 },
};
/** A piece that gives light: a flame, up its post. */
const CARD_LAMP: FurnitureDef = {
    ...CARD,
    id: 'fixture_lamp',
    baseTexture: 'Fixture_Lamp.None',
    emissive: { color: 0xffc46a, radius: 22, lift: 0.75, flicker: true },
};
const fixtureDefs: Home3dDefLookup = id => {
    if (id === CARD.id) return CARD;
    if (id === CARD_TABLE.id) return CARD_TABLE;
    if (id === CARD_LAMP.id) return CARD_LAMP;
    return getFurnitureDef(id);
};

let counter = 0;
function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot: 0, layer: fixtureDefs(furnitureId)!.layer };
}

const ROOM: RoomLayout = {
    id: 'main',
    w: 8,
    h: 6,
    placed: [item(CARD.id, 1, 2), item(CARD_TABLE.id, 4, 2), item(wallDef.id, 2, 0), item(rugDef.id, 1, 3)],
};

/** Every load resolves to a fresh texture, or fails for the arts listed. */
function textures(failing: (art: Home3dArt) => boolean = () => false): Home3dTextureSource & { loads: Home3dArt[] } {
    const loads: Home3dArt[] = [];
    return {
        loads,
        load: art => {
            loads.push(art);
            const texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32);
            texture.flipY = true;
            return failing(art) ? Promise.reject(new Error('404')) : Promise.resolve(texture);
        },
    };
}

const SURFACE: Home3dArt = { kind: 'atlas', base: 'tilesets/TemporalTower/dungeon-atlas', frame: 'tileset_0_floor_0' };
const WALL: Home3dArt = { kind: 'atlas', base: 'tilesets/DarknightRelic/dungeon-atlas', frame: 'tileset_0_wall_0' };

function build(source = textures(), furniture?: (piece: Home3dPiece) => Home3dImageArt | null): Home3dRoom {
    return new Home3dRoom(home3dShell(ROOM), home3dPieces(ROOM, fixtureDefs), {
        floor: { art: SURFACE, repeatY: 1 },
        wall: { art: WALL, repeatY: 2 },
        trim: 0x8a6a3e,
        furniture: furniture ?? (piece => (piece.sheet ? { kind: 'image', image: `objects/${piece.sheet}.png`, region: null } : null)),
    }, source);
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function named(room: Home3dRoom, prefix: string): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    room.group.traverse(child => {
        if (child.name.startsWith(prefix)) out.push(child as THREE.Mesh);
    });
    return out;
}

describe('Home3dRoom — the room the 3D view draws', () => {
    it('keeps the Light walk draw-call budget at pieces + 16 + actors, including material groups and the lamps\' glow', async () => {
        const layout: RoomLayout = { ...ROOM, w: 12, h: 8, placed: [
            ...ROOM.placed,
            ...Array.from({ length: 53 }, (_, n) => item('table', n % 12, 1 + Math.floor(n / 12))),
            // Three lamps at night, on Light: three glows, ONE draw.
            item(CARD_LAMP.id, 1, 6), item(CARD_LAMP.id, 5, 6), item(CARD_LAMP.id, 9, 6),
        ] };
        const pieces = home3dPieces(layout, fixtureDefs);
        const room = new Home3dRoom(home3dShell(layout), pieces, {
            floor: { art: SURFACE, repeatY: 1 }, wall: { art: WALL, repeatY: 2 }, trim: 0,
            furniture: piece => piece.sheet ? { kind: 'image', image: `${piece.sheet}.png`, region: null } : null,
        }, textures());
        const lamps = new Home3dLamps();
        lamps.setMode('glow');
        lamps.setSources(home3dLampSources(pieces, fixtureDefs));
        lamps.setStrength(1);
        lamps.step(0, false, { x: 0, z: 0 });
        expect(lamps.state().glows).toBe(3);
        const texture = new THREE.Texture();
        const actors = home3dActors(layout, actorFrame()).map(actor => new PmdBillboard({
            dexId: '0025', variantId: '0000', animations: new Map([['Idle', {
                name: 'Idle', texture, imageSize: { w: 16, h: 128 }, frameSize: { w: 16, h: 16 },
                durations: [1], feetTexels: 0,
                frames: new Map(Array.from({ length: 8 }, (_, row) => [`${row}_0`, { x: 0, y: row * 16, w: 16, h: 16 }])),
            }]]),
        }, { facing: actor.facing }));
        const scene = new THREE.Scene();
        scene.add(room.group, lamps.group, ...actors.map(actor => actor.mesh));
        await settle();
        try {
            // WebGL submits each visible material group separately, even
            // when several groups share a material (the back wall does).
            let calls = 0;
            scene.traverseVisible(object => {
                if (!(object instanceof THREE.Mesh)) return;
                calls += Array.isArray(object.material)
                    ? object.geometry.groups.filter((group: { materialIndex?: number }) => (object.material as THREE.Material[])[group.materialIndex ?? 0].visible).length
                    : Number(object.material.visible);
            });
            expect(pieces).toHaveLength(60);
            expect(actors).toHaveLength(3);
            expect(calls).toBeGreaterThanOrEqual(pieces.length + actors.length);
            // +14: the shell, and the diorama's dressing (owner 2026-11-04): its
            // wood, glass, light shaft and sun patch, and the left wall's two groups.
            // (Home room 3D surfaces, 2026-11-19: the painted corner shade's draw is
            // gone, the occlusion is the surfaces' own aoMap; the trim is in the wood.)
            // +1 (home room 3D light): the lamps' glow decal, one instanced draw however many lamps.
            // +1 (2026-11-19): every piece's soft contact shadow, one instanced draw, on Light too.
            // +2 (2026-11-20): the doorway's lantern glass and its light spill; its wood is in the dressing's.
            expect(room.shadowBlobs().length).toBeGreaterThan(50);
            expect(calls).toBeLessThanOrEqual(pieces.length + 18 + actors.length);
        } finally {
            lamps.dispose();
            room.dispose();
            for (const actor of actors) actor.dispose();
            texture.dispose();
        }
    });

    it('draws every placed piece, by kind: cards for standing pieces, decals for rugs and wall art', () => {
        const room = build();
        expect(room.counts()).toEqual({ furniture: 4, cards: 2, boxes: 0, floorDecals: 1, wallDecals: 1 });
        expect(named(room, 'home-3d-card:')).toHaveLength(2);
        expect(named(room, 'home-3d-floor:')).toHaveLength(1);
        expect(named(room, 'home-3d-wall:')).toHaveLength(1);
    });

    it('hands the picker its STANDING pieces by instance id — cards and boxes, never the decals', () => {
        const room = build();
        const standing = room.standingPieces();
        expect([...standing.keys()]).toEqual([ROOM.placed[0].instanceId, ROOM.placed[1].instanceId]);
        expect(standing.get(ROOM.placed[1].instanceId)!.name).toBe(`home-3d-card:${ROOM.placed[1].instanceId}`);
        // A sync builds the list again: a piece gone is no longer there to hit.
        room.sync(home3dPieces({ ...ROOM, placed: ROOM.placed.slice(1) }, fixtureDefs));
        expect([...room.standingPieces().keys()]).toEqual([ROOM.placed[1].instanceId]);
        room.dispose();
    });

    it('highlights one piece without touching its picture, names what is drawn of it for the outline, keeps it through a re-draw, and lets it go', async () => {
        const room = build();
        await settle();
        const mesh = (instanceId: string) => room.group.getObjectByName(`home-3d-card:${instanceId}`) as THREE.Mesh;
        const colour = (instanceId: string) => (mesh(instanceId).material as THREE.MeshBasicMaterial).color.clone();
        const [card, table] = ROOM.placed;
        room.setHighlight(table.instanceId);
        expect(room.highlightedPiece()).toBe(table.instanceId);
        // The outline is the scene's (`pieceObjects`): the picture's own colour stays the walk's.
        expect(colour(table.instanceId).getHex()).toBe(0xffffff);
        expect(room.pieceObjects(table.instanceId)).toEqual([mesh(table.instanceId)]);
        // Moved, it is a new mesh under the same id, and still the highlight's.
        const moved = ROOM.placed.map(item => (item === table ? { ...item, x: 5 } : item));
        room.sync(home3dPieces({ ...ROOM, placed: moved }, fixtureDefs));
        await settle();
        expect(room.highlightedPiece()).toBe(table.instanceId);
        expect(room.pieceObjects(table.instanceId)).toEqual([mesh(table.instanceId)]);
        room.setHighlight(card.instanceId);
        expect([colour(table.instanceId).getHex(), colour(card.instanceId).getHex()]).toEqual([0xffffff, 0xffffff]);
        room.setHighlight(null);
        expect(room.highlightedPiece()).toBeNull();
        // An id the room does not draw lights nothing.
        room.setHighlight('gone-1');
        expect(room.highlightedPiece()).toBeNull();
        expect(room.pieceObjects('gone-1')).toEqual([]);
        room.dispose();
    });

    it('makes furniture cards meshes that face the view plane about the vertical axis only — never a THREE.Sprite', () => {
        const room = build();
        let sprites = 0;
        room.group.traverse(child => {
            if (child instanceof THREE.Sprite) sprites++;
        });
        expect(sprites).toBe(0);
        room.faceView(0.35);
        const cards = room.cardMeshes();
        expect(cards.length).toBeGreaterThan(1);
        // Every card at the camera's yaw, wherever it stands: a flat prop
        // facing the view plane, not one turned to the lens's position.
        expect(new Set(cards.map(mesh => mesh.position.x)).size).toBeGreaterThan(1);
        for (const mesh of cards) {
            expect(mesh).toBeInstanceOf(THREE.Mesh);
            expect(mesh.rotation.x).toBe(0);
            expect(mesh.rotation.z).toBe(0);
            expect(mesh.rotation.y).toBe(0.35);
            // Anchored at the bottom-centre: the geometry starts at the feet.
            mesh.geometry.computeBoundingBox();
            expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(0, 12);
        }
    });

    it('lays one floor plane with its picture repeated once per cell, and a wall face repeated per column', async () => {
        const room = build();
        await settle();
        const floors = named(room, 'home-3d-floor');
        const floor = floors.find(mesh => mesh.name === 'home-3d-floor')!;
        const floorMap = (floor.material as THREE.MeshLambertMaterial).map!;
        expect(floorMap.wrapS).toBe(THREE.RepeatWrapping);
        expect(floorMap.repeat.toArray()).toEqual([8, 5]);

        const back = named(room, 'home-3d-back-wall')[0];
        const materials = back.material as THREE.MeshLambertMaterial[];
        // BoxGeometry's +z group is the face.
        expect(materials[4].map!.repeat.toArray()).toEqual([8, 2]);
        expect(back.geometry).toBeInstanceOf(THREE.BoxGeometry);
        // The diorama's cutaway: a full-height left wall papered like the back, a low right one.
        expect(named(room, 'home-3d-side-wall')).toHaveLength(1);
        const left = named(room, 'home-3d-left-wall')[0];
        expect((left.material as THREE.MeshLambertMaterial[])[0].map!.repeat.toArray()).toEqual([5, 2]);
    });

    it('keeps a piece hidden until its picture arrives, and shows its tint if it never does', async () => {
        const source = textures(art => art.kind === 'image' && art.image === `objects/${CARD.baseTexture}.png`);
        const room = build(source);
        const chair = named(room, 'home-3d-card:').find(mesh => mesh.userData['furnitureId'] === CARD.id)!;
        expect(chair.visible).toBe(false);
        await settle();
        expect(chair.visible).toBe(true);
        const material = chair.material as THREE.MeshBasicMaterial;
        expect(material.map).toBeNull();
        expect(material.color.getHex()).toBe(CARD.tint);
        const table = named(room, 'home-3d-card:').find(mesh => mesh.userData['furnitureId'] === CARD_TABLE.id)!;
        expect((table.material as THREE.MeshBasicMaterial).map).not.toBeNull();
    });

    it('lays every contact shadow as ONE soft instanced draw, shown at every tier', () => {
        const room = build();
        const shadows = room.group.getObjectByName('home-3d-shadows') as THREE.InstancedMesh;
        expect(shadows).toBeInstanceOf(THREE.InstancedMesh);
        expect(shadows.count).toBe(room.shadowBlobs().length);
        expect(shadows.count).toBeGreaterThan(0);
        expect(shadows.visible).toBe(true);
        const material = shadows.material as THREE.MeshBasicMaterial;
        expect(material.alphaMap).toBeInstanceOf(THREE.DataTexture);
        expect(material.opacity).toBe(HOME_3D.shadowAlpha);
        for (const blob of room.shadowBlobs()) expect(blob.y).toBeCloseTo(HOME_3D.floorLift.shadow, 6);
        expect(room.counts().furniture).toBe(4);
    });

    it('frees every geometry and material, and its own repeated textures, on dispose', async () => {
        const room = build();
        await settle();
        const geometries: THREE.BufferGeometry[] = [];
        const repeats: THREE.Texture[] = [];
        room.group.traverse(child => {
            const mesh = child as THREE.Mesh;
            if (mesh.geometry) geometries.push(mesh.geometry);
        });
        const floor = named(room, 'home-3d-floor').find(mesh => mesh.name === 'home-3d-floor')!;
        repeats.push((floor.material as THREE.MeshLambertMaterial).map!);
        const disposed = vi.fn();
        for (const geometry of geometries) geometry.addEventListener('dispose', disposed);
        const repeatDisposed = vi.fn();
        repeats[0].addEventListener('dispose', repeatDisposed);

        room.dispose();
        expect(disposed).toHaveBeenCalledTimes(geometries.length);
        expect(repeatDisposed).toHaveBeenCalledOnce();
        expect(room.group.parent).toBeNull();
    });
});

describe('Home3dRoom — the room follows the editor (ticket #1583, step 3)', () => {
    it('adds a placed piece and drops a removed one, keeping every piece that did not move', () => {
        const room = build();
        const before = named(room, 'home-3d-card:');
        const chair = before.find(mesh => mesh.userData['furnitureId'] === CARD.id)!;
        const lamp = item(CARD.id, 6, 4);
        const next: RoomLayout = { ...ROOM, placed: [...ROOM.placed.filter(p => p.furnitureId !== CARD_TABLE.id), lamp] };
        room.sync(home3dPieces(next, fixtureDefs));
        const after = named(room, 'home-3d-card:');
        expect(room.counts()).toEqual({ furniture: 4, cards: 2, boxes: 0, floorDecals: 1, wallDecals: 1 });
        expect(after).toContain(chair);
        expect(after.some(mesh => mesh.name === `home-3d-card:${lamp.instanceId}`)).toBe(true);
        expect(after.some(mesh => mesh.userData['furnitureId'] === CARD_TABLE.id)).toBe(false);
        expect(room.instanceIds()).toEqual(next.placed.map(p => p.instanceId));
        // The cards that turn to the camera are the ones drawn.
        expect(room.cardMeshes()).toHaveLength(2);
    });

    it('frees what a removed piece drew, its contact shadow included', () => {
        const room = build();
        const shadowCount = room.shadowBlobs().length;
        const table = named(room, 'home-3d-card:').find(mesh => mesh.userData['furnitureId'] === CARD_TABLE.id)!;
        const disposed = vi.fn();
        table.geometry.addEventListener('dispose', disposed);
        const materialDisposed = vi.fn();
        (table.material as THREE.MeshBasicMaterial).addEventListener('dispose', materialDisposed);
        room.sync(home3dPieces({ ...ROOM, placed: ROOM.placed.filter(p => p.furnitureId !== CARD_TABLE.id) }, fixtureDefs));
        expect(disposed).toHaveBeenCalledOnce();
        expect(table.parent).toBeNull();
        expect(materialDisposed).toHaveBeenCalledOnce();
        expect(room.shadowBlobs()).toHaveLength(shadowCount - 1);
    });
});

describe('Home3dCursor — the editor cursor in 3D (WCAG 2.4.11, 1.4.1)', () => {
    function cursor() {
        const source = textures();
        const c = new Home3dCursor(ROOM, source);
        return { c, source };
    }

    function within(c: Home3dCursor, prefix: string): THREE.Mesh[] {
        const out: THREE.Mesh[] = [];
        c.group.traverse(child => {
            if (child.name.startsWith(prefix)) out.push(child as THREE.Mesh);
        });
        return out;
    }
    const lines = (c: Home3dCursor) => within(c, 'home-3d-cursor-line:');
    const bands = (c: Home3dCursor) => within(c, 'home-3d-cursor-band:');

    it('outlines the footprint in white inside black, drawn over everything', () => {
        const { c } = cursor();
        c.set({ rect: home3dCursorRect(ROOM, { x: 2, y: 3 }, 2, 1), valid: true, ghost: null });
        c.frame(0.01, 0);
        const white = lines(c).filter(mesh => mesh.visible);
        const black = bands(c).filter(mesh => mesh.visible);
        expect(white).toHaveLength(4);
        expect(black).toHaveLength(4);
        for (const mesh of white) {
            const material = mesh.material as THREE.MeshBasicMaterial;
            expect(material.color.getHex()).toBe(0xffffff);
            expect(material.depthTest).toBe(false);
        }
        for (const mesh of black) expect((mesh.material as THREE.MeshBasicMaterial).color.getHex()).toBe(0x000000);
        expect(Math.min(...white.map(m => m.renderOrder))).toBeGreaterThan(Math.max(...black.map(m => m.renderOrder)));
    });

    it('keeps the line 2 CSS px wide at any zoom', () => {
        const { c } = cursor();
        c.set({ rect: home3dCursorRect(ROOM, { x: 2, y: 3 }, 1, 1), valid: true, ghost: null });
        c.frame(0.01, 0);
        const near = lines(c)[0].scale.z;
        c.frame(0.04, 0);
        const far = lines(c)[0].scale.z;
        expect(near).toBeCloseTo(0.02, 12);
        expect(far).toBeCloseTo(0.08, 12);
        // The black band is wider than the line on both sides.
        expect(bands(c)[0].scale.z).toBeGreaterThan(far);
    });

    it('crosses a refused cell out, so the verdict is a shape and not only a colour', () => {
        const { c } = cursor();
        c.set({ rect: home3dCursorRect(ROOM, { x: 2, y: 3 }, 1, 1), valid: true, ghost: null });
        c.frame(0.01, 0);
        expect(c.crossed).toBe(false);
        expect(lines(c).filter(mesh => mesh.visible)).toHaveLength(4);
        c.set({ rect: home3dCursorRect(ROOM, { x: 2, y: 3 }, 1, 1), valid: false, ghost: null });
        c.frame(0.01, 0);
        expect(c.crossed).toBe(true);
        expect(lines(c).filter(mesh => mesh.visible)).toHaveLength(6);
    });

    it('carries the piece in hand as a see-through ghost card, turned to the view plane', () => {
        const { c } = cursor();
        const candidate = { ...item(CARD.id, 3, 2), instanceId: 'home-3d-ghost' };
        const piece = home3dPiece(ROOM, candidate, fixtureDefs)!;
        c.set({ rect: home3dCursorRect(ROOM, { x: 3, y: 2 }, 1, 1), valid: true, ghost: { piece, art: null } });
        c.frame(0.01, 0.35);
        const ghost = c.ghostMesh!;
        expect(ghost.name).toBe('home-3d-ghost');
        const material = ghost.material as THREE.MeshBasicMaterial;
        expect(material.transparent).toBe(true);
        expect(material.opacity).toBeLessThan(1);
        expect(material.depthWrite).toBe(false);
        expect(ghost.position.x).toBeCloseTo(piece.kind === 'card' ? piece.x : 0, 12);
        expect(ghost.rotation.y).toBe(0.35);
        // Moving the cursor moves the same ghost; empty hands drop it.
        const moved = home3dPiece(ROOM, { ...candidate, x: 5 }, fixtureDefs)!;
        c.set({ rect: home3dCursorRect(ROOM, { x: 5, y: 2 }, 1, 1), valid: true, ghost: { piece: moved, art: null } });
        expect(c.ghostMesh).toBe(ghost);
        expect(ghost.position.x).toBeCloseTo(moved.kind === 'card' ? moved.x : 0, 12);
        c.set({ rect: home3dCursorRect(ROOM, { x: 5, y: 2 }, 1, 1), valid: true, ghost: null });
        expect(c.ghostMesh).toBeNull();
        expect(ghost.parent).toBeNull();
    });

    it('is hidden when the editor shows no cursor, and frees itself on dispose', () => {
        const { c } = cursor();
        c.set(null);
        expect(c.group.visible).toBe(false);
        const parent = new THREE.Group();
        parent.add(c.group);
        c.dispose();
        expect(c.group.parent).toBeNull();
    });
});

/**
 * A boxy piece is a box (doc 58 §2.3, ticket H58-F2). The same fixture
 * table draws as a card without a cut and as a box with one.
 */
describe('Home3dRoom — a boxy piece is one box mesh (doc 58 §2.3)', () => {
    const TABLE: FurnitureDef = { ...CARD_TABLE, boxTop: 10 };
    const defs: Home3dDefLookup = id => (id === CARD_TABLE.id ? TABLE : fixtureDefs(id));
    const table = ROOM.placed.find(p => p.furnitureId === CARD_TABLE.id)!;

    function buildBoxes(layout: RoomLayout = ROOM, source = textures()): Home3dRoom {
        return new Home3dRoom(home3dShell(layout), home3dPieces(layout, defs), {
            floor: { art: SURFACE, repeatY: 1 },
            wall: { art: WALL, repeatY: 2 },
            trim: 0x8a6a3e,
            furniture: piece => (piece.sheet ? { kind: 'image', image: `objects/${piece.sheet}.png`, region: null } : null),
        }, source);
    }

    it('draws the table as a box, the rest as before', () => {
        const room = buildBoxes();
        expect(room.counts()).toEqual({ furniture: 4, cards: 1, boxes: 1, floorDecals: 1, wallDecals: 1 });
        expect(named(room, 'home-3d-box:')).toHaveLength(1);
        expect(room.cardMeshes().map(mesh => mesh.userData['furnitureId'])).toEqual([CARD.id]);
    });

    it('is one mesh of five quads, one material and one texture: still one draw call per piece', async () => {
        const source = textures();
        const room = buildBoxes(ROOM, source);
        await settle();
        // Every piece is exactly one furniture mesh.
        const pieces = ['home-3d-card:', 'home-3d-box:', 'home-3d-floor:', 'home-3d-wall:'].flatMap(prefix => named(room, prefix));
        expect(pieces).toHaveLength(ROOM.placed.length);
        const box = named(room, 'home-3d-box:')[0];
        expect(box.userData['furnitureId']).toBe(CARD_TABLE.id);
        expect(box.geometry).toBeInstanceOf(THREE.BufferGeometry);
        expect(box.geometry.getAttribute('position').count).toBe(20);
        expect(box.geometry.getAttribute('uv').count).toBe(20);
        expect(box.geometry.getIndex()!.count).toBe(5 * 6);
        expect(Array.isArray(box.material)).toBe(false);
        const material = box.material as THREE.MeshBasicMaterial;
        expect(material.vertexColors).toBe(true);
        expect(material.alphaTest).toBe(0.5);
        expect(material.map).toBeInstanceOf(THREE.Texture);
        expect(box.visible).toBe(true);
        // One picture loaded for it, the same file its card drew.
        expect(source.loads.filter(art => art.kind === 'image' && art.image === `objects/${TABLE.baseTexture}.png`)).toHaveLength(1);
        // The shade is in the vertex colours: the right side's four corners at 0.8.
        const colours = Array.from(box.geometry.getAttribute('color').array as Float32Array);
        const shades = Array.from({ length: 20 }, (_, i) => colours[i * 3]);
        expect(shades.filter(v => Math.abs(v - HOME_3D.boxShade) < 1e-6)).toHaveLength(4);
        expect(shades.filter(v => v === 1)).toHaveLength(16);
    });

    it('disposes the generated atlas when a placed box leaves the room', async () => {
        const source = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32);
        const cachedDisposed = vi.spyOn(source, 'dispose');
        const room = buildBoxes(ROOM, { loads: [], load: () => Promise.resolve(source) });
        await settle();
        const box = named(room, 'home-3d-box:')[0];
        const material = box.material as THREE.MeshBasicMaterial;
        const atlasDisposed = vi.spyOn(material.map!, 'dispose');
        room.sync(home3dPieces({ ...ROOM, placed: ROOM.placed.filter(p => p !== table) }, defs));
        expect(atlasDisposed).toHaveBeenCalledOnce();
        expect(cachedDisposed).not.toHaveBeenCalled();
        room.dispose();
        expect(atlasDisposed).toHaveBeenCalledOnce();
        source.dispose();
    });

    it('disposes a textured ghost’s atlas when the cursor clears', async () => {
        const c = new Home3dCursor(ROOM, textures());
        const piece = home3dPiece(ROOM, table, defs)!;
        c.set({ rect: home3dCursorRect(ROOM, { x: 4, y: 2 }, 2, 2), valid: true,
            ghost: { piece, art: { kind: 'image', image: 'fixture.png', region: null } } });
        await settle();
        const material = c.ghostMesh!.material as THREE.MeshBasicMaterial;
        const atlasDisposed = vi.spyOn(material.map!, 'dispose');
        c.set(null);
        expect(atlasDisposed).toHaveBeenCalledOnce();
        c.dispose();
        expect(atlasDisposed).toHaveBeenCalledOnce();
    });

    it('stands on its footprint and never turns to the camera', () => {
        const room = buildBoxes();
        const box = named(room, 'home-3d-box:')[0];
        const piece = home3dPiece(ROOM, table, defs) as Home3dBox;
        expect(box.position.toArray()).toEqual([piece.x, 0, piece.z]);
        room.faceView(0.35);
        expect(box.rotation.toArray().slice(0, 3)).toEqual([0, 0, 0]);
        box.geometry.computeBoundingBox();
        expect(box.geometry.boundingBox!.min.y).toBeCloseTo(0, 6);
        expect(box.geometry.boundingBox!.max.y).toBeCloseTo(piece.height, 6);
    });

    it('rebuilds a box turned where it stands', () => {
        const room = buildBoxes();
        const before = named(room, 'home-3d-box:')[0];
        const turned: RoomLayout = { ...ROOM, placed: ROOM.placed.map(p => (p === table ? { ...p, rot: 2 as const } : p)) };
        room.sync(home3dPieces(turned, defs));
        const after = named(room, 'home-3d-box:');
        expect(after).toHaveLength(1);
        expect(after[0]).not.toBe(before);
        expect(before.parent).toBeNull();
    });

    it('carries a held box as a see-through ghost box, turned with the piece', () => {
        const c = new Home3dCursor(ROOM, textures());
        const candidate: PlacedItem = { ...table, instanceId: 'home-3d-ghost', x: 1, y: 3 };
        const piece = home3dPiece(ROOM, candidate, defs)!;
        c.set({ rect: home3dCursorRect(ROOM, { x: 1, y: 3 }, 2, 2), valid: true, ghost: { piece, art: null } });
        c.frame(0.01, 0.35);
        const ghost = c.ghostMesh!;
        expect(ghost.geometry.getAttribute('position').count).toBe(20);
        const material = ghost.material as THREE.MeshBasicMaterial;
        expect(material.transparent).toBe(true);
        expect(material.opacity).toBe(HOME_3D.cursor.ghostOpacity);
        expect(ghost.rotation.y).toBe(0);
        // Turning the piece in hand builds the turned box.
        const turned = home3dPiece(ROOM, { ...candidate, rot: 1 }, defs)!;
        c.set({ rect: home3dCursorRect(ROOM, { x: 1, y: 3 }, 2, 2), valid: true, ghost: { piece: turned, art: null } });
        expect(c.ghostMesh).not.toBe(ghost);
        expect(c.ghostMesh!.geometry.getAttribute('position').count).toBe(20);
        c.dispose();
    });
});

describe('Home3dRoom — the yard is outdoors (owner playtest 2026-10-07)', () => {
    const YARD: RoomLayout = { id: EXTERIOR_ID, w: 5, h: 5, placed: [item('pot', 1, 1), item('house_normal', 0, 4)] };
    const CUT = yardGroundCut({ x: 180, y: 156 }, YARD, { w: 504, h: 552 })!;
    const GROUND: Home3dImageArt = { kind: 'image', image: 'feature/district/forest.png', region: CUT.region };
    const HOUSE: Home3dImageArt = { kind: 'image', image: 'objects/House.png', region: { x: 0, y: 0, w: 112, h: 112 } };
    const yardArt = (ground: Home3dImageArt | null = GROUND, house: Home3dImageArt | null = HOUSE): Home3dYardArt => ({
        shell: home3dYardShell(YARD, ground ? CUT : null, house ? { w: 112, h: 112, door: { x: 40, y: 40 } } : null),
        ground,
        house,
    });

    /** A yard handed every interior surface there is, which it must not draw. */
    function buildYard(source = textures(), yard: Home3dYardArt | null = yardArt()): Home3dRoom {
        return new Home3dRoom(home3dShell(YARD), home3dPieces(YARD), {
            floor: { art: SURFACE, repeatY: 1 },
            wall: { art: WALL, repeatY: 2 },
            trim: 0x8a6a3e,
            furniture: piece => (piece.sheet ? { kind: 'image', image: `objects/${piece.sheet}.png`, region: null } : null),
            yard,
        }, source);
    }

    it('never loads an interior surface: no floor plane, no back wall, no side walls', async () => {
        const source = textures();
        const room = buildYard(source);
        await settle();
        expect(source.loads).not.toContainEqual(SURFACE);
        expect(source.loads).not.toContainEqual(WALL);
        expect(source.loads.some(art => art.kind === 'atlas')).toBe(false);
        expect(named(room, 'home-3d-floor').filter(mesh => mesh.name === 'home-3d-floor')).toEqual([]);
        expect(named(room, 'home-3d-back-wall')).toEqual([]);
        expect(named(room, 'home-3d-side-wall')).toEqual([]);
    });

    it('stands on a separate ground plane carrying the camp painting, over generic grass', async () => {
        const source = textures();
        const room = buildYard(source);
        await settle();
        expect(source.loads).toContainEqual(GROUND);
        const ground = named(room, 'home-3d-yard-ground');
        expect(ground).toHaveLength(1);
        const material = ground[0].material as THREE.MeshLambertMaterial;
        expect(material.map).not.toBeNull();
        // One picture, never tiled: it IS the ground there.
        expect(material.map!.repeat.toArray()).toEqual([1, 1]);
        const grass = named(room, 'home-3d-yard-grass');
        expect(grass).toHaveLength(1);
        expect((grass[0].material as THREE.MeshLambertMaterial).color.getHex()).toBe(BALANCE.homeYard.grass);
        expect(ground[0].position.y).toBeGreaterThan(grass[0].position.y);
        expect(named(room, 'home-3d-yard-veil')).toHaveLength(4);
    });

    it('editor open shows bounds: the veil dims the margin and stops exactly on the cells\' outline', async () => {
        // The camp's 3D draws the yard as trodden ground with no cell lines
        // (`camp-world.ts`, `dirtEdge`) and hands over while the editor is
        // open (`Camp3dWalkService`), so the cells' true bounds are this view's to draw.
        const room = buildYard();
        await settle();
        const { grid } = home3dShell(YARD);
        const lo = gridToWorld(grid, 0, 0);
        const hi = gridToWorld(grid, grid.w, grid.h);
        const bands = named(room, 'home-3d-yard-veil').map(mesh => new THREE.Box3().setFromObject(mesh));
        expect(bands).toHaveLength(4);
        const e = 1e-9;
        // No band covers a cell…
        for (const band of bands) {
            const overlapX = Math.min(band.max.x, hi.x) - Math.max(band.min.x, lo.x);
            const overlapZ = Math.min(band.max.z, hi.z) - Math.max(band.min.z, lo.z);
            expect(overlapX <= e || overlapZ <= e).toBe(true);
        }
        // …and every side of the cells has a band edge lying on it, its whole length.
        const spans = (a0: number, a1: number, b0: number, b1: number) => a0 <= b0 + e && a1 >= b1 - e;
        expect(bands.some(b => Math.abs(b.max.z - lo.z) < e && spans(b.min.x, b.max.x, lo.x, hi.x))).toBe(true);
        expect(bands.some(b => Math.abs(b.min.z - hi.z) < e && spans(b.min.x, b.max.x, lo.x, hi.x))).toBe(true);
        expect(bands.some(b => Math.abs(b.max.x - lo.x) < e && spans(b.min.z, b.max.z, lo.z, hi.z))).toBe(true);
        expect(bands.some(b => Math.abs(b.min.x - hi.x) < e && spans(b.min.z, b.max.z, lo.z, hi.z))).toBe(true);
        // Dimmed, so the margin reads apart from the cells.
        for (const mesh of named(room, 'home-3d-yard-veil')) {
            const material = mesh.material as THREE.MeshBasicMaterial;
            expect(material.opacity).toBe(BALANCE.homeYard.veil.alpha);
            expect(material.opacity).toBeGreaterThan(0);
        }
    });

    it('falls back to generic grass alone when there is no painting, or no facts at all', () => {
        for (const yard of [yardArt(null, null), null]) {
            const source = textures();
            const room = buildYard(source, yard);
            expect(named(room, 'home-3d-yard-grass')).toHaveLength(1);
            expect(named(room, 'home-3d-yard-ground')).toEqual([]);
            expect(source.loads.some(art => art === SURFACE || art === WALL)).toBe(false);
        }
    });

    it('stands the structure on its door, upright and facing the open front', async () => {
        const room = buildYard();
        const facade = named(room, 'home-3d-yard-house')[0];
        expect(facade.visible).toBe(false);
        await settle();
        expect(facade.visible).toBe(true);
        expect(facade.rotation.toArray().slice(0, 3)).toEqual([0, 0, 0]);
        facade.geometry.computeBoundingBox();
        expect(facade.geometry.boundingBox!.min.y).toBeCloseTo(0, 12);
    });

    it('keeps drawing its pieces, the yard-only one included', () => {
        const room = buildYard();
        expect(room.counts().furniture).toBe(2);
        expect(named(room, 'home-3d-card:').map(mesh => mesh.userData['furnitureId']).sort()).toEqual(['house_normal', 'pot']);
    });

    it("lights its cards like the camp's, so the town's light reaches them once, through the scene's lights", () => {
        const room = buildYard();
        const pot = named(room, 'home-3d-card:').find(mesh => mesh.userData['furnitureId'] === 'pot')!;
        expect(pot.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        room.setLightTint(0x6070a0);
        // No multiply on a lit card: the ambient and key already carry the tint.
        expect((pot.material as THREE.MeshLambertMaterial).color.getHex()).toBe(0xffffff);
        room.setLightTint(0xffffff);
        expect((pot.material as THREE.MeshLambertMaterial).color.getHex()).toBe(0xffffff);
    });
});

describe('Home3dScene — one room frame and stable billboards per tick', () => {
    const art = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };
    const pose = { az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance };

    function sheet() {
        return {
            dexId: '0025', variantId: '0000', animations: new Map([['Idle', {
                name: 'Idle', texture: new THREE.Texture(), imageSize: { w: 16, h: 128 }, frameSize: { w: 16, h: 16 },
                durations: [1], feetTexels: 0,
                frames: new Map(Array.from({ length: 8 }, (_, row) => [`${row}_0`, { x: 0, y: row * 16, w: 16, h: 16 }])),
            }]]),
        };
    }

    it('reads the frame once a tick, hands the camera and the view that same frame, and adds each billboard mesh once', async () => {
        let callback: FrameRequestCallback | undefined;
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => {
            callback = next;
            return 1;
        });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const frames: Home3dRoomFrame[] = [];
        const frame = vi.fn(() => {
            const next = actorFrame();
            frames.push(next);
            return next;
        });
        const step = vi.fn((_dt: number, _frame: Home3dRoomFrame | null) => pose);
        const framed = vi.fn();
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), { ...ROOM, placed: [] }, {
            camera: { step },
            frame,
            framed,
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art,
        });
        const internals = scene as unknown as { stage: { scene: THREE.Scene }; sprites: { load(): Promise<unknown> } };
        const load = vi.spyOn(internals.sprites, 'load').mockImplementation(async () => sheet());
        const add = vi.spyOn(internals.stage.scene, 'add');
        try {
            scene.start();
            callback!(16);
            await settle();
            for (let tick = 2; tick <= 12; tick++) callback!(16 * tick);
            expect(frame).toHaveBeenCalledTimes(12);
            frames.forEach((built, i) => {
                expect(step.mock.calls[i][1]).toBe(built);
                expect(framed.mock.calls[i][0]).toBe(built);
            });
            // Leader, ghost and resident: one load and one add each, however many frames.
            expect(load).toHaveBeenCalledTimes(3);
            const meshes = add.mock.calls.flat();
            expect(meshes).toHaveLength(3);
            expect(new Set(meshes).size).toBe(3);
            for (const mesh of meshes) expect(mesh.parent).toBe(internals.stage.scene);
            expect(scene.counts().residentsShown).toBe(1);
        } finally {
            scene.dispose();
            raf.mockRestore();
            cancel.mockRestore();
        }
    });
});

function actorFrame(): Home3dRoomFrame {
    const actor = { species: 'Pikachu', variant: { shiny: true }, x: 0, y: 0, dir: 'down' as const, moving: false };
    return { roomId: 'main', leader: { ...actor, running: false, sitting: false }, ghosts: [{ ...actor, id: 'peer' }], residents: [{ ...actor, id: 'resident' }], prompt: null };
}


describe('Home3dScene — the leader runs and sits as 2D shows it (doc 77 §6)', () => {
    const art = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };

    /** A sheet with Idle and Walk, four frames of 6 ticks (100 ms) each, so a speed shows in the frame drawn. */
    function walkSheet() {
        const anim = (name: string) => ({
            name, texture: new THREE.Texture(), imageSize: { w: 64, h: 128 }, frameSize: { w: 16, h: 16 },
            durations: [6, 6, 6, 6], feetTexels: 0,
            frames: new Map(Array.from({ length: 32 }, (_, n) => [`${n >> 2}_${n & 3}`, { x: (n & 3) * 16, y: (n >> 2) * 16, w: 16, h: 16 }])),
        });
        return { dexId: '0025', variantId: '0000', animations: new Map([['Idle', anim('Idle')], ['Walk', anim('Walk')]]) };
    }

    /** The scene on `layout`, its frames from `frame`, ticked by hand; `tick(ms)` draws one frame. */
    async function harness(layout: RoomLayout, frame: () => Home3dRoomFrame, pose: () => { az: number; polar: number; dist: number }) {
        let callback: FrameRequestCallback | undefined;
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => {
            callback = next;
            return 1;
        });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), layout, {
            camera: { step: () => pose() },
            frame,
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art,
        });
        const internals = scene as unknown as {
            sprites: { load(): Promise<unknown> };
            room: Home3dRoom;
            camera: THREE.PerspectiveCamera;
            actors: { billboards(): { id: string; billboard: PmdBillboard }[] };
        };
        vi.spyOn(internals.sprites, 'load').mockImplementation(async () => walkSheet());
        scene.start();
        callback!(16);
        await settle();
        return {
            internals,
            tick: (ms: number) => callback!(ms),
            billboard: (id: string) => internals.actors.billboards().find(entry => entry.id === id)!.billboard,
            dispose: () => {
                scene.dispose();
                raf.mockRestore();
                cancel.mockRestore();
            },
        };
    }

    const body = { species: 'Pikachu', variant: {}, x: 3.5 * CELL_PX, y: 3.5 * CELL_PX, dir: 'right' as const, moving: true };
    const startPose = () => ({ az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance });

    it('plays a running leader\'s Walk at the run\'s speed, and a walking leader\'s and a ghost\'s at 1', async () => {
        let running = true;
        const h = await harness({ ...ROOM, placed: [] }, () => ({
            roomId: 'main',
            leader: { ...body, running, sitting: false },
            ghosts: [{ ...body, id: 'mate' }],
            residents: [],
            prompt: null,
        }), startPose);
        try {
            h.tick(1000);
            const leader = h.billboard('leader');
            const ghost = h.billboard('peer:mate');
            expect(leader.role).toBe('Walk');
            expect(leader.playbackSpeed).toBe(BALANCE.walkerRunLegsTimeScale);
            expect(ghost.playbackSpeed).toBe(1);
            // The run's clock: 100 ms on the page is 100 × the time scale on the animation's.
            const from = leader.animationMs(1000);
            h.tick(1100);
            expect(leader.animationMs(1100) - from).toBeCloseTo(100 * BALANCE.walkerRunLegsTimeScale, 9);
            expect(ghost.animationMs(1100) - ghost.animationMs(1000)).toBeCloseTo(100, 9);

            // Stops running, still walking: the walk's own speed, from the frame it was on.
            running = false;
            const at = leader.animationMs(1100);
            h.tick(1100);
            expect(leader.playbackSpeed).toBe(1);
            expect(leader.animationMs(1100)).toBeCloseTo(at, 9);
            h.tick(1200);
            expect(leader.animationMs(1200) - leader.animationMs(1100)).toBeCloseTo(100, 9);
        } finally {
            h.dispose();
        }
    });

    it('draws the walker as big as the floor under it says, all the way across the room\'s depth (owner 2026-12-21)', async () => {
        let row = 0.5;
        const h = await harness({ ...ROOM, placed: [] }, () => ({
            roomId: 'main',
            leader: { ...body, y: row * CELL_PX, running: false, sitting: false },
            // A ghost standing still by the back wall, and a resident by the front.
            ghosts: [{ ...body, id: 'mate', y: 0.5 * CELL_PX, moving: false }],
            residents: [{ ...body, id: 'pal', y: (ROOM.h - 0.5) * CELL_PX, moving: false }],
            prompt: null,
        }), startPose);
        try {
            const scene = h.internals as unknown as Home3dScene;
            scene.resize(1280, 720, 1);
            h.tick(1000);
            await settle();
            // The drawing buffer's height: what the sprite's pixels are counted in.
            const bufferHeight = (scene as unknown as { stage: { viewport: THREE.Vector2 } }).stage.viewport.y;
            const camera = h.internals.camera;
            const forward = camera.getWorldDirection(new THREE.Vector3());
            const sizes: number[] = [];
            for (row = 0.5; row <= ROOM.h - 0.5; row += 0.25) {
                h.tick(1000 + row * 400);
                const depth = new THREE.Vector3(0, 0, (row - ROOM.h / 2) * HOME_3D.cellWorld).sub(camera.position).dot(forward);
                const worldPerPx = (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / bufferHeight;
                sizes.push(h.billboard('leader').pxPerTexel);
                expect(sizes.at(-1)! * worldPerPx).toBeCloseTo(HOME_3D.worldPerTexel, 3);
            }
            // Bigger with every step nearer, never in a jump.
            for (let i = 1; i < sizes.length; i++) {
                expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
                expect(sizes[i] / sizes[i - 1]).toBeLessThan(1.08);
            }
        } finally {
            h.dispose();
        }
    });

    it('seats the leader facing down on Idle, drawn over the seat model standing on its cell from every azimuth stop', async () => {
        const chair: PlacedItem = { instanceId: 'chair-1', furnitureId: 'stump_chair', x: 3, y: 3, rot: 0, layer: 'object' };
        let pose = startPose();
        const h = await harness({ ...ROOM, placed: [chair] }, () => ({
            roomId: 'main',
            // The frame's own facing is whatever the walker had; a seat turns it down.
            leader: { ...body, moving: false, running: false, sitting: true, dir: 'up-left' },
            ghosts: [],
            residents: [],
            prompt: null,
        }), () => pose);
        try {
            // A tall model stands for the stump, bigger than its cell, so it reaches past the card's usual nudge.
            const model = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), new THREE.MeshLambertMaterial());
            model.userData[MODEL_FILE] = 'stump_chair.glb';
            await h.internals.room.reloadModels({ load: () => Promise.resolve(model) });
            expect(h.internals.room.modelled()).toEqual(['chair-1']);
            const anchor = home3dActors(ROOM, { roomId: 'main', leader: { ...body, running: false, sitting: true }, ghosts: [], residents: [], prompt: null })[0].anchor;
            const feet = new THREE.Vector3(anchor.x, 0, anchor.z);
            for (const az of [-STAGE_SET_MAX_AZIMUTH, ...STAGE_SET_CAMERA.stops, STAGE_SET_MAX_AZIMUTH]) {
                pose = { ...startPose(), az };
                h.tick(2000);
                const leader = h.billboard('leader');
                expect(leader.role).toBe('Idle');
                expect(leader.facing).toEqual({ x: 0, z: 1 });
                const camera = h.internals.camera;
                const depth = (p: THREE.Vector3) => -p.clone().applyMatrix4(camera.matrixWorldInverse).z;
                const card = depth(feet.clone().addScaledVector(camera.position.clone().sub(feet).normalize(), leader.depthNudge));
                // Every vertex of the model, where it stands: the card is nearer than all of them.
                const position = model.geometry.getAttribute('position');
                model.updateWorldMatrix(true, false);
                let nearest = Infinity;
                for (let i = 0; i < position.count; i++) nearest = Math.min(nearest, depth(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(model.matrixWorld)));
                expect(card, `az=${az}`).toBeLessThan(nearest);
            }
        } finally {
            h.dispose();
        }
    });

    it('draws a leader off a seat, and one seated where no seat stands, at the usual nudge', async () => {
        let sitting = false;
        const h = await harness({ ...ROOM, placed: [] }, () => ({
            roomId: 'main', leader: { ...body, moving: false, running: false, sitting }, ghosts: [], residents: [], prompt: null,
        }), startPose);
        try {
            h.tick(2000);
            expect(h.billboard('leader').depthNudge).toBe(PMD_BILLBOARD_DEPTH_NUDGE);
            sitting = true;
            h.tick(2016);
            expect(h.billboard('leader').depthNudge).toBe(PMD_BILLBOARD_DEPTH_NUDGE);
            expect(h.billboard('leader').facing).toEqual({ x: 0, z: 1 });
        } finally {
            h.dispose();
        }
    });
});

describe('Home3dScene — independent benchmark windows', () => {
    async function sample(check: (scene: HeadlessHome3dScene, next: (ms: number) => void) => Promise<void>) {
        vi.useFakeTimers();
        let now = 0;
        let callback: FrameRequestCallback | undefined;
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(frame => {
            callback = frame;
            return 1;
        });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), { ...ROOM, placed: [] }, {
            camera: { step: () => ({ az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance }) },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art: { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null },
        });
        try {
            scene.start();
            await check(scene, ms => {
                now += ms;
                // Expire windows before delivering the next rendered frame.
                vi.advanceTimersByTime(ms);
                callback!(now);
            });
        } finally {
            scene.dispose();
            raf.mockRestore();
            cancel.mockRestore();
            clock.mockRestore();
            vi.useRealTimers();
        }
    }

    it.each(['Auto', 'probe'])('keeps both windows when %s starts first', async first => {
        await sample(async (scene, next) => {
            const firstDone = vi.fn();
            const secondDone = vi.fn();
            const firstDuration = first === 'Auto' ? 2000 : 300;
            const secondDuration = first === 'Auto' ? 300 : 2000;
            const firstBench = scene.bench(firstDuration).then(firstDone);
            next(100);
            const secondBench = scene.bench(secondDuration).then(secondDone);
            await Promise.resolve();
            expect(firstDone).not.toHaveBeenCalled();
            next(100);
            next(100);
            next(100);
            await Promise.resolve();
            const probeDone = first === 'probe' ? firstDone : secondDone;
            const autoDone = first === 'Auto' ? firstDone : secondDone;
            expect(probeDone).toHaveBeenCalledExactlyOnceWith({
                frames: 2, fps: 6.7, bufferPx: { width: 640, height: 360 }, drawCalls: 7,
            });
            expect(autoDone).not.toHaveBeenCalled();
            // The completed probe must not stop the longer Auto window.
            next(1600);
            if (first === 'probe') next(100);
            await Promise.all([firstBench, secondBench]);
            expect(autoDone).toHaveBeenCalledExactlyOnceWith({
                frames: 4, fps: 2, bufferPx: { width: 640, height: 360 }, drawCalls: 7,
            });
            expect(vi.getTimerCount()).toBe(0);
        });
    });

    it('cancels every pending window on disposal without changing a completed sample', async () => {
        await sample(async (scene, next) => {
            const completed = scene.bench(100);
            next(50);
            next(50);
            const result = await completed;
            expect(result?.frames).toBe(1);
            const autoDone = vi.fn();
            const probeDone = vi.fn();
            const auto = scene.bench(2000).then(autoDone);
            const probe = scene.bench(300).then(probeDone);
            next(50);
            scene.dispose();
            scene.dispose();
            await Promise.all([auto, probe]);
            expect(autoDone).toHaveBeenCalledExactlyOnceWith(null);
            expect(probeDone).toHaveBeenCalledExactlyOnceWith(null);
            expect(await scene.bench(300)).toBeNull();
            expect(vi.getTimerCount()).toBe(0);
            next(2000);
            expect(autoDone).toHaveBeenCalledOnce();
            expect(probeDone).toHaveBeenCalledOnce();
            expect(await completed).toBe(result);
        });
    });
});

describe('Home3dScene — the walk target moves the real camera pivot', () => {
    function runFrames(camera: Home3dSceneOptions['camera'], check: (next: (dt: number) => THREE.Camera) => void) {
        let callback: FrameRequestCallback | undefined;
        let now = performance.now();
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(frame => {
            callback = frame;
            return 1;
        });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), { ...ROOM, placed: [] }, {
            camera,
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art: { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null },
        });
        try {
            scene.start();
            check(dt => {
                now += dt * 1000;
                callback!(now);
                return scene.rendered.mock.lastCall![1];
            });
        } finally {
            scene.dispose();
            raf.mockRestore();
            cancel.mockRestore();
            clock.mockRestore();
        }
    }

    const pose = { az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance };

    function expectAim(camera: THREE.Camera, x: number) {
        const centre = home3dShell(ROOM).centre;
        const expected = new THREE.Vector3(x, centre.y, centre.z).sub(camera.position).normalize();
        expect(camera.getWorldDirection(new THREE.Vector3()).distanceTo(expected)).toBeLessThan(1e-12);
        expect(camera.position.y).toBeCloseTo(centre.y + pose.dist * Math.cos(pose.polar), 12);
        expect(camera.position.z).toBeCloseTo(centre.z + pose.dist * Math.sin(pose.polar), 12);
    }

    it("uses this frame's damped target for both camera position and lookAt, clamped at either side", () => {
        let x = 0;
        let leader = 100;
        // A portrait-sized visible span, smaller than the room: the camera
        // follows until the viewport reaches a side wall, never beyond it.
        const halfWidth = ROOM.w * HOME_3D.cellWorld / 2;
        const visibleHalfWidth = 0.5;
        const limit = halfWidth - visibleHalfWidth;
        runFrames({
            step: dt => {
                x = home3dWalkFollowX(x, leader, halfWidth, visibleHalfWidth, dt, false);
                return pose;
            },
            targetX: () => x,
        }, next => {
            const first = next(0.1);
            expect(first.position.x).toBeGreaterThan(0);
            expect(first.position.x).toBeLessThan(limit);
            expect(first.position.x).toBeCloseTo(limit * (1 - Math.exp(-HOME_3D_WALK.followDamping * 0.1)), 6);
            expectAim(first, x);
            for (let frame = 0; frame < 40; frame++) next(0.1);
            expect(first.position.x).toBeCloseTo(limit, 6);
            leader = -100;
            for (let frame = 0; frame < 40; frame++) next(0.1);
            expect(first.position.x).toBeCloseTo(-limit, 6);
            expectAim(first, x);
        });
    });

    it('snaps the pivot with reduced motion and centres a room that fits without moving y or z', () => {
        let x = 0;
        let visibleHalfWidth = 0.5;
        const halfWidth = ROOM.w * HOME_3D.cellWorld / 2;
        runFrames({
            step: dt => {
                x = home3dWalkFollowX(x, 100, halfWidth, visibleHalfWidth, dt, true);
                return pose;
            },
            targetX: () => x,
        }, next => {
            const camera = next(0.1);
            expect(camera.position.x).toBe(halfWidth - visibleHalfWidth);
            expectAim(camera, x);
            visibleHalfWidth = halfWidth + 1;
            next(0.1);
            expect(camera.position.x).toBe(0);
            expectAim(camera, 0);
        });
    });

    it('clamps an already-following pivot when the visible span grows', () => {
        let x = 0;
        let visibleHalfWidth = 0.5;
        const halfWidth = ROOM.w * HOME_3D.cellWorld / 2;
        runFrames({
            step: dt => {
                x = home3dWalkFollowX(x, 100, halfWidth, visibleHalfWidth, dt, false);
                return pose;
            },
            targetX: () => x,
        }, next => {
            const camera = next(0.1);
            expect(camera.position.x).toBeGreaterThan(0.25);
            visibleHalfWidth = halfWidth - 0.25;
            next(0.1);
            expect(camera.position.x).toBe(0.25);
            expectAim(camera, x);
            visibleHalfWidth = halfWidth + 1;
            next(0.1);
            expect(camera.position.x).toBe(0);
            expectAim(camera, 0);
        });
    });

    it('keeps the editor centred without a hook and clears a previous target when the hook returns null', () => {
        runFrames({ step: () => pose }, next => {
            const camera = next(0.1);
            expect(camera.position.x).toBe(0);
            expectAim(camera, 0);
        });
        let target: number | null = 1;
        runFrames({ step: () => pose, targetX: () => target }, next => {
            const camera = next(0.1);
            expect(camera.position.x).toBe(1);
            target = null;
            next(0.1);
            expect(camera.position.x).toBe(0);
            expectAim(camera, 0);
        });
    });
});

describe('Home3dScene — the stage camera\'s view plane and framing (doc 56 §4)', () => {
    const art = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };

    function oneFrame(pose: { az: number; polar: number; dist: number }, setup: (scene: HeadlessHome3dScene) => void = () => undefined) {
        let callback: FrameRequestCallback | undefined;
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(frame => {
            callback = frame;
            return 1;
        });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), { ...ROOM, placed: [] }, {
            camera: { step: () => pose },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art,
        });
        setup(scene);
        scene.start();
        callback!(16);
        return {
            scene,
            camera: scene.rendered.mock.lastCall![1] as THREE.PerspectiveCamera,
            done: () => {
                scene.dispose();
                raf.mockRestore();
                cancel.mockRestore();
            },
        };
    }

    it('turns every card, and the ghost in hand, to the pose\'s yaw — the view plane, not the lens\'s position', () => {
        const faceView = vi.spyOn(Home3dRoom.prototype, 'faceView');
        const cursorFrame = vi.spyOn(Home3dCursor.prototype, 'frame');
        // The stage camera's yaw is always 0; any pose's yaw is the cards'.
        const yaw = 0.35;
        const { done } = oneFrame({ az: yaw, polar: HOME_3D_STAGE.pitch, dist: 6 });
        try {
            expect(faceView).toHaveBeenLastCalledWith(yaw);
            expect(cursorFrame.mock.lastCall![1]).toBe(yaw);
        } finally {
            done();
            faceView.mockRestore();
            cursorFrame.mockRestore();
        }
    });

    it('picks a piece through the room it draws, and carries the highlight into a rebuilt room', () => {
        const table: PlacedItem = { instanceId: 'table-1', furnitureId: 'table', x: 3, y: 3, rot: 0, layer: 'object' };
        const pose = { az: 0, polar: HOME_3D_STAGE.pitch, dist: 6 };
        const { scene, camera, done } = oneFrame(pose, built => {
            built.resize(1000, 500, 1);
            built.showRoom({ ...ROOM, placed: [table] }, art, '');
            built.setHighlight(table.instanceId);
        });
        try {
            expect(scene.drawn().highlighted).toBe(table.instanceId);
            const rect = { left: 0, top: 0, width: 1000, height: 500 };
            // Half way up the table's picture, wherever its mesh stands.
            const mesh = (scene as unknown as { room: Home3dRoom }).room.standingPieces().get(table.instanceId)!;
            mesh.updateWorldMatrix(true, false);
            mesh.geometry.computeBoundingBox();
            const middle = mesh.geometry.boundingBox!.getCenter(new THREE.Vector3());
            const ndc = mesh.localToWorld(middle).project(camera);
            const x = ((ndc.x + 1) / 2) * rect.width;
            const y = ((1 - ndc.y) / 2) * rect.height;
            expect(scene.pickPiece(rect, x, y)).toEqual({ cell: { x: 3, y: 3 }, instanceId: table.instanceId });
            // Another shell: a new room, the same piece lit.
            scene.showRoom({ ...ROOM, placed: [table] }, art, 'other-swatch');
            expect(scene.drawn().highlighted).toBe(table.instanceId);
            scene.setHighlight(null);
            expect(scene.drawn().highlighted).toBeNull();
        } finally {
            done();
        }
    });

    it('draws the pivot in the middle of what the inset leaves, and picks back what it projects there', () => {
        const pose = { az: 0, polar: HOME_3D_STAGE.pitch, dist: 6 };
        const { scene, camera, done } = oneFrame(pose, built => {
            built.resize(1000, 500, 1);
            built.setFrameInset(0.4);
        });
        try {
            const centre = home3dShell(ROOM).centre;
            const ndc = new THREE.Vector3(centre.x, centre.y, centre.z).project(camera);
            // The free area is the left 60%: x from -1 to 0.2 in NDC, centred on -0.4.
            expect(ndc.x).toBeCloseTo(-0.4, 9);
            expect(ndc.y).toBeCloseTo(0, 9);
            const rect = { left: 0, top: 0, width: 1000, height: 500 };
            for (const cell of [{ x: 0, y: 1 }, { x: 3, y: 3 }, { x: 7, y: 5 }]) {
                const at = scene.cellToClient(rect, cell);
                expect(at.x).toBeLessThan(600);
                expect(scene.pick(rect, at.x, at.y)).toEqual(cell);
            }
            scene.setFrameInset(0);
            scene.resize(1000, 500, 1);
            expect(new THREE.Vector3(centre.x, centre.y, centre.z).project(camera).x).toBeCloseTo(0, 9);
        } finally {
            done();
        }
    });
});

describe('Home3dScene — a failure never strands the renderer', () => {
    const art = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };
    const pose = { az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance };

    it('a frame that throws calls the failure hook once and asks for no further frame', () => {
        const callbacks: FrameRequestCallback[] = [];
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(frame => {
            callbacks.push(frame);
            return callbacks.length;
        });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const failure = new Error('frame threw');
        let fail = false;
        const onFrameError = vi.fn();
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), { ...ROOM, placed: [] }, {
            camera: { step: () => { if (fail) throw failure; return pose; } },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError,
            art,
        });
        try {
            scene.start();
            callbacks[0]!(16);
            expect(scene.frameCount()).toBe(1);
            expect(callbacks).toHaveLength(2);
            fail = true;
            expect(() => callbacks[1]!(32)).not.toThrow();
            expect(onFrameError).toHaveBeenCalledExactlyOnceWith(failure);
            expect(callbacks).toHaveLength(2);
            expect(scene.frameCount()).toBe(1);
            // The owner disposes, as the view's interrupt does; nothing is left running.
            HeadlessHome3dScene.gpu.dispose.mockClear();
            scene.dispose();
            expect(HeadlessHome3dScene.gpu.dispose).toHaveBeenCalledOnce();
            expect(cancel).toHaveBeenCalledWith(0);
        } finally {
            scene.dispose();
            raf.mockRestore();
            cancel.mockRestore();
        }
    });

    it('a constructor that fails after the renderer exists disposes it and loses its context', () => {
        const failure = new Error('cursor failed');
        const buildCursor = vi.spyOn(Home3dScene.prototype as unknown as { buildCursor(): Home3dCursor }, 'buildCursor')
            .mockImplementation(() => { throw failure; });
        const roomDispose = vi.spyOn(Home3dRoom.prototype, 'dispose');
        HeadlessHome3dScene.gpu.dispose.mockClear();
        HeadlessHome3dScene.gpu.forceContextLoss.mockClear();
        const canvas = document.createElement('canvas');
        const listen = vi.spyOn(canvas, 'addEventListener');
        const unlisten = vi.spyOn(canvas, 'removeEventListener');
        try {
            expect(() => new HeadlessHome3dScene(canvas, { ...ROOM, placed: [] }, {
                camera: { step: () => pose },
                resolveAssetUrl: path => path,
                onContextLost: vi.fn(),
                onFrameError: vi.fn(),
                art,
            })).toThrow(failure);
            expect(HeadlessHome3dScene.gpu.dispose).toHaveBeenCalledOnce();
            expect(HeadlessHome3dScene.gpu.forceContextLoss).toHaveBeenCalledOnce();
            expect(roomDispose).toHaveBeenCalledOnce();
            // The stage listened for a lost context; the failure took it off again.
            expect(listen.mock.calls.map(([type, handler]) => [type, handler]))
                .toEqual(unlisten.mock.calls.map(([type, handler]) => [type, handler]));
        } finally {
            buildCursor.mockRestore();
            roomDispose.mockRestore();
        }
    });
});

/**
 * Selection and depth cues in the editor's stage camera: the empty-handed
 * cursor snaps to the piece it is on, a piece in hand shows where it lands
 * (shadow, fill, drop line), and what stands in the way goes see-through.
 */
describe('Home3dCursor — selection and depth cues', () => {
    /** The registry's 2 x 1 bench (`itemAt` reads the registry): turned once it is 1 x 2, so a snap that ignored the turn would show. */
    const BENCH = getFurnitureDef('bench')!;
    const bench: PlacedItem = { instanceId: 'bench-1', furnitureId: BENCH.id, x: 5, y: 2, rot: 1, layer: BENCH.layer };
    const BENCH_ROOM: RoomLayout = { ...ROOM, placed: [...ROOM.placed, bench] };
    /** A vase on the registry's table (a box, with a real top): a tabletop piece. */
    const TABLE: PlacedItem = { instanceId: 'table-1', furnitureId: 'table', x: 4, y: 2, rot: 0, layer: 'object' };
    const TABLE_ROOM: RoomLayout = { ...ROOM, placed: [TABLE] };
    const vaseDef = Object.values(FURNITURE_REGISTRY).find(def => def.layer === 'surface' && !def.placeholder)!;
    const vase = home3dPiece(TABLE_ROOM, { instanceId: 'home-3d-ghost', furnitureId: vaseDef.id, x: TABLE.x, y: TABLE.y, rot: 0, layer: 'surface' })!;

    function within(c: Home3dCursor, prefix: string): THREE.Mesh[] {
        const out: THREE.Mesh[] = [];
        c.group.traverse(child => {
            if (child.name.startsWith(prefix)) out.push(child as THREE.Mesh);
        });
        return out;
    }

    it('with empty hands, outlines the whole footprint of the piece under the cursor, turned as it stands', () => {
        // The bench's second cell: the outline is the bench, not that cell.
        expect(BENCH.footprint).toEqual({ w: 2, h: 1 });
        const snapped = home3dEmptyHandCursor(BENCH_ROOM, { x: 5, y: 3 });
        expect(snapped.instanceId).toBe(bench.instanceId);
        expect(snapped.cells).toEqual({ x: 5, y: 2, w: 1, h: 2 });
        expect(snapped.rect).toEqual(home3dCursorRect(BENCH_ROOM, { x: 5, y: 2 }, 1, 2));
        const c = new Home3dCursor(BENCH_ROOM, textures());
        c.set({ rect: snapped.rect, cells: snapped.cells, target: snapped.instanceId, valid: true, ghost: null });
        c.frame(0.01, 0);
        const [front, back, left, right] = within(c, 'home-3d-cursor-line:');
        const { rect } = snapped;
        expect(rect.u1 - rect.u0).toBeCloseTo(HOME_3D.cellWorld, 12);
        expect(rect.v1 - rect.v0).toBeCloseTo(2 * HOME_3D.cellWorld, 12);
        expect(front.position.z).toBeCloseTo(rect.v0, 12);
        expect(back.position.z).toBeCloseTo(rect.v1, 12);
        expect(left.position.x).toBeCloseTo(rect.u0, 12);
        expect(right.position.x).toBeCloseTo(rect.u1, 12);
        // Bare floor: the one cell, no piece.
        expect(home3dEmptyHandCursor(BENCH_ROOM, { x: 7, y: 5 })).toEqual({
            rect: home3dCursorRect(BENCH_ROOM, { x: 7, y: 5 }, 1, 1),
            cells: { x: 7, y: 5, w: 1, h: 1 },
            instanceId: null,
        });
        // A wall piece outlines on the wall's face.
        const wall = ROOM.placed.find(placed => placed.furnitureId === wallDef.id)!;
        expect(home3dEmptyHandCursor(ROOM, wall)).toMatchObject({ rect: { surface: 'wall' }, instanceId: wall.instanceId });
        c.dispose();
    });

    it('names the snapped piece\'s own mesh for the outline, and changes no piece\'s colour', () => {
        const room = new Home3dRoom(home3dShell(BENCH_ROOM), home3dPieces(BENCH_ROOM, fixtureDefs), {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null,
        }, textures());
        const meshes = () => ['home-3d-card:', 'home-3d-turnaround:', 'home-3d-box:', 'home-3d-floor:', 'home-3d-wall:'].flatMap(prefix => named(room, prefix));
        const before = new Map(meshes().map(mesh => [mesh, (mesh.material as THREE.MeshBasicMaterial).color.getHex()]));
        const id = home3dEmptyHandCursor(BENCH_ROOM, { x: 5, y: 3 }).instanceId!;
        room.setHighlight(id);
        expect(meshes().filter(mesh => (mesh.material as THREE.MeshBasicMaterial).color.getHex() !== before.get(mesh))).toEqual([]);
        expect(room.pieceObjects(id).map(object => object.userData['instanceId'])).toEqual([bench.instanceId]);
        room.dispose();
    });

    it('casts the ghost\'s contact shadow where the placed piece would cast it', () => {
        const c = new Home3dCursor(ROOM, textures());
        const piece = home3dPiece(ROOM, { ...item(CARD.id, 3, 3), instanceId: 'home-3d-ghost' }, fixtureDefs)!;
        if (piece.kind !== 'card' || !piece.shadow) throw new Error('fixture card casts a shadow');
        expect(c.ghostShadow).toBeNull();
        c.set({ rect: home3dCursorRect(ROOM, { x: 3, y: 3 }, 1, 1), valid: true, ghost: { piece, art: null } });
        c.frame(0.01, 0);
        const shadow = c.ghostShadow!;
        expect(shadow.position.x).toBeCloseTo(piece.shadow.x, 12);
        expect(shadow.position.y).toBe(HOME_3D.floorLift.shadow);
        expect(shadow.position.z).toBeCloseTo(piece.shadow.z, 12);
        // Over its drawn footprint, reaching past it (#4819), as the room lays it.
        const { reach } = HOME_3D.contactShadow.footprint;
        expect(shadow.scale.x).toBeCloseTo(piece.shadow.w * reach, 12);
        expect(shadow.scale.z).toBeCloseTo(piece.shadow.d * reach, 12);
        expect((shadow.material as THREE.MeshBasicMaterial).opacity).toBe(HOME_3D.shadowAlpha);
        // On the floor, it has no drop line.
        expect(c.dropLine).toBeNull();
        // Empty hands: no ghost, no shadow.
        c.set({ rect: home3dCursorRect(ROOM, { x: 3, y: 3 }, 1, 1), valid: true, ghost: null });
        expect(c.ghostShadow).toBeNull();
        c.dispose();
    });

    it('fills the footprint solid where it fits and striped where it is refused — a shape and a colour apart', () => {
        const c = new Home3dCursor(ROOM, textures());
        const piece = home3dPiece(ROOM, { ...item(CARD_TABLE.id, 2, 3), instanceId: 'home-3d-ghost' }, fixtureDefs)!;
        const rect = home3dCursorRect(ROOM, { x: 2, y: 3 }, 2, 2);
        c.set({ rect, valid: true, ghost: null });
        expect(c.fillMesh).toBeNull();
        c.set({ rect, valid: true, ghost: { piece, art: null } });
        const fits = c.fillMesh!;
        const fitsMaterial = fits.material as THREE.MeshBasicMaterial;
        c.set({ rect, valid: false, ghost: { piece, art: null } });
        c.frame(0.01, 0);
        const blocked = c.fillMesh!;
        const blockedMaterial = blocked.material as THREE.MeshBasicMaterial;
        // The same mesh, over the footprint: its material is the verdict.
        expect(blocked).toBe(fits);
        expect(blocked.position.x).toBeCloseTo((rect.u0 + rect.u1) / 2, 12);
        expect(blocked.scale.x).toBeCloseTo(rect.u1 - rect.u0, 12);
        expect(blocked.scale.z).toBeCloseTo(rect.v1 - rect.v0, 12);
        // Colour: the 2D editor's two.
        expect(fitsMaterial.color.getHex()).toBe(HOME_3D.cursor.fill.fits.colour);
        expect(blockedMaterial.color.getHex()).toBe(HOME_3D.cursor.fill.blocked.colour);
        // Shape: solid, against stripes, `stripesPerCell` to a cell.
        expect(fitsMaterial.map).toBeNull();
        expect(blockedMaterial.map).toBeInstanceOf(THREE.DataTexture);
        expect(blockedMaterial.map!.repeat.x).toBeCloseTo(2 * HOME_3D.cursor.fill.stripesPerCell, 12);
        const texels = (blockedMaterial.map as THREE.DataTexture).image.data as Uint8Array;
        const alphas = new Set(Array.from({ length: texels.length / 4 }, (_, i) => texels[i * 4 + 3]));
        expect(alphas).toEqual(new Set([0, 255]));
        // Translucent, over the room, under the ghost and the outline — and the cross stays.
        for (const material of [fitsMaterial, blockedMaterial]) {
            expect(material.transparent).toBe(true);
            expect(material.opacity).toBeLessThan(1);
            expect(material.depthTest).toBe(false);
        }
        expect(blocked.renderOrder).toBeLessThan(c.ghostMesh!.renderOrder);
        expect(c.crossed).toBe(true);
        c.dispose();
    });

    it('hangs a thin drop line from a wall or tabletop piece to the floor', () => {
        const c = new Home3dCursor(ROOM, textures());
        const wall = home3dPiece(ROOM, { ...item(wallDef.id, 4, 0), instanceId: 'home-3d-ghost' })!;
        if (wall.kind !== 'wall') throw new Error('a wall piece');
        c.set({ rect: home3dCursorRect(ROOM, { x: 4, y: 0 }, 1, 1), valid: true, ghost: { piece: wall, art: null } });
        c.frame(0.01, 0.35);
        const line = c.dropLine!;
        const bottom = wall.y - wall.h / 2;
        expect(bottom).toBeGreaterThan(0);
        // Down the wall's face, from the piece's bottom edge to the floor, unturned.
        expect(line.position.x).toBeCloseTo(wall.x, 12);
        expect(line.position.y).toBeCloseTo(bottom / 2, 12);
        expect(line.scale.y).toBeCloseTo(bottom, 12);
        expect(line.rotation.y).toBe(0);
        // Thin: `dropLinePx` CSS px.
        expect(line.scale.x).toBeCloseTo(HOME_3D.cursor.dropLinePx * 0.01, 12);
        expect((line.material as THREE.MeshBasicMaterial).depthTest).toBe(false);

        // A vase on the table: from its feet, turned to the view plane like its card.
        if (vase.kind !== 'card' || !vase.surface) throw new Error('a tabletop card');
        expect(vase.y).toBeGreaterThan(0);
        c.set({ rect: home3dCursorRect(ROOM, TABLE, 1, 1), valid: true, ghost: { piece: vase, art: null } });
        c.frame(0.01, 0.35);
        expect(c.dropLine!.position.y).toBeCloseTo(vase.y / 2, 12);
        expect(c.dropLine!.scale.y).toBeCloseTo(vase.y, 12);
        expect(c.dropLine!.rotation.y).toBe(0.35);
        c.dispose();
    });

    it('keeps the draw-call budget: the cues are a fixed set of meshes over the cursor\'s own two planes', () => {
        const c = new Home3dCursor(ROOM, textures());
        const card = home3dPiece(ROOM, { ...item(CARD.id, 3, 3), instanceId: 'home-3d-ghost' }, fixtureDefs)!;
        const draws = () => {
            let calls = 0;
            c.group.traverseVisible(object => {
                if (object instanceof THREE.Mesh) calls++;
            });
            return calls;
        };
        const before = new Set<THREE.Object3D>();
        c.group.traverse(object => before.add(object));
        // The worst case: refused (the cross), a tabletop piece (its drop
        // line) — 4 edges and 2 strokes, two-tone, the ghost, the fill, its
        // shadow on the table's top (#4819) and the line.
        c.set({ rect: home3dCursorRect(ROOM, TABLE, 1, 1), valid: false, ghost: { piece: vase, art: null } });
        c.frame(0.01, 0);
        expect(draws()).toBe(12 + 1 + 1 + 1 + 2);
        // A floor piece that fits: the outline, the ghost, its fill and its shadow.
        c.set({ rect: home3dCursorRect(ROOM, { x: 3, y: 3 }, 1, 1), valid: true, ghost: { piece: card, art: null } });
        c.frame(0.01, 0);
        expect(draws()).toBe(8 + 1 + 1 + 1);
        // Empty hands: the outline alone, as before.
        c.set({ rect: home3dCursorRect(ROOM, { x: 3, y: 3 }, 1, 1), valid: true, ghost: null });
        c.frame(0.01, 0);
        expect(draws()).toBe(8);
        // No mesh was made along the way but the ghosts, and the fill lies on the outline's geometry.
        const added: THREE.Object3D[] = [];
        c.group.traverse(object => {
            if (!before.has(object)) added.push(object);
        });
        expect(added).toEqual([]);
        const fill = within(c, 'home-3d-cursor-fill')[0];
        const line = within(c, 'home-3d-cursor-line:')[0];
        expect(fill.geometry).toBe(line.geometry);
        c.dispose();
    });
});

describe('Home3dScene — see-through occluders in the editor', () => {
    const art = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };
    /** Low over the floor, from the open front: what stands in front of a cell hides it. */
    const pose = { az: 0, polar: 1.3, dist: 6 };
    const front: PlacedItem = { instanceId: 'front-table', furnitureId: 'table', x: 3, y: 4, rot: 0, layer: 'object' };
    const behind: PlacedItem = { instanceId: 'behind-table', furnitureId: 'table', x: 3, y: 1, rot: 0, layer: 'object' };
    const layout: RoomLayout = { ...ROOM, placed: [front, behind] };

    function running() {
        let callback: FrameRequestCallback | undefined;
        let now = 0;
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => {
            callback = next;
            return 1;
        });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), layout, {
            camera: { step: () => pose },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art,
        });
        scene.start();
        const material = (id: string) =>
            (scene as unknown as { room: Home3dRoom }).room.standingPieces().get(id)!.material as THREE.MeshBasicMaterial;
        return {
            scene,
            material,
            tick: () => callback!((now += 16)),
            done: () => {
                scene.dispose();
                raf.mockRestore();
                cancel.mockRestore();
            },
        };
    }

    const at = (cell: { x: number; y: number }) => {
        const { rect, cells, instanceId } = home3dEmptyHandCursor(layout, cell);
        return { rect, cells, target: instanceId, valid: true, ghost: null };
    };

    it('fades what stands between the camera and the cursor, and restores it when the cursor moves on or goes', () => {
        const { scene, material, tick, done } = running();
        try {
            tick();
            expect(scene.drawn().seeThrough).toEqual([]);
            // Bare floor between the two tables: the front one is in the way.
            scene.setCursor(at({ x: 3, y: 3 }));
            tick();
            expect(scene.drawn().seeThrough).toEqual([front.instanceId]);
            const faded = material(front.instanceId);
            expect(faded.transparent).toBe(true);
            expect(faded.opacity).toBe(HOME_3D.seeThrough.opacity);
            expect(faded.depthWrite).toBe(false);
            // The cut is the same texels: alpha times opacity against a scaled test.
            expect(faded.alphaTest).toBeCloseTo(0.5 * HOME_3D.seeThrough.opacity, 12);
            expect(material(behind.instanceId).opacity).toBe(1);
            // On the front table itself: it is the subject, never in the way.
            scene.setCursor(at({ x: 4, y: 5 }));
            tick();
            expect(scene.drawn().seeThrough).toEqual([]);
            expect(material(front.instanceId).opacity).toBe(1);
            // Back between them, then no cursor (the editor closed, or walk
            // mode): opaque again at once, without waiting for a frame.
            scene.setCursor(at({ x: 3, y: 3 }));
            tick();
            expect(scene.drawn().seeThrough).toEqual([front.instanceId]);
            scene.setCursor(null);
            const restored = material(front.instanceId);
            expect(scene.drawn().seeThrough).toEqual([]);
            expect(restored.transparent).toBe(false);
            expect(restored.opacity).toBe(1);
            expect(restored.depthWrite).toBe(true);
            expect(restored.alphaTest).toBe(0.5);
            tick();
            expect(scene.drawn().seeThrough).toEqual([]);
        } finally {
            done();
        }
    });

    it('keeps a faded piece faded through a re-draw, and adds no draw call', () => {
        const { scene, tick, done } = running();
        try {
            scene.setCursor(at({ x: 3, y: 3 }));
            tick();
            const room = (scene as unknown as { room: Home3dRoom }).room;
            const meshes = () => {
                let count = 0;
                room.group.traverseVisible(object => {
                    if (object instanceof THREE.Mesh) count++;
                });
                return count;
            };
            const drawn = meshes();
            room.setSeeThrough(new Set());
            expect(meshes()).toBe(drawn);
            tick();
            // A swatch rebuilds the shell: the new room's front table is faded by the next frame.
            scene.showRoom(layout, art, 'another-swatch');
            tick();
            expect(scene.drawn().seeThrough).toEqual([front.instanceId]);
        } finally {
            done();
        }
    });
});


describe('actual Home3dScene required-art readiness', () => {
    const yardLayout: RoomLayout = { id: EXTERIOR_ID, w: 4, h: 4, placed: [] };
    const plain = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };
    function source(alpha = 255) {
        const data = new Uint8Array(24 * 24 * 4).fill(255); data[3] = alpha;
        return new THREE.DataTexture(data, 24, 24);
    }
    function build() {
        return new HeadlessHome3dScene(document.createElement('canvas'), yardLayout, {
            camera: { step: () => ({ az: 0, polar: 1, dist: 6 }) }, resolveAssetUrl: path => path,
            onContextLost: vi.fn(), onFrameError: vi.fn(), art: { ...plain, yard: {
                shell: home3dYardShell(yardLayout, null, null), ground: null, house: null,
                supports: [{ at: { x: 0, y: 0, w: 24, h: 24 }, art: { kind: 'image', image: GROUND_TIMBER.image, region: { x: 0, y: 0, w: 24, h: 24 } } }],
            } },
        });
    }
    it.each([0, 255])('waits for native/crop validation and propagates alpha %i outcome', async alpha => {
        let resolve!: (texture: THREE.Texture) => void;
        const image = vi.spyOn(PmdAssetTextures.prototype, 'image').mockReturnValue(new Promise(done => { resolve = done; }));
        const region = vi.spyOn(PmdAssetTextures.prototype, 'imageRegion').mockResolvedValue(source());
        const scene = build(), done = vi.fn(); void scene.whenReady().then(done);
        await Promise.resolve(); expect(done).not.toHaveBeenCalled(); expect(scene.isReady()).toBe(false);
        resolve(source(alpha)); expect(await scene.whenReady()).toBe(alpha === 255);
        expect(scene.isReady()).toBe(alpha === 255); expect(region).toHaveBeenCalledTimes(alpha === 255 ? 1 : 0);
        scene.dispose(); image.mockRestore(); region.mockRestore();
    });
    it('retired pending room cannot finish or fail a replacement room', async () => {
        let resolve!: (texture: THREE.Texture) => void;
        const image = vi.spyOn(PmdAssetTextures.prototype, 'image').mockReturnValue(new Promise(done => { resolve = done; }));
        const region = vi.spyOn(PmdAssetTextures.prototype, 'imageRegion').mockResolvedValue(source());
        const scene = build(), ready = scene.whenReady();
        await Promise.resolve();
        scene.showRoom({ id: 'main', w: 4, h: 4, placed: [] }, plain, 'replacement');
        expect(await ready).toBe(true); expect(scene.isReady()).toBe(true);
        resolve(source(0)); await Promise.resolve(); await Promise.resolve();
        expect(scene.isReady()).toBe(true); expect(region).not.toHaveBeenCalled();
        scene.dispose(); expect(await scene.whenReady()).toBe(false); image.mockRestore(); region.mockRestore();
    });
});

/**
 * Discord 2026-12-06, "Chairs aren't loading in 3D" (reload fixed it). Every
 * chair-type piece has a shipped model and every one of its files answers on
 * the CDN (`furniture-3d-coverage.spec.ts` holds the first), so what stays
 * is a request that failed on the way. Until #2440 the library remembered
 * that as a miss for the session; since, it forgets it, but nothing asked
 * again while the view stood, so the chair stayed its flat picture for the
 * whole visit. A real scene and model library over a stubbed CDN.
 */
describe('Home3dScene — a chair whose model request failed on the way (Discord 2026-12-06)', () => {
    const art = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };
    const pose = { az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance };
    const CHAIR_URL = 'models/chair_wood.glb';
    // The wooden chair pulled up to the table's north edge, facing it: it tucks (#4872).
    const table: PlacedItem = { instanceId: 'table-1', furnitureId: 'table', x: 2, y: 2, rot: 0, layer: 'object' };
    const chair: PlacedItem = { instanceId: 'chair-1', furnitureId: 'chair_wood', x: 3, y: 1, rot: 0, layer: 'object' };
    const LAYOUT: RoomLayout = { id: 'main', w: 8, h: 6, placed: [table, chair] };
    const shippedRow = (id: string) => ({ path: `models/${id}.glb`, scale: 1, yOffset: 0, status: 'shipped' as const });

    // The grade table's chunk, which the library fetches with its first model file, loaded before the clock is held.
    beforeAll(() => import('../../../../shared/lib/three/model-finish'));
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
    afterEach(() => vi.useRealTimers());

    /**
     * Every answer the room is owed by now, with the clock held: a parse and
     * the finish's lazy chunk (`import('./model-finish')`) land on
     * real turns of the loop, which the fake clock does not hold.
     */
    async function settled(): Promise<void> {
        for (let turn = 0; turn < 20; turn++) {
            await vi.advanceTimersByTimeAsync(0);
            await new Promise(resolve => setImmediate(resolve));
        }
    }

    /** `ms` of the clock, then what is owed. */
    async function after(ms: number): Promise<void> {
        await vi.advanceTimersByTimeAsync(ms);
        await settled();
    }

    /** The room in 3D, its models from a real `PmdModelLibrary` whose CDN answers by `cdn`. */
    function open(cdn: (url: string, init: RequestInit, calls: number) => Promise<Response>) {
        const asked = new Map<string, number>();
        const fetch = vi.fn((url: string, init: RequestInit) => {
            const calls = (asked.get(url) ?? 0) + 1;
            asked.set(url, calls);
            return cdn(url, init, calls);
        });
        const parser: ModelParser = {
            parse: async () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()),
            dispose: () => undefined,
        };
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), LAYOUT, {
            camera: { step: () => pose },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art,
            models: {
                registry: { table: shippedRow('table'), chair_wood: shippedRow('chair_wood') },
                fetch: fetch as unknown as typeof globalThis.fetch,
                createParser: async () => parser,
                misses: new Set(),
            },
        });
        const room = (scene as unknown as { room: Home3dRoom }).room;
        const pictureShown = () => (room.standingPieces().get(chair.instanceId)!.material as THREE.Material).visible;
        const chairAsks = () => fetch.mock.calls.filter(([url]) => url === CHAIR_URL).length;
        return { scene, pictureShown, chairAsks };
    }

    const ok = (): Promise<Response> => Promise.resolve({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) } as Response);

    it('stands the chair as its model once the link is back, its picture showing meanwhile, never nothing', async () => {
        // The chair's first HEAD is dropped (a network change, a tab put away); everything else answers.
        const { scene, pictureShown, chairAsks } = open((url, _init, calls) =>
            url === CHAIR_URL && calls === 1 ? Promise.reject(new TypeError('Failed to fetch')) : ok());
        try {
            await settled();
            expect(scene.modelled()).toEqual([table.instanceId]);
            expect(pictureShown()).toBe(true);
            expect(chairAsks()).toBe(1);

            await after(BALANCE.home3dModelRetryMs[0]);
            expect(scene.modelled().sort()).toEqual([chair.instanceId, table.instanceId].sort());
            expect(pictureShown()).toBe(false);
            // HEAD again, then the GET.
            expect(chairAsks()).toBe(3);
        } finally {
            scene.dispose();
        }
    });

    it('asks no more than its waits allow while the link stays down, and stays its picture', async () => {
        const { scene, pictureShown, chairAsks } = open(url =>
            url === CHAIR_URL ? Promise.reject(new TypeError('Failed to fetch')) : ok());
        try {
            const waits = BALANCE.home3dModelRetryMs;
            await settled();
            for (const wait of waits) await after(wait);
            await after(waits.reduce((sum, wait) => sum + wait, 0));
            expect(chairAsks()).toBe(1 + waits.length);
            expect(scene.modelled()).toEqual([table.instanceId]);
            expect(pictureShown()).toBe(true);
        } finally {
            scene.dispose();
        }
    });

    it('never asks again for a chair the CDN answered as missing', async () => {
        const { scene, pictureShown, chairAsks } = open(url =>
            url === CHAIR_URL ? Promise.resolve({ ok: false, status: 404 } as Response) : ok());
        try {
            await settled();
            await after(BALANCE.home3dModelRetryMs.reduce((sum, wait) => sum + wait, 0));
            expect(chairAsks()).toBe(1);
            expect(pictureShown()).toBe(true);
            expect(scene.modelled()).toEqual([table.instanceId]);
        } finally {
            scene.dispose();
        }
    });

    it('calls off a waiting ask when the view closes', async () => {
        const { scene, chairAsks } = open(url => (url === CHAIR_URL ? Promise.reject(new TypeError('Failed to fetch')) : ok()));
        await settled();
        expect(chairAsks()).toBe(1);
        scene.dispose();
        await after(BALANCE.home3dModelRetryMs.reduce((sum, wait) => sum + wait, 0));
        expect(chairAsks()).toBe(1);
    });
});

describe('Home3dScene.dress', () => {
    it('stands the set in the room\'s place through a new room, lights it, and gives the room back', async () => {
        const art = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), { ...ROOM, placed: [] }, {
            camera: { step: () => ({ az: 0, polar: 1, dist: 5 }) },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art,
        });
        const internals = scene as unknown as {
            stage: { scene: THREE.Scene };
            room: Home3dRoom;
            lamps: { sources: readonly unknown[]; setSources(sources: readonly unknown[]): void };
            hiddenFromAo(): THREE.Object3D[];
            sunShadowsLoading: Promise<void> | null;
        };
        const pane = new THREE.Object3D();
        const lamp = { id: 'lamp', x: 0, y: 1, z: 0, light: { color: 0xffffff, intensity: 1, distance: 1, decay: 1, lift: 0, flicker: false } };
        const set = { group: new THREE.Group(), actorScale: 2, bodyClearance: 0.3, raised: new Map([['leader', 0.5]]), tintAt: (_x: number, _y: number, _z: number, out: THREE.Color) => out, outlined: () => [pane], hiddenFromAo: () => [pane], backdrop: new THREE.Color(0x66adb8), light: vi.fn() };
        try {
            internals.lamps.setSources([lamp]);
            scene.dress(set);
            scene.showRoom({ ...ROOM, w: 12, placed: [] }, art, 'other');
            expect(internals.room.group.visible).toBe(false);
            expect(set.group.parent).toBe(internals.stage.scene);
            expect(internals.stage.scene.background).toBe(set.backdrop);
            (scene as unknown as { light(nowMs: number): void }).light(0);
            expect(set.light).toHaveBeenCalledOnce();
            // A set's lamps are its own.
            expect(internals.lamps.sources).toEqual([]);
            expect(internals.hiddenFromAo()).toContain(pane);
            await internals.sunShadowsLoading;
            expect(internals.stage.scene.getObjectByName('home-3d-actor-sun-shadows')).toBeDefined();
            scene.dress(null);
            expect(internals.stage.scene.background).not.toBe(set.backdrop);
            expect(internals.room.group.visible).toBe(true);
            expect(set.group.parent).toBeNull();
            expect(internals.lamps.sources).toEqual([]);
        } finally {
            scene.dispose();
        }
    });
});
