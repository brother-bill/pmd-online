import { LibGamepadButton } from '@singularity/ngx-ui';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { gridOf, initKitchen } from '../../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../../shared/lib/kitchen/kitchen-machine';
import { padGlyph } from '../../../../services/input/input-device.service';
import { TOUCH_PAD_ID } from '../../input/kitchen-bindings';
import { promptGlyph } from './prompt-glyphs';
import { boardNotches, stationPrompt, stoveArcs } from './prompt-model';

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
});

describe('prompt glyphs — the player\'s own bindings', () => {
    it('keyboard E / Space, a pad Ⓐ / Ⓧ, the touch deck Ⓐ / Ⓑ', () => {
        expect(promptGlyph('interact', 'keyboard', null)).toEqual({ text: 'E' });
        expect(promptGlyph('work', 'keyboard', null)).toEqual({ key: 'story.restaurant.prompt.key.space' });
        expect(promptGlyph('work', 'gamepad', { id: 'Xbox' })).toEqual({ text: padGlyph(LibGamepadButton.X) });
        expect(promptGlyph('work', 'touch', { id: TOUCH_PAD_ID })).toEqual({ text: padGlyph(LibGamepadButton.B) });
        expect(promptGlyph('interact', 'touch', null)).toEqual({ text: padGlyph(LibGamepadButton.A) });
    });
});
