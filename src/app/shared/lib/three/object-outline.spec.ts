import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { isOutlineMesh, OUTLINE_NORMAL } from './object-outline';
import { cardAxes, ensureOutlineNormals, ObjectOutline } from './object-outline-rings';

/** A model as the library hands one out: a group over two box meshes. */
function model(): { root: THREE.Group; meshes: THREE.Mesh[] } {
    const root = new THREE.Group();
    const meshes = [0, 1].map(() => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    root.add(...meshes);
    return { root, meshes };
}

/** A standing card: a quad with a cut-out picture. */
function card(): THREE.Mesh {
    const geometry = new THREE.PlaneGeometry(2, 3);
    geometry.translate(0, 1.5, 0);
    const map = new THREE.DataTexture(new Uint8Array(4).fill(255), 1, 1);
    return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map, alphaTest: 0.5 }));
}

const outline = () => new ObjectOutline({ colour: '#ffd76a', widthPx: 3, name: 'test-outline' });

/** A renderer as `onBeforeRender` reads it: a 200x100 CSS px canvas at DPR 2. */
function renderer(): THREE.WebGLRenderer {
    return {
        getRenderTarget: () => null,
        getDrawingBufferSize: (out: THREE.Vector2) => out.set(400, 200),
        getSize: (out: THREE.Vector2) => out.set(200, 100),
    } as unknown as THREE.WebGLRenderer;
}

describe('ObjectOutline', () => {
    it('rings a model\'s meshes with hulls and never touches the model: same meshes, geometry identity, materials, visibility', () => {
        const ring = outline();
        const { root, meshes } = model();
        const before = meshes.map(mesh => ({ geometry: mesh.geometry, material: mesh.material, visible: mesh.visible }));
        ring.set([root]);
        expect(ring.outlined).toEqual([root]);
        expect(ring.meshes()).toHaveLength(2);
        for (const [i, mesh] of meshes.entries()) {
            const hull = mesh.children.find(isOutlineMesh) as THREE.Mesh;
            expect(hull.geometry).toBe(mesh.geometry);
            expect((hull.material as THREE.ShaderMaterial).side).toBe(THREE.BackSide);
            expect(mesh.geometry.getAttribute(OUTLINE_NORMAL)).toBeDefined();
            expect({ geometry: mesh.geometry, material: mesh.material, visible: mesh.visible }).toEqual(before[i]);
        }
        // Nothing to pick or shadow, and the same bounds as without it.
        const hull = ring.meshes()[0];
        const hits: THREE.Intersection[] = [];
        hull.raycast(new THREE.Raycaster(), hits);
        expect([hits.length, hull.castShadow]).toEqual([0, false]);
        ring.set([]);
        expect(ring.meshes()).toEqual([]);
        for (const mesh of meshes) expect(mesh.children.filter(isOutlineMesh)).toEqual([]);
        ring.dispose();
    });

    it('keeps its rings when set the same objects again, and follows a mesh that stopped drawing', () => {
        const ring = outline();
        const { root, meshes } = model();
        ring.set([root]);
        const first = ring.meshes();
        ring.set([root]);
        expect(ring.meshes()).toEqual(first);
        // A hidden picture (a room's, behind its model) draws nothing: no ring.
        (meshes[1].material as THREE.Material).visible = false;
        ring.set([root]);
        expect(ring.meshes()).toHaveLength(1);
        expect(ring.meshes()[0].parent).toBe(meshes[0]);
        root.visible = false;
        ring.set([root]);
        expect(ring.meshes()).toEqual([]);
        ring.dispose();
    });

    it('rings a card with a cut-out ring that reads its picture each draw, sized in CSS px times the density', () => {
        const ring = outline();
        const picture = card();
        ring.set([picture]);
        const [mesh] = ring.meshes();
        const material = mesh.material as THREE.ShaderMaterial;
        expect(material.side).toBe(THREE.DoubleSide);
        expect(material.uniforms['uAxisU'].value.toArray()).toEqual([2, 0, 0]);
        expect(material.uniforms['uAxisV'].value.toArray()).toEqual([0, 3, 0]);
        mesh.onBeforeRender(renderer(), new THREE.Scene(), new THREE.PerspectiveCamera(), mesh.geometry, material, new THREE.Group());
        expect(material.uniforms['uWidth'].value).toBe(6);
        expect(material.uniforms['uResolution'].value.toArray()).toEqual([400, 200]);
        expect(material.uniforms['map'].value).toBe((picture.material as THREE.MeshLambertMaterial).map);
        expect(material.uniforms['uCut'].value).toBe(0.5);
        // An animated strip's next frame is the one ringed.
        const next = new THREE.DataTexture(new Uint8Array(4), 1, 1);
        (picture.material as THREE.MeshLambertMaterial).map = next;
        mesh.onBeforeRender(renderer(), new THREE.Scene(), new THREE.PerspectiveCamera(), mesh.geometry, material, new THREE.Group());
        expect(material.uniforms['map'].value).toBe(next);
        ring.dispose();
        expect(picture.children).toEqual([]);
    });

    it('works out one smoothed normal per position, shared by a split corner\'s copies', () => {
        const box = new THREE.BoxGeometry();
        const normals = ensureOutlineNormals(box)!;
        const position = box.getAttribute('position');
        // Vertex 0 is a corner: its three copies (one per face) share one
        // normal, pointing out of the corner, so the hull does not crack there.
        const corner = new THREE.Vector3().fromBufferAttribute(position, 0);
        const shared = new THREE.Vector3().fromBufferAttribute(normals, 0);
        let copies = 0;
        for (let i = 0; i < position.count; i++) {
            if (!new THREE.Vector3().fromBufferAttribute(position, i).equals(corner)) continue;
            copies++;
            const n = new THREE.Vector3().fromBufferAttribute(normals, i);
            expect(n.distanceTo(shared)).toBeLessThan(1e-6);
            expect(n.length()).toBeCloseTo(1, 6);
            expect(n.dot(corner.clone().normalize())).toBeGreaterThan(0.9);
        }
        expect(copies).toBe(3);
        // Once per geometry.
        expect(ensureOutlineNormals(box)).toBe(normals);
        expect(cardAxes(box)).toBeNull();
    });
});
