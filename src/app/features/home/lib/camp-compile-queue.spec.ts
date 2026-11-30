import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CampCompileQueue, CampUploadQueue, type CampCompileGpu } from './camp-compile-queue';

/** A fake GPU: a material has a program once compiled, linked once `link` says so. */
function gpu(parallel: boolean) {
    const asked = new Set<THREE.Material>();
    const linked = new Set<THREE.Material>();
    const materialsOf = (object: THREE.Object3D) => [(object as THREE.Mesh).material as THREE.Material];
    const fake: CampCompileGpu & { compile: ReturnType<typeof vi.fn> } = {
        parallel: () => parallel,
        compile: vi.fn((objects: readonly THREE.Object3D[]) => {
            const out = objects.flatMap(materialsOf);
            out.forEach(m => asked.add(m));
            return out;
        }),
        program: material => (asked.has(material) ? { isReady: () => linked.has(material) } : undefined),
    };
    return { fake, link: (object: THREE.Object3D) => materialsOf(object).forEach(m => linked.add(m)) };
}

const mesh = (material: THREE.Material = new THREE.MeshBasicMaterial()) => {
    const object = new THREE.Mesh(new THREE.BoxGeometry(), material);
    new THREE.Scene().add(object);
    return object;
};

describe('CampCompileQueue', () => {
    it('asks for nothing ahead, and queues nothing after, where the context cannot link off the main thread', async () => {
        const { fake } = gpu(false);
        const queue = new CampCompileQueue(fake, 1000);
        await queue.ahead([mesh(), mesh()]);
        queue.queue([mesh()]);
        queue.step();
        expect(fake.compile).not.toHaveBeenCalled();
        expect(queue.queued).toEqual([]);
    });

    it('waits ahead for the set to link, and no longer than its limit', async () => {
        vi.useFakeTimers();
        try {
            const { fake, link } = gpu(true);
            const queue = new CampCompileQueue(fake, 1000);
            const a = mesh();
            let done = false;
            void queue.ahead([a]).then(() => { done = true; });
            await vi.advanceTimersByTimeAsync(50);
            expect(done).toBe(false);
            link(a);
            await vi.advanceTimersByTimeAsync(20);
            expect(done).toBe(true);
            let late = false;
            void queue.ahead([mesh()]).then(() => { late = true; });
            await vi.advanceTimersByTimeAsync(1100);
            expect(late).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('after the reveal: one object a step, one per material, none already asked for', () => {
        const { fake } = gpu(true);
        const queue = new CampCompileQueue(fake, 1000);
        const shared = new THREE.MeshBasicMaterial();
        const [a, b, twin, c] = [mesh(), mesh(), mesh(shared), mesh(shared)];
        fake.compile([a], false);
        fake.compile.mockClear();
        queue.queue([a, b, twin, c]);
        expect(queue.queued).toEqual([b, twin]);
        queue.step();
        expect(fake.compile).toHaveBeenCalledExactlyOnceWith([b], false);
        queue.step();
        queue.step();
        expect(fake.compile).toHaveBeenCalledTimes(2);
        expect(queue.queued).toEqual([]);
    });

    it('lets landed models stand one a drawn frame where the context links on the main thread, staged; at once unstaged', async () => {
        const { fake } = gpu(false);
        const spread = new CampCompileQueue(fake, 1000, () => true);
        const stood: string[] = [];
        for (const name of ['house', 'stool', 'pickup']) void spread.arrive(mesh()).then(() => stood.push(name));
        await Promise.resolve();
        expect(stood).toEqual([]);
        spread.step();
        await Promise.resolve();
        expect(stood).toEqual(['house']);
        spread.step();
        spread.step();
        await Promise.resolve();
        expect(stood).toEqual(['house', 'stool', 'pickup']);
        expect(fake.compile).not.toHaveBeenCalled();
        await expect(new CampCompileQueue(fake, 1000).arrive(mesh())).resolves.toBeUndefined();
    });

    it('compiles a landed model whole, and lets it stand once linked, where the context links off the main thread', async () => {
        const { fake, link } = gpu(true);
        const queue = new CampCompileQueue(fake, 1000, () => true);
        const model = mesh();
        link(model);
        await queue.arrive(model);
        expect(fake.compile).toHaveBeenCalledExactlyOnceWith([model], true);
    });

    it('puts what a zoom is about to draw first, on every context, and skips what left the scene', () => {
        const { fake } = gpu(false);
        const queue = new CampCompileQueue(fake, 1000);
        const [gone, pond] = [mesh(), mesh()];
        queue.soon([gone, pond]);
        gone.removeFromParent();
        queue.step();
        expect(fake.compile).toHaveBeenCalledExactlyOnceWith([pond], false);
    });
});

describe('CampUploadQueue', () => {
    it('hands one drawn picture a step to the GPU, never a hidden one\'s or one still loading', () => {
        const texture = (name: string, image: unknown = { complete: true }) => {
            const t = new THREE.Texture(image as HTMLImageElement);
            t.name = name;
            t.needsUpdate = true;
            return t;
        };
        const root = new THREE.Scene();
        const shown = mesh(new THREE.MeshBasicMaterial({ map: texture('shown') }));
        const loading = mesh(new THREE.MeshBasicMaterial({ map: texture('loading', { complete: false }) }));
        const hidden = mesh(new THREE.MeshBasicMaterial({ map: texture('hidden') }));
        hidden.visible = false;
        root.add(shown, loading, hidden);
        const queue = new CampUploadQueue();
        queue.collect(root);
        const upload = vi.fn<(t: THREE.Texture) => void>();
        for (let n = 0; n < 4; n++) {
            const before = upload.mock.calls.length;
            queue.next(upload);
            expect(upload.mock.calls.length - before).toBeLessThanOrEqual(1);
        }
        expect(upload.mock.calls.map(([t]) => t.name)).toEqual(['shown']);
    });
});
