import { deltaToDir } from '../../../../shared/lib/grid/grid-util';
import type { Direction8 } from '../../../../shared/types/grid';
import type { FloorPoint, PackRoomFloor } from './pack-room';
import type { SeatKind, SeatSpot } from './pack-room-parts';

/**
 * Who lives in a furnished home, about their day: they stand, look round,
 * walk to another spot, sit down, sleep, and look into a cupboard. Free of
 * three.js.
 *
 * It is each player's own picture of the home: none of it is saved or told
 * to the party. What a resident opens is only ajar (`HomeThing.ajar`), which
 * the room's own doors know nothing of, so it can never stay open.
 */

/** A piece of the home a resident can use. */
export interface HomeThing {
    /** The piece it is of: one that somebody uses is taken. */
    readonly id: string;
    /** Its middle. */
    readonly at: FloorPoint;
    /** Where to walk to for it. */
    readonly from: FloorPoint;
    readonly seat: SeatKind | null;
    /** A door or a drawer: hold it open, or let go of it. */
    readonly ajar?: (on: boolean) => void;
}

export interface LivedRoom {
    readonly floor: Pick<PackRoomFloor, 'nearest' | 'path' | 'isOpen'>;
    readonly width: number;
    readonly depth: number;
    readonly raised: Map<string, number>;
    readonly seated: Map<string, FloorPoint>;
    /** What can be used in it, and the middles of the ways between its rooms. */
    things(): readonly HomeThing[];
    doorways(): readonly FloorPoint[];
}

/** Someone who is no resident: the player, and whoever visits. */
export interface OtherBody extends FloorPoint {
    /** The piece they use, or are on their way to. */
    readonly seat: string | null;
}

type Range = readonly [number, number];
type Plan = 'turn' | 'stroll' | 'sit' | 'sleep' | 'open';

/** The numbers of their day: `BALANCE.homeResidents`. */
export type ResidentsTuning = Readonly<Record<'firstSeconds' | 'idleSeconds' | 'sitSeconds' | 'sleepSeconds' | 'openSeconds' | 'strollMeters', Range>>
    & Readonly<Record<'seatedAtFirst' | 'walkMetersPerSecond' | 'walkersMost' | 'apartMeters' | 'nearestOf', number>>
    & { readonly weights: Readonly<Record<Plan, number>> };

export interface ResidentsHost {
    readonly tuning: ResidentsTuning;
    /** Reduced motion: they stay where they are, and only look another way now and then. */
    readonly calm: boolean;
    /** The body's name in the room's `raised` and `seated`. */
    readonly idOf: (index: number) => string;
    /** Where on a seat there is room; null when it is full. */
    readonly spotOn: (thing: HomeThing) => SeatSpot | null;
    /** Keeps their place and their way of looking: Sudowoodo behind the counter. */
    readonly stays?: (index: number) => boolean;
    /** They stand in a finished bedroom, and sleep. */
    readonly dozes?: (at: FloorPoint) => boolean;
    readonly random?: () => number;
}

export interface Resident extends FloorPoint {
    readonly dir: Direction8;
    readonly moving: boolean;
    readonly lying: boolean;
    /** The piece they sit or lie on. */
    readonly seat: string | null;
    readonly idle: boolean;
}

interface Life {
    x: number;
    z: number;
    dir: Direction8;
    moving: boolean;
    lying: boolean;
    seat: string | null;
    idle: boolean;
    /** Seconds until what they do now is over. */
    left: number;
    way: FloorPoint[];
    /** Where the walk ends, clear of doorways and of everyone else's. */
    goal: FloorPoint | null;
    /** What they walk to, or use. */
    thing: HomeThing | null;
    /** How long someone has stood in their way, seconds. */
    held: number;
    /** Where they stood before they sat down. */
    stood: FloorPoint | null;
    open: boolean;
    /** Someone talks to them: they stand and look at them until it is over. */
    heeds: boolean;
}

const DAYTIME: readonly Plan[] = ['turn', 'stroll', 'sit', 'sleep', 'open'];
/** Nearer than this to someone they stop, meters; and this much nearer they are stood on, and make room. */
const NEAR = 0.7;
const ON = 0.4;
/** How long they wait for someone in their way before they go elsewhere, seconds. */
const PATIENCE = 1.5;
/** A door swings shut in this, seconds: they stay before it as long. */
const SHUTS = 0.6;
/** How far off a doorway's middle they stand, and what is narrow, meters. */
const DOORWAY = 0.9;
const NARROW = 0.7;
const TRIES = 24;
/** Seconds they stand on after a talk. */
const AFTER_TALK = 1;

const far = (a: FloorPoint, b: FloorPoint): number => Math.hypot(a.x - b.x, a.z - b.z);

export class RoomResidents {
    private lives: Life[] = [];
    private room: LivedRoom | null = null;

    constructor(private readonly host: ResidentsHost) {}

    get bodies(): readonly Resident[] {
        return this.lives;
    }

    /** They stand at these places from now on. */
    place(spots: readonly FloorPoint[], room: LivedRoom | null = null): void {
        this.rest();
        this.room = room;
        this.lives = spots.map(({ x, z }) => ({
            x, z, dir: 'down', moving: false, lying: false, seat: null, idle: true, left: this.within(this.host.tuning.firstSeconds), way: [], goal: null, thing: null, held: 0, stood: null, open: false, heeds: false,
        }));
    }

    /** Some are found in a chair or in bed by whoever comes in. */
    settleIn(others: readonly OtherBody[]): void {
        for (const [i, life] of this.lives.entries()) {
            if (this.random() >= this.host.tuning.seatedAtFirst) continue;
            const thing = this.pick(this.free(others).filter(({ seat }) => seat));
            if (thing) this.sit(i, life, thing);
        }
    }

    /** Everyone stands still, clear of the ways through, and nothing is left open. */
    rest(): void {
        for (const [i, life] of this.lives.entries()) {
            if (life.moving && life.goal && this.room && (!this.offDoorways(life) || this.fills(life))) Object.assign(life, { x: life.goal.x, z: life.goal.z });
            this.stand(i, life);
        }
    }

    /** The room was built anew: they are where `to` has them, in it. */
    move(room: LivedRoom, to: (at: FloorPoint) => FloorPoint): void {
        this.rest();
        this.room = room;
        for (const life of this.lives) Object.assign(life, to(life));
    }

    /** Whoever is on a piece gets up from it. */
    giveUp(id: string): boolean {
        let gave = false;
        for (const [i, life] of this.lives.entries()) {
            if (life.seat !== id) continue;
            this.stand(i, life);
            gave = true;
        }
        return gave;
    }

    /** They stop and look at whoever talks to them, until `letGo`. */
    heed(index: number, at: FloorPoint): void {
        const life = this.lives[index];
        if (!life) return;
        this.stand(index, life);
        life.heeds = true;
        this.face(life, at.x - life.x, at.z - life.z);
    }

    /** The talk is over: soon they are about their day again. */
    letGo(index: number): void {
        const life = this.lives[index];
        if (!life?.heeds) return;
        life.heeds = false;
        life.left = AFTER_TALK;
    }

    step(dt: number, others: readonly OtherBody[]): void {
        if (!this.room) return;
        // Looking for a way costs the most: one of them a frame.
        let planned = false;
        for (const [i, life] of this.lives.entries()) {
            if (life.heeds || this.host.stays?.(i)) continue;
            // Someone else has come to the same piece: it is theirs, but for a sofa with room for both.
            if (life.thing && others.some(other => other.seat === life.thing!.id && (life.seat === null || far(other, life) < ON))) this.stand(i, life);
            if (life.moving) {
                this.walk(i, life, dt, others);
                continue;
            }
            if (life.idle && life.left > 0.3 && !this.host.calm && others.some(other => !other.seat && far(other, life) < ON)) life.left = 0.3;
            if ((life.left -= dt) > 0) continue;
            if (life.open) this.shut(life);
            else if (!life.idle) this.stand(i, life);
            else if (!planned) {
                planned = true;
                this.plan(life, others);
            }
        }
    }

    private plan(life: Life, others: readonly OtherBody[]): void {
        const { tuning, calm } = this.host;
        life.left = this.within(this.host.dozes?.(life) ? tuning.sleepSeconds : tuning.idleSeconds);
        const crowded = others.some(other => !other.seat && far(other, life) < ON);
        const busy = this.lives.filter(({ moving }) => moving).length >= tuning.walkersMost;
        const what = calm || (busy && !crowded) ? 'turn' : crowded ? 'stroll' : this.weighted();
        if (what === 'turn') {
            // Someone asleep on their feet stays as they are.
            if (!this.host.dozes?.(life)) this.face(life, this.random() - 0.5, this.random() - 0.3);
            return;
        }
        if (what === 'stroll') {
            this.stroll(life, others);
            return;
        }
        const wanted = what === 'open' ? null : what === 'sleep' ? 'lie' : 'sit';
        const near = this.free(others).filter(thing => thing.seat === wanted).sort((a, b) => far(a.from, life) - far(b.from, life));
        // Nothing of the kind here: a walk, then.
        const thing = this.pick(near.slice(0, tuning.nearestOf));
        if (!thing || !this.setOff(life, thing.from, others, thing)) this.stroll(life, others);
    }

    private stroll(life: Life, others: readonly OtherBody[]): void {
        const { room, host: { tuning } } = this;
        const [least, most] = tuning.strollMeters;
        for (let i = 0; i < TRIES; i++) {
            const angle = this.random() * Math.PI * 2;
            // In a home full of furniture there may only be gaps: then nearer by, and in one of those.
            const roomy = i < TRIES / 2;
            const by = roomy ? this.within([least, most]) : this.within([least / 2, least]);
            const to = { x: life.x + Math.cos(angle) * by, z: life.z + Math.sin(angle) * by };
            if (!room!.floor.isOpen(to.x, to.z) || !this.offDoorways(to) || (roomy && this.fills(to))) continue;
            if (this.setOff(life, to, others)) return;
        }
    }

    private setOff(life: Life, to: FloorPoint, others: readonly OtherBody[], thing: HomeThing | null = null): boolean {
        const { apartMeters } = this.host.tuning;
        const taken = [...others.filter(({ seat }) => !seat), ...this.lives.filter(each => each !== life && !each.seat).map(each => each.goal ?? each)];
        if (taken.some(each => far(each, to) < apartMeters)) return false;
        const { way, cut } = this.room!.floor.path(life, to);
        // On a part of the floor there is no way to, they would have to go through something.
        if (cut || (!way.length && far(life, to) > 0.3)) return false;
        Object.assign(life, { way, goal: way.at(-1) ?? { x: life.x, z: life.z }, thing, idle: false, moving: true, held: 0 });
        return true;
    }

    private walk(i: number, life: Life, dt: number, others: readonly OtherBody[]): void {
        let step = this.host.tuning.walkMetersPerSecond * dt;
        const [ahead] = life.way;
        const blocked = ahead && others.some(other => !other.seat && far(other, life) < NEAR && (other.x - life.x) * (ahead.x - life.x) + (other.z - life.z) * (ahead.z - life.z) > 0);
        if (blocked) {
            if ((life.held += dt) < PATIENCE) return;
            // Not left standing in a doorway: somewhere else, or on past them.
            life.held = 0;
            const { goal } = life;
            this.stroll(life, others);
            if (life.goal !== goal) return;
        } else life.held = 0;
        while (step > 0 && life.way.length) {
            const [next] = life.way;
            const gap = far(next, life);
            if (gap > 1e-6) this.face(life, next.x - life.x, next.z - life.z);
            const by = Math.min(1, step / Math.max(gap, 1e-6));
            life.x += (next.x - life.x) * by;
            life.z += (next.z - life.z) * by;
            step -= gap;
            if (by === 1) life.way.shift();
        }
        if (!life.way.length) this.arrive(i, life);
    }

    private arrive(i: number, life: Life): void {
        const { thing } = life;
        life.moving = false;
        life.goal = null;
        if (!thing) {
            this.stand(i, life);
            return;
        }
        if (thing.seat) {
            this.sit(i, life, thing);
            return;
        }
        this.face(life, thing.at.x - life.x, thing.at.z - life.z);
        thing.ajar?.(true);
        life.open = true;
        life.left = this.within(this.host.tuning.openSeconds);
    }

    private sit(i: number, life: Life, thing: HomeThing): void {
        const spot = this.host.spotOn(thing);
        if (!spot) {
            this.stand(i, life);
            return;
        }
        const { tuning } = this.host;
        const from = life.thing ? { x: life.x, z: life.z } : thing.from;
        Object.assign(life, { x: spot.x, z: spot.z, stood: from, thing, seat: thing.id, lying: thing.seat === 'lie', idle: false, moving: false });
        life.left = this.within(life.lying ? tuning.sleepSeconds : tuning.sitSeconds);
        const id = this.host.idOf(i);
        this.room?.raised.set(id, spot.y);
        // A stool has no back: whoever sits on it looks back at the room.
        if (spot.faceX || spot.faceZ) {
            this.room?.seated.set(id, { x: spot.faceX, z: spot.faceZ });
            this.face(life, spot.faceX, spot.faceZ);
        } else this.face(life, from.x - spot.x, from.z - spot.z);
    }

    /** Let go of the door, and wait until it is shut. */
    private shut(life: Life): void {
        life.thing?.ajar?.(false);
        life.open = false;
        life.left = SHUTS;
    }

    /** Up, with nothing in use, where they stood before. */
    private stand(i: number, life: Life): void {
        if (life.open) this.shut(life);
        if (life.seat !== null) {
            const id = this.host.idOf(i);
            this.room?.raised.delete(id);
            this.room?.seated.delete(id);
            Object.assign(life, life.stood);
        }
        Object.assign(life, { moving: false, lying: false, seat: null, idle: true, way: [], goal: null, thing: null, stood: null, held: 0, left: this.within(this.host.tuning.idleSeconds) });
    }

    /** What nobody uses or walks to. */
    private free(others: readonly OtherBody[]): HomeThing[] {
        const taken = new Set([...others.map(({ seat }) => seat), ...this.lives.map(({ thing }) => thing?.id)]);
        return this.room!.things().filter(({ id }) => !taken.has(id));
    }

    private offDoorways(at: FloorPoint): boolean {
        return this.room!.doorways().every(way => far(way, at) > DOORWAY);
    }

    /** Is it a gap that they would fill? */
    private fills({ x, z }: FloorPoint): boolean {
        const shut = (dx: number, dz: number): boolean => !this.room!.floor.isOpen(x + dx, z + dz);
        return (shut(NARROW, 0) && shut(-NARROW, 0)) || (shut(0, NARROW) && shut(0, -NARROW));
    }

    private face(life: Life, x: number, z: number): void {
        if (Math.hypot(x, z) > 1e-6) life.dir = eightWay(x, z);
    }

    private weighted(): Plan {
        const { weights } = this.host.tuning;
        let at = this.random() * DAYTIME.reduce((sum, plan) => sum + weights[plan], 0);
        return DAYTIME.find(plan => (at -= weights[plan]) < 0) ?? 'turn';
    }

    private pick<T>(of: readonly T[]): T | undefined {
        return of[Math.floor(this.random() * of.length)];
    }

    private within([least, most]: Range): number {
        return least + this.random() * (most - least);
    }

    private random(): number {
        return (this.host.random ?? Math.random)();
    }
}

/** The nearest of the eight ways, so a slight drift does not read as a diagonal. */
export function eightWay(dx: number, dz: number): Direction8 {
    const longest = Math.max(Math.abs(dx), Math.abs(dz));
    return deltaToDir(Math.abs(dx) > longest * 0.41 ? dx : 0, Math.abs(dz) > longest * 0.41 ? dz : 0);
}
