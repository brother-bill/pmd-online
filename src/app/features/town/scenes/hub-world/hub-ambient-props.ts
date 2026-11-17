/**
 * Pokémon Square's ambient props (design doc 30 §3.2, ticket A6).
 *
 * Flowers around the stations, a shimmer on the pond, a gust at the dungeon
 * gate and the assembly signpost by the Play Together post — scenery with no
 * behaviour: nothing here collides, blocks, or can be walked up to. That is
 * the whole reason it is a data table and not scene code.
 *
 * COORDINATES are read off the live map the same way every station's are
 * (the `?debug` click logger), and then held to the shipped obstacle layer by
 * `hub-ambient-props.spec.ts`: a ground prop may not stand inside a collider
 * (a flower growing through a roof), a water prop must, and none of them may
 * sit close enough to a station to cover its NPC or its label. Re-run
 * `pnpm run emit:map-obstacles hub` when the map is re-cut and that spec re-judges
 * every one of them.
 *
 * A bed marks a COUNTER, not a keeper — which is what decides where one goes
 * when a station moves districts (doc 32 §3): the beds that flanked the
 * north-west stall stayed when two of its four Kecleons left, and the ones
 * that flanked stations now standing on other maps followed the counters
 * rather than the Pokémon. The owner's 2026-09-15 corrections brought two
 * counters home (the TM Kecleon to the north-west stall, Chansey's register
 * to the east road) and the same rule brought their beds with them.
 *
 * `sheet` is the `objects/manifest.json` key; its rate lives in
 * ANIMATED_OBJECTS and its frame count in the manifest.
 */

import {
    DISTRICT_DEPTHS,
    districtActorDepth,
    districtPropDepth,
    WALKER_FEET_DY,
} from '../../../../core/scenes/district-kit/district-plumbing';

export interface HubAmbientProp {
    /** `objects/manifest.json` key — must be an ANIMATED strip. */
    sheet: string;
    x: number;
    y: number;
    /**
     * `water` props are meant to sit on the river/pond, which IS a collider;
     * `ground` props must be clear of every collider. The spec judges them
     * by this, so it can never be a silent exemption.
     */
    over: 'ground' | 'water';
    /**
     * A FIXED render depth, opting this prop out of the row sort below.
     * Below the station labels (50) and the above-player art (30). Nothing in
     * the square uses one — a prop that does not sort by its row is a prop a
     * player can be drawn under while standing below it, which is the bug W1
     * fixed.
     */
    depth?: number;
    alpha?: number;
    /**
     * This prop deliberately stands ON a station rather than beside it (the
     * gate's updraft is the gate). Scenery is otherwise kept clear of the
     * stations so it cannot cover an NPC or a label, and this is the one
     * exemption — written down, per prop, so it can never be a silent one.
     */
    marks?: string;
}

/**
 * The square's scenery band.
 *
 * The names below are the SQUARE's spelling of the one outdoor y-sort
 * rule, which lives in `district/district-plumbing.ts` — W1 wrote it here
 * first, for flower beds; W8 moved it down a level because the station
 * keepers, the map's own townsfolk and a teammate's ghost have to sort in the
 * very same band ("im standing in front of a pokemon but my sprite appears
 * underneath it", owner 2026-09-20), and a base-class scene cannot reach up
 * into `hub-world/` for the rule that decides that.
 *
 * Kept as aliases rather than rewritten at every call site: the plot's yard
 * (`yard-set.ts`) and this module's own spec are both written in them, and
 * one rule under two names beats two rules.
 */
export const AMBIENT_DEPTH = DISTRICT_DEPTHS.actor;

/**
 * Depth for one ambient prop, from the row its art stands on (owner playtest
 * 2026-09-15: "I am appearing underneath flowers around the kecleon shop").
 *
 * The beds drew at a FLAT `AMBIENT_DEPTH` of 25 and the walker at
 * `DISTRICT_DEPTHS.player` of 10, so every flower in the square was in front
 * of the leader — including the ones they were standing below. The yard
 * already had the answer (doc 31 §2.3, D2): a band refined by the row a thing
 * STANDS on, so a prop below you is in front of you and one above you is
 * behind you. This is that rule in world pixels rather than room cells.
 */
export const ambientPropDepth = districtPropDepth;

/** Depth for the walker, on the props' own scale. */
export const ambientWalkerDepth = districtActorDepth;

/**
 * The walking sprite's `y` to its FEET — `WALKER_FEET_DY`, re-exported.
 *
 * `HubWorldPlayer` puts a 16×16 Arcade body at offset (8,16) on a 32×32 frame
 * drawn from its centre, so the part of the leader standing on the ground runs
 * from `sprite.y` to `sprite.y + 16`. The same measurement
 * `src/testing/station-reach.ts` takes one step further down: it wants the
 * body's centre (+8), this wants its bottom.
 */
export { WALKER_FEET_DY };

/**
 * The beds, one strip per spot so the square is not five copies of the same
 * flower. Each prop's index in this list is its animation PHASE, so the beds
 * are out of step with each other without a random draw anywhere.
 */
export const HUB_AMBIENT_PROPS: readonly HubAmbientProp[] = [
    // The north-west market stall. Two brothers left it in doc 32 §3 (the
    // mega stones north with H2, the wares west with H4) and two keep it
    // again since the owner's 2026-09-15 playtest brought the TM counter
    // back. It had three beds; the yellow (294,272) and the red (333,267)
    // south of the TM counter stood on the painted fence there, and the
    // owner cut both (2026-10-13). The west one stands on open grass.
    { sheet: 'Flowers_Town_3.Flip', x: 240, y: 245, over: 'ground' },
    // …and a fourth, on the path at the stall's north-west shoulder. This is
    // the bed H4 sent to the south-east stall WITH the TM counter (it was the
    // quiz tent's before that, and the quiz tent is on the Guild Grounds).
    // The counter came home; the bed follows it, because a bed marks a
    // counter — leaving it behind would have left it decorating a painted
    // stall with nobody behind it, which is exactly the state H4 re-homed it
    // out of.
    { sheet: 'Flowers_Town_5.Flip', x: 245, y: 208, over: 'ground' },
    // The bulletin board and the guild. The board's bed was at (460,400),
    // which is the big tree west of the crossroads — the owner's "some flower
    // placements are appearing over tree textures" (playtest 2026-09-15), and
    // what `canopy` in `square.json` now states in geometry. It follows its
    // counter to the crossroads' south arm, on the paving north-east of the
    // board and clear of the hedge row that starts 10px further down.
    { sheet: 'Flowers_Town_4.Flip', x: 554, y: 368, over: 'ground' },
    { sheet: 'Flowers_Town_5.Flip', x: 506, y: 356, over: 'ground' },
    // Persian's two beds were removed for a pale fringe at night. That fringe
    // was every dusk twin sampling LINEAR (`TEXTURE_FILTER` in
    // `lighting-textures.ts`), not their art, and it is gone now.
    // Kangaskhan's storage. At (354,484) this 16px bed was painted over the
    // stall's own right pillar, beside her on the counter (owner, 2026-10-13:
    // no bed on a fence, a path or a counter); it stands on the paving to the
    // counter's right instead.
    { sheet: 'Flowers_Town_4.Flip', x: 372, y: 488, over: 'ground' },
    // Chansey's Team Register, on the green in front of the east house.
    // This bed flanked her desk until doc 32 §3 sent the register north and
    // H4 moved the bed to the south-east stall with the TM counter; the
    // owner's 2026-09-15 playtest sent the register back to the gate end of
    // the square, so the bed is back beside it too. The south-east stall is
    // once again a painted counter with nobody behind it — the state it was
    // in before H4, and no bed marks it.
    // It stood at (815,260) as a 24px Flowers_Town_3, which put it on the
    // doorstep of the east house, over the head of the path that runs south
    // from the door (owner, 2026-10-13: no bed on a path). The grass between
    // that path and the tree east of it is 17px wide, so the bed there is the
    // 13px Flowers_Town_5.
    { sheet: 'Flowers_Town_5.Flip', x: 823, y: 266, over: 'ground' },
    // The west river bank, where Manaphy's spring used to stand (doc 32 §3
    // moved it south). Judged and KEPT by H4 rather than re-homed: it is a
    // flower bed on a river bank and it never marked the spring — the bank is
    // what it decorates, and the bank did not move. It did slide 30px east in
    // W1: (90,370) was under the crown of the big south-west tree, which is
    // the second of the owner's two flowers-over-a-tree beds, and the strip
    // between that crown and the water is where the bank actually is.
    { sheet: 'Flowers_Town_1.Flip', x: 120, y: 368, over: 'ground' },

    // The shimmer ring that floated on the square's river went SOUTH with
    // the pond (doc 32 §6 H3): `Sea_Cradle.None` is a water prop, the
    // Landing has an animated sea to float it on, and the river here no
    // longer has a station to belong to. Its new spots are
    // `SOUTH_SEA_PROPS` in `district/landing-stations.ts`.

    // The dungeon gate: the updraft that carries a team out of the square.
    // Under the gate's own label and its "Start your adventure!" line, so it
    // is drawn at the ambient depth and left a little transparent.
    { sheet: 'Updraft.None', x: 881, y: 330, over: 'ground', alpha: 0.75, marks: 'gate' },

    // The assembly signpost, by the Play Together post — the square's
    // gathering point, which is exactly what the art is.
    { sheet: 'Assembly.Flip', x: 388, y: 300, over: 'ground' },
];
