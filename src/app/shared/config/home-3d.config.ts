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

/** ~40 degrees either side of straight on: past that, a card's edge shows. */
const FRONT_ARC = 0.7;

export const HOME_3D = {
    cellWorld: 0.5,
    /**
     * One sprite texel, for the residents' billboards: a cell is 16 texels,
     * as it is 16 px in the 2D room.
     */
    worldPerTexel: 0.5 / 16,
    /** The back wall's extrusion behind its face. */
    wallThickness: 0.12,
    /** The side walls: low, so the camera's front arc never looks over a cliff. */
    sideWallHeight: 0.28,
    sideWallThickness: 0.08,
    cameraFovDeg: 40,
    cameraNear: 0.05,
    cameraFar: 60,
    /**
     * The orbit. The arc is the front one because card art is 3/4 art and
     * has no back, and the polar band keeps the camera between "nearly top
     * down" (the 2D view's own angle) and "eye level with the shelves".
     * `startDistance` is a floor: the view pulls back to fit the room
     * (`fitPerWorldUnit` times its larger side), within min/max. Typed
     * against `OrbitConfig` where the view hands it to the camera; this file
     * stays out of `shared/lib/three`, which only the lazy chunks import.
     */
    orbit: {
        startAzimuth: 0,
        minAzimuth: -FRONT_ARC,
        maxAzimuth: FRONT_ARC,
        startPolar: 0.85,
        minPolar: 0.6,
        maxPolar: 1.1,
        startDistance: 5,
        minDistance: 2.5,
        maxDistance: 14,
        dragRadPerPx: 0.005,
        stickRadPerSec: 1.6,
        keyRadPerSec: 1.2,
        stickDeadzone: 0.15,
        zoomPerWheelPx: 0.001,
        zoomPerSec: 6,
        damping: 10,
        // The left stick and the d-pad are the editor's; the triggers zoom
        // only while they are not turning a list's page (the view does it).
        leftStickOrbits: false,
        triggersZoom: false,
        // …and R3 is the recentre BINDING's default, read from the bindings
        // (`Home3dControls`), so a remap moves it.
        r3Recentres: false,
    },
    /**
     * Input (step 3). A press that moves less than `tapSlopPx` CSS px is a
     * tap; more is a drag. One camera button press turns `buttonTurnRad`
     * or zooms by `buttonZoom` world units.
     */
    input: {
        tapSlopPx: 8,
        buttonTurnRad: 0.25,
        buttonZoom: 1,
    },
    /**
     * The cursor (WCAG 2.4.11, 1.4.11): a floor outline 2 CSS px wide in
     * white, inside a 2 px black band, so it holds against a light floor
     * and a dark one alike — and a refused cell crosses it out, so the
     * verdict is never colour alone. `ghostOpacity` is the held piece's card.
     */
    cursor: {
        linePx: 2,
        lift: 0.01,
        ghostOpacity: 0.6,
    },
    fitPerWorldUnit: 1.15,
    /**
     * A room actor whose sprite sheet failed to load is asked for again
     * after this long. Not on the very next frame: offline, a fetch fails
     * in a millisecond, and a retry every frame is a request every frame.
     */
    actorRetryMs: 2000,
    /** The orbit's pivot, above the floor's centre. */
    pivotRise: 0.35,
    /** Floor decals sit just over the floor, rugs over floor pieces. */
    floorLift: { floor: 0.002, rug: 0.004, shadow: 0.006 },
    /** Wall decals sit just proud of the wall face. */
    wallDecalOffset: 0.004,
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
    /** A standing piece's contact shadow. */
    shadowAlpha: 0.25,
    /**
     * The two lights. A room is lit warm from inside (the values the view
     * always had). The YARD is outdoors (owner playtest 2026-10-07): a white
     * sun and sky multiplied by the town lighting's tint for this instant
     * (`lightingAtTime`, the clock the 2D plot reads), the sun fading out
     * with the night. `yardDecalLift` keeps the camp painting and the
     * margin's veil off the grass under them.
     */
    lighting: {
        indoor: { ambient: { colour: 0xfff1d2, intensity: 2.4 }, key: { colour: 0xffe4b0, intensity: 2.2 } },
        outdoor: { ambient: { colour: 0xffffff, intensity: 2.6 }, key: { colour: 0xffffff, intensity: 2 } },
        keyPosition: { x: -3, y: 6, z: 5 },
        /** How often the yard re-reads the clock: the sky moves over minutes. */
        outdoorSampleMs: 1_000,
    },
    yardDecalLift: { ground: 0.0005, veil: 0.001 },
    /** Colours where the art has not arrived (or never will). */
    fallback: { floor: 0xd9b06a, wall: 0x6b5a48, background: 0x0a0c14 },
    maxDevicePixelRatio: 2,
    light: {
        /** Pixel art gains little from density above one on a phone. */
        maxDevicePixelRatio: 1,
        /** The contact shadows are the first thing Auto removes. */
        showShadows: false,
    },
    autoQuality: {
        warmupMs: 1_000,
        sampleMs: 2_000,
        minFps: 30,
    },
    /** The chunk's budget: three, the shared lib and this view. */
    maxGzipBytes: 155 * 1024,
} as const;
