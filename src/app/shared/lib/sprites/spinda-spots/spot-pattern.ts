import { mulberry32 } from '@singularity/pmd-contracts';

/**
 * A Spinda's spots from its seed (doc 94 §5): five spots on the head's
 * sphere, in head-local space. x points to Spinda's left (screen right from
 * the front), y up and z out of the face toward the camera.
 *
 * Pure: no Phaser, three.js or DOM. Phaser (`PokemonSpriteManager`),
 * three.js (`PmdSpriteSheets`), the DOM (portraits, the emote strip) and
 * node scripts all call it.
 */

export type Vec3 = readonly [number, number, number];

/** One spot on the head's sphere: its center, the tangent frame there, its angular radius and its edge's wobble. */
export interface Spot {
    /** The spot's center, a unit vector. */
    c: Vec3;
    /** East at the center (toward Spinda's left, round the head). */
    e1: Vec3;
    /** North at the center. */
    e2: Vec3;
    /** Angular radius, radians. */
    r: number;
    /** Three harmonics of the edge as (amplitude, phase) pairs: the edge is `r * (1 + Σ a cos(k θ + φ))`. */
    wobble: readonly number[];
}

/** The largest seed (doc 94 §7: a roster `spotSeed` is 1..0xFFFFFFFF; 0 means SpriteCollab's own art). */
export const SPOT_SEED_MAX = 0xffffffff;

/** A seed that paints a pattern: a whole number from 1 to `SPOT_SEED_MAX`. 0 (stock art) and anything else is not one. */
export function isSpotSeed(seed: unknown): seed is number {
    return typeof seed === 'number' && Number.isInteger(seed) && seed >= 1 && seed <= SPOT_SEED_MAX;
}

/**
 * Where each of the four face spots sits with every nibble at 7.5
 * (longitude positive toward Spinda's left, latitude positive up, radians),
 * and its base angular radius. Gen III's four spots in the same order: two
 * on the crown, two round the eyes.
 */
export const SPOT_BASES: readonly { lon: number; lat: number; r: number }[] = [
    { lon: -0.45, lat: 0.75, r: 0.5 },
    { lon: 0.5, lat: 0.7, r: 0.46 },
    { lon: -0.8, lat: 0.1, r: 0.42 },
    { lon: 0.8, lat: 0.05, r: 0.42 },
];

/** How far one nibble step moves a face spot (radians): ±0.45 across, ±0.375 up and down. */
export const SPOT_STEP = { lon: 0.06, lat: 0.05 } as const;

/**
 * The fifth spot, on the back of the head. SpriteCollab draws one there and
 * Gen III never showed a back; without it all three back views would be
 * plain fur on every Spinda. Its place spreads `spreadLon` and `spreadLat`
 * wide round (`lon`, `lat`).
 */
export const NAPE_SPOT = { lon: Math.PI, lat: 0.3, r: 0.5, spreadLon: 0.9, spreadLat: 0.5 } as const;

/** Every spot's radius is its base times a factor in [SIZE_MIN, SIZE_MIN + SIZE_SPAN). */
const SIZE_MIN = 0.85;
const SIZE_SPAN = 0.3;
/** The edge's three harmonics: amplitude up to 0.16 / k for harmonic k. */
const WOBBLE_AMPLITUDE = 0.16;
/**
 * The furthest a wobbled edge reaches, as a multiple of `r`: 1 plus every
 * harmonic's largest amplitude (0.16 + 0.08 + 0.053).
 */
export const SPOT_EDGE_MAX = 1 + WOBBLE_AMPLITUDE * (1 + 1 / 2 + 1 / 3);

const unit = (lon: number, lat: number): Vec3 => [Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)];

function spotAt(lon: number, lat: number, r: number, rng: () => number): Spot {
    const wobble: number[] = [];
    for (let k = 1; k <= 3; k++) wobble.push((WOBBLE_AMPLITUDE / k) * rng(), rng() * Math.PI * 2);
    return {
        c: unit(lon, lat),
        e1: [Math.cos(lon), 0, -Math.sin(lon)],
        e2: [-Math.sin(lon) * Math.sin(lat), Math.cos(lat), -Math.cos(lon) * Math.sin(lat)],
        r,
        wobble,
    };
}

/**
 * A seed's five spots, or none for a seed that is not one (`isSpotSeed`).
 *
 * The four face spots follow Gen III's rule on a sphere: byte i of the seed
 * places spot i, its low nibble across and its high nibble down, sixteen
 * steps each, so every one of the 2^32 seeds is a distinct placement. The
 * nape spot's place, and every spot's size and edge wobble, come from
 * `mulberry32(seed)`: nothing beyond the seed is saved.
 */
export function spotsOf(seed: number): Spot[] {
    if (!isSpotSeed(seed)) return [];
    const rng = mulberry32(seed >>> 0);
    const spots = SPOT_BASES.map((base, i) => {
        const byte = (seed >>> (8 * i)) & 0xff;
        const lon = base.lon + ((byte & 15) - 7.5) * SPOT_STEP.lon;
        const lat = base.lat - ((byte >> 4) - 7.5) * SPOT_STEP.lat;
        return spotAt(lon, lat, base.r * (SIZE_MIN + SIZE_SPAN * rng()), rng);
    });
    const lon = NAPE_SPOT.lon + (rng() - 0.5) * NAPE_SPOT.spreadLon;
    const lat = NAPE_SPOT.lat + (rng() - 0.5) * NAPE_SPOT.spreadLat;
    spots.push(spotAt(lon, lat, NAPE_SPOT.r * (SIZE_MIN + SIZE_SPAN * rng()), rng));
    return spots;
}

/**
 * The same spots seen in a mirror (x negated): the pattern a LEFT facing
 * would need to look like a flipped RIGHT one. The game never paints it (a
 * left facing shows Spinda's own left side); the specs use it to prove the
 * two sides of one head agree.
 */
export function mirrorSpots(spots: readonly Spot[]): Spot[] {
    const flip = (v: Vec3): Vec3 => [-v[0], v[1], v[2]];
    // The tangent frame flips with it, so a mirrored point reads the same angle round the center: the wobble is unchanged.
    return spots.map(s => ({ ...s, c: flip(s.c), e1: flip(s.e1), e2: flip(s.e2) }));
}
