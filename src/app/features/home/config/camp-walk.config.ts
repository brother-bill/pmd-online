import type { CampId } from '../../../shared/config/camp-id';
import type { SceneryKind } from '../../../shared/config/model-registry';
import { LEADER_WORLD } from './model-scale.config';

/**
 * What a walker bumps into on a base camp (owner 2026-12-21: "we should be
 * able to walk through shrubs/bushes or step over rocks or other objects if
 * they are small height").
 *
 * ONE rule, read off what is DRAWN: a thing is solid when its top stands
 * more than `solidAboveL` leader heights over the ground it is on. Anything
 * lower is walked over, the walker stepping up on it (`campStepLift`).
 * `kinds` holds the exceptions, for a kind whose height says the wrong thing:
 * a plant taller than that is still walked THROUGH, a fence lower than that
 * still marks an edge.
 *
 * The ground itself has the same rule: a map wall is solid where the camp
 * draws a bank, water, a drop or something tall, and open where it draws
 * level lawn. `src/testing/camp-walk-ground.ts` works all of it out from the
 * map, the heightmap and the scenery rows, and
 * `pnpm run emit:camp-walk-ground` freezes the answer in
 * `camp-walk-ground.generated.ts`, which the plot stands up.
 */
export const CAMP_WALK = {
    /** A top at or under this many leader heights over its ground is walked over: 0.4 (0.375 world units, 12 texels), about a Pokémon's knee. */
    solidAboveL: 0.4,
    /** Kinds the height does not decide. Plants are walked through at any height a bush has. */
    kinds: {
        bush_round: 'walk',
        bush_leafy: 'walk',
        flower_bush: 'walk',
        fern: 'walk',
        grass_clump: 'walk',
        mushroom_cluster: 'walk',
        canyon_shrub: 'walk',
        rail_fence: 'solid',
        torch_post: 'solid',
    } satisfies Partial<Record<SceneryKind, 'walk' | 'solid'>> as Partial<Record<SceneryKind, 'walk' | 'solid'>>,
    /** Painting px of the map's own edge that never opens: nobody walks off the painting. */
    edgePx: 16,
    /** Painting px of dry ground a wall keeps beside water or a drop. */
    shorePx: 8,
    /**
     * The foot of the woods: how far (painting px) past its level lawn a
     * camp lets a walker up its tree bank, among the bushes, mushrooms and
     * low rocks that stand there, on ground no steeper than `slope` (rise over
     * run). Trunks, boulders and torches hold their own foot. The two wooded
     * camps alone: elsewhere the bank is rock, ice or a mesa's wall.
     */
    bank: { px: { forest: 48, spring: 40 } as Partial<Record<CampId, number>>, slope: 1 },
    /** The share of a trunk's or a boulder's widest reach near the ground that holds a walker: its foot, not its root tips. */
    trunkFoot: 0.7,
    /**
     * Stretches of a camp's walls (painting px) that hold though level lawn is
     * drawn there: the Spring's north half, round its pool, is the woods the
     * falls stand in, never the camp.
     */
    closed: {
        spring: [{ x: 0, y: 0, w: 600, h: 312 }],
    } as Partial<Record<CampId, readonly { readonly x: number; readonly y: number; readonly w: number; readonly h: number }[]>>,
    /**
     * The step up onto a low solid: `rise` of its height at its middle,
     * eased in from `reachPx` outside its foot to `flat` of the foot's half
     * width.
     */
    step: { rise: 0.9, reachPx: 6, flat: 0.45 },
} as const;

/** Does a landscape piece stop the walker? `top` is its highest point over the ground under it, world units. */
export function campPieceSolid(kind: SceneryKind, top: number): boolean {
    const named = CAMP_WALK.kinds[kind];
    return named ? named === 'solid' : top > CAMP_WALK.solidAboveL * LEADER_WORLD;
}
