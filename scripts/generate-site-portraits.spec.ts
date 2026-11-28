import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DUNGEON_SPAWN_TABLES } from '../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { PARTNER_CANDIDATES } from '../src/app/features/story/config/partner-registry.ts';
import { DUNGEON_REGISTRY } from '../src/app/shared/config/dungeon-registry.ts';
import { portraitVariantsFor } from '../src/app/shared/lib/pokemon-data/pmd-portrait.ts';
import {
    GENERATOR_FIELD,
    GENERATOR_NOTE,
    renderSnapshot,
    run,
    siteSpecies,
    SNAPSHOT_FILE,
    type PortraitRow,
    type SnapshotDeps,
} from './generate-site-portraits.ts';

const REGENERATE = 'run `pnpm run generate:site-portraits` (needs the CDN) and commit its output';

const snapshotText = readFileSync(SNAPSHOT_FILE, 'utf8');
const snapshot = JSON.parse(snapshotText) as Record<string, PortraitRow>;
const rows = new Map(Object.entries(snapshot).filter(([key]) => key !== GENERATOR_FIELD));

test('the snapshot has a row for every species the static pages can show', () => {
    const sources = [
        ...Object.values(DUNGEON_SPAWN_TABLES).flatMap(table => table.map(entry => entry.species)),
        ...DUNGEON_REGISTRY.map(dungeon => dungeon.boss.species),
        ...PARTNER_CANDIDATES,
    ];
    const missing = [...new Set(sources)].filter(species => !rows.has(species));
    assert.deepEqual(missing, [], `species with no snapshot row; ${REGENERATE}`);
});

test('the snapshot has no row for a species no source lists any more', () => {
    const listed = new Set(siteSpecies());
    const stale = [...rows.keys()].filter(species => !listed.has(species));
    assert.deepEqual(stale, [], `rows for species no source lists; ${REGENERATE}`);
});

test('every row is null or a relative path under portraits/, never the Substitute 0000', () => {
    for (const [species, row] of rows) {
        if (row === null) continue;
        assert.equal(typeof row, 'string', species);
        assert.match(row, /^portraits\/\d{4}\/[0-9_]+\/[^/]+\.png$/, `${species}: ${row}`);
        assert.doesNotMatch(row, /^portraits\/0000\//, `${species} points at the Substitute's portrait`);
        // The dex directory is the one the game's rule asks for.
        assert.equal(row.split('/')[1], portraitVariantsFor(species)?.dexId, species);
    }
});

test('the file is the generator\'s own output: header first, rows sorted', () => {
    assert.equal(Object.keys(snapshot)[0], GENERATOR_FIELD);
    assert.equal(snapshot[GENERATOR_FIELD], GENERATOR_NOTE);
    assert.equal(snapshotText, renderSnapshot(rows), `hand-edited or unsorted; ${REGENERATE}`);
});

/** A tree serving the given manifests by dex directory; anything else is the given status. */
function fakeTree(manifests: Record<string, unknown>, otherStatus = 404) {
    const writes: { path: string; text: string }[] = [];
    const asked: string[] = [];
    const deps: SnapshotDeps = {
        base: 'http://tree.test',
        fetch: url => {
            asked.push(url);
            const dex = /portraits\/(\d{4})\/manifest\.json$/.exec(url)?.[1] ?? '';
            const body = manifests[dex];
            return Promise.resolve(
                body
                    ? { ok: true, status: 200, json: () => Promise.resolve(body) }
                    : { ok: false, status: otherStatus, json: () => Promise.reject(new Error('no body')) },
            );
        },
        write: (path, text) => writes.push({ path, text }),
        log: () => undefined,
        sleep: () => Promise.resolve(),
    };
    return { deps, writes, asked };
}

const variant = (path: string, traits: string[]) => ({ id: path, path, traits });

test('a run picks by the game\'s rule: the forme, then the base form, Normal else the first face', async () => {
    const tree = fakeTree({
        // Squawkabilly-Blue is form 0001; Squawkabilly (Green) the base 0000.
        '0931': {
            id: '0931',
            default_variant: '0000',
            variants: { '0000': variant('0000', ['Happy', 'Normal']), '0001': variant('0001', ['Happy']) },
        },
        // Deoxys-Speed's form has no face here, so it falls back to the base.
        '0386': { id: '0386', default_variant: '0000', variants: { '0000': variant('0000', ['Normal']), '0003': variant('0003', []) } },
    });
    const out = await run(tree.deps, ['Squawkabilly', 'Squawkabilly-Blue', 'Deoxys-Speed', 'Pikachu', 'NotAPokemon']);
    assert.equal(out.get('Squawkabilly'), 'portraits/0931/0000/Normal.png');
    assert.equal(out.get('Squawkabilly-Blue'), 'portraits/0931/0001/Happy.png');
    assert.equal(out.get('Deoxys-Speed'), 'portraits/0386/0000/Normal.png');
    assert.equal(out.get('Pikachu'), null, 'a 404 manifest is a null row');
    assert.equal(out.get('NotAPokemon'), null, 'a species the dex does not know is a null row');
    // One request per dex directory, never the Substitute's.
    assert.deepEqual([...tree.asked].sort(), [
        'http://tree.test/portraits/0025/manifest.json',
        'http://tree.test/portraits/0386/manifest.json',
        'http://tree.test/portraits/0931/manifest.json',
    ]);
    assert.equal(tree.writes.length, 1);
    assert.equal(tree.writes[0].path, SNAPSHOT_FILE);
    assert.deepEqual(Object.keys(JSON.parse(tree.writes[0].text) as object), [
        GENERATOR_FIELD,
        'Deoxys-Speed',
        'NotAPokemon',
        'Pikachu',
        'Squawkabilly',
        'Squawkabilly-Blue',
    ]);
});

test('a manifest the tree will not answer stops the run and writes nothing', async () => {
    const tree = fakeTree({}, 503);
    await assert.rejects(run(tree.deps, ['Pikachu']), /portraits\/0025\/manifest\.json: HTTP 503 .*nothing written/);
    assert.equal(tree.writes.length, 0);
});
