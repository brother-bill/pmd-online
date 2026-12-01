import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CampCompileQueue, type CampCompileGpu } from './camp-compile-queue';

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

/** A second's limit on a compile ahead, and a frame half again as long as usual still quick. */
const TIMING = { compileMs: 1000, quickArrival: 1.5 };

/** What the queue has left to ask for, in order. */
function queued(queue: CampCompileQueue): readonly THREE.Object3D[] {
    return (queue as unknown as { pending: readonly THREE.Object3D[] }).pending;
}

describe('CampCompileQueue', () => {
    it('asks for nothing ahead, and queues nothing after, where the context cannot link off the main thread', async () => {
        const { fake } = gpu(false);
        const queue = new CampCompileQueue(fake, TIMING);
        await queue.ahead([mesh(), mesh()]);
        queue.queue([mesh()]);
        queue.step();
        expect(fake.compile).not.toHaveBeenCalled();
        expect(queued(queue)).toEqual([]);
    });

    it('waits ahead for the set to link, and no longer than its limit', async () => {
        vi.useFakeTimers();
        try {
            const { fake, link } = gpu(true);
            const queue = new CampCompileQueue(fake, TIMING);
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
        const queue = new CampCompileQueue(fake, TIMING);
        const shared = new THREE.MeshBasicMaterial();
        const [a, b, twin, c] = [mesh(), mesh(), mesh(shared), mesh(shared)];
        fake.compile([a], false);
        fake.compile.mockClear();
        queue.queue([a, b, twin, c]);
        expect(queued(queue)).toEqual([b, twin]);
        queue.step();
        expect(fake.compile).toHaveBeenCalledExactlyOnceWith([b], false);
        queue.step();
        queue.step();
        expect(fake.compile).toHaveBeenCalledTimes(2);
        expect(queued(queue)).toEqual([]);
    });

    it('lets landed models stand one a drawn frame where the context links on the main thread, staged; at once unstaged', async () => {
        const { fake } = gpu(false);
        const spread = new CampCompileQueue(fake, TIMING, () => true);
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
        await expect(new CampCompileQueue(fake, TIMING).arrive(mesh())).resolves.toBeUndefined();
    });

    it('lets in twice as many after a frame that drew its arrivals no slower than usual, and one again after one that did not', async () => {
        const { fake } = gpu(false);
        const queue = new CampCompileQueue(fake, TIMING, () => true);
        let stood = 0;
        for (let i = 0; i < 12; i++) void queue.arrive(mesh()).then(() => (stood += 1));
        const after = async (drawMs: number) => {
            const before = stood;
            queue.step(drawMs);
            await Promise.resolve();
            return stood - before;
        };
        // A usual frame is 100 ms. The first frame lets one in: nothing was let in before it.
        expect(await after(100)).toBe(1);
        // That one drew in a usual frame's time: two, then four.
        expect(await after(110)).toBe(2);
        expect(await after(120)).toBe(4);
        // Those four drew slowly (they linked programs): one again.
        expect(await after(900)).toBe(1);
        // A quick frame after it: two again, then the last two of the twelve.
        expect(await after(100)).toBe(2);
        expect(await after(100)).toBe(2);
        expect(stood).toBe(12);
    });

    it('never grows the count over frames that let nothing in, so a batch that lands late still starts at one', async () => {
        const { fake } = gpu(false);
        const queue = new CampCompileQueue(fake, TIMING, () => true);
        for (let i = 0; i < 10; i++) queue.step(50);
        let stood = 0;
        for (let i = 0; i < 3; i++) void queue.arrive(mesh()).then(() => (stood += 1));
        queue.step(50);
        await Promise.resolve();
        expect(stood).toBe(1);
    });

    it('compiles a landed model whole, and lets it stand once linked, where the context links off the main thread', async () => {
        const { fake, link } = gpu(true);
        const queue = new CampCompileQueue(fake, TIMING, () => true);
        const model = mesh();
        link(model);
        await queue.arrive(model);
        expect(fake.compile).toHaveBeenCalledExactlyOnceWith([model], true);
    });

    it('puts what a zoom is about to draw first, on every context, and skips what left the scene', () => {
        const { fake } = gpu(false);
        const queue = new CampCompileQueue(fake, TIMING);
        const [gone, pond] = [mesh(), mesh()];
        queue.soon([gone, pond]);
        gone.removeFromParent();
        queue.step();
        expect(fake.compile).toHaveBeenCalledExactlyOnceWith([pond], false);
    });
});
