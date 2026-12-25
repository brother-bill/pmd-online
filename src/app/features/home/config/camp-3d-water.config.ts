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
    /** Light moving on the bed: its cells per world unit, its speed, how bright, and the depth it is gone by. */
    caustics: { scale: 0.62, speed: 0.55, strength: 0.5, depth: 0.85 },
    /** Rings off a fall's foot: how close together, how fast, how far they carry, how steep, and the foam on their crests. */
    rings: { density: 8.5, speed: 4.6, fade: 0.62, steep: 0.34, foam: 0.5 },
    /** Foam flecks carried off by the current, from a fall's foot outward. */
    flecks: { scale: 2.6, speed: 0.42, share: 0.68, reach: 3.4, alpha: 0.75 },
    sunPath: { squash: 0.45, power: 24, broad: 0.09, sharpPower: 420, sharp: 1.2 },
    reflect: { base: 0.08, strength: 0.42 },
    shore: { softEdge: 0.1, wetDepth: 0.045, wet: 0.3, foamWidth: 0.025 },
} as const;

/**
 * The scenery kind whose model has falls painted into it (the Spring's
 * ledge, `camp-scenery.config.ts`, piece `ledge`): where one stands the
 * camp asks for the falls' own chunk (`camp-3d-falls.ts`). Its own export,
 * so the camp chunk carries this word and not the anchors below.
 */
export const CAMP_FALLS_KIND = 'spring_ledge';

/**
 * The Spring's falls, moving (`camp-3d-falls.ts`, owner 2026-11-24: the
 * painted falls are the largest bit of water in the golden-hour shot, and
 * they never moved). A thin animated sheet over each fall the ledge model
 * has painted on its face, and a soft mist and foam at the foot where it
 * meets the pool: two draws in all, however many falls, none casting a
 * shadow, none seen by GTAO. Drawn where the water's detail is (`detail.fromDensity`,
 * Medium and up); Low and the software row draw none and fetch nothing.
 * The colours are the pool's (the biome's `CampBiomeWater`, the water
 * ticket's), never new ones.
 *
 * - **Anchors** are in the model's own unit cube (`SCENERY_FOOTPRINT`'s
 *   frame: `x` across, `z` out of its face, toward the camera at yaw 0,
 *   and `y` up, measured from the model's base, not its centre). So
 *   they follow the piece wherever it stands, at whatever scale. Fitted by
 *   eye at High (the desktop tier) to the painted water on the face, read
 *   off the texture (2026-11-24): three falls, about 0.55 world units wide
 *   at the piece's 0.9, from the lip 2.6 units up the face to the ground.
 *   `sheets`: each fall's centre `x` and half-width `half`, a little wider
 *   than the paint, since the sheet's edge frays. `profile`: the sheet's
 *   top, `[y, z]` from the lip curling over to the brink; from the last
 *   point it falls straight down the face to the ground, then runs down the
 *   bank on the camp's own ground (`lift` over it, in steps of `step`,
 *   at most `run` world units) into the pool, ending `under` below the
 *   water line, where it fades out.
 * - **`flow`**: the streaks scroll down the sheet at `speed` world units a
 *   second; `across` and `along` are the streak noise's frequencies (across
 *   per half-width, along per world unit); `alpha` the sheet's opacity
 *   between and on the streaks; `light` how much of the sun's colour (the
 *   moon's by night) the bright streaks take.
 * - **`foam`**: a churned patch on the water at each fall's foot, `across`
 *   the fall's half-width times this, `along` world units out from the bank,
 *   `alpha` at its heart, `white` the share of the mist's colour over the
 *   pool's foam: churned white water reads against the teal pool, where the
 *   shore's own foam line stays teal.
 * - **`mist`**: `puffs` soft cards a fall, turned to the lens, spread over
 *   its foot, each `size` world units, rising `rise` units over a life of
 *   `period` seconds and fading in and out; `alpha` at its peak, `white` the
 *   share of white over the foam's colour.
 * - Reduced motion: the scene's clock holds at 0, so the sheet is still and
 *   the mist stands where its life began, never moving.
 */
export const CAMP_3D_FALLS = {
    sheets: [
        { x: -0.233, half: 0.056 },
        { x: 0.056, half: 0.059 },
        { x: 0.298, half: 0.054 },
    ],
    profile: [[0.486, 0.262], [0.475, 0.306], [0.445, 0.334]] as readonly (readonly [number, number])[],
    lift: 0.04,
    step: 0.06,
    run: 2.4,
    under: 0.04,
    flow: { speed: 1.6, across: 7, along: 1.5, alpha: [0.5, 0.9], light: 0.22 },
    foam: { across: 1.7, along: 0.42, alpha: 0.85, white: 0.7 },
    mist: { puffs: 4, size: 0.5, rise: 0.55, period: 4.2, alpha: 0.4, white: 0.45 },
    renderOrder: 3,
} as const;
