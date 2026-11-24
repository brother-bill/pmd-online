/**
 * The camp's 3D effects (`camp-3d-vfx.ts`, its own lazy chunk, and the
 * small host the camp chunk keeps, `camp-3d-fire-host.ts`). Free of
 * three.js. Apart from `CAMP_3D` (`camp-3d.config.ts`) so the fire, water,
 * smoke and chimney work that grows here never has to touch that file.
 *
 * - **`fire`**: the campfire's fire (`CampFire`, owner 2026-11-04): the
 *   slice's, value for value, scaled by `scale` from its 1.35-unit ring to
 *   the camp's 0.8 one. `fromDensity`: lit (point light, flames, embers,
 *   smoke) from this much ground cover up: Medium (0.6) and higher; Low
 *   (0.35) shows the glow alone, and neither Low nor the software row
 *   fetches the effects' chunk. Ground cover is the video setting that
 *   already says "this device can afford the extra draws", so a Custom
 *   slider set below it puts the fire out with the grass. `timeFactor`: the
 *   light by time of day; the night's was raised from 1.5 when the night's
 *   floor lifted the moonlight (2026-11-20), so at the ring the fire still
 *   lights the ground at least as much as the whole night does, and its
 *   pool reads. `baseLift`: the flames' base over the ground, on the
 *   ring's logs. The light and the glow (`light`, `glow`) are the camp
 *   chunk's, there from the fire's first frame; the particles (`flames`,
 *   `embers`, `smoke`) are the effects chunk's, joining a standing fire
 *   when it lands.
 * - **`drawBudget`**: what the effects add to `CAMP_3D.drawBudget` once
 *   their chunk has landed, for each fire, held EXACTLY by
 *   `camp-3d-scene.spec.ts` ("phone tiers"): the flames, the embers and
 *   the smoke, one point draw each at Full (High). None casts the sun's
 *   shadow and GTAO sees none. Light (Low) draws none and fetches nothing.
 *   The fire's glow is the camp chunk's, a sprite in every tier's budget.
 *   Recorded 2026-11-24, when the particles left the camp chunk.
 */
export const CAMP_3D_VFX = {
    fire: {
        scale: 0.6,
        fromDensity: 0.5,
        baseLift: 0.08,
        timeFactor: { day: 0.6, golden: 1, night: 2.2 },
        light: { colour: 0xff8a3a, intensity: 3.2, distance: 7, decay: 1.8, lift: 0.6 },
        flames: { count: 46, size: 0.32, rise: 0.75, speed: 1.3, spread: 0.06, radius: 0.16 },
        embers: { count: 30, size: 0.05, rise: 2.4, speed: 0.35, spread: 0.5, radius: 0.16 },
        smoke: { count: 16, size: 0.6, rise: 3.2, speed: 0.12, spread: 0.5, radius: 0.12, lift: 0.5 },
        glow: { scale: 1.5, opacity: 0.4, lift: 0.35 },
    },
    drawBudget: {
        full: { main: 3, shadow: 0, ao: 0 },
        light: { main: 0, shadow: 0, ao: 0 },
    },
} as const;
