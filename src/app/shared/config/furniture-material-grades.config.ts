/**
 * The run-time recolor of some older models (#4820): the ones the game still
 * stands, in a camp, at the lake and in the neighbors' yards. The CDN tiers
 * ship KTX2 textures, so no file changes: `PmdModelLibrary` grades a row's
 * materials as it loads them (`shared/lib/three/material-grade.ts`), in
 * every view that stands the model.
 *
 * Every color here is a cluster of that model's row in the material audit
 * (`docs/art/furniture-material-audit-2026-11/audit.json`, the albedo pass:
 * unlit, no tone mapping), by its hex and its share of the model, and every
 * target an entry of `GRADE_TARGETS`. `furniture-material-grades.config.spec.ts`
 * holds both, and that every id is a shipped `MODEL_REGISTRY` row.
 *
 * How each row was read off the proposal and the audit:
 * - `source` is the cluster the fate table names, and `target` the entry it
 *   names ("#b1460f (100%) is ΔE 26 from Orchard Oak").
 * - `shades` are the same part's other off-palette clusters: the row's
 *   clusters of the source's audit class, within ΔE 16 (CIE76) of it, and
 *   more than ΔE 10 (the proposal's keep distance) from every entry the
 *   family allows for that kind of part. The source and its shades move by
 *   one shift, the one that puts their share-weighted mean on the target,
 *   so the part lands on the entry and keeps the contrast between its tones.
 * - `keep` is every other cluster of the row: a texel nearer one of those
 *   than any remapped color stays as it is (the clusters were found by
 *   nearest-centre assignment, and the grade divides texels the same way).
 * - `toleranceDeltaE` bounds the remap from outside: a texel farther than
 *   that from the source and every shade is never moved, whatever the
 *   competition says. It was measured on the audit's 3/4 albedo render
 *   (grades off): of the texels nearest to the source or a shade, the
 *   larger of their 95th percentile distance and 4/3 of their 90th, so nine
 *   in ten sit inside the weight's full core (`falloffStart`), rounded and
 *   clamped to 12 to 30.
 *
 * Pure data, free of three.js.
 */

/** The colors a part is moved onto, in CIELAB (D65) to one decimal. */
export const GRADE_TARGETS = {
    /** Honey Pine, `#d49d66`. */
    honeyPine: { L: 68.8, a: 14.1, b: 36.6 },
    /** Lantern Brass, `#ebb061`. */
    lanternBrass: { L: 75.8, a: 13.1, b: 48.2 },
    /** Orchard Oak, `#a56240`. */
    orchardOak: { L: 48.4, a: 23.8, b: 30.7 },
    /** River Stone, `#857d77`. */
    riverStone: { L: 52.9, a: 1.9, b: 4.4 },
    /** Terracotta, `#ba6137`. */
    terracotta: { L: 51, a: 32.5, b: 39.4 },
    /** Village Linen, `#f4e3d0`. */
    villageLinen: { L: 91.1, a: 2.7, b: 11.4 },
} as const;

/** One audited cluster: its hex (`#rrggbb`, as `audit.json` has it) and its share of the model. */
export interface FurnitureAuditColor {
    readonly hex: string;
    readonly share: number;
}

/** One color move: the named cluster and its shades, as one part, onto one palette entry. */
export interface FurnitureColorRemap {
    readonly source: FurnitureAuditColor;
    readonly shades: readonly FurnitureAuditColor[];
    /** CIE76 ΔE from the nearest of `source` and `shades`, past which a texel is never moved. */
    readonly toleranceDeltaE: number;
    readonly target: keyof typeof GRADE_TARGETS;
}

/** A model's grade: what moves, and what it has to leave. */
export interface FurnitureMaterialGrade {
    readonly remaps: readonly FurnitureColorRemap[];
    readonly keep: readonly FurnitureAuditColor[];
}

/**
 * How a grade moves a texel (`material-grade.ts` reads these; the shader
 * bakes them in).
 * - `sharpness`: a texel's weight toward a remap is `rival^p / (near^p +
 *   rival^p)` of its distances to the nearest remapped color and the nearest
 *   other one, so a texel halfway between two clusters moves halfway and one
 *   clearly in the source's moves all the way.
 * - `falloffStart`: the share of `toleranceDeltaE` from which the outer
 *   bound eases the weight to nothing.
 * - `minChroma`: a source with less chroma (C*) than this has no hue worth
 *   turning (a gray stone), so its a*b* are moved by translation; above it
 *   they are turned by the hue difference and scaled by the chroma ratio,
 *   at most `maxChromaScale`, so a shade never crosses to the opposite hue.
 */
export const MATERIAL_GRADE_SHAPE = {
    sharpness: 4,
    falloffStart: 0.75,
    minChroma: 8,
    maxChromaScale: 3,
} as const;

/**
 * Each model's grade, keyed by its `MODEL_REGISTRY` id (the furniture id),
 * in the audit's family order. The proposal's keep, re-texture and replace
 * rows have none.
 */
export const FURNITURE_MATERIAL_GRADES: Readonly<Record<string, FurnitureMaterialGrade>> = {
    bed: {
        remaps: [{
            source: { hex: '#aa571f', share: 0.419 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#d6181b', share: 0.383 }, { hex: '#f6d6c7', share: 0.157 }, { hex: '#ebb376', share: 0.04 }],
    },
    table: {
        remaps: [{
            source: { hex: '#b1460f', share: 1 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [],
    },
    chair_wood: {
        remaps: [{
            source: { hex: '#cd4c1c', share: 0.997 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [],
    },
    bookshelf: {
        remaps: [{
            source: { hex: '#a05124', share: 0.804 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#e28d2a', share: 0.057 }, { hex: '#507fad', share: 0.055 }, { hex: '#b4292b', share: 0.038 }, { hex: '#8c4b6f', share: 0.026 }, { hex: '#4c7a55', share: 0.02 }],
    },
    lamp: {
        remaps: [{
            source: { hex: '#fedf93', share: 0.239 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'villageLinen',
        }],
        keep: [{ hex: '#fac889', share: 0.394 }, { hex: '#b75012', share: 0.311 }, { hex: '#d18e58', share: 0.033 }, { hex: '#efad54', share: 0.023 }],
    },
    crate: {
        remaps: [{
            source: { hex: '#743721', share: 0.348 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#c77844', share: 0.26 }, { hex: '#904b2c', share: 0.195 }, { hex: '#481e1a', share: 0.144 }, { hex: '#ea975d', share: 0.054 }],
    },
    barrel: {
        remaps: [{
            source: { hex: '#b14f25', share: 0.583 },
            shades: [{ hex: '#943e1d', share: 0.161 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#4c3d37', share: 0.157 }, { hex: '#685751', share: 0.053 }, { hex: '#6f2f1a', share: 0.046 }],
    },
    teaset: {
        remaps: [{
            source: { hex: '#b29684', share: 0.199 },
            shades: [{ hex: '#9c735c', share: 0.132 }],
            toleranceDeltaE: 13,
            target: 'villageLinen',
        }],
        keep: [{ hex: '#673722', share: 0.242 }, { hex: '#904f2c', share: 0.152 }, { hex: '#e5ceb7', share: 0.14 }, { hex: '#c97544', share: 0.135 }],
    },
    candle: {
        remaps: [{
            source: { hex: '#9f6632', share: 0.358 },
            shades: [],
            toleranceDeltaE: 20,
            target: 'lanternBrass',
        }],
        keep: [{ hex: '#c8a175', share: 0.264 }, { hex: '#ecd2ab', share: 0.177 }, { hex: '#61391c', share: 0.109 }, { hex: '#fc5b20', share: 0.055 }, { hex: '#ffed75', share: 0.038 }],
    },
    sign: {
        remaps: [{
            source: { hex: '#e38c2d', share: 0.265 },
            shades: [{ hex: '#c97426', share: 0.124 }],
            toleranceDeltaE: 12,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#f5a735', share: 0.498 }, { hex: '#fdc84e', share: 0.091 }, { hex: '#9a4e15', share: 0.023 }],
    },
    pot: {
        remaps: [{
            source: { hex: '#674f26', share: 0.196 },
            shades: [],
            toleranceDeltaE: 19,
            target: 'terracotta',
        }],
        keep: [{ hex: '#c56a27', share: 0.237 }, { hex: '#bd6f40', share: 0.187 }, { hex: '#814022', share: 0.142 }, { hex: '#f5b142', share: 0.123 }, { hex: '#f08f31', share: 0.115 }],
    },
    fence: {
        remaps: [{
            source: { hex: '#612f1b', share: 0.19 },
            shades: [{ hex: '#864424', share: 0.512 }, { hex: '#7a4534', share: 0.17 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#c57443', share: 0.088 }, { hex: '#fbee8d', share: 0.04 }],
    },
    campfire: {
        remaps: [{
            source: { hex: '#cd7255', share: 0.135 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#a180a5', share: 0.816 }, { hex: '#7d4d44', share: 0.044 }],
    },
    bench: {
        remaps: [{
            source: { hex: '#f57d3e', share: 0.199 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#aa4727', share: 0.237 }, { hex: '#c6592c', share: 0.237 }, { hex: '#fd9953', share: 0.155 }, { hex: '#893921', share: 0.107 }, { hex: '#d08970', share: 0.065 }],
    },
    mailbox: {
        remaps: [{
            source: { hex: '#79462f', share: 0.136 },
            shades: [],
            toleranceDeltaE: 21,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#c5ac97', share: 0.342 }, { hex: '#e8d0ba', share: 0.335 }, { hex: '#d7322f', share: 0.134 }, { hex: '#99806d', share: 0.053 }],
    },
    lantern_stone: {
        remaps: [{
            source: { hex: '#a9ada0', share: 0.145 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'riverStone',
        }],
        keep: [{ hex: '#616051', share: 0.349 }, { hex: '#7e7e6e', share: 0.319 }, { hex: '#403d2f', share: 0.155 }, { hex: '#92682e', share: 0.021 }],
    },
    tent: {
        remaps: [{
            source: { hex: '#9c6032', share: 0.146 },
            shades: [],
            toleranceDeltaE: 25,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#d89e67', share: 0.433 }, { hex: '#e96454', share: 0.117 }, { hex: '#3e2517', share: 0.116 }, { hex: '#e0b0a2', share: 0.11 }, { hex: '#82953e', share: 0.078 }],
    },
    crafting_table: {
        remaps: [{
            source: { hex: '#623328', share: 0.124 },
            shades: [{ hex: '#884633', share: 0.514 }],
            toleranceDeltaE: 17,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#e88c67', share: 0.189 }, { hex: '#c06634', share: 0.079 }, { hex: '#978789', share: 0.054 }, { hex: '#eba84b', share: 0.041 }],
    },
    iron_lantern: {
        remaps: [{
            source: { hex: '#794836', share: 0.329 },
            shades: [],
            toleranceDeltaE: 14,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#2f2727', share: 0.302 }, { hex: '#4b3833', share: 0.205 }, { hex: '#77625d', share: 0.078 }, { hex: '#b2693b', share: 0.049 }, { hex: '#fdf6bb', share: 0.036 }],
    },
    sign_crossroads: {
        remaps: [{
            source: { hex: '#fed154', share: 0.161 },
            shades: [{ hex: '#f9b43b', share: 0.252 }],
            toleranceDeltaE: 13,
            target: 'lanternBrass',
        }],
        keep: [{ hex: '#d28830', share: 0.224 }, { hex: '#bc8344', share: 0.15 }, { hex: '#3f5d24', share: 0.131 }, { hex: '#e75134', share: 0.081 }],
    },
};
