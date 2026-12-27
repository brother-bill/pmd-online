import type { DistrictPoi } from './district-poi';

/**
 * The Landing's points of interest (ticket #1887), as data.
 *
 * The square's pattern (`hub-world/square-pois.ts`) on the beach camp:
 * the dock's cargo, the two palms a player can walk up to, the two side
 * plinths either side of Manaphy's, and the tide line. Mounted by
 * `DistrictScene.districtPois()` (`district-poi.ts`).
 *
 * **No second body.** The camp's own townsfolk already talk
 * (`townsfolk.config.ts`), so no spot here brings one of its own; the tide
 * line, which is Wingull's beat, names its row in `LANDING_POI_TOWNSFOLK`.
 *
 * **The plinths are empty on purpose.** `statue_left` and `statue_right`
 * are PMDO statue colliders the painting draws nothing on — a player bumps
 * into a bare square of grass. The spot names that instead of hiding it:
 * the camp keeps the squares clear. A statue drawn on one would be a prop
 * inside a map collider, which `poi-placement.ts` refuses on purpose.
 *
 * **The pier stays the pond's.** Every spot on the deck that offers
 * Whiscash still does with these registered (`district-pois-content.spec.ts`),
 * which is why the cargo sits east of the pier rather than at its foot.
 *
 * The cargo is existing `objects/` art; the crates and the barrel have
 * footprints, the lifebuoy leaning on them does not. Free of Phaser and of
 * Angular; coordinates were read off the 504×576 painting
 * (`feature/district/south.png`) with the reach flood over it.
 */
export const LANDING_POIS: readonly DistrictPoi[] = [
    // Freight on the sand east of the pier, waiting for the ferry. Far
    // enough along the shore that no plank of the deck is nearer to it
    // than to the pond.
    {
        id: 'dock',
        anchor: { x: 344, y: 418 },
        props: [
            { sheet: 'Crate_Wood', dx: -12, dy: 2, solid: { x: -10, y: 0, w: 20, h: 10 } },
            { sheet: 'Barrel_Wood', dx: 10, dy: 0, solid: { x: -8, y: 0, w: 16, h: 10 } },
            { sheet: 'Beach_Lifebuoy', dx: 28, dy: 4 },
        ],
        inspect: {
            label: { key: 'story.district.south.poi.dock.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.south.poi.dock.1', 'story.district.south.poi.dock.2'],
                faceSpeaker: false,
            },
        },
    },
    // The palm in the north-west thicket, at the foot of its trunk. The
    // two southern palms stand too deep in the undergrowth to walk up to.
    {
        id: 'palm-west',
        anchor: { x: 137, y: 200 },
        inspect: {
            label: { key: 'story.district.south.poi.palm-west.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.south.poi.palm-west.1', 'story.district.south.poi.palm-west.2'],
                faceSpeaker: false,
            },
        },
    },
    // The palm beside the road down from the square, above the post's sign.
    {
        id: 'palm-east',
        anchor: { x: 368, y: 200 },
        inspect: {
            label: { key: 'story.district.south.poi.palm-east.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.south.poi.palm-east.1', 'story.district.south.poi.palm-east.2'],
                faceSpeaker: false,
            },
        },
    },
    // The bare west plinth, from its open north side: the lantern wall stands
    // in front of its south one (`landing-lantern-wall.ts`), and has the
    // prompt there.
    {
        id: 'plinth-west',
        anchor: { x: 141, y: 364 },
        inspect: {
            label: { key: 'story.district.south.poi.plinth-west.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.south.poi.plinth-west.1', 'story.district.south.poi.plinth-west.2'],
                faceSpeaker: false,
            },
        },
    },
    // …and its twin across the path.
    {
        id: 'plinth-east',
        anchor: 'statue_right',
        inspect: {
            label: { key: 'story.district.south.poi.plinth-east.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.south.poi.plinth-east.1', 'story.district.south.poi.plinth-east.2'],
                faceSpeaker: false,
            },
        },
    },
    // The ragged edge of the sand west of the pier, where Wingull walks,
    // between the lantern wall and Wingull.
    {
        id: 'tide-line',
        anchor: { x: 168, y: 431 },
        inspect: {
            label: { key: 'story.district.south.poi.tide-line.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.south.poi.tide-line.1', 'story.district.south.poi.tide-line.2'],
                faceSpeaker: false,
            },
        },
    },
];

/**
 * The townsfolk a spot is built around, by spot id: `townsfolk.config.ts`
 * row keys (`south:<object name>`). A reference, never a body.
 */
export const LANDING_POI_TOWNSFOLK: Readonly<Record<string, readonly string[]>> = {
    'tide-line': ['south:NPC_Coast'],
};
