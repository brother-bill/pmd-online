import { SEA_SHEET } from './landing-water';

/**
 * The Landing's pictures on the CDN (`feature/landing/v2/`, packed by
 * `scripts/landing-v2/pack.py`; the painting is the map's own `image`).
 * Keyed under the map's own prefix, so they leave memory with the map.
 */
const art = (name: string) => ({ key: `DistrictSouthScene:${name.replace(/\..*$/, '')}`, path: 'feature/landing/v2/${name}' });

export const LANDING_GROUND = 'feature/landing/v2/ground.png';

export const LANDING_ART = {
    /** Everything that stands: palms, trees, flowers, rocks, ruins, lamps, the pier and the island. */
    sprites: art('feature/landing/v2/sprites.png'),
    /** What the sea's shader reads. */
    sea: art('feature/landing/v2/sea.webp'),
    /** …and what it reads at night only. */
    seaNight: art('feature/landing/v2/sea-night.webp'),
    /** Where open water is: no light on the ground reaches it. */
    seaMask: art('feature/landing/v2/sea-mask.png'),
    /** The sea for a device without the shader. */
    seaSheet: { ...art('feature/landing/v2/sea-frames.png'), frame: { frameWidth: SEA_SHEET.frameWidth, frameHeight: SEA_SHEET.frameHeight } },
} as const;
