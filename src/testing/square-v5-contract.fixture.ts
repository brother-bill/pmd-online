import { squareV4ContractJson } from './square-v4-contract.fixture';

/**
 * A square-v5 contract (`square-v5.json`): the v4 fixture's real stations,
 * exits and lamps, no above layer, and v5's rows on the square-v5 export's
 * own numbers (2026-10-23) — the storage building standing on the back of
 * its mouth (footY 474: the keeper at y 484 draws in front of it) and its
 * counter on its own bottom (509: in front of the keeper), a house, their
 * windows (one carrying its own footY, as the export's do), a bloom and a
 * bush. A fresh object per call.
 */
export function squareV5ContractJson(): Record<string, unknown> {
    const v4 = squareV4ContractJson();
    return {
        ...v4,
        layers: { base: 'base.png' },
        lamps: [
            { id: 'w-bridge-n', x: 96.5, y: 286, light: [105.5, 254], radius: 56, color: '#ffd27f' },
            { id: 'gate-n', x: 920, y: 286, light: [929.5, 254] },
        ],
        colliders: [...(v4['colliders'] as unknown[]), [272, 440, 112, 24]],
        objects: [
            { id: 'storage-body', kind: 'building', sheet: 'objects/storage-body.png', x: 269, y: 368, footY: 474 },
            { id: 'storage-counter', kind: 'counter', sheet: 'objects/storage-counter.png', x: 291, y: 488, footY: 509 },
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
