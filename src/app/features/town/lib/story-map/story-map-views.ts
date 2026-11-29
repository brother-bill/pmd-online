/**
 * Every map a cutscene shows (`story-map.ts`), by scene, in story order.
 * Each scene file cues these on the lines that talk about the map, and the
 * story browser's Script tab names them as stage directions.
 *
 * The rule each scene follows (owner playtest 2026-11-29): show the map the
 * first time it is mentioned, each time a new region opens, and when
 * Alakazam talks about keeping it, and keep each use to a few lines. The
 * map is the shape of the story the lines tell: where the quiet is (gray),
 * where the team is (a flag), where it is going (a pin, a route) and the
 * corner nobody has drawn (a question mark). A regional close-up is shown
 * only where the scene is NOT already standing on that region's painting
 * (Skyreach from the square, Halfturn from the square, Harrowfield from the
 * square): over its own painting it would be a picture of the picture.
 */
import type { StoryMapCue, StoryMapPlace, StoryMapView } from './story-map';

/** Where the quiet lay when the story starts (A2-0b): everywhere past the coast. */
const QUIET_AT_FIRST: readonly StoryMapPlace[] = [
    'the-sealed-coast',
    'the-spine-of-the-sky',
    'the-riven-hours',
    'the-northern-reach',
    'the-lantern-marches',
    'the-riftfall-isles',
    'the-sunless-span',
    'the-hollow-crown',
    'the-worlds-edge',
];

/** After the sea sang (A2-0b, "a piece went the other way"): the coast is back. */
const QUIET_AFTER_THE_SEA = QUIET_AT_FIRST.filter(place => place !== 'the-sealed-coast');

/** By Act 3: the coast, the Spine and the east have been held; the north and beyond are gray. */
const QUIET_IN_ACT3: readonly StoryMapPlace[] = [
    'the-northern-reach',
    'the-lantern-marches',
    'the-riftfall-isles',
    'the-sunless-span',
    'the-hollow-crown',
    'the-worlds-edge',
];

/** The road Alakazam drew at the summit: under the mountain, along the world's edge, and down. */
const THE_MAP_ROAD: readonly StoryMapPlace[] = ['the-northern-reach', 'the-hollow-crown', 'the-worlds-edge'];

export const STORY_MAP_VIEWS = {
    // A2-0b, Team Alakazam, again: the map, first mentioned.
    act2Quiet: {
        id: 'act2-quiet',
        title: 'alakazam',
        pins: [{ at: 'square', kind: 'here' }],
        gray: QUIET_AT_FIRST,
        graySpreads: true,
    },
    act2Coastline: {
        id: 'act2-coastline',
        title: 'alakazam',
        pins: [{ at: 'square', kind: 'here' }],
        highlight: ['the-sealed-coast'],
        gray: QUIET_AFTER_THE_SEA,
        grayRecedes: ['the-sealed-coast'],
    },
    act2Orders: {
        id: 'act2-orders',
        title: 'alakazam',
        pins: [
            { at: 'square', kind: 'here' },
            { at: 'the-sealed-coast', kind: 'goal' },
            { at: 'the-spine-of-the-sky', kind: 'goal' },
        ],
        gray: QUIET_AFTER_THE_SEA,
        route: ['square', 'the-hometown-wilds', 'the-sealed-coast', 'the-spine-of-the-sky'],
    },
    act2Spine: {
        id: 'act2-spine',
        title: 'alakazam',
        pins: [
            { at: 'square', kind: 'here' },
            { at: 'the-sealed-coast', kind: 'goal' },
            { at: 'the-spine-of-the-sky', kind: 'goal' },
        ],
        highlight: ['the-spine-of-the-sky'],
        gray: QUIET_AFTER_THE_SEA,
        route: ['square', 'the-hometown-wilds', 'the-sealed-coast', 'the-spine-of-the-sky'],
        closeUp: 'the-spine-of-the-sky',
    },
    // A2-1a, Saltlight: the Sealed Coast, the first region past home.
    act2Saltlight: {
        id: 'act2-saltlight',
        title: 'gate',
        pins: [{ at: 'the-sealed-coast', kind: 'goal' }],
        route: ['square', 'the-hometown-wilds', 'the-sealed-coast'],
    },
    // A3-0b, the Refrain: the east, the blank corner, and the Riven Hours opening.
    act3East: {
        id: 'act3-east',
        title: 'alakazam',
        pins: [{ at: 'the-riven-hours', kind: 'goal' }],
        highlight: ['the-riven-hours'],
        gray: QUIET_IN_ACT3,
        route: ['the-spine-of-the-sky', 'the-riven-hours'],
    },
    act3Halfturn: {
        id: 'act3-halfturn',
        title: 'alakazam',
        pins: [{ at: 'the-riven-hours', kind: 'goal' }],
        highlight: ['the-riven-hours'],
        gray: QUIET_IN_ACT3,
        route: ['the-spine-of-the-sky', 'the-riven-hours'],
        closeUp: 'the-riven-hours',
    },
    act3BlankCorner: {
        id: 'act3-blank-corner',
        title: 'alakazam',
        pins: [
            { at: 'square', kind: 'here' },
            { at: 'the-worlds-edge', kind: 'unknown' },
        ],
        gray: QUIET_IN_ACT3,
    },
    act3RivenOpens: {
        id: 'act3-riven-opens',
        title: 'gate',
        highlight: ['the-riven-hours'],
        route: ['the-spine-of-the-sky', 'the-riven-hours'],
    },
    // A3-7a, the Observatory: the map wall, the north, and the mountain forgetting.
    act3MapWall: {
        id: 'act3-map-wall',
        title: 'alakazam',
        pins: [
            { at: 'the-northern-reach', kind: 'here' },
            { at: 'the-worlds-edge', kind: 'unknown' },
        ],
        gray: QUIET_IN_ACT3,
    },
    act3EastHeld: {
        id: 'act3-east-held',
        title: 'alakazam',
        pins: [
            { at: 'the-northern-reach', kind: 'here' },
            { at: 'the-worlds-edge', kind: 'unknown' },
        ],
        highlight: ['the-riven-hours'],
        gray: QUIET_IN_ACT3,
    },
    act3LastRoad: {
        id: 'act3-last-road',
        title: 'alakazam',
        pins: [
            { at: 'the-northern-reach', kind: 'here' },
            { at: 'the-worlds-edge', kind: 'unknown' },
        ],
        highlight: ['the-northern-reach'],
        gray: QUIET_IN_ACT3.filter(place => place !== 'the-northern-reach'),
    },
    act3MountainForgets: {
        id: 'act3-mountain-forgets',
        title: 'alakazam',
        pins: [
            { at: 'the-northern-reach', kind: 'here' },
            { at: 'the-worlds-edge', kind: 'unknown' },
        ],
        gray: ['the-northern-reach'],
        graySpreads: true,
    },
    // A3-7e, the map: the blank corner filled in, at the summit.
    act3RoadDrawn: {
        id: 'act3-road-drawn',
        title: 'alakazam',
        pins: [
            { at: 'the-northern-reach', kind: 'here' },
            { at: 'the-worlds-edge', kind: 'goal' },
        ],
        gray: QUIET_IN_ACT3,
        route: THE_MAP_ROAD,
    },
    act3WhereItSpreads: {
        id: 'act3-where-it-spreads',
        title: 'alakazam',
        pins: [
            { at: 'the-northern-reach', kind: 'here' },
            { at: 'the-worlds-edge', kind: 'goal' },
        ],
        gray: QUIET_IN_ACT3,
        graySpreads: true,
        route: THE_MAP_ROAD,
    },
    // A4-0a, Two seats: the map in the team's paws, and the road on the Gate.
    act4MapRoad: {
        id: 'act4-map-road',
        title: 'alakazam',
        pins: [
            { at: 'square', kind: 'here' },
            { at: 'the-worlds-edge', kind: 'goal' },
        ],
        gray: QUIET_IN_ACT3,
        route: THE_MAP_ROAD,
    },
    act4GateRoad: {
        id: 'act4-gate-road',
        title: 'gate',
        highlight: ['the-hollow-crown', 'the-worlds-edge'],
        route: THE_MAP_ROAD,
    },
    act4FirstDoor: {
        id: 'act4-first-door',
        title: 'gate',
        pins: [{ at: 'the-hollow-crown', kind: 'goal' }],
        highlight: ['the-hollow-crown'],
        route: THE_MAP_ROAD,
        closeUp: 'the-hollow-crown',
    },
    // A4-1a, Harrowfield: the king Alakazam's map marks in Apple Woods.
    act4King: {
        id: 'act4-king',
        title: 'alakazam',
        pins: [{ at: 'the-hollow-crown', kind: 'here' }],
        highlight: ['the-hollow-crown'],
        route: THE_MAP_ROAD,
    },
    // A4-2a, Lastlight: the end of the road.
    act4Lastlight: {
        id: 'act4-lastlight',
        title: 'alakazam',
        pins: [{ at: 'the-worlds-edge', kind: 'here' }],
        highlight: ['the-worlds-edge'],
        route: THE_MAP_ROAD,
    },
    // A4-6b, Three seats: the guild's map, out of date, the gray all gone.
    act4OutOfDate: {
        id: 'act4-out-of-date',
        title: 'guild',
        pins: [{ at: 'square', kind: 'here' }],
        grayRecedes: QUIET_IN_ACT3,
        route: THE_MAP_ROAD,
    },
} as const satisfies Record<string, StoryMapView>;

export type StoryMapViewName = keyof typeof STORY_MAP_VIEWS;

const V = STORY_MAP_VIEWS;

/**
 * Each scene's map step (`storyMapCues`), by the key of the line it comes up
 * or goes down on. A view stays up over the lines after its key until the
 * next `'hide'`, or until the scene ends (the story host takes it down).
 * `story-map-views.spec.ts` holds every key to its scene's line tables.
 */
export const STORY_MAP_STEPS = {
    /** A2-0b: the quiet, the coastline redrawn, and the two places the team is sent. */
    teamAlakazam: {
        'story.act2.alakazam.5': V.act2Quiet,
        'story.act2.alakazam.6': V.act2Coastline,
        'story.act2.alakazam.7': 'hide',
        'story.act2.alakazam.8': V.act2Orders,
        'story.act2.alakazam.8b': V.act2Spine,
        'story.act2.alakazam.9': 'hide',
    },
    /** A2-1a: where Saltlight is, on the way up the coast. */
    saltlight: {
        'story.act2.saltlight.open.1': V.act2Saltlight,
        'story.act2.saltlight.open.2': 'hide',
    },
    /** A3-0b: the east and Halfturn, the blank corner, and the Riven Hours on the Gate. */
    refrain: {
        'story.act3.refrain.6': V.act3East,
        'story.act3.refrain.6b': V.act3Halfturn,
        'story.act3.refrain.7': 'hide',
        'story.act3.refrain.9': V.act3BlankCorner,
        'story.act3.refrain.10': 'hide',
        'story.act3.refrain.after.1': V.act3RivenOpens,
    },
    /** A3-7a: the map wall, the east held, the last road, the mountain forgetting. */
    observatory: {
        'story.act3.observatory.open.2': V.act3MapWall,
        'story.act3.observatory.report': V.act3EastHeld,
        'story.act3.observatory.1': V.act3LastRoad,
        'story.act3.observatory.1b': V.act3MountainForgets,
        'story.act3.observatory.2': 'hide',
    },
    /** A3-7e: the blank corner filled in, and where the quiet spreads. */
    summit: {
        'story.act3.map.2': V.act3RoadDrawn,
        'story.act3.map.3': V.act3WhereItSpreads,
        'story.act3.map.3c': 'hide',
    },
    /** A4-0a: the road in the margin, then on the Gate, and its first door. */
    twoSeats: {
        'story.act4.two-seats.9': V.act4MapRoad,
        'story.act4.two-seats.11': 'hide',
        'story.act4.two-seats.road.1': V.act4GateRoad,
        'story.act4.two-seats.road.2': V.act4FirstDoor,
    },
    /** A4-1a: the king the map marks in Apple Woods. */
    harrowfield: {
        'story.act4.harrowfield.2b': V.act4King,
        'story.act4.harrowfield.3': 'hide',
    },
    /** A4-2a: the end of the road. */
    lastlight: {
        'story.act4.lastlight.open.1': V.act4Lastlight,
        'story.act4.lastlight.letter.1': 'hide',
    },
    /** A4-6b: the guild's map, out of date. */
    threeSeats: {
        'story.act4.three-seats.1': V.act4OutOfDate,
        'story.act4.three-seats.3': 'hide',
    },
} as const satisfies Record<string, Readonly<Record<string, StoryMapCue>>>;

export type StoryMapSceneName = keyof typeof STORY_MAP_STEPS;
