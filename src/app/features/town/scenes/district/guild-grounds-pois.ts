import type { DistrictPoi } from './district-poi';

/**
 * The Guild Grounds' points of interest (ticket #1887), as data.
 *
 * The square's pattern (`hub-world/square-pois.ts`) on the first painted
 * district: things the painting already draws that now answer when walked
 * up to — the picnic lawn, the stall row along the south road, the hedge
 * avenues either side of the yard, the one big tree inside the fences.
 * Mounted by `DistrictScene.districtPois()` (`district-poi.ts`); nothing
 * here is new machinery.
 *
 * **No second body.** The map's own townsfolk already talk
 * (`townsfolk.config.ts`), so no spot here brings a townsfolk of its own. A
 * spot built AROUND one of them names its row in
 * `GUILD_GROUNDS_POI_TOWNSFOLK` instead — the picnic is the family's, the
 * stall row is the swap stall's — and stands clear of every drawn body by
 * `BALANCE.ambientNpcSpacingPx`.
 *
 * The props are existing `objects/` art: a walk-over blanket with no
 * footprint, and the log piles that close the two dead-end roads. Everything
 * else is a landmark the painting has.
 *
 * Free of Phaser and of Angular: `district-pois-content.spec.ts` runs
 * `poi-placement.ts` on every row against `north-obstacles.json`, the way
 * the square's spec measures its own. Coordinates were read off the
 * 912×696 painting (`feature/district/north-v3.png`) with that flood laid
 * over it; the comment on each row says what is painted there.
 */
export const GUILD_GROUNDS_POIS: readonly DistrictPoi[] = [
    // The south-east lawn, east of the picnicking family. The blanket is
    // laid where they face, clear of all six of them.
    {
        id: 'picnic',
        anchor: { x: 708, y: 632 },
        props: [{ sheet: 'Picnic_Blanket' }],
        inspect: {
            label: { key: 'story.district.north.poi.picnic.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.north.poi.picnic.1', 'story.district.north.poi.picnic.2'],
                faceSpeaker: false,
            },
        },
    },
    // The brick wall between the move tutor's stall and the swap stall:
    // the middle of the stall row, offered from the road in front of it.
    {
        id: 'stall-row',
        anchor: { x: 416, y: 540 },
        inspect: {
            label: { key: 'story.district.north.poi.stall-row.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.north.poi.stall-row.1', 'story.district.north.poi.stall-row.2'],
                faceSpeaker: false,
            },
        },
    },
    // The clay jar on the grass at the east end of the swap stall's wall.
    {
        id: 'water-jar',
        anchor: { x: 513, y: 552 },
        inspect: {
            label: { key: 'story.district.north.poi.water-jar.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.north.poi.water-jar.1', 'story.district.north.poi.water-jar.2'],
                faceSpeaker: false,
            },
        },
    },
    // The hedgerow along the west road, between the road and the Kecleon
    // shop's lawn. Offered from the road.
    {
        id: 'hedge-west',
        anchor: { x: 183, y: 470 },
        inspect: {
            label: { key: 'story.district.north.poi.hedge-west.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.north.poi.hedge-west.1', 'story.district.north.poi.hedge-west.2'],
                faceSpeaker: false,
            },
        },
    },
    // The east hedge of the lane down the yard's east side, by the casino.
    {
        id: 'hedge-east',
        anchor: { x: 695, y: 236 },
        inspect: {
            label: { key: 'story.district.north.poi.hedge-east.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.north.poi.hedge-east.1', 'story.district.north.poi.hedge-east.2'],
                faceSpeaker: false,
            },
        },
    },
    // The broad tree in the middle of the west lawn, at its trunk.
    {
        id: 'shade-tree',
        anchor: { x: 303, y: 312 },
        inspect: {
            label: { key: 'story.district.north.poi.shade-tree.name' },
            response: {
                kind: 'talk',
                lines: ['story.district.north.poi.shade-tree.1', 'story.district.north.poi.shade-tree.2'],
                faceSpeaker: false,
            },
        },
    },
    // The two roads PMDO drew off this map that lead nowhere yet (doc 32 §6
    // parks the canyon and cliff maps they would reach): a log pile across
    // each mouth, the way the Landing's side roads are stacked shut. Every
    // other spot here is a landmark the painting has; these two bring their
    // own art, from the `objects/` sheets furniture already uses, and their
    // footprints are what closes the road. `guild-grounds-roads.spec.ts`
    // holds each frame on the 8px grid, inside the map and clear of the
    // painted trees and every door, and floods the map to prove the two
    // ends can no longer be walked to.
    //
    // West: the big stack across the road (painted y 564-588) between the
    // two trees, a small pile under the north tree's trunk closing the grass
    // above it. Footprints are each pile's lower part, so a walker passing
    // south of one is drawn in front of it; the gaps they leave against the
    // trees and each other are 8px, half the walker's 16px body.
    {
        id: 'road-west',
        anchor: { x: 32, y: 576 },
        props: [
            { sheet: 'Logs_Stacked', solid: { x: -24, y: -16, w: 48, h: 40 } },
            { sheet: 'Logs_Small', dx: -12, dy: -36, solid: { x: -12, y: -12, w: 24, h: 24 } },
        ],
        inspect: {
            label: { key: 'story.grounds.road-west.name' },
            response: { kind: 'talk', lines: ['story.grounds.road-west.1'], faceSpeaker: false },
        },
    },
    // North: one stack across the road where it leaves the top edge, 8px
    // short of the trees on the left and the hedge row on the right.
    {
        id: 'road-north',
        anchor: { x: 160, y: 24 },
        props: [{ sheet: 'Logs_Stacked', solid: { x: -24, y: -16, w: 48, h: 40 } }],
        inspect: {
            label: { key: 'story.grounds.road-north.name' },
            response: { kind: 'talk', lines: ['story.grounds.road-north.1'], faceSpeaker: false },
        },
    },
];

/**
 * The townsfolk a spot is built around, by spot id: `townsfolk.config.ts`
 * row keys (`north:<object name>`). A reference, never a body — the scene
 * draws each of them once, from the map's own `NPCs` layer.
 */
export const GUILD_GROUNDS_POI_TOWNSFOLK: Readonly<Record<string, readonly string[]>> = {
    picnic: [
        'north:Family_Sister',
        'north:Family_Mother',
        'north:Family_Father',
        'north:Family_Brother',
        'north:Family_Pet',
        'north:Family_Grandma',
    ],
    'stall-row': ['north:Swap_Owner'],
    'water-jar': ['north:Swap_Owner', 'north:Appraisal_Owner'],
};
