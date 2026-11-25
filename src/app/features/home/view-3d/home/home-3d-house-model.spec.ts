import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { getHouse } from '../../../../shared/config/home/house-registry';
import { EXTERIOR_ID, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { MODEL_FILE } from '../../../../shared/lib/three/pmd-model-library';
import { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import { camp3dHouseModelIds } from '../../lib/camp-model-ids';
import { home3dYardHouse } from '../../services/home-3d-overlay.service';
import type { Home3dArt, Home3dImageArt } from './home-3d-art';
import { home3dEmptyHandCursor, home3dPieces, home3dShell, home3dYardShell } from './home-3d-layout';
import { Home3dScene } from './home-3d-scene';
import { Home3dRoom, type Home3dModelSource, type Home3dTextureSource, type Home3dYardArt } from './home-3d-room';
import { Home3dOccluders } from './home-3d-see-through';

/**
 * The flat editor yard stands the camp's house model (doc 77 §3.2, B1).
 * `Home3dRoom` asks the camp's chain (`camp3dHouseModelIds`) through the
 * room's model source: the first model that comes stands on the facade's
 * door point, and the facade (or the plain card) is held off the yard
 * meanwhile, standing back only when none comes. The house goes see-through
 * when it hides the editor's cursor. The view's half (the chain it hands
 * over, a slot's show home) is in `home-3d-lot.spec.ts`.
 */

const YARD: RoomLayout = { id: EXTERIOR_ID, w: 5, h: 5, placed: [] };
const HOUSE = getHouse('house')!;
const HERO = getHouse('h1s04')!;
const DOOR = { x: 40, y: 40 };
const CARD: Home3dImageArt = { kind: 'image', image: 'objects/house.png', region: null };

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** Every picture lands at once: a 4x4 opaque texture. */
const textures: Home3dTextureSource = {
    load: (_art: Home3dArt) => Promise.resolve(new THREE.DataTexture(new Uint8Array(64).fill(255), 4, 4)),
};

/** A model as the library hands one over: a clone root carrying its file, one lit mesh under it. */
function modelOf(file: string): THREE.Object3D {
    const root = new THREE.Group();
    root.userData[MODEL_FILE] = file;
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    return root;
}

/** A source that answers each id from `answers` (null: a miss; 'reject': a failed download), recording the asks. */
function sourceOf(answers: Record<string, THREE.Object3D | null | 'reject'>): Home3dModelSource & { asked: string[] } {
    const asked: string[] = [];
    return {
        asked,
        load: id => {
            asked.push(id);
            const answer = answers[id] ?? null;
            return answer === 'reject' ? Promise.reject(new Error('404')) : Promise.resolve(answer);
        },
    };
}

function yardWith(models: readonly string[], house: Home3dYardArt['house'] = CARD): Home3dRoom {
    const art: Home3dYardArt = {
        shell: home3dYardShell(YARD, null, { w: HOUSE.art.w, h: HOUSE.art.h, door: DOOR }),
        ground: null,
        house,
        houseModels: models,
    };
    return new Home3dRoom(home3dShell(YARD), home3dPieces(YARD), {
        floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null, yard: art,
    }, textures);
}

const facade = (room: Home3dRoom) => room.group.children.find(child => child.name === 'home-3d-yard-house') ?? null;
const houseModel = (room: Home3dRoom) => room.group.children.find(child => child.name.startsWith('home-3d-yard-house:')) ?? null;
const materialOf = (object: THREE.Object3D) => (object.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;

describe('Home3dRoom — the yard house stands as its model (doc 77 §3.2, B1)', () => {
    it('with a shipped model: the model on the door point, lit and shadowed like the room\'s, and no facade', async () => {
        const room = yardWith(['house_house']);
        const model = modelOf('house_house.glb');
        const source = sourceOf({ house_house: model });
        room.standHouse(source);
        // Held while asked: the facade is never shown and then swapped.
        expect(facade(room)).toBeNull();
        await settle();
        const standing = houseModel(room)!;
        expect(standing).toBe(model);
        expect(standing.name).toBe('home-3d-yard-house:house_house');
        const door = home3dYardShell(YARD, null, { w: HOUSE.art.w, h: HOUSE.art.h, door: DOOR }).house!;
        expect(standing.position.toArray()).toEqual([door.x, 0, door.z]);
        expect(facade(room)).toBeNull();
        const mesh = standing.children[0] as THREE.Mesh;
        expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
        // `releaseUnused` keeps its file.
        expect(room.modelObjects()).toContain(model);
        expect(room.houseLook()).toBeNull();
        expect(source.asked).toEqual(['house_house']);
    });

    it('with a miss: the facade stands back, and stands from then on', async () => {
        const room = yardWith(['house_house']);
        room.standHouse(sourceOf({ house_house: null }));
        expect(facade(room)).toBeNull();
        await settle();
        expect(facade(room)).not.toBeNull();
        expect(houseModel(room)).toBeNull();
        expect(room.modelObjects()).toEqual([]);
    });

    it('a failed download is a miss like any other: the next slot is asked, then the facade', async () => {
        const room = yardWith(['house_h1s04', 'house_house']);
        const source = sourceOf({ house_h1s04: 'reject', house_house: 'reject' });
        room.standHouse(source);
        await settle();
        expect(source.asked).toEqual(['house_h1s04', 'house_house']);
        expect(facade(room)).not.toBeNull();
    });

    it('a themed house asks its own model first, and the one it is drawn as only after a miss', async () => {
        const chain = camp3dHouseModelIds(home3dYardHouse(HOUSE, DOOR, null, HERO));
        expect(chain).toEqual(['house_h1s04', 'house_house']);
        const own = yardWith(chain);
        const first = sourceOf({ house_h1s04: modelOf('h1s04.glb'), house_house: modelOf('house.glb') });
        own.standHouse(first);
        await settle();
        expect(first.asked).toEqual(['house_h1s04']);
        expect(houseModel(own)!.name).toBe('home-3d-yard-house:house_h1s04');

        const drawn = yardWith(chain);
        const second = sourceOf({ house_h1s04: null, house_house: modelOf('house.glb') });
        drawn.standHouse(second);
        await settle();
        expect(second.asked).toEqual(['house_h1s04', 'house_house']);
        expect(houseModel(drawn)!.name).toBe('home-3d-yard-house:house_house');
    });

    it('a structure with no picture still stands its model; without one it stands nothing', async () => {
        const modelled = yardWith(['house_house'], null);
        modelled.standHouse(sourceOf({ house_house: modelOf('house.glb') }));
        await settle();
        expect(houseModel(modelled)).not.toBeNull();

        const bare = yardWith(['house_house'], null);
        bare.standHouse(sourceOf({}));
        await settle();
        expect(houseModel(bare)).toBeNull();
        expect(facade(bare)).toBeNull();
    });

    it('asks once per room, and no chain asks nothing and keeps the facade', async () => {
        const room = yardWith(['house_house']);
        const source = sourceOf({ house_house: modelOf('house.glb') });
        room.standHouse(source);
        room.standHouse(source);
        await settle();
        expect(source.asked).toEqual(['house_house']);

        const plain = yardWith([]);
        const none = sourceOf({});
        plain.standHouse(none);
        await settle();
        expect(none.asked).toEqual([]);
        expect(facade(plain)).not.toBeNull();
    });

    it('a tier change re-asks: a new file replaces it, the same file or a miss keeps it standing', async () => {
        const room = yardWith(['house_house']);
        const desktop = modelOf('house@desktop.glb');
        room.standHouse(sourceOf({ house_house: desktop }));
        await settle();
        await room.reloadModels(sourceOf({ house_house: null }));
        expect(houseModel(room)).toBe(desktop);
        await room.reloadModels(sourceOf({ house_house: modelOf('house@desktop.glb') }));
        expect(houseModel(room)).toBe(desktop);
        const phone = modelOf('house@phone.glb');
        await room.reloadModels(sourceOf({ house_house: phone }));
        expect(houseModel(room)).toBe(phone);
        expect(desktop.parent).toBeNull();
        expect(room.modelObjects()).toEqual([phone]);
        expect(facade(room)).toBeNull();
    });

    it('an answer landing after the room is disposed stands nothing', async () => {
        const room = yardWith(['house_house']);
        let land!: (model: THREE.Object3D | null) => void;
        room.standHouse({ load: () => new Promise(resolve => { land = resolve; }) });
        room.dispose();
        land(modelOf('house.glb'));
        await settle();
        expect(houseModel(room)).toBeNull();
        expect(room.modelObjects()).toEqual([]);
    });
});

describe('Home3dRoom — the yard house goes see-through over the editor\'s cursor', () => {
    it('fades the model in the room\'s own copies of its materials, never the library\'s, and back', async () => {
        const room = yardWith(['house_house']);
        const model = modelOf('house.glb');
        const library = materialOf(model);
        room.standHouse(sourceOf({ house_house: model }));
        await settle();
        const worn = materialOf(model);
        expect(worn).not.toBe(library);
        room.setHouseSeeThrough(house => house === model);
        expect(worn.transparent).toBe(true);
        expect(worn.opacity).toBe(HOME_3D.seeThrough.opacity);
        expect(worn.depthWrite).toBe(false);
        expect(library.transparent).toBe(false);
        expect(library.opacity).toBe(1);
        room.setHouseSeeThrough(() => false);
        expect(worn.transparent).toBe(false);
        expect(worn.opacity).toBe(1);
        expect(worn.depthWrite).toBe(true);
    });

    it('fades the card where no model came, its cut scaled with its opacity as a piece\'s', async () => {
        const room = yardWith(['house_house']);
        room.standHouse(sourceOf({}));
        await settle();
        const material = (facade(room) as THREE.Mesh).material as THREE.MeshLambertMaterial;
        const cut = material.alphaTest;
        room.setHouseSeeThrough(() => true);
        expect(material.opacity).toBe(HOME_3D.seeThrough.opacity);
        expect(material.alphaTest).toBeCloseTo(cut * HOME_3D.seeThrough.opacity, 9);
        room.setHouseSeeThrough(() => false);
        expect(material.opacity).toBe(1);
        expect(material.alphaTest).toBe(cut);
    });

    it('is never asked while nothing of the house stands', () => {
        const room = yardWith(['house_house']);
        room.standHouse({ load: () => new Promise(() => undefined) });
        let asked = false;
        room.setHouseSeeThrough(() => (asked = true));
        expect(asked).toBe(false);
    });

    it('frees its material copies with the room, and the library\'s geometry stays', async () => {
        const room = yardWith(['house_house']);
        const model = modelOf('house.glb');
        const geometry = (model.children[0] as THREE.Mesh).geometry;
        room.standHouse(sourceOf({ house_house: model }));
        await settle();
        let freed = 0;
        materialOf(model).addEventListener('dispose', () => freed++);
        let shared = 0;
        geometry.addEventListener('dispose', () => shared++);
        room.dispose();
        expect(freed).toBe(1);
        expect(shared).toBe(0);
        expect(model.parent).toBeNull();
    });
});

describe('Home3dOccluders.hides — the house in the way of the cursor', () => {
    /** The stage's view: above and in front of the yard, looking at its middle. */
    function camera(): THREE.PerspectiveCamera {
        const lens = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
        lens.position.set(0, 6, 8);
        lens.lookAt(0, 0, 0);
        lens.updateMatrixWorld(true);
        return lens;
    }

    function houseAt(z: number): THREE.Object3D {
        const house = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 1), new THREE.MeshStandardMaterial());
        house.position.set(0, 1, z);
        house.updateMatrixWorld(true);
        return house;
    }

    it('names the house when the cursor is behind it, and not when it is in front', () => {
        const occluders = new Home3dOccluders();
        const lens = camera();
        const house = houseAt(0);
        const behind = { surface: 'floor' as const, u0: -0.25, u1: 0.25, v0: -1.25, v1: -0.75 };
        occluders.find(lens, behind, -5, new Map(), new Set(), [], new Set());
        expect(occluders.hides(house)).toBe(true);
        const inFront = { surface: 'floor' as const, u0: -0.25, u1: 0.25, v0: 2.75, v1: 3.25 };
        occluders.find(lens, inFront, -5, new Map(), new Set(), [], new Set());
        expect(occluders.hides(house)).toBe(false);
    });

    it('an empty object hides nothing', () => {
        const occluders = new Home3dOccluders();
        occluders.find(camera(), { surface: 'floor', u0: -0.25, u1: 0.25, v0: -1.25, v1: -0.75 }, -5, new Map(), new Set(), [], new Set());
        expect(occluders.hides(new THREE.Group())).toBe(false);
    });
});

/** The scene with its GPU replaced, as the scene spec's. */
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
            info: { render: { calls: 1 } },
        } as unknown as THREE.WebGLRenderer;
    }
}

describe('Home3dScene — the editor\'s cursor reads behind the yard house', () => {
    it('fades the house while the cursor is behind it, and restores it in front of it and when the cursor goes', async () => {
        vi.spyOn(PmdAssetTextures.prototype, 'image').mockResolvedValue(new THREE.DataTexture(new Uint8Array(64).fill(255), 4, 4));
        let callback: FrameRequestCallback | undefined;
        let now = 0;
        vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => {
            callback = next;
            return 1;
        });
        vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const yard: Home3dYardArt = {
            shell: home3dYardShell(YARD, null, { w: HOUSE.art.w, h: HOUSE.art.h, door: { x: 40, y: 56 } }),
            ground: null,
            house: CARD,
            houseModels: ['house_house'],
        };
        // No model library: the scene's source misses, so the card stands back.
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), YARD, {
            camera: { step: () => ({ az: 0, polar: 1.3, dist: 6 }) },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art: { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null, yard },
        });
        try {
            scene.start();
            await settle();
            const room = (scene as unknown as { room: Home3dRoom }).room;
            const card = facade(room) as THREE.Mesh;
            expect(card?.visible).toBe(true);
            const material = card.material as THREE.MeshLambertMaterial;
            const tick = () => callback!((now += 16));
            const at = (cell: { x: number; y: number }) => {
                const { rect, cells, instanceId } = home3dEmptyHandCursor(YARD, cell);
                return { rect, cells, target: instanceId, valid: true, ghost: null };
            };
            // Behind the house, on the row past its door.
            scene.setCursor(at({ x: 2, y: 0 }));
            tick();
            expect(material.opacity).toBe(HOME_3D.seeThrough.opacity);
            expect(material.transparent).toBe(true);
            // In front of it: nothing in the way.
            scene.setCursor(at({ x: 2, y: 4 }));
            tick();
            expect(material.opacity).toBe(1);
            scene.setCursor(at({ x: 2, y: 0 }));
            tick();
            expect(material.opacity).toBe(HOME_3D.seeThrough.opacity);
            // The editor closed: opaque again at once.
            scene.setCursor(null);
            expect(material.opacity).toBe(1);
        } finally {
            scene.dispose();
            vi.restoreAllMocks();
        }
    });
});

describe('Home3dRoom — the yard house on its contact shadow (#4819)', () => {
    const { reach } = HOME_3D.contactShadow.footprint;
    const share = HOME_3D.contactShadow.flatDepthShare;
    const door = () => home3dYardShell(YARD, null, { w: HOUSE.art.w, h: HOUSE.art.h, door: DOOR }).house!;

    it('stands its facade on the facade\'s line with the house behind it, none while held, and its model on its visible bounds', async () => {
        const room = yardWith(['house_house']);
        const at = door();
        // The card stands: its line, reaching back.
        expect(room.shadowBlobs()).toHaveLength(1);
        const [card] = room.shadowBlobs();
        expect(card.x).toBeCloseTo(at.x, 6);
        expect(card.z).toBeCloseTo(at.z - (at.w * share) / 2, 6);
        expect(card.w).toBeCloseTo(at.w * reach, 6);
        expect(card.d).toBeCloseTo(at.w * share * reach, 6);
        expect(card.y).toBeCloseTo(HOME_3D.floorLift.shadow, 6);
        const model = modelOf('house_house.glb');
        room.standHouse(sourceOf({ house_house: model }));
        // Held while asked: nothing stands, so nothing lies under it.
        expect(room.shadowBlobs()).toEqual([]);
        await settle();
        const box = new THREE.Box3().setFromObject(model);
        const [blob] = room.shadowBlobs();
        expect(room.shadowBlobs()).toHaveLength(1);
        expect(blob.x).toBeCloseTo(box.getCenter(new THREE.Vector3()).x, 6);
        expect(blob.z).toBeCloseTo(box.getCenter(new THREE.Vector3()).z, 6);
        expect(blob.w).toBeCloseTo((box.max.x - box.min.x) * reach, 6);
        expect(blob.d).toBeCloseTo((box.max.z - box.min.z) * reach, 6);
        room.dispose();
    });

    it('stands the facade back on its blob when no model comes', async () => {
        const room = yardWith(['house_house']);
        const before = room.shadowBlobs();
        room.standHouse(sourceOf({}));
        await settle();
        expect(room.shadowBlobs()).toEqual(before);
        room.dispose();
    });
});
