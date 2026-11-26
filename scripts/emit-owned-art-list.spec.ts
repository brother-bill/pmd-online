import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { ModelRow } from '../src/app/shared/config/model-registry.ts';
import {
    CAFE_SOURCE, MANUAL_PATH, OWNED_ART_LICENSE, OWNED_ART_PATH, buildOwnedArtList, checkOwnedArtList, isOwnedProvenance, keyProblem,
    planFromRepo, planOwnedArt, serializeOwnedArt, sha256Hex, type ManualRow,
} from './emit-owned-art-list.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const bytes = (text: string) => new TextEncoder().encode(text);

const TRIPO = 'Made for this project by the operator with Tripo3D (camp slice); sha256 is the desktop tier\'s.';
const PIXELLAB = 'Animated lamp post, made on 2026-10-20 by the project\'s operator with PixelLab in the square\'s palette.';
const PMDO = 'PMDODump ground-map conversion, regenerated with the collision-only entrance carve (operator ticket #626)';
const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

const tiered: ModelRow = { path: 'models/well.glb', scale: 1, yOffset: 0, status: 'shipped', tiered: true };
const single: ModelRow = { path: 'models/old.glb', scale: 1, yOffset: 0, status: 'shipped' };
const models = new Map([[tiered.path, tiered], [single.path, single]]);

const manual: ManualRow[] = [
    { path: 'models/well.glb', kind: 'model', provenance: TRIPO, sha256: SHA_A },
    { path: 'models/old.glb', kind: 'model', provenance: TRIPO, sha256: SHA_B },
    { path: 'feature/hub-world/decor/lamp-post.png', kind: 'art', provenance: PIXELLAB, sha256: sha256Hex(bytes('lamp')) },
    { path: 'feature/district/north-v3.png', kind: 'art', provenance: PMDO, sha256: SHA_A },
];
const cafe = new Map([['feature/cafe/v9/ui/emblem.png', bytes('emblem')]]);

test('a provenance is ours when it names a generator the operator used, or says the operator made it', () => {
    for (const text of [
        TRIPO, PIXELLAB,
        'Spinda\'s Café furniture, recorded only as "imagegen".',
        '512x512 tiling cloud-shadow mask drawn on 2026-10-20 by an operator script as a sum of sines.',
        'Decor manifest for the square, written by the operator on 2026-10-20; data, not art.',
        'Operator-generated painted facade for Spinda\'s Café. Generation tool and individual credits are not recorded',
        'Made for this project by the operator on 2026-11-19 from a model this project already ships.',
    ]) assert.equal(isOwnedProvenance(text), true, text);
    for (const text of [
        PMDO,
        'Explorers of Sky map render. ProjectPokemon hosts the download.',
        'Byte-identical to the pinned DumpAsset source.',
        'Credits transcribed from the served Ogg Vorbis comments.',
    ]) assert.equal(isOwnedProvenance(text), false, text);
});

test('a tiered model becomes its three tiers, with manual.json\'s sha256 expected of the desktop file only', () => {
    const planned = planOwnedArt(manual, models, cafe);
    assert.deepEqual(planned.map(file => file.key), [
        'feature/cafe/v9/ui/emblem.png',
        'feature/hub-world/decor/lamp-post.png',
        'models/old.glb',
        'models/well.desktop.glb',
        'models/well.high.glb',
        'models/well.phone.glb',
    ]);
    const byKey = new Map(planned.map(file => [file.key, file]));
    assert.equal(byKey.get('models/well.desktop.glb')?.expectedSha256, SHA_A);
    assert.equal(byKey.get('models/well.phone.glb')?.expectedSha256, null);
    assert.equal(byKey.get('models/well.high.glb')?.expectedSha256, null);
    assert.equal(byKey.get('models/old.glb')?.expectedSha256, SHA_B, 'an untiered row is its one file');
    assert.equal(byKey.get('models/well.phone.glb')?.source, `${TRIPO} This file is the phone tier of manual.json's models/well.glb.`);
    assert.equal(byKey.get('feature/hub-world/decor/lamp-post.png')?.source, PIXELLAB, 'the provenance verbatim');
    assert.equal(byKey.get('feature/cafe/v9/ui/emblem.png')?.source, CAFE_SOURCE);
    assert.equal(byKey.has('feature/district/north-v3.png'), false, 'a PMDODump conversion is not ours');
});

test('an owned row that cannot be one file with a known hash is refused, every problem at once', () => {
    const broken: ManualRow[] = [
        { path: 'feature/x/*.png', kind: 'art', provenance: PIXELLAB, sha256: SHA_A },
        { path: 'feature/x/no-hash.png', kind: 'art', provenance: PIXELLAB },
        { path: 'models/unknown.glb', kind: 'model', provenance: TRIPO, sha256: SHA_A },
        { path: 'feature/cafe/v9/ui/Emblem.png', kind: 'art', provenance: PIXELLAB, sha256: SHA_A },
    ];
    assert.throws(() => planOwnedArt(broken, models, cafe), (error: Error) => {
        for (const part of ['wildcard', 'no-hash.png: manual.json records no sha256', 'models/unknown.glb: no MODEL_REGISTRY row', 'only in case']) {
            assert.ok(error.message.includes(part), `${part} in ${error.message}`);
        }
        return true;
    });
});

test('a key follows PACKS.md\'s layout syntax', () => {
    assert.equal(keyProblem('feature/cafe/v2/facade.png'), null);
    for (const key of ['', '/feature/x.png', 'C:/x.png', 'feature\\x.png', 'feature/../x.png', 'feature//x.png', 'x.png', 'feature/*.ogg']) {
        assert.notEqual(keyProblem(key), null, key);
    }
});

/** Bytes for every remote file of the test plan, the desktop one matching manual.json's (fake) hash by construction. */
function fixtureList() {
    const planned = planOwnedArt(manual, models, cafe);
    const fetched = new Map(planned.filter(file => !file.local).map(file => [file.key, bytes(file.key)]));
    const withHashes = planned.map(file => (file.expectedSha256 ? { ...file, expectedSha256: sha256Hex(fetched.get(file.key)!) } : file));
    return { planned: withHashes, list: buildOwnedArtList(withHashes, fetched) };
}

test('the list is PACKS.md\'s document: five fields a row, the license, sorted, two-space JSON with a final newline', () => {
    const { list } = fixtureList();
    assert.equal(list.format, 'pmd-owned-art');
    assert.equal(list.schema, 1);
    for (const row of list.files) {
        assert.deepEqual(Object.keys(row), ['key', 'bytes', 'sha256', 'source', 'license']);
        assert.equal(row.license, OWNED_ART_LICENSE);
    }
    const emblem = list.files.find(row => row.key === 'feature/cafe/v9/ui/emblem.png')!;
    assert.equal(emblem.bytes, 6);
    assert.equal(emblem.sha256, sha256Hex(bytes('emblem')));
    const text = serializeOwnedArt(list);
    assert.ok(text.startsWith('{\n  "format": "pmd-owned-art",\n  "schema": 1,\n  "files": [\n'));
    assert.ok(text.endsWith('}\n'));
});

test('the emit refuses a file whose sha256 is not the one manual.json records', () => {
    const planned = planOwnedArt(manual, models, cafe);
    const fetched = new Map(planned.filter(file => !file.local).map(file => [file.key, bytes('re-exported')]));
    assert.throws(() => buildOwnedArtList(planned, fetched), /models\/well\.desktop\.glb: sha256 .* but manual\.json records a{64}/);
});

test('--check passes the list the emit wrote, and names each way an edited one is out of date', () => {
    const { planned, list } = fixtureList();
    const text = serializeOwnedArt(list);
    assert.deepEqual(checkOwnedArtList(text, planned), []);

    const edit = (change: (rows: Record<string, unknown>[]) => void) => {
        const copy = JSON.parse(text) as { files: Record<string, unknown>[] };
        change(copy.files);
        return checkOwnedArtList(serializeOwnedArt(copy as never), planned);
    };
    const row = (rows: Record<string, unknown>[], key: string) => rows.find(item => item['key'] === key)!;
    assert.deepEqual(edit(rows => rows.pop()), ['models/well.phone.glb: missing']);
    assert.deepEqual(edit(rows => rows.push({ ...rows[0], key: 'feature/gone.png' })), ['feature/gone.png: not an owned file any more']);
    assert.deepEqual(edit(rows => { row(rows, 'models/old.glb')['license'] = 'CC BY-NC 4.0'; }), ['models/old.glb: license is not "CC BY-NC-SA 4.0"']);
    assert.deepEqual(edit(rows => { row(rows, 'models/old.glb')['note'] = 'x'; }), ['models/old.glb: fields PACKS.md does not allow: note']);
    assert.deepEqual(edit(rows => { row(rows, 'models/old.glb')['source'] = 'someone'; }), ['models/old.glb: source differs from its manual.json provenance']);
    assert.deepEqual(edit(rows => { row(rows, 'models/well.desktop.glb')['sha256'] = SHA_B; }), [`models/well.desktop.glb: sha256 differs from manual.json's ${planned.find(file => file.key === 'models/well.desktop.glb')!.expectedSha256}`]);
    assert.deepEqual(edit(rows => { row(rows, 'feature/cafe/v9/ui/emblem.png')['bytes'] = 7; }), ['feature/cafe/v9/ui/emblem.png: differs from the café build']);
    assert.deepEqual(edit(rows => { rows.reverse(); }), ['rows are not sorted by key']);
    assert.deepEqual(checkOwnedArtList(JSON.stringify(list), planned), ['not written as the emit writes it (two-space JSON, these fields in this order, a final newline)']);
    assert.deepEqual(checkOwnedArtList('{', planned).length, 1);
});

test('the committed list is up to date with manual.json, the model registry and the café build', () => {
    const planned = planFromRepo(APP);
    assert.deepEqual(checkOwnedArtList(readFileSync(join(APP, OWNED_ART_PATH), 'utf8'), planned), []);
    const keys = new Set(planned.map(file => file.key));
    // The selection rule over the real record: the operator's own art in, upstream art out.
    for (const key of ['feature/district/restaurant-facade.png', 'feature/district/colosseum-facade.png', 'feature/hub-world/square-v2.png', 'models/well.desktop.glb']) {
        assert.ok(keys.has(key), key);
    }
    for (const key of ['feature/district/north-v3.png', 'feature/main-menu/1.png', 'sound/menu/Select.ogg']) assert.ok(!keys.has(key), key);
    const record = JSON.parse(readFileSync(join(APP, MANUAL_PATH), 'utf8')) as { assets: ManualRow[] };
    for (const model of record.assets.filter(row => row.kind === 'model')) {
        assert.ok(keys.has(model.path.replace(/\.glb$/, '.desktop.glb')) || keys.has(model.path), `${model.path} is the operator's and in the list`);
    }
});
