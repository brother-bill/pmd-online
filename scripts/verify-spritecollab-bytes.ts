/**
 * Byte check of the served sprites and portraits against SpriteCollab.
 * Run from the app: pnpm run verify:spritecollab-bytes
 *
 * `spritecollab.json` keeps two candidate source commits per variant (see
 * docs/asset-attribution.md), and its credits are only as good as the guess
 * that the CDN serves one of them. This settles it file by file: every PNG a
 * variant's members name (`<Anim>-Anim/-Offsets/-Shadow.png` for a sprite,
 * `<Emotion>.png` for a portrait) is compared with the same file at each
 * candidate commit. The CDN's ETag is the object's MD5 (R2, single-part
 * upload; a multipart `md5-N` tag falls back to fetching the bytes), so the
 * served side costs a HEAD per file. The upstream side is a shallow,
 * no-checkout fetch of the two commits (~0.8 GB), hashed out of the pack.
 *
 * Read-only on both sides. Writes `public/asset-attribution/spritecollab-bytes.json`
 * after every request has succeeded; a network failure leaves the last
 * reviewed result in place. Set SPRITECOLLAB_CLONE to reuse a clone (default:
 * the system temp directory).
 *
 * This describes OUR CDN. It reads the tree through `ASSET_BASE_URL` like
 * every asset script (`scripts/assets/asset-base.ts`, default
 * https://assets.tahatime.com), but the file it writes is the record of
 * what the game's own CDN serves (its `cdn` field names the tree), and the
 * ETag shortcut above is R2's: another server's ETag that is 32 hex digits
 * but not the file's MD5 reads as a mismatch. Pointed at another tree (a
 * `pmd-assets serve` folder, say), the result describes that tree: useful
 * to read, never to commit.
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assetBase } from './assets/asset-base.ts';

const CDN = assetBase();
const OUT = 'public/asset-attribution';
const CLONE = process.env['SPRITECOLLAB_CLONE'] ?? join(tmpdir(), 'pmd-attribution-spritecollab');

interface Row { path: string; variant: string; members: string[] }
const inventory = JSON.parse(readFileSync(`${OUT}/spritecollab.json`, 'utf8')) as {
    observedOn: string; snapshotOrder: string[]; assets: Row[];
};
const commits = inventory.snapshotOrder;

const git = (...args: string[]) =>
    execFileSync('git', ['-C', CLONE, ...args], { encoding: 'utf8', maxBuffer: 1 << 30 });
if (!existsSync(join(CLONE, '.git'))) {
    mkdirSync(CLONE, { recursive: true });
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/PMDCollab/SpriteCollab.git');
}
const missing = commits.filter(commit => {
    try { git('cat-file', '-e', `${commit}^{commit}`); return false; } catch { return true; }
});
if (missing.length) {
    console.log(`Fetching ${missing.length} SpriteCollab commit(s) into ${CLONE} …`);
    execFileSync('git', ['-C', CLONE, 'fetch', '-q', '--depth', '1', '--no-tags', 'origin', ...missing],
        { stdio: 'inherit' });
}

// path → blob, per commit.
const trees = commits.map(commit => {
    const blobs = new Map<string, string>();
    for (const line of git('ls-tree', '-r', commit, '--', 'sprite', 'portrait').split('\n')) {
        const match = /^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(line);
        if (match) blobs.set(match[2], match[1]);
    }
    return blobs;
});

// One served file and, per commit, the upstream file it should be.
interface Check { cdn: string; upstream: (string | null)[] }
const checks = new Map<Row, Check[]>();
for (const row of inventory.assets) {
    const [kind, id] = row.path.split('/');
    const source = `${kind === 'sprites' ? 'sprite' : 'portrait'}/${id}${row.variant === '0000' ? '' : `/${row.variant}`}`;
    const files = kind === 'sprites'
        ? row.members.flatMap(anim => ['Anim', 'Offsets', 'Shadow'].map(part => `${anim}-${part}.png`))
        : row.members.map(emotion => `${emotion}.png`);
    checks.set(row, files.map(file => ({
        cdn: `${row.path}${file}`,
        upstream: trees.map(tree => tree.get(`${source}/${file}`) ?? null),
    })));
}

// MD5 of every upstream blob we need, streamed out of the pack.
const wanted = [...new Set([...checks.values()].flat().flatMap(c => c.upstream).filter(b => b !== null))];
const md5OfBlob = await new Promise<Map<string, string>>((resolve, reject) => {
    const out = new Map<string, string>();
    const child = spawn('git', ['-C', CLONE, 'cat-file', '--batch']);
    let buffer = Buffer.alloc(0);
    child.stdout.on('data', (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        for (;;) {
            const eol = buffer.indexOf(10);
            if (eol < 0) return;
            const [sha, type, size] = buffer.subarray(0, eol).toString().split(' ');
            if (type !== 'blob') { reject(new Error(`Not a blob: ${sha} ${type}`)); return; }
            const end = eol + 1 + Number(size);
            if (buffer.length < end + 1) return;
            out.set(sha, createHash('md5').update(buffer.subarray(eol + 1, end)).digest('hex'));
            buffer = buffer.subarray(end + 1);
        }
    });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve(out) : reject(new Error(`git cat-file exited ${code}`))));
    child.stdin.end(wanted.join('\n') + '\n');
});
console.log(`Hashed ${md5OfBlob.size} upstream files`);

// MD5 of every served file. `null` is a 404.
async function servedMd5(path: string): Promise<string | null> {
    const url = `${CDN}/${path.split('/').map(encodeURIComponent).join('/')}`;
    for (let attempt = 0; attempt < 4; attempt++) {
        const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(30_000) })
            .catch(() => null);
        if (response?.status === 404) return null;
        if (response?.ok) {
            const etag = (response.headers.get('etag') ?? '').replace(/^W\//, '').replace(/"/g, '');
            if (/^[0-9a-f]{32}$/.test(etag)) return etag;
            const body = await fetch(url, { signal: AbortSignal.timeout(30_000) });
            if (!body.ok) throw new Error(`${body.status}: ${url}`);
            return createHash('md5').update(new Uint8Array(await body.arrayBuffer())).digest('hex');
        }
        if (response && response.status !== 429 && response.status < 500) {
            throw new Error(`${response.status}: ${url}`);
        }
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
    }
    throw new Error(`Check failed: ${url}; the previous result was not replaced`);
}
// Each HEAD is a round trip to R2 (~0.7s), so the sweep is bound by how many
// are in flight: 32 at a time ran at under 3,000 files a minute.
const PARALLEL = Number(process.env['VERIFY_PARALLEL'] ?? 128);
const all = [...checks.values()].flat();
const served = new Map<string, string | null>();
let next = 0;
await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < all.length) {
        const check = all[next++];
        served.set(check.cdn, await servedMd5(check.cdn));
        if (served.size % 16_000 === 0) console.log(`Checked ${served.size}/${all.length} served files`);
    }
}));

// Per variant: how many of its files are byte-identical to each commit.
type Verdict = 'all-snapshots' | `snapshot-${number}` | 'partial' | 'unmatched';
const variants = [...checks].map(([row, files]) => {
    const matches = commits.map((_, i) =>
        files.filter(f => f.upstream[i] !== null && served.get(f.cdn) === md5OfBlob.get(f.upstream[i]!)).length);
    const notServed = files.filter(f => served.get(f.cdn) === null).map(f => f.cdn.slice(row.path.length));
    // A variant with no files proves nothing, so it never counts as matched.
    const full = matches.map(n => files.length > 0 && n === files.length);
    const verdict: Verdict = full.every(Boolean) ? 'all-snapshots'
        : full.some(Boolean) ? `snapshot-${full.indexOf(true)}`
        : matches.some(n => n > 0) ? 'partial' : 'unmatched';
    return { path: row.path, files: files.length, matches, verdict, ...(notServed.length ? { notServed } : {}) };
});

const count = (verdict: string) => variants.filter(v => v.verdict === verdict).length;
const result = {
    schemaVersion: 1,
    checkedOn: new Date().toISOString().slice(0, 10),
    inventoryObservedOn: inventory.observedOn,
    cdn: CDN,
    method: 'Served object MD5 (R2 ETag, or the fetched bytes) against the MD5 of the same file at each '
        + 'snapshotOrder commit. matches[i] counts the variant\'s files identical to snapshotOrder[i]. '
        + 'A variant\'s verdict is the snapshot(s) every one of its files matches.',
    snapshotOrder: commits,
    summary: {
        variants: variants.length,
        files: all.length,
        filesNotServed: all.filter(c => served.get(c.cdn) === null).length,
        ...Object.fromEntries(['all-snapshots', ...commits.map((_, i) => `snapshot-${i}`), 'partial', 'unmatched']
            .map(verdict => [verdict, count(verdict)])),
    },
    variants,
};
writeFileSync(`${OUT}/spritecollab-bytes.json`, `${JSON.stringify({ ...result, variants: undefined }, null, 2)
    .slice(0, -2)},\n  "variants": [\n${variants.map(v => `    ${JSON.stringify(v)}`).join(',\n')}\n  ]\n}\n`);
console.log(JSON.stringify(result.summary));
