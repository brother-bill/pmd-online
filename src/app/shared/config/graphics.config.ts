/**
 * The 3D views' video settings (#3531): four presets, and what Auto reads
 * to pick one. The numbers are the camp vertical slice's table
 * (`docs/art/camp-3d-tripo-pilot/README.md` on the pilot branch, "Video
 * settings"), which the slice was tuned against on real hardware. Types
 * and the rules that read this are `shared/lib/graphics/graphics-settings.ts`.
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
    /**
     * Auto's watch after its probe (owner's brief, 2026-11-02): a camp that
     * holds under `belowFps` for `forMs` steps Auto down one preset, and the
     * player is told once per device. It sleeps while an fps cap at or under
     * `belowFps` is set (the player chose that rate), and a frame gap over
     * `gapMs` (a hidden tab, a debugger) starts the window again rather than
     * counting as slowness.
     */
    watchdog: {
        belowFps: 45,
        forMs: 10_000,
        gapMs: 500,
    },
    /**
     * The Advanced controls' choices (Settings → Video). Each preset row is
     * one of them, so a preset is always a point the controls can show; the
     * render scale reaches 150 % because Ultra's row is 1.5.
     */
    controls: {
        /** Texture size → the model tier that ships it (`ModelTier`). */
        textureSizes: [
            { size: 512, tier: 'phone' },
            { size: 1024, tier: 'desktop' },
            { size: 2048, tier: 'high' },
        ],
        /** Off, Low, Medium, High: the presets' four shadow maps. */
        shadowMapSizes: [0, 1024, 2048, 4096],
        foliageDensity: { min: 0.35, max: 1, step: 0.05 },
        drawDistance: { min: 45, max: 130, step: 5 },
        renderScale: { min: 0.5, max: 1.5, step: 0.05 },
        /**
         * The device pixel ratio cap, a limit beside the preset rather than a
         * row of it: the slice's `min(devicePixelRatio, 2)` is the default.
         */
        devicePixelRatioCaps: [1, 1.5, 2],
        /** Frames per second; 0 is no cap (the display's own rate). */
        fpsCaps: [30, 60, 0],
    },
    /**
     * What each model tier is derived to from its master (the slice's "Prop
     * tiers" table): `scripts/derive-model-tiers.ts` reads it. Small props
     * (a torch, a barrel) take `smallPropScale` of the hero triangle budget.
     * `unsharpSigma` 0 is no unsharp mask; WebP quality applies to a
     * `--textures webp` run.
     */
    tiers: {
        high: { triangles: 45_000, textureSize: 2048, webpQuality: 88, unsharpSigma: 0 },
        desktop: { triangles: 15_000, textureSize: 1024, webpQuality: 88, unsharpSigma: 0.7 },
        phone: { triangles: 4_000, textureSize: 512, webpQuality: 82, unsharpSigma: 0.55 },
    },
    smallPropScale: 0.3,
    /**
     * The model bytes prefetched for a view the player may open next (the
     * camp's 3D, while its 2D plot offers it), across every model: the
     * slice's whole `high` tier is 8.27 MB, so this holds a camp's set at any
     * tier and no more.
     */
    prefetchMaxBytes: 12 * 1024 * 1024,
} as const;
