import type { FlowerSpecies } from '../../../shared/config/flower-genetics';
import { packFlowers } from '../../../shared/config/pack-flowers.config';
import type { FlowerPose } from '../lib/flower-pose-fit';

/**
 * How each species' 3D model poses for a bud and a wilt (the art order's
 * §3): every species ships one bloom model, and its bud and wilt are that
 * model with each of its head nodes posed (`poseFlowerHead`). A bud scales
 * every head toward its pivot by `budScale` and raises it by `budLift`
 * (file units, so 0.1 is 0.05 world units on the cell the library halves it
 * to); a wilt tips every head forward (toward +Z, the camera) by
 * `wiltDegrees`.
 *
 * A row lists only what differs from the default. The defaults are the
 * values every species shared before the table: 35 degrees, 15 on a species
 * with several heads (`CLUSTER`, so the heads do not swing through the
 * leaves), and a bud head at 0.4 of the bloom's.
 *
 * Every row is held by `flower-pose.config.spec.ts` to the rule in
 * `flower-pose-fit.ts` (no petal below the ground or outside the cell at a
 * wilt, a bud sitting on its stem), over the numbers
 * `scripts/measure-flower-models.ts` stores from the CDN's phone-tier files
 * (`flower-model-bounds.generated.ts`). After a re-export, run that script:
 * it rewrites the numbers and prints the pose each species needs.
 */

export const FLOWER_POSE_DEFAULT: FlowerPose = { wiltDegrees: 35, budScale: 0.4, budLift: 0 };

/** A species with several heads on one plant tips less by default. */
export const FLOWER_POSE_CLUSTER: FlowerPose = { ...FLOWER_POSE_DEFAULT, wiltDegrees: 15 };

/** The species posed as a cluster unless their row says otherwise. */
export const FLOWER_CLUSTER_SPECIES: readonly FlowerSpecies[] = [
    'daisy', 'cosmos', 'pansy', 'gracidea', 'windflower', 'tulip', 'lavender', 'bellflower',
];

/**
 * Each species' differences from its default, chosen against the files
 * measured on the date in `FLOWER_MODEL_BOUNDS_MEASURED`.
 */
export const FLOWER_POSE_ROWS: Readonly<Partial<Record<FlowerSpecies, Partial<FlowerPose>>>> = {
    // Forward-facing heads: the stalk meets the head at the middle of its
    // disc, above the pivot at the base of its petals, so a bud is raised
    // onto the stalk's end, each head by its own.
    daisy: { budLiftByHead: { head: 0.18, head_2: 0.13, head_3: 0.21 } },
    pansy: { budLiftByHead: { head: 0.3, head_2: 0.24, head_3: 0.12, head_4: 0.35 } },
    cosmos: { budLiftByHead: { head: 0.13, head_2: 0.05, head_3: 0.06 } },
    gracidea: { budLiftByHead: { head: 0.27 } },
    poppy: { wiltDegrees: 31, budLift: 0.21 },
    // The petals hang below where the flower meets its stalk (the stem mesh
    // still carries the receptacle inside the head), so a bud sits up there.
    lily: { wiltDegrees: 34, budLift: 0.31 },
    hyacinth: { budLift: 0.3 },
    hibiscus: { budLift: 0.07 },
    orchid: { budLift: 0.07 },
    lotus: { budLift: 0.05 },
    rose: { budLift: -0.01 },
    // A wide disc facing the camera: a full wilt swings it past the cell's front edge.
    sunflower: { wiltDegrees: 28 },
};

/** The same for the pack flowers (`pack-flowers.config.ts`), measured with `--pack`. */
export const PACK_POSE_ROWS: Readonly<Partial<Record<FlowerSpecies, Partial<FlowerPose>>>> = {
    // One big flower low over its leaves: it grays where it stands.
    daisy: { wiltDegrees: 3 },
    lavender: { wiltDegrees: 15, budLiftByHead: { head_3: 0.12 } },
    hyacinth: { wiltDegrees: 15, budScale: 0.6 },
    bellflower: { wiltDegrees: 15 },
    orchid: { wiltDegrees: 33 },
};

/** The pose a species' bud and wilt take. */
export function flowerPoseFor(species: FlowerSpecies | undefined, pack = packFlowers()): FlowerPose {
    if (species === undefined) return FLOWER_POSE_DEFAULT;
    if (pack && species !== 'gracidea') return { ...FLOWER_POSE_DEFAULT, ...PACK_POSE_ROWS[species] };
    const base = FLOWER_CLUSTER_SPECIES.includes(species) ? FLOWER_POSE_CLUSTER : FLOWER_POSE_DEFAULT;
    return { ...base, ...FLOWER_POSE_ROWS[species] };
}
