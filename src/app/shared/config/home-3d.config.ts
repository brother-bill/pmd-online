/**
 * The home's 3D view (ticket #1583, step 2): presentation only. Whether the
 * toggle exists at all is `BALANCE.home3dEnabled`; the room's rules, its
 * save and the editor never read anything here.
 *
 * Every length is world units. One placement cell is `cellWorld`, and a
 * 2D world pixel is `cellWorld / CELL_PX` of it, so `propDrawBox`'s art
 * sizes and feet carry straight over.
 */
export type Home3dQuality = 'full' | 'light';

/** Toward the YARD's key from the ground (`HOME_3D.lighting.keyPosition`, any length): up, left and toward the lens. */
const HOME_3D_KEY_FROM = { x: -3, y: 6, z: 5 } as const;

/**
 * Which way the window's light comes into a room (`HOME_3D.diorama.window.shaft`,
 * any length): right (+x) through the left wall's window, down, and a little
 * toward the back wall (-z), so it falls from the lens's side of the window
 * and still reaches the back wall and a card's face. The shaft, the patch
 * it lands on and the room's key all take this one direction
 * (`home3dWindowLight`).
 */
const HOME_3D_WINDOW_SUN = { x: 1, y: 0.85, z: -0.3 } as const;

export const HOME_3D = {
    cellWorld: 0.5,
    /**
     * One sprite texel, for the residents' billboards: a cell is 16 texels,
     * as it is 16 px in the 2D room.
     */
    worldPerTexel: 0.5 / 16,
    /**
     * How much light an actor's sprite takes (`shared/lib/three/pmd-actor-light.ts`;
     * owner capture 2026-11-27: in the day room the walker turned "a glowing
     * pale yellow-white with a soft halo"). The room AND the camp read this
     * one object, for every lit billboard: the leader, the party's ghosts,
     * the residents, a story's cast.
     *
     * A sprite's texels are authored display colors, far brighter than a
     * model's albedo, and they were multiplied by the scene's light with no
     * ceiling: 0.85 from the room's day fill alone, 1.09 where the window's
     * sun reaches, up to 1.28 with a lamp half a unit away (the camp's rows
     * give 0.21 to 0.48). Bright texels times that, with the window's
     * additive shaft drawn over them, cleared `post.bloom.threshold` (0.92),
     * so the sprite bloomed whole.
     *
     *  - `knee`: light up to this luminance reaches the sprite unchanged, so
     *    night, dusk and shade still darken and tint it as before.
     *  - `cap`: above the knee the light eases toward this and never reaches
     *    it, and the finished color (rim light included) is held to it. It
     *    sits 0.12 under both views' bloom thresholds: the room for the
     *    window's shaft, which is still added over a sprite standing in it
     *    (about 0.1 through both of its sides at half strength), so a white
     *    texel there stays under the threshold too
     *    (`pmd-actor-light.spec.ts`, `home-3d-actor-light.spec.ts`).
     *
     * Between them is the sprite's whole response to a bright light: the
     * room's shade to its window sun is about 6% brighter, never more than
     * `cap / knee`. Every camp row is under the knee, so the camp's sprites
     * are lit exactly as they were.
     */
    actorLight: { knee: 0.55, cap: 0.8 },
    /**
     * An actor's sprite holds its size while it walks (`ActorSteadyScale`,
     * `shared/lib/three/pmd-actor-scale.ts`; owner film 2026-11-27: "his
     * sprite gets smaller slightly which is jarring"). The room AND the
     * camp read this one object, for every billboard they draw: the leader,
     * the party's ghosts, the residents, a story's cast.
     *
     *  - `depthShare`: how much of an actor's own depth its size still
     *    follows. 0: every actor is drawn at the view's one whole scale,
     *    the perspective size of a texel at the camera's pivot, so walking
     *    never changes it and only the zoom does. 1: each at its own
     *    perspective size, the old rule, under which the whole scale flipped
     *    every time a walker's distance crossed a rounding boundary (at
     *    1080p a camp walker went 6 px a texel to 7, a sixth bigger in one
     *    frame, inside the follow's own dead zone and ease; zoomed out, 3 to
     *    4, a third). The price of 0 is that a body far behind the pivot is
     *    drawn bigger than perspective says and one in front of it smaller;
     *    raise this toward 1 to give some of that back, in whole steps.
     *  - `hysteresisPx`: the whole scale changes only once the unrounded
     *    size is this far past the boundary (screen px a texel), so a zoom
     *    resting on a boundary never dithers between two sizes.
     */
    actorSteadySize: { depthShare: 0, hysteresisPx: 0.1 },
    /**
     * How a change of an actor's whole scale eases onto the screen
     * (`TexelScaleEase`, `shared/lib/three/pmd-actor-scale.ts`; owner
     * playtest 2026-11-29: the sprites' size steps on a zoom were "very
     * abrupt/jarring/not smooth"). Every 3D view that draws PMD billboards
     * reads this one object (the room, the camp, the lake), and the view's
     * own steady scale eases with the same numbers, so a shadow, a chat line
     * or an emote over a head moves with the body.
     *
     *  - `settleMs`: a critically damped spring that takes a step from rest
     *    to within 2% of the new size in this long (half of it in ~58 ms,
     *    90% in ~134 ms at 200). No overshoot from rest, and a step that
     *    comes in mid-ease keeps the motion's speed (a zoom across two
     *    boundaries reads as one movement). Its own clock, so the same at
     *    30 or 144 fps.
     *  - `snapPx`: within this much of the whole scale (screen px a texel),
     *    and slowing, the drawn size lands on it exactly, so the art is
     *    pixel-exact again at rest. At 0.01 that last step is under a pixel
     *    even across a 64-texel frame.
     *
     * Reduced motion snaps (the views hand the billboards no ease).
     */
    actorScaleEase: { settleMs: 200, snapPx: 0.01 },
    /**
     * How high over an actor's feet a chat line hangs in walk mode (doc 23
     * §2): about a standing Pokémon's head, 28 texels. The 2D room's bubble
     * reads the drawn head; a billboard's is this, near enough.
     */
    chatHeadWorld: 28 * (0.5 / 16),
    /** The back wall's extrusion behind its face. */
    wallThickness: 0.12,
    /**
     * How far inside a side wall's face a Pokémon's drawn body stays, world
     * units (`home3dActorInsideWalls`, owner 2026-11-21): a hair, so its
     * outline never touches the wall.
     */
    wallClearance: 0.02,
    /** The side walls: low, so a peek to either side never looks over a cliff. */
    sideWallHeight: 0.28,
    sideWallThickness: 0.08,
    cameraFovDeg: 40,
    cameraNear: 0.05,
    cameraFar: 60,
    /**
     * Input (step 3). A press that moves less than `tapSlopPx` CSS px is a
     * tap; more is a drag. One zoom button press moves `buttonZoom` world
     * units; a held zoom key (or a trigger at full travel) `zoomPerSec`. A
     * trigger under `triggerDeadzone` is resting drift. The camera's angle
     * and clamps are `HOME_3D_STAGE`'s (`home-3d-stage.config.ts`).
     */
    input: {
        tapSlopPx: 8,
        buttonZoom: 1,
        zoomPerSec: 6,
        triggerDeadzone: 0.15,
    },
    /**
     * The cursor (WCAG 2.4.11, 1.4.11): a floor outline 2 CSS px wide in
     * white, inside a 2 px black band, so it holds against a light floor
     * and a dark one alike — and a refused cell crosses it out, so the
     * verdict is never colour alone. `ghostOpacity` is the held piece's
     * see-through (its model, or its card where the view has no model).
     *
     * With a piece in hand the outline is FILLED, as the 2D editor's is
     * (`plot.scene.ts`, the same two colours): solid green where it fits, red
     * diagonal stripes where it is refused, `stripesPerCell` to a cell. The
     * stripes are the shape that tells the two apart without the colour
     * (WCAG 1.4.1), beside the cross. The ghost casts a contact shadow
     * (`HOME_3D.shadowAlpha`, the room's own, on what it stands on), and a
     * wall or tabletop piece, off the floor, hangs a `dropLinePx` two-tone
     * line to the floor.
     */
    cursor: {
        linePx: 2,
        lift: 0.01,
        ghostOpacity: 0.6,
        fill: {
            fits: { colour: 0x8fe08f, opacity: 0.3 },
            blocked: { colour: 0xff9a8f, opacity: 0.5 },
            stripesPerCell: 3,
        },
        dropLinePx: 1,
    },
    /**
     * See-through occluders: while the editor is up, a standing piece
     * between the camera and the cursor's footprint (or the ghost) is drawn
     * at `opacity`, and opaque again once it is not. Never in walk mode.
     * Above zero and no animation — it snaps, so reduced motion has
     * nothing to turn off.
     */
    seeThrough: {
        opacity: 0.35,
    },
    /**
     * The hover outline (`ObjectOutline`), on the selection highlight (the
     * piece a click or Lift would take: the one a mouse points at, else the
     * one under the cursor, empty-handed only) and on the walk-up prompt's
     * target (a piece, the house, a sign, a pickup), in the camp and the
     * room alike: a ring in the game's gold (`PMD_GOLD`, the focus ring's
     * colour), `outlinePx` CSS px wide at any zoom, round what is drawn of
     * it, a model as itself (owner 2026-11-20: hover must never trade a
     * model for its 2D sprite). A cue beside the cursor's own outline,
     * never instead of it: the cursor's is what holds 3:1 (WCAG 1.4.11).
     */
    highlight: {
        outlinePx: 3,
    },
    /**
     * Framing (`home3dFrameDistance`): the room keeps this share of the
     * framed area clear at its edges, as a fraction of the half-height
     * (and half-width) in normalised device coordinates.
     */
    frameMargin: 0.08,
    /**
     * The docked palette's inset is honoured only while it leaves at least
     * this share of the canvas's width: on a phone it covers nearly all of
     * it, and framing the room into a sliver would help nobody.
     */
    minFrameShare: 0.4,
    /**
     * A room actor whose sprite sheet failed to load is asked for again
     * after this long. Not on the very next frame: offline, a fetch fails
     * in a millisecond, and a retry every frame is a request every frame.
     */
    actorRetryMs: 2000,
    /** The camera's pivot, above the floor's centre. */
    pivotRise: 0.35,
    /**
     * Floor decals sit just over the floor, rugs over floor pieces, the
     * dig-up target's outline over the rugs and under the contact shadows.
     */
    floorLift: { floor: 0.002, rug: 0.004, dig: 0.005, shadow: 0.006 },
    /**
     * The room's one-shot effects and its ambience, as the 2D room plays
     * them (the 3D parity tickets):
     *
     *  - `digLinePx`: the dig-up target's outline, sheet px wide (one sheet px
     *    is `cellWorld / CELL_PX`): 2D strokes it 1 px; 1.5 holds it as a
     *    line rather than a hairline at the 3D room's distance. Drawn at
     *    `digOpacity`, the 2D stroke's 0.95.
     *  - `ambienceRise`: how high over its floor cell an emitter's centre
     *    hangs, so a sheet's frame clears the floor it would cut into.
     *    `ambienceOpacity` is the 2D sprite's 0.85.
     */
    effects: { digLinePx: 1.5, digOpacity: 0.95, ambienceRise: 0.35, ambienceOpacity: 0.85 },
    /** Wall decals sit just proud of the wall face: a wall row the flat table does not hold (a spec's fixture). */
    wallDecalOffset: 0.004,
    /**
     * A wall piece in the room (#4720, `flat-furniture-3d.config.ts`). One
     * 2D px is `cellWorld / CELL_PX`, 0.03125 world units.
     *
     *  - `depth`: how far a panel's front (its picture) stands proud of the
     *    wall face, by its row's depth class: `thin` paper or cloth (a
     *    third of a px: an edge, not a slab), `framed` a picture, glass or
     *    face in its frame (about a px), `relief` a shaped object with depth
     *    to its outline, a wreath or a rack (about two and a half px). At the
     *    stage camera's widest stop (a quarter turn off square) a relief's
     *    edge shows about as wide as its depth.
     *  - `embed`: how far a panel's edges reach on into the wall behind its
     *    face, out of sight, so no sliver of light shows between the two at
     *    any stop.
     *  - `modelDepth`: the most a wall piece's model stands out from the
     *    wall (the art order: "well under a cell"), its back on the face.
     */
    wallPanel: {
        depth: { thin: 0.01, framed: 0.032, relief: 0.075 },
        embed: 0.006,
        modelDepth: 0.25,
    },
    /**
     * Where a surface item stands on a CARD host, as a fraction of the
     * host's art height. A card has no top to measure; this is the height
     * at which a 3/4 picture's tabletop usually reads. A box host has a
     * real top, and its items stand on that (doc 58 §2.3).
     */
    surfaceTopFraction: 0.55,
    /** A surface item stands this far in front of its host's card. */
    surfaceNudge: 0.02,
    /** A box's face turned away from the top-left light: 20% darker (doc 58 §2.3). */
    boxShade: 0.8,
    /**
     * A standing piece's contact shadow: its darkness at the centre
     * (`ContactShadows`), held at `contactShadow.footprint`'s foot line.
     * 0.25 until 2026-11-25, on a blob three quarters of the footprint that
     * the piece hid: doc 79 §4 rank 3 measured no contact at the camp's
     * camera.
     */
    shadowAlpha: 0.4,
    /**
     * The soft contact shadows (`shared/lib/three/contact-shadows.ts`),
     * under every standing piece, model and actor at every video tier, in
     * both views. `core`: the share of the radius at full darkness of a
     * ROUND blob (an actor's, a bush's), easing to nothing at the rim.
     * `underShadowMap`: the share of the darkness a piece's blob keeps
     * while the key light casts a shadow map (the camp from Medium up, the
     * room at High and Ultra), so it still grounds the piece without
     * doubling the map's own shade. An actor casts nothing into the map, so
     * its blob keeps its whole `actor.alpha` there.
     *
     * `actor`: the blob under a Pokémon's billboard, `alpha` at its centre.
     * Its width is the species' own `Shadow` frame's (what the 2D game
     * draws under it) at the size the sprite is drawn, or `fallbackShare`
     * of its frame's width for a sheet with none, never under `minWidth`;
     * its depth is `depthShare` of that (the 2D game's oval, lying on the
     * ground). `lift`: over the ground the view supplies, as the pieces'.
     *
     * `footprint`: the blob under a standing piece, model, card or box
     * (`contactBlobOver`, #4819), laid over the piece's DRAWN footprint (a
     * model's visible bounds, `home3dModelBlob` / `contactFootprintOf`; a
     * card's picture across its footprint's depth; a box's base). The quad
     * is `reach` times the footprint, so its rim shows past the foot at the
     * camp's camera too, and its darkness is a superellipse of `exponent`
     * (a square with its corners rounded, so a round pot's corners stay
     * light), whole to `core` and a smoothstep to nothing at the rim. The
     * foot line, at 1 / `reach`, keeps 0.80 of the peak on each side's
     * middle: the darker core where the piece meets the floor that doc 79's
     * foot-line measurement reads (`contact`). Until 2026-11-25 a model's
     * blob was three quarters of its base, under it, and hidden by it.
     *
     * `flatDepthShare`: a flat thing standing upright (a signpost's card, a
     * facade, a ground pickup's picture) has no depth of its own, so its
     * footprint is this share of its width deep.
     */
    contactShadow: {
        core: 0.3,
        textureSize: 32,
        underShadowMap: 0.5,
        footprint: { reach: 1.4, core: 0.6, exponent: 3 },
        flatDepthShare: 0.6,
        actor: { alpha: 0.32, fallbackShare: 0.45, minWidth: 0.18, depthShare: 0.6 },
    },
    /**
     * The room's light rows, on the shared rig (`StageLightRig`, doc 79 §6;
     * parent #4819): a hemisphere FILL, sky over ground, a directional KEY
     * from `keyPosition`, and ACES at the row's `exposure`. A room is lit
     * warm from inside. The YARD is outdoors (owner playtest 2026-10-07): a
     * white sun and sky, multiplied by the town lighting's tint for this
     * instant (`lightingAtTime`, the clock the 2D plot reads), the sun
     * fading out with the night. `yardDecalLift` keeps the camp painting
     * and the margin's veil off the grass under them.
     *
     * Until 2026-11-25 each row was a flat `AmbientLight` (indoor 2.4 of
     * 0xfff1d2, outdoor 2.6 of white) and the key, with no tone curve: doc
     * 79 §4 ranks 1 and 4. The fill keeps the old ambient's MEAN (what a
     * round object takes: half the sky plus half the ground), split 1.3 to
     * 0.7 between them as the look probe's `ambientFill` switch measured
     * it: the sky is the old colour at 1.3 times the intensity, the ground
     * that colour at 0.7 / 1.3 in linear light. The exposure lands a mid
     * floor (albedo 0.214 linear, the house's ring at noon in doc 79 §3)
     * where it stood without a curve; `home-3d-light-rows.spec.ts` holds
     * both. Dark models now sit lower against the floor, in the curve's
     * toe, as the camp's do.
     *
     * The room's key is the WINDOW's light since 2026-11-25 (#4819's
     * window ticket): `indoor.keyFrom` is the way back up the window's
     * shaft (`diorama.window.shaft`), not `keyPosition`, and the hour moves
     * it (`hour`). It comes in lower than `keyPosition` did (0.63 of
     * straight up against 0.72), so `keyIntensity` went from 2.2 to 2.5:
     * the same light on the floor (`home-3d-light-rows.spec.ts`).
     *
     * Each row is a `StageLightRow` (`shared/lib/three/stage-look.ts`),
     * checked where `home3dLightRig` hands it to the rig: config imports
     * nothing from the 3D lib, which only lazy chunks may reach
     * (`lakeside-chunk.spec.ts`).
     */
    lighting: {
        indoor: {
            key: 0xffe4b0, keyIntensity: 2.5, keyFrom: { x: -HOME_3D_WINDOW_SUN.x, y: HOME_3D_WINDOW_SUN.y, z: -HOME_3D_WINDOW_SUN.z },
            fillSky: 0xfff1d2, fillGround: 0xc2b79f, fillIntensity: 3.12,
            exposure: 0.7,
        },
        outdoor: {
            key: 0xffffff, keyIntensity: 2, keyFrom: HOME_3D_KEY_FROM,
            fillSky: 0xffffff, fillGround: 0xc2c2c2, fillIntensity: 3.38,
            exposure: 0.68,
        },
        /** The yard's key (`outdoor.keyFrom`). A room's comes from its window (`home3dWindowLight`). */
        keyPosition: HOME_3D_KEY_FROM,
        /**
         * The key light's shadow map, on a video preset that has one
         * (`GraphicsSettings.shadowMapSize`, `Home3dScene.setGraphics`): the
         * furniture models cast it onto the floor, the walls and each other.
         * The pictures and the walls never cast. Its box is the room's
         * (`home3dKeyShadowFrame`), `margin` world units wider all round;
         * the PCF radius and darkness are the camp's, softer indoors.
         */
        shadow: { radius: 3, intensity: 0.6, bias: -0.0004, normalBias: 0.02, margin: 0.5 },
        /** How often the yard re-reads the clock: the sky moves over minutes. */
        outdoorSampleMs: 1_000,
        /**
         * A room's own light (the 2D room's overlay, `PlotScene.applyRoomLight`):
         * a set's, a rug's or a swatch's `LIGHT_TINT`, else the style's ambient
         * at the hour (`ambientAtHour`). The ambient and key colours lean from
         * `indoor`'s toward that tint by its alpha times `moodMix` — the 2D
         * alphas are a low wash over a picture (0.08 to 0.18), and a light's
         * colour has to move further than a wash to read the same.
         */
        moodMix: 3,
        /**
         * The hour on a room's light (`home3dWindowHour`), from the town's
         * frame: `day` is 1 - `nightStrength`, and the SUNSET is `duskMix`
         * while it is still day (1 at the town's 19:00 dusk, 0 at noon and
         * at night).
         * - The key is the window's sun by day. At the sunset it leans
         *   `duskColourMix` of the way to `dusk` and falls to `duskShare` of
         *   its intensity; by night it is the moon, `moon` at `moonShare`.
         *   The shaft and its patch take the same colour and share
         *   (`Home3dDiorama.setDaylight`).
         * - The fill is the window's light thrown about the room, so it goes
         *   down with it: `duskFill` at the sunset, `nightFill` by night.
         *   By night the lamps carry the room (`Home3dLamps`: point lights on
         *   the `full` tier, the floor glow on `light`), whose strength is
         *   `1 - day`.
         * Until 2026-11-25 the key held 2.2 all day and night and only took
         * a cool rim at night (0x8fa8ff, 0.45 of the way), and the fill
         * never moved: doc 79 §3 measured the room's floor 11% darker at
         * night, the camp's 33%.
         */
        hour: {
            moon: 0x8fa8ff,
            moonShare: 0.35,
            dusk: 0xffa060,
            duskColourMix: 0.55,
            duskShare: 0.7,
            duskFill: 0.88,
            nightFill: 0.85,
        },
        /**
         * The time-of-day grade after the curve (`shared/lib/three/stage-grade.ts`,
         * doc 79 §13), by the hour (`home3dGradeBlend`): `day` until the
         * sunset, `dusk` at it, `night` as the night comes in. The same rows
         * indoors and in the yard. A tint is a hue held to luminance 1 (it
         * never moves the brightness the exposure sets), the saturation is
         * about the luminance and the lift is the sRGB colour black is drawn
         * as. In the curve, it reaches every program the room draws: the lit
         * shell and models, the residents, the unlit sign and house, the
         * window's shaft and patch, the lamps' glow, the effects and the
         * ambience. It took the place of the room's `tint` on the unlit
         * effects (2026-11-26). Milder than the camp's night: by night the
         * lamps carry a room, and a cold grade would gray their warmth.
         */
        grade: {
            day: { tint: 0xffffff, saturation: 1, lift: 0x000000 },
            dusk: { tint: 0xfff0e0, saturation: 1.03, lift: 0x0a0604 },
            night: { tint: 0xd4dcff, saturation: 0.92, lift: 0x05070e },
        },
    },
    /**
     * Pieces that give light (`FurnitureDef.emissive`, `home-3d-lamps.ts`).
     * On `full` a fixed `pool` of point lights, always in the scene (a
     * change in the count recompiles every lit program), handed to the
     * lamps nearest the camera's pivot. On `light` no point light at all,
     * but a glow decal on the floor under each of the nearest `glowMax`
     * lamps, all one instanced draw: a radial gradient made at runtime,
     * `glowOfReach` of the light's reach across, at `glowAlpha`.
     *
     * Under the room's tone curve (2026-11-25): `lightScale` multiplies the
     * point lights' `BALANCE.furnitureLight3d.intensity`. ACES gives a pool
     * the same rise as before on a mid floor (albedo 0.21) and less on a
     * light one (0.77 of it at 0.35, 0.55 at 0.5), where the old pipeline
     * added it whole until white; 1.15 is the inverse of the mean over
     * albedos 0.1 to 0.5 at the pool's centre and edge. The glow decal is
     * a mark of light laid on the picture, so it stays out of ACES
     * (`glowToneMapped: false`) at the colour it was tuned at, and takes only
     * the time of day's grade (`stage-grade.ts`, as an additive layer).
     */
    lamps: { pool: 4, glowMax: 12, glowOfReach: 1.2, glowAlpha: 0.5, glowLift: 0.005, lightScale: 1.15, glowToneMapped: false },
    yardDecalLift: { ground: 0.0005, veil: 0.001 },
    /**
     * A friend-plot slot's sign in its 3D view (doc 22 §6.4): feet in the
     * lot's front margin, `rowsBelow` cells under its last row — off every
     * cell a piece or the walker can take — centred on `column`, left of
     * the door's centre path so it never stands in front of the way out.
     */
    lotSign: { column: 1, rowsBelow: 0.5 },
    /** Colours where the art has not arrived (or never will). */
    fallback: { floor: 0xd9b06a, wall: 0x6b5a48, background: 0x0a0c14 },
    /**
     * A room's floor and walls (`home-3d-surfaces.ts`): the style's own
     * pictures, no new art, made to read with depth.
     *
     * - `anisotropy`: the surfaces are mipmapped and sampled anisotropically
     *   per tier (capped by the GPU), so the floor at the stage camera's
     *   grazing angle neither shimmers nor smears. Magnified, the crisp
     *   sampler (`crispSurfaceSampling`) keeps every texel square, as the
     *   2D room draws it. `light` keeps a lower cap: the software floor
     *   pays per sample.
     * - `occlusion`: soft corner occlusion where the floor meets a wall (an
     *   `aoMap` per surface, made at runtime, `texelsPerCell` to a cell),
     *   taking the indirect light down by `strength` at the corner, easing
     *   out over `reach` world units (falloff `(1 - d/reach)^falloff`). The
     *   standing walls (back, left) reach furthest; the low side wall and
     *   the front lip, `lowWall`. On a wall face: `floor` up from the floor,
     *   `beam` down from the beam, `corner` out from the inside corner.
     * - `light`: the floor's indirect light is taken down by up to
     *   `variation`, a soft field that rises and falls over `periodCells`
     *   cells (`home3dFloorLight`, from a fixed `seed`). The period is not a
     *   whole number of cells, so the field crosses cell edges and never
     *   steps on them: it used to be one share a cell, and that drew the
     *   editor's grid over the floor a second time (#4727). It takes down
     *   the INDIRECT light only (an `aoMap`), so under the window's key it
     *   barely shows: the room's fidelity pass (#4819, 2026-11-26) tried
     *   0.18 and measured the floor's cell-sized blocks moving by about 1%
     *   at Low, so it stayed at 0.1.
     * - `weave`: which atlas frame each tile of a woven face is
     *   (`home-3d-surface-weave.ts`, #4727). The swatch's own variant is the
     *   ground, picked at `groundShare`; the tileset's other variants are
     *   the accents, and an accent never stands beside a copy of itself.
     *   `seed` is the fixed stream's, with the face and the atlas added.
     */
    surfaces: {
        anisotropy: { full: 8, light: 2 },
        occlusion: {
            texelsPerCell: 8,
            falloff: 2.2,
            standing: { reach: 0.45, strength: 0.55 },
            lowWall: { reach: 0.16, strength: 0.3 },
            floor: { reach: 0.36, strength: 0.45 },
            beam: { reach: 0.1, strength: 0.3 },
            corner: { reach: 0.28, strength: 0.45 },
        },
        light: { variation: 0.1, periodCells: 3.3, seed: 'home-3d-floor-light' },
        weave: { groundShare: 0.75, seed: 'home-3d-surface-weave' },
        /**
         * A style's OWN floor and wall pictures, times this albedo (linear,
         * the material's colour), so every style's surfaces stand where the
         * house's do against the models under the one rig: the exposure
         * lands the house's floor (doc 79 §7), and the models' albedo is the
         * material audit's (#4820). The stone dome's sandstone and cobbles
         * and the tree hut's honey earth are painted lighter than the
         * house's boards (mean sRGB L 182 and 174 against 145 for the
         * floors, 206 against 169 for the dome's wall), so a model there
         * stood at half the floor's brightness where the house's stand at
         * two thirds. Each value brings that picture's mean to about the
         * house's: `(target / mean) ^ 2.2`, measured off the woven faces in
         * the fidelity pass's audit (`records/review/3d-look/room-fidelity/`).
         * A player's own swatch is their choice and is drawn as it is.
         */
        styleAlbedo: {
            tent: { floor: 1, wall: 1 },
            house: { floor: 1, wall: 1 },
            dome: { floor: 0.66, wall: 0.7 },
            hut: { floor: 0.72, wall: 1 },
        },
    },
    /**
     * A room's cutaway dressing (`buildHome3dDiorama`, owner 2026-11-04: the
     * "indoor base building small layout" reference). The back wall and the
     * LEFT wall stand full height; the right and the front are cut to a low
     * `lip`. A wooden `beam` caps the two standing walls, the floor stands on
     * a `slab` whose edge shows, a `window` in the left wall lets a shaft of
     * the hour's daylight across the floor, and trim finishes the walls'
     * foot and top. The corner shade where floor meets wall is the
     * surfaces' occlusion now (`surfaces.occlusion`), no longer a painted
     * strip. Never the yard's: it is outdoors.
     */
    diorama: {
        slabDepth: 0.16,
        slabColour: 0x8a5a34,
        beamHeight: 0.12,
        beamDepth: 0.16,
        beamColour: 0x7a4a2a,
        lipHeight: 0.1,
        lipThickness: 0.1,
        lipColour: 0x9a6a40,
        /**
         * The trim: a `baseboard` along the foot of the two standing walls,
         * with a lighter `cap` moulding along its top; a `bead` moulding
         * under the beam's room edge. Each piece's faces are shaded as trim
         * (`trimShade`): a face turned up catches the light (`top`), one
         * turned down sits in shadow (`under`).
         */
        baseboard: { height: 0.07, depth: 0.025, colour: 0x6a3f22, cap: { height: 0.014, overhang: 0.008, colour: 0x9a6a40 } },
        bead: { height: 0.028, depth: 0.03, colour: 0x5e3720 },
        trimShade: { top: 1.25, under: 0.7 },
        window: {
            /** Its middle, as a share of the left wall's depth from the back. */
            along: 0.4,
            sill: 0.36,
            w: 0.62,
            h: 0.46,
            frame: 0.05,
            /**
             * How far the frame round the opening stands out of the wall's
             * face: most of the wall's own thickness (`wallThickness`), so the
             * opening reads as cut through the wall, its reveal catching the
             * window's light (`frameLight`), rather than a frame laid on the
             * face. The cross bars stay by the glass. 0.05 until the room's
             * fidelity pass (#4819, 2026-11-26).
             */
            reveal: 0.1,
            dayGlass: 0xfff2b8,
            nightGlass: 0x2a3550,
            /**
             * Which way the sun comes in (`HOME_3D_WINDOW_SUN`): the shaft, its
             * patch and the room's key (`HOME_3D.lighting.indoor.keyFrom`).
             * It was `{ x: 1, y: 0.85, z: 0.3 }`, toward the front, until the
             * key came from the window: from behind the window a card and the
             * back wall would take none of the key.
             */
            shaft: HOME_3D_WINDOW_SUN,
            shaftColour: 0xffd27a,
            shaftStrength: 0.28,
            /**
             * The painted patch's opacity, over the key's own light. Under the
             * key's shadow map the left wall casts, its window cut out of it
             * (`home-3d-window-caster`), so the key lights the patch and the
             * floor beside the wall lies in the wall's shadow; the paint
             * stays whole there too, the sun through a window being brighter
             * than the room it falls in, and the patch reading the same on
             * every preset.
             */
            patchAlpha: 0.32,
            /** The same shaft at full night: moonlight, cooler and fainter. */
            moonColour: 0x9fb6ff,
            moonStrength: 0.14,
            moonPatchAlpha: 0.18,
            /**
             * The window's own light on the wood (`setDaylight`): the light
             * through the opening, sun to moon as the shaft is, added to the
             * frame's reveal and sill (all of it), the frame's room face
             * (`face`) and the lip's room-facing side and top (`lip`), at
             * `strength` by day and `moonStrength` by night. An emissive term
             * in the wood's one program: no light, no draw, both tiers.
             */
            frameLight: { strength: 0.32, moonStrength: 0.12, face: 0.3, lip: 0.22 },
        },
        /**
         * The way out (owner 2026-11-20: "I can't tell where the door to the
         * house is when im indoors"), on the door cell (`roomDoor`, where
         * [E] Leave fires) and never inside the floor. The front `lip` breaks
         * there, as the 2D room's does, between two `jamb` stubs in the
         * beam's wood, cut a little above the lip like the walls they stand
         * for; a light `threshold` fills the gap, and outside it a `step`
         * down off the slab carries a doormat (`mat`, a coir field inside a
         * darker `border`). A small `lantern` on the right jamb is dark by
         * day and glows by night, and a soft `spill` of light fans in from
         * the opening over the door cell, `w` × `d` cells, its brightest at
         * the front edge: daylight by day, the lantern's warmer and brighter
         * by night.
         */
        door: {
            jamb: { w: 0.06, h: 0.26 },
            threshold: { h: 0.03, colour: 0xb07a48 },
            step: { depth: 0.14, drop: 0.05, colour: 0x8a5a34 },
            mat: { w: 0.36, d: 0.1, h: 0.012, border: 0.016, colour: 0xb5834a, borderColour: 0x6e4426 },
            lantern: { size: 0.06, h: 0.07, glass: 0x5a4a32, glow: 0xffc070 },
            spill: { w: 2, d: 1.6, dayColour: 0xfff0c8, dayAlpha: 0.2, nightColour: 0xffb860, nightAlpha: 0.34 },
        },
        /**
         * The door to the back room (owner playtest 2026-11-21), in the back
         * wall over its wall cell (`backRoomDoor`): the front doorway's
         * family, its `jamb`s and `lintel` in the beam's wood standing
         * `depth` proud of the wall, a closed leaf `w` × `h` in the lip's
         * wood with two darker `panel`s inset `panelInset`, a brass `knob`,
         * and a `sill` in the threshold's wood on the floor in front. It
         * stands on the wall, never in the floor: the step in front of it is
         * a floor cell the walker keeps.
         */
        backDoor: {
            w: 0.38,
            h: 0.74,
            jamb: 0.05,
            lintel: 0.06,
            depth: 0.05,
            leafDepth: 0.03,
            leafColour: 0x9a6a40,
            panelColour: 0x7a4a2a,
            panelInset: 0.05,
            knob: { size: 0.035, colour: 0xd8a848 },
            sill: { h: 0.015, d: 0.07, colour: 0xb07a48 },
        },
    },
    /**
     * The room's post chain (`shared/lib/three/stage-post.ts`, the camp's
     * chain shared, #4819): drawn only where the video setting wants AO
     * (`home3dPostWanted`), its addons a lazy chunk the room's own never
     * carries (`home-3d-chunk.spec.ts`). What the room blends over the
     * picture (blobs, the window's light, the editor's marks) sits the chain
     * out and is drawn after it, as at Low (`Home3dScene.afterOutput`).
     * - `ambientOcclusion`: the room's own GTAO, world units. A placement
     *   cell is `cellWorld` (0.5), so the radius reaches under two thirds of
     *   a cell, under a piece and into the walls' foot, where the camp's
     *   0.55 reaches over a whole one. The floor and the walls already
     *   carry a baked occlusion map (`home-3d-surfaces.ts`), so `blend`
     *   lays less of it than the camp's 0.85.
     * - `msaaSamples` 0: the room's canvas never multisampled (`antialias:
     *   false`), so its edges stay as Low draws them. Measured too: with
     *   the camp's 4 the depth written back for the layers drawn after the
     *   output came out of the multisample resolve nearer than the scene's,
     *   and the window's shaft no longer fell on the crate under it (doc 79
     *   §12).
     * - `bloom`: the camp's (`CAMP_3D.post`), its `maxLuminance` too: the
     *   most luminance one texel may hand the bloom
     *   (`shared/lib/three/bloom-prefilter.ts`). The room's brightest
     *   surface is a white one in the window's key under the whole fill,
     *   about 1.8 ((2.5 + 3.12) / pi, `lighting.indoor`), and its glows,
     *   shaft and sun patch are drawn after the chain and never bloom, so
     *   4 changes no highlight here either.
     */
    post: {
        msaaSamples: 0,
        ambientOcclusion: { radius: 0.35, distanceExponent: 1.5, thickness: 0.6, scale: 1.0, samples: 16, blend: 0.7 },
        bloom: { strength: 0.42, radius: 0.55, threshold: 0.92, maxLuminance: 4 },
    },
    /**
     * The chunk's budget: three, the shared lib and this view. 157 KB since
     * the parity pass for gaps 5, 7, 12 and 14 (2026-11-19): 157,896 B gzip
     * before it, 160,124 B after (the strip player, the emote particles,
     * the emote and shade overlay, a billboard's extra roles). 158 KB since
     * Free drags on the pointer and the sit and run poses landed together
     * (2026-11-19): 160,997 B. 159 KB since box sides and backs follow the
     * art's own silhouette and edge colors (2026-11-20): 161,782 B before,
     * 161,912 B after, with the atlas itself composed in the shared
     * `home-draw/box-views.ts` beside the 2D box views. 160 KB since the
     * room's doorway (2026-11-20): 162,112 B before, 162,769 B after, which
     * left 47 B under 159. 164 KB since the hover outline (2026-11-20,
     * `ObjectOutline`: a hull and a cut-out ring shader, ~2.9 KB gzip of
     * its own): 166,512 B after, the walk-up target and the in-place model
     * fade with it. 165 KB since the piece in hand stands as its model
     * (owner playtest 2026-11-21, `Home3dGhostModel`): 167,925 B before,
     * 11 B under 164, and 168,656 B after. 166 KB since the back room's
     * door in the main room's back wall (owner playtest 2026-11-21,
     * `addBackDoor`): 169,047 B after, 87 B over 165. 167 KB since floor
     * and rug pictures are drawn as a piece of their ground (#4720 fault 1,
     * `home-3d-decal.ts`: the draped plane, the floor's occlusion on `uv1`
     * and the crisp decal sampler): 169,481 B before, 170,586 B after.
     * 169 KB since the room's faces are woven from the tileset's varied
     * frames (#4727: the weave, its loader and `PmdAssetTextures.atlasTiles`):
     * 170,586 B before, 172,186 B after, 1,178 B over 167.
     * 171 KB since wall pieces stand as lit panels with depth and the wall
     * rows' models hang on the face (#4720 walls, `home-3d-panel.ts`): main
     * measured 172,641 B just before, 174,242 B after. The panel builder
     * is handed to the shared piece builder by the room and the ghost, so
     * the camp's chunk, which draws no wall, carries none of it (+232 B there).
     * 172 KB since the room and the yard stand on the shared light rig
     * (#4819's room ticket, 2026-11-25: `StageLightRig`, ACES and the
     * hemisphere fill): main measured 174,791 B just before, 175,919 B
     * after, 815 B over 171. The hover outline left for a chunk of its own
     * on 2026-11-25 (`object-outline-rings.ts`, asked for at the room's
     * first draw through `Home3dSceneOptions.loadOutline`): `main` measured
     * 176,126 B just before, 2 B under 172, and 174,067 B after, 2,061 B of
     * headroom under the same 172 KB. 173 KB since the room's fidelity pass
     * (#4819, 2026-11-26: the dressing toned to the style's trim, the
     * window's reveal, a style's surface albedo): `main` measured 176,087 B
     * just before, 41 B under 172, and 176,329 B after. 174 KB since an
     * actor's steady size and its light cap (2026-11-27,
     * `pmd-actor-scale.ts`, `pmd-actor-light.ts`): each fit under 173 alone,
     * and together with the watered twinkle they measured 177,618 B, 466 B over it.
     * Still 174 KB with the actors' eased size on a zoom (2026-11-29,
     * `TexelScaleEase`): `main` measured 177,833 B and the ease 178,094 B;
     * the room's emotes and the particle sheets' player then left for a
     * chunk of their own (`Home3dScene.loadEmotes`, asked for by the first
     * frame with an effect or the first wet bed), 177,697 B after.
     * 175 KB since the room asks again for a model whose request failed on
     * the way (2026-12-10, Discord "Chairs aren't loading in 3D":
     * `Home3dRoom.retryModel`): `main` measured 178,157 B just before, 19 B
     * under 174, and 178,277 B after.
     */
    maxGzipBytes: 175 * 1024,
} as const;
