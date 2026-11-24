/**
 * The furniture material audit (#4820, part 1): the numbers its neutral
 * stage shoots with, and the rules its sampled colors are sorted by. Free
 * of three.js, as every config is. The audit is evidence for a palette
 * decision, not a game system, so it lives with dev tools; the sheets it
 * makes are `docs/art/furniture-material-audit-2026-11/`.
 */

/** A material class an albedo cluster is sorted into (`classifyMaterial`). */
export type MaterialClass = 'wood' | 'fabric' | 'metal' | 'stone' | 'other';

export const MATERIAL_CLASSES: readonly MaterialClass[] = ['wood', 'fabric', 'metal', 'stone', 'other'];

/** One camera the neutral stage shoots from. */
export interface MaterialAuditAngle {
    /** Degrees round the model from its front (+Z), toward its right (+X). */
    readonly azimuthDeg: number;
    /** Degrees above the horizon. */
    readonly elevationDeg: number;
}

/** A closed range, low to high. */
type Range = readonly [number, number];

/** The class rules' numbers (`MATERIAL_AUDIT.classes` documents each). */
export interface MaterialClassRules {
    readonly blackMaxL: number;
    readonly gold: { readonly hue: Range; readonly minC: number; readonly minL: number };
    readonly wood: { readonly hue: Range; readonly c: Range; readonly l: Range };
    readonly neutralMaxC: number;
    readonly linenMinL: number;
    readonly coolHue: Range;
    readonly coolMinC: number;
    readonly paintMinC: number;
}

export const MATERIAL_AUDIT = {
    /** The tier every model is shot at: the one a desktop player's Medium and High presets load. */
    tier: 'desktop',
    /** The two fixed angles: a 3/4 view from the front right and above, and straight on. */
    angles: {
        threeQuarter: { azimuthDeg: 45, elevationDeg: 28 },
        front: { azimuthDeg: 0, elevationDeg: 8 },
    } satisfies Readonly<Record<string, MaterialAuditAngle>>,
    /** Each shot's square size, device px (the sheets draw it at half that). */
    shotPx: 384,
    /** The camera's vertical field of view, degrees: narrow, so a piece is barely in perspective. */
    fovDeg: 24,
    /** The sphere round the model fills the view this many times over. */
    fitMargin: 1.08,
    /**
     * The neutral stage's look: a mid grey backdrop with no grid, a white
     * hemisphere with a slightly darker ground (so a top still reads from a
     * side), and one soft white key from the camera's front left. No tone
     * mapping, so a lit shot's colors are not pulled toward ACES's curve.
     */
    look: {
        background: 0x8c8c8c,
        hemiSky: 0xffffff,
        hemiGround: 0xbdbdbd,
        hemiIntensity: 1.9,
        key: 0xffffff,
        keyIntensity: 1.1,
        /** The key's direction from the model, world axes: front, left of the camera and up. */
        keyFrom: { x: -0.5, y: 1, z: 1 },
    },
    /**
     * Sampling: every pixel the albedo pass draws the same over a black and
     * a white backdrop (an edge, a cut-out's fringe or glass, blended with
     * the backdrop, differs and is left out), both angles together, at most
     * `maxSamples` of them on an even stride, clustered into `k` colors in
     * CIELAB. Clusters nearer than `mergeDeltaE` (CIE76) are one material,
     * and a cluster under `minShare` of the model is a detail, dropped from
     * the row (its share is not handed to the others).
     */
    sampling: {
        maxSamples: 24_000,
        k: 6,
        iterations: 16,
        seed: 4820,
        mergeDeltaE: 9,
        minShare: 0.02,
    },
    /**
     * The class rules, applied in this order to a cluster's CIE L*C*h°
     * (L 0 to 100, chroma C*, hue h° in degrees from +a*). They read the
     * albedo, not the lit render, so a dark corner is not taken for iron.
     *
     * 1. `other` when L* is below `blackMaxL`: black paint, ink, a hole.
     * 2. `metal` when the hue is brass or gold (`gold.hue`), it is that
     *    saturated (`gold.minC`) and that light (`gold.minL`): a lamp's
     *    brass, a trophy's gold.
     * 3. `wood` when the hue is a brown's (`wood.hue`), chroma and
     *    lightness inside `wood.c` and `wood.l`: from a dark walnut to a
     *    pale pine, and the saturated orange the first Tripo pieces were
     *    painted (a C* up to 75: the first capture put `table`'s #b1460f
     *    under fabric at 55). The hue starts at 32°, so the deep reds of
     *    upholstery (`sofa_cozy`'s #7b2023, 29°) stay fabric; a bright
     *    orange-red cloth still reads as wood, which its override fixes.
     * 4. Near neutral (C* under `neutralMaxC`):
     *    - `fabric` when it is light (L* at least `linenMinL`): linen,
     *      white bedding, a pillow;
     *    - `metal` when the hue leans cool (`coolHue`) by at least
     *      `coolMinC`: iron, steel, pewter;
     *    - `stone` otherwise: warm or truly neutral grey.
     * 5. `other` when chroma is above `paintMinC`: saturated paint,
     *    plastic, glass and glow, which are not the materials the palette
     *    sets.
     * 6. `fabric` for the rest: dyed cloth, upholstery, cushions.
     *
     * These are a first pass; a row's `override` is where a reader corrects
     * one (a green leaf this calls fabric, a white marble it calls linen).
     */
    classes: {
        blackMaxL: 10,
        gold: { hue: [70, 100], minC: 40, minL: 62 },
        wood: { hue: [32, 90], c: [10, 75], l: [12, 70] },
        neutralMaxC: 10,
        linenMinL: 82,
        coolHue: [180, 300],
        coolMinC: 2,
        paintMinC: 65,
    } satisfies MaterialClassRules,
} as const;
