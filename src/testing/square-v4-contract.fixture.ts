/**
 * A square-v4 contract as the art pipeline writes it (`square-v4.json`), cut
 * down from the r4 export of 2026-10-22: its real stations and exits, two of
 * its fourteen lamps, one row of each anim kind it ships (plus a tree, which
 * it does not) and a few colliders. A fresh object per call, so a spec can
 * break one field without touching the next spec's copy.
 */
export function squareV4ContractJson(): Record<string, unknown> {
    return {
        size: [944, 704],
        layers: { base: 'base.png', above: 'above.png' },
        lamps: [
            { id: 'w-bridge-n', x: 96.5, y: 286, light: [105.5, 254] },
            { id: 'gate-n', x: 920, y: 286, light: [929.5, 254] },
        ],
        anims: [
            {
                id: 'water', kind: 'water', rect: [49, 24, 223, 679], sheet: 'anims/water.png', frames: 4, frameMs: 240,
                mask: 'anims/water-mask.png',
                palette: { cycle: ['#20d8f8', '#40e8f8', '#98f8f8', '#00c0f8'], stepFromMask: 64, note: 'how the frames were baked' },
            },
            { id: 'flowers-00', kind: 'flowers', rect: [569, 412, 32, 20], sheet: 'anims/flowers-00.png', frames: 4, frameMs: 320 },
            { id: 'hedge-02', kind: 'bush', rect: [223, 337, 51, 23], sheet: 'anims/hedge-02.png', frames: 4, frameMs: 280 },
            { id: 'tree-51', kind: 'tree', rect: [400, 400, 64, 64], sheet: 'anims/tree-51.png', frames: 3, frameMs: 400 },
        ],
        colliders: [[32, 0, 56, 160], [104, 0, 376, 56], [223, 337, 51, 23]],
        stations: {
            gate: { x: 920, y: 316 }, board: { x: 864, y: 298 }, shop: { x: 283, y: 237 }, tmshop: { x: 299, y: 237 },
            storage: { x: 328, y: 484 }, bank: { x: 640, y: 262 }, party: { x: 392, y: 266 }, team: { x: 784, y: 262 },
            guild: { x: 476, y: 340 }, appraisal: { x: 648, y: 499 }, wareshop: { x: 856, y: 480 }, plot: { x: 60, y: 312 },
            visitor: { x: 504, y: 268 },
        },
        exits: { plot: [0, 292, 12, 44], north: [484, 0, 40, 16], south: [484, 688, 40, 16], gate: [908, 276, 36, 56] },
        sleeper: { species: '0143', x: 428, y: 470, facing: 'down', anim: 'Sleep' },
        masks: { water: 'masks/water.png' },
    };
}
