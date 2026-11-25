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
 *   chunk's, there from the fire's first frame; the flame (`flame`: its
 *   kind and its height before `scale`), the `embers` and the `smoke` are
 *   the effects chunk's, joining a standing fire when it lands. (The
 *   smoke's other rows are `smoke`'s, below.)
 * - **`flame`**: the flame's kinds (`CampFlame`, `camp-3d-flame.ts`, the
 *   campfire flame ticket). A campfire is five tongues, a torch two, a
 *   lantern one calm one; the next ticket stands the small ones on torches
 *   and lanterns. `sideHeat`: how much of the yellow core a flanking tongue
 *   shows (the middle one shows all of it), so a fire is hottest at its
 *   heart. `ringDepth`: how far behind the middle tongue the outermost
 *   flanking pair stands, a share of the height, in view space.
 *   `renderOrder`: drawn after the fire's additive glow sprite (6), which
 *   otherwise washed the flame's heart white at night.
 * - **`smoke`**: the smoke column (`CampSmokeColumn`, `camp-3d-smoke.ts`,
 *   the campfire smoke ticket), which replaced 16 soft point puffs at a
 *   tenth of an alpha that barely read. The fire's row (`fire.smoke`) is its
 *   kind, its height and how far over the flames' base it leaves, before
 *   `scale` (2.4 and 0.45 world units). A kind (`kinds`) is its shape and
 *   motion, every width a share of the height: a campfire's today, and a
 *   chimney adds its own row with `footGlow` 0. `segments`: the ribbon's
 *   rows up the column. `colour` and `alpha` are the light by time of day
 *   (gray-white by day, warm at golden hour, cool and faint at night,
 *   linear RGB), and `foot` the fire's orange on the column's lowest `reach`
 *   after dusk. `renderOrder`: before the glow (6) and the flame (7), so
 *   the flame stands in front of its smoke.
 * - **`drawBudget`**: what the effects add to `CAMP_3D.drawBudget` once
 *   their chunk has landed, for each fire, held EXACTLY by
 *   `camp-3d-scene.spec.ts` ("phone tiers"): the flame (one mesh of
 *   cards), the embers (a point draw) and the smoke (a ribbon), one draw each
 *   at Full (High). None casts the sun's shadow (the flame is marked
 *   `castsNoShadow`) and GTAO sees none. Light (Low) draws none and fetches nothing.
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
        flame: { kind: 'campfire', size: 1 },
        embers: { count: 30, size: 0.05, rise: 2.4, speed: 0.35, spread: 0.5, radius: 0.16 },
        smoke: { kind: 'campfire', height: 4, lift: 0.75 },
        glow: { scale: 1.5, opacity: 0.4, lift: 0.35 },
    },
    flame: {
        sideHeat: 0.35,
        ringDepth: 0.15,
        renderOrder: 7,
        kinds: {
            campfire: { tongues: 5, width: 0.3, spread: 0.28, side: [0.5, 0.8], lick: 0.36, speed: 1.4, erosion: 1.3, flicker: 0.07 },
            torch: { tongues: 2, width: 0.32, spread: 0.08, side: [0.6, 0.8], lick: 0.26, speed: 1.8, erosion: 0.8, flicker: 0.09 },
            lantern: { tongues: 1, width: 0.3, spread: 0, side: [1, 1], lick: 0.1, speed: 1.0, erosion: 0.35, flicker: 0.04 },
        } satisfies Record<string, CampFlameRow>,
    },
    smoke: {
        renderOrder: 5,
        segments: 28,
        kinds: {
            campfire: { base: 0.02, top: 0.12, rise: 0.5, lean: 0.3, meander: 0.04, erosion: 1.5, density: 1, footGlow: 1 },
        } satisfies Record<string, CampSmokeRow>,
        colour: {
            day: [0.62, 0.62, 0.64],
            golden: [0.78, 0.56, 0.4],
            night: [0.2, 0.23, 0.32],
        },
        alpha: { day: 0.62, golden: 0.56, night: 0.32 },
        foot: { colour: [1.0, 0.4, 0.1], reach: 0.32, byTime: { day: 0, golden: 0.3, night: 1 } },
    },
    drawBudget: {
        full: { main: 3, shadow: 0, ao: 0 },
        light: { main: 0, shadow: 0, ao: 0 },
    },
} as const;

/** One kind of flame's shape and motion (`CAMP_3D_VFX.flame.kinds`), every length a share of the flame's height. */
interface CampFlameRow {
    /** Its cards: the tallest in the middle, the rest flanking it, left and right in turn. */
    readonly tongues: number;
    /** A tongue's half-width over its height. */
    readonly width: number;
    /** How far out the outermost flanking tongue stands. */
    readonly spread: number;
    /** The flanking tongues' heights, outermost to innermost. */
    readonly side: readonly [number, number];
    /** How far the tip sways, in half-widths. */
    readonly lick: number;
    /** How fast the noise climbs the tongue, card heights a second. */
    readonly speed: number;
    /** How hard the noise eats the upper tongue: higher splits it into more licks. */
    readonly erosion: number;
    /** How much a tongue's height breathes. */
    readonly flicker: number;
}

/** One kind of smoke column's shape and motion (`CAMP_3D_VFX.smoke.kinds`), every width a share of the column's height. */
interface CampSmokeRow {
    /** The half-width at the source, where it leaves the fire. */
    readonly base: number;
    /** The half-width at the top, where it has thinned away. */
    readonly top: number;
    /** How fast the smoke climbs, world units a second: the noise scrolls up at this speed. */
    readonly rise: number;
    /** How far a full gust carries the top down wind. */
    readonly lean: number;
    /** How far the column wanders side to side as it climbs. */
    readonly meander: number;
    /** How hard the noise eats the edge: higher breaks it into more wisps. */
    readonly erosion: number;
    /** The column's opacity, times the time of day's (`CAMP_3D_VFX.smoke.alpha`). */
    readonly density: number;
    /** How much the fire lights its foot after dusk, times the time of day's (`CAMP_3D_VFX.smoke.foot.byTime`): 0 for smoke over no fire. */
    readonly footGlow: number;
}

/** A smoke column's kind (`CampSmokeColumn`): a campfire's today; a chimney adds its own row. */
export type CampSmokeKind = keyof typeof CAMP_3D_VFX.smoke.kinds;

/** A flame's kind (`CampFlame`): the campfire's ring of tongues, a torch's pair, a lantern's one calm tongue. */
export type CampFlameKind = keyof typeof CAMP_3D_VFX.flame.kinds;
