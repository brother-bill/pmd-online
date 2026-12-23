import { hashString, mulberry32, parseDayKey } from '@singularity/pmd-contracts';

import { BALANCE } from '../../../../shared/config/balance.config';
import type { CatalogPiece } from './pack-room-decor';
import { wareId } from './pack-room-wares';
import { departmentOf } from './wares-departments';

/**
 * What of the furniture packs is for sale on a game day (owner ask
 * 2026-12-21): some of every department, and one whole furnished room.
 *
 * As the Wares' own daily stock (`pmd-contracts/wares.ts`): rolled from the
 * day key alone, so every player and the server have the same list with
 * nothing stored. Each department is shuffled once a cycle and handed out a
 * day's share at a time, so a cycle offers everything it sells.
 *
 * `waresToday` takes plain rows and its rules, so a server with the same
 * list of wares can run it as it is.
 */

/** A ware, as far as the day's roll goes. */
export interface WareRow {
    readonly id: string;
    readonly department: string;
    /** The furnished room it is of the set of. */
    readonly room: number;
}

export interface WaresTodayRules {
    /** Everything has been offered once in this many days. */
    readonly cycleDays: number;
    /** No department has fewer than this on a day, unless it sells fewer. */
    readonly minPerDepartment: number;
}

export interface WaresToday {
    readonly dayKey: string;
    /** The room whose whole set is for sale, or null with none to choose from. */
    readonly featured: number | null;
    /** Every ware for sale, the featured room's too, in id order. */
    readonly ids: readonly string[];
}

const MS_PER_DAY = 86_400_000;

/** By code unit, never by locale: two machines must agree on the order. */
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The catalog as the roll reads it: one row a ware. */
export function wareRows(catalog: readonly Pick<CatalogPiece, 'file' | 'picture' | 'kind' | 'repeat'>[]): WareRow[] {
    return catalog.filter(({ repeat }) => !repeat).map(piece => ({ id: wareId(piece), department: departmentOf(piece.kind), room: piece.file }));
}

/** One day's share of a pool that is shuffled anew each cycle; the last day of one wraps onto its first. */
function share<T>(pool: readonly T[], count: number, day: number, seed: string): T[] {
    const days = Math.ceil(pool.length / count);
    const random = mulberry32(hashString(`${seed}:${Math.floor(day / days)}`));
    const order = [...pool];
    for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    const start = (day % days) * count;
    return Array.from({ length: Math.min(count, order.length) }, (_, i) => order[(start + i) % order.length]);
}

/** The rows in the one order every machine has them in, by department, each ware once. */
class Shelves {
    readonly departments: ReadonlyMap<string, readonly string[]>;
    readonly rooms: readonly number[];

    constructor(readonly rows: readonly WareRow[], private readonly rules: WaresTodayRules) {
        const departments = new Map<string, Set<string>>();
        for (const { id, department } of rows) departments.set(department, (departments.get(department) ?? new Set()).add(id));
        this.departments = new Map([...departments].sort(([a], [b]) => byText(a, b)).map(([name, ids]) => [name, [...ids].sort(byText)]));
        this.rooms = [...new Set(rows.map(({ room }) => room))].sort((a, b) => a - b);
    }

    of(department: string, day: number): string[] {
        const ids = this.departments.get(department) ?? [];
        if (!ids.length) return [];
        const count = Math.max(1, this.rules.minPerDepartment, Math.ceil(ids.length / this.rules.cycleDays));
        return share(ids, count, day, `wares-furniture:${department}`);
    }

    featured(day: number): number | null {
        return this.rooms.length ? share(this.rooms, 1, day, 'wares-furniture-room')[0] : null;
    }
}

function dayOf(dayKey: string): number | null {
    const date = parseDayKey(dayKey);
    return date && Math.floor(date.getTime() / MS_PER_DAY);
}

/** What is for sale on a game day, whatever order the rows come in; null for a key that is no day. */
export function waresToday(rows: readonly WareRow[], dayKey: string, rules: WaresTodayRules = BALANCE.waresFurniture): WaresToday | null {
    const day = dayOf(dayKey);
    if (day === null) return null;
    const shelves = new Shelves(rows, rules);
    const featured = shelves.featured(day);
    const ids = new Set([...shelves.departments.keys()].flatMap(department => shelves.of(department, day)));
    for (const { id, room } of rows) if (room === featured) ids.add(id);
    return { dayKey, featured, ids: [...ids].sort(byText) };
}

/** In how many days a ware is for sale next, 0 for today; null for one nobody sells. */
export function daysUntilOffered(rows: readonly WareRow[], id: string, dayKey: string, rules: WaresTodayRules = BALANCE.waresFurniture): number | null {
    const day = dayOf(dayKey);
    const row = rows.find(each => each.id === id);
    if (day === null || !row) return null;
    const shelves = new Shelves(rows, rules);
    // The end of the next cycle at the latest.
    for (let wait = 0; wait < rules.cycleDays * 2; wait++) {
        if (shelves.featured(day + wait) === row.room || shelves.of(row.department, day + wait).includes(id)) return wait;
    }
    return null;
}
