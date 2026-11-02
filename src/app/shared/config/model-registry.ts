/**
 * The 3D models a view may ask `PmdModelLibrary` for (ticket #3303, step 5),
 * by id. A row says where its file is on the CDN and how it stands in the
 * world; the library reads nothing else.
 *
 * - `status: 'placeholder'` — no file yet. The library hands back the
 *   caller's own placeholder and makes no request at all, so a row can be
 *   written (and a view built against it) before the model exists.
 * - `status: 'shipped'` — the file is uploaded. The library HEAD-checks it
 *   and still falls back to the placeholder on a miss. A shipped row must
 *   have its credit row, `kind: "model"` at the same `path`, in
 *   `public/asset-attribution/manual.json` (`model-registry.spec.ts`; the
 *   kind is documented in `docs/asset-attribution.md`).
 *
 * Deliberately free of three.js: the spec and any main-chunk reader take it
 * without pulling the renderer in.
 */
export type ModelStatus = 'placeholder' | 'shipped';

export interface ModelRow {
    /** CDN-relative, always `models/<id>.glb`. */
    readonly path: string;
    /** Uniform scale from the file's units to world units. */
    readonly scale: number;
    /** Lift (world units) so the model's base sits on the ground it is placed on. */
    readonly yOffset: number;
    readonly status: ModelStatus;
}

function placeholder(id: string, scale = 1, yOffset = 0): ModelRow {
    return { path: `models/${id}.glb`, scale, yOffset, status: 'placeholder' };
}

/**
 * The forest camp's set dressing (#3303). Every row is a placeholder until
 * the operator uploads its model and adds its credit row.
 */
export const MODEL_REGISTRY = {
    'forest-tree': placeholder('forest-tree'),
    'forest-stump': placeholder('forest-stump'),
    'forest-rock': placeholder('forest-rock'),
    'camp-fire': placeholder('camp-fire'),
} as const satisfies Readonly<Record<string, ModelRow>>;

export type ModelId = keyof typeof MODEL_REGISTRY;

export const MODEL_IDS = Object.keys(MODEL_REGISTRY) as readonly ModelId[];
