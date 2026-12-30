import type { DistrictPoi } from './district-poi';

/**
 * The Landing's points of interest (ticket #1887), as data.
 *
 * The square's pattern (`hub-world/square-pois.ts`) on the beach: the ferry's
 * freight, two palms and the tide line. Mounted by
 * `DistrictScene.districtPois()` (`district-poi.ts`). What each spot shows is
 * the map's own art and collision, so no row brings a prop or a solid.
 *
 * **No second body.** The camp's own townsfolk already talk
 * (`townsfolk.config.ts`), so no spot here brings one of its own; the tide
 * line, which is Wingull's beat, names its row in `LANDING_POI_TOWNSFOLK`.
 *
 * Free of Phaser and of Angular.
 */
export const LANDING_POIS: readonly DistrictPoi[] = [
    // The crate, the barrel and the lifebuoy on the sand east of the pier.
    {
        id: 'dock',
        anchor: { x: 578, y: 402 },
        inspect: {
            label: { key: 'story.district.south.poi.dock.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.south.poi.dock.1', 'story.district.south.poi.dock.2'],
                faceSpeaker: false,
            },
        },
    },
    // The coconut palm on the west grass, at the foot of its trunk.
    {
        id: 'palm-west',
        anchor: { x: 54, y: 300 },
        inspect: {
            label: { key: 'story.district.south.poi.palm-west.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.south.poi.palm-west.1', 'story.district.south.poi.palm-west.2'],
                faceSpeaker: false,
            },
        },
    },
    // The palm on the east side of the camp, by the way in from the road.
    {
        id: 'palm-east',
        anchor: { x: 618, y: 282 },
        inspect: {
            label: { key: 'story.district.south.poi.palm-east.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.south.poi.palm-east.1', 'story.district.south.poi.palm-east.2'],
                faceSpeaker: false,
            },
        },
    },
    // The water's edge between Wingull and the lantern wall.
    {
        id: 'tide-line',
        anchor: { x: 286, y: 408 },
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
