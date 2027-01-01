/**
 * The unused-asset list (`scripts/assets/unused-assets.json`), offline: a
 * change that takes the last use away from a file has to put the file on the
 * list, and a listed file nothing may ask for again, because the owner
 * deletes from that list. Run by `pnpm run test` (`test:asset-refs`).
 */
import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MODEL_REGISTRY, type ModelRow } from '../src/app/shared/config/model-registry.ts';
import { appPaths, clientSourceFiles, scanAssetRefs, siteRootsOf } from './assets/asset-refs.ts';
import {
    NEW_GROUP_ID,
    UNUSED_LIST_PATH,
    clientNames,
    describeSize,
    listedFiles,
    modelIdOf,
    readPublicMaps,
    readUnusedList,
    serializeUnusedList,
    sheetFiles,
    templatePattern,
    unusedModels,
    unusedSheets,
    updateUnusedList,
    type HostSheet,
    type UnusedList,
} from './assets/unused-assets.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const paths = appPaths(APP);
const json = <T>(path: string): T => JSON.parse(readFileSync(join(APP, path), 'utf8')) as T;

const list = readUnusedList(join(APP, UNUSED_LIST_PATH));
const host = listedFiles(list, 'host');
const repository = listedFiles(list, 'repository');
const sources = clientSourceFiles(paths.src);
const names = clientNames(sources);
const maps = readPublicMaps(paths.publicDir, names);
const HOW = 'run `pnpm run audit:asset-refs -- --write`, then describe the files it put under "new"';

/** The sheets the host had when the fixture was frozen: enough to notice one that loses its last user. */
const sheets = json<{ sheets: HostSheet[] }>('src/testing/fixtures/objects-manifest.json').sheets;
/** The models we credit: every one the host serves for the game. */
const credited = json<{ assets: { path: string; kind: string }[] }>('public/asset-attribution/manual.json')
    .assets.flatMap(asset => (asset.kind === 'model' ? [modelIdOf(asset.path) ?? asset.path] : []));

test('the list is written as the audit writes it, every group described', () => {
    assert.equal(readFileSync(join(APP, UNUSED_LIST_PATH), 'utf8'), serializeUnusedList(list));
    assert.deepEqual(list.groups.filter(group => group.id === NEW_GROUP_ID).flatMap(group => Object.keys(group.files)), []);
});

test('an object sheet nothing draws any more is on the list', () => {
    assert.ok(sheets.length > 500 && names.literals.size > 10_000, 'the fixture or the scanner is stale');
    const unused = unusedSheets(sheets, names, maps);
    assert.ok(unused.length < sheets.length / 2, `${unused.length} of ${sheets.length} sheets read as unused: the scanner is stale`);
    assert.deepEqual(unused.flatMap(sheetFiles).filter(file => !host.has(file)), [], HOW);
});

test('a model nothing stands any more is on the list, in every tier', () => {
    assert.ok(credited.length > 300, 'manual.json credits hardly any model: the reader is stale');
    const missing = unusedModels(credited).filter(id => !(['phone', 'desktop', 'high'] as const).every(tier => host.has(`models/${id}.${tier}.glb`)));
    assert.deepEqual(missing, [], HOW);
});

test('a map nothing loads, and its painting, are on the list', () => {
    assert.deepEqual(maps.unloaded.filter(file => !repository.has(file)), [], 'add the file to a "repository" group of the list');
    assert.deepEqual(maps.paintings.filter(file => !host.has(file)), [], HOW);
});

test('nothing on the list is asked for: the owner deletes from it', () => {
    const named = new Set(scanAssetRefs(sources, APP, siteRootsOf(paths.publicDir)).refs.map(ref => ref.key));
    assert.deepEqual([...host.keys()].filter(key => named.has(key) || maps.strings.has(key)), []);

    const stillUnused = new Set(unusedModels([...host.keys()].flatMap(key => modelIdOf(key) ?? [])));
    assert.deepEqual([...host.keys()].filter(key => modelIdOf(key) !== null && !stillUnused.has(modelIdOf(key)!)), []);

    const pictures = [...host.keys()].filter(key => /^objects\/.+\.png$/.test(key)).map(key => key.slice('objects/'.length, -'.png'.length));
    const asSheets = pictures.map(key => ({ key, name: key.replace(/\.[^.]+$/, ''), image: `${key}.png`, json: `${key}.json` }));
    const idle = new Set(unusedSheets(asSheets, names, maps).map(sheet => sheet.key));
    assert.deepEqual(pictures.filter(key => !idle.has(key)), []);
});

test('the pictures of the old furniture stay off the list: a bag, a parcel and the market still show them', () => {
    // `itemIconChain` draws an old piece's own sheet as its icon.
    for (const key of ['objects/Chest.None.png', 'objects/Hedge.Flip.png', 'objects/Turn4_bed.png', 'models/bed.phone.glb', 'models/house_house.high.glb']) {
        assert.equal(host.has(key), false, key);
    }
});

test('a repository file on the list is still there; one that was deleted leaves it', () => {
    assert.deepEqual([...repository.keys()].filter(file => !existsSync(join(APP, file))), []);
});

// ── The pieces ──

test('a template names the sheets it can build, and one that could build any names none', () => {
    const pattern = templatePattern(['Flower_', '_Base.None']);
    assert.ok(pattern?.test('Flower_Rose_Base.None'));
    assert.equal(pattern?.test('Flower_Rose_Petals.None'), false);
    for (const parts of [['', '.None'], ['objects/', '.png'], ['', '.Flip']]) assert.equal(templatePattern(parts), null, parts.join('*'));
});

test('a sheet is used by its key, its path, its bare name, a template or a loaded map, and not by a comment or a playback rate', () => {
    const root = mkdtempSync(join(tmpdir(), 'unused-assets-'));
    const put = (path: string, text: string): string => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
        return join(root, path);
    };
    try {
        const files = [
            put('src/a.ts', "// 'Comment.None'\nexport const a = ['Key.None', 'objects/Path.None.png', 'Bare', 'maps/town.json'];\nexport const b = (x: string) => `Flower_${x}_Base.None`;"),
            put('src/animated-objects.config.ts', "export const rates = { 'Rate.None': 1 };"),
            put('src/features/wiki/wiki.content.ts', "export const title = 'Prose';"),
        ];
        put('public/maps/town.json', JSON.stringify({ image: 'feature/town.png', props: ['Mapped'] }));
        put('public/maps/old.json', JSON.stringify({ image: 'feature/old.png', shared: 'feature/town.png', props: ['Unmapped'] }));
        put('public/maps/heightmaps/old.png', 'x');
        const found = clientNames(files);
        const read = readPublicMaps(join(root, 'public'), found, []);
        assert.deepEqual(read.unloaded, ['public/maps/old.json', 'public/maps/heightmaps/old.png']);
        assert.deepEqual(read.paintings, ['feature/old.png']);
        const sheet = (name: string): HostSheet => ({ key: `${name}.None`, name, image: `${name}.None.png`, json: `${name}.None.json` });
        const all = ['Key', 'Path', 'Bare', 'Flower_Rose_Base', 'Mapped', 'Comment', 'Rate', 'Prose', 'Unmapped'].map(sheet);
        assert.deepEqual(unusedSheets(all, found, read).map(row => row.name), ['Comment', 'Rate', 'Prose', 'Unmapped']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a model is unused with no row, or with a row that only keeps its place', () => {
    const row: ModelRow = { path: 'models/a.glb', scale: 1, yOffset: 0, status: 'shipped' };
    assert.deepEqual(unusedModels(['a', 'b', 'c'], { a: row, b: { ...row, status: 'placeholder' } }), ['b', 'c']);
    assert.deepEqual(unusedModels(Object.keys(MODEL_REGISTRY).filter(id => (MODEL_REGISTRY as Record<string, ModelRow>)[id].status === 'shipped')), []);
    assert.deepEqual(['models/bed.phone.glb', 'models/bed.glb', 'objects/Bed.None.png'].map(modelIdOf), ['bed', 'bed', null]);
});

test('a sweep puts new files in a group of their own, refreshes sizes and drops what is gone', () => {
    const before: UnusedList = {
        checkedOn: '2027-01-01',
        base: 'https://a',
        groups: [
            { id: 'old', title: 'Old', where: 'host', lastUser: 'x', files: { 'objects/B.png': 2, 'objects/A.png': 1 } },
            { id: 'docs', title: 'Docs', where: 'repository', lastUser: 'x', files: { 'docs/a.png': 5 } },
        ],
    };
    const after = updateUnusedList(before, new Map([['objects/A.png', 9], ['objects/C.png', 3]]), new Set(['objects/B.png']), { checkedOn: '2027-02-01', base: 'https://a' });
    assert.deepEqual(after.groups.map(group => [group.id, group.files]), [['old', { 'objects/A.png': 9 }], ['docs', { 'docs/a.png': 5 }], [NEW_GROUP_ID, { 'objects/C.png': 3 }]]);
    // A second sweep with nothing new writes no empty group, and keeps what waits for its description.
    const again = updateUnusedList(after, new Map([['objects/A.png', 9], ['objects/C.png', 3]]), new Set(), after);
    assert.equal(serializeUnusedList(again), serializeUnusedList(after));
    assert.equal(serializeUnusedList(updateUnusedList(before, new Map(), new Set(), before)).includes(`"${NEW_GROUP_ID}"`), false);
    assert.equal(describeSize([1_500_000, 600_000]), '2 files, 2.1 MB');
    assert.equal(describeSize([12]), '1 file, 1 KB');
});
