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
 *    `rotatedTexture`, `turnaround`), every story prop (`STORY_PROPS`), and the square's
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
 * It also reports the reverse: files the host's own manifests, `public/maps/`
 * and `cdn-keys.json` name and nothing in the game asks for any more
 * (`scripts/assets/unused-assets.ts`), against the list in
 * `scripts/assets/unused-assets.json`. A new one is a warning, not a failure:
 * it costs storage and breaks nothing. A listed file the game asks for again
 * IS a failure, because that list is what the owner deletes from. This
 * script deletes nothing.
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
 *                                           (the offline list the unit check reads) and
 *                                           scripts/assets/unused-assets.json (new unused files
 *                                           in, deleted ones out; each listed file is HEAD-checked)
 * Env: ASSET_BASE_URL (what `--base` overrides), SKIP_CDN=1 to skip.
 * Part of `validate:content`, so the deploy runs it.
 *
 * Requests go through `scripts/assets/cdn-retry.ts`: a 429 from the CDN's
 * rate limit is waited out, and a path that never got an answer fails as
 * "not checked", never as missing. Such a path keeps its `cdn-keys.json` row,
 * and `--write` refuses to run on a sweep that has one.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FURNITURE_PIECES, getFurnitureDef } from '../src/app/shared/config/furniture-registry.ts';
import { MODEL_REGISTRY, type ModelRow } from '../src/app/shared/config/model-registry.ts';
import { DUNGEON_REGISTRY } from '../src/app/shared/config/dungeon-registry.ts';
import { STORY_RUNS } from '../src/app/features/story/config/story-runs.config.ts';
import { STORY_PROPS } from '../src/app/features/story/scenes/story-backdrops.ts';
import { CRACKED_BELL_SHEET, OLD_WELL_STAND_IN, oldWellSheet } from '../src/app/features/town/scenes/hub-world/square-old-well.ts';
import { modelFilePath } from '../src/app/shared/config/model-registry.ts';
import { assetBase, resolveAssetBase } from './assets/asset-base.ts';
import { defaultCdnClient, describeAnswer, isUnchecked, type CdnAnswer } from './assets/cdn-retry.ts';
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

import {
    NEW_GROUP_ID,
    UNUSED_LIST_PATH,
    clientNames,
    describeSize,
    listedFiles,
    readPublicMaps,
    readUnusedList,
    serializeUnusedList,
    sheetFiles,
    unusedModels,
    unusedSheets,
    updateUnusedList,
    type HostSheet,
    type PublicMaps,
} from './assets/unused-assets.ts';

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

/**
 * One client for the run, so a 429 pauses every worker at once. A 404 is an
 * answer at once here (a pending upload is expected to give one); a 409 or a
 * 5xx is retried, since the CDN gives them at random under a sweep.
 */
const cdn = defaultCdnClient({ confirmMisses: false, timeoutMs: 20_000 });

async function head(url: string): Promise<CdnAnswer<Response>> {
    return cdn.request(url);
}

async function json(url: string): Promise<unknown> {
    const answer = await cdn.request(url, 'GET');
    if (answer.kind !== 'ok') throw new Error(`${url}: ${describeAnswer(answer)}`);
    return answer.response.json();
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

/** The Tiled maps in public/maps that something loads: every CDN image their tilesets and image layers name. */
function mapImages(publicDir: string, maps: PublicMaps): Probe[] {
    const dir = join(publicDir, 'maps');
    const probes: Probe[] = [];
    for (const name of readdirSync(dir).filter(file => file.endsWith('.json')).sort()) {
        if (maps.unloaded.includes(`public/maps/${name}`)) continue;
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
    for (const { id, baseTexture } of FURNITURE_PIECES) {
        const def = getFurnitureDef(id);
        for (const texture of [baseTexture, def?.rotatedTexture, def?.turnaround?.sheet]) {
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
    const sources = clientSourceFiles(paths.src);
    const scan = scanAssetRefs(sources, APP, siteRootsOf(paths.publicDir));
    const names = clientNames(sources);
    const maps = readPublicMaps(paths.publicDir, names);
    const failures: string[] = [];
    const pendingSeen: string[] = [];

    // Site paths: on disk always; at the live site when asked.
    const siteProblems = findAssetRefProblems(scan.refs, new Set(), paths.publicDir, {}).missingOnSite;
    for (const ref of siteProblems) failures.push(`site  ${ref.key}  (${ref.at}): not a file under public/`);
    if (site) {
        const siteKeys = [...new Set(scan.refs.filter(ref => ref.where === 'site').map(ref => ref.key))];
        const answers = await mapLimit(siteKeys, 8, key => head(`${site}/${key}`));
        siteKeys.forEach((key, i) => {
            if (answers[i].kind !== 'ok') failures.push(`site  ${key}: ${describeAnswer(answers[i])} at ${site}`);
        });
    }

    // Manifests the client reads before it asks for a model or an object sheet.
    const modelManifest = (await json(`${base}/models/manifest.json`)) as { models: Record<string, Record<string, number>> };
    const objectsManifest = (await json(`${base}/objects/manifest.json`)) as { sheets: HostSheet[] };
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
    [...objectProbes(), ...models.probes, ...tilesetProbes(), ...mapImages(paths.publicDir, maps), ...battleProbes].forEach(add);

    const answers = await mapLimit(probes, 12, probe => head(`${base}/${probe.key}`));
    const live = new Set<string>();
    /** Paths with no answer (a 429 past every wait, a 5xx, the network): neither live nor missing. */
    const unchecked = new Set<string>();
    probes.forEach((probe, i) => {
        const answer = answers[i];
        const pending = Object.hasOwn(PENDING_UPLOAD, probe.key);
        if (answer.kind === 'ok') {
            live.add(probe.key);
            if (pending) failures.push(`${probe.group}  ${probe.key}: answers ${answer.status} now; take it off PENDING_UPLOAD (scripts/assets/asset-refs.ts)`);
        } else if (isUnchecked(answer)) {
            unchecked.add(probe.key);
            failures.push(`${probe.group}  ${probe.key}: ${describeAnswer(answer)}  (${probe.why})`);
        } else if (pending) {
            pendingSeen.push(`${probe.group}  ${probe.key}: ${describeAnswer(answer)} (${PENDING_UPLOAD[probe.key]})`);
        } else {
            failures.push(`${probe.group}  ${probe.key}: ${describeAnswer(answer)}  (${probe.why})`);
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

    // ── The reverse: what is there and nothing asks for ──
    const listed = readCdnKeyList(paths.keyList).keys;
    const unusedPath = join(APP, UNUSED_LIST_PATH);
    const unusedList = readUnusedList(unusedPath);
    const held = listedFiles(unusedList, 'host');
    const unusedNow = new Set([
        ...unusedSheets(objectsManifest.sheets, names, maps).flatMap(sheetFiles),
        ...unusedModels(Object.keys(modelManifest.models)).flatMap(id => Object.keys(modelManifest.models[id]).map(tier => `models/${id}.${tier}.glb`)),
        ...maps.paintings,
        ...listed.filter(key => !seen.has(key)),
    ]);
    for (const key of [...unusedNow]) if (seen.has(key)) unusedNow.delete(key);
    for (const key of held.keys()) {
        if (seen.has(key)) failures.push(`unused-assets.json  ${key}: listed as unused, and the game asks for it; take it off the list`);
    }
    const unlisted = [...unusedNow].filter(key => !held.has(key)).sort();
    console.log(`\nOn the host and asked for by nothing: ${describeSize(held.values())} on ${UNUSED_LIST_PATH} (nothing is deleted without the owner's yes)`);
    for (const group of unusedList.groups.filter(row => row.where === 'host')) {
        console.log(`  · ${group.title}: ${describeSize(Object.values(group.files))}`);
    }
    if (unlisted.length > 0 && !write) {
        console.log(`::warning title=pmd-online unused assets::${unlisted.length} file(s) on the asset host lost their last user and are not listed yet; run \`pnpm run audit:asset-refs -- --write\``);
        for (const key of unlisted) console.log(`  + ${key}`);
    }

    if (write && unchecked.size > 0) {
        // A key that only went unanswered would drop off the list as if the CDN had lost it.
        failures.push(`--write: ${unchecked.size} path(s) not checked, so ${paths.keyList} was left as it is; run it again`);
    } else if (write) {
        const cdnKeys = [...new Set(scan.refs.filter(ref => ref.where === 'cdn' && live.has(ref.key)).map(ref => ref.key))];
        const today = new Date().toISOString().slice(0, 10);
        // The unused list first: a key that leaves the key list is only known from it.
        if (await writeUnusedList(base, today, [...new Set([...held.keys(), ...unusedNow])])) {
            writeFileSync(paths.keyList, serializeCdnKeyList({ checkedOn: today, base, keys: cdnKeys }));
            console.log(`wrote ${paths.keyList}: ${cdnKeys.length} keys that answered 200`);
        }
    } else {
        // The offline list must not hold a key the CDN no longer has.
        for (const key of listed) {
            if (seen.has(key) && !live.has(key) && !unchecked.has(key)) failures.push(`cdn-keys.json  ${key}: listed, but the CDN no longer answers 200`);
        }
    }

    /** HEAD every unused file for its size today; one that is gone leaves the list, one with no answer stops the write. False when nothing was written. */
    async function writeUnusedList(hostBase: string, checkedOn: string, keys: readonly string[]): Promise<boolean> {
        const found = new Map<string, number>();
        const leave = new Set<string>();
        const silent: string[] = [];
        const sizes = await mapLimit(keys, 12, key => head(`${hostBase}/${key}`));
        sizes.forEach((answer, i) => {
            const key = keys[i];
            if (answer.kind === 'ok') {
                const bytes = Number(answer.response.headers.get('content-length'));
                if (bytes > 0 && !seen.has(key)) found.set(key, bytes);
            } else if (isUnchecked(answer)) silent.push(key);
            else leave.add(key);
        });
        for (const key of keys) if (seen.has(key)) leave.add(key);
        if (silent.length > 0) {
            failures.push(`--write: ${silent.length} unused file(s) not checked, so both lists were left as they are; run it again`);
            return false;
        }
        const next = updateUnusedList(unusedList, found, leave, { checkedOn, base: hostBase });
        writeFileSync(unusedPath, serializeUnusedList(next));
        const fresh = Object.keys(next.groups.find(group => group.id === NEW_GROUP_ID)?.files ?? {});
        console.log(`wrote ${unusedPath}: ${describeSize(listedFiles(next, 'host').values())}, ${leave.size} taken off`);
        if (fresh.length > 0) console.log(`  ${fresh.length} under "${NEW_GROUP_ID}": say what they were and what used them last, in a group of their own`);
        return true;
    }

    if (failures.length > 0) {
        console.error(`\n✗ ${failures.length} asset path(s) the client asks for are missing or could not be checked:`);
        for (const line of failures) console.error(`  ✗ ${line}`);
        process.exit(1);
    }
    console.log('\n✓ every path the client asks for answered 200 (or is pending upload)');
}

await main();
