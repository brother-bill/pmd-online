/**
 * Story backdrop upload audit: is every painting `STORY_BACKDROPS` names
 * (`src/app/features/story/scenes/story-backdrops.ts`) really on the CDN?
 *
 * The fifteen paintings were generated on 2026-11-03/04 and sat unpublished
 * for two weeks, while every beat that names one quietly fell back to plain
 * black (the loader treats a 404 as "no painting", by design). The operator
 * published them on 2026-11-18. This script is what makes the next missing
 * upload fail loudly instead.
 *
 * It reads the committed allowlist
 * (`docs/reference/story-backdrops/upload-allowlist.json`: key, bytes,
 * sha256 per file). `story-backdrops.spec.ts` holds that allowlist equal to
 * `STORY_BACKDROPS` and to the committed native PNGs beside it, so this
 * script only has to hold the CDN to the allowlist:
 *
 * - every key answers a HEAD with 2xx, and
 * - its `content-length`, when the edge sends one, is the allowlist's bytes.
 *
 * `--sha` also GETs each file and compares its sha256 (slower, and the one
 * check that catches a same-size re-upload of different art).
 *
 * A GATE, unlike `audit:rank-badges`: exit 1 on any miss or mismatch, exit 2
 * when the allowlist cannot be read.
 *
 * Run: pnpm run audit:story-backdrops [-- --sha]
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), SKIP_CDN=1.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

interface AllowlistRow {
    key: string;
    bytes: number;
    sha256: string;
}

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWLIST = join(APP_ROOT, 'docs/reference/story-backdrops/upload-allowlist.json');
const ASSET_BASE = (process.env['ASSET_BASE_URL'] ?? 'https://assets.tahatime.com').replace(/\/+$/, '');
const CHECK_SHA = process.argv.includes('--sha');

if (process.env['SKIP_CDN'] === '1') {
    console.log('SKIP_CDN=1 — skipping the story backdrop audit');
    process.exit(0);
}

let rows: AllowlistRow[];
try {
    rows = JSON.parse(readFileSync(ALLOWLIST, 'utf8')) as AllowlistRow[];
} catch (error) {
    console.error(`cannot read ${ALLOWLIST}: ${String(error)}`);
    process.exit(2);
}

/** A request with retries: one network blip must not read as a missing upload. */
async function request(url: string, method: 'HEAD' | 'GET'): Promise<Response | null> {
    let last: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 500 * attempt));
        try {
            last = await fetch(url, { method });
            // A 4xx is an answer; only a 5xx or a throw is worth another try.
            if (last.status < 500) return last;
        } catch {
            // network throw → retry
        }
    }
    return last;
}

/** What is wrong with one row on the CDN, or null when it matches. */
async function audit(row: AllowlistRow): Promise<string | null> {
    const url = `${ASSET_BASE}/${row.key}`;
    const head = await request(url, 'HEAD');
    if (!head) return 'unreachable';
    if (!head.ok) return `HTTP ${head.status}`;
    const length = head.headers.get('content-length');
    if (length !== null && Number(length) !== row.bytes) return `${length} bytes, allowlist says ${row.bytes}`;
    if (!CHECK_SHA) return null;
    const get = await request(url, 'GET');
    if (!get?.ok) return `GET ${get ? `HTTP ${get.status}` : 'unreachable'}`;
    const sha = createHash('sha256').update(new Uint8Array(await get.arrayBuffer())).digest('hex');
    return sha === row.sha256 ? null : `sha256 ${sha}, allowlist says ${row.sha256}`;
}

console.log(`Story backdrops: ${rows.length} file(s) against ${ASSET_BASE}${CHECK_SHA ? ' (with sha256)' : ''}`);
const results = await Promise.all(rows.map(async row => ({ row, problem: await audit(row) })));
for (const { row, problem } of results) console.log(`  ${problem ? '✗' : '✓'} ${row.key}${problem ? ` — ${problem}` : ''}`);
const failed = results.filter(result => result.problem !== null);
if (failed.length > 0) {
    console.error(`${failed.length} of ${rows.length} story backdrop(s) are not served as committed; the beats that name them play over plain black.`);
    process.exit(1);
}
console.log(`All ${rows.length} served as committed.`);
