/**
 * The Colosseum's 3D view (prototype, 2026-10-27): presentation only. The
 * sim, the receipt, the presenter's timeline and the HUD never read
 * anything here. The 3D view draws the SAME bout the 2D presenter plays (it
 * mirrors the Phaser scene each frame), so nothing here can change an
 * outcome.
 *
 * Every length is world units, and one world unit is one 24 px arena tile,
 * so the layout's tile maths (`colosseum-layout.ts`) carries straight over.
 */
export const COLOSSEUM_3D = {
    /** The switch: off, no toggle exists anywhere. */
    enabled: true,
    /** One sprite texel in world units: a tile is 24 texels, as it is 24 px in 2D. */
    worldPerTexel: 1 / 24,
    camera: {
        fovDeg: 32,
        /** Degrees below the horizon the camera looks down at the pit. */
        pitchDeg: 54,
        near: 1,
        far: 260,
        /** Extra ground (tiles) kept round the framed rectangle. */
        marginTiles: 0.5,
        /** How high (tiles) a fighter's head and bar reach above its feet, for the framing. */
        headTiles: 2.2,
        /** Seconds the framing takes to settle on a new target (exponential). */
        settleSec: 0.45,
    },
    /** Heights (tiles) of the bowl, ring by ring out from the pit. */
    heights: {
        pitWallTop: 1.15,
        /** The front tier's seat, then each tier this much higher. */
        tierBase: 0.9,
        tierStep: 0.5,
        /** The rim's parapet over the last tier. */
        rimRise: 0.85,
        /** The gate tunnels' lintel over the pit wall. */
        lintel: 1.7,
    },
    /** Torch and brazier light: how many point lights each quality may use. */
    lights: { full: 8, light: 2 },
    /**
     * The sprite scale: screen px per texel is the camera's at the pit's
     * centre, rounded down to one of these steps: the 2D camera's own zoom
     * steps (`BALANCE.colosseumPresenter.zoomSteps`), times the pixel ratio.
     */
    scaleSteps: [1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6] as readonly number[],
    /** The lazy chunk's budget, gzip bytes (three.js, `shared/lib/three` and the feature folder): 105 KB measured 2026-10-27. */
    maxGzipBytes: 120_000,
} as const;

export type Colosseum3dRenderer = '2d' | '3d';

/** localStorage key for the player's choice on this device. */
export const COLOSSEUM_RENDERER_STORAGE_KEY = 'pmd:colosseum-renderer';
