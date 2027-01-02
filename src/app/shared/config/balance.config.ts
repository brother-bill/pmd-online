import type { PMDMoveRange } from '../lib/pokemon-data/pmd-types';
import type { FlowerStage } from './flower-genetics';
import type { ThemeTag } from './dungeon-registry';
import type { EvolutionBand } from './evolution-band.config';
import type { ReceiveBudgetTable } from '../lib/net/receive-budget';
import type { FloorPropertiesOverride } from '../types/floor-properties-override';

// ─── one walking pace, two movement systems ───
//
// The district walker (`HubWorldPlayer`) moves in world px a second; the
// café machine in integer sub-pixel units a tick. A café shift is the same
// Pokémon walking the same room, so the machine's chef speed is DERIVED from
// the walker's pace below rather than tuned beside it (playtest 2026-09-27:
// a separately tuned 90/63 made the chef walk slower on shift than off it).

/** The district walker's walk and sprint (`INPUT_ACTIONS.SPRINT`: hold Shift / pad Ⓑ) pace, world px a second. */
const WALKER_WALK_PX_PER_SECOND = 160;
const WALKER_RUN_PX_PER_SECOND = 240;
/** Café machine ticks a second (50 ms a tick). */
const CAFE_TICK_HZ = 20;
/** Café machine sub-pixel units per world px; a 16 px cell is 256 units. */
const CAFE_UNITS_PER_PX = 16;
/** The walker's walk pace in café units a tick, straight (160 px/s → 128). Machine positions are integers. */
const CAFE_WALK_UNITS_PER_TICK = Math.floor((WALKER_WALK_PX_PER_SECOND * CAFE_UNITS_PER_PX) / CAFE_TICK_HZ);
/** The party cap, self included — `BALANCE.partyMaxPlayers` (doc 50 §7a.7). */
const PARTY_MAX_PLAYERS = 8;

/**
 * Global difficulty tuning layer (design doc 01-difficulty-and-balance.md).
 *
 * Applied AFTER `@smogon/calc` damage, only to enemy → player/ally hits.
 * Player damage is untouched. All knobs live here so tuning is data-only —
 * changing a value must never require another code edit.
 */
export const BALANCE = {
    /** Per sprite File transport budget; queueing and image decode are separate. */
    spriteRequestTimeoutMs: 20_000,
    spriteRequestMaxRetries: 0,
    /**
     * `PmdModelLibrary`'s HEAD check of a shipped model on the CDN, then the
     * `.glb` download it found. Past either bound the view shows the
     * placeholder and the timeout is reported to the connection banner (a
     * slow edge, not a missing file: it is not remembered as a miss).
     */
    modelHeadTimeoutMs: 8_000,
    modelFileTimeoutMs: 30_000,
    /**
     * The 3D room asks again for a piece that gave no model, after each of
     * these waits in turn, its picture standing meanwhile; after the last,
     * the picture stays until the next visit's library tries again. Only a
     * file that failed on the way or ran out its bound is fetched again
     * (`PmdModelLibrary` forgets those since #2440); a definite miss (a 404)
     * or a placeholder slot is answered from memory, with no request. A
     * dropped request (a network change, a phone's tab put away) is usually
     * back within seconds. Discord
     * 2026-12-06, "Chairs aren't loading in 3D": a chair whose one request
     * failed stayed its picture for the whole visit.
     */
    home3dModelRetryMs: [3_000, 10_000, 30_000] as readonly number[],
    /**
     * Two dungeon pickup sounds (`pickup-sfx.config.ts`) closer together
     * than this play as one. Several pickups can land on the same frame (two
     * allies with Pickup on floor entry, a teammate's claims replayed after
     * a lag spike), and copies of one waveform started together add up
     * rather than reading as "more": the background-tab burst of #1157 in
     * miniature. Shorter than any two pickups a player can make by walking.
     */
    pickupSfxMinGapMs: 80,
    /** Native zone paintings use an integer camera zoom, including homes. */
    zoneZoom: 4,
    /**
     * The lowest base zoom a Friend Area visit steps down to so its painting
     * px land on whole device px (`devicePixelZoom`, district-letterbox.ts;
     * owner #4613). Never below the town maps' own 3 (doc 32 §2), where the
     * same sprites, prompts and nameplates already stand, and never below the
     * zoom at which the painting covers the view (`coverZoom`, operator
     * 2026-11-22): a painting that covers a 2560×1440 screen at 3 is drawn at
     * exactly 4 device px a painting px there, where zoom 4 is 5.33.
     */
    zoneZoomFloor: 3,
    /**
     * The highest base zoom a Friend Area raises itself to so its painting
     * fills the view (`devicePixelFitZoom`, operator 2026-11-22: "the camera
     * never shows past the painting"). 5 is a 216 world px tall view on
     * every screen (the game is 1080 tall), and every shipped painting is at
     * least 240 tall, so the HEIGHT is always filled; only a painting
     * narrower than the game's width over 5 (a 456-wide one on a phone's
     * 2338-wide game, the 320 to 368-wide ones on a desktop) keeps a side
     * margin, centred over the lit mirror (`mountLetterboxBackdrop`). Not
     * higher: zoom 6 on a phone is 180 px tall and Waterfall Lake has no room
     * left to show a Gyarados whole from the shore (`camp-layout.spec.ts`),
     * and the narrowest paintings would reach zoom 8 or 9.
     */
    zoneZoomCeiling: 5,
    /**
     * An outdoor map smaller than the camera on an axis (owner, 2026-10-21:
     * "a black bar on the right" on some homes) zooms in to the next WHOLE
     * zoom that covers the view, but never past this many times the
     * authored zoom: 1.25 lets a zoom-4 home step to 5 (exactly +25%) and
     * keeps a zoom-3 camp at 3 (4 would be +33%). Whatever the capped zoom
     * still leaves uncovered is centred, and the margin gets a backdrop
     * (`district-letterbox.ts`). Whole zooms only: a fractional one samples
     * texels 4 and 5 screen px wide and shimmers as the camera moves.
     */
    outdoorFitMaxZoomBoost: 1.25,
    /** Zone sidecars and the ambience renderers (water, biome, lava); all lengths are native painting pixels. */
    zoneAmbience: {
        limits: {
            maxRegions: 32, maxVerticesPerPolygon: 64, maxHolesPerRegion: 8,
            maxTotalVertices: 512, maxPaintingDimension: 4096,
            maxPaintingPixels: 4 * 1024 * 1024,
            maxAtlasDimension: 4096, maxAtlasPixels: 4 * 1024 * 1024,
            /**
             * Textures per visit, in two pools (`ZoneAmbienceBudget`).
             * `maxTextures` is the sidecar's own atlases: one per water
             * region, one for the lava strip, so at most eight water
             * regions. `maxDecorationTextures` is what is drawn over them:
             * a biome's mote, caustics or weather sheets, the lava glow
             * disc. Separate so a mote can never take a waterfall's atlas
             * (Rub-a-Dub River's east fall, 2026-11-22). Memory is the one
             * byte budget, shared, with the authored atlases' bytes set
             * aside before decoration asks.
             */
            maxTextures: 8, maxDecorationTextures: 4, resourceBudgetBytes: 32 * 1024 * 1024,
            retainedBytesPerPixel: 8, maxParticles: 128,
            /**
             * Authored point lights and lamp props per sidecar (doc 61). Lava
             * regions count toward `maxRegions` and `maxTotalVertices` with
             * the water; a light's radius toward `maxPaintingDimension`.
             */
            maxLights: 24, maxLamps: 16,
        },
        maxDeltaMs: 100,
        water: {
            fps: 12, frameCount: 16, opacity: 0.22,
            still: { phaseRateHz: 0.25, wavelengthPx: 16, amplitudePx: 1 },
            flowing: { phaseRateHz: 0.5, wavelengthPx: 12, amplitudePx: 1 },
            falling: { speedPxPerSecond: 48, wavelengthPx: 8, opacity: 0.28 },
            shoreline: { widthPx: 2, opacity: 0.3, phaseRateHz: 0.4, wavelengthPx: 12 },
            spray: { count: 16, lifetimeMs: 600, ratePerSecond: 12,
                speedPxPerSecond: 12, gravityPxPerSecondSquared: 24, sizePx: 1, opacity: 0.25 },
            /**
             * Moonlight glints on still and flowing water (`water-glints.ts`,
             * parent #4613). Each is a small plus of two bars drawn from
             * Phaser's built-in `__WHITE` texture, ADD-blended in `colour` at
             * `DISTRICT_LIGHTING_DEPTHS.emissive`, so it allocates no texture
             * and no bytes. Its sprites are made at the hour's first emissive
             * strength (dusk), never by day, and count two particles each.
             * - About one per `pxPerGlint` of a region's water, `spacingPx`
             *   apart, `attemptsPerGlint` hashed tries each, `maxGlints` a
             *   renderer (Full). Light keeps every `lightEvery`th.
             * - Each is lit for `duty` of its own period (between the two
             *   `period*Seconds`), stepped to `frames` levels with arms up to
             *   `armPx` (Light: `lightFrames`, `lightArmPx`).
             * - Alpha is `opacity` times the level times the emissive
             *   strength. Reduced motion holds each at its own level, at
             *   least `restMin`, without twinkling.
             */
            glint: {
                pxPerGlint: 700, maxGlints: 24, lightEvery: 3, spacingPx: 10, attemptsPerGlint: 24,
                duty: 0.3, periodMinSeconds: 2.6, periodMaxSeconds: 4.8,
                frames: 4, armPx: 2, lightFrames: 2, lightArmPx: 1,
                opacity: 0.8, restMin: 0.4, colour: 0xdce8ff,
            },
        },
        /**
         * A sidecar's `lava` (`LavaRenderer`, parent #4613 item 3). Each frame
         * is baked from the painting's own pixels inside the region's mask,
         * and frame 0 of a pool or a flow is the painting exactly.
         * - `frameCount` frames a loop on Full, `lightFrameCount` on Light
         *   (Low and the software row): half the frames, so under half the
         *   strip's bytes.
         * - `pool`: every pixel eases toward the region's hottest painted
         *   pixel by up to `heat` over the region's `pulse` (else
         *   `zoneNight.lava.pulseSeconds`), with a slow roll across the pool
         *   every `wavelengthPx`.
         * - `flowing`: the crust slides along `direction` at the region's
         *   `speed`; two copies `wavelengthPx` apart cross-fade, so the loop
         *   has no seam.
         * - `falling`: the same slide straight down at `speedPxPerSecond`,
         *   and the foot band churns (heat up to `churn`, in waves
         *   `churnWavelengthPx` apart) instead of sliding.
         * - `glow`: the soft ADD halo, a `sizePx` texture (`lightSizePx` on
         *   Light) stretched over the region's box plus `padPx` a side. Its
         *   alpha is `opacity` times the region's `glow` (else
         *   `zoneNight.lava.glow`) times the hour's emissive strength.
         */
        lava: {
            frameCount: 12, lightFrameCount: 6,
            pool: { heat: 0.3, wavelengthPx: 40 },
            flowing: { wavelengthPx: 24 },
            falling: { speedPxPerSecond: 18, wavelengthPx: 32, churn: 0.45, churnWavelengthPx: 10 },
            glow: { sizePx: 32, lightSizePx: 16, opacity: 0.5, padPx: 16 },
        },
        /**
         * Biome particles (`BiomeRenderer`, parent #4613). Embers and
         * fireflies give light, so they draw at
         * `DISTRICT_LIGHTING_DEPTHS.emissive` over the night's light map;
         * fireflies show from dusk on (the hour's emissive strength). On the
         * Light video step (`ZoneAmbienceQuality`) one mote in
         * `lightMoteStride` draws and no sheet overlay loads or draws.
         * `sandColour` is the grit a beach or badlands wind carries.
         */
        biome: {
            fps: 12, frameCount: 8, opacity: 0.25, particleCount: 24,
            lifetimeMs: 4000, ratePerSecond: 6, sizePx: 1,
            phaseRateHz: 0.2, wavelengthPx: 24,
            lightMoteStride: 2, sandColour: 0xe8d2a0,
            forest: { effect: 'leaves', speedPxPerSecond: 6, directionX: 1, directionY: 1 },
            ice: { effect: 'snow', speedPxPerSecond: 8, directionX: 0.25, directionY: 1 },
            desert: { effect: 'dust', speedPxPerSecond: 10, directionX: 1, directionY: 0 },
            swamp: { effect: 'fireflies', speedPxPerSecond: 3, directionX: 1, directionY: -0.25 },
            volcano: { effect: 'embers', speedPxPerSecond: 6, directionX: 0.25, directionY: -1 },
            cave: { effect: 'none', speedPxPerSecond: 0, directionX: 0, directionY: 0 },
            plains: { effect: 'none', speedPxPerSecond: 0, directionX: 0, directionY: 0 },
            beach: { effect: 'sand', speedPxPerSecond: 8, directionX: 1, directionY: 0.1 },
            badlands: { effect: 'grit', speedPxPerSecond: 10, directionX: 1, directionY: 0.15 },
            mountain: { effect: 'clouds', speedPxPerSecond: 4, directionX: 1, directionY: 0 },
            isle: { effect: 'petals', speedPxPerSecond: 5, directionX: 1, directionY: 0.5 },
        },
    },
    /**
     * A Friend Area's night (`ZoneNight`, parent #4613, owner: "Volcanic pit
     * is really dark in a faded lazy artistic way and doesn't feel like its
     * nighttime"). A zone visit draws its night as a light map, as square v5
     * does, and its ambient is the area's MOOD grade (`zoneMoodFor`), eased
     * on the town's own keyframes (`zoneMoodAmbientAt`), so a zone is never
     * ahead of the town sky.
     *
     * Each mood has four multiply colours. `day` is white (the painting as
     * painted) for every mood. `night` is dark and led by a hue, never a
     * gray: moonlit blue on temperate ground, red-black in a volcano, well
     * below `dusk` in value. `dawn` is the blue hour before sunrise, a little
     * lighter than night. `zone-mood.spec.ts` pins luminance and saturation.
     * `underground` and `underwater` FOLLOW the sky, muted (decided
     * 2026-11-22): their nights are lighter and grayer than an open sky's,
     * because no sky reaches them and their paintings are already dark, but
     * the hour still shows, so a cave visited at night does not look like
     * the same cave at noon.
     */
    zoneNight: {
        moods: {
            temperate: { dawn: 0x6878b4, day: 0xffffff, dusk: 0xc09ad0, night: 0x34437f },
            forest: { dawn: 0x5c7a9c, day: 0xffffff, dusk: 0xa8a0c0, night: 0x284660 },
            volcanic: { dawn: 0x7a4a50, day: 0xffffff, dusk: 0xd08a70, night: 0x5a2622 },
            arid: { dawn: 0x8686b0, day: 0xffffff, dusk: 0xe0a080, night: 0x3e4878 },
            coastal: { dawn: 0x6c8cc0, day: 0xffffff, dusk: 0xd09ab8, night: 0x2c4884 },
            alpine: { dawn: 0x7a8cc4, day: 0xffffff, dusk: 0xb0a0d8, night: 0x3c4e8e },
            eerie: { dawn: 0x5c5488, day: 0xffffff, dusk: 0x9a88b8, night: 0x3c2c66 },
            underground: { dawn: 0x9c98bc, day: 0xffffff, dusk: 0xc8bed4, night: 0x7a76a4 },
            underwater: { dawn: 0x7c9cc4, day: 0xffffff, dusk: 0xa8c4d8, night: 0x5878ac },
        },
        /**
         * Which grade each town keyframe stands for (`BALANCE.lighting.keyframes`):
         * the town's golden `evening` and cool `morning` frames are day here,
         * so a zone's light moves on the same minutes the sky's does.
         */
        phaseGrades: { dawn: 'dawn', morning: 'day', day: 'day', evening: 'day', dusk: 'dusk', night: 'night' },
        /**
         * A lava region's light (`zoneLavaLights`): the region's own glow
         * colour, centred on its bounding box, reaching `reachScale` of the
         * box's half diagonal beyond its edge plus `reachPad` px (capped at
         * `maxReach`). `glow` is the region's `glow` when it authors one.
         * A pool breathes over `pulseSeconds` (its `pulse` when authored) by
         * ±`pulseAmount`; reduced motion holds every light steady.
         */
        lava: {
            colour: 0xff7a2a, glow: 0.8, reachScale: 0.6, reachPad: 24, maxReach: 160,
            pulseSeconds: 2.4, pulseAmount: 0.08,
        },
        /** A sidecar light's `pulse` flicker: its period and depth. */
        lightPulse: { seconds: 3.2, amount: 0.12 },
        /**
         * A sidecar lamp (`ZoneLamps`, parent #4613): the prop the night
         * stands on the painting, lit by `LampSchedule` on `lampLights`.
         * Two lights in the map a lamp: its HEAD at the flame (`lightOffset`
         * from the foot), the sidecar's radius and colour at the square
         * lamps' strength, and a POOL on the ground round its foot, a
         * `radiusScale` share of that radius at `strength`, so the ground a
         * player walks up to the lamp on is lit and not only the air round
         * its flame. Both breathe with the flame's reach. On walkable ground
         * a lamp gets a `footprint` collider round its foot: `widthShare` of
         * its frame's width (held to `minWidth`..`maxWidth`) by `height`,
         * centred on the foot as the Guild Grounds' 16×8 posts are.
         */
        lamps: {
            headStrength: 0.92,
            pool: { radiusScale: 0.6, strength: 0.6 },
            footprint: { widthShare: 0.5, minWidth: 8, maxWidth: 24, height: 8 },
        },
    },
    /** Outdoor lighting: local civil minutes; no simulated gameplay clock. */
    lighting: {
        derivedBudgetBytes: 32 * 1024 * 1024,
        // A retained canvas and its RGBA GPU copy. Temporary readbacks are released after baking.
        retainedBytesPerPixel: 8,
        easePower: 2,
        emissionThreshold: 0.35,
        /**
         * `phase` names the stretch from this keyframe to the next, as the
         * hub clock shows it (`lightingPhaseAtMinute`): the clock reads these
         * same rows, so its word can never disagree with the sky.
         *
         * Dawn's row is the blue hour (owner playtest 2026-11-22: dusk,
         * night and dawn should each have their own mood): a touch lighter
         * and cooler than night's indigo, so the small hours pale toward it
         * and the dawn stretch rises cool into the morning, where dusk falls
         * warm through violet. It was night's own tint, so dawn read as
         * night with the lights going out.
         */
        keyframes: [
            { minute: 300, tint: 0x8a98c8, dusk: 1, night: 1, shadowX: 0, shadowY: 0, phase: 'dawn' as const },
            { minute: 420, tint: 0xd4e8ff, dusk: 0, night: 0, shadowX: 0, shadowY: 0, phase: 'morning' as const },
            { minute: 600, tint: 0xffffff, dusk: 0, night: 0, shadowX: 0, shadowY: 0, phase: 'day' as const },
            { minute: 960, tint: 0xffdbab, dusk: 0, night: 0, shadowX: 32, shadowY: 12, phase: 'evening' as const },
            { minute: 1140, tint: 0xc7a7d9, dusk: 1, night: 0, shadowX: 8, shadowY: 3, phase: 'dusk' as const },
            { minute: 1260, tint: 0x8588b8, dusk: 1, night: 1, shadowX: 0, shadowY: 0, phase: 'night' as const },
        ],
        grade: {
            luma: [0.2126, 0.7152, 0.0722],
            greenDominance: 1.08,
            greenDesaturation: 0.55,
            teal: [0.75, 1, 1.12],
            violetMultiply: [0.82, 0.72, 0.94],
            highlightCompression: 0.85,
            shadowLift: 12,
            actorTint: 0xb0bec9,
        },
        windows: {
            darkThreshold: 85,
            minAlpha: 16,
            maxRegionPixels: 4096,
            maxFillPixels: 2048,
            rimPixels: 2,
            rimAlpha: 0.22,
            topColour: 0xffbc55,
            bottomColour: 0xffe3a0,
        },
        glow: {
            size: 64,
            colour: 0xffcc77,
            falloffPower: 2,
            poolWidth: 48,
            poolHeight: 20,
            bloomWidth: 24,
            bloomHeight: 24,
            pulseAmount: 0.035,
            pulsePeriodMs: 3200,
            flickerAmount: 0.015,
            flickerPeriodMs: 170,
        },
        /**
         * Sun shadows (owner playtest 2026-10-06: "weird grey sharp octagonal
         * shadow"). Each one is a baked, feathered texture rather than a flat
         * polygon: `opacity` at the wall, falling to nothing at the tip by
         * `falloffPower`, every edge but the contact line feathered over
         * `penumbraPx`. The clock's vector is capped at `maxLength` world px
         * (times the footprint's `height`), so a low sun cannot lay a block
         * across the ground; the bake is redone only when the capped vector
         * moves a whole pixel. The whole layer fades with the dusk grade (as
         * its square root, so early evening keeps a readable shadow) and is
         * gone by night: a scene lit by windows has no sun shadow.
         */
        shadows: {
            colour: 0x343044, opacity: 0.38, actorWidth: 12, actorHeight: 5,
            maxLength: 12, penumbraPx: 3, falloffPower: 1.2,
        },
        /**
         * The Stadium's rig (doc 32 §7) follows its own, earlier curve: a club
         * opens its doors as the dusk grade starts, and is at full by
         * `fullAtDusk` of it, while every window waits for `emissionThreshold`.
         * `doorGlow` / `signGlow` are the soft warm halos (the shared glow
         * texture) on its threshold and behind its board: constant colour, so
         * they never enter the rig's flash budget, and scaled by the same
         * `lightModulation` breath as every other lamp in town.
         */
        club: {
            fullAtDusk: 0.5,
            doorGlow: { dy: 6, width: 120, height: 34, alpha: 0.9 },
            signGlow: { width: 128, height: 44, alpha: 0.55 },
        },
    },
    /** Defeat review: bounded history, small pages for keyboard/gamepad reading. */
    defeatLogLines: 30,
    defeatLogPageSize: 5,
    /** Hub history keeps one bounded, locally stored expedition log. */
    lastRunLogLines: 120,
    lastRunLogMaxChars: 48_000,
    lastRunLogPageSize: 10,
    /**
     * Active play time (#5150), stored per device on `pmdTownRecords.playtime`
     * (`shared/lib/records/playtime-records.ts`). Every number the feature
     * needs lives here, so the counter and the readout add no new ones.
     */
    playtime: {
        /** No input for this long and the clock stops: away from the keys is not play. */
        idleMs: 120_000,
        /** How often the counted seconds are written to the save. */
        flushIntervalMs: 60_000,
        /** How often the live total signal updates for a readout. */
        publishIntervalMs: 1_000,
        /**
         * Device entries a record keeps. Past it the smallest entries fold
         * away (`playtime-records.ts`), so a total can under-count but a
         * repeated merge never counts one device twice.
         */
        maxDevices: 32,
    },
    /** Retained ordered floor events, including combat effects, per client. */
    floorEventHistoryLimit: 2048,
    /** Bound each recovery message and its synchronous validation work. */
    floorEventReplayPageSize: 128,
    /** A missing/older host must leave a visible pause, not an endless wait. */
    floorEventReplayTimeoutMs: 10000,
    /**
     * A desynced floor's one automatic resync (owner playtest 2026-10-06):
     * how long it waits for the host's snapshot before it gives up and asks
     * the player to rejoin. The request is re-sent every floor sweep (3s),
     * so this covers a few lost messages, not a host that is gone.
     */
    floorResyncTimeoutMs: 10_000,
    /**
     * How far past its time a wait on the host may fire before it counts as
     * slept through (`AwakeTimeout`). Above the 1s a hidden tab's timers are
     * rounded to, so only a page that was really suspended waits again.
     */
    floorWaitLateMs: 2_000,
    /**
     * A party's story scene on a dungeon floor, ordered by the floor host
     * (`scene-sync.ts`, owner report 2026-11-28). Every wait on another
     * player shows a notice from its first poll; these bound it.
     */
    partySceneWait: {
        /** How often a waiting client re-reads the host's stream and the link. */
        pollMs: 250,
        /** The notice offers Return to town after this long. */
        leaveAfterMs: 45_000,
        /**
         * A guest still waiting this long resyncs from the host's snapshot
         * once, in case the ordered phase was lost with the hash not yet due.
         */
        resyncAfterMs: 20_000,
        /**
         * Nothing ordered at all after this long is a host that predates the
         * ordered scene (or none): the guest goes on as before it existed.
         */
        legacyHostMs: 15_000,
        /**
         * The host holds the fight this long at most for a teammate still
         * reading; after it, the round's turn clock speaks for them.
         */
        readerHoldMs: 60_000,
        /**
         * A guest whose phase is AHEAD of the host's (`scenePhaseCheck`) for
         * this long resyncs from the host's snapshot instead of carrying on.
         */
        aheadGraceMs: 3_000,
    },
    /**
     * How long a floor keeps an expected teammate eligible for host election
     * while they have not arrived yet (doc 51 §3 B). A member standing
     * anywhere in town but the square is still reading the Follow / Stay
     * prompt, and a launcher that promoted itself in the meantime used to
     * fork the floor's event stream. This bound is what frees the floor from
     * somebody who chose Stay. Keep it below twice the intent retry budget
     * (`INTENT_RESEND_INTERVAL_MS × INTENT_RESEND_MAX_TRIES`, a give-up plus
     * its reconcile window): the launcher's own unanswered reports turn into
     * a desync after that, and promotion is what answers them.
     */
    floorArrivalGraceMs: 30_000,
    /**
     * A host we followed (or were) lost the floor to a teammate who built it
     * late, and we wait for that host's snapshot with input closed. Past this
     * the wait is reported as a desync rather than held forever.
     */
    floorHostHandoverTimeoutMs: 15_000,
    /**
     * A peer that asked for a floor snapshot before the host had ordered a
     * single intent of theirs is not electable as that floor's host for this
     * long after asking (doc 52 §3.3 cause 3). It is the backstop only: the
     * bench ends the moment the shared state records one of their intents.
     * A cold joiner re-asks every sweep (`FLOOR_SWEEP_INTERVAL_MS`, 3s) until
     * it has taken the floor, so this must stay above that cadence.
     */
    floorSnapshotRequestHoldMs: 10_000,
    /**
     * Party stairs wait before the floor advances without full quorum.
     * 10s since 2026-09-30 (owner: "it should only take 10 seconds, not 30,
     * to pull everyone into the next floor"). The log lines that announce
     * the wait print this number, so they cannot drift from it.
     */
    stairsVoteMs: 10_000,
    /**
     * A Pit party leaving a floor on its host's word, and waiting for a move
     * decision (doc 97 §5.1 to §5.3). There is no limit on a player who is
     * there, only on one who is away (owner 2026-12-22).
     * - `idleCloseMs`: with the party waiting and NO input at all from the
     *   player it waits for, their choice closes by itself after this long.
     *   Any input starts it again.
     * - `noteEveryMs`: how often everybody is told who the party waits for,
     *   and how long is left while that count runs.
     * - `wordTimeoutMs`: with nobody deciding, how long a client waits for
     *   that word before it leaves by its own clock, as every client did
     *   before. Only a host that has stopped answering costs this. Above
     *   `newHostGraceMs`, or a host change would run it out.
     * - `newHostGraceMs`: how long a NEW host holds the party, so a flag the
     *   old host took with it can be said again. Above a floor sweep (3s).
     * - `decisionSettleMs`: a decision counts as closed this long after its
     *   last question, so two moves learned on one level-up are one decision,
     *   and the answer is on the Pokémon before the floor goes.
     */
    partyLeave: {
        idleCloseMs: 120_000,
        noteEveryMs: 30_000,
        wordTimeoutMs: 8_000,
        newHostGraceMs: 4_000,
        decisionSettleMs: 250,
    },
    /**
     * How long a DOWNED co-op player waits with no teammate standing in the
     * dungeon before their run ends as a defeat (doc 10 §5, Discord report
     * 2026-12-04: a leader's Escape Orb left the fallen teammate alone on
     * the floor for good). An escaper carries the fallen out at once with
     * `pEscape`; this is the net under everything else (an older escaper, a
     * last teammate who collapsed, quit or dropped) and the slack that lets
     * a `pEscape` beat the escaper's town presence. Above a presence beat or
     * three, so one late heartbeat never ends a run.
     */
    coopStrandedGraceMs: 15_000,
    /**
     * How long a downed co-op player's run is held for a teammate who
     * DROPPED (left the session while standing in the dungeon) to come
     * back, before nobody standing ends it as `coopStrandedGraceMs` would
     * (`PartyDropMemory`, coop-downed-exit.ts). Owner 2026-12-16, after a
     * player lost their bag in the Pit of 104 Trials when their partner
     * disconnected as they fell: "I can add a grace timer for reconnecting
     * so it doesn't just kill the run immediately. maybe something like 5
     * minutes." Counted from the drop, per teammate.
     */
    coopReconnectGraceMs: 5 * 60_000,
    /**
     * Co-op turn timeout (owner report 2026-09-30: "in multiplayer, after 15
     * seconds, it should just skip the player's turn to try to unsoftlock").
     * A player the round is waiting on who has not acted this long has the
     * rest of their turn resolved as a wait by the floor host
     * (`FloorHost.timeoutRound`). Each player's clock starts when the round
     * starts waiting on THEM — a new round, the step that brought them into
     * combat range, or their previous action of a two-action turn — never at
     * some earlier round boundary. Replaced the 60s `ROUND_TIMER_MS` AFK
     * backstop. Only armed with two or more players standing on the floor:
     * alone (solo, or everyone else down, on the stairs or not here yet)
     * there is no timer (`turnClockPeers`).
     *
     * 25s since 2026-10-05 (owner: "We should add a longer grace period too,
     * like 25 seconds for a move"). The floor host's skip timer and every
     * client's countdown read this one value: nobody publishes a deadline,
     * so a second copy of this number anywhere is two screens disagreeing.
     */
    coopTurnTimeoutMs: 25_000,
    /**
     * How long a co-op turn runs before its clock is SHOWN (over the player's
     * sprite and in the party sidebar), so an ordinary turn never flashes a
     * countdown. The clock appears with `coopTurnTimeoutMs - this` left.
     */
    coopTurnClockGraceMs: 5_000,
    /**
     * The sidebar's countdown is spoken twice, not once a second: when it
     * appears, and again as a final warning once this little is left
     * (`TurnClockAnnouncer`).
     */
    coopTurnClockWarnMs: 5_000,
    /**
     * The host found an overdue turn clock it could not act on yet (mid
     * replay, or the player is watching a cutscene): it looks again after
     * this long instead of spinning on the same deadline.
     */
    coopTurnClockRetryMs: 1_000,

    /**
     * Reload → rejoin (doc 10 §2 session lifecycle).
     *
     * `partyRejoinTtlMs` is how long a remembered share code is worth trying.
     * Trystero rooms are ad-hoc with no registry, so an old code does not
     * FAIL to join — it opens an empty room of that name and sits there. The
     * TTL keeps yesterday's code from being retried at all; the wait below is
     * what catches a code that died an hour ago but inside the window.
     *
     * `partyRejoinWindowMs` is how long ONE room is held open for a
     * teammate to turn up (doc 52 §3.2). One window, never a leave-and-retry:
     * `selfId` is fixed per page load, so a retry re-announces the SAME id to
     * a peer that may still hold its half-finished offer, and throws away
     * the pairing that needed a few more seconds. Trystero keeps announcing
     * and its relay sockets keep reconnecting on their own inside it; 45 s
     * outlasts a slow relay, a strict NAT's ICE checks and a teammate's tab
     * waking up. The banner's Try again opens one more.
     *
     * `partyWhereaboutsWaitMs` bounds the follow-up question ("what are you
     * doing?"): peers answer immediately, so anything past this is nobody
     * being in a run, which is the hub. `partyWhereaboutsRetryMs` re-asks
     * inside it (doc 52 §3.3 cause 2): the first `whereReq` goes out the
     * instant OUR end activates the link, and can land before the far end
     * has activated its own.
     */
    partyRejoinTtlMs: 30 * 60 * 1000,
    partyRejoinWindowMs: 45_000,
    /**
     * A window that runs out while a pairing is still PROGRESSING (an offer
     * sent and not yet expired, an answer received, ICE checking) is not
     * closed: it is extended by `partyRejoinExtendMs` at a time, up to
     * `partyRejoinWindowCapMs` from its start (`PartyRejoinService`,
     * 2026-12-02: answers that took 40 s in signaling, and a 45 s window
     * that left each pairing just before it finished).
     */
    partyRejoinExtendMs: 15_000,
    partyRejoinWindowCapMs: 90_000,
    partyWhereaboutsWaitMs: 6_000,
    partyWhereaboutsRetryMs: 1_500,
    /**
     * How long a member who resumes a parked run waits for the party to say
     * whether it is in that run already (`PartyRejoinService.partyInRun`).
     * Every member answers at once, so only a dead link runs it out.
     */
    partyResumeAskMs: 4_000,
    /** Entry negotiation window for every connected member's mission manifest. */
    partyMissionPlanWaitMs: 6_000,
    /**
     * A guest's story credit in someone else's party (doc 68 §3.8, the
     * owner's "70–80%"): the share of a story run's objectives a guest must
     * have done for the run's story mission to count on their own save. A
     * story run's objectives are its floors, the boss floor included
     * (`storyMissionTally`, `features/story/lib/party-story.ts`). Below it the
     * guest still WITNESSES the key scene they saw; the beat stays theirs to
     * play.
     */
    storyGuestCreditShare: 0.75,
    /**
     * `loyal-mercy` (doc 71 §13, one of the campaign's two mechanical
     * ripples): a Loyal Three member the team told "It wasn't your fault."
     * comes into the Chasm's finale with this share of its HP, so its wave
     * breaks sooner (`crewHpScales`, `story-descents.config.ts`). Solo only:
     * a party's clients must agree on every boss's HP.
     */
    loyalMercyHpScale: 0.7,
    /**
     * `latias-home` (doc 68 §2.4, #6489, the other ripple): Latios's HP on
     * the Act 2 summit, by what the team told Latias at Pitfall Valley.
     * `stay` leaves him holding the mountain alone, and the rescue costs
     * more; `come` brings her to him first, and his grip is already
     * loosening when the fight starts. Only the beat's own fight
     * (`BossEncounter.story.hpByChoice`), and solo only, as `loyalMercyHpScale`.
     */
    latiasHomeHpScale: { stay: 1.2, come: 0.8 },
    /**
     * How long the floor music takes to fade out on the first floor a story
     * descent silences (doc 71 §8, the Chasm's B30F: `descent-silence.ts`).
     * A fade, not a cut: the deep floors lose their song, nobody switches it off.
     */
    descentMusicFadeMs: 2500,
    /**
     * Giratina's turned and inverted arena (doc 70 §14 item 11,
     * `inverted-arena.ts`; the HP shares that turn it are its config row).
     * `quarterTurnMs`: one 90° turn of the view, eased at a steady speed,
     * so the 90° to 180° step and the turn back from 180° on the last hit
     * take one and two of these. `invertMs`: the arena's own colors coming
     * in as the fight opens, and going as it ends. `swayPeriodMs` and
     * `swayDegrees`: one swing of a hanging prop, there and back, and how
     * far it swings each way.
     */
    invertedArena: { quarterTurnMs: 900, invertMs: 500, swayPeriodMs: 5200, swayDegrees: 6 },
    /**
     * Players one party holds, self included (doc 50 §7a.7). THE party cap:
     * `PartySessionService`'s admission count, the dojo's ffa seats, the
     * boss arena's spawn slots, the retired cutscene channel's roster parse
     * and the mission plan's ceiling in `parse.ts` are all sized from this, and
     * `party-cap.spec.ts` fails if any wire ceiling falls below it.
     * Trystero is a full WebRTC mesh, so connections grow quadratically —
     * raise it with that in mind.
     */
    partyMaxPlayers: PARTY_MAX_PLAYERS,
    /** The dungeon's party panel draws a teammate's full card up to this many teammates, small ones past it (`party-fit.ts`). */
    partyFullCardsMax: 4,
    /** The party panel's head gives up room while its list shows fewer teammates than this at once (`party-fit.ts`). */
    partyListMinRows: 3,
    /**
     * The party cap (`partyMaxPlayers`, enforced in `party-session.service.ts`): how long a
     * joiner counts as ARRIVING after opening the room. An arrival honours a
     * full party's `partyFull` and refuses nobody; after this it is settled,
     * refuses arrivals when full, and ignores a `partyFull` — which could
     * only be a teammate trying to kick it. Generous for a slow ICE route:
     * a refusal leaves the moment the member's link to you comes up, and
     * yours to them comes up at the same time.
     */
    partyFullRefusalWindowMs: 30_000,
    /**
     * The most one inbound party message may weigh (audit 2026-11-01 F1): its
     * wire bytes in Trystero (the party room's `maxReceiveBytes`, refused from
     * the declared size before anything is assembled; it also caps all
     * half-received transfers at once), and its JSON length in
     * `PartySessionService.admittedOnly`, which refuses the sender for the
     * rest of the session. The largest honest
     * message is a full-roster spar `seal`, ~733 KB (`MAX_SEAL_ATTESTATION_B64`);
     * a floor `snap` or `floorHist` page is tens to a few hundred KB.
     */
    partyMaxInboundBytes: 1024 * 1024,
    /**
     * The largest story a party member may show the party (doc 90 §9,
     * PS-12): an `spPack`'s canonical JSON, judged from its length before it
     * is parsed (`parseScenePackOffer`). The contract's own ceiling for a
     * pack (`SCENE_PACK_LIMITS.packBytes`, 256 KiB), well inside
     * `partyMaxInboundBytes` even with the JSON escaping a string carried in
     * a message adds. `story-share.spec.ts` holds the two equal.
     */
    scenePackMaxBytes: 256 * 1024,
    /**
     * Per-peer receive budgets on the party room, per channel name: tokens
     * a second (`rate`) and the largest burst after a quiet spell (`burst`),
     * a bucket for each sender and channel (`receive-budget.ts`, the twin of
     * pmd-world's `limits.ts`). `PartySessionService.admittedOnly` drops a
     * message past its bucket with a strike, and
     * `partyReceiveStrikeLimit` strikes inside `partyReceiveStrikeWindowMs`
     * refuse the sender for the rest of the session, as an oversize message
     * does. `party-receive-budget.spec.ts` fails on a row that names no
     * channel.
     *
     * A row is sized off the busiest HONEST sender, with room to spare,
     * because a strike against a teammate costs a frame and twenty of them
     * cost the party a player:
     * - `presence`: the squares and districts push 20 Hz while walking
     *   (`PRESENCE_SEND_MS`), plus the 3s heartbeat and every status edge;
     *   the world relay's own row.
     * - the requests a host ANSWERS with real work (`snapReq` with the whole
     *   floor, `tblSnapReq`, `ckSnapReq`, `missionReq` with a save read,
     *   `whereReq`, `cutReq`) are tight: an honest asker re-asks each 3s
     *   sweep, and a few triggers can land in one tick. A history request is
     *   one page per answer, so a catch-up walks pages at round-trip pace.
     * - `chat`: the sender's 1s throttle, and a burst for the up-to-ten
     *   lines held while alone and flushed when a teammate arrives.
     * - the host's ordered streams (`event`, `tblEvent`, `ckFrame`) and the
     *   intents up to it carry a whole round or tick at once, so their burst
     *   is far above any round; they exist to stop a flood, not to shape.
     * - `rhythm` (the Stadium): the world relay's coordinator row, with room.
     * - a story shown to the party (doc 90 §9): `spPack` is the story
     *   itself, up to 256 KiB, and an honest host sends one a sitting, so
     *   it is the tightest row there is; `spHave` is one answer a guest an
     *   offer; `spPhase` is the host's stream, a message at each scene and
     *   choice and a resend every `partyPhaseResendMs`, modest.
     * - `roomSync` (a furnished room together): a walking pose each
     *   `roomSync.poseGapMs`, and what a hand can open or turn meanwhile.
     * - `default`: every other channel (votes, spar, trade, tables' hello,
     *   answers like `snap` and `homeSnap`), all of them a few a second at
     *   most.
     */
    partyReceiveBudgets: {
        default: { rate: 20, burst: 60 },
        presence: { rate: 30, burst: 40 },
        rttProbe: { rate: 2, burst: 5 },
        rttReply: { rate: 2, burst: 5 },
        chat: { rate: 1, burst: 12 },
        emote: { rate: 2, burst: 4 },
        snapReq: { rate: 1, burst: 5 },
        floorHistReq: { rate: 10, burst: 20 },
        tblSnapReq: { rate: 1, burst: 5 },
        ckSnapReq: { rate: 1, burst: 5 },
        ckHistReq: { rate: 10, burst: 20 },
        missionReq: { rate: 1, burst: 3 },
        whereReq: { rate: 1, burst: 3 },
        cutReq: { rate: 1, burst: 3 },
        intent: { rate: 50, burst: 200 },
        event: { rate: 100, burst: 1000 },
        tblIntent: { rate: 20, burst: 60 },
        tblEvent: { rate: 50, burst: 300 },
        ckIntent: { rate: 40, burst: 120 },
        ckFrame: { rate: 40, burst: 120 },
        rhythm: { rate: 10, burst: 30 },
        spPack: { rate: 0.05, burst: 2 },
        spHave: { rate: 0.5, burst: 4 },
        spPhase: { rate: 4, burst: 20 },
        roomSync: { rate: 15, burst: 60 },
    } satisfies ReceiveBudgetTable,
    partyReceiveStrikeLimit: 20,
    /**
     * Being in one furnished room together (`RoomSyncService`): a pose goes
     * out at most this often, only while it changes and only to whoever is
     * in the same room; and one peer is told the whole room no more often
     * than `answerGapMs`, however often it asks.
     */
    roomSync: { poseGapMs: 125, answerGapMs: 1000 },
    partyReceiveStrikeWindowMs: 60_000,

    /**
     * Party status screen (co-op ping + HP). `partyPingProbeMs` is how often
     * each connected peer gets ONE targeted `rttProbe`; the echo is timed
     * locally as a full round trip — nothing here pretends to know the
     * one-way latency. A measurement older than `partyPingStaleMs` (three
     * missed probes) reads as stale, and a connection that has never answered
     * inside that window reads as "ping unavailable" (an older build without
     * the probe channel). Presence older than `partyPresenceStaleMs` (three
     * missed 3s heartbeats) marks HP as last-known. A peer that left stays on
     * the screen as disconnected for `partyDepartedVisibleMs`, then drops off.
     * `partyPingReplyMinGapMs` caps how often we echo one peer's probes.
     */
    partyPingProbeMs: 5_000,
    partyPingStaleMs: 15_000,
    partyPresenceStaleMs: 10_000,
    partyDepartedVisibleMs: 60_000,
    partyPingReplyMinGapMs: 1_000,
    /**
     * A measured round trip at or above this reads as a POOR link (doc 51
     * §5, ticket 9): the rail chip and the Party Status row say "poor".
     */
    partyPingPoorMs: 300,
    /**
     * The counted paired outcome (doc 49 §7.6.4 (b), `paired-outcomes.ts`):
     * a join attempt's first link is counted in the daily summary once
     * `pairedOutcomeRttSamples` of its game pings have answered (their median
     * is its round-trip bucket), or `pairedOutcomeWaitMs` after it paired,
     * or when the link, the party or the page ends first, with the pings it
     * has (`none` with none). Three pings are fifteen seconds at
     * `partyPingProbeMs`. Not balance.
     */
    pairedOutcomeRttSamples: 3,
    pairedOutcomeWaitMs: 30_000,
    /**
     * How many entries the multiplayer event log keeps (doc 51 §5,
     * `MpEventLogService`). The oldest goes first; a report carries what
     * is left.
     */
    mpEventLogCap: 512,
    /** The last floor desyncs a co-op report names, kept across floor changes (`FloorDesyncRecord`). */
    mpDesyncHistoryCap: 5,
    mpDiagnosticConnectionCap: 64,
    mpDiagnosticTransitionCap: 24,
    mpDiagnosticSocketPollMs: 1000,
    mpDiagnosticStatsTimeoutMs: 2000,
    /** Join attempts an issue report or a diagnostics copy carries (the event log keeps two). */
    mpDiagnosticAttemptExportCap: 4,
    mpConnectivityBreadcrumbCap: 64,
    /**
     * Heartbeat folding in the event log (owner 2026-12-02, ticket 5337's
     * reports dropped 2,297 and 5,622 entries): consecutive `presence`,
     * `rttProbe` and `rttReply` entries of one room, direction and peer
     * become ONE line with a count and a span. A burst ends at a gap longer
     * than `mpLogBurstGapMs` (a missed heartbeat shows as a break) or once
     * it spans `mpLogBurstSpanMs`, so the timeline still shows when they ran.
     */
    mpLogBurstGapMs: 10_000,
    mpLogBurstSpanMs: 60_000,
    /**
     * Party link health (owner 2026-12-02): the numbers the issue report
     * carries beyond the event log, and the one
     * automatic "Party link degraded" report per kind per session
     * (`LinkHealthMonitor`). No traffic of its own: every input is a ping,
     * a send or an event the party already has.
     *  - `rateWindowMs`: messages per second by kind, over this window.
     *  - `pingWindowMs` / `pingMedianMs` / `pingMinSamples`: degraded when a
     *    link's game ping median over the window is above the bound, the
     *    link has been measured for the whole window, and the window holds
     *    at least that many samples (a ping is every `partyPingProbeMs`).
     *  - `bufferedBytes` / `bufferedForMs`: degraded when a data channel's
     *    `bufferedAmount` stays above the bound that long. Trystero waits
     *    on backpressure above its own 64 KiB low-water mark.
     *  - `rejoinCount` / `rejoinWindowMs`: that many rejoins inside the window.
     *  - `hashHintMs`: how long a state-hash mismatch keeps the Co-op hint up.
     *  - `reportSampleRate`: the share of first trips that are sent (0..1);
     *    a trip not sampled is not retried later in the session.
     *  - `rejoinHistoryCap`: rejoin status changes a report keeps.
     */
    partyLinkHealth: {
        rateWindowMs: 30_000,
        pingWindowMs: 30_000,
        pingMedianMs: 300,
        pingMinSamples: 4,
        bufferedBytes: 65_536,
        bufferedForMs: 10_000,
        rejoinCount: 3,
        rejoinWindowMs: 300_000,
        hashHintMs: 60_000,
        reportSampleRate: 1.0,
        rejoinHistoryCap: 16,
    },
    /**
     * A `join` attempt (never a `create`) that still has no peer this long
     * after it began, while at least one relay socket is open, is reported
     * as the `no-peer` failure: a wrong code, or a host that is gone, raises
     * nothing else (Trystero's `onJoinError` needs an SDP exchange first).
     * The join notice changes at the same moment, from "waiting" to what the
     * player can do (`MpEventLogService.joinUnanswered`).
     */
    partyJoinNoPeerMs: 30_000,
    /**
     * A party room, created or joined, with no peer and no event delivered by
     * any signaling relay this long after the attempt began is `no-signaling`
     * (`signaling-delivery.ts`): the player is told the party service cannot
     * be reached. Sized on doc 49: a working relay brings our own
     * announcement back in 0.15 to 3 s of the socket's first try (§6 item 5)
     * and the slowest measured pairing took 3.0 s (§4). This is five times
     * that, and leaves room for the join's own waits before the room opens
     * (1.5 s) and two of Trystero's socket retries (up to 3.3 s, then 6.7 s).
     */
    partyNoSignalingMs: 15_000,
    /**
     * The longest a party offer or answer waits for gathering to end before
     * it is sent with what has been gathered (`boundIceGathering`). The party
     * does not trickle ICE, and without this a network that blocks the TURN
     * port would hold every offer and answer for Trystero's own 15 s.
     */
    partyIceGatherCapMs: 2_000,
    /**
     * Past the cap, a description that holds no srflx or relay candidate yet
     * waits for its first one (without trickling, a description without one
     * cannot connect), but never longer than this from the start, under
     * Trystero's own 15 s (`boundIceGathering`).
     */
    partyIceGatherBackstopMs: 10_000,
    /**
     * Between the cap and this, a description goes only with a COMPLETE set
     * (a srflx, a UDP relay when TURN over UDP is configured, an IPv6 srflx
     * when the device showed IPv6); from here any routable candidate will
     * do, as it did at the cap before (`boundIceGathering`, 2026-12-02: a
     * home pair rode TURN over TCP with a UDP relay a moment behind).
     */
    partyIceGatherExtendedCapMs: 5_000,
    /**
     * A party link that is still RELAYED this long after it connected gets
     * one ICE restart, sent over the link itself, to look for a direct or a
     * UDP route (`peer-link-upkeep.ts`). The working link carries the party
     * throughout; a restart the far side does not answer inside
     * `partyIceRestartTimeoutMs` is rolled back, and one that ends on the
     * same route changes nothing. Never with Firefox at either end, whose
     * links a restart kills. The timeout covers both sides gathering
     * to the backstop, since a restart waits for gathering to end.
     */
    partyIceRestartAfterMs: 20_000,
    partyIceRestartTimeoutMs: 25_000,
    /**
     * A party link whose ICE reads `disconnected` gets an ICE restart at once,
     * over the link, before Trystero's 5 s close (doc 49 §7.2 item 5; the
     * 2026-12-19 read found 27 % of `ice-*` drops never came back). Neither
     * page trickles, so the offer waits on this side's gathering (the 2 s cap,
     * more for an incomplete set) and the answer on the far side's: the answer
     * gets `partyIceDropRestartTimeoutMs` from the offer, and Trystero's close
     * is held off for at most `partyIceDropRestartHoldMs` from the drop, then
     * runs its own 5 s. So a link that is truly gone closes up to 13 s after
     * the drop rather than 5 s, inside the rejoin window either way.
     */
    partyIceDropRestartTimeoutMs: 6_000,
    partyIceDropRestartHoldMs: 8_000,
    /**
     * The party mesh check (`party-mesh.ts`, 3-player report 2026-12-04):
     * every member tells its links which members it is linked to every
     * `partyMeshAnnounceMs` (and at once on a change), and a report older
     * than `partyMeshReportTtlMs` (three missed) no longer counts. A member
     * a teammate reaches and this client does not is a gap, retried every
     * `partyMeshRetryAfterMs` up to `partyMeshRetryLimit` times (an ICE
     * restart, then a fresh pairing), after which it stays shown. The gap
     * between steps outlasts a restart (`partyIceRestartTimeoutMs`).
     */
    partyMeshAnnounceMs: 10_000,
    partyMeshReportTtlMs: 30_000,
    partyMeshRetryAfterMs: 30_000,
    partyMeshRetryLimit: 3,
    /**
     * After a connected peer's link drops, how long the log waits for the
     * same peer id to come back before it reports the drop, tagged recovered
     * or not (and, for the floor host, how long migration took).
     */
    partyLinkRecoverWindowMs: 60_000,
    /**
     * The presence heartbeat: how often we re-broadcast our location and HP
     * to the party. `partyPresenceStaleMs` is three of these missed.
     */
    partyPresenceIntervalMs: 3_000,
    /**
     * Presence is sent on change, the LATEST record at most once per this
     * gap (`PresencePacer`): five a second while walking, nothing between
     * heartbeats while standing still. The scenes push every 50-100 ms, and
     * each push used to be a send into the one ordered, reliable channel an
     * intent waits behind (launch-day reports 2026-12-02: a 44 ms ICE round
     * trip, a 385 ms game ping, and presences landing eight at once).
     */
    partyPresenceMinGapMs: 200,
    /**
     * The same gap for WORLD presence (Zosma's relay, doc 50 §5.2): the
     * relay's tick, `WORLD_TICK_MS` in `@singularity/pmd-contracts`
     * (`balance.config.spec.ts` holds them equal). A WebSocket has no
     * intents queued behind presence, and the relay coalesces onto that
     * tick whatever we send, so pacing slower than it only starves ticks:
     * at 200 ms every other tick carried nothing for a walker, and each
     * stranger's ghost ran out of reports and lurched (owner 2026-12-03,
     * 30+ players). Well inside the relay's presence bucket (30/s).
     */
    worldPresenceMinGapMs: 100,
    /**
     * A peer whose data channel holds more than this unsent is skipped by
     * presence (replaceable state; the next send carries it) instead of
     * queueing more in front of the intents and snapshots that cannot be
     * replaced. Trystero's own backpressure starts at 64 KiB.
     */
    partyPresenceBacklogBytes: 8 * 1024,
    /** Co-op voting deadline from the first arrival; solo choices have no deadline. */
    partyVoteTimeoutMs: 20_000,
    /** Ballot retries and host/deadline polling, until the host result arrives. */
    partyVoteRetryMs: 250,
    /**
     * How long past the deadline a guest waits for the floor host's verdict
     * before it settles the vote itself from the ballots it holds (player
     * reports 2026-12-06/07: a host that never opened the vote, never got
     * the scene or counted only itself left its guests on the question
     * until they reloaded). Every live peer re-broadcasts its ballot until
     * a verdict, so the stand-in tallies the same ballots the host would.
     * A host that did open the vote answers well inside this, because a
     * guest's ballot retry asks it again for a lost verdict.
     */
    partyVoteHostGraceMs: 5_000,
    /**
     * The host resends its verdict to each voter that has not acked it, this
     * often (Discord #bugs 2026-12-06/07: one lost result left a guest alone
     * on "waiting for the others"). Slower than the ballot retry: a guest
     * whose own ballots get through is answered by those first.
     */
    partyVoteVerdictResendMs: 1_000,
    /**
     * …for at most this long after deciding (a build that never acks, or a
     * voter that went quiet). The ballot of a peer still asking is answered
     * by any peer holding the verdict, with no bound.
     */
    partyVoteVerdictResendForMs: 25_000,
    /**
     * TURN credentials for the party room (doc 52 §2.4,
     * `TurnCredentialsService`). A join waits at most
     * `turnCredentialsTimeoutMs` for them and then opens STUN-only, exactly
     * as before TURN existed; the request itself runs on for up to
     * `turnCredentialsFetchTimeoutMs`, and an answer that lands late is
     * applied to the room it missed. A set is re-fetched at
     * `turnCredentialsRefreshFraction` of its TTL, and a refresh that fails
     * tries again every `turnCredentialsRetryMs` while the old set is still
     * valid. api-time throttles the mint at 10 a minute per user.
     */
    turnCredentialsTimeoutMs: 1_500,
    /**
     * A party join waits at most this for `ServerClock`'s first answer when
     * it has none yet (`clockSettled`, doc 52 §8), alongside the TURN wait
     * above: Trystero's signaling runs on that clock, and a room opened
     * before it is corrected keeps the device's `since`. Offline, the room
     * opens on the device's clock after it, as it always did.
     */
    partyClockSyncWaitMs: 1_500,
    /**
     * The app's start waits at most this for the page's own peer id
     * (`PartySelfService`): one key pair, a few milliseconds and no network,
     * so this is only reached by a browser whose WebCrypto never answers.
     */
    partySelfIdWaitMs: 2_000,
    /**
     * A page of Trystero 0.26 counts as still trying our party for this long
     * after it was last heard (`OlderPageWatch`). It announces every 60 s, so
     * this rides out one lost announcement and then lets the notice go.
     */
    partyOlderPageStaleMs: 130_000,
    turnCredentialsFetchTimeoutMs: 8_000,
    turnCredentialsRefreshFraction: 0.75,
    turnCredentialsRetryMs: 60_000,
    /**
     * A watched party room holding NO usable set (its join's fetch timed out
     * or failed, or the old set expired while every refresh failed) asks
     * again after each of these in turn, then every `turnCredentialsRetryMs`
     * for as long as it stays open: TURN is the fallback a pair with no
     * direct route needs, so a room is never left STUN-only for its whole
     * life over one slow answer (Sentry PMD-ONLINE-1S, 2026-12-07). Signed
     * out, `turn_unconfigured` or refused over the account's standing (the
     * online-play notice, a ban), nothing is retried: another answer would be
     * the same one.
     */
    turnCredentialsMissingRetryMs: [5_000, 15_000, 30_000] as readonly number[],
    /**
     * The online-play gate (`OnlineConsentService`): `GET /pmd/online/standing`
     * and `POST /pmd/online/consent` each give up after
     * `onlineStandingTimeoutMs`. A standing that allowed online play is
     * trusted for `onlineStandingFreshMs` before the next online mode asks
     * again; a ban or a missing consent is never kept, so it is read afresh
     * every time.
     */
    onlineStandingTimeoutMs: 8_000,
    onlineStandingFreshMs: 10 * 60_000,
    /**
     * A party room open without the notice accepted, or under a ban
     * (`OpenRoomConsentService`), looks this often for a quiet moment, and
     * shows the notice or the ban at the second one in a row, so it never lands between two of the square's own dialogs.
     */
    openRoomConsentCheckMs: 2_000,
    /**
     * Settings → Account → Display name (`PlayerAliasService.setName`):
     * `PUT /pmd/players/me/name` gives up after this long, renewal included.
     */
    playerNameTimeoutMs: 10_000,
    /**
     * How long the wardrobe waits, as it opens, for the player card that owns
     * the Trial Laurel (`WardrobeOwnershipService.load`). A slow server never
     * holds the wardrobe shut: past this it goes by the last known card.
     */
    wardrobeCardWaitMs: 1_500,
    /**
     * Salted layout seeds (`LayoutSeedService`, doc 87 §9.2.3): how long an
     * expedition start waits for `GET /pmd/seeds/layout`. The Set Out gate
     * asks as it opens, so a run start usually finds the answer there and
     * this only binds when the network is down. A fresh run that gets no
     * answer by then plays its public seed offline; a salted code is refused.
     * A timeout is reported to `ConnectionHealthService.record`.
     */
    layoutSeedTimeoutMs: 3_000,
    /**
     * Recorded seeded attempts (`SeededAttemptsService`, doc 87 §5.2, SR-5).
     * `Open`: how long entering the Daily Descent or the Weekly Trial waits
     * for `POST /pmd/seeded/attempts` (or a guest for `GET /pmd/seeded/today`)
     * before the attempt plays as phase 1, on the public seed and never
     * recorded. The player is waiting on it, so it is short.
     * `Report`: a checkpoint, an end, or a friends board read. A checkpoint
     * nobody waits on, and an end the result screen waits on once; one that
     * gets no answer is sent again later.
     * A timeout is reported to `ConnectionHealthService.record`.
     * `Save`: how long a Daily Descent's open waits for the save to be pushed
     * first (doc 87 §5.3.1, SR-8). Past it the attempt opens without naming a
     * save: it records, but never goes on the public daily board.
     */
    seededSaveTimeoutMs: 6_000,
    seededOpenTimeoutMs: 4_000,
    seededReportTimeoutMs: 8_000,
    /**
     * The café's Weekly Shift (`CafeWeeklyService`, doc 45 §20.4): how long
     * sending a best, or reading the friends board, waits for api-time. No
     * results dialog waits on a send, and one with no answer goes again
     * later. A timeout is reported to `ConnectionHealthService.record`.
     */
    cafeWeeklyTimeoutMs: 8_000,
    /**
     * How long a recorded seeded attempt's input log (doc 87 §5.3, SR-6) is
     * kept on the device without its end being answered, in ms. A log is
     * dropped as soon as the server answers its end; this is for an attempt
     * abandoned mid-run, whose end never goes. Eight days outlast the
     * weekly's week, after which the server refuses the attempt anyway.
     */
    seededInputLogKeepMs: 8 * 24 * 60 * 60 * 1000,
    /**
     * Zosma reconnects (`WorldRoom`, doc 50 §12). After `bye{restart}` or a
     * socket that drops, attempt `n` (from 0) waits a uniform draw from
     * `worldReconnectBaseMs` to `min(worldReconnectMaxMs, base × 2^(n+1))`,
     * so a restarted pod's 50 players do not all knock on the same
     * millisecond: 1–2 s, then 1–4 s, then 1–5 s. `worldReconnectMaxTries`
     * attempts that never reach `welcome` and the room reports `closed`
     * ("Lost connection to Zosma").
     */
    worldReconnectBaseMs: 1_000,
    worldReconnectMaxMs: 5_000,
    worldReconnectMaxTries: 5,
    /**
     * Zosma when it reads "unavailable" (owner 2026-12-02, after a player saw
     * it for a while and nothing said why). `GET /worlds` that has not
     * answered in `directoryTimeoutMs` is one failed attempt, and a failed
     * attempt is tried once more after `directoryRetryMs` before the row
     * gives up. The last good directory is still shown, marked stale, for
     * `directoryStaleMs` after it loaded, so one slow answer is not
     * "unavailable". While the row is unavailable for a reason that can pass
     * (the directory, or a socket the room gave up on) it checks again by
     * itself: after `recheckMinMs`, doubling to `recheckMaxMs`.
     * `transitionCap` is how many world state changes the issue report
     * carries (`WorldAvailabilityService`, `PartySessionService`).
     *
     * A relay that is restarting (a socket closed with 1012, Service
     * Restart, or a `bye{restart}`: owner 2026-12-02) reads "Zosma is
     * restarting…", not "unavailable": `WorldRoom` tries again every
     * `restartRetryMs`, plus up to `restartJitterMs` so a pod's players do
     * not all knock on the same millisecond, for `restartWindowMs` after
     * the restart began, and only then gives up (`relay-restart`).
     *
     * The window's FIRST attempt (#5546) waits only `restartFirstRetryMs`
     * plus up to `restartFirstJitterMs`, 0.25–1 s: during a rollout the
     * standby relay already holds the lease and serves (doc 50 §3.3), so
     * the 2 s wait alone would put players back later than the ~2 s target.
     * Against a relay that is really down that attempt simply fails and the
     * 2 s cadence takes over.
     *
     * The relay's sums for that first knock (pmd-world README, "The edge in
     * front"): a full pod, 200 seats (50 × 4 worlds), spread uniformly over
     * the 750 ms jitter is 200 / 0.75 ≈ 270 hellos a second. Each socket is
     * pre-hello for one round trip (~50–150 ms) before its `welcome`, so
     * about 270 × 0.15 ≈ 40 are pre-hello at once, against the relay's
     * `preHelloCeiling` of 250 (200 seats + 50), and the whole house at once
     * would still fit. One address still holds at most
     * `PRE_HELLO_PER_CLIENT` (5) of them, as before; a sixth tab there gets
     * a 429 and falls back to the 2 s cadence. If the seat count, those caps
     * or this jitter change, redo the sums.
     */
    worldAvailability: {
        directoryTimeoutMs: 4_000,
        directoryRetryMs: 1_000,
        directoryStaleMs: 60_000,
        recheckMinMs: 15_000,
        recheckMaxMs: 60_000,
        transitionCap: 5,
        restartFirstRetryMs: 250,
        restartFirstJitterMs: 750,
        restartRetryMs: 2_000,
        restartJitterMs: 500,
        restartWindowMs: 120_000,
        /**
         * The idle drops (`bye{idle}`: the relay's pings went unanswered,
         * most often a tab the browser froze in the background) one session
         * keeps as breadcrumbs before the next one is reported as
         * `socket-lost` (Sentry PMD-ONLINE-52/5Q, 2026-12-14). One or two
         * are a laptop lid or a phone in a pocket, and the next Join
         * reconnects; a third in one session is a keepalive that fails on a
         * tab in use, which is worth an event. A reconnect that fails after
         * an idle drop is reported whatever this says.
         */
        idleDropsBeforeReport: 3,
        /**
         * While the Zosma row is up (Play Together, the world roster), it
         * asks `GET /worlds` again this often, so a world that opens or
         * fills while the dialog is open shows up in its lobby (owner
         * 2026-12-06: Zosma filled and some players saw Chertan appear while
         * others did not). One public, uncached GET per open dialog.
         */
        lobbyRefreshMs: 15_000,
        /**
         * Worlds on one page of the Zosma row's list. Six is every default
         * world (`WORLD_NAMES_DEFAULT`), so the list pages only on a relay
         * configured with more. A number, not "auto": the row sits in a
         * dialog that scrolls, so there is no bounded box to measure.
         */
        listPageSize: 6,
    },
    /**
     * How long the relay's `resume` token is good for (doc 50 §8: the server
     * signs it for 10 min). A socket that died while its player was away in a
     * dungeon reconnects on the return to town (§7a.5), usually long after;
     * past this the reconnect asks api-time for a fresh ticket instead of
     * spending a round trip on a `refuse{auth}`.
     */
    worldResumeTtlMs: 10 * 60 * 1000,
    /**
     * A rejoin whose party answered "in a dungeon" puts the world side away
     * at once (doc 50 §7a.6), before the follow has started the run. That pin
     * lasts until presence reaches the dungeon, or this long if it never does
     * (the player chose "Stay behind" on a parked-run prompt).
     */
    worldAwayPinMs: 20_000,
    /**
     * How long an inviter waits for `pInviteRe` (doc 50 §7a.2) before the
     * roster row reads "no answer". A late answer still lands: it replaces
     * the "no answer", because the invitee did choose.
     */
    partyInviteTimeoutMs: 30_000,
    /**
     * How long the party's world (`PartySessionService.partyWorld()`) must
     * stay the same before the town asks "Your party is in Chertan" (doc 50
     * §7a.2, `PartyWorldOfferService`). Two presence beats
     * (`partyPresenceIntervalMs`): a party just joined hears its mates one
     * presence at a time, and a count taken after the first can name a world
     * the next one outvotes.
     */
    partyWorldOfferSettleMs: 6_000,
    /**
     * The floor host's desync fingerprint cadence (doc 10 §4): every this
     * many ms the host broadcasts `stateHash` and a follower that disagrees
     * pulls a snapshot.
     */
    floorHashIntervalMs: 5_000,
    /**
     * How long our intent outbox must stay non-empty before the party
     * sidebar shows its "Syncing…" chip (doc 39 §2.12, Q1): one full resend
     * interval (`INTENT_RESEND_INTERVAL_MS`), so an ordinary round trip
     * never flickers it.
     */
    syncChipHoldMs: 2_000,
    /**
     * The longest a closed co-op turn gate sleeps before the turn loop looks
     * again on its own (doc 51 §1). The gate WAKES the loop the moment it
     * opens (`FloorSyncService.whenMyTurn`), so this is a safety net for a
     * wake nobody sent, never the cadence: it used to be a 250ms poll, which
     * rounded every non-host's post-move wait up to the next quarter second.
     */
    turnGateWakeBoundMs: 1_000,
    /**
     * A co-op guest with this many of the host's world rounds still queued
     * replays them without waiting for animations (doc 51 §3.2). Ordinary
     * play queues one, two at most: the host cannot finish a round before
     * its own animations have played.
     */
    coopReplayFarBehindRounds: 3,
    /**
     * Unstuck's cooldown (co-op ticket 2026-10-06): the tab menu's "my
     * controls stopped answering" button. Long enough that it cannot be
     * pressed in a loop (each use is an event-log entry, and its last step
     * can ask the host for the whole floor), short enough that a player who
     * is still stuck after one try is not left staring at a timer.
     */
    unstuckCooldownMs: 10_000,
    /**
     * How long each Unstuck step lets the turn loop run before it looks for
     * an open prompt again: a released gate wakes the loop in a microtask,
     * a resumed prompt can sit behind one animation frame (`yieldFrame`).
     */
    unstuckSettleMs: 50,
    /**
     * How far behind real time a teammate's queued swings may run on an
     * observer's screen (doc 51 §2, `AttackTimeline`). Strikes play back to
     * back like the attacker's; a burst that would start one later than
     * this (a tab that slept through a multi-hit) starts it at this bound,
     * over the tail of the swing before it. About two swings — the longest
     * attack animation is ~1s.
     */
    peerStrikeMaxLagMs: 2_000,
    /**
     * How long a non-host attacker waits for the floor host's answer to its
     * `strike` (doc 55 §4.4) before the swing ends with no number, the log
     * says the move did not go through, and its turn gate opens. Past one
     * outbox resend (`INTENT_RESEND_INTERVAL_MS`, 2s) and the answer to it:
     * a strike the first resend recovered still lands.
     */
    strikeOutcomeTimeoutMs: 5_000,
    /**
     * A teammate's ghost walks their ordered steps one tile at a time at the
     * walk pace (doc 55 §4.9, `GhostStepQueue`). More than this many steps
     * unfinished and the step in flight speeds up — doubling per extra
     * step, capped at `dungeonRunSpeedMultiplier` — so a burst catches up
     * tile by tile instead of cutting the corner.
     */
    ghostStepCatchUp: 2,
    /**
     * More steps than this behind and the ghost jumps to the newest one
     * rather than sprinting: no walk closes that gap honestly. A step that
     * is not adjacent to the last one queued (a gap, a warp) snaps too.
     */
    ghostStepSnapTiles: 4,
    /**
     * Presence is the back-stop: when its tile and the step queue's tail
     * disagree this long with no new step arriving, the stream missed a
     * reposition that is not a step (a warp, a knock-back) and the ghost
     * snaps to presence. Ten presence samples — long enough that the
     * host-relayed stream trailing the direct presence broadcast never
     * trips it, short enough that a warped teammate is right within a second.
     */
    ghostStepDriftMs: 1_000,
    /**
     * One 60 fps frame: the game time a town ghost layer (`PeerGhostLayer`:
     * the districts, the plot, the Stadium) steps its clock by when a caller
     * gives it none.
     */
    townGhostFrameMs: 1000 / 60,
    /**
     * How much further (world px) than a sprint could have covered since the
     * last report a peer's new one may be before the ghost is warped (a scene
     * change, a visit swap): it snaps instead of sliding (`GhostTrack`). On
     * its own, 160 px was a 0.7 s gap in a sprinter's reports (#7826).
     */
    townGhostWarpPx: 160,
    /**
     * How often a town ghost's floating label is re-derived when no new
     * report has come in, for what the label shows that is not in the
     * record: the peer joining our party, our own party tag, a language
     * switch. Every report re-derives it at once.
     */
    townGhostLabelRefreshMs: 500,
    /**
     * How far past the camera's view (world px, each side) a square ghost
     * still counts as in view and is drawn and animated (`ghost-view.ts`,
     * #5460 step 2). About a long floating label's width: the label hangs
     * centered over the feet, which are the point tested, so a body whose
     * feet are just off screen can still have half its name on it.
     */
    townGhostCullMarginPx: 80,
    /**
     * The band (world px) past `townGhostCullMarginPx` that a ghost already
     * in view must also cross before it is culled. A ghost standing or
     * pacing on the edge stays drawn rather than flickering in and out.
     */
    townGhostCullHysteresisPx: 24,
    /**
     * How far in the past a peer's ghost is drawn (`GhostTrack`,
     * `features/town/lib/ghost-motion`): the square's and every district's,
     * the plot's and the Stadium's. Entity interpolation needs the next
     * report in hand before the body gets there, so the delay follows the
     * reports actually arriving: `multiple` times the running median of the
     * last `window` gaps between reports of a WALKING peer (a gap over
     * `maxGapMs` is a pause, not the link's rhythm), never under `floorMs`
     * nor over `ceilMs`. Until `minSamples` gaps are in, `initialMs`.
     *
     * Over Zosma's relay a walker reports every 100 ms tick (delay 200);
     * over a party's P2P link every 200 ms (`partyPresenceMinGapMs`, delay
     * 400). The fixed 120 it replaces was tuned for a 50 ms send and ran
     * dry at both (owner 2026-12-03).
     *
     * A change of delay is eased, never jumped (a jump moves every ghost at
     * once): it moves at most `slewUp` (or `slewDown`) ms per ms, so a ghost
     * plays at 75% to 110% speed for a moment while it settles.
     *
     * Reports that land bunched (one held up, the next right behind it) are
     * spread out: between two of them a ghost is never drawn faster than
     * `catchUpPace` times a sprint, before that easing. Above 1, or a
     * sprinter held up once would stay behind until they stopped.
     */
    ghostInterp: {
        floorMs: 120,
        ceilMs: 600,
        initialMs: 250,
        multiple: 2,
        window: 15,
        minSamples: 3,
        maxGapMs: 1_000,
        slewUp: 0.25,
        slewDown: 0.1,
        catchUpPace: 1.75,
        /** Reports kept per ghost; at 10 Hz two seconds, far past any delay. */
        maxSnaps: 20,
    },
    /**
     * A non-host that could not build an enemy body the shared roster names
     * (a sprite load failed) asks again after this long, rather than on the
     * next 100ms reconcile tick (doc 51 §3 D).
     */
    enemyBodyRetryMs: 2_000,

    /**
     * How a defeat's EXP is shared across the humans who fought it (owner
     * report 2026-09-21 — before this, only the client that landed the
     * final blow was paid at all).
     *
     * Who is paid is NOT a knob: every peer who was in combat range of that
     * enemy while it lived (`FloorSimState.enemyParticipants`), every peer
     * who supported its fight from any range (lowered its stats or
     * afflicted it, or healed, cured or buffed a teammate standing in range
     * of it: `ReplicatedHit.support`, owner 2026-12-06), and nobody else.
     * This is only the AMOUNT each of them gets:
     *
     * - 'full'  — PMD canon, and the default: every participant's team is
     *   paid the whole award, exactly as if they had landed the kill
     *   themselves. Two people clearing a floor together level like two
     *   people clearing it alone, which is what makes co-op worth doing.
     * - 'split' — the award is divided by the number of participating
     *   humans, so a fight is worth the same EXP no matter how many teams
     *   were in it. Note it is applied on each client from ITS OWN view of
     *   the roster at award time; the killer divides by what its local
     *   ledger knew when it swung, which can be one name short of the
     *   host's frozen list for a teammate who stepped into range that same
     *   tick. Nobody is under-paid by more than that one share.
     *
     * Allies (the AI teammates on one client) are paid as the leader is:
     * EoS gives every team member the whole award (doc 01 "EXP").
     */
    multiplayerXpShare: 'full' as 'full' | 'split',

    /**
     * What a defeat pays (owner 2026-12-26; `mainSeriesExp`, xp-engine.ts):
     *
     * `max(1, round(scale * base * foe / 7 * ((2 * foe + 10) / (foe + own + 10)) ^ levelExponent))`
     *
     * with `base` the species' base EXP, `foe` its level and `own` the level
     * of the team member paid. It is the main games' formula from generation
     * 5 on (generation 6 left the level term out, generation 7 brought it
     * back), so a member under the foe's level earns more and one over it
     * less.
     *
     * - `levelExponent`: the main games' own exponent, 2.5.
     * - `scale`: fitted to this game, not taken from another. A dungeon has
     *   more fights than a route, and base EXP here is Explorers of Sky's.
     *   At 0.13 a team that wins three fights a floor arrives at dungeons
     *   20, 40, 60, 80 and 104 at level 22, 40, 58, 77 and 100, against a
     *   recommended 21, 40, 59, 78 and 100 (`progression.spec.ts`).
     *
     * Every run pays it but the three with an award of their own: the
     * opening (`openingExpPace`), the tutorial (`eosExpLadderScale`) and the
     * Pit (`pitExp`). `DungeonRunService.expLadderScale` says which.
     */
    expFormula: {
        scale: 0.13,
        levelExponent: 2.5,
    },
    /**
     * The tutorial's share of Explorers of Sky's EXP award (`xpYield`'s
     * `eosShare`), beside its authored foe level (`tutorialExperienceLevel`):
     * its two knockouts take a starter from level 5 to 6. It was every run's
     * share from 2026-12-06, and the last dungeons', the raid's, a seeded
     * run's and a story descent's until 2026-12-26, when `expFormula` took
     * their place.
     */
    eosExpLadderScale: 0.4,
    /**
     * The Pit of 104 Trials' EXP (Discord 2026-12-11, megaw4tt: level 13
     * against a level-47 boss on floor 50, "the xp gain rate in the dungeon
     * should be at least doubled"; owner 2026-12-19: raise the Pit's EXP,
     * leave `pitEnemyLevel`'s ramp). Its foes climb 0.8 levels a floor,
     * against 0.08 for the main quest's ladder, and an entrant starts at
     * level 5, so at the 0.4 share it paid then a team that fought four foes a
     * floor stood at level 14 on floor 49, among level-41 foes. Doubling
     * alone only reached level 17 there: a kill's EoS award grows with the
     * foe's level linearly, the curve cubically, so no flat share keeps up.
     * Two parts, applied only in the Pit (`DungeonRunService.expLadderScale`
     * and `expCatchUp`):
     *
     * - `scale`: EoS's whole award, as the opening pays
     *   (`openingExpPace`), 2.5 times `eosExpLadderScale`.
     * - `catchUp`: a receiver below the foe's level is paid more, doubling
     *   for every `levelsPerDoubling` levels it trails, up to
     *   `maxMultiplier` (`experienceCatchUp`, xp-engine.ts). At the foe's
     *   level or above it is paid `scale` alone, so the early floors, where
     *   an entrant outpaces the ramp, are not sped up past it.
     *
     * At four kills a floor that holds the entrant about six levels under
     * the floor's foes from floor 30 on (level 35 among level-41 foes on
     * floor 49, 96 among 100 on floor 124), and two kills a floor or six
     * moves it by a level or two either side (`pit-exp.spec.ts`). Nothing
     * the Pit pays persists (its party are copies), so the save's EXP
     * bounds do not read it.
     */
    pitExp: {
        scale: 1,
        catchUp: { levelsPerDoubling: 2, maxMultiplier: 64 },
    },
    /**
     * The Pit's rest floors (doc 97 §1 and §2; `isPitRestFloor`): a numbered
     * floor with one small safe room, no enemies, items, weather or wind.
     *
     * - `enabled`: off, every Pit floor is built as if there were none.
     * - `minGapFloors` / `maxGapFloors`: the first rest floor is this many
     *   floors down and each later one this many below the one before it, the
     *   run's seed picking which (owner 2026-12-22: "every 20 to 25 floors, a
     *   little unpredictable"). Two equal numbers make a fixed interval. A
     *   trial floor is never picked.
     * - `foesAfterRest`: how many times over the next fighting floor is
     *   stocked with wild Pokémon (`pitFoeScale`): the ones the rest floor
     *   would have held wait below it.
     * - `relearnCost`: the keeper's price a move, the town's `relearnCost`
     *   (`pit-config.spec.ts` holds the two equal).
     * - `movesPerRun`: how many moves he sells one player in a run, whichever
     *   of their Pokémon learn them.
     * - `maxMovePower`: the strongest attack he sells, every strike of a use
     *   added up (`tutorMovePower`); a status move is always for sale.
     * - `roomWidth` / `roomHeight`: the room's footprint, walls included.
     * - `restockEveryFloors`: the first rest floor after each multiple of this
     *   lets a player take items out of their own storage, once (doc 104 §6,
     *   `isPitRestockFloor`). Only while `bagLimits` is on.
     *
     * The Pit is meant to be hard (owner 2026-12-22). `pnpm sim:pit` plays the
     * same teams and seeds with and without these floors: run it again before
     * changing a number here. The two limits on the keeper come from it (doc 97
     * §6): without them a player who never picks a move got 4 to 10 floors
     * deeper with him, and at power 60 still 2 to 3.
     */
    pitRest: {
        enabled: true,
        minGapFloors: 20,
        maxGapFloors: 25,
        foesAfterRest: 2,
        relearnCost: 500,
        movesPerRun: 1,
        maxMovePower: 50,
        roomWidth: 11,
        roomHeight: 7,
        restockEveryFloors: 100,
    },
    /**
     * The Pit's mini bosses (doc 103 §2 and §3; `isPitMiniBossFloor`): a
     * small arena of its own (`buildPitMiniArena`), in the look of the
     * dungeon the Pit is wearing there, with the mini boss before the stairs,
     * which stay shut until it falls.
     *
     * - `enabled`: the switch, on since 2026-12-27. Only a run in the order of
     *   the day (`pitOrder`) has them (`DungeonRunService.miniBosses`): one
     *   parked before the switch, and a party with a game that has none, keep
     *   the main quest's order and its floors as they were. Off, no run does,
     *   and the rest floors (`pitRest`) stand where they stood without them.
     *   Turning it, or changing which floors have one, who it is or how strong,
     *   raises `PIT_ORDER_VERSION` (`protocol.ts`), or a mixed party's floors
     *   differ.
     * - `intervalFloors`: every floor that is a multiple of this, except the
     *   trials (`isPitBossFloor`) and with no deepest one.
     * - `levelBonus`: its levels over the floor's wild Pokémon
     *   (`pitMiniBossLevel`), never past `MAX_LEVEL`.
     * - `hpMultiplier` / `hpPerExtraMember`: its HP against one player alone,
     *   and what each partner or teammate more adds (`pitMiniBossHpScale`):
     *   half of a trial's `bossHpMultiplier` and a third of its
     *   `bossHpPerExtraMember`.
     * - `strongest`: it is one of this many of the floor's strongest wild
     *   Pokémon (`pitMiniBossSpecies`).
     * - `items`: how many times each player on the floor draws from its item
     *   pool (`pitMiniBossItems`), in place of what an ordinary floor has
     *   lying on it.
     * - `poke`: the Poké each of them gets with it, into what the run carries.
     *
     * `PIT_SIM_MINI=1 pnpm sim:pit` plays the same teams and seeds with and
     * without them (doc 103 §3): run it again before changing a number here.
     */
    pitMiniBoss: {
        enabled: true as boolean,
        intervalFloors: 10,
        levelBonus: 3,
        hpMultiplier: 1.5,
        hpPerExtraMember: 0.5,
        strongest: 3,
        items: 1,
        poke: 500,
    },
    /**
     * Shortcuts on long rescues (doc 105): at the stairs of a few floors, a
     * team of a high enough rank, or with enough clears of that dungeon, may
     * skip 10 to 20 floors.
     *
     * - `enabled`: the switch, on since 2026-12-26. Off, no run may have one
     *   (`runMayHaveShortcuts`).
     * - `clearsToOpen`: clears of a dungeon that open its shortcuts below the
     *   first rank that finds them, at that rank's odds (owner, 2026-12-31).
     * - `clearsPerTier`: every this many more clears count as one rank, which
     *   is 5 points a roll, up to the last rank's 50% (`shortcutRankTier`).
     *
     * The rule's own numbers are `RESCUE_SHORTCUTS` in pmd-contracts: the
     * server allows for the same ones.
     */
    rescueShortcuts: {
        enabled: true as boolean,
        clearsToOpen: 10,
        clearsPerTier: 5,
    },
    /**
     * The items that give a legendary its other forme, from its own boss (doc
     * 109 §3, `forme-item-drop.ts`; the odds are the owner's, 2026-12-29).
     *
     * - `dropsEnabled`: the switch, on since 2026-12-29 (the owner). While it
     *   is off no boss drops one, nobody can get one, and the wiki says
     *   nothing of them. api-time has to know the items (pmd-contracts'
     *   lists) before a game with it on is released, or it flags every save
     *   that holds one.
     * - `dropChance`: for each win after the dungeon's first clear.
     * - `certainByWin`: the win without a drop before it that drops for certain.
     */
    formeItems: {
        dropsEnabled: true as boolean,
        dropChance: 0.1,
        certainByWin: 10,
    },
    /**
     * Complete Zygarde (doc 114): Power Construct for every Zygarde.
     *
     * - `enabled`: the switch. Off, no Zygarde has the ability and the wiki
     *   says nothing of it. The owner turns it on once the Pit's numbers are
     *   in the doc (§8).
     * - `seededGenerator`: the floor generator a Daily Descent or a Weekly
     *   Trial has it from (`powerConstructPlays`): the first one after the
     *   generator it was turned on under.
     */
    zygardeComplete: {
        enabled: false as boolean,
        seededGenerator: 24,
    },
    /**
     * Ogerpon's three masks, from her own boss in Uproar Forest (doc 109 §11).
     * The odds and the certain win are `formeItems`' own (the owner's rule).
     *
     * - `dropsEnabled`: a switch of their own, off until the owner turns it
     *   on. It needs the server that knows the three items (pmd-contracts'
     *   lists, and the town relay's `tf`) and their icons. Off, her boss drops
     *   none and no public page names them.
     */
    ogerponMasks: {
        dropsEnabled: false as boolean,
    },
    /**
     * Mega Zygarde (doc 114 §3.4): the Zygardite from Zygarde's own boss. Its
     * odds and the certain win are `formeItems`' own.
     *
     * - `dropsEnabled`: a switch of its own, off until the owner turns it on.
     *   `zygardeComplete` has to be on first, and the server has to know the
     *   item (pmd-contracts' lists). Off, the boss drops none and no public
     *   page names it.
     */
    zygardeMega: {
        dropsEnabled: false as boolean,
    },
    /**
     * The fusion tools: the DNA Splicers, the N-Solarizer and the N-Lunarizer
     * (doc 113 §3), each from one boss (`FUSIONS`). Their odds and the
     * certain win are `formeItems`' own.
     *
     * - `dropsEnabled`: a switch of its own, off until the owner has seen the
     *   Pit's numbers (§7). Off, no boss drops a tool and no public page names
     *   one. Separating never asks it. The server has to know the items
     *   (pmd-contracts' lists) before a game with it on is released.
     */
    fusions: {
        dropsEnabled: false as boolean,
    },
    /**
     * The Mirror Ribbon, which changes a Pokémon's gender (doc 111).
     *
     * - `dropsEnabled`: the switch, on since 2026-12-29. Off,
     *   no evolution stall sells one, no deposit box holds one, and the wiki
     *   says nothing of it. Two things come first: a released api-time that
     *   has `POST /pmd/registry/{id}/gender` and knows the item
     *   (pmd-contracts' lists), or it flags every save that holds one. A
     *   stall's wares are part of a seeded floor, so turning it on also bumps
     *   `GENERATOR_VERSION`.
     */
    genderItem: {
        dropsEnabled: true as boolean,
    },
    /**
     * The last IQ skills at 900 IQ (doc 112, the owner's yes of 2027-01-01):
     * Giant Toppler, Sly Dodger, Big-Hit Softener, Berry Booster and Nimble
     * Stepper.
     *
     * - `enabled`: the one switch for all five, read through
     *   `lastIqSkillsOn`. Off, no Pokémon learns one, no list and no wiki page
     *   names one, and none does anything. IQ and a saved choice to keep one
     *   switched off stay as they are. In a party a skill works when both its
     *   owner's game and the floor host's have it on. IQ counts in the Daily
     *   Descent, so turn it on or off between two game days.
     * - `giantTopplerScalar`: its damage to a foe of a stronger species.
     * - `slyDodgerHitScalar`: a stronger species' chance to hit it.
     * - `bigHitMaxHpFraction`: the most of its maximum HP one hit takes.
     * - `berryBoosterStages`: what the floor's first berry adds to each stat.
     * - `nimbleStepperTiles`: how near a stronger species gives the extra step.
     *   Never more than `DANGER_RANGE_TILES`: a party charges a step to the
     *   round only inside that range, and the extra one has to be charged.
     */
    lastIqSkills: {
        enabled: false as boolean,
        giantTopplerScalar: 1.2,
        slyDodgerHitScalar: 0.75,
        bigHitMaxHpFraction: 0.5,
        berryBoosterStages: 1,
        nimbleStepperTiles: 5,
    },
    /**
     * The Pit's dungeons in another order every day (doc 106).
     *
     * - `enabled`: the switch, on since 2026-12-27. It says which order a NEW
     *   run is on (`HubWorldScene.newPitOrder`): off, the main quest's, whose
     *   floors hold the Pokémon they always did, as strong as they always
     *   were, and no mini bosses (`pitMiniBoss`). A run under way keeps its
     *   own.
     * - `floorStrength`: what an average wild Pokémon of a floor has in base
     *   stats (`wild`) and is worth in base EXP (`exp`), straight lines
     *   between the rows (`pitFloorStrength`). It follows the main quest's
     *   order with its bumps smoothed out, so a dungeon's Pokémon are brought
     *   to it wherever the dungeon stands (`pitWildStrength`). A trial's
     *   guardian has a measured number of its own
     *   (`pit-guardian-strength.config.ts`). A change to either table raises
     *   `PIT_ORDER_VERSION` (`protocol.ts`), or a mixed party's floors differ.
     *
     * `pitExp` still sets what a kill pays. `exp` only says how much of a
     * kill's worth is the floor's: without it, strong dungeons that come early
     * would level a team faster (doc 106 §3.1). `pnpm sim:pit-order` plays
     * the same teams in both orders: run it before changing a row.
     */
    pitOrder: {
        enabled: true as boolean,
        floorStrength: [
            { floor: 1, wild: 295, exp: 42 },
            { floor: 15, wild: 316, exp: 45 },
            { floor: 40, wild: 318, exp: 50 },
            { floor: 50, wild: 322, exp: 54 },
            { floor: 75, wild: 322, exp: 58 },
            { floor: 100, wild: 342, exp: 65 },
            { floor: 130, wild: 400, exp: 74 },
            { floor: 175, wild: 440, exp: 82 },
            { floor: 300, wild: 460, exp: 86 },
            { floor: 520, wild: 490, exp: 93 },
        ],
    },
    /**
     * What every boss of the Pit shouts as the party arrives, a mini boss and
     * a trial's alike (doc 103 §2.4, `pit-boss-shout.ts`), while
     * `pitMiniBoss.enabled` is on.
     *
     * - `holdMs`: how long the bubble stays up. Nobody waits for it.
     * - `shakeMs`: how long it shakes, easing off to still. Reduced motion
     *   never shakes it.
     * - `shakePx` / `shakeStepMs`: the first jolts' size in world px, and the
     *   time between two.
     */
    pitBossShout: {
        holdMs: 4500,
        shakeMs: 2500,
        shakePx: 2,
        shakeStepMs: 45,
    },
    /**
     * The camera in a mini boss's arena (`arenaZoom`, doc 103 §2.1). It rests
     * at `dungeonZoom.base` wherever the leader, the mini boss, its name and
     * the stairs fit between the HUD's top and bottom bars, and pulls back in
     * `zoomStep`s to `minZoom` at most where they do not (an upright phone).
     * While the shout's bubble is up it has to fit too, and `zoomEaseMs` is
     * the ease back in after it (a cut under reduced motion).
     */
    pitArenaCamera: {
        minZoom: 2.5,
        zoomStep: 0.25,
        zoomEaseMs: 400,
    },
    /**
     * The opening's EXP pace (owner 2026-12-09, docs/audit/early-xp.md):
     * dungeons 1 to `fullThroughIndex` (registry `index`) pay Explorers of
     * Sky's award at `scale`, and every dungeon after them the main games'
     * formula (`expFormula`). Read through `dungeonExpLadderScale`
     * (dungeon-registry.ts), which a run hands the engine
     * (`TurnEngine.setExperienceLadderScale`).
     *
     * Why: at 0.4 a run from Frosty Forest on was worth 0.4-0.8 of a level,
     * against 1.1-1.7 in EoS's matching dungeons, so a team that fainted on a
     * boss came back barely stronger (players on the wiki, 2026-12-09: "faint,
     * repeat"). At 1.0 a Frosty Forest attempt is worth about 1.6 levels
     * in the opening sim. `progression.spec.ts` holds a first-clear team
     * within three levels of each next boss through dungeon 20 (doc 02 §3).
     *
     * Dungeons 8 and 9 pay the least after it (about 6 and 8 EXP a kill at
     * three foes a floor): their foes average a base EXP of about 35,
     * against 50 in the two before and 86 in dungeon 10.
     */
    openingExpPace: {
        scale: 1,
        fullThroughIndex: 7,
    },
    /**
     * The share of a defeat's EXP paid for a foe felled by REGULAR ATTACKS
     * ALONE (owner 2026-12-07): every point of damage it took came from the
     * regular attack (the leader's, a partner's, an Extra or Quick Striker
     * repeat of one). Anything else that hurt it (a move, Struggle, a thrown
     * item, a trap, a status tick) pays the whole award, and so does a
     * landed status move. Applied once, in `TurnEngine.grantPartyExperience`,
     * with its minimum of 1. The ledger is `regular-only-exp.ts`.
     */
    regularOnlyExpScale: 0.5,
    /** Recommended level increase per dungeon unlock, before rounding. */
    dungeonLevelSlope: 0.95,
    /**
     * A dungeon's first clear pays a Reviver Seed only while its registry
     * `index` (the unlock chain, `dungeon-registry.ts`) is at most this; past
     * it the first-clear item comes from the DL table in `firstClearItem`,
     * which no longer holds a seed. Owner 2026-11-04: "For the early dungeons
     * its fine, but after the first 15, it should stop."
     *
     * 13, not 15 (owner's follow-up decision, 2026-11-04): the old seed tier
     * was "DL < 15", which with the 0.95 slope already stopped at index 13,
     * and 15 would have ADDED two seeds (Aegis Cave Ice and Steel pay a Max
     * Elixir). Same count as before; keyed on the index, not the DL, so
     * retuning `dungeonLevelSlope` cannot move the cut.
     */
    firstClearReviverSeedDungeons: 13,
    /**
     * Reviver Seed supply outside first clears (owner, 2026-11-04: "too many
     * reviver seeds being handed out"). Floor loot was the largest source by
     * far, then the boss drop, then rescues.
     */
    reviverSeedSupply: {
        /**
         * The seed's base weight in the floor-loot pools (it was its
         * `shopWeight`, 3). Half as common on the floor (owner 2026-11-04).
         * A pool is an array indexed by a seeded draw, so a fractional
         * weight is spelled with `floorLoot.poolResolution`.
         */
        floorLootWeight: 1.5,
        /**
         * Boss drops: the seed entry of a DL-tier pool pays only on the FIRST
         * defeat of that dungeon's boss (owner 2026-11-04). On a revisit the
         * same roll picks among the tier's other entries.
         */
        bossDropSeedFirstDefeatOnly: true,
        /**
         * Rescue rewards in the difficulty-1 band (dungeons 1–21) pay a seed
         * on one rescue in this many, chosen by a hash of the mission id (so
         * the board, a party peer and a re-claim all name the same item and
         * there is nothing to re-roll); the rest pay `rescueStandInItem`.
         * Owner 2026-11-04: rescue seeds rarer.
         */
        rescueSeedOneIn: 3,
        /** What a difficulty-1 rescue pays when it is not a seed: the next rung of the ladder. */
        rescueStandInItem: 'max_elixir',
    },
    /**
     * The four vitamins (Protein, Iron, Calcium, Zinc) as floor loot
     * (Discord pass 2026-12-06, #5821: "far rarer than Golden Seeds").
     * Before, they came only out of a tier-1 deposit box: 4 of its 9 prizes,
     * so one vitamin was a third of a Golden Seed's odds per item tile and
     * needed a walk to Xatu. At weight 1 each is as common on a floor as a
     * Golden Seed or a Life Seed (the other permanent-stat rows), and the
     * four together four times as common. Floor loot leaves the tier-1 box
     * pool by that pool's own rule (`depositBoxPrizes`). Changing it remaps
     * every floor draw: bump `GENERATOR_VERSION` with it.
     */
    vitaminSupply: {
        floorLootWeight: 1,
    },
    /**
     * How long an SOS stays on the board before api-time expires it
     * (`RESCUE_JOB_LIFETIME_MS`, 48 hours). The server does not send the
     * deadline yet, so this mirror is for SHOWING time left only: the
     * server's expiry is what settles the run (`resolveRescueStatus`).
     */
    rescueJobLifetimeMs: 48 * 60 * 60 * 1000,
    /**
     * Confirming a rescue the board refused as too soon (`rescue-too-soon`:
     * api-time confirms a rescue at least a minute after its claim, and
     * keeps the claim meanwhile). `RescueConfirmService` asks again every
     * `retryMs`, up to `attempts` times, in the background, so the rescued
     * team is home without the rescuer doing anything (owner 2026-12-06).
     * Twelve tries twenty seconds apart outlast the minute with room for a
     * dropped request or two; after that the next return to town asks again.
     *
     * A request with no usable answer (offline, a 5xx, a 429 from api-time's
     * `rescue-run` throttle) is asked again from `retryMs`, doubling up to
     * `maxRetryMs` (`rescueConfirmBackoffMs`): twelve of those span about
     * eighty minutes, to outlast an outage. The throttle clears in a minute,
     * long before the cap is reached.
     */
    rescueConfirm: {
        retryMs: 20_000,
        maxRetryMs: 600_000,
        attempts: 12,
    },
    /**
     * How often an open expedition board asks again about an SOS it shows
     * as waiting: a rescue that lands meanwhile turns the row into Accept &
     * return without the board being closed and opened.
     */
    expeditionBoardRereadMs: 20_000,
    /** Regular-floor level range above the dungeon's recommended level. */
    dungeonFloorLevelSpan: 4,
    /** Boss level increase over the dungeon's recommended level. */
    dungeonBossLevelOffset: 5,
    /**
     * The opening ease: levels taken off each regular floor's enemies, by
     * dungeon id and floor (index 0 is the first floor). A dungeon left out
     * keeps the main quest's ramp (`enemyLevelForFloor`), and so does a floor
     * past its list. Read only through `dungeonEnemyLevel`, which the run and
     * the gate both use.
     *
     * The numbers are Explorers of Sky's (owner 2026-12-06: "compare Tiny
     * Woods and the first three dungeons against Explorers of Sky … fix
     * whatever departs"; doc 01 "Enemy levels"). EoS's first three dungeons
     * spawn at Lv 1-2 (Beach Cave, B1F-B4F), Lv 3-5 (Drenched Bluff, B1F-B6F)
     * and Lv 5-9 (Mt. Bristle, B1F-B9F) against a Lv 5 team (Mystery Dungeon
     * Franchise Wiki, Explorers dungeon tables). Ours, on the ramp, were
     * Tiny Woods 3 / 5 / 7, Frosty Forest 4 / 5 / 6 / 8 and Mt. Thunder
     * 5-9, so the first two sat two to five levels above EoS:
     *
     * - Tiny Woods → 1 / 2 / 2 (Beach Cave: Kabuto and Shellder Lv 1,
     *   Corsola and Shellos Lv 2, on every floor).
     * - Frosty Forest → 3 / 4 / 4 / 5 (Drenched Bluff: Lv 3-4 to B5F, 4-5
     *   on B6F, mapped onto four floors).
     * - Mt. Thunder keeps the ramp's 5-9, which is Mt. Bristle's band.
     *
     * Before this the ease was one level off each Tiny Woods floor (owner
     * 2026-12-02, 3 / 5 / 7 → 2 / 4 / 6).
     */
    openingFloorLevelEase: {
        'tiny-woods': [2, 3, 5],
        'frosty-forest': [1, 1, 2, 3],
    } as Readonly<Record<string, readonly number[]>>,
    /**
     * Levels taken off a dungeon's boss (`dungeonBossLevel`), by dungeon id:
     * the boss's half of the opening ease. Tiny Woods' Bidoof pair stood at
     * the ramp's DL + 5 = Lv 8; EoS's first boss, Team Skull at Beach Cave
     * Pit, is a Lv 6 Koffing and a Lv 3 Zubat (Mystery Dungeon Franchise
     * Wiki, "Explorers of Sky: Bosses and Special Enemies"), so the pair
     * stands at Koffing's Lv 6.
     *
     * Frosty Forest's Articuno stood at the ramp's Lv 9, two over the Lv 7 a
     * Tiny Woods clear leaves the team at: EoS's gap (Mt. Bristle's Drowzee),
     * on a legendary's stats instead of Drowzee's. The opening sim (doc 01,
     * "Recheck after the deploy", 2026-12-07) had a team from Lv 7 beat it
     * 5% of the time solo and 36% as a party of two. The owner (2026-12-07)
     * put it at the team's own Lv 7 and kept its 2.25× HP wall
     * (`openingBossHpScale`): 38% solo, 83% as a party.
     *
     * Mt. Blaze's Moltres and Western Cave's Mewtwo are eased the same way
     * (owner 2026-12-09, docs/audit/early-xp.md): two levels off (Lv 11 → 9,
     * 12 → 10), half the HP wall and their level kit (`levelKit`: the moves
     * their modern level-up list, `levelUpLearnset`, teaches by then). At
     * Lv 11 and 12 with a 4.5× wall, no team in the opening sim cleared
     * either from the level it arrives with, and a solo team still cleared
     * Mt. Blaze 9% of the time from Lv 12. Mewtwo fights with its Explorers
     * kit since 2026-12-16 (`WESTERN_CAVE_MEWTWO_KIT`): the modern list's
     * kit took a played party's clear to 76%, and a lower HP wall was the
     * other lever measured (doc 01, "Western Cave's Mewtwo retuned").
     * Every other boss keeps `bossLevel`.
     */
    openingBossLevelEase: {
        'tiny-woods': 2,
        'frosty-forest': 2,
        'mt-blaze': 2,
        'western-cave': 2,
    } as Readonly<Record<string, number>>,
    /**
     * A scale on an opening boss's HP multiplier (`bossHpMultiplier`), by
     * dungeon id. Explorers of Sky's first bosses carry 0.4-1.7× the HP of
     * the same Pokémon met wild at their level: Team Skull's Zubat 15 of 36
     * and Koffing 27 of 52 at Beach Cave, Mt. Bristle's Lv 12 Drowzee 100 of
     * 60 (Mystery Dungeon Franchise Wiki, "Explorers of Sky: Bosses and
     * Special Enemies", against the Explorers level tables). Its 4-7× walls
     * are its late legendaries (Groudon 5.7×, Uxie 6.4×, Dialga 6.3×), which
     * is what `bossHpMultiplier` (3 + 1.5 a teammate) was set for. Our
     * second and third bosses are legendaries by doc 02's dex-order map, so
     * they stood at 4.5× against a leader and partner, and the opening sim
     * lost 95% of Frosty Forest runs to Articuno with the floors cleared.
     * 0.37 put a leader and partner against EoS's Drowzee (0.37 × 4.5 =
     * 1.67×); the owner (2026-12-06) found that too soft for a legendary and
     * set 0.5: 1.5× solo, 2.25× with a partner, 3× with a third member.
     * Tiny Woods' Bidoof pair is a swarm and already stands at 1×.
     * Mt. Blaze's Moltres and Western Cave's Mewtwo took the same 0.5 on
     * 2026-12-09 (owner; `openingBossLevelEase` has why).
     */
    openingBossHpScale: {
        'frosty-forest': 0.5,
        'mt-thunder': 0.5,
        'mt-blaze': 0.5,
        'western-cave': 0.5,
    } as Readonly<Record<string, number>>,
    /**
     * The level the quiz starter and the story partner join at
     * (`SaveService.completeQuiz` / `recruitPartner`). Also the floor of the
     * first-clear level cap (doc 02 §3.1, owner 2026-09-28): a first clear
     * never pulls the party below the level a new save starts at.
     */
    starterLevel: 5,
    /**
     * The IV every body's stats are built with, for all six stats
     * (`createEntityStats`, level-up growth), and the stats the damage calc
     * gives a side whose caller has no live body (the wiki's calculator):
     * lower than the main series' 31, with no EVs (`statEv`).
     */
    statIv: 15,
    /** The EV every body's stats are built with (see `statIv`). */
    statEv: 0,
    /**
     * An outlaw's slight edge (doc 05 §1): its Attack and Defense ×this over
     * a wild Pokémon of its species and level (`createOutlawStats`).
     */
    outlawStatScalar: 1.1,
    /**
     * Levels a mission outlaw stands over its floor (doc 05 §1,
     * `outlawLevel`), never past `MAX_LEVEL`: a KO'd outlaw can be
     * recruited, and a level-98 floor made a level-101 Pawniard
     * (Discord, 2026-12-12).
     */
    outlawLevelBonus: 3,
    /**
     * Levels a Pit trial's boss stands over the Pit floor's enemies
     * (`pitBossLevel`), never past `MAX_LEVEL`: the trial prize is the boss
     * itself, and floor 125's level-100 enemies made a level-105 shiny
     * (Discord, 2026-12-12).
     */
    pitBossLevelBonus: 5,
    /**
     * The personality quiz's balanced draw (owner 2026-12-02: "all starter
     * pokemon are correctly and fairly available"): each question of a
     * sitting is the best-balancing of this many candidates drawn at random
     * from the questions not yet asked (`pickQuizQuestions`, `quiz-sitting.ts`).
     * 1 is the old uniform draw, which left Relaxed, Quiet and Calm at a
     * fifth to a half of the even 1/16 share under random answers and Lonely
     * and Bold near double it. At 12 every nature lands within 0.6x-1.7x of
     * even at both lengths. Past 12 the shares barely move, and the questions
     * the balance disfavors (39 and 59, which pay only already-crowded
     * natures) come up rarer still. Measured with `scripts/quiz-length-table.ts`.
     */
    quizDrawCandidates: 12,

    /** Tutorial combat matches the starter; reward tuning never inflates its stats. */
    tutorialEnemyLevel: 5,
    /** Authored tutorial EXP yield; independent of enemy combat level/stats/moves. */
    tutorialExperienceLevel: 29,
    tutorialRewardMoney: 300,
    tutorialRewardRp: 20,
    tutorialRewardWood: 6,
    tutorialRewardTwigs: 4,
    tutorialRewardPlantFiber: 8,
    /**
     * Tutorial-skip recovery (`TutorialSkipService.recoverPending`). A save
     * replaced mid-recovery (a boot sync restoring the cloud save) re-reads
     * the new save up to this many times instead of failing the Play.
     */
    tutorialSkipStaleRereads: 3,
    /**
     * The pass at which a recovery that keeps stopping on the same step, on
     * the same save, finishes anyway with what it could credit. Two: the
     * first failure says so and asks for a retry, and the retry cannot fail
     * the same way (owner prod 2026-10-20, Play blocked on every press).
     */
    tutorialSkipSalvageAfter: 2,
    /**
     * The lowest recommended level at which a dungeon caps a first-time
     * party (doc 02 §3.1, owner 2026-10-06 from player feedback: a cap on
     * every dungeon was too restrictive). A dungeon recommended below it is
     * never capped, solo or in a party; at or above it the first-clear cap
     * applies as before. Read only by `firstClearLevelCap`.
     */
    firstClearCapMinRecommendedLevel: 70,

    /**
     * How many DISTINCT failures one session may send to the error tracker
     * through the deduplicated paths (`CrashReportService.reportRejection`
     * and the global error handler). A repeat of a failure already sent is
     * logged and never re-sent, so this bounds the other flood: a broken
     * build throwing a different message from every frame. Not balance — a
     * give-up bound, kept here because every number is.
     */
    crashReportMaxDistinctPerSession: 20,

    /**
     * The share of devices whose daily count of errors dropped as not the
     * game's (a browser extension, an injected script: `foreign-reports.ts`)
     * is sent, as one "filtered N foreign reports" event. Enough that a filter
     * swallowing a real fault shows up in its sample messages, few enough that
     * an extension on every player's browser stays a handful of events a day.
     * The event carries the rate, so its count scales back up. Not balance.
     */
    crashReportForeignSummarySampleRate: 0.2,

    /**
     * The share of devices' days that send expected-network degradations
     * (`expected-network.ts`: a party link that dropped or failed to pair, a
     * slow link, a sprite whose art did not arrive) as Sentry events, at most
     * one per kind per session (owner 2026-12-03: ~860 of 3,000 events in 21
     * days were these). The rest are breadcrumbs, and every one is counted
     * in the daily summary. The event carries the rate as `sample_rate`, so
     * its count scales back up. Not balance.
     */
    crashReportExpectedNetworkSampleRate: 0.1,

    /**
     * How many times a day one device reports a party link that keeps
     * dropping, or a party service it cannot reach (`sentFromEveryDevice`,
     * owner 2026-12-20). Every device sends it, unsampled. Not balance.
     */
    crashReportRepeatedDropsPerDay: 2,

    /**
     * How long `CrashReportService` holds a bare Dexie transaction abort
     * ("AbortError: Transaction aborted", no inner error) met while the page
     * is visible and the save reads open, before sending it as an error.
     * IndexedDB aborts a connection's transactions BEFORE its close event
     * fires, so the close that explains the abort lands within this window
     * when there is one, and the abort is then the closed save's noise. A
     * give-up bound, not balance.
     */
    crashReportSaveAbortHoldMs: 1_000,

    /**
     * The bug report's diagnostics (#6342). `recentErrors` is how many of
     * the client's latest errors and handled warnings
     * `CrashReportService.recentErrors()` keeps, in memory only (errors
     * before warnings), and `recentErrorMessageChars` the most characters of
     * each one's message it keeps. `sendTimeoutMs` is how long
     * `BugReportService.send` waits for api-time's answer before it tells
     * the player the report did not go (`offline`). `loopReadMs` is how long
     * the report watches Phaser's loop to say whether it steps, and
     * `saveReadMs` how long it waits for the save to say who leads
     * (`PictureFactsService`). Not balance: give-up bounds.
     */
    bugReport: {
        recentErrors: 5,
        recentErrorMessageChars: 300,
        sendTimeoutMs: 15_000,
        loopReadMs: 250,
        saveReadMs: 1_000,
    },

    /**
     * The player's own story suggestions in the scene ledger (#6273 part 4,
     * `StorySuggestionService.mine`). The author's list
     * (`GET /pmd/story/suggestions/mine`) is keyset-paged with no status
     * filter, newest first, so the Lines dialog reads pages of `pageSize`
     * (the contract's `PAGE_LIMIT_MAX`) until it ends or `maxPages` have
     * been read. 200 may wait at once (`STORY_SUGGESTION_LIMITS.openPerUser`),
     * so five pages hold every waiting one unless a player also has hundreds
     * of reviewed ones newer than it. A give-up bound, not balance.
     */
    storySuggestionsMine: {
        pageSize: 100,
        maxPages: 5,
    },

    /**
     * The Daily Card's friends ranking (doc 64 §16.7,
     * `ColosseumDailyBoardService`). `readTimeoutMs` bounds the ranking's
     * read, `sendTimeoutMs` the day's result on its way, which is sent again
     * after the next save push when it runs out. `pushWaitMs` is how long the
     * ranking waits, as it opens, for a result still unsent to go up first.
     * Give-up bounds, not balance.
     */
    colosseumDailyBoard: {
        readTimeoutMs: 8_000,
        sendTimeoutMs: 10_000,
        pushWaitMs: 6_000,
    },
    /**
     * The lantern wall (doc 92, `LanternWallService`). `readTimeoutMs` bounds
     * `GET /pmd/lanterns`: past it the wall is the town's and yours, as with
     * no answer at all. `writeTimeoutMs` bounds the queued
     * `PUT /pmd/lanterns/mine`, which stays pending when it runs out.
     * Give-up bounds and a look, not balance.
     */
    lanternWall: {
        readTimeoutMs: 10_000,
        writeTimeoutMs: 10_000,
        /**
         * The wall's light (`LanternWallScenery`), at full night; by day
         * there is none. The halo is added over the night, map px across.
         * `pool` is the wall's light over the Landing (the frame, the grass
         * and the shore) and `spill` the last of it, wide and faint, so it
         * runs out into the night with no edge. `moon` is the light the
         * lanterns throw on the crescent they hang from, and `core` each
         * lantern's small one.
         * `glimmer` is each lantern's reflection on the water, `dy` under the
         * wall's feet line, breathing by `ripple` of itself every `rippleMs`.
         */
        halo: { size: 30, alpha: 0.2, colour: 0xff8a4c, blankColour: 0xffb48c },
        glimmer: { dy: 24, width: 10, height: 34, alpha: 0.2, ripple: 0.25, rippleMs: 2600 },
        spill: { dy: -10, radius: 136, strength: 0.4, colour: 0xf09850 },
        pool: { dy: -12, radius: 96, strength: 0.6, colour: 0xffb070 },
        moon: { radius: 34, strength: 0.6, colour: 0xffccb0 },
        /** The lit ribbon on the player's own: the lamplight's color over its blue. */
        ribbonTint: 0xd8b48c,
        core: { radius: 12, strength: 0.5, colour: 0xffb8a0 },
        /** How long one swing of a lantern on its hook takes (`lanternSway`). None under reduced motion. */
        swayPeriodMs: 4200,
        /**
         * When its candles are lit and how they burn (`LampSchedule`): one
         * after another early in the evening, while the sky is still bright
         * and before most of the street lamps, then a slow, slight breath.
         */
        candles: {
            onDusk: { from: 0.18, to: 0.42 },
            offHysteresis: 0.06,
            fadeOutMs: 600,
            ignite: [] as { ms: number; level: number }[],
            igniteJitter: 0.3,
            igniteRampMs: 500,
            igniteDelayMs: 900,
            igniteReachFrom: 0.8,
            flickerAmount: 0.06,
            flickerHz: { low: 0.35, high: 0.6 },
            flickerReach: 0,
            colour: 0xffd27f,
        },
    },

    /**
     * The Landing's night (`LandingNight`), beside the square's numbers it
     * shares (`lampLights`, `lightMap`). `lamp` is what one street lamp lights:
     * a wide faint `pool` on the ground (`dy` under its flame) and a small
     * `head` round the flame. Both run out further than the square's lamps and
     * fade evenly (`LightSource.soft`), because pale sand shows a pool's rim.
     * `lantern` is the stone lantern on the spring's island and `spring` the
     * faint glow of the spring itself: both are rose, because this map's
     * grass is far yellower than the square's and turned to a yellow-green
     * disc under a warm orange.
     * None of them reaches the sea: what a lamp does there is its `streak`,
     * one long soft reflection the ripples break (`strength`; `length` and
     * `width` in px, the lantern moon's its own), and the moon's is the
     * `moonlight` lane. `sheet` is both on a device without the shader.
     * `floating` is what one of the festival's lanterns lights round it, its
     * glow's own strength followed: red on the sea, because a warm light with
     * any green in it turns blue water green, and a small warm one (`paper`)
     * on the lantern itself. `glow` is the soft halo drawn behind the paper.
     */
    landingNight: {
        lamp: {
            pool: { radius: 104, strength: 0.72, colour: 0xffb070, dy: 12 },
            head: { radius: 40, strength: 0.55, colour: 0xffd090, dy: 0 },
        },
        lantern: {
            pool: { radius: 100, strength: 0.75, colour: 0xff8cb0, dy: 8 },
            head: { radius: 24, strength: 0.7, colour: 0xffd8b0, dy: 0 },
        },
        spring: { radius: 110, strength: 0.3, colour: 0xd890b0, dy: 0 },
        streak: { colour: 0xffbe70, strength: 0.8, length: 118, width: 3.2, moonLength: 96, moonWidth: 4.8 },
        moonlight: { colour: 0xbcd6ff, strength: 0.72 },
        sheet: { streakAlpha: 0.3, moonlightAlpha: 0.22 },
        floating: { radius: 28, brightRadius: 44, strength: 0.4, colour: 0xff343c, glow: 0xff4a28, paper: { radius: 7, strength: 0.95, colour: 0xff8058 } },
    },

    /**
     * The Landing's sea (`landing-water.ts`). It repeats every `loopMs`,
     * drawn anew `steps` times in that; `stillAt` is the one moment of it
     * (0 to 1) shown when nothing may move: reduced motion, and the gray sea
     * before the pond opens. `wakeMs` is how long its color and its movement
     * take to come back when Whiscash wakes (`square.pond`), and `lookMs` the
     * camera's walk down to it when it is first heard (`act2.sea-sound`). `swashPx` is how far a wave runs up the sand; `bands`
     * are the water's colors by their depth (px from the shore).
     */
    landingSea: {
        loopMs: 3000,
        steps: 48,
        stillAt: 1 / 6,
        wakeMs: 2000,
        lookMs: 1200,
        swashPx: 9,
        bands: [
            { from: 0, colour: 0xc0f8c8 },
            { from: 13, colour: 0xa0f8c8 },
            { from: 30, colour: 0x70f8d0 },
            { from: 58, colour: 0x40e4e2 },
            { from: 92, colour: 0x18d4f0 },
            { from: 136, colour: 0x00c4f8 },
            { from: 196, colour: 0x00b4f2 },
            { from: 262, colour: 0x00a8ec },
        ],
    },

    /**
     * The Landing's palms (`landing-scenery.ts`): each sways through its
     * frames once, `frameMs` a frame, then rests for a time of its own
     * inside `restMs`.
     */
    landingPalms: { frameMs: 125, restMs: { min: 1000, max: 2000 } },

    /**
     * The player's issue report (doc 51 §6): the most characters the message
     * box takes, and how long a send may wait for Sentry to answer — the
     * loader, its SDK bundle and the upload together — before the dialog
     * stops waiting, says it could not confirm the send and offers the copy
     * fallback. A give-up bound, not balance.
     */
    issueReportMaxChars: 1000,
    issueReportSendTimeoutMs: 20_000,

    /**
     * How long the one-time logout of the bearer build's session
     * (`PmdAuthService.start`) may take before the cookie restore starts
     * without it. The restore, and with it `sessionReady`, waits on that
     * logout, so an api-time that never answers (a hung edge) must not hold
     * the session, or the save sync behind it, past this. A give-up bound,
     * not balance.
     */
    legacyLogoutTimeoutMs: 8_000,
    /**
     * How long Settings' Link Discord waits for `GET /auth/discord/link` to
     * answer with the authorize URL (`PmdAuthService.linkDiscord`) before
     * saying the service could not be reached. One api-time hop. A give-up
     * bound, not balance.
     */
    discordLinkStartTimeoutMs: 8_000,

    /**
     * How long a cutscene awaits one piece of staged theater (a pan, a walk,
     * an emote) before carrying on without it — `bounded()` in
     * `core/scenes/base/camera-fade.ts`. Phaser tweens only advance when the
     * game loop steps, so on a wedged or starved loop the beat degrades to
     * its dialog-only form instead of hanging the story. A give-up bound,
     * not balance; a long walk adds its own headroom on top.
     */
    cutsceneBeatDeadlineMs: 8_000,

    /**
     * A Keeper scene's in-dialogue directions (`keeper-scene.ts`,
     * `KeeperStagingDirection`). Presentation, not balance; the numbers are
     * the ones the scenes already used by hand.
     *
     * - `walkPxPerSec`: a `{ walk }`, the party's walk-in pace (72 px/s).
     * - `panMs`: a `{ pan }`, the director's default pan.
     * - A `{ shake }` is the one camera rumble (`cameraRumble` below), at
     *   the strength it names.
     * - `flash`: a `{ flash }`'s white, the loud mood's (ms each, gap).
     * - `emoteHoldMs`: an `{ emote }` glyph's hold, the director's default.
     * - `animMaxMs`: the longest an `{ anim }` holds the scene; a sprite
     *   with no timing for it waits this long.
     */
    keeperDirections: {
        walkPxPerSec: 72,
        panMs: 800,
        flash: { ms: 120, gapMs: 90 },
        emoteHoldMs: 550,
        animMaxMs: 1_600,
    },

    /**
     * A Hiding floor (doc 71 §15 item 7, `hiding-floor.ts`): the boss floor
     * with no boss on it yet, and three peeks to follow across it.
     *
     * - `peekReachTiles`: a walker this many tiles from the peek, or nearer
     *   (Chebyshev: a diagonal neighbor is one), has reached it. One is
     *   standing beside the bush; the bush's own tile counts too.
     * - `bushInMs` / `bushOutMs`: the mask bush's pop in at a peek and out
     *   once it is reached. Under Reduce motion it appears and goes at once.
     */
    hidingFloor: {
        peekReachTiles: 1,
        bushInMs: 260,
        bushOutMs: 200,
    },

    /**
     * The little dance (doc 71 §15 item 9, `little-dance.ts`): any species,
     * two Walk frames held as a wiggle and then one Hop.
     *
     * - `stepMs`: how long each held frame (left, then right) stays up.
     * - `hopMaxMs`: the longest the Hop holds the dance; a sprite with no
     *   timing for it waits this long.
     */
    littleDance: {
        stepMs: 260,
        hopMaxMs: 900,
    },

    /**
     * The turn on the spot a Pokémon makes as its HP reaches 0, before it
     * faints (`faint-spin.ts`). A picture only: no turn waits for it.
     *
     * - `maxMs`: the longest its `Rotate` sheet is shown (the sheets run 300).
     * - `stepMs`: how long each of the eight facings stays up when the body
     *   has no `Rotate` to play (360 for the turn).
     */
    faintSpin: {
        maxMs: 400,
        stepMs: 45,
    },

    /**
     * The credits roll (doc 71 A4-6a, `CreditsRollDialogComponent`), which
     * Pecharunt's `{ credits }` opens. It scrolls at `scrollPxPerSec` (CSS
     * px of the roll) after a `startHoldMs` hold on the title; under Reduce
     * motion it pages instead, one block a page, each held `pageHoldMs`.
     * Either way it stops while paused, and at its end. A name list longer
     * than `namesPerPanel` is split across pages (and scrolls as one).
     */
    creditsRoll: {
        scrollPxPerSec: 36,
        startHoldMs: 2_000,
        pageHoldMs: 7_000,
        namesPerPanel: 40,
    },

    /**
     * The legendaries' ring effects (`legend-rings.ts`, owner R12): a port of
     * the title film's set pieces (`scripts/title-film/page/variants/town-v9/
     * boss.js` `bossShot`, `kit.js` `Burst`), every number the film's own,
     * in the film's 1920×1080 frame px. The drawer scales the frame to the
     * view it plays in (`legendRingFrame`), so a ring crosses the same share
     * of the screen as it did in the film.
     *
     * Each look is rings, a glow and (storm) bolts, all timed in seconds from
     * the moment the effect starts:
     * - `rings`: one ring per `delaysS` entry, each living `lifeS`. Its radii
     *   ease (`ease`) from `from` to `reach`; its stroke thins from
     *   `width[0] + width[1]` to `width[1]`; its alpha falls from `alpha` to
     *   0. `dy` drops the centre to the guardian's feet.
     * - `glow`: a disc of light that decays as `exp(-t * decay)` from `alpha`.
     * - `bolts` (storm): `[delayS, dx, dy]` strikes from the top of the
     *   frame down to `dy + drop` under the centre, each `lifeS` long, an
     *   `outer` halo stroke under an `inner` core.
     * - `durationS`: when the effect is over and its drawing goes.
     * - Reduce motion: one still frame, the effect at `stillAtS`, held for
     *   `stillMs`, then gone.
     */
    legendRings: {
        stillMs: 900,
        looks: {
            /** Groudon's roar: rings of heat off it. */
            magma: {
                durationS: 1.0,
                stillAtS: 0.2,
                rings: {
                    delaysS: [0, 0.12, 0.24],
                    lifeS: 0.7,
                    ease: 'linear',
                    from: { x: 90, y: 60 },
                    reach: { x: 1140, y: 795 },
                    width: [22, 4],
                    alpha: 0.55,
                    color: 0xffbe5a,
                    dy: 20,
                },
                glow: { radius: 420, alpha: 0.55, decay: 5, color: 0xffaa3c },
                bolts: null,
            },
            /** Kyogre's surge: rings across the floor from it. */
            sea: {
                durationS: 1.35,
                stillAtS: 0.25,
                rings: {
                    delaysS: [0, 0.14, 0.28, 0.42],
                    lifeS: 0.9,
                    ease: 'linear',
                    from: { x: 70, y: 44 },
                    reach: { x: 1240, y: 782 },
                    width: [16, 3],
                    alpha: 0.6,
                    color: 0x96dcff,
                    dy: 40,
                },
                glow: { radius: 520, alpha: 0.5, decay: 5, color: 0x78c8ff },
                bolts: null,
            },
            /** Rayquaza's storm: the film's three bolts behind it, and `Burst`'s shockwave rings. */
            storm: {
                durationS: 1.0,
                stillAtS: 0.1,
                rings: {
                    delaysS: [0, 0.09],
                    lifeS: 0.9,
                    ease: 'outQuart',
                    from: { x: 0, y: 0 },
                    reach: { x: 1100, y: 1100 },
                    width: [60, 2],
                    alpha: 0.6,
                    color: 0xc8ebff,
                    dy: 0,
                },
                glow: { radius: 420, alpha: 0.35, decay: 6, color: 0x9ccfff },
                bolts: {
                    strikes: [
                        [0, -230, 30],
                        [0.16, 250, -10],
                        [0.34, -60, -70],
                    ],
                    lifeS: 0.3,
                    drop: 150,
                    outer: { width: 26, alpha: 0.4, color: 0x6eb4ff },
                    inner: { width: 9, alpha: 1, color: 0xeef8ff },
                },
            },
        },
    },

    /**
     * Ho-Oh's fire (`keeper-fire.ts`, owner R15: "Fiery, passionate, and
     * glows"): a stone ring (`Campfire.Flip`) with drawn flames over it, a
     * glow and embers, lit by a `{ fire: 'lit' }` direction and burning
     * until `{ fire: 'out' }` or the scene's end. In world px (the dungeon's
     * 24px tiles) and ms.
     *
     * - `fadeInMs` / `outMs`: how long it takes to catch, and to die down.
     * - `flame`: the tongues over the ring, `tongues` of them across
     *   `spreadPx`, each `heightPx` tall (± `flickerShare` on the flicker)
     *   and `widthPx` wide, its colors outer to core. `flickerHz` is the
     *   flicker's rate (`lampNoise`, as the lamps breathe, only faster), and
     *   `baseDyPx` drops the flames' foot below the ring's center.
     * - `glow`: the light round it, `radiusPx` (± `flickerShare`), `alpha`
     *   at the core in `bands` steps.
     * - `embers`: `count` sparks rising `risePx` over `lifeMs`, swaying
     *   `swayPx`.
     * - Reduce motion: a steady flame at its rest height, a steady glow, no
     *   embers.
     */
    keeperFire: {
        fadeInMs: 400,
        outMs: 1_200,
        flame: {
            tongues: 5,
            spreadPx: 14,
            heightPx: 15,
            widthPx: 7,
            flickerShare: 0.3,
            flickerHz: 3.2,
            baseDyPx: 3,
            colors: [0xd8361a, 0xff8a22, 0xffd65a, 0xfff6c8],
        },
        glow: { radiusPx: 44, flickerShare: 0.12, alpha: 0.5, bands: 5, color: 0xff9a3c },
        embers: { count: 7, risePx: 30, lifeMs: 1_400, swayPx: 3, sizePx: 1, color: 0xffc35a },
    },

    /**
     * The sky of wells over Arceus's Hidden Land (`sky-of-wells.ts`, doc 70
     * §14 item 12): a night drawn in code over the top of the view, full of
     * small lit well mouths, raised by a `{ sky }` direction. In world px
     * (the dungeon's 24px tiles; the camera's zoom enlarges them with the
     * sprites) and ms.
     *
     * - `wells`: how many mouths besides the player's own, at least
     *   `minGap` apart (in sky heights, across `aspect`: the band's width
     *   over its height on a 16:9 view), each `rxPx` wide (`top` overhead,
     *   `horizon` far off) times 0.8 to 1.2, and `flatten` tall for its
     *   width (round overhead, a thin oval at the horizon). They sit in
     *   `vBand` of the sky's height, clear of the horizon.
     * - `yours`: the player's own, low on the horizon at `v`, across `uBand`
     *   of the view, `rxPx` wide. Marked, it pulses every `pulseMs` to
     *   `boost` times as bright, its halo swelling to `haloSwell` times its
     *   size, with a ring growing off its rim to `ringScale` times its
     *   width.
     * - `horizonShare`: where the sky's lower edge sits, a share of the
     *   view's height; `fadePx` the soft edge under it, in `fadeBands` steps.
     * - `night`: the sky's color at the top and at the horizon, in `bands`
     *   steps, at `alpha`.
     * - `glow`: the mouths' light: `base` brightness (± `spread` from well
     *   to well), a flicker of `flickerShare` at `flickerHz` (`lampNoise`,
     *   slow: a lamp, not a fire), a halo `haloScale` times the mouth.
     * - `panShare`: how far the sky comes down from above as it arrives (a
     *   share of the view's height: the camera tilting up), over `inMs`;
     *   it goes back up over `awayMs`. `markMs`: the player's light coming
     *   up when it is pointed at.
     * - `pulse`: an online well (`skyOfWellsMaxPulses`): it swells to
     *   `boost` times as bright, its halo to `haloSwell` times its size,
     *   once every `periodMs`, each on its own beat (no ring: the ring is
     *   the player's own).
     * - Reduce motion: the sky is cut in and out (no pan, no fade), every
     *   mouth burns steady, and the player's light is marked by a steady
     *   brighter glow and ring; an online well is a steady glow halfway to
     *   its pulse's peak.
     */
    skyOfWells: {
        wells: 56,
        minGap: 0.085,
        aspect: 2.9,
        rxPx: { top: 4.5, horizon: 1.6 },
        flatten: { top: 0.78, horizon: 0.36 },
        vBand: [0.05, 0.84],
        yours: { v: 0.93, uBand: [0.36, 0.64], rxPx: 2.2, pulseMs: 1_400, boost: 2.8, haloSwell: 1.8, ringScale: 3.2 },
        horizonShare: 0.62,
        fadePx: 18,
        fadeBands: 6,
        night: { top: 0x060a1c, horizon: 0x1c2452, bands: 10, alpha: 1 },
        glow: { base: 0.72, spread: 0.22, flickerShare: 0.28, flickerHz: 0.7, haloScale: 2.4 },
        colors: { rim: 0x7a6a56, mouth: 0xd8782c, core: 0xffe7a0, halo: 0xffb34a, ring: 0xffd36a },
        panShare: 0.35,
        inMs: 1_600,
        awayMs: 1_100,
        markMs: 700,
        pulse: { periodMs: 2_600, boost: 2.2, haloSwell: 1.6 },
    },

    /**
     * How many of the sky of wells' lights pulse at most (doc 70 §9, doc 13
     * §9: "online, a few of the lights pulse, one for each answerer who
     * played today"). The count is `GET /api/pmd/population`'s
     * `playedToday` (distinct tabs that heartbeat during the game day), or
     * its `online` (tabs past the title in the last 90 s) when it has none,
     * capped here so the sky stays a handful of pulses over the authored
     * one, never a field of them.
     */
    skyOfWellsMaxPulses: 7,

    /**
     * Pecharunt's chains (`keeper-chains.ts`, owner 2026-11-29: "it should
     * just be linked to their hands based on the body joint points we have
     * for all pokemon"): thin chains of purple light from Pecharunt, or
     * from out of sight, to a body's hand (or neck) points, read off its
     * sprite's joint dots every frame. In world px (the dungeon's 24px
     * tiles) and ms.
     *
     * - `linkPx` / `linkWidthPx`: one link's length along the chain and its
     *   width; links alternate face-on (an open oval) and edge-on (a bar).
     * - `maxLinks`: a strand's cap; a longer strand spaces its links out.
     * - `slackShare`: how much longer than the straight line a slack chain
     *   is (it sags by the parabola that length makes). Taut is the
     *   straight line; "slack by one link" is slack plus one `linkPx`.
     * - `minSagShare`: a chain hanging nearly straight down still bows this
     *   share of its full sag (a plumb chain would hide its slack).
     * - `reachMs`: a new chain growing link by link from its anchor to the
     *   body. `biteMs` / `loosenMs`: easing to taut, and back to slack.
     * - `release`: the links fall under `gravityPxPerSec2` and fade over
     *   `ms` (only the fade, under Reduce motion).
     * - `sway`: a slack chain's sag breathing, one cycle per `periodMs`,
     *   `share` of its sag; none under Reduce motion, and none taut.
     * - `glow`: a soft wide stroke of the core color under the links, its
     *   alpha slack and taut (a bite glows brighter). No outline.
     * - `colors`: core, edge and the one-pixel highlight (doc 71's chain).
     * - `offViewMarginPx`: how far past the camera's view an anchor "in a
     *   direction" sits, so the chain runs off the screen's edge.
     */
    keeperChains: {
        linkPx: 4,
        linkWidthPx: 2.6,
        maxLinks: 96,
        slackShare: 0.12,
        minSagShare: 0.3,
        reachMs: 520,
        biteMs: 160,
        loosenMs: 420,
        release: { ms: 900, gravityPxPerSec2: 320 },
        sway: { periodMs: 2_600, share: 0.18 },
        glow: { widthPx: 4, alpha: 0.22, tautAlpha: 0.42 },
        colors: { core: 0xb26cff, edge: 0x5a2a8a, highlight: 0xe6ccff },
        offViewMarginPx: 24,
    },

    /**
     * Pecharunt's hoard (`keeper-hoard.ts`, doc 71 A4-5c and §15 item 10):
     * everything ever taken, hanging in the arena's dark above the room on
     * threads of the chains' purple, swaying (nothing rings), until the
     * unbinding lifts it all up and out of sight with a sweep of motes. In
     * world px (the dungeon's 24px tiles) and ms.
     *
     * - `things`: what hangs, each from a hook `at` tiles from the Keeper's
     *   tile (the room's top row is the Keeper's row minus one, so `y: -2`
     *   and above is the wall's dark). `art` is `door` (`STORY_PROPS.doorDusk`),
     *   `lantern` (the festival's paper lantern, `story-lantern-art.ts`) or
     *   `light` (a soft glow and nothing else: the spoon-shaped light, the
     *   music box). `scale` sizes the art (a light's radius, times
     *   `light.radiusPx`), `phase` is where in its sway it starts (0 to 1),
     *   `glow` the color of the light round it (null: none), `stretch` a
     *   glow's height over its width.
     * - `fadeInMs`: hung, the things fade in this long.
     * - `sway`: one swing every `periodMs`, `degrees` either way, from the
     *   hook. None under Reduce motion.
     * - `thread`: the line each hangs from, `lengthPx` up from its hook, in
     *   `color` at `alpha`; it fades over `fadeMs` as the lift starts (the
     *   chains let go).
     * - `light`: a glow's `radiusPx` at scale 1, its core `alpha`, in
     *   `bands` steps, hanging `hangPx` below its hook.
     * - `lift`: each thing rises `risePx` over `ms`, eased, one after another
     *   `staggerMs` apart, and fades over the last `fadeShare` of its rise.
     *   Under Reduce motion it fades where it hangs over `reducedFadeMs`.
     * - `motes`: the sweep, `count` motes rising from `fromDyPx` below the
     *   Keeper's tile across `spreadPx`, each `risePx` over `lifeMs`,
     *   started evenly over `sweepMs`, swaying `swayPx`. None under Reduce
     *   motion.
     */
    keeperHoard: {
        fadeInMs: 900,
        sway: { periodMs: 6_400, degrees: 5 },
        thread: { lengthPx: 140, widthPx: 1, color: 0x5a2a8a, alpha: 0.7, fadeMs: 700 },
        light: { radiusPx: 10, alpha: 0.75, bands: 4, hangPx: 14 },
        lift: { ms: 5_200, staggerMs: 280, risePx: 170, fadeShare: 0.45, reducedFadeMs: 1_600 },
        motes: { count: 44, sweepMs: 4_000, lifeMs: 2_600, risePx: 230, fromDyPx: 144, spreadPx: 264, swayPx: 4, sizePx: 1, alpha: 0.85, color: 0xe8d8ff },
        things: [
            { art: 'door', at: { x: -5, y: -4 }, scale: 1, phase: 0, glow: null, stretch: 1 },
            { art: 'lantern', at: { x: -2, y: -3 }, scale: 1.25, phase: 0.35, glow: 0xffe2a8, stretch: 1 },
            { art: 'lantern', at: { x: 4, y: -4 }, scale: 1.5, phase: 0.7, glow: 0xffe2a8, stretch: 1 },
            { art: 'lantern', at: { x: 7, y: -3 }, scale: 1, phase: 0.15, glow: 0xffe2a8, stretch: 1 },
            // The spoon-shaped light: a pale silver glow, taller than wide.
            { art: 'light', at: { x: 2, y: -3 }, scale: 0.9, phase: 0.55, glow: 0xdcecff, stretch: 1.7 },
            // The music box: a small warm glow.
            { art: 'light', at: { x: -7, y: -3 }, scale: 1.1, phase: 0.85, glow: 0xffc96a, stretch: 1 },
        ],
    },

    /**
     * How far out of sight (past the camera's view, or past the art's edge
     * when the art ends first, owner R1) a cast member waits to walk on, or
     * walks to when it walks off (`offViewPoint`, owner report 2026-11-06),
     * and how far past the art a stage lets one stand (`clampToFrame`):
     * the widest sprite's whole drawn width plus `marginPx`, world px. The
     * floor stands in for a sprite not drawn yet, and for a walk frame
     * wider than the idle frame it was measured on (a starter's walk is
     * 32–48 px wide).
     */
    cutsceneOffView: {
        spriteWidthFloorPx: 64,
        marginPx: 8,
    },

    /**
     * A cutscene's wait on its assets (owner playtest 2026-11-04: the party
     * stood frozen ~15 s before a Keeper's intro on a slow link). The town's
     * story scenes, which hold the walker, wait for their portraits as long.
     */
    cutsceneAssets: {
        /**
         * How long the scene waits for its speakers' portraits before it
         * plays on with whatever arrived. The rest keep loading behind the
         * scene, and a line whose face is not in yet loads it itself
         * (`StoryTextDialogComponent.loadPortrait`). Measured on the live
         * CDN: every emotion of three speakers is ~110 files, well under a
         * second on a good link.
         */
        portraitWaitMs: 2_500,
        /**
         * A cutscene waiting on assets this long shows the HUD's "Loading
         * scene…" cue (`CutsceneLoadingCueService`). Shorter waits are part
         * of the scene's own pacing and say nothing.
         */
        cueAfterMs: 700,
    },

    /**
     * A body shown as a shadow in a story scene (owner 2026-11-29: the buyer
     * on screen before the Chasm, `shared/lib/cutscene-stage/silhouette.ts`):
     * its sprite tinted black, faded in to `alpha` over `fadeInMs` and out
     * over `fadeOutMs` (both 0 under reduced motion). Not quite opaque, so
     * it reads as a shape in the dark rather than a cut-out.
     */
    storySilhouette: {
        alpha: 0.85,
        fadeInMs: 700,
        fadeOutMs: 600,
    },

    /**
     * The beach cold open (doc 15 A1-1, `BeachIntroScene`). Presentation,
     * not balance.
     *
     * `duskHour` is the New York civil hour the stage is lit at, through the
     * same keyframes as the town (`lighting.keyframes` above): 18:00 is most
     * of the way from the golden 16:00 frame to the violet 19:00 one, which
     * keeps a little warmth on the sun and the sand. A player with "always
     * daytime" on sees the beach in daylight, as they would the square.
     */
    beachIntro: {
        duskHour: 18,
        /**
         * Whole budget for the staging before the Partner's first line (the
         * hero and the Partner spawned, the fade up, the Partner's walk in).
         * Generous for slow machines, but bounded: a wedged render loop must
         * degrade the scene to its dialog-only form, never hang the story.
         */
        theaterDeadlineMs: 40_000,
        /**
         * The way off the beach (`planBeachExit`): each actor runs out in
         * its own row, one tile apart (the Partner on the side it already
         * stands on, Smeargle on the other), and they set off one after
         * another, so nobody crosses another's line or ends up on top of
         * them as the beach fades. The run is "go", at run speed; the walk
         * is the unanswered plea's, at a stroll.
         */
        exitLanePx: 24,
        exitRunStaggerMs: 200,
        exitWalkStaggerMs: 500,
        exitWalkSpeedPxPerSec: 72,
    },

    /**
     * Jirachi's Week (doc 68 §2.6). One day-scene per game day; days never
     * skip, so a player who stayed away comes back to the next day, and
     * Jirachi complains first when the gap reached `lateAfterDays` game days
     * ("I aged a whole century. Look at me."). Presentation only.
     */
    jirachiWeek: {
        lateAfterDays: 3,
    },

    /**
     * The front door (doc 40): loading screen → intro film → title screen.
     *
     * Every number here is presentation or a give-up bound; none of it is
     * balance, and none of it may become a gate. The caps in particular are
     * the rule that a slow CDN costs a player a bounded wait and then the
     * next screen — never an indefinite bar.
     */
    titleSequence: {
        /**
         * How long the intro `<video>` gets to reach `canplay` before the
         * loading screen gives up and goes to the title instead. It streams
         * (faststart mp4, ~4.7 MB for 19 s), so `canplay` needs its first
         * second or so, not the file; on a link that cannot manage that in
         * 5 s the film would stutter anyway. Was 8 s; a slow connection paid
         * all of it on every load (owner, 2026-10-03). Data-saver and 2G
         * links skip the film before waiting at all
         * (`shouldSkipIntroForNetwork`).
         */
        videoReadyCapMs: 5000,
        /** Bound on the font + translations waits — both are normally instant. */
        assetReadyCapMs: 8000,
        /**
         * How long the translation fetch waits for `version.json` before it
         * gives up on the cache-busting stamp and asks for the bare
         * `i18n/<lang>.json` — the URL every boot used before the stamp. The
         * file is a few hundred bytes on the same origin, so missing this
         * means the network is failing, and bootstrap is blocked meanwhile.
         */
        buildStampCapMs: 2000,
        /** Bound on warming the three front-door tracks to `canplaythrough`. */
        bgmReadyCapMs: 6000,
        /**
         * Per-file bound on BootScene's two loads (the CDN wordmark and the
         * menu frame). The pre-boot splash is on screen meanwhile, and a load
         * that misses it only means the inline wordmark or the drawn frame.
         */
        bootArtTimeoutMs: 3000,
        /** Title→menu fade, and the title BGM's fade-out. */
        fadeMs: 400,
        /**
         * The film ends through WHITE, and the title screen opens from the
         * same white: one continuous wash rather than a cut to black and a
         * second picture popping in. `fadeToWhiteMs` is the DOM layer's
         * plate coming up over the last frames; `titleFadeInMs` is the
         * title camera fading in from white on the other side. Both ride
         * the shared white-fade curve (`whiteFlash`, owner R9), and were
         * lengthened from 700 and 900 with it.
         */
        fadeToWhiteMs: 850,
        titleFadeInMs: 1100,
        /**
         * How long the boot's "press anything" waits before it shows. The
         * gesture handlers are live from the start; this only stops the words
         * flashing up for a frame where autoplay is allowed and playback
         * starts at once (desktop). Short enough that a phone, which always
         * needs the tap, barely notices.
         */
        gatePromptDelayMs: 350,
        /**
         * How long each of the boot gate's `play()` attempts (the film, or
         * the title loop) gets to start before the gate goes on without it
         * (iPhone audit F6). A stalled stream can leave `play()` pending for
         * good; both files are already warmed by then (`canplay`, or
         * `bgmReadyCapMs`), so a start that misses this is not coming.
         */
        playStartCapMs: 5000,
        /**
         * The front door's prompt (`front-door-prompt.ts`): one slow pulse,
         * steady at full alpha under reduced motion. It used to blink down
         * to 0.25 every 800ms, which over the boot's night blue is 2.2:1
         * (hub UI audit 2026-11-06). At `pulseMinAlpha` the white line still
         * reads at 4.5:1 or better on its outline over any background.
         */
        pulseMs: 2000,
        pulseMinAlpha: 0.75,
        /**
         * The prompt's on-screen floor in CSS px, above every other label's
         * `canvasTextMinCssPx`: the one line a player must read to get in.
         * A desktop draws it bigger than this already.
         */
        promptMinCssPx: 20,
        /** The "Skip ▸" hint appears this long into the film, not at 0. */
        skipHintDelayMs: 1000,
    },

    /**
     * The main menu's Play, and its Settings row's wait for the dex (report
     * #7220): how a press is answered while the game is on its way.
     */
    mainMenuPlay: {
        /** "Opening the game…" shows once a press has waited this long, so a fast Play does not flash it. */
        waitLineDelayMs: 300,
        /** How often one press starts over because the save, account or session moved under it, before it asks. */
        restarts: 3,
        /**
         * How long the steps after the cloud-save wait (`SAVE_SYNC.playWaitMs`)
         * may take before Play asks Try again or Close. They go on behind the
         * question, and enter the game if they finish first.
         */
        limitMs: 30_000,
    },

    /**
     * The boot's watchdog (2026-10-28). An edge that took 5-20s per file left
     * players on the loading screen for good, told nothing, and the owner
     * thought the server was down. Times are from navigation start, or from
     * the last Try again. `index.html`'s inline fallback and `main.ts` carry
     * their own copies (neither can afford this file); `boot-watch.spec.ts`
     * holds them equal.
     */
    /**
     * A UI blip the boot gave up on (`UiSfxService`, PMD-ONLINE-11): how many
     * times a session may fetch it again, on a press that found it missing.
     * Each is bounded by `bootWatch.fileTimeoutMs`.
     */
    uiSfxLateLoad: {
        attempts: 3,
    },

    /**
     * The roster's row push (`core/services/sync/roster-rows/`, doc 96 §6.1).
     * api-time takes 30 of these a minute and 240 an hour; at `gapMs` a page
     * sends at most 120, plus one with each save PUT.
     */
    rosterRows: {
        /** Changes in one `POST /pmd/roster/changes`: the contract's own maximum. */
        batchSize: 100,
        /**
         * How long a change waits for company before it is sent, so one act
         * that writes several documents (an id adopted: a delete and an
         * insert) is one batch, and one Pokémon written twice is one change.
         */
        settleMs: 5_000,
        /** …and never sooner than this after the last batch, unless a save PUT is about to go. */
        gapMs: 30_000,
        /**
         * How long a save PUT waits for the rows to be up to date. Past it
         * the PUT carries the roster the old way (unmarked), and the server
         * makes the rows from it.
         */
        putWaitMs: 2_000,
        requestTimeoutMs: 20_000,
        /** The waits after a batch that got no answer; the last one repeats. Coming back online cuts one short. */
        retryMs: [5_000, 15_000, 60_000, 300_000],
    },

    /**
     * Reopening the save after the browser closed it under the tab
     * (`save-database-reopen.ts`, PMD-ONLINE-G: iOS does it to a background
     * tab).
     */
    saveReopen: {
        /**
         * How long the tab waits, once visible, before opening the closed
         * connections again. iOS closes every collection's connection in one
         * burst (some twenty), and opening the first while the rest are still
         * closing would only mean opening them twice.
         */
        settleMs: 250,
        /**
         * How long the open waits for one small read of every collection
         * (`SaveReopen.unreadable`) before it goes on without the answer. A
         * healthy read takes milliseconds, and a file the browser cannot open
         * says so at once; this only keeps a read that never answers from
         * holding the boot.
         */
        firstReadMs: 5_000,
        /**
         * The bound on the whole reopen: opening the connections and reading
         * every collection to check it. A healthy one is well under a second
         * on a phone; past this the save is treated as closed and the Reload
         * prompt goes up, rather than holding every write for good.
         */
        timeoutMs: 15_000,
    },

    /**
     * A live read of the save that failed (`retryFailedRead`) is made again
     * after `firstMs`, then twice as long each time, up to `maxMs`.
     */
    saveReadRetry: {
        firstMs: 1_000,
        maxMs: 30_000,
    },

    /**
     * A newer build asking the other tabs for the save before it migrates it
     * (`save-handover.ts`).
     */
    saveHandover: {
        /**
         * How long the opening tab listens for an answer. Every returning
         * player waits it once per deploy that bumps a schema, most with no
         * other tab, so it is short. A tab too busy to answer in it is told
         * by the delete of its database instead, as before.
         */
        answerMs: 400,
        /**
         * How long a tab that answered may take to write what it holds and
         * close: a handful of IndexedDB writes, so well under a second unless
         * the tab's timers are throttled in the background.
         */
        letGoMs: 4_000,
    },

    /**
     * The save deleted by the browser while the game opens it
     * (`save-database-deleted.ts`). Its queries and its close may never
     * settle once the storage is gone, so the open bounds both rather than
     * leave the player on a dead title screen with no dialog (deploy run
     * 48169425582, `save-deleted-mid-open.spec.ts`'s `during` case).
     */
    saveDeletedMidOpen: {
        /**
         * Once the deletion is heard, how long the open may still take to
         * end by itself (failing with the browser's own error, or finishing
         * on storage that is no longer the save) before it is given up as
         * deleted.
         */
        openGraceMs: 3_000,
        /**
         * How long closing a database the open will not play on may take.
         * RxDB's `close()` never settles when a step of its teardown rejects
         * (`closeSaveDatabase`); past this its name is released by hand.
         */
        closeTimeoutMs: 5_000,
    },

    bootWatch: {
        /** "Still loading. This can take a little longer after an update.", with progress. */
        slowAfterMs: 8_000,
        /** …and Try again / Reload beside it. */
        stuckAfterMs: 30_000,
        /** How often the notice re-reads the clock. */
        tickMs: 500,
        /**
         * Per-file bound on the loading screen's own downloads (the UI blips,
         * the menu painting, the title poster): a request that hangs past it
         * is abandoned and retried, instead of holding the bar for good. It is
         * the XHR's TOTAL time, so it is sized for the biggest of them (the
         * painting, a few hundred KB) on a slow link that is still delivering.
         */
        fileTimeoutMs: 30_000,
        /** Gaps before each retry of a boot file, a language pack or an app chunk. */
        retryDelaysMs: [1_000, 3_000, 9_000],
        /**
         * How long a language pack's request (bootstrap waits for it) may go
         * silent, no headers and no bytes, before it is retried. Silence, not
         * total time: a slow pack that is still arriving is never cut off.
         */
        packTimeoutMs: 15_000,
        /**
         * The backstop on any one loading-screen step: past it the boot goes
         * on without whatever that step was waiting for. Above every step's
         * own bound, so it only ever catches a step that has none.
         */
        stepLimitMs: 180_000,
    },

    /**
     * The device-local store of the player's own stories (doc 90 §6, §8),
     * `pmd-player-stories`. Each pack is already held to
     * `SCENE_PACK_LIMITS.packBytes` (256 KiB) by the contract; these bound
     * the stores as a whole, checked inside the write's own transaction so
     * two tabs cannot both squeeze under them.
     */
    playerStories: {
        /** Every pack's canonical JSON, summed: 64 packs at the contract's ceiling. */
        packStoreBytes: 16 * 1024 * 1024,
        /**
         * The problems a refused import lists under its reason (doc 90 §7,
         * PS-10); past this it says how many more. A hostile file can hold
         * thousands, and a list that long reads as nothing at all.
         */
        importProblemsShown: 20,
        /** Every picture's re-encoded PNG, summed (doc 90 §6: 32 MiB in the store). */
        imageStoreBytes: 32 * 1024 * 1024,
        /**
         * A picked picture file's largest size (doc 90 §6 step 1): anything
         * bigger is refused from `File.size`, before a byte is read.
         */
        pictureFileBytes: 4 * 1024 * 1024,
        /**
         * The most pixels a picked picture may claim in its own header before
         * it is decoded (PS-11). A 4 MiB PNG of one color can claim a
         * 30,000 by 30,000 canvas, which a phone's tab dies decoding; a 48
         * megapixel phone photo (8064 by 6048) is the largest real one.
         */
        pictureDecodePixels: 50_000_000,
        /** How long one picture's decode and re-encode may take before it is called undecodable (PS-11). */
        pictureReencodeMs: 15_000,
        /**
         * The silence a converted Keeper scene holds where its fight was,
         * before the flash that cuts to "after the battle" (doc 90 §1.6,
         * `keeper-to-pack.ts`).
         */
        keeperFightCutMs: 1200,
        /**
         * A whole tile on a painted stage, in the painting's own pixels (doc
         * 90 §1.4, `painted-anchors.ts`): how far a `step` moves a body. A
         * Pokémon sprite is drawn at the painting's scale, about one and a
         * half of these tall, so a step reads as a body's width.
         */
        paintedTilePx: 20,
        /** A cast member stepping on or off a painted stage: its fade (Reduce motion: a cut). */
        paintedEnterMs: 300,
        /** A painted stage coming up, or the next scene's taking its place. */
        paintedStageInMs: 600,
        /** The last painted stage lifting at the sitting's end, back to the room. */
        paintedStageOutMs: 700,
        /** A `{ black }` over a painted stage, down and back up. */
        paintedBlackInMs: 700,
        paintedBlackOutMs: 900,
        /** `{ white }`: the fade to white, and back (a Keeper scene's own lengths). */
        paintedWhiteInMs: 1600,
        paintedWhiteOutMs: 900,
        /** A `{ music }` crossfade, and the room's own track coming back after. */
        musicFadeMs: 900,
        /** A cameo's glide when its direction names no length. */
        cameoGlideMs: 4000,
        /**
         * A whole tile on a map stage, in world px (doc 90 §1.4, PS-6,
         * `map-anchors.ts`): how far a `step` moves a body there. The town's
         * maps are authored on 1, 8, 16 and 24 px grids, so the step is the
         * walker's own body (16 px wide, `walker-body.ts`), the same on all.
         */
        mapTilePx: 16,
        /** A cast member stepping on or off a map stage: its fade (Reduce motion: a cut). */
        mapEnterMs: 300,
        /**
         * The longest one `{ walk }` on a map stage may take before the story
         * goes on (the walk is left to finish): a route round the square's
         * far side is about 1,200 px, 17 s at the walk's 72 px a second.
         */
        mapWalkDeadlineMs: 20_000,
        /**
         * The scene editor's autosave (doc 90 §4.4, 2.2.1): this long after
         * the last edit, the draft is written if the contract accepts it.
         * Typing a line saves once the player stops, not on every key.
         */
        editorAutosaveMs: 800,
        /** Undo steps the scene editor keeps (doc 90 §4.2); the oldest goes first. */
        editorUndoSteps: 200,
        /**
         * A story shown to the party (doc 90 §9, PS-12). The host asks the
         * party and waits this long for each guest's Watch or Not now; one
         * that has not answered by then (a build without the channels, a
         * player away from the keys) is not watching, and the sitting starts
         * with whoever said Watch. The host may start sooner.
         */
        partyOfferMs: 30_000,
        /**
         * A guest who said Watch waits this long for the story itself, and
         * then for the host's start, before giving up on the sitting.
         */
        partyPackWaitMs: 20_000,
        /** The host says again where its sitting has got to this often, for a guest that missed a phase. */
        partyPhaseResendMs: 3_000,
        /**
         * A guest held at a scene or a choice until the host's stream gets
         * there (`sceneWaitNotice`'s bound): after this, the notice offers
         * Stop watching.
         */
        partyWaitLeaveAfterMs: 20_000,
    },

    /**
     * A screen notice (`ScreenNoticeService`, owner 2026-11-30: Auto's
     * step-down line sat under the chat). One at a time, placed clear of
     * everything that wears `data-screen-notice-avoid`.
     */
    screenNotice: {
        /**
         * How long a notice stays up on its own. The count stops while the
         * pointer is over it, focus is in it or a dialog is open (WCAG 2.2.1),
         * and starts again in full when all three have gone.
         */
        showMs: 10_000,
        /** The gap, real CSS px, from the safe screen edges and from every box it avoids. */
        marginPx: 12,
    },

    /**
     * On Auto, a touch on a control brings the touch buttons back once its
     * click is over (`TouchDeckService`). A touch that ends with no click (a
     * drag, a scroll) waits this long for one.
     */
    touchDeckTapSettleMs: 300,

    /**
     * The "Show buttons" button a tap offers while the touch buttons are
     * hidden by their shortcut (`TouchButtonsShortcutComponent`, owner
     * 2026-12-23). Its gaps are `screenNotice.marginPx`.
     */
    showTouchButtons: {
        /** How long it stays after the last tap. Focus in it stops the count (WCAG 2.2.1). */
        showMs: 5000,
        /** How long it takes to fade after that; a tap or focus brings it back. */
        fadeMs: 400,
    },

    /**
     * The player counter (#3524): the heartbeat that says "I am playing",
     * the "1,234 rescue teams · 37 playing now" counts on the title and
     * in the Zosma row, and the square's "37 playing now" badge
     * (`PresenceHeartbeatService`, `PopulationService`).
     */
    presence: {
        /** One heartbeat this often after the title screen, and one at once. */
        heartbeatIntervalMs: 60_000,
        /** A tab hidden this long stops beating until it is shown or focused again. */
        hiddenPauseAfterMs: 2 * 60_000,
        /** The counter is re-read this often while it is on screen and the tab is visible. */
        populationPollMs: 60_000,
        /** An online count below this is left out of the counts and the square's badge. */
        liveCountShownFrom: 3,
        /**
         * The square's "37 playing now" badge (owner 2026-11-03): up this long
         * once the square is seen, then a fade (none under reduced motion).
         */
        hubOnlineBadge: { shownMs: 5_000, fadeMs: 800 },
        /** A heartbeat, an install or a count that has not answered by then has failed. */
        requestTimeoutMs: 8_000,
    },

    /**
     * The player's online standing (`PlayerNoticesService`): what admins told
     * them, and whether a ban is in force. Read at every account session's
     * start and then this often while the tab is visible; a hidden tab stops
     * reading at once and reads again the moment it is shown. A notice is
     * rare and never urgent to the second, so the poll is slow.
     */
    playerNotices: {
        pollIntervalMs: 5 * 60_000,
        /** A read or an acknowledgement that has not answered by then has failed. */
        requestTimeoutMs: 8_000,
    },

    /**
     * The planned restart notice (`ServerNoticeService`): what the presence
     * heartbeat's `X-PMD-Notice` announces, on screen as "Server restart in
     * about 5 minutes" and then "Server restarting now".
     */
    serverNotice: {
        /**
         * How long past its expected end (`startsAt + seconds`) a notice the
         * tab still holds stays up, for a restart that overruns: api-time
         * keeps the stored notice two minutes past the end as well.
         */
        graceMs: 120_000,
        /** How often the minutes are re-read, and the end checked, while a notice is held. */
        tickMs: 15_000,
    },

    /**
     * The device report (`X-PMD-Device`, `DeviceReportService`): what a
     * signed-in player plays on, riding on a signed-in `/pmd` request the
     * game already makes. api-time's README asks for one at session start
     * and at most one every 30 minutes after.
     */
    deviceReport: {
        /** After a report the server recorded, the next waits this long, then rides the next signed-in `/pmd` request. */
        intervalMs: 30 * 60_000,
        /**
         * The report waits this long at most for `navigator.userAgentData`'s
         * platform version (asked at boot, normally answered long before),
         * then goes without it. `navigator.storage.persisted()`, read at the
         * report, has the same bound.
         */
        platformVersionWaitMs: 500,
    },

    /** The service worker's update checks (doc: CLAUDE.md "Offline app shell"). */
    appUpdate: {
        /** A long session asks for a new deploy this often, and on every return to the tab. */
        checkIntervalMs: 15 * 60_000,
        /**
         * A static page the stale worker answered with the game
         * (`StaticPageHandoffComponent`, #5123) waits this long at most for
         * the worker to fetch and activate the newest version before its one
         * reload, which goes ahead either way.
         */
        handoffTimeoutMs: 4_000,
        /**
         * The worker registers once the app is stable, or after this long at
         * most (Angular's `registerWhenStable:30000`), so its prefetch never
         * competes with the boot's own downloads (`worker-registration.ts`).
         */
        registerWithinMs: 30_000,
        /**
         * A worker failure's report says the storage quota is full when
         * `navigator.storage.estimate()` puts usage at this share of it or more.
         */
        quotaFullShare: 0.9,
        /**
         * Reload pressed while the worker is being taken away waits for the
         * unregister and the cache deletes, so the old worker cannot answer
         * the navigation, but never longer than this (`AppUpdateService.reload`).
         */
        reloadWaitMs: 5_000,
        /**
         * An old tab that met a missing chunk saves before it reloads itself
         * (`AppUpdateService.reloadForStaleBuild`, PMD-ONLINE-7), but never
         * waits longer than this for the save: the reload goes ahead.
         */
        chunkReloadSaveMs: 3_000,
        /**
         * Reload now pressed in the update window waits this long at most for
         * the save. Past it the player is told it could not be stored, and
         * nothing reloads (`AppUpdateWindowService`).
         */
        windowSaveMs: 10_000,
        /**
         * A waiting update looks this often for a moment a reload would spoil
         * nothing, and puts its window up at the second one in a row, so it
         * never lands between two of the town's own dialogs.
         */
        quietCheckMs: 2_000,
        /** With no connection to reload over, the window waits this long before it looks again. */
        offlineRetryMs: 30_000,
        /** An update put off with Later asks again after this long. */
        askAgainMs: 30 * 60_000,
    },

    /**
     * The story score (`story-score.config.ts`, owner R20): how a beat's
     * music comes in when its scene starts, how a cue comes in mid-scene, and
     * how the map's own track comes back after.
     */
    storyScore: {
        /** A scored track (an opening or a cue) fades in over this long, ms. */
        fadeInMs: 1_500,
        /** …while the track it replaces fades out over this long, ms; a `silence` opening fades the map's out the same. */
        crossfadeMs: 900,
        /** The map's own track comes back over this long, ms, when the scene ends. */
        restoreMs: 1_200,
    },

    /**
     * Ambient beds (`AmbienceService`, owner R21 point 33): the sea at the
     * Landing, the lake at Whiscash Pond. Each loop's own level is its row in
     * `ambience-registry.ts`; these are how it comes and goes.
     */
    ambience: {
        /** A loop swells in over this long, ms: on arrival, after a scene, when the pond opens. */
        fadeInMs: 2_500,
        /** …and ebbs out over this long before it pauses, ms: a leave, the pond closing. */
        fadeOutMs: 1_200,
        /**
         * The place's music (a library ambience track) crossfades in over the
         * scene's own track for this long, ms, and back out when the place's
         * last claim goes.
         */
        musicCrossfadeMs: 1_500,
        /**
         * Under a theme or a cutscene's track a loop ducks to this share of
         * its level and stays there (owner 2026-11-28: "quiet/subtle
         * underneath a sudden theme/cutscene music would be fine as a
         * transition"). 0.3 is about 10 dB down: the wash still reads, the
         * music is the thing heard.
         */
        duckLevel: 0.3,
        /** The duck takes this long, ms: quick enough to clear the way for a sudden theme. */
        duckMs: 900,
        /** …and the loop comes back up over this long, ms, once that music ends. */
        riseMs: 2_500,
        /**
         * A loop with a `seamMs` starts its next pass under the end of this
         * one, on a second element: an element's own `loop` goes silent for
         * 26 ms at the wrap (recorded in Chromium, 2026-12-30), which is a
         * tick in a steady wash. The beach's waves cross over this long, ms.
         */
        wavesSeamMs: 1_500,
    },

    /**
     * The music catalog's picker (`pickTrack` in `music-catalog.ts`,
     * docs/design/music-catalog.md): how much likelier a track the owner
     * marked a favorite is than any other track of the same use, and how many
     * of the most recently played tracks it skips while the use has others.
     */
    musicPick: {
        /** A favorite's weight in a use's draw (owner 2026-11-28: favorites play "more often"). */
        favoriteWeight: 3,
        /** Every other track's weight. */
        otherWeight: 1,
        /** The last this-many played tracks are skipped while the use has another; the very last always is. */
        recentWindow: 3,
    },

    /**
     * A track whose file cannot loop on its own seam (`loopSeam` in
     * `music-registry.ts`): `MusicService` starts the next pass `leadMs`
     * before the file ends, fades it in over `fadeInMs` (0: at full level)
     * and fades the ending pass out over `leadMs`. Measured on the owner's
     * originals as uploaded (2026-11-29, both 75.05 s).
     */
    musicLoop: {
        /**
         * Night Town plays to its last sample (about -22 dB RMS) and steps
         * straight to its first (a jump of ~8,800 between two samples where
         * the track's 99th percentile is ~1,000): a click on a native loop.
         * A quarter-second crossfade covers the step and keeps the music
         * box's pulse.
         */
        nightTown: { leadMs: 250, fadeInMs: 250 },
        /**
         * Sacred Shrine fades out from 71 s (-24 dB) to silence at 74.4 s.
         * The next pass starts at full level at 72.5 s, under a tail already
         * at -38 dB, so the opening's attack is kept and nothing dips.
         */
        sacredShrine: { leadMs: 2500, fadeInMs: 0 },
        /**
         * Wayfarer's Rest (217.2 s) fades out from 211 s, and its opening
         * takes a second to rise. The next pass starts at 212.7 s, so its first
         * notes arrive while the last ones still ring: the join never gets
         * quieter than the opening's own soft bars. No two places inside the
         * song share a pulse, so it cannot jump back mid-song.
         */
        wayfarersRest: { leadMs: 4500, fadeInMs: 0 },
        /**
         * Realm of Sovereign Grimoire stops mid-phrase, 157.503 s after its
         * opening theme comes back. The file is cut so that the return runs
         * into the opening in the near-silence before a downbeat, and then
         * goes on for five seconds: from 29.5 s and from 187 s it holds the
         * same samples. These two points (`loopPoint`) sit inside that copy.
         */
        sovereignGrimoire: { startS: 31.283, endS: 188.786 },
        /** The beach's song (125.92 s): the opening comes back at 109.12 s, and the two points are the same music (correlation 0.993). */
        beachAtDusk: { startS: 7.8, endS: 116.92 },
        /** The next pass is warmed (a second element buffering the file) this long before its seam. */
        warmMs: 10_000,
        /**
         * The seam's timer is set once the pass is this close to it, from a
         * `timeupdate` (which fires every 15-250 ms), so it lands on the
         * millisecond rather than on the event's cadence.
         */
        armMs: 1_000,
        /**
         * A track that loops inside its file (`loopPoint`, 270-odd of them,
         * measured by `pnpm run measure:music-loops`): the next pass plays
         * from the top of the file, muted, until it reaches the joining point
         * just as the playing pass reaches the leaving point, and the two
         * trade places. Muted from the top and never sought: the library's
         * MP3s have no seek table, so a seek lands off by up to a frame.
         */
        points: {
            /** The least music played muted before a join, where the file has it: time to start and line up. */
            leadMs: 2_000,
            /** The two passes trade places over this long. They are the same music, so nothing dips. */
            crossfadeMs: 120,
            /**
             * The muted pass is corrected when it is further off than this.
             * Not less: recorded in Chromium (2026-12-24), a pass left alone
             * lands 1-8 ms off, `currentTime` itself is only good to about
             * 10 ms, and correcting smaller errors made them larger.
             */
            toleranceMs: 12,
            /** One correction: the muted pass runs fast or slow for this long, then at 1 again. */
            alignMs: 400,
            /** Further off than this (the tab slept, the network stalled), it is sought into place instead. */
            alignMaxMs: 300,
            /** A piece with an ending starts over under its tail when the ending holds at least this much quiet. */
            tailMinMs: 350,
        },
    },

    /**
     * A town map's night or dusk track (`DistrictDescriptor.nightBgm`, the
     * square and the base camp; `duskBgm`, Evensong's tower): how often a
     * standing map checks the lighting clock's phase, and the crossfade when
     * its phase begins or ends under the player.
     */
    nightMusic: {
        checkMs: 5_000,
        crossfadeMs: 2_000,
    },

    /** The song at home (`HomeSongService`): the crossfade to one just chosen. Short, so a press is heard. */
    homeSong: { crossfadeMs: 600 },

    /** Casino: carried Poké only. Multipliers return the stake as well as winnings. */
    casino: {
        // Lost starts/results cannot strand a wager indefinitely (also used on reload).
        sparPoolLifetimeMs: 15 * 60 * 1000,
        minBet: 10,
        // Owner, 2026-09-29: "coin toss and blackjack should allow you to bet
        // a lot more". Still capped by what the player carries (`betCap`).
        maxBet: 50_000,
        // The stake grain stays 10 at every size: large stakes are reached by
        // the quick-bet buttons below, not by 5,000 slider steps.
        betStep: 10,
        defaultBet: 100,
        /** The fixed quick-bet presets beside Max, ½ and ×2 (doc 34 §Limits). */
        quickBets: [100, 1_000, 10_000],
        // Spar pools keep the old ceiling: `isSparWager` validates PEER wagers
        // with it, so raising it is a wire change between game versions.
        sparMaxBet: 1000,
        headsChance: 0.5,
        // Presentation only: the result is saved before either flip starts.
        coinFlipMs: 1400,
        coinFlipReducedMs: 180,
        coinReturn: 2,
        winReturn: 2,
        blackjackReturn: 2.5,
        pushReturn: 1,
        lossReturn: 0,
        target: 21,
        dealerStand: 17, // stands on soft 17 too
        decks: 1, // fresh shuffle before every round; never reshuffle mid-hand
        openingCards: 2,
        maxHands: 2, // one split, no resplitting
        doubleMultiplier: 2,
        splitAceDraws: 1, // then automatically stand
        dealMs: 220,
        holeFlipMs: 300,
        ranks: 13,
        suits: 4,
        faceValue: 10,
        aceHigh: 11,
        aceLow: 1,
        /**
         * The table's layout, in AUTHORED px (the dialog pane zooms them).
         * Both games have to fit the frame's height cap without scrolling,
         * and that cap is only ~331 authored px on a 1080p screen and ~276 on
         * a landscape phone (`UI_DIALOG_HEIGHT_FRACTION`) — the old fixed
         * 60px cards and 112px coin stage needed 476 and 343 (owner,
         * 2026-09-23: "the dealt cards are below the fold").
         */
        layout: {
            // Cards are this share of the frame's height cap, clamped: 48px
            // at 1080p, 55 at 1440p, 60 at 4K, the 40px floor on a landscape
            // phone — where a settled split (three hands, two-line results)
            // is the tallest the table gets and fits with ~5px to spare.
            cardHeightShare: 0.145,
            cardMinPx: 40,
            cardMaxPx: 60,
            cardAspect: 0.7, // the authored 42x60 card
            // Each card after the first slides this share of a card width
            // under its neighbour, rank corner left showing — a fanned hand.
            cardFanOverlap: 0.4,
            // 3x the 16px coin art; the toss rises by the arc and lands on
            // the floor, and the stage is exactly those three tall.
            coinPx: 48,
            coinArcPx: 24,
            coinFloorPx: 4,
        },
    },
    /** Ignore neutral stick noise when choosing prompt glyphs. */
    inputDeviceDeadzone: 0.15,
    /**
     * A page-turn button (LT/RT by default) counts as pulled at this much
     * travel and released below the second number (`DialogPageInputService`).
     * Read off the analog VALUE, not the browser's `pressed` bit: that bit is
     * the browser's own threshold with no hysteresis, so a trigger resting
     * near it chattered a page per flicker, and a pad whose `pressed` never
     * rose never paged at all. The gap between the two is what stops a
     * half-pulled trigger from turning pages on its own.
     */
    dialogPagePullPress: 0.5,
    dialogPagePullRelease: 0.25,
    /** A held page button: first repeat after this long, then every `dialogPageRepeatMs`. */
    dialogPageRepeatDelayMs: 450,
    dialogPageRepeatMs: 220,
    /**
     * The dungeon HUD's quick item strip (doc 86 §4): the quick slots, then
     * the rest of the bag, a page at a time. A mouse wheel or a trackpad
     * over it turns ONE page per gesture: a wheel event less than this long
     * after the last one is the same gesture (a trackpad's inertia sends
     * dozens), so it turns nothing and keeps the gesture open.
     */
    quickBarWheelGapMs: 180,
    /** A touch swipe over the strip turns a page once it travels this far sideways (CSS px). */
    quickBarSwipeMinPx: 24,
    /**
     * A touch or pen swipe over a paged list (a cursor list, an icon grid)
     * turns ONE page once it travels this far sideways, and further sideways
     * than up or down (`shared/lib/input/drag-page.ts`, doc 29 R2). CSS px
     * measured in VIEWPORT px: `clientX` and `clientY` are viewport
     * coordinates even inside a zoomed CDK pane or the transformed overlay
     * wrapper, so this is the same distance under the finger at every UI size.
     */
    listDragPageMinPx: 24,
    /**
     * A mouse wheel or a trackpad over a paged list (a cursor list, an icon
     * grid: the bags, storage, the shops) turns ONE page per gesture
     * (`shared/lib/input/wheel-page.ts`, Discord QoL request 2026-12-18): a
     * wheel event less than this long after the last one is the same gesture
     * and turns nothing. The quick item strip's `quickBarWheelGapMs`, for the
     * same reason.
     */
    listWheelGapMs: 180,

    /**
     * Applied to all regular enemy outgoing damage vs player/allies, by the
     * attacker's LEVEL (`enemyDamageScalarFor`): the first row whose
     * `maxLevel` is at or above it. A story boss reads bossDamageScalar and a
     * raid boss raidBossDamageScalar instead (`applyEnemyDamageTuning`).
     * 2026-07-15 rebalance: 0.65 → 0.8; 2026-09-27 owner playtest: 0.8 →
     * 0.9 — walking regen (naturalRegen) came
     * back, so between-fight attrition is largely recoverable; regular
     * floors were trivial next to on-curve bosses ("Lv15 Piplup destroys
     * Western Cave mobs, boss feels right"). Mob pressure has to land
     * DURING fights now that HP recovers between them.
     * 2026-12-13, the measured retune after Explorers of Sky's move draw
     * (#6025, docs/audit/wild-move-variance.md §8): the draw gives the
     * regular attack 40-53% of a wild Pokémon's turns and a drawn move that
     * cannot reach no attack at all, so deeper wild Pokémon lost most of
     * their pressure (the probe team's mean floor on Lush Prairie went from
     * about 10 to 20 of 20). Up to Lv 15, the opening dungeons, stays 0.9:
     * the draw barely moved them. Lv 16-50, the rows are the median of
     * what each sampled dungeon needed to reach its own pre-draw floor in
     * `pnpm sim:wild-moves`. Lv 51 and up stayed 0.9 at first (owner
     * 2026-12-13, option B), while the sims asked for ×2; on 2026-12-20 the
     * owner met them halfway at 1.4 rather than wait for a playtest.
     * A row keys on the attacker's level rather
     * than the dungeon's so the damage calculator, which has no dungeon,
     * works a hit out the same way; a floor's level runs from its DL to
     * DL + 4, so a row's level is roughly a dungeon level.
     */
    enemyDamageScalarByLevel: [
        { maxLevel: 15, scalar: 0.9 },
        { maxLevel: 35, scalar: 1.2 },
        { maxLevel: 50, scalar: 1.5 },
        { maxLevel: Infinity, scalar: 1.4 },
    ] as readonly { readonly maxLevel: number; readonly scalar: number }[],
    /**
     * Extra multiplier when the attacking move's PMD range is beyond melee
     * (front-2, front-10, front-10-piercing, room…). Compounds with the scalar.
     * Regular enemies only: bosses and raid bosses skip it.
     * 0.75 → 0.85 (2026-07-15, same regen rebalance).
     */
    enemyRangedPenalty: 0.85,
    /**
     * Enemies may not use moves above this base power until the given
     * dungeon level (DL). Prevents lvl-8 Zubat spamming Sludge Bomb variants.
     */
    /**
     * A wild Pokémon's move draw (owner 2026-12-09, phase 2 of
     * docs/audit/wild-move-variance.md; `EnemyAI.eosMoveDraw`). Each move it
     * can use weighs its own Explorers of Sky AI weight and the regular
     * attack weighs `enemyRegularAttackWeights[n]` for `n` usable moves, in
     * ONE draw.
     *
     * The regular attack's row is Explorers of Sky's own
     * `AI_REGULAR_ATTACK_WEIGHTS` = { 100, 20, 30, 40, 50 } (pret/pmd-sky
     * `src/dungeon_ai_parameters.c`). EoS gives each MOVE its own weight
     * (`GetMoveAiWeight`, the move data's `ai_weight` byte), which is
     * `PMD_MOVE_AI_WEIGHT` (`eosMoveAiWeight`, sourced 2026-12-12, §7 of
     * that doc): 10, 15, 20, 25 or 30 for every Generation I-IV move.
     * `enemyMoveAiWeight` is the weight of a move that table does not have,
     * which is every move after Generation IV, since EoS has none of them.
     * 20 is the middle of the table's range (and of the 10-30 the Rescue
     * Team AI notes give), and the flat weight every move had before the
     * table: a Pokémon with four such moves draws each 15% of the time and
     * its regular attack 38%.
     */
    enemyMoveAiWeight: 20,
    enemyRegularAttackWeights: [100, 20, 30, 40, 50] as readonly number[],
    enemyMoveBpCapByDL: [
        { maxDL: 10, bpCap: 40 },
        { maxDL: 25, bpCap: 60 },
        { maxDL: 50, bpCap: 80 },
        { maxDL: 100, bpCap: Infinity },
    ],
    /** Boss multipliers (design doc 03) */
    bossHpMultiplier: 3.0,
    /**
     * Added to bossHpMultiplier per team member beyond the leader (allies
     * present + multiplayer peers on the boss floor at spawn) — more bodies
     * means more damage per boss turn, so the wall grows with the crowd.
     */
    bossHpPerExtraMember: 1.5,
    /**
     * A mochi-bound mini-boss (doc 70 §8.1, `floor-encounter.ts`): a few
     * levels over the floor it stands on, and this much tougher. Not a
     * guardian: one body on a normal floor, so far less than
     * bossHpMultiplier, and the same on every client of a party (no
     * per-member scaling, which would split a kill-mirrored fight).
     */
    storyMiniBossLevelBonus: 3,
    storyMiniBossHpMultiplier: 2.5,
    /** How close (tiles, Chebyshev) the leader comes before a floor encounter speaks. */
    storyEncounterReachTiles: 3,
    /**
     * The dungeon's walk-up prompt (owner 2026-12-02: "show a prompt you can
     * click when near enough"): `[E] Talk to …` over a mission client or a
     * Secret Bazaar keeper from this many tiles (Chebyshev), and a `!` over
     * them from `dungeonTalkMarkerTiles` once their tile has been seen.
     */
    dungeonTalkPromptTiles: 2,
    dungeonTalkMarkerTiles: 7,
    /** A3-5c: how long the dreaming star waits for the player's wave before the Partner waves. */
    storyStarWaveWaitMs: 5000,
    /**
     * Boss damage skips the ranged penalty, but NOT at raw calc: 1.0 with a
     * real kit two-shot on-curve players (level-10 Zapdos vs level-9
     * starters). Tune this separately from the mob scalar when boss damage
     * feels off.
     */
    bossDamageScalar: 0.8,
    /**
     * On top of bossDamageScalar, a named attack kit's body whose hits are
     * eased (`bossAttackKitDamageScale`, `BossDef.attackKit`), by species;
     * anybody else is 1. Deoxys's Attack Forme at Meteor Cave (owner
     * 2026-12-24): its Knock Off and Psyshock took 80% of a usual team
     * member's HP a hit on average, and take about 55% with this (doc 03 §1).
     */
    attackKitDamageScale: { 'Deoxys-Attack': 0.69 } as Readonly<Record<string, number>>,
    /**
     * Bosses read from their own BP cap (never below the mob tier cap):
     * the mob cap exists to stop lvl-8 Zubats spamming Sludge Bomb, but a
     * guardian using its 40-BP filler forever is why Articuno tickled.
     * 60 keeps early guardians at Shock Wave-class moves, not Discharge.
     * Articuno's, Moltres's and Mewtwo's kits are not picked under it: their
     * dungeons hold them to their level kit (`levelKit` in the dungeon
     * registry, the moves their modern level-up list teaches by their level;
     * owner 2026-12-06 and 2026-12-09), Mewtwo to its Explorers one
     * (`WESTERN_CAVE_MEWTWO_KIT`, 2026-12-16).
     */
    bossMoveBpCap: 60,
    /**
     * Boss AI variety (doc 03 §1): when a boss stands at range with a move
     * it CANNOT use from here (a melee/short-range move needing it to close
     * the gap), this is the per-turn chance it approaches instead of
     * sniping the same ranged move again. 0 = always snipe (the old
     * Articuno-spams-one-move behavior); 1 = always close. When ALL its
     * moves already reach the player, it never approaches (nothing to gain).
     */
    bossApproachChance: 0.5,

    // ─── Weekly raids (raid-config) ───
    /**
     * Levels a raid's floor ramp climbs from its first floor to its last
     * (`enemyLevelForFloor`'s span), on top of RAID_DUNGEON_LEVEL. The boss
     * sits RAID_BOSS_LEVEL_BONUS above the top of it.
     */
    raidLevelSpan: 8,
    /**
     * Raid bosses are a different class of wall from story guardians. The
     * base multiplier is what a SOLO player faces; every extra body on the
     * floor adds raidBossHpPerExtraMember on top, so a full party fights a
     * genuinely bigger boss rather than melting the solo one N times faster.
     */
    raidBossHpMultiplier: 8.0,
    raidBossHpPerExtraMember: 4.0,
    /** Above the story boss's bossDamageScalar (0.8) — a raid should threaten a prepared team. */
    raidBossDamageScalar: 0.85,
    /** Raid bosses reach for their real kit, not a guardian's filler tier. */
    raidBossMoveBpCap: 95,
    /**
     * Raid mechanic — enraged phase. Below this HP fraction the boss's
     * damage is multiplied by raidBossEnrageDamage, so a long fight gets
     * genuinely dangerous at the end instead of safely grinding down.
     */
    raidBossEnrageAtHpFraction: 0.3,
    raidBossEnrageDamage: 1.4,
    /**
     * Raid mechanic — stat reset (owner 2026-12-03). A co-op team can stack
     * Helping Hand and Attack / Sp. Atk boosts on one teammate until a single
     * hit takes a raid boss's bar in chunks. Boosts are not nerfed; instead a
     * raid boss answers them with Haze's effect (`EnemyAI.raidStageReset`)
     * when a foe Haze reaches carries at least this many POSITIVE Attack plus
     * Sp. Atk stages over neutral (steps on the 0–20 scale: three Helping
     * Hands, or three Swords Dances, at EoS's counts). Never below it, so
     * nobody boosted means no reset.
     */
    raidBossResetStageThreshold: 6,
    /**
     * Engine turns after a reset before the raid boss may reset again, so it
     * answers a stack rather than spending every turn on Haze. The team gets
     * that window to re-boost and strike, which is the counterplay to learn.
     */
    raidBossResetCooldownTurns: 8,
    // ─── Marowak Dojo (dojo-config) ───
    /**
     * Tickets paid for a won bout — the dojo's currency, EARNED in the
     * training mazes and spent on sparring (and on prizes as they land).
     * Deliberately small next to the daily cap: the cap is what a day can
     * earn, this is what one fight is worth, and the gap is how many fights
     * a day is (six).
     */
    dojoTicketsPerWin: 2,
    /**
     * Tickets paid for a LOST or DRAWN bout (owner's call, 2026-09-28, doc 25
     * §5.3): nobody walks off the mat empty-handed, and nobody is punished
     * for losing to a friend — but it stays below dojoTicketsPerWin, so the
     * challenge is still in winning and throwing a fight is never the better
     * farm. Same daily cap as a win. Walking out (Rest in a maze, Leave in a
     * spar) is a forfeit, not a loss, and pays nothing: a loss that costs one
     * click would reach the cap faster than winning does.
     */
    dojoTicketsPerLoss: 1,
    /**
     * Daily ceiling on tickets EARNED (doc 25 §5), and nothing else. One
     * ledger, one cap: everything that costs a ticket spends the balance
     * these wins produce (shared/lib/records/dojo-tickets.ts), so neither
     * the mazes nor sparring can be farmed past it by alternating with the
     * other. 12 is six fights at dojoTicketsPerWin — change them together or
     * the arithmetic above stops being true.
     *
     * It used to be an earn cap on one counter AND a spend cap on a second,
     * unrelated counter, which is why two screens both said "12" while
     * reading different numbers. It has one meaning now.
     */
    dojoTicketCapPerDay: 12,
    /**
     * Hazard densities on ONE HALF of the dojo arena (the other half is a
     * mirror of it, so the effective floor coverage is the same number).
     * Low on purpose: the arena must read as a fair mat with obstacles, not
     * as a maze — and every point of density is a point of chance that the
     * reachability guard has to regenerate the layout.
     */
    dojoArenaPillarChance: 0.12,
    dojoArenaWaterChance: 0.1,
    dojoArenaTrapChance: 0.06,
    /**
     * Reachability attempts before the builder repairs the layout by hand.
     * Pinned by the arena golden — a change here re-rolls every arena, so
     * it is a deliberate act, not a tuning nudge.
     */
    dojoArenaMaxAttempts: 8,
    /**
     * Absolute floor for a real enemy → player/ally hit — 1, so a weak /
     * resisted / low-roll hit CAN still tickle for 1 (just not permanently).
     * The variance is restored by rounding (not flooring) the scalar in
     * applyEnemyDamageTuning: floor systematically under-delivered the enemy
     * scalar (enemyDamageScalar, 0.8 at the time, 0.9 since 2026-09-27,
     * enemyDamageScalarByLevel since 2026-12-13) and crushed every low roll
     * to a flat 1, which is what read as "all enemies do 1." With rounding (measured at that 0.8), a resisted Ice move on an
     * over-leveled Piplup rolls 1–2, its neutral moves 3–4 — 1 is possible
     * but the spread is alive.
     */
    enemyMinDamage: 1,
    /** Mercy rule (combat-resolver): >= 1 lets the LEADER endure the first
     *  otherwise-lethal hit each floor at this HP. 0 disables (default). */
    minPlayerHpAfterFullHit: 0,
    /** Team collapse penalty (doc 03 §4): fraction of CARRIED money lost — Persian Bank deposits are safe. */
    collapseMoneyLossPct: 1.0,
    /**
     * Set Out warns when the wallet carried in is above this many Poké
     * (owner 2026-12-06, split from #5850): the wallet pays at an in-dungeon
     * shop now, and a collapse takes all of it (`collapseMoneyLossPct`).
     *
     * Sized at about half an hour of mid-game earnings, read off the money
     * curve below: a DL 12 dungeon of eight floors pays ~0.66 Poké piles a
     * floor at ~72 Poké each (density 3, `moneyPileChance` 0.22,
     * `moneyPilePerDL` 6) plus 300 for the clear (`clearMoneyPerDL`), ~680
     * a run of 20 minutes, so ~1,000 a half hour before mission rewards and
     * sales. Early dungeons earn a fifth of that and the last ones three
     * times it; one figure for all of them errs toward warning a new player.
     */
    dungeonMoneyWarnThreshold: 1000,
    /** How long "Don't show again for 24 hours" keeps that warning away on this device. */
    dungeonMoneyWarnSnoozeMs: 24 * 60 * 60 * 1000,
    /**
     * How long the friendly-fire prompt's "Don't ask again for 24 hours"
     * keeps it away on this device (owner 2026-12-10, the same day-long
     * snooze as the carried-Poké warning's).
     */
    friendlyFireSnoozeMs: 24 * 60 * 60 * 1000,
    /**
     * Team collapse penalty: fraction of each carried item row lost, rounded
     * down, stuck copies kept stuck (`applyCollapseItemLoss`,
     * expedition-settlement.ts). The live collapse folds stacks into one row
     * per item first (`returnToHub`), so 99 + 1 Oran Berries keep 50.
     */
    collapseItemLossPct: 0.5,
    /**
     * Items per stack (doc 30 §1.4, canon EoS): a stackable item fills a bag
     * slot to this many and the 100th opens a NEW slot. Held items, TMs and
     * furniture never stack at all (`ItemDef.stackable`), so each copy of one
     * costs its own slot. Both halves are what makes the rank bag cap mean
     * anything — before this the bag held one slot per item id and a stack of
     * 300 Oran Berries was free.
     *
     * Storage, party messages, trades, crafting, gifts and parcels always use
     * this number. The bag stops using it once `bagLimits` is on.
     */
    itemStackCap: 99,
    /**
     * The bag's own stack size for each item (doc 104 §8). Off, the bag stacks
     * 99 to a slot. On, a slot holds `bagLimitFor` copies (`bag-limits.config.ts`,
     * the one table of numbers) and the next copy opens another slot, and a team
     * sets out with one stack of each item (`setOutExtras`). On since 2026-12-26
     * (owner); it stays as the way back.
     */
    bagLimits: { enabled: true as boolean },
    /**
     * How far one PageUp/PageDown or trigger press moves Kangaskhan's
     * quantity picker (owner playtest 2026-09-27, "a lot of button presses
     * … especially multiples"). Arrows and −/+ move it by one.
     */
    storageQtyBigStep: 10,
    /**
     * A held minus or plus (`PmdHoldStepsDirective`, owner 2026-12-31): its
     * first step by itself comes `delayMs` after the press, the next
     * `firstMs` later, and each wait after that is `fasterBy` of the one
     * before, down to `leastMs`. From 1 to 99 takes under 6 seconds.
     */
    holdSteps: { delayMs: 400, firstMs: 160, fasterBy: 0.9, leastMs: 50 },
    /**
     * How far one arrow or −/+ press moves Persian Bank's amount, to the next
     * round multiple (owner 2026-12-23). Any exact amount can be typed.
     */
    bankAmountStep: 100,
    /** Chance a floor rolls weather from the dungeon's pool (doc 02 §2). */
    floorWeatherChance: 0.3,
    /** Damaging weather (sandstorm/hail) expires; ambient weather lasts the floor. */
    damagingWeatherTurns: 30,
    /**
     * Damaging weather hurts every Nth turn, not every step — a dungeon
     * turn is one tile, so per-turn chip drains a whole HP bar per floor.
     *
     * 1 HP every 7 turns, so 4 HP over the 30 turns a sandstorm lasts, and
     * whoever it hurts does not heal by itself meanwhile (`stormHealing`,
     * owner 2026-12-29; `weather-regen-balance.spec.ts`).
     *
     * Explorers of Sky for comparison (pmdsky-debug): `BAD_WEATHER_DAMAGE`
     * is 3 HP, dealt when the floor's `weather_damage_counter` comes round
     * (9 to 0, "damage on 9"), so 3 HP every 10 turns, and natural regen
     * keeps running through it (`TickStatusAndHealthRegen` only adds the
     * weather abilities' bonuses). EoS regen scales with level and max HP,
     * so whether its party out-heals that is a function of level; the
     * owner's rule is simpler (2026-12-29): whoever the weather hurts does
     * not heal by itself (`stormHealing`).
     *
     * The party is chipped on each player's PERSONAL clock beside regen;
     * enemies on the floor's shared round clock (doc 10 §3). One rate for
     * both, so the Status panel's number is the truth for everyone.
     */
    damagingWeatherTickEvery: 7,
    /**
     * HP a damaging weather takes off each tick from anyone its type line
     * does not spare (`weatherChipImmune`). Lived as a bare `1` in four
     * places inside the turn engine's weather tick; it is here because the
     * Status panel prints the number this weather is costing you
     * (`describe-status.ts`) and a second copy of it would be a second place
     * for the two to disagree.
     */
    damagingWeatherDamage: 1,
    /**
     * EoS weather modifiers the mainline calc has no field for (doc 17).
     * Fog weakens Electric; Cloudy weakens everything that is not Normal.
     * Both are applied once, in `calculatePMDDamage`.
     */
    fogElectricScalar: 0.5,
    cloudyNonNormalScalar: 0.75,
    /**
     * Fog also blinds the mobs: an enemy's sight radius (room OR corridor)
     * is scaled by this before it looks for a target. Allies keep their
     * full range — halving theirs would quietly nerf the player's own
     * party for a floor flavour they did not choose.
     */
    fogSightScalar: 0.5,
    /**
     * Weather overlay (doc 17): per-weather opacity of the full-screen
     * bg/ layer, how long a change crossfades, and how fast the tile
     * scrolls (px/sec of tilePosition drift, x/y). Alpha is the knob that
     * decides whether the floor is still readable THROUGH the weather —
     * fog is the heaviest and still sits well under half.
     */
    weatherOverlayAlpha: {
        sunny: 0.22,
        rain: 0.7,
        sandstorm: 0.35,
        hail: 0.4,
        snow: 0.4,
        cloudy: 0.3,
        fog: 0.45,
    },
    /** Extra darkening at the screen edges while fog is up (0 = none). */
    fogVignetteAlpha: 0.55,
    weatherCrossfadeMs: 800,
    /**
     * The square holds its fade-in until Movement 3's weather (rain or sun)
     * is up, so it never flashes over the map once the square shows (owner
     * playtest 2026-11-29). The weather is drawn, not fetched, and only waits
     * on the story's read of the save, which is normally a few ms; this is
     * the bound on a read that stalls. Past it the square fades in without
     * its weather, says so to the crash reporter, and crossfades the weather
     * in when the read lands.
     */
    squareWeatherReadyCapMs: 2000,
    /**
     * The square's rare repeat stutter (doc 70 §3 A3-0a, §14 item 3): from
     * A3-0a until A3-2a writes `act3.offer`, a square visit MAY get one short
     * stutter of the day grade (`square-stutter.ts` says whether,
     * `square-stutter-look.ts` draws it). `chance` is per visit, rolled on
     * entry from a presentation stream (never the gameplay RNG), and
     * `delayMs` the window after entry it fires in, uniform; a visit that
     * ends first, or has a scene or a dialog up when it fires, has none.
     * `look` is A3-0a's opening flicker cut short: dusk, dawn and night each
     * `gradeMs`, with `gapMs` of the square's own light between them, and
     * one `rumble` as it starts. Under reduced motion it is one held dusk
     * for the same span, with no rumble.
     */
    squareStutter: {
        chance: 0.3,
        delayMs: { min: 8_000, max: 40_000 },
        look: { gradeMs: 180, gapMs: 80, rumble: 'light' },
    },
    /**
     * Darkness floors (doc 30 §1.3) — how far the LEADER sees in a hall, in
     * tiles (chebyshev). `dark` is EoS's canon 2; `dim` is this repo's own
     * middle setting, picked so a gloomy floor still shows the tile you are
     * about to step onto plus the one past it. A room you are standing in is
     * lit whole at every level, so these only ever bound corridor sight.
     *
     * Enemies are NOT affected (EoS rule): their own `corridorSight`/
     * `roomSight` above is untouched, and allies act on the leader's sight
     * because the party's visibility is computed once, from the leader.
     */
    darknessSightTiles: {
        dim: 4,
        dark: 2,
    } as Record<'dim' | 'dark', number>,
    /**
     * How far past `darknessSightTiles` the mask fades to black, in tiles.
     * The lit core is a CIRCLE and the tiles you may act on are the
     * chebyshev BOX around you, so this has to cover the box's diagonal
     * corner (√2 − 1 ≈ 0.42 of the radius) or a corner tile would be
     * targetable while drawn black. 1 tile clears that at radius 2.
     */
    darknessEdgeTiles: 1,
    /**
     * Opacity of the darkened field. Not 1: a floor you cannot see at all is
     * a floor you cannot screenshot a bug on, and PMD's own darkness leaves
     * the ground faintly legible. Raising this toward 1 only ever INCREASES
     * the contrast of the (DOM, light-on-panel) HUD text over the canvas, so
     * WCAG 1.4.3 bounds it from below, not above.
     */
    darknessAlpha: 0.92,
    /**
     * Natural regen, the flat half: the team heals at least 1 HP every N
     * turns while walking. Paused by an empty belly, damaging statuses
     * (poison/burn), and attack turns. Damaging weather does NOT pause it
     * (EoS, #5509): its chip runs on the same personal clock at a slightly
     * slower rate (`damagingWeatherTickEvery`), and `stormHealing` says how
     * whoever it hurts heals.
     */
    naturalRegenEveryTurns: 6,
    /**
     * Natural regen, the share half (owner 2026-12-29,
     * docs/audit/walking-heal-built.md): max HP / 200 a turn, Rescue Team's and
     * Explorers of Sky's rate, whenever that is more than the flat half
     * (over 33 max HP). Without it a level 100 team needs 1,700 turns for a
     * full heal, more than a full Belly lasts. Quick Healer, Rain Dish,
     * Grassy Terrain and the exclusive items multiply both halves.
     */
    naturalRegenShare: 1 / 200,
    /**
     * How a body that a damaging weather HURTS heals (owner 2026-12-29;
     * `StormHealing`). A share of max HP against a flat chip would turn a
     * storm into free healing, so the share never counts for it:
     *  - 'slow': the flat half only, "you should just barely out-regen it".
     *  - 'none': no natural regen at all, as in the newer games (the owner's pick).
     * Whoever the weather spares heals as usual under both. This one word is
     * the whole switch: the engine, the Status panel, the wiki and the
     * simulators read it.
     */
    stormHealing: 'none' as 'slow' | 'none',
    /**
     * Wait (Sprint + attack held, `rest-hold.ts`): how long the chord must
     * be held after its press before a second wait follows the first. It
     * tells a tap (one wait, even when the next prompt opens a frame later)
     * from a hold. Past it the rest waits at the engine's own cadence.
     */
    restHoldRepeatDelayMs: 300,
    /**
     * Shiny odds (DX-style rare encounters). Wild spawns roll per enemy, on
     * every spawn path (the opening spawn, a reinforcement, a trap summon);
     * story-dungeon bosses roll per boss on the floor from the run seed
     * (identical on every party member's screen). Pit trial and weekly raid
     * bosses are always shiny. A shiny always asks to join, a wild one the
     * leader knocks out and a boss beaten on a revisit (owner 2026-12-06,
     * #5810), and keeps its coat (roster `shiny`). The wild rate was
     * reviewed for that change and kept at 1/256, the pond's odds with it
     * (owner 2026-12-12): no cut to pay for "always joins". Owner
     * 2026-12-19 (epic #85, players: "shinies are way too common"): cut to
     * 1/1024, and a story boss's 1/64 to 1/256 with it. An Egg's hatch reads
     * this rate too (`hatchShiny`). A parked run's resume keeps the floor's
     * coats (`floor-contents.ts`): a reroll there was the farm.
     */
    shinySpawnChance: 1 / 1024,
    shinyBossChance: 1 / 256,
    /**
     * A legendary or mythical's shiny odds in a regular dungeon, wild or as a
     * story boss (owner 2026-12-12, replacing the 2026-12-10 "never"). Half
     * the wild rate until 2026-12-19, and since then the SAME 1/1024 as any
     * other wild Pokémon (owner, epic #85), a legendary story boss included.
     * The Pit trials and the weekly raid, whose bosses are always shiny,
     * stay the way to count on one. Kept as its own number so the two can
     * part again without a code change.
     */
    legendaryShinyChance: 1 / 1024,
    /**
     * The first sight of a wild shiny on a floor (owner 2026-12-06: keep the
     * rate, make them easy to spot): the sparkle off its sprite
     * (`shiny-sparkle.ts`). Each wave is a ring of `stars` gold ✦ of
     * `fontPx` bursting out to `radiusPx` over `burstMs`, bright until late
     * in the flight; `waves` rings, `waveGapMs` apart, so the cue lasts long
     * enough to catch an eye on a busy floor (a 2-wave, 640ms, 12px ring
     * read faint over a sand floor in the 2026-12-06 probe). Under
     * reduced motion nothing moves: one ✦ fades up over the sprite, holds
     * and fades out (`glint*Ms`), well under three changes a second.
     */
    /**
     * The Mega Evolution's look on a floor (owner 2026-12-21, `mega-look.ts`):
     * a burst on every Mega Evolution and a glow on a body whose Mega has no
     * sprite of its own. On since the owner approved the previews
     * (2026-12-21, `docs/design/mega-glow/`); with `enabled` false nothing is
     * drawn and nothing else changes. Sizes are shares of the body's frame height
     * (`radiusOfHeight`). The glow breathes from `minAlpha` to `maxAlpha` and
     * back every `pulseMs` (held at the middle under reduced motion). The
     * burst runs `ms`, or `stillMs` as one fading ring under reduced motion.
     */
    megaLook: {
        enabled: true as boolean,
        radiusOfHeight: 0.38,
        glow: { minAlpha: 0.55, maxAlpha: 0.95, pulseMs: 1800 },
        burst: { ms: 650, stillMs: 700 },
    },
    shinySighting: {
        stars: 8,
        fontPx: 16,
        radiusPx: 30,
        burstMs: 900,
        waves: 3,
        waveGapMs: 320,
        glintInMs: 180,
        glintHoldMs: 900,
        glintOutMs: 420,
    },

    // ─── Walking the grid (one motion model for every entity, doc 30) ───
    /**
     * How fast ANY grid entity's sprite crosses a tile — leader, ally, enemy.
     *
     * The leader integrates this per frame (`DungeonPlayer.updateMovement`);
     * everyone else tweens its OWN distance at this same pace. At a 24px tile
     * that is 250ms orthogonally and 354ms on a diagonal, for all of them.
     *
     * Two things this replaced, both in grid-walk.ts with measurements. A
     * FIXED 200ms tween (before 2026-09-20) crossed a tile 20% early, 43% on
     * a diagonal, and the ally then stood still for the rest of the round —
     * the tile-to-tile hitch. Sizing the tween from the leader's REMAINING
     * step (that day) landed on time at a speed that changed every round,
     * which reads as shake and, under `pixelArt: true`, as blur.
     */
    dungeonWalkSpeedPxPerSec: 96,
    /**
     * PMD's run — hold Sprint (`INPUT_ACTIONS.SPRINT`: Shift / pad Ⓑ by
     * default) — as a multiplier on the walk speed above.
     */
    dungeonRunSpeedMultiplier: 4,
    /**
     * The most a DRIFTED follower may outrun the pace above while closing the
     * gap — not a speed anything walks at, a ceiling on catching up.
     *
     * Drift past what this buys in one step is resynced instantly rather than
     * sprinted; `maxCatchUpStepPx` in grid-walk.ts is where that is decided
     * and why. At 2 the reach is ~2.8 tiles.
     */
    followerCatchUpSpeedMultiplier: 2,
    /**
     * The bump of a step into a teammate PLAYER (owner 2026-11-06): a swap
     * between two players is mutual, so one walking into the other is
     * refused like a wall, with no turn spent. The leader nudges `px`
     * toward them and back, `ms` each way. Reduced motion skips the nudge;
     * the log line still says why.
     */
    teammateBump: { px: 5, ms: 70 },

    // ─── Combat feel (combat-resolver) ───
    /** Base crit chance before the IQ and Super Luck bonuses (combat-resolver). */
    critRate: 0.12,
    /**
     * The base crit chance of a move whose dex `critRatio` is above 1 (Slash,
     * Karate Chop, Night Slash, Razor Leaf, Stone Edge …), in place of
     * `critRate`, before the same bonuses. Explorers' own: Bulbapedia's Slash
     * page, "30% in the Explorers ... series" (`moveBaseCritRate`).
     */
    highCritRate: 0.3,
    /**
     * Scope Lens (doc 06 §3.14, owner 2026-12-19): added to the holder's crit
     * chance on its own attacks, beside the IQ and ability bonuses, so the
     * one crit draw stays one draw. The same +0.15 as Sharp Shooter and Super
     * Luck, and Explorers of Sky's own (`SCOPE_LENS_CRIT_RATE_BOOST`, 15).
     */
    scopeLensCritBonus: 0.15,
    /**
     * The flat [min, max] a damaging move does when the damage calc fails in
     * production (a bug — it throws in dev). Never the answer for a missing
     * rule, and never an interim effect: every `damageRule: 'resolver'` move
     * in pmd-move-overrides.ts is branched by the turn resolver.
     */
    unresolvedMoveDamage: [3, 5] as const,
    /**
     * A rampage's per-strike power, as a share of the move's listed (dex)
     * power: Outrage, Petal Dance and Raging Fury strike 2 to 5 times, Thrash
     * 3 times, then the user is confused (doc 83 §3.1). Owner 2026-12-21:
     * "2 to 5 weaker hits", so a use adds up, on average, to about one strong
     * hit. 0.32 is 1 / 3.1, the mean strike count of `multihitDistribution`
     * (2 × 0.35 + 3 × 0.35 + 4 × 0.15 + 5 × 0.15), so 120 power becomes 38 a
     * strike, ~118 a use on average (114 for Thrash's three).
     *
     * Source and where it differs: Bulbapedia's Explorers of Sky rows
     * (Outrage, Thrash and Petal Dance pages, the Mystery Dungeon tables, read
     * 2026-12-21 through the Internet Archive) give each strike the move's
     * whole listed power, 18 for Outrage and Thrash and 7 for Petal Dance.
     * On Sky's own scale that is about half of one strong hit of the same
     * mainline power (Close Combat 43, Wood Hammer 36, Flare Blitz 32), so a
     * Sky use of Outrage averages about 1.3 to 1.7 strong hits. This share is
     * weaker than Sky by the owner's choice.
     */
    rampageStrikePowerFactor: 0.32,
    /**
     * The odds of a [2, 5] multi-hit's strike count: modern mainline's. Every
     * Explorers of Sky row for such a move (Fury Attack, Bullet Seed, Rock
     * Blast …) says only "2 to 5 times" (Bulbapedia, read 2026-12-05), so
     * there is no Sky split to port and this stays.
     */
    multihitDistribution: [
        { hits: 2, cumulativeChance: 0.35 },
        { hits: 3, cumulativeChance: 0.7 },
        { hits: 4, cumulativeChance: 0.85 },
        { hits: 5, cumulativeChance: 1 },
    ],
    /**
     * Doc 83 §4's balance rules for moves Explorers of Sky never had. Only a
     * move with no `PMD_MOVE_DATA` row reaches them (doc 83 §2).
     */
    moveRules: {
        /**
         * The most strikes a non-EoS multi-hit makes (doc 83 §4.4, §6(f)'s
         * default): Population Bomb's 10 becomes 5, power unchanged.
         */
        hitCap: 5,
    },
    /**
     * Move ranks (doc 87 §3, the owner's table of 2026-12-12): a move grows
     * from rank 1 (today's move) to rank 5 as the team uses it. Each array
     * is indexed by rank - 1, and every value is a TOTAL at that rank, never
     * added on top of the rank before. The rules that read them are
     * `shared/lib/pokemon-data/move-ranks.ts`.
     */
    moveRanks: {
        /** Rank points the team needs to reach each rank. The last is also where points stop (§3.4). */
        thresholds: [0, 15, 50, 120, 250],
        /** Power, percent over the move's resolved power, rounded to the nearest whole number (§3.1). */
        powerPercent: [0, 2.5, 5, 7.5, 10],
        /** Accuracy added at each rank, for an eligible move only (§3.2). */
        accuracyBonus: [0, 1, 2, 3, 4],
        /** The base accuracies, inclusive, that gain anything from a rank (§3.2). */
        accuracyBase: { min: 70, max: 95 },
        /** No rank lifts a move's accuracy above this, so none turns into a sure hit (§3.2). */
        accuracyCeiling: 95,
        /** Max PP added at each rank: flat, not a percentage (§3.3). */
        ppBonus: [0, 0, 1, 1, 2],
        /** Points a use earns when it dealt damage to a foe, however many targets or hits (§3.4). */
        pointsPerDamagingUse: 1,
        /** The most points one move earns on one floor, so a wall that won't go down can't farm a rank (§3.4). */
        maxPointsPerMovePerFloor: 10,
    },
    /** px/sec — MUST match particle-loader playTo speed so feedback lands on impact. */
    projectileSpeedPxPerSec: 220,
    /** Ceiling so a cross-room shot never stalls feedback absurdly long. */
    maxImpactDelayMs: 800,
    /**
     * An area move resolves its targets one at a time (doc 07 §3.5), and
     * playback shows each hit this long after the one before it
     * (`aoeHitStaggerMs` in attack-timeline.ts). Kept well under 150ms: a
     * room-wide Surf over five bodies must still read as one move, not five.
     */
    aoeHitStaggerMs: 80,
    /**
     * A partner phase plays its hits at the usual speed for `fullSpeedMs`,
     * then the rest `rate` times as fast (`partner-pace.ts`, owner
     * 2026-12-29). The time the game waits on the player is not counted.
     */
    partnerPhasePace: { fullSpeedMs: 2000, rate: 2 },
    /**
     * Every damaging hit a burned attacker lands, physical or special, is
     * multiplied by this (`burnWeakens` in landed-damage.ts), rounded down,
     * at least 1. Explorers of Sky's `BURN_DAMAGE_MULTIPLIER`, 0xCC = 204/256
     * (pmdsky-debug's `symbols/overlay10.yml`, NA 0x22C4744; pret/pmd-sky
     * `asm/overlay_10_rodata_022C464C.s`), applied in its type step with no
     * category test (doc 01 row 16, owner 2026-12-20 on #7048 (a)). One
     * recorded departure: a Guts holder is not weakened here, where EoS
     * weakens it too (owner).
     */
    burnDamageScalar: 204 / 256,
    /**
     * Mainline ±1 stat stage maps to ±2 on the PMD 0–20 scale (doc 07 §3).
     * What abilities, items and traps still read, and the fallback for an
     * Explorers of Sky move with no transcribed stages. A stat MOVE's stages
     * are steps already (`move-rules/stat-stages.ts`): EoS's own count, or
     * `nonEosStages` for a move EoS never had.
     */
    pmdStagesPerMainlineStage: 2,
    /**
     * Retaliate's Attack rise when a teammate faints (Gates to Infinity and
     * Super Mystery Dungeon: "sharply", the +2 Swords Dance takes), in steps
     * on the 0–20 scale, for every Pokémon on the fallen one's side that
     * knows the move (`turn-system/retaliate.ts`).
     */
    retaliateAttackStages: 2,

    /**
     * ─── Ability magnitudes (doc 16) ───
     *
     * The numbers behind the abilities THIS engine applies. The shapes live
     * in `pmd-ability-effects.ts` (one `mechanic` per ability) and the hooks
     * in `ability-engine.ts`; only the magnitudes belong here.
     *
     * Each ability's `description` in that table states the value it reads
     * from here: interpolated where it is a count or a chance, so a retune
     * rewrites the line by itself, and in words where it is a scalar ("half
     * as many turns", "counts double"), where `pmd-ability-descriptions.spec.ts`
     * fails until the words are rewritten for the new value. The
     * starting values are Explorers of Sky's figures where it has one (a 12%
     * chance, a five-turn cap) and this game's pick where it does not, which
     * each knob says. Evasion/accuracy figures are steps on the PMD 0–20
     * stage scale (10 neutral), the scale Compound Eyes' +2 already uses; a
     * description counts two steps as one stage, as the move lines do.
     */
    abilities: {
        /** Super Luck: added to critRate on the holder's own attacks. Our pick. */
        superLuckCritBonus: 0.15,
        /** Cute Charm: chance to infatuate an opposite-gender physical attacker (EoS's figure). */
        cuteCharmChance: 0.12,
        /** Serene Grace: multiplier on the holder's extra-effect chances, as in the main series. */
        sereneGraceScalar: 2,
        /** Simple: multiplier on every stat-stage change on the holder. */
        simpleStatScalar: 2,
        /** Early Bird: scale on rolled sleep/yawn turns — half. Our pick. */
        earlyBirdSleepScalar: 0.5,
        /** Natural Cure: the most turns any affliction lasts on the holder (EoS's figure). */
        naturalCureMaxTurns: 5,
        /** Sand Veil: evasion steps in a sandstorm (one stage, EoS's figure). */
        sandVeilEvasionStages: 2,
        /** Tangled Feet: evasion steps while confused (one stage, EoS's figure). */
        tangledFeetEvasionStages: 2,
        /** Rain Dish: scale on the natural-regen interval in rain — twice as fast. Our pick. */
        rainDishRegenScalar: 0.5,
        /**
         * Ice Body (hail) and Dry Skin (rain): scale on the natural-regen
         * interval, four times as fast. EoS raises those holders' regen
         * fourfold in their weather (Bulbapedia, both abilities' Mystery
         * Dungeon sections: 0.5% to 2% of max HP a turn for Dry Skin).
         */
        iceBodyRegenScalar: 0.25,
        /** Iron Fist (punching moves) and Reckless (recoil moves): EoS's ×1.5. */
        ironFistScalar: 1.5,
        recklessScalar: 1.5,
        /** Thick Fat: Fire- and Ice-type damage taken, the main series' half. */
        thickFatScalar: 0.5,
        /** Heatproof: Fire-type damage taken, the main series' half. */
        heatproofFireScalar: 0.5,
        /**
         * Download: the damage of a hit whose attacking stat it raises, the
         * main series' one stage (×1.5) laid on the damage.
         */
        downloadScalar: 1.5,
        /** Dry Skin: Fire-type damage taken, EoS's ×1.5. */
        drySkinFireScalar: 1.5,
        /**
         * Huge Power and Pure Power (EoS's `CalcDamage`): the chance a
         * physical hit's roll lands (`DungeonRandInt(100) < 33`), and the
         * Attack factor it lands with (×3/2). Not the main series' ×2 on
         * every hit. The resolver draws it only for a holder's physical hit.
         */
        hugePowerChance: 0.33,
        hugePowerScalar: 1.5,
        /** Sniper: a critical hit's total multiplier (EoS: ×2 where a crit is ×1.5). */
        sniperCritScalar: 2,
        /** Pressure: extra PP an attacker pays for a hit the holder survives (EoS's figure). */
        pressureExtraPp: 1,
        /** Bad Dreams: flat HP per turn off each sleeper in reach — our pick. */
        badDreamsDamage: 4,
        /** Bad Dreams: reach in Chebyshev tiles. Our pick. */
        badDreamsRadius: 2,
        /** Plus / Minus: damage scalar on special moves while the pair shares a floor (EoS's 50%). */
        plusMinusSpecialScalar: 1.5,
        /** Steadfast / Unburden: movement-speed levels gained per trigger. */
        speedLevelsPerBoost: 1,
        /**
         * Gluttony: steps UP `BALANCE.bellyDrainStepScales` while the leader
         * holds it (#6317, `docs/audit/belly-costs.md` row 4). Explorers of
         * Sky adds one to the drain's index for `ABILITY_GLUTTONY` (pret/pmd-sky
         * `src/overlay_29_02311010.c` L191), so alone it is x2 and beside
         * Energy Saver the two cancel to plain 0.1.
         */
        gluttonyBellyDrainSteps: 1,
        /** Contrary: every stat-stage change on the holder is reversed. */
        contraryStatScalar: -1,
        /**
         * Wonder Skin: scale on the accuracy of a status move another
         * Pokémon aims at the holder, when the move can miss. The main
         * series' half; Explorers of Sky never had the ability.
         */
        wonderSkinAccuracyScalar: 0.5,
        /**
         * The team abilities' reach (#6486): Healer, Flower Veil, Sweet Veil,
         * Aroma Veil, Victory Star and Hospitality reach a holder's
         * teammates within this many tiles, Chebyshev (`teammatesNear`).
         * A dungeon has no "ally on the field", so the reading is the team
         * around the holder, at Bad Dreams' reach. Our pick.
         */
        teamAbilityRadius: 2,
        /** Quick Draw: chance that a damaging move does not use up its user's action, the main series' 30%. */
        quickDrawChance: 0.3,
        /** Healer: a nearby teammate's chance each turn to be cured, the main series' 30%. */
        healerCureChance: 0.3,
        /** Victory Star: the holder's and its nearby teammates' accuracy, the main series' ×1.1. */
        victoryStarAccuracyScalar: 1.1,
        /** Hospitality: the share of max HP each nearby teammate gets back as a floor begins, the main series' quarter. */
        hospitalityHealFraction: 0.25,
        /**
         * Unnerve's reach (#6486): a foe of the holder within this many tiles,
         * Chebyshev, cannot eat a berry or a seed. A dungeon has no "opposing
         * side of the field", so the reading is the foes around the holder,
         * at the team abilities' reach. Our pick.
         */
        unnerveRadius: 2,
        /** Cheek Pouch: the share of max HP a berry it eats also gives back, the main series' third. */
        cheekPouchHealFraction: 1 / 3,
        /** Ripen: what a berry's HP or PP is multiplied by when the holder eats it, the main series' double. */
        ripenBerryScalar: 2,
        /**
         * Cud Chew: how many turns after the one it ate in the berry's effect
         * comes again, at the end of the holder's turn. The main series' "the
         * end of the next turn".
         */
        cudChewDelayTurns: 1,
        /**
         * Regenerator (#6486, part 7): the share of max HP the holder gets
         * back as it leaves the fight, which a dungeon reads as leaving a
         * floor by the stairs or handing over the lead. The main series'
         * third, on a switch out.
         */
        regeneratorHealFraction: 1 / 3,
        /**
         * Emergency Exit and Wimp Out (#6486, part 7): a hit that takes the
         * holder from above this share of its max HP to this share or less
         * warps it away, once a floor. The main series' half, where it
         * switches out.
         */
        pinchWarpHpFraction: 0.5,
        /**
         * Cotton Down (#6486, part 8): a hit the holder survives slows every
         * other Pokémon within this many tiles, Chebyshev, either side. A
         * dungeon has no "field", so the reading is the bodies around the
         * holder, at the team abilities' reach. Our pick.
         */
        cottonDownRadius: 2,
        /**
         * Anger Shell and Berserk (#6486, part 8): a hit that takes the
         * holder from above this share of its max HP to this share or less
         * changes its stats. The main series' half.
         */
        pinchStatsHpFraction: 0.5,
        /**
         * Supreme Overlord (#6486, part 9): the holder's attacks deal this
         * much more damage for each Pokémon on its side that has fainted on
         * the floor, up to `supremeOverlordMaxFainted` of them. The main
         * series' tenth more power per fainted ally, up to five.
         */
        supremeOverlordStep: 0.1,
        supremeOverlordMaxFainted: 5,
        /**
         * Slow Start (#6486, part 10): how many of the holder's own turns it
         * moves one level slower after it arrives on a floor. Explorers of
         * Sky's seven (the DS games' Travel Speed drop on floor entry, with
         * Attack untouched; the main series' five turns of halved Attack and
         * Speed is a switch-in a dungeon reads as floor entry).
         */
        slowStartTurns: 7,
        /**
         * Supersweet Syrup (#6486, part 10): as the holder arrives on a
         * floor, its foes within this many tiles, Chebyshev, lose one stage
         * of evasion. A dungeon has no "opposing side of the field", so the
         * reading is the foes around the holder, at Unnerve's reach. Our pick.
         */
        supersweetSyrupRadius: 2,
        /**
         * Poison Touch (#6486, part 11): the chance the holder's contact
         * move, or its regular attack, poisons a target it leaves standing.
         * The main series' 30% is Poison Point's too, and Explorers of Sky
         * reads Poison Point at 12%, so its twin is read at 12% here.
         */
        poisonTouchChance: 0.12,
        /**
         * Toxic Chain (#6486, part 11): the chance any damaging hit of the
         * holder's badly poisons a target it leaves standing. The main
         * series' 30%, read at the 12% Explorers of Sky gives the contact
         * abilities. Our pick.
         */
        toxicChainChance: 0.12,
        /**
         * Cursed Body (#6486, part 11): the chance a move that damages the
         * holder, and leaves it standing, is disabled for its user. The
         * main series' 30%, read at the 12% Explorers of Sky gives the
         * contact abilities. Our pick.
         */
        cursedBodyChance: 0.12,
        /**
         * Defiant and Competitive (#6486, part 12): the stages of Attack (or
         * Special Attack) the holder gains for each of its stats another
         * Pokémon's doing lowers. The main series' two.
         */
        dropAnswerStages: 2,
        /**
         * Opportunist (#6486, part 12): a stat raise one of the holder's foes
         * gets within this many tiles, Chebyshev, is copied onto the holder.
         * A dungeon has no "opposing side of the field", so the reading is
         * the foes around the holder, at Unnerve's reach. Our pick.
         */
        opportunistRadius: 2,
        /**
         * Honey Gather (#6486, part 13): the chance, as a floor begins, that
         * an empty-handed teammate with it finds a Nectar and holds it.
         * Explorers of Sky raised the odds of Nectar in a Treasure Box, and
         * Super Mystery Dungeon gave a chance at one on a new floor; this is
         * the second, at a rate of our own. Our pick.
         */
        honeyGatherChance: 0.1,
        /**
         * Parental Bond (#6486, part 14): the share of its damage the second
         * strike of the holder's move deals. The main series' quarter.
         */
        parentalBondSecondStrikeScale: 0.25,
        /**
         * Heavy Metal and Light Metal (#6486, part 14): the factor on the
         * holder's weight wherever a move reads it (Low Kick, Grass Knot,
         * Heavy Slam, Heat Crash). The main series' double and half.
         */
        heavyMetalWeightScalar: 2,
        lightMetalWeightScalar: 0.5,
        /**
         * Stakeout (#6486, part 14): the factor on the damage of the
         * holder's hit on a target that arrived on its tile this turn. The
         * main series doubles the attacking stat against a Pokémon that
         * switched in, which doubles the hit.
         */
        stakeoutScalar: 2,
        /**
         * Protosynthesis and Quark Drive (#6486, part 15): the factor on the
         * holder's highest stat in sun, or on Electric Terrain. The main
         * series' 1.3 for every stat but Speed; a Speed that is highest is
         * one movement-speed level instead (`speedLevelsPerBoost`), as every
         * speed change in a dungeon is.
         */
        highestStatScalar: 1.3,
        /*
         * Damage auras (#6486, part 20). Battery, Power Spot and Friend
         * Guard reach the holder's teammates within `teamAbilityRadius`
         * tiles (`teammatesNear`), as the other team abilities do.
         */
        /** Battery: a nearby teammate's special moves, the main series' ×1.3. */
        batterySpecialScalar: 1.3,
        /** Power Spot: a nearby teammate's moves and regular attack, the main series' ×1.3. */
        powerSpotScalar: 1.3,
        /** Friend Guard: the damage a nearby teammate takes from a hit, the main series' ×0.75. */
        friendGuardScalar: 0.75,
        /**
         * Dark Aura and Fairy Aura: a move of their type in reach of the
         * holder, the main series' 5448/4096, to two places.
         */
        typeAuraScalar: 1.33,
        /** Aura Break: what Dark Aura and Fairy Aura do instead with it in reach, the main series' ×0.75. */
        auraBreakScalar: 0.75,
        /**
         * Beads, Sword, Tablets and Vessel of Ruin: the stat each lowers on
         * every Pokémon in reach without that ability, the main series' ×0.75.
         */
        ruinStatScalar: 0.75,
        /**
         * The reach of Dark Aura, Fairy Aura, Aura Break and the four Ruin
         * abilities (#6486, part 20): they act on every hit whose user or
         * target stands within this many tiles of the holder, Chebyshev, the
         * holder's own hits included. The main series' reach is the whole
         * field, a wider thing than the ally the team abilities reach, so the
         * reading is twice the team abilities' reach. Our pick.
         */
        fieldAuraRadius: 4,
        /**
         * Orichalcum Pulse and Hadron Engine (#6486, part 16): the factor on
         * the holder's Attack in sun, or its Special Attack on Electric
         * Terrain. The main series' 5461/4096, which is a third to within
         * a ten-thousandth, so a line can say "a third".
         */
        fieldStatScalar: 4 / 3,
        /**
         * Charged (#6486, part 21): the factor on the damage of the holder's
         * next Electric-type move, which spends the charge. Wind Power and
         * Electromorphosis lay it. The main series doubles that move's power.
         */
        chargedPowerScalar: 2,
        /**
         * Dancer (#6486, part 21): a dance move another Pokémon uses within
         * this many tiles, Chebyshev, is copied by the holder, once a turn.
         * A dungeon has no "field", so the reading is the bodies around the
         * holder, at Opportunist's reach. Our pick.
         */
        dancerRadius: 2,
        /**
         * Commander (#6486, part 21): the stages each of a Dondozo
         * teammate's Attack, Defense, Special Attack and Special Defense
         * rises by as a floor begins with the holder near it (within
         * `teamAbilityRadius`), and its movement speed one level for a
         * while. The main series' two.
         */
        commanderStages: 2,
        /**
         * Schooling (#6486, part 18): Wishiwashi fights in School Form while
         * its HP is above this share of its maximum, and in Solo Form at it
         * or below. The main series' quarter.
         */
        schoolingHpFraction: 0.25,
        /**
         * Shields Down (#6486, part 18): Minior fights in Meteor Form while
         * its HP is above this share of its maximum, and in Core Form at it
         * or below. The main series' half.
         */
        shieldsDownHpFraction: 0.5,
        /**
         * Power Construct (doc 114 §3.1): Zygarde turns Complete at the end of
         * its turn with this share of its maximum HP or less. The main
         * series' half.
         */
        powerConstructHpFraction: 0.5,
        /**
         * Disguise (#6486, part 19): the share of its maximum HP Mimikyu
         * loses when its disguise takes a hit in its place. The main
         * series' eighth.
         */
        disguiseChipFraction: 1 / 8,
        /**
         * Gulp Missile (#6486, part 19): the share of its OWN maximum HP an
         * attacker loses when it hits a Cramorant that has caught something.
         * The main series' quarter.
         */
        gulpMissileDamageFraction: 0.25,
        /**
         * Gulp Missile (#6486, part 19): after Surf or Dive, Cramorant
         * catches an Arrokuda (Gulping Form: the attacker's Defense drops)
         * while its HP is above this share of its maximum, and a Pikachu
         * (Gorging Form: the attacker is paralyzed) at it or below. The main
         * series' half.
         */
        gulpMissileGorgingHpFraction: 0.5,
    },

    // ─── Status badges, stat arrows, aggro markers (doc 30 §3.1, A2) ───
    /**
     * Idle rate of a badge sitting in the row above a head. The `icon/` dump
     * carries NO timing at all (`frame_ms: null` for every sheet), so every
     * one of these rates is the game's pick, not the art's — doc 30 §3.1
     * asks for ~8 on a badge and the A4 gallery is where they get dialled.
     */
    statusBadgeFps: 8,
    /** One-shots — the application flash, stat arrows, aggro markers. */
    statusBadgeFlashFps: 12,
    /**
     * Side of a badge in world px once it is on the 24px tile grid. The icon
     * families are 16², 32² (Sleep/Freeze/Confuse) and 48² (Yawn); they all
     * land on this, so the 16s draw native and the rest scale DOWN — never up,
     * which would show a 32² sheet's interpolation seams at 2×.
     */
    statusBadgePx: 16,
    /** Gap between two badges in the row. */
    statusBadgeGapPx: 2,
    /** Badge row above the sprite centre (the emoji text sat at 18 too). */
    statusBadgeOffsetY: 18,
    /**
     * World px the name over a placeholder body asks for (`SpeciesNameplate`,
     * owner R7): the wait marker's 10, which the readable floor
     * (`canvasTextMinCssPx`) raises wherever that would read small.
     */
    speciesNameplateWorldPx: 10,
    /**
     * Most badges drawn at once. Majors are mutually exclusive, so the row
     * only fills up when volatiles pile on (confusion + yawn + cringe + …);
     * past four the row is wider than three tiles and reads as a smear. NOT
     * a silent truncation of the state: the HUD chips list every status the
     * leader has, and the log names each one as it lands.
     */
    statusBadgeMaxInRow: 4,
    /** Expiry fade — the badge leaves, it does not blink out. */
    statusBadgeFadeMs: 200,
    /** Stat-stage arrow: rises this far in world px while fading out. */
    statStageArrowRisePx: 12,
    statStageArrowMs: 600,

    // ─── Status odds (status-engine) ───
    /**
     * Damage-over-time per status: `damage` HP on world tick `firstTurn`,
     * then every `everyTurns` ticks after it. With no `firstTurn` the first
     * beat is on tick `everyTurns` (`dotBeatLands` in `status-engine`). These
     * lived as literals in `status-engine`'s own DOT_TABLE, which is the one
     * tuning surface they must NOT live on — this file is.
     *
     * The two poisons are Explorers of Sky's (#5509), read from the ROM.
     * pret/pmd-sky's `ActivateEndOfTurnEffects`
     * (`src/overlay_29_02311010.c`) ticks one countdown per body at the end
     * of each turn, and the constants it reads are pmdsky-debug's
     * `symbols/overlay10.yml` names, at the addresses that file gives
     * (NA in brackets):
     *  - Poisoned: `POISON_DAMAGE` 2 [0x22C44D8], `POISON_DAMAGE_COOLDOWN`
     *    20 [0x22C46A8].
     *  - Badly poisoned: `BAD_POISON_DAMAGE_COOLDOWN` 5 [0x22C4414], and the
     *    damage is `BAD_POISON_DAMAGE_TABLE[n]` [0x22C4C9C], where n counts
     *    the beats so far (capped at 29). That is the hook for an escalation,
     *    but all 30 entries are 6, so bad poison never escalates in EoS: a
     *    flat 6 every 5 turns, and nothing here models a ramp.
     *  - The first beat lands at the end of the very next turn (Bulbapedia,
     *    "Status condition (Mystery Dungeon)": "loses 2 HP at the end of its
     *    next turn, and every 20 turns after that"), hence `firstTurn: 1`.
     *    That page gives bad poison "every 2 turns". The ROM's 5 wins.
     * Both poisons also stop natural HP regen in EoS (the same page), which
     * `applyNaturalRegen` already does.
     *
     * Burn is Explorers of Sky's too (owner 2026-12-20, #7048 (a)), read the
     * same way: the same `ActivateEndOfTurnEffects` branch counts
     * `burn_damage_countdown` down, and on 0 resets it to the cooldown and
     * deals the damage.
     *  - `BURN_DAMAGE` 6 [0x22C44D4] (pret/pmd-sky
     *    `asm/overlay_10_022C4394.s`), `BURN_DAMAGE_COOLDOWN` 50 [0x22C4610]
     *    (`asm/overlay_10_rodata_022C4584.s`, the byte 0x32).
     *  - The first beat: `TryInflictBurnStatus` (`asm/overlay_29_02311C28.s`)
     *    stores 0 in the countdown (monster +0xC1, `statuses.burn_damage_countdown`
     *    in pmdsky-debug's `headers/types/dungeon_mode/dungeon_mode.h`), exactly
     *    as `TryInflictPoisonedStatus` does, so the first beat lands at the next
     *    end of turn like the poisons': `firstTurn: 1`. Bulbapedia's "every 20
     *    turns" is not the ROM's.
     *  - No random interval: a draw per beat would be a gameplay-stream change
     *    every party client has to make the same way, and EoS has none.
     */
    statusDot: {
        poison: { damage: 2, everyTurns: 20, firstTurn: 1 },
        badPoison: { damage: 6, everyTurns: 5, firstTurn: 1 },
        burn: { damage: 6, everyTurns: 50, firstTurn: 1 },
    },
    /** Chance a sleeping (or napping) entity wakes when hit. */
    wakeOnHitChance: 0.5,
    /**
     * Chance paralysis skips the turn. Never two turns running (doc 83
     * §5.1): a turn after a skipped one always goes ahead, though its roll is
     * still drawn (`StatusEngine.canAct`).
     */
    paralysisSkipChance: 0.5,
    /** Chance confusion redirects the chosen action. */
    confusionRedirectChance: 0.5,
    /**
     * How long one travel-speed change lasts, in the holder's own world
     * ticks (owner playtest 2026-10-06: one String Shot used to halve the
     * player's turns for the rest of the floor). EoS gives every speed up and
     * every speed down its OWN counter. When one runs out, the level is
     * worked out again from what is still running, so two slows that landed
     * at different times wear off at different times (`travel-speed.ts`).
     *
     * Timed: every move's speed boost or drop (Agility, String Shot, Scary
     * Face …), the Slow Trap, the Quick Seed, the All-Mach Orb and Double
     * Team's speed-up. Permanent: Time Tripper, Speed Boost, Steadfast,
     * Unburden and the shopkeeper's own speed.
     *
     * A fixed count rather than a roll: a roll would draw on the seeded
     * stream the combat golden pins. Both numbers are a guess, not EoS data.
     * Tune them here.
     */
    travelSpeedBoostTurns: 10,
    travelSpeedSlowTurns: 10,
    /**
     * Multiplier on every point of status-tick damage an ALLY takes — its
     * poison and burn DoT, a Leech Seed's drain, a Bind's squeeze, a Curse's
     * bleed. `1` is PMD parity and the default: until 2026-09-21 allies never
     * ticked at all (doc 30 §1.1), so turning the loop on is already a
     * balance change to every DoT in the game at once, and this is the knob
     * that softens it without code.
     *
     * Applied INSIDE the tick (status-engine's `tickDamageScale` env hook),
     * not to the total afterwards, so the log line, the HP that leaves the
     * ally and the HP a Leech Seed hands its seeder are all the same number.
     * The product is rounded to a whole HP, so a value between 0 and 1 only
     * changes a DoT it can actually move: 0.5 halves the 2-HP poison beat
     * but leaves the 1-HP Leech Seed drain at 1. `0` is the
     * explicit off switch — no tick damage on allies at all, while durations
     * still count down and statuses still expire on schedule.
     *
     * The leader and the enemies are never scaled: this is about the half of
     * the party the player does not steer.
     */
    allyStatusTickScale: 1,

    // ─── Defensive states (status-engine, doc 30 §1.1 G4a) ───
    /**
     * The Protect status's length (Protect, Detect and the shields), and the
     * team guards' (Wide Guard, Quick Guard, Crafty Shield, Mat Block; doc 83
     * §3.14): Explorers of Sky's `PROTECT_TURN_RANGE`, [1, 3) in
     * pmdsky-debug's overlay10, so a read, not a wall.
     */
    protectTurns: { min: 1, max: 2 },
    /**
     * The odds of a guard that starts a chain (Protect, Detect, Endure, the
     * shields and team guards; `move-rules/protection.ts`). Explorers of Sky
     * gives Protect, Detect and Endure 75% accuracy where a sure-hit self
     * move reads "—" (Bulbapedia's Explorers rows, read 2026-12-05).
     */
    protectBaseChance: 0.75,
    /**
     * EoS's rising failure on a repeat ("if the user's most recently used
     * move was Protect or a move that evades enemies' attacks"): each guard
     * in a row before this one multiplies the odds by this. Neither
     * Bulbapedia nor pmdsky-debug gives the factor, so this is the halving
     * of Explorers' own generation (Diamond and Pearl). A failed guard
     * resets the chain (mainline rule), so spam self-corrects.
     */
    protectConsecutiveDecay: 0.5,
    /**
     * Turns without a guard attempt after which the chain is forgotten,
     * beside EoS's own reset (any other move used in between). This game's
     * addition: walking away is how you get your guard back.
     */
    protectStreakResetTurns: 2,
    /**
     * Reflect (physical) / Light Screen (special) duration. EoS runs these
     * 10 or 11 turns (doc 110 §2); both are PER-ENTITY states in PMD, not
     * side conditions.
     */
    screenTurns: 8,
    /**
     * Damage a screen lets through. Applied AFTER the enemy tuning layer and
     * floored, with a 1-damage minimum — halving must never zero a hit, or a
     * screen would read as an immunity.
     */
    screenDamageScalar: 0.5,
    /**
     * The least a screen and a bag item that cuts the same category
     * (`damageTakenScale`: Time Shield, the Regis' Sashes, Aqua Mantle and the
     * rest) let through TOGETHER (owner, 2026-12-29). Each halves a hit alone;
     * multiplied, they let a quarter through. Defense, abilities, stages and
     * level are outside it (`screenAndItemScalar`, landed-damage.ts).
     */
    screenWithItemMinScalar: 0.5,
    /** Safeguard: no NEW major status may land while it is up. */
    safeguardTurns: 8,
    /**
     * Turns the guard a cure berry leaves lasts (Pecha, Cheri, Chesto, Rawst,
     * Aspear, Lum): the eater cannot get the cured condition again for this
     * long, or until the floor ends if that is sooner (owner, 2026-12-23).
     * Eating a second one starts the count again. Measured in doc 07 §6.
     */
    berryGuardTurns: 100,
    /** Mist: foes cannot lower the holder's stat stages. */
    mistTurns: 8,
    /**
     * Hard cap on every defensive state a BOSS puts up, applied after the
     * usual halved-duration rule. Without it a boss with Protect in its kit
     * can stand untouchable for as long as it keeps recasting.
     */
    defensiveStatusBossMaxTurns: 2,
    /** Boss cap for Protect specifically — one turn, never a lock. */
    protectBossMaxTurns: 1,
    // The reactive states' turns and shares, Bide's release and Comeuppance's
    // payback are each move's own numbers: `move-rules/counter.ts`.
    /**
     * Fling: how far the user can see a second foe to hurl the first one at,
     * and what the collision costs each of them. EoS's table says "No
     * Damage" for the move's own power and its text says the throw inflicts
     * damage; this flat number is a pick, at a thrown Gravelerock's scale.
     */
    flingRangeTiles: 10,
    flingDamage: 10,
    /**
     * Vital Throw with nobody to throw its attacker at: how far from a holder
     * in a corridor the attacker may land. In a room it is `flingRangeTiles`.
     */
    vitalThrowCorridorTiles: 2,

    // ─── Utility states (status-engine, doc 30 §1.1 G4b) ───
    /**
     * Leech Seed: `leechSeedDamage` HP moves from the seeded to the seeder
     * every `leechSeedEveryTurns` world ticks, and ONLY while the seeder is
     * close enough to be draining it — adjacent, or sharing the room. The
     * seed never expires on its own (`-1`), it ends with the floor or with
     * the seeder. All of this is this game's: Explorers of Sky takes 10 HP
     * every 2 turns, at any distance, for 10 or 11 turns (doc 110 §2).
     */
    leechSeedDamage: 1,
    leechSeedEveryTurns: 4,
    /**
     * Ghost Curse: the cursed bleeds a share of its OWN max HP every
     * `curseEveryTurns` ticks for `curseTurns`, each beat
     * `max(curseMinDamage, floor(maxHp * curseMaxHpFraction))` (owner,
     * 2026-12-20, #7048 (b): the flat 2 HP it used to be meant nothing past
     * the early game). Its user's price is EoS's own, half its current HP
     * (`move-rules/self-ko.ts`), which keeps it out of the AI's spam pile: a
     * Gengar that curses twice has spent its floor.
     *
     * All four numbers are Explorers of Sky's, read from the ROM like the
     * poisons (#5509). pret/pmd-sky's `ActivateEndOfTurnEffects`
     * (`src/overlay_29_02311010.c` L525-L545) counts `curse_damage_countdown`
     * down each turn, and on zero deals `(max_hp_stat + max_hp_boost) / 4`
     * (capped at `MAX_HP_LIMIT`, 999), at least 1, and re-arms the countdown
     * to `CURSE_DAMAGE_COOLDOWN` 3 (pmdsky-debug `symbols/overlay10.yml`, NA
     * 0x22C44BC; pret `asm/overlay_10_022C4394.s` L173-L175). The length is
     * `CURSE_TURN_RANGE` [3, 9) (NA 0x22C4784), so 3 to 8 turns, read the
     * way `move-rules/trapping.ts` reads EoS's ranges: one beat or two,
     * a quarter or a half of max HP. EoS's 999 cap is left out: nothing but a
     * boss stands above it here, and a boss has `curseBossMaxHpFraction`.
     */
    curseMaxHpFraction: 1 / 4,
    curseMinDamage: 1,
    curseEveryTurns: 3,
    curseTurns: { min: 3, max: 8 },
    /**
     * The most one Curse beat takes from a BOSS, as a share of the boss's
     * own max HP. This game's addition: a raid boss carries
     * `raidBossHpMultiplier` (8, plus 4 a teammate) times a body's HP, so
     * EoS's quarter would be a quarter of a raid's whole fight for one move.
     * A boss also halves the length (doc 03 §1), and its curse is held to
     * `curseEveryTurns` turns, so it takes one beat at most: none when the
     * halved roll is shorter than the cadence.
     */
    curseBossMaxHpFraction: 1 / 16,
    /** Taunt: only damaging moves for this many turns (EoS runs it short). */
    tauntTurns: 5,
    /** Encore: the target repeats its last move for this many turns. */
    encoreTurns: 4,
    /**
     * Infatuation: an opposite-gender foe skips `infatuationSkipChance` of
     * its turns for `infatuationTurns`. Genderless species and same-gender
     * pairs can't be infatuated at all, and Oblivious refuses it outright.
     * The 5 to 6 turns are Explorers of Sky's (Bulbapedia, "Infatuation",
     * the Mystery Dungeon section). EoS's infatuation takes every one of
     * them; the half-chance skip is Gates to Infinity's rule, kept so one
     * Attract is not five lost turns.
     */
    infatuationTurns: { min: 5, max: 6 },
    infatuationSkipChance: 0.5,
    /**
     * Decoy (Substitute / PMD's Decoy Maker): a bait body with FIXED HP —
     * not a share of the caster's, so a high-level caster can't hide behind
     * a wall of its own bulk. It stands until something knocks it down or
     * the floor ends.
     */
    decoyHp: 20,
    /**
     * Bind / Wrap constriction (doc 30 §1.1 "partial"): the bound takes
     * `max(bindMinDamage, floor(maxHp * bindMaxHpFraction))` every
     * `bindEveryTurns` ticks while its BINDER is still adjacent. The binder
     * walking away frees it immediately — that is the half of the mechanic
     * the generic `immobilized` state never had.
     *
     * The share of max HP is THIS GAME'S DEPARTURE (owner, 2026-12-20, #7048
     * (b): a flat 2 meant nothing past the early game). Explorers of Sky's
     * squeeze is flat. pret/pmd-sky's `ActivateEndOfTurnEffects`
     * (`src/overlay_29_02311010.c` L476-L505) deals `CONSTRICTION_DAMAGE` 5
     * every `ov10_022C4454` 2 turns to a Constriction (Bind, Clamp, Fire
     * Spin, Whirlpool, Sand Tomb, Magma Storm), and `WRAP_DAMAGE` 6 every
     * `WRAP_DAMAGE_COOLDOWN` 2 to Wrap's Wrapped (pmdsky-debug
     * `symbols/overlay10.yml`, NA 0x22C446C, 0x22C4454, 0x22C45D0,
     * 0x22C45F0; pret `asm/overlay_10_022C4394.s` L95-L115 and
     * `asm/overlay_10_rodata_022C4584.s` L62-L88). The 2 HP floor is the
     * old flat beat, so nothing squeezes for less than it did.
     */
    bindMaxHpFraction: 1 / 16,
    bindMinDamage: 2,
    bindEveryTurns: 1,

    // ─── The dex-described four (status-engine, doc 30 §1.1 G4c) ───
    /**
     * Ingrain, in EoS's own words: "incapable of moving but regains HP every
     * few turns". Both halves are here — the root is the price of the regen,
     * which is why it is TIMED rather than lasting the floor: a permanent
     * root on a self-cast state would be a trap the player laid for itself.
     * Only the user can ever be Ingrained (the move is `target: 'self'`), so
     * nobody is ever rooted against their will.
     */
    ingrainTurns: 10,
    ingrainHeal: 2,
    ingrainEveryTurns: 2,
    /**
     * Perish Song: every hearer counts down from this and then faints, and
     * the countdown is the whole move — no damage, no resistance, no type
     * immunity. Explorers of Sky's own count (`PERISH_SONG_TURN_RANGE`,
     * [3, 3) in the game's data): the faint lands on the third turn after
     * the song, so the stairs or a Wonder Tile are still a real answer.
     */
    perishSongTurns: 3,
    /**
     * Disable: the target's last move is sealed for this many turns. Torment
     * has no knob — EoS's Torment "persists as long as the target remains on
     * the floor", so it is untimed by rule, not by tuning.
     */
    disableTurns: 6,

    // ─── The exotic eight (status-engine, doc 30 §1.1 G4d) ───
    /**
     * Napping, in the shipped Rest description's own words: "falls asleep,
     * then later awakens with all HP restored and status problems healed."
     *
     * The turns ARE the cost — the reward is unconditional, so the only knob
     * that balances Rest is how long you are lying there for. Short on
     * purpose: three turns asleep next to something that hits is already a
     * gamble, and a longer nap would make the move unusable rather than
     * risky. Waking early (a hit lands, a Wonder Tile, a Heal Seed) forfeits
     * the whole reward — see `StatusEngine.wakeFromNap`.
     */
    nappingTurns: 3,
    /**
     * Nightmare: "incapable of action" (the shipped move description) plus
     * the bleed the EoS state is named for. Deliberately SHORTER than sleep's
     * 3–6 with damage on top, because unlike sleep it does not break when
     * something hits the sleeper — a nightmare is slept through.
     *
     * `nightmareDamage` every `nightmareEveryTurns` ticks: 3 HP twice over
     * four turns, so the state is worth about one weak hit plus the turns.
     */
    nightmareTurns: 4,
    nightmareDamage: 3,
    nightmareEveryTurns: 2,
    /**
     * Blinker: sight cut to `blinkerSightTiles` and no minimap at all, for
     * this many turns. Long, because it costs no HP and the answer is in the
     * bag (an Eyedrop Seed, a Heal Seed, a Wonder Tile) — a short blind would
     * be an inconvenience rather than the "find your way out" problem EoS
     * means it as.
     *
     * `blinkerSightTiles` is deliberately 1 and not 0: a viewer who cannot
     * see the tile it is standing on has no legal step at all, and the
     * darkness mask would draw a solid black screen with no player in it.
     */
    blinkerTurns: 15,
    blinkerSightTiles: 1,
    /**
     * Dropeye (the Dropeye Seed, a lookalike, doc 06 §3.12): the leader's
     * sight is the hallway box everywhere, rooms included, for Explorers of
     * Sky's 40-49 turns (`DROPEYE_TURN_RANGE`, [40, 50)). On a dark floor
     * the box is the floor's own (`darknessSightTiles`); on a floor with no
     * darkness it is `dropeyeSightTiles`, Sky's 2 for a floor whose range is
     * unset (`GetVisibilityRange`). The map stays: Sky blacks the minimap
     * out for Blinker alone.
     *
     * Slip (the Slip Seed) has no number here: Sky's `SLIP_TURN_RANGE` is
     * 127, its "infinite", so it lasts until the floor ends.
     */
    dropeyeTurns: { min: 40, max: 49 },
    dropeyeSightTiles: 2,
    /**
     * Terrified: the holder is too frightened to attack. Status moves still
     * work, which is the exact inverse of Taunt and folds into the same gate.
     * Short, because a Terrified team leader can do nothing but walk.
     */
    terrifiedTurns: 6,
    /**
     * Muzzled: cannot eat. Nothing else changes — the belly keeps falling on
     * its own clock, which is what makes this dangerous rather than merely
     * annoying. Timed rather than floor-long so a muzzle on a starving team
     * is a race and not a death sentence.
     */
    muzzledTurns: 12,
    /**
     * Invisify Orb: the whole team drops out of every enemy's target search
     * for this many turns. Team-wide like the All-Protect Orb, and shorter
     * than Blinker for the same reason it is stronger.
     */
    invisibleTurns: 12,
    /**
     * Magnet Rise: Ground-type moves pass underneath the holder. Self-cast,
     * so like Ingrain it is timed — a permanent type immunity bought with one
     * turn would be the best move in the game.
     */
    magnetRiseTurns: 10,
    /**
     * Grounded (Smack Down, Thousand Arrows, doc 83 §3.11): how long a flier
     * or a floater is held on the ground. The main series holds it until it
     * switches out, which a dungeon has no word for; here it is Magnet
     * Rise's own ten turns, so the state that knocks a floater down lasts as
     * long as the one that lifts it. A boss takes it halved, as it takes
     * any timed affliction.
     */
    groundedTurns: 10,
    /**
     * The self and team states of dungeon moves 1/2, at their Explorers of
     * Sky numbers (Bulbapedia, "Pokémon Mystery Dungeon series"). A range is
     * EoS's own spread, rolled on application like sleep's.
     *
     *  - Enduring (Endure): 4-5 turns; a lethal hit leaves the holder at 1 HP.
     *  - Focus Energy (Focus Energy, Laser Focus): 3-6 turns; EoS sets the
     *    critical ratio to 999%, so every landed move is a critical hit.
     *  - Aqua Ring: 9-16 turns, 8 HP every 4 turns.
     *  - Wish: 11-12 turns; natural recovery becomes 3.3% of max HP a turn.
     *  - Sure Shot (Lock-On, Mind Reader): 11-12 turns.
     *  - Lucky Chant: 8-15 turns.
     *  - Decoy (Follow Me, Rage Powder): 21-50 turns, EoS's Follow Me.
     */
    enduringTurns: { min: 4, max: 5 },
    focusEnergyTurns: { min: 3, max: 6 },
    aquaRingTurns: { min: 9, max: 16 },
    aquaRingHeal: 8,
    aquaRingEveryTurns: 4,
    wishTurns: { min: 11, max: 12 },
    wishRegenFraction: 0.033,
    sureShotTurns: { min: 11, max: 12 },
    /**
     * Set Damage (Future Sight, Doom Desire, EoS): 3-4 turns, and every attack
     * the holder lands deals 30 HP (Explorers of Time, Darkness and Sky; the
     * Rescue Team games dealt 35). Bulbapedia's status table says 2-4 turns
     * and both move pages 3-4; the move pages win, being the ones that
     * describe the cast.
     */
    setDamageTurns: { min: 3, max: 4 },
    setDamageAmount: 30,
    luckyChantTurns: { min: 8, max: 15 },
    followMeTurns: { min: 21, max: 50 },
    /**
     * Wide Open (Glaive Rush, doc 83 §3.11), a move no Mystery Dungeon game
     * has. The main series leaves the user open "until its next turn": every
     * move against it hits and deals double damage. The state ends as the
     * holder's own next turn starts (`STATUS_META.endsAtOwnTurn`), and these
     * turns of the floor's clock only bound it for a holder that never gets
     * one. Two, because the clock ticks at the end of the round that laid it
     * (one turn would end a foe's state before the player's next move).
     */
    wideOpenTurns: 2,
    /** What a strike on a Wide Open body deals, times the damage (the main series' 2). */
    wideOpenDamageScalar: 2,
    /**
     * The foe-facing states of dungeon moves 2/2, at their Explorers of Sky
     * numbers (Bulbapedia, "Pokémon Mystery Dungeon series"):
     *
     *  - Paused (Imprison): 5-12 turns, incapable of action.
     *  - Heal Block: 5-7 turns, no HP restored.
     *  - Gastro Acid: 6-8 turns, the ability does nothing.
     *  - Destiny Bond: 11 turns, the damage its caster takes is shared.
     */
    pausedTurns: { min: 5, max: 12 },
    healBlockTurns: { min: 5, max: 7 },
    gastroAcidTurns: { min: 6, max: 8 },
    /**
     * The type changes laid on a target (doc 98: Soak, Magic Powder, Forest's
     * Curse, Trick-or-Treat), which no Mystery Dungeon game has. The main
     * series holds them until a switch; here they last as long as Gastro
     * Acid, the other state that rewrites what its holder is.
     */
    typeChangeTurns: { min: 6, max: 8 },
    /**
     * Roosting (Roost, doc 98): the bound, for a holder that never gets a
     * turn of its own to end it with. Two, for `wideOpenTurns`' reason.
     */
    roostingTurns: 2,
    destinyBondTurns: 11,
    /**
     * Throat Chop (doc 83 §3.11, #7114): how long its target cannot use a
     * sound-based move. No Explorers game has the move, and Rescue Team DX's
     * row names no length, so this is the main series' 2 turns taken one to
     * one, as §4.9 takes a stage for a move EoS never had. The clock runs at
     * the end of each round, so a target struck before it acts loses its
     * sound moves for that action and its next, as in the main series.
     */
    throatChopTurns: 2,
    /**
     * Roar and Whirlwind (EoS), and Circle Throw and Dragon Tail after a
     * landed hit (Gates to Infinity, Super Mystery Dungeon): the target is
     * blown up to this many tiles straight back, and a wall or a Pokémon it
     * hits on the way costs it (and the Pokémon it hit) this much HP.
     */
    blowAwayTiles: 10,
    blowAwayDamage: 5,
    /** Me First (EoS): the called move deals half again its damage. */
    meFirstDamageScale: 1.5,
    /**
     * Stomping Tantrum when the user's last move failed (`lastMoveFailed`).
     * Rescue Team DX boosts it then, and Bulbapedia's page gives no number
     * for that game ("Its damage is increased if the move the user last used
     * was unsuccessful"), so this is the main series' doubled power.
     */
    stompingTantrumFailedScalar: 2,
    /**
     * The floor conditions dungeon moves 2/2 lay (`FLOOR_CONDITION_MOVES`),
     * in turns. Explorers of Sky's where the move is in it, the later games'
     * where it is not (Bulbapedia, "Dungeon status"):
     *
     *  - Mud Sport, Water Sport: 10-11 turns in EoS; the low end, because a
     *    roll here would draw on the stream every client has to agree on.
     *  - Gravity: the rest of the floor in EoS (`null`).
     *  - Magic Room, Wonder Room: 20 turns (Gates to Infinity, Super).
     *  - The four terrains and Ion Deluge: 10 turns (Super Mystery Dungeon).
     */
    floorConditionTurns: {
        mudSport: 10,
        waterSport: 10,
        gravity: null,
        magicRoom: 20,
        wonderRoom: 20,
        electricTerrain: 10,
        grassyTerrain: 10,
        mistyTerrain: 10,
        psychicTerrain: 10,
        ionDeluge: 10,
    },
    /**
     * Damage scales the floor conditions apply to a move of one type:
     * Mud Sport and Water Sport halve Electric and Fire (EoS), a terrain
     * boosts its type by half and Misty Terrain halves Dragon (Super), and
     * Grassy Terrain halves Earthquake, Bulldoze and Magnitude.
     */
    floorSportDamageScale: 0.5,
    terrainBoostScale: 1.5,
    terrainWeakenScale: 0.5,
    /**
     * Terrain Pulse under a grounded user on any terrain: the main series
     * doubles its power (and retypes it, `TERRAIN_PULSE_TYPES`). Expanding
     * Force under a grounded user on Psychic Terrain: ×1.5, the main series'
     * own boost. Neither is in a Mystery Dungeon game.
     */
    terrainPulseScale: 2,
    expandingForceScale: 1.5,
    /** Grassy Terrain triples the team's natural recovery (Super). */
    grassyTerrainRegenScale: 3,
    /**
     * HP a body with no Belly pays for Belly Drum, as a share of max HP: the
     * mainline price (half). Only the team carries a Belly here, so a wild
     * Pokémon pays in HP, and the drum fails when that would leave it at 0.
     */
    bellyDrumHpFraction: 0.5,
    /**
     * Moonlight, Morning Sun and Synthesis heal a SHARE of the target's max
     * HP set by the floor's weather: half on a clear floor, three quarters
     * in sun, a quarter in any other weather (rain, sandstorm, hail, snow,
     * fog, cloudy). The later games' rule, in place of Explorers of Sky's
     * fixed 50/80/10… HP, which left a high-level team healing 10 HP in
     * the rain (Discord 2026-12-09, owner approved 2026-12-10).
     */
    weatherHealShare: { clear: 0.5, sunny: 0.75, other: 0.25 },
    /**
     * Pollen Puff on a teammate heals this share of the teammate's max HP
     * instead of hurting it: the main series' half
     * (`shared/lib/pokemon-data/move-rules/ally-heal.ts`).
     */
    pollenPuffAllyHealShare: 0.5,
    /** Swallow (EoS): HP back by how many stocks it spends, index = stocks. */
    swallowHealHp: [0, 20, 40, 80],
    /**
     * Stench: the chance a Pokémon that just damaged the holder is Terrified
     * by the smell. 12% is Explorers of Sky's figure. Stench's line in
     * `pmd-ability-effects.ts` prints this value, so moving the knob moves
     * the line with it.
     */
    stenchTerrifyChance: 0.12,
    /**
     * The most a flinch move Explorers of Sky never had (Upper Hand, Zing
     * Zap, Mountain Gale …) may cringe for, 0 to 1: the highest chance EoS
     * gives any ordinary flinch move (Rock Slide and six more share
     * `ROCK_SLIDE_CRINGE_CHANCE`, 30%; Fake Out's 35% is its own rule, not
     * an ordinary one). A dex chance under it stands. Provisional until
     * doc 83's owner question settles the rule for non-EoS moves. The EoS
     * moves' own chances are `EOS_CRINGE_PERCENT` (`move-rules/flinch.ts`).
     */
    nonEosCringeChanceCap: 0.3,
    /**
     * The most a damaging move Explorers of Sky never had may sleep,
     * paralyze, freeze or confuse for on a hit, 0 to 1 (doc 83 §4.1's
     * `statusChanceCap`, its default): Nuzzle's 100% paralysis and Dire
     * Claw's 50% become 30%. The trapping moves EoS never had (Infestation,
     * Snap Trap, Thunder Cage, Spirit Shackle, Anchor Shot) lay their hold
     * at it too (`move-rules/trapping.ts`). Burn and poison cost no turn and are not
     * capped. EoS moves keep EoS's own chance (`EOS_STATUS_PERCENT` in
     * `move-rules/status-chance.ts`), and a status move's effect is its
     * accuracy, not a chance.
     */
    nonEosStatusChanceCap: 0.3,
    /**
     * Stat stages for a move Explorers of Sky never had (doc 83 §4.9,
     * `nonEosStageSteps` in `move-rules/stat-stages.ts`), in steps on the 0–20
     * scale. EoS adds a move's count straight onto that scale (Swords Dance
     * +2, Growl −1, Calm Mind +1 and +1), so a mainline stage is one step,
     * and no EoS stat move raises one stat by more than 2 or each of
     * several stats by more than 1. Quiver Dance, No Retreat, Clangorous
     * Soul, Fillet Away, Coil, Shift Gear, Victory Dance and Tidy Up are
     * held to that (Shell Smash: `perStatCapMoves`); a drop on the user itself (Shell Smash's
     * defenses) is the move's price and is converted but not capped.
     */
    nonEosStages: {
        /** Steps per mainline stage: 1, EoS's own rate. */
        stepsPerMainlineStage: 1,
        /** The most one use moves a stat when it is the only one moved that way (EoS: Swords Dance +2). */
        singleStatCap: 2,
        /** The most one use moves each of several stats moved the same way (EoS: Bulk Up +1 and +1). */
        multiStatCap: 1,
        /**
         * Moves whose raises are each held to `singleStatCap` instead of
         * `multiStatCap`: Shell Smash is +2 Attack and +2 Sp. Atk (and one
         * speed level) for its −1 Defense and Sp. Def, the price that buys
         * the "sharply" in its name (player reports 2026-12-08). Every other
         * multi-stat booster keeps the +1 each of doc 83 §4.9.
         */
        perStatCapMoves: ['shellsmash'] as readonly string[],
    },
    /**
     * The most a drain move Explorers of Sky never had (Draining Kiss,
     * Oblivion Wing, Horn Leech …) may heal, as a share of the damage it
     * dealt: half, which is what every EoS drain heals (`DoMoveDamageDrain`,
     * `DoMoveAbsorb` and `DoMoveDreamEater` all halve the damage, at least
     * 1). A smaller dex share stands. Doc 83 §4.8; the EoS moves' own shares
     * are `EOS_DRAIN_SHARE` (`move-rules/recoil-drain.ts`).
     */
    nonEosDrainShareCap: [1, 2],
    /**
     * Recoil for a move Explorers of Sky never had (Wave Crash, Wild Charge,
     * Head Charge …), as a share of the user's MAX HP, the way EoS's own
     * recoil is paid (doc 83 §4.8): `heavy` for a move whose dex share of the
     * damage is `heavyFromDexShare` or more (Head Smash's quarter, Light of
     * Ruin), `normal` for the rest (every other EoS recoil move's eighth).
     * The EoS moves' own shares are `EOS_RECOIL_MAX_HP_SHARE`; combat
     * charges both through `recoilDamage` (`move-rules/recoil-drain.ts`).
     */
    nonEosRecoilMaxHpShare: { normal: [1, 8], heavy: [1, 4], heavyFromDexShare: 0.5 },
    /**
     * Crash damage for a move Explorers of Sky never had (Axe Kick,
     * Supercell Slam): on a miss the user takes this share of the damage the
     * strike would have dealt, at least 1, the share EoS's own Jump Kick and
     * High Jump Kick take (`EOS_CRASH_SHARE`), not the main series' half of
     * the user's max HP. Doc 83 §3.7 and §4.8.
     */
    nonEosCrashShare: [1, 2],
    /**
     * One-hit KOs (Fissure, Guillotine, Sheer Cold, Horn Drill; doc 83
     * §4.5, `move-rules/ohko.ts`): the accuracy points added for each level
     * the user stands above its target, on top of EoS's own 20%, and the
     * most the chance can reach. 50 is the top of the later Mystery Dungeon
     * games' range for these moves (Gates to Infinity and Super Mystery
     * Dungeon: 30% to 50%), so no level gap makes a knockout likely.
     */
    ohkoAccuracyPerLevel: 1,
    ohkoAccuracyMax: 50,
    /**
     * Run Away: a non-leader that falls under this share of its max HP is
     * Terrified. The leader is exempt (Run Away's line in
     * `pmd-ability-effects.ts` says so), which is the only thing that keeps
     * it from being a self-inflicted paralysis on the one Pokémon the player
     * is steering. The line says "half" for 0.5: retuning it means rewriting
     * that word, and `pmd-ability-descriptions.spec.ts` fails until you do.
     */
    runAwayHpFraction: 0.5,

    // ─── Floor loot (dungeon-state, dungeon-generator) ───
    /**
     * Generator `item_density` by dungeon level. The generator spreads this
     * into density-1 .. density+2 item tiles per floor (at least 2:
     * `RandRange`'s top is exclusive, then one more), so 5 meant 4–7 items
     * on EVERY floor of EVERY dungeon — a starter run handed out
     * more consumables than a fresh team could carry, which flattened the
     * early game's whole resource pressure. Density now starts low and only
     * reaches the old value once the dungeons are genuinely deep.
     */
    floorItemDensityByDL: [
        { maxDL: 5, density: 2 },
        { maxDL: 14, density: 3 },
        { maxDL: 30, density: 4 },
        { maxDL: 100, density: 5 },
    ],
    /** Share of floor item spawns that are Poké piles instead of items. */
    moneyPileChance: 0.22,
    /**
     * Floor loot by dungeon theme and level band (docs/audit/loot-pool-sources.md
     * §7 and §8; owner 2026-12-09, option A). A floor's pool is
     * `floorLootPool(key)` (`shared/lib/items/floor-loot-pool.ts`): every
     * non-treasure `floorLoot` row's base weight times its theme multiplier,
     * its band multiplier and, on a namesake's signature range, the
     * signature boost. `DungeonStateManager.rollFloorItem` draws from it
     * since generator v16: a Poké pile at `moneyPileChance`, else a
     * treasure row at `treasureShare`, else one draw of the floor's pool.
     * Changing any number here remaps seeded floors: bump
     * `GENERATOR_VERSION` with it. Tuning values, held by
     * `floor-loot-pool.spec.ts`.
     */
    floorLoot: {
        /**
         * Level bands, on the breakpoints `floorItemDensityByDL` already
         * uses (§3), so "how many" and "how good" step together. A level
         * past the last band reads as the last band.
         */
        bands: [
            { maxDL: 14, band: 'beginner' },
            { maxDL: 40, band: 'middle' },
            { maxDL: 69, band: 'late' },
            { maxDL: 100, band: 'deep' },
        ],
        /**
         * Per loot theme (the run's dungeon's FIRST `themeTag`, `lootThemeFor`),
         * per item id: a multiplier on the row's base weight. An item absent
         * from a theme's row is 1. The `neutral` theme (a run with no tags)
         * has no row: every multiplier 1. Starting values are §8's table,
         * with Cavern's apples raised to clear the food floor (below).
         * "Seeds" there means the tactical seeds: the Reviver Seed keeps its
         * own supply rule (`reviverSeedSupply`), the Golden and Joy Seeds
         * their band rule (`bandMultipliers`), and the Life Seed is a
         * permanent stat, so no theme touches those four.
         */
        themeMultipliers: {
            orchard: {
                apple_red: 2,
                big_apple: 2,
                oran_berry: 1.5,
                sitrus_berry: 1.5,
                lum_berry: 1.5,
                pecha_berry: 1.5,
                cheri_berry: 1.5,
                chesto_berry: 1.5,
                rawst_berry: 1.5,
                aspear_berry: 1.5,
                gravelerock: 0.5,
                geo_pebble: 0.5,
            },
            highland: {
                gravelerock: 2,
                geo_pebble: 2,
                iron_thorn: 2,
                silver_spike: 2,
                golden_thorn: 2,
                apple_red: 0.4,
                oran_berry: 0.75,
                sitrus_berry: 0.75,
                lum_berry: 0.75,
                pecha_berry: 0.75,
                cheri_berry: 0.75,
                chesto_berry: 0.75,
                rawst_berry: 0.75,
                aspear_berry: 0.75,
                leppa_berry: 0.75,
            },
            cavern: {
                blast_seed: 1.5,
                sleep_seed: 1.5,
                stun_seed: 1.5,
                warp_seed: 1.5,
                heal_seed: 1.5,
                doom_seed: 1.5,
                blinker_seed: 1.5,
                eyedrop_seed: 1.5,
                totter_seed: 1.5,
                violent_seed: 1.5,
                vile_seed: 1.5,
                quick_seed: 1.5,
                wonder_orb: 1.25,
                escape_orb: 1.25,
                petrify_orb: 1.25,
                luminous_orb: 1.25,
                all_mach_orb: 1.25,
                totter_orb: 1.25,
                foe_hold_orb: 1.25,
                warp_orb: 1.25,
                cleanse_orb: 1.25,
                slumber_orb: 1.25,
                invisify_orb: 1.25,
                all_protect_orb: 1.25,
                // §8 started these at 0.5, which left every Cavern pool
                // under `minBellyPerItemTile` (4.11 to 4.16 a tile, the
                // seeds and orbs above diluting the food). 0.75, the other
                // themes' apple cut, keeps the theme's apples down and
                // clears the floor (4.69 to 4.75).
                apple_red: 0.75,
                big_apple: 0.75,
            },
            shore: {
                oran_berry: 1.5,
                rawst_berry: 1.5,
                aspear_berry: 1.5,
                leppa_berry: 1.5,
                apple_red: 0.75,
            },
            heat: {
                rawst_berry: 2,
                cheri_berry: 2,
                gravelerock: 1.5,
                geo_pebble: 1.5,
                iron_thorn: 1.5,
                silver_spike: 1.5,
                golden_thorn: 1.5,
                apple_red: 0.75,
            },
            mystic: {
                wonder_orb: 2,
                escape_orb: 1.5,
                petrify_orb: 1.5,
                luminous_orb: 1.5,
                all_mach_orb: 1.5,
                totter_orb: 1.5,
                foe_hold_orb: 1.5,
                warp_orb: 1.5,
                cleanse_orb: 1.5,
                slumber_orb: 1.5,
                invisify_orb: 1.5,
                all_protect_orb: 1.5,
                apple_red: 0.75,
            },
        } as Readonly<
            Record<'orchard' | 'highland' | 'cavern' | 'shore' | 'heat' | 'mystic', Readonly<Record<string, number>>>
        >,
        /**
         * Per band, per item id; absent is 1. A 0 takes the row out of the
         * pool whatever else multiplies it (a signature included): Golden
         * Seeds are on floors only from DL 41, Joy Seeds only from DL 15
         * (owner 2026-12-09: ABSENT below, not rarer). Boss drops and
         * first-clear items are their own tables and unchanged. Deep is
         * where the request's "special dungeons" land (§7, choice 3).
         * Late and Deep also trade the basics for better items (owner
         * 2026-12-23, docs/audit/spawn-variety.md §3.1, #7680): until then
         * a level 100 floor laid nearly what a level 15 one did.
         */
        bandMultipliers: {
            beginner: { golden_seed: 0, joy_seed: 0 },
            middle: { golden_seed: 0, joy_seed: 1 },
            late: {
                golden_seed: 1,
                joy_seed: 1,
                max_elixir: 2,
                sitrus_berry: 1.5,
                elixir: 0.75,
                oran_berry: 0.75,
                gravelerock: 0.75,
                geo_pebble: 0.75,
            },
            deep: {
                golden_seed: 2,
                joy_seed: 1.5,
                max_elixir: 3,
                sitrus_berry: 2,
                protein: 1.5,
                iron: 1.5,
                calcium: 1.5,
                zinc: 1.5,
                normal_gummi: 1.5,
                fire_gummi: 1.5,
                water_gummi: 1.5,
                electric_gummi: 1.5,
                grass_gummi: 1.5,
                ice_gummi: 1.5,
                fighting_gummi: 1.5,
                poison_gummi: 1.5,
                ground_gummi: 1.5,
                flying_gummi: 1.5,
                psychic_gummi: 1.5,
                bug_gummi: 1.5,
                rock_gummi: 1.5,
                ghost_gummi: 1.5,
                dragon_gummi: 1.5,
                dark_gummi: 1.5,
                steel_gummi: 1.5,
                fairy_gummi: 1.5,
                elixir: 0.5,
                oran_berry: 0.5,
                gravelerock: 0.5,
                geo_pebble: 0.5,
            },
        } as Readonly<Record<'beginner' | 'middle' | 'late' | 'deep', Readonly<Record<string, number>>>>,
        /**
         * The multiplier a signature item gets on its floors: an EoS one on
         * its namesake's floor range (`EOS_SIGNATURE_LOOT`, from #6021), and
         * our own three on every floor of the 30 late dungeons EoS has no
         * list for (`LATE_SIGNATURE_LOOT`). A flavor touch, never a copied
         * table (§8).
         */
        signatureBoost: 3,
        /**
         * The food floor: each pool's expected belly per floor item tile
         * (Poké piles and the treasure share counted as tiles that feed
         * nobody, the basis of §4's 6.0 today) may not go under this.
         * Apples 50, Big Apple 100, Huge Apple `maxBellyCeiling`, Grimy Food
         * 30, Gummis and Nectar `gummiDungeonBelly` (`bellyPerItemTile`).
         * 75% of the one pre-v16 pool's 6.0. #6022 (food supply, owner
         * 2026-12-09) left the floor pool and its food weights as they were
         * and set no target of its own, so 4.5 stands. A pool under it gets
         * the fewest extra Apple entries that clear it (`buildFloorLootPool`):
         * only EoS signature ranges ever fall short.
         */
        minBellyPerItemTile: 4.5,
        /**
         * Entries per unit of weight in a theme × band pool (and in the
         * treasure sub-pool). 4, twice the single pool's old 2, so a 0.75 or
         * 0.4 multiplier on a weight-1 row still lands on a whole entry, and
         * the Reviver Seed's 1.5 is a whole 6.
         */
        poolResolution: 4,
        /**
         * The share of the non-pile floor draws that go to the treasure
         * sub-pool (`TREASURE_SUBPOOL`: the Key and the four `onFloors`
         * deposit boxes), so a treasure's odds stay one number in every
         * dungeon. It is the combined share those rows had in the one pool
         * every floor drew from until generator v16: 10 of its 491 entries
         * (the Key's 2, each box's 2), so every published treasure odd kept
         * its number through the switch. Spelled as that ratio, a constant
         * now: the pool it was counted from is gone.
         */
        treasureShare: 10 / 491,
        /**
         * The lookalikes' floor odds (doc 06 §3.12, #6643), each a PERCENT of
         * a floor's item tiles, as Explorers of Sky's lists give them (Poké
         * piles counted as tiles). Where a lookalike lies is
         * `LOOKALIKE_LOOT` (`shared/config/lookalike-loot.ts`); on a floor
         * one of its rows covers, `rollFloorItem` takes a lookalike step
         * after the treasure step, at the share that makes each item's tile
         * odds these numbers (`lookalikesOnFloor`, generator v19). They are
         * never `floorLoot` rows, so no theme or band pool, food top-up or
         * `TREASURE_SUBPOOL` moves, and Swalot never brings one back up.
         */
        lookalikes: {
            /**
             * ASSUMED, not measured: the odds of every row `measuredTileOdds`
             * does not name. #6021's full lists drop anything under 0.3%, so
             * a lookalike missing from the list of a place its wiki list
             * names is somewhere under 0.3%; half of that is the guess.
             * Every Gaggle Specs, No-Slip Cap and Gravelyrock row reads it.
             */
            assumedTileOdds: 0.15,
            /**
             * MEASURED, from the owner's ROM (#6021,
             * scripts/data/eos-floor-item-odds-ticket-6021.txt, the line
             * beside each). Keyed by dungeon id, or by `id@from-to` for one
             * of its `LOOKALIKE_LOOT` ranges: Concealed Ruins' EoS B28-29F
             * (our 21-22F) is measured apart from its B1-27F.
             */
            measuredTileOdds: {
                // line 473
                'mystifying-forest': { gone_pebble: 0.43, wander_gummi: 0.43 },
                // line 478
                'surrounded-sea': { gone_pebble: 0.39, wander_gummi: 0.39 },
                // line 483
                'miracle-sea': { gone_pebble: 0.37, wander_gummi: 0.37 },
                // line 488
                'mt-travail': {
                    dropeye_seed: 0.31, reviser_seed: 0.31, slip_seed: 0.31, via_seed: 0.31,
                    mix_elixir: 0.31, oren_berry: 0.31, dough_seed: 0.31,
                },
                // line 493
                'the-nightmare': { gone_pebble: 0.49, wander_gummi: 0.49 },
                // line 503
                'dark-crater': { gone_pebble: 0.35, wander_gummi: 0.35 },
                // line 508 (EoS B1-27F)
                'concealed-ruins': { gone_pebble: 0.37, wander_gummi: 0.37 },
                // line 509 (EoS B28-29F, where nothing else but Poké lies)
                'concealed-ruins@21-22': { gone_pebble: 1.22, wander_gummi: 1.22 },
                // line 514
                'world-abyss': {
                    gone_pebble: 0.45, wander_gummi: 0.45,
                    dropeye_seed: 0.37, reviser_seed: 0.37, slip_seed: 0.37, via_seed: 0.37,
                    mix_elixir: 0.37, oren_berry: 0.37, dough_seed: 0.37,
                },
                // line 519
                'mystery-jungle': { gone_pebble: 0.36, wander_gummi: 0.36 },
            } as Readonly<Record<string, Readonly<Record<string, number>>>>,
        },
    },
    /**
     * One Poké pile = moneyPilePerDL · DL · (1 + moneyPileDepthBonus · (floor − 1)),
     * ±moneyPileVariance (`moneyPileCenter`, `features/dungeon/lib/money-curve.ts`).
     *
     * Proportional to the dungeon level, with no flat base (owner 2026-12-04,
     * player feedback "money reward scaling with dungeon level, to prevent
     * spamming Tiny Woods"). It is the shape of the PMD games' per-dungeon
     * "Base Money" tier (UPokecenter's floor data): Tiny Woods 1, Mt. Steel 3,
     * Magma Cavern 7, Sky Tower 8, the post-game 7–12 and the deepest floors
     * 25, a tier that grows with progress from next to nothing. The old curve
     * was 15 + 6·DL, whose flat 15 more than doubled a DL 3 pile (33 against
     * 18 now) and so made the first dungeons pay half as much a floor as the
     * mid game (now a third). From about DL 30 on the two curves agree within
     * a few percent.
     *
     * Before that it was 30 + 12·DL, which put 200-Poké piles in dungeon ~10
     * and 600-Poké piles in dungeon ~50, both roughly half the game too early.
     */
    moneyPilePerDL: 6,
    /**
     * Extra pile value per floor below B1F. The PMD tier climbs inside a long
     * dungeon as well (Purity Forest 7 → 12 over 99F, Joyous Tower and Far-off
     * Sea 8 → 12, Stormy Sea 2 → 12 over 40F), so a deep floor pays more than
     * the first. At 0.003 the 98th floor of the last dungeon pays 1.29× its
     * first, and a short early dungeon stays flat (Tiny Woods B3F: 1.006×),
     * as Tiny Woods is in PMD. The Pit passes floor 1: its DL already climbs
     * with depth (`pitDungeonLevel`), and this would count the depth twice.
     */
    moneyPileDepthBonus: 0.003,
    /** ±fraction on a pile roll (0.4 = 60%..140% of the curve value). */
    moneyPileVariance: 0.4,
    /**
     * No pile is ever more trivial than this. It never binds today: the
     * money level is held to at least DL 1, whose least pile is 13.
     */
    moneyPileMin: 5,
    /**
     * The Dough Seed's extra Poké piles (#6643): eaten, the NEXT floor gets
     * this many more, each worth an ordinary pile of that floor
     * (`layDoughSeedPiles`, floor-dressing.ts). An ordinary floor holds
     * about 0.7 piles (density ~3 items at `moneyPileChance` 0.22), so four
     * is a floor that plainly pays: about 240 Poké at DL 10 (piles of ~60),
     * just under that dungeon's clear (`clearMoneyPerDL`, 250). Fewer when
     * the floor has too few free room tiles.
     */
    doughSeedPiles: 4,
    /**
     * Victory money for a dungeon clear (`clearMoney`, doc 03 §1): this times
     * the dungeon level, paid on every clear. It was 50 + 25·DL, and the flat
     * 50 was 40% of a Tiny Woods clear (125), the bonus a 4-floor dungeon
     * repeated most often. Proportional now, as the piles are (owner
     * 2026-12-04): Tiny Woods 75, DL 12 300, DL 100 2,500.
     */
    clearMoneyPerDL: 25,
    /**
     * A boss's story reward (Bidoof's life savings, a Keeper's gift; paid
     * once per save, `boss-story-reward.ts`) follows the boss's dungeon
     * level: `bossStoryRewardMoney` is base · DL^exponent, rounded to
     * `bossStoryRewardRoundTo`. It was a flat 1,000 Poké for every boss, so
     * Bidoof at DL 3 paid what Mewtwo at DL 7 and the DL 100 guardians did
     * (owner, Discord feedback 2026-12-09). An exponent under 1 bends the
     * curve so the early bosses still pay several clears' worth: DL 3 270,
     * DL 7 580, DL 12 940, DL 25 1,810, DL 50 3,380, DL 75 4,870,
     * DL 100 6,310 (about 3.5 clears of `clearMoneyPerDL` early, 2.5 late).
     */
    bossStoryRewardBase: 100,
    bossStoryRewardExponent: 0.9,
    bossStoryRewardRoundTo: 10,

    // ─── Buried items (in walls) ───
    /**
     * The floor generator's `buried_item_density`: how many items a floor
     * hides inside its walls. PIGO adds the spread itself
     * (`RandRange(n - 2, n + 2)` in `shared/lib/floor-generator/dungeon.ts`),
     * whose top is exclusive, so 3 is one to four buried items a floor. A
     * dungeon can override it with `DungeonDef.buriedItemDensity` (the two
     * Buried Relic rows do).
     * What a buried item IS comes from `BURIED_LOOT_TABLE`
     * (`buried-loot.config.ts`), never `FLOOR_LOOT_POOL`.
     */
    buriedItemDensity: 3,
    /**
     * Belly spent to break one wall tile with Absolute Mover, on top of the
     * step's own drain: none (#6317, `docs/audit/belly-costs.md` row 7).
     * Explorers of Sky's `AbsoluteMoverSmashWall`, reached from
     * `CheckLeaderTile` and `CheckNonLeaderTile` (pret/pmd-sky
     * `asm/overlay_29_022F2B3C.s` L798, `src/overlay_29_0230558C.c`
     * L87-L107), never touches the belly, and the wall is floor before the
     * in-wall drain (`inWallBellyPerTurn`) could read it. Was 1, our own
     * price, until the owner's EoS-faithful call on 2026-12-12.
     */
    wallBreakBellyCost: 0,
    /**
     * How many tiles longer an open route may be before an Absolute Mover
     * ally digs the shorter one instead, on its way to the leader or a foe
     * (owner 2026-12-06: allies break walls on their follow path). 0 would
     * dig whenever digging is shorter at all, which riddles a floor with
     * tunnels a step or two long; a few tiles keeps a partner in the
     * corridors it can walk and still lets it cut through a real detour.
     */
    allyWallBreakDetourTiles: 4,
    /**
     * Belly drained each turn the leader spends inside a wall (a Ghost
     * phasing through), on top of the drain: Explorers of Sky's 5 (#6317,
     * `docs/audit/belly-costs.md` row 11). `ActivateTerrainEffects` takes
     * `BELLY_DRAIN_IN_WALLS` from the team leader on a `TERRAIN_WALL` tile
     * (pret/pmd-sky `asm/overlay_29_022F9744.s` L539-L580), integer part 5,
     * thousandths 0 (`asm/overlay_29_rodata_0235179C.s` L412-L414;
     * pmdsky-debug `symbols/overlay29.yml` L12599-L12618). It started at 2
     * (#5595) and went to 5 on the owner's EoS-faithful call, 2026-12-12.
     */
    inWallBellyPerTurn: 5,
    /**
     * Belly the local player's own turn costs, in THOUSANDTHS of a point
     * (#5509, EoS parity). Explorers of Sky drains 0.1 a turn: pmdsky-debug,
     * `symbols/overlay29.yml`, `BELLY_LOST_PER_TURN` (NA 0x2310A70), "the
     * base value by which belly is decreased every turn", raw 0x199A, "the
     * closest approximation to 0.1" in its 16-fraction-bit fixed point. EoS
     * keeps belly as a whole part plus thousandths (`belly` /
     * `belly_thousandths` in `headers/types/dungeon_mode/dungeon_mode.h`).
     * Ours stays a whole number in the store (the run quicksave, presence,
     * the rescue snapshot), so the turn engine carries the thousandths
     * itself and takes a point each time they reach 1000: 100 turns cost 10.
     * It runs on the personal clock only (doc 10 §3). Until #5509 it was 1
     * every 3 turns, 33 per 100.
     */
    bellyDrainPerTurnThousandths: 100,
    /**
     * The belly's two warning lines (#5509, EoS parity): the leader is warned
     * the turn the belly drops BELOW `first`, and again below `second`.
     * Explorers of Sky, pret/pmd-sky `src/overlay_29_02311010.c` (the
     * end-of-turn belly drain): `CeilFixedPoint(before) >= 20 &&
     * CeilFixedPoint(after) < 20` logs `MESSAGE_DE6`, the same test at 10
     * logs `MESSAGE_DE7`. Ours is the ceiling already (the store keeps whole
     * points and owes the thousandths, `bellyDrainPerTurnThousandths`), so
     * "below 20" is belly 19. The English is Rescue Team's, whose routine is
     * the same (pret/pmd-red `src/dungeon_turn_effects.c`, the strings in
     * `src/dungeon_strings.c`): "Getting hungry..." and "Getting dizzy from
     * hunger...". The HUD's belly meter turns hatched at the first line and
     * segmented at the second, and a held walk stops at each
     * (`dungeon-player/hunger-stop.ts`).
     */
    bellyWarningBelow: { first: 20, second: 10 },
    /**
     * HP the leader loses on each of its own turns at 0 belly (#5509, EoS
     * parity): the same EoS routine calls `ApplyDamageAndEffectsWrapper
     * (entity, 1, …, DAMAGE_SOURCE_HUNGER)` every turn the belly's ceiling is
     * 0 (Rescue Team: `DealDamageToEntity_Async(entity, 1,
     * RESIDUAL_DAMAGE_HUNGER, …)`). Natural regen is paused meanwhile
     * (`naturalRegenEveryTurns`).
     */
    starvationDamagePerTurn: 1,
    /**
     * The drain's step table (#6317, `docs/audit/belly-costs.md` rows 1-4,
     * owner 2026-12-12): the per-turn drain above is multiplied by
     * `bellyDrainStepScales[bellyDrainBaseStep + steps]`, where each
     * slow-down (Energy Saver, a held Stamina Band, a hearty café meal) is
     * one step DOWN and each speed-up (Gluttony) one step UP, summed and
     * clamped to the table. Explorers of Sky's own table, copied whole:
     * `ov10_022C4FC4` (pret/pmd-sky `asm/overlay_10_rodata_022C490C.s`
     * L271-L282), read at index 10 for no modifier by the end-of-turn drain
     * (`src/overlay_29_02311010.c` L182-L201). So Energy Saver alone is
     * 0.075, with the band 0.05, and with Gluttony a plain 0.1. It replaced
     * "the smallest scale wins" (#5813), which was our own rule. The table
     * is whole steps, never a product, and a step past either end is the
     * end's row.
     */
    bellyDrainStepScales: [0, 0, 0, 0, 0, 0, 0.1, 0.25, 0.5, 0.75, 1, 2, 4, 8, 16, 32, 64, 128, 128, 128] as readonly number[],
    /** The step a leader with no slow-down or speed-up drains at: EoS's index 10, x1. */
    bellyDrainBaseStep: 10,
    /**
     * Energy Saver [Leader]: one step down the table (x0.75 alone). EoS
     * subtracts one from the drain's index for `IQ_ENERGY_SAVER` (pret/pmd-sky
     * `src/overlay_29_02311010.c` L186-L187), `docs/audit/belly-costs.md`
     * row 2.
     */
    energySaverBellyDrainSteps: -1,
    /**
     * Stamina Band, held by the leader: one step down the table (x0.75
     * alone, x0.5 with Energy Saver). EoS subtracts one for the held
     * `ITEM_STAMINA_BAND` (pret/pmd-sky `src/overlay_29_02311010.c` L185),
     * the same as Energy Saver, `docs/audit/belly-costs.md` row 3. It was a
     * x0.5 of its own (owner 2026-12-06) until #6317.
     */
    staminaBandBellyDrainSteps: -1,
    /**
     * Belly a linked chain costs the leader, by how many of its moves were
     * cast this turn, whole points added after the step table (so nothing
     * scales it, a Tight Belt in EoS included): +1 for 2, +2 for 3, +4 for
     * 4 (#6317, `docs/audit/belly-costs.md` row 8). EoS counts each move of
     * a chain it executes, capped at 4 (pret/pmd-sky
     * `asm/overlay_29_0232145C.s` L1396-L1401), and the leader's
     * end-of-turn drain adds `ov10_022C4A5C[count]` when the count is above
     * 1 (`src/overlay_29_02311010.c` L199-L201; the table `{1, 1, 1, 2, 4}`,
     * `asm/overlay_10_rodata_022C490C.s` L72-L74). Rows 0 and 1 are 0 here
     * because a single move is no chain. Indexed by the count, capped at
     * the last row.
     */
    linkedChainBelly: [0, 0, 1, 2, 4] as readonly number[],
    /**
     * The highest a run's max belly can be raised by eating an apple with
     * the belly full (`maxBellyRaise` on the apples' `heal-belly`, owner
     * 2026-12-06), Explorers of Sky's ceiling of 200. The food raise fills
     * the room between the run's other max belly (base, Survivalist, Well
     * rested, a café meal) and this, and never lowers that other max.
     * The Huge and Golden Apples restore this much, so either fills any
     * belly there is.
     */
    maxBellyCeiling: 200,
    /**
     * Belly a berry, seed or drink restores when it is eaten from the bag, on
     * top of its own effect (#5509, EoS parity). Explorers of Sky gives every
     * one of them "Fullness: +5" and the line "It also slightly fills the
     * Pokémon's Belly": Mystery Dungeon Wiki, `Explorers_of_Sky:Oran_Berry`,
     * `Explorers_of_Sky:Sleep_Seed`, `Explorers_of_Sky:Pure_Seed`,
     * `Explorers_of_Sky:Max_Elixir` and `Explorers_of_Sky:Protein` (read
     * 2026-12-04). The rule is `fillsBellyWhenEaten` (item-registry.ts):
     * an item whose effect is already `heal-belly` keeps its own amount, and
     * a Reviver Seed is never eaten from the bag. Applied once per bag use in
     * `ItemUseHandler.useItem`, so Nature Gifter's shares and Item Master's
     * held-item eats add nothing, and a thrown one fills nobody.
     */
    eatenItemBelly: 5,
    /**
     * Belly a Gummi (any `iq-gain` item: the 18 type Gummis, the Wonder Gummi
     * and Nectar) restores when it is eaten in a dungeon, on top of its IQ.
     * The Rainbow Gummi keeps its own 30 (its effect's `belly`).
     * Explorers of Sky's varies with the eater's type (Mystery Dungeon Wiki,
     * `Explorers_of_Sky:Blue_Gummi`, "Fullness: Varies"); this is the game's
     * one flat amount, unchanged since Gummis shipped. Read through
     * `GUMMI_DUNGEON_BELLY` (item-registry.ts) by the handler and the Info
     * text, so the two cannot drift.
     */
    gummiDungeonBelly: 20,

    // ─── Secondary terrain & hidden stairs (doc 30 §1.3) ───
    /** Free-roam/debug uses the midgame terrain profile. */
    secondaryTerrainDefaultDL: 20,
    /**
     * Standalone lake passes and weighted river-attempt counts by dungeon
     * level. One seeded draw selects a river count; duplicates are weights.
     * Starter floors skip this pass. Early/midgame floors attempt one river on
     * 25%/50% of passes; deep floors can attempt up to three, but half of
     * passes still skip rivers. Lakes grow more slowly too (was 0/2/4/6).
     *
     * Density zero suppresses the whole river/lake pass, including its RNG
     * draw, even if a caller supplies a nonzero river-attempt table. These
     * settings leave room secondary structures and traversal rules alone.
     */
    secondaryTerrainDensityByDL: [
        { maxDL: 5, density: 0, riverAttempts: [0] },
        { maxDL: 14, density: 1, riverAttempts: [0, 0, 0, 1] },
        { maxDL: 30, density: 2, riverAttempts: [0, 0, 1, 1] },
        { maxDL: 100, density: 3, riverAttempts: [0, 0, 0, 1, 2, 3] },
    ],
    /**
     * Per-floor chance a hidden staircase spawns alongside the real one.
     * EoS sits in the low single digits and the whole point is that most
     * runs never see one — at 0.05 a 20-floor expedition finds roughly one.
     * Rolled from the floor seed (never per-client), so a party either all
     * has one on the floor or none of them does.
     */
    hiddenStairsChance: 0.05,
    /** Secret room footprint (the one-floor treasure detour). */
    secretRoomWidth: 13,
    secretRoomHeight: 9,
    /**
     * Items strewn across the secret room. Generous on purpose — this is
     * the entire reward for a ~1-in-20-floors find, and unlike a Monster
     * House it costs the player nothing to clear.
     */
    secretRoomItems: 8,
    /**
     * Share of hidden-stairs detours that lead to the Secret BAZAAR rather
     * than the treasure room (doc 30 §1.3.2).
     *
     * EoS rolls its hidden-stairs destination from a table and both halves
     * are common; a coin flip is the honest reading of "one of two places"
     * and it means a player who finds two staircases in a run has most
     * likely seen both. Derived from the floor seed, never per-client, for
     * the reason `hiddenStairsChance` is: a party walks into ONE room.
     */
    secretBazaarChance: 0.5,
    /** Bazaar footprint — wider than the treasure room: five stalls stand in it. */
    secretBazaarWidth: 17,
    secretBazaarHeight: 9,
    /** Loose items on the bazaar floor. Fewer than the room's — you came to shop. */
    secretBazaarItems: 2,
    /**
     * Base prices in Poké for the three stalls that sell a SERVICE, before
     * the depth markup (`dungeonShopDepthMarkup`, shared with Kecleon so the
     * two money sinks scale together).
     *
     * EoS's bazaar is free for story reasons and priced by Kangaskhan-storage
     * logic nowhere; a price model had to be invented, so these are set
     * against what the same effect costs in the bag: a full-team heal is
     * worth several Oran Berries (a 100 Poké berry), a belly refill an Apple
     * or two, and an escape the Escape Orb's own counter price.
     */
    secretBazaarPrices: { heal: 350, belly: 120, escape: 500 },
    /** Distinct wares Ursaring lays out (seeded per floor, like a stall's). */
    secretBazaarWares: 3,
    /**
     * Swalot's ceiling: he hands back a floor item other than the one given,
     * picked evenly among every one whose SELL value is at most this share
     * of the SELL value traded away (`bazaarTradeReturn`). Above 1, so a lucky
     * swap can come back a little better, but most of that pool is cheaper
     * and he trades down on average, which is the gamble — EoS's Swalot is
     * a lottery, not a fair exchange.
     */
    secretBazaarTradeShare: 1.1,

    // ─── Sealed chambers & their keys (doc 30 §1.3.3) ───
    /**
     * Per-floor chance a sealed staircase spawns — a visible, locked way
     * down that only a Key opens. Rarer than the hidden staircase because a
     * player without a Key can only look at it.
     */
    sealedChamberChance: 0.12,
    /** Chamber footprint (the Key's one-floor reward detour). */
    sealedChamberWidth: 9,
    sealedChamberHeight: 7,
    /**
     * Items strewn in the chamber, NOT counting the deposit box the chamber
     * always holds — the box is the reason to spend the Key.
     */
    sealedChamberItems: 3,
    /**
     * Share of a floor's enemies placed ON its secondary terrain rather than
     * on plain ground, when the terrain can hold anyone at all (water: Water
     * dwellers, fliers and Ghosts; lava: Fire types; chasm: fliers and
     * Ghosts). A quarter is
     * enough that the river reads as inhabited without the floor's roster
     * collapsing into whatever happens to swim.
     */
    secondaryTerrainSpawnShare: 0.25,

    // ─── In-dungeon Kecleon shop (doc 30 §1.3, G3) ───
    /** Distinct wares on a stall's carpet (inclusive, seeded per floor). */
    dungeonShopStockSize: { min: 4, max: 8 },
    /**
     * Price markup per dungeon level over the hub counter's price. Linear:
     * at 0.03 a DL-30 stall charges ~1.9× the guild price and a DL-60 one
     * ~2.8×, which is the depth being sold — somebody carried it down there.
     */
    dungeonShopDepthMarkup: 0.03,
    /**
     * The shallowest dungeon level whose Kecleon stalls may stock a row, for
     * the rows that have one (`dungeonStallCandidates`). The Y-Ray Specs
     * (#6643): Explorers of Sky sells them only at Zero Isle South's Kecleon
     * shop, a place this game does not have, so they are a deep stall's ware
     * instead, and never the town counter's (`shopWeight: 0`). Ursaring's
     * shelf is the stall's own stock function, so it follows. Stall wares
     * are part of a seeded floor: a change here bumps `GENERATOR_VERSION`.
     */
    stallMinDungeonLevel: { yray_specs: 70 } as Readonly<Record<string, number>>,
    /**
     * How long a Kecleon pay-up sheet or a bazaar stall waits for the wallet
     * to be read again before it opens on the figure it already had
     * (`DungeonTurnStore.rereadWallet`). One profile read from IndexedDB
     * takes a few ms; the bound is only there so a save that never answers
     * cannot hold the shop shut.
     */
    shopWalletReadMs: 1500,
    /** What Kecleon PAYS for your item, as a share of his own asking price. */
    dungeonShopSellShare: 0.35,
    /**
     * Evolution items by rarity band (`evolution-band.config.ts`, owner
     * 2026-12-04, #5498). Every number the evolution stall, the tier-2
     * deposit boxes and the 5-star notice treasure read lives here, so none of
     * those tickets edits this file. Explorers of Sky's numbers are the
     * reference (`docs/faq/evolution.txt` §4.3).
     */
    evolutionItems: {
        /**
         * Share of a designated dungeon's Kecleon stalls that are evolution
         * stalls instead. A floor builds a stall 10% of the time
         * (`kecleonShopFloorChance`), so 0.4 puts an evolution stall on
         * about 4% of that dungeon's floors, a little better than even odds
         * over a twenty-floor trip. It was chosen when a stall was on 20% of
         * floors, for EoS's 8–9% per eligible floor.
         */
        stallShare: 0.4,
        /** Distinct items on an evolution stall (inclusive, seeded per floor). */
        stallStockSize: { min: 3, max: 5 },
        /**
         * What an evolution stall prices an item from before the depth
         * markup (`dungeonBuyPrice`), by band. NOT the registry's 3000: run
         * money is only what the run found (~330 Poké a floor at DL 48), and
         * at 3000 a DL-48 Water Stone costs 7320, a whole dungeon's piles.
         * EoS sold every item at 1000, and so do we (owner, 2026-12-04):
         * the special band's rarity comes from where its stalls are, not
         * from its price.
         */
        stallBasePrice: { common: 1000, special: 1000 },
        /**
         * What each tier-2 deposit box can hold, by band (owner, 2026-12-04,
         * #5498 option 2). A box draws uniformly from its bands' items, so
         * its name tells the player what kind of find it is: a Pretty Box
         * holds a common item, a Shiny Box a special one, and a Deluxe Box a
         * special or treasure one (3 of its 20 items are ribbon-type).
         */
        tier2BoxBands: {
            box_pretty: ['common'],
            box_shiny: ['special'],
            box_deluxe: ['special', 'treasure'],
        } as Record<'box_pretty' | 'box_shiny' | 'box_deluxe', readonly EvolutionBand[]>,
        /**
         * Which tier-2 box a floor places, weighted by dungeon level (the
         * depth ramp). A box is opened in town, long after its floor is
         * gone, so depth acts here, where the box is placed. Weights move
         * linearly from `shallow` at `shallowLevel` and below to `deep` at
         * `deepLevel` and above. Every box stays possible at every depth:
         * jackpots can turn up early (owner, 2026-12-04), they are just
         * likelier deep. Per tier-2 box that is a ribbon-type item about
         * 0.75% of the time at the shallow end and about 4.5% at the deep end.
         */
        tier2BoxByDepth: {
            shallowLevel: 10,
            deepLevel: 80,
            shallow: { box_pretty: 70, box_shiny: 25, box_deluxe: 5 },
            deep: { box_pretty: 25, box_shiny: 45, box_deluxe: 30 },
        },
        /**
         * Chance a daily board notice of `boardTreasureMinDifficulty` stars
         * or more also pays a treasure-band item (`lib/items/board-treasure.ts`).
         * EoS paid each of the three on 1.7–2.7% of its 5-star-and-up jobs.
         * 5-star notices come only from dungeons past index 85 (one or two a
         * day), so 0.06 is about one treasure notice every ten days.
         */
        boardTreasureChance: 0.06,
        boardTreasureMinDifficulty: 5,
    },
    /** Explorers of Sky's exclusive items (doc 88): each knob says whether its number is the source's. */
    exclusiveItems: {
        /**
         * The share of eligible daily notices that also pay a type Dust
         * (`town/lib/missions/board-dust.ts`, which says who is eligible).
         * Doc 88 gives no rate, so this is a starting value to tune. The
         * real boards of 2026 to 2031 then offer 195 to 212 Dusts a year,
         * about one every two days.
         */
        boardDustChance: 0.5,
        /**
         * Only a box from before 2026-12-22 (the plain `treasure_box` id): a
         * box that knows its foe reads the three numbers after this one.
         * The chance that a Treasure Box holds an item for the team
         * (`shared/lib/items/treasure-box.ts`): one that helps a species in
         * the party when Xatu opens it. The rest of the time it is any of
         * the box's 220 items. The source gives no rate, so this is a
         * starting value to tune.
         */
        treasureBoxTeamShare: 0.5,
        /**
         * Hunting (owner, 2026-12-22): when a Treasure Box holds an exclusive
         * item, the chance it is one that helps the foe that left the box.
         * The rest of the time it is any of the box's 220 items.
         */
        treasureBoxFoeShare: 0.5,
        /**
         * The letdown (owner, 2026-12-22, "2/10"): the chance that a
         * Treasure Box holds an ordinary item a job pays instead of an
         * exclusive one. Explorers of Sky's is about 4 in 10. Rolled before
         * `treasureBoxFoeShare`, so 20% of boxes are ordinary, 40% fit the
         * foe and 40% are any of the 220.
         */
        treasureBoxOrdinaryShare: 0.2,
        /**
         * Whose reward list the ordinary item is from: a board notice of
         * this many stars (pmd-contracts' `BOARD_REWARD_TUNING.itemBands`).
         * Two stars pay common and uncommon items (food, berries, seeds,
         * orbs), never a deposit box or a band. A starting value to tune.
         */
        treasureBoxOrdinaryStars: 2,
        /**
         * The chance that a foe the team knocks out on an expedition leaves
         * a Treasure Box (`TurnEngine.setTreasureBoxChance`). Bosses leave
         * none. A starting value to tune.
         */
        treasureBoxDropChance: 0.02,
        /**
         * What `treasureBoxDropChance` is multiplied by when the Pokémon that
         * made the knockout has a `boxDropUp` egg item (§8 EX-4c). The source
         * says only "a higher chance", so this is a starting value to tune.
         */
        treasureBoxDropUpScalar: 2,
        /**
         * What "sometimes" is for the 58 `counterStatus` items (§8 EX-6b):
         * the chance a hit sets one off. Explorers of Sky's own figure, one
         * constant every such item reads: `ov10_022C45B4`, 30 (pret/pmd-sky
         * at 0952645, `asm/overlay_10_rodata_022C4584.s`), rolled as
         * `DungeonRandInt(100) < 30` in `src/overlay_29_0230BBAC.c`.
         */
        counterStatusChance: 0.3,
        /**
         * The reactions to a hit (§8 EX-6c): turning Invisible (Heart
         * Brooch), speeding up (Eon Veil) and slowing the attacker (Slowpoke
         * Hat, Spina-Scarf). EoS rolls the counter statuses' own constant,
         * `ov10_022C45B4`, for them (the table `ov29_023535DC`).
         */
        hitReactionChance: 0.3,
        /**
         * The lake trio's Robes (§8 EX-6c, `lowHpWarp`): EoS's
         * `ov10_022C45B0`, 50, while HP is under a quarter of the maximum
         * (`HasLowHealth`, `src/dungeon_logic_4.c`).
         */
        lowHpWarpChance: 0.5,
        lowHpWarpFraction: 0.25,
        /**
         * The three birds' Veils (§8 EX-6c, `endureChance`): the chance a
         * fatal hit leaves 1 HP. EoS's `ov10_022C4834`, 50
         * (`asm/overlay_10_rodata_022C464C.s`).
         */
        endureChance: 0.5,
        /**
         * Rainbow Veil (§8 EX-6c, `statusReflect`): the chance a status move
         * goes back at its user. EoS's `ov10_022C483C`, 60, rolled in
         * `ExecuteMoveEffect` (`asm/overlay_29_0232E864.s`).
         */
        statusBounceChance: 0.6,
        /**
         * Chatot Scarf (§8 EX-6c, `moveReflect`): the chance a foe's move
         * goes back at it. EoS's `CHATOT_SCARF_BOUNCE_CHANCE`, 20
         * (`src/dungeon_parameters_1.c`).
         */
        moveBounceChance: 0.2,
        /**
         * How much likelier a Kecleon Shop is on every floor of a run whose
         * team has a `kecleonShopUp` item (§8 EX-6d): EoS's
         * `KECLEON_SHOP_BOOST_CHANCE_MULTIPLIER`, 0x133 in 8.8 fixed point,
         * about ×1.2 (`asm/overlay_10_rodata_022C464C.s`).
         */
        kecleonShopChanceScale: 0x133 / 0x100,
        /**
         * The same for Hidden Stairs (`hiddenStairsUp`): EoS's
         * `HIDDEN_STAIRS_SPAWN_CHANCE_MULTIPLIER`, 0x133 too. It scales
         * `hiddenStairsChance`.
         */
        hiddenStairsChanceScale: 0x133 / 0x100,
        /**
         * NOT FROM THE SOURCE, and kept by the owner, 2026-12-22 (§8 EX-6d).
         * With a `pickupUp` item, the chance that Pickup also works for a
         * holder whose hands are full, sending its find to the Treasure Bag.
         * EoS raises Pickup from 25% to 33% a floor (`ov10_022C4520`, 25;
         * `ov10_022C4858`, 0x159, ×1.35), but this game's Pickup always
         * works with empty hands, so there is no chance here to raise. The
         * number is EoS's raised one; what it rolls for is this game's rule.
         */
        pickupFullHandsChance: 0.33,
        /**
         * The HP a `berryHeal` item gives back when its holder eats or
         * drinks anything (§8 EX-6h), flat, on top of what the food does. The
         * wiki says "some HP"; EoS's number is `ov10_022C4864`, 10
         * (`asm/overlay_10_rodata_022C464C.s`), used at the end of
         * `ApplyItemEffect` (`src/overlay_29_0231CBC8.c`).
         */
        berryHealHp: 10,
        /**
         * The share of the plain Exp. award an `xpScale` item adds (§8
         * EX-6h): EoS's `EXCLUSIVE_ITEM_EXP_BOOST`, 12 (percent,
         * `asm/overlay_10_rodata_022C4584.s`), added in `AddExpSpecial`
         * (`src/dungeon_logic_2.c`). The wiki the source table was read from
         * rounds it to 1.1; the owner chose EoS's (2026-12-22).
         */
        expBoost: 0.12,
        /**
         * What "sometimes" is for the nine `ppOnDamage` items (§8 EX-6f): the
         * chance that damage gives a PP back. EoS's `ov10_022C45C4`, 30
         * (`asm/overlay_10_rodata_022C4584.s`), rolled in `ApplyDamage`
         * (`src/overlay_29_02308FBC.c`).
         */
        ppOnDamageChance: 0.3,
        /** The PP that comes back, to one move that is missing some: the 1 of `RestoreRandomMovePP(defender, defender, 1, 0)` there. */
        ppOnDamageAmount: 1,
        /**
         * How far a straight throw flies under Long Toss (§8 EX-6f): EoS's 99
         * tiles, in place of its 10 (`UseThrowableItem`,
         * `asm/overlay_29_022F52CC.s`). A wall or a body stops it first.
         */
        longTossRange: 99,
        /**
         * The chance that a foe knocked out by the holder of a `pokeDropUp`
         * item leaves Poké (§8 EX-6g), when it left no box. EoS's
         * `ov10_022C4650`, 10 (`asm/overlay_10_rodata_022C464C.s`), rolled at
         * the end of `TrySpawnEnemyItemDrop` (`src/overlay_29_0230F8AC.c`).
         * No other foe there leaves Poké either.
         */
        pokeDropChance: 0.1,
        /**
         * NOT FROM THE SOURCE, and kept by the owner, 2026-12-22 (§8 EX-6g). The
         * type AI Brooch turns its holder into when a Fairy move hits it. EoS
         * has no Fairy type, so its table (`CONVERSION_2_TYPES`) has no row.
         * Fire, Poison and Steel resist Fairy; Steel is the one that table
         * already gives for two types (Poison and Dragon).
         */
        fairyResistType: 'Steel' as const,
    },
    /**
     * Shopkeepers and their posse use the Lv90 row of ZappedAmpharos's Level
     * Up Stats FAQ (v1.01a), #352: 330 HP and 255 in every combat stat,
     * independent of floor depth. This is our chosen threat level, not a
     * claim about EoS's spawn level. Stargleam's Recruitment Guide, "Fighting
     * Kecleon", supplies double-speed pursuit.
     */
    kecleonStats: { level: 90, maxHp: 330, atk: 255, def: 255, spAtk: 255, spDef: 255 },
    kecleonTravelSpeed: 2,
    /** Calm keepers are neutral to AI. Only a theft turns them (owner 2026-12-29). */
    kecleonAggro: { ignorePassiveTargets: true },
    /** Thievery brings two more brothers onto the current floor at once (owner 2026-12-29). */
    kecleonTheftWave: { min: 2, max: 2 },
    /**
     * After the wave, one more every `intervalTurns` turns while the thief is
     * on the floor, in place of the ordinary reinforcements. 3 is Explorers of
     * Sky's (`SPAWN_COOLDOWN_THIEF_ALERT`, against 36 for ordinary Pokémon).
     * It has no cap of its own there beyond its 16 enemy slots; `maxOnFloor`
     * is ours, the living Kecleon a floor holds at once.
     */
    kecleonPursuit: { intervalTurns: 3, maxOnFloor: 8 },
    /**
     * Rank points docked at run end for walking out with unpaid goods, per
     * 100 Poké of loot stolen: ceil(stolen ÷ 100 × this), so 150 Poké costs
     * 3, never more than the cap (`shopTheftRpPenalty`). The guild hears
     * about it; the shop brothers talk.
     */
    kecleonTheftRpPenaltyPer100: 2,
    kecleonTheftRpPenaltyCap: 60,
    /**
     * A rank tier's money and items are paid once per save (owner
     * 2026-12-19, Discord #bugs 12-18: steal, drop a tier, climb back, and
     * the tier paid again). Climbing back into a tier already paid gives
     * this instead, about an Escape Orb's worth (`rankUpsFor`).
     */
    rankRepeatReward: { itemId: 'escape_orb', qty: 1 },

    /**
     * White impact flashes: each preset is the NOMINAL length in ms that
     * `whiteFlash` below shapes into the drawn flash (`applyScreenFlash`).
     */
    screenFlash: {
        explosion: 90,
        monsterHouse: 140,
    },

    /**
     * The one white flash, for the whole game (owner R9, 2026-11-28: the
     * flashes were "a bit too abrupt/jarring"). Every white flash goes
     * through `white-flash.ts`: the cutscene director's `flashWhite`, the
     * Keeper `{ flash }` direction and the dungeon's `screenFlash` presets.
     * A call site still names a nominal length; the flash drawn is:
     *
     * - `peak`: the most white it ever puts over the picture (camera alpha).
     *   Phaser's own flash starts at full white, which was the jolt.
     * - `riseMs`: the climb to the peak, eased, instead of a cut to it.
     * - `fadeStretch` × the nominal length, and never under `minFadeMs`: the
     *   eased fade back out, longer than the nominal so it settles instead
     *   of snapping off.
     * - `reducedMotionPeak`: under reduced motion the beat keeps its timing
     *   and sound but the wash stays this faint, below WCAG 2.3.1's
     *   general-flash threshold on any background (`white-flash.spec.ts`
     *   sweeps it against `FLASH_LUMINANCE_LIMIT`).
     *
     * Two flashes in a row also start at least a third of a second apart,
     * whatever gap a call site asks for, so no sequence can reach 2.3.1's
     * three flashes a second.
     *
     * White FADES (the director's `fadeToWhite` / `fadeFromWhite`, the title
     * wash) keep their lengths and cover fully (the Keeper arrivals swap
     * sprites under them), on the same eased curve instead of a linear one.
     */
    whiteFlash: {
        peak: 0.5,
        reducedMotionPeak: 0.08,
        riseMs: 80,
        fadeStretch: 1.8,
        minFadeMs: 240,
    },

    /**
     * The one camera rumble, for every cutscene and Keeper scene (owner
     * playtest 2026-11-29: "the camera shake in the pecharunt scene and any
     * others like it need to be less jarring"). Every story shake goes
     * through `camera-rumble.ts`: the cutscene director's `rumble`, which
     * the Keeper arrivals, a cast member's dash-in, the `{ shake }`
     * direction, Moltres' scene and the square's cutscenes call.
     *
     * Phaser's own shake jumps to a new random offset every frame at full
     * strength until it stops, and its offset grows with the SQUARE of the
     * camera zoom (the effect scales it by the zoom and the camera's matrix
     * scales it again), so at the dungeon's zoom 5 the old light shake
     * (0.006) reached 288 canvas px either way. A rumble is a sway instead:
     *
     * - `strengths`: a named rumble's peak, in canvas px on the 1920 x 1080
     *   canvas at ANY zoom, and how long it lasts. `nudge` is a body landing
     *   (a dash-in), `light` the swift mood's arrival, `heavy` a
     *   thunderclap or a quake. Vertical swings are `yShare` of the
     *   horizontal ones.
     * - `riseMs`: the eased climb to the peak; then it decays, eased, to
     *   nothing over the rest of `ms`.
     * - `hz`: swings a second across (the vertical runs `yHzRatio` times
     *   that, so the path is never one straight line).
     * - Never stacked: a rumble asked for while a stronger or equal one runs
     *   is dropped, and a stronger one takes over from where the first one
     *   is. Capped per scene: one director plays at most `maxPerScene`, and
     *   none within `minGapMs` of the last one it started (a gang dashing in
     *   one after another is one bump, not three).
     * - Reduced motion: no rumble at all.
     */
    cameraRumble: {
        strengths: {
            nudge: { amplitudePx: 3, ms: 240 },
            light: { amplitudePx: 5, ms: 340 },
            heavy: { amplitudePx: 9, ms: 520 },
        },
        riseMs: 50,
        hz: 11,
        yShare: 0.6,
        yHzRatio: 1.37,
        maxPerScene: 3,
        minGapMs: 1_500,
    },

    /**
     * A WebGL context the browser took and has not given back
     * (`webgl-context-watch.ts`). It is usually back within a second or two,
     * so by `stayedLostAfterMs`, with the player looking, it is not coming:
     * the render-failure page says so. Tuning by feel, not measured.
     */
    contextLoss: {
        stayedLostAfterMs: 10_000,
        /** How often the watch asks. */
        checkEveryMs: 1_000,
    },

    /**
     * A town map that is ready for the player and draws nothing but black
     * (`black-picture-watch.ts`). `blackAfterMs` is how long it may before
     * each step back to a picture is tried: the camera opened again, then the
     * graphics built afresh, then the render-failure page. Longer than any
     * fade. `sampleEveryMs` is how often the picture is read off the GPU once
     * it has been seen whole; until then it is read at every check. Tuning by
     * feel, not measured.
     */
    blackPicture: {
        blackAfterMs: 6_000,
        checkEveryMs: 1_000,
        sampleEveryMs: 30_000,
    },

    /**
     * The loading curtain over every scene handoff (doc 66,
     * `SceneLoadingService`).
     */
    sceneLoading: {
        /** A load shorter than this is a plain cut to black and back: no progress line (owner, 2026-10-28). */
        indicatorAfterMs: 500,
        /** The square's "Checking on your team's rescue…" line waits this long: nobody pressed anything for it (owner, 2026-12-30). */
        rescueCheckAfterMs: 1_000,
        /** From here the card says the connection is slow, whatever the health signal says. */
        slowAfterMs: 5_000,
        /**
         * Then it stops waiting quietly and offers Retry. Above
         * `spriteRequestTimeoutMs`, so one sprite that times out (and falls
         * back) never reads as a stalled scene.
         */
        timeLimitMs: 30_000,
        /**
         * Phaser's game loop counts as stopped once `game.loop.frame` has not
         * moved for this long while the tab is visible and the loop is not
         * parked (`game-loop-watch.ts`): a throw inside Phaser's frame step
         * ends its requestAnimationFrame chain for good, and the curtain then
         * offers Reload. Far above any frame a busy page draws, and a main
         * thread blocked that long delays the watch's own ticks too.
         */
        loopStoppedAfterMs: 5_000,
        /** How often the loop watch reads the frame count. */
        loopCheckEveryMs: 1_000,
        /**
         * The request bound on every file a scene's preload queues
         * (`BaseScene.preload`). Phaser gives each file `timeout: 0`, no
         * bound at all, and the file's own value wins over the loader's
         * (`capQueuedFileTimeouts`), so one hung request held a scene in
         * LOADING for good: the beach cold open's painting, queued in its
         * preload since #1496, on the resetting edge of nightly run
         * 44364007468. The same figure as a sprite file's bound; a file
         * that already has a bound keeps it.
         */
        fileTimeoutMs: 20_000,
        /**
         * The waits before a dungeon floor's tileset is asked for again when
         * neither it nor a stand-in loaded (`DungeonScene.floorTileset`): a
         * link that dropped for a moment is back before the player is asked.
         * No new try starts past `timeLimitMs`; the card asks then.
         */
        tilesetRetryDelaysMs: [1_000, 3_000],
        /**
         * A place's name stays up at least this long, so a door whose scene
         * is cached reads as a title card rather than a flash of text. The
         * load counts toward it. A dungeon floor holds `floorCardHoldMs`.
         */
        placeTitleHoldMs: 600,
        /**
         * A door fades the room out under the curtain for this long before
         * the handoff (doc 66 §5, concept A, owner 2026-10-28). A road needs
         * none: the map fades its own camera out first.
         */
        coverMs: 200,
        /**
         * A road out of a map (`runDeparture`, `district-departure.ts`) has
         * this long from the walk into the exit to Phaser starting the
         * handoff: the 300 ms fade, the camp's 3D view coming down and the
         * scene class. Past it the map is given back, faded in, with a line
         * saying the road did not open (owner prod 2026-11-28: the camp
         * stayed black for good). Once the handoff has begun the curtain's
         * own `timeLimitMs` takes over. A hidden tab's clock waits for it.
         */
        roadOutLimitMs: 10_000,
        fadeInMs: 300,
        reducedFadeMs: 80,
        /**
         * The share of a lift the card's words take to fade out, so the
         * place's name is gone before the scene shows through instead of
         * hanging over it and its HUD (hub UI audit 2026-11-06).
         */
        cardLiftShare: 1 / 3,
        /**
         * The dungeon's chunk is warmed once the first world scene is up
         * (`SceneCatalog.prefetch`, #4924), when the browser is idle, or
         * after this long at the latest. It is also the whole wait where a
         * browser has no `requestIdleCallback` (Safari).
         */
        prefetchIdleTimeoutMs: 4_000,
    },

    /** Minimum black title hold; asset loading consumes this time, never adds to it. */
    floorCardHoldMs: 900,
    floorEntryFadeOutMs: 150,
    floorEntryFadeInMs: 300,
    /** Short, nonzero fades avoid a hard flash for reduced-motion players. */
    floorEntryReducedFadeMs: 80,

    /**
     * Monster House ambush (doc 30 §1.7): how far from the leader a live
     * enemy still counts as "the house is on you", in Chebyshev tiles.
     *
     * The ambush BGM ends when the house ROOM is empty AND nothing is this
     * close — room-emptiness alone would cut the music the moment the pack
     * chased you into the corridor, which is the least calm point of the
     * whole encounter.
     */
    monsterHouseCalmRadius: 8,

    /**
     * Floor under how long an ambush lasts, in ms — the poll above cannot
     * end one sooner however empty the room looks.
     *
     * The host holds its own flag while the wave loads, so this is really
     * the PUPPET's guard: a puppet pours nothing (its wave arrives over the
     * wire) and would otherwise read the room as cleared on the frame after
     * the trigger replicated. Long enough to cover a normal replication
     * round-trip, short enough that a house you genuinely one-shot still
     * hands the BGM back promptly.
     */
    monsterHouseMinAmbushMs: 3000,

    /**
     * Longest the leader's next turn waits, in ms, for a sprung Monster
     * House's wave to land (`TurnEngine.waitForHouseWave`). The wave loads a
     * sprite per member, about 1.8s on a warm CDN. Before this hold the
     * leader kept walking through that load and could be out of the room
     * before anything arrived. As in Explorers of Sky, the house now springs
     * and its Pokémon are there before you act again. The bound is what a
     * stalled CDN costs: a pause, then the turn goes on and the wave lands
     * when its sprites do, as it always did.
     */
    monsterHouseWaveHoldMs: 4000,

    /**
     * A Pokémon that joins mid-floor (a reinforcement, a trap's summon, a
     * boss's wave) is awaited inside the round, so its sprite may hold the
     * turn this long in all, ms, however many bodies one call brings. In that
     * time a failed load is asked for again, `spawnSpriteTries` asks at most,
     * `spawnSpriteRetryMs` apart; then the body stands as the Substitute with
     * its own stats and moves (owner, 2026-12-24).
     */
    spawnSpriteHoldMs: 4000,
    spawnSpriteTries: 3,
    spawnSpriteRetryMs: 250,

    /** How often a page on screen notes that it is still alive, ms (`TabCrashMarkerService`, the `ran` and `away` tags). */
    tabCrashBeatMs: 10_000,

    /**
     * How many species of a floor's spawn pool a PHONE loads ahead of any
     * reinforcement (`TurnEngine.prewarmSpawnPool`), the likeliest first. A
     * desktop loads them all. A pool is up to 28 species at about 11 MiB of
     * sheets each, and as much again in decoded images, and Safari ends a tab
     * that holds too much (Sentry PMD-ONLINE-HA, 2026-12-27). One that was not
     * loaded ahead is fetched as it arrives, within `spawnSpriteHoldMs`.
     */
    phoneSpawnPrewarm: 6,

    /**
     * Longest Mega Evolving waits for the Mega's sprite, ms. It is awaited
     * inside the round, so past this the body transforms in the art it has
     * and the new one is drawn when it comes (`drawLateMega`).
     */
    megaSpriteHoldMs: 4000,

    /**
     * A round still running this long after the leader's action, ms, lets the
     * ground menu open on it (`DungeonTurnStore.menuOpensInHold`): a round
     * that never ended used to leave the player no way to the menu either.
     */
    roundHoldMenuMs: 1500,
    /**
     * …and this long in, ms, it is reported with where the time went
     * (`TurnEngine.onRoundHeld`), and again each time it passes. The time the
     * player took over a question inside the round is not counted.
     */
    roundHoldReportMs: 10_000,
    /**
     * A reported round in which no step has begun or ended for this long, ms,
     * is a freeze; any other is only long. Above every bounded wait inside a
     * round (`megaSpriteHoldMs`, the engine's 2s on an animation).
     */
    roundStillMs: 5000,

    /**
     * The ambush drop-in (`monster-house-drop.ts`): the wave falls into the
     * room instead of appearing in it.
     *
     * Every number here is cosmetic — the engine has registered all five
     * spawns before the first sprite moves, so none of this is a stall and
     * none of it is on any await. `heightPx` is in WORLD px (a tile is 24),
     * so 48 is two tiles up — and the dungeon camera runs at
     * `dungeonZoom.base` 5, which makes that ~240 screen px, a third of a
     * 720-tall viewport. Three tiles put the start of the fall off the top
     * of the screen for anything landing above the leader; two keeps the
     * whole drop in view without making it a gentle descent.
     *
     * Total wave time is `(size-1)*staggerMs + fallMs + squashMs` ≈ 670ms at
     * a wave of 5, which is under the time it takes to read the banner that
     * announces it — deliberately, see this app's pacing history.
     */
    monsterHouseDrop: {
        heightPx: 48,
        fallMs: 300,
        staggerMs: 70,
        /**
         * How fast a member fades in as its own fall starts. Both sprites
         * are invisible until then, so a staggered member does not hang
         * motionless in the air waiting for its turn.
         */
        appearMs: 90,
        /** Landing squash (half out, half back); no bounce — see the module. */
        squashMs: 90,
        squashScaleX: 1.15,
        squashScaleY: 0.85,
        /**
         * The shadow starts a pinprick and grows into the landing — the one
         * cue that says the sprite is ABOVE its tile and not beside it.
         */
        shadowStartScale: 0.25,
        /** Reduced motion: a staggered fade replaces the fall entirely. */
        reducedFadeMs: 140,
    },

    /**
     * The chance, in percent, that a dungeon floor builds a Kecleon Shop
     * (owner, 2026-12-22; 20 until generator 22). Every floor of every
     * dungeon and mode, the tutorial's hand-set floor excepted; the team's
     * `kecleonShopUp` item scales it (`exclusiveItems.kecleonShopChanceScale`).
     * Explorers of Sky's own floors mostly carry 5 to 10.
     */
    kecleonShopFloorChance: 10,

    // ─── Floor hazards by dungeon level (floor-generation-profile.ts) ───
    /**
     * The floor generator's `trap_density` and `monster_house_chance` by
     * dungeon level (owner, 2026-12-04, after the Discord feedback that
     * early dungeons should lay no traps, as no early Mystery Dungeon game
     * does). Both were flat before: 5 and 20 on every floor, DL 3 included.
     * The last row's trap density is that old value, which is Explorers of
     * Sky's usual mid-game figure. DL 3-5 is Tiny Woods to Mt. Thunder, 6-8
     * Mt. Blaze to Buried Relic, 9-11 Lightning Field to Northwind Field,
     * 12-14 Surrounded Sea to Aegis Cave: Rock.
     *
     * The Monster House chances were 5/10/15/20 until generator 20 (owner,
     * Discord 2026-12-19: "swung a little too far on the later dungeons").
     * Once generator 18 built houses at all, a player met one on about 18%
     * of floors from DL 15 (about 20,000 registry floors measured; a floor
     * with a Kecleon Shop never has one), so one run in twenty met four or
     * more in its first eight floors. They were 5/8/10/12 in generators 20
     * and 21. Since generator 22 (owner, 2026-12-22: "original Monster House
     * rates") a dungeon Explorers of Sky has too plays its own chance on each
     * floor (`EOS_MONSTER_HOUSE_CHANCES`), and this column is the rule for
     * everything else (our own dungeons, the Pit, a raid, a seeded run): 5,
     * the original's common figure, and still none to DL 5.
     * `floor-generation-profile.spec.ts` measures the rate on real floors.
     *
     * What a density lays is dungeon-mystery's draw, not the number itself:
     * `RandRange(floor(d / 2), d)` is `floor(d / 2)` up to `d - 1` traps, so
     * 1 lays none, 2 lays exactly 1, 3 lays 1-2 and 5 lays 2-4 (Wonder Tiles
     * are drawn from the same tiles, `trapIdentityAt`). The wiki's
     * floor-generation page states those counts from this table.
     *
     * DL 9-11 was density 1 from 2026-12-04 to generator 21, so it laid
     * none, against the owner's intent of one a floor (answered on #5508,
     * 2026-12-06). It is 2 now: one trap a floor.
     *
     * `houseTrapMax` is how many traps a Monster House lays among its items
     * (`monster_house_trap_max`, generator 21; player report 2026-12-19: six
     * traps in one small room on a DL 15+ floor). The house picks 6-7 of its
     * tiles and makes each a trap on a coin flip, Explorers of Sky's rule, so
     * a house laid about 3.5 traps (up to 7) on top of the floor's own. Now a
     * pick past the cap lays nothing: neither a trap nor an item, so the
     * house's loot does not grow. The cap is half the floor's own density,
     * rounded down (2 at DL 15+, 1 at DL 12-14), and 0 below DL 12, where a
     * floor's own one trap is the band's whole share.
     *
     * Read through `getFloorTrapDensity` / `getMonsterHouseChance`, which
     * `floorGenerationProps` lays into every floor at a dungeon level: an
     * expedition, a job, a rescue, a party run, a story descent, the Pit
     * and a raid alike (a dungeon's own house chance is laid over the
     * column, `floorGenerationProfile`). A mode or dungeon that wants a set
     * of its own adds a row to `floorPropertyOverrides`, never a branch
     * here. Enemy density stays flat (4) on purpose.
     */
    floorHazardsByDL: [
        { maxDL: 5, trapDensity: 0, monsterHouseChance: 0, houseTrapMax: 0 },
        { maxDL: 8, trapDensity: 0, monsterHouseChance: 5, houseTrapMax: 0 },
        { maxDL: 11, trapDensity: 2, monsterHouseChance: 5, houseTrapMax: 0 },
        { maxDL: 14, trapDensity: 3, monsterHouseChance: 5, houseTrapMax: 1 },
        { maxDL: 100, trapDensity: 5, monsterHouseChance: 5, houseTrapMax: 2 },
    ],
    /**
     * Per-dungeon (or per-mode) floor settings laid OVER the dungeon-level
     * curve (owner, 2026-12-04): how a special dungeon gets an experience
     * of its own without touching the base. Keyed by the run's floor
     * profile id (`DungeonRunService.floorProfileId`): the mode's id for the
     * Pit (`PIT_ID`, 'the-pit') and a raid (`RAID_ID`, 'weekly-raid'),
     * whose floors wear a borrowed dungeon's skin, otherwise the dungeon's
     * own registry id. A row is partial: what it names wins, everything
     * else is the curve's for that floor's DL (and `room_flags` merges
     * flag by flag). The tutorial floor keeps its own overrides
     * (`tutorialFloorProperties`), which win over all of this.
     *
     * The Pit's row is empty on purpose: today it plays the base curve at
     * its own DL. It is here so the hook has a user and a spec.
     */
    floorPropertyOverrides: {
        'the-pit': {},
    } as Readonly<Record<string, FloorPropertiesOverride>>,

    // ─── Traps (trap-table.ts, trap-effect-handler) ───
    /**
     * Dungeon level at which a floor starts drawing from the 'mid' trap
     * weights, and then the 'late' ones (doc 02's difficulty axis is DL).
     * Below trapBandMidDl a floor lays nuisances; from trapBandLateDl it is
     * allowed to lay the traps that can end a run.
     */
    trapBandMidDl: 10,
    trapBandLateDl: 30,
    /** Chestnut Trap: flat damage, EoS-style (never scales with level). */
    trapChestnutDamage: 10,
    /**
     * The two blast traps damage by a share of each victim's OWN max HP, not
     * a flat number: a flat 25 one-shot a level-5 starter (19 HP) and was
     * pocket change to a level-60 one. Radius is in tiles — 3×3 is 1, 5×5
     * is 2 — and the floor keeps a blast from being a tickle at low level.
     */
    trapSelfDestructHpFraction: 0.25,
    trapSelfDestructRadius: 1,
    trapExplosionHpFraction: 0.5,
    trapExplosionRadius: 2,
    trapBlastMinDamage: 5,
    /** Summon Trap: how many enemies appear around the stepper (inclusive). */
    trapSummonMin: 1,
    trapSummonMax: 3,
    /**
     * Summon Trap: how many times it springs before it is spent and leaves
     * the floor (owner 2026-12-02: "ideally a summon trap only works 1 or
     * twice and that's it"). Every other trap stays armed for as long as the
     * floor lasts; this one called up to three more enemies each time, so
     * an armed-forever one refilled the floor to
     * `maxEnemiesAfterReinforcements` as fast as the party could clear it.
     *
     * The count is the floor's, not the stepper's: it travels in the party's
     * trap ledger (`FloorTrapState.uses`) and in the quicksave
     * (`PmdRunState.trapUses`). 0 turns the limit off and restores the
     * armed-forever trap. Read through `trapUseLimit` (`trap-rules.ts`).
     */
    trapSummonUses: 2,
    /**
     * Does a WILD Pokémon's step spring these three traps? `false` for all
     * of them (owner 2026-12-02): only the player's side sets them off, as
     * in the original games, where wild Pokémon never trigger a trap. A wild
     * Pokémon walks over the plate and nothing happens: no reveal, no log
     * line, no use spent.
     *
     * These are the three whose effect lands on the FLOOR rather than on
     * the stepper, so an enemy pacing a corridor out of sight used them
     * against the player:
     *  - Summon: 1 to 3 more enemies per step, up to the floor's enemy cap;
     *  - Pokémon: up to `trapPokemonMaxSpawns` of the floor's unclaimed
     *    items turned into enemies per step, loot the player never saw;
     *  - Trigger: the Monster House sprung before the party reached it, or,
     *    on a floor without one, one more enemy per step.
     * A Random Trap sprung by a wild Pokémon never picks one that is off
     * here either. Every other trap still catches whoever stands on it.
     * Read through `enemySpringsTrap` (`trap-rules.ts`).
     */
    trapSummonEnemiesSpring: false,
    trapPokemonEnemiesSpring: false,
    trapTriggerEnemiesSpring: false,
    /**
     * Does a WILD Pokémon's step spring any OTHER trap (every one but the
     * three above, whose own flags decide)? `false` (Discord pass dec7,
     * owner-approved 2026-12-06): Explorers of Sky's `TryTriggerTrap`
     * (pmdsky-debug overlay29) does nothing when the stepper is on the
     * trap's own team, and a floor's traps are the wild side's, so a wild
     * Pokémon walks over every one of them. The Wonder Tile is not a trap
     * and still works for whoever stands on it.
     *
     * Until then every other trap caught a wild Pokémon too (G1,
     * 2026-09-14), and the Grudge Trap was the one that hurt: a wild
     * Pokémon tripping it out of sight cursed every enemy on the floor, so
     * the party's next knockouts emptied their moves' PP. `true` restores
     * that rule (and `grudgeTrapRelativeToStepper` then decides who a wild
     * stepper's Grudge curses).
     */
    trapEnemiesSpring: false,
    /** Pokémon Trap: ceiling on floor items turned into enemies at once. */
    trapPokemonMaxSpawns: 3,
    /** Mud Trap: stages knocked off the one stat it picks. */
    trapMudStages: 1,
    /**
     * Grudge Trap: WHOSE side is cursed when it goes off.
     *
     * EoS states the trap as "every ENEMY on the floor is afflicted with
     * Grudge", and EoS only ever has one stepper — you. Here traps fire for
     * whoever stands on them (G1), so the sentence needs a frame of
     * reference, and `false` (the default) keeps the literal one: the
     * hostile side is cursed, whoever sprang it. A Rattata that trips a
     * Grudge Trap curses its own kind, which is the reading that keeps the
     * trap a HAZARD — the mirror reading would make an enemy stepping on one
     * a small gift to you.
     *
     * `true` switches to the relative reading: the STEPPER's foes are cursed,
     * so an enemy springing it grudges your party instead.
     *
     * Only a wild stepper tells the two readings apart, and with
     * `trapEnemiesSpring` off (shipped) no wild Pokémon springs it at all.
     */
    grudgeTrapRelativeToStepper: false,
    /**
     * Sticky Trap: how many bag slots' worth of chance the stepper's HELD
     * item is worth in the one roll that decides what gets glued down
     * (doc 30 §1.4).
     *
     * The roll is uniform over "candidate slots": every clean bag slot is
     * one, and the holder's own clean held item is this many. 1 — the EoS
     * default — makes the held slot just another slot, so a leader with a
     * fat bag rarely loses the scarf and an ally carrying one thing always
     * does. Raise it to punish held items specifically; **0 turns held
     * stickying off entirely** and restores the bag-only behaviour that
     * shipped with G5.
     *
     * Only the LEADER has a bag, so for an ally this is the whole roll:
     * weight 0 means an ally stepping on a Sticky Trap loses nothing, which
     * is what it did before.
     */
    stickyTrapHeldItemWeight: 1,
    /**
     * No-Slip Cap (a lookalike, doc 06 §3.12): the chance, each personal
     * turn while a team member holds one, that one clean bag pile turns
     * sticky (`TurnEngine.rollNoSlipCap`).
     *
     * The owner's own number (2026-12-23), on purpose between our old
     * assumed 0.02 and Explorers of Sky's average of about 0.27 (its chance
     * climbs each turn; doc 06 §3.12 has the source). 1 in 10 glues down
     * one pile about every ten turns.
     */
    noSlipCapStickyChancePerTurn: 0.1,
    /**
     * Wonder Tile: how many status conditions one tile may shake off at
     * once. EoS wipes the lot, and so do we — the knob exists so a future
     * "one at a time" ruling is a number here rather than a rewrite of
     * `TrapEffectHandler.wonderTile`. 0 would make the tile stat-only,
     * which is what it did before 2026-09-20.
     */
    wonderTileMaxStatusesCured: 99,
    /**
     * The chance that a floor lays one EXTRA Wonder Tile on top of its traps
     * (owner, 2026-12-04, answering phearow's "at least one Wonder Tile per
     * floor" from Discord: raise it, but never guarantee one).
     *
     * How Explorers of Sky places them: a Wonder Tile is a trap. Its floor
     * build (`SpawnNonEnemies`, ported in `floor-generator/dungeon.ts`) lays
     * `RandRange(trap_density / 2, trap_density)` trap tiles, and each one's
     * type is drawn from that floor's trap weights in mappa_s.bin, where the
     * Wonder Tile is one entry among the traps (SkyTemple's wiki, "Dungeon
     * Floor": Wonder Tiles count as traps and toward the trap density).
     * Nothing in EoS guarantees one, and a floor with trap density 0 lays
     * none. Ours does the same through `trapIdentityAt` (weight 4 in
     * every band of `trap-table.ts`), so before this knob a floor at DL 1-11
     * never had one (`floorHazardsByDL` laid no traps there) and a floor
     * from DL 15 had about 8-9%. Since generator 21 a DL 9-11 floor lays one
     * trap, which may be a Wonder Tile; DL 1-8 still lays none.
     *
     * This roll is the step past EoS: a seeded per-floor chance, independent
     * of trap density, of one more Wonder Tile on a plain room tile
     * (`layBonusWonderTile`, floor-dressing.ts). At 0.15 an early floor has
     * a 15% chance of one and a deep floor about 22% with the trap pool's;
     * a three-floor Tiny Woods run sees one on about 39% of runs. 0 turns it
     * off; 1 would be the guarantee the owner declined.
     */
    wonderTileFloorChance: 0.15,
    /**
     * The spring beat (doc 30 §1.2): a trap or tile that goes off on a tile
     * the leader can see pops there and plays its burst for this long
     * BEFORE its effect lands (`trap-spring-animation.ts`). The turn engine
     * awaits it at the one trap resolution point (`TurnEngine.onTrapSpring`),
     * so it moves nothing in the round's order and draws nothing from the
     * seeded stream. Reduced motion keeps the length and drops the motion.
     */
    trapSpringMs: 320,
    /** Half the pop: the trap's sprite scales up to `trapSpringPopScale` in this, and back in this. */
    trapSpringPopMs: 110,
    trapSpringPopScale: 1.35,

    // ─── Items (item-use-handler) ───
    /** Default throw distance in tiles when the item doesn't specify one. */
    throwRange: 10,
    /**
     * Pierce Band (owner 2026-12-23): extra damage the holder's throws do for
     * each level it has above `pierceBandThrowFromLevel`. 0.01 is ×1.2 at
     * level 40, ×1.5 at 70 and ×1.8 at 100, and it multiplies with Power
     * Pitcher. The owner asked for 0.02 with one condition: no throw more than
     * about 10% over an average move. A Blast Seed with Power Pitcher broke it
     * (84 against 65 at level 40), so the number is 0.01, where the same seed
     * does 72. Measured in docs/audit/held-item-value.md §4.
     */
    pierceBandThrowDamagePerLevel: 0.01,
    /** The level up to which a Pierce Band adds no throw damage. */
    pierceBandThrowFromLevel: 20,
    /** Half-angle tangent: 1 gives a 90-degree forward cone for ammunition. */
    throwAimConeSlope: 1,
    throwWhirlStepMs: 45,
    throwMinDurationMs: 120,
    throwMaxDurationMs: 450,
    throwMsPerPixel: 1.2,
    throwArcHeightPx: 28,
    throwArcHeightPerPixel: 0.3,
    throwSpriteScale: 0.8,
    /**
     * Trawl's gathering (doc 95 §4.3): every item on the floor reaches the
     * leader together, however far off it lay, so the pick opens after one
     * beat on every floor. Under the turn loop's 2s animation bound.
     */
    trawlGatherMs: 600,
    /**
     * The box a furniture piece's own art is contain-fitted into on a dungeon
     * floor tile (and in flight when thrown): the size of an `item/` sprite,
     * 16x16 on the CDN, so a Crate is a pickup's size and not a tile's
     * (`floor-item-art.ts`).
     */
    floorItemArtPx: 16,
    throwFallbackRadiusPx: 3,
    /** Chance grimy food poisons, sleeps or muzzles the eater (Survivalist IQ halves it). */
    grimyStatusChance: 0.3,
    /**
     * Most food items one Grimy Trap spoils; it rolls 1 to this many (EoS:
     * "a few at most", owner 2026-12-06). Only `food` is eligible.
     */
    grimyTrapMaxItems: 3,

    // ─── Spawns & enemy AI ───
    maxEnemiesPerFloor: 4,
    /**
     * The percent chance that each of a floor's opening wild Pokémon is
     * asleep when the team arrives, by dungeon level (Discord 2026-12-24,
     * approved by the owner the same day; `wild-sleep.ts`).
     *
     * Explorers of Sky gives each SPECIES a chance and no dungeon one: 8%
     * for 518 of its 600 entries, 8.6% on average (doc 02 §5.2 has the
     * sources). The last row is that 8%. The first dungeons get a little
     * more, so a new player meets one early: a sleeper is a free first hit,
     * or a fight to walk around.
     *
     * Asleep until a team member stands next to it or it loses HP. Never a
     * reinforcement, a Monster House's Pokémon, a trap's summons, a boss, a
     * mission's Pokémon or a shopkeeper. `pnpm sim:wild-sleep` prices a
     * change here: on the bots, neither these rows nor 25% everywhere
     * moved a clear rate past the noise.
     */
    wildSleepByDL: [
        { maxDL: 5, percent: 12 },
        { maxDL: 14, percent: 10 },
        { maxDL: 100, percent: 8 },
    ],
    /**
     * Turns spent ON A FLOOR between reinforcement spawns ("Something is
     * stirring..."). Counted per floor, never from the run-wide turn number —
     * see the world phase for why that distinction is the whole bug.
     *
     * 36 → 55: the mainline games let a floor breathe for a good while before
     * restocking it, and at 36 a thorough explorer was tripping the spawn
     * two or three times per floor. 55 keeps reinforcements a pressure on
     * people who linger rather than a tax on people who explore.
     */
    reinforcementIntervalTurns: 55,
    /**
     * Hard ceiling on live enemies once reinforcements start topping a floor
     * up. Above maxEnemiesPerFloor on purpose — the floor is allowed to get
     * busier than it started — but bounded so a long floor never becomes a
     * corridor of wall-to-wall enemies.
     */
    maxEnemiesAfterReinforcements: 8,

    // ─── The floor has a clock (doc 30 §1.3 — EoS's turn limit + wind) ───
    /**
     * Turns a floor will tolerate before the wind blows the team out. EoS's
     * number for a regular floor, and the reason belly, Escape Orbs and the
     * stairs matter at all: without it a floor can be farmed forever and
     * every resource in the run is optional.
     *
     * Counted on the SAME per-floor clock the reinforcements use (the shared
     * half of the world phase), so in a party it advances once per round for
     * everyone rather than once per step per client.
     */
    floorTurnLimit: 1000,
    /**
     * The Pit's own limit. The Pit is an endless descent whose whole pressure
     * is depth per unit of resources, and its floors are small — 500 keeps a
     * pit floor a sprint without ever cutting a normal exploration short.
     *
     * Boss arenas and dojo mats are the other two exceptions and they get no
     * number at all: the arena ends by annihilation and has no stairs to run
     * for, and a bout already has `dojoTurnLimitRounds`. Both pass 0 to
     * `TurnEngine.setFloorTurnLimit` (0 = the floor has no clock).
     */
    pitFloorTurnLimit: 500,
    /**
     * The Pit's faint song (owner 2026-12-10, epic #84: "perish song
     * happening at very low percents in the 104 trial pit would be fine"):
     * the chance a wild Pokémon sings Perish Song as it faints in the Pit
     * of 104 Trials, and nowhere else (`faint-song.ts`). One draw per wild
     * faint; when it lands, every foe of the singer on the floor hears it
     * (Protect and Soundproof still hold), with no accuracy roll on top, so
     * this number is the whole rarity. Bosses and decoys never sing.
     * 1% until 2026-12-24, when players said it only drained resources and
     * the owner made it rarer; 0.25% until 2026-12-27, when more players
     * complained and the owner set it to 0.1%.
     */
    pitFaintPerishSongChance: 0.001,
    /**
     * The level a Daily Descent's team enters at (doc 87 §4.1, SR-2): every
     * member a copy at exactly this level, with that level's learnset
     * (`seededCopyOf`), so the team you own decides who walks in and never
     * how strong they are. The Pit's entry level (`PIT_ENTRY_LEVEL`), because
     * a seeded run is the Pit's shape and plays the Pit's enemy ramp
     * (`pitEnemyLevel`), which is tuned against a level-5 start. A Weekly
     * Trial's preset members carry their own authored level instead.
     */
    seededRunEntryLevel: 5,
    /**
     * The three warnings, by turns REMAINING when each prints (EoS prints
     * them at limit-250 / -150 / -50). Paired with their i18n key here so a
     * retuned threshold can't drift away from the line that announces it.
     */
    floorWindWarnings: [
        { turnsLeft: 250, key: 'story.dungeon.wind.stirring' },
        { turnsLeft: 150, key: 'story.dungeon.wind.approaching' },
        { turnsLeft: 50, key: 'story.dungeon.wind.windy' },
    ],
    /** How long a wind warning holds the HUD banner, in ms. */
    floorWindBannerMs: 2600,
    /**
     * The same for a line of two sentences, as the Pit's about registering
     * (doc 103 §7): about 140 characters at 17 a second. A press still puts it away.
     */
    floorLongBannerMs: 8000,

    // ─── The dungeon camera is a privilege, not a given (doc 06 §3.8) ───
    /**
     * THE SWITCH. `true` (shipped 2026-09-20, owner's call) means the dungeon
     * camera only zooms while the leader holds a pair of Farsight Specs.
     *
     * What it COSTS a player when true, stated plainly because this is the
     * one setting here that takes an ability away rather than retuning one:
     * a party with no Specs can no longer pull the view out to see the room
     * they are standing in, or push it in past the default. The wheel and the
     * two-finger pinch both stop changing anything; the camera is pinned at
     * `dungeonZoom.base` for the whole run. That is the point — zooming out
     * to 1 turns a corridor crawl into a top-down map with the tension
     * removed — but it IS a removal, and a playtester will feel it as
     * "zoom stopped working" unless they know about the item.
     *
     * Flipping it to `false` restores the pre-2026-09-20 behaviour exactly:
     * everyone zooms, and the Specs become a redundant curio rather than a
     * broken one (they still "grant" zoom, they just grant what is already
     * free). Nothing else has to change — every input route in the dungeon
     * reads this through the one predicate, `canZoomDungeon()` in
     * `item-registry.ts`, and `item-registry.spec.ts` asserts both states.
     */
    dungeonZoomRequiresSpecs: true,
    /**
     * The dungeon camera's zoom. `base` is the only zoom a party without the
     * Specs ever sees (and the zoom every run starts at); `min`/`max`/`step`
     * bound what the Specs unlock. `step` is a whole notch per wheel click —
     * the pinch is continuous between the same two bounds.
     */
    dungeonZoom: {
        base: 5,
        min: 1,
        max: 10,
        step: 1,
    },
    /**
     * How hard the dungeon camera chases the leader each frame, 0..1 — the
     * `lerp` of `startFollow`. 0.1 is a soft chase that lags ~14 world px
     * behind a walking leader and closes it over ~20 frames when he stops.
     *
     * It was written out at every `startFollow` call site until 2026-09-22;
     * it is one number now because `followDungeonLeader` is one call site
     * (camera-pixel-grid.ts). Raising it towards 1 does NOT make motion
     * crisper — at 1.0 the camera re-quantises a moving target every frame
     * and the measured screen-jitter gets worse, not better; that file's
     * table has the numbers.
     */
    dungeonCameraLerp: 0.1,
    /**
     * Framing a boss arena's painting (owner 2026-11-23: "we should just have
     * the camera positioned and zoomed so we don't need to fill any extra
     * gap, if we really needed some extra padding, make it subtle and dont
     * use hard edged tiles"). `boss-arena-framing.ts` and
     * `boss-arena-padding.ts` read these.
     *
     * - `maxFillZoom`: how far the dungeon's own zoom may rise past
     *   `dungeonZoom.base` so a wide game (up to 22:9) shows nothing but the
     *   painting. The narrowest arena (432 px) on the widest game (2640 px)
     *   needs 6.11; at 6.5 the view is still about 7 tiles tall and 17 wide.
     * - `fillZoomStep`: the fill zoom is rounded UP to this, for the same
     *   reason `bossSceneCamera.zoomStep` is a half: finer than that shimmers
     *   as the camera follows.
     * - `paddingCellPx`: world px per texel of the soft padding around the
     *   painting (its edge colors, averaged, extended and blurred).
     * - `paddingFadePx`: how far past the painting's edge the padding takes
     *   to reach black, the camera's own background, in world px.
     * - `paddingBlurCells`: the box blur's radius in padding texels (three
     *   passes, near enough a Gaussian).
     * - `paddingFadeInMs`: the padding fades in over this once the
     *   painting's pixels are read (a cut under Reduce motion).
     */
    bossArenaFrame: {
        maxFillZoom: 6.5,
        fillZoomStep: 0.5,
        paddingCellPx: 8,
        paddingFadePx: 160,
        paddingBlurCells: 2,
        paddingFadeInMs: 250,
    },
    /**
     * The boss scene's camera (owner playtest 2026-10-07: "the boss is off
     * screen — I only see the portrait and the box"). At `dungeonZoom.base`
     * the 1080-px-tall view is 9 tiles of world; the boss stands 4 rows above
     * the walk-in target, so a camera on the leader put it at the top edge,
     * and the story box covers the bottom third. `BossSceneCamera` frames
     * the boss, its stand-ins and the party in the strip the HUD and the box
     * leave clear, zooming out down this ladder only as far as it must.
     *
     * - The legibility floor is stated in what a person sees: a tile is
     *   never drawn under `minTileCssPx` on the page, and the zoom never goes
     *   under `minZoom` whatever the screen. 20 CSS px is the smallest tile
     *   the game already asks anyone to read — the dungeon at its normal
     *   zoom on a portrait phone (5 x 24 game px on a 180-CSS-px canvas).
     *   So a desktop may pull back to 2x (48 CSS px a tile at 1080p), a
     *   landscape phone to about 2.5x, and a portrait phone not at all.
     *   Below the floor the scene pans to whoever is speaking instead.
     * - `zoomStep` 0.5: whole and half zooms only. A half zoom draws each
     *   texel 4 or 5 screen px wide, which FIT's own canvas scale already
     *   does on every screen that is not exactly 1920x1080; anything finer
     *   than a half shimmers as the camera moves.
     * - `marginPx` is world px kept clear round the cast (half a tile).
     * - `easeInMs` / `easeOutMs`: into the framing as the scene opens, and
     *   back to the leader and the dungeon's zoom before input opens.
     *   `adjustMs` is any later re-frame — the box turned out taller than
     *   the estimate, or the next speaker in the pan fallback.
     * - `dialogSettleMs`: how long after a batch opens the box is measured —
     *   past its 140 ms entry animation (styles.scss `pmd-dialog-in`).
     * - `replySettleMaxMs`: the longest a party vote's answer waits, page
     *   clock, for the question's box to stop changing height before the
     *   scene frames around it and says the reply. The box's own longest
     *   path is a shrink: `DIALOG_RESIZE`'s 350 ms hold and 180 ms ease
     *   (a growth is at most 150 + 180 ms). Only a box still moving waits.
     * - `storyBoxDesignPx`: the box's height before one has been measured, a
     *   two-line box in the dialog's own design px (16px padding top, 20px
     *   bottom, 2 x 24px lines, the frame border). Only the first framing of a
     *   visit uses it; a taller box, once measured, replaces it.
     * - `compactStoryBoxDesignPx`: the same for a phone's compact box (one
     *   line beside a docked 40px face and the name row over it, 6px padding
     *   top and 10px bottom, the frame border): 87 CSS px at the phones'
     *   1.3 magnification, measured in a browser at 480x320 and 800x480
     *   (2026-10-13). A two-line line grows it to the 35% cap.
     *
     * Reduce motion (Settings, defaulted from the OS) cuts instead of easing.
     */
    bossSceneCamera: {
        minZoom: 2,
        minTileCssPx: 20,
        zoomStep: 0.5,
        marginPx: 12,
        easeInMs: 700,
        easeOutMs: 600,
        adjustMs: 400,
        dialogSettleMs: 250,
        replySettleMaxMs: 1000,
        storyBoxDesignPx: 112,
        compactStoryBoxDesignPx: 67,
    },
    /**
     * Floor on how often a refused zoom may re-print its HUD line, in ms.
     *
     * A wheel notch fires in bursts and a pinch fires every frame, both far
     * faster than a line can be read; without a floor the banner would
     * re-`seq` itself continuously and never finish animating in. Longer than
     * the banner's own hold would leave silent gaps mid-gesture, so this sits
     * comfortably under `floorWindBannerMs`.
     */
    dungeonZoomRefusalCooldownMs: 1200,
    /**
     * Left-click to walk in a dungeon (#4540). The planner, its stop rules
     * and the pointer facing are `features/dungeon/lib/click-walk/`; the
     * scene wires them. Every number the feature uses lives here, the
     * scene's included, so wiring it never edits this file again.
     *
     * - `maxSearchNodes`: the most tiles one plan may expand. 10,608 is a
     *   whole PATCHED floor (136 x 78, `tile-config.ts`), so any tile the
     *   leader has explored is in reach on the largest floor the generator
     *   makes (an original floor is 56 x 32, 1,792). The search only walks
     *   explored, standable tiles, so a real plan expands far fewer.
     *   Deliberately NOT the enemy AI's 200-node cap (`findPath`), which
     *   gives up after a room or two.
     * - `blockedReplans`: how many times one walk re-plans round a body
     *   standing on its next tile before it ends `blocked`.
     * - `pointerFaceDeadZonePx`: world px either side of the leader's
     *   centre in which the pointer faces nothing: half a 24-px tile, so
     *   the pointer inside the leader's own tile leaves the facing alone.
     * - `heldRetargetMs`: while the left button is held, how often the
     *   scene re-reads the tile under the pointer and retargets the walk.
     * - `markerFadeMs`: how long the destination marker takes to fade once
     *   the walk ends (reduced motion removes it at once).
     * - `mapSnapTiles`: a press on the MINIMAP (owner 2026-12-04) that lands
     *   on a wall or the unexplored walks to the nearest tile a click would
     *   take, up to this many tiles away. A map tile is 6 design px, a
     *   couple of screen px on a phone, so a finger needs the slack; 2 is a
     *   corridor's width either side, never the next room.
     */
    dungeonClickWalk: {
        maxSearchNodes: 10_608,
        blockedReplans: 1,
        pointerFaceDeadZonePx: 12,
        heldRetargetMs: 120,
        markerFadeMs: 250,
        mapSnapTiles: 2,
    },
    /**
     * X-Ray Specs' reveal radius in TILES, measured chebyshev from the
     * leader — or `null` for the whole floor, which is what PMD's own Specs
     * do and what ships.
     *
     * The knob exists because "the whole floor" is the strongest possible
     * answer to "how much does this show", and a radius is the obvious way
     * to walk it back without writing new code for it.
     */
    xrayRevealRadiusTiles: null as number | null,
    /** Extra enemies a sprung Monster House pours into its room. */
    monsterHouseWaveSize: 5,
    /** Sight range in corridors (2 tiles in original PMD). */
    corridorSight: 2,
    /** Sight range in rooms (large — simulates "whole room" visibility). */
    roomSight: 8,
    /** Turns of memory before losing track of target. */
    aiMemoryTurns: 4,
    /**
     * Z-targeting (player aim assist, not an AI stat): how far a
     * line-of-sight enemy can be and still be face-snapped to. Wider than
     * corridorSight — the player can SEE further than corridor AI does,
     * and aiming is UX, not balance.
     */
    zTargetSight: 6,
    /** Minimum adjacent walkable tiles to consider a position "in a room". */
    roomNeighborThreshold: 4,
    /**
     * Partner move scoring (`ally-move-scoring.ts`, #5608). A partner values
     * a damaging move by what it is expected to take off each foe it
     * catches, as a share of that foe's max HP (capped at the HP the foe has
     * left), so these numbers are in "foes' worth of HP".
     *
     * - `allyKoBonus`: added per foe the move would knock out if it lands,
     *   times the odds it lands. A KO ends that foe's turns, which no share
     *   of HP says; half a foe makes a sure finisher beat a stronger move
     *   that may miss.
     * - `allyPpTieShare`: two values within this share of the better one are
     *   a tie, and the move with more PP left wins it (the regular attack
     *   spends none, so it wins every tie it is in).
     * - `allyChargeMoveShare`: a two-turn move's worth per turn spent
     *   (Solar Beam, Fly, Dig: one turn charging, one striking).
     * - `allyRecoilWeight`: recoil taken, as a share of the user's own max
     *   HP, is subtracted at this weight.
     * - `allySelfConfusionCost`: a rampage that leaves its user confused
     *   (Outrage, Thrash, Petal Dance, Raging Fury: doc 83 §3.1) costs this
     *   much, times the odds a strike lands. Half a foe, as a knockout is
     *   worth: 7 to 12 turns of half its actions going astray, so a partner
     *   does not rampage on a foe a plain hit finishes.
     * - `allyWeakTypePickerLean`: Weak-Type Picker's extra lean on a
     *   super-effective hit (×1.5 on that foe's value).
     * - `allyIqTargetLean`: Efficiency Expert's lean toward a hurt foe
     *   (up to ×1.5 at no HP left) and Exp. Go-Getter's toward a
     *   high-level one (×1.5 at the partner's own level, more above it).
     */
    allyKoBonus: 0.5,
    allyPpTieShare: 0.1,
    allyChargeMoveShare: 0.5,
    allyRecoilWeight: 1,
    allySelfConfusionCost: 0.5,
    allyWeakTypePickerLean: 0.5,
    allyIqTargetLean: 0.5,
    /**
     * A partner at or under this share of its max HP stops trading blows
     * (enemy-ai `lowHpAction`, #5608): a heal that reaches it outranks an
     * attack, and with none it steps back beside the leader, out of every
     * foe's reach. The same share of the LEADER's HP makes a team heal that
     * reaches the leader outrank an attack. Above Escapist's quarter, so a
     * holder heals or steps back first and only breaks off lower down.
     */
    allyLowHpFraction: 1 / 3,
    /**
     * "Go after foes" is the order to fight: a partner under it keeps
     * swinging down to this share, and only then heals or steps back.
     */
    allyLowHpFightFraction: 0.15,
    /**
     * A partner spends no turn on a status or setup move against a foe
     * under this share of its max HP (enemy-ai `pickBestMove`, #5608): a
     * foe that low is a hit or two from gone, and a Thunder Wave on it is a
     * turn the foe gets to swing back. Enemies do not read it.
     */
    allyStatusMinTargetHp: 0.25,
    /**
     * A partner at range with no damaging move that reaches (owner
     * 2026-12-09, enemy-ai `partnerRangedSupport`): what the turn spent
     * closing in (or holding) is worth, in the currency of a status move's
     * share. A status or team-support move whose own range reaches is
     * scored as its share of this, and one weighted draw takes the turn:
     * Growl's generic 0.5 is cast one turn in three, the rest of the time
     * the partner walks on. Enemies do not read it.
     */
    allyRangedStatusTurn: 1,
    /**
     * A partner's stat drop (Growl, Leer, Screech, Sand Attack…) is worth a
     * turn only on a foe with a lowered stage still above this, on the PMD
     * 0–20 scale (neutral 10): two Growls, and then it attacks. Before, the
     * generic status read never looked at stages, so a partner could call
     * the same drop for as long as the foe stood. Enemies do not read it.
     */
    allyDebuffMinStage: 8,
    /**
     * A partner's self stat boost (#5608, `EnemyAI.tryAllyBuff`: Swords
     * Dance, Nasty Plot and the rest of `SELF_ATTACK_BOOSTS`), cast while a
     * foe closes in and nothing is adjacent yet.
     *  - `allyBuffFoeRange`: the foe is at most this many tiles away
     *    (Chebyshev). A foe farther off may never arrive, and a boost cast
     *    for nothing is a turn the leader walked alone.
     *  - `allyBuffMaxStage`: the raised stage is under this, on the PMD
     *    0–20 scale (neutral 10, at EoS's counts: Swords Dance +2, Howl +1):
     *    one Swords Dance, or two Howls, and then it attacks.
     *  - `allyBuffMinHp`: at least this share of max HP; a hurt partner's
     *    turn is worth more on a heal or a step back.
     *  - `allyBuffShare`: the chance it spends an eligible turn on it,
     *    rolled once, like a setup row's share.
     */
    allyBuffFoeRange: 4,
    allyBuffMaxStage: 12,
    allyBuffMinHp: 0.5,
    allyBuffShare: 0.5,
    /**
     * A partner's step toward a foe (#5608, `crowdSafeStep` in
     * `ally-positioning.ts`) is refused when this many foes or more could
     * strike its landing tile, if another step brings a foe into reach of a
     * ranged move instead or holding keeps it beside the leader. A foe
     * already beside the leader is not counted: stepping in there joins his
     * fight (`EnemyAI.foesBeside`). Two: one foe at a time is a fair trade;
     * two is the pocket a corridor mouth exists to avoid.
     */
    allyCrowdFoes: 2,
    /**
     * The leash (owner 2026-12-06, dec7 review). A partner more than
     * `allyLeashTiles` tiles (Chebyshev) from the leader, or out of its own
     * sight of him (`corridorSight` / `roomSight` and a clear line), walks
     * back along the route he took before it does anything else
     * (`EnemyAI.leashStep`). Before, it fought whatever stood beside it
     * while he walked on, and a greedy step toward him led it into dead
     * ends in a winding corridor.
     *  - `allyLeashTiles`: the distance it may stray with him still in view.
     *  - `allyLeaderRouteTiles`: how many tiles the leader walked off are
     *    kept as that route (`TurnEngine.leaderRoute`). A partner further
     *    back than that, or off the route, finds its way by A*.
     *  - `allyLeashSearchNodes`: the most tiles that A* may expand once
     *    the usual 200-node search has found nothing
     *    (`EnemyAI.farPathStep`, #6135). 10,608 is a whole patched floor
     *    (136 x 78, `tile-config.ts`), as `dungeonClickWalk.maxSearchNodes`,
     *    so an ally lost a room or two away, after a warp, a knockback or a
     *    co-op escort's spawn, still gets its step back. Not the enemy AI's
     *    200-node `findPath`, which runs out in the first room and left it
     *    to a greedy step into the wall nearest him.
     */
    allyLeashTiles: 4,
    allyLeaderRouteTiles: 32,
    allyLeashSearchNodes: 10_608,
    /**
     * Enemy move scoring (enemy-ai `pickBestMove`): every status move is
     * scored as a SHARE of the best damaging move's score, so the weights
     * below stay comparable across levels and dungeon tiers. The generic
     * share is the launch heuristic (doc 07 §3); the rest are the G4a
     * defensive states, which are only worth a turn in the right situation.
     */
    aiStatusMoveScore: 0.5,
    /** Protect is a read, not an opener: near-worthless with nobody adjacent. */
    aiProtectScoreAdjacent: 0.6,
    aiProtectScoreDistant: 0.05,
    /** A screen is worth a turn only against a foe of the matching category. */
    aiScreenScoreMatched: 0.6,
    aiScreenScoreUnmatched: 0,
    /** Safeguard / Mist: steady utility, never a priority. */
    aiDefensiveUtilityScore: 0.3,
    /**
     * Counter / Mirror Coat: a read on a foe of the matching category; Metal
     * Burst answers anything. Worth less than a screen — a screen softens
     * every hit, a reflection only pays out on the hits the holder survives.
     */
    aiReactiveScoreMatched: 0.4,
    aiReactiveScoreUnmatched: 0,
    /**
     * The G4b utility states, in the same share-of-best-damage currency.
     * Leech Seed and Curse are slow bleeds: worth a turn early, worthless
     * once the fight is nearly over, so both sit below a real attack.
     */
    aiLeechSeedScore: 0.5,
    aiCurseScore: 0.4,
    /**
     * Taunt and Encore only pay against a foe the lock actually costs
     * something — a target with no status move to shut, or no last move to
     * repeat, scores the unmatched weight and never rolls.
     */
    aiTauntScoreMatched: 0.5,
    aiEncoreScoreMatched: 0.4,
    aiLockScoreUnmatched: 0,
    /** Infatuation: half a foe's turns is worth about half a turn. */
    aiInfatuationScore: 0.5,
    /** A decoy is a free body between you and the foe — but only one. */
    aiDecoyScoreAdjacent: 0.5,
    aiDecoyScoreDistant: 0.1,
    /**
     * The G4c four. Ingrain roots the user, so it is only ever worth a turn
     * when nothing is next to it and it has HP to win back: below
     * `aiIngrainHpFraction` of max, with the nearest foe further than a step.
     * Anything else and the AI has rooted itself in front of a Machop.
     */
    aiIngrainScore: 0.4,
    aiIngrainHpFraction: 0.5,
    /**
     * Perish Song kills every foe that hears it, anywhere on the floor. It
     * scores high because the payoff is total (each foe's 15% roll is not
     * weighed), and it is scored like the other locks: 0 against a floor
     * where every foe it can reach is already counting down.
     */
    aiPerishSongScore: 0.7,
    /**
     * Torment and Disable are Taunt and Encore's shape: worth a turn only
     * against a foe that has actually cast something to take away, and never
     * worth a second one against the same foe (`aiLockScoreUnmatched`).
     */
    aiTormentScoreMatched: 0.4,
    aiDisableScoreMatched: 0.4,
    /**
     * The G4d exotics a MOVE can reach. Four of the eight are produced only
     * by items and abilities, so no AI weight can apply to them — their rows
     * in `STATUS_MOVE_SCORING` are `undefined` and this block has no knob for
     * them, which is the honest shape rather than dead numbers.
     *
     * Rest (Napping) is Ingrain's shape and then some: the user is asleep,
     * not merely rooted, so it needs to be hurt enough to be worth it AND
     * have nothing next to it. The HP gate is lower than Ingrain's for that
     * reason — a nap in front of a foe is a free kill for the foe.
     */
    aiNappingScore: 0.5,
    aiNappingHpFraction: 0.35,
    /** Nightmare: sleep plus a bleed, so it scores above a plain sleep. */
    aiNightmareScore: 0.6,
    /** Foresight / Odor Sleuth: nothing at all unless a Ghost is looking. */
    aiExposedScoreMatched: 0.4,
    /** Magnet Rise: worth a turn only against something carrying Ground. */
    aiMagnetRiseScoreMatched: 0.5,
    /**
     * Dungeon moves 1/2's self and team moves, as shares of the best
     * damaging move like every row above. Endure is a read on a lethal hit:
     * worth a turn only with a foe next to the user and its HP already low.
     * The rest are steady utility while a foe is in sight.
     */
    aiEnduringScore: 0.5,
    aiEnduringHpFraction: 0.35,
    aiFocusEnergyScore: 0.35,
    aiSureShotScore: 0.25,
    aiAquaRingScore: 0.3,
    aiFollowMeScore: 0.3,
    /**
     * A team cure (Heal Bell, Aromatherapy, Refresh …) when someone it
     * reaches is afflicted, and a heal (Synthesis, Moonlight, Swallow …)
     * when someone it reaches is below `aiTeamHealHpFraction` of max HP.
     * Neither is worth anything otherwise.
     */
    aiTeamCureScore: 0.5,
    aiTeamHealScore: 0.5,
    aiTeamHealHpFraction: 0.5,

    // ─── IQ skills ───
    /** Practice Swinger boost duration (turns). */
    practiceSwingerTurns: 2,

    // ─── Sparring (doc 25 §4–§6) ───
    /**
     * Sparring seats: the party cap (`partyMaxPlayers`), so a free-for-all
     * can seat everyone; 1v1 and 2v2 fix their own counts.
     */
    dojoMaxSeats: PARTY_MAX_PLAYERS,
    /**
     * Rounds a match runs before the turn limit decides it on team HP%.
     * Long enough that a cagey 2v2 is a real match, short enough that two
     * players who refuse to engage are not stuck forever.
     */
    dojoTurnLimitRounds: 60,
    /** Bounds on an author-chosen turn limit (0 in the ruleset = no limit). */
    dojoTurnLimitMin: 10,
    dojoTurnLimitMax: 300,
    /**
     * Level sync ceiling. The cap applies to temporary COPIES of the roster
     * (pmd-damage takes level as a pure input) — a spar never touches the
     * saved Pokémon, so nothing here can write back to a level.
     */
    dojoLevelCapDefault: 50,
    dojoLevelCapMin: 5,
    dojoLevelCapMax: 100,
    /** Series length options are odd so a best-of always has a winner. */
    dojoBestOfDefault: 1,
    dojoBestOfMax: 7,
    // ─── The Colosseum (doc 64) ───
    /**
     * Every Colosseum number: the bank's ladder, the army run, its money,
     * the kit, seeds and orbs. The owner's rule (2026-10-26) is that the
     * mode is tuned from HERE, quickly, so nothing below is restated in code.
     * `pnpm sim:colosseum runs` (doc 64 v2 §13.2) plays the army bots over
     * whole runs and measures what a change to this block does to how far a
     * run gets and what it earns, before it ships.
     */
    colosseum: {
        /**
         * The launch switch (`ColosseumGateService`). On since the owner
         * opened the arena to players after the v2 rework (2026-11-04): every
         * player meets Hitmonchan and the arena building on the Guild
         * Grounds, and the dojo's own Gate still decides who goes in. Off
         * again hides both from players; `?dev` admins and the e2e suite
         * still see them.
         */
        playerOpen: true,
        /**
         * The bank's ladder, one row per tier (the last row is the big
         * night's). `bodies` is the TOTAL head count the generator aims for
         * (both sides), from a 2v1 opener to a 30v30; `levels` is the band
         * fighters are drawn from; `band` is the favourite's win share the
         * generator sizes a row into. `pit` is the arena the row is fought
         * in, in 24px tiles, sized for the head count. The exhibitions play
         * whole rows; the army run reads one side of rows `cardRows`, cut to
         * six (doc 64 v2 §3.2).
         */
        ladder: [
            { bodies: [3, 5], levels: [8, 14], band: [0.8, 0.92], pit: [16, 10] },
            { bodies: [5, 8], levels: [10, 17], band: [0.76, 0.88], pit: [16, 10] },
            { bodies: [8, 12], levels: [13, 20], band: [0.72, 0.84], pit: [18, 12] },
            { bodies: [12, 18], levels: [16, 24], band: [0.67, 0.79], pit: [22, 14] },
            { bodies: [18, 24], levels: [19, 28], band: [0.62, 0.74], pit: [24, 16] },
            { bodies: [24, 32], levels: [22, 31], band: [0.58, 0.68], pit: [28, 16] },
            { bodies: [32, 42], levels: [25, 35], band: [0.54, 0.63], pit: [30, 18] },
            { bodies: [42, 52], levels: [28, 39], band: [0.51, 0.59], pit: [32, 20] },
            { bodies: [56, 60], levels: [30, 42], band: [0.50, 0.56], pit: [34, 20] },
        ],
        /** No more than this many on one side, and in one pit. */
        maxPerSide: 30,
        maxBodies: 60,
        /** Distinct species per side (sheet requests, doc 64 §8.2). */
        maxSpeciesPerSide: 10,
        /**
         * Copies of one species on a side (owner, 2026-10-27: "too many of
         * the same Pokémon on a team"): at most `min`, or one per
         * `perBodies` fighters on the side, whichever is more. So a 2v1
         * horde is two of a kind at most, a 16-fighter side fields eight
         * species or more, and a 30-fighter side eight or more.
         */
        speciesCopies: { min: 2, perBodies: 8 },
        /**
         * The fewest species a side fields, per bout, where its head count
         * allows (owner, 2026-10-26: "more than 2 species a team as the
         * bouts go on"). A legend's lone body is its own species.
         */
        minSpeciesPerSide: [1, 1, 2, 2, 3, 3, 3, 4, 5],
        /**
         * The share of fighters in shiny coats, per bout: cosmetic only, the
         * stats are the species' own. The Finale's is high on purpose.
         */
        shinyChance: [0.01, 0.01, 0.015, 0.015, 0.02, 0.02, 0.03, 0.04, 0.12],
        /** A fighter's level is its side's, give or take this, so a rank is not a row of clones. */
        levelSpread: 1,
        /**
         * A bout that has not ended by this many turns is decided on team
         * HP% (doc 25 §5.3's rule). Big bouts take longer to close.
         */
        turnLimit: 40,
        turnLimitLarge: 60,
        turnLimitLargeFromBodies: 30,
        /** AI sight in the pit: the whole arena (`neutralSides`). */
        sight: 40,
        /**
         * Tiles between the two front lines at the start (`frontColumn`),
         * the same in every pit. Was the pit's width less four, 12 to 30
         * tiles: a ranged side fired for five turns or more before a melee
         * side arrived (owner, 2026-10-26: "ranged moves are OP"). Odd,
         * because every pit is an even number of tiles wide and the two
         * sides mirror about its centre line.
         */
        frontGap: 5,
        /**
         * Columns a side may be placed in, its front line included
         * (`formationArea`): a ranged team cannot be parked out of reach.
         */
        formationDepth: 3,
        /**
         * Friendly fire (`EnemyAI`, `neutralSides` only). A move that also
         * washes over the user's own side (Magnitude, Earthquake, Surf,
         * Explosion: `target: 'all'`) is fired only when the foes it hits
         * outweigh the allies by `aiAreaMinNet`, each body counted by the
         * move's type effectiveness on it (0 when immune) and each ally
         * `aiFriendlyFireWeight` times over. So nine Geodudes never quake
         * each other (Ground is super-effective on Rock), and a flying side's
         * Earthquake user fires at will.
         */
        aiFriendlyFireWeight: 1.5,
        aiAreaMinNet: 1,
        /** `getDungeonLevel` the sim reports: past every BP-cap row. */
        dungeonLevel: 999,

        // Sims per estimate (the generator, offline).
        bankSims: 400,
        bankSizingSims: 48,

        /**
         * Net Poké a player may WIN from the Colosseum in one UTC day
         * (payouts less entry fees); past it Marowak closes the gate until
         * tomorrow, and a run already going finishes. The arena's whole net
         * output for a day: a run's payout has a fixed ceiling, so this
         * bounds what a strong player, or a save rollback, can mint
         * (doc 64 v2 §5.1 E2, §5.3).
         */
        dailyNetWinCap: 30_000,

        // The kit (doc 64 §4.2). Owner, 2026-10-27: "this game is trying too
        // hard to be fair … we should at least err more on the side of fun".
        // So a piece is a real held item, a move tutor, a revive, a
        // reinforcement or an evolution, and the numbers on the plain ones
        // are several percent to tens of percent. Nothing prices it: it
        // equips onto the army, and a strong kit is simply strong.
        kitSlots: 3,
        /** How often each rarity rolls in the Spoils. A legendary is a run's story. */
        pieceRarityWeights: { common: 50, uncommon: 32, rare: 15, legendary: 3 },
        /** Kecleon's stall: no legendaries for sale. */
        stallRarityWeights: { common: 50, uncommon: 35, rare: 15, legendary: 0 },
        /**
         * A template's draw weight within its rarity: the plain stat pieces
         * weigh 1, the named items and game changers this much, so an
         * uncommon is a held item about half the time.
         */
        effectTemplateWeight: 1.5,
        /**
         * The plain pieces' rolls, percent, by rarity (inclusive ranges, to
         * a whole percent; regen and swarm to a tenth). Noticeable, not a
         * rounding error: a common Muscle Band is +6–10% Attack.
         */
        pieceRolls: {
            stat: { common: [6, 10], uncommon: [12, 18], rare: [22, 30] },
            hp: { common: [8, 12], uncommon: [15, 22], rare: [28, 36] },
            regen: { common: [1, 1.5], uncommon: [2, 3], rare: [4, 5] },
            type: { common: [12, 18], uncommon: [25, 35], rare: [45, 60] },
            swarm: { common: [0.6, 1], uncommon: [1.2, 1.8], rare: [2.4, 3] },
            titan: { common: [20, 30], uncommon: [35, 50], rare: [60, 80] },
        },
        /** Choice Band / Specs: this much Atk (SpAtk), locked into the first move used. */
        choicePct: 50,
        /** Reviver Seed: this share of the side (at least one) gets back up once, at this % HP. */
        reviveShare: 0.25,
        reviveHpPct: 50,
        /** Sacred Ash (legendary): every fighter gets back up once, at this % HP. */
        sacredAshHpPct: 50,
        /** Call for Backup (rare) and the Rescue Team (legendary): fighters added at the bell. */
        reinforceRare: 1,
        reinforceLegendary: 3,
        /** Soul Dew (legendary): Atk, SpAtk, Def and SpDef, each. */
        soulDewPct: 40,
        /**
         * Sum of one stat's kit percentages on a side never passes this
         * (stacked Muscle Bands, a Choice Band and the Soul Dew together).
         */
        kitStatCapPct: 75,
        /** Regen (max-HP % per turn) never passes this, kit total. */
        kitRegenCapPct: 8,
        /** Swarm: per standing ally beyond this many, a side gets swarmPct. */
        swarmFrom: 2,
        /** Titan: applies while a side has at most this share of the other's bodies. */
        titanShare: 0.5,
        /**
         * TM moves a tutor piece may teach: strong, damaging, every one
         * implemented and one the pit's AI picks (`colosseum-kit.spec.ts`).
         */
        tutorMoves: [
            'Flamethrower', 'Thunderbolt', 'Ice Beam', 'Psychic', 'Shadow Ball', 'Energy Ball',
            'Dark Pulse', 'Dragon Pulse', 'Flash Cannon', 'Sludge Bomb', 'Air Slash', 'Brick Break',
            'X-Scissor', 'Rock Slide', 'Iron Head', 'Crunch', 'Body Slam', 'Aerial Ace',
        ],

        // Hop-in (doc 64 §2.2 C3). The player may take control from turn 1
        // in every bout (owner, 2026-12-22). The bell that opens control is
        // drawn from the bout's sealed seed on a stream of its own
        // (`colosseum-hop-in.ts`), so these never move the battle's draws or
        // the bank's odds. No player text says "bell" or counts hop-ins: put
        // the words back before rationing control again.
        /** Chance control opens at all, per ladder row. */
        hopInChance: [1, 1, 1, 1, 1, 1, 1, 1, 1],
        /** The turn control opens before, inclusive range. */
        hopInBellTurns: [1, 1],
        /** Bouts a player may take control in per run: every one (`bouts`). */
        hopInPerRun: 6,

        // ─── v2: the army run (doc 64 v2 §1, §5, §6; v2.1 rules, owner 2026-10-29) ───
        // Read by the run core (`colosseum-army*.ts`, `colosseum-opponents.ts`).
        /** Bouts in a v2 run, the Final included (owner, 2026-10-29: "only keep 6 bouts"). */
        bouts: 6,
        /**
         * The ladder row each v2 bout is fought on: its level band, and the
         * bank rows its opponent is drawn from (rows 1, 3, 4, 6, 7 and 9, so
         * the army level climbs 4–6 a bout and the Final keeps the big
         * night's row). Run core only: recalibration rebuilds the ladder
         * with 6 rows and deletes this (§3.3).
         */
        cardRows: [0, 2, 3, 5, 6, 8],
        /**
         * Poké a run costs to start, from carried Poké (owner, 2026-10-29:
         * "entrance fee"). Measured by the army bots (doc 64 v2 §9.4): at 300
         * the reference player's run turned a profit 57% of the time with 3
         * hearts, while cashing out after bout 1 or 2 and starting again
         * still loses Poké. With 2 hearts and the 2026-10-31 curve (§9.6) it
         * nets 606 a run on average and profits 40% of the time: a run must
         * win three bouts to beat the fee, and any fee from 150 to 300 draws
         * that line in the same place.
         * Owner, 2026-11-04: "reduce the entry price to 100poke instead, 300
         * feels like a lot". With bout 1 at 50 a won bout 1 still loses 50,
         * and two wins (250) beat the fee, so the line moves from three bouts
         * to two (doc 64 §5.1 E1).
         */
        entryFee: 100,
        /**
         * The prize for each won bout before the Final, into the purse.
         * Back-loaded so playing on always earns more per minute than winning
         * bout 1 and starting again (§5.1 E1); with the 100 fee, cashing out
         * after bout 1 loses 50. Kept by recalibration (doc 64 v2 §9.4).
         * Owner, 2026-11-04: bout 1 pays 50 so "win bout 1, cash out, pay
         * again" loses 50 a loop instead of breaking even.
         */
        prizes: [50, 200, 350, 550, 800],
        /** The Final's bonus, paid on a win, bet or no bet. */
        finalPrize: 1_500,
        /**
         * The Final bet, the one bet of a run (owner, 2026-10-29: "only last
         * bout gets a big bet. I don't like the multiplier"): the whole purse,
         * double or nothing. A flat stake with one fixed payout, never an
         * odds multiple, and no odds are shown (§6.2 B2).
         */
        finalBetMultiple: 2,
        /** Share of the purse kept when the last heart goes without a bet, rounded down (§1.4 R9a). */
        bustKeepShare: 0.5,
        /**
         * Hearts a run starts with; a lost bout costs one, a draw none
         * (owner, 2026-10-30: "3 hearts is too much. 2 hearts is enough").
         */
        hearts: 2,
        /**
         * The most Pokémon on either side of a v2 bout (owner, 2026-10-29:
         * "keep things maxed out at 6v6"): the army's cap in the Final, the
         * most an opponent fields, and where a kit's reinforcements stop.
         */
        teamCap: 6,
        /**
         * The army's size per bout: one starter, and one more Pokémon
         * after every bout (§1.3), one body per species, up to `teamCap`.
         */
        armyCap: [1, 2, 3, 4, 5, 6],
        /**
         * Starters offered at the top of a run, of which the player picks one
         * (§1.2 R1; owner 2026-10-30: "give an option of 3 pokemon to choose
         * from to start so it doesn't feel so random").
         */
        starterOffers: 3,
        /**
         * The most fighters an opponent fields per bout: N v N, so a bout is
         * decided by levels, species and the kit, not by head count (owner,
         * 2026-10-29). The bank row's side is cut down to this (§3.2).
         */
        opponentCap: [1, 2, 3, 4, 5, 6],
        /**
         * The level the whole army fights at, per bout. It climbs every bout,
         * so the player sees the team grow, and the opponent's level is read
         * off it (`opponentLevelGap`), so the two stay side by side on the
         * screen. Near each card row's level band, so the moves the bank
         * froze at those levels still fit (doc 64 v2 §9.5).
         */
        armyLevel: [12, 16, 20, 25, 30, 36],
        /**
         * Levels the opponent fights at above the army, per bout: its cut
         * side is moved as one so its mean level is `armyLevel` plus this,
         * keeping the side's own spread. The curve's knob. The bank's own
         * levels used to stand, moved by a per-bout shift, and bout 1 put a
         * Lv 16 starter against a Lv 9 opener (owner, 2026-10-30: "my army
         * is much higher levels in the beginning … it feels too easy").
         * Tuned with `pnpm sim:colosseum curve` and `runs` so the reference
         * army's win share falls at every bout from the opener to the Final:
         * 70, 69, 64, 59, 53 and 43% of the bouts `steady` plays, over 8,000
         * runs (doc 64 v2 §9.13, re-tuned 2026-12-25 on the bank rebuilt with
         * both moves changes; §9.12 had +5 at the Final). Uneven because the
         * bank's rows are:
         * bout 5's are hordes of basic forms against an army with its giants.
         */
        opponentLevelGap: [1, 0, 3, 5, 12, 4],
        /**
         * The opponents those levels were last checked on: the sim's
         * fingerprint and a hash of the bank file. Never edit it by hand:
         * `pnpm sim:colosseum runs --check` prints this line when every
         * target passes, and `colosseum-levels-checked.spec.ts` fails while
         * it names other opponents than the shipped ones (doc 64 §13.2).
         */
        opponentLevelGapCheckedOn: { simVersion: 'ff55c1c2', bank: '1be1eab7' },
        /**
         * The pit each v2 bout is fought in, in tiles (w × h, w even): sized
         * for six a side, not the ladder's thirty (§1.1).
         */
        pits: [[12, 8], [12, 8], [14, 8], [14, 10], [16, 10], [16, 10]],
        /** Species offered as a recruit after each bout, besides the foes just beaten after a win (§1.3 R3). */
        recruitOffers: 3,
        /**
         * The bout (0-based, the bout the recruit joins for) from which the
         * recruit offers come from the mid pool, then the giants: small
         * bodies before that (§1.3 R3).
         */
        recruitTierFrom: { mid: 1, giants: 3 },
        /** Kecleon's v2 stall opens before these bouts (0-based): bouts 3 and 5, so the Final's purse is settled before its screen (§4.1 S2). */
        armyStallBefore: [2, 4],
        /** Kit pieces in a v2 Spoils offer; a pouch of seeds or orbs is the third choice (§4.1 S1). */
        spoilsPieces: 2,
        /** Kit pieces on Kecleon's v2 stall (§4.1 S2), beside its `stallTokens` consumable stacks. */
        stallPieces: 2,
        /** A stall piece's price in Poké, from the purse (§4.4). No legendaries are for sale. */
        stallPrices: { common: 150, uncommon: 300, rare: 600 },

        // ─── v2: seeds and orbs (doc 64 §4.3), `colosseum-consumables.ts` ───
        // Resolved on the sim's item stream, so none of these moves a bout
        // that uses no token (or `simVersion`).
        /** Tokens a side may use in one bout; at most one a turn besides. */
        itemsPerBout: 2,
        /** An orb's "room": the square of this radius round its centre tile (2: 5 × 5). */
        orbRadius: 2,
        /** The most bodies one orb touches, nearest the centre first. A whole-pit orb would decide a 30v30. */
        orbMaxTargets: 8,
        /** Blast Seed: this % of the target's max HP, as damage. */
        blastSeedPct: 35,
        /** Heal Seed: cures every affliction, and heals this % of max HP. */
        healSeedPct: 40,
        /** Violent Seed: Attack and Sp. Atk up this many stages (the dungeon seed's own 3). */
        violentSeedStages: 3,
        /** Reviver Seed (held): the ally gets up once, at this % of max HP. */
        reviverSeedHpPct: 50,
        /**
         * All-Protect Orb: Protect for this many turns, the turn it is used
         * included. Its text says "this turn": a longer one needs new words.
         */
        allProtectTurns: 1,
        /** How often each token rolls in a Spoils pouch or a stall stack. */
        consumableWeights: {
            blast_seed: 3,
            sleep_seed: 3,
            stun_seed: 3,
            heal_seed: 2,
            violent_seed: 2,
            reviver_seed: 1,
            slumber_orb: 1,
            petrify_orb: 1,
            totter_orb: 1,
            all_protect_orb: 1,
        },
        /** A Spoils pouch: this many of one token (§4.1 S1). */
        pouchCount: 2,
        /** Consumable stacks on Kecleon's stall, all different (§4.1 S2). */
        stallTokens: 3,
        /** Tokens in one stall stack, by family: seeds come in twos (§4.4). */
        stackCount: { seed: 2, orb: 1 },
        /**
         * Stacks the run's pouch holds, each of one token (§4.3 S5). A
         * token already in it adds to its stack; a fifth kind swaps one out,
         * as a full kit swaps a piece.
         */
        pouchSlots: 4,
        /** A stall stack's price in Poké, from the purse, by family (§4.4). */
        stallStackPrices: { seed: 80, orb: 150 },

        // ─── The player's own Pokémon in the draft (doc 64 §15), `colosseum-own.ts` ───
        /**
         * The launch switch (`ColosseumRunService.ownOpen`), on since
         * 2026-12-24. A run that already took one plays on either way.
         */
        ownPokemonOpen: true as boolean,
        /** How many of their own a run may take (RM-2). Asked at the pick only, so lowering it breaks no run in progress. */
        ownPerRun: 1,
        /**
         * The base stat total its species must be under, by the tier
         * Marowak's recruits come from at that pick (`recruitTierFrom`,
         * RM-3): small at the start, then mid, then any size. The knob if
         * bringing one makes the run a farm (§15.5).
         */
        ownSizeBelow: { small: 340, mid: 470 },

        // ─── Renown (doc 64 §17): looks, never power, never Poké ───
        /**
         * The launch switch, on since 2026-12-25. Off again, nothing is
         * earned, granted or written (`ColosseumRenownService`), and the two
         * worn pieces leave the wardrobe.
         */
        renownOpen: true as boolean,
        /** Renown for winning each bout, the Final last. A perfect run is 25. */
        renownPerBout: [1, 2, 3, 4, 5, 10],
        /**
         * The Renown each look opens at. After launch a step may go down but
         * never up: raising one closes a look somebody already has.
         */
        renownSteps: { flags: 10, medal: 40, fans: 100, laurel: 250 },
    },

    /**
     * The Colosseum presenter's budget (doc 64 §3.4, §3.7): how a bout's
     * event log is PLAYED, never what happens in it (that is the sim's).
     */
    colosseumPresenter: {
        /**
         * Beats per speed setting: one movement beat, then strike waves.
         * `animScale` plays the attack sheets (and so their hit frames) that
         * much faster; a wave lasts at least `waveMs`, and longer when its
         * slowest strike's hit frame and the dungeon's hit flash
         * (`hit-flash.ts`) need it.
         */
        speeds: {
            1: { moveMs: 540, waveMs: 800, animScale: 1 },
            2: { moveMs: 270, waveMs: 400, animScale: 1.5 },
            3: { moveMs: 180, waveMs: 270, animScale: 2 },
        },
        /**
         * Solo default until the player picks a speed, which their device
         * then remembers (doc 64 §2.4, `ColosseumSpeedService`); MP fixes 2×.
         * 1 since the owner's 2026-12-22 answer: at 3× bout 1 was over in 1.1 s.
         */
        soloSpeed: 1,
        /** Strikes with all-distinct fighters that play at once. */
        maxPerWave: 8,
        /**
         * How long the arena stays on the winners after a run's last blow,
         * from their celebration to the result box (owner 2026-12-22, doc 64
         * polish, finding 3). Any press skips it.
         */
        winnersHoldMs: 1500,
        /**
         * The Champion screen's arena (doc 64 polish, finding 3): the ground
         * the camera frames round the gong (tiles: `w` wide, `up` over the
         * pit's edge and `down` into it), how often the whole house cheers
         * again while the screen is up, and the gong's sound level.
         */
        champion: { frame: { w: 18, up: 6, down: 1 }, cheerEveryMs: 3600, gongVolume: 0.5 },
        /** Concurrent move emitters at High; Medium and Low halve it. */
        vfxMaxConcurrent: 8,
        vfxMediumConcurrent: 4,
        /** Past this many live emitters a strike shows only its hit flash. */
        vfxBurstCeiling: 16,
        /** How long one strike's emitter counts against the cap. */
        vfxHoldMs: 600,
        /** Damage-number text objects, built once and recycled. */
        damageNumberPool: 24,
        /**
         * The battle log's screen-reader voice (owner 2026-10-27): new lines
         * are read out politely at most once per `logAnnounceMs`, the latest
         * `logAnnounceLines` of them, with a count of the rest, so a 30v30
         * turn does not queue a minute of speech behind the fight.
         */
        logAnnounceMs: 1500,
        logAnnounceLines: 3,
        /**
         * A body hit again within this long of its last number (an AOE and a
         * single-target strike in one wave, a multi-hit) adds to that number
         * and pops it again, instead of a second number on top. Replaced the
         * big-bout rule that DROPPED any non-crit hit under 5% of max HP
         * (owner 2026-10-30: hits landing with no number).
         */
        numberMergeMs: 250,
        /** Degrade: windows of this long, stepping down past these p50s. */
        degradeWindowMs: 2000,
        degradeMediumMs: 20,
        degradeLowMs: 28,
        /**
         * The crowd: seats shoulder to shoulder along every tier, this many
         * px apart on the long stands (three quarters of it down the short
         * ones), each tier back a little smaller and dimmer than the one in
         * front. Half of them are filled, front tiers first
         * (`colosseum-crowd-plan.ts`, `CROWD_FILL`).
         */
        crowdSpacingPx: 13,
        crowdRowShrink: 0.035,
        crowdRowDim: 0.07,
        /**
         * The action camera while a bout plays: the standing fighters plus
         * this many tiles round them (and never less than `actionMinTiles`),
         * up to `actionMaxZoom`; it zooms out at once and in only after
         * `actionZoomHoldMs` at the last step.
         */
        actionPadTiles: 3,
        actionMinTiles: { w: 14, h: 9 },
        actionMaxZoom: 3,
        actionZoomHoldMs: 1500,
        /**
         * The action camera keeps the hosts in frame while that costs at most
         * a fifth of the zoom the fight alone would get; past that (a late
         * Finale drawn into the middle) it frames the fight.
         */
        actionHostsMinShare: 0.8,
        /** Camera zoom steps, largest first: the pit is fitted with the biggest that fits. */
        zoomSteps: [3, 2.5, 2, 1.75, 1.5, 1.25, 1],
    },

    // ─── Guild Register (doc 28) ───
    /**
     * Hard ceiling on roster entries per player. MIRRORS the contracts'
     * REGISTER_CONFIG.rosterCap — the server refuses a mint past it, and a
     * client that let the roster grow further would be minting Pokémon the
     * register will never seal. Every acquisition point checks this and
     * refuses with a keyed line naming the remedy (Set free); nothing is
     * ever dropped silently.
     */
    rosterCap: 1000,
    /**
     * The warning before that wall (doc 93 §5.3 item 3), counted back from
     * `rosterCap` so it moves with it: it starts `belowCap` places short of
     * the cap, and the square's notice repeats every `step` Pokémon after.
     * Read through `rosterCapWarningStep`, never on its own.
     */
    rosterCapWarning: { belowCap: 50, step: 10 },
    /**
     * Gummis for spare duplicates set free (owner 2026-12-22, doc 28 §6): a
     * spare is 1 point and a spare shiny `shinyPoints`; every
     * `pointsPerGummi` points of ONE release give 1 Gummi, at most
     * `gummisPerDay` a game day. Read through `duplicateThanks`.
     */
    duplicateThanks: { pointsPerGummi: 5, shinyPoints: 5, gummisPerDay: 3 },
    /**
     * The berry juice at Spinda's Juice Bar (owner 2026-12-23, doc 45 §21):
     * every `berriesPerIq` of the five berries that cure one condition raise
     * IQ by 1, at most `berriesPerDay` berries a game day for one save, so a
     * saved-up pile takes days to drink. `berriesPerDay` is a multiple of
     * `berriesPerIq`. Read through `berry-juice.ts`.
     */
    berryJuice: { berriesPerIq: 3, berriesPerDay: 30 },
    /**
     * Rows per roster page. A thousand entries cannot be one list: the
     * register, the team desk and the storage list all page through
     * `RosterQueryStore` at this size (doc 28 §7 — retro page controls, not
     * virtual scroll, so the page number is a real, announceable position).
     */
    rosterPageSize: 50,
    /**
     * How long an accepted recruit waits for its slot grant (doc 28 §3.1.9
     * step 4, decision C15) before it joins as the local, unsealed recruit
     * instead. The slot is asked only after the player says yes, so a refusal
     * never waits and never spends one. A design value: long enough for a
     * grant to arrive on a decent link, short enough that a party floor's
     * turn is not held behind a network call. A grant that lands after it is
     * dropped; the server counts it as an abandoned slot.
     */
    acquisitionSlotWaitMs: 1_500,
    /**
     * How long a fresh run waits in town for its number (doc 28 §3.1.4,
     * `RegistryService.requestRunNumber`) before it sets out without one.
     */
    runNumberWaitMs: 3_000,
    /**
     * How often a floor host looks again at a run number that came on the way
     * (`LateRunNumber`): whether every member can take it, and who has not
     * said so. Short next to `stairsVoteMs`, since it is settled before the
     * party leaves the floor.
     */
    lateRunNumberTickMs: 1_000,
    /**
     * A run's acquisition run that got no answer (offline, a timeout, a 5xx,
     * a 429) is asked again after each of these waits (`askRunGrant`), under
     * the same Idempotency-Key, while the run lasts. Every dungeon entry must
     * reach the server (2026-12-09: an entry with no run row); three retries
     * at most, and only for an entry whose ask failed.
     */
    acquisitionRunRetryMs: [5_000, 30_000, 120_000],
    /**
     * The switch of doc 28 §3.1.16 and §3.1.17: a yes to a Pokémon is kept
     * before the Pokémon is written, a receipt is asked for it instead of a
     * slot, and the player picks which to register, after the run or at
     * Chansey's desk. What an earlier page kept is finished either way
     * (`KeptRecruitsStore.settle`).
     */
    recruitReceipts: true as boolean,
    /** How long a receipt the register put off waits before it is asked for again. */
    receiptRetryMs: 10 * 60_000,
    /** Pages of open receipts one reading of the list asks for (`OpenReceiptsService`), newest first, at the contract's largest page. */
    openReceiptPagesMax: 10,
    /** How long the way home from a run waits for that list once the results are closed; the next town visit opens it otherwise. */
    registerListWaitMs: 3_000,
    // ─── Retro lists (doc 29) ───
    /**
     * Rows an `appPmdCursorList` under `pageSize="auto"` renders before its
     * box has been measured (and wherever there is no layout to measure,
     * jsdom included) — the window the cursor moves, in place of a scroll
     * position. Nothing scrolls, so a window taller than the dialog frame's
     * `92dvh × --ui-dialog-zoom-inv` cap clips rows with no way to recover
     * them; once measured, the list's own box sets the window instead.
     *
     * Six, not the eight a short row would allow, because the tallest row
     * sets the floor: a dungeon row stacks a name, a boss line, a rank band,
     * a level range and a readiness chip, so it is roughly twice the height
     * of a plain menu entry. Six of those plus the pinned pit/raid rows and
     * the page rail fit a 900px-tall viewport at the 1.3 legibility floor;
     * eight do not. A list that binds a number instead of `"auto"` gets
     * that number.
     */
    cursorListWindow: 6,
    /**
     * Storage rows the make-room panel draws at once (doc 57 §2, 2026-12-27).
     * A page of a column that scrolls, so it need not fit the screen: about a
     * phone's height of rows, and three of a 1080p desktop's.
     */
    makeRoomStorageRows: 12,
    /**
     * Left-stick deflection that counts as one step in the dungeon ground
     * menu (the d-pad's twin there — up/down walk, left/right page the bag).
     * The chat keyboard's number, for the same reason: a step per DELIBERATE
     * push, so drift and a thumb resting on the stick are not menu moves.
     */
    groundMenuStickThreshold: 0.6,
    /**
     * The on-screen stick walking a menu (`TouchControlsComponent`, which
     * turns it into d-pad steps). A push is one step at once; held, it
     * steps again after `delayMs`, then every `intervalMs`, until the thumb
     * eases back. A real pad keeps ngx-ui's hold repeat (250 / 250).
     * Slower on touch because a thumb on a stick that has no edge to feel
     * rests on it far longer than it means to: 250 / 250 ran whole lists
     * past the row the player wanted (player reports 2026-12-05, #5850).
     */
    touchMenuRepeat: { delayMs: 600, intervalMs: 300 },
    /**
     * How far (CSS px) above and below a scrollbar's thumb a finger still
     * grabs it (`PmdScrollShellComponent`). The slim touch thumb is a few px
     * of an 18px-tall minimum, far smaller than a fingertip; outside this
     * band a tap pages the region toward it instead of jumping there.
     */
    scrollbarTouchThumbSlopPx: 12,
    /**
     * The `appPmdIconGrid` fallback window, columns × rows (doc 29 §6c).
     *
     * A fallback, never a target: the grid MEASURES both numbers against the
     * box its frame hands it, and these stand only where there is no layout
     * to measure — jsdom, and the one frame before the first measurement
     * lands. Four by three is the smallest shape that is still a grid, so a
     * dialog rendered without layout shows a grid rather than a column.
     */
    iconGridColumns: 4,
    iconGridRows: 3,
    /**
     * The most columns an `appPmdIconGrid` row holds, however wide its box
     * (`fitIconColumns`). Owner, 2026-11-06: a grid that filled its width
     * with fixed cells put sixteen portraits a row into the register on a
     * 1440p monitor; six to eight a row on a desktop is the size a portrait
     * reads at, so a wider box grows the cells instead of adding columns.
     * The phone's four or five comes from the cells' minimum
     * (`--ui-icon-grid-min` in styles.scss), not from this.
     */
    iconGridMaxColumns: 8,
    /**
     * …and how far a capped row's cells may grow: never past the size at
     * which the grid's box still holds this many rows. A wide, short box
     * (storage at 1280x720, under its tabs, filter and footer) otherwise
     * shared its width out into one row of eight cells, a page of eight.
     */
    iconGridMinRows: 3,
    /**
     * How long a yes/no prompt (`DialogService.confirm`) ignores the confirm
     * input after it opens — Enter, Space and the pad's A (`confirm-grace.ts`).
     *
     * The prompts that matter arrive in the middle of play: the Reviver Seed
     * question opens on the beat an ally faints, while the player is still
     * pressing the attack button that is also the dialog's A. A press that
     * lands this soon after the panel appears was aimed at the fight, not
     * at the question (owner 2026-09-23: a seed spent on a "no"). A quarter
     * second is under a deliberate reaction and over a mash.
     */
    confirmGraceMs: 250,
    /**
     * How far one d-pad/arrow press scrolls the region controlled by a
     * dialog's custom scrollbar (`appPmdDialogScroll`, `DialogService`), and
     * how far one PageUp/PageDown or trigger press does — both as a FRACTION
     * of the region's visible height, not in px. A dialog pane is zoomed
     * (`--ui-magnification`), so
     * a px step would scroll a different share of the text at every
     * viewport; a fraction is the same reading distance everywhere.
     *
     * A line is ~two rows of dialog text at 1080p. A page keeps the last
     * tenth of the old view on screen, so the reader never loses their place.
     */
    dialogScrollLineFraction: 0.15,
    dialogScrollPageFraction: 0.9,
    /**
     * The right stick held up or down over the Set Out gate's detail (a
     * quest's levels, wildlife and drops; Discord dec7): one line
     * (`dialogScrollLineFraction`) per step, the first repeat after
     * `delayMs` and then one every `intervalMs`, about two screens of text
     * a second. Quicker than a menu's repeat (250 ms): it is reading, not
     * picking a row.
     */
    setOutDetailStickRepeat: { delayMs: 220, intervalMs: 70 },
    /**
     * How far past its dead zone (0..1 of the throw) the touch stick has to
     * go on a dungeon floor before it sits on a notch and a step is taken
     * (`snapStickToNotch`). The same 0.3 `padDirection` asks of each axis,
     * so a straight push steps exactly where it did before the notches.
     */
    touchStickNotchEngage: 0.3,
    /**
     * The on-screen D-pad (Settings, Touch controls). `armMinPx`: the least
     * an arm's touch cell measures each way, CSS px (the touch-target
     * floor); where the drawn pad is smaller, its touch box reaches past it.
     * `center` and `holdSlack` are fractions of half that box: how close to
     * the middle presses nothing, and how far a sliding thumb goes into the
     * next cell before it lets go of the one it holds.
     */
    touchDpad: { armMinPx: 44, center: 0.12, holdSlack: 0.06 },
    /**
     * How long a fine pointer must rest on a cell before the hover detail
     * pops out (`appPmdHoverDetail`). Only the FIRST cell pays it — moving
     * on while the popout is up re-anchors immediately, so sweeping a row
     * reads as one panel following the cursor rather than N of them
     * flickering.
     *
     * 150ms is the usual tooltip threshold: long enough that crossing a grid
     * on the way to the Close button opens nothing, short enough that resting
     * on an item feels like the panel was already there.
     */
    hoverDetailOpenDelayMs: 150,
    /**
     * Grace between the pointer leaving the grid and the popout closing.
     *
     * Not a flourish — WCAG 2.2 AA 1.4.13 requires hover content to be
     * HOVERABLE, i.e. the pointer can travel off the trigger and onto the
     * popout without it vanishing on the way. The popout is `hoverDetailGapPx`
     * clear of the cells, so the pointer crosses a gap of nothing to reach it;
     * this is how long that crossing may take.
     *
     * It is also how long the trip BACK has: leaving the card starts this
     * same grace rather than closing outright, so arriving on a cell inside
     * it re-anchors the popout instead of paying the open delay again.
     */
    hoverDetailDismissGraceMs: 120,
    /**
     * Clear space between the hover popout and the grid cells it sits under
     * (`hover-detail-placement.ts`), in REAL screen px — the card is portaled
     * out of the dialog, so it is screen space and authors real lengths
     * (shared/config/ui-scale.config.ts).
     *
     * 8 is what the beside-the-cell placement it replaced used, and it is the
     * same number as the overlay's own `withViewportMargin(8)`: one visual
     * unit of "not touching", whichever edge the card is near. Wider and the
     * card stops reading as belonging to the row above it; narrower and the
     * pointer can cross it by accident on the way out of the grid, which is
     * the crossing the grace above exists to cover.
     */
    hoverDetailGapPx: 8,
    // ─── Play Yard (doc 26 §5.1) ───
    /**
     * Play tickets for winning a table. IDENTICAL against a persona and
     * against a peer, on purpose (doc 19 §5.1): the moment a peer win pays
     * better, the yard stops being a place you go to play with someone and
     * becomes a place you go to farm someone.
     */
    yardTicketsPerWin: 3,
    /** Tickets for a draw — enough that a hard-fought draw isn't a waste. */
    yardTicketsPerDraw: 1,
    /**
     * Hard ceiling per game day key. The prize wall is cosmetic (furniture,
     * quick-chat phrases, titles), so the cap exists to keep the yard a
     * pastime rather than a shift — and because there is no server to
     * referee an uncapped client-authoritative currency (doc 09).
     */
    yardTicketCapPerDay: 12,
    /**
     * Pause before a persona plays its move. Not politeness — pacing: an
     * NPC-only table would otherwise resolve the entire game inside one
     * call stack and the board would jump straight to the result.
     */
    yardNpcMoveDelayMs: 700,
    // ─── Sentry Duty (doc 87 §5) ───
    /** Visitors at the gate in one round (one round a day, on the day's seed). */
    sentryDutyVisitors: 10,
    /** Species offered for each visitor: the answer and three wrong ones. */
    sentryDutyChoices: 4,
    /**
     * Points for naming the visitor right after this many wrong picks
     * (index = wrong picks). Past the end it pays 0: by then the last choice
     * standing is the answer, and naming it is not a guess.
     */
    sentryDutyPointsByClue: [3, 2, 1],
    /**
     * Upper bounds (kg, exclusive) of the first four weight bands; anything
     * heavier is the fifth. `@pkmn/data` has no height, so weight is the
     * size clue. Chosen so each band holds a fair share of the dex.
     */
    sentryDutyWeightBandsKg: [5, 20, 50, 120],
    /**
     * What one Play Yard ticket counts as in Poké when the purse below is
     * bounded. A day of the yard pays at most `yardTicketCapPerDay` tickets,
     * so a perfect Sentry Duty round may pay at most that many tickets'
     * worth, and at most a day's wins (`yardTicketCapPerDay /
     * yardTicketsPerWin`) in rank points. `balance.config.spec.ts` holds it.
     */
    sentryDutyPokePerYardTicket: 25,
    /**
     * The purse by round score (out of `sentryDutyVisitors` × 3): the band
     * with the highest `minScore` the score reaches. Each band pays Poké, one
     * item and a small rank point grant.
     */
    sentryDutyRewards: [
        { minScore: 0, poke: 40, itemId: 'oran_berry', rankPoints: 0 },
        { minScore: 10, poke: 100, itemId: 'apple_red', rankPoints: 1 },
        { minScore: 18, poke: 180, itemId: 'sitrus_berry', rankPoints: 2 },
        { minScore: 25, poke: 300, itemId: 'reviver_seed', rankPoints: 3 },
    ],
    /**
     * How long a seat is held after its peer disappears (doc 26 §3.3). Board
     * games are slow and a refresh costs a few seconds; dropping someone's
     * queen because their wifi blinked is the failure mode worth paying
     * latency to avoid.
     */
    yardLeaveGraceMs: 20_000,
    /**
     * Moves between the table host's `stateHash` fingerprints (doc 26 §3.3).
     * The proposal's 4 shipped as 8: a coarser fingerprint, not a wrong one.
     */
    yardHashEvery: 8,
    /**
     * How often the table host sweeps its outbox and checks who is still
     * seated — the clock `yardLeaveGraceMs` is measured on.
     */
    yardTableSweepMs: 2_000,
    /**
     * Spinda's chef's table (doc 45 §1.2): how many dishes a service's menu
     * holds. Three is the quick-start; five is where a four-chef kitchen is
     * juggling as much as it can read off the order rail.
     */
    restaurantLobby: {
        menuMin: 3,
        menuMax: 5,
    },
    /** Plies Alakazam searches. 3 is "sees your threat, misses the trap". */
    yardAlakazamDepth: 3,
    /**
     * Node ceiling for the depth-3 search. The AI runs SYNCHRONOUSLY on the
     * UI thread (doc 26 §4) because a worker for a board game is a lot of
     * machinery for one persona — so the cap is really a frame budget, and
     * exceeding it returns the best move found so far rather than stalling.
     */
    yardAlakazamNodeCap: 8_000,
    /**
     * Munchlax's capture bias: how often he takes a capture that is on
     * offer instead of moving at random. He is a terrible liar and a worse
     * chess player; the bias is what makes him beatable but not harmless.
     */
    yardMunchlaxCaptureBias: 0.75,
    // ─── Rock-paper-scissors (doc 21 §4, shared/lib/minigames/rock-paper-scissors.ts) ───
    /**
     * Rounds in a set — the "best of N" the whole minigame is shaped around.
     * Draws don't score, so this is really "first to `ceil(N/2)` wins".
     *
     * THREE, for three reasons, in order of weight:
     * 1. It is the number the opponent themselves names, in their greet
     *    line — Loudred opens by shouting it (`story.rps.opponent.loudred
     *    .greet`). A tuning value that contradicts the character's own
     *    dialogue is a bug in the writing, not a free parameter, so an
     *    opponent added to `rps-opponents.ts` names three too. (Until
     *    2026-09-20 this seat was Munchlax and the line quoted here was
     *    doc 20 §4's register line for him, "Best of three? …That's the
     *    same as best of one but longer. I like longer." He kept it — it
     *    is still his at the Play Yard, as `story.chatter.munchlax-rematch`
     *    and his table persona's greet.)
     * 2. One round is a coin toss and reads as one: the tell (below) is only
     *    an edge across a set, so a best-of-1 throws away the single thing
     *    that makes this a game of reading a person rather than guessing.
     * 3. Five is a chore. This is a walk-up hub interaction a player may do
     *    every day; at ~3-5 rounds it is a thirty-second exchange, and the
     *    daily-interaction rule (doc 21 §4.1) is that nothing daily may feel
     *    like a task.
     *
     * Odd on purpose — an even N can end level, and "you both won one" is
     * not an outcome a caller asking `won: boolean` can use.
     */
    rpsBestOf: 3,
    /**
     * How often the opponent actually plays the throw they announced.
     *
     * The tell is the mechanic (doc 21 §4): the opponent cannot keep the
     * throw to themselves — Loudred has no quiet setting — so they say which
     * one they are leaning on today and then lean on it. At 0.5 they play
     * the announced throw half the time and draw uniformly from all three
     * otherwise — an effective 2/3 — so a player who listens wins a round
     * 2/3 of the time and one who ignores them is on a coin toss. That gap
     * IS the reward for paying attention to a character, which is the whole
     * reason this minigame exists.
     *
     * Do not raise it to 1: a tell that is a certainty stops being a tell
     * and becomes a button. Do not drop it below ~0.4: under that, listening
     * to them costs more attention than it pays and the cast goes back to
     * being a random number generator with a portrait.
     */
    rpsTellBias: 0.5,
    /**
     * Reveal beat before the round's result is shown, in ms. Pacing only —
     * the result is already in the live region's text and the reveal is
     * decorative, so the app-level reduced-motion opt-out
     * (`--ui-motion-shift`) removes the movement and this timer still runs
     * exactly as long. Nothing is gated on it.
     */
    rpsRevealMs: 550,
    // ─── Whiscash Pond fishing (fishing.config, fishing lib, T3) ───
    /**
     * Master switch for the pond's 3D lake (doc 44, F3D-1).
     * Off leaves the pond explaining that the lake is unavailable; on still
     * needs the device to pass the
     * capability gate (`features/fishing/view-3d/lakeside-capability.ts`). The
     * view's own tunables live in
     * `fishing-3d.config.ts`; its gameplay knobs arrive here in F3D-4.
     */
    fish3dEnabled: true,
    /**
     * The shared pier (doc 108): the other players who are fishing stand
     * round you at the pond's lake (`PierService`). Off sends nothing about
     * your lake and shows nobody else's.
     */
    sharedPier: true as boolean,
    /**
     * The home's 3D view (ticket #1583): a three.js view of the
     * room being decorated, edited in place since step 3 (the editor docks
     * inside it). Off leaves 2D alone; on still needs the device
     * to pass the capability gate (`features/home/services/home-3d-capability.ts`),
     * and a player has no 2D to choose (owner 2026-12-21). The view's own
     * numbers live in `home-3d.config.ts`. `__pmdTestApi.home3dOverlay.enable()`
     * forces it on for one page regardless.
     */
    home3dEnabled: true,
    /** Wait between the cast landing and the bite, min..max ms (seeded draw). */
    fishWaitMinMs: 1_800,
    fishWaitMaxMs: 6_500,
    /**
     * The reel after the strike (`features/fishing/lib/reel-sim.ts`, owner ask
     * 2026-10-21: "more like our FriendSlop fishing"): hold to lift a catch
     * band, keep the darting fish inside it until the meter fills. Ported
     * from FriendSlop's `FReelSim` (HangoutFoodData.cpp) — its numbers where
     * named so — and tuned on a 60 Hz sim against three controllers: a
     * look-ahead "perfect" one (catches every tier), no input at all (always
     * escapes, ~2.5s), and a player who sees the fish 200ms late (with
     * FriendSlop's numbers alone: every common/uncommon, most rares, about
     * half the very rares and a fifth of the legendaries the pond had then;
     * with `calm` on top, as every reel has it now, all of them).
     */
    fishReel: {
        /** How hard each rarity fights, 0..1 (FriendSlop: old boot 0.05 … the legend 0.95). */
        tierDiff: { junk: 0.05, common: 0.14, uncommon: 0.32, rare: 0.5, veryRare: 0.6 },
        /** A species' fixed nudge either side of its tier. */
        speciesSpread: 0.05,
        /** Band height = base - perDiff × diff, + the rod's bonus (FriendSlop 0.30 - 0.14 D, hook +0.03). */
        zoneBase: 0.3,
        zonePerDiff: 0.14,
        zoneMin: 0.08,
        zoneMax: 0.5,
        rodZone: { old: 0, good: 0.02, super: 0.04 },
        /** Band acceleration held / released, and its top speed, in columns/s (FriendSlop 2.7, -2.3, 1.5). */
        lift: 2.7,
        gravity: -2.3,
        zoneMaxVel: 1.5,
        /** Hitting the bottom faster than this bounces back at `bounce` of the speed. */
        bounceMinVel: 0.3,
        bounce: 0.3,
        /** The meter starts here; the first `graceSteps` (1s) never drain. */
        startProgress: 0.3,
        graceSteps: 60,
        /**
         * Fill and drain per second. FriendSlop's fill (0.30 × (1 - 0.45 D));
         * drain is steeper than its 0.13 × (0.7 + 0.7 D), so a band left on
         * the bottom loses an easy fish quickly. (It could still land one on
         * a lucky run of low darts, so the meter does not fill at all before
         * the player's first hold: `ReelSim.reeled`.)
         */
        fillRate: 0.3,
        fillPerDiff: 0.45,
        drainRate: 0.2,
        drainPerDiff: 0.4,
        /** Steps between darts: lerp(easy, hard, D) × 0.5..1.5 (FriendSlop 80 → 34). */
        dartStepsEasy: 80,
        dartStepsHard: 34,
        /** Fish top speed lerp(0.30, 1.15, D) and its turn rate lerp(3, 9, D), as FriendSlop. */
        fishSpeedEasy: 0.3,
        fishSpeedHard: 1.15,
        fishTurnEasy: 3,
        fishTurnHard: 9,
        /**
         * What every reel adds to the numbers above: +0.12 band (rods widen
         * it further), the fish at 0.6 speed, the meter filling ×1.25 and
         * draining ×0.5. These were the Easy reel option's; since owner
         * 2026-11-20 there is one fishing mechanic, and it is this gentle
         * one. Same fish, same odds.
         */
        calm: { zone: 0.12, speed: 0.6, fill: 1.25, drain: 0.5 },
        /** A backgrounded tab pauses the reel: a frame gap past this is not played through. */
        maxCatchUpMs: 250,
    },
    /**
     * Tier weights for the bite roll, before rod multipliers. A tier with no
     * species open at the player's progress (`FishPoolEntry.opensAtLevel`)
     * weighs 0 for that roll. There is no legendary tier: legendaries are
     * never fishable (owner, 2026-12-06).
     */
    fishTierWeights: {
        common: 60,
        uncommon: 28,
        rare: 10,
        veryRare: 1.9,
    },
    /**
     * Per-rod multipliers over fishTierWeights — the rod ladder modifies
     * rarity the way RecruitModifiers modify recruit odds, by adjusting the
     * roll rather than swapping tables. A 0 closes the tier for that rod.
     */
    fishRodTierMult: {
        old: { common: 1, uncommon: 1, rare: 0.5, veryRare: 0 },
        good: { common: 1, uncommon: 1.15, rare: 1, veryRare: 1 },
        super: { common: 1, uncommon: 1, rare: 1.25, veryRare: 1.5 },
    },
    /**
     * Chance a bite is junk (pearls/berries/furniture/lines) instead of a
     * Pokémon. Rolled before the tier roll; the junk table is seeded too.
     */
    fishJunkChance: 0.25,
    /**
     * Shiny odds for fished Pokémon. Mainline-rare on purpose (owner ask):
     * 1/1024 base — rarer than the 1/256 dungeon coat — because the pond is
     * an infinitely repeatable, zero-risk roll. The Super Rod floors the
     * denominator at 512 so late-game fishing is exactly twice as kind.
     */
    fishShinyChance: 1 / 1024,
    fishShinyChanceSuperRod: 1 / 512,
    /**
     * The level a fished Pokémon lands at (doc 27 §5.4), capped at the
     * leader's level (owner, 2026-12-06): a catch never arrives above the
     * Pokémon leading the team.
     */
    fishCatchLevel: 5,
    /** Catches needed to unlock the Good Rod (or rank tier 3 — either works). */
    fishGoodRodCatches: 25,
    /** Rank tier that also unlocks the Good Rod without the catch count. */
    fishGoodRodRankTier: 3,
    /** Catches needed (with the `square.pond.lines` beat) for the Super Rod. */
    fishSuperRodCatches: 100,
    /**
     * Junk-table weights (fishing.config builds the table; the numbers live
     * here). Pearls sell on the spot — Whiscash trades them for Poké rather
     * than minting new registry items whose CDN textures don't exist yet.
     */
    fishJunkWeights: { pearl: 30, bigPearl: 8, berry: 40, furniture: 12, lines: 10, material: 20 },
    /** Instant sale value of a pearl / big pearl pulled from the pond. */
    fishPearlMoney: 140,
    fishBigPearlMoney: 700,
    /** Whiscash's lost lines: how many exist to find (thread collectible). */
    fishLinesTotal: 6,
    /** Catch size = dex height (cm) × a seeded variance in this range. */
    fishSizeVarianceMin: 0.75,
    fishSizeVarianceMax: 1.3,
    /** Pond tickets earned per landed Pokémon. */
    fishTicketsPerCatch: 1,
    /**
     * Daily cap on pond tickets, per game day key — the same day the
     * contest species is generated from, like every other pacing cap
     * (pmd-contracts game-day.ts has the rule).
     */
    fishTicketCapPerDay: 10,
    /** Bonus tickets for catching the daily contest species (once per day). */
    fishContestBonus: 5,
    /**
     * Fishing in dungeon water (doc 27 §2.3, owner 2026-12-22): a cast spends
     * one turn, and this is its chance of a bite. A bite then rolls as the
     * pond's does, junk included, and junk reads as no bite: about 22% of
     * casts land a Pokémon.
     */
    dungeonFishBiteChance: 0.3,
    /** Pokémon landed per dungeon floor before its water goes quiet (doc 27 §2.3). */
    dungeonFishCatchesPerFloor: 2,
    // ─── Lakeside 3D presentation (doc 44) ───
    /** The catch's leap from the bobber to the jetty (ms). */
    fish3dLeapMs: 800,
    /**
     * The line reeling in after a catch or a miss: the bobber comes back to
     * the rod tip before Cast is offered again (instant under reduced motion).
     */
    fish3dReelInMs: 600,
    /**
     * Roster storage cap enforced by the pond: a catch is refused (with a
     * logged line, never silently lost) once storage (`partySlot` -1) holds
     * this many. Only the pond reads it. The whole roster is capped by
     * `rosterCap` (1000), which every acquisition point checks.
     */
    rosterStorageCap: 500,

    // ─── Home tiers (doc 22, home.config) ───
    /**
     * Persian Bank loan for each home tier past the free campsite (tier 0).
     * First-pass numbers scaled against early-game money flow — the cabin
     * lands mid Act 1, the yard is a long-game sink.
     */
    /** Native 16px interior cells, using the shared fixed-zoom camera. */
    homeRoomZoom: 8,
    homeRoomFadeMs: 300,
    /**
     * What whoever lives in the home does all day (`pack-room-residents.ts`,
     * owner 2026-12-26): mostly nothing, now and then a walk, a seat, a nap or
     * a look into a cupboard. `weights` are how often each is chosen.
     */
    homeResidents: {
        firstSeconds: [1.5, 9],
        idleSeconds: [5, 14],
        sitSeconds: [20, 50],
        sleepSeconds: [40, 90],
        openSeconds: [1.6, 3],
        weights: { turn: 3, stroll: 4, sit: 3, sleep: 1.5, open: 2.5 },
        /** The share of them found in a seat or a bed by whoever comes in. */
        seatedAtFirst: 0.35,
        walkMetersPerSecond: 1.5,
        /** How many of them walk at once. */
        walkersMost: 2,
        strollMeters: [1.5, 5],
        /** They end a walk at least this far from anyone else. */
        apartMeters: 1.1,
        /** A piece is chosen among this many of the nearest. */
        nearestOf: 3,
    },
    /** Bonsly about Sudowoodo's shop (owner 2026-12-26), in the same terms: short walks, and a look at something now and then. */
    waresHelper: {
        firstSeconds: [4, 7],
        idleSeconds: [3, 9],
        sitSeconds: [0, 0],
        sleepSeconds: [0, 0],
        openSeconds: [2, 4],
        weights: { turn: 3, stroll: 4, sit: 0, sleep: 0, open: 2 },
        seatedAtFirst: 0,
        walkMetersPerSecond: 1.2,
        walkersMost: 1,
        /** Far enough to come back to the hall from the rooms round it. */
        strollMeters: [1.2, 4.5],
        apartMeters: 1.1,
        nearestOf: 4,
    },
    /** Sudowoodo's shop not standing after this long is a list to buy from meanwhile (owner 2026-12-26: "longer than 10 seconds"). */
    waresRoomPatienceMs: 10_000,
    homeTentSize: { w: 8, h: 6 },
    homeLoanTier1: 3500,
    homeLoanTier2: 9000,
    homeLoanTier3: 20000,
    homeLoanTier4: 45000,
    /**
     * The plain house's authored sheets (`House_Normal_V2`, owner-accepted
     * 2026-10-15): four gentle night-flicker columns cycled at `flickerFps`,
     * and the three door rows (closed, ajar, open) stepped through over
     * `doorTransitionMs`. Both run on the scene's own clock; reduced motion
     * holds the first night phase and snaps the door (`house-visual.ts`).
     */
    houseVisual: {
        flickerFps: 2,
        doorTransitionMs: 240,
    },

    // ─── Home furniture and placement (doc 22 §9, T2b) ───
    /**
     * Placed-furniture cap per tier, indexed by tier. The campsite holds
     * almost nothing; the cabin is where decorating starts.
     */
    homeSlotsByTier: [4, 20, 40, 60, 60],
    /** Exterior (yard) slots per tier — `outdoors` furniture only. */
    homeExteriorSlotsByTier: [4, 4, 8, 8, 12],
    /**
     * Home storage limit per tier, in STACKS (doc 57): campsite, cabin,
     * house, extension, yard. Furniture and tools count here, a stack of up
     * to 99 as one and a non-stackable piece as one; crafting materials go
     * on their own shelf (`materialShelfStacks`), exclusive items on theirs
     * (`exclusiveShelfSpaces`), and everything else counts toward
     * Kangaskhan's `storageCap`. No home yet reads the campsite's
     * number (`homeStorageCap`).
     */
    homeStorageStacksByTier: [500, 500, 1000, 2000, 2000],
    /**
     * The materials shelf's limit, in STACKS of 99 (doc 57 §7): crafting
     * materials only, the same at every rank and home tier. Owner
     * 2026-12-04: "it should have a cap, but a high cap". 999 stacks is
     * 98,901 copies, about 2,700 of each of today's 36 materials, where the
     * dearest recipe spends 20 of one; it is twice the campsite's whole home
     * limit, so a new player never meets it, and still a number, so a
     * runaway grant cannot grow the save without end.
     */
    materialShelfStacks: 999,
    /**
     * The exclusive items' shelf's limit, in spaces of one copy, for none of
     * them stack (doc 57 §10): the same at every rank and home tier. Owner
     * 2026-12-30. 2,000 is two of each of today's 909 and 182 more, twice
     * all of a Guildmaster's storage, and still a number. The limit does not
     * bound the save: a row is one item id whatever it holds, so the shelf is
     * at most 909 rows (about 30 KB) at any limit.
     */
    exclusiveShelfSpaces: 2000,
    /**
     * How far the yard reaches from the door, in CELLS (doc 33 §3, W5a).
     *
     * The yard used to be a fixed 8×4 rectangle painted on `plot.json`; on
     * real terrain it is "the ground around your house", so it is a radius
     * instead — the square of cells within this chebyshev distance of the
     * door, which makes the yard grid (2r+1)² and puts the house in the
     * middle of its own garden.
     *
     * The numbers are chosen against `homeExteriorSlotsByTier`, not against
     * the map: tier 1 grants 4 pieces on a 7×7 apron, tier 4 grants 12 on a
     * 13×13 (16 through `exteriorSlotCap`, since a 13×13 yard holds the
     * `wide` size). The grid is always roomier than the slot cap,
     * deliberately — WHERE a piece goes should be the decision, not whether
     * there is a free cell left. Capped by `MAX_ROOM_SIDE` in the snapshot
     * (the contract's `HOME_LIMITS.maxRoomSide`, 24), which 13 is
     * comfortably inside. A bought yard goes past the tier's own, up to the
     * camp's limit (`YARD_LIMIT_BY_CAMP`, 15×15 on every camp today, #6142).
     *
     * Tiers 0 to 2 share a 7×7 default (radius 3, #4606): one ring more than
     * the 5×5 it was, so a first yard fits a 2×2 piece a walker can go round.
     * A saved yard regrows through `growHomeRooms`, every piece where it
     * stood on the ground.
     */
    yardRadiusByTier: [3, 3, 3, 4, 6],
    /**
     * Yard upgrades (#4606), keyed by `YARD_PLOTS` id
     * (`shared/config/home/yard-plots.config.ts`).
     *
     * - `price`: Poké at the counter. Each row costs more than the one
     *   before, and more for each cell it adds than the row before did.
     *   The rows every camp sells, up to `full` (15×15), climb from just
     *   over Change of Ground (`terrainRepickPrice`, 5000) to just under the
     *   last deed (`homeLoanTier4`, 45000): more ground is a long-game sink,
     *   never the thing a player saves up for instead of the next tier.
     *   `broad` (17×17) and `grand` (19×19) go past the last deed (#6142).
     *   They are sold only after `full` is bought, and only on a camp whose
     *   ground holds them, so they are the end of the ladder rather than a
     *   rival to a deed. Squeezing them under 45000 would leave the 64 and
     *   72 cells they add at about 50 Poké a cell, against `full`'s 250,
     *   so the biggest yards would be the cheapest ground.
     * - `exteriorSlots`: the outdoor pieces a yard of that size holds. They
     *   rise with each size, and `exteriorSlotCap` never lets one fall below
     *   the tier's own `homeExteriorSlotsByTier`.
     *
     * No key here ends in `ByTier`: these are per size, not per house tier.
     */
    yardPlots: {
        ring: { price: 8000, exteriorSlots: 8 },
        'farm-strip': { price: 14000, exteriorSlots: 12 },
        wide: { price: 24000, exteriorSlots: 16 },
        full: { price: 38000, exteriorSlots: 20 },
        broad: { price: 56000, exteriorSlots: 24 },
        grand: { price: 78000, exteriorSlots: 28 },
    },
    /**
     * The pilot camp's prop colliders (ticket #3303 step 3,
     * `plot-prop-colliders.ts`), on the terrains `PLOT_PROP_COLLIDER_TERRAINS`
     * lists. One simulation, so the 2D and 3D views bump into the same boxes.
     *
     * - `doorGapPx`: the opening left in the house's doorway band, centred on
     *   the door. The walker's body is 16px (`WALKER_BODY_PX`), so 20 lets it
     *   step into the doorway with 2px either side rather than scraping in.
     * - `pieceInsetPx`: how far a standing yard piece's box sits inside its
     *   footprint on every side. A 1×1 crate is a 10px box, so brushing past
     *   one on the next cell never snags on art that does not fill its cell.
     * - `reachStepPx`: the resolution of the guard that skips a piece which
     *   would cut a route. Coarser than the specs' 2px flood, which only ever
     *   errs toward calling a gap closed (a skipped piece, never a sealed
     *   camp). Measured on Forest at 4 (2026-11-02): ~2ms for a twelve-piece
     *   yard, ~22ms for 169 crates tried one at a time. Re-measured for the
     *   19×19 yard (#6142, 2026-12-13, fleet box, a crate on every one of the
     *   361 cells, so the pieces go one at a time): Canyon, the largest map
     *   (1152×624), ~80ms; Snow ~74ms; Cliff ~47ms; Forest's 169 ~17ms on
     *   the same box. Kept at 4: only a yard crated wall to wall pays it,
     *   once each time the yard changes (`PlotScene.refreshPropColliders`).
     * - `houseFitScales`: the sizes a house's 3D model may stand at, largest
     *   first (`fitHouseModel`, owner 2026-11-21). The walker collides with
     *   the ground the model stands on, so on a camp where the full-size
     *   model would cut a route (the Garden's one path, Spring's sign just
     *   behind the house) it stands at the largest of these that keeps every
     *   route open, in both views. Below the last, the house loses its box,
     *   as before.
     */
    plotPropColliders: {
        doorGapPx: 20,
        pieceInsetPx: 3,
        reachStepPx: 4,
        houseFitScales: [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5] as readonly number[],
    },
    /**
     * Re-picking the ground your base stands on, at the Wares counter
     * (doc 33 §3: "chosen at the deed and re-choosable at Wares for a fee;
     * the first choice is free").
     *
     * Priced between the cabin deed (3500) and the house deed (9000): moving
     * a whole base is a real decision and should cost more than filling a
     * yard with furniture, but it must never be the thing a player saves up
     * for instead of the next tier. Paid from carried Poké at the counter,
     * like every other Wares row — the deeds are the bank's business.
     */
    terrainRepickPrice: 5000,
    /**
     * How many of a camp's OWN flower beds are handed to the owner as placed
     * pieces the first time they arrive on it (doc 33 §2, W5a).
     *
     * PMDO's `Decorations` points are real entities — `Flowers_Town_3` at
     * (216,424) — and the ones that fall inside the yard grid become ordinary
     * yard placements, so the owner can pick them up, move them or sell them
     * like anything else they own. Two, not "all of them": they count against
     * `homeExteriorSlotsByTier`, which is 4 at tier 1, and a camp that fills
     * your whole yard before you have placed anything is a camp you have to
     * clear before you can decorate.
     */
    terrainSeedFlowerCap: 2,
    /** Residents a house holds per tier (doc 22 §7); the tent holds none. */
    homeResidentsByTier: [0, 1, 3, 6, 8],
    /** Rooms the home built of the furniture packs may have, per deed; it starts with as many as there are, four at most. */
    packHomeRoomsByTier: [1, 2, 4, 6, 8],
    /**
     * Friend Areas as base camps (doc 65). Bought at Sudowoodo's Wares from
     * carried Poké, like every Wares row; which camp a habitat sits in is
     * `FRIEND_AREA_PRICE_TIER` (`camps.config.ts`).
     *
     * Priced against the deeds: a meadow camp is under the cabin deed (3500)
     * so an early recruit's home is a run or two of savings, a wild camp is
     * a mid-game buy, a remote one sits near Change of Ground (5000), and a
     * legendary camp is a trophy just under the house deed (9000).
     */
    camps: {
        price: { meadow: 600, wild: 1500, remote: 3200, legendary: 8000 },
        /**
         * Residents drawn on a camp's map at once. A camp can house hundreds
         * (a full box of Bidoof), and every drawn resident is an atlas fetch,
         * so the visit draws the newest arrivals and the camp's list names
         * the rest.
         */
        residentsShown: 10,
        /** One in this many residents is asleep when the camp is entered. */
        sleeperOneIn: 4,
        /** How often an awake resident considers a short stroll, ms (jittered ±50%). */
        wanderMs: 3600,
        /** How far from its own spot a resident strolls, px. */
        wanderRadiusPx: 40,
        /** Stroll pace, world px per second (the walker's is ~80). */
        walkPxPerSec: 26,
        /** Quiet between two residents' ambient lines, ms. */
        chatterGapMs: 9000,
        /** How long one ambient line stays up, ms. */
        chatterBubbleMs: 2800,
        /** A resident within this many px of the player may speak up. */
        chatterRadiusPx: 96,
    },
    /**
     * Purchased interior progression: cabin, larger main floor, back room.
     * [w, h] includes the back-wall row. growHomeRooms migrates smaller saved
     * layouts forward at purchase/load; never lower a size to rebalance it.
     * The tent has no editable interior grid.
     */
    homeRoomsByTier: [[], [[8, 6]], [[12, 8]], [[12, 8], [8, 6]], [[12, 8], [8, 6]]],
    /**
     * The interior's lighting pass and trim (ticket #1583) — what turns a
     * flat brown box into a room. Read by `interior-set.ts` and, for the
     * ambient tint, by the plot scene's light overlay.
     *
     *  - `wallShadow`: the contact shadow the back wall casts on floor row 1,
     *    drawn as two stacked bands (the full `px` at `alpha`, then the top
     *    half again) so it darkens toward the wall instead of ending in a line.
     *  - `sidePx` / `lipPx`: the thin side-wall strips down the room's edges
     *    and the front lip along its bottom, which has a gap at the door.
     *  - `door`: the threshold, lit from outside — a soft wash over the door
     *    cell and a brighter sill where the lip is missing. It replaced a
     *    dark `0x3a2c20` square that read as a hole in the floor.
     *  - `styles`: per structure (`HomeStyleId`), the ambient tint laid over
     *    the room when no swatch or rug declares a `light` of its own (a
     *    room-effects light REPLACES it, never stacks on it), and the trim
     *    colour of the strips and the lip. Alphas stay under LIGHT_TINT's,
     *    for the same WCAG 1.4.3 reason given there: the tint covers labels.
     */
    homeInterior: {
        wallShadow: { px: 6, alpha: 0.22 },
        sidePx: 3,
        lipPx: 3,
        door: { colour: 0xffe6b0, alpha: 0.28, sillAlpha: 0.55 },
        /**
         * The door to the back room (owner playtest 2026-11-21), drawn on
         * its wall cell's column of the face (`backRoomDoor`): a frame in
         * the style's trim `frame` px wide and `h` tall from the wall line,
         * a lintel `lintel` px over it, a wooden leaf inset `inset` px
         * inside it in the 3D room's lip wood with two darker `panel`s, a
         * `knob`, and the front door's warm wash over its step at `stepAlpha`.
         */
        backDoor: { frame: 14, h: 26, lintel: 2, inset: 2, leaf: 0x9a6a40, panel: 0x7a4a2a, knob: 0xffd27a, stepAlpha: 0.18 },
        styles: {
            tent: { ambient: { colour: 0xffd9a0, alpha: 0.1 }, trim: 0x8a6a3e },
            house: { ambient: { colour: 0xffc98a, alpha: 0.08 }, trim: 0x5b3b21 },
            dome: { ambient: { colour: 0xc6d0ea, alpha: 0.08 }, trim: 0x5c5a60 },
            hut: { ambient: { colour: 0xd6e6a8, alpha: 0.08 }, trim: 0x4e3a22 },
        },
        /**
         * The style ambient leans a touch toward the hour outside (owner
         * 2026-10-13: "similar to whatever the environment is"), sampled
         * from the town's `lighting.keyframes` when the room is staged:
         * `colourMix` of the way to the sky's tint at full dusk, and
         * `nightAlpha` more cover at full night. 0.1 + 0.05 still stays
         * under LIGHT_TINT's alphas, for the label-contrast reason above.
         * A room-effects light is a choice and is never biased.
         */
        hourBias: { colourMix: 0.45, nightAlpha: 0.05 },
    },
    /**
     * Well rested (doc 58 §4.2, item 5): a night in your own bed — a sleep
     * that advanced the game day — raises the next expedition's max belly.
     *
     *  - `restedMaxBellyBonus`: added to that run's max belly, which it
     *    starts full at. A run that is not rested gets 0, so the combat
     *    goldens hold.
     *  - `restedValidGameDays`: how many game days the stamp counts on,
     *    the night's own day included — 2 is "that game day or the next".
     *    One run per night either way: `takeRested` spends it.
     */
    home: {
        restedMaxBellyBonus: 20,
        restedValidGameDays: 2,
    },
    // ─── Home visiting (doc 22 §6, T2c) ───
    /**
     * The most a home may weigh on its way to a visitor, all of it, in UTF-8
     * bytes: the upload and a live visit's `homeSnap` alike (doc 22 §6.1).
     * Under api-time's 256 KiB for `PUT /pmd/homes/mine`
     * (`PMD_HOME_MAX_BODY_BYTES`) and far under `partyMaxInboundBytes`;
     * Trystero sends it in frames. The largest home the game writes, every
     * list at its `HOME_LIMITS` cap, fits (`home-snapshot.spec.ts`), so
     * nothing a player built is ever left out.
     */
    homeSnapshotMaxBytes: 240 * 1024,
    /** Directory page size for `GET /pmd/homes?cursor&limit` (doc 22 §6.2). */
    homeDirectoryPageSize: 12,
    /**
     * Give up on a home request this fast (the `pmdHome`
     * routes through `pmdRoute`: publish, take down, the directory, a visit, and the
     * two `/pmd/plots` routes the refunds still use). One api-time hop, like a
     * gift's or the Post's, and the bound covers a 401's renewal and retry.
     * Every caller already reads a lost answer as offline.
     */
    homeApiTimeoutMs: 6_000,
    /**
     * Give up on Settings' read of the community links (`GET
     * /community-links`, `CommunityLinksService`) this fast. One public
     * api-time hop; a lost answer leaves the build's own links on screen.
     */
    communityLinksTimeoutMs: 6_000,
    /**
     * How long a live visitor waits for the owner's `homeSnap` before the
     * scene narrates "nobody is home". Generous: Trystero has to finish a
     * WebRTC handshake and the owner has to notice our presence beat, which
     * is a 3s heartbeat (`partyPresenceIntervalMs`).
     */
    homeVisitSnapTimeoutMs: 9000,
    /** How often the owner re-checks who is standing on their plot. */
    homeVisitHostTickMs: 1500,
    /**
     * Publish throttle for `PUT /pmd/homes/mine` — the editor's Done marks
     * dirty, this coalesces the bursts, mirroring SyncService's 5-minute
     * checkpoint window (doc 09 §2). Never a write per placement.
     */
    homePublishThrottleMs: 5 * 60 * 1000,
    /**
     * Sending a change of who may visit again until the server confirms it
     * (`HomeVisitorRetryService`). After a try that got no answer the next
     * ones wait `waitsMs` in turn, and then stop until the next start,
     * sign-in or return to online. The player is warned after the last of
     * them, so with four requests that each run out their time
     * (`homeApiTimeoutMs`) the waits keep that within two minutes. A
     * connection that comes and goes asks at most once per `onlineGapMs`.
     */
    homeVisitorRetry: {
        waitsMs: [15_000, 30_000, 45_000],
        onlineGapMs: 30_000,
    },
    /** One wallpaper or floor swatch, any theme (doc 22 §5.3). */
    wallpaperPrice: 300,
    /** Swatches sell back for a fraction of their price (registry ratio). */
    swatchSellPrice: 60,
    /**
     * Furniture price bands by piece size (doc 22 §9). Sell-back is the
     * registry's usual ~1/4 ratio, applied in the furniture registry.
     */
    furniturePriceBand: {
        /**
         * Ambient decorations (doc 30 A6): the animated flowers. A bed is a
         * dozen of them, so this band is a fifth of `small` — buying enough
         * to fill a yard has to cost less than the cabin deed, or nobody
         * plants the second one.
         */
        decor: { buy: 50, sell: 12 },
        small: { buy: 260, sell: 65 },
        medium: { buy: 850, sell: 210 },
        large: { buy: 2400, sell: 600 },
    },

    // ─── Crafting (doc 53) ───
    /**
     * Crafting stock and the tools a recipe names (doc 53 §7). One nested
     * section, in the shape of `casino` and `restaurant`, and no key ends in
     * `ByTier` — the spec reads every such key as a home-tier table.
     */
    crafting: {
        /**
         * What a material costs, by band. Sell is a quarter of buy, the
         * `furniturePriceBand` ratio. Common is what a clear brings home by
         * the handful, uncommon a first-step intermediate (a plank, nails,
         * string) or a less common find, rare a second-step one or a find a
         * cave pays once. The bands keep a crafted output worth more than
         * the materials spent on it (doc 53 §7's first invariant).
         */
        materialPrice: {
            common: { buy: 12, sell: 3 },
            uncommon: { buy: 40, sell: 10 },
            rare: { buy: 160, sell: 40 },
        },
        /**
         * Every crafting tool. Never consumed, so it is bought once; the
         * Watering Can keeps its own garden price (400 to buy, nothing back).
         */
        toolPrice: { buy: 300, sell: 75 },
        /**
         * The workshop shelf at the Wares counter (doc 53 §2.3,
         * `workshopShelf`). A bulk material row sells this many at once, at
         * the material's own buy price each — a fixed bundle, unlike the
         * throwables' handful, so the price on the cell is the price paid.
         */
        workshopBundle: 10,
        /**
         * What a recipe scroll costs. A scroll is not an item: buying one
         * teaches the recipe and nothing enters the bag (doc 53 §3.3).
         */
        scrollPrice: 250,
        /**
         * The biome haul a clear brings home (doc 53 §2.1, `material-haul.ts`).
         *
         * `weight` is a row's chance within its dungeon's pool, by how common
         * the material is THERE — not its price band: a crystal cave hauls
         * crystal often enough to notice. A dungeon's pool is the union of its
         * tags' rows, and an id on two of its tags takes the higher weight.
         *
         * Rolls are `rollsBase` plus one per `floorsPerExtraRoll` floors
         * cleared, capped at `rollsMax`; each roll is `qtyMin`–`qtyMax` units.
         * So a 5-floor Tiny Woods clear is 3 rolls of about 2 wood or twigs —
         * roughly 18 Poké at sell price against its 75-Poké `clearMoney`. The
         * haul is worth crafting, never worth farming for the till.
         */
        haul: {
            /**
             * One unknown themed recipe per clear, at most (doc 53 §2.1).
             * Was 0.04 until 2026-12-19: a player reported hundreds of runs
             * without the iron ingot or cloth scroll, and the owner agreed it
             * was very low. The wiki's crafting page prints this number.
             */
            scrollChance: 0.12,
            weight: { common: 6, uncommon: 3, rare: 1 },
            rollsBase: 2,
            floorsPerExtraRoll: 5,
            rollsMax: 6,
            qtyMin: 1,
            qtyMax: 3,
            /**
             * What each theme tag yields. Raw finds only: the intermediates
             * (plank, nails, glass, cloth, ingot) are crafted, and leather is
             * the workshop shelf's. `material-haul.spec.ts` fails on a
             * `ThemeTag` with no row and on an id that is not a `material`.
             */
            table: {
                forest: { common: ['wood', 'twigs'], uncommon: ['plant_fiber'], rare: [] },
                meadow: { common: ['plant_fiber', 'twigs'], uncommon: ['wool_tuft'], rare: [] },
                jungle: { common: ['wood', 'plant_fiber'], uncommon: ['twigs'], rare: [] },
                grass: { common: ['plant_fiber'], uncommon: ['twigs'], rare: [] },
                ice: { common: ['twigs'], uncommon: ['wool_tuft'], rare: ['crystal_shard'] },
                electric: { common: ['copper_ore'], uncommon: ['wool_tuft'], rare: [] },
                fire: { common: ['sand'], uncommon: ['iron_ore', 'copper_ore'], rare: [] },
                water: { common: ['shell', 'sand'], uncommon: ['clay'], rare: [] },
                cave: { common: ['clay', 'stone'], uncommon: ['iron_ore', 'copper_ore'], rare: ['crystal_shard'] },
                rock: { common: ['clay', 'stone'], uncommon: ['iron_ore'], rare: ['gold_nugget'] },
                crystal: { common: ['sand'], uncommon: ['copper_ore'], rare: ['crystal_shard'] },
                mountain: { common: ['wood', 'twigs', 'stone'], uncommon: ['iron_ore', 'feather'], rare: [] },
                desert: { common: ['sand'], uncommon: ['clay'], rare: ['gold_nugget'] },
                steel: { common: ['iron_ore'], uncommon: ['copper_ore'], rare: [] },
                ruin: { common: ['clay'], uncommon: ['copper_ore', 'stone'], rare: ['gold_nugget'] },
                sky: { common: ['feather'], uncommon: ['wool_tuft'], rare: [] },
                spooky: { common: ['twigs', 'wood'], uncommon: [], rare: [] },
                space: { common: ['sand'], uncommon: ['iron_ore'], rare: ['crystal_shard'] },
                poison: { common: ['plant_fiber'], uncommon: ['clay'], rare: [] },
            } satisfies Record<ThemeTag, Record<'common' | 'uncommon' | 'rare', readonly string[]>>,
        },
    },

    // ─── The garden (doc 31 §2.1, D4) ───
    /**
     * Chance that a watered, paired bloom drops a seed at the day roll.
     *
     * One in four per PAIR per day, and a pair is two blooms standing next to
     * each other that both drank — so a tended six-flower bed is a seedling
     * every couple of mornings and a neglected one is nothing at all. Low
     * enough that a hybrid is a project (the `222` genotype needs several
     * generations either way), high enough that a week of watering visibly
     * pays. Nothing bred here sells, so this knob paces a collection and
     * nothing else (doc 31 §2.1: "Nothing sells").
     */
    flowerBreedChance: 0.25,
    /** A watered bloom with no compatible neighbour duplicates its genotype. */
    flowerCloneChance: 0.25,
    /** Maximum new seedlings per room per day, also bounded by home slots. */
    flowerSpreadLimit: 2,
    /** Refresh an open plot across the daily service's game-day boundary. */
    gardenDayCheckMs: 60_000,
    /**
     * Growth on the server clock (owner playtest #4607: "should start out as
     * a little dirt mound … grow to a flower after 1 day … real life server
     * time (24 hours)"). The rules are `shared/lib/garden/garden-growth.ts`.
     *
     * A planted bed's growth is `(now - plantedAt + boostMs) / growMs`, where
     * `growMs` is the row's `growHours` (`FlowerSpeciesRow`, `CropDef`) or
     * `growHours` here. `stageAt` is where each rung starts: a seed (the dirt
     * mound) below a third, a sprout below two thirds, a bud below 1, and a
     * bloom (a ripe crop) at 1, so a 24-hour flower is a sprout at 8 hours,
     * a bud at 16 and in bloom at 24.
     *
     * Watering is no longer required to grow; once a game day it takes
     * `wateredBoostHours` off what is left (the can, rain, a Grass-type
     * resident), and Compost takes `gardenV2.compostBoostHours`. A boost
     * never carries growth past 1 on its own (`boostCeiling`).
     *
     * `plantedAtSlackMs` is how far ahead of now an inbound `plantedAt` may
     * stand before the clamp pulls it back (a visitor's clock a little behind
     * the owner's). The live timer that settles the next threshold
     * (`GardenService.start`) waits at most `settleMaxDelayMs`, and tries a
     * past-due bed it could not move (a morning not rolled yet) again after
     * `settleRetryMs`.
     * `debugGrowHours` is the F3 Garden panel's "Grow +6 h".
     */
    gardenGrowth: {
        growHours: 24,
        stageAt: { sprout: 1 / 3, bud: 2 / 3, bloom: 1 },
        wateredBoostHours: 6,
        plantedAtSlackMs: 5 * 60_000,
        settleRetryMs: 60_000,
        settleMaxDelayMs: 60 * 60_000,
        debugGrowHours: 6,
    },
    /**
     * How big the "it drank today" mark is on a flower that is NOT a bloom,
     * as a fraction of the bloom's own glint (`drawWaterMark`).
     *
     * Two thirds: big enough to see on a 16px cell from the walking camera,
     * small enough that a bed of seedlings does not read as a bed of blooms.
     * The two marks have to be TELLABLE APART, because they mean different
     * things — the full-size one says "this bloom breeds tonight", the small
     * one only "the can has been here".
     */
    flowerDampMarkScale: 0.66,
    /**
     * How long the planting guide's time-lapse holds each of its five frames
     * (`PlantingTimelapseComponent`), ms. Long enough to read a caption
     * aloud; the loop then runs 8 s, past WCAG 2.2.2's five, so it carries
     * a Pause.
     */
    gardenGuideFrameMs: 1600,
    /**
     * Furniture that lights up at night (`FurnitureDef.emissive`,
     * `features/home/lib/furniture-glow.ts`). The row says the light's color
     * and its half width; the pool is `heightOfWidth` as tall as it is wide,
     * a ground light seen from the walking camera's pitch, and centers
     * `liftOfArt` of the way up the drawn piece (a row's own `lift` wins) so
     * the glow wraps the piece's lit part rather than only its feet.
     */
    furnitureGlow: { heightOfWidth: 0.7, liftOfArt: 0.45 },
    /**
     * The same rows' light in a 3D view (`features/home/lib/furniture-light-3d.ts`,
     * the home room's lamps and the camp's): a point light `reachOfRadius`
     * times the row's radius in world px away goes dark, falling off by
     * `decay` (1, not the physical 2: a diorama a few cells across, where
     * a square law is a hot spot and nothing else), at `intensity` (three.js
     * candela, before the hour's strength). A flame drifts by `flickerAmount`
     * of the town lamps' own flicker (`lampFlicker`), which Reduce Motion
     * holds at 1.
     */
    furnitureLight3d: { reachOfRadius: 2.5, intensity: 0.9, decay: 1, flickerAmount: 0.12 },
    /**
     * A struck bell piece (the `ring` verb, `features/home/lib/bell-sway.ts`):
     * a rock about its base, `degrees` at first, decaying to rest over `ms`
     * in `cycles` swings. `volume` is the chime's (`EVT_Assembly_Bell`, the
     * guild's bell), through `BattleSfxService` at a battle hit's 0.4, like
     * the pickup sounds it plays among (`pickup-sfx.config.ts`).
     */
    homeBellRing: { ms: 900, cycles: 2.5, degrees: 7, volume: 0.4 },
    /**
     * The `?debug` starter garden (`PlotScene.debugPlantGarden`, F3 → Garden).
     *
     * A FIXTURE, not balance — nothing in play reads it — but it lives on the
     * one tuning surface anyway, because the numbers that matter about it are
     * garden numbers: two species so a cross is possible at all
     * (a species' `pollenSpecies` is itself only, `flower-species.config.ts`), three of each so a bed
     * has partners left after one pairing consumes two, and six in total so
     * it still fits beside the two beds a camp seeds inside the tier-4 yard's
     * 12 `homeExteriorSlotsByTier` slots.
     *
     * Both rows are `011`/`111` seed genotypes (`FLOWER_ROW_SEED_GENES`), so
     * crossing them actually SEGREGATES — a bed of `222` Wilds would hand a
     * tester the hybrid on the first roll and prove nothing about the
     * genetics.
     */
    debugStarterGarden: [
        { furnitureId: 'flowers_town_1', count: 3 },
        { furnitureId: 'flowers_town_3', count: 3 },
    ] as readonly { furnitureId: string; count: number }[],
    /**
     * Dry days a bloom survives before it wilts, and how many before it dies.
     *
     * Doc 31 §2.1: "a bloom that goes 3 days unwatered *wilts* … and one more
     * day dies to a `Weeds` prop", so these are 3 and 4 and the gap between
     * them is exactly the one day of grace that makes a wilt recoverable.
     * Measured against the daily cycle's game day. Offline catch-up replays
     * the same rain, growth and thirst as visiting on each intervening day.
     */
    flowerWiltDays: 3,
    flowerDeathDays: 4,
    /**
     * Chance the day's sky over the plot is rain, which waters the whole
     * garden for free (doc 31 §2.1's "rain on the plot counts as watering").
     *
     * One day in five: frequent enough that a garden left over a long weekend
     * is usually alive when you get back, rare enough that watering is still
     * the thing that grows flowers. Seeded per plot per day — see `rainedOn`
     * in `shared/lib/garden/garden.ts` for why this is D4's own roll and not
     * A3's (A3 shipped dungeon skies; there is no outdoor weather yet).
     */
    plotRainChance: 0.2,
    /**
     * Yard tickets paid the first time a HYBRID colour blooms (doc 31 §2.1:
     * "first bloom of each hybrid pays dojo/yard tickets").
     *
     * Paid once per species-colour, ever, off the Garden Ledger's own
     * idempotence — so this is a one-off finder's fee, one a species with a
     * hybrid (fifteen of the seventeen since 2026-11-18), not an income.
     * Deliberately uncapped by
     * `yardTicketCapPerDay`: that cap paces a repeatable activity, and a cap
     * that could silently eat a once-per-save reward would be a bug wearing a
     * balance knob's clothes.
     */
    flowerHybridTickets: 5,
    /**
     * Garden v2 (doc 31 §2.4, owner 2026-11-18: "much more robust flower
     * growing"). Every number the v2 rules read; the rules are
     * `shared/lib/garden/garden-tend.ts` and `garden-tools.ts`, and every
     * draw they make is on the plot's own stream, never `gameplayRng`.
     */
    gardenV2: {
        /**
         * Where a picked bloom's plant drops back to: the START of this rung
         * (`gardenGrowth.stageAt`), so a picked bud opens again after the
         * last third of its growing time, about eight hours for a 24-hour
         * flower. Picking costs some colour, never the plant. Moving a plant
         * whole takes a Shovel.
         */
        pickRegrowStage: 'bud' as FlowerStage,
        /**
         * The watering cans, worst to best (the bag's best one is used).
         * `reach` is a Chebyshev radius in cells around the flower you face,
         * so 1 waters a 3×3 patch. `breedBonus` adds to that flower's breed
         * (or clone) chance tonight. A `radiant` can is the first link of the
         * radiant chain (`radiantChance`). Each row's item is a `tool` in
         * `item-registry.ts`; the two better cans are priced below.
         */
        wateringCans: [
            { itemId: 'watering_can', reach: 0, breedBonus: 0, radiant: false },
            { itemId: 'watering_can_copper', reach: 1, breedBonus: 0.05, radiant: false },
            { itemId: 'watering_can_gold', reach: 1, breedBonus: 0.1, radiant: true },
        ],
        /**
         * What the two better cans cost on the garden shelf (`gardenShelf`,
         * each offered once the can below it is owned) and what the counter
         * pays back. A crafted can sells for more than the ore it spends
         * (doc 53 §7's first invariant): 3 Copper Ore and 2 Gold Nuggets.
         */
        canPrice: {
            watering_can_copper: { buy: 1500, sell: 300 },
            watering_can_gold: { buy: 4000, sell: 800 },
        },
        /**
         * Friends who water your flowers (a visitor's water, applied by the
         * owner). Each distinct visitor adds this to that flower's chance
         * tonight, up to `visitorBonusMax` visitors.
         */
        visitorBreedBonus: 0.1,
        visitorBonusMax: 2,
        /**
         * The owner takes at most one `gardenWater` request per visitor in
         * this window (a party message, doc 31 §2.4); a flood is dropped,
         * never queued. The water itself is once a flower a day anyway.
         */
        visitorWaterMinMs: 1000,
        /** No stack of bonuses takes a breed or clone roll past this. */
        breedChanceCap: 0.6,
        /**
         * A Lucky Charm carried in the bag adds this to every breed and
         * clone roll on the plot, under `breedChanceCap` like every other
         * bonus. Small on purpose: a charm is luck, not a Gold can. One is
         * enough; a second adds nothing.
         */
        luckyCharmBreedBonus: 0.03,
        /**
         * The radiant chain: a bloom of a species' hybrid genotype (`222`),
         * watered with a radiant can, that breeds or clones that night gives
         * a radiant seed with this chance. Clones of a radiant stay radiant.
         */
        radiantChance: 0.2,
        /**
         * Two blooms of a species' `specialCross` parent colour (two black
         * roses) that breed give its child colour (a gold rose) with this
         * chance. The rest of their seeds are the parents' own colour.
         */
        specialCrossChance: 0.25,
        /**
         * Breeds on the garden shelf a day, both stock beds of each
         * (`flowerSeedShelf`). Nine breeds rotate, so three a day bring every
         * one round again every third day.
         */
        seedBreedsPerDay: 3,
        /** Yard tickets for a species' first radiant bloom, once ever. */
        radiantTickets: 10,
        /**
         * Neglect. A flower dry for `neglectDays` may sprout a weed patch on a
         * free cell beside it (`chance` a flower a night, at most
         * `perRoomPerDay` a room). With `luckyCloverChance` (times the
         * season's `cloverFactor`) the patch that comes up is a clover patch
         * (`weeds_clover`), drawn with the clover in it. Pulling any patch
         * pays `fiberYield` Plant Fiber, and a clover patch a Lucky Clover too.
         */
        weeds: {
            neglectDays: 2,
            chance: 0.2,
            perRoomPerDay: 1,
            fiberYield: 2,
            luckyCloverChance: 0.05,
        },
        /**
         * Growth one Compost adds (#4607), in hours taken off a growing
         * flower's time to bloom (`boostMs`, under `gardenGrowth`'s bound).
         * A flower takes one a day.
         */
        compostBoostHours: 8,
        /**
         * Residents who help (in character for Mystery Dungeon). A Grass-type
         * resident waters `grassWatersEach` thirsty flowers a night (driest
         * first), a Bug-type pollinates (+`bugBreedBonus` to every roll),
         * each counted up to its `Max`. A Combee line resident leaves Honey
         * beside a room with `honeyBlooms` blooms, with `honeyChance` a night.
         */
        helpers: {
            grassWatersEach: 1,
            grassMax: 2,
            bugBreedBonus: 0.05,
            bugMax: 2,
            honeySpecies: ['combee', 'vespiquen'],
            honeyBlooms: 4,
            honeyChance: 0.5,
            honeyQty: 1,
        },
        /**
         * Seasons, the camps' own: a week each (`week-season.ts`; by the
         * month until 2026-12-25, when the camp and the garden could name
         * two). On top of the rain, never instead of it: spring breeds a
         * little more, summer grows more weeds, autumn turns up more clover,
         * and winter breeds a little less and grows no weeds.
         */
        seasons: {
            spring: { breedBonus: 0.05, weedFactor: 1, cloverFactor: 1 },
            summer: { breedBonus: 0, weedFactor: 1.5, cloverFactor: 1 },
            autumn: { breedBonus: 0, weedFactor: 1, cloverFactor: 2 },
            winter: { breedBonus: -0.05, weedFactor: 0, cloverFactor: 1 },
        },
        /** Seed bags a save keeps (dug-up seeds, gifts), so a bred line is never lost to a full yard. */
        seedBagCap: 24,
    },
    /**
     * Crop beds (doc 58 §4.2, item 4): the one place the home pays a combat
     * item, by the owner's amendment of doc 31's cosmetic-only rule.
     *
     * `harvestsPerGameDay` is per PLOT, not per bed, so a yard full of beds
     * still yields one Reviver Seed a game day — the bed is a small daily
     * gift, never a farm. `reviverYield` is what one ripe Reviver bed pays.
     */
    homeCrops: {
        harvestsPerGameDay: 1,
        reviverYield: 1,
    },
    /**
     * Ground pickups on the camp (ticket #3303, step 6; the nodes are
     * `CAMP_PICKUPS`). A taken node lies bare for `regrowGameDays` GARDEN
     * days — the garden's own day pointer, so the device clock regrows
     * nothing — and is back the morning after at 1: "regrows tomorrow".
     */
    campPickups: {
        regrowGameDays: 1,
    },
    // ─── Party chat (doc 23) ───
    /** Team Talk hard length cap — enforced on send AND on receive. */
    chatMaxChars: 140,
    /**
     * Free text in the world (doc 50 §10.4 B, phase 2b): typed Team Talk
     * reaches every player standing in the same Zosma room, not just the
     * party — owner 2026-10-21, "chat should be visible to other players in
     * the same room when using Zosma world. needs to feel like club
     * penguin." The client half of the two flags §10.4 B names; the relay's
     * `WORLD_CHAT_KINDS` must list `t` as well, and with either one off the
     * world is back to Quick Chat and emotes only. The receive-side word
     * filter, the 140-char cap, mute & hide, the Team Talk switch (which
     * gates RECEIVING too) and the relay's chat bucket all still apply.
     */
    worldTeamTalk: true,
    /**
     * The Report action on a stranger's world Team Talk line (doc 50 §10.4,
     * audit WORLD-03): a `{ t: 'report', peer, line }` frame to the relay,
     * which logs the line's hash with both account ids and never answers.
     *
     * A relay older than WORLD-03 strikes that frame as malformed, so this is
     * on only because the relay that reads it is deployed first: it landed
     * in singularity #1548 (2026-11-11), and `build-pmd-world.yml` publishes
     * every relay change on main as an image Flux rolls out by itself, ahead
     * of the client build that carries this. Turn it off to take the action
     * away (a relay rolled back past WORLD-03, say); the rows simply lose the
     * button.
     */
    worldChatReport: true,
    /**
     * At most this many reports in any `worldChatReportWindowMs`, so the
     * client never spends past the relay's own `report` bucket (one every
     * 5 s, burst 5, `apps/pmd-world/src/limits.ts`), which strikes the
     * overflow. A report refused here is not sent and not marked Reported.
     */
    worldChatReportBurst: 5,
    worldChatReportWindowMs: 25_000,
    /**
     * A world peer's player card (#4541, doc 50 §8): the relay's card token,
     * then api-time's card for it (`PlayerProfileService`).
     *
     *  - `tokenTimeoutMs`: how long `WorldRoom.requestCard` waits for the
     *    relay's `card` answer. The relay always answers one it reads, so a
     *    wait this long is a frame it dropped (its `card` bucket ran dry, 2/s
     *    burst 10) or a socket that died; either way, no card.
     *  - `requestTimeoutMs`: the api-time read, one hop, like `FRIENDS`; also
     *    the card's Report player POST (`PlayerReportService`, #5820).
     *  - `cacheMs`: one peer's card is reused this long, counted from when the
     *    token was ASKED for, so its token is still live for the card's
     *    friend action. Under `WORLD_CARD_TOKEN_TTL_S` (60 s) with the
     *    request timeout and the clock leeway to spare
     *    (`player-profile.service.spec.ts` holds it there).
     */
    playerCard: {
        tokenTimeoutMs: 5_000,
        requestTimeoutMs: 6_000,
        cacheMs: 30_000,
    },
    /**
     * Friends chat (doc 84 §4, `FriendMessagesService`): direct messages
     * between mutual friends through the Zosma relay.
     *
     *  - `tokenRefreshMarginS`: a new friends token is fetched this long
     *    before the last one expires (`WORLD_FRIENDS_TOKEN_TTL_S`, 900 s), so
     *    the relay never holds an expired one, which reads as no friends at
     *    all. About two minutes (doc 84 §4.1).
     *  - `tokenTimeoutMs`: the token fetch (`POST /pmd/world/friends-token`),
     *    one api-time hop, as the world ticket's.
     *  - `tokenRetryMs`: after a fetch that got no token (offline, a 5xx, a
     *    429), the next try. A refusal that is an answer (signed out, no
     *    consent, a ban) is not retried until the next `welcome`. One a
     *    minute keeps well inside the route's own bucket
     *    (`world-friends-token`, 120 an hour).
     *  - `historyLinesPerFriend` and `historyMaxConversations`: the local
     *    history's bounds (doc 84 §4.4, `DmHistory`): past 100 lines a
     *    conversation drops its oldest, and a 31st conversation drops the
     *    least recently active one whole.
     */
    friendMessages: {
        tokenRefreshMarginS: 120,
        tokenTimeoutMs: 8_000,
        tokenRetryMs: 60_000,
        historyLinesPerFriend: 100,
        historyMaxConversations: 30,
    },
    /**
     * The Guild channel (doc 102 §4, idea 3, `GuildMessagesService`). Its
     * token is `friendMessages`' above.
     *
     *  - `parkedLines`: how many lines from guildmates the roster does not
     *    name yet wait for it to be read again.
     *  - `lookUpAgainMs`: one account the roster does not have is looked up
     *    again no sooner than this. Somebody who has left the Guild may still
     *    be on the relay's list until their token ends.
     *  - `rosterRetryMs`: after a first read of the roster that got no
     *    answer, the next try.
     */
    guildChat: {
        parkedLines: 20,
        lookUpAgainMs: 60_000,
        rosterRetryMs: 60_000,
    },
    /**
     * The Guild Roll (doc 87 §6), the right-hand board in the Lampkeepers'
     * hall (`GuildRollService`, `/pmd/guilds/*`).
     *
     *  - `requestTimeoutMs`: every guild route, one hop, like `FRIENDS`; also
     *    a guild's Report (`POST /pmd/players/report`, reason `guild`).
     *  - `pageSize`: guilds a page of the roll shows. Under the contract's
     *    `PAGE_LIMIT_MAX`, and short enough that a page fits the dialog
     *    without a scroll on a 1080p view.
     *  - `foundMinRankTier`: the team rank a player needs to found a guild
     *    (Silver), beside the Charter (`square.charter`). The server's own
     *    bar is the account's age (`GUILD_TIMERS.foundMinAccountAgeDays`);
     *    this one is the game's, so the form is never offered before it.
     */
    guildRoll: {
        requestTimeoutMs: 6_000,
        pageSize: 8,
        foundMinRankTier: 3,
    },
    /**
     * Guild night (doc 102 §4 idea 7), on this side of the wire
     * (`GuildNightService`); its hours and its wait are the contract's
     * `GUILD_NIGHT`.
     *  - `rereadMs`: entering the square reads the guild again when it was last
     *    read there this long ago.
     *  - `checkMs`: the longest between two looks at whether it has started,
     *    or at whether another notice has gone, while a line is due. Also how
     *    often the open card looks at the clock.
     *  - `meetMs`: how often the room in Zosma is looked over for guildmates
     *    not met yet (doc 107 §3, `GuildNightMeetingsService`). Whoever is
     *    there by then goes in one report.
     *  - `retryMs`: a report that got no answer, or a pass that did not come,
     *    is tried again this much later at the soonest.
     *  - `companyMs`: how often a player at a home is looked at for company
     *    (doc 107 §2, `HomeCompanyService`); it divides a minute.
     */
    guildNight: {
        rereadMs: 10 * 60_000,
        checkMs: 15_000,
        meetMs: 10_000,
        retryMs: 60_000,
        companyMs: 5_000,
    },
    /**
     * The Zosma café (#4189, doc 75 §2.7): the client reads and sends the
     * relay's `t: 'cafe'` frames (`WorldRoom.sendCafe`, `ZosmaCafeService`).
     *
     * OFF until the relay that reads them is deployed: a relay older than the
     * café strikes every café frame as malformed (20 strikes a minute is
     * `bye{abuse}`), the same deploy order as `worldChatReport`. With it off
     * nothing is sent, a café frame that arrives anyway is dropped, and there
     * is no Zosma café; the party's own restaurant is untouched either way.
     * The heartbeat's pace is the contract's
     * `CAFE_TIMING_MS.activityMinInterval`, which the relay enforces, so it
     * has no number here.
     */
    worldCafe: false as boolean,
    /**
     * The Zosma café's kitchen (#4189, doc 75 §3.5): the crew's shift cooking
     * the relay's orders (`zosma-cafe-kitchen.ts`, `ZosmaCafeKitchenService`).
     *
     *  - `markMinIntervalMs`: one crew client sends the order moves, at most
     *    one a this often. The relay's café budget is 2 frames a second
     *    (burst 6) and a frame past it is a strike, so this leaves the head
     *    chef's heartbeat and their own presses room inside it.
     *  - `markRetryMs`: a move the relay has not shown back this long after
     *    it left goes again (a lost frame, a reconnect).
     *  - `guestSpecies`: who walks in when the visitor's leader is unknown
     *    (no presence yet): the café's own Spinda.
     *  - `stepMs`: how often the crew's client reads the café against the
     *    shift (two frames of the kitchen's 20 Hz).
     */
    worldCafeKitchen: {
        stepMs: 100,
        markMinIntervalMs: 600,
        markRetryMs: 3_000,
        guestSpecies: 'Spinda',
    },
    /**
     * A Zosma café meal (#4189, doc 75 §2.6, §4.3, §4.4): what a dish costs
     * the visitor, what the crew earns for it, and what eating it does. The
     * ONE tuning surface for café meals; `cafe-meals.config.ts` only says
     * which buff a dish gives, and `cafe-meal.ts` is the arithmetic.
     *
     *  - `price`: Poké the VISITOR pays when the order turns `served`. A sink
     *    (`SaveService.spendMoney`): nobody receives it.
     *  - `wage`: Poké each crew member earns per dish served to SOMEONE ELSE,
     *    up to `wageDailyCap` per game day. `wage × crewMax ≤ price`, so a
     *    whole crew earns no more from one dish than its visitor paid, and an
     *    alt ordering from its own crew can only lose Poké
     *    (`cafe-meal-balance.spec.ts` pins it).
     *  - `floors`: how many floors the meal BUFF lasts, the first floor being
     *    floor 1 of them. It also ends on leaving the dungeon, however.
     *  - `validGameDays`: how long an uneaten meal waits for an expedition,
     *    Well rested's rule.
     *  - `maxBellyBonus`: the run's max belly gains the dish's tier row
     *    (`byTier`, the last row for any higher tier), never more than `max`.
     *    It lasts the whole run and stacks with Well rested (sleep is not
     *    food).
     *  - `buffs`: the one meal buff slot's two buffs.
     *    `hearty`: `bellyDrainSteps` steps on the belly drain's table
     *    (`bellyDrainStepScales`), one slow-down step like Energy Saver's
     *    (#6317, owner 2026-12-12: the meal has no Explorers of Sky
     *    counterpart, and it stacks as one more step), so alone it is x3/4
     *    and with Energy Saver x1/2.
     *    `bright`: the player's own EXP ×`xpMult`, taken as the LARGER of it
     *    and Exp. Elite's, never the product.
     */
    cafeMeal: {
        price: 80,
        wage: 20,
        wageDailyCap: 400,
        floors: 3,
        validGameDays: 2,
        maxBellyBonus: { byTier: [10, 10, 15, 15] as readonly number[], max: 15 },
        buffs: {
            hearty: { bellyDrainSteps: -1 },
            bright: { xpMult: 1.05 },
        },
    },
    /** Deliberate stick deflection for the on-screen text picker. */
    chatKeyboardStickThreshold: 0.6,
    /** Minimum ms between two local sends (Quick Chat and Team Talk share it). */
    chatRateLimitMs: 1000,
    /** Session log line cap — chat is never persisted, this bounds memory. */
    chatLogCap: 200,
    /**
     * Bubble lifetime = min(chatBubbleMaxMs, chatBubbleMinMs + chars × chatBubblePerCharMs).
     * Was 2500 + 40 (owner 2026-09-29: "chat bubble shouldn't disappear so
     * quick"): a two-word line was gone in under three seconds, before
     * anyone walking past had looked up. 60 per char is ~16 chars a second,
     * a comfortable reading pace, so the 140-char cap holds 12.9 s. The
     * ambient town chatter paces its lines on the same per-char rate
     * (`chatterLineDelay`, capped by `hubChatterLineMaxMs`), so the two
     * still read at one speed.
     */
    chatBubbleMinMs: 6000,
    chatBubblePerCharMs: 60,
    /**
     * …capped here, so the longest line still clears in a sensible time.
     * Owner 2026-10-21 ("the chat bubbles fade away too quick. give it more
     * time before it goes away"): the floor went 4500 → 6000, so a short
     * "hi" holds 6.1 s, a 40-char line 8.4 s, and anything past 100 chars
     * stops at this 12 s cap. The per-char rate is unchanged because the
     * ambient chatter shares it.
     */
    chatBubbleMaxMs: 12000,
    /**
     * World px from the speaker's topmost drawn pixel up to a chat bubble's
     * tail tip (`chatBubbleAnchor`). The anchor used to be a fixed 26 px in
     * the square and 0.55 x the frame height in the dungeon, and PMD frames
     * carry 2-20 px of empty padding above the head, so the bubble floated
     * about its own height clear of it (owner 2026-09-29: "lowered more,
     * like the whole bubble height"). Small on purpose: the tail should
     * nearly touch the head.
     */
    chatBubbleHeadGapPx: 2,
    /**
     * The smallest on-screen glyph box any canvas text a player READS may
     * have, in CSS px, at text-size preference 1 (`screen-text-size.ts`):
     * speech bubbles, walk-up prompts, nameplates, the title screen's lines,
     * the stadium's controls card. Canvas text is sized in world px, so its
     * screen size is world px × camera zoom × canvas CSS px per game px —
     * 16 CSS px in the square on a 1280×720 window, but 5.3 on an iPhone 13
     * Pro in portrait, where a 2338-wide game is shown 390 CSS px wide (owner
     * 2026-10-05: "I can't read what people are saying"; 2026-10-22: the
     * Guild Grounds' prompts at zoom 3 read smaller than the Landing's at 5).
     * 14 sits above the chat widget's own 12 CSS px floor (`max(12px, …)`),
     * so a bubble never reads smaller than the log that carries the same
     * line. Screens already above it keep today's size, and the player's
     * text-size preference multiplies both.
     */
    canvasTextMinCssPx: 14,
    /**
     * How long the move preview card outlives the pointer leaving its move
     * when the card stands apart from the move list (`placeMovePreview`
     * stepping past a panel's title): the time to cross the ground between
     * them, about 110 design px. A card against its list needs none.
     */
    movePreviewCrossMs: 300,
    /**
     * How long the viewport meta carries `maximum-scale=1` when a text field
     * a player tapped left the page zoomed in (`provideFocusZoomReset`). iOS
     * snaps the page back to scale 1 when the meta changes, and the meta is
     * put back after this so a deliberate pinch still works. Long enough for
     * WebKit to apply the change before it is undone.
     */
    focusZoomResetMs: 300,
    /**
     * The page held at scroll 0 (`provideViewportScrollPin`): iOS scrolls it
     * to keep a focused field above the keyboard and can leave it scrolled
     * when the keyboard closes (in-game report 2026-12-19, a misclicked chat
     * field). `settleMs` is the second look after a field lets go, once the
     * keyboard's closing animation (about 250ms) is over. `keyboardMinPx` is
     * how much shorter than the page the visual viewport must be to count as
     * a keyboard being up: Safari's collapsing toolbars move it by well under
     * this, and the smallest phone keyboard covers well over it.
     */
    viewportScrollPin: {
        settleMs: 350,
        keyboardMinPx: 120,
    },
    /**
     * A bubble's wrap width never exceeds this share of the visible world
     * width, so a raised bubble on a narrow screen wraps to more lines rather
     * than running off the edge (`bubbleWrapWidth`).
     */
    chatBubbleMaxViewFraction: 0.9,
    /** Visible overhead items only; gaps close over this settling interval. */
    overheadStackGapPx: 2,
    overheadStackSettleMs: 160,
    /**
     * How long the CLOSED corner log stays up after the newest line before
     * it fades out of the way (owner, 2026-09-20: "the chat when closed is
     * taking up too much space. It should fade away if there was no new
     * output in the last 5 seconds"). Any new line — combat or chat —
     * restarts it, and opening the panel suspends it entirely. The compact
     * Chat affordance never fades: it is the only way back in on touch, and
     * the 2026-09-12 playtest is what a hidden entry point costs.
     */
    chatIdleFadeMs: 5000,
    /**
     * The gap, real CSS px, the desktop chat's open composer keeps from every
     * HUD piece it grows toward and from the canvas box's edge (#6128 item 3,
     * `chat-composer-height.ts`). 16 clears the dungeon HUD's own 8 design px
     * between the party column and the log at every UI size it ships, with
     * the panel's head (the name tab and the fold arrow, which ride above
     * its box) counted on top, so a composer grown to a short party's foot
     * never squeezes its cards.
     */
    chatComposerObstacleGapPx: 16,
    /**
     * The desktop chat moved or resized by its handles (#6128 items 1 and 2,
     * `floating-panel/panel-geometry.ts`).
     *
     * - `minWidthPx` / `minWidthEm`: the narrowest panel, the larger of the two
     *   (`chatMinWidth`, the only floor there is; owner 2026-12-31: "resized
     *   real small"). 160 CSS px holds the strip's four 24px buttons; 4.5 of
     *   the widget's own `em` (12px times the UI magnification) is 162px at
     *   1920x1080 and holds a twelve-letter name on one line at every UI size.
     * - `squeezeWidthEm`: how narrow a HUD piece in its way may squeeze a panel
     *   the player left wider, before it is moved aside instead.
     * - `minHeightEm`: the shortest, two lines of the log and the footer. A drag
     *   stops at both, and a re-solve shrinks the panel no further before it
     *   moves it instead.
     * - `composerTightEm`: an open composer on a floor is this low before it
     *   covers a piece: its footer and a line.
     * - `cornerSnapPx`: a panel dropped this near the bottom-left corner stands
     *   in it (`panel-corner.ts`), and `cornerMaxShare` is the most of the
     *   picture's height it takes there on a floor, so the party panel over it
     *   keeps the rest.
     * - `overBarMaxShare` / `overBarTopEm`: the widest a log the player sized on
     *   the dungeon's bar is, as a share of the picture (its two buttons and
     *   Face have the rest), and what it leaves over it for the party panel.
     * - `marginPx`: the gap, real CSS px, a floating panel keeps from every
     *   marked HUD piece (`data-hud-obstacle`), the composer's own gap.
     * - `stepPx` / `largeStepPx`: one arrow press or pad nudge on a handle,
     *   and one with Shift held, real CSS px.
     */
    chatFloat: {
        minWidthPx: 160,
        minWidthEm: 4.5,
        squeezeWidthEm: 12,
        minHeightEm: 4.5,
        composerTightEm: 2.75,
        cornerSnapPx: 48,
        cornerMaxShare: 0.6,
        overBarMaxShare: 0.6,
        overBarTopEm: 5,
        marginPx: 16,
        stepPx: 16,
        largeStepPx: 64,
    },

    /**
     * The dungeon HUD's pieces a player can size (doc 116 §3), in the HUD's
     * design px: how narrow and how wide, and `height`, the least one is drawn
     * at where the room is short. The player's map is the small one of M.
     * `log` is its usual size, which the arrange mode's percent is of until
     * it was seen in its dock, and `folded` its height as two lines and a footer. `stepPx` is one press of the mode's − or +.
     *
     * `offered` is whether players get the arrange mode (§8, step 5): its row
     * in the dungeon menu, and Settings' one Reset HUD layout in place of the
     * chat's and the moves bar's. Off until the owner turns it on after the
     * test round; the Dev tools hub opens the mode either way.
     */
    hudPieces: {
        offered: false as boolean,
        stepPx: 24,
        minimap: { least: 240, most: 600, height: 120 },
        party: { least: 300, most: 480, height: 120 },
        requests: { least: 240, most: 480, height: 48 },
        log: { width: 302, height: 346, folded: 140 },
    },

    /**
     * An open quick wheel kept between the HUD's panels on a computer (owner
     * 2026-12-24, `quick-wheel-layout.ts`).
     *
     * - `marginPx`: the gap kept from every HUD piece, real CSS px. The
     *   floating chat's own (`chatFloat.marginPx`), so the chat, which stays
     *   off the wheel in turn, never moves when one opens.
     * - `minFontPx`: the smallest a move's name may ever shrink to. The
     *   smallest line on a card is 0.7 of it ("Hits allies"), so 20 keeps
     *   every line at 14px or more. Icons, padding and the glyphs are em of
     *   the same size, so they shrink and stop with it.
     * - `minOfNormal`: nor under this share of its size at the normal UI size.
     * - `comfortOfChosen` / `minOfChosen`: at a larger UI size, shares of the
     *   size the player chose. Down to the first the wheel shrinks to cover
     *   nothing; from there to the second it shrinks only to keep the overlap
     *   a little (owner 2026-12-24: the wheel at the largest text "felt like
     *   it was too small [...] it can overlap a little once its that
     *   constrained").
     * - `littleOverlapEm` / `maxOverlapEm`: how deep over a panel is a
     *   little, and the deepest at the smallest text, in the name's em.
     * - `fontStep`: each size tried is this share of the one before.
     * - `offCenterCost`: what standing one screen height off the middle of
     *   the screen costs, as a share of the text's natural size. Higher keeps
     *   the wheel nearer the middle, with smaller text.
     * - `leaderCost`: the most text size, the same share, given up to leave
     *   the leader (and so the way a move will go) in sight.
     */
    quickWheel: {
        marginPx: 16,
        minFontPx: 20,
        minOfNormal: 0.85,
        comfortOfChosen: 0.55,
        minOfChosen: 0.46,
        littleOverlapEm: 0.9,
        maxOverlapEm: 2.5,
        fontStep: 0.95,
        offCenterCost: 0.5,
        leaderCost: 0.25,
    },

    // ─── Emotes (doc 23 §11, W7b) ───
    /**
     * Wheel slots. Eight is the ask's number, and it is also the radial
     * limit worth having: sixteen spokes on a phone are sixteen targets
     * under 44 CSS px, which fails 2.5.8 before it fails taste.
     */
    emoteWheelSlots: 8,
    /**
     * What a Wares emote costs, by tier. An animation moves your whole body
     * for a second; a glyph is a glyph — one flat price would say they were
     * the same purchase. Anchored against `wallpaperPrice` (300), which is
     * the other cosmetic-only Wares row.
     */
    emotePrice: {
        glyph: 150,
        reaction: 300,
        performance: 600,
    },
    /**
     * The emotes a body does by itself on a town map (owner 2026-12-19,
     * Discord #feedback "Emote features:"; `idle-emotes.ts`): no purchase,
     * nothing added to the wheel, the wheel's own send path.
     *
     * - `spinCircleMs`: running in circles this long spins the walker (the
     *   `anim.spin` row). Circling is the heading turning one way while the
     *   walker moves, at least one full turn in all.
     * - `spinMaxStraightMs`: a stretch with no turn longer than this is a
     *   straight walk, and the count starts again. Keyboard circling turns in
     *   45° steps a few hundred ms apart; walking a square round a building
     *   holds each side longer than this.
     * - `spinReverseDeg`: turning back the other way by more than this (a
     *   figure-eight's crossover) starts the count again; less is the jitter
     *   of keys rolled under a thumb.
     * - `spinBreakDeg`: a heading jump this large in one frame is a reversal
     *   (left to right), never a step round a circle.
     * - `spinSendDelayMs`: the walker stops when the spin starts, and the
     *   spin is sent this long after, so a peer's ghost, drawn up to
     *   `ghostInterp.ceilMs` in the past, has stopped too before it hears it
     *   (a ghost's walk ends a held emote, as the walker's does).
     * - `afkNapMs`: no input for this long and the walker naps (the
     *   `anim.nap` row), if its species has a Sleep or Laying animation.
     * - `afkCheckMs`: how often the nap is checked for, on a timer of its
     *   own so a hidden tab, whose frames have stopped, still falls asleep.
     */
    idleEmotes: {
        spinCircleMs: 5_000,
        spinMaxStraightMs: 1_000,
        spinReverseDeg: 90,
        spinBreakDeg: 135,
        spinSendDelayMs: 600,
        afkNapMs: 120_000,
        afkCheckMs: 1_000,
    },

    // ─── The Wardrobe shelf at Kecleon Wares (2026-10-04) ───
    /**
     * What a Wares accessory costs, by its `waresTier`. Anchored on the other
     * cosmetic rows: a plain piece (a beanie, a scarf) sits between a
     * wallpaper (300) and a performance emote (600); a fancy one (a crown,
     * a halo, a cape) is a save-up purchase, under half a medium furniture
     * piece's 850 twice over. Nothing sells back — a worn piece is not stock.
     */
    wardrobePrice: {
        plain: 450,
        fancy: 1200,
    },
    /**
     * How long the wardrobe's pictures wait after the last change to the
     * draft look before the game is asked for the set (parent #7316,
     * `WardrobePictures`). Each picture is a texture export, eight a set, so
     * a run of presses asks once, when it settles. The direction being
     * adjusted does not wait: it is drawn at once, one picture at a time.
     */
    wardrobePreviewDebounceMs: 200,
    /**
     * A held direction in the wardrobe's Adjust tab (`heldPixels`): one pixel
     * a repeat for the first `slowMs`, then faster over `rampMs` up to
     * `pxPerSecond`, and never more than `maxPx` in one repeat, which is what
     * a pad's 4 repeats a second come to. Most sprites' frames are 24 to 64 px
     * across, so a long way is a second or two. `shiftPx` is Shift with an
     * arrow key.
     */
    wardrobeHeldNudge: { slowMs: 500, rampMs: 1000, pxPerSecond: 60, maxPx: 8, shiftPx: 8 },
    /**
     * How long a gesture `anim` emote (a nod, a flinch) holds before the
     * sprite returns to idle. `playGhostEmote`'s move flourish holds 900 ms
     * and is the gesture this one sits beside; an emote gets a beat longer
     * because it is meant to be SEEN, where a flourish only has to land
     * before the next turn. A row that loops (`EmoteDef.anim.loop`: a nap,
     * a dance) has no hold at all: it goes on until the player moves or
     * acts (owner 2026-12-06; a nap that stood back up after 3 s still read
     * as ending by itself).
     */
    emoteAnimHoldMs: 1200,
    /**
     * How long past its hold a held emote pose outlives an `endEmote` that
     * never came (`PMDAnimationDriver.playEmote`): a backstop for a lost
     * timer, not the hold itself, which the emote stage ends on time.
     */
    emoteHoldBackstopMs: 1000,
    /** Remote hub move body animation wins over delayed walking presence. */
    hubMoveFlourishHoldMs: 900,
    /** ...and under reduced motion, where the hold is one loop and no more. */
    emoteAnimReducedMs: 400,
    /** Reaction bubble (portrait/glyph) lifetime — shorter than a sentence. */
    emoteBubbleMs: 2200,
    /**
     * How long a portrait emote waits for its portrait before it shows the
     * glyph instead (owner 2026-12-02: the glyph flashed up and the face
     * replaced it a moment later, on every first use of a species' emotion).
     * A cached portrait lands in microtasks and never waits; a first fetch
     * usually lands inside this; one that does not leaves the glyph standing
     * for that emote (`EmoteStage.performPortrait`). About the longest a
     * pressed button can go quiet before it reads as lag.
     */
    emotePortraitGraceMs: 200,
    /**
     * An emoji emote shows its glyph bubble and its PMD `Emote_*` particle
     * together, both over the head, so the particle is moved clear of the
     * bubble (owner 2026-09-29: "put the particle above the bubble or to the
     * side"; `placeEmoteParticle`). Above, its centre sits this far over the
     * bubble's top edge: 12 is the furthest any of the nine sheets draws
     * below its centre (Exclaim; Question 10, Sweatdrop 9).
     */
    emoteParticleOverBubblePx: 12,
    /**
     * How far a particle may draw from its centre in any direction: half the
     * largest `Emote_*` frame (Sweating, 64x64). "Above" is taken only when
     * the particle's top would still be on screen by this much; beside the
     * bubble, the particle's centre sits this far out from the bubble's edge.
     */
    emoteParticleReachPx: 32,
    /**
     * How big a portrait reaction draws against its source's 1:1 on the
     * screen (owner 2026-11-06: "a bit smaller … roughly 15–25% smaller,
     * not drastically, and still crisp at pixel scale"). A target, not the
     * drawn ratio: `emotePortraitWorldPx` snaps it to a whole or half
     * device pixel per source pixel under the live camera: where the 1:1
     * draws a source pixel as 3 device px (the square's zoom 3 at render
     * scale 1) it draws 2.5 (17% off), where it draws 2 it draws 1.5 (25%
     * off), and where it draws 4 it draws 3 (25% off).
     */
    emotePortraitScale: 0.8,
    // ─── Ambient hub chatter (doc 20 §5) ───
    /**
     * How close the player must be to EVERY speaker of an entry before it can
     * fire. Sized against the square's station spacing (the Kecleon counters
     * are ~17px apart, Persian and Chansey ~120px), so a staged exchange only
     * starts when the player can actually see both bubbles.
     */
    hubChatterRadiusPx: 96,
    /** Quiet gap after any ambient exchange before the town may speak again. */
    hubChatterCooldownMs: 14_000,
    /**
     * Reading time for one ambient line: this base plus `chatBubblePerCharMs`
     * per character, capped by `hubChatterLineMaxMs`. The next speaker's
     * bubble replaces it, so exactly one ambient bubble is ever on screen.
     */
    hubChatterLineGapMs: 1600,
    hubChatterLineMaxMs: 4500,
    /** An entry said within this window is suppressed (the no-repeat rule). */
    hubChatterRepeatWindowMs: 6 * 60 * 1000,
    /** …and so are the last N things the town said, whatever the clock says. */
    hubChatterRecentMemory: 6,
    /** Session cap on the Team Log's overheard page (memory bound, never persisted). */
    hubChatterLogCap: 40,

    // ─── Outdoor maps (doc 32 §6, DistrictScene) ───
    /**
     * How stale square v5's CDN manifest (`square-v5-manifest.ts`) may be,
     * ms. It is fetched with `?v=<now / this>`, so the edge and the browser
     * each keep one copy at most this long, whatever the CDN's 30-day TTL and
     * its one cached copy per `Origin`: an upload of new art reaches players
     * within a minute with no purge (owner 2026-12-19, #7222). Each new value
     * is one miss per edge location, on a file of about 100 bytes.
     */
    squareV5ManifestFreshMs: 60_000,
    /**
     * How long one square entry waits for v5's manifest, contract and atlas
     * index together before it stands on the shipped square instead
     * (`SquarePaintingService.v5Contract`). `fetch` has no bound of its own,
     * and the square's camera is shut meanwhile: one request that never
     * answered was a black square for good. Well inside
     * `sceneLoading.timeLimitMs`, so the shipped square still has time to
     * load. Not measured: a give-up bound.
     */
    squareV5AnswerLimitMs: 10_000,
    /**
     * How long v5's painting, or its houses, may go without one byte heard
     * before the entry stands on the shipped square instead, and how long the
     * shipped square may before its walkable stand-in is drawn
     * (`SceneLoadVisit.start`'s `quietLimitMs`). Silence, not the whole
     * download. Measured 2027-01-01 on an emulated phone
     * (`scripts/measure-square-painting.cjs`): the 91 KB painting took 1.6 s
     * at most on slow 4G, 3.9 s on 3G, 5.8 s at 200 kbit/s and 18.2 s at
     * 100 kbit/s, and the longest silence in any of them was 3.3 s. So a
     * 10 s bound on the whole download would have cost that last phone its
     * painting, and 10 s of silence is three times the worst heard.
     * With `squareV5AnswerLimitMs` before it, still inside
     * `sceneLoading.timeLimitMs`. All three limits run out one after another
     * only on a link that answers each request late and then goes silent: the
     * card asks at its limit there, and the stand-in lifts it a moment later.
     */
    squareV5QuietLimitMs: 10_000,
    /**
     * Walk-up radius for the `[E]` prompt on every outdoor map: the square,
     * the west road, and the districts.
     *
     * The hub used 56 and the plot 48 — two numbers for one gesture, which is
     * a thing a player feels as "the prompt appears at different distances
     * depending on where I am standing". Doc 32 §6 H1 asks for one knob, and
     * 56 is the one the square's station spacing and
     * `hub-station-reach.spec.ts` are both measured against.
     */
    walkUpPromptRadiusPx: 56,
    /**
     * Pokémon Square's walk-up reaches where a station's is not the radius
     * above, world px (owner playtest 2026-11-22: "the bulletin board hitbox
     * is too close to the edge of the map. it says press E to interact with
     * the bulletin board when I walk all the way to the right where the Set
     * Out Exploring section is"). `square-prompt-zones.spec.ts` holds every
     * one: no two zones on the square overlap (the Kecleon brothers' shared
     * frontage and the west road's own signpost excepted), and each zone
     * stays within the radius of its own art.
     *
     * - `board`: the notice board's art is 50 px wide (`board.png`, x
     *   839..889 on v5), so a 24 px zone round its walk-up point (864,298)
     *   spans x 840..888: you stand at the board to read it.
     * - `gate`: the Dungeon Gate's way out on v5 (its touch strip, x
     *   920..944), offered within 16 px of the strip, from x 904: one walker
     *   body (16 px) of road with no prompt at all between it and the board.
     * - `party`, `guild`, `visitor`: the three keepers on the open
     *   crossroads, whose radius zones overlapped their neighbours' (party
     *   and the TM counter 96 px apart, Ampharos and the visitor 77).
     *   Ampharos left the crossroads for his own counter on 2026-11-22
     *   (`stations.guild` (760,479)); 38 still reaches its frontage, 25 px
     *   below him, and still keeps clear of the visitor on a contract that
     *   stands him on the crossroads until its re-export is uploaded.
     */
    squarePromptReachPx: {
        board: 24,
        gate: 16,
        party: 40,
        guild: 38,
        visitor: 38,
    },
    /**
     * The Dungeon Gate's way out on v5, drawn by `DistrictExitMarkers`
     * (`square-gate-sign.ts`): its road patch runs this far west of the
     * touch strip, world px (x 892..920), short of the roads' 40 so it ends
     * clear of the bulletin board's zone (x 840..888). Two chevrons.
     */
    squareGateMarker: {
        pathLengthPx: 28,
    },
    /**
     * Click (or tap) to walk on every outdoor map (owner 2026-11-20,
     * `click-walk.ts`) and the Stadium floor (2026-11-26,
     * `club-click-walk.ts`): a click on the ground paths the walker there over
     * the map's collision; a click on a keeper, a townsfolk, a sign or a road
     * walks up to it first and then does what `[E]` does there.
     */
    clickWalk: {
        /** A corner or the end of the walk is reached within this, world px. */
        arrivePx: 1.5,
        /**
         * A target walked to is used from this far off its prompt point,
         * world px: "walk all the way to it", well inside the walk-up radius.
         * The walk ends where the route does when the ground stops short of
         * this, and the target is still used from anywhere in the radius.
         */
        interactStopPx: 26,
        /**
         * A target with a smaller reach of its own (`walkUpReach`, the
         * square's bulletin board) is walked to this far inside it instead,
         * world px, so the walk ends where its prompt is offered.
         */
        reachMarginPx: 4,
        /**
         * How far off a target's point (world px) a click still means it,
         * for a target with no sprite to hit (a point of interest, a sign
         * post). A sprite is hit on its own drawn box.
         */
        targetHitRadiusPx: 16,
        /**
         * A walker's click box (a peer's ghost, or your own walker): its
         * drawn frame with this share of each side cut off, so the hit is
         * the body and not the frame's empty margin. A PMD frame is padded
         * round its Pokémon, and the full frame of someone standing at the
         * bulletin board covered the board (owner report 2026-12-02).
         */
        walkerHitInset: { side: 0.2, top: 0.25, bottom: 0.1 },
        /**
         * A walk that has got no nearer its next corner by `stuckProgressPx`
         * for this long ends: a body the route did not know about (a peer's
         * ghost has none, but a keeper mid-swap can) is holding the walker.
         */
        stuckMs: 450,
        stuckProgressPx: 1,
        /** The ground marker where a click walk ends: an ellipse this wide, world px. */
        markerWidthPx: 12,
        /** …its pulse, ms a beat (Reduce Motion: none, it simply stands). */
        markerPulseMs: 520,
    },
    /**
     * Every outdoor map's ways out, drawn and named (owner playtest
     * 2026-11-13: "I can't tell how to return to the pokemon square ... the
     * hitbox is hard to tell since its invisible"). Read by
     * `district-exit-signs.ts` (the shapes) and `district-exit-markers.ts`
     * (the drawing). The walk-up radius above is the exit prompt's too.
     */
    exitMarker: {
        /** How far the road patch runs into the map from the trigger's inner edge, world px. */
        pathLengthPx: 40,
        /** The patch is never narrower than one walker across it, world px. */
        minPathWidthPx: 16,
        /**
         * One row of chevrons every this many px along the patch: three down
         * a 40 px road, so the chase below has a way to run.
         */
        chevronSpacingPx: 13,
        /**
         * One column of chevrons every this many px ACROSS the road, so a
         * wide road mouth is marked across its width rather than by one
         * small column in its middle (Discord report 2026-12-05, the Guild
         * Grounds' 96 px road south: "the exit arrow is hard to see"). A
         * road narrower than two of these keeps the one column.
         */
        chevronLaneSpacingPx: 32,
        /**
         * A chevron's half width across the road, and its depth along it,
         * world px. Sized off the first live look (2026-11-13): at 5×4 the
         * Guild Grounds' chevrons were a blip on its tree band, and at 7×6
         * still hard to see on its pale road (2026-12-05).
         */
        chevronHalfWidthPx: 9,
        chevronDepthPx: 8,
        /**
         * The dark halo round every chevron, world px wide: gold alone vanishes on the pale sand roads, and the halo
         * is what separates it from them (and from a dark tree band).
         */
        haloWidthPx: 3,
        haloAlpha: 0.85,
        /** The gold wash at the map's edge. It fades to nothing down the trigger and the road patch. */
        washAlpha: 0.4,
        /**
         * The chase: each row of chevrons brightens in turn, the one nearest
         * the trigger last, and steps `chaseNudgePx` the way out as it does,
         * so the marker POINTS by moving. One run down the road takes
         * `chaseMs`; a row is never dimmer than `chaseMinAlpha` (at 0.45 a
         * resting row went olive over the Guild Grounds' trees by day). Under
         * Reduce Motion nothing moves and every chevron holds at `restAlpha`.
         */
        chaseMs: 1200,
        chaseNudgePx: 3,
        chaseMinAlpha: 0.7,
        restAlpha: 1,
    },
    /**
     * The Stadium's controls card (`club-controls-card.ts`): how long it
     * stays fully up after you walk in (or call it back with `?` / Ⓨ), and
     * how long it then takes to fade. Owner 2026-10-21: it "takes up a lot
     * of the screen/dance floor ... maybe have it be dismissable/fade away
     * after a bit". Any key, or a tap on it, takes it down sooner. Under
     * reduced motion there is no fade: it just goes.
     */
    stadiumControlsHoldMs: 6_000,
    stadiumControlsFadeMs: 800,
    /**
     * The longest the Stadium keeps the loading curtain down for its cast
     * (`castSettledWithin`, doc 66 §4). The room is drawn at once and the
     * cast loads one sheet after another, so the curtain waits for them
     * rather than lifting over an empty floor. Past this the curtain lifts
     * anyway and whoever is still loading walks on late: well below the
     * curtain's own `sceneLoading.timeLimitMs` (30 s) and a hung sheet's
     * `spriteRequestTimeoutMs` (20 s), and above its slow line (5 s), so a
     * slow link reads as slow before the floor is given up on.
     */
    stadiumCastWaitMs: 8_000,
    /**
     * How long the world map (doc 41) holds its loading panel for the
     * painting before it opens on the CSS placeholder instead. The art is
     * ~64 KB and `WorldMapArtService` starts it when the square comes up, so
     * this only bites on a slow or dead CDN. A painting that lands later
     * shows on the NEXT open — it is never swapped in under the player.
     */
    worldMapArtWaitMs: 4000,
    /** `HubWorldPlayer`'s walk pace, world px a second (≈ 10 cells/s at 16 px). The café shift derives from it. */
    walkerWalkPxPerSecond: WALKER_WALK_PX_PER_SECOND,
    /**
     * `HubWorldPlayer`'s sprint pace — hold Sprint (`INPUT_ACTIONS.SPRINT`:
     * Shift / pad Ⓑ by default, remappable in Controls) — world px a
     * second. Towns, the square, the plot and the club all walk on it (the
     * club times `CLUB_WALK.scale`, the scale it draws the body at:
     * `HubWorldPlayer.paceScale`, so it is the same pace in body lengths).
     */
    walkerRunPxPerSecond: WALKER_RUN_PX_PER_SECOND,
    /**
     * The walk cycle's speed while sprinting — DERIVED, so the feet keep
     * pace with the ground: a sprint at the walk's leg speed reads as
     * sliding, and the dungeon's 2.5× would be a cartoon at 1.5× the pace.
     */
    walkerRunLegsTimeScale: WALKER_RUN_PX_PER_SECOND / WALKER_WALK_PX_PER_SECOND,
    /** One sprite footprint between ambient townsfolk, including diagonals. */
    ambientNpcSpacingPx: 24,
    /**
     * How square-on a walk has to be before it trades places with a station
     * keeper instead of brushing past them (`keeper-swap.ts`).
     *
     * A cosine, so it is a 53° cone either side of straight-on: walk INTO
     * somebody and you swap, clip the corner of their footprint crossing the
     * square and you do not. 0.6 rather than something tighter because hub
     * movement is analog — a thumbstick is never exactly on an axis.
     */
    keeperSwapMinDot: 0.6,
    /**
     * How long the two take to step past each other.
     *
     * Long enough to read as two bodies moving (a swap under ~100ms reads as
     * a teleport), short enough that the input lock it holds is not felt.
     * One body width at walk speed (160px/s) is 100ms, so this is a
     * deliberately unhurried version of the step the walk was already making.
     */
    keeperSwapMs: 180,
    /**
     * Frame rate for a map's animated strip (doc 32 §2 `animLayers`) — the
     * Landing's ten-frame sea.
     *
     * PMDO states the same thing as a `frameLength` of 10 ticks, and its
     * ticks are 60Hz, so six frames a second IS the strip's authored speed.
     * It lives here rather than being divided out of the map because the sea
     * is a mood: a knob the owner can slow to a swell or speed to a chop
     * without re-cutting a map file.
     */
    districtAnimLayerFps: 6,
    /**
     * The Lantern Festival's lanterns left on the Landing's pond for the rest
     * of the festival day (`festival-afterglow.ts`, owner R14 point 30): how
     * strongly their light shows in full daylight, as a share of its night
     * strength. The town's own night (`LightingFrame.emissiveStrength`)
     * carries it the rest of the way, so at dusk the pond lights up again.
     */
    festivalAfterglowDayGlow: 0.35,
    /** At run speed (240px/s), each collision step travels at most 4px. */
    districtPhysicsMaxStepMs: 1000 / 60,
    /** Stationary glints fade over a two-second cycle. */
    districtWaterShimmerFps: 6,
    districtWaterShimmerFrames: 12,
    /**
     * How much town-map art stays resident once its map is left (#3298,
     * `district-texture-budget.ts`): paintings, a map's own baked or loaded
     * sheets, the square's v5 atlas, plot furniture. Pokémon sheets are not
     * counted here (they are evicted on every entry already), nor is the
     * boot and title art.
     *
     * Measured 2026-11-04 (records/audit/2026-11-04-district-texture-budget.md):
     * the square holds ~11 MB of its own, the Guild Grounds ~2.4, the
     * Landing ~3.9, a plot ~3.5 (2.4 of it 263 furniture files): ~21 MB for
     * the core loop. A phone keeps all of that, because 16 MB (square + one
     * map) made every plot return refetch its furniture, 0.08 s → 5.7 s;
     * what it drops is the friend areas, regions and interiors walked
     * beyond it, oldest first. A desktop keeps twice as much.
     */
    districtTextureBudget: {
        phoneMb: 24,
        desktopMb: 48,
        /** Recent evictions the debug readout keeps. */
        logEntries: 40,
    },
    /**
     * The front door's art (boot glow, wordmarks, title poster, menu
     * painting: ~18.8 MB) is released once the game is entered
     * (`front-door-textures.ts`). The scene that entered retries once a
     * frame while a front-door scene is still live or still drawing it
     * (a 0 ms transition shuts the menu down a frame or so after the next
     * scene starts), for at most this many frames; past that it keeps
     * the art, and the next scene entered tries again.
     */
    frontDoorTextures: {
        retryFrames: 600,
    },
    districtWaterShimmerMin: 0.25,
    /** Neighbouring patches shimmer at different phases, in painting pixels. */
    districtWaterShimmerCellPx: 16,
    /**
     * Lamp lights (`shared/lib/lighting/lamp-lights.ts`, square v4, owner
     * 2026-10-22: "more lamp posts along the paths, so that we can animate
     * them lighting up/flickering").
     *
     * A lamp comes on when the town's dusk (`LightingFrame.duskMix`, 0 day →
     * 1 dusk) passes its own threshold, seeded per lamp id inside
     * `onDusk`, so the lamps down a road light one by one over the evening
     * rather than all at once, and in the same order for every player. It
     * goes out `offHysteresis` below that (no chatter at the edge), fading
     * over `fadeOutMs`.
     *
     * Lighting up is one soft rise, no sputter (owner 2026-10-24: no
     * strobing): each lamp waits a seeded stagger of up to `igniteDelayMs`
     * (so lamps crossing their thresholds together still come on one after
     * another), then eases (a smoothstep) from dark to full over
     * `igniteRampMs` (scaled per lamp by ±`igniteJitter`: 315-585 ms), its
     * reach growing from `igniteReachFrom` of its radius to all of it on
     * the same curve. `ignite` would hold steps before the ramp; lamps have
     * none. Going out eases down over `fadeOutMs`.
     *
     * Lit, a flame drifts on smooth value noise (`lampFlicker`: two
     * octaves, the lamp's own rate seeded inside `flickerHz`, its own phase):
     * its level by ±`flickerAmount`, its reach (the light map pool and the
     * lantern glow's radius) by ±`flickerReach`, together. Under reduced
     * motion none of that runs: a lamp is simply on or off, at full reach.
     *
     * The glows are drawn 1:1 in world px, quantised into `bands` steps so a
     * light reads as pixel art rather than an airbrush: `head` round the
     * lantern, `pool` an ellipse on the ground under it.
     */
    lampLights: {
        onDusk: { from: 0.45, to: 0.85 },
        offHysteresis: 0.06,
        fadeOutMs: 600,
        ignite: [] as { ms: number; level: number }[],
        igniteJitter: 0.3,
        igniteRampMs: 450,
        igniteDelayMs: 600,
        igniteReachFrom: 0.8,
        flickerAmount: 0.04,
        flickerHz: { low: 0.35, high: 0.6 },
        flickerReach: 0.03,
        colour: 0xffd27f,
        bands: 5,
        head: { radius: 10, alpha: 0.7 },
        pool: { radiusX: 30, radiusY: 15, alpha: 0.55, offsetY: 27 },
    },

    /**
     * Lit windows (square v5, `LampSchedule` on these numbers): the houses
     * come on one by one over a wider stretch of the evening than the lamps,
     * with no sputter (one short half-lit step, then a quick ramp, as a room
     * light warming), and only the faintest slow breath once lit, its
     * reach steady.
     */
    windowLights: {
        onDusk: { from: 0.3, to: 0.9 },
        offHysteresis: 0.06,
        fadeOutMs: 900,
        ignite: [{ ms: 120, level: 0.45 }] as { ms: number; level: number }[],
        igniteJitter: 0.4,
        igniteRampMs: 320,
        igniteDelayMs: 0,
        igniteReachFrom: 1,
        flickerAmount: 0.015,
        flickerHz: { low: 0.12, high: 0.35 },
        flickerReach: 0,
        colour: 0xffd680,
    },

    /**
     * The 2D light map (`shared/lib/lighting/light-map.ts`, square v5): the
     * night as one multiply pass over the world, ambient (the town's tint)
     * with each light's smooth radial falloff laid over it (no bands: the
     * owner did not want rings round the lamps, 2026-10-24); `falloffPower`
     * under 1 keeps a wide, even pool, and from `rimFade` of the radius out a
     * smoothstep eases it to nothing (no edge to read as a ring);
     * `lampStrength` / `windowStrength` are how much of a light's colour
     * replaces the ambient where its falloff is 1; `levelStep`
     * quantises each light's level so a steady light redraws nothing. It is
     * fine (1/256, an 8-bit step) because a lamp's flicker is only ±4%: on
     * the old 1/48 grid the flame had four levels to step between.
     */
    lightMap: {
        falloffPower: 0.55,
        rimFade: 0.7,
        lampStrength: 0.92,
        windowStrength: 0.7,
        levelStep: 1 / 256,
        /**
         * A flame's flicker redraws the map at most this often (a lamp coming
         * on or off, or the ambient moving, redraws at once). Measured
         * 2026-10-23: fourteen flickering lamps crossed a level step nearly
         * every frame, and a map-sized redraw a frame cost the night ~2.5ms a
         * frame on average under software GL (19.2ms vs 16.7ms); 10 Hz reads
         * as the same flame.
         */
        flickerRedrawMs: 100,
        /**
         * How much of a light the evening lets through (owner playtest
         * 2026-11-22: "lights fade in at dusk and out at dawn rather than
         * popping"): `nightLightPresence` eases from 0 at `fromDusk` to 1 at
         * `toDusk` of the town's dusk mix, and every light in the map is laid
         * on at its level times that. A lamp that catches while the sky is
         * still bright throws a faint pool that deepens as the dark comes on,
         * and at dawn the pools thin out with the sky before the lamps go
         * out, instead of an orange disc arriving whole on daylit ground.
         * What a light shows of ITSELF (a lantern's glow, a lit pane) is
         * held at `glowFloor` or more of that (`nightGlowPresence`): a flame
         * is bright in any twilight. Light, not motion: reduced motion
         * changes none of it.
         */
        presence: { fromDusk: 0.3, toDusk: 0.95, glowFloor: 0.45 },
        /**
         * The square's station lights (`square-v5-station-lights.ts`, owner
         * playtest 2026-11-22). `lanternColour` is the contract's lamp colour,
         * so a hung lantern lights like a street lamp; `lanternStrength` is
         * `lampStrength`'s. A spill is the warm wash a lit stall or doorway
         * throws on the ground in front of it: wider and fainter
         * (`spillStrength`, `spillColour` the windows' warm).
         */
        lanternColour: 0xffc070,
        lanternStrength: 0.92,
        spillColour: 0xf8b860,
        spillStrength: 0.62,
        /**
         * Ampharos's tail, the plaza's lighthouse (`SquareGuildLight`): on
         * v5 the light map owns the night and the emissive bloom it had on
         * the shipped square draws nothing, so the guildmaster stood in the
         * dark in the middle of the plaza. Paler than the lamps' orange.
         */
        guildGlow: { radius: 76, colour: 0xffe6a8, strength: 0.78 },
    },

    /**
     * Plants that sway on their own (square v5, `shared/lib/motion/plant-sway.ts`).
     * Each plant draws its own period, amplitude and phase from its seed
     * inside these ranges; `gust` is a slow front crossing the map west to
     * east at `speedPxPerS`, every `everyMs`, lifting each plant it passes by
     * up to `extraPx`. `maxShiftPx` caps the baked shear frames each way;
     * `rustle` is a bush shaken by a walker: `cycles` swings over `ms`.
     */
    plantSway: {
        flower: { periodMs: { min: 1700, max: 3100 }, amplitudePx: { min: 0.6, max: 1.4 } },
        tuft: { periodMs: { min: 1300, max: 2300 }, amplitudePx: { min: 0.5, max: 1.1 } },
        bush: { periodMs: { min: 2600, max: 4200 }, amplitudePx: { min: 0.3, max: 0.8 } },
        heightPower: 1.4,
        maxShiftPx: 2,
        gust: { everyMs: 9000, speedPxPerS: 160, widthPx: 120, extraPx: 1.2 },
        rustle: { ms: 520, cycles: 3, amplitudePx: 2 },
    },

    /**
     * Ambient animation (`features/town/lib/ambient/ambient-anims.ts`, square v4):
     * water, flowers, bushes and trees the art contract animates over a
     * static painting. `bushIdleSlowdown` stretches a bush's frame time when
     * nobody is touching it, so it sways rather than shakes; a rustle plays
     * its frames at the authored pace for `rustleCycles` loops when a walker
     * enters its rect grown by `rustleBrushPx`, and the same bush will not
     * rustle again for `rustleCooldownMs`.
     */
    ambientAnims: {
        bushIdleSlowdown: 3,
        rustleCycles: 2,
        rustleBrushPx: 4,
        rustleCooldownMs: 900,
    },

    // ─── Item catalogue pass, 2026-09-20 (doc 06 §2) ───
    // The knobs the second wave of PMD items turns. Appended as a block so
    // the catalogue's tuning reads together. The seeds' numbers are read by
    // their `item-registry.ts` effect rows (which `item-use-handler.ts`
    // applies); `itemTravelSpeedLevel` by the handler and `item-target.ts`.
    /**
     * Violent Seed: stages added to BOTH Attack and Sp. Attack on the 0–20
     * PMD stage scale (neutral 10), so +3 is three steps up from neutral.
     *
     * The DELIBERATE deviation from the source game, stated because a reader
     * checking us against Serebii will notice: Explorers maxes both stats
     * outright. A max-out costs 300 Poké there because that game's floors are
     * longer and its stages decay; here stages persist for the floor and a
     * run is shorter, so "eat one seed, win the floor" is what maxing would
     * buy. Three steps is a strong buff you still have to fight behind.
     */
    violentSeedStages: 3,
    /**
     * Vile Seed: stages subtracted from the target's Defense AND Sp. Defense.
     * Symmetric with the Violent Seed above, and the same deviation from the
     * source game's "down to the floor" for the same reason — a thrown seed
     * that removes a boss's defences entirely is a boss that stops being one.
     */
    vileSeedStages: 3,
    /** Life Seed: permanent max-HP gain. Explorers of Sky's is +3 (doc 110 §7). */
    lifeSeedMaxHp: 5,
    /**
     * How far permanent boosts can take a Pokémon (owner, 2026-12-29), read
     * by `shared/lib/permanent-boosts/boost-limits.ts`. The first two are the
     * most one stat comes to at level 100, its own and its vitamins together:
     * the same number for every species, so a weak one can catch up.
     * `maxHp` is the most HP a player's Pokémon has from everything together.
     */
    boostLimits: { attack: 450, defense: 550, maxHp: 999 },
    /** Golden Seed: levels gained at once (PMD's own +5). */
    goldenSeedLevels: 5,
    /**
     * The travel-speed LEVEL an item can raise a Pokémon to (1 = normal).
     * Shared by the All-Mach Orb (whole team) and the Quick Seed (one eater)
     * so the two can never drift into granting different speeds.
     */
    itemTravelSpeedLevel: 2,

    // ─── Movepool systems, 2026-09-21 (doc 30 §1.5/§1.6) ───
    // The three systems the wiki listed as "do not exist": the move
    // relearner, egg moves, and move linking. Each ships behind its own flag
    // with Explorers of Sky defaults, because all three change what a party
    // can bring into a floor and doc 30 §5 parks exactly this kind of choice
    // with the owner. A flag OFF is invisible, never broken: the relearner's
    // station stands down (no keeper, no prompt), the egg-move page is not
    // offered, and a link that was already saved simply stops firing as a
    // chain — every move in it is still an ordinary move in its own slot.
    /**
     * Electivire's counter on the Guild Grounds (PMDO's own `tutor` marker):
     * swap in any level-up move the Pokémon could already have learned at or
     * below its level. OFF removes the keeper and the walk-up prompt.
     */
    moveRelearnerEnabled: true,
    /**
     * Price per relearned move, in Poké. Explorers of Sky's relearner is
     * free (it is a story reward there, and the cost is the walk); charging
     * is this game's own call, because the walk is four seconds here and a
     * free relearner makes every move choice reversible for nothing. Set it
     * to 0 for EoS parity.
     */
    relearnCost: 500,
    /**
     * Egg moves at the same counter (doc 30 §1.5): Explorers of Sky's list
     * for the line's BASE form and the main series' together
     * (`eggMovesFor`). EoS never teaches one, so every number below is ours.
     */
    eggMovesEnabled: true,
    /**
     * Price per egg move, in Poké: far dearer than a relearn, because it is
     * a move the line cannot otherwise reach at any level. Was 2,000 until
     * the main series' egg moves came back; 15,000 since (owner, 2026-12-25).
     */
    eggMoveCost: 15000,
    /**
     * Price per egg move for a Pokémon this player hatched from an Egg
     * (owner, 2026-12-25; who counts is `hatchedHere`).
     */
    eggMoveHatchedCost: 2000,
    /**
     * Rank tier that opens the egg-move page (doc 04's ladder: 3 = Silver).
     * The relearn page has no rank gate — it only gives back what the
     * Pokémon already had.
     */
    eggMoveRankTier: 3,
    /**
     * Eggs (doc 91). The owner's rule (2026-12-13): an Egg hatches once a
     * daily roll has come after about a day (`eggHatchDueAt` in
     * pmd-contracts, because api-time re-runs it) AND it has been walked
     * `hatchSteps` dungeon steps in the bag. The steps are the client's alone
     * (the server never sees the dungeon loop), so the number lives here.
     * The record keeps a count up to it and no further (`eggRecordOf`).
     */
    eggs: {
        /**
         * The share of daily notices whose "???" is an Egg (doc 91 §3.1,
         * 8% since the owner's call of 2026-12-26, 5% before). A MIRROR of
         * pmd-contracts' `EGG_BOARD_CHANCE`, which `boardEgg` reads, because
         * api-time re-runs that rule and the two must agree: tuning it is a
         * pmd-contracts change. `board-egg.spec.ts` holds this equal to it.
         */
        boardChance: 0.08,
        /** Dungeon steps an Egg must be walked in the bag (doc 91 §2.2, the owner's number). */
        hatchSteps: 250,
        /** The level a hatchling starts at (doc 91 §4, EoS's level 1; not `starterLevel`). */
        hatchLevel: 1,
        /**
         * The chance an eligible baby hatches with its egg item (doc 91 §6:
         * a random chance, owner 2026-12-13; 0.5 decided, since no source
         * gives EoS's number). A female of a two-gender species never does.
         */
        itemChance: 0.5,
        /**
         * Whether a hatchling is saved with roster origin `egg` (doc 91 §4),
         * through `hatchlingRosterOrigin`. ON since 2026-12-25, when the
         * live api-time accepted `egg` in the save's roster origin. The enum
         * is closed, so against an api-time older than that this must be off:
         * it refuses the WHOLE blob on a push, and the player's cloud save
         * stops. Nothing migrates the hatchlings saved `unfiled` before it
         * was on (`hatchedHere` still knows some of them).
         */
        saveOriginEgg: true as boolean,
    },
    /**
     * Where a TM's move comes from besides the purple Kecleon's counter
     * (Discord, owner-approved 2026-12-10, epic #84): a dungeon's own TM
     * stall, by depth, and Electivire's counter, for crafted materials
     * (`tm-stall.config.ts`, `features/town/lib/tm-tutor.ts`).
     *
     * A TM's TIER is stated per disc in `TM_LIST` (`ItemDef.tmTier`, read
     * through `tmTier`): 1 a status disc (and two of the launch ten's
     * attacks, Dig and Rock Slide), 2 a workhorse attack, 3 a finisher. It
     * was read off the counter price until the counter took Explorers of
     * Sky's per-move prices (owner, 2026-12-12), which do not follow power.
     */
    tmSupply: {
        /**
         * What a counter pays for a disc, as a share of its price (owner,
         * 2026-12-12): a 6,500 disc sells for 650. Was about 30%, the
         * share the other items sell at.
         */
        sellShare: 0.1,
        /**
         * The shallowest dungeon level whose TM stall can stock a tier. A
         * disc on a starter floor is a move thirty levels early, so the first
         * stall opens at DL 10 (about the eighth dungeon) with status discs
         * only, attacks join at 20 and the finishers at 40.
         */
        minDungeonLevel: { 1: 10, 2: 20, 3: 40 },
        /**
         * Share of an expedition's Kecleon stalls that are TM stalls once the
         * dungeon is deep enough for tier 1. A floor builds a stall 10% of
         * the time (`kecleonShopFloorChance`), so 0.25 puts one on about
         * 2.5% of floors: one in forty. An evolution stall's roll comes first, so a
         * dungeon with those keeps its share of them.
         */
        stallShare: 0.25,
        /** Distinct discs on a TM stall (inclusive, seeded per floor). */
        stallStockSize: { min: 2, max: 4 },
        /**
         * What a TM stall prices a disc from before the depth markup
         * (`dungeonBuyPrice`), by tier. Far below the counter's 6,000 to
         * 9,000, like the evolution stall's 1,000, because run money is
         * only what the run found: at DL 40 a finisher costs 2,640.
         *
         * Never below what the counter pays back for a disc of that tier at
         * the tier's first dungeon level, or a stall's disc is a profit in
         * town. Tier 1 was 600, 780 at DL 10, under the 800 a Calm Mind or
         * Bulk Up sells for once those took Sky's 8,000; 650 is 845 there
         * (`tm-stall.config.spec.ts` holds every tier to it).
         */
        stallBasePrice: { 1: 650, 2: 800, 3: 1200 },
        /** Electivire teaches TM moves (a third page at his counter). OFF hides the page. */
        tutorEnabled: true,
        /**
         * What Electivire asks to teach a TM's move, by tier: CRAFTED
         * materials only, never a raw find or Poké, so the tutor is a use
         * for a workshop rather than a second counter. Tier 1 is a starter
         * table's output (planks, and nails from one ingot); tier 2 needs an
         * anvil and a loom; tier 3 a potter's wheel as well. The raw cost is
         * 10 wood and 3 iron ore, then 9 ore and 8 fiber, then 15 ore, 12
         * fiber and 9 sand.
         */
        tutorCost: {
            1: [{ itemId: 'plank', qty: 5 }, { itemId: 'nails', qty: 5 }],
            2: [{ itemId: 'iron_ingot', qty: 3 }, { itemId: 'cloth', qty: 2 }],
            3: [{ itemId: 'iron_ingot', qty: 5 }, { itemId: 'cloth', qty: 3 }, { itemId: 'glass', qty: 3 }],
        },
    },
    /**
     * Move linking (doc 30 §1.6): a run of adjacent move slots fires in
     * sequence on ONE turn, paying PP from each. OFF leaves saved links in
     * place and simply stops chaining them.
     */
    linkedMovesEnabled: true,
    /**
     * Longest chain, in moves: the whole moveset, as in Explorers of Sky
     * (owner, 2026-12-10, raised from 3). A four-move chain costs three Link
     * Boxes in a dungeon (one per link), and every move in it takes the
     * accuracy tax below, so the full chain is a real price, not a free
     * extra turn.
     */
    maxLinkedMoves: 4,
    /**
     * EoS's linked-move accuracy penalty, as a multiplier applied to EVERY
     * move in a chain of two or more (not just the later ones — Sky taxes
     * the whole link). Sure-hit moves stay sure-hit: the multiplier lands on
     * the move's accuracy, and an accuracy of 0 means "never misses" in PMD.
     *
     * 0.9 is the transcription of Sky's "linked moves are slightly less
     * accurate"; the wiki never published the exact figure, so this is the
     * knob to move if the owner has the real one. It is flat: a four-move
     * chain pays the same 0.9 per move as a two-move one (re-checked
     * 2026-12-10 when the cap went to 4). Four 90% casts land all four about
     * two times in three (0.9^4 = 0.66), which keeps the long chain a gamble
     * and not a coin flip, so it did not need its own tier.
     */
    linkedMoveAccuracyScale: 0.9,
    /**
     * Does linking a pair of moves IN A DUNGEON cost a Link Box (owner,
     * 2026-09-22)? Rescue Team's Link Box is a consumable spent on one link,
     * and without it linking was simply a free option any floor offered —
     * "right now it seems like it's just an option to do in the dungeon if
     * available".
     *
     * ON, the item is spent per LINK OPERATION: one box turns one gap on, so
     * a four-move chain costs three. Breaking a link is always free, in the
     * dungeon and everywhere else — a cost to UNDO a purchase would trap a
     * player behind their own arrangement.
     *
     * OFF restores the pre-2026-09-22 behaviour exactly (link freely in the
     * ground menu); saved chains are untouched either way, because the flags
     * ride the save and nothing here re-validates them against a bag.
     */
    linkBoxRequiredInDungeon: true,
    /**
     * …and at a hub counter? FALSE, which is Sky parity: Electivire links
     * moves at his counter in town for a fee, and the box is the DUNGEON's
     * price for doing it in the field (Rescue Team, where there is no
     * counter). The flag exists so the owner can charge for both with one
     * edit rather than a code change.
     */
    linkBoxRequiredAtCounter: false,
    // ─── Kecleon hub shop refreshes (doc 08 §3.1) ───
    /**
     * Hub shop refresh cost progression: the green and purple counters
     * (items, TMs). The Wares never refresh (`ShopRefreshService.refreshable`),
     * and the dialog shows no Refresh on the Mega counter, whose stock ignores
     * the count. Each refresh on the same day costs more than the last; a cap
     * prevents a player from grinding through Poké. Refreshes reset every
     * game day.
     */
    shopRefresh: {
        /** Poké cost of the first refresh (items or tms). */
        baseCost: 100,
        /** Multiplier for each consecutive refresh: cost N = baseCost × (1.5 ^ N). */
        costMultiplier: 1.5,
        /**
         * Max refreshes allowed per shop kind per day. Was 5 until the owner's
         * 2026-09-27 playtest: a PMD shop changes with the DAY, so a refresh
         * is a rare paid convenience rather than a slot machine to pull until
         * the ware you want comes up. Two, at 100 and 150 Poké.
         */
        maxRefreshesPerDay: 2,
    },
    /**
     * Copies of each staple the green counter lists every day and on every
     * paid refresh (`GREEN_COUNTER_STAPLES`). The list is empty since the
     * owner took the daily Apple off (2026-12-09, food supply audit), so this
     * prices nothing today; it stays as the size a staple would be listed
     * at. It was the Apple's two a day (dec7 review, 2026-12-06).
     */
    greenCounterStapleQty: 2,
    /**
     * The green counter's delivery after every dungeon clear (owner,
     * 2026-12-04, reshaped in the dec7 review 2026-12-06: players still
     * farmed Tiny Woods for PP items). Read by `foodRestockStock` and
     * `foodRestockPriceFactor`.
     */
    shopFoodRestock: {
        /**
         * What every delivery brings, in shelf order: always the same, so a
         * clear is a known way to top up Apples, Oran Berries and an Elixir.
         */
        rows: [
            { itemKey: 'apple_red', qty: 2 },
            { itemKey: 'oran_berry', qty: 2 },
            { itemKey: 'elixir', qty: 1 },
        ] as readonly { readonly itemKey: string; readonly qty: number }[],
        /**
         * How much dearer each further delivery on the same game day is, as a
         * share of the list price: the day's first at 1×, then 1.25×, 1.5×,
         * 1.75×… The daily restock sets it back to 1×.
         */
        priceStep: 0.25,
    },
    /**
     * Buying back what you sold by mistake (ticket #5802; owner, dec7 review
     * 2026-12-06: "Kecleon keeps the player's last 5 sold items until the
     * next daily restock; buy back at 2x the price he paid"). Read by
     * `shop-buyback.ts` and the shop dialog's Buy back tab.
     */
    shopBuyback: {
        /** Copies each counter keeps for buying back: the last ones sold that day. */
        keep: 5,
        /** The buyback price over what the counter paid for the copy. */
        markup: 2,
    },
    // ─── Spinda's Café (doc 45 §2.8) ───
    /**
     * Every restaurant number, created whole by R1 so the later tickets read
     * it rather than race to add to it. Times are SECONDS here and are turned
     * into ticks once, by `initKitchen` — the machine's state never holds a
     * second, and never a float (doc 45 §3.1).
     */
    restaurant: {
        // ── the clock (§3.2) ──
        /** Machine ticks per second. 50 ms a tick. */
        tickHz: CAFE_TICK_HZ,
        /** Catch-up ticks one runner frame may step before it drops time. */
        maxCatchUpTicks: 4,
        /** Chef seats at the lobby table (Overcooked's number, §1.2). */
        maxChefs: 4,
        /**
         * A chat bubble over a chef during a service lasts at most this long
         * (owner 2026-11-26: bubbles in the café "must not cover tickets,
         * doneness arcs or prompts"), not the town's reading-time 6–12 s
         * (`chatBubbleMinMs`). The line stays in the chat log; between
         * services the town's timing holds.
         */
        chatBubbleServiceMaxMs: 4000,
        /**
         * Zosma café guests one service remembers (doc 75 §3.5): the relay's
         * book holds 12 open orders, so a four-minute service never comes
         * near it; it bounds a snapshot's `guests` against a forged one.
         */
        guestsMax: 32,
        /** The 3-2-1 before the lights come up. */
        countdownSeconds: 3,
        /** A service when the blueprint does not say (§1.3); every blueprint says 210 (owner 2026-11-26: 30 s off). */
        serviceSeconds: 210,
        /** The per-layout bounds on `service.seconds` (§1.3: 3:00–5:00). */
        serviceSecondsMin: 180,
        serviceSecondsMax: 300,
        /** The shortest service a setup or a day may ask for (the tutorial shift is 60 s). */
        serviceSecondsFloor: 30,
        /** No new arrivals once this much of the service is left. */
        lastOrdersSeconds: 30,
        /**
         * The doors close at the clock's end, and service runs on until the
         * room is empty (owner playtest 2026-11-15): eating groups finish and
         * pay, waiting groups are served or storm off as ever. At most this
         * long, because the relaxed-patience assist never lets anyone leave:
         * at the cap every group not yet eating storms off.
         */
        closingMaxSeconds: 90,

        // ── the room (§2.1, §3.1) ──
        /** Sub-pixel units per cell: 16 px × 16. Positions are integers in these. */
        cellUnits: 16 * CAFE_UNITS_PER_PX,
        /**
         * Chef speed, units a tick: straight, and PER AXIS on a diagonal.
         * DERIVED from the district walker's walk (`walkerWalkPxPerSecond`),
         * so a chef on shift walks exactly as fast as off it: 160 px/s is
         * 128 straight (≈ 10 cells/s), and the walker's normalised diagonal
         * (÷ √2) is 90 per axis, floored so it is never the faster of the two.
         * Playtest 2026-09-27 replaced R24's separately tuned 90/63 (≈ 7
         * cells/s). Running Shoes multiply this; a spill divides it.
         *
         * A tick's travel, Running Shoes included (160), stays far short of a
         * cell plus a body (256 + 128), so no step can carry a box clean over
         * a counter.
         */
        chefSpeedStraight: CAFE_WALK_UNITS_PER_TICK,
        chefSpeedDiagonal: Math.floor(CAFE_WALK_UNITS_PER_TICK * Math.SQRT1_2),
        /**
         * A sprinting chef's pace over the walk, DERIVED from the district
         * walker's own sprint (`walkerRunPxPerSecond / walkerWalkPxPerSecond`,
         * 1.5), so Sprint (`INPUT_ACTIONS.SPRINT`: Shift / pad Ⓑ) moves a
         * chef exactly as it moves the walker in the square (owner
         * 2026-11-26, movement parity). A sprinting chef covers that distance
         * in two half-steps a tick (`moveChefs`), each no longer than a
         * Running Shoes walk step, so every collision rule written for a
         * walking step (the gap window, the lane slip) still holds.
         */
        chefSprintMult: WALKER_RUN_PX_PER_SECOND / WALKER_WALK_PX_PER_SECOND,
        /**
         * Half the chef's collision box, units. 64 (an 8 px body in a 16 px
         * cell) lets a body up to 64 off-centre still fit a one-cell gap: a
         * window 129 units wide. That is more than a diagonal tick of travel
         * (Running Shoes' 112 included), so a walker pressing a diagonal
         * always lands in it on some tick. A STRAIGHT press can step clean
         * over it (Running Shoes' 160), so a straight press blocked at a gap
         * whose lane the chef's centre is already in slips the chef onto
         * that lane instead (`moveChefs`) — nobody snags a doorway they are
         * visibly lined up with.
         */
        chefHalfBody: 64,
        /** Customer walking speed, units a tick (≈ 2.5 cells/s). */
        customerSpeed: 32,
        /** Chebyshev reach of an interact, in cells (§3.3). */
        reachCells: 1,
        /**
         * How long a diagonal's FACING outlives one of its two keys, ms (owner
         * 2026-11-26; it replaced #4264 item 5's 120 ms grace, which held the
         * MOVE diagonal too, so every turn out of a diagonal walked on for
         * 120 ms). Letting go of ↑→ never lifts both keys (or centres a stick)
         * on the same instant, and `facingTarget` reaches a corner station
         * (the Diner's sink) only on the diagonal: two keyups inside this
         * window leave the chef facing the corner, a key held past it turns
         * them to that key. The move follows the keys at once either way.
         * Timed on the key events' own stamps (`steerFacing`): 30 and 60 ms
         * apart keep the diagonal, 120 ms does not. Client-only: the move
         * filter, never the machine.
         */
        diagonalFacingWindowMs: 70,
        /**
         * The stick's octant hysteresis, degrees (`stickDirFor`): the octant
         * the stick is in holds it this far past its own 22.5° half-arc, so a
         * stick springing back to centre through a cardinal keeps the
         * diagonal, and a thumb on an arc's edge does not flicker.
         */
        stickHysteresisDeg: 12,
        /**
         * The café lit by its service day (owner 2026-11-26,
         * `scenes/room/cafe-daylight.ts`). `minutes` maps the day's progress
         * (0 at the doors opening, 1 at the clock's end) onto the town's
         * lighting minutes (`BALANCE.lighting.keyframes`): morning (420), full
         * day (600), the evening's start (960), dusk (1140), night (1260),
         * linear between. `indoorShare` is how far the town's night ambient is
         * taken back to white indoors (the darkest frame's luma ≈ 0.72, which
         * `cafe-daylight.spec.ts` holds against the station tags' contrast).
         * The sconces light like a hung lantern (`lightMap.lanternColour` /
         * `lanternStrength`) and come on by `LampSchedule`; each stove glows.
         * A jump in the hour of more than `jumpMinutes` eases over `returnMs`.
         */
        cafeLight: {
            minutes: [
                { at: 0, minute: 420 },
                { at: 0.2, minute: 600 },
                { at: 0.55, minute: 960 },
                { at: 0.8, minute: 1140 },
                { at: 1, minute: 1260 },
            ] as readonly { at: number; minute: number }[],
            indoorShare: 0.6,
            sconce: { radius: 80, colour: 0xffc070, strength: 0.92 },
            stove: { radius: 28, colour: 0xff9a48, strength: 0.55 },
            jumpMinutes: 30,
            returnMs: 1500,
        },

        // ── customers (§2.6) ──
        /**
         * Arrival curve: groups per minute at each point of the service,
         * linear between points, held after the last. Nearly flat (owner
         * playtest 2026-11-15): R1's 1.5 → 2.5 → 5 → 4 left day 1 a first
         * minute with nobody in it (~0.7 groups a minute after the day's and
         * the solo crew's scales) and a rush at the end (~2.3). This one
         * eases in, holds, and eases off before last orders, with about the
         * same customers in a three-minute window as R1 had.
         */
        arrivalCurve: [
            { atSeconds: 0, groupsPerMinute: 3 },
            { atSeconds: 60, groupsPerMinute: 3.5 },
            { atSeconds: 150, groupsPerMinute: 3.5 },
            { atSeconds: 210, groupsPerMinute: 2.75 },
        ],
        /** Curve scale = base + perChef × chefs (1 chef 0.7×, 4 chefs 1.15×). */
        arrivalChefBase: 0.55,
        arrivalChefPer: 0.15,
        /** Each gap between groups is jittered by ± this fraction. */
        arrivalJitter: 0.25,
        /**
         * Every gap the curve draws is held between these (`buildSchedule`):
         * the longest wait for the next group, so no shift has a dead minute,
         * and the shortest, so two groups never stand stacked on the door
         * cell. A rush day's burst (`kitchen-modifiers.ts`) is inserted after
         * and keeps its own spacing: it is the day's mechanic.
         */
        arrivalMinGapSeconds: 5,
        arrivalMaxGapSeconds: 45,
        /** The first group walks in this long after the lights come up. */
        firstArrivalSeconds: 4,
        /** Chance a group is a pair rather than one Pokémon (groups are 1–2 in v1). */
        pairChance: 0.35,
        /** Distinct customer species in one service — bounds the sprite load (§4.3). */
        maxSpeciesPerService: 6,
        /** Town regulars mixed into the palette dungeon's spawn table. */
        townRegulars: ['Bidoof', 'Chatot', 'Marill', 'Azurill', 'Sunflora', 'Loudred'],
        /** Order weight of the daily special against 1 for every other menu dish. */
        specialOrderWeight: 2,
        /**
         * Patience, seconds, before assists. Raised 2026-11-06 (owner: "you
         * should have more time to cook for them") from 30 / 20 / 60: a steak
         * done well is 18 s on the pan before anyone has walked anywhere.
         */
        patience: {
            queue: 40,
            order: 30,
            food: 90,
            /** Added to `food` per dish tier (the highest tier the group ordered). */
            foodPerTier: 15,
        },
        /** How long a served group eats before it pays up and leaves. */
        eatSeconds: 10,
        /** Patience stage boundaries as fractions left: content ≥ 0.5 > impatient ≥ 0.2 > cross. */
        patienceStages: [0.5, 0.2],

        // ── stations (§2.2) ──
        chopSeconds: 1.5,
        /** Gummis are soft. */
        chopSecondsGummi: 1.0,
        /** Per-ingredient overrides, by item id. */
        chopSecondsByItem: { big_apple: 2.5 } as Record<string, number>,
        boilSeconds: 12,
        /** Added to a pot's boil per ingredient past the first. */
        boilPerExtraSeconds: 2,
        frySeconds: 6,
        pressSeconds: 5,
        /**
         * The DONE WINDOW (doc 45 §16.2): how long a finished pot or pan sits
         * on the stove before it burns — generous and named, because taking
         * it off in time is the stove's whole skill. R1 burnt at done + 8 s
         * and + 5 s; R13 widened both. `plate_warmer` and the burn assist
         * multiply it.
         */
        potDoneWindowSeconds: 10,
        panDoneWindowSeconds: 7,
        /** The warning (amber, "!", the hiss) is the window's last 40%: it starts at 60%. */
        doneWarnFraction: 0.6,
        /**
         * Chopping by STROKES (doc 45 §16.2): an ingredient takes
         * `ceil(chop seconds ÷ strokeSeconds)` strokes — `apple_red` 6,
         * gummis 4, `big_apple` 10; the Kecleon knife ×0.7, rounded up.
         */
        strokeSeconds: 0.25,
        /**
         * The rate cap: one stroke applies per this many ticks (four a
         * second), which is exactly the hold-to-chop rate. Faster strokes
         * queue, at most `strokeQueueMax` deep, and apply on later ticks.
         */
        minStrokeTicks: 5,
        strokeQueueMax: 2,
        /** A stroke whose sender-measured gap is within ± this of the previous gap is IN THE GROOVE. */
        grooveToleranceTicks: 2,
        /** What a groove stroke is worth, in quarter-strokes (5 = ×1.25). Off-rhythm is 4. */
        grooveQuarters: 5,
        /**
         * A pot or pan always cooks at least this long after its LAST
         * ingredient goes in: adding to a finished pot winds it back rather
         * than being refused, so a slow fetch costs time, never the dish.
         */
        cookAfterAddSeconds: 2,
        /**
         * TIMED dishes (owner 2026-11-06: "you put it on the pan, and wait a
         * set amount of time, then its done"): one ingredient in a pan, and
         * what it is depends only on how long it has been on the heat. Seconds
         * on the stove at which each of the dish's three doneness bands
         * starts (a steak's rare, medium and well done; before the first it is
         * still raw and cannot be plated), and when it burns. Keyed by dish
         * id: a `DishDef` with `doneness` must have a row here
         * (`recipes.config.spec.ts`). `plate_warmer` and the burn assist
         * stretch the last band, as they stretch any done window.
         */
        doneness: {
            steak: { bandSeconds: [6, 12, 18], burnSeconds: 26 },
            hotcakes: { bandSeconds: [4, 8, 12], burnSeconds: 18 },
        } as Record<string, { bandSeconds: readonly [number, number, number]; burnSeconds: number }>,
        /**
         * A timed dish served this many bands off the ticket (index: 0 exact,
         * 1 a band off, 2 rare for well done) pays this share of its pay AND
         * tip. Exact keeps the combo climbing, a band off holds it, and two
         * off breaks it. The customer eats it either way.
         */
        donenessPayByMiss: [1, 0.5, 0] as readonly number[],
        /** How often each band is ordered, against the others (rare, medium, well done). */
        donenessOrderWeights: [1, 1, 1] as readonly number[],
        /** Ingredients a pot, a pan or the juice press holds. */
        vesselCapacity: 3,
        washSecondsPerPlate: 2,
        /** Clean plates a layout starts with. */
        startPlates: 4,
        /** Dirty plates one chef can carry in a stack. */
        dirtyStackMax: 4,

        // ── pay and score (§7.2, D2) ──
        /** Tip = basePay × tipFraction × patience left (0–1). */
        tipFraction: 0.5,
        /** Combo multiplier in TENTHS: ×1.0 → ×1.5 in steps of 0.1. */
        comboStartTenths: 10,
        comboStepTenths: 1,
        comboMaxTenths: 15,
        /** The daily special pays this much more. */
        specialPayMult: 1.5,
        /** Party bonus by chef count (index = chefs − 1): ÷ chefs × this (D2). */
        partyBonus: [1.0, 1.2, 1.35, 1.45],
        /** A share above the game day's `run.fullPayPokePerDay` pays this much (`budgetedShare`, D5). */
        softCapPayMult: 0.5,
        /** Star thresholds × (base + perChef × chefs / 4) for team size. */
        starTeamBase: 0.7,
        starTeamPer: 0.3,
        /** A 3★ service grants one of these (§7.1). */
        starGrantPool: ['big_apple', 'sitrus_berry', 'dream_juice', 'wonder_gummi'],

        // ── progression (§1.5) ──
        /** All-time stars needed for each café level (index = level). */
        levelStars: [0, 3, 8, 15, 25, 40, 60],
        /**
         * Upgrades (doc 45 §15.1, D4 a): bought from the RUN's till in planning
         * and kept for that run only — every run's day 1 starts clean. They
         * replace R1's `appliances` (kept forever, bought with Poké); the id
         * list is still `KitchenState.appliances`. `level` is the café level
         * that puts the row in the shop, so a new café's shop is short.
         * `max` > 1 marks the two rows a run may buy more than once.
         */
        upgrades: {
            /** Chef movement × this for the rest of the run; shown on the HUD because it has no room fixture. */
            running_shoes: { price: 200, level: 0, speedMult: 1.25, hud: true },
            /** The layout's `stoveSlot` becomes a stove with its pot or pan. */
            second_stove: { price: 400, level: 0 },
            /** `boardSlot` becomes a board. */
            second_board: { price: 300, level: 0 },
            /** Chop time × this — and so strokes × this, rounded up (§16.2). */
            kecleon_knife: { price: 350, level: 1, chopMult: 0.7 },
            /** Wash time per plate × this. */
            big_sink: { price: 250, level: 0, washMult: 0.7 },
            /**
             * Washes one plate per `washSeconds` at every sink, on her own, beside
             * any chef. Level 4 (was 2, 2026-11-06), so level 4 opens something:
             * the priciest automation is the late reward.
             */
            chansey_dishwasher: { price: 600, level: 4, washSeconds: 6 },
            /** Extra clean plates. */
            plate_rack_plus: { price: 150, level: 0, extraPlates: 2 },
            /** A placeable counter on the dining edge: a finished dish on it serves itself after this long. */
            serving_hatch: { price: 450, level: 3, carrySeconds: 3 },
            /** A placeable station: ring it and the next scheduled group walks in now. */
            call_bell: { price: 200, level: 1, cooldownSeconds: 20 },
            /** Every pot and pan's done window (the warn and burn offsets) × this. */
            plate_warmer: { price: 300, level: 2, doneWindowMult: 1.5 },
            /** A placeable station; half price in the planning phase before a spills day. */
            mop: { price: 150, level: 0, spillDayPriceMult: 0.5 },
            /** One more two-seat table to place. */
            extra_table: { price: 250, level: 1, max: 2 },
            /** One more counter to place. */
            extra_counter: { price: 100, level: 0, max: 3 },
        },

        // ── the run (§13, §16.4) ──
        run: {
            /** Days in a run; surviving the last completes it. */
            days: 10,
            /** A day is lost at this many customers lost: base + perChef × chefs (4 solo, 7 at four). */
            lostToFailBase: 3,
            lostToFailPerChef: 1,
            /**
             * Finishing the last day brings the run to this × its days' shares
             * (D5; owner 2026-12-24). Each day has paid its whole share as it
             * closed, so the bonus is what this adds; any other end adds nothing.
             */
            completeMult: 1.2,
            /** Open runs whose shares are remembered for that bonus, newest last. */
            runPayKept: 10,
            /** Full pay until the game day's café Poké reaches this, half above (D5). */
            fullPayPokePerDay: 3000,
            /** Checkpoints each player keeps, newest first (§13.4). */
            checkpointsKept: 3,
            /** Dishes a menu may grow to, one added per planning phase (§13.3). */
            menuMax: 5,
            /** Two chefs cannot spin the radio's dial inside this (§16.1). */
            radioCooldownSeconds: 1,
            /**
             * Tracks a run's radio playlist may carry, and the bound every
             * peer's parser holds a playlist to: the ten day tracks, the
             * radio's own shelf (32), the owner's favorites not already on
             * it (16) and the earned records (4) make 62 (`radio-track.spec.ts`
             * holds that under this). A fixed number with room to spare, not
             * the sum: a peer rejects a whole run setup or snapshot whose
             * playlist is longer than ITS bound, so every change here is a
             * wire change for mixed-version parties. Raised from 48 on
             * 2026-11-28 for the favorites (a build before it cannot join a
             * run a newer host starts until it updates).
             */
            playlistMax: 72,
            /** Pay-once keys (`runId:day`, a service id) each player remembers (§7.3). */
            paidKeysKept: 50,
            /** Longest café name the Sign field takes, in characters (R18) — what the facade's board holds. */
            signMaxChars: 24,
        },

        /**
         * How long a run's coach mark for a new mechanic stays up (doc 45 §14,
         * `modifiers/day-coach.ts`) unless it is put away first. Seconds of
         * service: a paused day holds it. The day's badge keeps the rule.
         */
        coachMarkSeconds: 10,

        // ── Spinda's tutorial shift (§5.3) — the unlock scene that writes the café's beat ──
        tutorial: {
            /**
             * The default room a player walks into (owner, 2026-11-14): the
             * first shift runs where Spinda asked, with no room change. It
             * was the Diner, whose grid ran under the Open Kitchen's art
             * (playtest 2026-11-13). The two share the back wall's crates,
             * stoves, board and rack, so every coach step reads the same.
             */
            blueprintId: 'open',
            /**
             * One dish, the steak (2026-11-06, as day 1 of a run): crate → pan →
             * a plate in its band → serve → bus → wash. It was Apple Slices and
             * a Sitrus Sizzle, which taught a knife day 1 no longer needs.
             */
            menu: ['steak'],
            /** One minute of service after the 3-2-1. */
            seconds: 60,
            /** `assist.patience` index: relaxed — nobody walks out on a first shift. */
            patienceAssist: 3,
        },

        // ── assists (§6.4) — the wire carries an INDEX into each table ──
        assist: {
            /** Patience ×1, ×1.5, ×2, relaxed (0 = never leave). */
            patience: [1, 1.5, 2, 0],
            /** The tick rate the runner targets; the machine is unchanged. */
            speed: [1, 0.85, 0.7],
            /** Warn/burn offsets ×1, ×2, off (0 = never burns). */
            burn: [1, 2, 0],
            /**
             * Star-threshold lift per assist index, so a three-star record means
             * the same thing under any setting. Relaxed patience does not lift —
             * it switches the stars to dishes served (`service.starDishes`).
             */
            patienceStarLift: [1, 1.1, 1.2, 1],
            speedStarLift: [1, 1.1, 1.2],
            burnStarLift: [1, 1.05, 1.1],
        },

        // ── the net (§3.4–§3.6) ──
        /** A frame carries `kitchenHash` every this many ticks (1 s). */
        hashEveryTicks: 20,
        /** The host broadcasts a keyframe snapshot every this many ticks (10 s). */
        keyframeEveryTicks: 200,
        /** Frames every client keeps, and the most one `ckHist` page carries. */
        journalFrames: 400,
        /** Intents the host buffers past a chef's watermark. */
        seenAheadMax: 16,
        /** Outbox resend interval and give-up (150 ms × 20 = 3 s, not doc 39's 2 s × 10). */
        outboxIntervalMs: 150,
        outboxMaxTries: 20,
        /** A dropped chef is parked; past this their held item goes to a counter. */
        leaveGraceMs: 15_000,

        // ── cosmetics (§16.7) ──
        /** A customer wears a hat — and, separately, a face-or-neck piece — this often (a hash, never an RNG draw). */
        customerLookChance: 0.35,
        /** "3★ on three days of one run" — the party hat's milestone (§16.4). */
        threeStarDaysForPartyHat: 3,
        /** "Survive day 5" — the bow tie's milestone (§16.4). */
        surviveDayForBowTie: 5,

        // ── the idle café (owner 2026-11-06) — ambience outside a shift, never scored ──
        ambience: {
            /** Distinct species in one visit's crowd (the shift's own pick, `customerSpecies`, cut down): a phone loads four sheets, not six. */
            castSize: 4,
            /** Guests in the room at once, by the hub clock's phase (`LightingPhase`): a few by day, one at night. */
            maxGuests: { dawn: 2, morning: 3, day: 4, evening: 4, dusk: 3, night: 1 },
            /** Seconds between one party walking in and the next, before the phase's stretch. */
            arrivalGapSeconds: [5, 14],
            /** The gap's stretch by phase: the night is slow as well as thin. */
            arrivalGapMult: { dawn: 1.5, morning: 1, day: 1, evening: 1, dusk: 1.5, night: 2.5 },
            /** The first party after walking in (or after a shift), when the room is not already prefilled to its cap. */
            firstArrivalSeconds: [1, 4],
            /** Parties already sat down when you walk in, at most — and never past half the phase's cap. */
            prefillParties: 2,
            /** A seated party's beats: the order bubble, the wait for the plate, the meal, a moment after. */
            orderSeconds: [2.5, 4],
            waitSeconds: [2, 5],
            eatSeconds: [8, 14],
            lingerSeconds: [2, 6],
            /** Chance a seated guest says or emotes something, per second, while nothing else is over their head. */
            remarkPerSecond: 0.08,
            /** How long a remark's bubble stays up. */
            remarkSeconds: 2.5,
            /** Spinda's rounds behind the counter while nobody is cooking. */
            spinda: {
                strollPxPerSecond: 40,
                /** At a station in the kitchen. */
                restSeconds: [3, 7],
                /** At her post in the dining room, where the café's walk-up has always stood. */
                postSeconds: [6, 12],
                /** After a stop in the kitchen, the chance her next stop is her post. */
                homeChance: 0.4,
                /** She holds still while the walker is this close (world px), so she is never a moving target. */
                playerNearPx: 72,
            },
            /** Guests stepping in and out of the café's front door on the Guild Grounds. */
            street: {
                gapSeconds: [7, 18],
                walkPxPerSecond: 40,
                /** The fade in at the lane's far end, and out through the door. */
                fadeMs: 450,
            },
        },
    },
    /**
     * Stadium synchronization over the party room (doc 26 §10.6). Every
     * number here is a cadence, a bound or a correction gain for the live
     * session (`RhythmSessionService`, `RhythmService`'s timeline mode); the
     * judgement windows, payout table and run cap stay in `RHYTHM`.
     */
    stadiumSync: {
        /** How long `start()` listens for an advertised run before proposing one. */
        discoveryMs: 600,
        /** Window in which simultaneous proposals are collected and resolved. */
        proposalSettleMs: 400,
        /** A proposal is broadcast twice inside its window, this far apart. */
        proposalResendMs: 150,
        /** Waiting for the winning proposer's first state before running our own. */
        stateTimeoutMs: 2_500,
        /** A new run's count-in: chart, audio and clocks all settle inside it. */
        countInMs: 4_000,
        /** The coordinator re-advertises the run's anchor this often. */
        stateIntervalMs: 1_000,
        /** A run nobody has advertised for this long is forgotten. */
        runStaleMs: 5_000,
        /** Clock samples taken on join, and how far apart. */
        clockSamples: 5,
        clockSampleSpacingMs: 80,
        /** Samples a join waits for; one usable sample is accepted at the timeout. */
        clockMinSamples: 3,
        clockTimeoutMs: 2_000,
        /** A reply slower than this round trip is discarded as an outlier. */
        clockMaxRttMs: 800,
        /** Samples older than this stop voting. */
        clockSampleMaxAgeMs: 30_000,
        /** Share of the lowest-RTT samples whose median offset is used. */
        clockBestFraction: 0.5,
        /** Most samples kept per coordinator. */
        clockKeepSamples: 12,
        /** One more sample this often while playing, to follow drift. */
        clockResampleMs: 4_000,
        /** Own score updates are broadcast at most this often. */
        scoreIntervalMs: 500,
        /** Bound on a chart's audio becoming playable before a run gives up on it. */
        audioPrepareTimeoutMs: 8_000,
        /** Bound on an element reporting metadata before a seek is attempted. */
        audioMetadataTimeoutMs: 8_000,
        /**
         * Bound on the `play()` after that seek starting (iPhone audit F7): a
         * stalled stream can leave it pending for good. Past it the start is
         * `failed` and the element is paused, so the run goes on without sound.
         */
        audioPlayTimeoutMs: 8_000,
        /** Audio within this much of the shared timeline is left alone. */
        driftDeadbandMs: 30,
        /** Playback-rate nudge per ms of drift outside the deadband. */
        driftRateGainPerMs: 0.0004,
        /** The nudge never moves the rate further than this from 1. */
        driftMaxRateDelta: 0.05,
        /** Beyond this drift the audio is re-seeked instead of nudged… */
        driftSeekThresholdMs: 750,
        /** …at most once per this long. */
        driftSeekCooldownMs: 2_000,
        /** Audio that has not advanced for this long is stalled; judging pauses. */
        stallDetectMs: 350,
        /** A stall (or a mid-run refusal) this long settles the run locally and leaves. */
        stallGiveUpMs: 8_000,
        /** After the song's duration the coordinator waits this long, then ends the run. */
        runEndGraceMs: 2_000,
        /** Run ids this client remembers having been paid for. */
        settledRunsKept: 8,
        /** Dancers in one run, its coordinator included (the wire's ceiling is `RHYTHM_LIMITS.capacity`). */
        maxDancers: 8,
        /** Every member of a lobby (two or more) is ready: its coordinator starts this much later. */
        lobbyAllReadyDelayMs: 3_000,
        /** A lobby with no start and no membership change for this long is cancelled. */
        lobbyIdleMs: 120_000,
        /** A lobby's coordinator re-advertises it this often; well inside `runStaleMs`. */
        lobbyHeartbeatMs: 2_000,
        /**
         * After we join somebody's lobby, members who turn up within this long
         * are the ones already in it answering us, not arrivals: the overlay
         * lists them and does not announce each as "joined" (doc 26 §10.6).
         */
        lobbyArrivalQuietMs: 1_500,
        /** The lobby panel's all-ready countdown redraws this often (visual only; never announced per tick). */
        lobbyCountdownTickMs: 250,
        /** Per peer, the most recent judged notes `peerHits` keeps (and the most one update carries). */
        peerHitsKept: 32,
        /** Other dancers whose hits get a preview lane beside the highway (the board still lists everybody). */
        peerLanesShown: 3,
        /** How far back a preview lane shows a dancer's hits, ms of song: its window is [now − this, now]. */
        peerLaneWindowMs: 3_000,
        /**
         * Clock replies per second a run asks of its coordinator, all followers
         * together: each follower's re-sample stretches past `clockResampleMs`
         * once the run is big enough to need it. With 8 dancers that is one
         * re-sample every ~9 s each, and the coordinator stays under 4 sends/s.
         */
        coordinatorClockRepliesPerSec: 0.75,
    },
    /**
     * The Stadium's song clock and judging (doc 72 §4). The judgement windows
     * themselves stay in `RHYTHM.windows` (rhythm.config.ts, the documented
     * table exception: windows, payouts and grades are read together); these
     * are the clock's numbers around them.
     */
    stadiumClock: {
        /**
         * Share of a reading's error the smoothed clock takes each frame. The
         * media element's `currentTime` arrives in steps (a few ms in Chrome,
         * tens in Firefox); 0.12 averages those out in ~10 frames without
         * lagging a real tempo.
         */
        smoothingGain: 0.12,
        /** A reading this far off the smoothed clock is a seek or a stall: snap to it. */
        resyncMs: 80,
        /** The output latency the AudioContext reports is trusted up to this (a Bluetooth headset is ~200). */
        maxOutputLatencyMs: 300,
        /** The player's calibration (Settings → Audio → Rhythm timing), ms: the slider's range and step. */
        calibrationMinMs: -250,
        calibrationMaxMs: 250,
        calibrationStepMs: 5,
        /** The music has this long after the count-in to start before the run judges on the wall clock instead. */
        audioStartGraceMs: 1_500,
        /** Every this many beats (dev builds and `?debug`), the drift log prints the clock against the beat grid. */
        driftLogEveryBeats: 16,
    },
    /**
     * What the Stadium's highway costs to draw (owner report 2026-11-06: the
     * phone got hot during a song). None of these touches judging, which
     * reads the audio clock at each press's own time (`rhythm-render.ts`).
     */
    stadiumRender: {
        /** How long a receptor stays lit after a press, on the song clock. */
        receptorLitMs: 90,
        /** The receptors' beat breath, in this many levels (each under half a device pixel of swell). */
        beatPulseSteps: 20,
        /** The song progress bar moves in steps this big, in % (0.25% of the bar is under a device pixel on a phone). */
        progressStepPct: 0.25,
        /** Note slots each lane starts with; a denser phrase grows them, nothing shrinks them. */
        minNoteSlots: 4,
        /** Low-effects path: the highway draws at most this often, whatever the screen's refresh. */
        lowEffectsMaxFps: 60,
        /** Low-effects path: the club behind a running song draws one frame in this many (it still simulates every frame). */
        lowEffectsClubDrawEvery: 3,
    },
    /**
     * Stadium nudges between dancers (doc 72 §6): a shake of a friend's
     * screen from their preview, and a cheer to everyone. Cosmetic only.
     */
    stadiumNudge: {
        /** How often we may shake one friend, and how often anybody at all. */
        shakeCooldownMs: 4_000,
        anyCooldownMs: 1_200,
        cheerCooldownMs: 3_000,
        /** Inbound: nudges accepted per sender per window (more are dropped). */
        inboundPerSender: 3,
        inboundWindowMs: 5_000,
        /** How long the shake (or its reduced-motion border pulse) lasts. */
        shakeMs: 420,
        /** Peak horizontal shake, design px. */
        shakeAmplitudePx: 14,
        /** How long the little emote that names the sender stays up. */
        emoteMs: 1_600,
    },
    /**
     * Player trade over the party room (doc 54 §7). The commit resend reuses
     * `INTENT_RESEND_INTERVAL_MS`, which is wire-semantic and stays in
     * `protocol.ts`.
     */
    trade: {
        /** Rows one side may put on the table; also the parser's row bound. */
        maxRows: 8,
        /** Escrows a requester may have outstanding before a new trade is refused. */
        maxPending: 3,
        /** An unanswered `ask` (and the partner's prompt) gives up after this. */
        askTimeoutMs: 30_000,
        /** A Ready that has not led to a hand-over by now cancels the trade. */
        readyTimeoutMs: 60_000,
        /** Incoming `ask`s from one peer closer together than this are dropped. */
        askMinGapMs: 5_000,
        /** A `give` whose partner's peer id has gone is broadcast this often. */
        orphanResendMs: 30_000,
        /**
         * How often the session ticks its live trades: the timeouts above and
         * the `give` resend. Half the resend interval, so a resend is never
         * a whole tick late.
         */
        tickMs: 1_000,
        /** An escrow older than this may be taken back (doc 54 §4.4, owner Q5). */
        reclaimAfterDays: 7,
        /** How long a settled partner row is kept to answer a late `give`. */
        tombstoneDays: 90,
    },

    /** A job of ours the party says is done (doc 100 §4.8, `job-evidence.ts`). */
    partyJobs: {
        /**
         * How near a client the shared floor has to have a member for our
         * game to believe they reached it, in tiles. Reaching a client means
         * standing beside it (1); the rest is a lagging player's last steps,
         * which the host may have refused after their own game took them.
         */
        clientReachTiles: 3,
    },

    /**
     * Goods from other players (doc 100 §4.8, `received-goods.ts`): what a
     * trade, a throw, a floor item a teammate dropped and a rescue's
     * thank-you bring in, counted together.
     */
    partyGoods: {
        /** The most items a day, all ways together. Copies count one each. */
        itemsPerDay: 50,
        /**
         * Lines kept in the save's list of what came in; the oldest goes
         * first. `received-goods.spec.ts` holds the fullest list to an
         * eighth of the save contract's `townRecordsBytes`.
         */
        listMax: 150,
        /** Longest player name a line keeps, UTF-16 units. */
        nameMaxLength: 32,
        /**
         * The most one beaten foe can leave on a floor: the item it carried,
         * a Pay Day pile, a Collector's box and a Treasure Box. A party
         * believes no more of a floor's own drops than this for each foe
         * beaten (`party-goods.ts`).
         */
        floorDropsPerFoe: 4,
    },

    /**
     * Save slots (`SaveSlotsService`). A switch backs the slot it is leaving
     * up before it reloads, and waits at most this long for that push: a slow
     * or silent server must not hold the switch, and the save it did not back
     * up is still on this device, pushed the next time that slot is played.
     */
    saveSlotSwitchPushMs: 8_000,

    /**
     * Settings → Save slots → Download save (`downloadTextFile`). How long the
     * downloaded file's object URL is kept before it is revoked. Safari on a
     * phone reads the file after the click has returned, while its download
     * sheet is up, so revoking at once can save an empty file; a minute
     * covers the sheet, and the file is held in memory no longer than that.
     */
    saveFileUrlRevokeMs: 60_000,

    /**
     * The Dungeon Gate (doc 69 §4). `wildlifeTierCuts` sorts a dungeon's
     * wild species into rarity tiers by `r = share / max share` (doc 69
     * §4.1, `wildlifeTiers()`): common above `common`, uncommon at or above
     * `uncommon`, rare at or above `rare`, very rare below. Checked against
     * both table shapes: the generator's 10/5/1 gives common / uncommon /
     * rare, EoS percentages 30/20/10/5/2 give common, common, uncommon,
     * rare, very rare.
     */
    gate: {
        wildlifeTierCuts: {
            common: 0.5,
            uncommon: 0.2,
            rare: 0.08,
        },
    },

    /**
     * The evolution scene (owner 2026-11-06, `EvolutionSceneDialogComponent`):
     * about five seconds from the first line to the reveal. The beats run in
     * this order and their sum is the animation (`evolutionTimeline`): the
     * old form in colour, its glow to white, the white pulse between the two
     * silhouettes, the burst, and the new form's colour back with its
     * sparkles. Reduced motion holds the old form, then cross-fades.
     */
    evolutionScene: {
        /** The old form in colour under "What? X is evolving!". */
        introMs: 700,
        /** It glows to a white silhouette. */
        glowMs: 700,
        /** The silhouettes alternate, faster and faster. */
        pulseMs: 2600,
        /** The first (slowest) and last (fastest) swap of the pulse. */
        pulseFirstSwapMs: 420,
        pulseLastSwapMs: 70,
        /** The burst of light; the new silhouette stays. */
        burstMs: 500,
        /** The new form's colour comes back, with the sparkles and the jingle. */
        revealMs: 500,
        /** Reduced motion: the old form held under the first line… */
        reducedHoldMs: 700,
        /** …then one cross-fade into the new form. */
        reducedFadeMs: 600,
        /**
         * The longest the scene waits for the two sprites before its clock
         * starts anyway (a missing one is drawn as a plain orb). Skip works
         * while it waits.
         */
        spriteWaitMs: 1500,
    },

    /**
     * The Vow page (doc 68 §3.4, #6487; `story-vow-page.ts`): the player's
     * answer written into the Team Log letter by letter, slower than the
     * text crawl's 25ms because a hand is writing it, then the page sliding
     * away. Reduced motion writes at once and does not slide.
     */
    vowPage: {
        /** One letter of the answer, with one pen stroke. */
        letterMs: 70,
        /** One pen sound at a time: the file lasts a second. */
        strokeMs: 1000,
        /** The written page sliding away into the Team Log. */
        slideMs: 600,
    },
} as const;

/**
 * Trade Post client behaviour (design doc 24 §5–§7).
 *
 * The ECONOMY is deliberately not here. Fees, price bands, stack caps and the
 * Import markup live in `MARKET_CONFIG` / `listingFeeFor` / `priceBoundsFor`
 * in @singularity/pmd-contracts, because the server charges what those say and
 * a second copy of the arithmetic on this side is a preview that gets the
 * player rejected. What is left below is how this client talks to the Post,
 * which the server has no opinion about.
 */
export const MARKET = {
    /** Listings asked for per Market page (`limit` on the keyset query). */
    pageSize: 12,
    /** Dialog-scoped refresh cadence while the Post is open (doc 24 §6). */
    pollIntervalMs: 15_000,
    /** Coalesce tab visits and hub re-entry, including recent failed reads. */
    readCacheMs: 15_000,
    readCacheEntries: 64,
    /** Shared read cooldown when 429 has no usable Retry-After. */
    readBackoffMs: 60_000,
    readMaxBackoffMs: 300_000,
    /** Give up on a market read this fast — the Post must never hang the hub. */
    requestTimeoutMs: 6_000,
    /**
     * Tries at a withdrawal ack whose answer never came back, and the base gap
     * between them (×1, ×2 …). Every try is the same idempotent attempt; what
     * three misses leave behind is a `claimed` row the next Post entry acks.
     */
    ackAttempts: 3,
    ackRetryDelayMs: 1_000,
    /**
     * Recovered withdrawals one Post entry (or boot) delivers. Each costs an
     * ack out of the same `writePerMinute` budget (20) the player's own
     * trades spend, so a long tail drains over a few visits instead of
     * locking the counter for a minute. Rows past it simply wait.
     */
    recoveryPerPass: 5,
    /** Your stall's How many: PageUp/PageDown (and LT/RT in the pane) step by this. */
    listQtyBigStep: 10,
    /**
     * Your stall's Asking price: PageUp/PageDown (and LT/RT in the pane) step
     * by this many Poké. Home/End reach the Post's bounds, and the field
     * takes typed digits for anything else.
     */
    listPriceBigStep: 100,
    /** The Vault counter's How many for an item: PageUp/PageDown (and LT/RT in the pane) step by this. */
    withdrawQtyBigStep: 10,
    /**
     * The Vault counter's How many for the wallet's Poké: PageUp/PageDown
     * (and LT/RT in the pane) step by this many. Home/End reach one Poké and
     * the whole withdrawable balance, and the field takes typed digits.
     */
    withdrawPokeBigStep: 100,
    /** Kecleon Imports' How many, buying or selling: PageUp/PageDown (and LT/RT in the pane) step by this. */
    importQtyBigStep: 10,
    /** The Parcels counter's How many, sending an item: PageUp/PageDown (and LT/RT in the pane) step by this. */
    parcelQtyBigStep: 10,
} as const;

/**
 * Travelling Pokémon (doc 46): how this client talks to the brobot transfer
 * routes. The level cap and the XP floor are the contract's
 * (`TRANSFER_CONFIG`, `pmdXpForLevel` in @singularity/pmd-contracts) because
 * the server applies them; only the client's own patience lives here.
 */
export const TRANSFER = {
    /**
     * Give up on a transfer request this fast. Longer than the Post's 6s: a
     * bring or send-back is api-time calling brobot while the player waits,
     * two hops rather than one — but still short enough that a dead link
     * reads as "needs a connection" rather than as a frozen dialog.
     */
    requestTimeoutMs: 10_000,
} as const;

/**
 * Player gifts (#2662): the mailbox an admin's gift waits in. One timeout for
 * the list, accept and decline — each is one api-time hop with no third party
 * behind it, so the Post's 6s is enough to tell "needs a connection" from a
 * slow answer.
 */
export const GIFTS = {
    requestTimeoutMs: 6_000,
} as const;

/**
 * The friends list (doc 19 §4): one timeout for the two list reads and the
 * four answers (send, accept, decline, remove). Each is one api-time hop, so
 * the Post's 6s, like a gift. One that runs out reads as offline.
 */
export const FRIENDS = {
    requestTimeoutMs: 6_000,
    /**
     * The menu's pending-request badge (Escape menu → Friends, owner
     * 2026-12-02). While a signed-in player stands in a town scene the two
     * lists are re-read every `badgePollMs`, and again when the menu opens or
     * the tab comes back into view, but never twice inside `badgeMinGapMs`:
     * one GET pair every five minutes at most from the poll, and a menu
     * opened and shut ten times in a minute asks twice, not ten times.
     * A 429 still waits out its own Retry-After (`FriendsService.refresh`).
     */
    badgePollMs: 5 * 60_000,
    badgeMinGapMs: 30_000,
    /**
     * A friend's home picked from the menu outside the camp walks home
     * first, and the camp begins the visit once it is standing. A visit
     * still owed after this long (the walk home failed, or went elsewhere)
     * is dropped rather than sprung on a later, unrelated arrival.
     */
    menuVisitTtlMs: 30_000,
} as const;

/**
 * Minecraft account link (Options → Minecraft): how this client paces the
 * `/minecraft/account-link` routes. The code's five-minute life, the
 * one-time disclosure and the rate buckets are api-time's; only the client's
 * own patience lives here.
 */
export const MINECRAFT_LINK = {
    /**
     * Re-read while the code waits to be typed in Minecraft. Never below 3s
     * (the brief's floor and client-time's), and only while the page is
     * visible: the read bucket is 60 a minute per account.
     */
    pollIntervalMs: 3_000,
    /** Cooldown when a 429 or 503 arrives with no usable Retry-After. */
    retryFallbackMs: 60_000,
    /** Give up on a link request this fast: one api-time hop, like a gift. */
    requestTimeoutMs: 6_000,
} as const;

/**
 * Guild Register client pacing (doc 28 §5; prod 429 loop, 2026-09-22).
 *
 * The register's WRITE bucket is 30 per hour per account (`REGISTRY_WRITE`,
 * api-time). The drain used to POST every pending mint and release on every
 * hub entry and dequeue none of the failures, so one full queue spent the
 * hour's budget, earned a 429, kept the queue intact, and re-fired the
 * identical burst the next time the player walked into the square — a loop
 * that could not end on its own. The numbers below are what stop it, and
 * they are ALL client-side pacing: the bucket itself is the server's, and a
 * second copy of its size here would be a promise this client cannot keep.
 */
export const REGISTRY = {
    /**
     * HTTP writes one drain may spend on mints and redemptions (releases have
     * `drainReleaseBudget`). Deliberately far below the hourly
     * bucket: hub entries are minutes apart, so a long queue still empties
     * over a session, and a player who does nothing but re-enter the square
     * cannot exhaust the hour in a minute. Non-HTTP work (retiring a legacy
     * mint, skipping one whose context was never stored) costs nothing.
     */
    drainWriteBudget: 6,
    /**
     * Releases one pass may send, apart from `drainWriteBudget`: api-time
     * takes 300 an hour (doc 93 §3.2), so five full passes fit in one. A
     * batch may be a whole roster set free at once; what a pass leaves
     * waits for the next one.
     */
    drainReleaseBudget: 60,
    /**
     * Releases in a row that may be answered with an error worth retrying (a
     * 5xx, an unreadable answer) before the pass takes it for an outage. One
     * row the register keeps failing on is passed over instead.
     */
    releaseMissLimit: 3,
    /**
     * Gap between writes inside one drain. The hourly bucket does not care
     * about spacing; the EDGE does — an instant burst of six is what a
     * per-second proxy limit sees as an attack.
     */
    drainSpacingMs: 200,
    /** Write cooldown when a 429 arrives with no usable Retry-After. */
    writeBackoffMs: 60_000,
    /** Ceiling on the doubling, so a bad hour never parks writes for a day. */
    writeMaxBackoffMs: 900_000,
    /**
     * How long before asking for an attestation again once one did not
     * arrive. Hub entry asks on every visit, and whenever answers fail
     * verification (a build with no register key, or a dev build against a
     * local api-time's ephemeral key, fails every one) nothing is cached, so
     * without a cooldown the request fires on every single walk into the
     * square.
     */
    attestationRetryMs: 900_000,
    /**
     * Give up on one register request (a mint, a release, a run or slot ask,
     * a redemption, the attestation POST) this fast. Before the generated
     * client none was bounded but by the browser. A request that runs out
     * reads as no answer: a queued write stays queued, and every one of these
     * routes is idempotent, so a write that landed after all is answered with
     * the same row on the replay. A slot ask still gives up at its own, much
     * shorter recruit deadline (`BALANCE.acquisitionSlotWaitMs`).
     */
    requestTimeoutMs: 8_000,
} as const;

/**
 * Wiki client behaviour: how long the wiki's patch notes and their votes wait
 * on api-time, and how far a release list walks. The page size and the
 * refusal codes live in `PATCH_NOTE_LIMITS` / `WIKI_VOTE_ERRORS` in
 * @singularity/pmd-contracts, because the server enforces those. (This was
 * `WIKI_COMMENTS` until the wiki's comment section was retired for the
 * Discord #feedback forum, owner 2026-12-09.)
 */
export const WIKI_REQUESTS = {
    /**
     * Give up on a wiki request this fast. Longer than the Post's 6s: the
     * wiki is a page a player is reading rather than a dungeon they are
     * standing in, so a slow answer costs them nothing but a moment.
     */
    requestTimeoutMs: 8_000,

    /**
     * Pages of patch notes a walk of every release reads (the static
     * `/wiki/patch-notes/` page's build-time walk), at the contract's
     * `PATCH_NOTE_LIMITS.pageMax` (20) a page. Five pages is a hundred
     * releases, two years of the release train at its busiest, and the bound
     * exists so a server that keeps answering `hasMore` cannot keep the walk
     * fetching.
     */
    releaseListMaxPages: 5,
} as const;

/**
 * Daily cycle client behaviour (doc 20 §8 / doc 21 §4).
 *
 * The CONTENT is deliberately not here: the visitor pool, the prize pot and
 * the win chance live in `daily-gen.ts` in @singularity/pmd-contracts,
 * because api-time rolls against those and a second copy on this side would
 * advertise a prize the server does not pay. What is left is how long this
 * client waits, which the server has no opinion about.
 */
export const DAILY = {
    /**
     * Give up on `GET /pmd/daily` this fast. Short: the answer is only ever
     * a correction to a computation this device has already done, so waiting
     * longer buys nothing but a later visitor.
     */
    dayRequestTimeoutMs: 4_000,
    /**
     * `ServerClock`: the least time between two re-syncs that a tab coming
     * back (`visibilitychange` to visible, window focus) may trigger. A
     * player alt-tabbing through a session asks once per window, not once
     * per tab-in. api-time's `clock-read` throttle on `GET /pmd/daily` is
     * 120 a minute per caller, so this is nowhere near it — the floor is
     * there for the server's sake, not the throttle's.
     */
    clockResyncMinIntervalMs: 5 * 60_000,
    /**
     * `ServerClock`: the periodic re-sync of a visible tab. Bounds how far a
     * `performance.now()` anchor can drift (or lose a device sleep it did not
     * count) before the server corrects it.
     */
    clockResyncIntervalMs: 30 * 60_000,
    /**
     * How far this device's own clock may be from the server's before the
     * game says so (`deviceClockSkew`, the clock notice in the save conflict
     * dialog; doc 52 §8). Two minutes: well above what a sync's round trip
     * can mis-measure, and a gap a player can see between the dialog's Last
     * played times and the clock on their own screen.
     */
    deviceClockSkewNoticeMs: 2 * 60_000,
} as const;

/**
 * Bulletin board client behaviour (doc 05 §2).
 *
 * What a notice PAYS is deliberately not here: the money/RP curve, the item
 * chance and the difficulty→price-band table live in `board-rewards.ts` in
 * @singularity/pmd-contracts, because api-time re-runs `generateDailyBoard`
 * to validate a claim's RP. A second copy of that curve on this side would
 * advertise a payout the server does not honour — the same split
 * `MARKET_CONFIG` and `daily-gen`'s prize pot already make. What is left
 * below is how this client presents the board, which the server has no
 * opinion about.
 */
export const BOARD = {
    /** Accepted missions a team may carry at once (doc 05 §2). */
    maxAcceptedMissions: 8,
    /**
     * Of those, how many may be player rescues: SOS calls taken off the
     * Rescue Post or typed in as a code (ids under `player-rescue-`). Every
     * one rides the same run, so this is also the most a team can rescue
     * in one run (owner, Discord "Bot Rescues" 2026-12-10, decided
     * 2026-12-19: was the job cap's 8). The job cap still counts them. A
     * finished one waiting to be confirmed counts in neither (`holdsJobPlace`).
     */
    maxAcceptedRescues: 4,
    /**
     * The share of daily RESCUE notices whose "???" is the rescued Pokémon,
     * who asks to join the team once the turn-in is over (`board-recruit.ts`;
     * owner 2026-12-19: "on a rare occasion ... there is a chance to recruit
     * the pokemon"; asking first decided 2026-12-21).
     * About two of a day's notices are rescues, so this is one every five
     * days or so. A notice whose "???" is an Egg never carries it.
     */
    rescueRecruitChance: 0.1,
    /**
     * How long a turn-in waits for `POST /pmd/board/complete` before it pays
     * locally as an offline claim. The turn-in waits at all because a job
     * the server refuses as out of its window must not pay here either.
     */
    completeTimeoutMs: 8_000,
    /**
     * How long a pressed Claim waits for the save push that a rescue in a
     * just-opened dungeon needs first (`claimRescue`). Past this the board
     * says the claim did not go through; the push goes on behind it, so the
     * next press usually finds the server up to date.
     */
    claimPushWaitMs: 20_000,
} as const;

/**
 * Cloud save sync (doc 09 §2): how long this client waits on `/pmd/save`
 * and on the unlock ledger's flush. Every one of these bounds the WHOLE
 * call, the session renewal and its one retry included (`pmdCall`).
 *
 * They are generous on purpose. A save body runs up to
 * `SAVE_LIMITS.maxBodyBytes` (4 MiB) both ways, and the cost of a bound
 * that is too short is a save that never syncs on a slow link, while the
 * cost of one that is too long is only a checkpoint that waits. A pull that
 * runs out pushes nothing, the same as any other pull with no answer.
 */
export const SAVE_SYNC = {
    /** `GET /pmd/save`: the reconcile's pull, and a conflict's fresh copy. */
    pullTimeoutMs: 30_000,
    /** `PUT /pmd/save`: a checkpoint, a fork or a reconcile's push. */
    pushTimeoutMs: 60_000,
    /** `POST /pmd/unlocks`: one batch of the audit ledger. Nothing awaits it. */
    unlocksTimeoutMs: 20_000,
    /**
     * `POST /pmd/save/reset`: Settings → Reset this save for a signed-in
     * player, who waits on it with the button pressed. Past this nothing is
     * erased on the device, and the player is told the server did not answer.
     */
    resetTimeoutMs: 20_000,
    /**
     * `POST /pmd/save/export` (parent #5690): Settings → Download save for a
     * signed-in player, who waits on it with the button pressed. Past this
     * the file is written from the device's own copy, unsigned, as it is
     * offline (`SyncService.exportSignedSave`).
     */
    exportTimeoutMs: 20_000,
    /**
     * `GET /pmd/save` for the other slot's roster: Settings → Load save file,
     * before it asks (`SyncService.storedRosterIds`). Past this the check
     * reads that slot on this device instead.
     */
    otherSlotTimeoutMs: 8_000,
    /**
     * How long the title's Play waits for a signed-in session's cloud save
     * (`SyncService.readyForPlay`) before it says the server has not answered.
     * A device with a game of its own then plays it; a device with a new
     * save is offered Play offline or Try again. The pull goes on behind it,
     * and a restore that lands later reloads into the restored save.
     */
    playWaitMs: 8_000,
    /**
     * Rest and leave's upload (`SyncService.pushSuspendedRun`, owner
     * 2026-12-09): after a push that did not land, it is tried again after
     * each of these waits in turn, then left to the ordinary checkpoint
     * timer and the next boot's reconcile. Three more PUTs at most, and only
     * for a Rest whose first one failed.
     */
    restRetryMs: [15_000, 60_000, 300_000],
    /**
     * The background checkpoint (`SyncService.markDirty`, doc 09 §2): writes
     * coalesce into at most one PUT per this window, counted from the last
     * PUT that landed. A change after a quiet window goes up at once. A
     * checkpoint that got no answer (offline, a timeout, a 5xx) is tried once
     * more per window until one lands, rather than dropped (Discord, owner
     * 2026-12-09: "a cloud sync overrode progress that never got sent").
     */
    checkpointWindowMs: 5 * 60_000,
    /**
     * A change to what the player owns, at a shop counter or in storage, or
     * a dungeon that opened (`markDirty({ soon: true })`), goes up this long after the LAST such
     * change rather than at the end of the window. A run's exit push starts a
     * window, and the shop visit after a run is where the window used to
     * hold the sale back for up to five minutes. A checkpoint whose save
     * differs from the last one stored only in play time waits for the
     * window as before.
     */
    progressCheckpointMs: 30_000,
    /** …and never sooner than this after the last PUT that landed. */
    progressCheckpointGapMs: 60_000,
    /**
     * The page going to the background (`visibilitychange` to hidden: a phone
     * switching apps, a closed or minimized tab) sends progress the server
     * does not have yet, at once, unless a PUT landed this recently. Never
     * during floor play (`RUN_IN_PLAY`).
     */
    hideFlushGapMs: 15_000,
    /**
     * How long the server's last answer about the save (a pull, a PUT that
     * landed) is trusted to still describe what it holds. A push later than
     * this pulls first, so a page left open while another device played asks
     * instead of overwriting (user 2321, 2026-12-21). api-time allows 120
     * pulls an hour; this is at most 60.
     */
    agreementMs: 60_000,
} as const;

/** Ranges that count as melee — exempt from the ranged penalty (doc 01 §integration 1). */
const MELEE_RANGES: ReadonlySet<PMDMoveRange> = new Set<PMDMoveRange>([
    'front-1',
    'around-1',
    'self',
]);

export function isMeleeRange(range: PMDMoveRange): boolean {
    return MELEE_RANGES.has(range);
}

export interface EnemyDamageTuningContext {
    /** Resolved PMD range of the attacking move. */
    range: PMDMoveRange;
    /** True when the attacker is a boss (uses bossDamageScalar instead). */
    isBoss?: boolean;
    /** A boss body's own factor on top (`DungeonEntity.bossDamageScale`), 1 when absent. */
    bossDamageScale?: number;
    /** True when the attacker is a weekly raid boss (its own, harder scalar). */
    isRaidBoss?: boolean;
    /** Attacker's current HP fraction — drives the raid enrage phase. */
    attackerHpFraction?: number;
    /** Attacker's level: picks the regular enemy's `enemyDamageScalarByLevel` row (absent: the first). */
    attackerLevel?: number;
}

/** A regular (not boss) enemy's damage scalar at this level (`enemyDamageScalarByLevel`). */
export function enemyDamageScalarFor(level: number): number {
    const rows = BALANCE.enemyDamageScalarByLevel;
    return (rows.find(row => level <= row.maxLevel) ?? rows[rows.length - 1]!).scalar;
}

/**
 * Scale a raw calc damage roll for an enemy → player/ally hit.
 * ROUND (not floor) the scaled value so the enemy, boss and raid scalars
 * are delivered on average instead of always shaved down — flooring
 * collapsed every low roll of an over-leveled matchup to a flat 1. Never
 * below enemyMinDamage.
 */
export function applyEnemyDamageTuning(raw: number, ctx: EnemyDamageTuningContext): number {
    if (raw <= 0) return raw;
    const boss = ctx.isBoss || ctx.isRaidBoss;
    let damage =
        raw *
        (ctx.isRaidBoss
            ? BALANCE.raidBossDamageScalar
            : ctx.isBoss
              ? BALANCE.bossDamageScalar * (ctx.bossDamageScale ?? 1)
              : enemyDamageScalarFor(ctx.attackerLevel ?? 1));
    if (!boss && !isMeleeRange(ctx.range)) {
        damage *= BALANCE.enemyRangedPenalty;
    }
    // Raid enrage: a wounded raid boss hits harder, so a 20-floor run ends
    // on a real threat instead of a safe grind down the last HP bar.
    if (
        ctx.isRaidBoss &&
        (ctx.attackerHpFraction ?? 1) < BALANCE.raidBossEnrageAtHpFraction
    ) {
        damage *= BALANCE.raidBossEnrageDamage;
    }
    return Math.max(BALANCE.enemyMinDamage, Math.round(damage));
}

/** Generator item_density for a dungeon level (see floorItemDensityByDL). */
export function getFloorItemDensity(dungeonLevel: number): number {
    for (const entry of BALANCE.floorItemDensityByDL) {
        if (dungeonLevel <= entry.maxDL) return entry.density;
    }
    return BALANCE.floorItemDensityByDL[BALANCE.floorItemDensityByDL.length - 1].density;
}

/** The `floorHazardsByDL` row a dungeon level falls in (the last row past its end). */
function floorHazardsFor(dungeonLevel: number): (typeof BALANCE.floorHazardsByDL)[number] {
    const rows = BALANCE.floorHazardsByDL;
    return rows.find(row => dungeonLevel <= row.maxDL) ?? rows[rows.length - 1];
}

/** Generator trap_density for a dungeon level (see floorHazardsByDL). */
export function getFloorTrapDensity(dungeonLevel: number): number {
    return floorHazardsFor(dungeonLevel).trapDensity;
}

/** Generator monster_house_chance (percent) for a dungeon level (see floorHazardsByDL). */
export function getMonsterHouseChance(dungeonLevel: number): number {
    return floorHazardsFor(dungeonLevel).monsterHouseChance;
}

/** Generator monster_house_trap_max: the traps a Monster House may lay at a dungeon level (see floorHazardsByDL). */
export function getMonsterHouseTrapMax(dungeonLevel: number): number {
    return floorHazardsFor(dungeonLevel).houseTrapMax;
}

/** Generator secondary_terrain_density for a DL (see secondaryTerrainDensityByDL). */
export function getSecondaryTerrainDensity(dungeonLevel: number): number {
    for (const entry of BALANCE.secondaryTerrainDensityByDL) {
        if (dungeonLevel <= entry.maxDL) return entry.density;
    }
    return BALANCE.secondaryTerrainDensityByDL[BALANCE.secondaryTerrainDensityByDL.length - 1]
        .density;
}

/** Weighted river-attempt counts for a DL; selected with one dungeon RNG draw. */
export function getSecondaryTerrainRiverAttempts(dungeonLevel: number): readonly number[] {
    for (const entry of BALANCE.secondaryTerrainDensityByDL) {
        if (dungeonLevel <= entry.maxDL) return entry.riverAttempts;
    }
    return BALANCE.secondaryTerrainDensityByDL[BALANCE.secondaryTerrainDensityByDL.length - 1]
        .riverAttempts;
}

/** Base-power cap for enemy AI move selection at a given dungeon level. */
export function getEnemyBpCap(dungeonLevel: number): number {
    for (const entry of BALANCE.enemyMoveBpCapByDL) {
        if (dungeonLevel <= entry.maxDL) return entry.bpCap;
    }
    return Infinity;
}

/** Whether an enemy may select a move of this base power at this dungeon level. */
export function isMoveBpAllowedForEnemy(
    basePower: number,
    dungeonLevel: number,
    isBoss = false,
): boolean {
    const cap = isBoss
        ? Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(dungeonLevel))
        : getEnemyBpCap(dungeonLevel);
    return basePower <= cap;
}
