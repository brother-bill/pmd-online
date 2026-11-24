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
 * pmd-online's tree is public. Bucket names, CLI profiles, secret references
 * and the commands that write the CDN are the operator's, and they stay in
 * the private runbook.
 */
describe('the public tree', () => {
    it('names no bucket, profile, secret reference or upload command', () => {
        const files = textFiles(APP).filter(file => relative(APP, file) !== SELF);
        expect(files.length).toBeGreaterThan(1000);
        expect(files.map(file => relative(APP, file).split(sep).join('/'))).toContain('package.json');
        const leaks = files.flatMap(file => {
            const lines = readFileSync(file, 'utf8').split('\n');
            return lines.flatMap((line, i) => {
                const match = PRIVATE_INFRA.exec(line);
                return match ? [`${relative(APP, file)}:${i + 1}: ${match[0]}`] : [];
            });
        });
        expect(leaks).toEqual([]);
    });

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
