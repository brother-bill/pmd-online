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
 * north-west stall stayed when three of its four Kecleons left, and the two
 * that flanked stations now standing on other maps followed the counters
 * rather than the Pokémon.
 *
 * `sheet` is the `objects/manifest.json` key; its rate lives in
 * ANIMATED_OBJECTS and its frame count in the manifest.
 */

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
    /** Render depth. Below the station labels (50) and the NPCs (40). */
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

/** Default depth: above the map, below the props and NPCs already staged. */
export const AMBIENT_DEPTH = 25;

/**
 * The beds, one strip per spot so the square is not five copies of the same
 * flower. Each prop's index in this list is its animation PHASE, so the beds
 * are out of step with each other without a random draw anywhere.
 */
export const HUB_AMBIENT_PROPS: readonly HubAmbientProp[] = [
    // The north-west market stall. Three brothers left it in doc 32 §3 (the
    // mega stones north with H2, the wares west with H4) and Kecleon himself
    // still keeps this counter, so its beds stay where they were.
    { sheet: 'Flowers_Town_1.Flip', x: 294, y: 272, over: 'ground' },
    { sheet: 'Flowers_Town_2.Flip', x: 333, y: 267, over: 'ground' },
    { sheet: 'Flowers_Town_3.Flip', x: 240, y: 245, over: 'ground' },
    // The bulletin board and the guild
    { sheet: 'Flowers_Town_4.Flip', x: 460, y: 400, over: 'ground' },
    { sheet: 'Flowers_Town_5.Flip', x: 506, y: 356, over: 'ground' },
    // Meowth's coin toss and Persian's bank
    { sheet: 'Flowers_Town_1.Flip', x: 611, y: 305, over: 'ground' },
    { sheet: 'Flowers_Town_2.Flip', x: 683, y: 289, over: 'ground' },
    { sheet: 'Flowers_Town_4.Flip', x: 354, y: 484, over: 'ground' }, // Kangaskhan storage
    // The south-east market stall — H4's new home for the TM counter, and so
    // for these two. The first bed used to flank Chansey's team desk at
    // (815,260), which went north with doc 32 §3 and left it decorating an
    // empty stretch of the east road; the second was the quiz tent's, which
    // went north in the same move. Both follow the counters, which is what
    // the square's beds have always marked.
    { sheet: 'Flowers_Town_3.Flip', x: 612, y: 502, over: 'ground' },
    { sheet: 'Flowers_Town_5.Flip', x: 670, y: 505, over: 'ground' },
    // The west river bank, where Manaphy's spring used to stand (doc 32 §3
    // moved it south). Judged and KEPT by H4 rather than re-homed: it is a
    // flower bed on a river bank and it never marked the spring — the bank is
    // what it decorates, and the bank did not move.
    { sheet: 'Flowers_Town_1.Flip', x: 90, y: 370, over: 'ground' },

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
