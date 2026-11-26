/**
 * Sync sprite-coverage.ts with CDN reality (doc 02 §7).
 *
 * HEADs every sprite manifest 1..1025 on the CDN and REWRITES
 * src/app/shared/config/sprite-coverage.ts with the fresh missing set.
 *
 * Run AFTER uploading new sprites (see docs/asset-pipeline.md):
 *   pnpm sync:sprite-coverage
 * then regenerate spawn pools (they exclude sprite-less species):
 *   pnpm generate:spawn-tables
 *
 * `--dry-run` (`pnpm run audit:sprites`) is the audit: the same sweep, the
 * missing set printed, and nothing written.
 *
 * NOTE: don't run this while a bulk HEAD sweep (diff-cdn.sh) is hammering
 * the CDN — rate-limited responses read as false "missing".
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assetBase } from './assets/asset-base.ts';

export const MAX_SPRITE_ID = 1025;
const CONCURRENCY = 25;
const RETRIES = 2;

export const COVERAGE_FILE = join(dirname(fileURLToPath(import.meta.url)), '../src/app/shared/config/sprite-coverage.ts');

export interface SyncOptions {
    dryRun: boolean;
}

export function parseArgs(argv: readonly string[]): SyncOptions {
    const opts: SyncOptions = { dryRun: false };
    for (const arg of argv) {
        if (arg === '--dry-run') opts.dryRun = true;
        else throw new Error(`Unknown argument: ${arg} (the one flag is --dry-run)`);
    }
    return opts;
}

export interface SyncDeps {
    /** The asset tree's base URL, no trailing slash. */
    base: string;
    fetch: (url: string, init: { method: 'HEAD' }) => Promise<{ ok: boolean; status: number }>;
    write: (path: string, text: string) => void;
    log: (line: string) => void;
    /** Waits between retries; a spec passes one that does not. */
    sleep: (ms: number) => Promise<void>;
    today: () => string;
}

async function isMissing(id: number, deps: SyncDeps): Promise<boolean> {
    const padded = String(id).padStart(4, '0');
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
        try {
            const res = await deps.fetch(`${deps.base}/sprites/${padded}/manifest.json`, { method: 'HEAD' });
            if (res.ok) return false;
            // retry transient failures; only a stable 404 counts as missing
            if (res.status === 404 && attempt === RETRIES) return true;
        } catch {
            /* network hiccup — retry */
        }
        await deps.sleep(500 * (attempt + 1));
    }
    return true;
}

/** Every dex number 1..1025 whose sprite manifest the tree does not serve, ascending. */
export async function findMissing(deps: SyncDeps): Promise<number[]> {
    const missing: number[] = [];
    const ids = Array.from({ length: MAX_SPRITE_ID }, (_, i) => i + 1);
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
        await Promise.all(
            ids.slice(i, i + CONCURRENCY).map(async id => {
                if (await isMissing(id, deps)) missing.push(id);
            }),
        );
    }
    return missing.sort((a, b) => a - b);
}

/** The generated sprite-coverage.ts for a missing set. */
export function renderCoverageFile(missing: readonly number[], today: string): string {
    const present = MAX_SPRITE_ID - missing.length;
    // 18 numbers per line to match the existing formatting
    const lines: string[] = [];
    for (let i = 0; i < missing.length; i += 18) {
        lines.push('    ' + missing.slice(i, i + 18).join(', ') + ',');
    }
    return `/**
 * Sprite-coverage audit result (design doc 02 §7 / README open question 1).
 *
 * Dex numbers 1..1025 with NO sprite directory on the CDN, as of the
 * ${today} HEAD audit (${present} of 1025 present).
 *
 * GENERATED FILE — do not hand-edit the set. Refresh it from a live CDN
 * audit with \`pnpm sync:sprite-coverage\`, then re-run
 * \`pnpm generate:spawn-tables\` (spawn pools depend on hasSprite) and
 * commit both. Full procedure: docs/asset-pipeline.md.
 *
 * Used by the spawn-table generator (sprite-less species stay out of wild
 * pools so floors don't fill with "?" mobs), by content validation, and by
 * getPMDSpriteInfo. DECIDED 2026-07-04: species in this list render as the
 * Substitute "?" Pokémon (0000) with their real stats/moves/abilities —
 * \`pnpm validate:content\` warns which main-quest bosses are affected.
 */
export const MISSING_SPRITE_DEX_NOS: ReadonlySet<number> = new Set([
${lines.join('\n')}
]);

export function hasSprite(dexNo: number): boolean {
    return dexNo >= 1 && dexNo <= 1025 && !MISSING_SPRITE_DEX_NOS.has(dexNo);
}
`;
}

export async function run(argv: readonly string[], deps: SyncDeps): Promise<number[]> {
    const opts = parseArgs(argv);
    const missing = await findMissing(deps);
    const present = MAX_SPRITE_ID - missing.length;
    deps.log(`${present}/${MAX_SPRITE_ID} sprites present; ${missing.length} missing${missing.length ? ':' : '.'}`);
    if (missing.length) deps.log(missing.join(', '));
    if (opts.dryRun) {
        deps.log(`--dry-run: ${COVERAGE_FILE} left as it is.`);
        return missing;
    }
    deps.write(COVERAGE_FILE, renderCoverageFile(missing, deps.today()));
    deps.log(`Rewrote ${COVERAGE_FILE}`);
    deps.log('Next: pnpm generate:spawn-tables && pnpm validate:content && pnpm test');
    return missing;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    run(process.argv.slice(2), {
        base: assetBase(),
        fetch: (url, init) => fetch(url, init),
        write: (path, text) => writeFileSync(path, text),
        log: line => console.log(line),
        sleep: ms => new Promise(r => setTimeout(r, ms)),
        today: () => new Date().toISOString().slice(0, 10),
    }).catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    });
}
