import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseTranslationState, serializePack } from '@singularity/pmd-contracts';
import type { TranslationPack } from '@singularity/pmd-contracts';
import { PACKS_DIR, STATE_FILE, duplicateKeys, run } from './i18n-state.ts';

/**
 * Drives every mode of `i18n-state.ts` on a temporary app root. The RULES
 * (what is stale, how the manifest serializes) are the contracts module's
 * and are proved in `@singularity/pmd-contracts`' own
 * `test/translation-state.spec.ts`;
 * this file proves the script reads and writes the right files, exits the
 * way the gate relies on, and says what moved.
 */

const hash = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);

const EN: TranslationPack = {
    menu: { start: 'Start', quit: 'Quit', help: 'Help' },
    dungeon: { floor: { cleared: 'Floor cleared!' } },
};
const ES: TranslationPack = {
    menu: { start: 'Empezar', quit: 'Salir' },
    dungeon: { floor: { cleared: '¡Piso superado!' } },
};
const JA: TranslationPack = { menu: { start: 'スタート' } };

interface Tree {
    root: string;
    out: string[];
    run(...args: string[]): Promise<number>;
    writePack(locale: string, pack: TranslationPack, text?: string): void;
    readPack(locale: string): string;
    state(): ReturnType<typeof parseTranslationState>;
}

function tree(packs: Record<string, TranslationPack> = { en: EN, es: ES, ja: JA }): Tree {
    const root = mkdtempSync(join(tmpdir(), 'i18n-state-'));
    mkdirSync(join(root, PACKS_DIR), { recursive: true });
    const out: string[] = [];
    const t: Tree = {
        root,
        out,
        run: (...args) => {
            out.length = 0;
            return run(args, { root, log: line => out.push(line) });
        },
        writePack: (locale, pack, text) =>
            writeFileSync(join(root, PACKS_DIR, `${locale}.json`), text ?? serializePack(pack)),
        readPack: locale => readFileSync(join(root, PACKS_DIR, `${locale}.json`), 'utf8'),
        state: () => parseTranslationState(readFileSync(join(root, STATE_FILE), 'utf8')),
    };
    for (const [locale, pack] of Object.entries(packs)) t.writePack(locale, pack);
    return t;
}

const cleanup = (t: Tree) => rmSync(t.root, { recursive: true, force: true });

test('bootstrap: every es and ja string is recorded against today\'s English; --check then passes', async () => {
    const t = tree();
    try {
        assert.equal(await t.run('--check'), 1);
        assert.ok(t.out.some(line => line.includes(`${STATE_FILE} does not exist`)), t.out.join('\n'));
        assert.ok(!existsSync(join(t.root, STATE_FILE)));

        assert.equal(await t.run(), 0);
        assert.ok(t.out.includes(`${STATE_FILE}: created, 4 change(s)`), t.out.join('\n'));
        const state = t.state();
        assert.deepEqual(state.locales, ['es', 'ja']);
        assert.deepEqual(state.keys, {
            'dungeon.floor.cleared': [hash('Floor cleared!'), null],
            'menu.help': [null, null],
            'menu.quit': [hash('Quit'), null],
            'menu.start': [hash('Start'), hash('Start')],
        });

        assert.equal(await t.run('--check'), 0);
        assert.deepEqual(t.out, [`${STATE_FILE}: reconciled, 4 keys over es, ja`]);
        assert.equal(await t.run(), 0);
        assert.deepEqual(t.out, [`${STATE_FILE}: already reconciled`]);
    } finally {
        cleanup(t);
    }
});

test('editing en changes nothing in the manifest; the report counts the translations stale', async () => {
    const t = tree();
    try {
        await t.run();
        const before = readFileSync(join(t.root, STATE_FILE), 'utf8');
        t.writePack('en', { ...EN, menu: { ...(EN.menu as TranslationPack), start: 'Begin' } });

        assert.equal(await t.run('--check'), 0);
        assert.equal(readFileSync(join(t.root, STATE_FILE), 'utf8'), before);

        assert.equal(await t.run('--report'), 0);
        assert.deepEqual(t.out, [
            'es: 4 keys: 2 current, 1 stale, 1 missing',
            'ja: 4 keys: 0 current, 1 stale, 3 missing',
        ]);
        assert.equal(await t.run('--report', '--verbose'), 0);
        assert.deepEqual(t.out, [
            'es: 4 keys: 2 current, 1 stale, 1 missing',
            '  stale    es  menu.start',
            '  missing  es  menu.help',
            'ja: 4 keys: 0 current, 1 stale, 3 missing',
            '  stale    ja  menu.start',
            '  missing  ja  dungeon.floor.cleared',
            '  missing  ja  menu.help',
            '  missing  ja  menu.quit',
        ]);
    } finally {
        cleanup(t);
    }
});

test('--check fails with reasons: a key added or removed in en, a translation added or dropped', async () => {
    const t = tree();
    try {
        await t.run();
        t.writePack('en', { menu: { start: 'Start', quit: 'Quit', help: 'Help', back: 'Back' } });
        t.writePack('es', { menu: { start: 'Empezar' } });
        t.writePack('ja', { menu: { start: 'スタート', quit: '終了' } });

        assert.equal(await t.run('--check'), 1);
        assert.deepEqual(t.out, [
            `${STATE_FILE} is not reconciled with ${PACKS_DIR} (4 change(s)):`,
            '  added     menu.back',
            '  cleared   es  menu.quit',
            '  recorded  ja  menu.quit',
            '  removed   dungeon.floor.cleared',
            'Run `pnpm run i18n:state` and commit the result.',
        ]);

        assert.equal(await t.run(), 0);
        assert.deepEqual(t.state().keys, {
            'menu.back': [null, null],
            'menu.help': [null, null],
            'menu.quit': [null, hash('Quit')],
            'menu.start': [hash('Start'), hash('Start')],
        });
        assert.equal(await t.run('--check'), 0);
    } finally {
        cleanup(t);
    }
});

test('--check fails on a manifest that is not in serializeState form and the write restores it', async () => {
    const t = tree();
    try {
        await t.run();
        const path = join(t.root, STATE_FILE);
        const text = readFileSync(path, 'utf8');
        writeFileSync(path, JSON.stringify(JSON.parse(text), null, 2) + '\n');
        assert.equal(await t.run('--check'), 1);
        assert.ok(t.out.includes(`${STATE_FILE} is not in serializeState form`), t.out.join('\n'));
        assert.equal(await t.run(), 0);
        assert.equal(readFileSync(path, 'utf8'), text);
    } finally {
        cleanup(t);
    }
});

test('a pack that does not round-trip fails --check and is rewritten by the write, content intact', async () => {
    const t = tree();
    try {
        await t.run();
        t.writePack('es', ES, JSON.stringify(ES, null, 2) + '\n');
        assert.equal(await t.run('--check'), 1);
        assert.deepEqual(t.out, [
            `${PACKS_DIR}/es.json does not round-trip through serializePack`,
            'Run `pnpm run i18n:state` and commit the result.',
        ]);
        assert.equal(await t.run(), 0);
        assert.ok(t.out.includes(`${PACKS_DIR}/es.json: reformatted (serializePack)`), t.out.join('\n'));
        assert.equal(t.readPack('es'), serializePack(ES));
        assert.equal(await t.run('--check'), 0);
    } finally {
        cleanup(t);
    }
});

test('--mark records today\'s English for a hand-made catch-up; --mark-all for every stale key', async () => {
    const t = tree();
    try {
        await t.run();
        t.writePack('en', {
            menu: { start: 'Begin', quit: 'Leave', help: 'Help' },
            dungeon: { floor: { cleared: 'Floor done!' } },
        });
        assert.equal(await t.run('--report'), 0);
        assert.equal(t.out[0], 'es: 4 keys: 0 current, 3 stale, 1 missing');

        assert.equal(await t.run('--mark', 'es', 'menu.start'), 0);
        assert.deepEqual(t.out, [`${STATE_FILE}: 1 es key(s) marked current`]);
        assert.deepEqual(t.state().keys['menu.start'], [hash('Begin'), hash('Start')]);
        assert.equal(await t.run('--report'), 0);
        assert.equal(t.out[0], 'es: 4 keys: 1 current, 2 stale, 1 missing');

        assert.equal(await t.run('--mark-all', 'es'), 0);
        assert.deepEqual(t.out, [`${STATE_FILE}: 2 stale es key(s) marked current`]);
        assert.equal(await t.run('--report'), 0);
        assert.deepEqual(t.out, [
            'es: 4 keys: 3 current, 0 stale, 1 missing',
            'ja: 4 keys: 0 current, 1 stale, 3 missing',
        ]);
        assert.equal(await t.run('--mark-all', 'es'), 0);
        assert.deepEqual(t.out, [`${STATE_FILE}: nothing stale for es`]);
        assert.equal(await t.run('--check'), 0);
    } finally {
        cleanup(t);
    }
});

test('--mark refuses a key the locale has no string for, an unknown key and an unknown locale', async () => {
    const t = tree();
    try {
        await t.run();
        await assert.rejects(t.run('--mark', 'ja', 'menu.quit'), /ja has no string for menu\.quit/);
        await assert.rejects(t.run('--mark', 'es', 'menu.nope'), /menu\.nope is not an en key/);
        await assert.rejects(t.run('--mark', 'fr', 'menu.start'), /unknown locale "fr"/);
        await assert.rejects(t.run('--mark', 'es'), /at least one key/);
        await assert.rejects(t.run('--mark-all'), /usage/);
        await assert.rejects(t.run('--mark-all', 'en'), /unknown locale "en"/);
        await assert.rejects(t.run('--frobnicate'), /usage/);
        await assert.rejects(t.run('--check', 'extra'), /usage/);
        assert.equal(await t.run('--check'), 0, 'nothing was written by a refused mark');
    } finally {
        cleanup(t);
    }
});

test('a leading -- is dropped: pnpm run i18n:state -- --check forwards the separator', async () => {
    const t = tree();
    try {
        assert.equal(await t.run('--'), 0);
        assert.ok(existsSync(join(t.root, STATE_FILE)));
        assert.equal(await t.run('--', '--check'), 0);
        assert.equal(await t.run('--', '--report', '--verbose'), 0);
        assert.equal(t.out.length, 6, 'two locale lines, one es missing key, three ja');
        await assert.rejects(t.run('--', '--'), /usage/);
    } finally {
        cleanup(t);
    }
});

test('a missing pack is an error, not an empty locale', async () => {
    const t = tree({ en: EN, es: ES });
    try {
        await assert.rejects(t.run(), /no pack for ja/);
    } finally {
        cleanup(t);
    }
});

test('duplicateKeys names each key written twice in one object, with its path and lines', () => {
    const text = [
        '{',
        '    "menu": {',
        '        "start": "Start",',
        '        "quit": "Quit",',
        '        "start": "Begin"',
        '    },',
        '    "list": [{ "a": 1, "a": 2 }, { "a": "\\"a\\": 3, \\"a\\"" }],',
        '    "quit": "not a duplicate: another object",',
        '    "menu": {}',
        '}',
        '',
    ].join('\n');
    assert.deepEqual(duplicateKeys(text, 'x.json'), [
        { file: 'x.json', path: 'menu', lines: [2, 9] },
        { file: 'x.json', path: 'menu.start', lines: [3, 5] },
        { file: 'x.json', path: 'list.0.a', lines: [7, 7] },
    ]);
    assert.deepEqual(duplicateKeys(serializePack(EN), 'en.json'), []);
});

test('a key written twice in a pack fails --check by name and every write refuses it', async () => {
    const t = tree();
    try {
        await t.run();
        const before = readFileSync(join(t.root, STATE_FILE), 'utf8');
        const clean = t.readPack('en');
        // What a line merge leaves when both sides add `menu.start` around different neighbors.
        const merged = clean.replace('"quit": "Quit",', '"quit": "Quit",\n        "start": "Begin",');
        assert.notEqual(merged, clean);
        t.writePack('en', EN, merged);
        const lines = merged.split('\n');
        const first = lines.findIndex(l => l.includes('"start": "Start"')) + 1;
        const second = lines.findIndex(l => l.includes('"start": "Begin"')) + 1;
        const named = `${PACKS_DIR}/en.json:${first}: menu.start is written 2 times (lines ${first}, ${second})`;

        assert.equal(await t.run('--check'), 1);
        assert.deepEqual(t.out, [
            named,
            'The same key twice is a merge left unresolved: keep one value for each by hand, then run `pnpm run i18n:state`.',
        ]);
        await assert.rejects(t.run(), new RegExp(named.replace(/[.()]/g, '\\$&')));
        await assert.rejects(t.run('--mark', 'es', 'menu.start'), /menu\.start is written 2 times/);
        await assert.rejects(t.run('--mark-all', 'es'), /menu\.start is written 2 times/);
        assert.equal(t.readPack('en'), merged, 'the pack was not rewritten');
        assert.equal(readFileSync(join(t.root, STATE_FILE), 'utf8'), before, 'the manifest was not rewritten');

        assert.equal(await t.run('--report'), 0);
        assert.equal(t.out[0], named);
    } finally {
        cleanup(t);
    }
});

test('a key written twice in the manifest fails --check by name', async () => {
    const t = tree();
    try {
        await t.run();
        const path = join(t.root, STATE_FILE);
        const text = readFileSync(path, 'utf8');
        const line = text.split('\n').find(l => l.includes('"menu.quit"'));
        assert.ok(line);
        writeFileSync(path, text.replace(line, `${line}\n${line}`));
        assert.equal(await t.run('--check'), 1);
        assert.match(t.out[0], /^i18n\/translation-state\.json:\d+: keys\.menu\.quit is written 2 times/);
    } finally {
        cleanup(t);
    }
});
