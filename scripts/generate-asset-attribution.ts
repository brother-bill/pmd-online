/**
 * Read-only attribution capture. No bucket credentials or upload side effects.
 * Run from the app: pnpm run generate:asset-attribution
 * See docs/asset-attribution.md for the deliberately unresolved provenance gaps.
 *
 * This describes OUR CDN. It reads the tree through `ASSET_BASE_URL` like
 * every asset script (`scripts/assets/asset-base.ts`, default
 * https://assets.tahatime.com), but what it writes into
 * `public/asset-attribution/` is the record of what the game's own CDN
 * serves, and it names that tree in the output's `cdn` field. Pointed at
 * another tree (a `pmd-assets serve` folder, say), it describes that tree
 * instead: useful to read, never to commit.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { id3Credits, id3Size } from './assets/id3.ts';
import { repoRelativeStamp } from './assets/repo-relative.ts';
import { assetBase } from './assets/asset-base.ts';

const CDN = assetBase();
const OUT = 'public/asset-attribution';
const CACHE = join(tmpdir(), 'pmd-attribution-upstream');
const DOCUMENTED_COMMIT = '89cf6e711e4dc6f2e7c1b78c206dbd762b0c92d7';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const github = (commit: string, path: string) =>
    `https://raw.githubusercontent.com/PMDCollab/SpriteCollab/${commit}/${path}`;

// Only immutable upstream URLs are cached. CDN manifests are always re-read.
async function get(url: string): Promise<string | null> {
    const immutable = url.startsWith('https://raw.githubusercontent.com/');
    const cache = join(CACHE, hash(url));
    if (immutable) {
        try { return await readFile(cache, 'utf8'); } catch { /* first capture */ }
    }
    for (let attempt = 0; attempt < 3; attempt++) {
        const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
        if (response.status === 404) return null;
        if (response.ok) {
            const text = await response.text();
            if (immutable) await writeFile(cache, text);
            return text;
        }
        if (response.status !== 429 && response.status < 500) {
            throw new Error(`${response.status}: ${url}`);
        }
        await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    }
    throw new Error(`Capture failed: ${url}; existing inventory was not replaced`);
}

async function required(url: string): Promise<string> {
    const text = await get(url);
    if (text === null) throw new Error(`Missing required source: ${url}`);
    return text;
}

interface Credit { primary: string; secondary: string[]; total: number }
interface Tracker {
    name: string;
    sprite_credit: Credit;
    portrait_credit: Credit;
    subgroups: Record<string, Tracker>;
}
// Only the display name is kept. credit_names.txt's third column is each
// contributor's contact (an email, a handle or a profile link): third
// parties' personal data the credits never show, so it is not copied.
interface Artist { name: string }
interface Variant {
    metadata?: { path: string };
    path?: string;
    animations?: Record<string, unknown>;
    traits?: string[];
}
interface Manifest { variants: Record<string, Variant> }
interface Attribution {
    sourcePath: string;
    artists: string[];
    total: number;
    creditsUrl: string;
}

await mkdir(CACHE, { recursive: true });
const stampText = await required(`${CDN}/meta/versions.lock.json`);
const stamp = JSON.parse(stampText) as { repos: { SpriteCollab: { commit: string } } };
const commits = [...new Set([DOCUMENTED_COMMIT, stamp.repos.SpriteCollab.commit])];
if (commits.some(commit => !/^[0-9a-f]{40}$/.test(commit))) throw new Error('Expected full source commits');

const snapshots: { commit: string; tracker: Record<string, Tracker>; artists: Record<string, Artist>;
    evidence: { trackerSha256: string; namesSha256: string } }[] = [];
for (const commit of commits) {
    const [trackerText, namesText] = await Promise.all([
        required(github(commit, 'tracker.json')), required(github(commit, 'credit_names.txt')),
    ]);
    const artists: Record<string, Artist> = {};
    for (const line of namesText.trimEnd().split('\n').slice(1)) {
        const [name, id] = line.replace(/\r$/, '').split('\t');
        if (id) artists[id] = { name: name || id };
    }
    snapshots.push({ commit, tracker: JSON.parse(trackerText) as Record<string, Tracker>, artists,
        evidence: { trackerSha256: hash(trackerText), namesSha256: hash(namesText) } });
}

const evidence: Record<string, { sha256: string } | { status: 404 }> = {};
const rows: { path: string; variant: string; members: string[]; snapshots: (Attribution | null)[] }[] = [];
const ids = [...new Set(snapshots.flatMap(s => Object.keys(s.tracker)))].sort();
const tasks = ids.flatMap(id => (['sprite', 'portrait'] as const).map(kind => ({ id, kind })));
for (let offset = 0; offset < tasks.length; offset += 8) {
    await Promise.all(tasks.slice(offset, offset + 8).map(async ({ id, kind }) => {
        const manifestPath = `${kind}s/${id}/manifest.json`;
        const text = await get(`${CDN}/${manifestPath}`);
        evidence[manifestPath] = text === null ? { status: 404 } : { sha256: hash(text) };
        if (text === null) return;
        const manifest = JSON.parse(text) as Manifest;
        for (const [variant, value] of Object.entries(manifest.variants)) {
            const attributions = [];
            for (const snapshot of snapshots) {
                // The generator puts the upstream species root in CDN variant 0000.
                // Nested 0000/0001 (shiny) remains a real upstream subdirectory.
                let node: Tracker | undefined = snapshot.tracker[id];
                if (variant !== '0000') {
                    for (const part of variant.split('/')) node = node?.subgroups[part];
                }
                const credit = node?.[`${kind}_credit`];
                if (!credit?.primary) { attributions.push(null); continue; }
                const sourcePath = `${kind}/${id}${variant === '0000' ? '' : `/${variant}`}`;
                const creditsUrl = github(snapshot.commit, `${sourcePath}/credits.txt`);
                const credited = new Set([credit.primary, ...credit.secondary]);
                // Tracker summaries cap secondary artists. Retain every current
                // contributor from the pinned history when the total exceeds it.
                if (credit.total > credited.size) {
                    const history = await required(creditsUrl);
                    for (const line of history.trim().split('\n')) {
                        const [, artist, status] = line.split('\t');
                        if (status === 'CUR') credited.add(artist);
                    }
                    if (credited.size < credit.total) throw new Error(`Incomplete credits: ${creditsUrl}`);
                }
                for (const artist of credited) {
                    snapshot.artists[artist] ??= { name: artist };
                }
                attributions.push({ sourcePath, artists: [...credited], total: credit.total, creditsUrl });
            }
            const path = value.metadata?.path ?? value.path;
            if (!path) throw new Error(`Missing variant path: ${manifestPath} ${variant}`);
            rows.push({ path: `${kind}s/${id}/${path}/`, variant,
                members: Object.keys(value.animations ?? {}).length
                    ? Object.keys(value.animations!).sort() : [...(value.traits ?? [])].sort(),
                snapshots: attributions });
        }
    }));
    if (offset % 160 === 0) console.log(`Captured ${offset + 8}/${tasks.length} sprite/portrait manifests`);
}
rows.sort((a, b) => a.path.localeCompare(b.path, 'en'));

const soundText = await required(`${CDN}/sound/manifest.json`);
// The manifest groups by game, then kind, but the bucket keeps the jingles in
// their own folder: `sound/fanfare/<game>/`, not beside the soundtrack (the
// path `musicTrackPath` resolves for `fanfare/<game>/<file>`). Reading them
// at `sound/<game>/` recorded all 24 as 404s until 2026-10-13.
const soundPath = (game: string, kind: string, file: string) =>
    kind === 'fanfare' ? `sound/fanfare/${game}/${file}` : `sound/${game}/${file}`;
const sound = JSON.parse(soundText) as Record<string, Record<string, { file: string; title: string }[]>>;
const audio: { path: string; title: string; kind: string; contributors: { role: string; credit: string }[];
    missingRoles: string[]; evidence: string; metadata?: Record<string, unknown> }[] = Object.entries(sound).flatMap(([game, groups]) =>
    Object.entries(groups).flatMap(([kind, tracks]) => tracks.map(track => ({
        path: soundPath(game, kind, track.file), title: track.title, kind,
        contributors: [], missingRoles: ['composer', 'arranger', 'performer', 'ripper', 'editor', 'encoder'],
        evidence: 'sound/manifest.json',
    })))).sort((a, b) => a.path.localeCompare(b.path, 'en'));
evidence['sound/manifest.json'] = { sha256: hash(soundText) };

async function range(path: string, end: number): Promise<Uint8Array | null> {
    const response = await fetch(`${CDN}/${path}`, {
        headers: { Range: `bytes=0-${end}` }, signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404) return null;
    if (response.status !== 206) {
        await response.body?.cancel();
        throw new Error(`Expected partial content (${response.status}): ${path}`);
    }
    return new Uint8Array(await response.arrayBuffer());
}

for (let offset = 0; offset < audio.length; offset += 8) {
    await Promise.all(audio.slice(offset, offset + 8).map(async row => {
        let bytes = await range(row.path, 9);
        if (bytes === null) {
            row.metadata = { status: 'cdn-404', note: 'Listed in the captured sound manifest but not served at this path.' };
            return;
        }
        const size = id3Size(bytes);
        if (size > 4 * 1024 * 1024) throw new Error(`Unexpected ID3 size: ${row.path}`);
        if (size) bytes = await range(row.path, size - 1);
        if (bytes === null) throw new Error(`Audio disappeared during capture: ${row.path}`);
        const tags = id3Credits(bytes);
        const roles: Record<string, string> = { TCOM: 'composer', TPE1: 'artist', TPE2: 'album artist', TENC: 'encoder' };
        row.contributors = Object.entries(roles).filter(([key]) => tags[key])
            .map(([key, role]) => ({ role, credit: tags[key] }));
        row.missingRoles = row.missingRoles.filter(role => !row.contributors.some(c => c.role === role));
        row.metadata = { status: size ? 'embedded-tags' : 'no-id3-tag', tags,
            id3Sha256: size ? createHash('sha256').update(bytes.slice(0, size)).digest('hex') : null,
            note: 'Verbatim file metadata; may credit the album collectively. Does not establish track-level authorship or extraction provenance.' };
    }));
}

// Rows recorded by hand — evidence other than the CDN sound manifest, such as
// the café kitchen's sound/battle stand-ins — are carried over, not swept.
try {
    const previous = JSON.parse(await readFile(`${OUT}/audio.json`, 'utf8')) as { assets: typeof audio };
    audio.push(...previous.assets.filter(row => row.evidence !== 'sound/manifest.json'));
    audio.sort((a, b) => a.path.localeCompare(b.path, 'en'));
} catch { /* first capture */ }

// Write only after every fetch/parse succeeds. A failed capture must not replace
// a reviewed inventory with a partial network sweep.
await mkdir(OUT, { recursive: true });
// One asset per line keeps the large inventory reviewable without hundreds of
// thousands of lines of JSON indentation. Other metadata stays pretty-printed.
async function write(file: string, value: unknown): Promise<void> {
    if (file === 'spritecollab.json') {
        const { assets, ...metadata } = value as { assets: unknown[] };
        const head = JSON.stringify(metadata, null, 2).slice(0, -2);
        await writeFile(`${OUT}/${file}`, `${head},\n  "assets": [\n${assets.map(row => `    ${JSON.stringify(row)}`).join(',\n')}\n  ]\n}\n`);
    } else {
        await writeFile(`${OUT}/${file}`, `${JSON.stringify(value, null, 2)}\n`);
    }
}
// The CDN stamp names the operator's checkout by absolute path; public/ is served.
await write('versions.lock.json', repoRelativeStamp(JSON.parse(stampText)));
await write('spritecollab.json', {
    schemaVersion: 1, observedOn: new Date().toISOString().slice(0, 10), cdn: CDN,
    status: commits.length > 1 ? 'snapshot-conflict' : 'source-recorded-not-byte-verified',
    scope: 'CDN manifests for species in the pinned trackers; not a bucket listing or a byte-level art match.',
    snapshotOrder: snapshots.map(s => s.commit),
    snapshots: snapshots.map(({ commit, artists, evidence: hashes }) => ({ commit,
        artists: Object.fromEntries(Object.entries(artists).sort(([a], [b]) => a.localeCompare(b, 'en'))), ...hashes,
        trackerUrl: github(commit, 'tracker.json'), namesUrl: github(commit, 'credit_names.txt'),
        licenseUrl: github(commit, 'LICENSE.md') })),
    assets: rows,
});
await write('audio.json', { schemaVersion: 1, assets: audio });
await write('evidence.json', Object.fromEntries(Object.entries(evidence).sort(([a], [b]) => a.localeCompare(b, 'en'))));
console.log(`Wrote ${rows.length} sprite/portrait variants and ${audio.length} soundtrack files to ${OUT}`);
