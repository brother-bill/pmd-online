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
 * Only a 4xx that repeats counts as missing (`scripts/assets/cdn-retry.ts`).
 * A 429 from the CDN's rate limit is waited out (`Retry-After`, 10 s at
 * least), and a file the sweep could not get an answer for stops the run
 * before anything is written: a false "missing" here would drop a species
 * from every spawn pool.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assetBase } from './assets/asset-base.ts';
import { createCdnClient, describeAnswer, isUnchecked, type CdnClient, type CdnFetch, type CdnResponse } from './assets/cdn-retry.ts';

export const MAX_SPRITE_ID = 1025;
const CONCURRENCY = 25;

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
    fetch: CdnFetch<CdnResponse>;
    write: (path: string, text: string) => void;
    log: (line: string) => void;
    /** Waits between retries and out a rate limit; a spec passes one that does not. */
    sleep: (ms: number) => Promise<void>;
    /** Epoch ms, for `Retry-After` and the shared rate-limit pause. */
    now: () => number;
    today: () => string;
}

/** Every dex number 1..1025 whose sprite manifest the tree does not serve, ascending. */
export async function findMissing(deps: SyncDeps): Promise<number[]> {
    const cdn: CdnClient<CdnResponse> = createCdnClient({ fetch: deps.fetch, sleep: deps.sleep, now: deps.now, log: deps.log });
    const missing: number[] = [];
    const unchecked: string[] = [];
    const ids = Array.from({ length: MAX_SPRITE_ID }, (_, i) => i + 1);
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
        await Promise.all(
            ids.slice(i, i + CONCURRENCY).map(async id => {
                const padded = String(id).padStart(4, '0');
                const answer = await cdn.request(`${deps.base}/sprites/${padded}/manifest.json`);
                // Only a 4xx that repeated is missing; a 429 or no answer says nothing about the sprite.
                if (answer.kind === 'absent') missing.push(id);
                else if (isUnchecked(answer)) unchecked.push(`${padded}: ${describeAnswer(answer)}`);
            }),
        );
    }
    // Nothing is written from a sweep with holes in it.
    if (unchecked.length) {
        throw new Error(
            `${unchecked.length} sprite manifest(s) could not be checked, so sprite-coverage.ts was left as it is:\n` +
                unchecked.sort().map(line => `  - ${line}`).join('\n') +
                '\nRun it again once the CDN answers.',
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
 * Substitute doll (substitute-doll.ts) with their real stats/moves/abilities —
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
        now: () => Date.now(),
        today: () => new Date().toISOString().slice(0, 10),
    }).catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    });
}
