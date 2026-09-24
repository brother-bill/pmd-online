/**
 * Every number the Lakeside 3D view (doc 44) renders by — the spike's
 * `spike-tuning.ts`, promoted, plus the palettes and the clock the spike kept
 * inline.
 *
 * Deliberately free of three.js: the pond dialog and the settings read this
 * file, and neither may pull the renderer into the main chunk. Colours are
 * plain display-space RGB triples (0..1); the scene turns them into
 * `THREE.Color`s inside the lazy chunk.
 *
 * GAMEPLAY knobs (the timing bar's reps, sweep and window, the wrangle) are
 * `balance.config.ts`'s (`fish3d*`); the `reel` block here is only how the
 * reel LOOKS on the lake.
 */

/** Display-space RGB, 0..1 per channel. */
export type Rgb = readonly [number, number, number];

/** One lighting state of the lake. Day and night today; dawn/dusk are F3D-6. */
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
};

export const FISHING_3D = {
    /** One sprite texel in world units: 24 texels to a tile, as in the 2D game. */
    worldPerTexel: 1 / 24,
    cameraFovDeg: 45,
    cameraNear: 0.1,
    cameraFar: 1000,
    /** Drawing-buffer pixel ratio cap; phones report 3, and 3 costs 2.25x of 2. */
    maxPixelRatio: 2,
    /**
     * The spike's camera, which the owner called great (2026-09-24) — kept
     * as it was. `LakesideCamera` (features/fishing-3d) turns input into it.
     */
    orbit: {
        /** Radians. 0 = directly behind the leader, looking over their shoulder. */
        startAzimuth: 0.35,
        /** Radians from straight down. */
        startPolar: 1.3,
        startDistance: 9,
        minDistance: 4,
        maxDistance: 18,
        minPolar: 0.35,
        maxPolar: 1.45,
        /** Pivot height above the leader's feet: orbiting the CHARACTER. */
        pivotRise: 0.7,
        /** World units the camera aims past the pivot, and how far above. */
        lookAhead: 2.5,
        lookRise: 0.6,
        /** The lens never dips below this, so it stays above the swell. */
        minCameraY: 0.4,
        /** Mouse or one-finger drag, radians per CSS pixel. */
        dragRadPerPx: 0.006,
        /** Either stick at full deflection. */
        stickRadPerSec: 2.2,
        /** Arrows / WASD: the keyboard's stick, a touch slower than a thumb's full push. */
        keyRadPerSec: 1.6,
        /** Radial stick deadzone, and the triggers' resting-drift floor. */
        stickDeadzone: 0.15,
        /** Fraction of the distance one wheel pixel moves the camera (the spike's). */
        zoomPerWheelPx: 0.001,
        /** Q/E, -/+ and LT/RT at full travel, world units per second. */
        zoomPerSec: 8,
        /** Exponential smoothing rate (1/s). Reduced motion snaps instead. */
        damping: 12,
    },
    /** Where the leader stands: the end of the jetty, facing the water (-z). */
    leaderAnchor: [0, 0.45, -2.9] as readonly [number, number, number],
    /** Day <-> night cross-fade. Reduced motion cuts instead (doc 44 §3.1). */
    dayNightBlendMs: 1200,
    /**
     * The device-clock day (D3): dusk 18:00-20:00, night 20:00-06:00, dawn
     * 06:00-08:00. Dusk and dawn ramp the day/night blend linearly across
     * their two hours until F3D-6 gives them palettes of their own.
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
    palettes: { day: DAY, night: NIGHT },
    /** Seed for the tree and hill scatter, so every screenshot has the same bank. */
    sceneryScatterSeed: 44,
    treeCount: 70,
    hillCount: 14,
    /**
     * The reel's PRESENTATION on the lake (F3D-5, doc 44 §2.1, §2.5): where
     * the bobber sits, how the tackle moves, how the fish swims. None of it
     * changes an outcome — the reel's rules are `balance.config.ts`'s
     * `fish3d*` knobs and `FishingMachine3d`'s.
     */
    reel: {
        /** Where the bobber floats, world XZ: about seven tiles out, a touch right. */
        bobberRest: [0.9, -9.8] as readonly [number, number],
        /** The cast: the bobber's flight from the rod tip, and the throw's hold. */
        castMs: 700,
        castArcHeight: 2.2,
        /** The bite yanks the bobber this far under. */
        biteDepth: 0.28,
        /** Fake nibbles while waiting: a dip this deep, once per period (cosmetic, unseeded). */
        nibbleDepth: 0.06,
        nibblePeriodMs: 2_600,
        /** The rod, from the hand: out over the water and up, world units. */
        rodVector: [0.2, 1.05, -0.75] as readonly [number, number, number],
        /** How far the rod tip leans with the pull in the wrangle (world units at full pull). */
        rodLean: 0.45,
        /** Line sag at rest and on a slack line (world units at mid-span). */
        lineSag: 0.35,
        slackSag: 1.1,
        /** The fish's swim speed in the wrangle, and the box it stays in around the bobber. */
        fishSpeed: 1.6,
        fishRangeX: 3.2,
        fishRangeAway: 3,
        /** The fish's shadow just under the surface: radius, and how far under. */
        fishRadius: 0.42,
        fishDepth: 0.08,
        /** Escape: the wake heads out and fades over this long. */
        escapeFadeMs: 1_200,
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
        /** A stick or key pull counts past this share of full travel. */
        pullThreshold: 0.35,
    },
    /**
     * D9's quality step (F3D-7): what "Light" draws. Measured under
     * SwiftShader on a 390x844 DPR-3 phone profile (the floor, doc 44 §9.2):
     * Full held 26-27 fps; the water is the whole cost (hidden, 54 fps), so
     * Light is a coarser plane (64x64: 35 fps alone), half the drawing
     * buffer per axis, and the water's two ripple layers and sky lookup off.
     */
    light: {
        maxPixelRatio: 1,
        waterSegments: 64,
    },
    /**
     * Auto (the default): after the lake has drawn for `warmupMs`, bench
     * `sampleMs` of frames and step down to Light under `minFps` — D9's
     * "automatic step from the first seconds of frame times".
     */
    autoQuality: {
        warmupMs: 1_000,
        sampleMs: 2_000,
        minFps: 30,
    },
} as const;

/** The player's answer to "what time is it at the lake?" (D3). */
export type LakeTimeMode = 'clock' | 'day' | 'night';
export const LAKE_TIME_MODES: readonly LakeTimeMode[] = ['clock', 'day', 'night'];

/** How much the lake draws (D9, F3D-7): measured for the device, or pinned. */
export type LakeQualityMode = 'auto' | 'full' | 'light';
export const LAKE_QUALITY_MODES: readonly LakeQualityMode[] = ['auto', 'full', 'light'];
/** What a frame is actually drawn at, once Auto has decided. */
export type LakeQuality = Exclude<LakeQualityMode, 'auto'>;
