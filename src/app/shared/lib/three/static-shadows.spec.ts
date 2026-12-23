import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { StaticShadows } from './static-shadows';

/** The camp's and the room's shadow maps (2026-12-20): drawn again only when what they show changed. */
function stage() {
    const scene = new THREE.Scene();
    const light = new THREE.DirectionalLight();
    light.castShadow = true;
    scene.add(light, light.target);
    const caster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial());
    caster.castShadow = true;
    const plain = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial());
    scene.add(caster, plain);
    scene.updateMatrixWorld();
    const map = { autoUpdate: true, needsUpdate: false };
    const gate = new StaticShadows(map);
    /** One frame: the gate, then three's draw, which settles the matrices and spends the flag. */
    const frame = () => {
        const drew = gate.step(scene, light);
        expect(map.needsUpdate).toBe(drew);
        map.needsUpdate = false;
        scene.updateMatrixWorld();
        return drew;
    };
    return { scene, light, caster, plain, map, gate, frame };
}

describe('StaticShadows', () => {
    it('takes the map off autoUpdate, draws it once, then leaves a still scene alone', () => {
        const { map, frame } = stage();
        expect(map.autoUpdate).toBe(false);
        expect([frame(), frame(), frame()]).toEqual([true, false, false]);
    });

    it('draws again when a caster moves, is hidden, joins or leaves, and once when it settles', () => {
        const { scene, caster, frame } = stage();
        frame();
        caster.position.x = 1;
        // The move is read off the last draw's matrices: one frame behind.
        expect([frame(), frame(), frame()]).toEqual([false, true, false]);
        caster.visible = false;
        expect([frame(), frame()]).toEqual([true, false]);
        caster.visible = true;
        expect([frame(), frame()]).toEqual([true, false]);
        const other = caster.clone();
        scene.add(other);
        expect([frame(), frame()]).toEqual([true, false]);
        other.removeFromParent();
        expect([frame(), frame()]).toEqual([true, false]);
    });

    it('draws again when a parent moves its caster', () => {
        const { scene, caster, frame } = stage();
        const group = new THREE.Group();
        group.add(caster);
        scene.add(group);
        frame();
        frame();
        group.rotation.y = 1;
        expect([frame(), frame(), frame()]).toEqual([false, true, false]);
    });

    it('draws again when the light, its box or its map size changes, the same frame', () => {
        const { light, frame } = stage();
        frame();
        light.position.x += 1;
        expect([frame(), frame()]).toEqual([true, false]);
        light.target.position.z += 1;
        expect([frame(), frame()]).toEqual([true, false]);
        light.shadow.camera.left -= 1;
        expect([frame(), frame()]).toEqual([true, false]);
        light.shadow.mapSize.set(2048, 2048);
        expect([frame(), frame()]).toEqual([true, false]);
    });

    it('draws again for a cut-out caster whose picture lands or steps a frame', () => {
        const { caster, frame } = stage();
        frame();
        caster.material.alphaTest = 0.5;
        caster.material.map = new THREE.Texture();
        expect([frame(), frame()]).toEqual([true, false]);
        caster.material.map.needsUpdate = true;
        expect([frame(), frame()]).toEqual([true, false]);
        caster.material.map.offset.x = 0.25;
        expect([frame(), frame()]).toEqual([true, false]);
    });

    it('draws again when an instanced caster restands its instances', () => {
        const { scene, frame } = stage();
        const trees = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), 4);
        trees.castShadow = true;
        scene.add(trees);
        frame();
        frame();
        trees.instanceMatrix.needsUpdate = true;
        expect([frame(), frame()]).toEqual([true, false]);
        trees.count = 2;
        expect([frame(), frame()]).toEqual([true, false]);
    });

    it('ignores what casts nothing, and draws when told to', () => {
        const { plain, gate, frame } = stage();
        frame();
        plain.position.x = 4;
        expect([frame(), frame()]).toEqual([false, false]);
        gate.invalidate();
        expect([frame(), frame()]).toEqual([true, false]);
    });

    it('sees one small move among a hundred casters', () => {
        const { scene, caster, frame } = stage();
        for (let i = 0; i < 100; i++) scene.add(caster.clone());
        scene.updateMatrixWorld();
        expect([frame(), frame()]).toEqual([true, false]);
        scene.children.at(-1)!.position.y = 0.01;
        expect([frame(), frame(), frame()]).toEqual([false, true, false]);
    });
});
