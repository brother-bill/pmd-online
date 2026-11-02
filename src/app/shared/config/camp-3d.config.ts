/**
 * The camp's 3D ground (ticket #3303, step 3): presentation only. The plot's
 * rules, the yard grid, the walker and the save never read anything here.
 *
 * The ground is an authored 8-bit heightmap, `public/maps/heightmaps/<camp>.png`,
 * one texel per `texelPx` painting px, sampled by `features/camp-3d/
 * camp-heightfield.ts` and drawn by `camp-terrain.ts` with the camp's own
 * painting draped over it. Every length here is world units, and the
 * world-per-px scale is the home view's (`HOME_3D.cellWorld / CELL_PX`:
 * one 16 px yard cell is half a unit), so the house and the yard pieces
 * stand on this ground at the size they already have.
 *
 * Deliberately free of three.js: the authoring script and the heightfield
 * read this file, and neither may pull the renderer into the main chunk.
 */
export const CAMP_3D = {
    /** Painting px per heightmap texel: 504×552 is 63×69. */
    texelPx: 8,
    /** World units per painting px — the home view's scale, by hand so this file imports nothing. */
    worldPerPx: 0.5 / 16,
    /**
     * The height a texel of 255 stands at, in world units: 40 painting px
     * of rise. The tree bank at a camp's edge climbs to about two thirds of
     * it (`author.bankRise`), so the top of the range stays for a hand edit.
     */
    heightWorld: 1.25,
    /**
     * The steepest ground the walker may stand on: rise over run, world per
     * world. The authored clearing stays well under it (its ripples reach
     * about 0.17), and `camp-heightfield.spec.ts` sweeps every walkable cell.
     */
    maxWalkSlope: 0.5,
    /**
     * `pnpm run author:camp-heightmap <camp>`'s first pass, in texel values
     * (0..255) and painting px. Only the script reads these; the PNG it
     * writes is the artefact, and a hand edit of it owes nothing to them.
     */
    author: {
        /** The clearing's floor. Not 0: a hand-dug hollow needs somewhere to go. */
        floor: 72,
        /** The clearing climbs this much from its south edge to its north. */
        clearingRise: 28,
        /** Soft ripples over the clearing: amplitude, and wavelength in painting px. */
        rippleAmplitude: 10,
        rippleWavelengthPx: 112,
        /** The tree bank's rise over the ground beside it, and how many texels it takes. */
        bankRise: 110,
        bankRampTexels: 4,
        /** The flat yard square blends into the ground over this many painting px past its edge. */
        yardBlendPx: 48,
    },
    /**
     * The camp scene (`Camp3dScene`): its lens, and the lift of what lies
     * flat on the ground. The lens is the home view's, with a far plane
     * that holds a whole camp (the forest is about 16×17 units).
     */
    view: {
        cameraFovDeg: 40,
        cameraNear: 0.05,
        cameraFar: 80,
        /** The sky behind the camp's edge, where the painting stops. */
        background: 0x0a0c14,
        /** The camera's pivot, this far over the ground under it. */
        pivotRise: 0.35,
        /** A contact shadow sits this far over the ground, off the painting. */
        shadowLift: 0.006,
    },
    /**
     * The two qualities (`ThreeQualitySettingService`). Full draws at up to
     * two device px per CSS px with the yard's contact shadows; Light at
     * one, without them. Neither turns on the renderer's shadow map: a
     * contact shadow is a blob on the ground, never a shadow pass.
     */
    quality: {
        full: { maxDevicePixelRatio: 2, contactShadows: true },
        light: { maxDevicePixelRatio: 1, contactShadows: false },
    },
    /**
     * The draw-call budget (`camp-3d-scene.spec.ts`): the terrain is one,
     * the house at most `houseCalls` (one unlit plane for both of its
     * sheets), each yard piece and each actor one, and `sceneryCalls` for
     * the rest: the road sign, and every contact shadow as ONE instanced draw.
     */
    houseCalls: 1,
    sceneryCalls: 2,
} as const;
