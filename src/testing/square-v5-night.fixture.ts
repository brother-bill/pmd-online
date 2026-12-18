import type { SquareV5Lamp, SquareV5Object, SquareV5Window } from '../app/features/town/scenes/hub-world/square-v5-contract';
import type { MapPoint } from '../app/core/scenes/district-kit/district-map';

/**
 * The live square-v5 contract's night, as parsed (`assets.tahatime.com/
 * feature/hub-world/square-v5/square-v5.json`, read 2026-11-22, and again on
 * 2026-12-18 after the H2 re-export, which moved no lamp, window or station
 * and added the guild stairs' banner): every lamp, every lit window, every
 * station point, and the objects the station lights hang on
 * (`square-v5-station-lights.ts`). The audit in
 * `square-v5-station-lights.spec.ts` lights the square from it. A re-export
 * that moves a lamp or a window leaves this snapshot behind: re-read the
 * contract and update it when one lands.
 */
export const SQUARE_V5_NIGHT_LAMPS: readonly SquareV5Lamp[] = [
    { id: 'w-bridge-n', x: 96.5, y: 286, light: { x: 105.5, y: 254 }, radius: 54, color: 0xffc070 },
    { id: 'w-bridge-s', x: 96.5, y: 393, light: { x: 105.5, y: 361 }, radius: 54, color: 0xffc070 },
    { id: 'w-hedge-s', x: 208.5, y: 393, light: { x: 217.5, y: 361 }, radius: 54, color: 0xffc070 },
    { id: 'w-storage-s', x: 384.5, y: 393, light: { x: 393.5, y: 361 }, radius: 54, color: 0xffc070 },
    { id: 'e-plaza-s', x: 592.5, y: 393, light: { x: 601.5, y: 361 }, radius: 54, color: 0xffc070 },
    { id: 'e-houses-n', x: 712.5, y: 286, light: { x: 721.5, y: 254 }, radius: 54, color: 0xffc070 },
    { id: 'e-guild-s', x: 824.5, y: 393, light: { x: 833.5, y: 361 }, radius: 54, color: 0xffc070 },
    { id: 'n-plaza-w', x: 463.5, y: 240, light: { x: 472.5, y: 208 }, radius: 54, color: 0xffc070 },
    { id: 'n-plaza-e', x: 543.5, y: 240, light: { x: 534.5, y: 208 }, radius: 54, color: 0xffc070 },
    { id: 's-plaza-e', x: 543.5, y: 440, light: { x: 534.5, y: 408 }, radius: 54, color: 0xffc070 },
    { id: 's-mid-w', x: 463.5, y: 552, light: { x: 472.5, y: 520 }, radius: 54, color: 0xffc070 },
    { id: 's-forest-e', x: 543.5, y: 664, light: { x: 534.5, y: 632 }, radius: 54, color: 0xffc070 },
    { id: 'gate-n', x: 920, y: 286, light: { x: 929.5, y: 254 }, radius: 54, color: 0xffc070 },
    { id: 'gate-s', x: 920, y: 393, light: { x: 929.5, y: 361 }, radius: 54, color: 0xffc070 },
];

export const SQUARE_V5_NIGHT_WINDOWS: readonly SquareV5Window[] = [
    { id: 'house-teal-l', building: 'house-teal', sheet: 'windows/house-teal-l.png', x: 359, y: 211, color: 0xf8b860, light: { x: 364.7, y: 218.6 }, radius: 32, footY: 256 },
    { id: 'house-teal-r', building: 'house-teal', sheet: 'windows/house-teal-r.png', x: 413, y: 211, color: 0xf8b860, light: { x: 418.3, y: 218.6 }, radius: 32, footY: 256 },
    { id: 'house-teal-door', building: 'house-teal', sheet: 'windows/house-teal-door.png', x: 385, y: 234, color: 0xf8b860, light: { x: 391.5, y: 238 }, radius: 30, footY: 256 },
    { id: 'house-green-l', building: 'house-green', sheet: 'windows/house-green-l.png', x: 606, y: 211, color: 0xf8b860, light: { x: 612.6, y: 218 }, radius: 33, footY: 256 },
    { id: 'house-green-r', building: 'house-green', sheet: 'windows/house-green-r.png', x: 661, y: 211, color: 0xf8b860, light: { x: 666.4, y: 218 }, radius: 33, footY: 256 },
    { id: 'house-green-door', building: 'house-green', sheet: 'windows/house-green-door.png', x: 633, y: 234, color: 0xf8b860, light: { x: 639.5, y: 238 }, radius: 30, footY: 256 },
    { id: 'house-orange-784-256-l', building: 'house-orange-784-256', sheet: 'windows/house-orange-784-256-l.png', x: 751, y: 187, color: 0xf8b860, light: { x: 756.7, y: 194.6 }, radius: 32, footY: 256 },
    { id: 'house-orange-784-256-r', building: 'house-orange-784-256', sheet: 'windows/house-orange-784-256-r.png', x: 805, y: 187, color: 0xf8b860, light: { x: 810.3, y: 194.6 }, radius: 32, footY: 256 },
    { id: 'house-orange-784-256-door', building: 'house-orange-784-256', sheet: 'windows/house-orange-784-256-door.png', x: 777, y: 234, color: 0xf8b860, light: { x: 783.5, y: 238 }, radius: 30, footY: 256 },
    { id: 'storage-body-eyes', building: 'storage-body', sheet: 'windows/storage-body-eyes.png', x: 317, y: 390, color: 0xf8b860, light: { x: 327.5, y: 399.3 }, radius: 41, footY: 474 },
    { id: 'storage-body-mouth', building: 'storage-body', sheet: 'windows/storage-body-mouth.png', x: 297, y: 448, color: 0xf8b860, light: { x: 327.5, y: 462.9 }, radius: 82, footY: 474 },
    { id: 'dome-body-arcade', building: 'dome-body', sheet: 'windows/dome-body-arcade.png', x: 615, y: 395, color: 0xf8b860, light: { x: 648.5, y: 411.1 }, radius: 64, footY: 472 },
    { id: 'dome-body-door', building: 'dome-body', sheet: 'windows/dome-body-door.png', x: 637, y: 443, color: 0xf8b860, light: { x: 648.5, y: 456.1 }, radius: 54, footY: 472 },
    { id: 'guild-ampharos-l', building: 'guild-ampharos', sheet: 'windows/guild-ampharos-l.png', x: 730, y: 437, color: 0xf8b860, light: { x: 735.5, y: 444.6 }, radius: 32, footY: 472 },
    { id: 'guild-ampharos-r', building: 'guild-ampharos', sheet: 'windows/guild-ampharos-r.png', x: 778, y: 437, color: 0xf8b860, light: { x: 783.5, y: 444.6 }, radius: 30, footY: 472 },
    { id: 'guild-ampharos-orb', building: 'guild-ampharos', sheet: 'windows/guild-ampharos-orb.png', x: 752, y: 368, color: 0xff7a40, light: { x: 759.9, y: 376.1 }, radius: 44, footY: 472 },
];

export const SQUARE_V5_NIGHT_STATIONS: Readonly<Record<string, MapPoint>> = {
    gate: { x: 920, y: 316 },
    board: { x: 864, y: 298 },
    shop: { x: 283, y: 237 },
    tmshop: { x: 299, y: 237 },
    storage: { x: 328, y: 484 },
    bank: { x: 640, y: 262 },
    party: { x: 392, y: 266 },
    team: { x: 784, y: 262 },
    guild: { x: 760, y: 479 },
    appraisal: { x: 648, y: 499 },
    wareshop: { x: 856, y: 454 },
    plot: { x: 60, y: 312 },
    visitor: { x: 504, y: 268 },
};

export const SQUARE_V5_NIGHT_OBJECTS: readonly SquareV5Object[] = [
    { id: 'house-teal', sheet: 'objects/house-teal.png', x: 347, y: 143, footY: 256 },
    { id: 'house-green', sheet: 'objects/house-green.png', x: 595, y: 143, footY: 256 },
    { id: 'house-orange-784-256', sheet: 'objects/house-orange-784-256.png', x: 739, y: 119, footY: 256 },
    { id: 'yard-256-248', sheet: 'objects/yard-256-248.png', x: 255, y: 247, footY: 260 },
    { id: 'board', sheet: 'objects/board.png', x: 839, y: 244, footY: 279 },
    { id: 'counter-bank', sheet: 'objects/counter-bank.png', x: 611, y: 267, footY: 288 },
    { id: 'counter-team', sheet: 'objects/counter-team.png', x: 755, y: 267, footY: 288 },
    { id: 'lamp-w-hedge-s-208-393', sheet: 'objects/lamp-w-hedge-s-208-393.png', x: 200, y: 339, footY: 388 },
    { id: 'dome-body', sheet: 'objects/dome-body.png', x: 597, y: 362, footY: 472 },
    { id: 'dome-counter', sheet: 'objects/dome-counter.png', x: 604, y: 471, footY: 524 },
    { id: 'stall-back', sheet: 'objects/stall-back.png', x: 829, y: 422, footY: 449 },
    { id: 'stall-counter', sheet: 'objects/stall-counter.png', x: 831, y: 448, footY: 472 },
    { id: 'guild-portal-banner', sheet: 'objects/guild-portal-banner.png', x: 908, y: 400, footY: 449 },
];
