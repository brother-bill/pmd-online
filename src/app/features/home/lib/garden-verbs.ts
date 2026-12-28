import type { FlowerStage } from '../../../shared/config/flower-genetics';
import { dirToDelta } from '../../../shared/lib/grid/grid-util';
import type { Cell, PlacementReason } from '../../../shared/lib/home-layout/placement';
import type { Direction8 } from '../../../shared/types/grid';
import type { GardenToolRefusal } from '../services/garden.service';

/**
 * The flower bed's walk-up verbs (v2, doc 31 §2.4) — a PURE module.
 *
 * A flower bed declares one verb, `water`. With v2 a press on a flower can
 * do more, so the scene asks which: Water, Pick when it is in bloom, Dig up
 * with a Shovel (or Put in a seed bag, on a seed), and Compost when the bag
 * holds some. This file decides WHICH verbs a flower offers and what each
 * refusal says; `plot.scene.ts` does them.
 */

export type FlowerVerb = 'water' | 'pick' | 'dig' | 'bag' | 'compost';

/** Each verb's label, spelled out so the story-key validator can read it. */
export const FLOWER_VERB_KEYS: Readonly<Record<FlowerVerb, string>> = {
    water: 'story.home.interact.verb.water',
    pick: 'story.home.garden.verb.pick',
    dig: 'story.home.garden.verb.dig',
    bag: 'story.home.garden.verb.bag',
    compost: 'story.home.garden.verb.compost',
};

/** Each verb's success line (Water has none: its drops, splash and the wet, sparkling bed say it). */
export const FLOWER_VERB_DONE_KEYS: Readonly<Record<Exclude<FlowerVerb, 'water'>, string>> = {
    pick: 'story.home.garden.done.pick',
    dig: 'story.home.garden.done.dig',
    bag: 'story.home.garden.done.bag',
    compost: 'story.home.garden.done.compost',
};

/** What the bag holds that changes the menu. */
export interface FlowerVerbTools {
    shovel: boolean;
    compost: boolean;
}

/**
 * The verbs a flower at `stage` offers, in the order they are listed:
 * Water always, Pick on a bloom, then the Shovel's verb (a seed goes into a
 * seed bag, anything grown is dug up whole), then Compost.
 */
export function flowerVerbs(stage: FlowerStage, tools: FlowerVerbTools): FlowerVerb[] {
    const verbs: FlowerVerb[] = ['water'];
    if (stage === 'bloom') verbs.push('pick');
    if (tools.shovel) verbs.push(stage === 'seed' ? 'bag' : 'dig');
    if (tools.compost) verbs.push('compost');
    return verbs;
}

/**
 * Every garden refusal that is not a placement reason. Listed (not derived)
 * so `i18n-keys.spec.ts` can hold `story.home.garden.refused.*` to the
 * union.
 */
export const GARDEN_REFUSALS = [
    'visiting', 'no-shovel', 'no-compost', 'unavailable', 'not-a-flower', 'not-in-bloom',
    'nothing-to-speed', 'already-composted', 'not-weeds', 'not-a-seed', 'bag-full',
    'no-seed-bag', 'no-visitor',
] as const satisfies readonly Exclude<GardenToolRefusal, PlacementReason>[];

const GARDEN_REFUSAL_SET: ReadonlySet<string> = new Set(GARDEN_REFUSALS);

/**
 * The line a refused garden verb says: its own under
 * `story.home.garden.refused.*`, or the editor's for a placement reason
 * (a dug-up flower set down where nothing may go).
 */
export function gardenRefusalKey(reason: GardenToolRefusal): string {
    return GARDEN_REFUSAL_SET.has(reason)
        ? `story.home.garden.refused.${reason}`
        : `story.home.editor.blocked.${reason}`;
}

/** The placement reasons the yard has words of its own for; the house's speak of a room. */
const YARD_REASONS: ReadonlySet<string> = new Set(['out-of-bounds', 'slots-full', 'not-your-ground']);

/** `gardenRefusalKey` in the yard. */
export function yardRefusalKey(reason: GardenToolRefusal): string {
    return YARD_REASONS.has(reason) ? `packRooms.yard.beds.trouble.${reason}` : gardenRefusalKey(reason);
}

/**
 * The gold of the outline round the cells a carried flower would be planted
 * on: the 2D scene's rectangle (`PlotScene.updateDigPrompt`) and the 3D
 * room's (`Home3dDigOutline`) are both drawn in it.
 */
export const DIG_MARKER_COLOUR = 0xffe27a;

/**
 * Where a dug-up flower would be set down: the bed's anchor (top-left cell)
 * so that its footprint lies on the cell in FRONT of the walker, in the
 * direction they face, and reaches away from them. Centred across the
 * facing direction (rounded toward the top-left on an even width), so a
 * 2×2 bed carried down the screen lands under the walker's feet column.
 */
export function digTargetCell(standing: Cell, facing: Direction8, footprint: { w: number; h: number }): Cell {
    const delta = dirToDelta(facing);
    const front = { x: standing.x + delta.x, y: standing.y + delta.y };
    const along = (at: number, d: number, size: number): number =>
        d === 0 ? at - Math.floor((size - 1) / 2) : d > 0 ? at : at - (size - 1);
    return { x: along(front.x, delta.x, footprint.w), y: along(front.y, delta.y, footprint.h) };
}
