/**
 * Derive a 3D model's video tiers from its master, and upload them (#3531).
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
 *   pnpm run models:tiers -- derive <master.glb> <id> [--small] [--textures ktx2|webp] [--only <tier>] [--out <dir>]
 *   pnpm run models:tiers -- upload [--live]
 *
 * - `<id>` is the model's `MODEL_REGISTRY` id; the row needs `tiered: true`
 *   and, to be fetched at all, `status: 'shipped'` and its credit row.
 * - `--small` takes `GRAPHICS.smallPropScale` of the triangle budget (a
 *   torch, a barrel).
 * - `--out` is the staging folder; absent, the asset pipeline's
 *   `$PMD_ASSETS_HOME/staging/models` (`~/pokemon-assets`, docs/asset-pipeline.md).
 * - `upload` runs the pipeline's `upload.sh models`: a DRY RUN unless
 *   `--live`, and it never deletes a remote file. Writing the CDN is the
 *   operator's call; nothing in CI runs this.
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
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GRAPHICS } from '../src/app/shared/config/graphics.config.ts';
import type { ModelTier } from '../src/app/shared/config/model-registry.ts';
import { MODEL_TIER_ORDER, parseModelManifest, type ModelManifest } from '../src/app/shared/lib/graphics/model-tiers.ts';

export type TextureFormat = 'ktx2' | 'webp';

export interface DeriveArgs {
    readonly command: 'derive';
    readonly master: string;
    readonly id: string;
    readonly small: boolean;
    readonly textures: TextureFormat;
    readonly only: ModelTier | null;
    readonly out: string;
}

export interface UploadArgs {
    readonly command: 'upload';
    readonly live: boolean;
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

const ASSETS_HOME = process.env['PMD_ASSETS_HOME'] ?? join(homedir(), 'pokemon-assets');
export const DEFAULT_OUT = join(ASSETS_HOME, 'staging', 'models');
const TOOLS = process.env['PMD_MODEL_TOOLS'] ?? join(homedir(), '.cache', 'pmd-model-tools');
/** The live manifest, the base a first local run builds on so an upload never drops a model. */
const LIVE_MANIFEST = 'https://assets.tahatime.com/models/manifest.json';

const USAGE = [
    'usage: derive-model-tiers derive <master.glb> <id> [--small] [--textures ktx2|webp] [--only phone|desktop|high] [--out <dir>]',
    '       derive-model-tiers upload [--live]',
].join('\n');

function isTier(value: string | undefined): value is ModelTier {
    return (MODEL_TIER_ORDER as readonly string[]).includes(value ?? '');
}

/** The command line, read strictly: anything it does not know is an error naming the usage. */
export function parseArgs(argv: readonly string[]): DeriveArgs | UploadArgs {
    const [command, ...rest] = argv;
    const positional: string[] = [];
    let small = false;
    let live = false;
    let textures: TextureFormat = 'ktx2';
    let only: ModelTier | null = null;
    let out = DEFAULT_OUT;
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i];
        if (arg === '--small') small = true;
        else if (arg === '--live') live = true;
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
        return { command, master: resolve(master), id, small, textures, only, out };
    }
    if (command === 'upload' && positional.length === 0) return { command, live, out };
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

/** The manifest with one model's new sizes in, every other model as it was. */
export function mergeManifest(base: ModelManifest | null, id: string, sizes: Partial<Record<ModelTier, number>>): { version: 1; models: ModelManifest['models'] } {
    const models: Record<string, Partial<Record<ModelTier, number>>> = { ...(base?.models ?? {}) };
    models[id] = { ...(models[id] ?? {}), ...sizes };
    const sorted = Object.fromEntries(Object.keys(models).sort().map(key => [key, models[key]]));
    return { version: 1, models: sorted };
}

/** The asset pipeline's upload of the staged `models/` folder: a dry run unless live. */
export function uploadCommand(live: boolean, assetsHome = ASSETS_HOME): { readonly command: string; readonly args: string[] } {
    return { command: join(assetsHome, 'pipeline', 'bin', 'upload.sh'), args: [...(live ? ['--live'] : []), 'models'] };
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

/** The manifest to add to: the staged one, else the live one, else none. */
async function baseManifest(out: string): Promise<ModelManifest | null> {
    const local = join(out, 'manifest.json');
    if (existsSync(local)) return parseModelManifest(JSON.parse(readFileSync(local, 'utf8')));
    try {
        const response = await fetch(LIVE_MANIFEST);
        return response.ok ? parseModelManifest(await response.json()) : null;
    } catch {
        return null;
    }
}

export async function run(argv: readonly string[]): Promise<void> {
    const args = parseArgs(argv);
    if (args.command === 'upload') {
        const { command, args: uploadArgs } = uploadCommand(args.live);
        if (!existsSync(command)) throw new Error(`no asset pipeline at ${command} (set PMD_ASSETS_HOME)`);
        // upload.sh sends the pipeline's own staging folders, so only the default one can go.
        if (args.out !== DEFAULT_OUT) throw new Error(`upload sends ${DEFAULT_OUT}; derive into it (no --out) to upload`);
        if (!existsSync(join(args.out, 'manifest.json'))) throw new Error(`nothing staged in ${args.out}: derive first`);
        console.log(`${args.live ? 'UPLOADING' : 'dry run:'} ${command} ${uploadArgs.join(' ')}`);
        const result = spawnSync(command, uploadArgs, { stdio: 'inherit' });
        if (result.status !== 0) throw new Error(`upload.sh exited ${result.status}`);
        return;
    }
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
