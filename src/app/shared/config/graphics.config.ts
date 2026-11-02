/**
 * The 3D views' video settings (#3531): four presets, and what Auto reads
 * to pick one. The numbers are the camp vertical slice's table
 * (`docs/art/camp-3d-tripo-pilot/README.md` on the pilot branch, "Video
 * settings"), which the slice was tuned against on real hardware. Types
 * and the rules that read this are `shared/lib/three/graphics-settings.ts`.
 *
 * Deliberately free of three.js: settings code and the main chunk may read it.
 */
export const GRAPHICS = {
    presets: {
        low: {
            modelTier: 'phone', textureSize: 512, shadowMapSize: 0, ambientOcclusion: false, bloom: false,
            foliageDensity: 0.35, drawDistance: 45, renderScale: 0.75, impostorFrom: 22,
        },
        medium: {
            modelTier: 'phone', textureSize: 512, shadowMapSize: 1024, ambientOcclusion: false, bloom: true,
            foliageDensity: 0.6, drawDistance: 65, renderScale: 1, impostorFrom: 30,
        },
        high: {
            modelTier: 'desktop', textureSize: 1024, shadowMapSize: 2048, ambientOcclusion: true, bloom: true,
            foliageDensity: 0.85, drawDistance: 90, renderScale: 1, impostorFrom: 40,
        },
        ultra: {
            modelTier: 'high', textureSize: 2048, shadowMapSize: 4096, ambientOcclusion: true, bloom: true,
            foliageDensity: 1, drawDistance: 130, renderScale: 1.5, impostorFrom: 70,
        },
    },
    /** Render scale multiplies the device pixel ratio clamped to this. */
    maxDevicePixelRatio: 2,
    /**
     * Auto's first guess, from the GPU string and `navigator.deviceMemory`
     * (GB; browsers that hide it count as `defaultMemoryGb`).
     */
    auto: {
        defaultMemoryGb: 8,
        /** A phone GPU gets Medium from this much memory, Low below it. */
        mobileMediumMinGb: 6,
        /** A discrete GPU gets Ultra from this much memory, High below it. */
        ultraMinGb: 8,
    },
    /**
     * Auto's fps probe: frames `fromFrame`..`toFrame` are timed once, and
     * the guess steps down one preset under `stepDownBelowFps`, or up one
     * over `stepUpAboveFps` on a device with `stepUpMinGb` or more.
     */
    probe: {
        fromFrame: 20,
        toFrame: 80,
        stepDownBelowFps: 38,
        stepUpAboveFps: 58,
        stepUpMinGb: 8,
    },
} as const;
