import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
/** The app root: both `ng test` and `pnpm run test:dir` run from it. */
const APP = nodeProcess?.cwd() ?? '';
/** This file names every pattern it hunts for, so it is the one file not read. */
const SELF = join('src', 'private-infra.spec.ts');

/**
 * Folders that are not the app's own text: installed packages, build output,
 * and the local-only trees `.gitignore` keeps out of the repository (a box's
 * asset copies, caches, test reports), which can hold anything.
 */
const SKIP_DIRS = new Set([
    'node_modules', 'dist', '.git', '.angular', '.turbo', '.sass-cache', 'tmp', 'out-tsc', 'coverage',
    'playwright-report', 'test-results', 'local-assets', 'assets-local', '__pycache__',
]);

/** Images, fonts, audio, video and 3D models; every other file is read as text. */
const BINARY = /\.(?:png|jpe?g|gif|webp|avif|ico|ttf|otf|woff2?|mp3|ogg|wav|flac|mp4|webm|glb|ktx2|zip|gz|pdf)$/i;

/**
 * What only the operator's private setup should name: an S3 or R2 object URL,
 * the CLI profile, the bucket, a 1Password reference, R2's S3 API host, the
 * account variable, and the asset pipeline's upload, bucket-diff and
 * credential scripts. Publishing is the operator's step, in the private
 * asset-publishing runbook, and a public doc says so in words instead.
 */
const PRIVATE_INFRA =
    /s3:\/\/|r2-prod|pmd-online-images|op:\/\/|cloudflarestorage|R2_ACCOUNT_ID|pipeline\/bin\/(?:upload|diff-r2|r2-auth)\.sh/;

function textFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) || path === join(APP, 'public', 'assets') ? [] : textFiles(path);
        return entry.isFile() && !BINARY.test(entry.name) ? [path] : [];
    });
}

/**
 * Every `file:line: match` in one file. The scan reads ~4,700 files and ~73 MB,
 * so it is one read and one regex pass per file, and only a file that matches
 * is split into lines to name them. Splitting every file built ~1.5 million
 * line strings a run, which is what a loaded worker paid for.
 *
 * The file is decoded as latin1, not utf8: every pattern is ASCII, every byte
 * of a multi-byte UTF-8 character is 0x80 or above (so it decodes to a
 * non-ASCII character that no pattern can match), and every ASCII byte decodes
 * to itself. Both decodings therefore match at the same places, and latin1
 * skips the UTF-8 decoder. `PRIVATE_INFRA` has no `g` flag, so `exec` and
 * `test` keep no state between files.
 */
function leaksIn(file: string): string[] {
    const text = readFileSync(file, 'latin1');
    if (!PRIVATE_INFRA.test(text)) return [];
    return text.split('\n').flatMap((line, i) => {
        const match = PRIVATE_INFRA.exec(line);
        return match ? [`${relative(APP, file)}:${i + 1}: ${match[0]}`] : [];
    });
}

/**
 * The scan's own budget, above vitest's 5s default. Alone it takes ~0.3s; the
 * old per-line scan took 1.8s in a full `pnpm run test` and once ran past 5s
 * on a loaded box. Thirty seconds leaves room for a slow runner without
 * hiding a scan that has grown by an order of magnitude.
 */
const SCAN_TIMEOUT_MS = 30_000;

/**
 * pmd-online's tree is public. Bucket names, CLI profiles, secret references
 * and the commands that write the CDN are the operator's, and they stay in
 * the private runbook.
 */
describe('the public tree', () => {
    it('names no bucket, profile, secret reference or upload command', () => {
        const files = textFiles(APP).filter(file => relative(APP, file) !== SELF);
        expect(files.length).toBeGreaterThan(1000);
        expect(files.map(file => relative(APP, file).split(sep).join('/'))).toContain('package.json');
        expect(files.flatMap(leaksIn)).toEqual([]);
    }, SCAN_TIMEOUT_MS);

    it('recognizes each leak it guards against', () => {
        const caught = [
            'aws s3 cp a s3://bucket/key',
            '--profile r2-prod',
            'bucket pmd-online-images',
            'op://vault/item/field',
            'https://x.r2.cloudflarestorage.com',
            'export R2_ACCOUNT_ID=1',
            'pipeline/bin/upload.sh --live models',
            'pipeline/bin/diff-r2.sh sprites',
            'pipeline/bin/r2-auth.sh',
        ];
        for (const text of caught) expect(PRIVATE_INFRA.test(text), text).toBe(true);
        const allowed = [
            'https://assets.tahatime.com/objects/manifest.json',
            'pipeline/bin/ingest.sh objects',
            'pipeline/bin/diff-cdn.sh item icon bg',
            'the R2 bucket behind the CDN',
            'pmd-online-e2e-assets',
        ];
        for (const text of allowed) expect(PRIVATE_INFRA.test(text), text).toBe(false);
    });
});
