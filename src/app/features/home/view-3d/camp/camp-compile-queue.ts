import type * as THREE from 'three';

/*
 * When the camp asks the GPU for its programs (2026-11-30, the operator's
 * review of the staged reveal). No three.js values: the scene hands in what
 * talks to its renderer, and this keeps the order. It holds three's types,
 * so it lives with the lazy camp view (#2085), inside the camp chunk's cap.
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
 * - **A model that lands, staged** (`arrive`): compiled first where the
 *   context links off the main thread; elsewhere handed on one a drawn frame,
 *   so one frame links one model's programs. The house, the yard's pieces
 *   and the pickups landing together linked ~40 programs in one frame, 100 s
 *   of one task at Ultra on a software rasterizer, which no timer (the
 *   curtain's own limit among them) could cut short.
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
    /** Arrivals waiting for a drawn frame of their own (`arrive`). */
    private slots: (() => void)[] = [];
    /** How long a drawn frame usually takes (ms, eased), the arrivals the last step let in, and how many the next may. */
    private usual = 0;
    private let = 0;
    private burst = 1;

    /**
     * `timing`: `compileMs`, the longest a compile ahead is waited for, and
     * `quickArrival`, how much slower than a usual frame a frame may draw and
     * still count as quick (`step`); the camp's are `CAMP_3D.reveal`.
     * `spread`: hand arrivals on a few a drawn frame where the context links
     * on the main thread (a staged camp's).
     */
    constructor(
        private readonly gpu: CampCompileGpu,
        private readonly timing: { readonly compileMs: number; readonly quickArrival: number },
        private readonly spread: () => boolean = () => false,
    ) {}

    /**
     * An object that just landed (a model, the lawn): resolves once it may
     * stand. Compiled and linked first where the context links off the main
     * thread (`ahead`, walked whole); else, spread, at the next drawn frame
     * not already given to another arrival; else at once.
     */
    arrive(object: THREE.Object3D, live: () => boolean = () => true): Promise<void> {
        if (this.parallel) return this.ahead([object], true, live);
        return this.spread() ? new Promise<void>(resolve => this.slots.push(resolve)) : Promise.resolve();
    }

    /** Has every material `object` draws with a program asked for yet? */
    private asked(object: THREE.Object3D): boolean {
        return materialsOf(object).every(material => !!this.gpu.program(material));
    }

    /** Can this context link a program off the main thread (`CampCompileGpu.parallel`)? */
    get parallel(): boolean {
        return this.gpu.parallel();
    }

    /**
     * Ask for `objects` now and wait for them to link, a few ms a tick
     * (`compileAsync`'s wait), within the limit; at once where the context
     * cannot link off the main thread. `whole` walks each object's children
     * too (a model, the lawn, whose draws are hidden until they show).
     * Never rejects.
     */
    ahead(objects: readonly THREE.Object3D[], whole = false, live: () => boolean = () => true): Promise<void> {
        if (!this.parallel) return Promise.resolve();
        const waiting = [...this.gpu.compile(objects, whole)];
        return new Promise<void>(resolve => {
            const until = performance.now() + this.timing.compileMs;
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
        if (!this.parallel) return;
        const fresh = this.unasked(objects).filter(object => !this.pending.includes(object));
        this.pending = [...this.pending, ...fresh];
    }

    /** What a zoom or a turn is about to draw: to the front, on every context. */
    soon(objects: readonly THREE.Object3D[]): void {
        const first = this.unasked(objects);
        if (first.length) this.pending = [...first, ...this.pending.filter(object => !first.includes(object))];
    }

    /**
     * One drawn frame's share: the arrivals let in, and the next queued
     * object still in the scene and without a program asked for. One
     * arrival a frame, twice as many after a frame that drew the last ones
     * no slower than a usual frame (`drawMs` within `quickArrival` of it:
     * they linked next to nothing), one
     * again after a frame that did. So a light camp's models are not held a
     * frame each, and a heavy one's never link together. No `drawMs`: one.
     */
    step(drawMs = NaN): void {
        const quick = this.let > 0 && drawMs <= this.usual * this.timing.quickArrival;
        if (drawMs >= 0) this.usual = this.usual ? this.usual + (drawMs - this.usual) / 8 : drawMs;
        this.let = Math.min((this.burst = quick ? this.burst * 2 : 1), this.slots.length);
        for (const resolve of this.slots.splice(0, this.let)) resolve();
        while (this.pending.length) {
            const next = this.pending.shift()!;
            if (!next.parent || this.asked(next)) continue;
            this.gpu.compile([next], false);
            return;
        }
    }
}
