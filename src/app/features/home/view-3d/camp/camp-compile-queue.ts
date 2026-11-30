import type * as THREE from 'three';

/*
 * The camp's zoom hitch (owner 2026-11-30: "it felt laggy when the camera
 * zoomed"): a program three had never linked was linked on the frame a zoom
 * out first brought its object into view (the pond's, CAMP_WATER_DETAIL).
 * While a zoom or a turn eases, what its goal will draw is asked for ahead
 * (`soon`), one object a drawn frame (`step`), so its program is linking
 * before the ease brings it into the frame. No three.js values: the scene
 * hands in what talks to its renderer. Outside the folders the camp chunk's
 * cap measures (`camp-3d-chunk.spec.ts`).
 */

/** What the scene's renderer answers for this queue. */
export interface CampCompileGpu {
    /** Ask for `objects`' programs, as they will be drawn. */
    compile(objects: readonly THREE.Object3D[], whole: boolean): readonly THREE.Material[];
    /** `material`'s program, once asked for (three's `properties.get(material).currentProgram`). */
    program(material: THREE.Material): unknown;
}

/** The materials an object draws with. */
function materialsOf(object: THREE.Object3D): THREE.Material[] {
    const material = (object as THREE.Mesh).material;
    return Array.isArray(material) ? material : material ? [material] : [];
}

export class CampCompileQueue {
    private pending: THREE.Object3D[] = [];

    constructor(private readonly gpu: CampCompileGpu) {}

    /** What is left to ask for, in order: for a spec. */
    get queued(): readonly THREE.Object3D[] {
        return this.pending;
    }

    /** Has every material `object` draws with a program asked for yet? */
    private asked(object: THREE.Object3D): boolean {
        return materialsOf(object).every(material => !!this.gpu.program(material));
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

    /** What a zoom or a turn is about to draw: to the front. */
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
