import type { DistrictAnimLayer } from '../../app/core/scenes/district-kit/district-map';

/** A painted strip as a map carries it: the first Landing's sea. */
export const PAINTED_SEA_STRIP: DistrictAnimLayer = {
    name: 'Water',
    sheet: 'BeachWaves',
    sheetSize: [504, 1440],
    region: { x: 0, y: 432, w: 504, h: 144 },
    texOffset: { dx: 0, dy: -432 },
    frames: 10,
    frameLength: 10,
    image: 'feature/district/beach-waves.png',
};
