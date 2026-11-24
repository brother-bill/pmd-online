import type { FurniturePaletteId } from './furniture-palette.config';

/**
 * The run-time recolor of the furniture models the approved palette
 * proposal marks **remap** (#4820 part 2:
 * `docs/art/furniture-sets-2026-11/README.md`, "Fates for every audited
 * model"). The masters live only on the operator's host and the CDN tiers
 * ship KTX2 textures, so no file changes: `PmdModelLibrary` grades a row's
 * materials as it loads them (`shared/lib/three/material-grade.ts`), in
 * every view that stands the model (the room, the yard, the model viewer).
 *
 * Every color here is a cluster of that model's row in the material audit
 * (`docs/art/furniture-material-audit-2026-11/audit.json`, the albedo pass:
 * unlit, no tone mapping), by its hex and its share of the model, and every
 * target an entry of `FURNITURE_PALETTE`. `furniture-material-grades.config.spec.ts`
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
    readonly target: FurniturePaletteId;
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
    chair_soft: {
        remaps: [{
            source: { hex: '#714430', share: 0.134 },
            shades: [],
            toleranceDeltaE: 13,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#876797', share: 0.358 }, { hex: '#ad8cb6', share: 0.258 }, { hex: '#a17261', share: 0.1 }, { hex: '#e599a0', share: 0.076 }, { hex: '#4d3144', share: 0.075 }],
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
    plant_tall: {
        remaps: [{
            source: { hex: '#774529', share: 0.176 },
            shades: [],
            toleranceDeltaE: 27,
            target: 'terracotta',
        }],
        keep: [{ hex: '#5a7b43', share: 0.232 }, { hex: '#38572c', share: 0.228 }, { hex: '#89a65d', share: 0.212 }, { hex: '#c58e5f', share: 0.081 }, { hex: '#aa3c2e', share: 0.07 }],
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
    stove: {
        remaps: [{
            source: { hex: '#4b464b', share: 0.131 },
            shades: [{ hex: '#6b6467', share: 0.068 }],
            toleranceDeltaE: 12,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#2c2829', share: 0.777 }],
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
    chess_table: {
        remaps: [{
            source: { hex: '#6c3724', share: 0.181 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#915036', share: 0.225 }, { hex: '#c07350', share: 0.208 }, { hex: '#dac9be', share: 0.142 }, { hex: '#382d28', share: 0.127 }, { hex: '#736661', share: 0.117 }],
    },
    card_table: {
        remaps: [{
            source: { hex: '#351911', share: 0.14 },
            shades: [],
            toleranceDeltaE: 20,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#5c2c1e', share: 0.482 }, { hex: '#278a5c', share: 0.191 }, { hex: '#9c4e2e', share: 0.144 }, { hex: '#435842', share: 0.028 }],
    },
    aquarium: {
        remaps: [{
            source: { hex: '#d49266', share: 0.255 },
            shades: [],
            toleranceDeltaE: 18,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#63656d', share: 0.252 }, { hex: '#bfdce8', share: 0.177 }, { hex: '#965639', share: 0.145 }, { hex: '#e1ccac', share: 0.089 }, { hex: '#536e3b', share: 0.081 }],
    },
    bathtub: {
        remaps: [{
            source: { hex: '#a7a4a0', share: 0.259 },
            shades: [{ hex: '#cdcbc8', share: 0.299 }],
            toleranceDeltaE: 12,
            target: 'riverStone',
        }],
        keep: [{ hex: '#f0eeec', share: 0.199 }, { hex: '#92bad6', share: 0.148 }, { hex: '#a88251', share: 0.079 }],
    },
    bed_double: {
        remaps: [{
            source: { hex: '#794031', share: 0.248 },
            shades: [],
            toleranceDeltaE: 20,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#457bbc', share: 0.362 }, { hex: '#2f5c91', share: 0.181 }, { hex: '#e3d9de', share: 0.099 }, { hex: '#adabbe', share: 0.065 }, { hex: '#825f60', share: 0.045 }],
    },
    bookcase_wide: {
        remaps: [{
            source: { hex: '#804e3a', share: 0.334 },
            shades: [],
            toleranceDeltaE: 13,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#4e352b', share: 0.259 }, { hex: '#ae6348', share: 0.202 }, { hex: '#5a8765', share: 0.077 }, { hex: '#536869', share: 0.065 }, { hex: '#e1b587', share: 0.063 }],
    },
    bunk_bed: {
        remaps: [{
            source: { hex: '#8d442e', share: 0.276 },
            shades: [],
            toleranceDeltaE: 16,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#426652', share: 0.227 }, { hex: '#5c2f24', share: 0.165 }, { hex: '#7a4843', share: 0.163 }, { hex: '#466188', share: 0.149 }],
    },
    desk_study: {
        remaps: [{
            source: { hex: '#7d422e', share: 0.188 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#653729', share: 0.316 }, { hex: '#c76c44', share: 0.276 }, { hex: '#44251d', share: 0.153 }, { hex: '#f1dac0', share: 0.039 }, { hex: '#8c7a73', share: 0.028 }],
    },
    dining_table: {
        remaps: [{
            source: { hex: '#69321f', share: 0.268 },
            shades: [{ hex: '#884328', share: 0.288 }],
            toleranceDeltaE: 14,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#c16d42', share: 0.228 }, { hex: '#fde9ca', share: 0.094 }, { hex: '#c9a68c', share: 0.073 }, { hex: '#f4e5da', share: 0.05 }],
    },
    dresser: {
        remaps: [{
            source: { hex: '#793e27', share: 0.158 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#9b5637', share: 0.444 }, { hex: '#d77a59', share: 0.233 }, { hex: '#c4917a', share: 0.1 }, { hex: '#502716', share: 0.066 }],
    },
    fireplace: {
        remaps: [{
            source: { hex: '#763823', share: 0.143 },
            shades: [],
            toleranceDeltaE: 20,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#75625e', share: 0.604 }, { hex: '#9d634d', share: 0.188 }, { hex: '#cc4e1b', share: 0.028 }, { hex: '#f7ab34', share: 0.023 }],
    },
    sofa_cozy: {
        remaps: [{
            source: { hex: '#e16454', share: 0.16 },
            shades: [],
            toleranceDeltaE: 15,
            target: 'berryRed',
        }],
        keep: [{ hex: '#d3392f', share: 0.262 }, { hex: '#7b2023', share: 0.251 }, { hex: '#972627', share: 0.17 }, { hex: '#ae2624', share: 0.139 }],
    },
    bed_canopy: {
        remaps: [{
            source: { hex: '#844137', share: 0.167 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#f284a0', share: 0.275 }, { hex: '#693035', share: 0.228 }, { hex: '#a85163', share: 0.203 }, { hex: '#b98485', share: 0.07 }, { hex: '#e2b7b5', share: 0.057 }],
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
    stump_chair: {
        remaps: [{
            source: { hex: '#563b1b', share: 0.186 },
            shades: [{ hex: '#71511f', share: 0.299 }, { hex: '#3c341f', share: 0.075 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#997a3a', share: 0.215 }, { hex: '#fdfbc7', share: 0.133 }, { hex: '#252418', share: 0.091 }],
    },
    stump_chair_indoors: {
        remaps: [{
            source: { hex: '#3b210c', share: 0.125 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#864713', share: 0.305 }, { hex: '#a75918', share: 0.207 }, { hex: '#64350f', share: 0.18 }, { hex: '#fed360', share: 0.131 }, { hex: '#dcac2e', share: 0.052 }],
    },
    stump_table: {
        remaps: [{
            source: { hex: '#cc5520', share: 0.919 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#e99355', share: 0.081 }],
    },
    logs_small: {
        remaps: [{
            source: { hex: '#7c3d2c', share: 0.308 },
            shades: [{ hex: '#501f13', share: 0.058 }],
            toleranceDeltaE: 13,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#fdc88d', share: 0.35 }, { hex: '#b2623c', share: 0.175 }, { hex: '#e8a56f', share: 0.109 }],
    },
    logs_large: {
        remaps: [{
            source: { hex: '#ec7a3c', share: 0.172 },
            shades: [{ hex: '#c86436', share: 0.283 }],
            toleranceDeltaE: 12,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#a75430', share: 0.25 }, { hex: '#783a21', share: 0.142 }, { hex: '#f2bd68', share: 0.126 }, { hex: '#3e1a0c', share: 0.027 }],
    },
    logs_stacked: {
        remaps: [{
            source: { hex: '#4c2113', share: 0.161 },
            shades: [],
            toleranceDeltaE: 15,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#7e3c1d', share: 0.252 }, { hex: '#a1572b', share: 0.234 }, { hex: '#c87c3c', share: 0.171 }, { hex: '#edae55', share: 0.119 }, { hex: '#bf8558', share: 0.063 }],
    },
    house_normal: {
        remaps: [{
            source: { hex: '#e5753d', share: 0.309 },
            shades: [],
            toleranceDeltaE: 16,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#91522e', share: 0.189 }, { hex: '#d78c6a', share: 0.157 }, { hex: '#ea9e51', share: 0.154 }, { hex: '#2e1a0a', share: 0.102 }, { hex: '#607e4c', share: 0.088 }],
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
    well: {
        remaps: [{
            source: { hex: '#bd573f', share: 0.39 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#865670', share: 0.527 }, { hex: '#613b51', share: 0.052 }, { hex: '#913d35', share: 0.031 }],
    },
    bell: {
        remaps: [{
            source: { hex: '#663224', share: 0.239 },
            shades: [{ hex: '#78411e', share: 0.199 }],
            toleranceDeltaE: 14,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#b57646', share: 0.238 }, { hex: '#9d4f34', share: 0.17 }, { hex: '#b45f32', share: 0.126 }, { hex: '#e3c78a', share: 0.028 }],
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
    campfire_set: {
        remaps: [{
            source: { hex: '#54271d', share: 0.171 },
            shades: [],
            toleranceDeltaE: 25,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#6a4644', share: 0.27 }, { hex: '#b96645', share: 0.258 }, { hex: '#ae857a', share: 0.165 }, { hex: '#f35b1f', share: 0.083 }, { hex: '#febb31', share: 0.053 }],
    },
    hammock: {
        remaps: [{
            source: { hex: '#e3836f', share: 0.133 },
            shades: [],
            toleranceDeltaE: 19,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#814935', share: 0.411 }, { hex: '#dfcbb0', share: 0.235 }, { hex: '#9a958f', share: 0.105 }, { hex: '#c15247', share: 0.067 }, { hex: '#597456', share: 0.049 }],
    },
    hot_spring: {
        remaps: [{
            source: { hex: '#454448', share: 0.299 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#9d9695', share: 0.291 }, { hex: '#716d6f', share: 0.242 }, { hex: '#87d8e3', share: 0.13 }, { hex: '#6bb7c2', share: 0.027 }],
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
    tent_plain: {
        remaps: [{
            source: { hex: '#bf9c8e', share: 0.145 },
            shades: [],
            toleranceDeltaE: 16,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#be8561', share: 0.345 }, { hex: '#efb27e', share: 0.181 }, { hex: '#e9c6a0', share: 0.13 }, { hex: '#9c523b', share: 0.101 }, { hex: '#724333', share: 0.099 }],
    },
    tent_camping: {
        remaps: [{
            source: { hex: '#435c59', share: 0.178 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'riverStone',
        }],
        keep: [{ hex: '#374739', share: 0.497 }, { hex: '#5c6a4f', share: 0.163 }, { hex: '#1c1c18', share: 0.087 }, { hex: '#848f69', share: 0.075 }],
    },
    craft_barrel_of_wood: {
        remaps: [{
            source: { hex: '#5c2e25', share: 0.257 },
            shades: [{ hex: '#7a3b25', share: 0.222 }],
            toleranceDeltaE: 13,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#6e6367', share: 0.174 }, { hex: '#a75937', share: 0.156 }, { hex: '#a6684e', share: 0.117 }, { hex: '#e59d69', share: 0.074 }],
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
    anvil: {
        remaps: [{
            source: { hex: '#573728', share: 0.143 },
            shades: [],
            toleranceDeltaE: 29,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#332e2f', share: 0.507 }, { hex: '#343918', share: 0.122 }, { hex: '#838391', share: 0.085 }, { hex: '#535821', share: 0.078 }, { hex: '#979940', share: 0.064 }],
    },
    spinning_wheel: {
        remaps: [{
            source: { hex: '#3e2e26', share: 0.364 },
            shades: [{ hex: '#594036', share: 0.222 }],
            toleranceDeltaE: 13,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#a46e4a', share: 0.143 }, { hex: '#7e5036', share: 0.131 }, { hex: '#ca895d', share: 0.101 }, { hex: '#dbb896', share: 0.039 }],
    },
    loom: {
        remaps: [{
            source: { hex: '#734134', share: 0.208 },
            shades: [],
            toleranceDeltaE: 21,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#a9654c', share: 0.371 }, { hex: '#5d65a9', share: 0.158 }, { hex: '#9a6fa1', share: 0.102 }, { hex: '#e2e5df', share: 0.088 }, { hex: '#8dbd96', share: 0.073 }],
    },
    sewing_machine: {
        remaps: [{
            source: { hex: '#6d3b2f', share: 0.421 },
            shades: [],
            toleranceDeltaE: 18,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#a57166', share: 0.218 }, { hex: '#3c302e', share: 0.192 }, { hex: '#998e8d', share: 0.107 }, { hex: '#e32327', share: 0.048 }],
    },
    potters_wheel: {
        remaps: [{
            source: { hex: '#2e2111', share: 0.181 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#b77647', share: 0.225 }, { hex: '#d49d66', share: 0.203 }, { hex: '#5b3d23', share: 0.173 }, { hex: '#874c2b', share: 0.133 }, { hex: '#8d683a', share: 0.085 }],
    },
    rustic_stool: {
        remaps: [{
            source: { hex: '#7d442e', share: 0.154 },
            shades: [{ hex: '#5b3226', share: 0.118 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#a05b38', share: 0.326 }, { hex: '#dc8a5e', share: 0.211 }, { hex: '#4d363b', share: 0.098 }, { hex: '#3b221f', share: 0.093 }],
    },
    plank_shelf: {
        remaps: [{
            source: { hex: '#78442c', share: 0.182 },
            shades: [{ hex: '#a26854', share: 0.098 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#a56240', share: 0.518 }, { hex: '#e1aa91', share: 0.101 }, { hex: '#6b4d5d', share: 0.082 }],
    },
    woven_basket: {
        remaps: [{
            source: { hex: '#b97a40', share: 0.224 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#d8995a', share: 0.287 }, { hex: '#ecb379', share: 0.213 }, { hex: '#8e5222', share: 0.154 }, { hex: '#3d3c17', share: 0.067 }, { hex: '#6f6f38', share: 0.056 }],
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
    glass_lamp: {
        remaps: [{
            source: { hex: '#613728', share: 0.141 },
            shades: [{ hex: '#7d4835', share: 0.134 }],
            toleranceDeltaE: 13,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#c9bfc3', share: 0.45 }, { hex: '#eae2e3', share: 0.151 }, { hex: '#9b5a3e', share: 0.093 }, { hex: '#ffd997', share: 0.032 }],
    },
    clay_vase: {
        remaps: [{
            source: { hex: '#903826', share: 0.179 },
            shades: [{ hex: '#b64c30', share: 0.28 }, { hex: '#a85b46', share: 0.088 }],
            toleranceDeltaE: 12,
            target: 'terracotta',
        }],
        keep: [{ hex: '#db6b46', share: 0.266 }, { hex: '#bd7e6c', share: 0.1 }, { hex: '#5a2d21', share: 0.086 }],
    },
    clay_planter: {
        remaps: [{
            source: { hex: '#974d30', share: 0.188 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'terracotta',
        }],
        keep: [{ hex: '#ba6137', share: 0.287 }, { hex: '#81a555', share: 0.161 }, { hex: '#212e13', share: 0.135 }, { hex: '#526a39', share: 0.132 }, { hex: '#e59160', share: 0.097 }],
    },
    patchwork_quilt_bed: {
        remaps: [{
            source: { hex: '#6f3829', share: 0.279 },
            shades: [],
            toleranceDeltaE: 18,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#674545', share: 0.192 }, { hex: '#dab297', share: 0.16 }, { hex: '#629676', share: 0.126 }, { hex: '#5177a4', share: 0.122 }, { hex: '#b74e48', share: 0.121 }],
    },
    block_blank: {
        remaps: [{
            source: { hex: '#4e4b44', share: 0.176 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#a2a093', share: 0.259 }, { hex: '#d7d2be', share: 0.224 }, { hex: '#787871', share: 0.189 }, { hex: '#fdf9e6', share: 0.153 }],
    },
    block_guild: {
        remaps: [{
            source: { hex: '#b4b4b3', share: 0.304 },
            shades: [{ hex: '#949595', share: 0.23 }],
            toleranceDeltaE: 12,
            target: 'riverStone',
        }],
        keep: [{ hex: '#5e6570', share: 0.208 }, { hex: '#e2dccb', share: 0.156 }, { hex: '#d5d6d6', share: 0.102 }],
    },
    block_vault: {
        remaps: [{
            source: { hex: '#b0b0ad', share: 0.168 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'riverStone',
        }],
        keep: [{ hex: '#d5d4d1', share: 0.543 }, { hex: '#5a5a57', share: 0.152 }, { hex: '#92918d', share: 0.081 }, { hex: '#747470', share: 0.056 }],
    },
    mission_board: {
        remaps: [{
            source: { hex: '#ed654c', share: 0.406 },
            shades: [],
            toleranceDeltaE: 15,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#754830', share: 0.217 }, { hex: '#f1d094', share: 0.192 }, { hex: '#c8a06e', share: 0.115 }, { hex: '#f8e6c0', share: 0.043 }, { hex: '#89954d', share: 0.027 }],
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
    punching_bag: {
        remaps: [{
            source: { hex: '#69382f', share: 0.379 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#9b1c29', share: 0.28 }, { hex: '#e43336', share: 0.118 }, { hex: '#bb1f29', share: 0.092 }, { hex: '#aa5a40', share: 0.09 }, { hex: '#c6aca2', share: 0.041 }],
    },
    gummi_table: {
        remaps: [{
            source: { hex: '#713a24', share: 0.285 },
            shades: [],
            toleranceDeltaE: 25,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#8d4d32', share: 0.33 }, { hex: '#c97c59', share: 0.323 }, { hex: '#f4cb98', share: 0.041 }],
    },
    chimecho_bell_stand: {
        remaps: [{
            source: { hex: '#532e26', share: 0.245 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#834832', share: 0.59 }, { hex: '#dee6ee', share: 0.057 }, { hex: '#9298aa', share: 0.054 }, { hex: '#bc242d', share: 0.032 }, { hex: '#ee6b66', share: 0.022 }],
    },
    outlaw_board: {
        remaps: [{
            source: { hex: '#4f3832', share: 0.258 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#665756', share: 0.28 }, { hex: '#7e4b3e', share: 0.157 }, { hex: '#be987f', share: 0.131 }, { hex: '#362623', share: 0.128 }, { hex: '#c8c7c9', share: 0.048 }],
    },
    gummi_jar_shelf: {
        remaps: [{
            source: { hex: '#7c4a34', share: 0.347 },
            shades: [],
            toleranceDeltaE: 27,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#c97d52', share: 0.339 }, { hex: '#cdc6c5', share: 0.147 }, { hex: '#949b4c', share: 0.073 }, { hex: '#ae6d93', share: 0.062 }, { hex: '#c03f2e', share: 0.031 }],
    },
    bath_sink: {
        remaps: [{
            source: { hex: '#492d26', share: 0.166 },
            shades: [],
            toleranceDeltaE: 13,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#cec6ca', share: 0.228 }, { hex: '#864f34', share: 0.191 }, { hex: '#f4f0f2', share: 0.177 }, { hex: '#533e3e', share: 0.153 }, { hex: '#8e949c', share: 0.085 }],
    },
    bath_toilet: {
        remaps: [{
            source: { hex: '#bfb9bc', share: 0.132 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'enamelWhite',
        }],
        keep: [{ hex: '#e2dbdc', share: 0.294 }, { hex: '#fcfbfb', share: 0.247 }, { hex: '#96a2ba', share: 0.221 }, { hex: '#8b8a97', share: 0.105 }],
    },
    beach_sandcastle: {
        remaps: [{
            source: { hex: '#835129', share: 0.136 },
            shades: [],
            toleranceDeltaE: 18,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#d79d66', share: 0.28 }, { hex: '#b38155', share: 0.277 }, { hex: '#f2b87d', share: 0.23 }, { hex: '#2d2b2f', share: 0.044 }, { hex: '#b8553a', share: 0.034 }],
    },
    beach_tiki_torch: {
        remaps: [{
            source: { hex: '#8e5b38', share: 0.294 },
            shades: [{ hex: '#b77b52', share: 0.248 }],
            toleranceDeltaE: 12,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#eca26e', share: 0.191 }, { hex: '#56392c', share: 0.105 }, { hex: '#fe4e30', share: 0.105 }, { hex: '#ffdc55', share: 0.057 }],
    },
    cafe_coffee_machine: {
        remaps: [{
            source: { hex: '#543c36', share: 0.154 },
            shades: [],
            toleranceDeltaE: 20,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#cc3435', share: 0.414 }, { hex: '#846f6f', share: 0.173 }, { hex: '#943337', share: 0.139 }, { hex: '#c6ada5', share: 0.068 }, { hex: '#b37958', share: 0.052 }],
    },
    cafe_cup_stack: {
        remaps: [{
            source: { hex: '#bb946b', share: 0.22 },
            shades: [],
            toleranceDeltaE: 16,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#ac413e', share: 0.373 }, { hex: '#9e9aa1', share: 0.115 }, { hex: '#825739', share: 0.114 }, { hex: '#f0cf9a', share: 0.11 }, { hex: '#e3dedb', share: 0.067 }],
    },
    cafe_menu_board: {
        remaps: [{
            source: { hex: '#683e34', share: 0.227 },
            shades: [{ hex: '#7e4836', share: 0.141 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#3e4f42', share: 0.46 }, { hex: '#aa6a4a', share: 0.076 }, { hex: '#30372c', share: 0.048 }, { hex: '#e7af83', share: 0.048 }],
    },
    cottage_birdhouse: {
        remaps: [{
            source: { hex: '#734632', share: 0.178 },
            shades: [],
            toleranceDeltaE: 14,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#6e6444', share: 0.337 }, { hex: '#a46742', share: 0.275 }, { hex: '#967663', share: 0.092 }, { hex: '#c49660', share: 0.089 }, { hex: '#1f140d', share: 0.03 }],
    },
    explorer_compass: {
        remaps: [{
            source: { hex: '#986938', share: 0.259 },
            shades: [],
            toleranceDeltaE: 30,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#e4c799', share: 0.301 }, { hex: '#bf905a', share: 0.263 }, { hex: '#f8da85', share: 0.14 }, { hex: '#4f7795', share: 0.024 }],
    },
    explorer_globe: {
        remaps: [{
            source: { hex: '#95592e', share: 0.208 },
            shades: [],
            toleranceDeltaE: 17,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#322924', share: 0.312 }, { hex: '#5f3b22', share: 0.219 }, { hex: '#735b4b', share: 0.128 }, { hex: '#db995b', share: 0.106 }, { hex: '#efd9d3', share: 0.026 }],
    },
    explorer_scrolls: {
        remaps: [{
            source: { hex: '#98643d', share: 0.195 },
            shades: [{ hex: '#774226', share: 0.193 }],
            toleranceDeltaE: 14,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#c8a07b', share: 0.188 }, { hex: '#f3cea0', share: 0.169 }, { hex: '#4d2f21', share: 0.129 }, { hex: '#c67e48', share: 0.127 }],
    },
    explorer_campfire_set: {
        remaps: [{
            source: { hex: '#835d53', share: 0.172 },
            shades: [{ hex: '#75402d', share: 0.329 }, { hex: '#b18272', share: 0.081 }],
            toleranceDeltaE: 17,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#533129', share: 0.311 }, { hex: '#c56d3c', share: 0.089 }],
    },
    extra_armchair_leather: {
        remaps: [{
            source: { hex: '#d38a4c', share: 0.137 },
            shades: [],
            toleranceDeltaE: 15,
            target: 'berryRed',
        }],
        keep: [{ hex: '#bc4633', share: 0.282 }, { hex: '#c6653c', share: 0.179 }, { hex: '#8e3021', share: 0.178 }, { hex: '#512116', share: 0.138 }, { hex: '#965829', share: 0.086 }],
    },
    extra_bookcase_tall: {
        remaps: [{
            source: { hex: '#6a5130', share: 0.307 },
            shades: [],
            toleranceDeltaE: 17,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#4c4543', share: 0.252 }, { hex: '#342a20', share: 0.217 }, { hex: '#a78845', share: 0.082 }, { hex: '#606c38', share: 0.073 }, { hex: '#ae433c', share: 0.069 }],
    },
    extra_crates: {
        remaps: [{
            source: { hex: '#763822', share: 0.316 },
            shades: [{ hex: '#582517', share: 0.067 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#904b2c', share: 0.191 }, { hex: '#bf713f', share: 0.187 }, { hex: '#461e1b', share: 0.124 }, { hex: '#dd8b53', share: 0.115 }],
    },
    extra_desk_writing: {
        remaps: [{
            source: { hex: '#7a562e', share: 0.164 },
            shades: [{ hex: '#554428', share: 0.139 }, { hex: '#906c44', share: 0.134 }],
            toleranceDeltaE: 15,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#2e2c28', share: 0.418 }, { hex: '#ede6d8', share: 0.087 }, { hex: '#ae894f', share: 0.059 }],
    },
    extra_dresser_small: {
        remaps: [{
            source: { hex: '#5a4e32', share: 0.489 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#464137', share: 0.159 }, { hex: '#2c251f', share: 0.153 }, { hex: '#605d58', share: 0.114 }, { hex: '#907059', share: 0.075 }],
    },
    extra_fireplace_small: {
        remaps: [{
            source: { hex: '#a58c7f', share: 0.175 },
            shades: [{ hex: '#8a725f', share: 0.073 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#5e4239', share: 0.255 }, { hex: '#433736', share: 0.201 }, { hex: '#985f3f', share: 0.18 }, { hex: '#705a52', share: 0.117 }],
    },
    extra_fireplace_tools: {
        remaps: [{
            source: { hex: '#454342', share: 0.143 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#282828', share: 0.653 }, { hex: '#c89967', share: 0.083 }, { hex: '#886341', share: 0.073 }, { hex: '#f6dea5', share: 0.048 }],
    },
    extra_globe_blue: {
        remaps: [{
            source: { hex: '#4e443f', share: 0.191 },
            shades: [],
            toleranceDeltaE: 23,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#687f48', share: 0.293 }, { hex: '#578baf', share: 0.291 }, { hex: '#825d39', share: 0.11 }, { hex: '#96ba71', share: 0.08 }, { hex: '#cbad91', share: 0.035 }],
    },
    extra_grandfather_clock: {
        remaps: [{
            source: { hex: '#804636', share: 0.295 },
            shades: [],
            toleranceDeltaE: 15,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#a75837', share: 0.456 }, { hex: '#4a2318', share: 0.104 }, { hex: '#ecd9c9', share: 0.071 }, { hex: '#a9857b', share: 0.058 }],
    },
    extra_grandfather_clock_2: {
        remaps: [{
            source: { hex: '#874c31', share: 0.237 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#a6643f', share: 0.242 }, { hex: '#604138', share: 0.227 }, { hex: '#613724', share: 0.22 }, { hex: '#fbf4e3', share: 0.064 }],
    },
    extra_rug_rolled: {
        remaps: [{
            source: { hex: '#b2362f', share: 0.272 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#8b452e', share: 0.17 }, { hex: '#b1653f', share: 0.166 }, { hex: '#c88255', share: 0.155 }, { hex: '#ecbd90', share: 0.125 }, { hex: '#58261d', share: 0.111 }],
    },
    extra_side_table_lamp: {
        remaps: [{
            source: { hex: '#93625b', share: 0.15 },
            shades: [],
            toleranceDeltaE: 14,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#773b27', share: 0.275 }, { hex: '#5b2c1f', share: 0.163 }, { hex: '#ecbd99', share: 0.159 }, { hex: '#b1684c', share: 0.149 }, { hex: '#fbdec4', share: 0.104 }],
    },
    extra_teapot: {
        remaps: [{
            source: { hex: '#afbbc9', share: 0.185 },
            shades: [],
            toleranceDeltaE: 18,
            target: 'enamelWhite',
        }],
        keep: [{ hex: '#808289', share: 0.457 }, { hex: '#967454', share: 0.156 }, { hex: '#3b3830', share: 0.091 }, { hex: '#ece7dc', share: 0.062 }, { hex: '#ddc79b', share: 0.049 }],
    },
    extra_wardrobe_small: {
        remaps: [{
            source: { hex: '#8f6c44', share: 0.326 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#504a2b', share: 0.376 }, { hex: '#3a3825', share: 0.256 }, { hex: '#af7837', share: 0.025 }],
    },
    festival_drum: {
        remaps: [{
            source: { hex: '#492310', share: 0.23 },
            shades: [],
            toleranceDeltaE: 17,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#744224', share: 0.338 }, { hex: '#7b2024', share: 0.215 }, { hex: '#feecbc', share: 0.138 }, { hex: '#d5b28a', share: 0.041 }, { hex: '#bb6f3e', share: 0.039 }],
    },
    festival_lantern_stand: {
        remaps: [{
            source: { hex: '#663324', share: 0.319 },
            shades: [{ hex: '#8b432f', share: 0.189 }],
            toleranceDeltaE: 12,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#744847', share: 0.171 }, { hex: '#4f3943', share: 0.136 }, { hex: '#fed781', share: 0.104 }, { hex: '#b75831', share: 0.081 }],
    },
    garden_beehive: {
        remaps: [{
            source: { hex: '#6b352a', share: 0.15 },
            shades: [{ hex: '#8c462e', share: 0.238 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#b05e36', share: 0.253 }, { hex: '#e99258', share: 0.154 }, { hex: '#ce764b', share: 0.124 }, { hex: '#f9ab67', share: 0.082 }],
    },
    garden_bird_bath: {
        remaps: [{
            source: { hex: '#a89da7', share: 0.138 },
            shades: [],
            toleranceDeltaE: 16,
            target: 'riverStone',
        }],
        keep: [{ hex: '#756877', share: 0.308 }, { hex: '#5c4d68', share: 0.247 }, { hex: '#90819e', share: 0.204 }, { hex: '#7dc9fb', share: 0.083 }],
    },
    garden_scarecrow: {
        remaps: [{
            source: { hex: '#cb3f3a', share: 0.136 },
            shades: [],
            toleranceDeltaE: 27,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#e5ac67', share: 0.246 }, { hex: '#a46e43', share: 0.24 }, { hex: '#6b87a9', share: 0.172 }, { hex: '#485b77', share: 0.11 }, { hex: '#633925', share: 0.096 }],
    },
    garden_wheelbarrow: {
        remaps: [{
            source: { hex: '#543329', share: 0.147 },
            shades: [{ hex: '#7f4f3e', share: 0.507 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#322422', share: 0.145 }, { hex: '#d0865d', share: 0.089 }, { hex: '#5a7834', share: 0.072 }, { hex: '#94b864', share: 0.04 }],
    },
    kitchen_stove_small: {
        remaps: [{
            source: { hex: '#4a4950', share: 0.259 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#323134', share: 0.378 }, { hex: '#1f1f1e', share: 0.298 }, { hex: '#dfb394', share: 0.044 }],
    },
    music_drum: {
        remaps: [{
            source: { hex: '#a91f21', share: 0.234 },
            shades: [],
            toleranceDeltaE: 14,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#90858a', share: 0.34 }, { hex: '#262122', share: 0.193 }, { hex: '#f0dec9', share: 0.118 }, { hex: '#6a3b3c', share: 0.061 }, { hex: '#c78960', share: 0.054 }],
    },
    music_gramophone: {
        remaps: [{
            source: { hex: '#a5795b', share: 0.159 },
            shades: [],
            toleranceDeltaE: 18,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#65341f', share: 0.276 }, { hex: '#41281f', share: 0.193 }, { hex: '#ab622b', share: 0.136 }, { hex: '#edd0a0', share: 0.131 }, { hex: '#5f4c44', share: 0.106 }],
    },
    music_guitar: {
        remaps: [{
            source: { hex: '#977b75', share: 0.155 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#d68a4f', share: 0.416 }, { hex: '#473e3e', share: 0.176 }, { hex: '#cda889', share: 0.116 }, { hex: '#8b5b43', share: 0.091 }, { hex: '#4e2f20', share: 0.045 }],
    },
    music_harp: {
        remaps: [{
            source: { hex: '#c7853f', share: 0.294 },
            shades: [{ hex: '#ab6529', share: 0.171 }],
            toleranceDeltaE: 15,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#ebb061', share: 0.26 }, { hex: '#fcd781', share: 0.175 }, { hex: '#b5aea8', share: 0.061 }, { hex: '#99897e', share: 0.039 }],
    },
    music_stand: {
        remaps: [{
            source: { hex: '#c8baab', share: 0.265 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'enamelWhite',
        }],
        keep: [{ hex: '#ecdecc', share: 0.296 }, { hex: '#2c2c2d', share: 0.295 }, { hex: '#97908a', share: 0.108 }, { hex: '#645d57', share: 0.037 }],
    },
    music_violin: {
        remaps: [{
            source: { hex: '#bd6639', share: 0.151 },
            shades: [],
            toleranceDeltaE: 14,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#844c35', share: 0.305 }, { hex: '#3e322f', share: 0.207 }, { hex: '#654035', share: 0.19 }, { hex: '#a36c50', share: 0.1 }, { hex: '#7f6c62', share: 0.047 }],
    },
    pokeball_shelf: {
        remaps: [{
            source: { hex: '#3c1f17', share: 0.14 },
            shades: [{ hex: '#60392e', share: 0.302 }],
            toleranceDeltaE: 12,
            target: 'orchardOak',
        }],
        keep: [{ hex: '#844c39', share: 0.504 }, { hex: '#b73126', share: 0.03 }, { hex: '#bfa79f', share: 0.024 }],
    },
    spooky_candelabra: {
        remaps: [{
            source: { hex: '#9e887b', share: 0.181 },
            shades: [],
            toleranceDeltaE: 16,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#252222', share: 0.387 }, { hex: '#453e3d', share: 0.212 }, { hex: '#e0b997', share: 0.098 }, { hex: '#fee16c', share: 0.063 }, { hex: '#f87f20', share: 0.059 }],
    },
    spooky_cauldron: {
        remaps: [{
            source: { hex: '#503e37', share: 0.171 },
            shades: [],
            toleranceDeltaE: 20,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#2e2a2c', share: 0.438 }, { hex: '#44444a', share: 0.23 }, { hex: '#91c77f', share: 0.089 }, { hex: '#f8a72e', share: 0.04 }, { hex: '#783a1b', share: 0.032 }],
    },
    spooky_crystal_ball: {
        remaps: [{
            source: { hex: '#b0835f', share: 0.122 },
            shades: [],
            toleranceDeltaE: 22,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#b0b5da', share: 0.343 }, { hex: '#a291d3', share: 0.233 }, { hex: '#eeedf8', share: 0.132 }, { hex: '#7b5a45', share: 0.114 }, { hex: '#efcfa9', share: 0.056 }],
    },
    spooky_gravestone: {
        remaps: [{
            source: { hex: '#5c5c67', share: 0.499 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'riverStone',
        }],
        keep: [{ hex: '#7e7d87', share: 0.234 }, { hex: '#37363e', share: 0.162 }, { hex: '#412644', share: 0.056 }, { hex: '#c9c3c8', share: 0.049 }],
    },
    statue_wigglytuff: {
        remaps: [{
            source: { hex: '#cec1b4', share: 0.185 },
            shades: [{ hex: '#aa9d93', share: 0.209 }],
            toleranceDeltaE: 12,
            target: 'enamelWhite',
        }],
        keep: [{ hex: '#665f5d', share: 0.221 }, { hex: '#877d78', share: 0.177 }, { hex: '#474140', share: 0.138 }, { hex: '#c7718c', share: 0.07 }],
    },
    statue_chatot: {
        remaps: [{
            source: { hex: '#a9a198', share: 0.318 },
            shades: [],
            toleranceDeltaE: 15,
            target: 'riverStone',
        }],
        keep: [{ hex: '#656262', share: 0.339 }, { hex: '#302f31', share: 0.168 }, { hex: '#dfa640', share: 0.074 }, { hex: '#e297a4', share: 0.062 }, { hex: '#955d1c', share: 0.039 }],
    },
    statue_pikachu: {
        remaps: [{
            source: { hex: '#beb9b3', share: 0.216 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'enamelWhite',
        }],
        keep: [{ hex: '#99928a', share: 0.269 }, { hex: '#5c5a55', share: 0.214 }, { hex: '#77746e', share: 0.175 }, { hex: '#3d3a34', share: 0.107 }],
    },
    statue_riolu: {
        remaps: [{
            source: { hex: '#4a4647', share: 0.238 },
            shades: [{ hex: '#635e5b', share: 0.159 }],
            toleranceDeltaE: 12,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#827a76', share: 0.224 }, { hex: '#a39992', share: 0.151 }, { hex: '#332f2d', share: 0.127 }, { hex: '#d3c9bf', share: 0.101 }],
    },
    statue_chikorita: {
        remaps: [{
            source: { hex: '#524f4b', share: 0.163 },
            shades: [],
            toleranceDeltaE: 14,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#7d7973', share: 0.25 }, { hex: '#a59d91', share: 0.222 }, { hex: '#ded4c6', share: 0.183 }, { hex: '#607e45', share: 0.098 }, { hex: '#9bb969', share: 0.084 }],
    },
    statue_totodile: {
        remaps: [{
            source: { hex: '#54504d', share: 0.201 },
            shades: [{ hex: '#7a7775', share: 0.241 }],
            toleranceDeltaE: 13,
            target: 'kettleBlack',
        }],
        keep: [{ hex: '#2e2d2c', share: 0.145 }, { hex: '#4e5b70', share: 0.141 }, { hex: '#a39d9a', share: 0.14 }, { hex: '#d8d0c8', share: 0.132 }],
    },
    statue_eevee: {
        remaps: [{
            source: { hex: '#58585c', share: 0.331 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'riverStone',
        }],
        keep: [{ hex: '#8e8784', share: 0.239 }, { hex: '#ccc4bd', share: 0.157 }, { hex: '#383636', share: 0.157 }, { hex: '#7b2e30', share: 0.076 }, { hex: '#d35556', share: 0.039 }],
    },
    statue_lugia: {
        remaps: [{
            source: { hex: '#c0bfbb', share: 0.177 },
            shades: [{ hex: '#9d9d99', share: 0.223 }],
            toleranceDeltaE: 12,
            target: 'enamelWhite',
        }],
        keep: [{ hex: '#7f7f7c', share: 0.242 }, { hex: '#e6e6e3', share: 0.178 }, { hex: '#62605c', share: 0.138 }, { hex: '#36322b', share: 0.042 }],
    },
    statue_jirachi: {
        remaps: [{
            source: { hex: '#a7a5a1', share: 0.238 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'riverStone',
        }],
        keep: [{ hex: '#767575', share: 0.318 }, { hex: '#484746', share: 0.22 }, { hex: '#ddd9d3', share: 0.126 }, { hex: '#836c4a', share: 0.05 }, { hex: '#ddb65b', share: 0.049 }],
    },
    statue_manaphy: {
        remaps: [{
            source: { hex: '#bab7b4', share: 0.243 },
            shades: [{ hex: '#9a9997', share: 0.207 }],
            toleranceDeltaE: 12,
            target: 'enamelWhite',
        }],
        keep: [{ hex: '#54575d', share: 0.226 }, { hex: '#79797a', share: 0.139 }, { hex: '#dad6d1', share: 0.103 }, { hex: '#383a3b', share: 0.083 }],
    },
    tech_speaker: {
        remaps: [{
            source: { hex: '#d67554', share: 0.159 },
            shades: [],
            toleranceDeltaE: 12,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#8c482c', share: 0.315 }, { hex: '#755457', share: 0.196 }, { hex: '#272120', share: 0.164 }, { hex: '#3f3636', share: 0.088 }, { hex: '#6b3623', share: 0.078 }],
    },
    toys_rocking_horse: {
        remaps: [{
            source: { hex: '#523630', share: 0.127 },
            shades: [],
            toleranceDeltaE: 14,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#894631', share: 0.302 }, { hex: '#352422', share: 0.185 }, { hex: '#8d5049', share: 0.181 }, { hex: '#ba796e', share: 0.113 }, { hex: '#765d5c', share: 0.092 }],
    },
    toys_train: {
        remaps: [{
            source: { hex: '#602b1b', share: 0.147 },
            shades: [],
            toleranceDeltaE: 18,
            target: 'honeyPine',
        }],
        keep: [{ hex: '#624c4c', share: 0.305 }, { hex: '#cd8f64', share: 0.18 }, { hex: '#a3613d', share: 0.163 }, { hex: '#c93b37', share: 0.119 }, { hex: '#992a2c', share: 0.086 }],
    },
    trophy_shelf: {
        remaps: [{
            source: { hex: '#d99969', share: 0.146 },
            shades: [{ hex: '#c47a4e', share: 0.19 }],
            toleranceDeltaE: 12,
            target: 'hearthWalnut',
        }],
        keep: [{ hex: '#8e4c31', share: 0.371 }, { hex: '#6d3522', share: 0.194 }, { hex: '#a7551f', share: 0.051 }, { hex: '#5584a7', share: 0.048 }],
    },
};
