/**
 * The owned-art list: every file of the game's art that is OURS rather than
 * an upstream's, one row per file and no pixels, for the downloadable
 * owned-art pack.
 *
 * Run from the app:
 *   pnpm run emit:owned-art            writes public/asset-attribution/owned-art.json
 *   pnpm run emit:owned-art -- --check offline: fails when that file is out of date
 *
 * The format is pmd-asset-tools' `docs/PACKS.md` ("The owned-art list, and
 * the manifest"): `{ format: 'pmd-owned-art', schema: 1, files: [...] }`,
 * each row exactly `key`, `bytes`, `sha256`, `source` and `license`, sorted
 * by key, two-space indented, with a final newline. `pmd-assets pack build
 * --list owned-art.json --from <staging>` reads it and refuses any file
 * whose size or sha256 differs, so the list is also the pack's checksum.
 *
 * Which files:
 *
 * - every row of `public/asset-attribution/manual.json` whose provenance
 *   names PixelLab, Tripo3D or imagegen, or says the operator made it
 *   (`isOwnedProvenance`). A PMDODump conversion the operator only touched
 *   (`feature/district/north-v3.png`) is not one. Pieces styled from PMDO
 *   art are in (owner, 2026-11-25), and their `source` is the provenance
 *   verbatim, which names that PMDO source;
 * - a model row is expanded to the files the game fetches: each tier of
 *   a tiered `MODEL_REGISTRY` row (`modelFilePath`, `MODEL_TIER_ORDER`;
 *   `models/<id>.<tier>.glb`, `model-tiers.ts`), or the one file of an
 *   untiered row. manual.json's sha256 is the desktop tier's. The models of
 *   the old furniture and the starters' tents and houses have no row any
 *   more and are still on the CDN, so they stay listed (`retiredModel`);
 * - Spinda's Café build, `feature/cafe/<CAFE_ART_VERSION>/`, exactly as
 *   `buildCafeArt` makes it (`pnpm run build:cafe-art`).
 *
 * Every row's license is `OWNED_ART_LICENSE` (owner, 2026-11-25).
 *
 * Bytes. The café's come from its build, here. Everything else is on the
 * CDN only, so the emit fetches each file through `ASSET_BASE_URL`
 * (`scripts/assets/asset-base.ts`, default https://assets.tahatime.com;
 * about 370 MB, the three tiers of every model) and hashes it, and refuses
 * to write when a file's sha256 differs from the one manual.json records.
 * Like `generate-asset-attribution.ts`, this describes OUR CDN: pointed at
 * another tree it describes that tree, which is useful to read, never to
 * commit.
 *
 * `--check` reads no network (it is part of `validate:content`). It
 * rebuilds the list's keys, sources and licenses, compares every sha256
 * manual.json records and every byte of the café build, checks the shape of
 * each row, and that the file is written as the emit writes it. What it
 * cannot see offline is a CDN file that changed without its manual.json row
 * (or a phone or high tier, which manual.json does not hash): the emit
 * catches that.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MODEL_REGISTRY, modelFilePath, type ModelRow } from '../src/app/shared/config/model-registry.ts';
import { OLD_FURNITURE_ROWS } from '../src/app/shared/config/furniture-old-rows.config.ts';
import { MODEL_TIER_ORDER } from '../src/app/shared/lib/graphics/model-tiers.ts';
import { assetBase } from './assets/asset-base.ts';
import { CAFE_ART_VERSION, buildCafeArt } from './assets/cafe-art.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Where the list is written, app-relative. */
export const OWNED_ART_PATH = 'public/asset-attribution/owned-art.json';
/** The record the rows come from, app-relative. */
export const MANUAL_PATH = 'public/asset-attribution/manual.json';
/** The approved café concept `buildCafeArt` reads, app-relative. */
export const CAFE_SOURCE_DIR = 'docs/design/cafe-art/assets';

/** The terms every row is shared under (owner, 2026-11-25). */
export const OWNED_ART_LICENSE = 'CC BY-NC-SA 4.0';

/** PACKS.md's top-level constants. */
export const OWNED_ART_FORMAT = 'pmd-owned-art';
export const OWNED_ART_SCHEMA = 1;

/** One file of the list: PACKS.md's row, exactly these fields. */
export interface OwnedArtRow {
    readonly key: string;
    readonly bytes: number;
    readonly sha256: string;
    readonly source: string;
    readonly license: string;
}

export interface OwnedArtList {
    readonly format: typeof OWNED_ART_FORMAT;
    readonly schema: typeof OWNED_ART_SCHEMA;
    readonly files: readonly OwnedArtRow[];
}

/** The fields of a manual.json row this reads. */
export interface ManualRow {
    readonly path: string;
    readonly kind: string;
    readonly provenance: string;
    readonly sha256?: string;
}

/**
 * One file the list will carry, before its bytes are read: where its bytes
 * come from (the café build's, or the CDN's), and the sha256 manual.json
 * records for it when it records one.
 */
export interface PlannedFile {
    readonly key: string;
    readonly source: string;
    readonly expectedSha256: string | null;
    readonly local: Uint8Array | null;
}

/** The source line of every café file. */
export const CAFE_SOURCE =
    `Spinda's Café art (feature/cafe/${CAFE_ART_VERSION}/), built by pmd-online's scripts/build-cafe-art.ts ` +
    '(scripts/assets/cafe-art.ts) from the owner-approved concept in docs/design/cafe-art/assets/, made for this ' +
    "project by the project's operator. The room and HUD pieces (tables, stools, the chopping board, plates, pan, " +
    "bin, drying rack, Shuckle juice press, call bell, radio, window, menu board, potted plant, rug, Spinda's " +
    "emblem, the café's front, the dialog panel and the menu buttons) and the timed food frames were made with " +
    'PixelLab (job ids in docs/design/cafe-art/pixellab-ids.md), with crops of feature/district/north-v3.png (the ' +
    "Guild Grounds painting, a conversion of a PMDODump ground map) as the style reference. The rest of the café's " +
    'art (counters, floors, walls, stove, crates, HUD icons) has no generator recorded, and the pieces the build ' +
    "adds (the stove's ember flicker, steam, the mop and bucket, a sconce, the door post, the floor quadrants and " +
    "the runner's joins) are drawn by hand in the concept's palette.";

const GENERATOR = /\b(?:PixelLab|Tripo3D|imagegen)\b/i;
const MADE_BY_OPERATOR = /\b(?:made|generated|drawn|written)\b[^.;]*?\bby (?:the project's |the |an )?operator\b|\boperator-generated\b/i;

/**
 * Whether a manual.json provenance makes the file ours: it names one of the
 * generators the operator used (PixelLab, Tripo3D, imagegen), or says the
 * operator made, generated, drew or wrote it. Mentioning the operator is
 * not enough ("operator ticket #626" on a PMDODump conversion).
 */
export function isOwnedProvenance(provenance: string): boolean {
    return GENERATOR.test(provenance) || MADE_BY_OPERATOR.test(provenance);
}

const SHA256 = /^[0-9a-f]{64}$/;

/** A key's syntax, by PACKS.md's layout rules (the category list aside). */
export function keyProblem(key: string): string | null {
    if (!key) return 'is empty';
    if (key.startsWith('/')) return 'starts with /';
    if (/^[A-Za-z]:/.test(key)) return 'starts with a drive letter';
    if (key.includes('\\')) return 'has a backslash';
    if (/[\u0000-\u001f\u007f]/.test(key)) return 'has a control character';
    if (/[*?]/.test(key)) return 'is a wildcard, not one file';
    const segments = key.split('/');
    if (segments.length < 2) return 'names no file inside a category folder';
    if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) return 'has an empty, . or .. segment';
    return null;
}

/** Registry rows by their CDN path. */
export function registryByPath(registry: Readonly<Record<string, ModelRow>>): Map<string, ModelRow> {
    const byPath = new Map<string, ModelRow>();
    for (const row of Object.values(registry)) {
        const seen = byPath.get(row.path);
        // Two ids on one path must agree on whether it is tiered, or the files differ.
        if (seen && Boolean(seen.tiered) !== Boolean(row.tiered)) {
            throw new Error(`MODEL_REGISTRY has ${row.path} both tiered and untiered`);
        }
        byPath.set(row.path, row);
    }
    return byPath;
}

/**
 * The row a model had that nothing stands any more, for as long as its files
 * are on the CDN and credited in manual.json: a piece of the old furniture, or
 * a starter's tent or house. Every one of them was uploaded in tiers.
 */
export function retiredModel(path: string): ModelRow | undefined {
    const id = /^models\/([a-z0-9_]+)\.glb$/.exec(path)?.[1];
    if (id === undefined || !(Object.hasOwn(OLD_FURNITURE_ROWS, id) || /^house_(tent_[a-z]+|h1s\d\d)$/.test(id))) return undefined;
    return { path, scale: 1, yOffset: 0, status: 'shipped', tiered: true };
}

/**
 * Every file the list carries, in key order. Throws, listing every problem
 * at once, when an owned manual.json row cannot become a pack row: a
 * wildcard, no sha256, a model no registry row ships, a bad or repeated key.
 */
export function planOwnedArt(
    manual: readonly ManualRow[],
    models: ReadonlyMap<string, ModelRow>,
    cafe: ReadonlyMap<string, Uint8Array>,
): PlannedFile[] {
    const planned: PlannedFile[] = [];
    const problems: string[] = [];
    for (const row of manual) {
        if (!isOwnedProvenance(row.provenance)) continue;
        const sha256 = row.sha256 ?? null;
        if (!sha256 || !SHA256.test(sha256)) {
            problems.push(`${row.path}: manual.json records no sha256 for it`);
            continue;
        }
        if (row.kind !== 'model') {
            planned.push({ key: row.path, source: row.provenance, expectedSha256: sha256, local: null });
            continue;
        }
        const model = models.get(row.path) ?? retiredModel(row.path);
        if (!model) {
            problems.push(`${row.path}: no MODEL_REGISTRY row ships this path, so its files are unknown`);
            continue;
        }
        if (!model.tiered) {
            planned.push({ key: row.path, source: row.provenance, expectedSha256: sha256, local: null });
            continue;
        }
        for (const tier of MODEL_TIER_ORDER) {
            planned.push({
                key: modelFilePath(model, tier),
                source: `${row.provenance} This file is the ${tier} tier of manual.json's ${row.path}.`,
                expectedSha256: tier === 'desktop' ? sha256 : null,
                local: null,
            });
        }
    }
    for (const [key, bytes] of cafe) planned.push({ key, source: CAFE_SOURCE, expectedSha256: null, local: bytes });

    const seen = new Map<string, string>();
    for (const file of planned) {
        const problem = keyProblem(file.key);
        if (problem) problems.push(`${file.key}: the key ${problem}`);
        const folded = file.key.toLowerCase();
        const other = seen.get(folded);
        if (other !== undefined) {
            problems.push(other === file.key ? `${file.key}: listed twice` : `${file.key}: differs from ${other} only in case`);
        }
        seen.set(folded, file.key);
    }
    if (problems.length) throw new Error(`The owned-art list cannot be planned:\n  ${problems.join('\n  ')}`);
    return planned.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function sha256Hex(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
}

/** The list as the emit writes it, and as PACKS.md's `pack build` writes a manifest. */
export function serializeOwnedArt(list: OwnedArtList): string {
    return `${JSON.stringify(list, null, 2)}\n`;
}

/**
 * The list from the planned files and each one's bytes. Throws, listing
 * every mismatch, when a file's sha256 is not the one manual.json records.
 */
export function buildOwnedArtList(planned: readonly PlannedFile[], bytesOf: ReadonlyMap<string, Uint8Array>): OwnedArtList {
    const problems: string[] = [];
    const files = planned.map(file => {
        const bytes = file.local ?? bytesOf.get(file.key);
        if (!bytes) {
            problems.push(`${file.key}: no bytes`);
            return null;
        }
        const sha256 = sha256Hex(bytes);
        if (file.expectedSha256 && sha256 !== file.expectedSha256) {
            problems.push(`${file.key}: sha256 ${sha256}, but manual.json records ${file.expectedSha256}`);
        }
        return { key: file.key, bytes: bytes.byteLength, sha256, source: file.source, license: OWNED_ART_LICENSE };
    });
    if (problems.length) throw new Error(`The owned-art list was not written:\n  ${problems.join('\n  ')}`);
    return { format: OWNED_ART_FORMAT, schema: OWNED_ART_SCHEMA, files: files.filter(row => row !== null) };
}

const ROW_FIELDS = ['key', 'bytes', 'sha256', 'source', 'license'];
const TOP_FIELDS = ['format', 'schema', 'files'];

/**
 * Every way `text`, the committed list, differs from what the emit would
 * write for `planned`, without reading the network: the keys, sources and
 * licenses, the shape PACKS.md allows, every sha256 manual.json records,
 * every café file's bytes, and the file's own formatting. Empty when it is
 * up to date.
 */
export function checkOwnedArtList(text: string, planned: readonly PlannedFile[]): string[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        return [`not JSON: ${error instanceof Error ? error.message : String(error)}`];
    }
    const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
    if (!record(parsed)) return ['not a JSON object'];
    const problems: string[] = [];
    const extraTop = Object.keys(parsed).filter(field => !TOP_FIELDS.includes(field));
    if (extraTop.length) problems.push(`fields PACKS.md does not allow: ${extraTop.join(', ')}`);
    if (parsed['format'] !== OWNED_ART_FORMAT) problems.push(`format is not "${OWNED_ART_FORMAT}"`);
    if (parsed['schema'] !== OWNED_ART_SCHEMA) problems.push(`schema is not ${OWNED_ART_SCHEMA}`);
    const files = parsed['files'];
    if (!Array.isArray(files)) return [...problems, 'files is not an array'];

    const want = new Map(planned.map(file => [file.key, file]));
    const have = new Set<string>();
    const rows: OwnedArtRow[] = [];
    for (const [index, row] of files.entries()) {
        if (!record(row) || typeof row['key'] !== 'string') {
            problems.push(`files[${index}] has no key`);
            continue;
        }
        const key = row['key'];
        const extra = Object.keys(row).filter(field => !ROW_FIELDS.includes(field));
        if (extra.length) problems.push(`${key}: fields PACKS.md does not allow: ${extra.join(', ')}`);
        const { bytes, sha256, source, license } = row;
        if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0) problems.push(`${key}: bytes is not a whole number >= 0`);
        if (typeof sha256 !== 'string' || !SHA256.test(sha256)) problems.push(`${key}: sha256 is not 64 lowercase hex digits`);
        if (have.has(key)) problems.push(`${key}: listed twice`);
        have.add(key);
        const file = want.get(key);
        if (!file) {
            problems.push(`${key}: not an owned file any more`);
            continue;
        }
        if (source !== file.source) problems.push(`${key}: source differs from its manual.json provenance`);
        if (license !== OWNED_ART_LICENSE) problems.push(`${key}: license is not "${OWNED_ART_LICENSE}"`);
        if (file.expectedSha256 && sha256 !== file.expectedSha256) problems.push(`${key}: sha256 differs from manual.json's ${file.expectedSha256}`);
        if (file.local && (bytes !== file.local.byteLength || sha256 !== sha256Hex(file.local))) problems.push(`${key}: differs from the café build`);
        rows.push(row as unknown as OwnedArtRow);
    }
    for (const key of want.keys()) if (!have.has(key)) problems.push(`${key}: missing`);
    if (!problems.length && text !== serializeOwnedArt({ format: OWNED_ART_FORMAT, schema: OWNED_ART_SCHEMA, files: rows })) {
        problems.push('not written as the emit writes it (two-space JSON, these fields in this order, a final newline)');
    }
    if (!problems.length && rows.some((row, index) => index > 0 && rows[index - 1].key >= row.key)) problems.push('rows are not sorted by key');
    return problems;
}

/** Fetch one CDN file, retrying a 429, a 5xx or a network failure. */
async function fetchBytes(url: string): Promise<Uint8Array> {
    let last = '';
    for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt) await new Promise(done => setTimeout(done, 1000 * attempt));
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
            if (response.ok) return new Uint8Array(await response.arrayBuffer());
            last = `HTTP ${response.status}`;
            if (response.status !== 429 && response.status < 500) break;
        } catch (error) {
            last = error instanceof Error ? error.message : String(error);
        }
    }
    throw new Error(`${url}: ${last}`);
}

async function fetchAll(base: string, keys: readonly string[], concurrency = 8): Promise<Map<string, Uint8Array>> {
    const out = new Map<string, Uint8Array>();
    const failures: string[] = [];
    let next = 0;
    let done = 0;
    const worker = async () => {
        while (next < keys.length) {
            const key = keys[next++];
            try {
                out.set(key, await fetchBytes(`${base}/${key}`));
            } catch (error) {
                failures.push(error instanceof Error ? error.message : String(error));
            }
            if (++done % 100 === 0) console.error(`  ${done}/${keys.length} fetched`);
        }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    if (failures.length) throw new Error(`The owned-art list was not written; ${failures.length} file(s) could not be read:\n  ${failures.join('\n  ')}`);
    return out;
}

/** The plan from the repository as it stands. */
export function planFromRepo(app = APP): PlannedFile[] {
    const manual = JSON.parse(readFileSync(join(app, MANUAL_PATH), 'utf8')) as { assets: ManualRow[] };
    const cafe = buildCafeArt(name => readFileSync(join(app, CAFE_SOURCE_DIR, `${name}.png`)));
    return planOwnedArt(manual.assets, registryByPath(MODEL_REGISTRY), cafe);
}

export async function run(argv: readonly string[]): Promise<number> {
    const planned = planFromRepo();
    const out = join(APP, OWNED_ART_PATH);
    if (argv.includes('--check')) {
        let text = '';
        try {
            text = readFileSync(out, 'utf8');
        } catch {
            console.error(`${OWNED_ART_PATH} is missing (run pnpm run emit:owned-art).`);
            return 1;
        }
        const problems = checkOwnedArtList(text, planned);
        if (problems.length) {
            console.error(`${OWNED_ART_PATH} is out of date (run pnpm run emit:owned-art):\n  ${problems.join('\n  ')}`);
            return 1;
        }
        console.log(`Owned-art list up to date (${planned.length} files).`);
        return 0;
    }
    const base = assetBase();
    const remote = planned.filter(file => !file.local).map(file => file.key);
    console.error(`Fetching ${remote.length} file(s) from ${base} …`);
    const list = buildOwnedArtList(planned, await fetchAll(base, remote));
    writeFileSync(out, serializeOwnedArt(list));
    const total = list.files.reduce((sum, row) => sum + row.bytes, 0);
    console.log(`Wrote ${OWNED_ART_PATH}: ${list.files.length} files, ${(total / 2 ** 20).toFixed(1)} MiB.`);
    return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    run(process.argv.slice(2)).then(
        code => process.exit(code),
        (error: unknown) => {
            console.error(error instanceof Error ? error.message : error);
            process.exit(1);
        },
    );
}
