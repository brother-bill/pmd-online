import { describe, expect, it } from 'vitest';
import { squareV4ContractJson } from '../../../../../testing/square-v4-contract.fixture';
import { SQUARE_V4_STATION_KEYS, parseSquareV4Contract } from './square-v4-contract';

/**
 * Square v4's art contract (owner 2026-10-22): strict where the square cannot
 * stand without it, tolerant row by row everywhere else.
 */

describe('a whole contract', () => {
    it('reads the r4 export as the art pipeline writes it, with nothing to complain about', () => {
        const { contract, problems } = parseSquareV4Contract(squareV4ContractJson());
        expect(problems).toEqual([]);
        expect(contract).not.toBeNull();
        expect(contract!.size).toEqual({ width: 944, height: 704 });
        expect(contract!.layers).toEqual({ base: 'base.png', above: 'above.png' });
        expect(contract!.lamps[0]).toEqual({ id: 'w-bridge-n', x: 96.5, y: 286, light: { x: 105.5, y: 254 } });
        expect(contract!.exits.gate).toEqual({ x: 908, y: 276, w: 36, h: 56 });
        expect(contract!.colliders).toHaveLength(3);
        expect(contract!.sleeper).toEqual({ species: '0143', x: 428, y: 470, facing: 'down' });
        // Every station key, and Sudowoodo's point the export still carries: no longer
        // a square station (his stall moved to the base), so read but never required.
        expect(Object.keys(contract!.stations).sort()).toEqual([...SQUARE_V4_STATION_KEYS, 'wareshop'].sort());
    });

    it('the export\'s water palette is a note on frames it already baked: not played, not a problem', () => {
        const { contract, problems } = parseSquareV4Contract(squareV4ContractJson());
        const water = contract!.anims.find(anim => anim.id === 'water')!;
        expect(water.palette).toBeUndefined();
        expect(water.mask).toBe('anims/water-mask.png');
        expect(problems).toEqual([]);
    });
});

describe('strict: no square without these', () => {
    const broken = (edit: (raw: Record<string, unknown>) => void) => {
        const raw = squareV4ContractJson();
        edit(raw);
        return parseSquareV4Contract(raw);
    };

    it.each([
        ['not an object', () => parseSquareV4Contract([])],
        ['no size', () => broken(raw => delete raw['size'])],
        ['no base layer', () => broken(raw => (raw['layers'] = { above: 'above.png' }))],
        ['a station missing', () => broken(raw => delete (raw['stations'] as Record<string, unknown>)['tmshop'])],
        ['a station off the painting', () => broken(raw => ((raw['stations'] as Record<string, unknown>)['bank'] = { x: 2000, y: 1 }))],
        ['an exit missing', () => broken(raw => delete (raw['exits'] as Record<string, unknown>)['north'])],
        ['an exit with no size', () => broken(raw => ((raw['exits'] as Record<string, unknown>)['gate'] = [908, 276, 0, 56]))],
    ])('%s: no contract, and the reason', (_name, parse) => {
        const { contract, problems } = parse();
        expect(contract).toBeNull();
        expect(problems.length).toBeGreaterThan(0);
    });
});

describe('tolerant: a broken row is dropped, the square still stands', () => {
    it('lamps: no id, a duplicate, off the painting', () => {
        const raw = squareV4ContractJson();
        raw['lamps'] = [
            { x: 1, y: 1, light: [1, 1] },
            { id: 'a', x: 10, y: 10, light: [10, 0] },
            { id: 'a', x: 20, y: 20, light: [20, 0] },
            { id: 'far', x: 5000, y: 10, light: [10, 0] },
        ];
        const { contract, problems } = parseSquareV4Contract(raw);
        expect(contract!.lamps.map(lamp => lamp.id)).toEqual(['a']);
        expect(problems).toHaveLength(3);
    });

    it('anims: an unknown kind, a rect off the painting, a duplicate id', () => {
        const raw = squareV4ContractJson();
        const rows = raw['anims'] as Record<string, unknown>[];
        rows.push({ ...rows[1], id: 'lava', kind: 'lava' });
        rows.push({ ...rows[1], id: 'far', rect: [940, 700, 32, 20] });
        rows.push({ ...rows[1] });
        const { contract, problems } = parseSquareV4Contract(raw);
        expect(contract!.anims.map(anim => anim.id)).toEqual(['water', 'flowers-00', 'hedge-02', 'tree-51']);
        expect(problems).toHaveLength(3);
    });

    it('colliders and the sleeper', () => {
        const raw = squareV4ContractJson();
        raw['colliders'] = [[0, 0, 10, 10], [1, 2, 3], [0, 0, -1, 4]];
        raw['sleeper'] = { species: 'snorlax', x: 1, y: 1 };
        const { contract, problems } = parseSquareV4Contract(raw);
        expect(contract!.colliders).toEqual([{ x: 0, y: 0, w: 10, h: 10 }]);
        expect(contract!.sleeper).toBeNull();
        expect(problems).toHaveLength(3);
    });

    it('a sleeper with no facing faces down; no sleeper at all is fine', () => {
        const raw = squareV4ContractJson();
        raw['sleeper'] = { species: '0143', x: 10, y: 10 };
        expect(parseSquareV4Contract(raw).contract!.sleeper!.facing).toBe('down');
        delete raw['sleeper'];
        const { contract, problems } = parseSquareV4Contract(raw);
        expect(contract!.sleeper).toBeNull();
        expect(problems).toEqual([]);
    });

    it('an optional spawn is kept when it is on the painting', () => {
        const raw = squareV4ContractJson();
        raw['spawn'] = [500, 320];
        expect(parseSquareV4Contract(raw).contract!.spawn).toEqual({ x: 500, y: 320 });
        raw['spawn'] = [5000, 320];
        expect(parseSquareV4Contract(raw).contract!.spawn).toBeUndefined();
    });
});
