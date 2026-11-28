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
 *   pool reads. `crowd` keeps a cluster of fires warm (the fire follow-up,
 *   2026-11-25: four fires within three cells lit the sand near-white at
 *   night): each fire counts itself and every fire within `radius` world
 *   units, each weighted down to 0 at the radius (`campFireCrowd`), and
 *   its light is held so that its light times that count never passes
 *   `cap` fires at the night's factor. One fire, or two `radius / 2` or
 *   more apart (two cells), never pass the cap. By day and at golden
 *   hour (a factor of 0.6 and 1 against the night's 2.2) only a count past
 *   5.5 and 3.3 would, so the day's and the evening's clusters look as
 *   they did.
 *   `baseLift`: the flames' base over the ground, on the
 *   ring's logs. The light and the glow (`light`, `glow`) are the camp
 *   chunk's, there from the fire's first frame; the flame (`flame`: its
 *   kind and its height before `scale`), the `embers` and the `smoke` are
 *   the effects chunk's, joining a standing fire when it lands. (The
 *   smoke's other rows are `smoke`'s, below.)
 * - **`embers.nearest`**: the least distance from the lens, world units,
 *   an ember's size on screen is worked out at. Its point is `size` over
 *   its distance, so one drifting right past the lens came out as the
 *   largest point the GPU draws, additive and over the bloom's threshold,
 *   for a frame. At 1.5 an ember is at most a thirtieth of the view's
 *   height, and every ember further off is the size it was.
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
 *   motion, every width a share of the height: a campfire's, and a
 *   chimney's (below). `pale` lifts a kind's color towards white, a share
 *   of the way, over the time of day's. `segments`: the ribbon's
 *   rows up the column. `colour` and `alpha` are the light by time of day
 *   (gray-white by day, warm at golden hour, cool and faint at night,
 *   linear RGB), and `foot` the fire's orange on the column's lowest `reach`
 *   after dusk. `renderOrder`: before the glow (6) and the flame (7), so
 *   the flame stands in front of its smoke.
 * - **`chimney`**: the smoke on a camp house's chimney (`CampChimneySmoke`,
 *   `camp-3d-chimney-smoke.ts`, the chimney smoke ticket, 2026-11-25), on
 *   the flue `CAMP_HOUSE_CHIMNEYS` names for the house's model. Its kind
 *   (`smoke.kinds.chimney`) is narrower and paler than a campfire's: a
 *   column a little over half as wide at its top (0.32 world units across
 *   against 0.58) and as wide at its foot, where it leaves the flue's
 *   opening (0.1 across, inside the pot's 0.21 on Phanpy's tent), thinner (`density` 0.75), lifted a third of the way to white,
 *   slower to climb and with no fire under it (`footGlow` 0). `height`:
 *   world units at the house's own size, times the house's fit
 *   (`modelScale`) where a tight camp shrinks it. It smokes all day and all
 *   night, lit by the time of day like the campfire's; presentation only.
 * - **`drawBudget`**: what the effects add to `CAMP_3D.drawBudget` once
 *   their chunk has landed, for each fire, held EXACTLY by
 *   `camp-3d-scene.spec.ts` ("phone tiers"): the flame (one mesh of
 *   cards), the embers (a point draw) and the smoke (a ribbon), one draw each
 *   at Full (High). None casts the sun's shadow (the flame is marked
 *   `castsNoShadow`) and GTAO sees none. Light (Low) draws none and fetches nothing.
 *   The fire's glow is the camp chunk's, a sprite in every tier's budget.
 *   Recorded 2026-11-24, when the particles left the camp chunk.
 *   `pieceFlames`: every small flame on a torch, lantern or candle
 *   (`CAMP_3D_PIECE_FLAMES`), ONE instanced draw for the whole yard however
 *   many stand, once the chunk has landed and one stands; none at Light
 *   (2026-11-25). `chimney`: the house's chimney smoke (a ribbon), one
 *   draw while the house standing has a flue, the chunk has landed and
 *   motion is on; none at Light (2026-11-25).
 */
export const CAMP_3D_VFX = {
    fire: {
        scale: 0.6,
        fromDensity: 0.5,
        baseLift: 0.08,
        timeFactor: { day: 0.6, golden: 1, night: 2.2 },
        crowd: { radius: 2, cap: 1.5 },
        light: { colour: 0xff8a3a, intensity: 3.2, distance: 7, decay: 1.8, lift: 0.6 },
        flame: { kind: 'campfire', size: 1 },
        embers: { count: 30, size: 0.05, rise: 2.4, speed: 0.35, spread: 0.5, radius: 0.16, nearest: 1.5 },
        smoke: { kind: 'campfire', height: 4, lift: 0.75 },
        glow: { scale: 1.5, opacity: 0.4, lift: 0.35 },
    },
    chimney: {
        smoke: { kind: 'chimney', height: 1.8 },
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
            campfire: { base: 0.02, top: 0.12, rise: 0.5, lean: 0.3, meander: 0.04, erosion: 1.5, density: 1, footGlow: 1, pale: 0 },
            chimney: { base: 0.028, top: 0.09, rise: 0.35, lean: 0.35, meander: 0.03, erosion: 1.3, density: 0.75, footGlow: 0, pale: 0.3 },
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
        pieceFlames: { full: { main: 1, shadow: 0, ao: 0 }, light: { main: 0, shadow: 0, ao: 0 } },
        chimney: { full: { main: 1, shadow: 0, ao: 0 }, light: { main: 0, shadow: 0, ao: 0 } },
    },
} as const;

/**
 * Where a placed fire's flame sits (the every-placed-fire-burns ticket,
 * 2026-11-25), read only by the effects chunk (`camp-3d-piece-flames.ts`),
 * so none of it is in the camp chunk. Every row with a flickering
 * `emissive` and a wick, a torch head or a fire bed:
 *
 * - **`rows`**: furniture id → its flame. `kind` is a row of
 *   `CAMP_3D_VFX.flame.kinds`. A `campfire` row burns as a `CampFire`
 *   (`CAMP_3D_LIGHTS.campFirePieces` names the same rows: its own light,
 *   flame, embers and smoke, the lamp pool's light skipped); every other
 *   row is a SMALL flame of `size` world units, one instance of ONE draw for
 *   all of them, with no light of its own: its light stays the lamp pool's
 *   and it flickers in step with it (`furnitureLightFlicker`, same seed).
 *   `lift` is where the flame's base sits on the standing MODEL, a share of
 *   its height from its lowest point, and `at` a nudge off the model's
 *   middle, x and z shares of its width and depth (all checked by eye on
 *   each model at High). `picture` is the same base on the piece's upright
 *   picture while it stands in for the model: a share of the picture's
 *   height up its middle, the wood or the wick as drawn, and `pictureAt`
 *   a share of its width along the card where the lamp is drawn off its
 *   middle (the iron lantern and the festival stand hang theirs off a
 *   post, and the candle stands left of its dish's handle).
 * - **A lantern's model is solid** (the lantern rows by eye, 2026-11-25).
 *   Its window, glass or paper is painted on, so a flame at the lamp's
 *   middle stood inside it and never showed (the stone lantern's model
 *   shot). Each lantern row's `at` stands the flame on the lamp's FRONT
 *   face (z: +0.3 to +0.45 of the model's depth, the face's own depth on
 *   each model) and its `near` pushes it towards the lens on the model too,
 *   so the card's lean does not put its tip back inside the face. The
 *   candle's wick is in the open: its `at` is the wick (-0.11 across, the
 *   candle stands left of the dish's handle), and its `near` clears the
 *   flame the model paints over it.
 * - **`pictureNear`**: how far towards the lens (view space, world units) a
 *   flame on a PICTURE stands. The picture is an upright card turned to the
 *   camera about its feet, and the flame a lens-facing card leaning back
 *   with the camera's pitch, so a flame standing IN the picture's plane
 *   would go behind its back logs. On a model the real wood hides the root.
 *   A row's own `near` stands for it where it is set: a lantern's and the
 *   candle's are their flame's height (the fire follow-up, 2026-11-25).
 *   A nearer flame also projects further from the middle of the screen,
 *   and at the nearest zoom 0.2 put the stone lantern's flame 11 to 17 px
 *   (of 1080) to the side of its drawn window. Its height is twice what
 *   the card needs: the flame card leans back by the camera's elevation
 *   (about 30 degrees, `CAMP_3D.camera.pitch`, 1.04 rad from straight down), so
 *   its tip stands half its height behind its base.
 * - Not here, so no flame: `spooky_cauldron` and `spooky_ghost_lamp` (no
 *   wick), and the indoor-only `fireplace`. Low and the software row draw no
 *   flame at all (their glow stands in), as for the campfire.
 */
export const CAMP_3D_PIECE_FLAMES = {
    pictureNear: 0.2,
    rows: {
        campfire: { kind: 'campfire', size: 1, lift: 0.2, at: [0, 0], picture: 0.3 },
        campfire_set: { kind: 'campfire', size: 1, lift: 0.2, at: [0, 0], picture: 0.3 },
        explorer_campfire_set: { kind: 'campfire', size: 1, lift: 0.15, at: [0, 0], picture: 0.2 },
        beach_tiki_torch: { kind: 'torch', size: 0.2, lift: 0.88, at: [0, 0], picture: 0.82 },
        lantern_stone: { kind: 'lantern', size: 0.09, lift: 0.52, at: [0, 0.3], picture: 0.5, near: 0.09 },
        lantern_paper: { kind: 'lantern', size: 0.08, lift: 0.46, at: [0, 0.45], picture: 0.42, near: 0.08 },
        iron_lantern: { kind: 'lantern', size: 0.08, lift: 0.31, at: [0.17, 0.38], picture: 0.26, pictureAt: 0.15, near: 0.08 },
        guild_lantern: { kind: 'lantern', size: 0.08, lift: 0.52, at: [0, 0.35], picture: 0.5, near: 0.08 },
        festival_lantern_stand: { kind: 'lantern', size: 0.08, lift: 0.44, at: [-0.18, 0.36], picture: 0.4, pictureAt: -0.19, near: 0.08 },
        candle: { kind: 'lantern', size: 0.06, lift: 0.71, at: [-0.11, 0], picture: 0.74, pictureAt: -0.1, near: 0.06 },
    } satisfies Record<string, CampPieceFlameRow>,
} as const;

/** A placed row's flame (`CAMP_3D_PIECE_FLAMES.rows`). */
export interface CampPieceFlameRow {
    readonly kind: CampFlameKind;
    /** The tallest tongue, world units: a small flame's (a `campfire` row burns at the fire's own size). */
    readonly size: number;
    /** The flame's base on the model: a share of its height from its lowest point. */
    readonly lift: number;
    /** …and off its middle: x and z shares of its width and depth. */
    readonly at: readonly [number, number];
    /** The flame's base on the upright picture: a share of its height. */
    readonly picture: number;
    /** …and off its middle, along the card: a share of its width, right as seen positive; 0 when not set. */
    readonly pictureAt?: number;
    /**
     * How far towards the lens it stands, world units: on the picture (`pictureNear` when not set), and on the
     * model from its `lift` / `at` spot (0 when not set).
     */
    readonly near?: number;
}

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
    /** How far its color is lifted towards white, a share of the way: 0 is the time of day's own (`CAMP_3D_VFX.smoke.colour`). */
    readonly pale: number;
}

/** A smoke column's kind (`CampSmokeColumn`): a campfire's, and a chimney's. */
export type CampSmokeKind = keyof typeof CAMP_3D_VFX.smoke.kinds;

/** A flame's kind (`CampFlame`): the campfire's ring of tongues, a torch's pair, a lantern's one calm tongue. */
export type CampFlameKind = keyof typeof CAMP_3D_VFX.flame.kinds;
