/**
 * The species portrait snapshot for the static wiki pages (#5123, ticket
 * wiki-dex).
 *
 * The static Pokémon and dungeon pages show each species' portrait straight
 * from the CDN (allowed by the CSP's img-src). In the game a portrait's URL
 * needs that species' CDN manifest, and the site build must stay offline and
 * deterministic, so this script asks the manifests once and commits the
 * answer:
 *
 *   scripts/site-pages/data/species-portraits.json
 *   { "$generator": "…", "<species>": "portraits/<dex4>/<variant path>/<Trait>.png" | null, … }
 *
 * Keys are the species names exactly as the sources spell them (`Fomantis`,
 * `Squawkabilly-Blue`), sorted by code unit; a path is relative to the asset
 * base. Null means the game would show its "?" too: a species the dex does
 * not know, no portrait manifest (a 404), or no asked-for variant with a
 * face.
 *
 * WHICH species: every species the static pages can show, which is
 * `siteSpecies()` below: the dungeon spawn tables, every `DUNGEON_REGISTRY`
 * boss, and every story partner candidate.
 *
 * WHICH file: exactly the game's rule, imported rather than copied:
 * `portraitVariantsFor` (the forme's variant, then the base form's) and
 * `pickStaticPortrait` (the first of those the manifest has, its `Normal`
 * face else its first), with `portraitAssetPath` building the path the
 * loader requests. Never portrait 0000, the Substitute's placeholder.
 *
 * Run (needs the CDN, or the tree `ASSET_BASE_URL` names):
 *   pnpm run generate:site-portraits
 * then commit the JSON. `generate-site-portraits.spec.ts` fails offline when
 * a source gains a species the snapshot has no row for.
 *
 * A network error or a 5xx after retries stops the run and writes nothing:
 * only a 404 is a null row, so a flaky link never commits missing art.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { DUNGEON_SPAWN_TABLES } from '../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { PARTNER_CANDIDATES } from '../src/app/features/story/config/partner-registry.ts';
import { DUNGEON_REGISTRY } from '../src/app/shared/config/dungeon-registry.ts';
import { portraitVariantsFor } from '../src/app/shared/lib/pokemon-data/pmd-portrait.ts';
import type { PortraitManifest } from '../src/app/shared/lib/portraits/portrait-manifest.ts';
import { pickStaticPortrait, portraitAssetPath } from '../src/app/shared/lib/portraits/portrait-pick.ts';
import { assetBase } from './assets/asset-base.ts';

export const SNAPSHOT_FILE = join(
    dirname(fileURLToPath(import.meta.url)),
    'site-pages/data/species-portraits.json',
);

/** The header field, first in the file; no species name starts with `$`. */
export const GENERATOR_FIELD = '$generator';
export const GENERATOR_NOTE =
    'scripts/generate-site-portraits.ts (pnpm run generate:site-portraits): regenerate, never hand-edit';

/** The Substitute's portrait directory, a placeholder Bulbasaur: never a row. */
const SUBSTITUTE_DEX = '0000';

const CONCURRENCY = 16;
const RETRIES = 3;

/** One species row: a relative portrait path, or null for the caller's "?". */
export type PortraitRow = string | null;

/** Every species a static page can show, deduped and sorted by code unit. */
export function siteSpecies(): string[] {
    const all = new Set<string>();
    for (const table of Object.values(DUNGEON_SPAWN_TABLES)) {
        for (const entry of table) all.add(entry.species);
    }
    for (const dungeon of DUNGEON_REGISTRY) all.add(dungeon.boss.species);
    for (const partner of PARTNER_CANDIDATES) all.add(partner);
    return [...all].sort(byCodeUnit);
}

function byCodeUnit(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

export interface SnapshotDeps {
    /** The asset tree's base URL, no trailing slash. */
    base: string;
    fetch: (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
    write: (path: string, text: string) => void;
    log: (line: string) => void;
    /** Waits between retries; a spec passes one that does not. */
    sleep: (ms: number) => Promise<void>;
}

/** A dex directory's manifest, null on a 404; anything else unanswered throws. */
async function fetchManifest(dexId: string, deps: SnapshotDeps): Promise<PortraitManifest | null> {
    const url = `${deps.base}/portraits/${dexId}/manifest.json`;
    let last = '';
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
        try {
            const res = await deps.fetch(url);
            if (res.status === 404) return null;
            if (res.ok) return (await res.json()) as PortraitManifest;
            last = `HTTP ${res.status}`;
        } catch (error) {
            last = error instanceof Error ? error.message : String(error);
        }
        if (attempt < RETRIES) await deps.sleep(500 * (attempt + 1));
    }
    throw new Error(`${url}: ${last} after ${RETRIES + 1} tries; nothing written`);
}

/** One species' row by the game's rule, given a manifest reader. */
export async function portraitRowFor(
    species: string,
    manifestFor: (dexId: string) => Promise<PortraitManifest | null>,
): Promise<PortraitRow> {
    const wanted = portraitVariantsFor(species);
    if (!wanted || wanted.dexId === SUBSTITUTE_DEX) return null;
    const manifest = await manifestFor(wanted.dexId);
    if (!manifest) return null;
    const pick = pickStaticPortrait(manifest, wanted.variants);
    return pick ? portraitAssetPath(wanted.dexId, pick.variant, pick.trait) : null;
}

/** The snapshot file's text: the header field, then every row sorted. */
export function renderSnapshot(rows: ReadonlyMap<string, PortraitRow>): string {
    const out: Record<string, PortraitRow> = { [GENERATOR_FIELD]: GENERATOR_NOTE };
    for (const species of [...rows.keys()].sort(byCodeUnit)) out[species] = rows.get(species) ?? null;
    return `${JSON.stringify(out, null, 4)}\n`;
}

export async function run(deps: SnapshotDeps, species: readonly string[] = siteSpecies()): Promise<Map<string, PortraitRow>> {
    // One request per dex directory: formes of a species share it.
    const manifests = new Map<string, Promise<PortraitManifest | null>>();
    const manifestFor = (dexId: string) => {
        let load = manifests.get(dexId);
        if (!load) {
            load = fetchManifest(dexId, deps);
            manifests.set(dexId, load);
        }
        return load;
    };
    const rows = new Map<string, PortraitRow>();
    for (let i = 0; i < species.length; i += CONCURRENCY) {
        await Promise.all(
            species.slice(i, i + CONCURRENCY).map(async name => {
                rows.set(name, await portraitRowFor(name, manifestFor));
            }),
        );
    }
    const missing = [...rows].filter(([, row]) => row === null).map(([name]) => name).sort(byCodeUnit);
    deps.log(`${rows.size - missing.length}/${rows.size} species have a portrait${missing.length ? `; null: ${missing.join(', ')}` : '.'}`);
    deps.write(SNAPSHOT_FILE, renderSnapshot(rows));
    deps.log(`Wrote ${SNAPSHOT_FILE}`);
    return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    run({
        base: assetBase({ script: 'generate-site-portraits' }),
        fetch: url => fetch(url),
        write: (path, text) => {
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(path, text);
        },
        log: line => console.log(line),
        sleep: ms => new Promise(r => setTimeout(r, ms)),
    }).catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    });
}
