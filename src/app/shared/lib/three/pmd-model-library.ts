import * as THREE from 'three';

import { BALANCE } from '../../config/balance.config';
import { MODEL_REGISTRY, type ModelRow } from '../../config/model-registry';

/**
 * Turns a fetched `.glb` into a scene graph. The real one is
 * `createGltfParser`; a spec passes its own.
 */
export interface ModelParser {
    parse(data: ArrayBuffer, resourcePath: string): Promise<THREE.Object3D>;
    dispose(): void;
}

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
}

/** Where `angular.json` copies three's Draco decoder (`node_modules/three/examples/jsm/libs/draco/gltf`). */
export const DRACO_DECODER_PATH = '/draco/';

/**
 * A model that 404'd or failed stays the placeholder until the page
 * reloads, across every library a view builds; a re-request could only
 * fail the same way.
 */
const sessionMisses = new Set<string>();

/**
 * GLTFLoader and DRACOLoader, each behind a dynamic `import()`, so the two
 * form their own lazy chunk and are fetched only when a shipped model is
 * asked for (`pmd-model-library-chunk.spec.ts` holds both).
 */
export async function createGltfParser(decoderPath = DRACO_DECODER_PATH): Promise<ModelParser> {
    const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/loaders/DRACOLoader.js'),
    ]);
    const draco = new DRACOLoader().setDecoderPath(decoderPath);
    const gltf = new GLTFLoader().setDRACOLoader(draco);
    return {
        parse: async (data, resourcePath) => (await gltf.parseAsync(data, resourcePath)).scene,
        dispose: () => draco.dispose(),
    };
}

type Fetched = { readonly outcome: 'ok'; readonly body?: ArrayBuffer } | { readonly outcome: 'miss' | 'timeout' };

/**
 * The models of `MODEL_REGISTRY` for one 3D view, which owns the library and
 * disposes it with its renderer.
 *
 * `load(id, placeholder)` resolves to the placeholder, untouched, for a row
 * that is not shipped (with no request at all), a HEAD miss, a failed or
 * timed-out download, or after `dispose()`. Otherwise it resolves to a fresh
 * clone of the model, which shares its geometry and materials with every
 * other placement of it. Static models only: a skinned one would need
 * `SkeletonUtils.clone`.
 */
export class PmdModelLibrary {
    private readonly registry: Readonly<Record<string, ModelRow>>;
    private readonly misses: Set<string>;
    private readonly templates = new Map<string, Promise<THREE.Object3D | null>>();
    private readonly made = new Set<THREE.Object3D>();
    private parser?: Promise<ModelParser>;
    private disposed = false;

    constructor(private readonly deps: PmdModelLibraryDeps) {
        this.registry = deps.registry ?? MODEL_REGISTRY;
        this.misses = deps.misses ?? sessionMisses;
    }

    async load(id: string, placeholder: THREE.Object3D): Promise<THREE.Object3D> {
        const row = this.registry[id];
        if (this.disposed || row?.status !== 'shipped') return placeholder;
        let pending = this.templates.get(id);
        if (!pending) {
            pending = this.template(id, row).catch(() => null);
            this.templates.set(id, pending);
        }
        const template = await pending;
        if (!template || this.disposed) return placeholder;
        return template.clone(true);
    }

    /** Frees every geometry, material and texture of every model loaded, and the Draco workers. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const template of this.made) freeModel(template);
        this.made.clear();
        this.templates.clear();
        void this.parser?.then(parser => parser.dispose(), () => undefined);
    }

    private async template(id: string, row: ModelRow): Promise<THREE.Object3D | null> {
        const url = this.deps.resolveUrl(row.path);
        if (this.misses.has(url)) return null;
        const head = await this.request(url, 'HEAD', BALANCE.modelHeadTimeoutMs);
        if (head.outcome !== 'ok') return null;
        const file = await this.request(url, 'GET', BALANCE.modelFileTimeoutMs);
        if (file.outcome !== 'ok' || !file.body || this.disposed) return null;
        // A loader chunk that did not arrive is not this model's fault: it
        // stays a placeholder for this view, but is not remembered as a miss.
        const parser = await this.loadParser();
        let scene: THREE.Object3D;
        try {
            scene = await parser.parse(file.body, url.slice(0, url.lastIndexOf('/') + 1));
        } catch {
            this.misses.add(url);
            return null;
        }
        scene.scale.setScalar(row.scale);
        scene.position.y += row.yOffset;
        const root = new THREE.Group();
        root.name = `model:${id}`;
        root.add(scene);
        if (this.disposed) {
            freeModel(root);
            return null;
        }
        this.made.add(root);
        return root;
    }

    private loadParser(): Promise<ModelParser> {
        this.parser ??= (this.deps.createParser ?? createGltfParser)();
        return this.parser;
    }

    /**
     * One request under its own bound. A non-2xx answer or a network error
     * is a miss, remembered for the session; running out the bound is a
     * timeout, reported and not remembered.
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
                this.misses.add(url);
                return { outcome: 'miss' };
            }
            return method === 'GET' ? { outcome: 'ok', body: await response.arrayBuffer() } : { outcome: 'ok' };
        } catch {
            if (timedOut) {
                this.deps.onTimeout?.(url, performance.now() - startedAt);
                return { outcome: 'timeout' };
            }
            this.misses.add(url);
            return { outcome: 'miss' };
        } finally {
            clearTimeout(timer);
        }
    }
}

/** Every geometry, material and texture under `root`, each disposed once. */
function freeModel(root: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    root.traverse(child => {
        const mesh = child as Partial<THREE.Mesh>;
        if (mesh.geometry) geometries.add(mesh.geometry);
        const own = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const material of own) materials.add(material);
    });
    const textures = new Set<THREE.Texture>();
    for (const material of materials) {
        for (const value of Object.values(material)) {
            if ((value as Partial<THREE.Texture> | null)?.isTexture) textures.add(value as THREE.Texture);
        }
    }
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
}
