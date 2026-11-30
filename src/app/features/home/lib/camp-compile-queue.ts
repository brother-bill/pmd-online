import type * as THREE from 'three';

/*
 * When the camp asks the GPU for its programs (2026-11-30, the operator's
 * review of the staged reveal). No three.js values: the scene hands in what
 * talks to its renderer, and this keeps the order. Outside the folders the
 * camp chunk's cap measures (`camp-3d-chunk.spec.ts`), as `camp-reveal.ts`.
 *
 * - **Ahead of a frame only where the context links off the main thread**
 *   (KHR_parallel_shader_compile, `CampCompileGpu.parallel`). Without it a
 *   program asked for ahead is linked by the next draw that asks whether it
 *   linked, behind every other program asked for: a camp that compiled its
 *   whole scene before its first frame showed nothing for 129 s at Ultra on
 *   a software rasterizer. There, nothing is asked for ahead but what a zoom
 *   or a turn is about to draw (`soon`).
 * - **The required set is what the next frame draws** (the scene's lens
 *   frustum), waited for within a limit (`ahead`).
 * - **The rest after the reveal, one program a drawn frame** (`queue`,
 *   `step`), what a zoom or a turn is about to draw first.
 */

/** What the scene's renderer answers for this queue. */
export interface CampCompileGpu {
    /** Can this context link a program off the main thread? */
    parallel(): boolean;
    /** Ask for `objects`' programs (each walked as `whole` says), as they will be drawn; the materials asked for. */
    compile(objects: readonly THREE.Object3D[], whole: boolean): readonly THREE.Material[];
    /** `material`'s program, once asked for (three's `properties.get(material).currentProgram`): linked once `isReady`. */
    program(material: THREE.Material): { isReady(): boolean } | undefined;
}

/** The materials an object draws with. */
function materialsOf(object: THREE.Object3D): THREE.Material[] {
    const material = (object as THREE.Mesh).material;
    return Array.isArray(material) ? material : material ? [material] : [];
}


export class CampCompileQueue {
    private pending: THREE.Object3D[] = [];

    constructor(private readonly gpu: CampCompileGpu, private readonly limitMs: number) {}

    /** Has every material `object` draws with a program asked for yet? */
    private asked(object: THREE.Object3D): boolean {
        return materialsOf(object).every(material => !!this.gpu.program(material));
    }

    /** What is left to ask for, in order: for a spec and the probe. */
    get queued(): readonly THREE.Object3D[] {
        return this.pending;
    }

    /**
     * Ask for `objects` now and wait for them to link, a few ms a tick
     * (`compileAsync`'s wait), within the limit; at once where the context
     * cannot link off the main thread. `whole` walks each object's children
     * too (a model, the lawn, whose draws are hidden until they show).
     * Never rejects.
     */
    ahead(objects: readonly THREE.Object3D[], whole = false, live: () => boolean = () => true): Promise<void> {
        if (!this.gpu.parallel()) return Promise.resolve();
        const waiting = [...this.gpu.compile(objects, whole)];
        return new Promise<void>(resolve => {
            const until = performance.now() + this.limitMs;
            const poll = () => {
                const from = performance.now();
                while (waiting.length && performance.now() - from < 4 && this.gpu.program(waiting[0])?.isReady()) waiting.shift();
                if (!waiting.length || !live() || performance.now() >= until) resolve();
                else setTimeout(poll, 10);
            };
            poll();
        });
    }

    /** Of `objects`, one for each material not yet asked for, in order. */
    unasked(objects: readonly THREE.Object3D[]): THREE.Object3D[] {
        const seen = new Set<THREE.Material>();
        return objects.filter(object => {
            const first = materialsOf(object)[0];
            if (!first || seen.has(first) || this.asked(object)) return false;
            seen.add(first);
            return true;
        });
    }

    /** After the reveal: the rest of what is drawn, behind anything already queued. Only where the context links off the main thread. */
    queue(objects: readonly THREE.Object3D[]): void {
        if (!this.gpu.parallel()) return;
        const fresh = this.unasked(objects).filter(object => !this.pending.includes(object));
        this.pending = [...this.pending, ...fresh];
    }

    /** What a zoom or a turn is about to draw: to the front, on every context. */
    soon(objects: readonly THREE.Object3D[]): void {
        const first = this.unasked(objects);
        if (first.length) this.pending = [...first, ...this.pending.filter(object => !first.includes(object))];
    }

    /** One drawn frame's ask: the next queued object still in the scene and still without a program. */
    step(): void {
        while (this.pending.length) {
            const next = this.pending.shift()!;
            if (!next.parent || this.asked(next)) continue;
            this.gpu.compile([next], false);
            return;
        }
    }
}

/**
 * The pictures the drawn materials hold, handed to the GPU one a drawn frame
 * after the reveal (the scene's `initTexture`): three uploads a texture the
 * first time something drawn samples it, so the pond's maps waited for the
 * first zoom out. A hidden variant's are never queued, and an image still
 * loading uploads on its own when it lands.
 */
export class CampUploadQueue {
    private pending: THREE.Texture[] = [];

    /** Queue every picture `root`'s drawn materials hold (`traverseVisible`): their maps and their shader uniforms. */
    collect(root: THREE.Object3D): void {
        const seen = new Set<THREE.Texture>(this.pending);
        const take = (value: unknown) => {
            const texture = value as (THREE.Texture & { isRenderTargetTexture?: boolean }) | null;
            if (!texture?.isTexture || seen.has(texture) || texture.isRenderTargetTexture) return;
            seen.add(texture);
            this.pending.push(texture);
        };
        root.traverseVisible(object => {
            const material = (object as THREE.Mesh).material;
            for (const m of Array.isArray(material) ? material : material ? [material] : []) {
                for (const value of Object.values(m)) take(value);
                for (const uniform of Object.values((m as THREE.ShaderMaterial).uniforms ?? {})) take(uniform?.value);
            }
        });
    }

    /** One queued picture to `upload`, if its image is in. */
    next(upload: (texture: THREE.Texture) => void): void {
        const texture = this.pending.pop();
        const image = texture?.image as { complete?: boolean } | null | undefined;
        if (texture && texture.version > 0 && image && image.complete !== false) upload(texture);
    }
}
