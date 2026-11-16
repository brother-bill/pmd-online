import { describe, expect, it } from 'vitest';
import { squareV5ContractJson } from '../../../../../testing/square-v5-contract.fixture';
import { BALANCE } from '../../../../shared/config/balance.config';
import { SQUARE_V5_LAMP_DEFAULTS, parseSquareV5Contract } from './square-v5-contract';

/**
 * v5's contract (owner 2026-10-23): v4's, strict where v4 is, plus objects,
 * windows, plants, lamp light and ambient spots, tolerant by row.
 */

function parse(edit?: (raw: Record<string, unknown>) => void) {
    const raw = squareV5ContractJson();
    edit?.(raw);
    return parseSquareV5Contract(raw);
}

describe('parseSquareV5Contract', () => {
    it('reads the fixture whole: no above layer, objects, windows, plants, lamps with their light', () => {
        const { contract, problems } = parse();
        expect(problems).toEqual([]);
        expect(contract?.layers).toEqual({ base: 'base.png' });
        expect(contract?.objects.map(o => [o.id, o.footY])).toEqual([
            ['storage-body', 474], ['storage-counter', 509], ['stall-back', 449], ['stall-counter', 472], ['house-teal', 256],
        ]);
        // Sudowoodo's stall since it moved: the keeper behind the counter; the
        // approach is the art's advisory walk-up spot, not a station point.
        expect(contract?.stations['wareshop']).toEqual({ x: 856, y: 454 });
        expect(contract?.colliders).toContainEqual({ x: 832, y: 440, w: 48, h: 32 });
        expect(contract?.objects[0]).toEqual({ id: 'storage-body', sheet: 'objects/storage-body.png', x: 269, y: 368, footY: 474 });
        expect(contract?.windows[0]).toEqual({
            id: 'storage-body-mouth', building: 'storage-body', sheet: 'windows/storage-body-mouth.png', x: 297, y: 448,
            color: 0xf8b860, light: { x: 328, y: 456 }, radius: 32,
        });
        expect(contract?.windows[1].footY).toBe(256);
        expect(contract?.plants).toEqual([
            { id: 'bloom-yellow-0', kind: 'flower', sheet: 'plants/bloom-yellow-0.png', x: 578, y: 411, pivot: { x: 5, y: 8 }, seed: 190723389, footY: 419 },
            { id: 'bush-472-136', kind: 'bush', sheet: 'plants/bush-472-136.png', x: 463, y: 112, pivot: { x: 9, y: 24 }, seed: 12 },
        ]);
        expect(contract?.ambient).toBeNull();
    });

    it('a lamp with no radius or colour of its own takes the defaults', () => {
        const lamps = parse().contract!.lamps;
        expect(lamps[0]).toMatchObject({ id: 'w-bridge-n', radius: 56, color: 0xffd27f });
        expect(lamps[1]).toMatchObject({ id: 'gate-n', radius: SQUARE_V5_LAMP_DEFAULTS.radius, color: BALANCE.lampLights.colour });
    });

    it('is strict where v4 is: no stations, no contract', () => {
        const { contract, problems } = parse(raw => delete raw['stations']);
        expect(contract).toBeNull();
        expect(problems.at(-1)).toBe('stations must be an object');
    });

    it('drops a broken row with the reason and keeps the rest', () => {
        const { contract, problems } = parse(raw => {
            (raw['objects'] as unknown[]).push({ id: 'no-foot', sheet: 'objects/x.png', x: 1, y: 1 });
            (raw['windows'] as unknown[]).push({ id: 'bad-colour', sheet: 'windows/x.png', x: 1, y: 1, color: 'warm', light: [1, 1], radius: 4 });
            (raw['plants'] as unknown[]).push({ id: 'tree', kind: 'tree', sheet: 'plants/t.png', x: 1, y: 1, pivot: [0, 0], seed: 1 });
            (raw['plants'] as unknown[]).push({ id: 'bloom-yellow-0', kind: 'flower', sheet: 'plants/f.png', x: 1, y: 1, pivot: [0, 0], seed: 1 });
            (raw['objects'] as unknown[]).push({ id: 'escape', sheet: '../secret.png', x: 1, y: 1, footY: 2 });
        });
        expect(contract?.objects.map(o => o.id)).toEqual(['storage-body', 'storage-counter', 'stall-back', 'stall-counter', 'house-teal']);
        expect(contract?.windows.map(w => w.id)).toEqual(['storage-body-mouth', 'house-teal-l']);
        expect(contract?.plants.map(p => p.id)).toEqual(['bloom-yellow-0', 'bush-472-136']);
        expect(problems).toEqual([
            'objects[5] (no-foot): needs a sheet, an x and y on the painting, and a footY',
            'objects[6] (escape): needs a sheet, an x and y on the painting, and a footY',
            'windows[2] (bad-colour): color must be #rrggbb',
            'plants[2] (tree): kind must be flower, bush or tuft',
            'plants[3] (bloom-yellow-0): duplicate id, the first one is kept',
        ]);
    });

    it('a sheet may overhang the painting\'s edge a little (the export\'s west forest starts at x -1), not far', () => {
        const { contract, problems } = parse(raw => {
            (raw['objects'] as unknown[]).push({ id: 'forest-row-451', sheet: 'objects/f.png', x: -1, y: 367, footY: 443 });
            (raw['objects'] as unknown[]).push({ id: 'far', sheet: 'objects/g.png', x: -500, y: 367, footY: 443 });
        });
        expect(contract?.objects.map(o => o.id)).toContain('forest-row-451');
        expect(problems).toEqual(['objects[6] (far): needs a sheet, an x and y on the painting, and a footY']);
    });

    it('reads ambient spots when the art names them', () => {
        const { contract } = parse(raw => {
            raw['ambient'] = [{ id: 'cultivator-student-shiny', x: 240, y: 360, facing: 'left' }, { id: 'lotad', x: 9999, y: 1 }];
        });
        expect(contract?.ambient).toEqual([{ id: 'cultivator-student-shiny', x: 240, y: 360, facing: 'left' }]);
    });
});
