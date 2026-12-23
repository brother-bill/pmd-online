import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { daysUntilOffered, wareRows, waresToday, type WareRow } from './wares-today';

const RULES = BALANCE.waresFurniture;
const SIZES = { seats: 700, lights: 180, pets: 40, work: 2 } as const;
const ROWS: readonly WareRow[] = Object.entries(SIZES).flatMap(([department, count]) =>
    Array.from({ length: count }, (_, i) => ({ id: `${i % 60}/${department}_${i}`, department, room: i % 60 })));
const DEPARTMENT = new Map(ROWS.map(({ id, department }) => [id, department]));
const dayKey = (n: number): string => new Date(Date.UTC(2026, 11, 21 + n)).toISOString().slice(0, 10);
const on = (n: number, rows = ROWS): readonly string[] => waresToday(rows, dayKey(n))!.ids;

describe('what of the furniture is for sale today', () => {
    it('is the same for everyone, whatever order the list is in', () => {
        expect(on(0, [...ROWS].reverse())).toEqual(on(0));
        expect(waresToday([...ROWS, ...ROWS], dayKey(0))).toEqual(waresToday(ROWS, dayKey(0)));
        expect(on(0)).not.toEqual(on(1));
    });

    it('has some of every department each day, and only a small part of it all', () => {
        for (let n = 0; n < 40; n++) {
            const ids = on(n);
            for (const [department, count] of Object.entries(SIZES)) {
                expect(ids.filter(id => DEPARTMENT.get(id) === department).length, `${department} ${n}`).toBeGreaterThanOrEqual(Math.min(count, RULES.minPerDepartment));
            }
            expect(ids.length).toBeLessThan(ROWS.length / 10);
            expect(new Set(ids).size).toBe(ids.length);
        }
    });

    it('sells the whole set of the featured room, another one each day', () => {
        const rooms = Array.from({ length: 5 }, (_, n) => {
            const { featured, ids } = waresToday(ROWS, dayKey(n))!;
            expect(ROWS.filter(({ room }) => room === featured).every(({ id }) => ids.includes(id))).toBe(true);
            return featured;
        });
        expect(new Set(rooms).size).toBeGreaterThan(3);
    });

    it('has offered everything within two cycles, from any day', () => {
        for (const from of [0, 17]) {
            const seen = new Set(Array.from({ length: RULES.cycleDays * 2 - 1 }, (_, n) => on(from + n)).flat());
            expect(seen.size).toBe(ROWS.length);
        }
    });

    it('says when a ware is back', () => {
        const today = on(0);
        expect(daysUntilOffered(ROWS, today[0], dayKey(0))).toBe(0);
        for (const { id } of ROWS.filter(row => !today.includes(row.id)).slice(0, 12)) {
            const wait = daysUntilOffered(ROWS, id, dayKey(0))!;
            expect(on(wait)).toContain(id);
            expect(on(wait - 1)).not.toContain(id);
        }
        expect(daysUntilOffered(ROWS, 'nobody sells this', dayKey(0))).toBeNull();
    });

    it('sells nothing on a day that is none, or from an empty shop', () => {
        expect(waresToday(ROWS, 'tomorrow')).toBeNull();
        expect(waresToday([], dayKey(0))).toEqual({ dayKey: dayKey(0), featured: null, ids: [] });
    });

    it('reads one ware for every look in the catalog', () => {
        expect(wareRows([
            { file: 1, picture: 'R1_Sofa_1', kind: 'sofa', repeat: false },
            { file: 1, picture: 'R1_Sofa_1', kind: 'sofa', repeat: true },
        ])).toEqual([{ id: '1/R1_Sofa_1', department: 'seats', room: 1 }]);
    });
});
