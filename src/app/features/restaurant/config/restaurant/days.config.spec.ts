import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDish, isTimedDish } from '../../../../shared/config/cafe/recipes.config';
import { BLUEPRINTS } from './blueprints';
import { DAY_MODIFIER_KINDS, DAYS, RUN_DAYS, dayCookMenu, dayDefFor, dayDishes, dayOrder } from './days.config';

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
        expect(DAYS[9].serviceSeconds).toBe(240);
        expect(DAYS[9].serviceSeconds!).toBeLessThanOrEqual(BALANCE.restaurant.serviceSecondsMax);
    });

    it('climbs from a gentle day 1 to 1.27 on day 10, every day busier than the last', () => {
        const scales = DAYS.map(d => d.arrivalScale);
        expect(scales[0]).toBeLessThanOrEqual(0.7);
        expect(scales[9]).toBe(1.27);
        for (let i = 1; i < scales.length; i++) expect(scales[i]).toBeGreaterThan(scales[i - 1]);
    });

    it('takes the early days\' grace off as the mechanics come in: patience, orders, length', () => {
        const patience = DAYS.map(d => d.patienceMult ?? 1);
        for (let i = 1; i < patience.length; i++) expect(patience[i], `day ${i + 1}`).toBeLessThanOrEqual(patience[i - 1]);
        expect(patience.slice(4).every(p => p === 1)).toBe(true);
        const capped = DAYS.map(d => d.orders?.dishes ?? Infinity);
        for (let i = 1; i < capped.length; i++) expect(capped[i]).toBeGreaterThanOrEqual(capped[i - 1]);
        // Nothing past the blueprint's own three and a half minutes until the finale.
        for (const d of DAYS.slice(0, 9)) expect(d.serviceSeconds ?? 210, `day ${d.day}`).toBeLessThanOrEqual(210);
    });

    it('plays each day 30 s shorter than before the owner\'s 2026-11-26 report, on every layout', () => {
        // Day → seconds, before: 210, 210, 240 × 7 (the blueprints'), 270.
        const before = [210, 210, 240, 240, 240, 240, 240, 240, 240, 270];
        for (const blueprint of BLUEPRINTS) {
            expect(blueprint.service.seconds, blueprint.id).toBe(210);
            const seconds = DAYS.map(d => d.serviceSeconds ?? blueprint.service.seconds);
            expect(seconds, blueprint.id).toEqual([180, 180, 210, 210, 210, 210, 210, 210, 210, 240]);
            seconds.forEach((s, i) => expect(before[i] - s, `day ${i + 1}`).toBe(30));
        }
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

/**
 * Day 1 is a gentle, winnable first shift for one new chef (owner report
 * 2026-11-06: "way too difficult, especially on day one"). These are its
 * limits as numbers; `kitchen-day-one.spec.ts` plays it with the solo crew
 * bot on every layout.
 */
describe('days.config — day 1, a first shift (owner 2026-11-06)', () => {
    const one = DAYS[0];

    it('brings no modifier', () => {
        expect(one.mods).toEqual([]);
        expect(one.answers ?? []).toEqual([]);
    });

    it('orders steak and nothing else, whatever the menu (owner 2026-11-06: "a steak is easy")', () => {
        expect(one.dishes).toEqual(['steak']);
        expect(isTimedDish(getDish('steak'))).toBe(true);
        for (const blueprint of BLUEPRINTS) {
            expect(dayDishes(one, blueprint.defaultMenu), blueprint.id).toEqual(['steak']);
            expect(dayCookMenu(one, blueprint.defaultMenu), blueprint.id).toEqual(['steak']);
        }
    });

    it('is short, slow and patient', () => {
        expect(one.serviceSeconds).toBeLessThanOrEqual(BALANCE.restaurant.serviceSeconds);
        expect(one.arrivalScale).toBeLessThanOrEqual(0.7);
        expect(one.patienceMult).toBeGreaterThanOrEqual(1.5);
    });

    it('keeps its limits when a Remix shuffles the days after it', () => {
        for (let seed = 0; seed < 20; seed++) expect(dayDefFor(1, seed, true)).toEqual(dayDefFor(1));
    });
});

describe('the timed dishes lead the ramp (owner 2026-11-06)', () => {
    it('day 1 steak; day 2 adds hotcakes; days 3–4 add the menu\'s simplest beside them; the menu alone from day 5', () => {
        const menu = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
        expect(dayDishes(DAYS[0], menu)).toEqual(['steak']);
        expect(dayDishes(DAYS[1], menu)).toEqual(['steak', 'hotcakes']);
        expect(dayDishes(DAYS[2], menu)).toEqual(['steak', 'hotcakes', 'apple_slices']);
        expect(dayDishes(DAYS[3], menu)).toEqual(['steak', 'hotcakes', 'apple_slices', 'sitrus_sizzle']);
        for (const def of DAYS.slice(4)) {
            expect(def.dishes, `day ${def.day}`).toBeUndefined();
            expect(dayCookMenu(def, menu), `day ${def.day}`).toBeNull();
        }
    });

    it('lists only timed dishes as a day\'s own, and multi-step dishes never before day 3', () => {
        for (const def of DAYS) for (const id of def.dishes ?? []) expect(isTimedDish(getDish(id)), `day ${def.day} ${id}`).toBe(true);
        for (const def of DAYS.slice(0, 2)) expect(def.orders?.dishes, `day ${def.day}`).toBe(0);
    });

    it('does not order a timed dish twice when the menu carries it too', () => {
        expect(dayDishes(DAYS[1], ['steak', 'apple_slices'])).toEqual(['steak', 'hotcakes']);
        expect(dayDishes(DAYS[2], ['steak', 'apple_slices'])).toEqual(['steak', 'hotcakes', 'apple_slices']);
    });

    it('keeps a day\'s own dishes with its POSITION through a Remix', () => {
        for (let seed = 0; seed < 20; seed++) {
            for (let n = 1; n <= 4; n++) expect(dayDefFor(n, seed, true).dishes, `seed ${seed} day ${n}`).toEqual(DAYS[n - 1].dishes);
        }
    });
});

describe('dayDishes — what an early day orders', () => {
    const cap = { orders: { dishes: 2, maxTier: 0 } };

    it('picks the simplest dishes, in menu order', () => {
        // Apple Slices (2 steps) and Sitrus Sizzle (3) beat Oran Stew (5).
        expect(dayDishes(cap, ['oran_stew', 'sitrus_sizzle', 'apple_slices'])).toEqual(['sitrus_sizzle', 'apple_slices']);
        expect(dayDishes(cap, ['oran_stew', 'dream_juice', 'apple_slices'])).toEqual(['dream_juice', 'apple_slices']);
    });

    it('keeps to the tier, and falls back to the simplest when no dish is that low', () => {
        expect(dayDishes(cap, ['gummi_salad', 'oran_stew'])).toEqual(['oran_stew']);
        expect(dayDishes(cap, ['cheri_chili', 'gummi_salad', 'wonder_parfait'])).toHaveLength(2);
    });

    it('is the whole menu on a day without a cap', () => {
        expect(dayDishes({}, ['oran_stew', 'gummi_salad'])).toEqual(['oran_stew', 'gummi_salad']);
    });

    it('takes the day\'s cap from its POSITION, so a remixed day 2 is still a gentle crowd', () => {
        const seed = [...Array(40).keys()].find(s => dayOrder(s, true)[1] !== 2)!;
        expect(dayDefFor(2, seed, true).orders).toEqual(DAYS[1].orders);
        expect(dayDefFor(2, seed, true).patienceMult).toBe(DAYS[1].patienceMult);
    });
});
