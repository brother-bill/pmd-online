/**
 * Every number the `?fishing3d=1` spike tunes by. THROWAWAY — see
 * spike-logic.ts.
 *
 * These are NOT in balance.config.ts on purpose: the spike is deleted as a
 * directory, and a block of dead knobs left behind in the one file every
 * other feature reads is how config rots. Doc 44 §4.6 names the real
 * balance.config.ts keys F3D-4 adds, with these values as the starting point.
 */
export const SPIKE_TUNING = {
    /** One sprite texel in world units: 24 texels to a tile, as in the 2D game. */
    worldPerTexel: 1 / 24,
    cameraFovDeg: 45,
    /** Drawing-buffer pixel ratio cap; phones report 3, and 3 costs 2.25x of 2. */
    maxPixelRatio: 2,
    orbit: {
        /** Radians. 0 = directly behind the leader, looking over their shoulder. */
        startAzimuth: 0.35,
        /** Radians from straight down. */
        startPolar: 1.3,
        startDistance: 9,
        minDistance: 4,
        maxDistance: 18,
        minPolar: 0.35,
        /** World units the camera aims past the leader, and how far above. */
        lookAhead: 2.5,
        lookRise: 0.6,
        maxPolar: 1.45,
        dragRadPerPx: 0.006,
        stickRadPerSec: 2.2,
        keyRadPerSec: 1.6,
        zoomPerWheelPx: 0.01,
        zoomPerSec: 8,
        /** Exponential smoothing rate (1/s). Reduced motion snaps instead. */
        damping: 12,
    },
    /** Day <-> night cross-fade. Reduced motion cuts instead. */
    dayNightBlendMs: 1200,
    timing: {
        /** Stops per catch; the design scales this by rarity (doc 44 §4.3). */
        reps: 3,
        /** Marker travel, bottom to top. */
        sweepMs: 1100,
        /** Green zone height as a fraction of the bar, before the a11y scale. */
        zoneFraction: 0.18,
        /** The accessibility setting's steps (doc 44 §4.4). */
        windowScales: [1, 1.5, 2] as readonly number[],
        resultHoldMs: 1400,
    },
    water: { waveAmp: 1, rippleStrength: 1, shininess: 180, specular: 1.4 },
} as const;
