import { BALANCE } from '../../../../shared/config/balance.config';
import { chance, randInt } from '../../../../features/dungeon/lib/rng';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import { walkCustomer } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { LightingPhase } from '../../../../shared/lib/lighting/lighting-clock';

/**
 * The café while nobody is cooking (owner 2026-11-06: "the café should feel
 * alive"): Pokémon walk in on their own, sit down, order, eat, say something
 * or nothing, and walk out again. Pure ambience. Nothing here is scored,
 * saved or sent, and nothing reads or advances a service's state.
 *
 * It walks the SHIFT's room by the shift's rules, so an idle guest and a
 * customer in a service cannot look different:
 *
 * - the grid is the service's own (`compileKitchenGrid`): its tables, their
 *   seats and its customer `route` (path and door cells, a seat as the last
 *   step). A guest therefore never stands on furniture or on the chefs'
 *   floor, and never stops in the doorway: the door is a cell they pass
 *   through on the way in or out;
 * - every step is the machine's own `walkCustomer`, at the machine's tick
 *   rate and `customerSpeed`, in the machine's units (a cell is
 *   `BALANCE.restaurant.cellUnits`), so the layer draws a guest exactly as
 *   `CustomerLayer` draws a customer;
 * - the cast is drawn by `customerSpecies`, the machine's own pick.
 *
 * Unlike the machine this is not deterministic across clients and does not
 * try to be: two players in one café see two different crowds, which is fine
 * for set dressing nobody can touch. It IS deterministic for a given `rng`,
 * which is what the spec leans on.
 *
 * Sparse on purpose. How many may be in the room at once and how long the
 * gaps between arrivals are both follow the hub clock's phase
 * (`BALANCE.restaurant.ambience`): a few by day, one at night.
 */

const R = BALANCE.restaurant;
const A = R.ambience;
const U = R.cellUnits;
const HALF = U / 2;

/** What a guest is doing. Every member of a party shares it. */
export type CrowdBeat = 'entering' | 'order' | 'wait' | 'eat' | 'linger' | 'leaving';

/** What hangs over a guest's head: the dish they asked for, or a remark's i18n key. */
export type CrowdCue = { kind: 'order'; dish: string } | { kind: 'remark'; key: string };

export interface CrowdGuest {
    species: string;
    /** Body centre, machine units (`unitsToWorld` draws it). */
    x: number;
    y: number;
    /** Cells still to walk, next first: the machine's `CustomerMember.path`. */
    path: number[];
    /** Their seat cell. */
    seat: number;
    /** What they order (one of today's menu). */
    dish: string;
    /** Ticks before this guest sets off — a pair walks in one behind the other, not stacked. */
    delay: number;
    cue?: CrowdCue;
    /** Ticks the cue has left. */
    cueTicks: number;
}

export interface CrowdParty {
    id: number;
    /** Station index of their table. */
    table: number;
    beat: CrowdBeat;
    /** Ticks left in the beat (unused while walking). */
    timer: number;
    members: CrowdGuest[];
}

/** The room a crowd walks: the service's grid, a menu to order from and a cast to come in. */
export interface CrowdRoom {
    grid: Pick<KitchenGrid, 'w' | 'kinds' | 'stations' | 'tables' | 'door' | 'route'>;
    menu: readonly string[];
    cast: readonly string[];
}

export interface CrowdOptions {
    rng: () => number;
    /** The hub clock's phase now (`lightingPhaseAtTime`). */
    phase: () => LightingPhase;
    /** A seat somebody else is standing on (the lobby walker sits on nothing, but stands anywhere). */
    seatTaken?: (cell: number) => boolean;
    /** A table that is not free for some other reason (dirty plates between days). */
    tableBusy?: (station: number) => boolean;
    /** The first party id: looks are hashed off it, so a visit that starts elsewhere dresses a new crowd. */
    firstId?: number;
}

/** The i18n keys a seated guest may say, by beat: a few words or a glyph. */
export const CROWD_REMARKS: Readonly<Record<'wait' | 'eat' | 'linger', readonly string[]>> = {
    wait: [
        'story.restaurant.ambience.remark.smell',
        'story.restaurant.ambience.remark.hungry',
        'story.restaurant.ambience.remark.dots',
    ],
    eat: [
        'story.restaurant.ambience.remark.yum',
        'story.restaurant.ambience.remark.mmm',
        'story.restaurant.ambience.remark.tasty',
    ],
    linger: [
        'story.restaurant.ambience.remark.cozy',
        'story.restaurant.ambience.remark.again',
        'story.restaurant.ambience.remark.happy',
        'story.restaurant.ambience.remark.wow',
    ],
};

/** The tick rate the machine runs at: the crowd steps at it too. */
export const CROWD_TICK_HZ = R.tickHz;

const ticks = (seconds: number) => Math.max(1, Math.round(seconds * R.tickHz));

/** How many guests the room holds at once in `phase`. */
export function crowdCap(phase: LightingPhase): number {
    return A.maxGuests[phase] ?? 1;
}

/** The centre of cell `c`, machine units. */
export function cellCentreUnits(w: number, c: number): { x: number; y: number } {
    return { x: (c % w) * U + HALF, y: Math.floor(c / w) * U + HALF };
}

/** A pair's second member sets off this many ticks after the first. */
const PAIR_STAGGER_TICKS = ticks(0.6);

export class CafeCrowd {
    readonly parties: CrowdParty[] = [];
    private nextId: number;
    /** Ticks until the next party tries the door. */
    private arrivalIn: number;

    constructor(
        private readonly room: CrowdRoom,
        private readonly opts: CrowdOptions,
    ) {
        this.nextId = opts.firstId ?? 1;
        this.arrivalIn = this.span(A.firstArrivalSeconds);
    }

    /** Everybody in the room. */
    guests(): CrowdGuest[] {
        return this.parties.flatMap(party => party.members);
    }

    /**
     * Walking in on a café already part-way through its afternoon: up to
     * `prefillParties`, never past half the phase's cap, already sat down
     * part-way through their meal. Nobody materialises in the doorway.
     */
    prefill(): void {
        const budget = Math.floor(crowdCap(this.opts.phase()) / 2);
        for (let n = 0; n < A.prefillParties; n++) {
            const room = budget - this.guests().length;
            if (room <= 0) break;
            const size = room >= 2 && chance(R.pairChance, this.opts.rng) ? 2 : 1;
            const table = this.pickTable(size);
            if (table < 0) break;
            const party = this.seatParty(table, size, false);
            const beats = ['wait', 'eat', 'linger'] as const;
            this.beginBeat(party, beats[randInt(beats.length, this.opts.rng)]);
            // Somewhere inside that beat, not at its first tick.
            party.timer = Math.max(1, Math.round(party.timer * (0.3 + 0.7 * this.opts.rng())));
        }
    }

    /** One machine tick. */
    step(): void {
        this.arrive();
        for (const party of this.parties) this.stepParty(party);
        // Out of the door: forget them.
        for (let i = this.parties.length - 1; i >= 0; i--) {
            const party = this.parties[i];
            if (party.beat === 'leaving' && party.members.every(m => m.path.length === 0)) this.parties.splice(i, 1);
        }
    }

    // ─── arriving ───

    private arrive(): void {
        if (this.arrivalIn > 0) {
            this.arrivalIn -= 1;
            return;
        }
        const room = crowdCap(this.opts.phase()) - this.guests().length;
        const size = room >= 2 && chance(R.pairChance, this.opts.rng) ? 2 : 1;
        const table = room >= size && this.room.cast.length > 0 ? this.pickTable(size) : -1;
        if (table >= 0) {
            this.seatParty(table, size, true);
            this.arrivalIn = this.gap(1);
        } else {
            // Full, or no table: try again sooner than a whole gap, so the
            // next party follows somebody leaving rather than a set beat after.
            this.arrivalIn = this.gap(0.5);
        }
    }

    /** A free table for `size`, by one draw among them, or -1. */
    private pickTable(size: number): number {
        const { grid } = this.room;
        const free = grid.tables.filter(t => this.tableFree(t, size));
        return free.length === 0 ? -1 : free[randInt(free.length, this.opts.rng)];
    }

    private tableFree(t: number, size: number): boolean {
        const { grid } = this.room;
        const seats = grid.stations[t].seats;
        if (seats.length < size) return false;
        if (this.parties.some(party => party.table === t)) return false;
        if (this.opts.tableBusy?.(t)) return false;
        if (seats.slice(0, size).some(seat => this.opts.seatTaken?.(seat))) return false;
        // Every seat has to be reachable from the door by the customers' way.
        return seats.slice(0, size).every(seat => grid.route(grid.door, seat) !== null);
    }

    /** A party at `table`: walking in from the door, or (`walkIn` false) already in their seats. */
    private seatParty(table: number, size: number, walkIn: boolean): CrowdParty {
        const { grid, menu, cast } = this.room;
        const seats = grid.stations[table].seats;
        const door = cellCentreUnits(grid.w, grid.door);
        const members: CrowdGuest[] = [];
        for (let i = 0; i < size; i++) {
            const seat = seats[i];
            const at = walkIn ? door : cellCentreUnits(grid.w, seat);
            members.push({
                species: cast[randInt(cast.length, this.opts.rng)],
                x: at.x,
                y: at.y,
                path: walkIn ? [...(grid.route(grid.door, seat) ?? [])] : [],
                seat,
                dish: menu.length > 0 ? menu[randInt(menu.length, this.opts.rng)] : '',
                delay: walkIn ? i * PAIR_STAGGER_TICKS : 0,
                cueTicks: 0,
            });
        }
        const party: CrowdParty = { id: this.nextId++, table, beat: 'entering', timer: 0, members };
        this.parties.push(party);
        return party;
    }

    // ─── a party's beats ───

    private stepParty(party: CrowdParty): void {
        for (const member of party.members) {
            if (member.delay > 0) {
                member.delay -= 1;
                continue;
            }
            walkCustomer(this.room.grid, member);
            if (member.cueTicks > 0 && --member.cueTicks === 0) member.cue = undefined;
        }
        switch (party.beat) {
            case 'entering':
                if (party.members.every(m => m.path.length === 0 && m.delay === 0)) this.beginBeat(party, 'order');
                return;
            case 'leaving':
                return;
            default:
                break;
        }
        this.remark(party);
        party.timer -= 1;
        if (party.timer > 0) return;
        switch (party.beat) {
            case 'order':
                return this.beginBeat(party, 'wait');
            case 'wait':
                return this.beginBeat(party, 'eat');
            case 'eat':
                return this.beginBeat(party, 'linger');
            case 'linger':
                return this.leave(party);
        }
    }

    private beginBeat(party: CrowdParty, beat: Exclude<CrowdBeat, 'entering' | 'leaving'>): void {
        party.beat = beat;
        const seconds = { order: A.orderSeconds, wait: A.waitSeconds, eat: A.eatSeconds, linger: A.lingerSeconds }[beat];
        party.timer = this.span(seconds);
        for (const member of party.members) {
            member.cue = beat === 'order' && member.dish ? { kind: 'order', dish: member.dish } : undefined;
            member.cueTicks = beat === 'order' ? party.timer : 0;
        }
    }

    /** Now and then, a seated guest with nothing over their head says something. */
    private remark(party: CrowdParty): void {
        if (party.beat !== 'wait' && party.beat !== 'eat' && party.beat !== 'linger') return;
        const pool = CROWD_REMARKS[party.beat];
        const p = A.remarkPerSecond / R.tickHz;
        for (const member of party.members) {
            if (member.cue || !chance(p, this.opts.rng)) continue;
            member.cue = { kind: 'remark', key: pool[randInt(pool.length, this.opts.rng)] };
            member.cueTicks = ticks(A.remarkSeconds);
        }
    }

    private leave(party: CrowdParty): void {
        const { grid } = this.room;
        party.beat = 'leaving';
        party.members.forEach((member, i) => {
            member.cue = undefined;
            member.cueTicks = 0;
            member.path = [...(grid.route(member.seat, grid.door) ?? [])];
            member.delay = i * PAIR_STAGGER_TICKS;
        });
    }

    // ─── time ───

    private span([lo, hi]: readonly number[]): number {
        return ticks(lo + (hi - lo) * this.opts.rng());
    }

    private gap(scale: number): number {
        const mult = A.arrivalGapMult[this.opts.phase()] ?? 1;
        return Math.max(1, Math.round(this.span(A.arrivalGapSeconds) * mult * scale));
    }
}
