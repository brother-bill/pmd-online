/**
 * The 3D views' video settings (#3531): four presets, and what Auto reads
 * to pick one. The numbers are the camp vertical slice's table
 * (`docs/art/camp-3d-tripo-pilot/README.md` on the pilot branch, "Video
 * settings"), which the slice was tuned against on real hardware. Types
 * and the rules that read this are `shared/lib/graphics/graphics-settings.ts`.
 *
 * A fifth row, `software`, sits below Low and is never offered as a choice:
 * Auto picks it when the view's context is a software rasteriser
 * (SwiftShader, llvmpipe, Windows' Basic Render Driver), where the camp is
 * bound by its instance count rather than its pixels (doc 67 §9.2).
 *
 * Deliberately free of three.js: settings code and the main chunk may read it.
 */
export const GRAPHICS = {
    /**
     * The last six columns are the software row's levers and change
     * nothing on the four player presets: `groundStepScale` multiplies the
     * ground's vertex spacing outside the camp (`CAMP_3D.world.coarseStep`;
     * the camp's own heightfield grid never changes), `coverShare` is the
     * share of the scattered flowers, ferns, bushes and rocks drawn after
     * the density and its floors (the pond's ring of rocks always stays),
     * and `farTreeShare` the share of the trees past `thinTreesFrom`
     * (world units from the camp's centre) drawn, spread evenly over every
     * distance: the far forest thins, the ring round the camp stays.
     * `maxPixels` is the most pixels a view draws, whatever the window's
     * size (0 is no limit): a software rasteriser shades every pixel on the
     * CPU, so at 1920×919 the row cost 3.4 times what it was tuned at
     * (doc 67 §9.3). `plainLight` lights what has a vertex every few
     * pixels at its vertices, and leaves out what only a graphics card
     * draws for next to nothing: multisampled edges and highlights.
     */
    presets: {
        software: {
            modelTier: 'phone', textureSize: 512, shadowMapSize: 0, ambientOcclusion: false, bloom: false,
            foliageDensity: 0.35, drawDistance: 45, renderScale: 0.75, impostorFrom: 0,
            groundStepScale: 3, coverShare: 0.25, thinTreesFrom: 16, farTreeShare: 0.3, maxPixels: 460_000, plainLight: true,
        },
        low: {
            modelTier: 'phone', textureSize: 512, shadowMapSize: 0, ambientOcclusion: false, bloom: false,
            foliageDensity: 0.35, drawDistance: 45, renderScale: 0.75, impostorFrom: 22,
            groundStepScale: 1, coverShare: 1, thinTreesFrom: 0, farTreeShare: 1, maxPixels: 0, plainLight: false,
        },
        medium: {
            modelTier: 'phone', textureSize: 512, shadowMapSize: 1024, ambientOcclusion: false, bloom: true,
            foliageDensity: 0.6, drawDistance: 65, renderScale: 1, impostorFrom: 30,
            groundStepScale: 1, coverShare: 1, thinTreesFrom: 0, farTreeShare: 1, maxPixels: 0, plainLight: false,
        },
        high: {
            modelTier: 'desktop', textureSize: 1024, shadowMapSize: 2048, ambientOcclusion: true, bloom: true,
            foliageDensity: 0.85, drawDistance: 90, renderScale: 1, impostorFrom: 40,
            groundStepScale: 1, coverShare: 1, thinTreesFrom: 0, farTreeShare: 1, maxPixels: 0, plainLight: false,
        },
        ultra: {
            modelTier: 'high', textureSize: 2048, shadowMapSize: 4096, ambientOcclusion: true, bloom: true,
            foliageDensity: 1, drawDistance: 130, renderScale: 1.5, impostorFrom: 70,
            groundStepScale: 1, coverShare: 1, thinTreesFrom: 0, farTreeShare: 1, maxPixels: 0, plainLight: false,
        },
    },
    /** The most a stored Custom row may coarsen the ground by (`groundStepScale`). */
    maxGroundStepScale: 4,
    /** Render scale multiplies the device pixel ratio clamped to this. */
    maxDevicePixelRatio: 2,
    /**
     * Auto's first guess, from the GPU string and `navigator.deviceMemory`
     * (GB; browsers that hide it count as `defaultMemoryGb`, an iPhone's as
     * `hiddenIphoneMemoryGb`).
     */
    auto: {
        defaultMemoryGb: 8,
        /**
         * What an iPhone whose browser hides its memory counts as (owner,
         * 2026-12-24): under `mobileMediumMinGb`, so Auto starts it at Low,
         * without Medium's bloom buffers, and under `probe.stepUpMinGb`, so a
         * fast phone is not stepped back up to them.
         */
        hiddenIphoneMemoryGb: 4,
        /** A phone GPU gets Medium from this much memory, Low below it. */
        mobileMediumMinGb: 6,
        /** A discrete GPU gets Ultra from this much memory, High below it (before `maxPreset`). */
        ultraMinGb: 8,
        /**
         * The highest preset Auto ever picks, from its guess, its probe or a
         * verdict an earlier build stored (owner, 2026-12-06: High was laggy
         * even on a strong machine). High and Ultra are the player's to choose.
         */
        maxPreset: 'medium',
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
