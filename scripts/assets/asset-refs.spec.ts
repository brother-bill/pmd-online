/**
 * The static asset reference check (ticket 5066), offline: every full path
 * the client names under a CDN root is on the CDN key list (HEAD-checked when
 * it was written) or pending the owner's upload, and every path under a
 * `public/` folder is a file there. Run by `pnpm run test` (`test:asset-refs`).
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
    PENDING_UPLOAD,
    appPaths,
    classifyPath,
    clientSourceFiles,
    describeAssetRefProblems,
    findAssetRefProblems,
    readCdnKeyList,
    scanAssetRefs,
    serializeCdnKeyList,
    siteRootsOf,
} from './asset-refs.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Write `files` (path → text) under a fresh app root and scan its `src/app`. */
function scanFixture(files: Record<string, string>, siteRoots = new Set(['maps'])) {
    const root = mkdtempSync(join(tmpdir(), 'asset-refs-'));
    try {
        for (const [path, text] of Object.entries(files)) {
            mkdirSync(dirname(join(root, path)), { recursive: true });
            writeFileSync(join(root, path), text);
        }
        return scanAssetRefs(clientSourceFiles(join(root, 'src', 'app')), root, siteRoots);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

test('the client names no asset path the CDN key list, public/ or the pending list does not account for', () => {
    const paths = appPaths(APP);
    const scan = scanAssetRefs(clientSourceFiles(paths.src), APP, siteRootsOf(paths.publicDir));
    // A floor, so a parser or path change fails loudly instead of passing an empty scan.
    assert.ok(scan.refs.length > 500, `only ${scan.refs.length} references found: the scanner is stale`);
    const list = readCdnKeyList(paths.keyList);
    const problems = findAssetRefProblems(scan.refs, new Set(list.keys), paths.publicDir);
    assert.deepEqual(describeAssetRefProblems(problems, 'scripts/assets/cdn-keys.json'), []);
});

test('the CDN key list is written as the audit writes it', async () => {
    const { readFileSync } = await import('node:fs');
    const path = appPaths(APP).keyList;
    const text = readFileSync(path, 'utf8');
    assert.equal(text, serializeCdnKeyList(readCdnKeyList(path)));
});

test('none of the keys reported missing on 2026-11-28 is named as a live asset again unnoticed', () => {
    const paths = appPaths(APP);
    const keys = new Set(scanAssetRefs(clientSourceFiles(paths.src), APP, siteRootsOf(paths.publicDir)).refs.map(ref => ref.key));
    // Not uploaded yet: the world map's party marker is an unshipped row.
    assert.equal(keys.has('feature/world-map/marker-party.png'), false);
    // Uploaded on 2026-12-22 (#7474, #7475): asked for, and on the key list.
    for (const key of ['feature/world-map/sea.png', 'feature/world-map/sky.png']) {
        assert.ok(keys.has(key), key);
        assert.ok(readCdnKeyList(paths.keyList).keys.includes(key), key);
    }
    // Never uploaded, so the editor draws ngx-ui glyphs instead.
    for (const key of ['icon/Editor_Done.None.png', 'icon/Editor_Bag.None.png']) assert.equal(keys.has(key), false, key);
    // Uploaded by the owner on 2026-11-28 (ticket 5066 §1): asked for, and on the key list now.
    assert.ok(keys.has('ui/type-icons.png'));
    assert.equal(Object.hasOwn(PENDING_UPLOAD, 'ui/type-icons.png'), false);
    assert.ok(readCdnKeyList(paths.keyList).keys.includes('ui/type-icons.png'));
});

test('every sound the client names is an MP3: the Ogg twins are retired (2026-12-02)', () => {
    const paths = appPaths(APP);
    const refs = scanAssetRefs(clientSourceFiles(paths.src), APP, siteRootsOf(paths.publicDir)).refs;
    // One format, one file a sound. An Ogg named again would be a second
    // encoding of a sound the CDN already serves as MP3, and Safari on iOS
    // before 18.4 cannot decode it.
    assert.deepEqual(refs.filter(ref => /\.ogg$/i.test(ref.key)).map(ref => `${ref.key} (${ref.at})`), []);
    const keys = new Set(refs.map(ref => ref.key));
    for (const key of [
        'sound/menu/Select.mp3',
        'sound/menu/Confirm.mp3',
        'sound/menu/Cancel.mp3',
        'sound/menu/Speak.mp3',
        'sound/fanfare/Item.mp3',
        'sound/fanfare/NewArea.mp3',
        'sound/fanfare/LevelUp.mp3',
        'feature/personality-quiz/quiz-music.mp3',
    ]) {
        assert.ok(keys.has(key), key);
    }
});

test('a reference is a path under a known root with an asset extension, nothing else', () => {
    const site = new Set(['maps', 'zone-ambience']);
    assert.equal(classifyPath('feature/world-map/backdrop.png', site), 'cdn');
    assert.equal(classifyPath('maps/square.json', site), 'site');
    assert.equal(classifyPath('878-map-backgrounds/D01P11A.png', site), null);
    assert.equal(classifyPath('docs/design/cafe-art/hud-mockup.png', site), null);
    assert.equal(classifyPath('feature/world-map', site), null);
    assert.equal(classifyPath('sprites/<id>/manifest.json', site), null);
    assert.equal(classifyPath('i18n/en.json?v=1', site), null);
});

test('comments are not references; resolvable templates are; run-time templates are counted, not checked', () => {
    const scan = scanFixture({
        'src/app/a.ts': [
            "/** Quotes `ui/quoted-in-a-comment.png` in backticks. */",
            "// and 'feature/line-comment.png'",
            "export const BASE = 'feature/world-map';",
            'export const ART = { backdrop: `${BASE}/backdrop.png`, frame: `${SHARED}/frame.png` };',
            "export const MAP = 'maps/square.json';",
            'export const dyn = (id: string) => `sprites/${id}/manifest.json`;',
        ].join('\n'),
        'src/app/b.ts': "export const SHARED = 'ui/shared';",
        'src/app/a.spec.ts': "const x = 'feature/only-in-a-spec.png';",
        'src/app/c.testing.ts': "export const y = 'feature/only-in-a-testing-helper.png';",
    });
    assert.deepEqual(scan.refs.map(ref => `${ref.where} ${ref.key} ${ref.at}`).sort(), [
        'cdn feature/world-map/backdrop.png src/app/a.ts:4',
        'cdn ui/shared/frame.png src/app/a.ts:4',
        'site maps/square.json src/app/a.ts:5',
    ]);
    assert.equal(scan.dynamic, 1);
});

test('a key in a `shipped: false` row is never asked for, so it is not held to the list', () => {
    const scan = scanFixture({
        'src/app/art.ts': [
            "export const ROWS = {",
            "    path: { file: 'feature/district/exit-path.png', shipped: false },",
            "    live: { file: 'feature/district/live.png', shipped: true },",
            "};",
        ].join('\n'),
    });
    assert.deepEqual(scan.refs.map(ref => ref.key), ['feature/district/live.png']);
    assert.deepEqual(scan.unshipped.map(ref => ref.key), ['feature/district/exit-path.png']);
});

test('a name declared in two files resolves only where it is local', () => {
    const scan = scanFixture({
        'src/app/a.ts': "const DIR = 'feature/a';\nexport const A = `${DIR}/x.png`;",
        'src/app/b.ts': "const DIR = 'feature/b';\nexport const B = `${DIR}/y.png`;",
        'src/app/c.ts': 'export const C = `${DIR}/z.png`;',
    });
    assert.deepEqual(scan.refs.map(ref => ref.key).sort(), ['feature/a/x.png', 'feature/b/y.png']);
    assert.equal(scan.dynamic, 0, 'an unresolved head that is not under a root is not counted');
});

test('problems: a missing CDN key, a missing site file, a stale list entry, a pending key now listed', () => {
    const root = mkdtempSync(join(tmpdir(), 'asset-refs-public-'));
    try {
        mkdirSync(join(root, 'maps'));
        writeFileSync(join(root, 'maps', 'square.json'), '{}');
        const refs = [
            { key: 'feature/ok.png', at: 'a.ts:1', where: 'cdn' as const },
            { key: 'feature/missing.png', at: 'a.ts:2', where: 'cdn' as const },
            { key: 'feature/pending.png', at: 'a.ts:3', where: 'cdn' as const },
            { key: 'maps/square.json', at: 'a.ts:4', where: 'site' as const },
            { key: 'maps/snow.png', at: 'a.ts:5', where: 'site' as const },
        ];
        const pending = { 'feature/pending.png': 'waiting', 'feature/landed.png': 'uploaded since' };
        const problems = findAssetRefProblems(refs, new Set(['feature/ok.png', 'feature/gone.png', 'feature/landed.png']), root, pending);
        assert.deepEqual(problems.missingOnCdn.map(ref => ref.key), ['feature/missing.png']);
        assert.deepEqual(problems.missingOnSite.map(ref => ref.key), ['maps/snow.png']);
        assert.deepEqual(problems.unreferenced, ['feature/gone.png', 'feature/landed.png']);
        assert.deepEqual(problems.stalePending, ['feature/landed.png']);
        assert.deepEqual(problems.pending.map(ref => ref.key), ['feature/pending.png']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
