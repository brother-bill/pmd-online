import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { gridOf, initKitchen } from '../../../lib/kitchen/kitchen-machine';
import type { KitchenGrid } from '../../../lib/kitchen/kitchen-grid';
import type { KitchenItem, KitchenState } from '../../../lib/kitchen/kitchen-machine';
import { padGlyph } from '../../../../../core/services/input/input-device.service';
import { TOUCH_PAD_ID } from '../../input/kitchen-bindings';
import { promptGlyph } from './prompt-glyphs';
import { boardNotches, platedBandWord, stationPrompt, stoveArcs, stoveBands } from './prompt-model';

/**
 * §16.3's glyph table and §16.2's stove arcs, on the Diner: board (13,1),
 * pot (7,1), sink (22,1), crate (1,1).
 */

const W = 24;
const at = (x: number, y: number) => y * W + x;
const R = BALANCE.restaurant;

function kitchen(): KitchenState {
    const s = initKitchen({
        seed: 7,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: [{ peer: 'me', species: '0025' }],
        countdownSeconds: 0,
    });
    s.schedule = [];
    return s;
}

function put(s: KitchenState, x: number, y: number, itemId: string): number {
    const id = s.nextId++;
    s.items[id] = { id, kind: 'ing', itemId, via: [], progress: 0 };
    s.cells[gridOf(s).stationAt[at(x, y)]].holds = [id];
    return id;
}

describe('station prompts (§16.3)', () => {
    it('a board with a raw ingredient: ↑↓ and its notches, the work glyph until the knife is gripped', () => {
        const s = kitchen();
        const apple = put(s, 13, 1, 'apple_red');
        s.items[apple].progress = 2 * 4 * R.minStrokeTicks;
        const grid = gridOf(s);
        expect(stationPrompt(s, grid, at(13, 1), 0, 'alternate', false)).toEqual({
            verb: 'work',
            mark: '↑↓',
            word: null,
            notches: { done: 2, need: 6 },
        });
        expect(stationPrompt(s, grid, at(13, 1), 0, 'alternate', true)?.verb).toBeNull();
        expect(stationPrompt(s, grid, at(13, 1), 0, 'hold', false)).toMatchObject({ verb: 'work', word: 'hold' });
        expect(boardNotches(s, s.items[apple])).toEqual({ done: 2, need: 6 });
    });

    it('a done stove shows ✓ and interact; its warning shows !', () => {
        const s = kitchen();
        const grid = gridOf(s);
        const pot = s.items[s.cells[grid.stationAt[at(7, 1)]].holds[0]];
        const berry = put(s, 13, 1, 'oran_berry');
        pot.contents = [berry];
        pot.progress = R.boilSeconds * R.tickHz;
        expect(stationPrompt(s, grid, at(7, 1), 0, 'alternate', false)).toEqual({
            verb: 'interact',
            mark: '✓',
            word: 'take',
        });
        pot.progress += Math.round(R.potDoneWindowSeconds * R.doneWarnFraction * R.tickHz);
        expect(stationPrompt(s, grid, at(7, 1), 0, 'alternate', false)?.mark).toBe('!');
    });

    it('the ready-vessel prompt uses controller A for the interact action', () => {
        const s = kitchen();
        const grid = gridOf(s);
        const pot = s.items[s.cells[grid.stationAt[at(7, 1)]].holds[0]];
        const berry = put(s, 13, 1, 'oran_berry');
        pot.contents = [berry];
        pot.progress = R.boilSeconds * R.tickHz;

        expect(stationPrompt(s, grid, at(7, 1), 0, 'alternate', false)).toEqual({
            verb: 'interact',
            mark: '✓',
            word: 'take',
        });
        expect(promptGlyph('interact', 'gamepad', { id: 'Xbox Controller' })).toEqual({
            text: padGlyph(LibGamepadButton.A),
        });
    });

    it('the pan says what it is, what the food in hand does there, that it cooks, and how to plate it (R20)', () => {
        const s = kitchen();
        const grid = gridOf(s);
        const PAN = at(8, 1);
        const pan = s.items[s.cells[grid.stationAt[PAN]].holds[0]];
        expect(pan.kind).toBe('pan');
        // Empty, hands free: where frying happens.
        expect(stationPrompt(s, grid, PAN, 0, 'alternate', false)).toEqual({ verb: null, mark: null, word: 'emptyPan' });
        // A raw Sitrus in hand: the pan will not take it — chop it first.
        const berry = s.nextId++;
        s.items[berry] = { id: berry, kind: 'ing', itemId: 'sitrus_berry', via: [], progress: 0 };
        s.chefs[0].held = berry;
        expect(stationPrompt(s, grid, PAN, 0, 'alternate', false)).toEqual({ verb: null, mark: '!', word: 'chopFirst' });
        // Chopped: interact to fry.
        s.items[berry].via = ['chop'];
        expect(stationPrompt(s, grid, PAN, 0, 'alternate', false)).toEqual({ verb: 'interact', mark: null, word: 'fry' });
        // In the pan, cooking: wait for the ring.
        s.chefs[0].held = -1;
        pan.contents = [berry];
        expect(stationPrompt(s, grid, PAN, 0, 'alternate', false)).toEqual({ verb: null, mark: null, word: 'cooking' });
        // The done window, a plate in hand: plate up.
        pan.progress = R.frySeconds * R.tickHz;
        const plate = s.nextId++;
        s.items[plate] = { id: plate, kind: 'plate', contents: [], progress: 0 };
        s.chefs[0].held = plate;
        expect(stationPrompt(s, grid, PAN, 0, 'alternate', false)).toEqual({ verb: 'interact', mark: '✓', word: 'plate' });
    });

    it('a sink with dirty plates shows the work glyph and "hold"; an empty one says nothing', () => {
        const s = kitchen();
        const grid = gridOf(s);
        expect(stationPrompt(s, grid, at(22, 1), 0, 'alternate', false)).toBeNull();
        s.cells[grid.stationAt[at(22, 1)]].count = 2;
        expect(stationPrompt(s, grid, at(22, 1), 0, 'alternate', false)).toEqual({
            verb: 'work',
            mark: null,
            word: 'hold',
        });
        expect(stationPrompt(s, grid, at(22, 1), 0, 'toggle', false)?.word).toBe('toggle');
    });

    it('a crate says what is in it while the hands are free (owner 2026-11-13: "which crate is the steak in?")', () => {
        const s = kitchen();
        const grid = gridOf(s);
        const crate = grid.stations[grid.stationAt[at(1, 1)]].crate;
        expect(crate).not.toBe('');
        expect(stationPrompt(s, grid, at(1, 1), 0, 'alternate', false)).toEqual({
            verb: 'interact',
            mark: null,
            word: null,
            item: crate,
        });
        // Full hands: nothing to take, nothing said.
        s.chefs[0].held = put(s, 13, 1, 'apple_red');
        expect(stationPrompt(s, grid, at(1, 1), 0, 'alternate', false)).toBeNull();
    });

    it('the stove ring is three arcs: cooking, the done window, its last 40% the warning', () => {
        const s = kitchen();
        const grid = gridOf(s);
        const pot = s.items[s.cells[grid.stationAt[at(7, 1)]].holds[0]];
        pot.contents = [put(s, 13, 1, 'oran_berry')];
        const cook = R.boilSeconds * R.tickHz;
        const window = R.potDoneWindowSeconds * R.tickHz;
        const arcs = stoveArcs(s, pot)!;
        expect(arcs.done).toBeCloseTo(cook / (cook + window));
        expect(arcs.warn).toBeCloseTo((cook + window * R.doneWarnFraction) / (cook + window));
        expect(arcs.at).toBe(0);
        // The burn assist off: nothing burns, so the ring is the cook alone.
        s.assists = { ...s.assists, burn: 2 };
        expect(stoveArcs(s, pot)).toEqual({ done: 1, warn: 1, at: 0 });
    });

    it('a steak\'s ring is its bands, and the stove says the band it is in (owner 2026-11-06)', () => {
        const s = kitchen();
        const grid = gridOf(s);
        const pan = s.items[s.cells[grid.stationAt[at(8, 1)]].holds[0]];
        pan.contents = [put(s, 13, 1, 'steak')];
        s.cells[grid.stationAt[at(13, 1)]].holds = [];
        const row = R.doneness['steak'];
        const [rare, medium, well] = row.bandSeconds.map(sec => sec * R.tickHz);
        const burn = row.burnSeconds * R.tickHz;
        expect(stoveBands(s, pan)).toEqual({ dish: 'steak', bands: [rare / burn, medium / burn, well / burn], burns: true, at: 0, band: -1 });
        // Not a pot's three arcs: a timed dish draws its bands instead.
        expect(stoveBands(s, s.items[s.cells[grid.stationAt[at(7, 1)]].holds[0]])).toBeNull();
        // Raw: still cooking, no word yet.
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toEqual({ verb: null, mark: null, word: 'cooking' });
        pan.progress = medium;
        expect(stoveBands(s, pan)?.band).toBe(1);
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toEqual({ verb: 'interact', mark: '✓', word: 'take', band: 'medium' });
        pan.progress = well;
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)?.band).toBe('well');
        // A plate in hand: plate it up, at this band.
        const plate = s.nextId++;
        s.items[plate] = { id: plate, kind: 'plate', contents: [], progress: 0 };
        s.chefs[0].held = plate;
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toMatchObject({ word: 'plate', band: 'well' });
        // The plated steak keeps its band's word.
        const mix = s.nextId++;
        s.items[mix] = { id: mix, kind: 'mix', vessel: 'pan', contents: [...pan.contents], progress: 0, done: 0 };
        s.items[plate].contents = [mix];
        expect(platedBandWord(s, s.items[plate])).toBe('rare');
        // With the burn assist off, the ring ends a band past well done and never burns.
        s.assists = { ...s.assists, burn: 2 };
        expect(stoveBands(s, pan)?.burns).toBe(false);
    });

    // #6134 (owner): free hands now lift cooked griddle food off as the dish, so
    // the band says "✓ E take off" — every prompt names the key that does it.
    // It said "bring a plate" (no key) under #4264's "comes off only onto a plate".
    it('a steak straight on a bare stove (#4264 item 3): what it is for, "cook", its bands, and "take off" with free hands (#6134)', () => {
        const s = initKitchen({ seed: 7, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'me', species: '0025' }], countdownSeconds: 0 });
        s.schedule = [];
        const grid = gridOf(s);
        // A steak-only day: the stoves are bare, and say what they are for.
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toEqual({ verb: null, mark: null, word: 'emptyStove' });
        const steak = s.nextId++;
        s.items[steak] = { id: steak, kind: 'ing', itemId: 'steak', via: [], progress: 0 };
        s.chefs[0].held = steak;
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toEqual({ verb: 'interact', mark: null, word: 'cook' });
        s.chefs[0].held = -1;
        s.cells[grid.stationAt[at(8, 1)]].holds = [steak];
        const food = s.items[steak];
        const row = R.doneness['steak'];
        const [, medium] = row.bandSeconds.map(sec => sec * R.tickHz);
        expect(stoveBands(s, food)).toMatchObject({ dish: 'steak', at: 0, band: -1 });
        expect(stoveArcs(s, food)).toBeNull();
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toEqual({ verb: null, mark: null, word: 'cooking' });
        // A plate brought early: still cooking, said to it too.
        const plate = s.nextId++;
        s.items[plate] = { id: plate, kind: 'plate', contents: [], progress: 0 };
        s.chefs[0].held = plate;
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toEqual({ verb: null, mark: null, word: 'cooking' });
        // Anything else in hand has no business there while it cooks.
        const other = s.nextId++;
        s.items[other] = { id: other, kind: 'ing', itemId: 'steak', via: [], progress: 0 };
        s.chefs[0].held = other;
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toBeNull();
        food.progress = medium;
        // Free hands lift it off as the dish: the interact key, "take off" and the band.
        s.chefs[0].held = -1;
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toEqual({ verb: 'interact', mark: '✓', word: 'take', band: 'medium' });
        // A plate in hand plates it there.
        s.chefs[0].held = plate;
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toEqual({ verb: 'interact', mark: '✓', word: 'plate', band: 'medium' });
        // Burnt: free hands lift it as it is, for the bin; the smoke is the mark.
        s.chefs[0].held = -1;
        food.burnt = true;
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toEqual({ verb: 'interact', mark: null, word: 'take' });
        // A plate cannot take burnt food: nothing to say to it.
        s.chefs[0].held = plate;
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toBeNull();
    });

    it('a menu with no timed dish: a bare stove says nothing, and a steak at a pot wants a free stove', () => {
        const s = kitchen();
        const grid = gridOf(s);
        const pan = s.cells[grid.stationAt[at(8, 1)]];
        pan.holds = [];
        expect(stationPrompt(s, grid, at(8, 1), 0, 'hold', false)).toBeNull();
        const t = initKitchen({ seed: 7, blueprintId: 'diner', menu: ['steak', 'oran_stew'], chefs: [{ peer: 'me', species: '0025' }], countdownSeconds: 0 });
        const steak = t.nextId++;
        t.items[steak] = { id: steak, kind: 'ing', itemId: 'steak', via: [], progress: 0 };
        t.chefs[0].held = steak;
        expect(stationPrompt(t, gridOf(t), at(7, 1), 0, 'hold', false)).toEqual({ verb: null, mark: '!', word: 'needsStove' });
        // The empty pan beside it still fries it, as before.
        expect(stationPrompt(t, gridOf(t), at(8, 1), 0, 'hold', false)).toEqual({ verb: 'interact', mark: null, word: 'fry' });
    });
});

/**
 * #6134: a steak lifted off the stove by hand is a cooked dish (a `mix`) in
 * hand. It is plated on a counter or pass, either way round, or at the plate
 * rack, and each says so with the interact key. Diner: counters along row 5,
 * the rack at (22,2) with four clean plates. The Diner has no pass, so the
 * pass rows relabel a counter.
 */
describe('plating a dish lifted off the stove (#6134)', () => {
    const COUNTER = at(1, 5);
    const RACK = at(22, 2);
    const PLATE_UP = { verb: 'interact', mark: null, word: 'plate' };

    function steakDay(): KitchenState {
        const s = initKitchen({ seed: 7, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'me', species: '0025' }], countdownSeconds: 0 });
        s.schedule = [];
        return s;
    }
    function add(s: KitchenState, item: Omit<KitchenItem, 'id' | 'progress'>): number {
        const id = s.nextId++;
        s.items[id] = { progress: 0, ...item, id } as KitchenItem;
        return id;
    }
    /** A medium steak as the stove gives it to free hands. */
    function liftedSteak(s: KitchenState): number {
        const steak = add(s, { kind: 'ing', itemId: 'steak', via: [] });
        return add(s, { kind: 'mix', vessel: 'pan', contents: [steak], done: 1 });
    }
    const cellOf = (s: KitchenState, c: number) => s.cells[gridOf(s).stationAt[c]];
    const prompt = (s: KitchenState, c: number, grid = gridOf(s)) => stationPrompt(s, grid, c, 0, 'hold', false);
    /** The Diner's grid with the counter at `c` relabeled a pass. */
    function withPass(s: KitchenState, c: number): KitchenGrid {
        const grid = gridOf(s);
        const i = grid.stationAt[c];
        const stations = grid.stations.map((station, j) => (j === i ? { ...station, kind: 'pass' as const } : station));
        return { ...grid, stations };
    }

    it.each([['counter'], ['pass']])('the dish in hand over a plate on a %s: plate up', where => {
        const s = steakDay();
        const grid = where === 'pass' ? withPass(s, COUNTER) : gridOf(s);
        s.chefs[0].held = liftedSteak(s);
        // Nothing set down: nothing to plate on.
        expect(prompt(s, COUNTER, grid)).toBeNull();
        const plate = add(s, { kind: 'plate', contents: [] });
        cellOf(s, COUNTER).holds = [plate];
        expect(prompt(s, COUNTER, grid)).toEqual(PLATE_UP);
        // A plate that already holds a steak takes no second one.
        s.items[plate].contents = [liftedSteak(s)];
        expect(prompt(s, COUNTER, grid)).toBeNull();
    });

    it.each([['counter'], ['pass']])('a plate in hand over the dish set down on a %s: plate up', where => {
        const s = steakDay();
        const grid = where === 'pass' ? withPass(s, COUNTER) : gridOf(s);
        const dish = liftedSteak(s);
        cellOf(s, COUNTER).holds = [dish];
        // Free hands just pick it back up: no prompt.
        expect(prompt(s, COUNTER, grid)).toBeNull();
        s.chefs[0].held = add(s, { kind: 'plate', contents: [] });
        expect(prompt(s, COUNTER, grid)).toEqual(PLATE_UP);
        // Raw steak set down is no dish yet: a plate there does nothing.
        cellOf(s, COUNTER).holds = [add(s, { kind: 'ing', itemId: 'steak', via: [] })];
        expect(prompt(s, COUNTER, grid)).toBeNull();
    });

    it('the plate rack: plate up onto a fresh plate while it has clean ones', () => {
        const s = steakDay();
        expect(cellOf(s, RACK).count).toBeGreaterThan(0);
        // Free hands take a plate there as ever; the prompt is the dish's.
        expect(prompt(s, RACK)).toBeNull();
        s.chefs[0].held = liftedSteak(s);
        expect(prompt(s, RACK)).toEqual(PLATE_UP);
        cellOf(s, RACK).count = 0;
        expect(prompt(s, RACK)).toBeNull();
        // Raw steak in hand: the rack is not where it goes.
        cellOf(s, RACK).count = 4;
        s.chefs[0].held = add(s, { kind: 'ing', itemId: 'steak', via: [] });
        expect(prompt(s, RACK)).toBeNull();
    });
});

/**
 * R23, the owner's playtest: "I was trying to make a Sitrus Sizzle, got the
 * berry, but there was no pan that worked." Food in hand at the wrong
 * station says which station is right, or the step still missing first.
 * Diner stoves: pot (7,1), pan (8,1); board (13,1).
 */
describe('the right station, told (R23)', () => {
    const POT = at(7, 1);
    const PAN = at(8, 1);
    const BOARD = at(13, 1);

    function holding(menu: string[], itemId: string, chopped = false): KitchenState {
        const s = initKitchen({ seed: 7, blueprintId: 'diner', menu, chefs: [{ peer: 'me', species: '0025' }], countdownSeconds: 0 });
        s.schedule = [];
        const id = s.nextId++;
        s.items[id] = { id, kind: 'ing', itemId, via: chopped ? ['chop'] : [], progress: 0 };
        s.chefs[0].held = id;
        return s;
    }
    const word = (s: KitchenState, cell: number) => stationPrompt(s, gridOf(s), cell, 0, 'alternate', false);
    const TUTORIAL = ['apple_slices', 'sitrus_sizzle'];
    const DINER = ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'];

    it.each([
        // holding, chopped?, menu, station → prompt
        ['sitrus_berry', false, TUTORIAL, POT, { verb: null, mark: '!', word: 'chopFirst' }],
        ['sitrus_berry', false, TUTORIAL, PAN, { verb: null, mark: '!', word: 'chopFirst' }],
        ['sitrus_berry', true, TUTORIAL, POT, { verb: null, mark: '!', word: 'needsPan' }],
        ['sitrus_berry', true, TUTORIAL, PAN, { verb: 'interact', mark: null, word: 'fry' }],
        ['oran_berry', false, DINER, PAN, { verb: null, mark: '!', word: 'needsPot' }],
        ['oran_berry', false, DINER, POT, { verb: 'interact', mark: null, word: 'boil' }],
        // Chopped apple: the stew boils it; Apple Slices only plates it.
        ['apple_red', true, DINER, PAN, { verb: null, mark: '!', word: 'needsPot' }],
        ['apple_red', true, TUTORIAL, PAN, { verb: null, mark: '!', word: 'noCook' }],
        ['apple_red', false, TUTORIAL, POT, { verb: null, mark: '!', word: 'chopFirst' }],
        ['pecha_berry', false, DINER, POT, { verb: null, mark: '!', word: 'needsPress' }],
    ] as const)('%s (chopped: %s) at cell %#', (itemId, chopped, menu, cell, prompt) => {
        expect(word(holding([...menu], itemId, chopped), cell)).toEqual(prompt);
    });

    it('the right vessel refusing — full, or holding something it will not mix with — is not a wrong stove', () => {
        const s = holding(['oran_stew'], 'oran_berry');
        const pot = s.items[s.cells[gridOf(s).stationAt[POT]].holds[0]];
        pot.contents = [0, 1, 2].map(() => {
            const id = s.nextId++;
            s.items[id] = { id, kind: 'ing', itemId: 'oran_berry', via: [], progress: 0 };
            return id;
        });
        expect(word(s, POT)).toBeNull();
    });

    it('a board: "chop here" with something to chop, "no chop needed" without', () => {
        expect(word(holding(TUTORIAL, 'apple_red'), BOARD)).toEqual({ verb: 'interact', mark: null, word: 'chopHere' });
        expect(word(holding(DINER, 'oran_berry'), BOARD)).toEqual({ verb: null, mark: '!', word: 'noChop' });
        expect(word(holding(TUTORIAL, 'apple_red', true), BOARD)).toEqual({ verb: null, mark: '!', word: 'noChop' });
    });

    it('a board holding food it has nothing to do to: ✓ chopped, or ! no chop needed — take it back', () => {
        const s = holding(DINER, 'apple_red', true);
        const food = s.chefs[0].held;
        s.chefs[0].held = -1;
        s.cells[gridOf(s).stationAt[BOARD]].holds = [food];
        expect(word(s, BOARD)).toEqual({ verb: 'interact', mark: '✓', word: 'chopDone' });
        s.items[food] = { ...s.items[food], itemId: 'oran_berry', via: [] };
        expect(word(s, BOARD)).toEqual({ verb: 'interact', mark: '!', word: 'noChop' });
        // Hands full: the board is not where that goes.
        const plate = s.nextId++;
        s.items[plate] = { id: plate, kind: 'plate', contents: [], progress: 0 };
        s.chefs[0].held = plate;
        expect(word(s, BOARD)).toBeNull();
    });

    it('every word a prompt can say has a line in en / es / ja', () => {
        const words = ['needsPan', 'needsPot', 'needsPress', 'noCook', 'noChop', 'chopHere', 'chopDone', 'chopFirst', 'fry', 'boil', 'fetch', 'take', 'plate'];
        for (const [lang, pack] of packs()) {
            for (const w of words) expect(typeof lookup(pack, `story.restaurant.prompt.${w}`), `${lang} ${w}`).toBe('string');
        }
    });
});

function packs(): (readonly [string, Record<string, unknown>])[] {
    return ['en', 'es', 'ja'].map(lang => {
        const path = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`]
            .map(p => join(process.cwd(), p))
            .find(existsSync);
        return [lang, JSON.parse(readFileSync(path!, 'utf-8')) as Record<string, unknown>] as const;
    });
}

function lookup(pack: Record<string, unknown>, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

describe('prompt glyphs — the player\'s own bindings', () => {
    it('keyboard E / Space, a pad Ⓐ / Ⓧ, the touch deck Ⓐ / Ⓑ', () => {
        expect(promptGlyph('interact', 'keyboard', null)).toEqual({ text: 'E' });
        expect(promptGlyph('work', 'keyboard', null)).toEqual({ key: 'story.restaurant.prompt.key.space' });
        expect(promptGlyph('work', 'gamepad', { id: 'Xbox' })).toEqual({ text: padGlyph(LibGamepadButton.X) });
        expect(promptGlyph('work', 'touch', { id: TOUCH_PAD_ID })).toEqual({ text: padGlyph(LibGamepadButton.B) });
        expect(promptGlyph('interact', 'touch', null)).toEqual({ text: padGlyph(LibGamepadButton.A) });
    });

    it('a pad prints its own maker\'s buttons, and the touch deck stays the Xbox letters it shows', () => {
        const dualSense = { id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)' };
        const proController = { id: 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)' };
        expect(promptGlyph('interact', 'gamepad', dualSense)).toEqual({ text: '✕' });
        expect(promptGlyph('work', 'gamepad', dualSense)).toEqual({ text: '□' });
        // Index 0 is the BOTTOM button: a Nintendo pad prints B there.
        expect(promptGlyph('interact', 'gamepad', proController)).toEqual({ text: 'Ⓑ' });
        expect(promptGlyph('work', 'gamepad', proController)).toEqual({ text: 'Ⓨ' });
        expect(promptGlyph('work', 'gamepad', { id: 'Some Unknown Pad' })).toEqual({ text: 'Ⓧ' });
        expect(promptGlyph('work', 'gamepad', { id: TOUCH_PAD_ID })).toEqual({ text: 'Ⓑ' });
    });
});
