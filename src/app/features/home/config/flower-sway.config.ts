import { packFlowers } from '../../../shared/config/pack-flowers.config';
import { BALANCE } from '../../../shared/config/balance.config';
import type { FlowerSpecies } from '../../../shared/config/flower-genetics';
import type { FlowerLeanRange } from '../lib/flower-pose-fit';

/**
 * How a flower model sways in the camp's 3D view (`lib/flower-sway.ts`,
 * `view-3d/camp/camp-3d-flower-sway.ts`): each head leans across the wind
 * about its own pivot, out of step with every other head. The sprout, which
 * has no head, leans as a whole about its feet.
 *
 * A lean is in degrees about the head's Z axis through its pivot (three's
 * `rotateZ`): a positive lean tips the top toward -X. One plane on purpose.
 * The camera looks along -Z, so a lean across X is the one it sees, and a
 * lean toward Z would push the forward-facing heads, which already reach
 * the cell's front and back edges, out of the cell (measured 2026-11-19: at
 * a 2 degree lean in any direction, eight species left the cell; across X
 * alone, ten heads need a narrower range and every other head takes 6).
 */
export const FLOWER_SWAY = {
    /** A head's own period, ms: the 2D bed's tempo (`BALANCE.plantSway.flower`), so both views sway alike. */
    periodMs: BALANCE.plantSway.flower.periodMs,
    /** A bloom's half-swing, degrees, drawn per head. The camp's gust scales it by 0.3 to 1. */
    degrees: { min: 3, max: 6 },
    /** A bud sways this share of a bloom's swing. */
    budFactor: 0.5,
    /**
     * The sprout leans as a whole, sheared about its feet: this share of a
     * bloom's swing. Its leaves are low and its soil never moves.
     */
    sproutFactor: 0.6,
    /** The second, quicker wobble on top of a head's own swing: its share, and its rate against the first. */
    flutter: { share: 0.25, rate: 2.3 },
} as const;

/** A head's full range: what a head not listed below takes. */
export const FLOWER_LEAN_DEFAULT: FlowerLeanRange = [-FLOWER_SWAY.degrees.max, FLOWER_SWAY.degrees.max];

/**
 * The heads whose petals reach the cell's side edge at rest, or near it, and
 * so may lean only part of the way toward it (degrees, `[toward +X, toward
 * -X]`): a head swings inside its range, so one that touches an edge swings
 * from rest inward and back. Each range is the widest one, in quarter
 * degrees, that `flowerSwayFaults` passes over the stored hulls
 * (`flower-model-bounds.generated.ts`), and `pnpm run measure:flower-models`
 * prints it after a re-export. A species or head not listed takes
 * `FLOWER_LEAN_DEFAULT`.
 */
export const FLOWER_LEAN_ROWS: Readonly<Partial<Record<FlowerSpecies, Readonly<Record<string, FlowerLeanRange>>>>> = {
    daisy: { head_3: [-1, 6] },
    pansy: { head: [-6, 2.75], head_2: [-1.25, 6] },
    lily: { head: [-6, 0.5] },
    // A wide disc that spans the cell: it barely sways.
    sunflower: { head: [-1.25, 1.25] },
    cosmos: { head_2: [-4, 6], head_3: [-6, 3.25] },
    windflower: { head: [-6, 1.75], head_2: [-3.75, 6] },
    bellflower: { head_2: [-6, 0.5] },
    gracidea: { head: [-6, 1.5], head_2: [-5.25, 6] },
};

/** The same for the pack flowers (`pack-flowers.config.ts`). */
export const PACK_LEAN_ROWS: Readonly<Partial<Record<FlowerSpecies, Readonly<Record<string, FlowerLeanRange>>>>> = {
    daisy: { head: [-1.75, 6] },
    orchid: { head: [-6, 2.5], head_4: [-6, 4] },
};

/** The range this head leans in. */
export function flowerLeanRange(species: FlowerSpecies | undefined, head: string, pack = packFlowers()): FlowerLeanRange {
    const rows = pack && species !== 'gracidea' ? PACK_LEAN_ROWS : FLOWER_LEAN_ROWS;
    return (species === undefined ? undefined : rows[species]?.[head]) ?? FLOWER_LEAN_DEFAULT;
}
