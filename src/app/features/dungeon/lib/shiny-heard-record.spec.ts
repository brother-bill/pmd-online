import { afterEach, describe, expect, it, vi } from 'vitest';

import { recordShiniesHeard, SHINY_HEARD_KEY, shinyHeardName } from './shiny-heard-record';

const FLOOR = { runSeed: 77, coatSalt: 5, floor: 3 };

describe('shiny-heard-record', () => {
    afterEach(() => vi.restoreAllMocks());

    it('names a shiny by its coat draw, or by its id where it has none', () => {
        expect(shinyHeardName({ id: 'enemy-3', coatDraw: 0 })).toBe('draw-0');
        expect(shinyHeardName({ id: 'enemy-3' })).toBe('enemy-3');
    });

    it('returns only what this floor had not recorded', () => {
        expect(recordShiniesHeard(FLOOR, ['draw-1'])).toEqual(['draw-1']);
        expect(recordShiniesHeard(FLOOR, ['draw-1', 'draw-4'])).toEqual(['draw-4']);
        expect(recordShiniesHeard(FLOOR, ['draw-1', 'draw-4'])).toEqual([]);
    });

    it('another floor, or another run of the same seed, starts with nothing heard', () => {
        recordShiniesHeard(FLOOR, ['draw-1']);
        expect(recordShiniesHeard({ ...FLOOR, floor: 4 }, ['draw-1'])).toEqual(['draw-1']);
        recordShiniesHeard(FLOOR, ['draw-1']);
        expect(recordShiniesHeard({ ...FLOOR, coatSalt: 6 }, ['draw-1'])).toEqual(['draw-1']);
    });

    it('a broken record, or a storage that refuses, reads as nothing heard', () => {
        for (const raw of ['{', '[]', '{"floor":"77:5:3"}', '{"floor":"77:5:3","heard":[1]}']) {
            localStorage.setItem(SHINY_HEARD_KEY, raw);
            expect(recordShiniesHeard(FLOOR, ['draw-1'])).toEqual(['draw-1']);
        }
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        expect(recordShiniesHeard(FLOOR, ['draw-1'])).toEqual(['draw-1']);
    });
});
