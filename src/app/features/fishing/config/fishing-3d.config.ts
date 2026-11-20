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
    readonly foam: Rgb;
    readonly hemiSky: Rgb;
    readonly hemiGround: Rgb;
    /** Multiples of PI: three's Lambert divides irradiance by PI. */
    readonly hemiIntensity: number;
    readonly sunIntensity: number;
    /** Multiplies the leader billboard (F3D-2). */
    readonly spriteTint: Rgb;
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
    foam: [0.95, 0.97, 1],
    hemiSky: [0.8, 0.88, 1],
    hemiGround: [0.45, 0.4, 0.3],
    hemiIntensity: 0.5,
    sunIntensity: 0.75,
    spriteTint: [1, 1, 1],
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
    foam: [0.98, 0.8, 0.66],
    hemiSky: [0.86, 0.62, 0.56],
    hemiGround: [0.32, 0.22, 0.2],
    hemiIntensity: 0.42,
    sunIntensity: 0.72,
    spriteTint: [1, 0.86, 0.76],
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
    foam: [0.98, 0.93, 0.9],
    hemiSky: [0.84, 0.8, 0.88],
    hemiGround: [0.38, 0.34, 0.3],
    hemiIntensity: 0.46,
    sunIntensity: 0.6,
    spriteTint: [1, 0.93, 0.9],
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
    foam: [0.45, 0.52, 0.65],
    hemiSky: [0.35, 0.42, 0.7],
    hemiGround: [0.1, 0.1, 0.14],
    hemiIntensity: 0.22,
    sunIntensity: 0.3,
    spriteTint: [0.58, 0.64, 0.86],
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
    water: {
        waveAmp: 1,
        /** Reduced motion keeps calm swells: frozen water reads as a bug (§3.1). */
        reducedMotionWaveAmp: 0.35,
        rippleStrength: 1,
        /** …and the moving ripples on top of the swell calm by the same share. */
        reducedMotionRippleStrength: 0.35,
        shininess: 180,
        specular: 1.4,
        /** Plane size and segments (doc 44 §6); the ladder's step 3 is 96. */
        size: 300,
        segments: 150,
    },
    palettes: { day: DAY, dusk: DUSK, night: NIGHT, dawn: DAWN },
    /** Seed for the tree and hill scatter, so every screenshot has the same bank. */
    sceneryScatterSeed: 44,
    treeCount: 70,
    hillCount: 14,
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
        farTreeCount: 110,
        /** How far out the far bank's shore runs (world z). */
        farShoreZ: -104,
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
} as const;

/** How the lake's water is drawn: as designed, or D9's Light plane. */
export type LakeWater = 'full' | 'light';
