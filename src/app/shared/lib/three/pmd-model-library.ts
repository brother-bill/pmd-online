import * as THREE from 'three';

import { BALANCE } from '../../config/balance.config';
import type { FurnitureMaterialGrade } from '../../config/furniture-material-grades.config';
import { MODEL_REGISTRY, type ModelRow, type ModelTier } from '../../config/model-registry';
import { modelFileCandidates, type ModelFileCandidate, type ModelManifest } from '../graphics/model-tiers';
import type * as ModelFinishModule from './model-finish';
import type { ModelParser } from './model-parser';
import { materialTextures, modelMaterials } from './model-parts';

export type { ModelParser };

export interface PmdModelLibraryDeps {
    /** CDN-relative path → URL, as `PmdAssetTextures` takes it. */
    resolveUrl(relative: string): string;
    /**
     * A HEAD or a download ran past its bound. The view wires this to
     * `ConnectionHealthService.record('timeout', elapsedMs)`: a slow edge is
     * the banner's business, and it is never a 404.
     */
    onTimeout?(url: string, elapsedMs: number): void;
    registry?: Readonly<Record<string, ModelRow>>;
    fetch?: typeof fetch;
    createParser?: () => Promise<ModelParser>;
    /** URLs that answered 404 or failed. Defaults to one set for the whole session. */
    misses?: Set<string>;
    /**
     * Which tier a tiered row is fetched at (`modelFileCandidates`): the
     * video preset's `modelTier`, moved later by `setTier`. Absent, `desktop`.
     */
    tier?: ModelTier;
    /**
     * The CDN's tier manifest (`MODEL_MANIFEST_PATH`), asked for once, the
     * first time a shipped tiered row is loaded. Absent or null, each tier
     * is HEAD-checked from the one asked for down.
     */
    manifest?: () => Promise<ModelManifest | null>;
    /** Bytes fetched ahead for this view (`ModelPrefetchService.take`): a file there is not downloaded again. */
    prefetched?: { take(url: string): Promise<ArrayBuffer | null> | null };
    /**
     * The view's renderer, for the KTX2 textures the tiers ship with
     * (`KTX2Loader.detectSupport` picks the GPU's compressed format from
     * it). Absent, a KTX2 texture fails its model, which stays the placeholder.
     */
    textureSupport?: THREE.WebGLRenderer;
    /**
     * Each model id's color grade (`material-grade.ts`), applied to its
     * materials as its file loads. Absent, the shipped table
     * (`FURNITURE_MATERIAL_GRADES`); the material audit's "before" capture
     * passes none (`{}`).
     */
    grades?: Readonly<Record<string, FurnitureMaterialGrade>>;
}

/**
 * A model the CDN answered as missing (a 404, any 4xx but a 408 or a 429),
 * or whose file the parser could not read, stays the placeholder until the
 * page reloads, across every library a view builds: a re-request could only
 * fail the same way. A request that failed on the way (`transient`) is not
 * an answer, and is never remembered here.
 */
const sessionMisses = new Set<string>();

/**
 * Why a file gave no model: `miss`, a definite answer (remembered for the
 * session); `timeout`, a slow edge (the banner's, `onTimeout`); `transient`,
 * a request that failed on the way (Discord pass 2026-12-06: chairs that
 * stayed pictures until a reload). Neither of the last two is remembered:
 * a later ask for the model tries again.
 */
type FileFailure = 'miss' | 'timeout' | 'transient';

type Fetched = { readonly outcome: 'ok'; readonly body?: ArrayBuffer } | { readonly outcome: FileFailure };

/** One file's parsed model, or why there is none. */
type FileModel = { readonly root: THREE.Object3D } | { readonly outcome: FileFailure };

/** The file a model id stands as at one tier, for `stats()`. */
export interface LoadedModelFile {
    readonly id: string;
    /** The tier of the file that loaded: the one asked for, or one below it. Null for an untiered row. */
    readonly tier: ModelTier | null;
    readonly url: string;
    /** The manifest's size for it, or null where the manifest did not say. */
    readonly bytes: number | null;
}

export interface PmdModelLibraryStats {
    /** The tier the library fetches at now. */
    readonly tier: ModelTier;
    /** Every file that loaded, in the order each landed. */
    readonly files: readonly LoadedModelFile[];
}

/**
 * The `userData` key a placement carries: the URL of the file it is a clone
 * of (`releaseUnused`). A caller that rewrites a placement's `userData`
 * keeps it.
 */
export const MODEL_FILE = 'pmdModelFile';

/**
 * The models of `MODEL_REGISTRY` for one 3D view, which owns the library and
 * disposes it with its renderer.
 *
 * `load(id, placeholder, tier?)` resolves to the placeholder, untouched, for a row
 * that is not shipped (with no request at all), a miss on every file it may
 * try, a failed or timed-out download, or after `dispose()`. Otherwise it
 * resolves to a fresh clone of the model, which shares its geometry and
 * materials with every other placement of it. Static models only: a skinned
 * one would need `SkeletonUtils.clone`.
 *
 * A tiered row is fetched at the library's tier, falling back one tier at a
 * time to the smallest (`modelFileCandidates`), or at the tier a caller names
 * for one load (the camp's wild flowers ask for `phone` on every preset: a
 * bloom a few dozen pixels tall reads no better at `high`): a file the manifest lists is
 * downloaded with no HEAD, and a file it does not know is HEAD-checked
 * first. `setTier` moves later loads to another tier (the view re-asks for
 * what stands, `Camp3dProps.reloadModels`), and `releaseUnused` frees the
 * files nothing stands as any more.
 *
 * A row with a color grade (`FURNITURE_MATERIAL_GRADES`, #4820 part 2) has
 * its materials graded as its file is parsed (`material-grade.ts`), so
 * every placement and every view shows the recolored model. A row with
 * none, such as the lake's or the scenery's, keeps the file's colors.
 *
 * Every row but a `metal` one answers the light as the surfaces around it
 * do (#4819, doc 79 §8): `matteModel` holds its materials to
 * `STAGE_MODEL_MATERIAL` as its file is parsed, beside `smoothModel`.
 */
export class PmdModelLibrary {
    private readonly registry: Readonly<Record<string, ModelRow>>;
    private readonly grades?: Readonly<Record<string, FurnitureMaterialGrade>>;
    private finish?: Promise<typeof ModelFinishModule>;
    private readonly misses: Set<string>;
    /** `id@tier` → the file it resolved to. */
    private readonly templates = new Map<string, Promise<THREE.Object3D | null>>();
    /** URL → its parsed model: two tiers that fall back to one file share it. */
    private readonly files = new Map<string, Promise<FileModel>>();
    /** URL → the model parsed from it, for freeing. */
    private readonly made = new Map<string, THREE.Object3D>();
    private readonly loaded: LoadedModelFile[] = [];
    private manifest?: Promise<ModelManifest | null>;
    private parser?: Promise<ModelParser>;
    private tier: ModelTier;
    private disposed = false;

    constructor(private readonly deps: PmdModelLibraryDeps) {
        this.registry = deps.registry ?? MODEL_REGISTRY;
        this.grades = deps.grades;
        this.misses = deps.misses ?? sessionMisses;
        this.tier = deps.tier ?? 'desktop';
    }

    get currentTier(): ModelTier {
        return this.tier;
    }

    /** Later loads fetch at `tier`. What already stands stays until it is asked for again. */
    setTier(tier: ModelTier): void {
        this.tier = tier;
    }

    async load(id: string, placeholder: THREE.Object3D, tier: ModelTier = this.tier): Promise<THREE.Object3D> {
        const row = this.registry[id];
        if (this.disposed || row?.status !== 'shipped') return placeholder;
        const key = `${id}@${tier}`;
        let pending = this.templates.get(key);
        if (!pending) {
            pending = this.template(id, row, tier).catch(() => null);
            this.templates.set(key, pending);
        }
        const template = await pending;
        if (!template || this.disposed) return placeholder;
        // `clone` copies `userData`, so the placement carries its file's URL.
        return template.clone(true);
    }

    /** What has loaded, and at which tier: the view's probe and the e2e seam read it. */
    stats(): PmdModelLibraryStats {
        return { tier: this.tier, files: [...this.loaded] };
    }

    /**
     * Frees every file no object in `standing` is a clone of (a tier the
     * view has swapped away from). `standing` is everything the view still
     * shows from this library.
     */
    releaseUnused(standing: Iterable<THREE.Object3D>): void {
        if (this.disposed) return;
        const inUse = new Set<unknown>();
        for (const object of standing) inUse.add(object.userData[MODEL_FILE]);
        for (const [url, root] of this.made) {
            if (inUse.has(url)) continue;
            freeModel(root);
            this.made.delete(url);
            this.files.delete(url);
        }
        // Each `id@tier` re-resolves on its next ask, onto a kept file or a fresh one.
        this.templates.clear();
    }

    /** Frees every geometry, material and texture of every model loaded, and the loaders' workers. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const template of this.made.values()) freeModel(template);
        this.made.clear();
        this.files.clear();
        this.templates.clear();
        void this.parser?.then(parser => parser.dispose(), () => undefined);
    }

    /**
     * The first of the row's files at `tier` that loads; null if none does,
     * and forgotten when one ran out its bound or failed on the way, so a
     * later ask tries again (a smaller file would be no surer).
     */
    private async template(id: string, row: ModelRow, tier: ModelTier): Promise<THREE.Object3D | null> {
        const manifest = row.tiered ? await this.readManifest() : null;
        for (const candidate of modelFileCandidates(id, row, tier, manifest)) {
            if (this.disposed) return null;
            const url = this.deps.resolveUrl(candidate.path);
            if (this.misses.has(url)) continue;
            let file = this.files.get(url);
            if (!file) {
                file = this.file(id, row, url, candidate).catch((): FileModel => ({ outcome: 'transient' }));
                this.files.set(url, file);
            }
            const model = await file;
            if ('root' in model) return model.root;
            // A slow edge is the banner's, and a smaller file would be no
            // quicker to give up on. Neither it nor a dropped request is the
            // file's answer: forgotten, so a later ask tries again.
            if (model.outcome !== 'miss') {
                this.files.delete(url);
                this.templates.delete(`${id}@${tier}`);
                return null;
            }
        }
        return null;
    }

    private async file(id: string, row: ModelRow, url: string, candidate: ModelFileCandidate): Promise<FileModel> {
        let body = await this.deps.prefetched?.take(url);
        if (!body) {
            // A file the manifest lists, or the row itself, is on the CDN: no HEAD before it.
            if (candidate.bytes === null && !row.tiers) {
                const head = await this.request(url, 'HEAD', BALANCE.modelHeadTimeoutMs);
                if (head.outcome !== 'ok') return { outcome: head.outcome };
            }
            const fetched = await this.request(url, 'GET', BALANCE.modelFileTimeoutMs);
            if (fetched.outcome !== 'ok') return { outcome: fetched.outcome };
            if (!fetched.body) return { outcome: 'transient' };
            body = fetched.body;
        }
        if (this.disposed) return { outcome: 'transient' };
        // A loader chunk that did not arrive is not this model's fault: it
        // stays a placeholder for now, and a later ask tries again.
        const parser = await this.loadParser();
        let scene: THREE.Object3D;
        try {
            scene = await parser.parse(body, url.slice(0, url.lastIndexOf('/') + 1));
        } catch {
            this.misses.add(url);
            return { outcome: 'miss' };
        }
        // The finish and the grades' table are a chunk of their own, fetched with the first model file.
        this.finish ??= import('./model-finish');
        const { gradeModel, materialGradeFor, matteModel, smoothModel } = await this.finish;
        if (!row.authored) smoothModel(scene);
        if (!row.metal) matteModel(scene);
        const grade = !row.authored && materialGradeFor(id, this.grades);
        if (grade) gradeModel(scene, grade);
        scene.scale.setScalar(row.scale);
        scene.position.y += row.yOffset;
        // A file exported facing away from +Z is turned to face it, inside the
        // root: a caller's own heading on the root composes with it.
        scene.rotation.y += row.frontYaw ?? 0;
        const root = new THREE.Group();
        root.name = `model:${id}`;
        root.userData[MODEL_FILE] = url;
        root.add(scene);
        if (this.disposed) {
            freeModel(root);
            return { outcome: 'transient' };
        }
        this.made.set(url, root);
        this.loaded.push({ id, tier: candidate.tier, url, bytes: candidate.bytes });
        return { root };
    }

    private readManifest(): Promise<ModelManifest | null> {
        this.manifest ??= (this.deps.manifest?.() ?? Promise.resolve(null)).catch(() => null);
        return this.manifest;
    }

    private loadParser(): Promise<ModelParser> {
        const support = this.deps.textureSupport;
        // A loader chunk that did not arrive is asked for again by the next model, not kept failed.
        this.parser ??= (this.deps.createParser
            ? this.deps.createParser()
            : import('./model-parser').then(chunk => chunk.createGltfParser(undefined, support ? { renderer: support } : undefined))).catch((error: unknown) => {
            this.parser = undefined;
            throw error;
        });
        return this.parser;
    }

    /**
     * One request under its own bound. A definite answer that the file is
     * not there (a 4xx but a 408 or a 429) is a miss, remembered for the
     * session; running out the bound is a timeout, reported and not
     * remembered (a slow edge is the banner's); a request that failed on
     * the way (a network error, a 5xx, a 408 or a 429) is `transient`, not
     * remembered either, so the next view's ask tries again.
     */
    private async request(url: string, method: 'HEAD' | 'GET', limitMs: number): Promise<Fetched> {
        const controller = new AbortController();
        const startedAt = performance.now();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, limitMs);
        try {
            const response = await (this.deps.fetch ?? fetch)(url, { method, signal: controller.signal });
            if (!response.ok) {
                // The server's own trouble, a request timeout or a rate limit: failed this time, not missing.
                if (response.status >= 500 || response.status === 408 || response.status === 429) return { outcome: 'transient' };
                this.misses.add(url);
                return { outcome: 'miss' };
            }
            return method === 'GET' ? { outcome: 'ok', body: await response.arrayBuffer() } : { outcome: 'ok' };
        } catch {
            if (timedOut) {
                this.deps.onTimeout?.(url, performance.now() - startedAt);
                return { outcome: 'timeout' };
            }
            // Dropped on the way (offline for a moment, a tab put away, a body cut short): not an answer.
            return { outcome: 'transient' };
        } finally {
            clearTimeout(timer);
        }
    }
}

/** Every geometry, material and texture under `root`, each disposed once. */
function freeModel(root: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>();
    root.traverse(child => {
        const mesh = child as Partial<THREE.Mesh>;
        if (mesh.geometry) geometries.add(mesh.geometry);
    });
    const materials = modelMaterials(root);
    const textures = new Set<THREE.Texture>([...materials].flatMap(materialTextures));
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
}
