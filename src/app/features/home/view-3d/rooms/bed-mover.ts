import type * as THREE from 'three';

import type { YardBedScenery, YardBeds } from './pack-yard-plot';

/** Its rules are the garden's (`YardBeds`); here is only where it is seen, and what the view's drags and keys say to it. */
export interface BedMoverHost {
    /** One was taken up. */
    onTaken(): void;
    /** The beds take up other ground than before. */
    onGround(): void;
}

/** The garden beds in the view of the yard: the one in hand goes about by whole cells, as the house does (`YardMover`). */
export class BedMover {
    /** Where the one in hand was when the beds were last drawn. */
    private drawnAt: { readonly id: string; readonly x: number; readonly y: number } | null = null;
    /** Less than a cell of a push that is still to come. */
    private readonly rest = { x: 0, z: 0 };
    private readonly hits: THREE.Intersection[] = [];
    private had: string | null = null;
    private gone = false;

    constructor(private readonly beds: YardBeds, private readonly scenery: { readonly beds: YardBedScenery; readonly cell: number }, private readonly host: BedMoverHost) {
        this.follow();
        beds.watch(news => {
            if (this.gone) return;
            const taken = this.chosen;
            if (taken !== null && taken !== this.had) this.host.onTaken();
            this.had = taken;
            if (news === 'moved') this.follow();
            else void this.redraw(news === 'ground');
        });
    }

    /** The one in hand, by its id. */
    get chosen(): string | null {
        return this.beds.held()?.id ?? null;
    }

    get fits(): boolean {
        return this.beds.held()?.fits ?? true;
    }

    /** What is seen of the one in hand. */
    shape(): THREE.Object3D | null {
        const { chosen } = this;
        return (chosen !== null && this.scenery.beds.parts().get(chosen)) || null;
    }

    push(x: number, z: number): void {
        const { rest } = this;
        rest.x += x;
        rest.z += z;
        const [cols, rows] = [Math.trunc(rest.x), Math.trunc(rest.z)];
        if (!cols && !rows) return;
        rest.x -= cols;
        rest.z -= rows;
        this.beds.moveBy(cols, rows);
    }

    step(x: number, z: number): void {
        this.rest.x = this.rest.z = 0;
        if (Math.abs(x) >= Math.abs(z)) this.push(Math.sign(x), 0);
        else this.push(0, Math.sign(z));
    }

    /** Put the one in hand down where it may stand; elsewhere it stays in hand. */
    setDown(): boolean {
        const held = this.beds.held();
        if (!held?.fits) return false;
        void this.beds.setDown();
        return true;
    }

    putBack(): void {
        this.beds.putBack();
    }

    /** Which bed a ray meets first, and how far off. */
    hit(ray: THREE.Raycaster): { readonly id: string; readonly distance: number } | null {
        let first: { readonly id: string; readonly distance: number } | null = null;
        for (const [id, parts] of this.scenery.beds.parts()) {
            this.hits.length = 0;
            ray.intersectObject(parts, true, this.hits);
            const [near] = this.hits;
            if (near && (!first || near.distance < first.distance)) first = { id, distance: near.distance };
        }
        return first;
    }

    dispose(): void {
        this.gone = true;
        this.beds.watch(null);
    }

    private async redraw(ground: boolean): Promise<void> {
        const yard = this.beds.drawn();
        if (!yard) return;
        const held = this.beds.held();
        if (ground) this.host.onGround();
        if (!(await this.scenery.beds.redraw(yard)) || this.gone) return;
        this.drawnAt = held;
        this.rest.x = this.rest.z = 0;
        this.follow();
    }

    private follow(): void {
        const held = this.beds.held();
        const { beds, cell } = this.scenery;
        // Just taken up, it is still where it was drawn.
        if (held && this.drawnAt?.id !== held.id) this.drawnAt = held;
        const [x, y] = held && this.drawnAt ? [held.x - this.drawnAt.x, held.y - this.drawnAt.y] : [0, 0];
        for (const [id, parts] of beds.parts()) {
            if (id === held?.id) parts.position.set(x * cell, 0, y * cell);
            else parts.position.setScalar(0);
            parts.updateMatrixWorld(true);
        }
    }
}
