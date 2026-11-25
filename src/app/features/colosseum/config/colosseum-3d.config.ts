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
     * The one light the stone and every card stand in (late afternoon in a
     * bowl): a sky over everything and a low sun from the south-west, so
     * every riser facing the pit is lit and the west faces fall into shade,
     * as the 2D painting shades them. The cards take it through
     * `card-lighting.ts`. Balanced so the pit floor's top lands on its 2D
     * painting (gain 1.00, measured 2026-11-24 with
     * `scripts/probe-colosseum-3d-look.cjs`), a little warm (R/B +13%), a
     * standing card a little under it (0.95) and the sun's shade at 0.82.
     * No tone curve: the J toggle shows the same bout as the 2D painting,
     * so the 3D picture keeps its values (doc 80, `docs/design/80-colosseum-3d-look.md`).
     */
    light: {
        sky: 0xfff8ee,
        ground: 0x5a4232,
        skyIntensity: 2.15,
        sun: 0xffeccf,
        sunIntensity: 1.7,
        /** Towards the sun from the bowl's centre (tiles; only its direction counts). */
        sunFrom: [-18, 40, 30] as readonly [number, number, number],
        /** The sun's shadow map at full quality (the bowl only casts; drawn once a pit). None at light. */
        shadowMapSize: 2048,
    },
    /** The contact blob under a fighter, a host and a prop: its peak opacity, and its width per texel of the frame (tiles, clamped). */
    contact: { fighter: 0.6, prop: 0.45, crowd: 0.38, widthPerTexel: 0.6 / 24, minTiles: 0.6, maxTiles: 1.2 },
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
