/**
 * What the home's 3D views (the furnished rooms and the camp) share:
 * presentation only. No rule and no save reads anything here.
 *
 * Every length is world units. One placement cell is `cellWorld`, and a
 * 2D world pixel is `cellWorld / CELL_PX` of it, so `propDrawBox`'s art
 * sizes and feet carry straight over.
 */
export type Home3dQuality = 'full' | 'light';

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
    cameraFovDeg: 40,
    cameraNear: 0.05,
    cameraFar: 60,
    /**
     * Input (step 3). A press that moves less than `tapSlopPx` CSS px is a
     * tap; more is a drag. One zoom button press moves `buttonZoom` world
     * units; a held zoom key (or a trigger at full travel) `zoomPerSec`. A
     * trigger under `triggerDeadzone` is resting drift. Each view's camera
     * has its own angle and clamps.
     */
    input: {
        tapSlopPx: 8,
        buttonZoom: 1,
        zoomPerSec: 6,
        triggerDeadzone: 0.15,
    },
    /**
     * The camp's house while it stands between the lens and the walker
     * (`Camp3dProps.setHouseSeeThrough`), opaque again once it does not.
     * No animation: it snaps, so reduced motion has nothing to turn off.
     */
    seeThrough: {
        opacity: 0.35,
    },
    /**
     * The hover outline (`ObjectOutline`), on the walk-up prompt's target (a
     * piece, the house, a sign, a pickup) in the camp and on what a click
     * would use in the rooms: a ring in the game's gold (`PMD_GOLD`, the
     * focus ring's colour), `outlinePx` CSS px wide at any zoom, round what
     * is drawn of it, a model as itself (owner 2026-11-20: hover must never
     * trade a model for its 2D sprite).
     */
    highlight: {
        outlinePx: 3,
    },
    /**
     * A room actor whose sprite sheet failed to load is asked for again
     * after this long. Not on the very next frame: offline, a fetch fails
     * in a millisecond, and a retry every frame is a request every frame.
     */
    actorRetryMs: 2000,
    /** The camera's pivot, above the floor's centre. */
    pivotRise: 0.35,
    /** Floor decals sit just over the ground, rugs over floor pieces, both under the contact shadows. */
    floorLift: { floor: 0.002, rug: 0.004, shadow: 0.006 },
    /**
     * `digLinePx`: the dig-up target's outline, sheet px wide (one sheet px
     * is `cellWorld / CELL_PX`): 2D strokes it 1 px; 1.5 holds it as a line
     * rather than a hairline at a 3D view's distance.
     */
    effects: { digLinePx: 1.5 },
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
     *  - `modelDepth`: the most a wall piece's model stands out from the
     *    wall (the art order: "well under a cell"), its back on the face.
     */
    wallPanel: {
        depth: { thin: 0.01, framed: 0.032, relief: 0.075 },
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
     * Its width is the 2D game's shadow of its size (`shadowSizeOf`, one of
     * three fixed widths) at the size a texel is drawn; its depth is
     * `depthShare` of that (the 2D game's oval, lying on the ground). `lift`: over the ground the view supplies, as the pieces'.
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
        actor: { alpha: 0.32, depthShare: 0.6 },
    },
    /**
     * The rooms' light, on the shared rig (`StageLightRig`, doc 79 §6;
     * parent #4819): a hemisphere FILL, sky over ground, a directional KEY,
     * and the curve at the row's `exposure`. Warm, from inside. The hour
     * moves it (`hour`), and then the set standing leans it its own way
     * (`Home3dDressing.light`, `PACK_LOOK`).
     *
     * `indoor` is a `StageLightRow` (`shared/lib/three/stage-look.ts`),
     * checked where `home3dLightRig` hands it to the rig: config imports
     * nothing from the 3D lib, which only lazy chunks may reach
     * (`lakeside-chunk.spec.ts`).
     */
    lighting: {
        indoor: {
            key: 0xffe4b0, keyIntensity: 2.5, keyFrom: { x: -1, y: 0.85, z: 0.3 },
            fillSky: 0xfff1d2, fillGround: 0xc2b79f, fillIntensity: 3.12,
            exposure: 0.7,
        },
        /**
         * The key light's shadow map, on a video preset that has one
         * (`GraphicsSettings.shadowMapSize`, `Home3dScene.setGraphics`): the
         * furniture models cast it onto the floor, the walls and each other.
         * Its box is the room's (`home3dKeyShadowFrame`), `margin` world
         * units wider all round; the set standing has its own radius and
         * darkness (`PACK_LOOK.shadow`).
         */
        shadow: { radius: 3, intensity: 0.6, bias: -0.0004, normalBias: 0.02, margin: 0.5 },
        /** How often the room re-reads the clock: the sky moves over minutes. */
        outdoorSampleMs: 1_000,
        /**
         * A room's own light (the 2D room's overlay, `PlotScene.applyRoomLight`):
         * the house's ambient at the hour (`ambientAtHour`). The fill and key colours lean from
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
         * - The fill is the window's light thrown about the room, so it goes
         *   down with it: `duskFill` at the sunset, `nightFill` by night.
         *   By night the set's lamps carry the room.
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
         * sunset, `dusk` at it, `night` as the night comes in. A tint is a hue held to luminance 1 (it
         * never moves the brightness the exposure sets), the saturation is
         * about the luminance and the lift is the sRGB colour black is drawn
         * as. In the curve, it reaches every program the room draws. Milder
         * than the camp's night: by night the
         * lamps carry a room, and a cold grade would gray their warmth.
         */
        grade: {
            day: { tint: 0xffffff, saturation: 1, lift: 0x000000 },
            dusk: { tint: 0xfff0e0, saturation: 1.03, lift: 0x0a0604 },
            night: { tint: 0xd4dcff, saturation: 0.92, lift: 0x05070e },
        },
    },
    /** What stands behind a room until its set says (`Home3dDressing.backdrop`). */
    fallback: { background: 0x0a0c14 },
    /**
     * The camp's floor and rug pictures are mipmapped and sampled
     * anisotropically per tier (`Home3dDecalSampling`, capped by the GPU),
     * so they neither shimmer nor smear at the camera's grazing angle.
     * `light` keeps a lower cap: the software row pays per sample.
     */
    surfaces: { anisotropy: { full: 8, light: 2 } },
    /**
     * The room's post chain (`shared/lib/three/stage-post.ts`, the camp's
     * chain shared, #4819): drawn only where the video setting wants AO
     * (`home3dPostWanted`), its addons a lazy chunk the room's own never
     * carries (`home-3d-chunk.spec.ts`). What the room blends over the
     * picture (sprites, blobs, the hover rings) sits the chain
     * out and is drawn after it, as at Low (`Home3dScene.afterOutput`).
     * - `ambientOcclusion`: the room's own GTAO, world units. A placement
     *   cell is `cellWorld` (0.5), so the radius reaches under two thirds of
     *   a cell, under a piece and into the walls' foot, where the camp's
     *   0.55 reaches over a whole one.
     * - `msaaSamples` 0: not multisampled, unless the scene smooths its
     *   edges (`Home3dSceneOptions.smoothEdges`), which takes 4.
     * - `bloom`: the camp's (`CAMP_3D.post`), its `maxLuminance` too: the
     *   most luminance one texel may hand the bloom
     *   (`shared/lib/three/bloom-prefilter.ts`).
     */
    post: {
        msaaSamples: 0,
        ambientOcclusion: { radius: 0.35, distanceExponent: 1.5, thickness: 0.6, scale: 1.0, samples: 16, blend: 0.7 },
        bloom: { strength: 0.42, radius: 0.55, threshold: 0.92, maxLuminance: 4 },
    },
    /** The rooms' renderer's budget (`home-3d-chunk.spec.ts`): three, the shared lib and `Home3dScene`, gzip, rounded up to the next 5 KB. 104,335 B (2027-01-01, once the old room left it: 178 KB before). */
    maxGzipBytes: 105 * 1024,
} as const;
