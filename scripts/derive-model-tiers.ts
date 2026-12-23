/**
 * Derive a 3D model's video tiers from its master (#3531).
 *
 * A master is the full-quality GLB (Tripo, about 2M triangles and a 4K or
 * 8K texture; never in the repo). The game never loads it: each view loads
 * ONE tier, `models/<id>.<tier>.glb`, the one its video preset names
 * (`GraphicsSettings.modelTier`, falling back down, `model-tiers.ts`). This
 * derives all three with gltf-transform, the camp vertical slice's way
 * (`docs/art/camp-3d-tripo-pilot/README.md` on the pilot branch, "Prop
 * tiers"; its numbers are `GRAPHICS.tiers`):
 *
 *   weld → simplify (meshoptimizer, error 0.002 → 0.06 until within 15 % of
 *   the tier's triangles) → dedup, prune → each texture resized (lanczos3)
 *   to the tier's edge, with the tier's unsharp mask → KTX2 (Basis: ETC1S
 *   for colour, UASTC for normal maps), or WebP at the tier's quality.
 *
 * and records each file's size in `manifest.json` beside them, which the
 * game reads to fetch a listed tier with no HEAD, and to fall back to the
 * tier below one that is not there.
 *
 * Run (from apps/pmd-online):
 *   pnpm run models:tiers derive <master.glb> <id> [--small] [--textures ktx2|webp] [--only <tier>] [--out <dir>]
 *
 * - `<id>` is the model's `MODEL_REGISTRY` id; the row needs `tiered: true`
 *   and, to be fetched at all, `status: 'shipped'` and its credit row.
 * - `--small` takes `GRAPHICS.smallPropScale` of the triangle budget (a
 *   torch, a barrel).
 * - `--out` is the staging folder; absent, the asset pipeline's
 *   `$PMD_ASSETS_HOME/staging/models`. `PMD_ASSETS_HOME` is the pipeline
 *   directory, the folder holding `staging/` and `reports/` (pmd-asset-tools);
 *   unset, it is the asset checkout's `~/pokemon-assets/pipeline`
 *   (docs/asset-pipeline.md), never the checkout's root.
 * - Publishing the staged tiers is the operator's step, in the private
 *   asset-publishing runbook. Nothing here writes the CDN.
 *
 *   pnpm run models:tiers compress <tiers-dir> --out <dir>
 *
 * - `compress` re-encodes tiers already derived (the CDN's own files, say),
 *   leaving them as they are: every `<id>.<tier>.glb` in `<tiers-dir>` is
 *   written to `<dir>` with its vertices quantized and meshopt-compressed
 *   (about half the download; textures untouched), with a `manifest.json` of
 *   the new sizes. **Publish compressed tiers only once the live client
 *   carries the decoder** (`model-parser.ts`, 2026-12-20): an older one
 *   cannot read them and shows placeholders.
 *
 * The tools are NOT workspace dependencies (sharp is native, and only this
 * operator script needs any of them). Install them once into their own
 * prefix, which `PMD_MODEL_TOOLS` overrides:
 *
 *   npm install --prefix ~/.cache/pmd-model-tools \
 *     @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 \
 *     @gltf-transform/cli@4 meshoptimizer@0.22.0 sharp
 *
 * KTX2 also needs KTX-Software's command line tools on PATH (gltf-transform
 * shells out to them); `--textures webp` needs nothing more.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GRAPHICS } from '../src/app/shared/config/graphics.config.ts';
import type { ModelTier } from '../src/app/shared/config/model-registry.ts';
import { MODEL_TIER_ORDER, parseModelManifest, type ModelManifest } from '../src/app/shared/lib/graphics/model-tiers.ts';
import { assetBase } from './assets/asset-base.ts';

export type TextureFormat = 'ktx2' | 'webp';

export interface CompressArgs {
    readonly command: 'compress';
    /** The folder of derived tiers to read. */
    readonly from: string;
    readonly out: string;
}

export interface DeriveArgs {
    readonly command: 'derive';
    readonly master: string;
    readonly id: string;
    readonly small: boolean;
    readonly textures: TextureFormat;
    readonly only: ModelTier | null;
    readonly out: string;
}

/** One tier's targets, from `GRAPHICS.tiers`. */
export interface TierPlan {
    readonly tier: ModelTier;
    readonly triangles: number;
    readonly textureSize: number;
    readonly webpQuality: number;
    readonly unsharpSigma: number;
}

/** The slice's simplify ladder: each error is tried in turn until the mesh is within `SIMPLIFY_SLACK` of its target. */
export const SIMPLIFY_ERRORS: readonly number[] = [0.002, 0.006, 0.02, 0.06];
export const SIMPLIFY_SLACK = 1.15;
/** The slice's unsharp mask, past its sigma: `sharp.sharpen({ sigma, m1, m2 })`. */
export const UNSHARP = { m1: 0.6, m2: 1.4 } as const;

/**
 * The asset pipeline's directory, the folder holding `staging/` and
 * `reports/`: `PMD_ASSETS_HOME` when set (pmd-asset-tools reads it the same
 * way), otherwise the asset checkout's `pipeline/` folder. Not the checkout's
 * root: the pipeline stages under `pipeline/staging`, so staging written
 * beside it was staging the pipeline never saw.
 */
export function assetsHome(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
    const fromEnv = env['PMD_ASSETS_HOME'];
    return fromEnv ? fromEnv : join(home, 'pokemon-assets', 'pipeline');
}

export const DEFAULT_OUT = join(assetsHome(), 'staging', 'models');
const TOOLS = process.env['PMD_MODEL_TOOLS'] ?? join(homedir(), '.cache', 'pmd-model-tools');
/**
 * The asset tree's manifest (`ASSET_BASE_URL`, default the live CDN), the
 * base a first local run builds on so a publish never drops a model. Read
 * only when no staged manifest exists, so the spec, which imports this
 * file, prints nothing.
 */
const treeManifestUrl = (): string => `${assetBase({ script: 'derive-model-tiers' })}/models/manifest.json`;

const USAGE = [
    'usage: derive-model-tiers derive <master.glb> <id> [--small] [--textures ktx2|webp] [--only phone|desktop|high] [--out <dir>]',
    '       derive-model-tiers compress <tiers-dir> --out <another-dir>',
    '  --out defaults to $PMD_ASSETS_HOME/staging/models, the asset pipeline\'s staging',
    '  (PMD_ASSETS_HOME unset: ~/pokemon-assets/pipeline/staging/models)',
].join('\n');

function isTier(value: string | undefined): value is ModelTier {
    return (MODEL_TIER_ORDER as readonly string[]).includes(value ?? '');
}

/** The command line, read strictly: anything it does not know is an error naming the usage. */
export function parseArgs(argv: readonly string[]): DeriveArgs | CompressArgs {
    const [command, ...rest] = argv;
    const positional: string[] = [];
    let small = false;
    let textures: TextureFormat = 'ktx2';
    let only: ModelTier | null = null;
    let out: string | null = null;
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i];
        if (arg === '--small') small = true;
        else if (arg === '--textures') {
            const value = rest[++i];
            if (value !== 'ktx2' && value !== 'webp') throw new Error(`--textures takes ktx2 or webp\n${USAGE}`);
            textures = value;
        } else if (arg === '--only') {
            const value = rest[++i];
            if (!isTier(value)) throw new Error(`--only takes ${MODEL_TIER_ORDER.join(', ')}\n${USAGE}`);
            only = value;
        } else if (arg === '--out') {
            const value = rest[++i];
            if (!value) throw new Error(`--out takes a folder\n${USAGE}`);
            out = resolve(value);
        } else if (arg.startsWith('--')) {
            throw new Error(`unknown option ${arg}\n${USAGE}`);
        } else {
            positional.push(arg);
        }
    }
    if (command === 'derive') {
        if (positional.length !== 2) throw new Error(USAGE);
        const [master, id] = positional;
        if (!/^[a-z0-9_-]+$/.test(id)) throw new Error(`a model id is lower case, digits, _ and -: ${id}`);
        return { command, master: resolve(master), id, small, textures, only, out: out ?? DEFAULT_OUT };
    }
    if (command === 'compress') {
        const from = resolve(positional[0] ?? '.');
        // Its own folder, named: the files it reads are the only copy of the uncompressed tiers.
        if (positional.length !== 1 || !out || out === from || small || only) throw new Error(USAGE);
        return { command, from, out };
    }
    throw new Error(USAGE);
}

/** The tiers to derive, largest first, each at its budget (a small prop's triangles scaled down). */
export function tierPlan(small: boolean, only: ModelTier | null): TierPlan[] {
    return [...MODEL_TIER_ORDER].reverse()
        .filter(tier => !only || tier === only)
        .map(tier => {
            const row = GRAPHICS.tiers[tier];
            return {
                tier,
                triangles: Math.round(row.triangles * (small ? GRAPHICS.smallPropScale : 1)),
                textureSize: row.textureSize,
                webpQuality: row.webpQuality,
                unsharpSigma: row.unsharpSigma,
            };
        });
}

/** Is a mesh of `triangles` close enough to `target` to stop simplifying? */
export function withinTarget(triangles: number, target: number): boolean {
    return triangles <= target * SIMPLIFY_SLACK;
}

/** `models/<id>.<tier>.glb`'s file name, as `modelFilePath` names it on the CDN. */
export function tierFileName(id: string, tier: ModelTier): string {
    return `${id}.${tier}.glb`;
}

/** The id and tier a derived file's name says; null for anything else in the folder. */
export function parseTierFile(name: string): { id: string; tier: ModelTier } | null {
    const match = /^([a-z0-9_-]+)\.([a-z]+)\.glb$/.exec(name);
    return match && isTier(match[2]) ? { id: match[1], tier: match[2] } : null;
}

/** The manifest with one model's new sizes in, every other model as it was. */
export function mergeManifest(base: ModelManifest | null, id: string, sizes: Partial<Record<ModelTier, number>>): { version: 1; models: ModelManifest['models'] } {
    const models: Record<string, Partial<Record<ModelTier, number>>> = { ...(base?.models ?? {}) };
    models[id] = { ...(models[id] ?? {}), ...sizes };
    const sorted = Object.fromEntries(Object.keys(models).sort().map(key => [key, models[key]]));
    return { version: 1, models: sorted };
}

// ─── the tools, from their own prefix ──────────────────────────────────────

/* The few shapes of gltf-transform and sharp this script touches. */
interface GltfTexture {
    getImage(): Uint8Array | null;
    setImage(image: Uint8Array): GltfTexture;
    setMimeType(type: string): GltfTexture;
}
interface GltfPrimitive {
    getIndices(): { getCount(): number } | null;
    getAttribute(name: string): { getCount(): number } | null;
}
interface GltfDocument {
    getRoot(): {
        listMeshes(): { listPrimitives(): GltfPrimitive[] }[];
        listTextures(): GltfTexture[];
    };
    transform(...transforms: unknown[]): Promise<GltfDocument>;
}
interface SharpPipeline {
    resize(w: number, h: number, options: object): SharpPipeline;
    sharpen(options: object): SharpPipeline;
    png(): SharpPipeline;
    toBuffer(): Promise<Buffer>;
}
interface Tools {
    readonly io: { read(path: string): Promise<GltfDocument>; write(path: string, doc: GltfDocument): Promise<void> };
    readonly functions: Record<string, (options?: object) => unknown>;
    readonly simplifier: unknown;
    readonly sharp: ((input: Buffer) => SharpPipeline) & object;
    readonly cli: { toktx(options: object): unknown; Mode: Record<string, unknown> } | null;
}

interface CompressIo {
    registerExtensions(ext: unknown): CompressIo;
    registerDependencies(dependencies: object): CompressIo;
    read(path: string): Promise<GltfDocument>;
    write(path: string, doc: GltfDocument): Promise<void>;
}

async function tool<T>(name: string): Promise<T> {
    const from = createRequire(join(TOOLS, 'package.json'));
    let path: string;
    try {
        path = from.resolve(name);
    } catch {
        throw new Error(`${name} is not installed in ${TOOLS}. Install the tools first (see this script's header).`);
    }
    return (await import(pathToFileURL(path).href)) as T;
}

async function loadTools(textures: TextureFormat): Promise<Tools> {
    const core = await tool<{ NodeIO: new () => { registerExtensions(ext: unknown): Tools['io'] } }>('@gltf-transform/core');
    const extensions = await tool<{ ALL_EXTENSIONS: unknown }>('@gltf-transform/extensions');
    const functions = await tool<Record<string, (options?: object) => unknown>>('@gltf-transform/functions');
    const meshopt = await tool<{ MeshoptSimplifier: { ready: Promise<void> } }>('meshoptimizer');
    const sharp = (await tool<{ default: Tools['sharp'] }>('sharp')).default;
    const cli = textures === 'ktx2' ? await tool<NonNullable<Tools['cli']>>('@gltf-transform/cli') : null;
    await meshopt.MeshoptSimplifier.ready;
    return {
        io: new core.NodeIO().registerExtensions(extensions.ALL_EXTENSIONS),
        functions,
        simplifier: meshopt.MeshoptSimplifier,
        sharp,
        cli,
    };
}

function triangles(doc: GltfDocument): number {
    return doc.getRoot().listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce((count, primitive) =>
        count + (primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0) / 3, 0), 0);
}

/** One tier: read the master afresh, cut it to the plan, write it; its size in bytes. */
async function deriveTier(tools: Tools, args: DeriveArgs, plan: TierPlan): Promise<number> {
    const { functions: fn } = tools;
    const doc = await tools.io.read(args.master);
    const before = triangles(doc);
    await doc.transform(fn['weld']({}));
    for (const error of SIMPLIFY_ERRORS) {
        const now = triangles(doc);
        if (withinTarget(now, plan.triangles)) break;
        await doc.transform(fn['simplify']({ simplifier: tools.simplifier, ratio: Math.min(1, plan.triangles / now), error, lockBorder: false }));
    }
    await doc.transform(fn['dedup'](), fn['prune']());
    for (const texture of doc.getRoot().listTextures()) {
        const image = texture.getImage();
        if (!image) continue;
        let pipeline = tools.sharp(Buffer.from(image))
            .resize(plan.textureSize, plan.textureSize, { fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' });
        if (plan.unsharpSigma > 0) pipeline = pipeline.sharpen({ sigma: plan.unsharpSigma, ...UNSHARP });
        texture.setImage(new Uint8Array(await pipeline.png().toBuffer())).setMimeType('image/png');
    }
    if (args.textures === 'webp') {
        await doc.transform(fn['textureCompress']({ encoder: tools.sharp, targetFormat: 'webp', quality: plan.webpQuality }));
    } else {
        const cli = tools.cli!;
        // Normal maps keep their detail in UASTC; everything else is ETC1S, the small one.
        await doc.transform(
            cli.toktx({ mode: cli.Mode['UASTC'], slots: /^normalTexture$/ }),
            cli.toktx({ mode: cli.Mode['ETC1S'], slots: /^(?!normalTexture$).*$/ }),
        );
    }
    const file = join(args.out, tierFileName(args.id, plan.tier));
    await tools.io.write(file, doc);
    const bytes = statSync(file).size;
    console.log(`${args.id} ${plan.tier}: ${Math.round(before)} → ${Math.round(triangles(doc))} triangles, ${(bytes / 1048576).toFixed(2)} MB`);
    return bytes;
}

/** The manifest to add to: the staged one, else the asset tree's, else none. */
async function baseManifest(out: string): Promise<ModelManifest | null> {
    const local = join(out, 'manifest.json');
    if (existsSync(local)) return parseModelManifest(JSON.parse(readFileSync(local, 'utf8')));
    // Outside the try: a malformed ASSET_BASE_URL is an error, not "no manifest".
    const url = treeManifestUrl();
    try {
        const response = await fetch(url);
        return response.ok ? parseModelManifest(await response.json()) : null;
    } catch {
        return null;
    }
}

/** Every tier in `args.from`, its vertices meshopt-compressed, into `args.out`, and a manifest of what is there. */
async function compress(args: CompressArgs): Promise<void> {
    const files = readdirSync(args.from).filter(parseTierFile).sort();
    if (!files.length) throw new Error(`no <id>.<tier>.glb in ${args.from}`);
    mkdirSync(args.out, { recursive: true });
    const core = await tool<{ NodeIO: new () => CompressIo }>('@gltf-transform/core');
    const { ALL_EXTENSIONS } = await tool<{ ALL_EXTENSIONS: unknown }>('@gltf-transform/extensions');
    const { meshopt } = await tool<{ meshopt(options: object): unknown }>('@gltf-transform/functions');
    const { MeshoptDecoder, MeshoptEncoder } = await tool<Record<string, { ready: Promise<void> }>>('meshoptimizer');
    await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
    const io = new core.NodeIO().registerExtensions(ALL_EXTENSIONS)
        .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
    let manifest: ModelManifest | null = null;
    const total = { before: 0, after: 0 };
    for (const file of files) {
        const { id, tier } = parseTierFile(file)!;
        const doc = await io.read(join(args.from, file));
        await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
        await io.write(join(args.out, file), doc);
        const bytes = statSync(join(args.out, file)).size;
        total.before += statSync(join(args.from, file)).size;
        total.after += bytes;
        manifest = mergeManifest(manifest, id, { [tier]: bytes });
    }
    writeFileSync(join(args.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`${files.length} files: ${(total.before / 1048576).toFixed(1)} → ${(total.after / 1048576).toFixed(1)} MB`);
}

export async function run(argv: readonly string[]): Promise<void> {
    const args = parseArgs(argv);
    if (args.command === 'compress') return compress(args);
    if (!existsSync(args.master)) throw new Error(`no master at ${args.master}`);
    mkdirSync(args.out, { recursive: true });
    const tools = await loadTools(args.textures);
    const sizes: Partial<Record<ModelTier, number>> = {};
    for (const plan of tierPlan(args.small, args.only)) sizes[plan.tier] = await deriveTier(tools, args, plan);
    const manifest = mergeManifest(await baseManifest(args.out), args.id, sizes);
    writeFileSync(join(args.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`manifest.json: ${args.id} ${JSON.stringify(manifest.models[args.id])}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    run(process.argv.slice(2)).catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    });
}
