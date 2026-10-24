import { squareV4ContractJson } from './square-v4-contract.fixture';

/**
 * A square-v5 contract (`square-v5.json`): the v4 fixture's real stations,
 * exits and lamps, no above layer, and v5's rows on the square-v5 export's
 * own numbers (2026-10-23) — the storage building standing on the back of
 * its mouth (footY 474: the keeper at y 484 draws in front of it) and its
 * counter on its own bottom (509: in front of the keeper), Sudowoodo's stall
 * as the live contract has it since the stall moved (the keeper at
 * (856,454) behind the counter, `approach` the walk-up spot in front of it,
 * the stall's back on 449 and its counter on 472, collider [832,440,48,32]),
 * the river's rows either side of the west bridge's deck as the 2026-10-24
 * re-export cuts them ([120,280,152,16] north of the planks, [120,331,56,5]
 * south: the deck's rows 296..330 open, not an 8 px grid's row), a house,
 * their windows (one carrying its own footY, as the export's do), a bloom
 * and a bush. A fresh object per call.
 */
export function squareV5ContractJson(): Record<string, unknown> {
    const v4 = squareV4ContractJson();
    return {
        ...v4,
        layers: { base: 'base.png' },
        stations: {
            ...(v4['stations'] as Record<string, unknown>),
            wareshop: { x: 856, y: 454, approach: { x: 856, y: 480 } },
        },
        lamps: [
            { id: 'w-bridge-n', x: 96.5, y: 286, light: [105.5, 254], radius: 56, color: '#ffd27f' },
            { id: 'gate-n', x: 920, y: 286, light: [929.5, 254] },
        ],
        colliders: [...(v4['colliders'] as unknown[]), [120, 280, 152, 16], [120, 331, 56, 5], [272, 440, 112, 24], [832, 440, 48, 32]],
        objects: [
            { id: 'storage-body', kind: 'building', sheet: 'objects/storage-body.png', x: 269, y: 368, footY: 474 },
            { id: 'storage-counter', kind: 'counter', sheet: 'objects/storage-counter.png', x: 291, y: 488, footY: 509 },
            { id: 'stall-back', kind: 'booth', sheet: 'objects/stall-back.png', x: 829, y: 422, footY: 449 },
            { id: 'stall-counter', kind: 'counter', sheet: 'objects/stall-counter.png', x: 831, y: 448, footY: 472 },
            { id: 'house-teal', kind: 'building', sheet: 'objects/house-teal.png', x: 336, y: 150, footY: 256 },
        ],
        windows: [
            { id: 'storage-body-mouth', building: 'storage-body', sheet: 'windows/storage-body-mouth.png', x: 297, y: 448, color: '#f8b860', light: [328, 456], radius: 32 },
            { id: 'house-teal-l', building: 'house-teal', sheet: 'windows/house-teal-l.png', x: 359, y: 211, color: '#f8b860', light: [364.7, 218.6], radius: 32, footY: 256 },
        ],
        plants: [
            { id: 'bloom-yellow-0', kind: 'flower', sheet: 'plants/bloom-yellow-0.png', x: 578, y: 411, pivot: [5, 8], seed: 190723389, footY: 419 },
            { id: 'bush-472-136', kind: 'bush', sheet: 'plants/bush-472-136.png', x: 463, y: 112, pivot: [9, 24], seed: 12 },
        ],
    };
}
