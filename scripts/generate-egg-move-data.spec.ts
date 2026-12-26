import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
    EggMoveSourceError,
    GENERATED_PATH,
    OWNER_LIST_PATH,
    buildEggMovePool,
    gameSpecies,
    generate,
    generateMainline,
    parseCsv,
    parseEosEggMoves,
    parseOwnerEggMoves,
    withMainline,
} from './generate-egg-move-data.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const FAQ = process.env['PMD_FAQ_DIR'] ?? join(APP, 'docs', 'faq');

/** The EoS tab's shape: notes above, a header row, then three-digit Dex rows. */
const EOS_CSV = [
    ',,,What are Egg Moves?,,,',
    ',,,"Egg Moves, as the name implies,\nare moves...",,,',
    '#,Species,Potential Egg Moves,,,',
    '001,Bulbasaur,Charm,GrassWhistle,Nature Power,,',
    '037,Vulpix,Spite,Faint Attack,,,',
    '172,Pichu,SmellingSalt,Volt Tackle,Volt Tackle,,',
    '447,Riolu,Hi Jump Kick,Sand-Attack,,,',
    '',
].join('\n');

test('reads quoted CSV cells with commas, quotes and newlines', () => {
    assert.deepEqual(parseCsv('a,"b, c","say ""hi""","two\nlines"\nx,y'), [
        ['a', 'b, c', 'say "hi"', 'two\nlines'],
        ['x', 'y'],
    ]);
});

test('reads the EoS tab and spells each move the game\'s way', () => {
    const rows = parseEosEggMoves(EOS_CSV);
    assert.deepEqual(rows, [
        { id: 'bulbasaur', moves: ['Charm', 'Grass Whistle', 'Nature Power'] },
        { id: 'vulpix', moves: ['Spite', 'Feint Attack'] },
        { id: 'pichu', moves: ['Smelling Salts', 'Volt Tackle', 'Volt Tackle'] },
        { id: 'riolu', moves: ['High Jump Kick', 'Sand Attack'] },
    ]);
});

test('fails on a move or species it cannot match, naming the row', () => {
    assert.throws(() => parseEosEggMoves('001,Bulbasaur,Charm,Leaf Tornadoo\n'), (error: unknown) =>
        error instanceof EggMoveSourceError && /#001 Bulbasaur: no move named "Leaf Tornadoo"/.test(error.message));
    assert.throws(() => parseEosEggMoves('001,Bulbasuar,Charm\n'), EggMoveSourceError);
    // A Dex number that disagrees with the species is a shifted row, not a typo to keep.
    assert.throws(() => parseEosEggMoves('002,Bulbasaur,Charm\n'), /files bulbasaur as #1/);
    assert.throws(() => parseEosEggMoves('#,Species\n'), /no species rows/);
});

test('reads regional forms however a source names them', () => {
    for (const name of ['Alolan Vulpix', 'Vulpix Alolan', 'Vulpix (Alolan Form)', 'Vulpix (Alolan)', 'Vulpix-Alola']) {
        assert.deepEqual(gameSpecies(name, 'test'), { id: 'vulpixalola', num: 37, regional: true }, name);
    }
    assert.deepEqual(gameSpecies('Galarian Meowth', 'test'), { id: 'meowthgalar', num: 52, regional: true });
    assert.deepEqual(gameSpecies('Grookey', 'test'), { id: 'grookey', num: 810, regional: false });
    // The owner's list writes names without their punctuation.
    for (const [name, id] of [['Mr Mime', 'mrmime'], ['Farfetchd', 'farfetchd'], ['Jangmo O', 'jangmoo'], ['Nidoran F', 'nidoranf']]) {
        assert.equal(gameSpecies(name!, 'test').id, id, name);
    }
});

test('reads the owner\'s "Egg Moves For" blocks', () => {
    const text = [
        'Egg move list: the owner\'s source list, as extracted text.',
        'Each block is \'Egg Moves For <species>\' followed by its moves.',
        '',
        '-------------------------------------',
        'Egg Moves For Grookey',
        'Move\tType\tCat.',
        'Fake Out\tNormal\tPhysical',
        'Growth\tNormal\tStatus',
        '-------------------------------------',
        '-------------------------------------',
        'Egg Moves For Vulpix Alolan',
        'Agility, Charm',
        'Disable',
        'Smelling Salt',
    ].join('\n');
    assert.deepEqual(parseOwnerEggMoves(text), [
        { id: 'grookey', moves: ['Fake Out', 'Growth'] },
        { id: 'vulpixalola', moves: ['Agility', 'Charm', 'Disable', 'Smelling Salts'] },
    ]);
    assert.throws(() => parseOwnerEggMoves('Egg Moves For Grookey\nFake Outt'), /grookey.*no move named "Fake Outt"/);
});

test('takes EoS\'s list for EoS\'s species and the owner\'s only for newer ones and regional forms', () => {
    const eos = [{ id: 'vulpix', moves: ['Spite', 'Feint Attack', 'Spite'] }];
    const owner = [
        { id: 'vulpix', moves: ['Agility'] },
        { id: 'vulpixalola', moves: ['Agility', 'Charm'] },
        { id: 'grookey', moves: ['Fake Out'] },
        { id: 'sobble', moves: [] },
        { id: 'tepig', moves: ['Burn Up', 'Curse'] },
    ];
    const { pool, ownerSkipped, notInGame } = buildEggMovePool(eos, owner);
    assert.deepEqual(pool, {
        vulpix: ['Spite', 'Feint Attack'],
        vulpixalola: ['Agility', 'Charm'],
        grookey: ['Fake Out'],
        tepig: ['Curse'],
    });
    assert.deepEqual(ownerSkipped, ['vulpix']);
    // Burn Up is Unobtainable in @pkmn's Gen 9 data, which the game's dex drops.
    assert.deepEqual(notInGame, ['tepig: Burn Up']);
});

test('the owner\'s committed list reads whole: every species and move matches', () => {
    const rows = parseOwnerEggMoves(readFileSync(join(APP, OWNER_LIST_PATH), 'utf8'));
    assert.equal(rows.length, 361);
    assert.ok(rows.every(row => row.moves.length > 0));
});

test('a move on both lists is kept once, where an Egg hatches with it', () => {
    const table = withMainline(
        { eevee: ['Wish', 'Charm'], grookey: ['Fake Out'] },
        { eevee: ['Charm', 'Double Kick', 'Wish'], basculinwhitestriped: ['Endeavor'] },
    );
    assert.deepEqual(table, {
        eevee: { hatch: ['Wish', 'Charm'], taught: ['Double Kick'] },
        grookey: { hatch: ['Fake Out'], taught: [] },
        basculinwhitestriped: { hatch: [], taught: ['Endeavor'] },
    });
});

test('the committed main-series half is the one the dex gives today', async () => {
    assert.equal(await generateMainline(), readFileSync(join(APP, GENERATED_PATH), 'utf8'), 'run pnpm run generate:egg-moves -- --mainline');
});

test('the committed table is the one the sources give', async (t) => {
    if (!existsSync(join(FAQ, 'eos-egg-moves.csv'))) {
        t.skip('docs/faq/eos-egg-moves.csv is not here (it is not committed; docs/faq/README.md)');
        return;
    }
    assert.equal((await generate()).text, readFileSync(join(APP, GENERATED_PATH), 'utf8'), 'run pnpm run generate:egg-moves');
});
