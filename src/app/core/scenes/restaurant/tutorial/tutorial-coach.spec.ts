import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { gridOf, initKitchen } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { COACH_STEPS, TutorialCoach, coachKey, coachStep } from './tutorial-coach';
import { tutorialSetup } from './tutorial-shift';

/**
 * Spinda's coach (R20). The playtest: "the instructions card on the tutorial
 * day did not go away" — it was a HUD banner drawn for the whole shift. Now
 * the card is one step read off the machine, closed by the state moving on
 * or by A / E / a tap, and never shown twice; and the shift walks the
 * pan once (`pan` → `frying` → `panDone`).
 *
 * On the Diner: board (13,1), pan (8,1), crates along row 1, rack by the sink.
 */

const W = 24;
const at = (x: number, y: number) => y * W + x;
const R = BALANCE.restaurant;

function shift(): KitchenState {
    const s = initKitchen({
        ...tutorialSetup({ peer: 'me', species: '0025' }, 7, []),
        countdownSeconds: 0,
    });
    s.schedule = [];
    return s;
}

function ing(s: KitchenState, itemId: string, chopped = false): number {
    const id = s.nextId++;
    s.items[id] = { id, kind: 'ing', itemId, via: chopped ? ['chop'] : [], progress: 0 };
    return id;
}

function holdOn(s: KitchenState, x: number, y: number, id: number): void {
    s.cells[gridOf(s).stationAt[at(x, y)]].holds = [id];
}

function pan(s: KitchenState) {
    return s.items[s.cells[gridOf(s).stationAt[at(8, 1)]].holds[0]];
}

function order(s: KitchenState, dish: string): void {
    s.orders.push({ id: s.nextId++, group: 0, table: gridOf(s).tables[0], dish, placed: 0, served: false, pay: 0, tip: 0 });
}

describe('the coach reads the next step off the kitchen', () => {
    it('says nothing before the lights come up', () => {
        const s = initKitchen(tutorialSetup({ peer: 'me', species: '0025' }, 7, []));
        expect(s.phase).toBe('countdown');
        expect(coachStep(s, gridOf(s), 0)).toBeNull();
    });

    it('order → crate → board → chop, for the board dish', () => {
        const s = shift();
        const grid = gridOf(s);
        expect(coachStep(s, grid, 0)).toBe('order');
        order(s, 'apple_slices');
        expect(coachStep(s, grid, 0)).toBe('crate');
        const apple = ing(s, 'apple_red');
        s.chefs[0].held = apple;
        expect(coachStep(s, grid, 0)).toBe('board');
        s.chefs[0].held = -1;
        holdOn(s, 13, 1, apple);
        expect(coachStep(s, grid, 0)).toBe('chop');
        s.items[apple].via = ['chop'];
        expect(coachStep(s, grid, 0)).toBe('plate');
    });

    it('walks the pan: a chopped Sitrus is for the pan, then it fries, then the done window', () => {
        const s = shift();
        const grid = gridOf(s);
        order(s, 'sitrus_sizzle');
        const berry = ing(s, 'sitrus_berry', true);
        s.chefs[0].held = berry;
        expect(coachStep(s, grid, 0)).toBe('pan');
        // Left on the board, chopped: still the pan's.
        s.chefs[0].held = -1;
        holdOn(s, 13, 1, berry);
        expect(coachStep(s, grid, 0)).toBe('pan');
        s.cells[grid.stationAt[at(13, 1)]].holds = [];
        pan(s).contents = [berry];
        expect(coachStep(s, grid, 0)).toBe('frying');
        pan(s).progress = R.frySeconds * R.tickHz;
        expect(coachStep(s, grid, 0)).toBe('panDone');
        // A plate in hand at a done pan: still the same step, until it is plated.
        const plate = s.nextId++;
        s.items[plate] = { id: plate, kind: 'plate', contents: [], progress: 0 };
        s.chefs[0].held = plate;
        expect(coachStep(s, grid, 0)).toBe('panDone');
        const mix = s.nextId++;
        s.items[mix] = { id: mix, kind: 'mix', vessel: 'pan', contents: [berry], progress: 0 };
        s.items[plate].contents = [mix];
        pan(s).contents = [];
        pan(s).progress = 0;
        expect(coachStep(s, grid, 0)).toBe('serve');
    });

    it('a raw Sitrus goes to the board first — the pan will not take it', () => {
        const s = shift();
        s.chefs[0].held = ing(s, 'sitrus_berry');
        expect(coachStep(s, gridOf(s), 0)).toBe('board');
    });

    it('bus, then wash', () => {
        const s = shift();
        const grid = gridOf(s);
        order(s, 'apple_slices');
        s.orders[0].served = true;
        s.cells[grid.tables[0]].count = 1;
        expect(coachStep(s, grid, 0)).toBe('bus');
        s.cells[grid.tables[0]].count = 0;
        const dirty = s.nextId++;
        s.items[dirty] = { id: dirty, kind: 'dirty', count: 1, progress: 0 };
        s.chefs[0].held = dirty;
        expect(coachStep(s, grid, 0)).toBe('wash');
    });
});

describe('the card goes away (the R20 bug)', () => {
    it('closes on its own once its step is done, and that step never comes back', () => {
        const s = shift();
        const grid = gridOf(s);
        const coach = new TutorialCoach();
        expect(coach.update(s, grid, 0)).toBe('order');
        order(s, 'apple_slices');
        expect(coach.update(s, grid, 0)).toBe('crate');
        // A second group, the kitchen idle again: the order step is not re-explained.
        s.orders[0].served = true;
        s.orders.length = 0;
        expect(coachStep(s, grid, 0)).toBe('order');
        expect(coach.update(s, grid, 0)).toBeNull();
    });

    it('A / E / a tap dismiss it: the card is gone while the step still stands', () => {
        const s = shift();
        const grid = gridOf(s);
        const coach = new TutorialCoach();
        expect(coach.update(s, grid, 0)).toBe('order');
        coach.dismiss();
        expect(coach.current).toBeNull();
        expect(coach.update(s, grid, 0)).toBeNull();
        // …and the next step still gets its card.
        order(s, 'apple_slices');
        expect(coach.update(s, grid, 0)).toBe('crate');
    });

    it('is gone when the shift ends', () => {
        const s = shift();
        const grid = gridOf(s);
        const coach = new TutorialCoach();
        expect(coach.update(s, grid, 0)).toBe('order');
        s.phase = 'ended';
        expect(coach.update(s, grid, 0)).toBeNull();
    });
});

describe('every step has its line in en / es / ja', () => {
    const packs = ['en', 'es', 'ja'].map(lang => {
        const path = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`]
            .map(p => join(process.cwd(), p))
            .find(existsSync);
        return [lang, JSON.parse(readFileSync(path!, 'utf-8')) as Record<string, unknown>] as const;
    });
    const lookup = (pack: Record<string, unknown>, key: string): unknown =>
        key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);

    it.each(packs)('%s', (_lang, pack) => {
        for (const step of COACH_STEPS) expect(typeof lookup(pack, coachKey(step)), step).toBe('string');
        for (const device of ['hintKeys', 'hintPad', 'hintTouch']) {
            expect(typeof lookup(pack, `story.restaurant.tutorial.coach.${device}`), device).toBe('string');
        }
        for (const word of ['take', 'plate', 'fry', 'boil', 'chopFirst', 'cooking', 'emptyPan', 'emptyPot']) {
            expect(typeof lookup(pack, `story.restaurant.prompt.${word}`), word).toBe('string');
        }
    });
});
