import * as THREE from 'three';

import type { FloorPoint } from './pack-room';
import {
    carry,
    familyOf,
    freshId,
    inPlaceOf,
    isFlat,
    normalTurn,
    pieceLabel,
    putAway,
    SPOT,
    type DecorPiece,
    type DecorPose,
    type DecorState,
} from './pack-room-decor';
import {
    GROUP_STILL,
    allowed,
    joined,
    leadersOf,
    middleOf,
    moveGroup,
    putAwayGroup,
    toggled,
    waysOf,
    wholeOf,
    type GroupBy,
    type GroupWays,
} from './pack-room-group';
import type { PackPieces } from './pack-room-pieces';
import { BURIED } from './pack-yard';
import { isLedge, type PackHit, type PackSet } from './pack-room-set';

/** Lower than this a piece with nothing under it is on the floor, or on a step of it. */
const STEPPED = 0.35;
/** How long a piece put down waits for one more nudge before the room is built round it, seconds. */
const SETTLES = 0.45;
/** One press of a nudge, a turn and a raise, meters and degrees: ordinary, and fine. */
const STEP = { move: 0.1, turn: 15, raise: 0.05, handle: { turn: 5 } } as const;
const FINE = { move: 0.01, turn: 1, raise: 0.01 } as const;
/** How much of a piece's foot may be on ground nothing may be on. */
const ON_TAKEN = 0.15;
/** Of nine points across a piece's underside, this many rest on something, give or take a cushion. */
const HELD_UP = 4;
const SPREAD = 0.7;
/** What of a piece is its foot, meters up. */
const FOOT = 0.5;
const GIVE = 0.12;
/** A piece lifted by its handle settles on a surface this close under it. */
const CATCH = 0.12;
/** As high as a wall piece hangs, unless the room itself hung it higher. */
const CEILING = 3.4;
/** Brought back this close to where the room had it, meters, a piece slid by its handles goes back exactly there. */
const HOME = 0.04;
/** And this close, it may stand on as little as it did there. */
const NEAR_HOME = 0.2;
/** How far one press of raise or lower looks past what is in the way, meters. */
const HOP = 1.2;
const UNDO = 60;
const UP = new THREE.Vector3(0, 1, 0);

export interface EditorHost {
    readonly set: () => PackSet;
    readonly pieces: () => PackPieces;
    /** Build the room from these pieces, now. */
    readonly rebuild: (pieces: readonly DecorPiece[]) => void;
    /** Which way the lens looks, about the upright, radians. */
    readonly azimuth: () => number;
    readonly onState: (state: DecorState) => void;
    /** Keep the arrangement, or null for the pack's own. */
    readonly onKeep: (pieces: readonly DecorPiece[] | null) => void;
}

/** What is lifted out of the built room, and how it lay there. */
interface Lift {
    readonly id: string;
    readonly family: ReadonlySet<string>;
    readonly group: THREE.Group;
    readonly from: DecorPiece;
    readonly before: readonly DecorPiece[];
    /** The cells the family fills, from the piece's own place, unturned. */
    readonly cells: readonly THREE.Vector3[];
    /** Points all over the piece itself, likewise: how far it goes. */
    readonly points: readonly THREE.Vector3[];
}

/** How far a step of a group may go to pass a piece like one of it, meters. */
const OVER = 0.3;

/** A group lifted out of the built room. */
interface GroupLift {
    /** Those that stand on no other of them, each as it lay. */
    readonly leaders: readonly Lift[];
    readonly whole: ReadonlySet<string>;
    readonly group: THREE.Group;
    readonly before: readonly DecorPiece[];
    readonly middle: { readonly x: number; readonly z: number };
    readonly ways: GroupWays;
    /** Where it was held, the set's space, and the wall that is slid along there. */
    readonly grabbed: { readonly at: THREE.Vector3; readonly wall: THREE.Vector3 | null; readonly by: GroupBy } | null;
}

/** Where on a piece it is held, from the middle of its underside: that point stays under the pointer. */
interface Grab {
    /** Along the room for what stands or hangs free; for a wall's, along the wall and out from it. */
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

/**
 * Moving the furniture of a furnished room. A piece picked up is lifted out
 * of the merged room and moved as it is; the room is built again round it
 * once it has been put down and left alone. What stands on it goes with it.
 *
 * A press only chooses. A piece is moved by the buttons and keys, by
 * dragging it once it is chosen (`grab` … `drop`), by its handles (`hold`,
 * `slide`, `drop`), or in hand (`take`) until
 * the next press puts it down. Nothing is kept until `save`.
 */
export class PackRoomEditor {
    fine = false;
    /** Only looked at, a piece is turned whatever it then stands into. */
    loose = false;
    private pieces: readonly DecorPiece[] = [];
    private chosen: string | null = null;
    /** Two or more chosen at once (`pack-room-group.ts`); one alone is `chosen`, as ever. */
    private group: readonly string[] = [];
    private groupLift: GroupLift | null = null;
    /** How far the lifted group is from where it lay. */
    private by: GroupBy = GROUP_STILL;
    /** Which of the group could not go where it was last asked to. */
    private stuck: string | null = null;
    /** It was asked to go a way that one of it on a wall never can. */
    private bound = false;
    /** Choosing several: every press adds or takes out, and the keys go from piece to piece. */
    private several = false;
    private cursor: string | null = null;
    private lift: Lift | null = null;
    private following = false;
    private fits = true;
    private idle = 0;
    /** The turn it had before a wall turned it, and that wall's. */
    private turned: { readonly wall: number; readonly base: number } | null = null;
    private grabbed: Grab | null = null;
    /** Where a piece moved by its handles was when they were taken; and whether it is held up in the air by them. */
    private start: DecorPiece | null = null;
    private falling = false;
    /** What was between the lens and a piece's place when it was picked up (the table over a chair): not in its way until left. */
    private readonly over = new Set<string>();
    /** The last arrangement it fitted in since it was picked up. */
    private good: readonly DecorPiece[] = [];
    private saved: readonly DecorPiece[] = [];
    /** What an arrangement being looked at would replace. */
    private base: readonly DecorPiece[] | null = null;
    private readonly undos: (readonly DecorPiece[])[] = [];
    /** Steps since the last save, below nothing once they are undone past it. */
    private edits = 0;
    private told = '';

    constructor(private readonly host: EditorHost) {}

    /** What stands where, now. */
    get arranged(): readonly DecorPiece[] {
        return this.pieces;
    }

    /** Begin on a room as it stands. */
    open(pieces: readonly DecorPiece[]): void {
        this.pieces = pieces;
        this.saved = pieces;
        this.base = null;
        this.chosen = null;
        this.group = [];
        this.groupLift = null;
        this.stuck = null;
        this.several = false;
        this.cursor = null;
        this.lift = null;
        this.following = false;
        this.fits = true;
        this.undos.length = 0;
        this.edits = 0;
        this.tell();
    }

    /** The room as someone else changed it: no step of this one's to undo. False while something is in hand. */
    adopt(change: (pieces: readonly DecorPiece[]) => readonly DecorPiece[]): boolean {
        if (this.following) return false;
        this.settle();
        this.replace(change(this.pieces));
        return true;
    }

    get holding(): boolean {
        return this.following;
    }

    get fitting(): boolean {
        return this.fits && !this.stuck;
    }

    /** All that is chosen: one, or a group of several. */
    get all(): readonly string[] {
        return this.group.length ? this.group : this.chosen ? [this.chosen] : [];
    }

    get grouped(): boolean {
        return this.group.length > 0;
    }

    get choosing(): boolean {
        return this.several;
    }

    /** The piece the keys are at while several are chosen. */
    get pointedAt(): string | null {
        return this.cursor;
    }

    /** Which of the group is in the way of the last move, to be shown. */
    get blocking(): string | null {
        return this.stuck;
    }

    /** Choose several, one press after another, until this is put off again; what is chosen stays chosen. */
    setSeveral(on: boolean): void {
        if (on === this.several) return;
        if (this.following) this.cancel();
        this.settle();
        this.several = on;
        this.cursor = null;
        this.tell();
    }

    /** Add a piece to what is chosen, or take it out. */
    toggle(id: string | null): void {
        if (id === null || !this.pieces.some(piece => piece.id === id)) return;
        this.chooseAll(toggled(this.all, id));
    }

    /** Add all of these to what is chosen. */
    addAll(ids: readonly string[]): void {
        const known = new Set(this.pieces.map(({ id }) => id));
        if (ids.length) this.chooseAll(joined(this.all, ids.filter(id => known.has(id))));
    }

    private chooseAll(ids: readonly string[]): void {
        if (this.following) this.cancel();
        this.settle();
        this.stuck = null;
        this.group = ids.length > 1 ? ids : [];
        this.chosen = ids.length === 1 ? ids[0] : null;
        this.ringChosen();
        this.tell();
    }

    /** How far a piece in hand has been turned by a drag so far, degrees. */
    turnBy(turn: number): void {
        this.slide({ x: 0, y: 0, z: 0, turn });
    }

    get current(): string | null {
        return this.chosen;
    }

    /** Put down whatever is in hand, and be done. */
    close(): void {
        if (this.following) this.cancel();
        this.settle();
        this.reject();
        this.chosen = null;
        this.group = [];
        this.several = false;
        this.cursor = null;
        this.tell();
    }

    step(dt: number): void {
        if ((this.lift || this.groupLift) && !this.following && (this.idle += dt) > SETTLES) this.settle();
    }

    /** The piece a ray is on, by its id. */
    at(ray: THREE.Raycaster): string | null {
        const [first] = this.host.set().struck(ray);
        return first?.id || null;
    }

    /** A press on the view: put down what is in hand, else choose what is there. */
    press(ray: THREE.Raycaster): void {
        if (this.following) {
            this.place(ray);
            this.putDown();
            return;
        }
        this.choose(this.at(ray));
    }

    /** Choose a piece without moving it, or nothing. */
    choose(id: string | null): void {
        if (this.following) this.cancel();
        this.settle();
        this.chosen = this.pieces.some(piece => piece.id === id) ? id : null;
        this.group = [];
        this.stuck = null;
        this.ringChosen();
        this.tell();
    }

    /** Is a ray on the chosen piece, or on what stands on it? A drag from there moves it; from anywhere else turns the view. */
    isOnChosen(ray: THREE.Raycaster): boolean {
        if (!this.all.length || this.following) return false;
        this.settle();
        const id = this.at(ray);
        return id !== null && wholeOf(this.pieces, this.all).has(id);
    }

    /** Take the chosen piece by the point a ray meets it at. */
    grab(ray: THREE.Raycaster): void {
        if (this.group.length) {
            this.grabGroup(ray);
            return;
        }
        const piece = this.held();
        if (!piece || this.following) return;
        this.settle();
        const set = this.host.set();
        const [hit] = set.struck(ray);
        if (!hit) return;
        const by = hit.point.clone().sub(new THREE.Vector3(piece.x, piece.y, piece.z));
        this.take(piece.id);
        const ways = this.host.pieces().ways(piece);
        if (ways.mount === 'wall') {
            const { normal, along } = wallOf(piece.turn + ways.faces);
            this.grabbed = { x: by.dot(along), y: by.y, z: by.dot(normal) };
            this.turned = { wall: angleOf(normal), base: piece.turn };
            return;
        }
        this.grabbed = by;
        for (const each of set.struck(heldBy(ray, by))) {
            if (each.point.distanceTo(new THREE.Vector3(piece.x, piece.y, piece.z)) < 0.03) break;
            if (each.id) this.over.add(each.id);
        }
    }

    /** Let go of a dragged piece: where it is, or the last place it fitted. */
    drop(): void {
        if (this.groupLift) {
            // It never is where it cannot be.
            this.putDown();
            return;
        }
        if (!this.following || !this.lift) return;
        this.start = null;
        const lifted = this.held();
        if (this.falling && lifted) {
            // Let go of in the air, it comes down onto whatever is under it.
            this.falling = false;
            const under = this.host.set().under(lifted.x, lifted.y + CATCH, lifted.z);
            const { y, on } = this.footing(lifted, under);
            this.move({ ...lifted, y }, on);
        }
        const good = this.good.find(({ id }) => id === this.lift!.id);
        if (!this.fits && good) this.move(good, good.on);
        // What the pack itself stood in a tight place may stay in it.
        this.fits = true;
        this.putDown();
    }

    /** Take the chosen piece by a handle: it moves only as `slide` says, from where it is now. */
    hold(): boolean {
        const { chosen } = this;
        if (!chosen || this.following) return false;
        this.take(chosen);
        this.start = this.held();
        return this.start !== null;
    }

    /** Move what is held by a handle this far from where it was taken, meters and degrees. */
    slide(by: { readonly x: number; readonly y: number; readonly z: number; readonly turn: number }): void {
        const { start } = this;
        if (!start || !this.following) return;
        const step = (this.fine ? FINE : STEP.handle).turn;
        const turn = by.turn ? start.turn + Math.round(by.turn / step) * step : start.turn;
        this.falling = false;
        const [x, z] = [start.x + by.x, start.z + by.z];
        const ways = this.host.pieces().ways(start);
        const set = this.host.set();
        const high = this.height();
        if (ways.mount !== 'stand') {
            const y = THREE.MathUtils.clamp(start.y + by.y, Math.min(0, start.y), this.roof(start, high));
            const home = this.homeAt({ x, y, z, turn }, HOME);
            this.move(home ?? { x, y, z, turn }, home?.on ?? null);
            return;
        }
        const home = this.homeAt({ x, y: start.y + by.y, z, turn }, HOME);
        if (home) {
            this.move(home, home.on);
            return;
        }
        // Slid along, it goes over whatever is as high as it was; lifted, it is in the air until something is just under it.
        const y = Math.max(0, start.y + by.y);
        const under = set.under(x, y + (by.y ? CATCH : 0.3), z);
        const top = under?.point.y ?? 0;
        if (!by.y || y - top < CATCH) {
            const { y: foot, on } = this.footing({ x, z, turn }, under);
            this.move({ x, y: foot, z, turn }, on);
            return;
        }
        this.falling = true;
        this.move({ x, y, z, turn }, null);
    }

    /** Take a piece in hand: it goes where the pointer goes, held by its middle. */
    take(id: string): void {
        if (this.group.length) {
            this.takeGroup(null);
            return;
        }
        this.settle();
        if (!this.pieces.some(piece => piece.id === id)) return;
        this.chosen = id;
        this.raise();
        this.following = true;
        this.falling = false;
        this.start = null;
        this.turned = null;
        this.tell();
    }

    /** Put down what is in hand, where it fits. */
    putDown(): boolean {
        if (!this.following || !this.fits) return false;
        this.following = false;
        this.stuck = null;
        this.idle = 0;
        this.tell();
        return true;
    }

    /** Back to before it was picked up. */
    cancel(): void {
        const lift = this.lift ?? this.groupLift;
        if (!lift) return;
        this.following = false;
        this.fits = true;
        this.lift = null;
        this.groupLift = null;
        this.stuck = null;
        this.pieces = lift.before;
        this.keepKnown();
        this.host.rebuild(this.pieces);
        this.tell();
    }

    undo(): void {
        if (this.following) {
            this.cancel();
            return;
        }
        this.settle();
        if (this.base) {
            this.reject();
            return;
        }
        const before = this.undos.pop();
        if (!before) return;
        this.edits--;
        this.replace(before);
    }

    /** The pack's own arrangement again. */
    startOver(): void {
        if (this.following) this.cancel();
        this.settle();
        this.accept();
        this.remember(this.pieces);
        this.replace(this.host.pieces().first);
    }

    /** Show another arrangement altogether, until it is taken (`accept`) or not (`reject`). */
    tryOut(pieces: readonly DecorPiece[]): void {
        if (this.following) this.cancel();
        this.settle();
        this.base ??= this.pieces;
        this.chosen = null;
        this.group = [];
        this.replace(pieces);
    }

    /** Take the arrangement on show, as one step to undo. */
    accept(): void {
        const { base } = this;
        if (!base) return;
        this.base = null;
        this.remember(base);
        this.tell();
    }

    reject(): void {
        const { base } = this;
        if (!base) return;
        this.base = null;
        this.replace(base);
    }

    /** What stands where, with nothing in hand; what an arrangement on show would replace, not that. */
    settled(): readonly DecorPiece[] {
        if (this.following) this.cancel();
        this.settle();
        return this.base ?? this.pieces;
    }

    /** The room files anything here is from, or would be after an undo. */
    filesInUse(): Set<number> {
        return new Set([this.pieces, this.saved, this.base ?? [], this.host.pieces().first, ...this.undos].flatMap(list => list.map(({ file }) => file)));
    }

    /** The home has another plan: everything known of it is put where `by` says, and what stands in it now is answered. */
    refit(by: (pieces: readonly DecorPiece[]) => readonly DecorPiece[], exactly?: readonly DecorPiece[]): readonly DecorPiece[] {
        if (this.following) this.cancel();
        this.settle();
        this.accept();
        this.saved = by(this.saved);
        this.pieces = exactly ?? by(this.pieces);
        this.undos.splice(0, this.undos.length, ...this.undos.map(by));
        this.keepKnown();
        this.tell();
        return this.pieces;
    }

    /** Keep the room as it is now. */
    save(): void {
        if (this.following) this.cancel();
        this.settle();
        this.accept();
        this.saved = this.pieces;
        this.edits = 0;
        this.host.onKeep(this.changed ? this.pieces : null);
        this.tell();
    }

    /** Back to the room as it was last kept. */
    discard(): void {
        if (this.following) this.cancel();
        this.settle();
        this.undos.length = 0;
        this.edits = 0;
        this.base = null;
        this.chosen = null;
        this.group = [];
        if (this.unsaved) this.replace(this.saved);
        else this.tell();
    }

    /** Take the chosen piece out of the room, with what is on it. */
    putAway(): void {
        if (this.group.length) {
            if (this.following) this.cancel();
            this.settle();
            this.accept();
            const chosen = this.group;
            this.remember(this.pieces);
            this.replace(putAwayGroup(this.pieces, chosen));
            return;
        }
        const id = this.chosen;
        if (!id) return;
        this.accept();
        const before = this.lift?.before ?? this.pieces;
        const known = before.some(piece => piece.id === id);
        this.lift = null;
        this.following = false;
        this.fits = true;
        if (known) this.remember(before);
        this.replace(putAway(this.pieces, id));
    }

    /** Bring in a piece of the pack, in hand. */
    add(file: number, name: string, near: FloorPoint): void {
        if (this.following) this.cancel();
        this.settle();
        this.accept();
        this.group = [];
        this.several = false;
        const ways = this.host.pieces().ways({ file, name });
        const set = this.host.set();
        const inside = set.inside(near.x, near.z);
        const id = freshId(this.pieces, name);
        const hung = ways.mount === 'wall';
        const pose: DecorPose = hung
            ? { x: near.x, y: Math.max(0.4, ways.high), z: inside.minZ + ways.standoff, turn: normalTurn(-ways.faces) }
            : { x: near.x, y: ways.mount === 'free' ? ways.high : 0, z: near.z, turn: 0 };
        const before = this.pieces;
        this.pieces = [...before, { id, file, name, on: null, ...pose }];
        this.host.rebuild(this.pieces);
        this.take(id);
        // Taking it back out is taking it away again.
        if (this.lift) this.lift = { ...this.lift, before };
    }

    /** The next piece by the Pokémon, for a press without a pointer; choosing several, only the keys go there. */
    next(from: FloorPoint, way: -1 | 1 = 1): void {
        if (this.following) return;
        this.settle();
        const set = this.host.set();
        const far = new Map(this.pieces.map(({ id }) => [id, set.boxOf(id).distanceToPoint(new THREE.Vector3(from.x, 0.7, from.z))]));
        const near = [...this.pieces].sort((a, b) => far.get(a.id)! - far.get(b.id)!);
        const now = near.findIndex(({ id }) => id === (this.several ? this.cursor : this.chosen));
        const id = near[(now < 0 && way < 0 ? near.length - 1 : now + way + near.length) % Math.max(1, near.length)]?.id ?? null;
        if (!this.several) {
            this.choose(id);
            return;
        }
        this.cursor = id;
        this.tell();
    }

    /** One step across the view: right and away from the lens are positive. */
    nudge(right: number, away: number): void {
        const move = this.stride;
        // Along the room's own lines, whichever the lens is nearest to.
        const az = Math.round(this.host.azimuth() / (Math.PI / 2)) * (Math.PI / 2);
        this.push((right * Math.cos(az) - away * Math.sin(az)) * move, 0, (-right * Math.sin(az) - away * Math.cos(az)) * move);
    }

    /** Along the room this far, meters: a tapped handle's step, or a stick's. */
    push(x: number, y: number, z: number): void {
        if (this.group.length) {
            this.moveGroupBy({ x, y, z, turn: 0 });
            return;
        }
        const piece = this.ready();
        if (!piece) return;
        const ways = this.host.pieces().ways(piece);
        const to = { ...piece, x: piece.x + x, z: piece.z + z, y: THREE.MathUtils.clamp(piece.y + y, Math.min(0, piece.y), this.roof(piece, this.height())) };
        if (ways.mount !== 'stand' || y) this.move(to, piece.on);
        else {
            const under = this.host.set().under(to.x, piece.y + 0.3, to.z);
            const { y: top, on } = this.footing(to, under);
            this.move({ ...to, y: top }, on);
        }
        this.stepped(piece);
    }

    /** One press's distance, meters. */
    get stride(): number {
        return (this.fine ? FINE : STEP).move;
    }

    turn(way: -1 | 1): void {
        if (this.group.length) {
            this.moveGroupBy({ ...GROUP_STILL, turn: way * (this.fine ? FINE : STEP).turn });
            return;
        }
        const piece = this.ready();
        if (!piece) return;
        this.turned = null;
        this.move({ ...piece, turn: piece.turn + way * (this.fine ? FINE : STEP).turn }, piece.on);
        this.stepped(piece);
    }

    /** Up or down a little: a picture on its wall, a shelf's row. Past what is in the way, to the next height it fits at. */
    raiseBy(way: -1 | 1): void {
        if (this.group.length) {
            this.moveGroupBy({ ...GROUP_STILL, y: way * (this.fine ? FINE : STEP).raise });
            return;
        }
        const piece = this.ready();
        if (!piece) return;
        const step = (this.fine ? FINE : STEP).raise;
        const [low, high] = [Math.min(0, piece.y), this.roof(piece, this.height())];
        for (let by = step; by <= HOP; by += step) {
            const y = THREE.MathUtils.clamp(piece.y + way * by, low, high);
            this.move({ ...piece, y }, piece.on);
            if (this.fits || y === low || y === high) break;
        }
        this.stepped(piece);
    }

    /** Move what is in hand to where a ray points, the point it is held by under it. */
    place(ray: THREE.Raycaster): void {
        if (this.groupLift) {
            this.placeGroup(ray);
            return;
        }
        const piece = this.held();
        if (!piece || !this.following) return;
        const set = this.host.set();
        const ways = this.host.pieces().ways(piece);
        if (ways.mount === 'wall') {
            this.alongWall(piece, ways, ray);
            return;
        }
        const by = this.grabbed ?? (ways.mount === 'free' ? { x: 0, y: this.height() / 2, z: 0 } : { x: 0, y: 0, z: 0 });
        if (ways.mount === 'free') {
            const at = level(ray, piece.y + by.y, set);
            if (at) this.move({ ...piece, x: at.x - by.x, z: at.z - by.z }, null);
            return;
        }
        const held = heldBy(ray, by);
        const hits = set.struck(held);
        for (const id of this.over) if (!hits.some(hit => hit.id === id)) this.over.delete(id);
        const hit = hits.find(each => !this.over.has(each.id) && !isLedge(each));
        if (!hit) {
            const at = level(held, 0, set);
            if (at) this.move({ ...piece, ...at, y: 0 }, null);
        } else if (hit.normal.y > 0.7) {
            const to = { ...piece, x: hit.point.x, z: hit.point.z };
            const { y, on } = this.footing(to, hit);
            this.move({ ...to, y }, on);
        } else {
            this.beside(piece, hit, ways.faces);
        }
    }

    /**
     * Slide a wall's piece along its wall, or onto another the pointer has
     * reached. Its own wall is asked first, by its plane and not by what the
     * ray meets: behind a curtain is a window, and past that the next room.
     */
    private alongWall(piece: DecorPiece, ways: ReturnType<PackPieces['ways']>, ray: THREE.Raycaster): void {
        const set = this.host.set();
        const high = this.height();
        const by = this.grabbed ?? { x: 0, y: high / 2, z: 0 };
        const start = ray.ray.origin.clone().sub(set.group.position);
        const on = (normal: THREE.Vector3, along: THREE.Vector3, face: number): { far: number; x: number; y: number; z: number } | null => {
            const toward = ray.ray.direction.dot(normal);
            const far = (face + ways.standoff + by.z - start.dot(normal)) / toward;
            if (!(toward < -0.02) || far <= 0) return null;
            const at = start.clone().addScaledVector(ray.ray.direction, far).addScaledVector(along, -by.x).addScaledVector(normal, -by.z);
            return { far, x: at.x, y: THREE.MathUtils.clamp(at.y - by.y, 0.05, Math.max(0.05, this.roof(piece, high))), z: at.z };
        };
        const own = wallOf(this.turned?.wall ?? piece.turn + ways.faces);
        const stay = on(own.normal, own.along, own.normal.dot(new THREE.Vector3(piece.x, 0, piece.z)) - ways.standoff);
        const hit = set.struck(ray).find(({ wall, normal }) => wall && Math.abs(normal.y) < 0.3);
        const hitFar = hit ? hit.point.distanceTo(start) : Number.POSITIVE_INFINITY;
        const stays = stay && stay.far < hitFar + 0.3
            && set.hasWall(new THREE.Vector3(stay.x, stay.y + high / 2, stay.z), own.normal, ways.standoff);
        if (stays) {
            this.move({ ...stay, turn: this.turnTo(piece, own.normal, ways.faces) }, null);
            return;
        }
        if (!hit) return;
        const { normal, along } = wallOf(angleOf(squared(hit.normal)));
        const to = on(normal, along, hit.point.dot(normal));
        if (to) this.move({ ...to, turn: this.turnTo(piece, normal, ways.faces) }, null);
    }

    /** Up against whatever side was pointed at: a wall turns it to look into the room. */
    private beside(piece: DecorPiece, hit: PackHit, faces: number): void {
        const flat = hit.normal.clone().setY(0);
        if (flat.lengthSq() < 1e-4) return;
        const out = hit.shell ? squared(flat) : flat.normalize();
        const turn = hit.shell ? this.turnTo(piece, out, faces) : piece.turn;
        const reach = this.reach(turn, out.clone().negate()) + 0.02;
        const x = hit.point.x + out.x * reach;
        const z = hit.point.z + out.z * reach;
        const under = this.host.set().under(x, Math.max(0.3, hit.point.y), z);
        const { y, on } = this.footing({ x, z, turn }, under);
        this.move({ x, z, y, turn }, on);
    }

    /** A wall turns a piece's back to itself once; turned by hand after that, it stays so. */
    private turnTo(piece: DecorPiece, normal: THREE.Vector3, faces: number): number {
        const wall = angleOf(normal);
        if (this.turned?.wall === wall) return piece.turn;
        this.turned = { wall, base: piece.turn };
        return normalTurn(wall - faces);
    }

    /** What a piece put down there stands on. A carpet is the floor: moving it leaves the chairs. */
    private hostOf(hit: PackHit | null): string | null {
        const host = hit && this.pieces.find(({ id }) => id === hit.id);
        return host && !isFlat(host.name) ? host.id : null;
    }

    private held(): DecorPiece | null {
        return this.pieces.find(piece => piece.id === this.chosen) ?? null;
    }

    /** The chosen piece, lifted if it was not. */
    private ready(): DecorPiece | null {
        if (!this.held()) return null;
        if (!this.lift) this.raise();
        this.idle = 0;
        return this.held();
    }

    /** One press of a nudge that would not fit is not made. */
    private stepped(back: DecorPiece): void {
        if (this.following || this.fits) return;
        this.move(back, back.on);
    }

    private raise(): void {
        // Whoever moves something in it has taken it.
        this.accept();
        const piece = this.held()!;
        const family = familyOf(this.pieces, piece.id);
        const shape = this.shapeOf(piece, family);
        this.lift = { ...shape, group: this.host.set().lift(family) };
        this.grabbed = null;
        this.falling = false;
        this.over.clear();
        this.good = this.pieces;
        this.idle = 0;
        this.fits = true;
    }

    /** How a piece lies, for wherever it is moved to. Asked before it is lifted. */
    private shapeOf(piece: DecorPiece, family: ReadonlySet<string>): Omit<Lift, 'group'> {
        const set = this.host.set();
        const own = set.cellsOf(new Set([piece.id]));
        const rest = set.cellsOf(new Set([...family].filter(id => id !== piece.id)));
        const back = new THREE.Matrix4().makeRotationY(-THREE.MathUtils.degToRad(piece.turn)).multiply(new THREE.Matrix4().makeTranslation(-piece.x, -piece.y, -piece.z));
        const cells = [...own, ...rest].map(cell => cell.applyMatrix4(back));
        return { id: piece.id, family, from: piece, before: this.pieces, cells, points: set.pointsOf(piece.id).map(point => point.applyMatrix4(back)) };
    }

    private raiseGroup(): GroupLift | null {
        if (this.groupLift) {
            this.idle = 0;
            return this.groupLift;
        }
        const chosen = this.group;
        const leaders = leadersOf(this.pieces, chosen);
        if (!leaders.length) return null;
        this.accept();
        const whole = wholeOf(this.pieces, chosen);
        const shapes = leaders.map(piece => this.shapeOf(piece, familyOf(this.pieces, piece.id)));
        const group = this.host.set().lift(whole);
        const pack = this.host.pieces();
        const ways = waysOf(leaders.map(piece => {
            const { mount, faces } = pack.ways(piece);
            return { mount, wall: piece.turn + faces };
        }));
        this.by = GROUP_STILL;
        this.stuck = null;
        this.falling = false;
        this.idle = 0;
        this.fits = true;
        return this.groupLift = { leaders: shapes.map(shape => ({ ...shape, group })), whole, group, before: this.pieces, middle: middleOf(leaders), ways, grabbed: null };
    }

    /** Take the group in hand, by the point a ray meets it at, or by the floor in its middle. */
    private takeGroup(held: THREE.Vector3 | null, leader?: string): void {
        this.settle();
        const lift = this.raiseGroup();
        if (!lift) return;
        const by = lift.leaders.find(({ id }) => id === leader)?.from;
        const ways = by && this.host.pieces().ways(by);
        const at = held ?? new THREE.Vector3(lift.middle.x, 0, lift.middle.z);
        this.groupLift = { ...lift, grabbed: { at, wall: by && ways?.mount === 'wall' ? wallOf(by.turn + ways.faces).normal : null, by: GROUP_STILL } };
        this.following = true;
        this.tell();
    }

    private grabGroup(ray: THREE.Raycaster): void {
        if (this.following) return;
        this.settle();
        const [hit] = this.host.set().struck(ray);
        if (!hit) return;
        this.takeGroup(hit.point.clone(), leadersOf(this.pieces, this.group).find(({ id }) => familyOf(this.pieces, id).has(hit.id))?.id);
    }

    /** The point it is held by follows the pointer: along its wall, or as high over the floor as it was. */
    private placeGroup(ray: THREE.Raycaster): void {
        const lift = this.groupLift;
        if (!lift?.grabbed || !this.following) return;
        const { at, wall, by } = lift.grabbed;
        const from = ray.ray.origin.clone().sub(this.host.set().group.position);
        const normal = wall ?? UP;
        const toward = ray.ray.direction.dot(normal);
        const far = (at.dot(normal) - from.dot(normal)) / toward;
        if (!(Math.abs(toward) > 0.02) || far <= 0) return;
        const to = from.addScaledVector(ray.ray.direction, far);
        this.goGroup({ x: by.x + to.x - at.x, y: by.y + to.y - at.y, z: by.z + to.z - at.z, turn: this.by.turn });
    }

    /** One step of the whole group, by a key, a button or the stick. */
    private moveGroupBy(step: GroupBy): void {
        const lift = this.raiseGroup();
        if (!lift) return;
        const { by } = this;
        const to = (times: number): GroupBy => ({ x: by.x + step.x * times, y: by.y + step.y, z: by.z + step.z * times, turn: by.turn + step.turn });
        // Another piece's very place is stepped over: it is no wall.
        const far = Math.hypot(step.x, step.z);
        const over = far > 0 ? [OVER / 2, OVER].map(most => Math.max(1, Math.round(most / far))) : [];
        this.goGroup(to([1, ...over].find(times => !this.stopsGroup(lift, allowed(to(times), lift.ways))) ?? 1));
    }

    /** All of it there, or as far along one way of the room as all of it can go, or not at all. */
    private goGroup(want: GroupBy): void {
        const lift = this.groupLift!;
        const { by } = this;
        const to = allowed(want, lift.ways);
        const goes = (each: GroupBy): boolean => (['x', 'z', 'turn'] as const).some(way => Math.abs(each[way] - by[way]) > 1e-6);
        this.bound = goes(want) && !goes(to);
        const first = this.stopsGroup(lift, to);
        // A wall in the way of one is slid along by all.
        const next = !first ? to : [{ ...to, z: by.z }, { ...to, x: by.x }].find(each => (Math.abs(each.x - by.x) > 1e-6 || Math.abs(each.z - by.z) > 1e-6) && !this.stopsGroup(lift, each));
        this.stuck = first ?? (this.bound ? lift.leaders.find(({ from }) => this.host.pieces().ways(from).mount === 'wall')?.id ?? null : null);
        if (next) {
            this.by = next;
            this.pieces = moveGroup(lift.before, this.group, next);
            const { x, z } = lift.middle;
            lift.group.matrix.makeRotationY(THREE.MathUtils.degToRad(next.turn)).setPosition(x + next.x, next.y, z + next.z).multiply(new THREE.Matrix4().makeTranslation(-x, 0, -z));
            lift.group.matrixWorldNeedsUpdate = true;
        }
        this.tell();
    }

    /** The first of the group that could not be there, or null. */
    private stopsGroup(lift: GroupLift, by: GroupBy): string | null {
        const moved = new Map(moveGroup(lift.before, this.group, by).map(piece => [piece.id, piece]));
        for (const each of lift.leaders) {
            const pose = moved.get(each.id)!;
            const home = by.x === 0 && by.y === 0 && by.z === 0 && by.turn === 0;
            if (home) continue;
            const inside = this.indoors(each, pose);
            const hangs = this.host.pieces().ways(each.from).mount !== 'stand';
            const high = hangs ? THREE.MathUtils.clamp(pose.y, Math.min(0.05, each.from.y), this.roof(each.from, each.points.reduce((most, { y }) => Math.max(most, y), 0))) : pose.y;
            if (Math.abs(inside.x - pose.x) > 1e-3 || Math.abs(inside.z - pose.z) > 1e-3 || Math.abs(high - pose.y) > 1e-3) return each.id;
            if (!this.fitsAt(each, pose, pose.on, lift.whole)) return each.id;
        }
        return null;
    }

    private move(to: DecorPose, on: string | null): void {
        const { lift } = this;
        if (!lift) return;
        const pose = this.indoors(lift, to);
        this.pieces = carry(this.pieces, lift.id, pose, on);
        lift.group.matrix.copy(poseMatrix(pose)).multiply(poseMatrix(lift.from).invert());
        lift.group.matrixWorldNeedsUpdate = true;
        this.fits = this.loose || this.fitsAt(lift, pose, on, lift.family);
        if (this.fits && !this.falling) this.good = this.pieces;
        this.tell();
    }

    /** That pose, or the nearest to it with all of the piece inside the walls. */
    private indoors(lift: Lift, to: DecorPose): DecorPose {
        const inside = this.host.set().inside(to.x, to.z);
        const along = (x: number, z: number): number => this.reach(to.turn, new THREE.Vector3(x, 0, z), lift);
        // What the room hung nearer the wall than that (a magnet, a thin frame) may stay as near.
        const keep = (value: number, least: number, most: number, had: number): number => {
            if (least > most) return (least + most) / 2;
            return THREE.MathUtils.clamp(value, Math.min(least, had), Math.max(most, had));
        };
        return {
            x: keep(to.x, inside.minX + along(-1, 0), inside.maxX - along(1, 0), lift.from.x),
            y: to.y,
            z: keep(to.z, inside.minZ + along(0, -1), inside.maxZ - along(0, 1), lift.from.z),
            turn: normalTurn(to.turn),
        };
    }

    /** Whether a piece may be put there; `moving` moves with it, and is never in its way. */
    private fitsAt(lift: Lift, pose: DecorPose, on: string | null, moving: ReadonlySet<string>): boolean {
        // What hangs, or is on the floor, needs nothing under it.
        const stands = !this.falling && (on !== null || (pose.y > STEPPED && this.host.pieces().ways(lift.from).mount === 'stand'));
        const home = this.homeAt(pose, NEAR_HOME, lift.id);
        return !this.onTaken(pose, lift) && !this.inAnothersPlace(pose, lift, moving) && (!stands || (!!home && home.y === pose.y) || (on !== null && moving.has(on)) || this.isHeldUp(pose, lift));
    }

    /** Two pieces in one place, unless the room itself had them so. */
    private inAnothersPlace(pose: DecorPose, lift: Lift, moving: ReadonlySet<string>): boolean {
        return !this.homeAt(pose, HOME, lift.id) && inPlaceOf({ ...lift.from, ...pose }, this.pieces.filter(({ id }) => !moving.has(id)));
    }

    /**
     * What a piece stands on there: what is under it, or, where that is too
     * small to hold it up, the next thing down. So it stands over a cup on
     * the table, and in a bush, not on it.
     */
    private footing({ x, z, turn }: Omit<DecorPose, 'y'>, under: PackHit | null): { readonly y: number; readonly on: string | null } {
        let at = under;
        for (let i = 0; at && at.point.y > STEPPED && i < 12; i++) {
            const pose = { x, y: at.point.y, z, turn };
            if (this.isHeldUp(pose) || this.homeAt(pose, NEAR_HOME)?.y === pose.y) break;
            at = this.host.set().under(x, at.point.y - 0.02, z);
        }
        return { y: at?.point.y ?? 0, on: this.hostOf(at) };
    }

    /** Where the room had the piece in hand (the pack's own place, or the one last saved), if this pose is within reach of it. */
    private homeAt(pose: DecorPose, reach: number, id = this.lift?.id): DecorPiece | null {
        const homes = [this.saved, this.host.pieces().first].flatMap(list => list.find(piece => piece.id === id) ?? []);
        return homes.find(home => Math.hypot(home.x - pose.x, home.y - pose.y, home.z - pose.z) <= reach && normalTurn(home.turn) === normalTurn(pose.turn)) ?? null;
    }

    /** As high as a piece this tall may be put: under the ordinary ceiling, or where the room had it. */
    private roof({ id, y }: DecorPiece, high = 0): number {
        const homes = [this.saved, this.host.pieces().first].flatMap(list => list.find(piece => piece.id === id) ?? []);
        return Math.max(CEILING - high, y, ...homes.map(home => home.y));
    }

    /** On a table or a shelf, enough of a piece has something under it not to tip off. */
    private isHeldUp(pose: DecorPose, lift = this.lift): boolean {
        const set = this.host.set();
        const reach = (x: number, z: number): number => this.reach(pose.turn, new THREE.Vector3(x, 0, z), lift) * SPREAD;
        const [left, right, back, front] = [-reach(-1, 0), reach(1, 0), -reach(0, -1), reach(0, 1)];
        let held = 0;
        for (const x of [left, 0, right]) {
            for (const z of [back, 0, front]) {
                const under = set.under(pose.x + x, pose.y + GIVE, pose.z + z);
                if (under && under.point.y > pose.y - GIVE) held++;
            }
        }
        return held >= HELD_UP;
    }

    /** How far the piece itself goes from its place along a level way. */
    private reach(turn: number, way: THREE.Vector3, lift = this.lift): number {
        if (!lift) return 0;
        const own = way.clone().applyAxisAngle(UP, -THREE.MathUtils.degToRad(turn));
        let far = 0;
        for (const point of lift.points) far = Math.max(far, point.dot(own));
        return far;
    }

    private height(): number {
        let high = 0;
        for (const { y } of this.lift?.points ?? []) high = Math.max(high, y);
        return high;
    }

    /** Whether its foot is on ground nothing may be on, most of it inside the house or the shop, or it in a bed's very place; its branches may hang over all that. */
    private onTaken(pose: DecorPose, lift: Lift): boolean {
        const at = new THREE.Vector3();
        const matrix = poseMatrix(pose);
        const set = this.host.set();
        if (set.bedSpots.some(bed => Math.hypot(bed.x - pose.x, bed.z - pose.z) < SPOT.model)) return true;
        let [asked, taken, inside] = [0, 0, 0];
        for (const cell of lift.cells) {
            if (at.copy(cell).applyMatrix4(matrix).y > FOOT) continue;
            asked++;
            if (set.isTaken(at.x, at.z)) taken++;
            else if (set.isInside(at.x, at.z)) inside++;
        }
        return taken > asked * ON_TAKEN || taken + inside > asked * BURIED;
    }

    /** What of a group stood on something left behind stands on what is under it now, as high. */
    private standAnew({ leaders, whole }: GroupLift): void {
        const left = new Set(leaders.filter(({ from }) => from.on !== null && !whole.has(from.on)).map(({ id }) => id));
        if (!left.size || JSON.stringify(this.by) === JSON.stringify(GROUP_STILL)) return;
        this.pieces = this.pieces.map(piece => (left.has(piece.id) ? { ...piece, on: this.hostOf(this.host.set().under(piece.x, piece.y + GIVE, piece.z)) } : piece));
    }

    /** Build the room round what was moved. */
    private settle(): void {
        const lift = this.lift ?? this.groupLift;
        if (!lift || this.following) return;
        if (this.groupLift) this.standAnew(this.groupLift);
        this.lift = null;
        this.groupLift = null;
        this.stuck = null;
        this.turned = null;
        if (JSON.stringify(lift.before) !== JSON.stringify(this.pieces)) {
            this.remember(lift.before);
        }
        this.host.rebuild(this.pieces);
        this.ringChosen();
        this.tell();
    }

    private replace(pieces: readonly DecorPiece[]): void {
        this.pieces = pieces;
        this.lift = null;
        this.groupLift = null;
        this.stuck = null;
        this.fits = true;
        this.keepKnown();
        this.host.rebuild(pieces);
        this.ringChosen();
        this.tell();
    }

    /** What is no longer here is no longer chosen. */
    private keepKnown(): void {
        const known = new Set(this.pieces.map(({ id }) => id));
        const all = this.all.filter(id => known.has(id));
        this.group = all.length > 1 ? all : [];
        this.chosen = all.length === 1 ? all[0] : null;
        if (this.cursor && !known.has(this.cursor)) this.cursor = null;
    }

    private remember(before: readonly DecorPiece[]): void {
        this.undos.push(before);
        this.edits++;
        if (this.undos.length > UNDO) this.undos.shift();
    }

    private get changed(): boolean {
        return JSON.stringify(this.pieces) !== JSON.stringify(this.host.pieces().first);
    }

    private get unsaved(): boolean {
        return this.pieces !== this.saved && JSON.stringify(this.pieces) !== JSON.stringify(this.saved);
    }

    /** What of a set is ringed as chosen: each piece of a group for itself. */
    shapes(set: PackSet): THREE.Object3D | readonly THREE.Object3D[] | null {
        return this.group.length ? this.group.flatMap(id => set.shapeOf(id) ?? []) : this.chosen ? set.shapeOf(this.chosen) : null;
    }

    private ringChosen(): void {
        const set = this.host.set();
        set.marked = this.shapes(set);
    }

    /** The chosen piece's box as it stands or hangs now, the set's space, for what the view shows over it. */
    chosenBox(): THREE.Box3 | null {
        if (this.cursor && !this.groupLift && !this.lift) return this.host.set().boxOf(this.cursor);
        if (this.group.length) {
            const box = this.groupLift ? this.groupLift.leaders.reduce((all, { id, points }) => {
                const matrix = poseMatrix(this.pieces.find(each => each.id === id)!);
                for (const point of points) all.expandByPoint(point.clone().applyMatrix4(matrix));
                return all;
            }, new THREE.Box3()) : this.group.reduce((all, id) => all.union(this.host.set().boxOf(id)), new THREE.Box3());
            return box;
        }
        const piece = this.held();
        if (!piece) return null;
        if (!this.lift) return this.host.set().boxOf(piece.id);
        const matrix = poseMatrix(piece);
        return new THREE.Box3().setFromPoints(this.lift.points.map(point => point.clone().applyMatrix4(matrix)));
    }

    private groupTurns(): boolean {
        const pack = this.host.pieces();
        return leadersOf(this.pieces, this.group).every(piece => pack.ways(piece).mount !== 'wall');
    }

    private tell(): void {
        const piece = this.held();
        const state: DecorState = {
            chosen: piece ? pieceLabel(piece.name) : null,
            piece: piece ? { id: piece.id, file: piece.file, name: piece.name } : null,
            following: this.following, fits: this.fitting,
            bound: this.bound && this.stuck !== null, count: this.all.length, several: this.several, turns: this.group.length ? this.groupTurns() : true,
            cursor: this.cursor ? { name: pieceLabel(this.pieces.find(({ id }) => id === this.cursor)?.name ?? ''), chosen: this.all.includes(this.cursor) } : null,
            canUndo: this.following || this.undos.length > 0,
            trying: this.base !== null,
            // Told once it is put down: while it moves this would be asked at every step.
            changed: this.lift || this.groupLift ? true : this.changed,
            unsaved: this.lift || this.groupLift ? true : this.unsaved,
            edits: Math.abs(this.edits) + (this.lift || this.groupLift ? 1 : 0),
        };
        const told = JSON.stringify(state);
        if (told === this.told) return;
        this.told = told;
        this.host.onState(state);
    }
}

/** The room's walls look one of four ways; their trim leans a little. */
function squared({ x, z }: THREE.Vector3): THREE.Vector3 {
    return Math.abs(x) > Math.abs(z) ? new THREE.Vector3(Math.sign(x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(z) || 1);
}

/** A wall by the way it looks, degrees: out of it, and along it. */
function wallOf(degrees: number): { readonly normal: THREE.Vector3; readonly along: THREE.Vector3 } {
    const angle = THREE.MathUtils.degToRad(degrees);
    const normal = squared(new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)));
    return { normal, along: new THREE.Vector3(normal.z, 0, -normal.x) };
}

function angleOf(normal: THREE.Vector3): number {
    return Math.round(THREE.MathUtils.radToDeg(Math.atan2(normal.x, normal.z)));
}

/** The ray a piece's own place is on while the point it is held by is on the pointer's. */
function heldBy(ray: THREE.Raycaster, by: Grab): THREE.Raycaster {
    return new THREE.Raycaster(ray.ray.origin.clone().sub(new THREE.Vector3(by.x, by.y, by.z)), ray.ray.direction);
}

function poseMatrix({ x, y, z, turn }: DecorPose): THREE.Matrix4 {
    return new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(turn)).setPosition(x, y, z);
}

/** Where a ray (world space) crosses a height, the set's space. */
function level(ray: THREE.Raycaster, y: number, set: PackSet): FloorPoint | null {
    const hit = ray.ray.intersectPlane(new THREE.Plane(UP, -y), new THREE.Vector3());
    return hit && { x: hit.x - set.group.position.x, z: hit.z - set.group.position.z };
}
