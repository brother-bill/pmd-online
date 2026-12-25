import type * as THREE from 'three';

import { CAMP_MOVABLES, type CampMovable, type CellsAway } from '../../lib/camp-spots';
import type { MoveState, YardBox, YardMoves, YardScenery, YardSpots, YardTrouble } from './pack-yard-plot';

export interface YardMoverHost {
    /** The ground the player's own pieces stand on. */
    standing(): readonly YardBox[];
    onState(state: MoveState): void;
    /** The two stand somewhere else for good: the ground they take up is another. */
    onKept(): void;
}

const HOME: CellsAway = { x: 0, y: 0 };
const same = (a: CellsAway, b: CellsAway): boolean => a.x === b.x && a.y === b.y;
const overlap = (a: YardBox, b: YardBox): boolean => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

/**
 * The house and Sudowoodo's shop, moved about the yard a whole cell at a
 * time (owner 2026-12-25). One taken up goes anywhere, also over what it may
 * not stay on, so that it can be brought past the other; it is only set down,
 * and only then kept, where nobody would be locked in or out by it
 * (`YardMoves.trouble`).
 */
export class YardMover {
    private which: CampMovable | null = null;
    private at: YardSpots;
    /** Less than a cell of a push that is still to come. */
    private readonly rest = { x: 0, z: 0 };
    private readonly hits: THREE.Intersection[] = [];

    constructor(private readonly moves: YardMoves, private readonly scenery: Required<Pick<YardScenery, 'movable' | 'cell'>>, private readonly host: YardMoverHost) {
        this.at = moves.now();
        this.draw();
        this.tell();
    }

    get chosen(): CampMovable | null {
        return this.which;
    }

    get trouble(): YardTrouble | null {
        if (!this.which || same(this.at[this.which], this.moves.now()[this.which])) return null;
        const trouble = this.moves.trouble(this.at);
        if (trouble) return trouble;
        const needs = this.moves.needs(this.at);
        return this.host.standing().some(piece => needs.some(box => overlap(piece, box))) ? 'pieces' : null;
    }

    /** Take one up; whichever was is put back where it was. */
    choose(which: CampMovable | null): void {
        if (which && !this.scenery.movable[which].children.length) return;
        this.at = this.moves.now();
        this.which = which;
        this.rest.x = this.rest.z = 0;
        this.draw();
        this.tell();
    }

    /** Push the one taken up this far, meters; it goes on by whole cells. */
    push(x: number, z: number): void {
        const { which, rest } = this;
        if (!which) return;
        rest.x += x;
        rest.z += z;
        const [cols, rows] = [Math.trunc(rest.x), Math.trunc(rest.z)];
        if (!cols && !rows) return;
        rest.x -= cols;
        rest.z -= rows;
        this.to({ x: this.at[which].x + cols, y: this.at[which].y + rows });
    }

    /** One cell that way, nearest to one of the yard's own four. */
    step(x: number, z: number): void {
        this.rest.x = this.rest.z = 0;
        if (Math.abs(x) >= Math.abs(z)) this.push(Math.sign(x), 0);
        else this.push(0, Math.sign(z));
    }

    /** Hold it where the camp itself puts it. */
    home(): void {
        if (this.which) this.to(HOME);
    }

    /** Set it down where it is held, for good; false, and it stays in hand, where it may not stand. */
    setDown(): boolean {
        if (!this.which || this.trouble) return false;
        const moved = CAMP_MOVABLES.some(each => !same(this.at[each], this.moves.now()[each]));
        if (moved) this.moves.keep(this.at);
        this.which = null;
        if (moved) this.host.onKept();
        this.tell();
        return true;
    }

    /** Which of the two a ray meets first, and how far off. */
    hit(ray: THREE.Raycaster): { readonly which: CampMovable; readonly distance: number } | null {
        let first: { readonly which: CampMovable; readonly distance: number } | null = null;
        for (const which of CAMP_MOVABLES) {
            this.hits.length = 0;
            ray.intersectObject(this.scenery.movable[which], true, this.hits);
            const [near] = this.hits;
            if (near && (!first || near.distance < first.distance)) first = { which, distance: near.distance };
        }
        return first;
    }

    private to(at: CellsAway): void {
        const { which } = this;
        if (!which) return;
        const within = (cells: number): number => Math.max(-FARTHEST, Math.min(FARTHEST, cells));
        this.at = { ...this.at, [which]: { x: within(at.x), y: within(at.y) } };
        this.draw();
        this.tell();
    }

    private draw(): void {
        const { drawn } = this.moves;
        for (const which of CAMP_MOVABLES) {
            const { cell, movable } = this.scenery;
            const { x, y } = this.at[which];
            movable[which].position.set((x - drawn[which].x) * cell, 0, (y - drawn[which].y) * cell);
            movable[which].updateMatrixWorld(true);
        }
    }

    private tell(): void {
        this.host.onState({
            which: this.which,
            trouble: this.trouble,
            away: CAMP_MOVABLES.filter(each => !same(this.at[each], HOME)),
        });
    }
}

/** Cells: no farther than this from its own place, so that nothing is pushed out of sight. */
const FARTHEST = 30;
