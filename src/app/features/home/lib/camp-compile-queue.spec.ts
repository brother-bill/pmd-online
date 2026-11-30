import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CampCompileQueue, type CampCompileGpu } from './camp-compile-queue';

function gpu() {
    const asked = new Set<THREE.Material>();
    const fake: CampCompileGpu & { compile: ReturnType<typeof vi.fn> } = {
        compile: vi.fn((objects: readonly THREE.Object3D[]) => {
            const out = objects.map(object => (object as THREE.Mesh).material as THREE.Material);
            out.forEach(m => asked.add(m));
            return out;
        }),
        program: material => (asked.has(material) ? {} : undefined),
    };
    return fake;
}

const mesh = (material: THREE.Material = new THREE.MeshBasicMaterial()) => {
    const object = new THREE.Mesh(new THREE.BoxGeometry(), material);
    new THREE.Scene().add(object);
    return object;
};

describe('CampCompileQueue (the zoom hitch)', () => {
    it('asks for one object a step, one per material, none already asked for, what a zoom is about to draw first', () => {
        const fake = gpu();
        const queue = new CampCompileQueue(fake);
        const shared = new THREE.MeshBasicMaterial();
        const [drawn, pond, twin, twinToo, later] = [mesh(), mesh(), mesh(shared), mesh(shared), mesh()];
        fake.compile([drawn], false);
        fake.compile.mockClear();
        queue.soon([later]);
        queue.soon([drawn, pond, twin, twinToo]);
        expect(queue.queued).toEqual([pond, twin, later]);
        queue.step();
        expect(fake.compile).toHaveBeenCalledExactlyOnceWith([pond], false);
        queue.step();
        queue.step();
        queue.step();
        expect(fake.compile).toHaveBeenCalledTimes(3);
        expect(queue.queued).toEqual([]);
    });

    it('skips what left the scene or was drawn meanwhile', () => {
        const fake = gpu();
        const queue = new CampCompileQueue(fake);
        const [gone, drawnMeanwhile, pond] = [mesh(), mesh(), mesh()];
        queue.soon([gone, drawnMeanwhile, pond]);
        gone.removeFromParent();
        fake.compile([drawnMeanwhile], false);
        fake.compile.mockClear();
        queue.step();
        expect(fake.compile).toHaveBeenCalledExactlyOnceWith([pond], false);
    });
});
