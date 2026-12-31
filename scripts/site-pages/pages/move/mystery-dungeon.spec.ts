/**
 * The Mystery Dungeon sentence (doc 101 §8, ticket 9): every move page has
 * one, none names code, each hand-written row is about a move with a page, and
 * the rows a table in the game can answer for still say what it says.
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

import { moveByName, type MoveFacts } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { answersAsleep, needsOthersUsed } from '../../../../src/app/shared/lib/pokemon-data/move-rules/conditional.ts';
import { getMoveMechanics } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-mechanics.ts';
import { PMD_MOVE_DATA } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-data.generated.ts';
import { CHANGES, CONDITION_DIFFERENCES, LATER_GAMES, mysteryDungeonText, POWER_NOTE, SKY_DIFFERENCES } from './mystery-dungeon.ts';
import { learnedMovePages } from './page.ts';

const moves = new Map((await learnedMovePages()).map(({ move }) => [move.id, move]));
const inSky = (id: string) => Object.hasOwn(PMD_MOVE_DATA, id);
const sky = [...moves.values()].filter(move => inSky(move.id));
const newer = [...moves.values()].filter(move => !inSky(move.id));
const mechanics = (move: MoveFacts) => getMoveMechanics(move.name);
const ids = (list: readonly MoveFacts[]) => list.map(move => move.id).sort();
const textOf = (name: string) => mysteryDungeonText(moveByName(name)!);

test('every move page has the sentence, in plain words that name no code', () => {
    for (const move of moves.values()) {
        const text = mysteryDungeonText(move);
        assert.match(text, /^(Explorers of Sky (has|never had) this move|No Pokémon could learn this move in Explorers of Sky)/, move.name);
        assert.match(text, /[^.]\.$/, move.name);
        // No code span, path, call, camelCase or snake_case name, ticket or document number.
        assert.doesNotMatch(text, /[`_/{}()<>#§]|undefined|\b[a-z]+[A-Z]|\.ts\b|\bdoc \d|\.\.|\s\s/, move.name);
    }
});

test('every hand-written row is about a move with a page, on the right side of Explorers of Sky', () => {
    const conditions = Object.values(CONDITION_DIFFERENCES).flatMap(({ moves: list }) => [...list]);
    for (const id of [...Object.keys(SKY_DIFFERENCES), ...conditions]) assert.ok(moves.has(id) && inSky(id), id);
    for (const id of conditions) assert.ok(!(id in SKY_DIFFERENCES), `${id} has a difference of its own`);
    for (const id of Object.keys(CHANGES)) assert.ok(moves.has(id) && !inSky(id), id);
});

test('a move Explorers never had follows a later game or is in no Mystery Dungeon game, never both', () => {
    const report = readFileSync(fileURLToPath(new URL('../../../../docs/audit/move-ranges-without-md.md', import.meta.url)), 'utf8');
    const none = [...report.slice(report.indexOf('## Appendix')).matchAll(/^\| \[([^\]]+)\]/gm)]
        .map(row => moveByName(row[1])!.id)
        .filter(id => moves.has(id));
    const later = Object.values(LATER_GAMES).flat();
    assert.equal(new Set([...none, ...later]).size, none.length + later.length, 'no move is listed twice');
    assert.deepEqual([...none, ...later].sort(), ids(newer));
});

test('the conditions name every Explorers move that lays them', () => {
    const own = (list: readonly MoveFacts[]) => ids(list.filter(move => !(move.id in SKY_DIFFERENCES)));
    const lays = (move: MoveFacts, status: string) => {
        const { status: main, effects } = mechanics(move);
        return main === status || effects.some(effect => effect.chance > 0 && (effect.status === status || (effect.laysOneOf as readonly string[] | null)?.includes('paralysis')));
    };
    assert.deepEqual([...CONDITION_DIFFERENCES.paralysis.moves].sort(), own(sky.filter(move => lays(move, 'par'))));
    assert.deepEqual([...CONDITION_DIFFERENCES.hold.moves].sort(), own(sky.filter(move => mechanics(move).trap)));
    // Nightmare and Yawn put a target to sleep by a state of their own.
    assert.deepEqual([...CONDITION_DIFFERENCES.sleep.moves].sort(), [...ids(sky.filter(move => mechanics(move).status === 'slp' && move.id !== 'rest')), 'nightmare', 'yawn'].sort());
});

test('a sentence about range says the range the page shows', () => {
    const ranges: Record<string, MoveFacts['range']> = {
        surf: 'room', muddywater: 'room', sacredfire: 'room', lusterpurge: 'around-1', waterspout: 'around-1',
        hypervoice: 'around-1', eruption: 'around-1', snore: 'around-1', mimic: 'front-1',
        psychoboost: 'front-10', vinewhip: 'front-2', feint: 'front-2', bonemerang: 'front-10-piercing', thrash: 'front-1',
        hyperspacefury: 'front-10', hyperspacehole: 'front-10', precipiceblades: 'front-10', technoblast: 'front-10',
        toxicthread: 'front-10', venomdrench: 'front-10',
        accelerock: 'front-2', firstimpression: 'front-2', jetpunch: 'front-2', thunderclap: 'front-2',
    };
    for (const [id, range] of Object.entries(ranges)) assert.equal(moves.get(id)!.range, range, id);
});

test('a sentence about a number says the number the game uses', () => {
    assert.deepEqual(mechanics(moves.get('populationbomb')!).hits, { min: 5, max: 5 });
    assert.equal(mechanics(moves.get('direclaw')!).effects[0].chance, 0.3);
    assert.equal(mechanics(moves.get('aurorabeam')!).effects[0].chance, 0.1);
    for (const id of ['nuzzle', 'alluringvoice', 'upperhand']) assert.ok(mechanics(moves.get(id)!).effects[0].chance < 1, id);
    for (const id of ['anchorshot', 'infestation', 'jawlock', 'snaptrap', 'spiritshackle', 'thundercage']) {
        assert.ok(mechanics(moves.get(id)!).trap!.chance < 1, id);
    }
});

test('a sentence about a rule matches the rule the game plays', () => {
    assert.ok(needsOthersUsed('lastresort') && answersAsleep('snore'));
    assert.equal(mechanics(moves.get('knockoff')!).heldItem, 'knock');
    // Feint breaks a guard as there, so only its reach differs.
    assert.ok(mechanics(moves.get('feint')!).breaksGuard);
    assert.equal(SKY_DIFFERENCES['feint'], SKY_DIFFERENCES['vinewhip']);
});

test('the four kinds of sentence', () => {
    assert.equal(textOf('Flamethrower'), `Explorers of Sky has this move, and we know of no difference in what it does. ${POWER_NOTE}`);
    assert.equal(textOf('Swords Dance'), 'Explorers of Sky has this move, and we know of no difference in what it does.');
    assert.equal(textOf('Growth'), 'Explorers of Sky has this move, but there it raises only Special Attack, and here it raises Attack as well, and both more in sunshine.');
    assert.match(textOf('Surf'), /teammates too\. Power is on /);
    assert.ok(!textOf('Knock Off').includes(POWER_NOTE), 'it has no power in Explorers to compare');
    assert.equal(
        textOf('Moonblast'),
        'Explorers of Sky never had this move, so its range follows Super Mystery Dungeon, a later Mystery Dungeon game, and the rest is based on the main Pokémon games.',
    );
    assert.equal(
        textOf('Population Bomb'),
        'Explorers of Sky never had this move, and we know of no other Mystery Dungeon game that does, so it is based on the main Pokémon games. Here it strikes five times, not up to ten.',
    );
    // In that game's data, but out of every Pokémon's reach.
    assert.match(textOf('Judgment'), /^No Pokémon could learn this move in Explorers of Sky, so its range follows Super Mystery Dungeon/);
});
