/**
 * Asset reference audit: HEAD every path the client asks the asset CDN for,
 * at a base URL you pick, and fail on any that does not answer 200.
 *
 * Why. On 2026-11-28 the owner found asset keys answering 404 in production
 * that no gate had noticed, because every one of them had a fallback in the
 * app (`scripts/assets/asset-refs.ts` has the story). This is the gate.
 *
 * What it asks for, each group read from the code the client runs:
 *
 *  - static: every full path the client names in its source
 *    (`scanAssetRefs`: string literals and resolvable template literals
 *    under a CDN root, comments and `shipped: false` rows left out);
 *  - objects: every furniture piece's sheet (`baseTexture`,
 *    `rotatedTexture`), every story prop (`STORY_PROPS`), and the square's
 *    old well and cracked bell, which load through `objects/manifest.json`
 *    (`objectSheetFor`), so for those the manifest must list them too;
 *  - models: every `shipped` row of `MODEL_REGISTRY`: a tiered row must be
 *    in `models/manifest.json` and each tier the manifest lists must answer;
 *    an untiered row's one file must answer. Placeholder rows ask for
 *    nothing and are skipped;
 *  - tilesets: every dungeon's and story run's `tilesets/<name>/
 *    dungeon-atlas.png` and `.json` (a run's `fallbackTileset` too);
 *  - maps: every CDN image a Tiled map in `public/maps/` names;
 *  - battle: every battle sound's MP3 (`BATTLE_SFX_KEYS`, through the
 *    game's own `battleSfxPath`), whose path `BattleSfxService` builds at
 *    run time.
 *
 * Paths on `PENDING_UPLOAD` (asked for today, staged on the owner's machine,
 * waiting on an upload only the owner can run) are reported as pending and do
 * not fail the run; one that answers 200 fails it, so the list only shrinks.
 * Site paths (a folder of `public/`) are checked on disk, and also by HEAD
 * when `--site <url>` is given.
 *
 * What it cannot see: a path built at run time from data no registry here
 * lists (a peer's species, a manifest's own entries: those are
 * `audit-item-assets.ts` and `validate-dungeon-registry.ts`), and whether a
 * file that answers 200 is the RIGHT file.
 *
 * Run (from apps/pmd-online):
 *   pnpm run audit:asset-refs                              the default CDN
 *   pnpm run audit:asset-refs -- --base http://localhost:8788
 *   pnpm run audit:asset-refs -- --site https://pmd-online.com
 *   pnpm run audit:asset-refs -- --write    also rewrite scripts/assets/cdn-keys.json
 *                                           (the offline list the unit check reads)
 * Env: ASSET_BASE_URL (what `--base` overrides), SKIP_CDN=1 to skip.
 * Part of `validate:content`, so the deploy runs it.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FURNITURE_REGISTRY } from '../src/app/shared/config/furniture-registry.ts';
import { MODEL_REGISTRY, type ModelRow } from '../src/app/shared/config/model-registry.ts';
import { DUNGEON_REGISTRY } from '../src/app/shared/config/dungeon-registry.ts';
import { STORY_RUNS } from '../src/app/features/story/config/story-runs.config.ts';
import { STORY_PROPS } from '../src/app/features/story/scenes/story-backdrops.ts';
import { CRACKED_BELL_SHEET, OLD_WELL_STAND_IN, oldWellSheet } from '../src/app/features/town/scenes/hub-world/square-old-well.ts';
import { modelFilePath } from '../src/app/shared/config/model-registry.ts';
import { assetBase, resolveAssetBase } from './assets/asset-base.ts';
import { battleSfxPath } from '../src/app/shared/config/sfx-paths.config.ts';
import { BATTLE_SFX_KEYS } from '../src/app/shared/config/battle-sfx-keys.ts';
import {
    PENDING_UPLOAD,
    appPaths,
    clientSourceFiles,
    findAssetRefProblems,
    readCdnKeyList,
    scanAssetRefs,
    serializeCdnKeyList,
    siteRootsOf,
} from './assets/asset-refs.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

/** One path to ask for, and why. */
interface Probe {
    readonly key: string;
    readonly group: 'static' | 'objects' | 'models' | 'tilesets' | 'maps' | 'battle';
    readonly why: string;
}

function argValue(args: readonly string[], flag: string): string | undefined {
    const at = args.indexOf(flag);
    return at >= 0 ? args[at + 1] : undefined;
}

/** HEAD with retries, as validate-boot-assets.ts: only a miss that repeats counts. Returns the last status, 0 for a network error. */
async function head(url: string): Promise<number> {
    let status = 0;
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 500 * attempt));
        try {
            const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20_000) });
            status = response.status;
            if (response.ok) return status;
            // A 404 is an answer. A 409 or 429 is not: the CDN gives them at random under a sweep.
            if (status < 500 && status !== 409 && status !== 429) return status;
        } catch {
            status = 0;
        }
    }
    return status;
}

async function json(url: string): Promise<unknown> {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json();
}

/** At most `limit` requests in flight: the CDN rate-limits a wide sweep, which reads as false misses. */
async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const out = new Array<R>(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const at = next++;
            out[at] = await fn(items[at]);
        }
    });
    await Promise.all(workers);
    return out;
}

/** The Tiled maps in public/maps: every CDN image their tilesets and image layers name. */
function mapImages(publicDir: string): Probe[] {
    const dir = join(publicDir, 'maps');
    const probes: Probe[] = [];
    for (const name of readdirSync(dir).filter(file => file.endsWith('.json')).sort()) {
        const map: unknown = JSON.parse(readFileSync(join(dir, name), 'utf8'));
        const found = new Set<string>();
        const walk = (node: unknown): void => {
            if (Array.isArray(node)) node.forEach(walk);
            else if (node && typeof node === 'object') {
                for (const [field, value] of Object.entries(node)) {
                    if (field === 'image' && typeof value === 'string' && /^[a-z]+\//.test(value)) found.add(value);
                    else walk(value);
                }
            }
        };
        walk(map);
        for (const key of found) probes.push({ key, group: 'maps', why: `public/maps/${name}` });
    }
    return probes;
}

function modelProbes(manifest: Readonly<Record<string, Readonly<Record<string, number>>>>): { probes: Probe[]; unlisted: string[] } {
    const probes: Probe[] = [];
    const unlisted: string[] = [];
    for (const [id, row] of Object.entries(MODEL_REGISTRY) as [string, ModelRow][]) {
        if (row.status !== 'shipped') continue;
        if (!row.tiered) {
            probes.push({ key: row.path, group: 'models', why: `MODEL_REGISTRY.${id} (untiered)` });
            continue;
        }
        const tiers = manifest[id];
        if (!tiers) {
            unlisted.push(id);
            continue;
        }
        for (const tier of Object.keys(tiers) as ('phone' | 'desktop' | 'high')[]) {
            probes.push({ key: modelFilePath(row, tier), group: 'models', why: `MODEL_REGISTRY.${id} (${tier}, models/manifest.json)` });
        }
    }
    return { probes, unlisted };
}

function objectProbes(): Probe[] {
    const probes: Probe[] = [];
    for (const [id, def] of Object.entries(FURNITURE_REGISTRY)) {
        for (const texture of [def.baseTexture, def.rotatedTexture]) {
            if (texture) probes.push({ key: `objects/${texture}.png`, group: 'objects', why: `furniture ${id}` });
        }
    }
    for (const [prop, sheet] of Object.entries(STORY_PROPS)) {
        probes.push({ key: `objects/${sheet}.png`, group: 'objects', why: `STORY_PROPS.${prop}` });
    }
    return probes;
}

function tilesetProbes(): Probe[] {
    const probes: Probe[] = [];
    const add = (tileset: string, why: string): void => {
        for (const ext of ['png', 'json']) probes.push({ key: `tilesets/${tileset}/dungeon-atlas.${ext}`, group: 'tilesets', why });
    };
    for (const def of DUNGEON_REGISTRY) add(def.tileset, `dungeon ${def.id}`);
    for (const [id, run] of Object.entries(STORY_RUNS)) {
        add(run.def.tileset, `story run ${id}`);
        if (run.fallbackTileset) add(run.fallbackTileset, `story run ${id} (fallback)`);
    }
    return probes;
}

/** The manifest's rule for a sheet `objectSheetFor` loads by bare name. */
function inObjectsManifest(names: ReadonlySet<string>, name: string): boolean {
    return [name, `${name}.Flip`, `${name}.None`].some(key => names.has(key));
}

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const baseFlag = argValue(args, '--base');
    const base = baseFlag ? resolveAssetBase({ ASSET_BASE_URL: baseFlag }).url : assetBase({ script: 'audit-asset-refs' });
    if (baseFlag) console.error(`[audit-asset-refs] asset tree: ${base} (from --base)`);
    const site = argValue(args, '--site')?.replace(/\/+$/, '');
    const write = args.includes('--write');

    if (process.env['SKIP_CDN'] === '1') {
        console.log('SKIP_CDN=1 — skipping asset reference HEAD checks');
        return;
    }

    const paths = appPaths(APP);
    const scan = scanAssetRefs(clientSourceFiles(paths.src), APP, siteRootsOf(paths.publicDir));
    const failures: string[] = [];
    const pendingSeen: string[] = [];

    // Site paths: on disk always; at the live site when asked.
    const siteProblems = findAssetRefProblems(scan.refs, new Set(), paths.publicDir, {}).missingOnSite;
    for (const ref of siteProblems) failures.push(`site  ${ref.key}  (${ref.at}): not a file under public/`);
    if (site) {
        const siteKeys = [...new Set(scan.refs.filter(ref => ref.where === 'site').map(ref => ref.key))];
        const statuses = await mapLimit(siteKeys, 8, key => head(`${site}/${key}`));
        siteKeys.forEach((key, i) => {
            if (statuses[i] !== 200) failures.push(`site  ${key}: ${statuses[i] || 'no answer'} at ${site}`);
        });
    }

    // Manifests the client reads before it asks for a model or an object sheet.
    const modelManifest = (await json(`${base}/models/manifest.json`)) as { models: Record<string, Record<string, number>> };
    const objectsManifest = (await json(`${base}/objects/manifest.json`)) as { sheets: { key: string }[] };
    const objectNames = new Set(objectsManifest.sheets.map(sheet => sheet.key));
    const models = modelProbes(modelManifest.models);
    for (const id of models.unlisted) {
        failures.push(`models  ${id}: shipped in MODEL_REGISTRY, missing from models/manifest.json (the view falls back to its placeholder)`);
    }
    const manifestChecked = new Set<string>();
    for (const sheet of [oldWellSheet('remembered'), oldWellSheet('gray'), OLD_WELL_STAND_IN.sheet, CRACKED_BELL_SHEET]) {
        const key = `objects/${sheet}.None.png`;
        manifestChecked.add(key);
        if (inObjectsManifest(objectNames, sheet)) continue;
        if (Object.hasOwn(PENDING_UPLOAD, key)) pendingSeen.push(`objects  ${sheet}: not in objects/manifest.json (${PENDING_UPLOAD[key]})`);
        else failures.push(`objects  ${sheet}: not in objects/manifest.json (the square draws nothing for it)`);
    }

    const probes: Probe[] = [];
    const seen = new Set<string>();
    const add = (probe: Probe): void => {
        if (seen.has(probe.key)) return;
        seen.add(probe.key);
        probes.push(probe);
    };
    for (const ref of scan.refs) if (ref.where === 'cdn') add({ key: ref.key, group: 'static', why: ref.at });
    const battleProbes = BATTLE_SFX_KEYS.map(
        (key): Probe => ({ key: battleSfxPath(key), group: 'battle', why: 'BATTLE_SFX_KEYS (src/app/shared/config/battle-sfx-keys.ts)' }),
    );
    [...objectProbes(), ...models.probes, ...tilesetProbes(), ...mapImages(paths.publicDir), ...battleProbes].forEach(add);

    const statuses = await mapLimit(probes, 12, probe => head(`${base}/${probe.key}`));
    const live = new Set<string>();
    probes.forEach((probe, i) => {
        const status = statuses[i];
        const pending = Object.hasOwn(PENDING_UPLOAD, probe.key);
        if (status === 200) {
            live.add(probe.key);
            if (pending) failures.push(`${probe.group}  ${probe.key}: answers 200 now; take it off PENDING_UPLOAD (scripts/assets/asset-refs.ts)`);
        } else if (pending) {
            pendingSeen.push(`${probe.group}  ${probe.key}: ${status || 'no answer'} (${PENDING_UPLOAD[probe.key]})`);
        } else {
            failures.push(`${probe.group}  ${probe.key}: ${status || 'no answer'}  (${probe.why})`);
        }
    });

    for (const key of Object.keys(PENDING_UPLOAD)) {
        if (!seen.has(key) && !manifestChecked.has(key)) failures.push(`PENDING_UPLOAD  ${key}: nothing asks for it any more; remove it`);
    }

    const counts = new Map<string, number>();
    for (const probe of probes) counts.set(probe.group, (counts.get(probe.group) ?? 0) + 1);
    console.log(
        `[audit-asset-refs] ${probes.length} paths HEAD-checked at ${base} (${[...counts].map(([g, n]) => `${g} ${n}`).join(', ')}); ` +
            `${scan.dynamic} run-time templates and ${scan.unshipped.length} unshipped keys not asked for`,
    );
    if (pendingSeen.length > 0) {
        console.log(`\nWaiting on the owner's upload (${pendingSeen.length}, not a failure):`);
        for (const line of pendingSeen) console.log(`  … ${line}`);
    }

    if (write) {
        const cdnKeys = [...new Set(scan.refs.filter(ref => ref.where === 'cdn' && live.has(ref.key)).map(ref => ref.key))];
        const today = new Date().toISOString().slice(0, 10);
        writeFileSync(paths.keyList, serializeCdnKeyList({ checkedOn: today, base, keys: cdnKeys }));
        console.log(`\nwrote ${paths.keyList}: ${cdnKeys.length} keys that answered 200`);
    } else {
        // The offline list must not hold a key the CDN no longer has.
        const listed = readCdnKeyList(paths.keyList).keys;
        for (const key of listed) {
            if (seen.has(key) && !live.has(key)) failures.push(`cdn-keys.json  ${key}: listed, but the CDN no longer answers 200`);
        }
    }

    if (failures.length > 0) {
        console.error(`\n✗ ${failures.length} asset path(s) the client asks for are missing:`);
        for (const line of failures) console.error(`  ✗ ${line}`);
        process.exit(1);
    }
    console.log('\n✓ every path the client asks for answered 200 (or is pending upload)');
}

await main();
