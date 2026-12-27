/**
 * Every number the Lakeside 3D view (doc 44) renders by — the spike's
 * `spike-tuning.ts`, promoted, plus the palettes and the clock the spike kept
 * inline.
 *
 * Deliberately free of three.js: the pond overlay and the settings read this
 * file, and neither may pull the renderer into the main chunk. Colours are
 * plain display-space RGB triples (0..1); the scene turns them into
 * `THREE.Color`s inside the lazy chunk.
 *
 * Fishing outcomes live in the shared fishing balance and state machine.
 * This file contains lake presentation and performance settings only.
 */

import type { StageSetCameraConfig } from '../../../shared/config/stage-set-camera.config';
import type { GraphicsPreset } from '../../../shared/lib/graphics/graphics-settings';

/** Display-space RGB, 0..1 per channel. */
export type Rgb = readonly [number, number, number];

/**
 * One lighting state of the lake: one stop of the sky lerp. There are four
 * (doc 44 §7) — day, dusk, night, dawn — and the lake is always between two
 * neighbours of them (`lakePaletteLeg` in features/fishing/view-3d/lake-time.ts).
 */
export interface LakePalette {
    readonly zenith: Rgb;
    readonly horizon: Rgb;
    /** Towards the sun or moon, world space; normalised by the scene. */
    readonly lightDir: readonly [number, number, number];
    readonly lightColor: Rgb;
    /** Disc radius as `1 - cos(angle)`, the sky shader's unit. */
    readonly discSize: number;
    readonly deep: Rgb;
    readonly shallow: Rgb;
    readonly hemiSky: Rgb;
    readonly hemiGround: Rgb;
    /** Multiples of PI: three's Lambert divides irradiance by PI. */
    readonly hemiIntensity: number;
    readonly sunIntensity: number;
    readonly fogNear: number;
    readonly fogFar: number;
    readonly specular: number;
    /**
     * The rim light on the sprite's edge that faces the sun or moon (doc 44
     * §5.4, F3D-6): the sky's colour, at `rimStrength` (0 = none). Drawn from
     * the sprite's own alpha, so it is one texel wide and pixel-exact.
     */
    readonly rim: Rgb;
    readonly rimStrength: number;
    /** The warm band the sky wears around a low sun, 0 = none (dawn/dusk). */
    readonly sunGlow: number;
    /** The far bank's hills and treeline, before light and fog. */
    readonly farBank: Rgb;
    /** What the water shows of the far bank near the horizon (§6: a dark band). */
    readonly bankReflection: Rgb;
}

const DAY: LakePalette = {
    zenith: [0.24, 0.5, 0.9],
    horizon: [0.78, 0.88, 0.97],
    // Low, 9 degrees up and 10 left of straight out over the lake, so the
    // default camera has the sun and its glitter path in frame (doc 44 §7).
    lightDir: [-0.17, 0.16, -0.97],
    lightColor: [1, 0.95, 0.85],
    discSize: 0.0008,
    deep: [0.04, 0.2, 0.33],
    shallow: [0.14, 0.46, 0.5],
    hemiSky: [0.8, 0.88, 1],
    hemiGround: [0.45, 0.4, 0.3],
    hemiIntensity: 0.5,
    sunIntensity: 0.75,
    fogNear: 60,
    fogFar: 190,
    specular: 1.4,
    rim: [1, 0.97, 0.86],
    rimStrength: 0.22,
    sunGlow: 0.06,
    farBank: [0.24, 0.4, 0.3],
    bankReflection: [0.2, 0.34, 0.32],
};

/**
 * Dusk (18:00-20:00): the sun on the horizon a touch right of the jetty, an
 * orange band under a violet zenith, and the water turned to copper.
 */
const DUSK: LakePalette = {
    zenith: [0.2, 0.2, 0.46],
    horizon: [0.97, 0.58, 0.36],
    lightDir: [0.12, 0.06, -0.99],
    lightColor: [1, 0.62, 0.32],
    discSize: 0.0013,
    deep: [0.07, 0.1, 0.2],
    shallow: [0.24, 0.24, 0.32],
    hemiSky: [0.86, 0.62, 0.56],
    hemiGround: [0.32, 0.22, 0.2],
    hemiIntensity: 0.42,
    sunIntensity: 0.72,
    fogNear: 50,
    fogFar: 180,
    specular: 1.7,
    rim: [1, 0.7, 0.4],
    rimStrength: 0.8,
    sunGlow: 0.5,
    farBank: [0.26, 0.2, 0.28],
    bankReflection: [0.2, 0.13, 0.18],
};

/**
 * Dawn (06:00-08:00): a paler, pinker sky with the sun low on the left, and
 * a mist that sits closer than day's haze.
 */
const DAWN: LakePalette = {
    zenith: [0.36, 0.47, 0.76],
    horizon: [0.86, 0.68, 0.68],
    lightDir: [-0.3, 0.08, -0.95],
    lightColor: [1, 0.83, 0.66],
    discSize: 0.0011,
    deep: [0.08, 0.17, 0.3],
    shallow: [0.28, 0.38, 0.46],
    hemiSky: [0.84, 0.8, 0.88],
    hemiGround: [0.38, 0.34, 0.3],
    hemiIntensity: 0.46,
    sunIntensity: 0.6,
    fogNear: 34,
    fogFar: 160,
    specular: 1.3,
    rim: [1, 0.85, 0.74],
    rimStrength: 0.55,
    sunGlow: 0.2,
    farBank: [0.34, 0.36, 0.42],
    bankReflection: [0.36, 0.36, 0.44],
};

const NIGHT: LakePalette = {
    zenith: [0.01, 0.02, 0.07],
    horizon: [0.07, 0.1, 0.22],
    lightDir: [-0.42, 0.17, -0.89],
    lightColor: [0.75, 0.82, 1],
    discSize: 0.0018,
    deep: [0.01, 0.03, 0.07],
    shallow: [0.03, 0.09, 0.13],
    hemiSky: [0.35, 0.42, 0.7],
    hemiGround: [0.1, 0.1, 0.14],
    hemiIntensity: 0.22,
    sunIntensity: 0.3,
    fogNear: 40,
    fogFar: 170,
    specular: 0.9,
    rim: [0.7, 0.8, 1],
    rimStrength: 0.6,
    sunGlow: 0.04,
    farBank: [0.1, 0.13, 0.2],
    bankReflection: [0.02, 0.04, 0.08],
};

export const FISHING_3D = {
    /** One sprite texel in world units: 24 texels to a tile, as in the 2D game. */
    worldPerTexel: 1 / 24,
    cameraFovDeg: 45,
    cameraNear: 0.1,
    cameraFar: 1000,
    /**
     * The lake's camera: a `StageSetCamera` (`shared/lib/three/`), as the
     * camp's is, so one set of keys, buttons and pad routes turns both. The
     * pitch is the spike's start (the owner called it great, 2026-09-24),
     * now fixed; the stops lean round the leader within ±π/4 and include
     * the spike's start azimuth, where the lake opens and Recenter returns.
     * The pivot is the leader and never follows (nobody walks here).
     */
    camera: {
        /** Radians from straight down: the spike's start polar. */
        pitch: 1.3,
        /** Radians; 0 = directly behind the leader, looking over their shoulder. */
        stops: [0, 0.35, 0.7],
        startAzimuth: 0.35,
        startDistance: 9,
        minDistance: 4,
        maxDistance: 18,
        /** Fraction of the distance one wheel pixel moves the camera (the spike's). */
        zoomPerWheelPx: 0.001,
        /** One zoom-button press, world units. */
        zoomPerPress: 1.5,
        /** Exponential smoothing rate (1/s). Reduced motion snaps instead. */
        damping: 12,
        /** No follow: the pivot stays on the leader. */
        followDeadZone: 0,
        turnSec: 0.35,
    } satisfies StageSetCameraConfig,
    /** Where the lake's lens aims (`LakesideScene.placeCamera`), round the pivot the camera orbits. */
    cameraAim: {
        /** Pivot height above the leader's feet: orbiting the CHARACTER. */
        pivotRise: 0.7,
        /** World units the camera aims past the pivot, and how far above. */
        lookAhead: 2.5,
        lookRise: 0.6,
        /** The lens never dips below this, so it stays above the swell. */
        minCameraY: 0.4,
    },
    /** Where the leader stands: the end of the jetty, facing the water (-z). */
    leaderAnchor: [0, 0.45, -2.9] as readonly [number, number, number],
    /** Day <-> night cross-fade. Reduced motion cuts instead (doc 44 §3.1). */
    dayNightBlendMs: 1200,
    /**
     * The lake's day (D3), in New York civil hours of the server instant
     * (#1453), the town lighting's clock: dusk 18:00-20:00, night
     * 20:00-06:00, dawn 06:00-08:00. Dusk and dawn ramp the day/night blend linearly across
     * their two hours, passing through their own palette at the midpoint.
     */
    clock: { duskStartHour: 18, nightStartHour: 20, dawnStartHour: 6, dayStartHour: 8 },
    /** How often the clock is re-read while the lake is open. */
    clockCheckMs: 60_000,
    /**
     * The Lantern Festival's lanterns in the sky over the lake, for the rest
     * of the festival day (`festival-afterglow.ts`, owner R14 point 30:
     * "seeing the lanterns in the sky while fishing would be a very nice
     * detail"). Read by `lakeside-sky-lanterns.ts`. Each rises from low over
     * the water (or from behind the far bank) to `highY`, fading in and out
     * over `fadeBand`, and comes round again; positions are seeded, so every
     * screen sees the same sky.
     */
    skyLanterns: {
        count: 26,
        seed: 0x5ca1e5,
        /** How far out from the leader, world units: over the water, and past the far shore (101) over the hills. */
        distance: [50, 150] as readonly [number, number],
        /** Radians either side of straight out: past every camera stop (±0.7) with the frame's half-width. */
        arc: 0.95,
        /** Height over the water where one appears and where it has gone, world units, and the fade at each end. */
        lowY: 3,
        highY: 30,
        fadeBand: 4,
        /** World units a second a lantern rises, before its own 0.7-1.3 share. */
        riseSpeed: 0.32,
        /** A slow sideways drift on the wind: world units, and its period in seconds. */
        swayAmp: 1.4,
        swaySec: 23,
        /** Drawn sizes, world units: the paper, and the glow round it. */
        paperSize: 1.4,
        glowSize: 5.5,
        /** The glow's strength by day and at night (it follows the lake's day/night blend). */
        dayGlow: 0.22,
        nightGlow: 0.95,
        /** The paper's brightness by day (lit by the sky) and at night (lit from inside). */
        dayPaper: 0.82,
        nightPaper: 1.05,
        /** How far the candle's flicker moves the glow, either way. */
        flicker: 0.3,
    },
    water: {
        waveAmp: 1,
        /** Reduced motion keeps calm swells: frozen water reads as a bug (§3.1). */
        reducedMotionWaveAmp: 0.35,
        rippleStrength: 1,
        /** …and the moving ripples on top of the swell calm by the same share. */
        reducedMotionRippleStrength: 0.35,
        shininess: 180,
        specular: 1.4,
        /**
         * The sun's glint on the water is weighted by the water's own
         * Fresnel term, as the sky it mirrors is: full on the far, grazing
         * water under the sun (the glitter path), down to this share of it
         * on the steep water at the jetty's foot. Unweighted, the near
         * ripples (full strength inside 25 units) caught the sun as a
         * blown-out white blob beside the jetty's end post, far brighter
         * than the path itself (owner, 2026-11-20).
         */
        specularFresnelFloor: 0.12,
        /** …and no glint adds more than this to a channel, so it never clips to a white sheet. */
        specularMax: 0.85,
        /**
         * The shore's foam, in the day's light. Every stop's foam is this in
         * that stop's light (`lakeFoam`: the light on the flat sand there
         * over the day's), as the sprites take theirs (#4819). Until then
         * each palette had a foam of its own, and after dark the foam line
         * stood three to four times as bright as the sand it laps.
         */
        foam: [0.95, 0.97, 1] as Rgb,
        /** Plane size and segments (doc 44 §6); the ladder's step 3 is 96. */
        size: 300,
        segments: 150,
    },
    palettes: { day: DAY, dusk: DUSK, night: NIGHT, dawn: DAWN },
    /** Seed for the tree and hill scatter, so every screenshot has the same bank. */
    sceneryScatterSeed: 44,
    treeCount: 70,
    hillCount: 18,
    /**
     * The art pass (F3D-6, doc 44 D2): pixel-textured near, fogged low-poly
     * far. Textures are drawn at `texelsPerUnit`, nearest-filtered with no
     * mipmaps; past `detailFadeNear..Far` world units from the camera the
     * texture gives way to its own mean colour, so distant pixel art never
     * aliases into shimmer (§3.2) — and fog, never blur, takes it from there.
     */
    art: {
        texelsPerUnit: 16,
        detailFadeNear: 22,
        detailFadeFar: 55,
        /** Reed clumps along the near shore, and rocks on the beach and in the shallows. */
        reedClumps: 38,
        rockCount: 16,
        /** The far bank's treeline: this many low-poly cones along its crest. */
        farTreeCount: 130,
        /**
         * The far bank is an arc round the leader, not a straight strip: its
         * shore stands `farShoreRadius` world units off the end of the jetty
         * in every direction, `farBankHalfArc` radians either side of
         * straight out (owner, 2026-11-20). Every camera stop leans left of
         * straight out, so a straight shore met the frame's left half at a
         * grazing angle, nearly twice as far off as its right half: the fog
         * took the left half's mountains, trees and shoreline to the
         * horizon's near-white, and the frame read as covered by a pale
         * sheet. At one distance the haze is the same across the frame, at
         * every time of day and on every preset's fog. 112 degrees a side
         * reaches past the edge of the widest frame (32:9) at the far stop.
         */
        farShoreRadius: 101,
        farBankHalfArc: 1.95,
        /** The hills behind the treeline: this far off the leader, nearest to farthest. */
        farHillRadius: [122, 157] as readonly [number, number],
    },
    /**
     * The near scenery as 3D models (doc 44 §13), through `PmdModelLibrary`
     * at the video preset's model tier. Three kinds of piece:
     *
     * - the lake's own slots (`LAKE_MODEL_IDS`, sized in lake units): the
     *   jetty, the reeds and the pebbles stand today's procedural piece as
     *   their placeholder, so the lake looks as it did until a file is up;
     *   the rest draw nothing until then;
     * - the camp's landscape models (`scenery_*`) on the near bank, and the
     *   procedural trees as the conifers' placeholders;
     * - the camp's yard pieces at the fisher's spot (bench, crate, barrel,
     *   iron lantern).
     *
     * A camp model stands at `campToLake` times its registry size, since the
     * camp's world is 1/32 a texel and the lake's 1/24. Every piece keeps
     * clear of the leader's spot and of each camera stop's sight lines to
     * the leader and the bobber (`lakeSightClear`, `lake-layout.ts`); the
     * scattered ones are drawn again where they would not, and the
     * hand-placed ones are held to it by `lake-layout.spec.ts`. The far bank
     * stays fogged low-poly. Placement ids are `ModelId`s; this file stays
     * free of the registry's type so the main chunk reads it cheaply.
     */
    /**
     * The near bank's grass (`LakesideGrass`): the camp's three tuft
     * variants (`CAMP_3D.grass.variants`, lawn, clump and tall wisps) on
     * the land's grass, `tufts` scattered once from `sceneryScatterSeed` +
     * 5, `inland` units back from the waterline and `spanX` either side of
     * the jetty, only where the land stands at `minHeight` or more (the
     * land shader's grass is 0.32 and up, and its texel jitter reaches
     * past that), off the jetty's foot, every standing piece and every
     * sight line. Each tuft is the camp's at `campToLake` (the lake's
     * coarser texel) times its own jitter, colored the land texture's
     * grass mean, darkened inland as the land is. Drawn as the camp's
     * grass is: from `CAMP_3D.grass.fromDensity` of foliage density up,
     * that share of each variant, so Low and the software row draw none,
     * as they drew before. `triangleBudget` caps it at Ultra: one camp
     * tuft's worst 56 triangles a tuft.
     */
    grass: {
        tufts: 4500,
        mix: [0.45, 0.3, 0.25] as readonly [number, number, number],
        inland: [1.2, 16] as readonly [number, number],
        spanX: 36,
        minHeight: 0.42,
        /** A tuft's stand-in for the sight check: this radius, this tall. */
        footprint: 0.12,
        height: 0.5,
        triangleBudget: 4500 * 56,
    },
    dressing: {
        /** (1/24) / (1/32): a camp model stands a third larger here. */
        campToLake: (1 / 24) / (1 / 32),
        /** The procedural trees' three sizes (`treeSizes`), each the placeholder of one conifer slot. */
        treeSizes: [0.85, 1.15, 1.5] as readonly number[],
        treeSlots: ['scenery_pine_small', 'scenery_conifer_c', 'scenery_conifer_a'] as readonly string[],
        /** The reed clumps alternate between the two reed slots. */
        reedSlots: ['lake_reeds_a', 'lake_reeds_b'] as readonly string[],
        /** The beach and shallows rocks' three radii: their pebble model stands each rock's width across. */
        rockSizes: [0.28, 0.45, 0.75] as readonly number[],
        /**
         * The near bank's camp models, a seeded scatter (`sceneryScatterSeed`
         * + 3): this many of a slot, `inland` world units back from the
         * waterline, across `bankSpanX` either side of the jetty.
         */
        bank: [
            { slot: 'scenery_grass_clump', count: 18, inland: [0.6, 9] },
            { slot: 'scenery_fern', count: 10, inland: [2, 12] },
            { slot: 'scenery_bush_round', count: 7, inland: [3, 14] },
            { slot: 'scenery_bush_leafy', count: 7, inland: [3, 14] },
            { slot: 'scenery_rock_mossy_a', count: 4, inland: [0.4, 6] },
            { slot: 'scenery_rock_mossy_b', count: 3, inland: [0.8, 8] },
            { slot: 'scenery_boulder', count: 2, inland: [2, 10] },
            { slot: 'scenery_stump_small', count: 3, inland: [4, 14] },
        ] as readonly { readonly slot: string; readonly count: number; readonly inland: readonly [number, number] }[],
        bankSpanX: 34,
        /** The jetty's foot: no bank piece within this of it, so the walk onto the deck stays open. */
        jettyFootClearance: 2.4,
        /**
         * Hand-placed pieces: the jetty, the fisher's spot and the lake's own
         * props. World x and z; `y` where the piece's base is (absent, the
         * ground under it); `yaw` turns its +Z front (0 faces the shore and
         * the camera, PI the lake). The fisher's things are on the jetty's
         * left (-x): every camera stop swings right (+x), so nothing there
         * stands between a lens and the leader. `withArms` is where a piece
         * stands while the shared pier's arms are up (`pier`): out from under
         * them and their shade, on the same side.
         */
        props: [
            // The jetty itself: its posts' feet at -1.15, so the deck's top is
            // the leader's 0.45 (`leaderAnchor`), its far end under the leader.
            { slot: 'lake_jetty', x: 0, z: 0.25, y: -1.15, yaw: 0 },
            { slot: 'lake_mooring_post', x: -1.05, z: -1.9, y: -0.35, yaw: 0, withArms: { x: -1.05, z: -0.75 } },
            // On the deck, beside the leader: the tackle, the bait, the lantern.
            { slot: 'lake_tackle_box', x: -0.5, z: -2.05, y: 0.45, yaw: 0.3 },
            { slot: 'lake_bait_bucket', x: -0.55, z: -1.35, y: 0.45, yaw: 0 },
            { slot: 'iron_lantern', x: -0.62, z: 0.4, y: 0.45, yaw: 0.35 },
            // The jetty's foot, on the beach: somewhere to sit, and the stores.
            { slot: 'bench', x: -2.9, z: 4.6, yaw: Math.PI - 0.3 },
            { slot: 'crate', x: -1.75, z: 3.4, yaw: 0.2 },
            { slot: 'barrel', x: -1.55, z: 5.3, yaw: 0 },
            { slot: 'lake_signboard', x: 1.9, z: 6.4, yaw: 0.35 },
            { slot: 'lake_driftwood', x: -6.2, z: 2.9, yaw: 0.45 },
            // On the water, left of the jetty and well off the bobber's line.
            { slot: 'lake_lily_pads', x: -4.2, z: -4.6, y: 0.02, yaw: 0, withArms: { x: -3.2, z: -0.5 } },
            { slot: 'lake_lily_pads', x: -6.4, z: -2.4, y: 0.02, yaw: 1.9, withArms: { x: -9.6, z: -3 } },
            { slot: 'lake_lily_pads', x: -3.4, z: -8.2, y: 0.02, yaw: 3.6, withArms: { x: -10.6, z: -5.2 } },
        ] as readonly { readonly slot: string; readonly x: number; readonly z: number; readonly y?: number; readonly yaw: number; readonly withArms?: { readonly x: number; readonly z: number } }[],
        /** No piece's footprint comes within this of the leader's feet. */
        leaderClearance: 0.6,
        /** A sight line keeps this far off every piece, past the piece's own radius. */
        sightMargin: 0.1,
        /**
         * A piece's stand-in for the checks: an upright cylinder `footprint`
         * times its size across the radius (its longest side is usually its
         * height) and its full size tall.
         */
        footprint: 0.32,
        /** A rejected scatter draw is tried again this many times, then left out. */
        scatterTries: 60,
    },
    /**
     * What grounds a thing at the lake, which has no shadow map at any
     * preset (#4819, doc 79 §9). `LakesideContacts` lays a soft blob under
     * every piece standing on the deck or the shore and under the leader:
     * `alpha` at its centre (the room's 0.25 is seen from above; the lake's
     * lens is low and sees a blob's near rim, so it takes more), each piece's
     * base times `spread` but never more than `maxReach` past it on a side,
     * lifted `lift` along the ground's normal, and none under a piece whose
     * base is under `waterline` (the water is not a floor). `leader`: the
     * fisher's oval on the deck, as wide as the 2D game's shadow of its size
     * (`shadowSizeOf`) and `depthShare` of that deep.
     *
     * `deckShade`: the jetty's own contact, in the water's and the land's
     * shaders, since the deck stands in the swell where no flat blob could
     * lie: what is under the deck and within `margin` of its edge darkens by
     * up to `strength`, easing out over the margin. `deck` is the deck's
     * footprint (x and z of its middle, its width and length), the
     * procedural jetty's and the model's alike (`lake_jetty`, 7.5 long).
     * The shared pier's arms are the same deck turned sideways, and shade
     * as it does while they are up (`lakeArmsRect`).
     */
    contact: {
        alpha: 0.55,
        spread: 1.8,
        maxReach: 0.5,
        lift: 0.012,
        waterline: 0.05,
        leader: { depthShare: 0.6 },
        deckShade: {
            deck: { x: 0, z: 0.25, w: 1.6, d: 7.5 },
            margin: 0.45,
            strength: 0.5,
        },
    },
    /** The tackle's lake presentation: positions, cast, and feedback. */
    reel: {
        /** Where the bobber floats, world XZ: about seven tiles out, a touch right. */
        bobberRest: [0.9, -9.8] as readonly [number, number],
        /** The cast: the bobber's flight from the rod tip, and the throw's hold. */
        castMs: 700,
        castArcHeight: 2.2,
        /** The bobber hangs this far under the rod tip, before a cast and once reeled in. */
        bobberHang: 0.55,
        /** The reel-in's little hop back from the water to the rod tip (its time is BALANCE's). */
        reelArcHeight: 0.6,
        /** The bite yanks the bobber this far under. */
        biteDepth: 0.28,
        /** Fake nibbles while waiting: a dip this deep, once per period (cosmetic, unseeded). */
        nibbleDepth: 0.06,
        nibblePeriodMs: 2_600,
        /** The rod, from the hand: out over the water and up, world units. */
        rodVector: [0.2, 1.05, -0.75] as readonly [number, number, number],
        /** Line sag at rest and after a missed bite (world units at mid-span). */
        lineSag: 0.35,
        slackSag: 1.1,
        /** The bite's fish shadow just under the surface: radius, and how far under. */
        fishRadius: 0.42,
        fishDepth: 0.08,
        /** Splash rings: final radius and life. */
        ringRadius: 0.9,
        ringMs: 750,
        /** The leap's apex over the straight line from the water to the jetty. */
        leapArcHeight: 2.6,
        /** Where the catch lands: beside the leader, on the deck. */
        catchLanding: [0.55, 0.45, -2.3] as readonly [number, number, number],
        /** The "!" over the leader on the bite: how high over the feet, and for how long. */
        emoteRise: 1.45,
        emoteMs: 900,
        /** An item catch's icon, world units across. */
        itemSize: 0.45,
    },
    /**
     * What Settings → Video draws at the lake (#3531): the store's presets
     * (`GRAPHICS.presets`) read as the lake's levers, never presets of its
     * own. The pixel ratio is the preset's render scale under the player's
     * DPR cap (`graphicsPixelRatio`), and the fps cap holds the frame rate,
     * as in the camp. Read by `lakeGraphics` (`view-3d/lakeside-scene.ts`).
     */
    graphics: {
        /**
         * Each preset's water. Light is D9's step (F3D-7), measured under
         * SwiftShader on a 390x844 DPR-3 phone profile (the floor, doc 44
         * §9.2): Full held 26-27 fps and the water is the whole cost (hidden,
         * 54 fps), so Light is a coarser plane (64x64: 35 fps alone) with the
         * water's two ripple layers and sky lookup compiled out (`LAKE_LIGHT`).
         * Low and the software row draw it; the lake's old half-resolution
         * buffer is Low's 0.75 render scale now.
         */
        water: {
            software: 'light',
            low: 'light',
            medium: 'full',
            high: 'full',
            ultra: 'full',
        } satisfies Record<GraphicsPreset, LakeWater>,
        /** Light water's plane: segments a side. */
        lightWaterSegments: 64,
        /**
         * A Custom row (one Advanced control moved off a preset) has no
         * preset to look up: it draws Light water below this render scale,
         * as Low's 0.75 does, and Full from it.
         */
        customLightWaterBelowRenderScale: 1,
        /**
         * The fog closes no further out than the preset's draw distance
         * times this. The lake is a bigger world than the camp: its far
         * shore stands ~110 units off the camera, where the camp's whole
         * forest is inside 90. So Low's 45 closes the fog at 135, the hills
         * gone and the far shore dim in it, and Medium's 65 (195) already
         * passes every palette's own fog (160-190), so from Medium up the
         * lake is as designed.
         */
        fogPerDrawDistance: 3,
    },
    /**
     * The shared pier (doc 108): the other players who are fishing, round
     * you. Who stands where is `lib/pier/pier-places.ts`, what they hold up
     * `lib/pier/pier-anglers.ts`; both read their numbers here.
     */
    pier: {
        /** Places on the two arms together, and along the shore: with you, a full world of 50. */
        armPlaces: 12,
        shorePlaces: 37,
        /**
         * How many of the others each preset draws, nearest place first.
         * Loading them is the price, not drawing them (doc 108 §8): two
         * animations are ~2 MB of memory each, so a full room is ~100 MB.
         */
        drawn: {
            software: 12,
            low: 12,
            medium: 24,
            high: 49,
            ultra: 49,
        } satisfies Record<GraphicsPreset, number>,
        /**
         * A Custom row has no preset to look up. Under this render scale it
         * draws Low's, the line `customLightWaterBelowRenderScale` draws for
         * the water; from it, High's with textures of at least
         * `customAllFromTextureSize`, and Medium's with smaller ones. So a
         * preset's own numbers, read as a Custom row, give that preset's count.
         */
        customLowBelowRenderScale: 1,
        customAllFromTextureSize: 1024,
        /**
         * The arms: x of the first place on each side of you, and the step
         * to the next, world units. Six fit on one jetty model turned
         * sideways (7.5 long, from the deck's edge at 0.8), a step apart that
         * a held catch at its widest (1.25 tiles) does not reach across.
         */
        arm: { first: 1.6, spacing: 1.25 },
        /**
         * Where the lake opens, and where Recenter returns, when others are
         * there as it opens: far enough out for the arms (doc 108 §7).
         * `upright` is a view taller than it is wide. Alone it is
         * `camera.startDistance`. Arms that come up later move nothing.
         */
        openDistance: { wide: 12, upright: 15 },
        /** The shore: the same two numbers, clear of the jetty's foot, and how far back from the waterline they stand. */
        shore: { first: 3, spacing: 1.5, inland: 0.6 },
        /**
         * How far out each of the others casts, nearest and farthest, spread
         * over the places: from an arm, world units off their feet (yours
         * lies past them all, at `reel.bobberRest`); from the shore, off the
         * waterline there. Behind an arm the water is a strip, and a bobber
         * keeps `clearOfDeck` off the deck.
         */
        castOut: { arm: [4.4, 6], shore: [1.6, 2.4], clearOfDeck: 0.5 } as {
            readonly arm: readonly [number, number];
            readonly shore: readonly [number, number];
            readonly clearOfDeck: number;
        },
        /** Pictures fetched at once for the others, their catches included, nearest place first (doc 108 §8). */
        loadsAtOnce: 4,
        /** The widest a held catch is drawn, world units (a tile is one): a place is this wide, so it never covers the next angler. */
        catchMaxWidth: 1.25,
        /**
         * Over an angler's head: a catch's feet, and the bite's "!" this much
         * higher. The head is the frame's top less the `headroomTexels` a
         * sheet usually leaves empty, and never over `overheadMax`, so a
         * giant's catch is held in front of it, in the picture.
         */
        headroomTexels: 5,
        overheadMax: 2.2,
        markOverHead: 0.3,
        /** The longest a catch is held up; the angler's next phase puts it away sooner. */
        catchHoldMs: 6_000,
        /** One angler's catches are shown at most this often. */
        catchGapMs: 5_000,
        /** "Landed a rare" is said at most this often, whoever landed it. */
        rareLineGapMs: 10_000,
        /** How long that line and its Cheer button show, once they do. */
        cheerOfferMs: 8_000,
        /** How long the line about your own cheer shows. */
        cheeredLineMs: 4_000,
        /** How long your Pokémon stays turned to the angler it cheers for, from its hop on. */
        cheerTurnMs: 1_500,
        /**
         * The names and bubbles over the anglers (`pier-label-layout.ts`), CSS
         * px of the pond's own pane: `gap` between a label and a head or
         * another label, `edge` from the lake's edges, and `tailInset` from a
         * bubble's end to where its tail may still stand. A label pushed up
         * by more than `rise` of the lake's height is left out.
         */
        labels: { nearestNamed: 3, gap: 2, edge: 4, tailInset: 8, rise: 0.35 },
    },
} as const;

/** How the lake's water is drawn: as designed, or D9's Light plane. */
export type LakeWater = 'full' | 'light';
