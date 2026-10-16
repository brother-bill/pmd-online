import type { HomeZoneBatch } from './home-zone-row';

/**
 * The twenty home zones offered before the map batches (#2613): the friend
 * area of every partner the deed can hand out and of every species those
 * partners evolve into, plus the primary-type fallback zones. Safari and the
 * original fourteen keep their order; the six authored fallback maps follow
 * them. Nothing is ever appended here — a new home is a row in its batch.
 */
export const CORE = {
    offered: [
        { id: 'safari', water: false, spawn: { x: 440, y: 260 }, width: 480, height: 336 },
        { id: 'beau-plains', water: false, spawn: { x: 432, y: 232 }, width: 480, height: 311 },
        { id: 'darkness-ridge', water: false, spawn: { x: 408, y: 88 }, width: 456, height: 312 },
        { id: 'dragon-cave', water: false, spawn: { x: 368, y: 272 }, width: 456, height: 312 },
        { id: 'energetic-forest', water: false, spawn: { x: 316, y: 216 }, width: 480, height: 336 },
        { id: 'mt-cleft', water: false, spawn: { x: 400, y: 96 }, width: 480, height: 336 },
        { id: 'mt-deepgreen', water: false, spawn: { x: 344, y: 272 }, width: 504, height: 336 },
        { id: 'mt-discipline', water: false, spawn: { x: 384, y: 192 }, width: 476, height: 334 },
        { id: 'overgrown-forest', water: false, spawn: { x: 312, y: 216 }, width: 480, height: 312 },
        { id: 'peanut-swamp', water: true, spawn: { x: 296, y: 208 }, width: 528, height: 336 },
        { id: 'rub-a-dub-river', water: true, spawn: { x: 264, y: 296 }, width: 480, height: 336 },
        { id: 'scorched-plains', water: false, spawn: { x: 408, y: 216 }, width: 456, height: 336 },
        { id: 'transform-forest', water: false, spawn: { x: 282, y: 224 }, width: 460, height: 309 },
        { id: 'turtleshell-pond', water: true, spawn: { x: 448, y: 312 }, width: 480, height: 336 },
        { id: 'frigid-cavern', water: false, spawn: { x: 432, y: 160 }, width: 480, height: 360 },
        { id: 'poison-swamp', water: false, spawn: { x: 368, y: 192 }, width: 456, height: 336 },
        { id: 'flyaway-forest', water: false, spawn: { x: 304, y: 184 }, width: 456, height: 312 },
        { id: 'sky-blue-plains', water: false, spawn: { x: 360, y: 220 }, width: 456, height: 336 },
        { id: 'boulder-cave', water: false, spawn: { x: 304, y: 328 }, width: 504, height: 360 },
        { id: 'magnetic-quarry', water: false, spawn: { x: 384, y: 200 }, width: 480, height: 240 },
    ],
    pending: [],
} as const satisfies HomeZoneBatch;
