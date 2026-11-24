/**
 * The camp water's look at camp scale (`camp-3d-water.ts`, owner
 * 2026-11-24: "the water still reads as a flat colored plane"). The shared
 * water (`shared/lib/three/water-shaders.ts`) is the lake's, whose waves
 * run 6 to 18 world units long; an 8-unit pool sees one tilted plane of
 * them. These are the camp's own numbers on top, in the same one draw.
 * The colours and the shore's depths stay `CAMP_3D.water`'s and the
 * biome's rows. Free of three.js.
 *
 * - **`detail`**: two scrolling value-noise layers for the surface's normal,
 *   `scales` (1/world units: wavelengths of about 0.5 and 0.25 units) at
 *   `strengths`, each drifting by its own `drift` (world units a second)
 *   plus the pool's flow, the second at `flowShare` of the flow. Faded out
 *   from `fade.from` to `fade.to` units from the camera, as the shared
 *   water fades its ripples, so no detail is left to alias into sparkle far
 *   off (WCAG 2.3.1). Drawn from `fromDensity` of ground cover up, the
 *   fire's rule (`CAMP_3D_VFX.fire.fromDensity`): Medium and up. Low and
 *   the software row keep the shared water's normal and today's cost; a
 *   change of setting recompiles the one program.
 * - **`flows`**: a pool's current along its axis, world units a second, by
 *   pool id (`CampBiomePool.id`); absent, still water (the Spring's pool,
 *   the west pond). The Canyon's river runs west to east, south under the
 *   bridge.
 * - **`sunPath`**: the sun's (by night the moon's) glitter on the water: a
 *   specular on vectors whose height is squashed by `squash`, so it
 *   stretches toward the light into a path, `broad` at `power` and a sharp
 *   glint `sharp` at `sharpPower` (detail only). Coloured by the light, so
 *   warm at golden hour and the moon's cool blue at night.
 * - **`reflect`**: the camp's own sky (`camp-3d-sky-glsl.ts`) in the
 *   water, `base` of it face on, rising to all of it at a grazing angle
 *   (cubed), times `strength`.
 * - **`shore`**: the surface fades in over `softEdge` of depth; just past
 *   the waterline the ground reads wet, darkened by `wet` over `wetDepth`
 *   (its own colour, only darker: a tinted band read as an outline); the
 *   foam is a broken line `foamWidth` wide at `CAMP_3D.water.foamDepth`.
 */
export const CAMP_3D_WATER = {
    detail: {
        fromDensity: 0.5,
        scales: [1.9, 4.3],
        strengths: [0.2, 0.12],
        drift: [[0.11, 0.07], [-0.08, 0.12]],
        flowShare: 1.5,
        fade: { from: 16, to: 42 },
    },
    flows: {
        'river-west': [0.5, 0],
        'river-bend': [0.48, -0.12],
        'river-bridge': [0, 0.5],
        'river-east': [0.5, 0],
    } as Readonly<Record<string, readonly [number, number]>>,
    sunPath: { squash: 0.45, power: 24, broad: 0.09, sharpPower: 420, sharp: 1.2 },
    reflect: { base: 0.08, strength: 0.42 },
    shore: { softEdge: 0.1, wetDepth: 0.045, wet: 0.3, foamWidth: 0.025 },
} as const;
