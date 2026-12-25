/**
 * The camp's 3D view (tickets #3303, #3338): presentation only. The plot's
 * rules, the yard grid, the walker and the save never read anything here.
 *
 * The camp's ground is an authored 8-bit heightmap, `public/maps/heightmaps/<camp>.png`,
 * one texel per `texelPx` painting px, sampled by `features/home/view-3d/camp/
 * camp-heightfield.ts`; `camp-world.ts` rolls procedural hills out from its
 * edge and `camp-3d-ground.ts` draws both, vertex coloured. The look, the
 * forest and the post chain are the camp vertical slice's values
 * (`docs/art/camp-3d-tripo-pilot/README.md` on the pilot branch, "Vertical
 * slice: technique + settings"). Every length here is world units, and the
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
     * flat on the ground. The lens is the slice's 35° (narrower than the
     * home view's 40, for its hero shots), with a far plane past the
     * farthest draw distance (Ultra's 130 units and its fog).
     */
    view: {
        cameraFovDeg: 35,
        cameraNear: 0.05,
        cameraFar: 320,
        /** The camera's pivot, this far over the ground under it. */
        pivotRise: 0.35,
        /** A contact shadow sits this far over the ground, off the painting. */
        shadowLift: 0.006,
        /**
         * A ground pickup whose `item/` picture is missing: the 2D plot's
         * stand-in dot (`PICKUP_STAND_IN`, radius 5), as a square card of
         * its width in painting px.
         */
        pickupStandIn: { px: 10, colour: 0x9a6b3f },
    },
    /**
     * What the 2D plot plays over the yard, played again in 3D
     * (`camp-3d-effects.ts`, the camp parity ticket after the frame
     * contract #1532). Presentation only.
     *
     *  - `digLinePx`: the dig-up target's outline, painting px wide (the
     *    room's `HOME_3D.effects.digLinePx`: 2D strokes it 1 px, 1.5 holds
     *    it as a line at the 3D distance), at `digOpacity`, the 2D stroke's
     *    0.95. It lies `digLift` over the ground: over a floor decal
     *    (`HOME_3D.floorLift.rug`, 0.004) and under the contact shadows
     *    (`view.shadowLift`, 0.006), so whoever stands on it stands over it.
     *    Each bar is cut every `digStepPx` along its length (the heightmap's
     *    texel), so it follows the ground wherever the yard is not flat.
     *  - `waterOpacity`: the drops and the splash, as the 2D sprites draw
     *    them (no alpha of their own). Each sheet's frame rests on the ground
     *    under its spot: its centre half a frame over it, then 2D's own lift
     *    above the splash point for a drop (`wateringPlays`'s `dy`).
     *  - `waterBrightness`: multiplies their colors. The splash sheet's
     *    whites are a full 1.0, each frame up for a thirtieth of a second;
     *    at 1.0 they cleared `post.bloom.threshold` and bloomed for that one
     *    frame, a camera flash over the bed (owner film, 2026-11-27). Held
     *    under the threshold, the splash stays a drawing of water
     *    (`camp-3d-effects.spec.ts` pins it below the threshold).
     */
    effects: { digLinePx: 1.5, digOpacity: 0.95, digLift: 0.005, digStepPx: 8, waterOpacity: 1, waterBrightness: 0.88 },
    /**
     * The camp's camera (`StageSetCamera`, owner 2026-11-04: "the camera can
     * be positioned better"): the slice's hero shots, lower and closer than
     * the stage set's default, framing the walker with the tent and the
     * campfire. The pitch is the slice's game camera (1.1 from straight
     * down) eased back a touch so the yard still reads; the follow is
     * softer and its dead zone smaller, so the frame drifts after the
     * walker instead of snapping. Zoom is clamped so the tent never fills
     * the screen and the far side of the camp is never the whole picture.
     * The camera turns all the way round (`free`); the stops are a cutscene's.
     * `fitMaxDistance` is the yard editor's alone (`editor` below): its fit
     * may stand past the walk's 15 to hold a 19×19 yard (#6142), and the
     * walk's zoom, and the fades tuned to it, keep their 15.
     */
    camera: {
        pitch: 1.04,
        stops: [-0.4, 0, 0.4],
        startAzimuth: 0,
        startDistance: 8.5,
        minDistance: 4,
        maxDistance: 15,
        fitMaxDistance: 19,
        zoomPerWheelPx: 0.001,
        zoomPerPress: 1,
        damping: 5,
        followDeadZone: 0.35,
        turnSec: 0.45,
        // All the way round (owner 2026-12-25), an eighth of a turn to a button's press.
        free: { step: Math.PI / 4, damping: 12 },
    },
    /**
     * A story's framing on the camp (B3D-12; player report 2026-12-07, the
     * welcome after the tutorial): while the director's camera has stopped
     * following the walker (`camp3dCinematic`, handed this by the view), the stage-set camera frames
     * the cast from above rather than from the walker's low hero shot,
     * whatever the player had turned or zoomed to.
     *
     * - `pitch`: radians from straight down, about 45 degrees over the
     *   ground against the walk's 30 (`camera.pitch`), so the cast and the
     *   ground between them read as in the 2D scene. A cinematic only ever
     *   raises the camera (`StageSetCinematic.pitch`).
     * - `dist`: a little out from the walk's start, so the speaker and
     *   whoever the pan went to (the Partner at the east road) both stand in
     *   the frame. Inside `camera`'s clamps.
     * - `stop`: the front one, an index into `camera.stops` (its
     *   `startAzimuth`, which `camp-3d-actors.spec.ts` holds it to).
     *
     * The keys are `StageSetCinematic`'s, so the block is handed over as it is.
     */
    cinematic: {
        pitch: 0.8,
        dist: 10,
        stop: 1,
    },
    /**
     * The yard editor over the camp (doc 77 §2.2 and §2.5, A2): the camera's
     * distance while the editor's cursor is up (`camp3dEditorDistance`). It
     * is the nearest distance that holds the whole yard about its centre,
     * the room's `HOME_3D.frameMargin` clear of the framed area's edges (the
     * canvas less the docked palette), at every one of `camera.stops`, so a
     * turn never crops it. Held to `minDistance`..`maxDistance`, inside
     * `camera`'s clamps (its `fitMaxDistance`, past the walk's own 15): a
     * starter's 5 cells come out at the floor, 7, so the house and the
     * yard's edge stay in the frame, the 15×15 yard (#4606) at about 14.3 on
     * a desktop beside the palette, and the 19×19 (Forest, Snow, Cliff,
     * Canyon and Cave Stop, #6142) at about 18.2 there and 17.1 on a phone
     * on its side. Where even `maxDistance` cannot hold the yard's width (a
     * phone held upright, the
     * palette below the scene: 17.4 for a 15×15, 22 for a 19×19), the depth
     * still fits and the camera follows the cursor along the width. Recentre
     * comes back to it while the editor is up, a new frame (a resize, the
     * palette docking) fits it again, and the walk's own distance comes back
     * when it closes. Past 15 the ground's fine grain has begun to ease back
     * (`groundDetail`, 16 to 30 off the lens): at the 19×19's 18.2, about 5%
     * at the yard's middle and about 30% at its far edge.
     */
    editor: {
        minDistance: 7,
        maxDistance: 19,
    },
    /**
     * The staged reveal (owner 2026-11-30, `lib/camp-reveal.ts`): the first
     * frame worth showing waits for `CAMP_REVEAL.required`, and the rest
     * streams in after it.
     *
     * - `afterFrames`, `afterMs`: drawn frames, and ms, after the host says
     *   the reveal is on screen (`Camp3dScene.revealShown`) before the
     *   deferred half is asked for, so the curtain lifts and fades off frames
     *   that build nothing (its fade is `BALANCE.sceneLoading`'s).
     * - `compileMs`: the longest a precompile (`compileAsync`) is waited
     *   for; past it the camp draws anyway, compiling on the frame as before.
     * - `openMs`: the deferred half is asked for this long after the loop
     *   starts at the latest, whatever the required set is doing.
     * - `growMs`, `growBand`: the lawn grows in from the leader over
     *   `growMs`, each plant rising from nothing to whole over `growBand`
     *   world units of the ring's travel. Reduced motion: no grow, whole at once.
     * - `quickArrival`: where programs link on the main thread, landed models
     *   stand a few a drawn frame (`CampCompileQueue.step`): twice as many
     *   after a frame that drew the last ones within this share of a usual
     *   frame's time, one again after a slower one.
     */
    reveal: {
        afterFrames: 3,
        afterMs: 600,
        compileMs: 4000,
        openMs: 30_000,
        growMs: 900,
        growBand: 3,
        quickArrival: 1.5,
    },
    /**
     * Keeping the lens out of the forest (owner playtest 2026-11-04: a turn
     * from the east road put it inside a conifer, a flat green frame).
     * `arm` (`clearArm`, camp-3d-camera-clear.ts): the arm from the leader
     * to the lens shortens until the lens stands `margin` clear of every
     * standing model (a boulder, a dead tree), never below `minLength`; it
     * eases back out at `easeOut` (1/s) and snaps in. Under the forest's own
     * trees it keeps its length (2026-12-21: with more of the wood's edge
     * open to walk, it kept jumping in close), and the trees the lens is in
     * or within `beside` of, and any rooted within `rootFrom` to `rootTo`,
     * fade away instead. `fade` (the foliage shader's dither,
     * camp-3d-materials.ts): a plant fragment fades out from `nearTo` to
     * `nearFrom` units from the lens, and inside the `radius` capsule from
     * the lens to the leader, except the last `focusGap` units at the
     * leader, so the cover he stands in stays.
     */
    cameraClear: {
        arm: { margin: 0.45, minLength: 1.6, easeOut: 4 },
        fade: { nearFrom: 1.8, nearTo: 0.7, radius: 1.1, focusGap: 1.3, rootFrom: 3.6, rootTo: 4.6, beside: 1.5 },
    },
    /**
     * The authored landscaping (`camp-3d-scenery.ts`, `camp-scenery.config.ts`,
     * #3519). `sink`: a piece stands this share of its height under the
     * lowest ground beneath its base, at most `max` units, so no slope
     * shows daylight under it. `keepOutPad`: how far past its footprint's
     * corner the forest yields to a standing piece. `detailFromDensity`:
     * the `detail` pieces show from this much cover up, where the grass
     * grows (`grass.fromDensity`: Medium and higher). `decalLift`: a
     * walk-over decal's walked face (the Snow's dais) stands this far over
     * the ground, clear of it in the depth buffer and under the walker's feet.
     */
    scenery: {
        sink: { share: 0.06, max: 0.08 },
        decalLift: 0.012,
        keepOutPad: 0.2,
        detailFromDensity: 0.5,
    },
    /**
     * The look (ticket #3338): the camp vertical slice's lighting, sky, fog
     * and tone, value for value (`docs/art/camp-3d-tripo-pilot/README.md`
     * on the pilot branch, "Vertical slice: technique + settings").
     * Colours are sRGB hex; azimuth is degrees from +x toward +z.
     * `grade` is the row's time-of-day grade after the tone curve
     * (`shared/lib/three/stage-grade.ts`, doc 79 §13): a tint (a hue held
     * to luminance 1, so it never moves the brightness the exposure sets),
     * a saturation and a lift (the sRGB colour black is drawn as). It is in
     * the curve, so it reaches every program the camp draws: the lit
     * ground and models, the unlit sky, water, fire and snow, the actors'
     * billboards, the particles and the glows, on every preset. It took
     * the place of `actorTint` (2026-11-26), which graded only the unlit
     * snow and the particles; the actors are lit by the rows' own sun and
     * sky, as a standing card is (`card-lighting.ts`), so the night that
     * dims a model dims a Pokémon beside it by the same amount. Day is
     * left ungraded; golden hour warms and richens, with warm blacks; the
     * night cools and grays, with blue blacks.
     *
     * The rows are blended on the town's clock (`timeCurve`): colours mix in
     * sRGB, so a half-way dusk is as deep as it looks half way, and the
     * numbers (intensities, exposure, angles) mix linearly. At night the
     * one directional light is the MOON: cool, high, its shadow softer and
     * fainter (`shadow.moon`), and its rim (`rim`, `rimStrength`) on the
     * foliage, the standing cards (`cardRim`) and the actors (`actorRim`).
     *
     * Graded for golden hour WARMER and dusk deeper (2026-11-18): golden's
     * sun lower and more orange, its sky's horizon (the fog) a warm haze
     * under a blue zenith, its bounce off the ground warmer; the night's
     * moon higher and its rim stronger. Tone mapping stays ACES (reviewed
     * on the same date against AgX and Neutral on the rows' own grass,
     * dirt, sprite and sky: AgX grayed every row, value −0.1 and
     * saturation −0.15 at the same exposure, so every biome would need a
     * regrade; Neutral kept the authored sky but pushed the grass to
     * saturation 0.83-0.93; ACES with the warmer golden row takes the
     * golden horizon from a gray h212 s0.04 to a warm h34 s0.13).
     *
     * The night has a floor (2026-11-20). On the operator's screenshots of
     * the Forest camp at 01:30 (software preset: no shadow map, no bloom)
     * the 2D house averaged 87/255 under the night tint and the 3D house
     * model 15/255, black, the yard's pieces beside it unseen: the moon was
     * 0.8 and the fill 0.55 of a dark sky, and ACES's toe crushed the rest.
     * The moon is now 2.0 and higher (56°, so the camera-facing walls take
     * some of it) and the fill a brighter moonlit blue over a cool bounce,
     * so a mid-gray house, its roof and its front wall averaged, reads ~64
     * at deep night on every camp (dusk ~69, golden hour ~82): blue, darker
     * than dusk, readable on Low. Each intensity is at or under golden
     * hour's, so the fall from dusk to night has no dip, and the sky and
     * fog (`horizon`, `zenith`) stay the night's own dark. The floors, and
     * the checks that the curve has no jump, the High and Ultra presets do
     * not blow out and the campfire's pool stays distinct, are
     * `camp-3d-look.spec.ts` ("the night's floor").
     */
    look: {
        defaultTime: 'golden',
        times: {
            day: {
                sun: 0xfff1dc, sunIntensity: 3.0, elevationDeg: 52, azimuthDeg: 200,
                hemiSky: 0xc8daf6, hemiGround: 0x9a8560, hemiIntensity: 1.6,
                horizon: 0xc6d8ea, zenith: 0x6f9fd8, sunGlow: 0x6a5a40, exposure: 1.0,
                rim: 0xfff2d8, rimStrength: 0.25,
                grade: { tint: 0xffffff, saturation: 1, lift: 0x000000 },
            },
            golden: {
                sun: 0xffad62, sunIntensity: 3.4, elevationDeg: 24, azimuthDeg: 195,
                hemiSky: 0xc8c4dc, hemiGround: 0xa87a4a, hemiIntensity: 1.7,
                horizon: 0xe2c6a8, zenith: 0x7ea2d0, sunGlow: 0xffa050, exposure: 1.12,
                rim: 0xffa860, rimStrength: 0.7,
                grade: { tint: 0xfff0e0, saturation: 1.04, lift: 0x0c0705 },
            },
            // The directional light is the moon here: cool and high. It and
            // the fill hold the night's floor (the look's doc above).
            night: {
                sun: 0x9db4ff, sunIntensity: 2.0, elevationDeg: 56, azimuthDeg: 150,
                hemiSky: 0x6c88c8, hemiGround: 0x4c5674, hemiIntensity: 1.6,
                horizon: 0x1a2440, zenith: 0x0b1430, sunGlow: 0x30406a, exposure: 1.25,
                rim: 0x7890ff, rimStrength: 0.5,
                grade: { tint: 0xe0e8ff, saturation: 0.88, lift: 0x020308 },
            },
        },
        /**
         * The slice's azimuths are for a camera on the +x+z diagonal (45°);
         * the camp's stage set looks from +z (90°). Turning every sun by the
         * difference keeps it at the screen's upper left, shadows falling
         * to the lower right, as in the concept.
         */
        sunAzimuthOffsetDeg: 45,
        /** The sun stands this far from the point it lights, which follows the camera's pivot. */
        sunDistance: 60,
        shadow: {
            /** PCF soft radius, and how dark a full shadow is (1 = black). */
            radius: 4,
            intensity: 0.72,
            bias: -0.0004,
            normalBias: 0.04,
            /** The shadow camera's half extent round the pivot, and its depth range. */
            halfExtent: 22,
            near: 1,
            far: 120,
            /**
             * The moon's shadow, on a tier with a shadow map: fainter and
             * softer than the sun's, eased in with the night's share of the
             * blend. Both are uniforms of the PCF filter: no new program.
             */
            moon: { radius: 7, intensity: 0.45 },
        },
        /** The sky dome: `mix(horizon, zenith, h^zenithPower)` plus the sun's glow. */
        sky: {
            radius: 400,
            zenithPower: 0.55,
            /** `pow(s, softPower) × soft + pow(s, sharpPower) × sharp`, s the cosine to the sun. */
            glow: { softPower: 5, soft: 0.55, sharpPower: 60, sharp: 0.9 },
            /** Below the horizon the dome is the horizon colour times this. */
            groundShade: 0.8,
        },
        /** Linear fog: from `min(nearCap, draw × nearOfDraw)` to `draw × farOfDraw`. */
        fog: { nearCap: 26, nearOfDraw: 0.42, farOfDraw: 1.1 },
        /**
         * The rim/back light on foliage: `rim × k × fresnel^power × albedo`,
         * times how far the light stands behind the plant from the lens:
         * whole there, `rimFront` of it with the light at the lens's back,
         * and less in the sun's shadow (#4819's fidelity pass, doc 67
         * §14.11). At the camp's camera that is about 0.7 of the old rim at
         * golden hour (the low sun behind the wood), 0.45 by day and 0.4
         * under the moon, where the models beside the trees show none.
         */
        rimPower: 2.4,
        rimFront: 0.4,
        /**
         * The same rim on what has no normals worth a fresnel: the edge of
         * a sprite or a standing card that faces the light, one texel wide
         * (`rimTexelStep`), at `rim × rimStrength × rimBacklight × k`. The
         * actors' billboards add it to their colour as drawn; a card adds
         * it as light, times its albedo.
         */
        actorRim: 1,
        cardRim: 0.9,
    },
    /**
     * Wind (one vertex shader for every foliage material): the sway
     * amplitude per material. `sway` per vertex is baked by each builder,
     * 0 at the roots rising toward the tips.
     */
    wind: {
        leaves: 0.06,
        conifer: 0.05,
        bark: 0.05,
        grass: 1.0,
        /**
         * The gust every plant shares: `base + swing·sin(t·rate + x·x + z·z)`,
         * world units and seconds. The foliage shader writes it into its
         * GLSL and the flower models' sway reads it on the CPU
         * (`campWindGust`), so a gust crossing the yard bends both together.
         */
        gust: { base: 0.65, swing: 0.35, rate: 0.55, x: 0.06, z: 0.04 },
        /**
         * The lawn's field wind (`stylize`'s `field`, `blades.wind`) on the
         * ground cover, each its share of the blades' bend (owner 2026-11-23:
         * the grass's wind, smaller): the ferns and the bushes and
         * shrubs (the wild flowers take `wildFlowers.wind`). A fern's tip
         * weighs 0.3 of its height and a bush's crown 0.25, so at a full
         * gust a fern bends about a tenth of a unit and a bush half that,
         * where a tall blade bends 0.55 of its height.
         */
        field: { plants: 0.6, bushes: 0.45 },
        /** Rim strength per material, times the time of day's. */
        rim: { leaves: 0.55, conifer: 0.4, grass: 0.25, plants: 0.2 },
    },
    /**
     * Post (lazy, `camp-3d-post.ts`): only when a setting asks for AO or bloom.
     * - `bloom.maxLuminance`: the most luminance one texel may hand the
     *   bloom (`shared/lib/three/bloom-prefilter.ts`), linear and before
     *   exposure, its hue kept. A NaN or an Inf hands it nothing. Owner
     *   capture 2026-11-27: one rogue pixel in the half-float target came
     *   out as a white orb for a frame, up to 600 px wide. 4 is over
     *   everything the camp writes on purpose, so no real highlight's glow
     *   changes: the sun's glitter on the water is at most about 2.5 (the
     *   water's own color under 1, plus the key over 3 at golden hour's
     *   3.4, times `CAMP_3D_WATER.sunPath`'s 0.09 + 1.2), the sky's glow
     *   round the sun 2.45 in its brightest channel (`look.sky.glow`: 0.55
     *   + 0.9 of the glow's color over the horizon), a white surface in
     *   full sun 1.6 ((3.4 + 1.7) / pi), an ember 2 in red (`emberGain`)
     *   and the flame's root 1.25 (`flameGain`). And it is 4.3 times the
     *   threshold, so the worst a rogue pixel can do is glow as the
     *   brightest real highlight does.
     */
    post: {
        msaaSamples: 4,
        ambientOcclusion: { radius: 0.55, distanceExponent: 1.5, thickness: 1.2, scale: 1.0, samples: 12, blend: 0.85 },
        bloom: { strength: 0.42, radius: 0.55, threshold: 0.92, maxLuminance: 4 },
    },
    /**
     * The world round the camp (`camp-world.ts`), in world units about the
     * camp's centre. Inside the camp the ground is the authored heightfield
     * the walker stands on; outside it rolls into procedural hills that
     * climb to a valley rim, so the ground never ends at a visible edge.
     */
    world: {
        /** The ground mesh's side, and its vertex spacing outside the camp (inside it is the heightmap's texel). */
        size: 220,
        coarseStep: 220 / 260,
        /** From this far past the camp the ground's lines spread, up to this far apart (`gridLines`), meters. */
        near: 20,
        far: 4.5,
        hills: { scale: 0.045, amplitude: 2.8, detailScale: 0.13, detailAmplitude: 0.35 },
        /**
         * The valley rim: `smoothstep(from, to, r)^power × height`. The slice
         * measures r from a round plateau's centre; a camp is a rectangle, so
         * r is the distance off its edge plus `campRadius`, the slice
         * plateau's own mean radius.
         */
        rim: { from: 9, to: 46, power: 1.3, height: 9, campRadius: 8 },
        /** The hills ease out of the camp's edge over this band, its edge wobbled by noise. */
        edgeBand: 4.1,
        edgeWobble: 0.7,
        /** The path: cut this deep, this wide, along a spline from the camp's south edge toward the camera. */
        path: {
            depth: 0.1,
            innerHalfWidth: 0.6,
            outerHalfWidth: 2.0,
            /** Spline points, relative to the middle of the camp's south edge (+z is toward the camera). */
            points: [
                [0.1, -0.6], [-0.3, 3.5], [0.7, 5.9], [0.1, 10.4], [-1.8, 13.8],
                [-1.8, 18.3], [0.3, 22.4], [0.4, 29.4], [3.5, 36.1], [6.4, 47.4],
            ],
            samples: 240,
        },
        /** The pond: an ellipse off the camp's west edge, its bowl `bowlDepth` under the water. */
        pond: { fromWestEdge: 4.6, dz: -2, rx: 3.8, rz: 2.7, wobble: 0.12, waterY: -0.32, bowlDepth: 0.6 },
        colours: {
            grassA: 0x5c9e38, grassB: 0x8cc24c, grassDry: 0xb6bf56,
            dirtA: 0xdca46c, dirtB: 0xc28652, rock: 0xb0a8b8, mud: 0x6f5c40, sand: 0xb8a070,
        },
        /** Rock shows on slopes past this (1 − normal.y); brightness varies ± this. */
        rockSlope: 0.22,
        brightness: 0.07,
        /**
         * The bare dirt's edge (`camp-world.ts`, `dirtEdge`), one rule for the
         * path and the yard so the two read as one trodden ground: the weight
         * falls from 1 to 0 between `inner` and `outer` world units off the
         * feature, that distance first wobbled by the path's edge noise (fbm
         * at `noiseScale` a world unit, ±`noise`). The ground shader then
         * makes the edge crisp near the camera and jitters it again.
         *
         * The yard's distance is from its square with each corner rounded by
         * `yardCornerRadius` (capped at half the yard's side), so the patch
         * has round corners and no straight run along the cell lines. Its
         * band is the path's own width, placed so that the yard's true cells,
         * corners included, stay bare whatever the noise does: the true
         * corner lies (√2 − 1) × `yardCornerRadius` past the rounded one,
         * and the edge's 0.5 contour is at least `(inner + outer) / 2 − 0.75
         * × noise` out. Out of the editor the yard is only trodden ground;
         * its cell bounds are the editor's to draw (`home3dYardShell`'s veil).
         */
        dirtEdge: {
            noiseScale: 0.8,
            noise: 0.35,
            path: { inner: 0.55, outer: 1.15 },
            yard: { inner: 0.45, outer: 1.05 },
            yardCornerRadius: 1,
        },
        /** A camp texel this high is the tree bank under the 2D map's edge trees. */
        bankMinHeight: 0.64,
    },
    /**
     * The ground's fine detail (`camp-3d-ground.ts`): a grain per surface
     * (grass, dirt, rock, sand, mud), the dirt's edge made crisp, and on the
     * desktop tiers a bump in the light. All procedural, in the ground's own
     * shader: no texture. Full near the camera, eased back to the plain
     * vertex blend from `fadeFrom` to `fadeTo` world units off it (the
     * camera stands 4 to 15 off its pivot, `camera.minDistance` to
     * `maxDistance`), so the far hills keep their look and pay for no more
     * than the fade's test. `grainScale` is the noise's two frequencies, per
     * world unit (a yard cell is 1); `edgeJitter` how far the dirt's edge
     * wanders off the painted one, in dirt weight.
     */
    groundDetail: {
        fadeFrom: 16,
        fadeTo: 30,
        grainScale: [2.3, 7, 22],
        edgeJitter: 0.35,
        /** The bump's strength (desktop tiers only), in slope per unit of grain. */
        bump: 0.06,
        /**
         * The grit (#4819's fidelity pass, doc 67 §14.11): the third octave,
         * `grainScale[2]` cells a unit, on every tier. The material audit
         * (`docs/implementation/3d-look/model-materials.md`) measured the ground's
         * colour at 4 samples a unit beside models at 360 px a unit and up
         * (the phone tier), so the models stand crisp on a ground that went
         * soft a few px from the lens. At the camera's start distance a
         * unit is about 135 px of a 720p frame and 200 of a 1080p one, so 22
         * cells a unit is 6 to 9 px a cell there: as fine as the screen
         * shows. It fades out wherever a cell falls under `gritPx` px (gone
         * at half that), so it never shimmers. `grit` is its share of each
         * surface's brightness (`pebbles`: the lighter specks bare ground
         * shows where it peaks); `chroma` how far the grain moves the
         * colour's saturation (±half), as a painted texture's varies.
         */
        gritPx: 3,
        grit: { grass: 0.14, dirt: 0.24, pebbles: 0.09, rock: 0.2, sand: 0.12 },
        chroma: 0.3,
    },
    /**
     * Tilled soil under every flower and crop bed (`camp-3d-garden.ts`): its
     * footprint, under the radiant ring, one instanced draw. Lit as the
     * ground is. `furrows` across a cell; `edge` the soft border, as a share
     * of the patch's half-width. A bed that drank today wears the wet colour
     * of its kind (owner #4607), with the sparkle over it (`WATERING`).
     */
    bedSoil: {
        flower: 0x6e4b30,
        crop: 0x5a3c25,
        wetFlower: 0x3b2618,
        wetCrop: 0x2f1e12,
        furrows: 3,
        edge: 0.6,
        opacity: 0.85,
    },
    /** The pond's water (`camp-3d-water.ts`, the shared water's waves and sky). */
    water: {
        shallow: 0x7fd3c4, deep: 0x2b6f8c, foam: 0xf4f7ee,
        nightShallow: 0x2f5a6a, nightDeep: 0x0f2338, nightFoam: 0x9fb2c8,
        /** Shallow to deep over this depth; foam under `foamDepth`. */
        fullDepth: 0.5,
        foamDepth: 0.07,
        /**
         * The shore, camp-side only (the lake's water is untouched): the bed
         * (the biome's sand, eased to `nightShore` by night) shows through
         * the water `shoreTint` of the way over `shoreDepth`, past
         * `fullDepth` the deep water darkens toward `deepShade` by twice it,
         * the foam line lies at `foamDepth` and the foam laps in a broken
         * band out to `lapDepth`. The soft edge, the wet band and the foam
         * line's width are `CAMP_3D_WATER.shore`'s (`camp-3d-water.config.ts`).
         */
        nightShore: 0x2c3035,
        shoreDepth: 0.12,
        shoreTint: 0.5,
        deepShade: 0.7,
        lapDepth: 0.14,
        waveAmp: 0.15,
        ripple: 1,
        /** The baked height texture's side. */
        heightTexels: 128,
    },
    /**
     * The forest (`camp-3d-foliage.ts`): 4 oaks and 4 conifers, instanced,
     * on a jittered grid; past the impostor distance a tree is a baked
     * billboard. Distances named "off the edge" are from the camp's
     * rectangle: the slice's radii less its round plateau's 8.
     */
    forest: {
        variants: { oaks: 4, conifers: 4 },
        cell: 2.35,
        /** From the camp's centre: no tree past it. */
        reach: 95,
        /** Off the edge before the trees start; off the path and the pond. */
        campMargin: 0.6,
        pathClear: 2.6,
        pondClear: 1.45,
        /** Density by distance off the edge: near, mid, far. */
        density: { nearWithin: 6, near: 0.85, midWithin: 22, mid: 0.75, far: 0.62 },
        /**
         * How many of the trees the scatter rolls are grown (owner 2026-12-21: a
         * camp is small, 2,800 trees round it was far too many): none past
         * `within` of the camp's centre, which the fixed camera hardly sees, and
         * this `share` of the rest. Thinned after the roll, so every plant rolled
         * later stands where it stood.
         */
        grown: { within: 34, share: 0.45 },
        /** Keep the camera's view of the camp open: skip most trees this close off the edge on its side. */
        view: { within: 9, toward: 0.72, skip: 0.8 },
        /** Oak share this close off the edge, and farther out. */
        oakShare: { nearWithin: 12, near: 0.5, far: 0.28 },
        scale: { min: 0.85, spread: 0.45 },
        sink: 0.08,
        tint: { min: 0.88, spread: 0.22 },
        /** The baked billboard's render target, px, and its cutout. */
        impostor: { w: 192, h: 320, alphaTest: 0.45, samples: 4 },
        leafTexels: 256,
        /** Leaf cards' cutout: opaque above, discarded below. Never a transparent sort. */
        alphaTest: 0.5,
    },
    /** Ground cover, scattered once at full density; a setting shows a share of it. The grass is its own (`grass`). */
    cover: {
        reach: 34,
        /**
         * The retired procedural flower patches (every camp's flowers are the
         * bloom models now, `wildFlowers`): nothing is drawn of them, but their
         * draws from the cover's stream are still spent
         * (`spendRetiredFlowerDraws`), so every fern, bush and rock after them
         * stands where it did. Changing either moves the whole cover.
         */
        flowerPatches: 70,
        flowerPatchWithin: 26,
        ferns: 420,
        bushes: 240,
        /**
         * The other shrubs (`camp-3d-foliage-geometry.ts`'s `shrub`: upright,
         * spreading, flowering), scattered from the camp's own seed beside
         * the bushes and shown as they are: none here, each camp's own row
         * grows them in its own palettes (`camp-biome.config.ts`; every
         * camp but the Forest only from Medium up, `shrubsFrom`).
         */
        shrubs: 0,
        rocks: 110,
        pondRocks: 14,
        /** Bushes never thin below this share. */
        bushFloor: 0.5,
        /**
         * Each bush's, shrub's and fern's own tint over its palette (owner
         * 2026-11-23): `hue` warms or cools it by up to that much (± half,
         * red up and blue down together), `light` lightens or darkens it
         * (± half). From a stream of its own, so nothing moves.
         */
        tint: { hue: 0.16, light: 0.2 },
        /**
         * The soft dark contact under each one (`ContactShadows`, one draw
         * for all of them), from `grass.fromDensity` up, where the lawn
         * grows round them: `alpha`, fainter by `underShadowMap` where the
         * sun casts, and its width over the plant's reach (`reach`, its
         * radius at its scale).
         */
        contact: { alpha: 0.34, underShadowMap: 0.55, reach: 2.3, fernReach: 1.3 },
    },
    /**
     * The wild flowers (`camp-3d-wild-flowers.ts`, owner 2026-11-23: the
     * procedural star heads were "ugly and too jagged", and the flower beds'
     * seventeen Tripo blooms already ship): every camp whose biome row
     * lists kinds (`CampBiome.cover.wildFlowers`: all but the bare Snow, the
     * Forest first, the other five on 2026-11-23) grows those MODELS, the
     * star heads gone, as a few single plants, from the camp's own seed.
     *
     * - **Where** (owner 2026-11-23, part of #4818: the drifts of PR 1778
     *   and PR 1782 "look very ugly and out of place, those types of
     *   flowers need to be planted or should be sparse"). A few SINGLE
     *   plants a camp, never a drift: `singles` on the meadow, `shoreSingles`
     *   of a biome's shore kinds (the Spring's lilies) on the dry lawn with
     *   water within `shoreWithin` units, and `waterSingles` of its water
     *   kind (the lotus) afloat where the ground lies `depth.min` to
     *   `depth.max` under the surface: the shallows, never the dry bank.
     *   Every plant stands alone, at least `spacing` units from any other.
     *   A meadow single lies in the camp `inCamp` of the time, else up to
     *   `offEdge` units off it, on the lawn's ground (`grassGround`), clear
     *   of every keep-out (the yard's grid, the paths, the ways off,
     *   Sudowoodo's stall), never where the lawn's tall-wisp weight passes
     *   `wisps` (flowers grow in the open lawn, not in the long grass), and
     *   `stationClear` off every walk-up and arrival point, sign and slot
     *   sign (`campFlowerKeepOut`: a sign's half-width, a bloom's and a
     *   margin; operator review 2026-11-23, bellflowers on the plot-sale
     *   signs and at the arrival). A camp's own row may keep its singles to
     *   painted beds (`areas`, the Garden's) and set its own counts
     *   (`scatter`). The kinds go every kind once, then by weight
     *   (`singleKinds`), so a row with no more kinds than singles shows
     *   every kind. No plant stands in a hedge row's bush: `hedgeClear`
     *   past each bush's reach.
     * - **Size.** A meadow bloom's top stands `height` (min and spread) over
     *   its foot, and at least `clearance` over the tallest blade the lawn
     *   grows where it stands (`lawnTopAt`: the blades' height range,
     *   lifted by the meadow and the patch there; a seed stalk is meant to
     *   stand over it). So a bloom clears the lawn round it however tall
     *   that grows. A floating one is `floatWidth` across.
     * - **Colour.** A plant wears one of its kind's colours
     *   (`FLOWER_COLOUR_TINT`, on the model's white petals), turned by up
     *   to `jitter.hue` (± half) and lit by `jitter.light` (± half); the
     *   stem takes `jitter.stem` of lightness.
     * - **Cost.** Every model at its PHONE tier (about 1,200 to 1,400
     *   triangles a plant, measured 2026-11-23): at camp zoom a bloom is a
     *   few dozen pixels tall and the desktop tier's 4,500 read no better.
     *   One instanced draw per material of a file (petals, stem), so two a
     *   kind; none cast a shadow, none in the AO pass. Shown from
     *   `fromDensity` of foliage density up (`grass.fromDensity`, which the
     *   spec holds equal): Medium, High and Ultra. Low and the software row
     *   draw none and fetch none. Every setting that shows them draws every
     *   single (2026-11-24: thinning a few by density dropped a camp's one
     *   plant of a kind first, and saved a few thousand triangles), never
     *   more than `triangleBudget`, read off the files that landed. The
     *   budget is the measured need of the heaviest camp, rounded up
     *   (2026-11-24: the Cliff's four singles, 9,068 triangles, so 10,000;
     *   it was 300,000 times the density for the drifts); the room it gave
     *   back is what the ground-foliage tickets pay from.
     * - **Wind.** The lawn's (`stylize`'s `field`) at `wind` of its bend,
     *   weighted from 0 at the foot to 1 at the top; a floating bloom rides
     *   still. Reduce Motion holds them.
     */
    wildFlowers: {
        singles: 5,
        spacing: 3,
        inCamp: 0.65,
        offEdge: 6,
        wisps: 0.5,
        stationClear: 1.4,
        waterSingles: 1,
        depth: { min: 0.06, max: 0.4 },
        shoreSingles: 2,
        shoreWithin: 1.4,
        hedgeClear: 0.2,
        height: { min: 0.44, spread: 0.14 },
        clearance: 0.08,
        floatWidth: { min: 0.32, spread: 0.12 },
        jitter: { hue: 0.03, light: 0.16, stem: 0.14 },
        fromDensity: 0.5,
        triangleBudget: 10_000,
        wind: 0.45,
        /** The most kinds a camp lists, meadow, water and shore together: `worldCalls` counts two draws each. */
        maxKinds: 5,
    },
    /**
     * What the camp's lawn shares (`camp-3d-grass.ts`): the blades
     * (`blades`) grow within `reach` of the camp's centre, on grass ground
     * clear of the yard, the ways off and Sudowoodo's stall.
     *
     * It is the phone tier's biggest single saving, so it is Full's alone:
     * a setting draws its share only from `fromDensity` of cover up. Low
     * (Light, 0.35) draws none; Medium (0.6), High (Full) and Ultra draw
     * theirs. Until 2026-11-22 the lawn was 18,000 tufts of one 96-triangle
     * shape (High 15,300 tufts, 1.47M of the camp's 3.43M triangles), and
     * `triangleBudget` is that Ultra lawn: the blades and the shrubs stay
     * under it at every setting (`camp-3d-cover.spec.ts`).
     *
     * `variants` are the tuft shapes the camp's lawn grew until 2026-11-23,
     * when every camp with grass had taken the blades and the camp's tufts
     * went: the lake's near bank still grows them (`lakeside-grass.ts`,
     * `FISHING_3D.grass`). A variant's `sway` multiplies its blades' wind
     * weight, so the tall wisps move more than the lawn and the low clumps
     * less, all of them still under Reduce Motion (`uWind` 0 stills every
     * weight). How many of each the lake grows is its own `mix`.
     */
    grass: {
        reach: 34,
        fromDensity: 0.5,
        triangleBudget: 18000 * 96,
        variants: [
            { name: 'lawn', sway: 1, blades: 9, segs: 3, spread: 0.13, height: 0.13, heightSpread: 0.14, lean: 0.07, width: 0.042 },
            { name: 'clump', sway: 0.7, blades: 14, segs: 2, spread: 0.17, height: 0.09, heightSpread: 0.09, lean: 0.05, width: 0.05 },
            { name: 'tall', sway: 1.8, blades: 7, segs: 4, spread: 0.1, height: 0.3, heightSpread: 0.24, lean: 0.12, width: 0.034 },
        ],
    },
    /**
     * The blade lawn (`camp-3d-blade-grass.ts`, owner 2026-11-23, after
     * spacejack/terra's idea): single thin blades, one strip of `segs`
     * rows and a pointed tip (`2 × segs − 1` triangles), drawn as two
     * instanced draws on one material, every camp with grass growing them
     * (`CampBiomeGrass.blades`, the tufts' place until 2026-11-23): the
     * blades, and under them `under`, a short broad layer of two rows that
     * covers the ground between them (owner, the same day: "less empty
     * space between blades or more variance").
     *
     * - **How many.** `count` and `under.count` scattered at full density
     *   (Ultra) from the camp's seed; a setting draws the first
     *   `foliageDensity` share of each from `grass.fromDensity` up, none
     *   below (Low and the software row). At 7 triangles a blade and 3 an
     *   under-blade, grass and the Forest's shrubs stay within the old
     *   lawn's triangles at every preset (`camp-3d-cover.spec.ts`), and
     *   the vertices within the old tufts' (9 and 5 a blade).
     * - **Where.** Grass ground off every keep-out (`grassGround`, exact
     *   for every blade of both layers, `camp-3d-cover.spec.ts`). Dense
     *   in meadows of `meadow` noise and thinner between (`floor` of the
     *   density there), full on the camp and `falloff.from` units round it,
     *   thinning to `falloff.floor` by `falloff.to`: the camera is pitched
     *   and at most `STAGE_SET_CAMERA.maxDistance` off its leader, so past
     *   that it sees the far blades fade (`fade`) before it sees the lawn
     *   end. A blade within `edge` of a path, the pond or a keep-out is
     *   shorter, so the lawn thins into the dirt.
     * - **Shape.** `width` and `height` (min and spread, world units,
     *   `meadowHeight` taller in a meadow), `lean` and `curve` (forward
     *   over the blade's height, at most); `flare` widens a blade at its
     *   root. `patches` is a noise of its own: short lawn (`short` of the
     *   height, broader and upright) in some patches, tall wisps (`tall`,
     *   thinner, curling and swaying more) in others. `kinds`: a share of
     *   the blades are seed heads (a stem and a straw spike, more in the
     *   tall patches) or broad leaves (short, wide and drooping, more in the
     *   short ones). `maxLook` is the most a biome's `height` may lift it.
     * - **Colour.** The ground's grass colour, times `tone` in soft
     *   patches of its own noise: up to `sunlit` (r, g, b factors: a
     *   lighter yellow-green) in some, `deep` (a darker, bluer green) in
     *   others, the ground's own between, so the lawn keeps the ground's
     *   green on the whole; then jittered per blade by `jitter` (hue turns,
     *   lightness, ±half). `dry`: a share of the tips go to straw
     *   (`colour`), more in `dry.scale` patches (`patch`). A biome may
     *   give its own (`CampBiomeBlades`).
     * - **Shade.** Root to tip: the root is the ground's own colour, a
     *   little of the blade's, desaturated (`rootSat`) and darkened
     *   (`rootDark`); the tip is the blade's colour, lit (`tipLight`) and
     *   warmed (`tipWarm`: r, g, b factors). `rib` darkens the blade's
     *   edges against its midrib. `back`: the sun (or moon) behind a blade
     *   lights it through, at its tip most, shadowed as the ground is.
     * - **Fade.** A blade past its leader by `fade.from` to `fade.to`
     *   units (along the camera's distance) shrinks and takes the ground's
     *   colour, so there is no line where the lawn stops.
     * - **Wind.** Value noise scrolling across the field at `wind.speed`
     *   along `wind.dir`, `wind.scale` gusts a unit: the tip bends down
     *   wind by `bend` of its height at a full gust, plus a `flutter`,
     *   times each blade's sway weight (`sway`: the under-layer and broad
     *   leaves less, the tall wisps and seed heads more). Reduce Motion's
     *   `uWind` 0 holds every blade still.
     * - **Tiles.** Each layer is drawn in squares of `tile` units, so the
     *   camera culls the ones off screen. Measured 2026-12-20 at High on the
     *   Forest, standing still: 18.1 M vertices a frame to 11.1 M with the
     *   shadow map held (`static-shadows.ts`), 13.7 M walking. Smaller tiles
     *   save little more for twice the draws; the under-layer is cheap (4
     *   triangles to 7), so its tiles are larger.
     * - **Thin.** (Owner 2026-12-21: the grass hurts weaker machines.) All
     *   of it is drawn up to `near` units from the lens and past that
     *   `(near / distance) ^ power` of it, at least `floor`; what is left is
     *   `widen` as much wider as it is thinner, and the last `band` of it
     *   shrinks away, so nothing pops. Past `simpleFrom` a blade is 3
     *   triangles, not 7, and an under-blade 1.
     * - **Under.** Its own stream, `segs` 2: `height` and `width` (min,
     *   spread), `lean`, `curve`; full on the camp and `falloff.from`
     *   round it, none by `falloff.to` (where the camera sees it close);
     *   `thin` of it gives way in a meadow, so it is densest where the
     *   blades are thinnest; `shade` darkens it, as under the blades.
     */
    blades: {
        count: 200000,
        segs: 4,
        tile: 4,
        thin: { near: 5, power: 1.45, floor: 0.12, simpleFrom: 6.5, widen: 0.65, band: 0.25 },
        width: { min: 0.016, spread: 0.026 },
        flare: 0.35,
        height: { min: 0.1, spread: 0.16 },
        meadowHeight: 0.3,
        patches: { scale: 0.13, short: 0.55, tall: 1.75 },
        lean: 0.42,
        curve: 0.62,
        kinds: { seed: 0.025, broad: 0.04 },
        maxLook: 1.25,
        meadow: { scale: 0.16, floor: 0.45 },
        falloff: { from: 2, to: 9, floor: 0 },
        edge: 0.5,
        tone: { scale: 0.21, sunlit: [1.2, 1.1, 0.82], deep: [0.74, 0.85, 0.92] },
        dry: { share: 0.008, patch: 0.08, scale: 0.09, colour: 0xd2bd72 },
        jitter: { hue: 0.04, light: 0.2 },
        // #4819's fidelity pass (doc 67 §14.11): the root less grayed and the tip
        // less washed (were 0.6, 0.78, 1.35 and [1.1, 1.04, 0.82]), so a blade's
        // mean saturation is the ground grass's own and the grass models'
        // (0.63 to 0.66, from 0.49 to 0.52) at the same luminance (± 0.02).
        rootSat: 0.85,
        rootDark: 0.74,
        tipLight: 1.2,
        tipWarm: [1.08, 1.03, 0.72],
        rib: 0.16,
        back: 0.7,
        fade: { from: 5, to: 15 },
        wind: { speed: 1.3, dir: [0.8, 0.6], scale: 0.18, bend: 0.55, flutter: 0.06 },
        sway: { blade: 1, tall: 1.5, seed: 1.4, broad: 0.6, under: 0.45 },
        under: {
            count: 88000,
            segs: 2,
            tile: 6,
            width: { min: 0.024, spread: 0.018 },
            height: { min: 0.035, spread: 0.075 },
            lean: 0.25,
            curve: 0.3,
            falloff: { from: 1, to: 4 },
            thin: 0.6,
            shade: 0.9,
        },
    },
    /**
     * The draw-call budget (`camp-3d-scene.spec.ts`): the terrain is one,
     * the house at most `houseCalls` (one unlit plane for both of its
     * sheets), each yard piece and each actor one, and `sceneryCalls` for
     * the rest: the road sign, and every contact shadow as ONE instanced
     * draw. `worldCalls` is the world round it at most: the sky, the pond,
     * a near and a far draw per tree variant and its bark, the ground
     * cover (ferns, three bushes, the camp's three shrubs, four rocks),
     * the grass (the blades and their under-layer, two layers, each drawn as
     * the few of its tiles on screen: `blades.tile`), the wild flowers
     * where their models stand (`wildFlowers`: two a kind, `maxKinds` at
     * most), and the cover's soft contacts (one). Each ground pickup is one more, like a yard piece. A slot
     * drawn as its model (`MODEL_REGISTRY`) costs one call per mesh of the
     * model in place of its placeholder's one: `Camp3dPropsCounts.modelMeshes`
     * and `models`. The authored landscape (`CampScenery`) is not in
     * `sceneryCalls`: a placeholder kind draws nothing, and a standing one
     * one call per mesh of its model, all its pieces instanced
     * (`sceneryDrawBudget`).
     */
    houseCalls: 1,
    sceneryCalls: 2,
    worldCalls: 2 + 8 * 3 + 8 + 3 + 2 + 2 * 5 + 1,
    /**
     * The phone tiers' measured budget (#3303 step 7, doc 58 §1.7), held
     * EXACTLY by `camp-3d-scene.spec.ts`, so a new draw is a decision that
     * re-measures, never a drift. The case: the whole world at full detail,
     * the largest tier's yard (13×13) holding its slot cap of 12 pieces,
     * a full party of 8 (the leader and 7 ghosts), the tier's 8 residents
     * and the Forest's 3 ground pickups. `main` is the scene's own pass;
     * `shadow` the sun's shadow map (every shadow caster, so at most);
     * `ao` GTAO's normal pass (everything not hidden from it). Full is
     * High, Light is Low. Light's main pass is Full's less the grass's
     * draws: it drops the grass (until 2026-11-19 it was a swap, the contact blobs
     * shown in the grass's place). Measured 2026-11-02 on placeholder
     * props: a shipped model adds its meshes less one, as above. +1 main
     * on 2026-11-04: the garden's damp marks (`camp-3d-garden.ts`), one
     * instanced draw for every flower watered today, kept from GTAO.
     * 2026-11-19: the contact blobs stay at every tier (fainter under the
     * shadow map), so Full's main pass has the yard's one blob draw too
     * (+1), and every actor stands on a blob, the whole party one more
     * instanced draw at both (+1). Neither casts nor is seen by GTAO, and a
     * billboard casts nothing, so the shadow and AO passes are unchanged;
     * the billboards' sampling of the sun's map is inside their own draws.
     * 2026-11-19 again: +1 main at both, the tilled soil under every flower
     * and crop bed (`camp-3d-garden.ts`, one instanced draw, the case's two
     * beds), casting nothing and kept from GTAO. The ground's and the
     * water's new detail is inside their own one draw each. 2026-11-22
     * (owner #4607): −1 main at both, the damp marks gone; a watered bed is
     * its soil's wet colour (inside the soil's one draw) and a sparkle,
     * ONE flipbook draw for every watered bed in the damp marks' place once
     * the particle sheet is in. The case has no particle manifest, so it
     * draws no sparkle; a flipbook casts nothing and is kept from GTAO.
     * 2026-11-22 (owner, denser grass): +2 main at Full, the grass one draw
     * per tuft variant (three, `grass.variants`) where it was one; it casts
     * nothing and is kept from GTAO, and Light draws none of it, so Light's
     * main pass is Full's less three now. The same day, +3 main and +3
     * shadow at Full and +3 main at Light: the Forest's three shrubs
     * (upright, spreading, flowering), one leaf-card draw each like a
     * bush, casting the sun's shadow and kept from GTAO. 2026-11-23:
     * every other camp grows its own three, the same three draws at Full
     * and none at Light (`shrubsFrom`). 2026-11-23 (owner, blade grass):
     * −2 main at Full, the Forest's lawn ONE draw of single blades
     * (`blades`) where its tufts were three; casting nothing, kept from
     * GTAO, none at Light. 2026-11-23 (owner, "less empty space between
     * blades"): +1 main at Full, the blades' short under-layer
     * (`blades.under`), a second draw on the blades' one material; casting
     * nothing, kept from GTAO, none at Light. The same day every camp
     * with grass took the blades (the Snow keeps its bare field and builds
     * no tuft), so no camp draws more grass than this case's two, and
     * when the tufts' code went (2026-11-23, unreachable) `worldCalls`
     * dropped the third it had kept for them.
     * 2026-11-23 (owner, wild flowers): −2 main at both, the Forest's
     * procedural flower heads and stems gone; its flowers are the bloom
     * MODELS (`wildFlowers`), which the case does not stand (its models are
     * placeholders), so they are `wildFlowerDrawBudget`, on top of this, once
     * their files land. Heads and stems cast nothing and were kept from GTAO,
     * so the shadow and AO passes are unchanged. The same day every other
     * camp but the bare Snow took the models too, and the heads and stems
     * are gone from the code (`worldCalls` −2). The same day, +1 main at Full:
     * the soft contacts under the bushes, shrubs and ferns
     * (`cover.contact`), ONE instanced draw for all of them from
     * `grass.fromDensity` up, casting nothing and kept from GTAO; Light lays
     * none. 2026-11-23 (#4720 fault 1): −2 shadow at Full, the fullest
     * yard's two floor pieces (rugs, mats, flower rows) no longer cast the
     * sun's shadow: they lie on the ground and take its shadow instead.
     * 2026-11-25 (#4819): every standing thing lies on a blob over its drawn
     * footprint, the house, the road sign, Sudowoodo's stand and the pickups'
     * models among them, and the yard's blob draw is still ONE instanced
     * draw however many stand (the case lays 15 in it: the yard's ten
     * standing pieces, the house, the sign and the three pickups; its two
     * flower beds lie on the ground and take none);
     * the spec counts both. No pass changed.
     * 2026-12-21: −8 main at Full, the far trees' billboards: with
     * `forest.grown` every tree High draws stands near enough to be a mesh.
     */
    drawBudget: {
        full: { main: 69, shadow: 42, ao: 18 },
        light: { main: 74, shadow: 0, ao: 0 },
    },
    /**
     * What the Forest's wild flowers add to `drawBudget` once every kind's
     * model stands (`CampWildFlowers`), held EXACTLY by the same spec on
     * models of the shipped files' shape (a stem, and heads of petals and
     * a centre): one call per MATERIAL of a file a kind (its petals, its
     * stem), however many plants or heads, so its four kinds are eight. None
     * casts the sun's shadow and GTAO sees none. Light draws none (none
     * below `wildFlowers.fromDensity`, and none fetched). The heads and stems
     * they replace were two; recorded 2026-11-23 at ten (five kinds), and
     * 2026-11-24 at eight, when the singles took the windflower off the row.
     */
    wildFlowerDrawBudget: {
        full: { main: 8, shadow: 0, ao: 0 },
        light: { main: 0, shadow: 0, ao: 0 },
    },
    /**
     * What the Forest's authored scenery adds to `drawBudget` once every
     * `scenery_<kind>` slot stands (`CampScenery`, #3519), held EXACTLY by
     * the same spec on one-mesh models (a Tripo file is one): one call a
     * KIND in each pass, however many pieces stand it, because a kind's
     * pieces are instances of one `InstancedMesh`. Full shows all 15 kinds
     * (30 pieces) and casts them into the shadow map and GTAO; Light shows
     * 12 (22 pieces): it drops the small scatter, the grass clumps, ferns
     * and mushroom clusters, with the grass (`CAMP_3D.scenery.detailFromDensity`).
     * Measured 2026-11-06; one piece a draw would have been 30 and 22.
     */
    sceneryDrawBudget: {
        full: { main: 15, shadow: 15, ao: 15 },
        light: { main: 12, shadow: 0, ao: 0 },
    },
    /**
     * The camp's time of day on the town's clock (`campTimeAtTime`,
     * `camp-time-of-day.ts`): at each of the town's lighting keyframes
     * (`BALANCE.lighting.keyframes`, by phase) the camp's light is this
     * blend of its three rows, and between two keyframes it eases from one
     * blend to the next on the town's own curve (`lightingSpanAtMinute`),
     * the clock `Home3dScene`'s yard reads. So the sun warms through the
     * afternoon into golden hour at the town's evening keyframe (16:00),
     * deepens through dusk (19:00, mostly the night already) and is the
     * moon by the town's night (21:00); dawn (05:00) is still the night,
     * and the morning (07:00) carries some of golden hour's warmth into the
     * day. A blend costs uniforms only; the foliage's billboards are baked
     * again only when the nearest row changes (three times a day). The
     * view reads the clock every `timeCheckMs`.
     */
    timeCurve: {
        dawn: { day: 0, golden: 0, night: 1 },
        morning: { day: 0.6, golden: 0.4, night: 0 },
        day: { day: 1, golden: 0, night: 0 },
        evening: { day: 0, golden: 1, night: 0 },
        dusk: { day: 0, golden: 0.4, night: 0.6 },
        night: { day: 0, golden: 0, night: 1 },
    },
    timeCheckMs: 1_000,
    /**
     * The chips the view floats over the canvas, world units over the
     * ground: a chat line over a speaker's head (the room's
     * `HOME_3D.chatHeadWorld`, 28 px of sprite). The walk-up prompt hangs
     * where its frame says (`plotFrame`).
     */
    chatHeadWorld: 28 * (0.5 / 16),
    /**
     * A way off the camp (`camp-3d-exits.ts`, owner playtest 2026-11-13: the
     * road home "in 3d and 2d" could not be found). Its trigger washed gold
     * on the ground, `wash.lift` over it, with a low gold shaft standing on
     * its middle (the Spring's `CampLightColumn`, smaller), and a bare trail
     * down its road patch: half as wide as the trigger across, within
     * `trailHalfWidthPx`, running `trailBeyondPx` on past it into the bank.
     */
    exit: {
        wash: { colour: 0xffd76a, opacity: 0.4, lift: 0.03 },
        beacon: {
            radius: 0.3, height: 3, colour: 0xffd76a,
            strength: { day: 0.5, golden: 0.55, night: 0.85 },
            glowRadius: 0,
        },
        trailHalfWidthPx: { min: 6, max: 16 },
        trailBeyondPx: 24,
        /**
         * What a click or the pointing hand counts as the exit
         * (`camp-3d-exit-hit.ts`, owner report 2026-12-06: the road home
         * was "a tiny click target"). On the ground, the whole road mouth:
         * from the road patch's start to the trail's end in the bank, never
         * narrower across than `minAcrossPx`. In the air, the gold shaft,
         * `shaftPad` world units wider all round than it is drawn.
         */
        hit: { minAcrossPx: 32, shaftPad: 0.15 },
    },
    /**
     * The camera's input (`Camp3dControls`): the zoom keys' and triggers'
     * rate in world units a second, the triggers' dead zone, and a right
     * stick flick — past `stickFlick` along x is a turn, and it must come
     * back under `stickRest` before the next one. A one-finger press or a
     * click that moves less than `tapSlopPx` CSS px is a tap (doc 77 §6,
     * W2), the room's slop (`HOME_3D.input`). A resting mouse is asked
     * again what it points at every `hoverRecheckMs` (`Camp3dWalkHover`):
     * the camera follows the walker, so the camp moves under it.
     */
    input: {
        tapSlopPx: 8,
        hoverRecheckMs: 200,
        zoomPerSec: 6,
        triggerDeadzone: 0.15,
        stickFlick: 0.6,
        stickRest: 0.3,
        // The room's own turning speeds (`PackRoomStage`).
        turnPerSec: 1.6,
        dragRadPerPx: 0.006,
    },
    /**
     * The chunk's budget (`camp-3d-chunk.spec.ts`): three, the shared lib,
     * the home pieces the camp builds on and the camp view, gzip; the post
     * chain is its own lazy chunk, and so are the yard editor's layer
     * (`camp-3d-editor.ts`, `Camp3dScene.loadEditor`) and the model loaders
     * (GLTF and Draco, `PmdModelLibrary`'s dynamic imports), and so is the
     * blade lawn (`camp-3d-blade-grass.ts`, 4,417 B gzip alone when it was
     * the Forest's, `Camp3dScene.loadBladeGrass`, asked for by a setting
     * that draws grass on a camp that grows it).
     * Measured 179,058 B (2026-12-21, #7054: a seeded Spinda's spots in the
     * 3D sheets, `PmdSpriteSheets`'s seed in its cache key and a dynamic
     * import of the painter, `pmd-sprite-spots.ts`, and the billboards'
     * swap on a new seed. `main` measured 179,182 B and the branch
     * 179,271 B; paid for by `StageSetCamera`'s config check leaving the
     * constructor for its spec, which runs it over every caller's config,
     * all of them constants, and by `PmdSpriteSheets`'s unread `isDisposed`; 142 B under
     * this ceiling);
     * 179,182 B (2026-12-13, #6142: the yard editor's fit past the
     * walk's zoom, `StageSetCamera`'s `fitMaxDistance`, for the 19×19 yard;
     * 179,232 B with a runtime check of it, which went to the camp's spec
     * instead to fit, 18 B under this ceiling);
     * 179,072 B (2026-12-06: the road home's whole mouth and gold
     * shaft as its click target, and the pointing hand over what a click
     * would use, owner report that day. `main` measured 179,117 B, 83 B
     * under this ceiling, and the branch 180,220 B with both in the camp's
     * chunk; paid for by the exit's hit (`camp-3d-exit-hit.ts`), the hand
     * (`camp-3d-walk-hover.ts`) and the click's ground march
     * (`camp-3d-walk-pick.ts`, which was here since 2026-11-21) riding the
     * editor's chunk, which the camp asks for on its first drawn frame,
     * well before its curtain lifts; 45 B under `main`);
     * 177,929 B (2026-11-29: the actors' eased size on a zoom,
     * `TexelScaleEase` in `pmd-actor-scale.ts` and `PmdBillboard`, about
     * +340 B. `main` measured 179,192 B that day, 8 B under this ceiling,
     * and the branch 179,531 B; paid for, with 1,271 B to spare for the
     * next PR, by the Cliff's cloud sea leaving for a chunk of its own,
     * `camp-3d-clouds.ts`, which the first frame worth showing waits for
     * under a drop (`Camp3dScene.propsSettled`), and by the watered beds'
     * sparkle player, `particle-sheet-player.ts` with the flipbook under
     * it, becoming `Camp3dGardenMarks`' dynamic import on the first wet
     * bed, `particleSheetPath` moving to `particle-sheet-path.ts` so the
     * camp carries no flipbook at all; 177,935 B after merging `main`'s
     * rain and Keeper-floor companions, #2042 and #2043, the same day,
     * 1,265 B to spare);
     * 176,037 B (2026-11-25, the headroom ticket: 2,945 B under
     * `main`'s 178,982 B by the spec's own measure, 3,163 B under this
     * ceiling. The hover outline's hull and ring, `ObjectOutline`, about
     * 2.1 KB, left for the editor's chunk, which the camp asks for after
     * its first drawn frame, long before a walk reaches a prompt; it now
     * stands in `object-outline-rings.ts`, a file of its own, because a
     * bundler puts a whole file in one chunk and the props still read
     * `isOutlineMesh` from `object-outline.ts`. The dig target, the
     * watering and the emote particles, about 0.8 KB, followed it into that
     * chunk. The next heaviest code the first frame never runs: the
     * editor mode's surface rules, `home-3d-editor-surface.ts`, ~0.9 KB,
     * and the pointer verbs, `home-3d-input.ts`, ~0.9 KB, both read in
     * step by the view's own signals, so neither is a cheap move; the
     * Spring's light column, ~0.4 KB, which every exit's shaft builds on);
     * 179,194 B (2026-11-25: the opening shot on the leader and
     * the home's front, owner 2026-11-24, option B of the door ticket: the
     * scene's hookup and `StageSetCamera.openOn`, its math in
     * `lib/camp-opening-shot.ts`. `main` measured 179,096 B that morning
     * and the branch 179,818 B; paid for by `camp3dEditorDistance` leaving
     * for the editor's chunk as `Camp3dEditor.fitDistance`, which only a
     * standing editor asks for. #1862's small decor then grew the measured
     * home folders under it, and the yard fit's one call is what kept it
     * under, 6 B under the ceiling. 178,719 B once #1864's haze and height
     * mist merged beside it, which paid for themselves and more by moving
     * the Snow's snowfall into a chunk of its own);
     * 178,523 B (2026-11-24: the shared stage light rig,
     * `shared/lib/three/stage-look.ts`, which `CampLook` now composes,
     * parent #4819. +400 B over `main`'s 178,123 B that day. It was 406 B
     * over this ceiling on the older base it was written on, and the owner
     * chose to raise it a step then. On this base it fits, so the step
     * stays at 175 KB, and the payback is #4882); 177,818 B (2026-11-24: the fires' flames, embers and smoke
     * and their shaders left for the effects chunk, `camp-3d-vfx.ts`, asked
     * for when a setting first lights a standing fire; the fire's light,
     * glow and flicker stay here in `camp-3d-fire-host.ts`. −751 B under
     * `main`'s 178,569 B that day, which the decorating fit rule and the
     * shader ground cover had grown from 176,889 B; still the 175 KB step,
     * so #4858's water, fire, smoke and chimney work grows in that chunk,
     * not this one); 176,889 B (2026-11-23: the tuft lawn's code gone, unreachable
     * once every camp with grass grew blades, with the blades' exact ground
     * test's `CampWorld.dirtClearance` in: −880 B under `main`'s 177,769 B
     * after the procedural flower heads went, #1782); 176,300 B (2026-11-23: the lazy lawn and the scene's choice
     * of lawn, +293 B over 176,007 B on `main` the same day, the blades
     * themselves left out: in the chunk they measured 179,405 B, over the
     * ceiling); 175,476 B (2026-11-23: every camp's own lawn mix and shrub
     * palettes, the tufts' sway weights; +158 B); 175,318 B (2026-11-22: the denser grass, its three tuft variants and
     * keep-outs, and the Forest's three shrubs, owner 2026-11-21; 3,882 B
     * under the 175 KB ceiling); 174,082 B (2026-11-22: the yard editor's layer, the room's cursor,
     * picker and see-through, left the chunk for one of its own, which the
     * camp asks for after its first drawn frame or at the editor's first
     * call; 5,118 B under the 175 KB ceiling, held for the denser grass,
     * #4614, and 2 B over the 170 KB step, so a shrink of 3 B or more
     * re-records this at 170 KB); 179,188 B (2026-11-22: Sudowoodo's stand, the operator's model on its point and
     * the prompt's outline on it; paid for by sharing the props' and the
     * yard editor's one `inScene`, one builder for the signposts' cards and
     * blobs, the pickups' cards through the same, each slot sign's walk
     * point on its own entry rather than a map beside it, and no counts
     * field for the stand. `main` measured 179,206 B just before it, over
     * this ceiling, so this pays that back too; the next growth here has to
     * pay for itself again); 179,190 B
     * (2026-11-22, #4606: the yard editor's camera fits the yard through the
     * projection, `camp3dEditorDistance`, and fits again on a new frame;
     * paid for by measuring without three's license banner, which the
     * production build extracts into `3rdpartylicenses.txt`, and by the
     * span rule it replaces); 178,666 B
     * (2026-11-21: click to walk and the held right button's face, the
     * props' walk hit and `camp3dGroundAt`, paid for by moving the view's
     * template and style notes out of their strings, which this measure
     * counted as shipped text and a production build drops); 179,200 B,
     * exactly the ceiling (2026-11-21: the yard editor's camera holds still
     * for a pointer's cursor and the ghost tracks a resting pointer; 179,085 B
     * on `main` the same day by the spec's own measure, and the pointer's
     * cursor itself went into `HomeEditorStore`, outside this chunk, to fit);
     * 174,917 B (2026-11-20: the view's editor mode, doc 77 A5's view half: the
     * room's cursor, highlight and name-chip rules and pointer verbs,
     * `home-3d-editor-surface.ts`; the last 5 KB step under the 175 KB
     * ceiling, so the next growth in this chunk has to pay for itself);
     * 172,230 B (2026-11-20: the yard restaged per piece, doc 77 A3,
     * `Camp3dProps.restage`); 171,414 B (2026-11-20: the yard editor's layer, doc 77 A2: the room's cursor,
     * picker and see-through, `camp-3d-editor.ts`, a modelled piece's kept
     * picture and the scenery's see-through twins); 158,823 B
     * (2026-11-19: the surfaces' detail, the ground's grain and crisp dirt
     * edge, the beds' soil and the water's shore, all shader text); 156,263 B
     * (2026-11-19: the yard's parity effects, `camp-3d-effects.ts`, the
     * dig outline and the watering through the shared `ParticleFlipbook`,
     * and the props' ring rock); 151,870 B
     * (2026-11-19: the furniture lights, `camp-3d-lights.ts` over the
     * room's `Home3dLamps`, and a placed explorer campfire set's fire);
     * 149,995 B (2026-11-19: the soft contact shadows under every piece and actor,
     * the cards' round light and crisp sampler, the billboards' light and
     * shadow map, `card-lighting.ts` and `contact-shadows.ts`); 143,723 B
     * (2026-11-13: the camp's ways out, `camp-3d-exits.ts`, a trail, a wash
     * and a shaft per exit; the chunk had grown to within 140 KB before);
     * 139,172 B (2026-11-05: the Spring's pool and light column, the Snow's snowfall,
     * ground marks and stand-in rocks, the per-camp scenery; 133,279 B on
     * 2026-11-04: the campfire, the camera's clear arm and the foliage
     * fade; 129,226 B on 2026-11-02, #3303 step 7, the grass as its own
     * module and the bench's memory; 128,664 B before, with B3D-12's
     * cutscenes, and 126,136 B before the model library), rounded up to
     * the next 5 KB;
     * never above 175 KB. The spec holds it to that rounding both ways,
     * so a chunk that shrinks a whole step re-records it too.
     */
    maxGzipBytes: 175 * 1024,
} as const;
