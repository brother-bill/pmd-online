import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../balance.config';
import { DAY_MODIFIER_KINDS, DAYS, RUN_DAYS, dayDefFor, dayOrder } from './days.config';

/**
 * The ten days (doc 45 §14): one new mechanic a day and all of them on the
 * last, arrivals rising mildly beside them, every row keyed in all three
 * languages — and Remix as a seeded permutation of days 2–9.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const I18N = join(nodeProcess?.cwd() ?? '', 'public/i18n');

describe('days.config — the ten days (doc 45 §14)', () => {
    it('is ten days, in order, as long as the run', () => {
        expect(DAYS.map(d => d.day)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        expect(RUN_DAYS).toBe(BALANCE.restaurant.run.days);
    });

    it('opens on a plain day, adds exactly one mechanic a day, and brings them all back on day 10', () => {
        expect(DAYS[0].mods).toEqual([]);
        const added = DAYS.slice(1, 9).map(d => {
            expect(d.mods, `day ${d.day}`).toHaveLength(1);
            return d.mods[0].kind;
        });
        // Every kind appears once in days 2–9, and each is implemented (the finale has them all).
        expect([...added].sort()).toEqual([...DAY_MODIFIER_KINDS].sort());
        expect(DAYS[9].mods.map(m => m.kind).sort()).toEqual([...DAY_MODIFIER_KINDS].sort());
        expect(DAYS[9].serviceSeconds).toBe(270);
        expect(DAYS[9].serviceSeconds!).toBeLessThanOrEqual(BALANCE.restaurant.serviceSecondsMax);
    });

    it('raises arrivals mildly and never on their own: 1.00 → 1.27', () => {
        const scales = DAYS.map(d => d.arrivalScale);
        expect(scales[0]).toBe(1);
        expect(scales[9]).toBe(1.27);
        for (let i = 1; i < scales.length; i++) expect(scales[i]).toBeGreaterThan(scales[i - 1]);
    });

    it('suggests only upgrades the till sells', () => {
        const ids = Object.keys(BALANCE.restaurant.upgrades);
        for (const day of DAYS) for (const id of day.answers ?? []) expect(ids, `day ${day.day}`).toContain(id);
    });

    it('keys every day\'s title and rule in en, es and ja', () => {
        for (const lang of ['en', 'es', 'ja']) {
            const pack = JSON.parse(readFileSync(join(I18N, `${lang}.json`), 'utf8'));
            for (const day of DAYS) {
                const row = pack.story?.restaurant?.day?.[String(day.day)];
                expect(day.titleKey).toBe(`story.restaurant.day.${day.day}.title`);
                expect(typeof row?.title, `${lang} day ${day.day} title`).toBe('string');
                expect(typeof row?.rule, `${lang} day ${day.day} rule`).toBe('string');
            }
        }
    });
});

describe('days.config — Remix (§14)', () => {
    it('plays the table in order unless remixed', () => {
        expect(dayOrder(123, false)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        expect(dayDefFor(4).titleKey).toBe('story.restaurant.day.4.title');
    });

    it('shuffles days 2–9 by the run seed — the floor and the finale stay put', () => {
        const seen = new Set<string>();
        for (let seed = 0; seed < 40; seed++) {
            const order = dayOrder(seed, true);
            expect(order[0]).toBe(1);
            expect(order[9]).toBe(10);
            expect([...order].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
            expect(dayOrder(seed, true)).toEqual(order);
            seen.add(order.join(','));
        }
        expect(seen.size).toBeGreaterThan(30);
    });

    it('keeps the crowd of the POSITION: a remixed day 3 plays another row\'s rule at day 3\'s arrivals', () => {
        const seed = [...Array(40).keys()].find(s => dayOrder(s, true)[2] !== 3)!;
        const def = dayDefFor(3, seed, true);
        expect(def.day).toBe(dayOrder(seed, true)[2]);
        expect(def.arrivalScale).toBe(DAYS[2].arrivalScale);
        expect(def.mods).toEqual(DAYS[def.day - 1].mods);
    });
});
